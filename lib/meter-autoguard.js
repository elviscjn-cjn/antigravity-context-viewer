'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { getStateDir } = require('./asar-engine');
const storage = require('./meter-storage');
const { loadModulesConfig, saveModulesConfig, getModulesConfigPath } = require('./modules-config');
const {
  lstatIfPresent,
  commandTargetsScript,
  createHookPaths,
  hasUnsafeChildPath,
  readHooksJsonSafe,
  archiveScriptBackup,
  withHooksJsonLockSync,
  withHooksJsonLockAsync
} = require('./meter-rehydrate');

const HOOK_NAME = 'antigravity-auto-guard';
const SCRIPT_FILENAME = 'auto_guard_hook.js';
const TOOL_MATCHER = 'run_command|write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content';
const TOOL_MATCHER_LIST = Object.freeze(TOOL_MATCHER.split('|'));
const TOOL_MATCHER_SET = new Set(TOOL_MATCHER_LIST);
const TOOL_MATCHER_RE = new RegExp(`^(?:${TOOL_MATCHER})$`);
const VALID_MODES = Object.freeze(['smart', 'strict_auto', 'guard_only']);
const VALID_MODE_SET = new Set(VALID_MODES);
const MODE_ALIAS_MAP = new Map([
  ['strict', 'strict_auto'],
  ['strict_auto', 'strict_auto'],
  ['guard', 'guard_only'],
  ['guard_only', 'guard_only'],
  ['smart', 'smart']
]);

const BUNDLED_SCRIPT_CACHE_MAX = 16;
const DEPLOYED_SHA_CACHE_MAX = 64;
const NODE_PROBE_CACHE_MAX = 32;
const CONFIG_SNAPSHOT_CACHE_MAX = 32;
const CONFIG_SNAPSHOT_MAX_BYTES = 1024 * 1024;
const bundledScriptCache = new Map();
const deployedScriptShaCache = new Map();
const configSnapshotCache = new Map();
const configSnapshotStats = {
  hits: 0,
  misses: 0,
  parses: 0,
  invalidations: 0,
  evictions: 0,
  writes: 0,
  writeSkips: 0,
  fallbacks: 0
};
let lastDefaultBundledScriptPath = null;

function setBoundedMapEntry(map, key, val, maxEntries, stats = null) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
    if (stats) stats.evictions += 1;
  }
}

function normalizeAutoGuardCachePathKey(filePath, platform = process.platform) {
  const resolved = path.resolve(String(filePath || ''));
  return platform === 'win32'
    ? resolved.replace(/\\/g, '/').toLowerCase()
    : resolved;
}

function cloneAutoGuardCacheValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch {}
  }
  if (Array.isArray(value)) {
    return value.map(item => cloneAutoGuardCacheValue(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneAutoGuardCacheValue(v);
  }
  return out;
}

function stableAutoGuardSerialize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(item => (item === undefined ? 'null' : stableAutoGuardSerialize(item))).join(',') + ']';
  }
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableAutoGuardSerialize(value[k])).join(',') + '}';
}

function areAutoGuardStatesSemanticallyEqual(prevState, nextState) {
  if (!prevState || typeof prevState !== 'object' || !nextState || typeof nextState !== 'object') {
    return false;
  }
  const normalizeForCompare = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'lastUpdated') continue;
      out[k] = v;
    }
    if ('mode' in out) out.mode = normalizeAutoGuardMode(out.mode);
    if ('protectOutsideWorkspace' in out) out.protectOutsideWorkspace = out.protectOutsideWorkspace !== false;
    return out;
  };
  return stableAutoGuardSerialize(normalizeForCompare(prevState)) === stableAutoGuardSerialize(normalizeForCompare(nextState));
}

function invalidateAutoGuardConfigCache(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return 0;
  const platform = options.platform || process.platform;
  const normKey = normalizeAutoGuardCachePathKey(filePath, platform);
  let removed = 0;
  for (const prefix of ['state|', 'json|']) {
    if (configSnapshotCache.delete(prefix + normKey)) {
      configSnapshotStats.invalidations += 1;
      removed += 1;
    }
  }
  return removed;
}

function readAutoGuardConfigSnapshotCached(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const resolved = path.resolve(filePath);
  const normKey = normalizeAutoGuardCachePathKey(resolved, platform);
  const cacheKey = 'json|' + normKey;
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Math.floor(Number(options.maxBytes))
    : CONFIG_SNAPSHOT_MAX_BYTES;
  const canCache = fsImpl === fs || options.allowCustomFsCache === true;
  const bypassCache = options.bypassCache === true || options.forceRefresh === true || options.noCache === true || !canCache;

  let stat;
  try {
    stat = fsImpl.statSync(resolved);
    if (!stat || !stat.isFile() || stat.size > maxBytes) {
      if (canCache && configSnapshotCache.delete(cacheKey)) {
        configSnapshotStats.invalidations += 1;
      }
      return null;
    }
  } catch {
    if (canCache && configSnapshotCache.delete(cacheKey)) {
      configSnapshotStats.invalidations += 1;
    }
    return null;
  }

  if (!bypassCache) {
    const cached = configSnapshotCache.get(cacheKey);
    if (cached) {
      if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        configSnapshotCache.delete(cacheKey);
        configSnapshotCache.set(cacheKey, cached);
        configSnapshotStats.hits += 1;
        return cloneAutoGuardCacheValue(cached.data);
      }
      configSnapshotCache.delete(cacheKey);
      configSnapshotStats.invalidations += 1;
    }
  }

  configSnapshotStats.misses += 1;
  try {
    const raw = fsImpl.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    configSnapshotStats.parses += 1;
    if (!bypassCache) {
      setBoundedMapEntry(
        configSnapshotCache,
        cacheKey,
        {
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          data: cloneAutoGuardCacheValue(parsed)
        },
        CONFIG_SNAPSHOT_CACHE_MAX,
        configSnapshotStats
      );
    }
    return cloneAutoGuardCacheValue(parsed);
  } catch {
    if (canCache && configSnapshotCache.delete(cacheKey)) {
      configSnapshotStats.invalidations += 1;
    }
    return null;
  }
}

function writeAutoGuardStateJsonSync(targetPath, data, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const storageImpl = opts.storage || storage;
  const forceWrite = opts.forceWrite === true || opts.force === true;
  const writeOpts = { ...opts };
  delete writeOpts.storage;
  delete writeOpts.forceWrite;
  delete writeOpts.force;

  let res;
  if (!forceWrite && storageImpl && typeof storageImpl.safeWriteJsonIfChangedSync === 'function') {
    res = storageImpl.safeWriteJsonIfChangedSync(targetPath, data, writeOpts);
  } else if (storageImpl && typeof storageImpl.safeWriteJsonSync === 'function') {
    if (!forceWrite) configSnapshotStats.fallbacks += 1;
    res = storageImpl.safeWriteJsonSync(targetPath, data, writeOpts);
  } else {
    throw new Error('storage.safeWriteJsonSync is unavailable');
  }

  if (res && res.ok) {
    if (res.skippedUnchanged) {
      configSnapshotStats.writeSkips += 1;
    } else {
      configSnapshotStats.writes += 1;
      invalidateAutoGuardConfigCache(targetPath, opts);
    }
  }
  return res;
}

function getAutoGuardCacheStats() {
  return {
    configSnapshots: {
      size: configSnapshotCache.size,
      maxEntries: CONFIG_SNAPSHOT_CACHE_MAX,
      ...configSnapshotStats
    },
    bundledScripts: {
      size: bundledScriptCache.size,
      maxEntries: BUNDLED_SCRIPT_CACHE_MAX
    },
    deployedScriptSha: {
      size: deployedScriptShaCache.size,
      maxEntries: DEPLOYED_SHA_CACHE_MAX
    },
    nodeProbes: {
      size: nodeProbeCache.size,
      maxEntries: NODE_PROBE_CACHE_MAX
    }
  };
}

function clearAutoGuardCachesForTest() {
  bundledScriptCache.clear();
  deployedScriptShaCache.clear();
  nodeProbeCache.clear();
  configSnapshotCache.clear();
  configSnapshotStats.hits = 0;
  configSnapshotStats.misses = 0;
  configSnapshotStats.parses = 0;
  configSnapshotStats.invalidations = 0;
  configSnapshotStats.evictions = 0;
  configSnapshotStats.writes = 0;
  configSnapshotStats.writeSkips = 0;
  configSnapshotStats.fallbacks = 0;
  lastDefaultBundledScriptPath = null;
}

function invalidateDeployedScriptShaCache(filePath) {
  if (!filePath) return;
  try {
    deployedScriptShaCache.delete(path.resolve(filePath));
  } catch {}
}

function isWatchedAutoGuardTool(toolName) {
  if (typeof toolName !== 'string' || !toolName) return false;
  return TOOL_MATCHER_SET.has(toolName.trim());
}

function normalizeAutoGuardMode(mode) {
  const raw = String(mode || '').trim().toLowerCase();
  return MODE_ALIAS_MAP.get(raw) || 'smart';
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isTestModeActive() {
  return (
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
}

function resolveGeminiConfigDir(options = {}) {
  if (options && typeof options.configDir === 'string' && options.configDir.trim()) {
    return path.resolve(options.configDir.trim());
  }
  if (options && typeof options.homeDir === 'string' && options.homeDir.trim()) {
    return path.join(path.resolve(options.homeDir.trim()), '.gemini', 'config');
  }
  if (process.env.AG_METER_GEMINI_CONFIG_DIR && process.env.AG_METER_GEMINI_CONFIG_DIR.trim()) {
    return path.resolve(process.env.AG_METER_GEMINI_CONFIG_DIR.trim());
  }
  if (isTestModeActive()) {
    const baseState =
      options && typeof options.stateDir === 'string' && options.stateDir.trim()
        ? path.resolve(options.stateDir.trim())
        : process.env.AG_METER_STATE_DIR
          ? getStateDir()
          : os.tmpdir();
    return path.join(baseState, 'isolated-gemini-config');
  }
  return path.join(os.homedir(), '.gemini', 'config');
}

const DEFAULT_BUNDLED_CANDIDATES = Object.freeze([
  path.join(__dirname, 'autoguard', SCRIPT_FILENAME),
  path.join(__dirname, 'dist', 'autoguard', SCRIPT_FILENAME),
  path.join(__dirname, '..', 'autoguard', SCRIPT_FILENAME)
]);

function readBundledScriptCached(candPath) {
  const resolved = path.resolve(candPath);
  let st;
  try {
    st = fs.statSync(resolved);
  } catch {
    bundledScriptCache.delete(resolved);
    return null;
  }
  if (!st.isFile()) {
    bundledScriptCache.delete(resolved);
    return null;
  }
  const cached = bundledScriptCache.get(resolved);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
    return {
      path: cached.path,
      content: cached.content,
      sha256: cached.sha256
    };
  }
  try {
    const buf = fs.readFileSync(resolved);
    const entry = {
      size: st.size,
      mtimeMs: st.mtimeMs,
      path: resolved,
      content: buf.toString('utf8'),
      sha256: sha256Buffer(buf)
    };
    setBoundedMapEntry(bundledScriptCache, resolved, entry, BUNDLED_SCRIPT_CACHE_MAX);
    return {
      path: entry.path,
      content: entry.content,
      sha256: entry.sha256
    };
  } catch {
    bundledScriptCache.delete(resolved);
    return null;
  }
}

function readDeployedScriptShaCached(filePath) {
  const resolved = path.resolve(filePath);
  let st;
  try {
    st = fs.statSync(resolved);
  } catch {
    deployedScriptShaCache.delete(resolved);
    return { installed: false, sha256: null };
  }
  if (!st.isFile()) {
    deployedScriptShaCache.delete(resolved);
    return { installed: false, sha256: null };
  }
  const cached = deployedScriptShaCache.get(resolved);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
    return { installed: true, sha256: cached.sha256 };
  }
  try {
    const sha256 = sha256Buffer(fs.readFileSync(resolved));
    setBoundedMapEntry(deployedScriptShaCache, resolved, { size: st.size, mtimeMs: st.mtimeMs, sha256 }, DEPLOYED_SHA_CACHE_MAX);
    return { installed: true, sha256 };
  } catch {
    deployedScriptShaCache.delete(resolved);
    return { installed: false, sha256: null };
  }
}

function resolveBundledAutoGuardScript(options = {}) {
  const hasExplicit = Boolean(options && typeof options.bundledScriptPath === 'string' && options.bundledScriptPath.trim());
  if (hasExplicit) {
    const explicitHit = readBundledScriptCached(options.bundledScriptPath.trim());
    if (explicitHit) return explicitHit;
  } else if (lastDefaultBundledScriptPath) {
    const fastHit = readBundledScriptCached(lastDefaultBundledScriptPath);
    if (fastHit) return fastHit;
    lastDefaultBundledScriptPath = null;
  }

  for (const cand of DEFAULT_BUNDLED_CANDIDATES) {
    const hit = readBundledScriptCached(cand);
    if (hit) {
      if (!hasExplicit) lastDefaultBundledScriptPath = hit.path;
      return hit;
    }
  }
  return { path: null, content: null, sha256: null };
}

function collectNodeCandidates(options = {}) {
  if (Array.isArray(options._candidates)) {
    return options._candidates
      .map(item => (typeof item === 'string'
        ? { command: item.trim(), preferBare: false }
        : { command: String(item?.command || '').trim(), preferBare: Boolean(item?.preferBare) }))
      .filter(item => Boolean(item.command));
  }
  const platform = options.platform || process.platform;
  const candidates = [];
  const seen = new Set();
  const pushCandidate = (command, preferBare) => {
    const clean = String(command || '').trim();
    if (!clean) return;
    const dedupeKey = platform === 'win32' ? clean.toLowerCase() : clean;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    candidates.push({ command: clean, preferBare });
  };
  const customNodePath = typeof options.nodePath === 'string' ? options.nodePath.trim() : '';
  if (customNodePath) {
    pushCandidate(customNodePath, false);
  }
  const envNode = options.envNode !== undefined ? String(options.envNode || '').trim() : String(process.env.AG_METER_NODE || '').trim();
  if (envNode) {
    pushCandidate(envNode, false);
  }
  pushCandidate('node', true);
  if (!process.versions?.electron) {
    pushCandidate(process.execPath, false);
  }
  if (platform === 'win32') {
    const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    for (const exe of [
      path.join(progFiles, 'nodejs', 'node.exe'),
      path.join(localAppData, 'Programs', 'nodejs', 'node.exe')
    ]) {
      try {
        if (fs.existsSync(exe)) pushCandidate(exe, false);
      } catch {}
    }
  } else {
    for (const exe of ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']) {
      try {
        if (fs.existsSync(exe)) pushCandidate(exe, false);
      } catch {}
    }
  }
  return candidates;
}

const NODE_PROBE_CACHE_TTL_MS = 30_000;
const NODE_PROBE_NEGATIVE_CACHE_TTL_MS = 15_000;
const nodeProbeCache = new Map();

function getNodeProbeCacheParams(options = {}) {
  const platform = options.platform || process.platform;
  const customNodePath = typeof options.nodePath === 'string' ? options.nodePath.trim() : '';
  const envNode = options.envNode !== undefined ? String(options.envNode || '') : (process.env.AG_METER_NODE || '');
  const envPath = options.envPath !== undefined ? String(options.envPath || '') : (process.env.PATH || '');
  const now = typeof options._now === 'function' ? options._now() : Date.now();
  const bypassCache = options.bypassCache === true || options.forceRefresh === true || options.noCache === true || Boolean(customNodePath);
  const negativeTtlMs = Number.isFinite(Number(options.negativeCacheTtlMs)) && Number(options.negativeCacheTtlMs) >= 0
    ? Number(options.negativeCacheTtlMs)
    : NODE_PROBE_NEGATIVE_CACHE_TTL_MS;
  const cacheKey = `${platform}|${customNodePath}|${envNode}|${envPath}`;
  return { customNodePath, now, bypassCache, negativeTtlMs, cacheKey };
}

function readNodeProbeCacheEntry(cacheKey, now, negativeTtlMs) {
  const cached = nodeProbeCache.get(cacheKey);
  if (!cached) return null;
  const ttl = cached.value && cached.value.ok === true ? NODE_PROBE_CACHE_TTL_MS : negativeTtlMs;
  if (now - cached.ts < ttl) {
    return { ...cached.value };
  }
  nodeProbeCache.delete(cacheKey);
  return null;
}

function resolveNodeForHook(options = {}) {
  if (typeof options._nodeProbe === 'function') {
    return options._nodeProbe();
  }
  const { customNodePath, now, bypassCache, negativeTtlMs, cacheKey } = getNodeProbeCacheParams(options);
  if (!bypassCache) {
    const hit = readNodeProbeCacheEntry(cacheKey, now, negativeTtlMs);
    if (hit) return hit;
  }

  const execFileSyncFn = typeof options._execFileSync === 'function' ? options._execFileSync : childProcess.execFileSync;
  for (const cand of collectNodeCandidates(options)) {
    try {
      const out = String(execFileSyncFn(cand.command, ['-p', 'process.versions.electron ? "electron" : process.version'], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }) || '').trim();
      if (out && out !== 'electron') {
        const res = {
          ok: true,
          command: cand.preferBare ? 'node' : cand.command,
          version: out
        };
        if (!customNodePath && options.noCache !== true && options.bypassCache !== true) {
          setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: now, value: res }, NODE_PROBE_CACHE_MAX);
        }
        return res;
      }
    } catch {}
  }
  const failRes = { ok: false, command: null, version: null };
  if (!customNodePath && options.noCache !== true && options.bypassCache !== true) {
    setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: now, value: failRes }, NODE_PROBE_CACHE_MAX);
  }
  return failRes;
}

async function resolveNodeForHookAsync(options = {}) {
  if (typeof options._nodeProbe === 'function') {
    return await options._nodeProbe();
  }
  const { customNodePath, now, bypassCache, negativeTtlMs, cacheKey } = getNodeProbeCacheParams(options);
  if (!bypassCache) {
    const hit = readNodeProbeCacheEntry(cacheKey, now, negativeTtlMs);
    if (hit) return hit;
  }

  const execFileFn = typeof options._execFile === 'function' ? options._execFile : childProcess.execFile;
  for (const cand of collectNodeCandidates(options)) {
    const out = await new Promise((resolve) => {
      execFileFn(
        cand.command,
        ['-p', 'process.versions.electron ? "electron" : process.version'],
        { encoding: 'utf8', timeout: 2500, windowsHide: true },
        (err, stdout) => {
          resolve(err ? '' : String(stdout || '').trim());
        }
      );
    });
    if (out && out !== 'electron') {
      const res = {
        ok: true,
        command: cand.preferBare ? 'node' : cand.command,
        version: out
      };
      if (!customNodePath && options.noCache !== true && options.bypassCache !== true) {
        setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: now, value: res }, NODE_PROBE_CACHE_MAX);
      }
      return res;
    }
  }
  const failRes = { ok: false, command: null, version: null };
  if (!customNodePath && options.noCache !== true && options.bypassCache !== true) {
    setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: now, value: failRes }, NODE_PROBE_CACHE_MAX);
  }
  return failRes;
}

const WIN_UNSAFE_RE = /[\s"&|<>^%()!']/;
const POSIX_SAFE_RE = /^[A-Za-z0-9_./:@+-]+$/;
const SINGLE_QUOTE_RE = /'/g;
const CMD_ESCAPE_RE = /([\^&|<>()"])/g;
const PERCENT_RE = /%/g;
const DOUBLE_QUOTE_RE = /"/g;
const BACKSLASH_RE = /\\/g;
const SLASH_RE = /\//g;

function sanitizeAutoGuardRendererOptions(rawOptions, action = 'status') {
  const safe = {};
  if (!rawOptions || typeof rawOptions !== 'object') return safe;
  if (action === 'restore' && rawOptions.force === true) {
    safe.force = true;
  }
  if (action === 'apply') {
    if (typeof rawOptions.mode === 'string') {
      const normalizedMode = normalizeAutoGuardMode(rawOptions.mode);
      if (VALID_MODE_SET.has(normalizedMode)) {
        safe.mode = normalizedMode;
      }
    }
    if (typeof rawOptions.protectOutsideWorkspace === 'boolean') {
      safe.protectOutsideWorkspace = rawOptions.protectOutsideWorkspace;
    }
  }
  return safe;
}

function quotePosixArg(arg) {
  const s = String(arg || '');
  if (POSIX_SAFE_RE.test(s)) return s;
  return `'${s.replace(SINGLE_QUOTE_RE, `'\\''`)}'`;
}

function escapeCmdSetVal(val) {
  return String(val || '').replace(PERCENT_RE, '%%').replace(CMD_ESCAPE_RE, '^$1');
}

function buildAutoGuardHookCommand(nodeCmd, deployedScriptPath, platform = process.platform) {
  const nodeBin = String(nodeCmd || 'node').trim();
  const normScript = String(deployedScriptPath || '').replace(BACKSLASH_RE, '/');

  if (platform !== 'win32') {
    return `${quotePosixArg(nodeBin)} ${quotePosixArg(normScript)}`;
  }

  const nodeUnsafe = WIN_UNSAFE_RE.test(nodeBin);
  const scriptUnsafe = WIN_UNSAFE_RE.test(normScript);
  if (!nodeUnsafe && !scriptUnsafe) {
    return `${nodeBin} ${normScript}`;
  }

  const b64 = Buffer.from(normScript, 'utf8').toString('base64');
  const runnerArgs = `-e require(Buffer.from('${b64}','base64').toString('utf8')).runCliHook()`;
  if (!nodeUnsafe) {
    return `${nodeBin} ${runnerArgs}`;
  }

  const nodeDir = path.win32.dirname(nodeBin).replace(SLASH_RE, '\\');
  const nodeBase = path.win32.basename(nodeBin);
  if (!WIN_UNSAFE_RE.test(nodeBase) && nodeDir && nodeDir !== '.' && !nodeDir.includes(';')) {
    return `set PATH=${escapeCmdSetVal(nodeDir)};%PATH%&&${nodeBase} ${runnerArgs}`;
  }
  const safeNodeBin = nodeBin.replace(PERCENT_RE, '%%').replace(DOUBLE_QUOTE_RE, '""');
  return `call "${safeNodeBin}" ${runnerArgs}`;
}

function openAutoGuardConfig(options) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, SCRIPT_FILENAME, platform);
  const { hooksJsonPath, hooksDir, deployedScriptPath, rootCheck } = paths;
  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  return { configDir, paths, hooksRead, platform };
}

function getAutoGuardCfgOpts(options = {}) {
  if (options && typeof options.stateDir === 'string' && options.stateDir.trim()) {
    return { stateDir: path.resolve(options.stateDir.trim()) };
  }
  if (isTestModeActive() && !process.env.AG_METER_STATE_DIR) {
    return { stateDir: path.join(os.tmpdir(), 'ag-meter-isolated-test-state') };
  }
  return {};
}

const CORRUPT_MODULES_CFG_ERR = 'modules.json 配置文件已损坏，为保护其他模块设置与恢复基线已中止写入';

function readAutoGuardModuleState(options = {}) {
  const cfgOpts = getAutoGuardCfgOpts(options);
  const cfgPath = getModulesConfigPath(cfgOpts);
  const platform = options.platform || process.platform;
  const cacheKey = 'state|' + normalizeAutoGuardCachePathKey(cfgPath, platform);
  const useCache = options?.bypassCache !== true && options?.forceRefresh !== true && options?.noCache !== true;

  let stat = null;
  try {
    const st = fs.statSync(cfgPath);
    if (st && st.isFile()) stat = st;
  } catch {}

  if (useCache && stat) {
    const cached = configSnapshotCache.get(cacheKey);
    if (cached) {
      if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        configSnapshotCache.delete(cacheKey);
        configSnapshotCache.set(cacheKey, cached);
        configSnapshotStats.hits += 1;
        const cloned = cloneAutoGuardCacheValue(cached.data);
        Object.defineProperties(cloned, {
          _configCorrupted: { value: false, enumerable: false },
          _configError: { value: null, enumerable: false }
        });
        return cloned;
      }
      configSnapshotCache.delete(cacheKey);
      configSnapshotStats.invalidations += 1;
    }
  } else if (!stat && configSnapshotCache.delete(cacheKey)) {
    configSnapshotStats.invalidations += 1;
  }

  configSnapshotStats.misses += 1;
  const cfg = loadModulesConfig(cfgOpts);
  const state = {
    enabled: false,
    managed: false,
    baselineCaptured: false,
    mode: 'smart',
    protectOutsideWorkspace: true,
    hadPreexistingHook: false,
    preexistingHook: null,
    hadPreexistingScript: false,
    preexistingScriptBackupPath: null,
    lastUpdated: null,
    ...(cfg?.modules?.autoguard || {})
  };
  state.mode = normalizeAutoGuardMode(state.mode);
  state.protectOutsideWorkspace = state.protectOutsideWorkspace !== false;
  const corrupted = Boolean(cfg?.__configCorrupted);
  if (useCache && !corrupted) {
    let freshStat = stat;
    try {
      const stAfter = fs.statSync(cfgPath);
      if (stAfter && stAfter.isFile()) freshStat = stAfter;
    } catch {}
    if (freshStat) {
      setBoundedMapEntry(
        configSnapshotCache,
        cacheKey,
        {
          mtimeMs: freshStat.mtimeMs,
          size: freshStat.size,
          data: cloneAutoGuardCacheValue(state)
        },
        CONFIG_SNAPSHOT_CACHE_MAX,
        configSnapshotStats
      );
    }
  } else if (corrupted && configSnapshotCache.delete(cacheKey)) {
    configSnapshotStats.invalidations += 1;
  }
  Object.defineProperties(state, {
    _configCorrupted: { value: corrupted, enumerable: false },
    _configError: { value: cfg?.__configError || null, enumerable: false }
  });
  return state;
}

function writeAutoGuardModuleState(patch, options = {}) {
  const cfgOpts = getAutoGuardCfgOpts(options);
  const cfgPath = getModulesConfigPath(cfgOpts);
  const cfg = loadModulesConfig(cfgOpts);
  if (cfg && cfg.__configCorrupted) {
    throw new Error(CORRUPT_MODULES_CFG_ERR);
  }
  if (!cfg.modules) cfg.modules = {};
  const prevEntry = cfg.modules.autoguard && typeof cfg.modules.autoguard === 'object'
    ? cfg.modules.autoguard
    : null;
  const candidate = {
    enabled: false,
    managed: false,
    baselineCaptured: false,
    mode: 'smart',
    protectOutsideWorkspace: true,
    hadPreexistingHook: false,
    preexistingHook: null,
    hadPreexistingScript: false,
    preexistingScriptBackupPath: null,
    ...(prevEntry || {}),
    ...patch
  };
  candidate.mode = normalizeAutoGuardMode(candidate.mode);
  candidate.protectOutsideWorkspace = candidate.protectOutsideWorkspace !== false;

  const forceWrite = Boolean(options && options.forceWrite === true);
  const unchangedPayload = Boolean(
    !forceWrite &&
    prevEntry &&
    fs.existsSync(cfgPath) &&
    areAutoGuardStatesSemanticallyEqual(prevEntry, candidate)
  );
  if (unchangedPayload) {
    const res = writeAutoGuardStateJsonSync(cfgPath, cfg, {
      storage: options._storage || storage
    });
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }

  invalidateAutoGuardConfigCache(cfgPath);
  cfg.modules.autoguard = {
    ...candidate,
    lastUpdated: new Date().toISOString()
  };
  if (options && options._storage) {
    const res = writeAutoGuardStateJsonSync(cfgPath, cfg, {
      storage: options._storage,
      forceWrite: true
    });
    invalidateAutoGuardConfigCache(cfgPath);
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }
  saveModulesConfig(cfg, cfgOpts);
  configSnapshotStats.writes += 1;
  invalidateAutoGuardConfigCache(cfgPath);
}

function extractCommandFromPreToolUse(entry) {
  const groups = Array.isArray(entry?.PreToolUse) ? entry.PreToolUse : [];
  for (const grp of groups) {
    if (!grp || typeof grp !== 'object') continue;
    if (typeof grp.command === 'string' && (grp.command.includes(SCRIPT_FILENAME) || grp.command.includes(HOOK_NAME))) {
      return grp.command;
    }
    const hooks = Array.isArray(grp.hooks) ? grp.hooks : [];
    for (const h of hooks) {
      if (h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(SCRIPT_FILENAME)) {
        return h.command;
      }
      if (h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes('Buffer.from')) {
        return h.command;
      }
    }
  }
  return null;
}

function isPluginManagedHookEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const extraKeys = Object.keys(entry).filter(k => k !== 'enabled' && k !== 'PreToolUse');
  if (extraKeys.length > 0) return false;
  return Boolean(extractCommandFromPreToolUse(entry));
}

function buildAutoGuardStatus(options = {}, nodeInfo = null, preloadedBundled = null) {
  const { configDir, paths, hooksRead, platform } = openAutoGuardConfig(options);
  const { rootCheck, hooksDir, deployedScriptPath } = paths;
  const bundled = preloadedBundled || resolveBundledAutoGuardScript(options);
  const modState = readAutoGuardModuleState(options);
  const modulesConfigValid = !modState._configCorrupted;
  const otherHookNames = hooksRead.valid
    ? Object.keys(hooksRead.data).filter(k => k !== HOOK_NAME)
    : [];

  let hookRegistered = false;
  let hookEnabled = false;
  let currentCommand = null;
  if (hooksRead.valid && hooksRead.data[HOOK_NAME] && typeof hooksRead.data[HOOK_NAME] === 'object' && !Array.isArray(hooksRead.data[HOOK_NAME])) {
    const entry = hooksRead.data[HOOK_NAME];
    const cmd = extractCommandFromPreToolUse(entry);
    if (cmd) {
      hookRegistered = true;
      hookEnabled = entry.enabled !== false;
      currentCommand = cmd;
    }
  }

  let scriptInstalled = false;
  let scriptMatchesBundled = false;
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, deployedScriptPath], rootCheck.resolvedConfigDir, platform)
  ) {
    const deployedMeta = readDeployedScriptShaCached(deployedScriptPath);
    scriptInstalled = deployedMeta.installed;
    scriptMatchesBundled = Boolean(deployedMeta.installed && bundled.sha256 && deployedMeta.sha256 === bundled.sha256);
  }

  const nodeReady = Boolean(nodeInfo && nodeInfo.ok);
  let status = 'not_installed';
  let errorKey = null;
  let error = null;

  if (!hooksRead.valid) {
    status = 'corrupt_hooks_json';
    errorKey = hooksRead.errorKey;
    error = hooksRead.error;
  } else if (hookRegistered && hookEnabled) {
    if (!scriptInstalled) {
      status = 'broken';
      errorKey = 'autoguard.err.missingScript';
      error = 'hooks.json 已注册 antigravity-auto-guard，但缺失脚本 auto_guard_hook.js';
    } else if (!nodeReady) {
      status = 'broken';
      errorKey = 'autoguard.err.noNode';
      error = '未检测到可用的 Node.js 运行时';
    } else {
      status = 'enabled';
    }
  } else if (hookRegistered && !hookEnabled) {
    status = 'disabled';
  }

  return {
    supported: true,
    status,
    enabled: status === 'enabled',
    mode: modState.mode,
    protectOutsideWorkspace: modState.protectOutsideWorkspace,
    hookName: HOOK_NAME,
    hookRegistered,
    hookEnabled,
    scriptInstalled,
    scriptMatchesBundled,
    bundledAvailable: Boolean(bundled.path),
    configDir,
    hooksJsonPath: path.join(configDir, 'hooks.json'),
    hooksFileExists: hooksRead.exists,
    hooksFileValid: hooksRead.valid,
    modulesConfigValid,
    deployedScriptPath: paths.logicalScriptPath,
    otherHookNames,
    nodeReady,
    nodeVersion: nodeInfo?.version || null,
    nodeCommand: nodeInfo?.command || null,
    command: currentCommand,
    errorKey,
    error
  };
}

function getAutoGuardStatus(options = {}) {
  const nodeInfo = resolveNodeForHook(options);
  return buildAutoGuardStatus(options, nodeInfo);
}

async function getAutoGuardStatusAsync(options = {}) {
  const nodeInfo = await resolveNodeForHookAsync(options);
  return buildAutoGuardStatus(options, nodeInfo);
}

function changeAutoGuardUnlocked(options, nodeInfo, operation) {
  const { paths, hooksRead, platform } = openAutoGuardConfig(options);
  const bundled = resolveBundledAutoGuardScript(options);
  const result = data => ({ ...data, status: buildAutoGuardStatus(options, nodeInfo, bundled) });
  if (!hooksRead.valid) {
    return result({ ok: false, errorKey: hooksRead.errorKey, error: hooksRead.error });
  }
  const modState = readAutoGuardModuleState({ ...options, bypassCache: true });
  const forceRemove = operation === executeRestoreAutoGuard && options.force === true;
  if (modState._configCorrupted && !forceRemove) {
    return result({ ok: false, errorKey: 'rehydrate.err.corruptModulesJson', error: CORRUPT_MODULES_CFG_ERR });
  }
  const sameInstallation = paths.matchesBaseline(modState, () => {
    const entry = hooksRead.data[HOOK_NAME];
    const groups = entry?.PreToolUse;
    return {
      registered: isPluginManagedHookEntry(entry) && Array.isArray(groups) && groups.length === 1 &&
        groups[0]?.hooks?.length === 1 &&
        commandTargetsScript(groups[0].hooks[0]?.command, paths.logicalScriptPath, platform),
      sha256: bundled.sha256
    };
  });
  if (!sameInstallation) {
    return result({ ok: false, errorKey: 'rehydrate.err.symlinkBlocked', error: 'Auto Guard 配置目录或备份路径与接管记录不一致，已中止修改' });
  }
  let original = null;
  if (operation !== executeDisableAutoGuard) {
    try {
      paths.assertSafe(paths.hooksDir, paths.deployedScriptPath, paths.deployedScriptPath + '.bak', paths.prePluginBak);
    } catch (err) {
      return result({ ok: false, errorKey: 'rehydrate.err.symlinkBlocked', error: err.message });
    }
    if (modState.preexistingScriptBackupPath) {
      original = paths.readBackup(modState);
      if (!original && (!forceRemove || lstatIfPresent(paths.prePluginBak))) {
        return result({ ok: false, errorKey: 'rehydrate.err.missingBackup', error: '原始脚本备份缺失或内容不符，已中止操作' });
      }
    }
  }
  try {
    return result(operation({ options, nodeInfo, paths, hooksRead, platform, modState, original, forceRemove, bundled }));
  } catch (err) {
    return result({ ok: false, ...(err.errorKey ? { errorKey: err.errorKey } : {}), error: err.message });
  }
}

function formatAutoGuardLockError(err, options, nodeInfo) {
  if (err && err.code === 'EHOOKSLOCKBUSY') {
    return {
      ok: false,
      reason: 'busy',
      errorKey: err.errorKey || 'rehydrate.err.hooksLockBusy',
      error: err.message,
      status: buildAutoGuardStatus(options, nodeInfo)
    };
  }
  return {
    ok: false,
    ...(err?.errorKey ? { errorKey: err.errorKey } : {}),
    error: err?.message || String(err),
    status: buildAutoGuardStatus(options, nodeInfo)
  };
}

function changeAutoGuard(options, nodeInfo, operation) {
  try {
    return withHooksJsonLockSync(
      { ...options, _createConfigDirForLock: operation === executeApplyAutoGuard },
      () => changeAutoGuardUnlocked(options, nodeInfo, operation)
    );
  } catch (err) {
    return formatAutoGuardLockError(err, options, nodeInfo);
  }
}

async function changeAutoGuardAsync(options, nodeInfo, operation) {
  try {
    return await withHooksJsonLockAsync(
      { ...options, _createConfigDirForLock: operation === executeApplyAutoGuard },
      () => changeAutoGuardUnlocked(options, nodeInfo, operation)
    );
  } catch (err) {
    return formatAutoGuardLockError(err, options, nodeInfo);
  }
}

function executeApplyAutoGuard({ options, nodeInfo, paths, hooksRead, platform, modState: prevModState, original, bundled: preloadedBundled }) {
  const { hooksJsonPath, deployedScriptPath, prePluginBak } = paths;
  if (!nodeInfo || !nodeInfo.ok) {
    return {
      ok: false,
      errorKey: 'autoguard.err.noNode',
      error: '未检测到 Node.js 运行时，无法启用 Auto 智能审批 Hook'
    };
  }
  const bundled = preloadedBundled || resolveBundledAutoGuardScript(options);
  if (!bundled.path || bundled.content === null) {
    return {
      ok: false,
      errorKey: 'autoguard.err.missingBundledScript',
      error: '未找到随包附带的 auto_guard_hook.js 脚本文件'
    };
  }

  const hookExistedBefore = hooksRead.exists && Object.prototype.hasOwnProperty.call(hooksRead.data, HOOK_NAME);
  const previousScript = paths.readScript();
  const existingScriptShaBefore = previousScript ? sha256Buffer(previousScript) : null;

  const hasSavedBaseline = Boolean(prevModState.managed === true || prevModState.baselineCaptured === true);
  const scriptChanged = existingScriptShaBefore !== bundled.sha256;
  if (!hasSavedBaseline && previousScript && lstatIfPresent(prePluginBak)) {
    return { ok: false, error: '已有未归属的脚本备份，保留原文件' };
  }
  paths.ensureHooksDir();
  if (!hasSavedBaseline) {
    paths.captureBaseline(previousScript, baseline => writeAutoGuardModuleState({
      ...baseline,
      enabled: Boolean(prevModState.enabled),
      hadPreexistingHook: Boolean(hookExistedBefore),
      preexistingHook: hookExistedBefore ? hooksRead.data[HOOK_NAME] : null
    }, options));
  }

  if (scriptChanged) {
    if (hasSavedBaseline && previousScript && !original?.equals(previousScript)) {
      archiveScriptBackup(paths, [previousScript]);
    }
    paths.write(deployedScriptPath, bundled.content, 0o755);
    invalidateDeployedScriptShaCache(deployedScriptPath);
  }

  const hooksObj = { ...hooksRead.data };
  const targetCmd = buildAutoGuardHookCommand(nodeInfo.command, paths.logicalScriptPath, platform);
  const nextEntry = {
    enabled: true,
    PreToolUse: [
      {
        matcher: TOOL_MATCHER,
        hooks: [
          {
            type: 'command',
            command: targetCmd,
            timeout: 8
          }
        ]
      }
    ]
  };
  const hookChanged = JSON.stringify(hooksObj[HOOK_NAME]) !== JSON.stringify(nextEntry);
  if (hookChanged || !hooksRead.exists) {
    hooksObj[HOOK_NAME] = nextEntry;
    paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
  }

  const nextMode = options.mode !== undefined ? normalizeAutoGuardMode(options.mode) : prevModState.mode;
  const nextProtect = typeof options.protectOutsideWorkspace === 'boolean'
    ? options.protectOutsideWorkspace
    : prevModState.protectOutsideWorkspace;
  const settingsChanged = nextMode !== prevModState.mode || nextProtect !== prevModState.protectOutsideWorkspace || prevModState.enabled !== true;

  writeAutoGuardModuleState({
    enabled: true,
    managed: true,
    baselineCaptured: true,
    mode: nextMode,
    protectOutsideWorkspace: nextProtect,
    ...paths.baselineBinding(prevModState)
  }, options);

  return {
    ok: true,
    changed: Boolean(scriptChanged || hookChanged || !hooksRead.exists || prevModState.managed !== true || settingsChanged)
  };
}

function applyAutoGuard(options = {}) {
  return changeAutoGuard(options, resolveNodeForHook(options), executeApplyAutoGuard);
}

async function applyAutoGuardAsync(options = {}) {
  return changeAutoGuardAsync(options, await resolveNodeForHookAsync(options), executeApplyAutoGuard);
}

function executeDisableAutoGuard({ options, paths, hooksRead, modState }) {
  const binding = modState.managed || modState.baselineCaptured
    ? paths.baselineBinding(modState, { allowMissingBackup: true }) : {};
  let changed = false;
  if (hooksRead.exists && hooksRead.data[HOOK_NAME] && typeof hooksRead.data[HOOK_NAME] === 'object' && !Array.isArray(hooksRead.data[HOOK_NAME])) {
    const hooksObj = { ...hooksRead.data };
    if (hooksObj[HOOK_NAME].enabled !== false) {
      hooksObj[HOOK_NAME] = {
        ...hooksObj[HOOK_NAME],
        enabled: false
      };
      paths.write(paths.hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
      changed = true;
    }
  }

  paths.assertSafe();
  writeAutoGuardModuleState({ enabled: false, ...binding }, options);

  return {
    ok: true,
    changed: Boolean(changed || modState.enabled === true)
  };
}

function disableAutoGuard(options = {}) {
  return changeAutoGuard(options, resolveNodeForHook(options), executeDisableAutoGuard);
}

async function disableAutoGuardAsync(options = {}) {
  return changeAutoGuardAsync(options, await resolveNodeForHookAsync(options), executeDisableAutoGuard);
}

function executeRestoreAutoGuard({ options, paths, hooksRead, modState, original, forceRemove, bundled: preloadedBundled }) {
  const { deployedScriptPath, hooksJsonPath, prePluginBak } = paths;
  const isManaged = Boolean(modState.managed === true || modState.baselineCaptured === true);

  if (!forceRemove && !isManaged) {
    if (modState.enabled !== false) {
      writeAutoGuardModuleState({ enabled: false, managed: false, baselineCaptured: false }, options);
    }
    return { ok: true, changed: false, skippedUnmanaged: true };
  }

  const hooksObj = { ...hooksRead.data };
  const hasHook = Object.prototype.hasOwnProperty.call(hooksObj, HOOK_NAME);
  if (!forceRemove && modState.hadPreexistingHook && modState.preexistingHook) {
    if (!hasHook || isPluginManagedHookEntry(hooksObj[HOOK_NAME])) hooksObj[HOOK_NAME] = modState.preexistingHook;
  } else if (hasHook && (forceRemove || isPluginManagedHookEntry(hooksObj[HOOK_NAME]))) {
    delete hooksObj[HOOK_NAME];
  }
  const current = paths.readScript();
  const removeScript = forceRemove || !modState.hadPreexistingScript;
  const restoreScript = !forceRemove && original && !current?.equals(original);
  const archives = forceRemove && original ? [original] : [];
  const bundled = preloadedBundled || resolveBundledAutoGuardScript(options);
  if ((removeScript || restoreScript) && current && !original?.equals(current) &&
      sha256Buffer(current) !== bundled.sha256) {
    archives.push(current);
  }
  archiveScriptBackup(paths, archives);

  if (isManaged && modState.configRootId == null && (!modState.preexistingScriptBackupPath || original)) {
    writeAutoGuardModuleState(paths.baselineBinding(modState), options);
  }
  let changed = JSON.stringify(hooksObj) !== JSON.stringify(hooksRead.data);
  if (changed) paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
  if (removeScript && current) {
    paths.remove(deployedScriptPath);
    invalidateDeployedScriptShaCache(deployedScriptPath);
    changed = true;
  } else if (restoreScript) {
    paths.write(deployedScriptPath, original, 0o755);
    invalidateDeployedScriptShaCache(deployedScriptPath);
    changed = true;
  }

  if (!modState._configCorrupted) {
    paths.assertSafe();
    writeAutoGuardModuleState({
      enabled: false,
      managed: false,
      baselineCaptured: false,
      configRootId: null,
      hadPreexistingHook: false,
      preexistingHook: null,
      hadPreexistingScript: false,
      preexistingScriptBackupPath: null,
      preexistingScriptBackupSha256: null
    }, options);
    if (original && paths.readBackup(modState)?.equals(original)) {
      try { paths.remove(prePluginBak); changed = true; } catch {}
    }
  }

  return { ok: true, changed };
}

function restoreAutoGuard(options = {}) {
  return changeAutoGuard(options, resolveNodeForHook(options), executeRestoreAutoGuard);
}

async function restoreAutoGuardAsync(options = {}) {
  return changeAutoGuardAsync(options, await resolveNodeForHookAsync(options), executeRestoreAutoGuard);
}

module.exports = {
  HOOK_NAME,
  SCRIPT_FILENAME,
  TOOL_MATCHER,
  TOOL_MATCHER_LIST,
  TOOL_MATCHER_RE,
  VALID_MODES,
  NODE_PROBE_NEGATIVE_CACHE_TTL_MS,
  isWatchedAutoGuardTool,
  normalizeAutoGuardMode,
  sanitizeAutoGuardRendererOptions,
  resolveGeminiConfigDir,
  resolveBundledAutoGuardScript,
  resolveNodeForHook,
  resolveNodeForHookAsync,
  escapeCmdSetVal,
  buildAutoGuardHookCommand,
  getAutoGuardStatus,
  getAutoGuardStatusAsync,
  applyAutoGuard,
  applyAutoGuardAsync,
  disableAutoGuard,
  disableAutoGuardAsync,
  restoreAutoGuard,
  restoreAutoGuardAsync,
  CONFIG_SNAPSHOT_CACHE_MAX,
  readAutoGuardConfigSnapshotCached,
  invalidateAutoGuardConfigCache,
  writeAutoGuardStateJsonSync,
  getAutoGuardCacheStats,
  clearAutoGuardCachesForTest
};
