'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { getStateDir, getAppDataDir, isIsolatedTestPath, findAsarPath } = require('./asar-engine');
const { loadModulesConfig, PROJECT_VERSION } = require('./modules-config');
const { normalizeProxyUrl, formatChromiumBypassList, redactProxyUrl } = require('./meter-proxy');
const {
  findStandaloneNodePath,
  removeMacDockLauncher,
  addAppToMacDock,
  removeAppFromMacDock,
  cleanupManagedMacLauncherEntries
} = require('./autostart');

const REMOTE_DEBUG_FLAG = '--remote-debugging-port=0';
const REMOTE_DEBUG_ANY_RE = /(?:^|\s)--remote-debugging-port(?:=|\s|$)/i;
const REMOTE_DEBUG_MANAGED_RE = /(?:^|\s+)--remote-debugging-port=(?:"0"|'0'|0)(?=\s|$)/gi;
const PROXY_SERVER_ARG_RE = /(?:^|\s+)--proxy-server=(?:"[^"]*"|'[^']*'|[^\s]+)/gi;
const PROXY_BYPASS_ARG_RE = /(?:^|\s+)--proxy-bypass-list=(?:"[^"]*"|'[^']*'|[^\s]+)/gi;
const WINDOWS_PROXY_WRAPPER_NAME = 'ag-context-meter-launch.vbs';
const WINDOWS_PROXY_RUNNER_NAME = 'ag-context-meter-launch.mjs';
const WINDOWS_SHORTCUT_RECORDS_NAME = 'shortcut-records.json';
const LINUX_PROXY_WRAPPER_NAME = 'antigravity-context-meter-launch.sh';
const LINUX_DESKTOP_RECORDS_NAME = 'linux-desktop-records.json';
const MAC_NATIVE_LAUNCHER_NAME = 'Antigravity (Context Viewer).app';
const MAC_LEGACY_NATIVE_LAUNCHER_NAME = 'Antigravity (Context Meter).app';
const MAC_NATIVE_BUNDLE_ID = 'com.antigravity.context-meter.native-launcher';
const MANAGED_PROXY_ENV_KEYS = [
  'HTTP_PROXY', 'http_proxy',
  'HTTPS_PROXY', 'https_proxy',
  'ALL_PROXY', 'all_proxy',
  'NO_PROXY', 'no_proxy',
  'NODE_USE_ENV_PROXY',
  'AG_METER_NO_TUN_LAUNCH'
];
const NODE_CHILD_ONLY_ENV_KEYS = [
  'ELECTRON_RUN_AS_NODE',
  'NODE_OPTIONS',
  'NODE_CHANNEL_FD',
  'NODE_CHANNEL_SERIALIZATION_MODE',
  'NODE_UNIQUE_ID'
];
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const LAUNCHER_ATOMIC_SLEEP_BUF = typeof SharedArrayBuffer === 'function'
  ? new Int32Array(new SharedArrayBuffer(4))
  : null;

function sleepLauncherRetrySync(ms) {
  const delay = Math.max(1, Math.min(500, Math.floor(Number(ms) || 15)));
  if (LAUNCHER_ATOMIC_SLEEP_BUF && typeof Atomics?.wait === 'function') {
    try {
      Atomics.wait(LAUNCHER_ATOMIC_SLEEP_BUF, 0, 0, delay);
      return;
    } catch { }
  }
  const end = Date.now() + delay;
  while (Date.now() < end) { }
}

function atomicWriteLauncherFileSync(filePath, content, options = {}) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${rand}.tmp`);
  const writeFn = typeof options._writeFileSync === 'function' ? options._writeFileSync : fs.writeFileSync;
  const renameFn = typeof options._renameSync === 'function' ? options._renameSync : fs.renameSync;
  const unlinkFn = typeof options._unlinkSync === 'function' ? options._unlinkSync : fs.unlinkSync;
  const sleepFn = typeof options._sleepSync === 'function' ? options._sleepSync : sleepLauncherRetrySync;
  const maxRetries = Math.max(0, Math.min(8, Number.isInteger(options.maxRetries) ? options.maxRetries : 5));
  const retryDelays = [15, 30, 60, 100, 150, 200, 250, 300];
  let tmpWritten = false;
  let renamed = false;
  try {
    writeFn(tmpPath, String(content), 'utf8');
    tmpWritten = true;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        renameFn(tmpPath, filePath);
        renamed = true;
        return;
      } catch (err) {
        const code = String(err?.code || '');
        if (!TRANSIENT_RENAME_ERROR_CODES.has(code) || attempt >= maxRetries) {
          throw err;
        }
        sleepFn(retryDelays[attempt] || 150);
      }
    }
  } finally {
    if (tmpWritten && !renamed) {
      try { unlinkFn(tmpPath); } catch { }
    }
  }
}

function atomicWriteLauncherJsonSync(filePath, payload, options = {}) {
  atomicWriteLauncherFileSync(filePath, JSON.stringify(payload, null, 2), options);
}

function stripNodeChildOnlyEnv(envObj = {}, options = {}) {
  if (!envObj || typeof envObj !== 'object') return {};
  const env = options.inPlace === true ? envObj : { ...envObj };
  const stripLower = new Set(NODE_CHILD_ONLY_ENV_KEYS.map(k => k.toLowerCase()));
  for (const key of Object.keys(env)) {
    if (stripLower.has(key.toLowerCase())) {
      delete env[key];
    }
  }
  return env;
}

function stripManagedProxyEnv(envObj = {}, options = {}) {
  if (!envObj || typeof envObj !== 'object') return { env: {}, cleared: false, clearedKeys: [] };
  const env = options.inPlace === true ? envObj : { ...envObj };
  const hasManagedMarker = String(env.AG_METER_NO_TUN_LAUNCH || '').trim() === '1' || options.forceManaged === true;
  if (!hasManagedMarker) {
    return { env, cleared: false, clearedKeys: [] };
  }
  const managedLower = new Set(MANAGED_PROXY_ENV_KEYS.map(k => k.toLowerCase()));
  const clearedKeys = [];
  for (const key of Object.keys(env)) {
    if (managedLower.has(key.toLowerCase())) {
      delete env[key];
      clearedKeys.push(key);
    }
  }
  return { env, cleared: clearedKeys.length > 0, clearedKeys };
}

function isTestSafetyBlocked(options = {}) {
  const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
  if (!isTestEnv) return false;
  if (options.allowInTest === true) return false;
  if (typeof options._runPowerShell === 'function' || typeof options._spawn === 'function' || typeof options._spawnSync === 'function') return false;
  const platform = options.platform || process.platform;
  if (platform === 'win32') return true;
  const home = options.homeDir || '';
  const state = options.stateDir || '';
  if (home && isIsolatedTestPath(home)) return false;
  if (state && isIsolatedTestPath(state)) return false;
  return true;
}

const _psExePathCache = new Map();
const _standaloneNodePathCache = new Map();
const LAUNCHER_RUNTIME_CACHE_MAX = 32;
const LAUNCHER_CONFIG_CACHE_MAX = 32;
const _launcherConfigMetaCache = new Map();
const _launcherConfigCacheStats = {
  hits: 0,
  misses: 0,
  bypasses: 0,
  invalidations: 0,
  evictions: 0
};

function cloneLauncherConfigValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(val);
    } catch { }
  }
  return JSON.parse(JSON.stringify(val));
}

function normalizeLauncherCachePath(filePath, platform = process.platform) {
  if (!filePath || typeof filePath !== 'string') return '';
  const trimmed = filePath.trim();
  if (!trimmed) return '';
  if (platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return path.win32.resolve(trimmed).replace(/\//g, '\\').toLowerCase();
  }
  return path.resolve(trimmed);
}

function readLauncherStatStamp(resolvedPath, rawFs = fs) {
  if (!resolvedPath || typeof rawFs?.statSync !== 'function') return null;
  try {
    const st = rawFs.statSync(resolvedPath);
    if (!st || !Number.isFinite(Number(st.size))) return null;
    if (typeof st.isDirectory === 'function' && st.isDirectory()) return null;
    return {
      size: Number(st.size),
      mtimeMs: Number(st.mtimeMs) || 0,
      ino: Number.isFinite(st.ino) ? st.ino : 0
    };
  } catch {
    return null;
  }
}

function storeLauncherConfigMetaEntry(cacheKey, stamp, payload) {
  if (!cacheKey || !stamp) return;
  if (_launcherConfigMetaCache.has(cacheKey)) {
    _launcherConfigMetaCache.delete(cacheKey);
  } else if (_launcherConfigMetaCache.size >= LAUNCHER_CONFIG_CACHE_MAX) {
    const oldest = _launcherConfigMetaCache.keys().next().value;
    if (oldest !== undefined) {
      _launcherConfigMetaCache.delete(oldest);
      _launcherConfigCacheStats.evictions += 1;
    }
  }
  _launcherConfigMetaCache.set(cacheKey, {
    size: stamp.size,
    mtimeMs: stamp.mtimeMs,
    ino: stamp.ino,
    payload: cloneLauncherConfigValue(payload)
  });
}

function lookupLauncherConfigMetaEntry(cacheKey, stamp, bypassCache = false) {
  if (bypassCache === true) {
    _launcherConfigCacheStats.bypasses += 1;
    return { hit: false, bypassed: true, invalidated: false, payload: null };
  }
  if (!cacheKey || !stamp) {
    if (cacheKey && _launcherConfigMetaCache.delete(cacheKey)) {
      _launcherConfigCacheStats.invalidations += 1;
    }
    _launcherConfigCacheStats.misses += 1;
    return { hit: false, bypassed: false, invalidated: false, payload: null };
  }
  const cached = _launcherConfigMetaCache.get(cacheKey);
  if (!cached) {
    _launcherConfigCacheStats.misses += 1;
    return { hit: false, bypassed: false, invalidated: false, payload: null };
  }
  if (
    cached.size === stamp.size
    && cached.mtimeMs === stamp.mtimeMs
    && (!cached.ino || !stamp.ino || cached.ino === stamp.ino)
  ) {
    _launcherConfigMetaCache.delete(cacheKey);
    _launcherConfigMetaCache.set(cacheKey, cached);
    _launcherConfigCacheStats.hits += 1;
    return { hit: true, bypassed: false, invalidated: false, payload: cloneLauncherConfigValue(cached.payload) };
  }
  _launcherConfigMetaCache.delete(cacheKey);
  _launcherConfigCacheStats.invalidations += 1;
  _launcherConfigCacheStats.misses += 1;
  return { hit: false, bypassed: false, invalidated: true, payload: null };
}

function invalidateLauncherConfigCache(filePath = null, platform = process.platform) {
  if (filePath && typeof filePath === 'string') {
    const norm = normalizeLauncherCachePath(filePath, platform);
    if (!norm) return false;
    let removed = 0;
    for (const prefix of ['json:', 'text:', 'port:']) {
      if (_launcherConfigMetaCache.delete(`${prefix}${norm}`)) {
        removed += 1;
      }
    }
    if (removed > 0) {
      _launcherConfigCacheStats.invalidations += removed;
      return true;
    }
    return false;
  }
  const count = _launcherConfigMetaCache.size;
  if (count > 0) {
    _launcherConfigMetaCache.clear();
    _launcherConfigCacheStats.invalidations += count;
  }
  return count > 0;
}

function getLauncherConfigCacheStats() {
  return {
    size: _launcherConfigMetaCache.size,
    maxEntries: LAUNCHER_CONFIG_CACHE_MAX,
    hits: _launcherConfigCacheStats.hits,
    misses: _launcherConfigCacheStats.misses,
    bypasses: _launcherConfigCacheStats.bypasses,
    invalidations: _launcherConfigCacheStats.invalidations,
    evictions: _launcherConfigCacheStats.evictions
  };
}

function clearLauncherConfigCacheForTest() {
  _launcherConfigMetaCache.clear();
  clearLauncherRuntimeCache();
  _launcherConfigCacheStats.hits = 0;
  _launcherConfigCacheStats.misses = 0;
  _launcherConfigCacheStats.bypasses = 0;
  _launcherConfigCacheStats.invalidations = 0;
  _launcherConfigCacheStats.evictions = 0;
  return getLauncherConfigCacheStats();
}

function readLauncherTextCached(filePath, options = {}) {
  if (!filePath || typeof filePath !== 'string') return '';
  const rawFs = options._rawFs || options.rawFs || fs;
  const platform = options.platform || process.platform;
  const norm = normalizeLauncherCachePath(filePath, platform);
  if (!norm) return '';
  const cacheKey = `text:${norm}`;
  const resolved = platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(filePath)
    ? path.win32.resolve(filePath)
    : path.resolve(filePath);
  const stamp = readLauncherStatStamp(resolved, rawFs);
  if (!stamp) {
    if (_launcherConfigMetaCache.delete(cacheKey)) {
      _launcherConfigCacheStats.invalidations += 1;
    }
    return '';
  }
  const lookup = lookupLauncherConfigMetaEntry(cacheKey, stamp, options.bypassCache === true);
  if (lookup.hit) {
    return typeof lookup.payload === 'string' ? lookup.payload : '';
  }
  try {
    const content = String(rawFs.readFileSync(resolved, 'utf8'));
    if (options.bypassCache !== true) {
      storeLauncherConfigMetaEntry(cacheKey, stamp, content);
    }
    return content;
  } catch {
    return '';
  }
}

function readLauncherJsonCached(filePath, options = {}) {
  if (!filePath || typeof filePath !== 'string') return null;
  const rawFs = options._rawFs || options.rawFs || fs;
  const platform = options.platform || process.platform;
  const norm = normalizeLauncherCachePath(filePath, platform);
  if (!norm) return null;
  const cacheKey = `json:${norm}`;
  const resolved = platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(filePath)
    ? path.win32.resolve(filePath)
    : path.resolve(filePath);
  const stamp = readLauncherStatStamp(resolved, rawFs);
  if (!stamp) {
    if (_launcherConfigMetaCache.delete(cacheKey)) {
      _launcherConfigCacheStats.invalidations += 1;
    }
    return null;
  }
  const lookup = lookupLauncherConfigMetaEntry(cacheKey, stamp, options.bypassCache === true);
  if (lookup.hit) {
    return lookup.payload;
  }
  try {
    const raw = String(rawFs.readFileSync(resolved, 'utf8')).replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (options.bypassCache !== true) {
      storeLauncherConfigMetaEntry(cacheKey, stamp, parsed);
    }
    return cloneLauncherConfigValue(parsed);
  } catch {
    return null;
  }
}

function readDevToolsPortCached(portFile, options = {}) {
  if (!portFile || typeof portFile !== 'string') return null;
  const rawFs = options._rawFs || options.rawFs || fs;
  const platform = options.platform || process.platform;
  const norm = normalizeLauncherCachePath(portFile, platform);
  if (!norm) return null;
  const cacheKey = `port:${norm}`;
  const resolved = platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(portFile)
    ? path.win32.resolve(portFile)
    : path.resolve(portFile);
  const stamp = readLauncherStatStamp(resolved, rawFs);
  if (!stamp) {
    if (_launcherConfigMetaCache.delete(cacheKey)) {
      _launcherConfigCacheStats.invalidations += 1;
    }
    return null;
  }
  const lookup = lookupLauncherConfigMetaEntry(cacheKey, stamp, options.bypassCache === true);
  if (lookup.hit) {
    return typeof lookup.payload === 'number' ? lookup.payload : null;
  }
  try {
    const firstLine = String(rawFs.readFileSync(resolved, 'utf8')).split(/\r?\n/)[0];
    const n = Number(firstLine);
    const port = Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
    if (options.bypassCache !== true) {
      storeLauncherConfigMetaEntry(cacheKey, stamp, port);
    }
    return port;
  } catch {
    return null;
  }
}

function clampTimeoutMs(value, fallbackMs, minMs = 500, maxMs = 60000) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallbackMs;
  return Math.max(minMs, Math.min(maxMs, Math.floor(n)));
}

function setSmallBoundedCache(map, key, value) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= LAUNCHER_RUNTIME_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function clearLauncherRuntimeCache() {
  _psExePathCache.clear();
  _standaloneNodePathCache.clear();
}

function resolveCachedStandaloneNodePath(options = {}) {
  const platform = options.platform || 'win32';
  const finder = typeof options._findStandaloneNode === 'function'
    ? options._findStandaloneNode
    : findStandaloneNodePath;
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const bypassCache = options.bypassRuntimeCache === true;
  const cacheKey = `${platform}:${String((options.env || process.env)?.PATH || (options.env || process.env)?.Path || '')}`;

  if (!bypassCache && _standaloneNodePathCache.has(cacheKey)) {
    const cached = _standaloneNodePathCache.get(cacheKey);
    if (!cached || existsFn(cached)) {
      return cached;
    }
    _standaloneNodePathCache.delete(cacheKey);
  }

  let found = '';
  try {
    const raw = finder({ platform });
    if (raw && existsFn(raw)) found = String(raw);
  } catch { }
  if (!bypassCache) {
    setSmallBoundedCache(_standaloneNodePathCache, cacheKey, found);
  }
  return found;
}

function resolveWindowsPowerShellExe(env = process.env, existsFn = fs.existsSync) {
  const sysRoot = String(env?.SystemRoot || env?.WINDIR || 'C:\\Windows').trim();
  const useCache = existsFn === fs.existsSync;
  const cacheKey = sysRoot.toLowerCase();
  if (useCache && _psExePathCache.has(cacheKey)) {
    return _psExePathCache.get(cacheKey);
  }
  let resolved = 'powershell.exe';
  if (sysRoot) {
    const full = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      if (existsFn(full)) resolved = full;
    } catch { }
  }
  if (useCache) {
    setSmallBoundedCache(_psExePathCache, cacheKey, resolved);
  }
  return resolved;
}

function resolveEffectiveProxyLaunchSpec(options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const cfg = options.modulesConfig || loadModulesConfig({ stateDir });
  const proxyCfg = options.proxyConfig || cfg?.modules?.proxy || {};
  const enabled = proxyCfg.enabled === true;
  const rawUrl = normalizeProxyUrl(proxyCfg.proxyUrl || proxyCfg.httpProxy || '');
  const normalizedUrl = rawUrl ? rawUrl.replace(/^socks5h:\/\//i, 'socks5://') : '';
  const bypassRaw = proxyCfg.bypassList !== undefined && proxyCfg.bypassList !== null
    ? String(proxyCfg.bypassList)
    : (proxyCfg.noProxy !== undefined && proxyCfg.noProxy !== null
      ? String(proxyCfg.noProxy)
      : 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,<local>');
  const chromiumBypass = formatChromiumBypassList(bypassRaw);
  const envNoProxy = chromiumBypass ? chromiumBypass.split(';').filter(Boolean).join(',') : '';
  const active = Boolean(enabled && normalizedUrl);
  return {
    enabled: active,
    proxyUrl: active ? normalizedUrl : '',
    redactedProxyUrl: active ? (redactProxyUrl(normalizedUrl) || '') : '',
    chromiumBypass: active ? chromiumBypass : '',
    envNoProxy: active ? envNoProxy : ''
  };
}

function resolveCdpMode(options = {}) {
  const mode = String(options?.cdpMode || '').trim().toLowerCase();
  if (mode === 'enable' || mode === 'disable' || mode === 'preserve') return mode;
  if (options?.preserveCdp === true || options?.cdpEnabled === 'preserve') return 'preserve';
  return options?.cdpEnabled === false ? 'disable' : 'enable';
}

function extractRemoteDebugToken(rawArgs) {
  const m = String(rawArgs ?? '').match(/(?:^|\s)(--remote-debugging-port(?:=(?:"[^"]*"|'[^']*'|[^\s]+))?)(?=\s|$)/i);
  return m ? m[1] : '';
}

function inspectExistingMacLauncher(appPath, stateDir, options = {}) {
  const rawFs = options._rawFs || options.rawFs || fs;
  const appExists = Boolean(appPath && rawFs.existsSync(appPath));
  const configPath = stateDir ? path.join(stateDir, 'launchers', 'mac-launch-config.json') : '';
  const configObj = configPath
    ? readLauncherJsonCached(configPath, { ...options, _rawFs: rawFs, platform: options.platform || 'darwin' })
    : null;
  const scriptPath = appExists ? path.join(appPath, 'Contents', 'MacOS', 'launch') : '';
  const scriptText = scriptPath
    ? readLauncherTextCached(scriptPath, { ...options, _rawFs: rawFs, platform: options.platform || 'darwin' })
    : '';
  const hasCdp = scriptText
    ? /(?:^|[\s'"])--remote-debugging-port(?:=|\s|['"]|$)/i.test(scriptText)
    : Boolean(appExists && configObj?.cdpEnabled);
  const hasProxy = scriptText
    ? /(?:--proxy-server=|export\s+HTTP_PROXY=)/i.test(scriptText)
    : Boolean(configObj?.proxyEnabled);
  return { appExists, configPath, configObj, hasCdp, hasProxy };
}

function ensureDebugFlagInArgs(rawArgs, { enabled = true } = {}) {
  const current = String(rawArgs ?? '').trim();
  if (enabled) {
    if (REMOTE_DEBUG_ANY_RE.test(current)) {
      return { changed: false, configured: true, alreadyConfigured: true, args: current };
    }
    const nextArgs = current ? `${current} ${REMOTE_DEBUG_FLAG}` : REMOTE_DEBUG_FLAG;
    return { changed: true, configured: true, args: nextArgs };
  }
  REMOTE_DEBUG_MANAGED_RE.lastIndex = 0;
  if (!REMOTE_DEBUG_MANAGED_RE.test(current)) {
    return { changed: false, configured: REMOTE_DEBUG_ANY_RE.test(current), args: current };
  }
  REMOTE_DEBUG_MANAGED_RE.lastIndex = 0;
  const stripped = current.replace(REMOTE_DEBUG_MANAGED_RE, ' ').replace(/\s{2,}/g, ' ').trim();
  return {
    changed: stripped !== current,
    configured: REMOTE_DEBUG_ANY_RE.test(stripped),
    removed: stripped !== current,
    args: stripped
  };
}

function stripManagedProxyArgs(rawArgs) {
  return String(rawArgs ?? '')
    .replace(PROXY_SERVER_ARG_RE, ' ')
    .replace(PROXY_BYPASS_ARG_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildDesktopLaunchArgs({ cdpEnabled = true, proxySpec = null, extraArgs = [] } = {}) {
  const args = [];
  if (cdpEnabled) {
    args.push(REMOTE_DEBUG_FLAG);
  }
  if (proxySpec && proxySpec.enabled && proxySpec.proxyUrl) {
    args.push(`--proxy-server=${proxySpec.proxyUrl}`);
    if (proxySpec.chromiumBypass) {
      args.push(`--proxy-bypass-list=${proxySpec.chromiumBypass}`);
    }
  }
  for (const item of Array.isArray(extraArgs) ? extraArgs : []) {
    const clean = String(item || '').trim();
    if (clean && !args.includes(clean)) args.push(clean);
  }
  return args;
}

function buildDesktopLaunchEnv(baseEnv = process.env, proxySpec = null) {
  const env = stripNodeChildOnlyEnv({ ...(baseEnv || {}) }, { inPlace: true });
  if (proxySpec && proxySpec.enabled && proxySpec.proxyUrl) {
    const managedLower = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']);
    for (const key of Object.keys(env)) {
      if (managedLower.has(key.toLowerCase())) delete env[key];
    }
    for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
      env[k] = proxySpec.proxyUrl;
    }
    if (proxySpec.envNoProxy) {
      env.NO_PROXY = proxySpec.envNoProxy;
      env.no_proxy = proxySpec.envNoProxy;
    }
    env.NODE_USE_ENV_PROXY = '1';
    env.AG_METER_NO_TUN_LAUNCH = '1';
    return env;
  }
  return stripManagedProxyEnv(env).env;
}

function resolveDesktopExecutable(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;

  if (options.execPath && existsFn(options.execPath)) {
    return platform === 'win32'
      ? path.win32.resolve(options.execPath)
      : (String(options.execPath).startsWith('/') ? path.posix.resolve(options.execPath) : path.resolve(options.execPath));
  }

  const selfExec = typeof options._processExecPath === 'string'
    ? options._processExecPath
    : (options.customPath ? '' : process.execPath);
  if (selfExec && existsFn(selfExec)) {
    if (platform === 'win32') {
      const leaf = path.win32.basename(selfExec).toLowerCase();
      if (leaf === 'antigravity.exe') {
        const asarCand = path.win32.join(path.win32.dirname(selfExec), 'resources', 'app.asar');
        if (existsFn(asarCand)) return path.win32.resolve(selfExec);
      }
    } else if (platform === 'darwin') {
      if (/\/Contents\/MacOS\/Antigravity$/i.test(selfExec)) {
        const asarCand = path.posix.resolve(path.posix.dirname(selfExec), '..', 'Resources', 'app.asar');
        if (existsFn(asarCand)) return path.posix.resolve(selfExec);
      }
    } else {
      const leaf = path.posix.basename(selfExec).toLowerCase();
      if (leaf === 'antigravity') {
        const asarCand = path.posix.join(path.posix.dirname(selfExec), 'resources', 'app.asar');
        if (existsFn(asarCand)) return path.posix.resolve(selfExec);
      }
    }
  }

  let asarPath = null;
  try { asarPath = findAsarPath(options.customPath || options.asarPath || null); } catch { }
  if (asarPath) {
    if (platform === 'darwin') {
      const appBundle = path.resolve(asarPath, '..', '..', '..');
      const exe = path.join(appBundle, 'Contents', 'MacOS', 'Antigravity');
      if (existsFn(exe)) return exe;
      return appBundle;
    }
    const installDir = path.resolve(asarPath, '..', '..');
    const names = platform === 'win32'
      ? ['Antigravity.exe', 'antigravity.exe']
      : ['antigravity', 'Antigravity'];
    for (const n of names) {
      const cand = path.join(installDir, n);
      if (existsFn(cand)) return cand;
    }
  }

  if (platform === 'win32') {
    const localApp = env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local');
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const candidates = [
      path.win32.join(localApp, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.win32.join(localApp, 'Programs', 'antigravity', 'Antigravity.exe'),
      path.win32.join(pf, 'Antigravity', 'Antigravity.exe')
    ];
    for (const cand of candidates) {
      if (existsFn(cand)) return cand;
    }
    return candidates[0];
  }

  if (platform === 'darwin') {
    const candidates = [
      '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      path.join(homeDir, 'Applications', 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity')
    ];
    for (const cand of candidates) {
      if (existsFn(cand)) return cand;
    }
    return candidates[0];
  }

  const linuxCandidates = [
    '/usr/bin/antigravity',
    '/usr/local/bin/antigravity',
    '/opt/Antigravity/antigravity',
    path.join(homeDir, '.local', 'bin', 'antigravity')
  ];
  for (const cand of linuxCandidates) {
    if (existsFn(cand)) return cand;
  }
  return 'antigravity';
}

function resolveWindowsRunnerRuntime(exePath, options = {}) {
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  if (options.nodePath && existsFn(options.nodePath)) {
    return { runtimeExe: options.nodePath, useElectronAsNode: false };
  }
  const isElectron = options._isElectron !== undefined
    ? Boolean(options._isElectron)
    : Boolean(process.versions?.electron);
  if (!isElectron && process.execPath && existsFn(process.execPath)) {
    return { runtimeExe: process.execPath, useElectronAsNode: false };
  }
  try {
    const standalone = resolveCachedStandaloneNodePath({
      platform: 'win32',
      env: options.env,
      bypassRuntimeCache: options.bypassRuntimeCache,
      _findStandaloneNode: options._findStandaloneNode,
      _existsSync: existsFn
    });
    if (standalone && existsFn(standalone)) {
      return { runtimeExe: standalone, useElectronAsNode: false };
    }
  } catch { }
  if (exePath) {
    return { runtimeExe: exePath, useElectronAsNode: true };
  }
  return { runtimeExe: 'node.exe', useElectronAsNode: false };
}

function resolveLaunchProxyProbeScriptPath(options = {}) {
  if (options && typeof options.probeScriptPath === 'string' && options.probeScriptPath.trim()) {
    return path.resolve(options.probeScriptPath.trim());
  }
  return path.join(__dirname, 'launch-proxy-probe.js');
}

function toVbsAsciiExpr(val) {
  const s = String(val || '');
  const parts = s.split(/([^\x20-\x7e])/).filter(Boolean);
  return parts.map(part => (/^[\x20-\x7e]+$/.test(part)
    ? `"${part.replace(/"/g, '""')}"`
    : `ChrW(&H${part.charCodeAt(0).toString(16).padStart(4, '0')})`)).join(' & ') || '""';
}

function buildPosixProxyProbeLines({ shQuote, proxySpec, probeScriptPath, statusFilePath, entryName, includeTargetExec = false }) {
  const lines = [
    'AG_PROXY_USE=0',
    'AG_PROBE_RC=127',
    `AG_PROBE_SCRIPT=${shQuote(probeScriptPath)}`,
    `AG_STATUS_FILE=${shQuote(statusFilePath)}`,
    `AG_PROXY_URL=${shQuote(proxySpec.proxyUrl)}`,
    `AG_ENTRY=${shQuote(entryName)}`,
    'if [ -f "$AG_PROBE_SCRIPT" ]; then',
    '  if [ -x "$TARGET_BIN" ]; then',
    '    AG_PROBE_RC=0',
    '    ELECTRON_RUN_AS_NODE=1 "$TARGET_BIN" "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --status-file "$AG_STATUS_FILE" --entry "$AG_ENTRY" >/dev/null 2>&1 || AG_PROBE_RC=$?',
    '  fi',
    '  if [ "$AG_PROBE_RC" -ne 0 ] && [ "$AG_PROBE_RC" -ne 2 ] && command -v node >/dev/null 2>&1; then',
    '    AG_PROBE_RC=0',
    '    node "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --status-file "$AG_STATUS_FILE" --entry "$AG_ENTRY" >/dev/null 2>&1 || AG_PROBE_RC=$?',
    '  fi',
    '  if [ "$AG_PROBE_RC" -eq 0 ]; then',
    '    AG_PROXY_USE=1',
    '  fi',
    'fi',
    'if [ "$AG_PROXY_USE" = "1" ]; then',
    `  export HTTP_PROXY=${shQuote(proxySpec.proxyUrl)}`,
    `  export HTTPS_PROXY=${shQuote(proxySpec.proxyUrl)}`,
    `  export ALL_PROXY=${shQuote(proxySpec.proxyUrl)}`,
    `  export http_proxy=${shQuote(proxySpec.proxyUrl)}`,
    `  export https_proxy=${shQuote(proxySpec.proxyUrl)}`,
    `  export all_proxy=${shQuote(proxySpec.proxyUrl)}`,
    ...(proxySpec.envNoProxy ? [
      `  export NO_PROXY=${shQuote(proxySpec.envNoProxy)}`,
      `  export no_proxy=${shQuote(proxySpec.envNoProxy)}`
    ] : []),
    '  export NODE_USE_ENV_PROXY=1',
    '  export AG_METER_NO_TUN_LAUNCH=1',
    '  unset AG_METER_PROXY_BYPASSED AG_METER_PROXY_BYPASS_REASON',
    'else',
    '  if [ "${AG_METER_NO_TUN_LAUNCH:-}" = "1" ]; then',
    `    unset ${MANAGED_PROXY_ENV_KEYS.join(' ')}`,
    '  fi',
    '  export AG_METER_PROXY_BYPASSED=1',
    '  if [ "$AG_PROBE_RC" -ne 2 ]; then export AG_METER_PROXY_BYPASS_REASON=proxy_probe_unavailable; fi',
    'fi'
  ];
  return lines;
}

function ensureWindowsProxyLauncherFiles(options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const exePath = resolveDesktopExecutable({ ...options, platform: 'win32' });
  const cdpMode = resolveCdpMode(options);
  const proxySpec = options.proxySpec || resolveEffectiveProxyLaunchSpec({ ...options, stateDir });
  const launcherDir = path.join(stateDir, 'launchers');
  fs.mkdirSync(launcherDir, { recursive: true });

  const configPath = path.join(launcherDir, 'launch-config.json');
  const recordsPath = path.join(launcherDir, WINDOWS_SHORTCUT_RECORDS_NAME);
  const runnerPath = path.join(launcherDir, WINDOWS_PROXY_RUNNER_NAME);
  const vbsPath = path.join(launcherDir, WINDOWS_PROXY_WRAPPER_NAME);
  const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
  const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');

  const prevLaunchConfig = readLauncherJsonCached(configPath, { ...options, platform: 'win32' });
  const cdpEnabled = cdpMode === 'preserve'
    ? Boolean(prevLaunchConfig?.cdpEnabled)
    : (cdpMode === 'enable');

  const launchConfig = {
    version: 3,
    execPath: exePath,
    cdpMode,
    cdpEnabled,
    proxyEnabled: Boolean(proxySpec.enabled),
    proxyUrl: proxySpec.proxyUrl || '',
    chromiumBypass: proxySpec.chromiumBypass || '',
    envNoProxy: proxySpec.envNoProxy || '',
    probeScriptPath,
    statusFilePath,
    probeMaxWaitMs: 5000,
    updatedAt: new Date().toISOString()
  };
  atomicWriteLauncherJsonSync(configPath, launchConfig, options);
  invalidateLauncherConfigCache(configPath, 'win32');
  if (!fs.existsSync(recordsPath)) {
    atomicWriteLauncherFileSync(recordsPath, '{}\n', options);
    invalidateLauncherConfigCache(recordsPath, 'win32');
  }

  const runnerCode = [
    "import { spawn, spawnSync } from 'node:child_process';",
    "import { randomBytes } from 'node:crypto';",
    "import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';",
    "import { basename, dirname, join } from 'node:path';",
    "import { fileURLToPath } from 'node:url';",
    '',
    'function splitArgString(raw) {',
    '  const out = [];',
    '  const s = String(raw || "").trim();',
    '  let cur = "";',
    '  let quote = "";',
    '  for (let i = 0; i < s.length; i++) {',
    '    const ch = s[i];',
    '    if (quote) {',
    '      if (ch === quote) { quote = ""; } else { cur += ch; }',
    '    } else if (ch === "\\"" || ch === "\'") {',
    '      quote = ch;',
    '    } else if (/\\s/.test(ch)) {',
    '      if (cur) { out.push(cur); cur = ""; }',
    '    } else {',
    '      cur += ch;',
    '    }',
    '  }',
    '  if (cur) out.push(cur);',
    '  return out;',
    '}',
    '',
    'function stripManagedDebugArgs(list) {',
    '  const out = [];',
    '  for (let i = 0; i < list.length; i++) {',
    '    const tok = String(list[i] ?? "");',
    '    if (/^--remote-debugging-port=(?:"0"|\'0\'|0)$/i.test(tok)) continue;',
    '    if (/^--remote-debugging-port$/i.test(tok) && /^(?:"0"|\'0\'|0)$/.test(String(list[i + 1] ?? ""))) {',
    '      i += 1;',
    '      continue;',
    '    }',
    '    out.push(tok);',
    '  }',
    '  return out;',
    '}',
    '',
    'function stripProxyArgs(list) {',
    '  const out = [];',
    '  for (let i = 0; i < list.length; i++) {',
    '    const tok = String(list[i] ?? "");',
    '    if (/^--proxy-server=/i.test(tok) || /^--proxy-bypass-list=/i.test(tok)) continue;',
    '    if (/^--proxy-server$/i.test(tok) || /^--proxy-bypass-list$/i.test(tok)) {',
    '      if (i + 1 < list.length) i += 1;',
    '      continue;',
    '    }',
    '    out.push(tok);',
    '  }',
    '  return out;',
    '}',
    '',
    'function isExistingDirectory(dirPath) {',
    '  if (!dirPath || typeof dirPath !== "string") return false;',
    '  const trimmed = dirPath.trim();',
    '  if (!trimmed) return false;',
    '  try { return existsSync(trimmed) && statSync(trimmed).isDirectory(); } catch { return false; }',
    '}',
    '',
    'function resolveSafeWorkingDirectory(candidateDir, exePath) {',
    '  if (isExistingDirectory(candidateDir)) return candidateDir.trim();',
    '  const exeDir = exePath ? dirname(String(exePath)) : "";',
    '  if (isExistingDirectory(exeDir)) return exeDir;',
    '  return undefined;',
    '}',
    '',
    'function redactProxyUrlForStatus(raw) {',
    '  try {',
    '    const u = new URL(String(raw || "").trim());',
    '    u.username = "";',
    '    u.password = "";',
    '    return u.toString().replace(/\\/$/, "");',
    '  } catch {',
    '    return String(raw || "").replace(/\\/\\/[^/@\\s]+@/, "//").trim();',
    '  }',
    '}',
    '',
    'function writeFallbackStatus(statusFile, proxyUrl, reason) {',
    '  if (!statusFile) return;',
    '  const dir = dirname(statusFile);',
    '  const rand = randomBytes(6).toString("hex");',
    '  const tmp = join(dir, "." + basename(statusFile) + "." + process.pid + "." + Date.now() + "." + rand + ".tmp");',
    '  let tmpWritten = false;',
    '  let renamed = false;',
    '  try {',
    '    mkdirSync(dir, { recursive: true });',
    '    writeFileSync(tmp, JSON.stringify({ ts: Date.now(), bypassed: true, reason, proxyUrlRedacted: redactProxyUrlForStatus(proxyUrl), suggestedProxyUrl: null, entry: "windows-runner", elapsedMs: 0, attempts: 1 }, null, 2) + "\\n", "utf8");',
    '    tmpWritten = true;',
    '    for (let attempt = 0; attempt < 6; attempt += 1) {',
    '      try {',
    '        renameSync(tmp, statusFile);',
    '        renamed = true;',
    '        break;',
    '      } catch (err) {',
    '        const code = String(err && err.code || "");',
    '        if ((code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") || attempt >= 5) throw err;',
    '        const until = Date.now() + 25 * (attempt + 1);',
    '        while (Date.now() < until) {}',
    '      }',
    '    }',
    '  } catch {}',
    '  finally {',
    '    if (tmpWritten && !renamed) {',
    '      try { unlinkSync(tmp); } catch {}',
    '    }',
    '  }',
    '}',
    '',
    'const dir = dirname(fileURLToPath(import.meta.url));',
    "const cfg = JSON.parse(readFileSync(join(dir, 'launch-config.json'), 'utf8'));",
    "const recPath = join(dir, 'shortcut-records.json');",
    'let records = {};',
    'try { if (existsSync(recPath)) records = JSON.parse(readFileSync(recPath, "utf8").replace(/^\\uFEFF/, "")) || {}; } catch {}',
    'const rawArgv = process.argv.slice(2);',
    'let shortcutId = "";',
    'const passArgs = [];',
    'for (const a of rawArgv) {',
    '  if (a.startsWith("--ag-shortcut-id=")) { shortcutId = a.slice("--ag-shortcut-id=".length).trim(); continue; }',
    '  passArgs.push(a);',
    '}',
    'const rec = (shortcutId && records[shortcutId] && typeof records[shortcutId] === "object") ? records[shortcutId] : null;',
    'function parseLegacyOrigValue(raw) {',
    '  const tokens = splitArgString(raw);',
    '  if (!tokens.length) return { exe: "", args: [] };',
    '  return { exe: tokens[0], args: tokens.slice(1) };',
    '}',
    'const legacyParsed = (rec && !rec.targetPath && rec.origValue) ? parseLegacyOrigValue(rec.origValue) : null;',
    'const targetExe = (rec && rec.targetPath) ? rec.targetPath : ((legacyParsed && legacyParsed.exe) ? legacyParsed.exe : cfg.execPath);',
    'const savedArgs = (rec && typeof rec.arguments === "string" && rec.arguments.trim()) ? splitArgString(rec.arguments) : (legacyParsed ? legacyParsed.args : []);',
    'const combinedBase = [...savedArgs, ...passArgs];',
    "const cdpMode = (cfg.cdpMode === 'preserve' || cfg.cdpMode === 'enable' || cfg.cdpMode === 'disable') ? cfg.cdpMode : (cfg.cdpEnabled ? 'enable' : 'disable');",
    'let effectivePassArgs = [...passArgs];',
    'let args = [...savedArgs];',
    "if (cdpMode === 'disable') {",
    '  args = stripManagedDebugArgs(args);',
    '  effectivePassArgs = stripManagedDebugArgs(effectivePassArgs);',
    "} else if (cdpMode === 'enable') {",
    "  if (!combinedBase.some(a => /^--remote-debugging-port(?:=|$)/i.test(a))) args.push('--remote-debugging-port=0');",
    "} else if (cdpMode === 'preserve') {",
    '  if (rec && rec.hadManagedCdp === false) {',
    '    args = stripManagedDebugArgs(args);',
    '    effectivePassArgs = stripManagedDebugArgs(effectivePassArgs);',
    '  } else {',
    '    const hasDebugInBase = combinedBase.some(a => /^--remote-debugging-port(?:=|$)/i.test(a));',
    '    if (!hasDebugInBase) {',
    "      if (rec && rec.hadManagedCdp === true) args.push('--remote-debugging-port=0');",
    "      else if ((!rec || typeof rec.hadManagedCdp !== 'boolean') && cfg.cdpEnabled) args.push('--remote-debugging-port=0');",
    '    }',
    '  }',
    '}',
    'const env = { ...process.env };',
    "for (const k of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE', 'NODE_UNIQUE_ID']) {",
    '  for (const ek of Object.keys(env)) { if (ek.toLowerCase() === k.toLowerCase()) delete env[ek]; }',
    '}',
    'let useProxy = false;',
    'let bypassReason = "";',
    'if (cfg.proxyEnabled && cfg.proxyUrl) {',
    '  const probeScript = typeof cfg.probeScriptPath === "string" ? cfg.probeScriptPath : "";',
    '  const statusFile = typeof cfg.statusFilePath === "string" ? cfg.statusFilePath : "";',
    '  if (probeScript && existsSync(probeScript)) {',
    '    try {',
    '      const probeEnv = { ...env };',
    '      if (!/node(?:\\.exe)?$/i.test(process.execPath)) probeEnv.ELECTRON_RUN_AS_NODE = "1";',
    '      const maxWait = String(Number(cfg.probeMaxWaitMs) > 0 ? Math.min(5000, Number(cfg.probeMaxWaitMs)) : 5000);',
    '      const probeArgs = [probeScript, "--url", cfg.proxyUrl, "--max-wait", maxWait, "--entry", "windows-runner"];',
    '      if (statusFile) probeArgs.push("--status-file", statusFile);',
    '      const pr = spawnSync(process.execPath, probeArgs, { encoding: "utf8", timeout: 7000, windowsHide: true, env: probeEnv });',
    '      if (pr && pr.status === 0) {',
    '        useProxy = true;',
    '      } else {',
    '        let parsed = null;',
    '        try { parsed = JSON.parse(String(pr?.stdout || "").trim()); } catch {}',
    '        bypassReason = (parsed && parsed.reason) ? String(parsed.reason) : (pr?.status === 2 ? "proxy_port_unreachable" : "proxy_probe_unavailable");',
    '        if (pr?.status !== 2) writeFallbackStatus(statusFile, cfg.proxyUrl, bypassReason);',
    '      }',
    '    } catch {',
    '      bypassReason = "proxy_probe_unavailable";',
    '      writeFallbackStatus(statusFile, cfg.proxyUrl, bypassReason);',
    '    }',
    '  } else {',
    '    bypassReason = "proxy_probe_unavailable";',
    '    writeFallbackStatus(statusFile, cfg.proxyUrl, bypassReason);',
    '  }',
    '}',
    'if (cfg.proxyEnabled && cfg.proxyUrl && useProxy) {',
    "  for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {",
    '    env[k] = cfg.proxyUrl;',
    '  }',
    '  if (cfg.envNoProxy) {',
    '    env.NO_PROXY = cfg.envNoProxy;',
    '    env.no_proxy = cfg.envNoProxy;',
    '  }',
    "  env.NODE_USE_ENV_PROXY = '1';",
    "  env.AG_METER_NO_TUN_LAUNCH = '1';",
    '  delete env.AG_METER_PROXY_BYPASSED;',
    '  delete env.AG_METER_PROXY_BYPASS_REASON;',
    "  if (!combinedBase.some(a => /^--proxy-server=/i.test(a))) args.push('--proxy-server=' + cfg.proxyUrl);",
    "  if (cfg.chromiumBypass && !combinedBase.some(a => /^--proxy-bypass-list=/i.test(a))) {",
    "    args.push('--proxy-bypass-list=' + cfg.chromiumBypass);",
    '  }',
    '} else {',
    '  args = stripProxyArgs(args);',
    '  effectivePassArgs = stripProxyArgs(effectivePassArgs);',
    "  if (env.AG_METER_NO_TUN_LAUNCH === '1') {",
    "    const managed = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'node_use_env_proxy', 'ag_meter_no_tun_launch']);",
    '    for (const k of Object.keys(env)) { if (managed.has(k.toLowerCase())) delete env[k]; }',
    '  }',
    '  if (cfg.proxyEnabled && cfg.proxyUrl) {',
    "    env.AG_METER_PROXY_BYPASSED = '1';",
    '    if (bypassReason) env.AG_METER_PROXY_BYPASS_REASON = bypassReason;',
    '  } else {',
    '    delete env.AG_METER_PROXY_BYPASSED;',
    '    delete env.AG_METER_PROXY_BYPASS_REASON;',
    '  }',
    '}',
    'args.push(...effectivePassArgs);',
    'const safeCwd = resolveSafeWorkingDirectory(rec && rec.workingDirectory, targetExe);',
    'const child = spawn(targetExe, args, { detached: true, stdio: "ignore", env, windowsHide: false, cwd: safeCwd });',
    'child.on("error", () => {});',
    'child.unref();'
  ].join('\n');
  fs.writeFileSync(runnerPath, runnerCode, 'utf8');

  const runtimeInfo = resolveWindowsRunnerRuntime(exePath, options);
  const vbsLines = [
    'Option Explicit',
    'Dim shell, args, i, extra, cmd, rtExe, runnerPath',
    'Set shell = CreateObject("WScript.Shell")',
    runtimeInfo.useElectronAsNode ? 'shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = "1"' : '',
    `rtExe = ${toVbsAsciiExpr(runtimeInfo.runtimeExe)}`,
    `runnerPath = ${toVbsAsciiExpr(runnerPath)}`,
    'extra = ""',
    'Set args = WScript.Arguments',
    'For i = 0 To args.Count - 1',
    '  extra = extra & " """ & Replace(args(i), """", """""") & """"',
    'Next',
    'cmd = """" & rtExe & """ """ & runnerPath & """" & extra',
    'shell.Run cmd, 0, False'
  ].filter(Boolean);
  fs.writeFileSync(vbsPath, vbsLines.join('\r\n') + '\r\n', 'utf8');
  invalidateLauncherConfigCache(runnerPath, 'win32');
  invalidateLauncherConfigCache(vbsPath, 'win32');

  return { launcherDir, configPath, recordsPath, runnerPath, vbsPath, probeScriptPath, statusFilePath, execPath: exePath };
}

function patchWindowsCommandString(rawValue, { cdpEnabled = true, isProtocol = false } = {}) {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return { matched: false, changed: false, configured: false, value: raw };
  const m = raw.match(/^\s*(?:"([^"]+)"|([^\s"]+))([\s\S]*)$/);
  if (!m) return { matched: false, changed: false, configured: false, value: raw };
  const exePath = String(m[1] || m[2] || '').trim();
  const exeLeaf = exePath.split(/[\\/]/).pop() || '';
  if (exeLeaf.toLowerCase() !== 'antigravity.exe') {
    return { matched: false, changed: false, configured: false, value: raw };
  }
  const quotedExe = m[1] ? `"${exePath}"` : (/\s/.test(exePath) ? `"${exePath}"` : exePath);
  const rest = String(m[3] || '').trim();
  if (cdpEnabled) {
    if (REMOTE_DEBUG_ANY_RE.test(rest)) {
      return { matched: true, changed: false, configured: true, value: raw };
    }
    const nextValue = isProtocol
      ? (rest ? `${quotedExe} ${REMOTE_DEBUG_FLAG} ${rest}` : `${quotedExe} ${REMOTE_DEBUG_FLAG}`)
      : (rest ? `${quotedExe} ${rest} ${REMOTE_DEBUG_FLAG}` : `${quotedExe} ${REMOTE_DEBUG_FLAG}`);
    return { matched: true, changed: nextValue !== raw, configured: true, value: nextValue };
  }
  const stripped = ensureDebugFlagInArgs(rest, { enabled: false });
  const nextValue = stripped.args ? `${quotedExe} ${stripped.args}` : quotedExe;
  return { matched: true, changed: nextValue !== raw, configured: stripped.configured, value: nextValue };
}

function patchWindowsRunRegistryMap(entries = {}, { cdpEnabled = true } = {}) {
  const updates = [];
  const configured = [];
  for (const [name, val] of Object.entries(entries || {})) {
    const res = patchWindowsCommandString(val, { cdpEnabled });
    if (!res.matched) continue;
    if (res.changed) updates.push({ name, value: res.value });
    if (res.configured) configured.push(name);
  }
  return { updates, configured };
}

function splitLinuxDesktopExec(rawExec) {
  const s = String(rawExec || '').trim();
  const tokens = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = ''; }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  const rest = tokens.slice(1);
  const fieldCodes = [];
  const userArgs = [];
  for (const tok of rest) {
    if (/^%[fFuUdDnNickvm]$/.test(tok)) fieldCodes.push(tok);
    else userArgs.push(tok);
  }
  return {
    exe: tokens[0] || '',
    userArgs,
    fieldCode: fieldCodes.length ? fieldCodes.join(' ') : '%U'
  };
}

function hasManagedCdpFlag(rawArgs) {
  REMOTE_DEBUG_MANAGED_RE.lastIndex = 0;
  return REMOTE_DEBUG_MANAGED_RE.test(String(rawArgs ?? ''));
}

function patchLinuxDesktopEntry(content, options = {}) {
  const {
    proxySpec = null,
    wrapperPath = '',
    originalExec = '',
    fallbackExec = '/usr/bin/antigravity %U',
    hadManagedCdp,
    legacyCdpEnabled = false
  } = options;
  const cdpMode = resolveCdpMode(options);
  const cdpEnabled = cdpMode === 'enable';
  const lines = String(content || '').split(/\r?\n/);
  let changed = false;
  let matchedTarget = false;
  let capturedOriginalExec = '';
  let resolvedHadManagedCdp = typeof hadManagedCdp === 'boolean' ? hadManagedCdp : undefined;
  const out = lines.map((line) => {
    if (!/^\s*Exec\s*=/i.test(line)) return line;
    const eqIdx = line.indexOf('=');
    const prefix = line.slice(0, eqIdx + 1);
    const cmd = line.slice(eqIdx + 1).trim();
    const isTarget = /antigravity/i.test(cmd) || (wrapperPath && cmd.includes(LINUX_PROXY_WRAPPER_NAME)) || cmd.includes(LINUX_PROXY_WRAPPER_NAME);
    if (!isTarget) return line;
    matchedTarget = true;

    const wasWrapped = cmd.includes(LINUX_PROXY_WRAPPER_NAME);
    if (proxySpec && proxySpec.enabled && wrapperPath) {
      if (!wasWrapped && !capturedOriginalExec) {
        capturedOriginalExec = stripManagedProxyArgs(cmd);
      }
      const baseExec = capturedOriginalExec || originalExec || (wasWrapped ? '' : cmd);
      const wantManagedCdp = cdpMode === 'enable'
        ? true
        : (cdpMode === 'disable'
          ? false
          : (typeof hadManagedCdp === 'boolean'
            ? hadManagedCdp
            : (hasManagedCdpFlag(baseExec || cmd) || Boolean(legacyCdpEnabled))));
      resolvedHadManagedCdp = wantManagedCdp;

      const parsedBase = splitLinuxDesktopExec(baseExec || cmd);
      const preservedArgs = parsedBase.userArgs.filter((a) => !/^--remote-debugging-port=(?:"0"|'0'|0)$/i.test(a));
      const hasCustomPort = preservedArgs.some((a) => /^--remote-debugging-port(?:=|$)/i.test(a));
      const finalArgs = [...preservedArgs];
      if (!hasCustomPort && wantManagedCdp) {
        finalArgs.push(REMOTE_DEBUG_FLAG);
      }
      const quoteArg = (a) => (/\s/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
      const argsPart = finalArgs.map(quoteArg).join(' ');
      const nextLine = argsPart
        ? `${prefix}"${wrapperPath}" ${argsPart} ${parsedBase.fieldCode}`
        : `${prefix}"${wrapperPath}" ${parsedBase.fieldCode}`;
      if (nextLine !== line) changed = true;
      return nextLine;
    }

    let cleaned = cmd;
    if (cdpMode === 'preserve') {
      if (!wasWrapped) return line;
      cleaned = String(originalExec || fallbackExec || '/usr/bin/antigravity %U').trim();
      const wantManagedCdp = typeof hadManagedCdp === 'boolean'
        ? hadManagedCdp
        : (Boolean(legacyCdpEnabled) || hasManagedCdpFlag(cleaned) || hasManagedCdpFlag(cmd));
      resolvedHadManagedCdp = wantManagedCdp;
      let restored = cleaned;
      if (wantManagedCdp) {
        if (!REMOTE_DEBUG_ANY_RE.test(cleaned)) {
          restored = ensureDebugFlagInArgs(cleaned, { enabled: true }).args;
        }
      } else {
        restored = ensureDebugFlagInArgs(cleaned, { enabled: false }).args;
      }
      const nextLine = `${prefix}${restored}`;
      if (nextLine !== line) changed = true;
      return nextLine;
    }
    if (wasWrapped) {
      cleaned = String(originalExec || fallbackExec || '/usr/bin/antigravity %U').trim();
    }
    resolvedHadManagedCdp = cdpEnabled;
    const patched = ensureDebugFlagInArgs(cleaned, { enabled: cdpEnabled });
    const nextLine = `${prefix}${patched.args}`;
    if (nextLine !== line) changed = true;
    return nextLine;
  });
  return {
    changed,
    matchedTarget,
    capturedOriginalExec,
    hadManagedCdp: resolvedHadManagedCdp,
    content: out.join('\n')
  };
}

function resolveNativeMacLauncherAppPath(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const baseDir = options.macLauncherDir || path.join(homeDir, 'Applications');
  return path.join(baseDir, MAC_NATIVE_LAUNCHER_NAME);
}

function installNativeMacLauncherApp(options = {}) {
  const appPath = resolveNativeMacLauncherAppPath(options);
  const stateDir = options.stateDir || getStateDir();
  const execPath = resolveDesktopExecutable({ ...options, platform: 'darwin' });
  const cdpEnabled = options.cdpEnabled !== false;
  const proxySpec = options.proxySpec || resolveEffectiveProxyLaunchSpec({ ...options, stateDir });

  const launcherDir = path.join(stateDir, 'launchers');
  fs.mkdirSync(launcherDir, { recursive: true });
  const configPath = path.join(launcherDir, 'mac-launch-config.json');
  const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
  const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
  atomicWriteLauncherJsonSync(configPath, {
    version: 2,
    execPath,
    cdpEnabled,
    proxyEnabled: Boolean(proxySpec.enabled),
    proxyUrl: proxySpec.proxyUrl || '',
    chromiumBypass: proxySpec.chromiumBypass || '',
    envNoProxy: proxySpec.envNoProxy || '',
    probeScriptPath,
    statusFilePath,
    updatedAt: new Date().toISOString()
  }, options);
  invalidateLauncherConfigCache(configPath, 'darwin');

  const contentsDir = path.join(appPath, 'Contents');
  const macOsDir = path.join(contentsDir, 'MacOS');
  const resourcesDir = path.join(contentsDir, 'Resources');
  fs.mkdirSync(macOsDir, { recursive: true });
  fs.mkdirSync(resourcesDir, { recursive: true });

  const bundleVersion = String(options.version || PROJECT_VERSION || '1.0.60').trim();
  const plist = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>CFBundleDevelopmentRegion</key><string>en</string>',
    '  <key>CFBundleExecutable</key><string>launch</string>',
    `  <key>CFBundleIdentifier</key><string>${MAC_NATIVE_BUNDLE_ID}</string>`,
    '  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>',
    '  <key>CFBundleName</key><string>Antigravity (Context Viewer)</string>',
    '  <key>CFBundlePackageType</key><string>APPL</string>',
    `  <key>CFBundleShortVersionString</key><string>${bundleVersion}</string>`,
    `  <key>CFBundleVersion</key><string>${bundleVersion}</string>`,
    '  <key>CFBundleIconFile</key><string>AppIcon</string>',
    '  <key>LSUIElement</key><true/>',
    '</dict>',
    '</plist>',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(contentsDir, 'Info.plist'), plist, 'utf8');

  const shQuote = (s) => `'${String(s || '').replace(/'/g, `'\\''`)}'`;
  const baseLaunchArgs = buildDesktopLaunchArgs({ cdpEnabled, proxySpec: { enabled: false } });
  const fullLaunchArgs = buildDesktopLaunchArgs({ cdpEnabled, proxySpec });
  let scriptLines;
  if (proxySpec.enabled && proxySpec.proxyUrl) {
    scriptLines = [
      '#!/bin/sh',
      'set -e',
      `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
      `TARGET_BIN=${shQuote(execPath)}`,
      'if [ ! -x "$TARGET_BIN" ]; then',
      '  TARGET_BIN="/Applications/Antigravity.app/Contents/MacOS/Antigravity"',
      'fi',
      ...buildPosixProxyProbeLines({
        shQuote,
        proxySpec,
        probeScriptPath,
        statusFilePath,
        entryName: 'macos-launcher'
      }),
      `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
      'if [ "$AG_PROXY_USE" = "1" ]; then',
      `  exec "$TARGET_BIN"${fullLaunchArgs.length ? ' ' + fullLaunchArgs.map(shQuote).join(' ') : ''} "$@"`,
      'else',
      '  set -- "$@"; AG_CNT=$#; AG_IDX=0',
      '  while [ "$AG_IDX" -lt "$AG_CNT" ]; do',
      '    AG_ARG="$1"; shift; AG_IDX=$((AG_IDX + 1))',
      '    case "$AG_ARG" in',
      '      --[p]roxy-server=*|--[p]roxy-bypass-list=*) continue ;;',
      ...(!cdpEnabled ? ['      --[r]emote-debugging-port=0|--[r]emote-debugging-port="0"|--[r]emote-debugging-port=\'0\') continue ;;'] : []),
      '    esac',
      '    set -- "$@" "$AG_ARG"',
      '  done',
      `  exec "$TARGET_BIN"${baseLaunchArgs.length ? ' ' + baseLaunchArgs.map(shQuote).join(' ') : ''} "$@"`,
      'fi',
      ''
    ];
  } else {
    scriptLines = [
      '#!/bin/sh',
      'set -e',
      `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
      `TARGET_BIN=${shQuote(execPath)}`,
      'if [ ! -x "$TARGET_BIN" ]; then',
      '  TARGET_BIN="/Applications/Antigravity.app/Contents/MacOS/Antigravity"',
      'fi',
      'if [ "${AG_METER_NO_TUN_LAUNCH:-}" = "1" ]; then',
      `  unset ${MANAGED_PROXY_ENV_KEYS.join(' ')}`,
      'fi',
      'set -- "$@"; AG_CNT=$#; AG_IDX=0',
      'while [ "$AG_IDX" -lt "$AG_CNT" ]; do',
      '  AG_ARG="$1"; shift; AG_IDX=$((AG_IDX + 1))',
      '  case "$AG_ARG" in',
      '    --[p]roxy-server=*|--[p]roxy-bypass-list=*) continue ;;',
      ...(!cdpEnabled ? ['    --[r]emote-debugging-port=0|--[r]emote-debugging-port="0"|--[r]emote-debugging-port=\'0\') continue ;;'] : []),
      '  esac',
      '  set -- "$@" "$AG_ARG"',
      'done',
      `exec "$TARGET_BIN"${baseLaunchArgs.length ? ' ' + baseLaunchArgs.map(shQuote).join(' ') : ''} "$@"`,
      ''
    ];
  }
  const launchArgs = fullLaunchArgs;
  const scriptContent = scriptLines.join('\n');
  const scriptPath = path.join(macOsDir, 'launch');
  cleanupManagedMacLauncherEntries(macOsDir, 'launch');
  const codeSigDir = path.join(contentsDir, '_CodeSignature');
  try {
    if (fs.existsSync(codeSigDir)) fs.rmSync(codeSigDir, { recursive: true, force: true });
  } catch { }
  fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });
  invalidateLauncherConfigCache(scriptPath, 'darwin');
  try { fs.chmodSync(scriptPath, 0o755); } catch { }

  const targetIconPath = path.join(resourcesDir, 'AppIcon.icns');
  const hadIconBefore = fs.existsSync(targetIconPath);
  let iconCopied = false;
  try {
    const hostResourcesDir = path.resolve(path.dirname(execPath), '..', 'Resources');
    const iconCandidates = Array.from(new Set([
      path.join(hostResourcesDir, 'icon.icns'),
      path.join(hostResourcesDir, 'electron.icns'),
      path.join(hostResourcesDir, 'AppIcon.icns'),
      '/Applications/Antigravity.app/Contents/Resources/icon.icns',
      '/Applications/Antigravity.app/Contents/Resources/electron.icns',
      '/Applications/Antigravity.app/Contents/Resources/AppIcon.icns'
    ]));
    for (const cand of iconCandidates) {
      if (fs.existsSync(cand)) {
        fs.copyFileSync(cand, targetIconPath);
        iconCopied = true;
        break;
      }
    }
  } catch { }

  const execMacTool = typeof options._execFileSync === 'function'
    ? options._execFileSync
    : ((file, args, opts) => spawnSync(file, args, opts));

  const runMacSignCmd = (file, args, timeoutMs = 10000) => {
    const res = execMacTool(file, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
      windowsHide: true
    });
    if (res && typeof res === 'object' && typeof res.status === 'number' && res.status !== 0) {
      const err = new Error(String(res.stderr || res.stdout || `${file} exited with ${res.status}`).trim());
      err.stderr = res.stderr;
      throw err;
    }
    if (res && typeof res === 'object' && res.error) {
      throw res.error;
    }
    return res;
  };

  let signed = false;
  let signRecovered = false;
  let signWarning = null;
  if (options.sign !== false && (process.platform === 'darwin' || typeof options._execFileSync === 'function')) {
    try { runMacSignCmd('xattr', ['-dr', 'com.apple.quarantine', appPath], 5000); } catch { }
    try {
      runMacSignCmd('codesign', ['--force', '--sign', '-', appPath], 10000);
      signed = true;
    } catch (err) {
      const errMsg = String(err?.stderr || err?.message || err || '').trim();
      if (/detritus|resource fork|finder information|subcomponent|sealed resource/i.test(errMsg)) {
        try { runMacSignCmd('xattr', ['-cr', appPath], 5000); } catch { }
        try {
          runMacSignCmd('codesign', ['--force', '--sign', '-', appPath], 10000);
          signed = true;
          signRecovered = true;
        } catch (retryErr) {
          signWarning = String(retryErr?.stderr || retryErr?.message || retryErr || errMsg).trim();
        }
      } else {
        signWarning = errMsg;
      }
    }
  }

  if (iconCopied && !hadIconBefore && ((process.platform === 'darwin' && process.env.AG_METER_TEST_MODE !== '1') || typeof options._execFileSync === 'function')) {
    try {
      execMacTool(
        '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
        ['-f', appPath],
        { stdio: 'ignore', timeout: 5000, windowsHide: true }
      );
    } catch { }
  }

  if (options.addToDock === true && process.platform === 'darwin') {
    try { addAppToMacDock(appPath); } catch { }
  }
  const legacyAppPath = path.join(path.dirname(appPath), MAC_LEGACY_NATIVE_LAUNCHER_NAME);
  if (legacyAppPath !== appPath && fs.existsSync(legacyAppPath)) {
    if (process.platform === 'darwin') {
      try { removeAppFromMacDock(legacyAppPath); } catch { }
    }
    try { fs.rmSync(legacyAppPath, { recursive: true, force: true }); } catch { }
  }

  return { ok: true, appPath, scriptPath, configPath, execPath, launchArgs, signed, signRecovered, signWarning };
}

function removeNativeMacLauncherApp(options = {}) {
  const appPath = resolveNativeMacLauncherAppPath(options);
  let removed = false;
  if (fs.existsSync(appPath)) {
    if (process.platform === 'darwin') {
      try { removeAppFromMacDock(appPath); } catch { }
    }
    invalidateLauncherConfigCache(path.join(appPath, 'Contents', 'MacOS', 'launch'), 'darwin');
    fs.rmSync(appPath, { recursive: true, force: true });
    removed = true;
  }
  const legacyAppPath = path.join(path.dirname(appPath), MAC_LEGACY_NATIVE_LAUNCHER_NAME);
  if (legacyAppPath !== appPath && fs.existsSync(legacyAppPath)) {
    if (process.platform === 'darwin') {
      try { removeAppFromMacDock(legacyAppPath); } catch { }
    }
    fs.rmSync(legacyAppPath, { recursive: true, force: true });
    removed = true;
  }
  try {
    removeMacDockLauncher({
      homeDir: options.homeDir,
      platform: 'darwin',
      outDir: options.macLauncherDir,
      allowNonIsolatedInTest: options.allowInTest === true
    });
  } catch { }
  return { ok: true, removed, appPath };
}

function buildWindowsShortcutPatchPsScript() {
  return `
$ErrorActionPreference = 'Stop'
$cdpMode = [string]$env:AG_LAUNCHER_CDP_MODE
if ($cdpMode -ne 'enable' -and $cdpMode -ne 'disable' -and $cdpMode -ne 'preserve') {
  $cdpMode = if ($env:AG_LAUNCHER_CDP_ENABLE -eq '1') { 'enable' } else { 'disable' }
}
$cdpEnable = ($cdpMode -eq 'enable')
$legacyCdpEnable = ($env:AG_LAUNCHER_LEGACY_CDP_ENABLE -eq '1')
$proxyEnable = ($env:AG_LAUNCHER_PROXY_ENABLE -eq '1')
$proxyVbs = [string]$env:AG_LAUNCHER_PROXY_VBS
$recordsPath = [string]$env:AG_LAUNCHER_RECORDS_PATH
$targetExeFallback = [string]$env:AG_LAUNCHER_TARGET_EXE
$extraScanDirsRaw = [string]$env:AG_LAUNCHER_EXTRA_SCAN_DIRS
$skipDefaultScanDirs = ($env:AG_LAUNCHER_SKIP_DEFAULT_SCAN_DIRS -eq '1')
$skipIconRefresh = ($env:AG_LAUNCHER_SKIP_ICON_REFRESH -eq '1' -or $env:AG_METER_TEST_MODE -eq '1' -or $env:NODE_ENV -eq 'test')

$badIconLeaves = @('wscript.exe', 'cscript.exe', 'cmd.exe', 'powershell.exe', 'pwsh.exe', 'conhost.exe')
$targetExeNorm = ''
$targetExeLeaf = ''
$targetExeDir = ''
if (-not [string]::IsNullOrWhiteSpace($targetExeFallback)) {
  try {
    $cleanTargetExe = $targetExeFallback.Trim().Trim('"').Trim()
    if ($cleanTargetExe) {
      $targetExeNorm = [System.IO.Path]::GetFullPath($cleanTargetExe)
      $targetExeLeaf = [System.IO.Path]::GetFileName($targetExeNorm)
      $targetExeDir = [System.IO.Path]::GetDirectoryName($targetExeNorm)
    }
  } catch {}
}

function Test-IsAntigravityExecutable([string]$candidatePath) {
  if ([string]::IsNullOrWhiteSpace($candidatePath)) { return $false }
  $cleanCand = $candidatePath.Trim().Trim('"').Trim()
  if (-not $cleanCand) { return $false }
  $leaf = ''
  try { $leaf = [System.IO.Path]::GetFileName($cleanCand) } catch { return $false }
  if ([string]::IsNullOrWhiteSpace($leaf)) { return $false }
  if ($badIconLeaves -contains $leaf.ToLowerInvariant()) { return $false }
  if ($leaf -ieq 'Antigravity.exe') { return $true }
  if ($targetExeNorm) {
    try {
      if ([System.IO.Path]::GetFullPath($cleanCand) -ieq $targetExeNorm) { return $true }
    } catch {}
  }
  if ($targetExeLeaf -and ($badIconLeaves -notcontains $targetExeLeaf.ToLowerInvariant()) -and ($leaf -ieq $targetExeLeaf)) {
    return $true
  }
  return $false
}

function Get-ShortcutIconFilePath([string]$rawIconLoc) {
  if ([string]::IsNullOrWhiteSpace($rawIconLoc)) { return '' }
  $val = $rawIconLoc.Trim()
  $lastComma = $val.LastIndexOf(',')
  if ($lastComma -ge 0) {
    $afterComma = $val.Substring($lastComma + 1).Trim()
    if ($lastComma -eq 0 -or $afterComma -match '^-?\\d*$') {
      $val = $val.Substring(0, $lastComma)
    } else {
      $candidateNoSplit = $val.Trim().Trim('"').Trim()
      $existsAsFull = $false
      if ($candidateNoSplit) {
        try { $existsAsFull = [bool](Test-Path -LiteralPath $candidateNoSplit -PathType Leaf) } catch {}
      }
      if (-not $existsAsFull) {
        $val = $val.Substring(0, $lastComma)
      }
    }
  }
  $iconPath = $val.Trim().Trim('"').Trim()
  if ([string]::IsNullOrWhiteSpace($iconPath)) { return '' }
  if ($iconPath.IndexOf('%') -ge 0) {
    try { $iconPath = [Environment]::ExpandEnvironmentVariables($iconPath) } catch {}
  }
  return $iconPath.Trim()
}

function Normalize-ShortcutIconLocation([string]$rawIconLoc) {
  if ([string]::IsNullOrWhiteSpace($rawIconLoc)) { return '' }
  $val = $rawIconLoc.Trim()
  $lastComma = $val.LastIndexOf(',')
  $iconPath = ''
  $iconIdx = '0'
  if ($lastComma -ge 0) {
    $afterComma = $val.Substring($lastComma + 1).Trim()
    if ($lastComma -eq 0 -or $afterComma -match '^-?\\d*$') {
      $iconPath = $val.Substring(0, $lastComma).Trim().Trim('"').Trim()
      if ($afterComma -ne '') { $iconIdx = $afterComma }
    } else {
      $iconPath = $val.Trim().Trim('"').Trim()
    }
  } else {
    $iconPath = $val.Trim().Trim('"').Trim()
  }
  if ([string]::IsNullOrWhiteSpace($iconPath)) { return '' }
  if ($iconPath.IndexOf('%') -ge 0) {
    try { $iconPath = [Environment]::ExpandEnvironmentVariables($iconPath) } catch {}
  }
  return ($iconPath.Trim().ToLowerInvariant() + ',' + $iconIdx)
}

function Test-ValidShortcutIconLocation([string]$rawIconLoc) {
  try {
    $iconPath = Get-ShortcutIconFilePath $rawIconLoc
    if ([string]::IsNullOrWhiteSpace($iconPath)) { return $false }
    $leafName = [System.IO.Path]::GetFileName($iconPath)
    if ([string]::IsNullOrWhiteSpace($leafName)) { return $false }
    if ($badIconLeaves -contains $leafName.ToLowerInvariant()) { return $false }
    return [bool](Test-Path -LiteralPath $iconPath -PathType Leaf)
  } catch {
    return $false
  }
}

function Resolve-RealAntigravityIconLocation($savedRec, [bool]$isDirect, [string]$target, $sc, [string]$fallbackExe) {
  $candidates = New-Object 'System.Collections.Generic.List[string]'
  if ($savedRec -and $savedRec.ContainsKey('targetPath') -and $savedRec['targetPath']) {
    $candidates.Add([string]$savedRec['targetPath'])
  }
  if ($isDirect -and $target) {
    $candidates.Add([string]$target)
  }
  if ($sc -and $sc.WorkingDirectory) {
    $scWorkDir = ([string]$sc.WorkingDirectory).Trim().Trim('"')
    if ($scWorkDir) {
      try { $candidates.Add((Join-Path $scWorkDir 'Antigravity.exe')) } catch {}
    }
  }
  if ($savedRec -and $savedRec.ContainsKey('workingDirectory') -and $savedRec['workingDirectory']) {
    $recWorkDir = ([string]$savedRec['workingDirectory']).Trim().Trim('"')
    if ($recWorkDir) {
      try { $candidates.Add((Join-Path $recWorkDir 'Antigravity.exe')) } catch {}
    }
  }
  if ($fallbackExe) {
    $candidates.Add([string]$fallbackExe)
  }
  if ($env:LOCALAPPDATA) {
    try { $candidates.Add((Join-Path $env:LOCALAPPDATA 'Programs\\Antigravity\\Antigravity.exe')) } catch {}
  }
  foreach ($cand in $candidates) {
    if ([string]::IsNullOrWhiteSpace($cand)) { continue }
    $cleanCand = $cand.Trim().Trim('"').Trim()
    if ([string]::IsNullOrWhiteSpace($cleanCand)) { continue }
    try {
      $candLeaf = [System.IO.Path]::GetFileName($cleanCand)
      if ([string]::IsNullOrWhiteSpace($candLeaf)) { continue }
      if ($badIconLeaves -contains $candLeaf.ToLowerInvariant()) { continue }
      if (Test-Path -LiteralPath $cleanCand -PathType Leaf) {
        return "$cleanCand,0"
      }
    } catch {}
  }
  return ''
}

function Write-Utf8Atomic([string]$targetPath, [string]$content) {
  if (-not $targetPath) { return }
  $dir = [System.IO.Path]::GetDirectoryName($targetPath)
  if ($dir -and -not (Test-Path -LiteralPath $dir -PathType Container)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  $leaf = [System.IO.Path]::GetFileName($targetPath)
  $rand = [System.Guid]::NewGuid().ToString('N').Substring(0, 12)
  $tmpPath = Join-Path $dir (".$leaf.$PID.$rand.tmp")
  $enc = New-Object System.Text.UTF8Encoding($false)
  $moved = $false
  try {
    [System.IO.File]::WriteAllText($tmpPath, $content, $enc)
    for ($attempt = 0; $attempt -lt 6; $attempt++) {
      try {
        Move-Item -LiteralPath $tmpPath -Destination $targetPath -Force -ErrorAction Stop
        $moved = $true
        break
      } catch {
        if ($attempt -ge 5) { throw }
        Start-Sleep -Milliseconds (25 * ($attempt + 1))
      }
    }
  } finally {
    if (-not $moved -and (Test-Path -LiteralPath $tmpPath -PathType Leaf)) {
      Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
    }
  }
}

$records = @{}
if ($recordsPath -and (Test-Path -LiteralPath $recordsPath)) {
  try {
    $rawJson = Get-Content -LiteralPath $recordsPath -Raw -Encoding UTF8
    if ($rawJson) {
      $obj = $rawJson | ConvertFrom-Json
      if ($obj) {
        foreach ($prop in $obj.PSObject.Properties) {
          $entry = @{}
          foreach ($field in @('lnkPath', 'targetPath', 'arguments', 'workingDirectory', 'iconLocation', 'origValue')) {
            if ($prop.Value.PSObject.Properties[$field] -and $null -ne $prop.Value.$field -and [string]$prop.Value.$field -ne '') {
              $entry[$field] = [string]$prop.Value.$field
            }
          }
          if ($prop.Value.PSObject.Properties['hadManagedCdp'] -and $null -ne $prop.Value.hadManagedCdp) {
            $entry['hadManagedCdp'] = [bool]$prop.Value.hadManagedCdp
          }
          $records[$prop.Name] = $entry
        }
      }
    }
  } catch {}
}
$recordsDirty = $false

function Get-ShortcutId([string]$p) {
  $sha = [System.Security.Cryptography.SHA1]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($p.ToLowerInvariant())
  $hash = $sha.ComputeHash($bytes)
  return ([System.BitConverter]::ToString($hash).Replace('-', '').ToLowerInvariant()).Substring(0, 12)
}

function Parse-RunCommand([string]$rawVal) {
  $trimmed = $rawVal.Trim()
  if (-not $trimmed) { return $null }
  $m = [regex]::Match($trimmed, '^\\s*(?:"([^"]+)"|([^\\s"]+))([\\s\\S]*)$')
  if (-not $m.Success) { return $null }
  $exe = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
  if (-not (Test-IsAntigravityExecutable $exe)) { return $null }
  $quoted = if ($m.Groups[1].Success -or $exe -match '\\s') { '"' + $exe + '"' } else { $exe }
  return @{ exe = $exe; quoted = $quoted; rest = $m.Groups[3].Value.Trim() }
}

$updated = New-Object 'System.Collections.Generic.List[string]'
$configured = New-Object 'System.Collections.Generic.List[string]'
$readOnly = New-Object 'System.Collections.Generic.List[string]'
$proxyWrapped = New-Object 'System.Collections.Generic.List[string]'
$iconRepaired = $false
$ws = $null

$scanDirs = New-Object 'System.Collections.Generic.List[object]'
$seenDirs = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

function Add-ScanDir([string]$dir, [bool]$isCommon, [bool]$includeSub) {
  if ([string]::IsNullOrWhiteSpace($dir)) { return }
  if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return }
  try { $norm = [System.IO.Path]::GetFullPath($dir).TrimEnd('\\') } catch { return }
  if ($seenDirs.Add($norm)) {
    $scanDirs.Add([pscustomobject]@{ Dir = $norm; IsCommon = $isCommon })
  }
  if ($includeSub) {
    foreach ($sub in @(Get-ChildItem -LiteralPath $norm -Directory -ErrorAction SilentlyContinue)) {
      if ($sub.Name -notmatch '(?i)antigravity') { continue }
      try { $sn = [System.IO.Path]::GetFullPath($sub.FullName).TrimEnd('\\') } catch { continue }
      if ($seenDirs.Add($sn)) {
        $scanDirs.Add([pscustomobject]@{ Dir = $sn; IsCommon = $isCommon })
      }
    }
  }
}

if (-not $skipDefaultScanDirs) {
  $zhDesktop = [string]::new([char[]]@(0x684C, 0x9762))
  Add-ScanDir ([Environment]::GetFolderPath('DesktopDirectory')) $false $false
  if ($env:USERPROFILE) {
    Add-ScanDir (Join-Path $env:USERPROFILE 'Desktop') $false $false
    Add-ScanDir (Join-Path $env:USERPROFILE $zhDesktop) $false $false
  }
  foreach ($od in @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial)) {
    if ($od) {
      Add-ScanDir (Join-Path $od 'Desktop') $false $false
      Add-ScanDir (Join-Path $od $zhDesktop) $false $false
    }
  }
  Add-ScanDir ([Environment]::GetFolderPath('Programs')) $false $true
  Add-ScanDir ([Environment]::GetFolderPath('StartMenu')) $false $false
  Add-ScanDir ([Environment]::GetFolderPath('Startup')) $false $false
  if ($env:APPDATA) {
    Add-ScanDir (Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar') $false $false
    Add-ScanDir (Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\StartMenu') $false $false
  }
  Add-ScanDir ([Environment]::GetFolderPath('CommonDesktopDirectory')) $true $false
  Add-ScanDir ([Environment]::GetFolderPath('CommonPrograms')) $true $true
}
if ($targetExeDir) {
  Add-ScanDir $targetExeDir $false $false
  try {
    $targetExeParent = [System.IO.Path]::GetDirectoryName($targetExeDir)
    if ($targetExeParent) {
      $parentLeaf = [System.IO.Path]::GetFileName($targetExeParent)
      if ($parentLeaf -and $parentLeaf -match '(?i)antigravity') {
        Add-ScanDir $targetExeParent $false $false
      }
    }
  } catch {}
}
if (-not [string]::IsNullOrWhiteSpace($extraScanDirsRaw)) {
  foreach ($rawExtraDir in ($extraScanDirsRaw -split ';')) {
    $trimmedExtra = $rawExtraDir.Trim()
    if ($trimmedExtra) { Add-ScanDir $trimmedExtra $false $false }
  }
}

$seenLnk = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
foreach ($spec in $scanDirs) {
  foreach ($item in @(Get-ChildItem -LiteralPath ([string]$spec.Dir) -Filter '*.lnk' -File -ErrorAction SilentlyContinue)) {
    if ($item.Length -lt 32 -or $item.Length -gt 65536) { continue }
    $lnkPath = [string]$item.FullName
    if (-not $seenLnk.Add($lnkPath)) { continue }
    try {
      $rawBytes = [System.IO.File]::ReadAllBytes($lnkPath)
      $u16 = [System.Text.Encoding]::Unicode.GetString($rawBytes)
      $u16Odd = if ($rawBytes.Length -gt 1) { [System.Text.Encoding]::Unicode.GetString($rawBytes, 1, $rawBytes.Length - 1) } else { '' }
      $lat = [System.Text.Encoding]::GetEncoding(28591).GetString($rawBytes)
      $hitsAgy = ($item.Name -match '(?i)antigravity' -or
                  $u16.IndexOf('antigravity', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                  $u16Odd.IndexOf('antigravity', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                  $lat.IndexOf('antigravity', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                  $u16.IndexOf('ag-context-meter-launch.vbs', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                  $u16Odd.IndexOf('ag-context-meter-launch.vbs', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                  $lat.IndexOf('ag-context-meter-launch.vbs', [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
      if (-not $hitsAgy -and $targetExeLeaf) {
        $hitsAgy = ($u16.IndexOf($targetExeLeaf, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                    $u16Odd.IndexOf($targetExeLeaf, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                    $lat.IndexOf($targetExeLeaf, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
      }
      if (-not $hitsAgy) { continue }
      if (-not $ws) { $ws = New-Object -ComObject WScript.Shell }
      $sc = $ws.CreateShortcut($lnkPath)
      $target = [string]$sc.TargetPath
      $leaf = [System.IO.Path]::GetFileName($target)
      $curArgs = [string]$sc.Arguments
      $isWrapped = ($leaf -ieq 'wscript.exe' -and $curArgs -match 'ag-context-meter-launch\\.vbs')
      $isDirect = Test-IsAntigravityExecutable $target
      if (-not $isDirect -and -not $isWrapped) { continue }

      $scId = Get-ShortcutId $lnkPath

      if ($proxyEnable -and $proxyVbs) {
        if ($isDirect) {
          $origHasManagedCdp = ($curArgs -match '(?:^|\\s)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)')
          $desiredManagedCdp = if ($cdpMode -eq 'enable') { $true } elseif ($cdpMode -eq 'disable') { $false } else { [bool]$origHasManagedCdp }
          $origArgsSaved = if ($cdpMode -eq 'preserve') {
            $curArgs.Trim()
          } else {
            ([regex]::Replace($curArgs, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
          }
          $directIconLoc = if (Test-ValidShortcutIconLocation ([string]$sc.IconLocation)) {
            [string]$sc.IconLocation
          } else {
            Resolve-RealAntigravityIconLocation $null $true $target $sc $targetExeFallback
          }
          if (-not $directIconLoc -and $target) {
            $directIconLoc = "$target,0"
          }
          $records[$scId] = @{
            lnkPath = $lnkPath
            targetPath = $target
            arguments = $origArgsSaved
            workingDirectory = [string]$sc.WorkingDirectory
            iconLocation = $directIconLoc
            hadManagedCdp = [bool]$desiredManagedCdp
          }
          $recordsDirty = $true
        } elseif ($records.ContainsKey($scId)) {
          $recIconRaw = if ($records[$scId].ContainsKey('iconLocation')) { [string]$records[$scId]['iconLocation'] } else { '' }
          if (-not (Test-ValidShortcutIconLocation $recIconRaw)) {
            $healedRecIcon = if (Test-ValidShortcutIconLocation ([string]$sc.IconLocation)) {
              [string]$sc.IconLocation
            } else {
              Resolve-RealAntigravityIconLocation $records[$scId] $false $target $sc $targetExeFallback
            }
            if ($healedRecIcon) {
              $records[$scId]['iconLocation'] = $healedRecIcon
              $recordsDirty = $true
            }
          }
          if ($cdpMode -eq 'enable') {
            if (-not $records[$scId].ContainsKey('hadManagedCdp') -or $records[$scId]['hadManagedCdp'] -ne $true) {
              $records[$scId]['hadManagedCdp'] = $true
              $recordsDirty = $true
            }
          } elseif ($cdpMode -eq 'disable') {
            if (-not $records[$scId].ContainsKey('hadManagedCdp') -or $records[$scId]['hadManagedCdp'] -ne $false) {
              $records[$scId]['hadManagedCdp'] = $false
              $recordsDirty = $true
            }
            if ($records[$scId].ContainsKey('arguments') -and $records[$scId]['arguments']) {
              $cleanRecArgs = ([regex]::Replace([string]$records[$scId]['arguments'], '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
              if ($cleanRecArgs -ne [string]$records[$scId]['arguments']) {
                $records[$scId]['arguments'] = $cleanRecArgs
                $recordsDirty = $true
              }
            }
          }
        }
        $wscriptExe = Join-Path $env:SystemRoot 'System32\\wscript.exe'
        $savedRec = $records[$scId]
        $savedRecIcon = if ($savedRec -and $savedRec.ContainsKey('iconLocation')) { [string]$savedRec['iconLocation'] } else { '' }
        $iconLoc = if (Test-ValidShortcutIconLocation $savedRecIcon) {
          $savedRecIcon
        } elseif (Test-ValidShortcutIconLocation ([string]$sc.IconLocation)) {
          [string]$sc.IconLocation
        } else {
          Resolve-RealAntigravityIconLocation $savedRec $isDirect $target $sc $targetExeFallback
        }
        $curIconRaw = [string]$sc.IconLocation
        $curIconValid = Test-ValidShortcutIconLocation $curIconRaw
        $iconMismatch = [bool]($iconLoc -and ((Normalize-ShortcutIconLocation $curIconRaw) -ne (Normalize-ShortcutIconLocation $iconLoc)))
        $iconNeedsRepair = [bool]($iconLoc -and ((-not $curIconValid) -or $iconMismatch))
        $desiredArgs = "//B //Nologo ""$proxyVbs"" --ag-shortcut-id=$scId"
        if (-not $isWrapped -or $curArgs.Trim() -ne $desiredArgs -or $iconNeedsRepair) {
          try {
            $sc.TargetPath = $wscriptExe
            $sc.Arguments = $desiredArgs
            if ($iconLoc) { $sc.IconLocation = $iconLoc }
            if ($isDirect) { $sc.WorkingDirectory = [System.IO.Path]::GetDirectoryName($target) }
            $sc.Save()
            $updated.Add($lnkPath)
            if ($iconNeedsRepair) { $iconRepaired = $true }
          } catch {
            $readOnly.Add($lnkPath)
          }
        }
        $configured.Add($lnkPath)
        $proxyWrapped.Add($lnkPath)
        continue
      }

      if ($isWrapped) {
        $savedRec = $records[$scId]
        $restoreExe = ''
        if ($savedRec -and $savedRec.ContainsKey('targetPath') -and $savedRec['targetPath']) {
          $savedTargetCand = ([string]$savedRec['targetPath']).Trim().Trim('"')
          $savedTargetLeaf = if ($savedTargetCand) { [System.IO.Path]::GetFileName($savedTargetCand) } else { '' }
          if ($savedTargetLeaf -and ($badIconLeaves -notcontains $savedTargetLeaf.ToLowerInvariant())) {
            $restoreExe = $savedTargetCand
          }
        }
        if (-not $restoreExe -and (Test-ValidShortcutIconLocation ([string]$sc.IconLocation))) {
          $iconPart = Get-ShortcutIconFilePath ([string]$sc.IconLocation)
          if ($iconPart -and ([System.IO.Path]::GetExtension($iconPart) -ieq '.exe')) {
            $restoreExe = $iconPart
          }
        }
        if (-not $restoreExe) {
          $resolvedFallbackIcon = Resolve-RealAntigravityIconLocation $savedRec $false '' $sc $targetExeFallback
          if ($resolvedFallbackIcon) {
            $restoreExe = Get-ShortcutIconFilePath $resolvedFallbackIcon
          }
        }
        if (-not $restoreExe) { $restoreExe = $targetExeFallback }
        if ($restoreExe) {
          $baseOrigArgs = if ($savedRec -and $savedRec.arguments) { [string]$savedRec.arguments } else { '' }
          $restoredArgs = if ($cdpMode -eq 'enable') {
            if ($baseOrigArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $baseOrigArgs.Trim() } else { ($baseOrigArgs + ' --remote-debugging-port=0').Trim() }
          } elseif ($cdpMode -eq 'disable') {
            ([regex]::Replace($baseOrigArgs, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
          } else {
            if ($savedRec -and $savedRec.ContainsKey('hadManagedCdp')) {
              if ($savedRec['hadManagedCdp']) {
                if ($baseOrigArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') {
                  $baseOrigArgs.Trim()
                } else {
                  ($baseOrigArgs + ' --remote-debugging-port=0').Trim()
                }
              } else {
                ([regex]::Replace($baseOrigArgs, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
              }
            } elseif ($legacyCdpEnable) {
              if ($baseOrigArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $baseOrigArgs.Trim() } else { ($baseOrigArgs + ' --remote-debugging-port=0').Trim() }
            } else {
              $baseOrigArgs.Trim()
            }
          }
          $savedRestoreIcon = if ($savedRec -and $savedRec.ContainsKey('iconLocation')) { [string]$savedRec['iconLocation'] } else { '' }
          $restoreIconLoc = if (Test-ValidShortcutIconLocation $savedRestoreIcon) {
            $savedRestoreIcon
          } else {
            "$restoreExe,0"
          }
          if ($records.ContainsKey($scId) -and (-not (Test-ValidShortcutIconLocation $savedRestoreIcon))) {
            $records[$scId]['iconLocation'] = $restoreIconLoc
            $recordsDirty = $true
          }
          $wasBrokenIcon = (-not (Test-ValidShortcutIconLocation ([string]$sc.IconLocation)))
          try {
            $sc.TargetPath = $restoreExe
            $sc.Arguments = $restoredArgs
            $sc.WorkingDirectory = if ($savedRec -and $savedRec.workingDirectory) { [string]$savedRec.workingDirectory } else { [System.IO.Path]::GetDirectoryName($restoreExe) }
            $sc.IconLocation = $restoreIconLoc
            $sc.Save()
            $updated.Add($lnkPath)
            if ($wasBrokenIcon) { $iconRepaired = $true }
            if ($restoredArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $configured.Add($lnkPath) }
          } catch {
            $readOnly.Add($lnkPath)
          }
        }
        continue
      }

      if ($cdpMode -eq 'preserve') {
        if ($curArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $configured.Add($lnkPath) }
        continue
      }

      if ($cdpEnable) {
        if ($curArgs -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') {
          $configured.Add($lnkPath)
          continue
        }
        $nextArgs = ($curArgs.Trim() + ' --remote-debugging-port=0').Trim()
        try {
          $sc.Arguments = $nextArgs
          $sc.Save()
          $updated.Add($lnkPath)
          $configured.Add($lnkPath)
        } catch {
          $readOnly.Add($lnkPath)
        }
      } else {
        $stripped = ([regex]::Replace($curArgs, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
        if ($stripped -ne $curArgs.Trim()) {
          try {
            $sc.Arguments = $stripped
            $sc.Save()
            $updated.Add($lnkPath)
          } catch {
            $readOnly.Add($lnkPath)
          }
        }
      }
    } catch {}
  }
}

if ($recordsDirty -and $recordsPath) {
  try {
    Write-Utf8Atomic $recordsPath ($records | ConvertTo-Json -Depth 5)
    $recordsDirty = $false
  } catch {}
}

$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
if (Test-Path $runKey) {
  $props = Get-ItemProperty -Path $runKey
  foreach ($p in $props.PSObject.Properties) {
    if ($p.Name -like 'PS*') { continue }
    $val = [string]$p.Value
    $runRecKey = "HKCU\\Run\\$($p.Name)"
    $isRunProxyWrapped = ($val -like "*ag-context-meter-launch.vbs*")
    $parsedRun = Parse-RunCommand $val
    if (-not $parsedRun -and -not $isRunProxyWrapped) { continue }
    if ($proxyEnable -and $proxyVbs) {
      if (-not $isRunProxyWrapped) {
        $origRunRest = [string]$parsedRun.rest
        $origRunHasManagedCdp = ($origRunRest -match '(?:^|\\s)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)')
        $desiredRunManagedCdp = if ($cdpMode -eq 'enable') { $true } elseif ($cdpMode -eq 'disable') { $false } else { [bool]$origRunHasManagedCdp }
        $savedRunArgs = if ($cdpMode -eq 'preserve') {
          $origRunRest.Trim()
        } else {
          ([regex]::Replace($origRunRest, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
        }
        $records[$runRecKey] = @{
          origValue = $val
          targetPath = [string]$parsedRun.exe
          arguments = $savedRunArgs
          hadManagedCdp = [bool]$desiredRunManagedCdp
        }
        $recordsDirty = $true
      } elseif ($records.ContainsKey($runRecKey)) {
        if (-not $records[$runRecKey].ContainsKey('targetPath') -and $records[$runRecKey].origValue) {
          $pLegacy = Parse-RunCommand ([string]$records[$runRecKey].origValue)
          if ($pLegacy) {
            $records[$runRecKey]['targetPath'] = [string]$pLegacy.exe
            $records[$runRecKey]['arguments'] = ([string]$pLegacy.rest).Trim()
            $recordsDirty = $true
          }
        }
        if ($cdpMode -eq 'enable') {
          if (-not $records[$runRecKey].ContainsKey('hadManagedCdp') -or $records[$runRecKey]['hadManagedCdp'] -ne $true) {
            $records[$runRecKey]['hadManagedCdp'] = $true
            $recordsDirty = $true
          }
        } elseif ($cdpMode -eq 'disable') {
          if (-not $records[$runRecKey].ContainsKey('hadManagedCdp') -or $records[$runRecKey]['hadManagedCdp'] -ne $false) {
            $records[$runRecKey]['hadManagedCdp'] = $false
            $recordsDirty = $true
          }
          if ($records[$runRecKey].ContainsKey('arguments') -and $records[$runRecKey]['arguments']) {
            $cleanRunArgs = ([regex]::Replace([string]$records[$runRecKey]['arguments'], '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
            if ($cleanRunArgs -ne [string]$records[$runRecKey]['arguments']) {
              $records[$runRecKey]['arguments'] = $cleanRunArgs
              $recordsDirty = $true
            }
          }
        }
      }
      $nextVal = "wscript.exe //B //Nologo \`"$proxyVbs\`" \`"--ag-shortcut-id=$runRecKey\`""
      if ($val.Trim() -ne $nextVal) {
        try {
          Set-ItemProperty -Path $runKey -Name $p.Name -Value $nextVal
          $updated.Add($runRecKey)
        } catch {}
      }
      $configured.Add($runRecKey)
      $proxyWrapped.Add($runRecKey)
      continue
    }
    if ($isRunProxyWrapped) {
      $restoredVal = ''
      $savedRunRec = if ($records.ContainsKey($runRecKey)) { $records[$runRecKey] } else { $null }
      $hasSavedRunOrig = ($null -ne $savedRunRec -and $savedRunRec.origValue)
      if ($hasSavedRunOrig) {
        $restoredVal = [string]$savedRunRec.origValue
        $records.Remove($runRecKey) | Out-Null
        $recordsDirty = $true
      } elseif ($targetExeFallback) {
        $restoredVal = "\`"$targetExeFallback\`""
      }
      if ($restoredVal) {
        $parsedRestored = Parse-RunCommand $restoredVal
        if ($parsedRestored) {
          $rRawRest = ([string]$parsedRestored.rest).Trim()
          $rStripped = ([regex]::Replace($rRawRest, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
          $rHasAnyDebug = ($rRawRest -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)')
          $nextVal = if ($cdpMode -eq 'enable') {
            if ($rHasAnyDebug) { $restoredVal } elseif ($rRawRest) { "$($parsedRestored.quoted) $rRawRest --remote-debugging-port=0" } else { "$($parsedRestored.quoted) --remote-debugging-port=0" }
          } elseif ($cdpMode -eq 'disable') {
            if ($rStripped) { "$($parsedRestored.quoted) $rStripped" } else { [string]$parsedRestored.quoted }
          } else {
            if ($savedRunRec -and $savedRunRec.ContainsKey('hadManagedCdp')) {
              if ($savedRunRec['hadManagedCdp']) {
                if ($rHasAnyDebug) { $restoredVal } elseif ($rRawRest) { "$($parsedRestored.quoted) $rRawRest --remote-debugging-port=0" } else { "$($parsedRestored.quoted) --remote-debugging-port=0" }
              } else {
                if ($rStripped -eq $rRawRest -and $hasSavedRunOrig) { $restoredVal } elseif ($rStripped) { "$($parsedRestored.quoted) $rStripped" } else { [string]$parsedRestored.quoted }
              }
            } elseif ($legacyCdpEnable) {
              if ($rHasAnyDebug) { $restoredVal } elseif ($rRawRest) { "$($parsedRestored.quoted) $rRawRest --remote-debugging-port=0" } else { "$($parsedRestored.quoted) --remote-debugging-port=0" }
            } elseif ($hasSavedRunOrig) {
              $restoredVal
            } else {
              if ($rStripped) { "$($parsedRestored.quoted) $rStripped" } else { [string]$parsedRestored.quoted }
            }
          }
          try {
            Set-ItemProperty -Path $runKey -Name $p.Name -Value $nextVal
            $updated.Add($runRecKey)
          } catch {}
          if ($nextVal -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $configured.Add($runRecKey) }
        }
      }
      continue
    }
    $rest = [string]$parsedRun.rest
    if ($cdpMode -eq 'preserve') {
      if ($rest -match '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') { $configured.Add($runRecKey) }
      continue
    }
    if ($cdpEnable) {
      if ($rest -notmatch '(?:^|\\s)--remote-debugging-port(?:=|\\s|$)') {
        $nextVal = if ($rest) { "$($parsedRun.quoted) $rest --remote-debugging-port=0" } else { "$($parsedRun.quoted) --remote-debugging-port=0" }
        try {
          Set-ItemProperty -Path $runKey -Name $p.Name -Value $nextVal
          $updated.Add($runRecKey)
        } catch {}
      }
      $configured.Add($runRecKey)
    } else {
      $strippedRest = ([regex]::Replace($rest, '(?:^|\\s+)--remote-debugging-port=(?:"0"|''0''|0)(?=\\s|$)', ' ')).Trim()
      $nextVal = if ($strippedRest) { "$($parsedRun.quoted) $strippedRest" } else { [string]$parsedRun.quoted }
      if ($nextVal -ne $val.Trim()) {
        try {
          Set-ItemProperty -Path $runKey -Name $p.Name -Value $nextVal
          $updated.Add($runRecKey)
        } catch {}
      }
    }
  }
}

if ($recordsDirty -and $recordsPath) {
  try {
    Write-Utf8Atomic $recordsPath ($records | ConvertTo-Json -Depth 5)
  } catch {}
}

if ($iconRepaired -and (-not $skipIconRefresh)) {
  try {
    $ie4uinit = Join-Path $env:SystemRoot 'System32\\ie4uinit.exe'
    if (Test-Path -LiteralPath $ie4uinit -PathType Leaf) {
      Start-Process -FilePath $ie4uinit -ArgumentList '-show' -WindowStyle Hidden -ErrorAction SilentlyContinue | Out-Null
    }
  } catch {}
}

@{
  ok = $true
  updated = @($updated)
  configured = @($configured)
  readOnly = @($readOnly)
  proxyWrapped = @($proxyWrapped)
  iconRepaired = [bool]$iconRepaired
} | ConvertTo-Json -Depth 4 -Compress
`;
}

function configureDesktopLaunchEntries(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const stateDir = options.stateDir || getStateDir();
  const cdpMode = resolveCdpMode(options);
  const cdpEnabled = cdpMode === 'enable';
  const proxySpec = options.proxySpec || resolveEffectiveProxyLaunchSpec({ ...options, stateDir });

  if (isTestSafetyBlocked(options)) {
    return {
      ok: true,
      skipped: true,
      reason: 'test_mode_isolated',
      platform,
      cdpMode,
      cdpEnabled,
      proxyEnabled: proxySpec.enabled,
      updated: [],
      configured: [],
      readOnly: []
    };
  }

  if (platform === 'win32') {
    const execPath = resolveDesktopExecutable({ ...options, platform: 'win32' });
    let vbsPath = '';
    const existingLaunchCfgPath = path.join(stateDir, 'launchers', 'launch-config.json');
    const prevCfg = readLauncherJsonCached(existingLaunchCfgPath, { ...options, platform: 'win32' });
    const legacyCdpEnabled = Boolean(prevCfg?.cdpEnabled);
    let recordsPath = path.join(stateDir, 'launchers', WINDOWS_SHORTCUT_RECORDS_NAME);
    if (proxySpec.enabled) {
      const files = ensureWindowsProxyLauncherFiles({
        ...options,
        stateDir,
        execPath,
        cdpMode,
        cdpEnabled,
        proxySpec
      });
      vbsPath = files.vbsPath;
      recordsPath = files.recordsPath;
    } else if (fs.existsSync(existingLaunchCfgPath)) {
      try {
        ensureWindowsProxyLauncherFiles({
          ...options,
          stateDir,
          execPath,
          cdpMode,
          cdpEnabled,
          proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' }
        });
      } catch { }
    }

    const isTestIsolated = process.env.AG_METER_TEST_MODE === '1'
      || process.env.NODE_ENV === 'test'
      || options.allowInTest === true
      || typeof options._runPowerShell === 'function'
      || options.skipIconCacheRefresh === true;
    const extraScanDirs = Array.isArray(options.extraScanDirs)
      ? options.extraScanDirs.map((d) => String(d || '').trim()).filter(Boolean).join(';')
      : (typeof options.extraScanDirs === 'string' ? options.extraScanDirs.trim() : '');
    const psScript = buildWindowsShortcutPatchPsScript();
    const psEnv = {
      ...process.env,
      AG_LAUNCHER_CDP_MODE: cdpMode,
      AG_LAUNCHER_CDP_ENABLE: cdpEnabled ? '1' : '0',
      AG_LAUNCHER_LEGACY_CDP_ENABLE: legacyCdpEnabled ? '1' : '0',
      AG_LAUNCHER_PROXY_ENABLE: proxySpec.enabled ? '1' : '0',
      AG_LAUNCHER_PROXY_VBS: vbsPath,
      AG_LAUNCHER_RECORDS_PATH: recordsPath,
      AG_LAUNCHER_TARGET_EXE: execPath,
      ...(extraScanDirs ? { AG_LAUNCHER_EXTRA_SCAN_DIRS: extraScanDirs } : {}),
      ...(options.skipDefaultScanDirs === true ? { AG_LAUNCHER_SKIP_DEFAULT_SCAN_DIRS: '1' } : {}),
      AG_LAUNCHER_SKIP_ICON_REFRESH: isTestIsolated ? '1' : '0'
    };

    let rawOut = '';
    if (typeof options._runPowerShell === 'function') {
      rawOut = String(options._runPowerShell(psScript, psEnv) || '').trim();
    } else {
      const psExe = resolveWindowsPowerShellExe(psEnv);
      const psTimeoutMs = clampTimeoutMs(options.timeoutMs, 15000, 1000, 60000);
      const spawnSyncFn = typeof options._spawnSync === 'function' ? options._spawnSync : spawnSync;
      const res = spawnSyncFn(
        psExe,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psScript],
        {
          encoding: 'utf8',
          timeout: psTimeoutMs,
          windowsHide: true,
          env: psEnv
        }
      );
      if (res && res.error && res.error.code === 'ETIMEDOUT') {
        return {
          ok: false,
          timedOut: true,
          errorCode: 'powershell_timeout',
          platform,
          cdpMode,
          cdpEnabled,
          proxyEnabled: proxySpec.enabled,
          error: `PowerShell shortcut patch timed out after ${psTimeoutMs}ms`,
          updated: [],
          configured: [],
          readOnly: []
        };
      }
      if (!res || (res.status !== 0 && !res.stdout)) {
        return {
          ok: false,
          platform,
          cdpMode,
          cdpEnabled,
          proxyEnabled: proxySpec.enabled,
          error: String(res?.stderr || res?.error?.message || `PowerShell exit ${res?.status}`).trim(),
          updated: [],
          configured: [],
          readOnly: []
        };
      }
      rawOut = String(res.stdout || '').trim();
    }

    invalidateLauncherConfigCache(recordsPath, 'win32');
    try {
      const parsed = rawOut ? JSON.parse(rawOut) : {};
      return {
        ok: true,
        platform,
        cdpMode,
        cdpEnabled: cdpMode === 'preserve' ? legacyCdpEnabled : cdpEnabled,
        proxyEnabled: proxySpec.enabled,
        proxyUrl: proxySpec.redactedProxyUrl || null,
        wrapperPath: vbsPath || null,
        recordsPath,
        execPath,
        updated: Array.isArray(parsed.updated) ? parsed.updated : [],
        configured: Array.isArray(parsed.configured) ? parsed.configured : [],
        readOnly: Array.isArray(parsed.readOnly) ? parsed.readOnly : [],
        proxyWrapped: Array.isArray(parsed.proxyWrapped) ? parsed.proxyWrapped : [],
        iconRepaired: Boolean(parsed.iconRepaired)
      };
    } catch (parseErr) {
      return {
        ok: false,
        platform,
        cdpMode,
        cdpEnabled,
        proxyEnabled: proxySpec.enabled,
        error: `shortcut_parse_failed: ${parseErr.message}`,
        updated: [],
        configured: [],
        readOnly: []
      };
    }
  }

  if (platform === 'darwin') {
    const appPath = resolveNativeMacLauncherAppPath({ homeDir, macLauncherDir: options.macLauncherDir });
    if (cdpMode === 'preserve') {
      const existing = inspectExistingMacLauncher(appPath, stateDir, options);
      if (!proxySpec.enabled) {
        if (!existing.appExists) {
          if (existing.configPath && existing.configObj && existing.configObj.proxyEnabled) {
            try {
              atomicWriteLauncherJsonSync(existing.configPath, {
                ...existing.configObj,
                proxyEnabled: false,
                proxyUrl: '',
                chromiumBypass: '',
                envNoProxy: '',
                updatedAt: new Date().toISOString()
              }, options);
              invalidateLauncherConfigCache(existing.configPath, 'darwin');
            } catch { }
          }
          return {
            ok: true,
            platform,
            cdpMode,
            cdpEnabled: false,
            proxyEnabled: false,
            appPath,
            updated: [],
            configured: [],
            readOnly: []
          };
        }
        if (existing.hasCdp) {
          if (!existing.hasProxy) {
            return {
              ok: true,
              platform,
              cdpMode,
              cdpEnabled: true,
              proxyEnabled: false,
              appPath,
              updated: [],
              configured: [appPath],
              readOnly: []
            };
          }
          try {
            const res = installNativeMacLauncherApp({
              ...options,
              homeDir,
              stateDir,
              cdpEnabled: true,
              proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' }
            });
            return {
              ok: Boolean(res?.ok),
              platform,
              cdpMode,
              cdpEnabled: true,
              proxyEnabled: false,
              appPath: res?.appPath || appPath,
              updated: res?.ok ? [res.appPath || appPath] : [],
              configured: res?.ok ? [res.appPath || appPath] : [],
              readOnly: []
            };
          } catch (err) {
            return {
              ok: false,
              platform,
              cdpMode,
              cdpEnabled: true,
              proxyEnabled: false,
              error: err.message,
              updated: [],
              configured: [],
              readOnly: []
            };
          }
        }
        const rem = removeNativeMacLauncherApp({
          homeDir,
          macLauncherDir: options.macLauncherDir,
          allowInTest: options.allowInTest === true
        });
        if (existing.configPath && existing.configObj) {
          try {
            atomicWriteLauncherJsonSync(existing.configPath, {
              ...existing.configObj,
              cdpEnabled: false,
              proxyEnabled: false,
              proxyUrl: '',
              chromiumBypass: '',
              envNoProxy: '',
              updatedAt: new Date().toISOString()
            }, options);
            invalidateLauncherConfigCache(existing.configPath, 'darwin');
          } catch { }
        }
        return {
          ok: true,
          platform,
          cdpMode,
          cdpEnabled: false,
          proxyEnabled: false,
          appPath: rem.appPath,
          updated: rem.removed ? [rem.appPath] : [],
          configured: [],
          readOnly: []
        };
      }
      const effectiveCdp = existing.appExists ? existing.hasCdp : false;
      try {
        const res = installNativeMacLauncherApp({
          ...options,
          homeDir,
          stateDir,
          cdpEnabled: effectiveCdp,
          proxySpec
        });
        return {
          ok: Boolean(res?.ok),
          platform,
          cdpMode,
          cdpEnabled: effectiveCdp,
          proxyEnabled: proxySpec.enabled,
          proxyUrl: proxySpec.redactedProxyUrl || null,
          appPath: res?.appPath || appPath,
          updated: res?.ok ? [res.appPath || appPath] : [],
          configured: res?.ok ? [res.appPath || appPath] : [],
          readOnly: []
        };
      } catch (err) {
        return {
          ok: false,
          platform,
          cdpMode,
          cdpEnabled: effectiveCdp,
          proxyEnabled: proxySpec.enabled,
          error: err.message,
          updated: [],
          configured: [],
          readOnly: []
        };
      }
    }
    if (!cdpEnabled && !proxySpec.enabled) {
      const existing = inspectExistingMacLauncher(appPath, stateDir, options);
      const rem = removeNativeMacLauncherApp({
        homeDir,
        macLauncherDir: options.macLauncherDir,
        allowInTest: options.allowInTest === true
      });
      if (existing.configPath && existing.configObj) {
        try {
          atomicWriteLauncherJsonSync(existing.configPath, {
            ...existing.configObj,
            cdpEnabled: false,
            proxyEnabled: false,
            proxyUrl: '',
            chromiumBypass: '',
            envNoProxy: '',
            updatedAt: new Date().toISOString()
          }, options);
          invalidateLauncherConfigCache(existing.configPath, 'darwin');
        } catch { }
      }
      return {
        ok: true,
        platform,
        cdpMode,
        cdpEnabled: false,
        proxyEnabled: false,
        appPath: rem.appPath,
        updated: rem.removed ? [rem.appPath] : [],
        configured: [],
        readOnly: []
      };
    }
    try {
      const res = installNativeMacLauncherApp({
        ...options,
        homeDir,
        stateDir,
        cdpEnabled,
        proxySpec
      });
      return {
        ok: Boolean(res?.ok),
        platform,
        cdpMode,
        cdpEnabled,
        proxyEnabled: proxySpec.enabled,
        proxyUrl: proxySpec.redactedProxyUrl || null,
        appPath: res?.appPath || appPath,
        updated: res?.ok ? [res.appPath || appPath] : [],
        configured: res?.ok ? [res.appPath || appPath] : [],
        readOnly: []
      };
    } catch (err) {
      return {
        ok: false,
        platform,
        cdpMode,
        cdpEnabled,
        proxyEnabled: proxySpec.enabled,
        error: err.message,
        updated: [],
        configured: [],
        readOnly: []
      };
    }
  }

  const updated = [];
  const configured = [];
  const launcherDir = path.join(stateDir, 'launchers');
  const linuxRecordsPath = path.join(launcherDir, LINUX_DESKTOP_RECORDS_NAME);
  let linuxRecords = {};
  let linuxRecordsDirty = false;
  const parsedLinuxRec = readLauncherJsonCached(linuxRecordsPath, { ...options, platform: 'linux' });
  if (parsedLinuxRec && typeof parsedLinuxRec === 'object' && !Array.isArray(parsedLinuxRec)) {
    linuxRecords = parsedLinuxRec;
  }
  const fallbackLinuxExe = resolveDesktopExecutable({ ...options, platform: 'linux' });
  const fallbackExecLine = `${fallbackLinuxExe ? `"${fallbackLinuxExe}"` : '/usr/bin/antigravity'} %U`;
  const existingWrapperPath = path.join(launcherDir, LINUX_PROXY_WRAPPER_NAME);
  const existingWrapperText = readLauncherTextCached(existingWrapperPath, { ...options, platform: 'linux' });
  const legacyWrapperHasCdp = existingWrapperText ? hasManagedCdpFlag(existingWrapperText) : false;
  let wrapperPath = '';
  if (proxySpec.enabled) {
    fs.mkdirSync(launcherDir, { recursive: true });
    wrapperPath = existingWrapperPath;
    const exePath = fallbackLinuxExe;
    const shQuote = (s) => `'${String(s || '').replace(/'/g, `'\\''`)}'`;
    const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
    const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
    const proxyFlags = `--proxy-server=${shQuote(proxySpec.proxyUrl)}${proxySpec.chromiumBypass ? ` --proxy-bypass-list=${shQuote(proxySpec.chromiumBypass)}` : ''}`;
    const scriptLines = [
      '#!/usr/bin/env sh',
      `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
      `TARGET_BIN=${shQuote(exePath)}`,
      ...buildPosixProxyProbeLines({
        shQuote,
        proxySpec,
        probeScriptPath,
        statusFilePath,
        entryName: 'linux-wrapper'
      }),
      `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
      'if [ "$AG_PROXY_USE" = "1" ]; then',
      `  exec "$TARGET_BIN" ${proxyFlags} "$@"`,
      'else',
      '  set -- "$@"; AG_CNT=$#; AG_IDX=0',
      '  while [ "$AG_IDX" -lt "$AG_CNT" ]; do',
      '    AG_ARG="$1"; shift; AG_IDX=$((AG_IDX + 1))',
      '    case "$AG_ARG" in',
      '      --[p]roxy-server=*|--[p]roxy-bypass-list=*) continue ;;',
      ...(cdpMode === 'disable' ? ['      --[r]emote-debugging-port=0|--[r]emote-debugging-port="0"|--[r]emote-debugging-port=\'0\') continue ;;'] : []),
      '    esac',
      '    set -- "$@" "$AG_ARG"',
      '  done',
      '  exec "$TARGET_BIN" "$@"',
      'fi'
    ].filter(Boolean).join('\n') + '\n';
    fs.writeFileSync(wrapperPath, scriptLines, { mode: 0o755 });
    invalidateLauncherConfigCache(wrapperPath, 'linux');
  }

  const desktopDirs = [
    path.join(homeDir, '.local', 'share', 'applications'),
    path.join(homeDir, '.config', 'autostart')
  ];
  for (const dir of desktopDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!/\.desktop$/i.test(name)) continue;
        const full = path.join(dir, name);
        const raw = readLauncherTextCached(full, { ...options, platform: 'linux' });
        if (!/antigravity/i.test(raw) && !raw.includes(LINUX_PROXY_WRAPPER_NAME)) continue;
        const existingRec = linuxRecords[full];
        const savedOrig = typeof existingRec === 'string'
          ? existingRec
          : (existingRec && typeof existingRec === 'object' && typeof existingRec.originalExec === 'string' ? existingRec.originalExec : '');
        const savedHadManagedCdp = (existingRec && typeof existingRec === 'object' && typeof existingRec.hadManagedCdp === 'boolean')
          ? existingRec.hadManagedCdp
          : undefined;
        const patched = patchLinuxDesktopEntry(raw, {
          cdpMode,
          cdpEnabled,
          proxySpec,
          wrapperPath,
          originalExec: savedOrig,
          fallbackExec: fallbackExecLine,
          hadManagedCdp: savedHadManagedCdp,
          legacyCdpEnabled: legacyWrapperHasCdp
        });
        if (proxySpec.enabled && patched.matchedTarget) {
          const nextOrig = savedOrig || patched.capturedOriginalExec;
          const nextHadManagedCdp = typeof patched.hadManagedCdp === 'boolean' ? patched.hadManagedCdp : savedHadManagedCdp;
          if (nextOrig) {
            const nextRec = {
              originalExec: nextOrig,
              ...(typeof nextHadManagedCdp === 'boolean' ? { hadManagedCdp: nextHadManagedCdp } : {})
            };
            const prevRecStr = JSON.stringify(existingRec);
            if (prevRecStr !== JSON.stringify(nextRec)) {
              linuxRecords[full] = nextRec;
              linuxRecordsDirty = true;
            }
          }
        } else if (!proxySpec.enabled && existingRec !== undefined && patched.matchedTarget) {
          delete linuxRecords[full];
          linuxRecordsDirty = true;
        }
        if (patched.changed) {
          fs.writeFileSync(full, patched.content, 'utf8');
          invalidateLauncherConfigCache(full, 'linux');
          updated.push(full);
        }
        if (patched.matchedTarget && (cdpEnabled || proxySpec.enabled || (cdpMode === 'preserve' && REMOTE_DEBUG_ANY_RE.test(patched.content)))) {
          configured.push(full);
        }
      }
    } catch { }
  }
  if (linuxRecordsDirty) {
    try {
      atomicWriteLauncherJsonSync(linuxRecordsPath, linuxRecords, options);
      invalidateLauncherConfigCache(linuxRecordsPath, 'linux');
    } catch { }
  }

  return {
    ok: true,
    platform,
    cdpMode,
    cdpEnabled,
    proxyEnabled: proxySpec.enabled,
    proxyUrl: proxySpec.redactedProxyUrl || null,
    wrapperPath: wrapperPath || null,
    updated,
    configured,
    readOnly: []
  };
}

function quoteWindowsCommandLineArg(value) {
  const s = String(value ?? '');
  if (s.length === 0) return '""';
  if (!/[\s"]/.test(s)) return s;
  const escaped = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\*)$/, '$1$1');
  return `"${escaped}"`;
}

function normalizeWindowsExecPathForMatch(filePath) {
  const raw = String(filePath || '').trim().replace(/^"+|"+$/g, '');
  if (!raw) return '';
  return path.win32.normalize(raw).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function filterWindowsTargetProcessEntries(entries, targetExecPath, selfPid = process.pid) {
  const targetNorm = normalizeWindowsExecPathForMatch(targetExecPath);
  if (!targetNorm) return [];
  const list = Array.isArray(entries) ? entries : (entries && typeof entries === 'object' ? [entries] : []);
  const seen = new Set();
  const pids = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const pid = Number(item.ProcessId ?? item.processId ?? item.pid);
    if (!Number.isInteger(pid) || pid <= 0 || pid === selfPid || seen.has(pid)) continue;
    const execNorm = normalizeWindowsExecPathForMatch(item.ExecutablePath ?? item.executablePath ?? item.path);
    if (!execNorm || execNorm !== targetNorm) continue;
    const cmdLine = String(item.CommandLine ?? item.commandLine ?? '');
    if (/electron_run_as_node/i.test(cmdLine)) continue;
    seen.add(pid);
    pids.push(pid);
  }
  return pids;
}

function relaunchDesktopHost(options = {}) {
  const platform = options.platform || process.platform;
  const stateDir = options.stateDir || getStateDir();
  const appDataDir = getAppDataDir(options);
  const cdpEnabled = options.cdpEnabled !== false;
  const proxySpec = options.proxySpec || resolveEffectiveProxyLaunchSpec({ ...options, stateDir });
  const execPath = resolveDesktopExecutable({ ...options, platform });
  const launchArgs = buildDesktopLaunchArgs({ cdpEnabled, proxySpec });
  const launchEnv = buildDesktopLaunchEnv(process.env, proxySpec);

  if (isTestSafetyBlocked(options)) {
    return {
      ok: false,
      blocked: true,
      reason: 'test_mode_isolated',
      execPath,
      launchArgs
    };
  }

  const spawnFn = typeof options._spawn === 'function' ? options._spawn : spawn;
  const portFile = path.join(appDataDir, 'Antigravity', 'DevToolsActivePort');

  if (platform === 'win32') {
    const launcherDir = path.join(stateDir, 'launchers');
    fs.mkdirSync(launcherDir, { recursive: true });
    const jobJsonPath = path.join(launcherDir, 'relaunch-job.json');
    const jobJsPath = path.join(launcherDir, 'relaunch-worker.js');
    const jobPsPath = path.join(launcherDir, 'relaunch-worker.ps1');
    const dispatchPsPath = path.join(launcherDir, 'relaunch-dispatch.ps1');
    const ackJsonPath = path.join(launcherDir, 'relaunch-ack.json');
    const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
    const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
    const psExe = resolveWindowsPowerShellExe(launchEnv);
    const resolveWinStandaloneNode = () => {
      if (options._nodePath !== undefined) {
        return options._nodePath ? String(options._nodePath) : '';
      }
      if (process.platform !== 'win32') return '';
      try {
        const standalone = resolveCachedStandaloneNodePath({
          platform: 'win32',
          env: launchEnv,
          bypassRuntimeCache: options.bypassRuntimeCache,
          _findStandaloneNode: options._findStandaloneNode
        });
        if (standalone && /\.exe$/i.test(standalone) && fs.existsSync(standalone)) {
          return standalone;
        }
      } catch { }
      return '';
    };
    const nodeExe = resolveWinStandaloneNode();
    const baseArgs = buildDesktopLaunchArgs({ cdpEnabled, proxySpec: { enabled: false } });
    const proxyArgs = [];
    const proxyEnvMap = {};
    const unsetEnvKeys = [...NODE_CHILD_ONLY_ENV_KEYS];
    const managedProxyKeys = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY', 'AG_METER_NO_TUN_LAUNCH'];
    if (proxySpec.enabled && proxySpec.proxyUrl) {
      proxyArgs.push(`--proxy-server=${proxySpec.proxyUrl}`);
      if (proxySpec.chromiumBypass) proxyArgs.push(`--proxy-bypass-list=${proxySpec.chromiumBypass}`);
      for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
        proxyEnvMap[k] = proxySpec.proxyUrl;
      }
      if (proxySpec.envNoProxy) {
        proxyEnvMap.NO_PROXY = proxySpec.envNoProxy;
      }
      proxyEnvMap.NODE_USE_ENV_PROXY = '1';
      proxyEnvMap.AG_METER_NO_TUN_LAUNCH = '1';
    } else if (String(process.env.AG_METER_NO_TUN_LAUNCH || '').trim() === '1') {
      unsetEnvKeys.push(...managedProxyKeys);
    }
    try { if (fs.existsSync(ackJsonPath)) fs.unlinkSync(ackJsonPath); } catch { }
    fs.writeFileSync(jobJsonPath, JSON.stringify({
      execPath,
      portFile,
      ackPath: ackJsonPath,
      psExe,
      baseArgs,
      proxyArgs,
      args: launchArgs,
      proxyEnabled: Boolean(proxySpec.enabled && proxySpec.proxyUrl),
      proxyUrl: proxySpec.proxyUrl || '',
      probeScriptPath,
      statusFilePath,
      env: proxyEnvMap,
      unsetEnv: unsetEnvKeys,
      managedProxyKeys,
      createdAt: Date.now()
    }, null, 2), 'utf8');

    const nodeWorkerScript = [
      "'use strict';",
      "const crypto = require('crypto');",
      "const fs = require('fs');",
      "const path = require('path');",
      "const { spawn, spawnSync } = require('child_process');",
      '',
      'const jobPath = process.argv[2];',
      'if (!jobPath || !fs.existsSync(jobPath)) process.exit(1);',
      'let job;',
      "try { job = JSON.parse(fs.readFileSync(jobPath, 'utf8')); } catch { process.exit(1); }",
      '',
      "const ackPath = typeof job.ackPath === 'string' ? job.ackPath : '';",
      'if (ackPath) {',
      "  try { fs.writeFileSync(ackPath, JSON.stringify({ pid: process.pid, runner: 'node-direct', startedAt: Date.now() }), 'utf8'); } catch { }",
      '}',
      '',
      "const exe = String(job.execPath || '').trim();",
      "const imageName = exe ? path.win32.basename(exe) : '';",
      "const portFile = String(job.portFile || '').trim();",
      'const sleep = (ms) => new Promise((r) => setTimeout(r, ms));',
      '',
      'function isPidAlive(pid) {',
      "  try { process.kill(pid, 0); return true; } catch (err) { return Boolean(err && err.code === 'EPERM'); }",
      '}',
      '',
      'function normalizeWinPath(filePath) {',
      '  const raw = String(filePath || \'\').trim().replace(/^"+|"+$/g, \'\');',
      "  if (!raw) return '';",
      "  return path.win32.normalize(raw).replace(/\\//g, '\\\\').replace(/\\\\+$/, '').toLowerCase();",
      '}',
      '',
      'function resolveProcessQueryHost() {',
      "  const fromJob = String(job.psExe || '').trim();",
      '  if (fromJob && fs.existsSync(fromJob)) return fromJob;',
      "  const sysRoot = process.env.SystemRoot || 'C:\\\\Windows';",
      "  const binName = ['power', 'shell', '.exe'].join('');",
      "  const fallback = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', binName);",
      '  return fs.existsSync(fallback) ? fallback : binName;',
      '}',
      '',
      'function filterTargetProcessEntries(entries) {',
      '  const targetNorm = normalizeWinPath(exe);',
      '  if (!targetNorm) return [];',
      '  const list = Array.isArray(entries) ? entries : (entries && typeof entries === \'object\' ? [entries] : []);',
      '  const seen = new Set();',
      '  const pids = [];',
      '  for (const item of list) {',
      "    if (!item || typeof item !== 'object') continue;",
      '    const pid = Number(item.ProcessId);',
      '    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || seen.has(pid)) continue;',
      '    const execNorm = normalizeWinPath(item.ExecutablePath);',
      '    if (!execNorm || execNorm !== targetNorm) continue;',
      "    const cmdLine = String(item.CommandLine || '');",
      '    if (/electron_run_as_node/i.test(cmdLine)) continue;',
      '    seen.add(pid);',
      '    pids.push(pid);',
      '  }',
      '  return pids;',
      '}',
      '',
      'function listTargetPids() {',
      '  if (!exe || !imageName) return [];',
      '  const queryHost = resolveProcessQueryHost();',
      '  const queryScript = [',
      "    \"$ErrorActionPreference='Stop'\",",
      '    \'$img = [string]$env:AG_RELAUNCH_IMAGE_NAME\',',
      '    \'if (-not $img) { Write-Output "[]"; exit 0 }\',',
      '    \'$q = [string][char]39\',',
      '    \'$flt = "Name=" + $q + $img.Replace($q, $q + $q) + $q\',',
      '    \'$procs = @()\',',
      '    \'try { $procs = @(Get-CimInstance Win32_Process -Filter $flt | Select-Object ProcessId,ExecutablePath,CommandLine) } catch { try { $procs = @(Get-WmiObject Win32_Process -Filter $flt | Select-Object ProcessId,ExecutablePath,CommandLine) } catch { exit 2 } }\',',
      '    \'ConvertTo-Json -InputObject $procs -Compress\'',
      "  ].join('\\n');",
      '  try {',
      "    const r = spawnSync(queryHost, ['-NoProfile', '-NonInteractive', '-Command', queryScript], {",
      "      encoding: 'utf8',",
      '      windowsHide: true,',
      '      timeout: 6000,',
      '      env: { ...process.env, AG_RELAUNCH_IMAGE_NAME: imageName }',
      '    });',
      '    if (r.status !== 0) return [];',
      "    const raw = String(r.stdout || '').trim();",
      "    if (!raw || raw === 'null') return [];",
      '    const parsed = JSON.parse(raw);',
      '    return filterTargetProcessEntries(parsed);',
      '  } catch {',
      '    return [];',
      '  }',
      '}',
      '',
      'function closeMainWindows(pids) {',
      '  if (!pids.length) return;',
      '  const args = [];',
      "  for (const pid of pids) { args.push('/PID', String(pid)); }",
      '  try {',
      "    spawnSync('taskkill.exe', args, { stdio: 'ignore', windowsHide: true, timeout: 5000 });",
      '  } catch { }',
      '}',
      '',
      'function forceKillPids(pids) {',
      '  for (const pid of pids) {',
      '    try {',
      "      process.kill(pid, 'SIGKILL');",
      '    } catch {',
      "      try { spawnSync('taskkill.exe', ['/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, timeout: 3000 }); } catch { }",
      '    }',
      '  }',
      '}',
      '',
      'function redactProxyUrlForStatus(raw) {',
      '  try {',
      "    const u = new URL(String(raw || '').trim());",
      "    u.username = '';",
      "    u.password = '';",
      "    return u.toString().replace(/\\/$/, '');",
      '  } catch {',
      "    return String(raw || '').replace(/\\/\\/[^/@\\s]+@/, '//').trim();",
      '  }',
      '}',
      '',
      'function isStatusFileBypassed(statusFile) {',
      '  if (!statusFile || !fs.existsSync(statusFile)) return false;',
      '  try {',
      "    const parsed = JSON.parse(fs.readFileSync(statusFile, 'utf8'));",
      '    return Boolean(parsed && parsed.bypassed === true);',
      '  } catch {',
      '    return false;',
      '  }',
      '}',
      '',
      'function writeFallbackStatus(statusFile, proxyUrl, reason) {',
      '  if (!statusFile) return;',
      '  const dir = path.dirname(statusFile);',
      "  const rand = crypto.randomBytes(6).toString('hex');",
      "  const tmp = path.join(dir, '.' + path.basename(statusFile) + '.' + process.pid + '.' + Date.now() + '.' + rand + '.tmp');",
      '  let tmpWritten = false;',
      '  let renamed = false;',
      '  try {',
      '    fs.mkdirSync(dir, { recursive: true });',
      '    fs.writeFileSync(tmp, JSON.stringify({',
      '      ts: Date.now(),',
      '      bypassed: true,',
      '      reason,',
      '      proxyUrlRedacted: redactProxyUrlForStatus(proxyUrl),',
      '      suggestedProxyUrl: null,',
      "      entry: 'windows-relaunch',",
      '      elapsedMs: 0,',
      '      attempts: 1',
      "    }, null, 2) + '\\n', 'utf8');",
      '    tmpWritten = true;',
      '    for (let attempt = 0; attempt < 6; attempt += 1) {',
      '      try {',
      '        fs.renameSync(tmp, statusFile);',
      '        renamed = true;',
      '        break;',
      '      } catch (err) {',
      "        const code = String(err && err.code || '');",
      "        if ((code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') || attempt >= 5) throw err;",
      '        const until = Date.now() + 25 * (attempt + 1);',
      '        while (Date.now() < until) {}',
      '      }',
      '    }',
      '  } catch { }',
      '  finally {',
      '    if (tmpWritten && !renamed) {',
      '      try { fs.unlinkSync(tmp); } catch { }',
      '    }',
      '  }',
      '}',
      '',
      'function runProxyProbe() {',
      "  if (!job.proxyEnabled || !job.proxyUrl) return { useProxy: false, bypassReason: '' };",
      "  const probeScript = String(job.probeScriptPath || '').trim();",
      "  const statusFile = String(job.statusFilePath || '').trim();",
      '  if (!probeScript || !fs.existsSync(probeScript)) {',
      "    writeFallbackStatus(statusFile, String(job.proxyUrl), 'proxy_probe_unavailable');",
      "    return { useProxy: false, bypassReason: 'proxy_probe_unavailable' };",
      '  }',
      "  const probeArgs = [probeScript, '--url', String(job.proxyUrl), '--max-wait', '5000', '--entry', 'windows-relaunch'];",
      "  if (statusFile) probeArgs.push('--status-file', statusFile);",
      '  const probeEnv = { ...process.env };',
      "  const stripKeys = new Set(['electron_run_as_node', 'node_options', 'node_channel_fd', 'node_channel_serialization_mode', 'node_unique_id']);",
      '  if (Array.isArray(job.unsetEnv)) { for (const k of job.unsetEnv) stripKeys.add(String(k || \'\').toLowerCase()); }',
      '  for (const k of Object.keys(probeEnv)) { if (stripKeys.has(k.toLowerCase())) delete probeEnv[k]; }',
      "  if (!/node(?:\\.exe)?$/i.test(process.execPath)) probeEnv.ELECTRON_RUN_AS_NODE = '1';",
      '  try {',
      "    const r = spawnSync(process.execPath, probeArgs, { encoding: 'utf8', windowsHide: true, timeout: 7000, env: probeEnv });",
      '    if (r.error || r.status === null) {',
      "      const reason = (r.error && r.error.code === 'ETIMEDOUT') ? 'proxy_probe_timeout' : 'proxy_probe_unavailable';",
      '      writeFallbackStatus(statusFile, String(job.proxyUrl), reason);',
      '      return { useProxy: false, bypassReason: reason };',
      '    }',
      "    if (r.status === 0) return { useProxy: true, bypassReason: '' };",
      '    let parsed = null;',
      "    try { parsed = JSON.parse(String(r.stdout || '').trim()); } catch { }",
      "    const reason = (parsed && parsed.reason) ? String(parsed.reason) : (r.status === 2 ? 'proxy_port_unreachable' : 'proxy_probe_unavailable');",
      '    if (r.status !== 2 || !isStatusFileBypassed(statusFile)) {',
      '      writeFallbackStatus(statusFile, String(job.proxyUrl), reason);',
      '    }',
      '    return { useProxy: false, bypassReason: reason };',
      '  } catch {',
      "    writeFallbackStatus(statusFile, String(job.proxyUrl), 'proxy_probe_unavailable');",
      "    return { useProxy: false, bypassReason: 'proxy_probe_unavailable' };",
      '  }',
      '}',
      '',
      '(async () => {',
      '  await sleep(600);',
      '  const initialPids = listTargetPids();',
      '  if (initialPids.length > 0) {',
      '    closeMainWindows(initialPids);',
      '    const deadline = Date.now() + 8000;',
      '    while (Date.now() < deadline) {',
      '      if (!initialPids.some(isPidAlive)) break;',
      '      await sleep(250);',
      '    }',
      '    const remaining = listTargetPids();',
      '    if (remaining.length > 0) {',
      '      forceKillPids(remaining);',
      '      const forceDeadline = Date.now() + 3000;',
      '      while (Date.now() < forceDeadline) {',
      '        if (!remaining.some(isPidAlive)) break;',
      '        await sleep(200);',
      '      }',
      '    }',
      '  }',
      '  await sleep(400);',
      '  if (portFile) {',
      '    try { if (fs.existsSync(portFile)) fs.unlinkSync(portFile); } catch { }',
      '  }',
      '  const { useProxy, bypassReason } = runProxyProbe();',
      '  const finalArgs = [];',
      '  if (Array.isArray(job.baseArgs)) { for (const a of job.baseArgs) finalArgs.push(String(a)); }',
      '  if (useProxy && Array.isArray(job.proxyArgs)) { for (const a of job.proxyArgs) finalArgs.push(String(a)); }',
      '  const childEnv = { ...process.env };',
      '  const removeEnvCI = (key) => {',
      "    const low = String(key || '').toLowerCase();",
      '    for (const k of Object.keys(childEnv)) { if (k.toLowerCase() === low) delete childEnv[k]; }',
      '  };',
      '  if (Array.isArray(job.unsetEnv)) { for (const k of job.unsetEnv) removeEnvCI(k); }',
      "  if (useProxy && job.env && typeof job.env === 'object') {",
      '    for (const [k, v] of Object.entries(job.env)) { removeEnvCI(k); childEnv[k] = String(v); }',
      "    removeEnvCI('AG_METER_PROXY_BYPASSED');",
      "    removeEnvCI('AG_METER_PROXY_BYPASS_REASON');",
      '  } else if (job.proxyEnabled && job.proxyUrl) {',
      "    const hasNoTun = Object.entries(childEnv).some(([k, v]) => k.toLowerCase() === 'ag_meter_no_tun_launch' && String(v) === '1');",
      '    if (hasNoTun && Array.isArray(job.managedProxyKeys)) { for (const mk of job.managedProxyKeys) removeEnvCI(mk); }',
      "    childEnv.AG_METER_PROXY_BYPASSED = '1';",
      '    if (bypassReason) childEnv.AG_METER_PROXY_BYPASS_REASON = bypassReason;',
      '  }',
      '  if (exe) {',
      '    const exeDir = path.dirname(exe);',
      '    let safeCwd = undefined;',
      '    try { if (exeDir && fs.existsSync(exeDir) && fs.statSync(exeDir).isDirectory()) safeCwd = exeDir; } catch { }',
      "    const child = spawn(exe, finalArgs, { cwd: safeCwd, env: childEnv, detached: true, stdio: 'ignore', windowsHide: false });",
      "    child.on('error', () => {});",
      '    child.unref();',
      '  }',
      '  try { fs.unlinkSync(jobPath); } catch { }',
      '  if (ackPath) { try { fs.unlinkSync(ackPath); } catch { } }',
      '})().catch(() => { process.exitCode = 1; });'
    ].join('\n') + '\n';
    fs.writeFileSync(jobJsPath, nodeWorkerScript, 'utf8');

    const workerScript = [
      'param([string]$JobPath)',
      'if (-not (Test-Path -LiteralPath $JobPath)) { exit 1 }',
      '$job = Get-Content -LiteralPath $JobPath -Raw -Encoding UTF8 | ConvertFrom-Json',
      'if ($job.ackPath) { try { Set-Content -LiteralPath ([string]$job.ackPath) -Value (\'{"pid":\' + $PID + \',"runner":"powershell"}\') -Encoding UTF8 } catch {} }',
      'Start-Sleep -Milliseconds 600',
      '$exe = [string]$job.execPath',
      '$portFile = [string]$job.portFile',
      'function Normalize-WinPath([string]$p) {',
      '  if (-not $p) { return "" }',
      '  $trimmed = $p.Trim().Trim(\'"\')',
      '  if (-not $trimmed) { return "" }',
      '  try { return [System.IO.Path]::GetFullPath($trimmed).TrimEnd(\'\\\') } catch { return $trimmed.Replace(\'/\', \'\\\').TrimEnd(\'\\\') }',
      '}',
      'function Format-Win32Arg([string]$v) {',
      '  if ($null -eq $v -or $v.Length -eq 0) { return \'""\' }',
      '  if ($v -notmatch \'[\\s"]\') { return $v }',
      '  $esc = [regex]::Replace($v, \'(\\\\*)"\', \'$1$1\\"\')',
      '  $esc = [regex]::Replace($esc, \'(\\\\*)$\', \'$1$1\')',
      '  return \'"\' + $esc + \'"\'',
      '}',
      '$exeNorm = Normalize-WinPath $exe',
      'function Get-TargetHostProcs {',
      '  if (-not $exeNorm) { return @() }',
      '  $rawList = @()',
      '  try { $rawList = @(Get-CimInstance Win32_Process | Select-Object ProcessId,ExecutablePath,CommandLine) } catch { try { $rawList = @(Get-WmiObject Win32_Process | Select-Object ProcessId,ExecutablePath,CommandLine) } catch { return @() } }',
      '  return @($rawList | Where-Object { $_.ExecutablePath -and (($_.ExecutablePath -ieq $exe) -or ((Normalize-WinPath ([string]$_.ExecutablePath)) -ieq $exeNorm)) -and (([string]$_.CommandLine) -notmatch \'ELECTRON_RUN_AS_NODE\') })',
      '}',
      '$procs = @(Get-TargetHostProcs)',
      'foreach ($p in $procs) { try { $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($gp -and $gp.MainWindowHandle -ne 0) { [void]$gp.CloseMainWindow() } } catch {} }',
      '$deadline = (Get-Date).AddSeconds(8)',
      'while ((Get-Date) -lt $deadline) {',
      '  $alive = @(Get-TargetHostProcs)',
      '  if ($alive.Count -eq 0) { break }',
      '  Start-Sleep -Milliseconds 250',
      '}',
      '$left = @(Get-TargetHostProcs)',
      'foreach ($p in $left) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }',
      '$forceDeadline = (Get-Date).AddSeconds(3)',
      'while ((Get-Date) -lt $forceDeadline) {',
      '  $stillAlive = @(Get-TargetHostProcs)',
      '  if ($stillAlive.Count -eq 0) { break }',
      '  Start-Sleep -Milliseconds 200',
      '}',
      'Start-Sleep -Milliseconds 400',
      'if ($portFile -and (Test-Path -LiteralPath $portFile)) { Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue }',
      'function Redact-ProxyUrlForStatus([string]$raw) {',
      '  if (-not $raw) { return "" }',
      '  $s = $raw.Trim()',
      '  try {',
      '    $u = New-Object System.Uri($s)',
      '    $ub = New-Object System.UriBuilder($u)',
      '    $ub.UserName = ""',
      '    $ub.Password = ""',
      '    return $ub.Uri.AbsoluteUri.TrimEnd("/")',
      '  } catch {',
      '    return ([regex]::Replace($s, "//[^/@\\s]+@", "//")).Trim()',
      '  }',
      '}',
      'function Test-StatusFileBypassed([string]$statusFile) {',
      '  if (-not $statusFile -or -not (Test-Path -LiteralPath $statusFile -PathType Leaf)) { return $false }',
      '  try {',
      '    $stObj = Get-Content -LiteralPath $statusFile -Raw -Encoding UTF8 | ConvertFrom-Json',
      '    return [bool]($stObj -and $stObj.bypassed -eq $true)',
      '  } catch {',
      '    return $false',
      '  }',
      '}',
      'function Write-FallbackProxyStatus([string]$statusFile, [string]$proxyUrl, [string]$reason) {',
      '  if (-not $statusFile) { return }',
      '  $dir = [System.IO.Path]::GetDirectoryName($statusFile)',
      '  $leaf = [System.IO.Path]::GetFileName($statusFile)',
      '  $rand = [System.Guid]::NewGuid().ToString("N").Substring(0, 12)',
      '  $tmp = Join-Path $dir ("." + $leaf + "." + $PID + "." + $rand + ".tmp")',
      '  $moved = $false',
      '  try {',
      '    if ($dir -and -not (Test-Path -LiteralPath $dir -PathType Container)) {',
      '      New-Item -ItemType Directory -Path $dir -Force | Out-Null',
      '    }',
      '    $epoch = New-Object System.DateTime(1970, 1, 1, 0, 0, 0, [System.DateTimeKind]::Utc)',
      '    $ts = [int64](([System.DateTime]::UtcNow - $epoch).TotalMilliseconds)',
      '    $payload = [ordered]@{',
      '      ts = $ts',
      '      bypassed = $true',
      '      reason = $reason',
      '      proxyUrlRedacted = (Redact-ProxyUrlForStatus $proxyUrl)',
      '      suggestedProxyUrl = $null',
      '      entry = "windows-relaunch"',
      '      elapsedMs = 0',
      '      attempts = 1',
      '    }',
      '    $json = ($payload | ConvertTo-Json -Depth 4) + "`n"',
      '    $enc = New-Object System.Text.UTF8Encoding($false)',
      '    [System.IO.File]::WriteAllText($tmp, $json, $enc)',
      '    for ($attempt = 0; $attempt -lt 6; $attempt++) {',
      '      try {',
      '        Move-Item -LiteralPath $tmp -Destination $statusFile -Force -ErrorAction Stop',
      '        $moved = $true',
      '        break',
      '      } catch {',
      '        if ($attempt -ge 5) { throw }',
      '        Start-Sleep -Milliseconds (25 * ($attempt + 1))',
      '      }',
      '    }',
      '  } catch {} finally {',
      '    if (-not $moved -and (Test-Path -LiteralPath $tmp -PathType Leaf)) {',
      '      Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue',
      '    }',
      '  }',
      '}',
      '$useProxy = $false',
      '$bypassReason = ""',
      'if ($job.proxyEnabled -and $job.proxyUrl) {',
      '  $probeScript = [string]$job.probeScriptPath',
      '  $statusFile = [string]$job.statusFilePath',
      '  if ($probeScript -and (Test-Path -LiteralPath $probeScript)) {',
      '    try {',
      '      $pPsi = New-Object System.Diagnostics.ProcessStartInfo',
      '      $pPsi.FileName = $exe',
      '      $pPsi.UseShellExecute = $false',
      '      $pPsi.CreateNoWindow = $true',
      '      foreach ($polluteKey in @("NODE_OPTIONS", "NODE_CHANNEL_FD", "NODE_CHANNEL_SERIALIZATION_MODE", "NODE_UNIQUE_ID")) {',
      '        if ($pPsi.EnvironmentVariables.ContainsKey($polluteKey)) { [void]$pPsi.EnvironmentVariables.Remove($polluteKey) }',
      '      }',
      '      if ($job.unsetEnv) {',
      '        foreach ($uName in $job.unsetEnv) {',
      '          $uStr = [string]$uName',
      '          if ($uStr -and $uStr -ine "ELECTRON_RUN_AS_NODE" -and $pPsi.EnvironmentVariables.ContainsKey($uStr)) { [void]$pPsi.EnvironmentVariables.Remove($uStr) }',
      '        }',
      '      }',
      '      $pPsi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1"',
      '      $pArgs = @($probeScript, "--url", [string]$job.proxyUrl, "--max-wait", "5000", "--entry", "windows-relaunch")',
      '      if ($statusFile) { $pArgs += @("--status-file", $statusFile) }',
      '      $pEsc = @()',
      '      foreach ($pa in $pArgs) { $pEsc += (Format-Win32Arg ([string]$pa)) }',
      '      $pPsi.Arguments = ($pEsc -join " ")',
      '      $pProc = [System.Diagnostics.Process]::Start($pPsi)',
      '      if ($pProc -and $pProc.WaitForExit(7000)) {',
      '        if ($pProc.ExitCode -eq 0) {',
      '          $useProxy = $true',
      '        } else {',
      '          $bypassReason = if ($pProc.ExitCode -eq 2) { "proxy_port_unreachable" } else { "proxy_probe_unavailable" }',
      '          if ($pProc.ExitCode -ne 2 -or -not (Test-StatusFileBypassed $statusFile)) {',
      '            Write-FallbackProxyStatus $statusFile ([string]$job.proxyUrl) $bypassReason',
      '          }',
      '        }',
      '      } else {',
      '        try { if ($pProc -and -not $pProc.HasExited) { $pProc.Kill() } } catch {}',
      '        $bypassReason = "proxy_probe_timeout"',
      '        Write-FallbackProxyStatus $statusFile ([string]$job.proxyUrl) $bypassReason',
      '      }',
      '    } catch {',
      '      $bypassReason = "proxy_probe_unavailable"',
      '      Write-FallbackProxyStatus $statusFile ([string]$job.proxyUrl) $bypassReason',
      '    }',
      '  } else {',
      '    $bypassReason = "proxy_probe_unavailable"',
      '    Write-FallbackProxyStatus $statusFile ([string]$job.proxyUrl) $bypassReason',
      '  }',
      '}',
      '$finalArgs = @()',
      'if ($job.baseArgs) { foreach ($ba in $job.baseArgs) { $finalArgs += [string]$ba } }',
      'if ($useProxy -and $job.proxyArgs) { foreach ($pa in $job.proxyArgs) { $finalArgs += [string]$pa } }',
      '$psi = New-Object System.Diagnostics.ProcessStartInfo',
      '$psi.FileName = $exe',
      '$psi.WorkingDirectory = [System.IO.Path]::GetDirectoryName($exe)',
      '$psi.UseShellExecute = $false',
      'if ($finalArgs.Count -gt 0) {',
      '  $escaped = @()',
      '  foreach ($a in $finalArgs) {',
      '    $escaped += (Format-Win32Arg ([string]$a))',
      '  }',
      '  $psi.Arguments = ($escaped -join " ")',
      '}',
      'if ($job.unsetEnv) {',
      '  foreach ($uName in $job.unsetEnv) {',
      '    $uStr = [string]$uName',
      '    if ($uStr -and $psi.EnvironmentVariables.ContainsKey($uStr)) { [void]$psi.EnvironmentVariables.Remove($uStr) }',
      '  }',
      '}',
      'if ($useProxy -and $job.env) {',
      '  foreach ($prop in $job.env.PSObject.Properties) {',
      '    $psi.EnvironmentVariables[$prop.Name] = [string]$prop.Value',
      '  }',
      '  if ($psi.EnvironmentVariables.ContainsKey("AG_METER_PROXY_BYPASSED")) { [void]$psi.EnvironmentVariables.Remove("AG_METER_PROXY_BYPASSED") }',
      '  if ($psi.EnvironmentVariables.ContainsKey("AG_METER_PROXY_BYPASS_REASON")) { [void]$psi.EnvironmentVariables.Remove("AG_METER_PROXY_BYPASS_REASON") }',
      '} elseif ($job.proxyEnabled -and $job.proxyUrl) {',
      '  if ($psi.EnvironmentVariables["AG_METER_NO_TUN_LAUNCH"] -eq "1" -and $job.managedProxyKeys) {',
      '    foreach ($mk in $job.managedProxyKeys) { if ($psi.EnvironmentVariables.ContainsKey([string]$mk)) { [void]$psi.EnvironmentVariables.Remove([string]$mk) } }',
      '  }',
      '  $psi.EnvironmentVariables["AG_METER_PROXY_BYPASSED"] = "1"',
      '  if ($bypassReason) { $psi.EnvironmentVariables["AG_METER_PROXY_BYPASS_REASON"] = $bypassReason }',
      '}',
      '[void][System.Diagnostics.Process]::Start($psi)',
      'Remove-Item -LiteralPath $JobPath -Force -ErrorAction SilentlyContinue',
      'if ($job.ackPath) { Remove-Item -LiteralPath ([string]$job.ackPath) -Force -ErrorAction SilentlyContinue }'
    ].join('\r\n') + '\r\n';
    fs.writeFileSync(jobPsPath, workerScript, 'utf8');

    const escPs = (s) => `'${String(s || '').replace(/'/g, "''")}'`;
    const hasStandaloneNode = Boolean(nodeExe);
    const workerExe = hasStandaloneNode ? nodeExe : psExe;
    const workerArgsStr = hasStandaloneNode
      ? [jobJsPath, jobJsonPath].map(quoteWindowsCommandLineArg).join(' ')
      : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', jobPsPath, '-JobPath', jobJsonPath].map(quoteWindowsCommandLineArg).join(' ');
    const workerDir = path.win32.dirname(hasStandaloneNode ? jobJsPath : jobPsPath);
    const fallbackStartStmt = hasStandaloneNode
      ? `Start-Process -FilePath ${escPs(nodeExe)} -ArgumentList @(${escPs(jobJsPath)},${escPs(jobJsonPath)}) -WindowStyle Hidden`
      : `Start-Process -FilePath ${escPs(psExe)} -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',${escPs(jobPsPath)},'-JobPath',${escPs(jobJsonPath)}) -WindowStyle Hidden`;

    const dispatchScript = [
      `$ackPath = ${escPs(ackJsonPath)}`,
      `$workerExe = ${escPs(workerExe)}`,
      `$workerArgs = ${escPs(workerArgsStr)}`,
      `$workerDir = ${escPs(workerDir)}`,
      'function Wait-WorkerAck([int]$timeoutMs) {',
      '  $deadline = (Get-Date).AddMilliseconds($timeoutMs)',
      '  while ((Get-Date) -lt $deadline) {',
      '    if (Test-Path -LiteralPath $ackPath) { return $true }',
      '    Start-Sleep -Milliseconds 100',
      '  }',
      '  return (Test-Path -LiteralPath $ackPath)',
      '}',
      '$launched = $false',
      'try {',
      '  Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class AgyExplorerShellExec {',
      '  [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  interface IServiceProvider {',
      '    [PreserveSig]',
      '    int QueryService(ref Guid guidService, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObject);',
      '  }',
      '  [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  interface IShellBrowser {',
      '    void _1(); void _2(); void _3(); void _4(); void _5(); void _6();',
      '    void _7(); void _8(); void _9(); void _10(); void _11(); void _12();',
      '    [PreserveSig]',
      '    int QueryActiveShellView([MarshalAs(UnmanagedType.IUnknown)] out object ppshv);',
      '  }',
      '  [ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  interface IShellView {',
      '    void _1(); void _2(); void _3(); void _4(); void _5(); void _6();',
      '    void _7(); void _8(); void _9(); void _10(); void _11(); void _12();',
      '    [PreserveSig]',
      '    int GetItemObject(uint uItem, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);',
      '  }',
      '  public static bool Run(object desktopDisp, string file, string args, string dir) {',
      '    if (desktopDisp == null) return false;',
      '    IServiceProvider sp = (IServiceProvider)desktopDisp;',
      '    Guid sidTopLevelBrowser = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");',
      '    Guid iidShellBrowser = new Guid("000214E2-0000-0000-C000-000000000046");',
      '    object browserObj;',
      '    if (sp.QueryService(ref sidTopLevelBrowser, ref iidShellBrowser, out browserObj) != 0 || browserObj == null) return false;',
      '    IShellBrowser browser = (IShellBrowser)browserObj;',
      '    object viewObj;',
      '    if (browser.QueryActiveShellView(out viewObj) != 0 || viewObj == null) return false;',
      '    IShellView view = (IShellView)viewObj;',
      '    Guid iidDispatch = new Guid("00020400-0000-0000-C000-000000000046");',
      '    object folderViewObj;',
      '    if (view.GetItemObject(0, ref iidDispatch, out folderViewObj) != 0 || folderViewObj == null) return false;',
      '    object appObj = folderViewObj.GetType().InvokeMember("Application", System.Reflection.BindingFlags.GetProperty, null, folderViewObj, null);',
      '    appObj.GetType().InvokeMember("ShellExecute", System.Reflection.BindingFlags.InvokeMethod, null, appObj, new object[] { file, args, dir, "open", 0 });',
      '    return true;',
      '  }',
      '}',
      '"@ -ErrorAction Stop',
      '  $shell = New-Object -ComObject Shell.Application',
      '  $wins = $shell.Windows()',
      '  $hwnd = 0',
      '  $desktop = $wins.FindWindowSW(0, $null, 8, [ref]$hwnd, 1)',
      '  if ([AgyExplorerShellExec]::Run($desktop, $workerExe, $workerArgs, $workerDir)) {',
      '    $launched = Wait-WorkerAck 1800',
      '  }',
      '} catch {}',
      'if (-not $launched) {',
      '  try {',
      '    $cmdLine = \'"\' + $workerExe + \'" \' + $workerArgs',
      '    $startup = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly',
      '    $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmdLine; ProcessStartupInformation = $startup }',
      '    if ($res.ReturnValue -eq 0) { $launched = Wait-WorkerAck 1800 }',
      '  } catch {}',
      '}',
      'if (-not $launched) {',
      `  ${fallbackStartStmt}`,
      '}'
    ].join('\r\n') + '\r\n';
    fs.writeFileSync(dispatchPsPath, `\uFEFF${dispatchScript}`, 'utf8');

    const dispatchTimeoutMs = clampTimeoutMs(options.timeoutMs, 15000, 1000, 60000);
    const child = spawnFn(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', dispatchPsPath], {
      detached: false,
      stdio: 'ignore',
      windowsHide: true,
      timeout: dispatchTimeoutMs,
      env: launchEnv
    });
    if (child && typeof child.unref === 'function') child.unref();
    return {
      ok: true,
      supported: true,
      relaunching: true,
      detachedViaExplorer: true,
      detachedViaWmi: true,
      workerRuntime: hasStandaloneNode ? 'node' : 'powershell',
      platform,
      execPath,
      cdpEnabled,
      proxyEnabled: proxySpec.enabled,
      launchArgs
    };
  }

  if (platform === 'darwin') {
    const shQuote = (s) => `'${String(s || '').replace(/'/g, `'\\''`)}'`;
    const baseArgsStr = buildDesktopLaunchArgs({ cdpEnabled, proxySpec: { enabled: false } }).map(shQuote).join(' ');
    const fullArgsStr = launchArgs.map(shQuote).join(' ');
    const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
    const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
    const directBin = execPath.endsWith('.app')
      ? path.posix.join(execPath, 'Contents', 'MacOS', 'Antigravity')
      : execPath;
    const appBundleMatch = directBin.match(/^(.*?\.app)(?:[\\/]|$)/);
    const appBundlePath = appBundleMatch ? appBundleMatch[1] : '';
    const quitStep = appBundlePath
      ? `osascript -e ${shQuote(`tell application (POSIX file "${appBundlePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}") to quit`)} >/dev/null 2>&1 || true`
      : 'true';
    const findPidsFn = 'find_target_pids() { ps -axo pid=,comm= 2>/dev/null | awk -v bin="$TARGET_BIN" -v self="$$" \'{ pid=$1; $1=""; sub(/^[ \\t]+/, ""); if (pid != self && $0 == bin) print pid }\'; }';
    const proxyOpenEnvFlags = (proxySpec.enabled && proxySpec.proxyUrl)
      ? [
          `HTTP_PROXY=${proxySpec.proxyUrl}`,
          `HTTPS_PROXY=${proxySpec.proxyUrl}`,
          `ALL_PROXY=${proxySpec.proxyUrl}`,
          `http_proxy=${proxySpec.proxyUrl}`,
          `https_proxy=${proxySpec.proxyUrl}`,
          `all_proxy=${proxySpec.proxyUrl}`,
          ...(proxySpec.envNoProxy ? [
            `NO_PROXY=${proxySpec.envNoProxy}`,
            `no_proxy=${proxySpec.envNoProxy}`
          ] : []),
          'AG_METER_NO_TUN_LAUNCH=1'
        ].map((kv) => `--env ${shQuote(kv)}`)
      : [];
    const proxyEnvFlagsStr = proxyOpenEnvFlags.join(' ');
    const bypassEnvFlagsStr = `--env ${shQuote('AG_METER_PROXY_BYPASSED=1')}`;
    const nohupFallback = (argsStr) => `(nohup "$TARGET_BIN"${argsStr ? ` ${argsStr}` : ''} >/dev/null 2>&1 </dev/null &)`;
    const openLaunch = (argsStr, envFlagsStr = '') => {
      const fallback = nohupFallback(argsStr);
      if (!appBundlePath) return fallback;
      const plainOpen = `open -a ${shQuote(appBundlePath)}${argsStr ? ` --args ${argsStr}` : ''} >/dev/null 2>&1`;
      if (envFlagsStr) {
        const envOpen = `open -a ${shQuote(appBundlePath)} ${envFlagsStr}${argsStr ? ` --args ${argsStr}` : ''} >/dev/null 2>&1`;
        return `${envOpen} || ${plainOpen} || ${fallback}`;
      }
      return `${plainOpen} || ${fallback}`;
    };
    const launchStep = (proxySpec.enabled && proxySpec.proxyUrl)
      ? [
          ...buildPosixProxyProbeLines({ shQuote, proxySpec, probeScriptPath, statusFilePath, entryName: 'macos-relaunch' }),
          `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
          `if [ "$AG_PROXY_USE" = "1" ]; then ${openLaunch(fullArgsStr, proxyEnvFlagsStr)}; else ${openLaunch(baseArgsStr, bypassEnvFlagsStr)}; fi`
        ].join('\n')
      : [
          `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
          String(process.env.AG_METER_NO_TUN_LAUNCH || '').trim() === '1' ? `unset ${MANAGED_PROXY_ENV_KEYS.join(' ')}` : 'true',
          openLaunch(baseArgsStr)
        ].join('\n');
    const cmd = [
      'sleep 0.5',
      `TARGET_BIN=${shQuote(directBin)}`,
      findPidsFn,
      quitStep,
      'PIDS=$(find_target_pids); if [ -n "$PIDS" ]; then kill -TERM $PIDS >/dev/null 2>&1 || true; fi',
      'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do PIDS=$(find_target_pids); [ -z "$PIDS" ] && break; sleep 0.4; done',
      `rm -f ${shQuote(portFile)}`,
      launchStep
    ].join('\n');
    const child = spawnFn('/bin/sh', ['-c', cmd], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: stripManagedProxyEnv(launchEnv).env
    });
    if (child && typeof child.unref === 'function') child.unref();
    return { ok: true, supported: true, relaunching: true, platform, execPath: directBin, cdpEnabled, proxyEnabled: proxySpec.enabled, launchArgs };
  }

  const shQuote = (s) => `'${String(s || '').replace(/'/g, `'\\''`)}'`;
  const baseArgsStr = buildDesktopLaunchArgs({ cdpEnabled, proxySpec: { enabled: false } }).map(shQuote).join(' ');
  const fullArgsStr = launchArgs.map(shQuote).join(' ');
  const probeScriptPath = resolveLaunchProxyProbeScriptPath(options);
  const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
  const linuxFindPidsFn = [
    'find_target_pids() {',
    '  for p in /proc/[0-9]*; do',
    '    pid=${p#/proc/}',
    '    [ "$pid" = "$$" ] && continue',
    '    exe=$(readlink -f "$p/exe" 2>/dev/null || true)',
    '    if [ -n "$exe" ] && { [ "$exe" = "$TARGET_BIN" ] || [ "$exe" = "$RESOLVED_BIN" ]; }; then printf "%s\\n" "$pid"; fi',
    '  done',
    '}'
  ].join('\n');
  const linuxLaunchStep = (proxySpec.enabled && proxySpec.proxyUrl)
    ? [
        ...buildPosixProxyProbeLines({ shQuote, proxySpec, probeScriptPath, statusFilePath, entryName: 'linux-relaunch' }),
        `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
        'if [ "$AG_PROXY_USE" = "1" ]; then',
        `  nohup "$TARGET_BIN"${fullArgsStr ? ` ${fullArgsStr}` : ''} >/dev/null 2>&1 </dev/null &`,
        'else',
        `  nohup "$TARGET_BIN"${baseArgsStr ? ` ${baseArgsStr}` : ''} >/dev/null 2>&1 </dev/null &`,
        'fi'
      ].join('\n')
    : [
        `unset ${NODE_CHILD_ONLY_ENV_KEYS.join(' ')}`,
        String(process.env.AG_METER_NO_TUN_LAUNCH || '').trim() === '1' ? `unset ${MANAGED_PROXY_ENV_KEYS.join(' ')}` : 'true',
        `nohup "$TARGET_BIN"${baseArgsStr ? ` ${baseArgsStr}` : ''} >/dev/null 2>&1 </dev/null &`
      ].join('\n');
  const cmd = [
    'sleep 0.5',
    `TARGET_BIN=${shQuote(execPath)}`,
    'RESOLVED_BIN=$(readlink -f "$TARGET_BIN" 2>/dev/null || printf "%s" "$TARGET_BIN")',
    linuxFindPidsFn,
    'PIDS=$(find_target_pids); if [ -n "$PIDS" ]; then kill -TERM $PIDS >/dev/null 2>&1 || true; fi',
    'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do PIDS=$(find_target_pids); [ -z "$PIDS" ] && break; sleep 0.4; done',
    `rm -f ${shQuote(portFile)}`,
    linuxLaunchStep
  ].join('\n');
  const child = spawnFn('/bin/sh', ['-c', cmd], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: stripManagedProxyEnv(launchEnv).env
  });
  if (child && typeof child.unref === 'function') child.unref();
  return { ok: true, supported: true, relaunching: true, platform, execPath, cdpEnabled, proxyEnabled: proxySpec.enabled, launchArgs };
}

function inspectLauncherStatus(options = {}) {
  const platform = options.platform || process.platform;
  const stateDir = options.stateDir || getStateDir();
  const rawFs = options._rawFs || options.rawFs || fs;
  const proxySpec = resolveEffectiveProxyLaunchSpec({ ...options, stateDir });
  const execPath = resolveDesktopExecutable({ ...options, platform });
  const portFile = path.join(getAppDataDir(options), 'Antigravity', 'DevToolsActivePort');
  const devToolsPort = readDevToolsPortCached(portFile, { ...options, _rawFs: rawFs, platform });

  const launcherDir = path.join(stateDir, 'launchers');
  let launchConfig = null;
  let shortcutRecords = null;
  if (platform === 'win32') {
    const winCfgPath = path.join(launcherDir, 'launch-config.json');
    const winRecPath = path.join(launcherDir, WINDOWS_SHORTCUT_RECORDS_NAME);
    if (typeof rawFs.existsSync !== 'function' || rawFs.existsSync(winCfgPath)) {
      launchConfig = readLauncherJsonCached(winCfgPath, { ...options, _rawFs: rawFs, platform });
    }
    if (typeof rawFs.existsSync !== 'function' || rawFs.existsSync(winRecPath)) {
      shortcutRecords = readLauncherJsonCached(winRecPath, { ...options, _rawFs: rawFs, platform });
    }
  } else if (platform === 'darwin') {
    const macCfgPath = path.join(launcherDir, 'mac-launch-config.json');
    if (typeof rawFs.existsSync !== 'function' || rawFs.existsSync(macCfgPath)) {
      launchConfig = readLauncherJsonCached(macCfgPath, { ...options, _rawFs: rawFs, platform });
    }
  } else {
    const linuxRecPath = path.join(launcherDir, LINUX_DESKTOP_RECORDS_NAME);
    if (typeof rawFs.existsSync !== 'function' || rawFs.existsSync(linuxRecPath)) {
      shortcutRecords = readLauncherJsonCached(linuxRecPath, { ...options, _rawFs: rawFs, platform });
    }
  }

  return cloneLauncherConfigValue({
    platform,
    execPath,
    devToolsPortFile: portFile,
    devToolsPort,
    cdpPortDetected: Boolean(devToolsPort),
    launchConfig,
    shortcutRecords,
    proxySpec: {
      enabled: proxySpec.enabled,
      proxyUrl: proxySpec.redactedProxyUrl || '',
      chromiumBypass: proxySpec.chromiumBypass || ''
    }
  });
}

module.exports = {
  REMOTE_DEBUG_FLAG,
  MAC_NATIVE_LAUNCHER_NAME,
  MAC_LEGACY_NATIVE_LAUNCHER_NAME,
  LAUNCHER_CONFIG_CACHE_MAX,
  resolveEffectiveProxyLaunchSpec,
  ensureDebugFlagInArgs,
  stripManagedProxyArgs,
  stripManagedProxyEnv,
  stripNodeChildOnlyEnv,
  MANAGED_PROXY_ENV_KEYS,
  NODE_CHILD_ONLY_ENV_KEYS,
  buildDesktopLaunchArgs,
  buildDesktopLaunchEnv,
  resolveDesktopExecutable,
  resolveWindowsPowerShellExe,
  resolveWindowsRunnerRuntime,
  clearLauncherRuntimeCache,
  normalizeLauncherCachePath,
  readLauncherJsonCached,
  readLauncherTextCached,
  readDevToolsPortCached,
  invalidateLauncherConfigCache,
  getLauncherConfigCacheStats,
  clearLauncherConfigCacheForTest,
  inspectExistingMacLauncher,
  ensureWindowsProxyLauncherFiles,
  atomicWriteLauncherFileSync,
  atomicWriteLauncherJsonSync,
  buildWindowsShortcutPatchPsScript,
  resolveCdpMode,
  patchWindowsCommandString,
  patchWindowsRunRegistryMap,
  patchLinuxDesktopEntry,
  resolveNativeMacLauncherAppPath,
  installNativeMacLauncherApp,
  removeNativeMacLauncherApp,
  configureDesktopLaunchEntries,
  quoteWindowsCommandLineArg,
  filterWindowsTargetProcessEntries,
  relaunchDesktopHost,
  inspectLauncherStatus
};
