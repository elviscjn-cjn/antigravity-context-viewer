'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { isIsolatedTestPath } = require('./asar-engine');

const LABEL = 'com.elviscjn.antigravity-context-meter';
const WINDOWS_RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const WINDOWS_VALUE_NAME = 'AntigravityContextMeter';
const DEFAULT_MAC_LAUNCHER_NAME = 'Antigravity (Context Viewer)';
const LEGACY_MAC_LAUNCHER_NAME = 'Antigravity (Context Meter)';
const MAC_LAUNCHER_BUNDLE_ID = 'com.elviscjn.antigravity-context-meter.launcher';
const MAC_LAUNCHER_EXECUTABLE = 'launch-antigravity-meter';
const MANAGED_MAC_LAUNCHER_ENTRIES = Object.freeze([
  'launch',
  MAC_LAUNCHER_EXECUTABLE,
  'launch-antigravity-no-tun'
]);
const MIN_NODE_MAJOR = 22;
const MIN_NODE_MINOR = 4;

function assertAutostartWriteIsolated(target, options = {}) {
  if (process.env.AG_METER_TEST_MODE !== '1' || options.allowNonIsolatedInTest === true) return;
  if (target.kind === 'run-key' && typeof options.exec !== 'function') {
    throw new Error('测试模式操作 Windows 登录自启必须提供 exec 注册表 stub，禁止触碰真实 HKCU Run 键');
  }
  if (target.kind === 'launchagent' && target.file && !isIsolatedTestPath(target.file)) {
    throw new Error(`测试模式禁止写入非隔离 LaunchAgent 路径: ${target.file}`);
  }
}

function resolveAutostartTarget(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  if (platform === 'darwin') {
    const dir = path.join(homeDir, 'Library', 'LaunchAgents');
    return { platform, kind: 'launchagent', label: LABEL, dir, file: path.join(dir, `${LABEL}.plist`) };
  }
  if (platform === 'win32') {
    return { platform, kind: 'run-key', label: WINDOWS_VALUE_NAME, dir: null, file: null };
  }
  return { platform, kind: 'unsupported', label: LABEL, dir: null, file: null };
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function writeFileAtomicSameDirSync(filePath, content, options = {}) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const encoding = options.encoding || 'utf8';
  const mode = options.mode;
  let tmpPath = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = path.join(dir, `.${base}.tmp_${process.pid}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`);
    try {
      const writeOpts = mode !== undefined
        ? { encoding, flag: 'wx', mode }
        : { encoding, flag: 'wx' };
      fs.writeFileSync(candidate, content, writeOpts);
      tmpPath = candidate;
      break;
    } catch (err) {
      if (err && err.code === 'EEXIST' && attempt < 4) continue;
      throw err;
    }
  }
  if (!tmpPath) {
    throw new Error(`Failed to allocate atomic temp file for ${filePath}`);
  }
  try {
    if (mode !== undefined) {
      try { fs.chmodSync(tmpPath, mode); } catch { }
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { }
    throw err;
  }
}

function resolveScriptPath(scriptPath) {
  if (!scriptPath) {
    const localCli = path.join(__dirname, 'cli.js');
    if (fs.existsSync(localCli)) return localCli;
    const parentCli = path.resolve(__dirname, '..', 'cli.js');
    return fs.existsSync(parentCli) ? parentCli : localCli;
  }
  const value = String(scriptPath);
  if (path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value)) return value;
  const localTarget = path.resolve(__dirname, value);
  if (fs.existsSync(localTarget)) return localTarget;
  const parentTarget = path.resolve(__dirname, '..', value);
  return fs.existsSync(parentTarget) ? parentTarget : localTarget;
}

function isElectronExecutable(execPath) {
  if (!execPath) return false;
  const base = path.basename(String(execPath)).toLowerCase();
  if (base === 'node' || base === 'node.exe' || base === 'nodejs' || base === 'nodejs.exe') {
    return false;
  }
  return base.includes('antigravity') || base.includes('electron');
}

function parseNodeVersion(raw) {
  const m = String(raw || '').trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3] || 0)
  };
}

function isSupportedNodeVersion(raw) {
  const ver = parseNodeVersion(raw);
  if (!ver) return false;
  if (ver.major > MIN_NODE_MAJOR) return true;
  if (ver.major < MIN_NODE_MAJOR) return false;
  return ver.minor >= MIN_NODE_MINOR;
}

function isUsableNodeBinary(candidate, options = {}) {
  if (!candidate || isElectronExecutable(candidate)) return false;
  const hasCustomProbe = typeof options._probeNodeVersion === 'function';
  const hasCustomExec = typeof options._execFileSync === 'function';
  if (hasCustomProbe) {
    try {
      return isSupportedNodeVersion(options._probeNodeVersion(candidate));
    } catch {
      return false;
    }
  }
  if (hasCustomExec) {
    try {
      const out = options._execFileSync(candidate, ['-v'], {
        encoding: 'utf8',
        timeout: resolveSafeExecTimeout(options.timeout, 3000),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
      return isSupportedNodeVersion(out);
    } catch {
      return false;
    }
  }
  const hasCustomExistsOnly = typeof options._existsSync === 'function';
  const currentExec = options._execPath || process.execPath;
  const isElectronRuntime = options._isElectron !== undefined
    ? Boolean(options._isElectron)
    : Boolean((process.versions && process.versions.electron) || isElectronExecutable(currentExec));
  if (!isElectronRuntime && currentExec && candidate === currentExec && process.version) {
    return isSupportedNodeVersion(process.version);
  }
  if (hasCustomExistsOnly && !fs.existsSync(candidate)) {
    return true;
  }
  try {
    const out = execFileSync(candidate, ['-v'], {
      encoding: 'utf8',
      timeout: resolveSafeExecTimeout(options.timeout, 3000),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    return isSupportedNodeVersion(out);
  } catch {
    return false;
  }
}

function cleanupManagedMacLauncherEntries(macosDir, keepEntryName) {
  const removed = [];
  if (!macosDir || !fs.existsSync(macosDir)) return removed;
  for (const name of MANAGED_MAC_LAUNCHER_ENTRIES) {
    if (name === keepEntryName) continue;
    const entryPath = path.join(macosDir, name);
    try {
      if (fs.existsSync(entryPath) && fs.lstatSync(entryPath).isFile()) {
        fs.unlinkSync(entryPath);
        removed.push(name);
      }
    } catch { }
  }
  return removed;
}

function isSimplifiedChineseEnabled(options = {}) {
  if (typeof options.chinese === 'boolean') return options.chinese;
  if (options.autoDetectChinese === false) return false;
  if (options.modulesConfig && typeof options.modulesConfig === 'object') {
    const zh = options.modulesConfig.modules?.chinese || options.modulesConfig.chinese;
    return Boolean(zh && zh.enabled === true && (!zh.language || zh.language === 'zh-CN'));
  }
  const hasExplicitSource = Boolean(options.stateDir || options.configPath || options.detectChinese === true);
  if (!hasExplicitSource) return false;
  if (process.env.AG_METER_TEST_MODE === '1' && !options.stateDir && !options.configPath && options.allowGlobalConfigInTest !== true) {
    return false;
  }
  try {
    const { getModulesConfigPath, loadModulesConfig } = require('./modules-config');
    const cfgOpts = {
      stateDir: options.stateDir,
      configPath: options.configPath
    };
    if (!cfgOpts.stateDir && !cfgOpts.configPath && options.homeDir && options.homeDir !== os.homedir()) {
      cfgOpts.stateDir = path.join(options.homeDir, '.antigravity-context-meter');
    }
    const cfgPath = getModulesConfigPath(cfgOpts);
    if (!fs.existsSync(cfgPath)) return false;
    const loaded = loadModulesConfig(cfgOpts);
    const zh = loaded?.modules?.chinese;
    return Boolean(zh && zh.enabled === true && (!zh.language || zh.language === 'zh-CN'));
  } catch {
    return false;
  }
}

function resolveHomebrewStableNodePath(cellarNodePath, options = {}) {
  if (!cellarNodePath || typeof cellarNodePath !== 'string') return null;
  const platform = options.platform || process.platform;
  if (platform === 'win32') return null;
  const normalized = path.posix.normalize(cellarNodePath);
  const m = normalized.match(/^(.+?)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/);
  if (!m) return null;

  const prefix = m[1];
  const formula = m[2];
  const existsSyncFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const realpathSyncFn = typeof options._realpathSync === 'function' ? options._realpathSync : fs.realpathSync;

  const safeRealpath = (p) => {
    try {
      return path.posix.normalize(String(realpathSyncFn(p)));
    } catch {
      return null;
    }
  };
  const currentReal = safeRealpath(normalized) || normalized;

  const stableCandidates = formula === 'node'
    ? [
        path.posix.join(prefix, 'bin', 'node'),
        path.posix.join(prefix, 'opt', 'node', 'bin', 'node')
      ]
    : [
        path.posix.join(prefix, 'opt', formula, 'bin', 'node'),
        path.posix.join(prefix, 'bin', 'node')
      ];

  for (const stablePath of stableCandidates) {
    try {
      if (!existsSyncFn(stablePath)) continue;
      const stableReal = safeRealpath(stablePath);
      if (!stableReal || stableReal !== currentReal) continue;
      if (isUsableNodeBinary(stablePath, options)) {
        return stablePath;
      }
    } catch { }
  }
  return null;
}

function isVolatileOrThirdPartyCacheNodePath(candidate, options = {}) {
  if (!candidate || typeof candidate !== 'string') return false;
  const raw = String(candidate).trim();
  if (!raw) return false;
  const norm = raw.replace(/\\/g, '/').toLowerCase();
  if (options.allowedPrivateDir) {
    const allowedNorm = String(options.allowedPrivateDir).replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
    if (allowedNorm && (norm === allowedNorm || norm.startsWith(`${allowedNorm}/`))) {
      return false;
    }
  }
  if (options.hostInstallDir) {
    const hostNorm = String(options.hostInstallDir).replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
    if (hostNorm && (norm === hostNorm || norm.startsWith(`${hostNorm}/`))) {
      return true;
    }
  }
  if (/(?:^|\/)(?:\.cache|library\/caches|fnm_multishells|codex-runtimes|openai\/codex|hermes\/tools|\.hermes|npm-cache|_npx|pnpm-store|yarn\/cache)(?:\/|$)/i.test(norm)) {
    return true;
  }
  if (/(?:^|\/)(?:appdata\/local\/temp|windows\/temp|var\/folders|private\/var\/folders|tmp|temp)(?:\/|$)/i.test(norm)) {
    return true;
  }
  return false;
}

function findStandaloneNodePath(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const existsSyncFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const homeDir = options.homeDir || os.homedir();
  const execPath = options._execPath || process.execPath;
  const allowVolatileCache = options.allowVolatileCache === true;
  const isElectronRuntime = options._isElectron !== undefined
    ? Boolean(options._isElectron)
    : Boolean((process.versions && process.versions.electron) || isElectronExecutable(execPath));
  const candidates = [];

  if (!isElectronRuntime && execPath && !isElectronExecutable(execPath)) {
    candidates.push(execPath);
  }

  if (platform === 'win32') {
    const pathEnv = env.PATH || env.Path || '';
    for (const seg of String(pathEnv).split(';')) {
      const dir = seg.trim().replace(/^"+|"+$/g, '');
      if (dir) candidates.push(path.win32.join(dir, 'node.exe'));
    }
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local');
    candidates.push(
      path.win32.join(pf, 'nodejs', 'node.exe'),
      path.win32.join(pf86, 'nodejs', 'node.exe'),
      path.win32.join(localAppData, 'Programs', 'nodejs', 'node.exe')
    );
    if (env.NVM_SYMLINK) candidates.push(path.win32.join(env.NVM_SYMLINK, 'node.exe'));
    if (env.VOLTA_HOME) candidates.push(path.win32.join(env.VOLTA_HOME, 'bin', 'node.exe'));
    candidates.push(path.win32.join(homeDir, 'scoop', 'shims', 'node.exe'));
    if (allowVolatileCache) {
      candidates.push(
        path.win32.join(homeDir, '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe')
      );
      const codexRuntimesDir = path.win32.join(localAppData, 'OpenAI', 'Codex', 'runtimes', 'cua_node');
      try {
        if (existsSyncFn(codexRuntimesDir) && typeof options._existsSync !== 'function') {
          for (const sub of fs.readdirSync(codexRuntimesDir)) {
            candidates.push(path.win32.join(codexRuntimesDir, sub, 'bin', 'node.exe'));
          }
        }
      } catch {}
    }
  } else {
    const pathEnv = env.PATH || '';
    for (const seg of String(pathEnv).split(':')) {
      const dir = seg.trim();
      if (dir) candidates.push(path.posix.join(dir, 'node'));
    }
    candidates.push(
      '/opt/homebrew/bin/node',
      '/usr/local/bin/node',
      '/usr/bin/node',
      path.posix.join(homeDir, '.local', 'bin', 'node'),
      path.posix.join(homeDir, '.local', 'bin', 'node22')
    );
  }

  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || isElectronExecutable(candidate)) continue;
    if (!allowVolatileCache && isVolatileOrThirdPartyCacheNodePath(candidate, options)) continue;
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (existsSyncFn(candidate) && isUsableNodeBinary(candidate, options)) {
        const stableBrew = resolveHomebrewStableNodePath(candidate, options);
        return stableBrew || candidate;
      }
    } catch {}
  }

  if (platform === 'darwin' && options.skipMacManagerFallback !== true) {
    try {
      const { probeMacStandaloneNodePath } = require('./macos-binary-utils');
      if (typeof probeMacStandaloneNodePath === 'function') {
        const execAdapter = typeof options._probeNodeVersion === 'function'
          ? (bin) => options._probeNodeVersion(bin)
          : (typeof options._execFileSync === 'function'
            ? (bin, args, opts) => options._execFileSync(bin, args, {
                ...(opts && typeof opts === 'object' ? opts : {}),
                timeout: resolveSafeExecTimeout(opts?.timeout, 3000),
                windowsHide: true
              })
            : undefined);
        const probeRes = probeMacStandaloneNodePath({
          _platform: 'darwin',
          env,
          homeDir,
          execPath: isElectronRuntime ? '' : execPath,
          excludeVolatilePaths: !allowVolatileCache,
          _existsSync: existsSyncFn,
          _readdirSync: options._readdirSync,
          _readFileSync: options._readFileSync,
          _readlinkSync: options._readlinkSync,
          _execFileSync: execAdapter
        });
        if (probeRes && probeRes.ok && probeRes.nodePath && !isElectronExecutable(probeRes.nodePath)) {
          if (allowVolatileCache || !isVolatileOrThirdPartyCacheNodePath(probeRes.nodePath, options)) {
            const stableBrew = resolveHomebrewStableNodePath(probeRes.nodePath, options);
            return stableBrew || probeRes.nodePath;
          }
        }
      }
    } catch { }
  }
  return null;
}

function resolveNodePath(nodePath, options = {}) {
  if (nodePath) {
    const stableBrew = resolveHomebrewStableNodePath(nodePath, options);
    return stableBrew || nodePath;
  }
  const execPath = options._execPath || process.execPath;
  const standalone = findStandaloneNodePath(options);
  if (standalone) return standalone;
  return execPath;
}

function buildWatchArgs(options = {}) {
  const scriptPath = resolveScriptPath(options.scriptPath);
  const args = [scriptPath, 'watch'];
  if (options.persistent) args.push('--persistent');
  if (options.noLaunch) args.push('--no-launch');
  if (options.relaunch) args.push('--relaunch');
  if (options.silent) args.push('--silent');
  if (options.liveOnly) args.push('--live-only');
  if (isSimplifiedChineseEnabled(options)) args.push('--chinese');
  if (options.customPath) args.push('--path', String(options.customPath));
  if (options.stateDir) args.push('--state-dir', String(options.stateDir));
  if (options.port) args.push('--port', String(options.port));
  return args;
}

function createElectronAutostartBlockedError(nodePath) {
  return Object.assign(
    new Error(`未检测到独立 Node.js，拒绝以裸 Electron GUI 可执行文件写入登录自启: ${nodePath}`),
    { code: 'EAUTOSTART_ELECTRON_GUI_BLOCKED' }
  );
}

function buildLaunchAgentPlist(options = {}) {
  const nodePath = resolveNodePath(options.nodePath, options);
  const usesElectronHost = isElectronExecutable(nodePath);
  if (usesElectronHost && (options.allowElectronRunAsNode === false || options.rejectElectron === true)) {
    throw createElectronAutostartBlockedError(nodePath);
  }
  const args = [nodePath, ...buildWatchArgs(options)];
  const homeDir = options.homeDir || os.homedir();
  const logPath = options.logPath || path.join(homeDir, 'Library', 'Logs', 'antigravity-context-meter.log');
  const label = options.label || LABEL;
  const localBin = path.posix.join(homeDir, '.local', 'bin');
  const baseEnvPath = options.envPath || `/opt/homebrew/bin:/usr/local/bin:${localBin}:/usr/bin:/bin:/usr/sbin:/sbin`;
  const nodeDir = nodePath && nodePath.includes('/') ? path.posix.dirname(nodePath) : '';
  const envPath = (nodeDir && !baseEnvPath.split(':').includes(nodeDir))
    ? `${nodeDir}:${baseEnvPath}`
    : baseEnvPath;
  const keepAlive = options.persistent === true || options.keepAlive === true;
  const electronEnvBlock = usesElectronHost
    ? '\n    <key>ELECTRON_RUN_AS_NODE</key>\n    <string>1</string>'
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${escapeXml(a)}</string>`).join('\n')}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(envPath)}</string>
    <key>HOME</key>
    <string>${escapeXml(homeDir)}</string>${electronEnvBlock}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <${keepAlive ? 'true' : 'false'}/>${keepAlive ? '\n  <key>ThrottleInterval</key>\n  <integer>10</integer>' : ''}
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${escapeXml(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(logPath)}</string>
</dict>
</plist>
`;
}

function quoteWindowsArg(value) {
  const s = String(value ?? '');
  if (s.length === 0) return '""';
  if (!/[\s"]/.test(s)) return s;
  const escaped = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\*)$/, '$1$1');
  return `"${escaped}"`;
}

function quoteWindowsCmdInnerArg(value) {
  const s = String(value ?? '');
  if (s.length === 0) return '""';
  if (!/[\s"&|<>^()%]/.test(s)) return s;
  const escaped = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\*)$/, '$1$1');
  return `"${escaped}"`;
}

function buildWindowsRunCommand(options = {}) {
  if (options.windowsCommandOverride && typeof options.windowsCommandOverride === 'string') {
    return options.windowsCommandOverride.trim();
  }
  const nodePath = resolveNodePath(options.nodePath, options);
  const watchArgs = buildWatchArgs(options);
  for (const part of [nodePath, ...watchArgs]) {
    if (/[\r\n\0]/.test(String(part ?? ''))) {
      throw Object.assign(new Error('登录自启参数包含非法控制字符'), { code: 'EAUTOSTART_UNSAFE_ARG' });
    }
  }
  if (isElectronExecutable(nodePath)) {
    if (options.allowElectronRunAsNode === false || options.rejectElectron === true) {
      throw createElectronAutostartBlockedError(nodePath);
    }
    const quotedBin = `"${String(nodePath).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
    const innerCmd = [quotedBin, ...watchArgs.map(quoteWindowsCmdInnerArg)].join(' ');
    return `cmd.exe /d /s /c "set ELECTRON_RUN_AS_NODE=1&&${innerCmd}"`;
  }
  return [quoteWindowsArg(nodePath), ...watchArgs.map(quoteWindowsArg)].join(' ');
}

const AUTOSTART_STATUS_CACHE_TTL_MS = 5000;
const WINDOWS_AUTOSTART_CACHE_TTL_MS = AUTOSTART_STATUS_CACHE_TTL_MS;
const AUTOSTART_STATUS_CACHE_MAX_ENTRIES = 16;
const AUTOSTART_EXEC_TIMEOUT_MS = 8000;
const AUTOSTART_EXEC_MAX_TIMEOUT_MS = 30000;

const autostartStatusCache = new Map();
const autostartCacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0
};

function cloneAutostartStatusResult(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => cloneAutostartStatusResult(item));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneAutostartStatusResult(v);
  }
  return out;
}

function buildAutostartCacheKey(target) {
  const kind = target?.kind || 'unknown';
  const platform = target?.platform || process.platform;
  const scope = target?.file || target?.label || '';
  return `${kind}::${platform}::${scope}`;
}

function setBoundedAutostartStatusCache(cacheKey, entry) {
  if (!cacheKey) return;
  if (autostartStatusCache.has(cacheKey)) {
    autostartStatusCache.delete(cacheKey);
  }
  autostartStatusCache.set(cacheKey, entry);
  while (autostartStatusCache.size > AUTOSTART_STATUS_CACHE_MAX_ENTRIES) {
    const oldestKey = autostartStatusCache.keys().next().value;
    if (oldestKey === undefined) break;
    autostartStatusCache.delete(oldestKey);
  }
}

function invalidateAutostartStatusCache(cacheKey = null) {
  if (cacheKey && typeof cacheKey === 'string') {
    if (autostartStatusCache.delete(cacheKey)) {
      autostartCacheStats.invalidations += 1;
      return true;
    }
    return false;
  }
  if (autostartStatusCache.size > 0) {
    autostartStatusCache.clear();
    autostartCacheStats.invalidations += 1;
    return true;
  }
  return false;
}

const invalidateWindowsAutostartCache = invalidateAutostartStatusCache;

function clearAutostartCacheForTest(options = {}) {
  const cleared = autostartStatusCache.size;
  autostartStatusCache.clear();
  if (options && options.resetStats === true) {
    autostartCacheStats.hits = 0;
    autostartCacheStats.misses = 0;
    autostartCacheStats.invalidations = 0;
  } else if (cleared > 0) {
    autostartCacheStats.invalidations += 1;
  }
  return { cleared, size: autostartStatusCache.size };
}

function getAutostartCacheStats() {
  return {
    cached: autostartStatusCache.size > 0,
    size: autostartStatusCache.size,
    maxEntries: AUTOSTART_STATUS_CACHE_MAX_ENTRIES,
    defaultTtlMs: AUTOSTART_STATUS_CACHE_TTL_MS,
    hits: autostartCacheStats.hits,
    misses: autostartCacheStats.misses,
    invalidations: autostartCacheStats.invalidations
  };
}

function resetAutostartCacheStats(options = {}) {
  if (options.keepEntries !== true) {
    autostartStatusCache.clear();
  }
  autostartCacheStats.hits = 0;
  autostartCacheStats.misses = 0;
  autostartCacheStats.invalidations = 0;
  return getAutostartCacheStats();
}

function resolveAutostartCacheTtlMs(options = {}) {
  if (options.useCache === false) return 0;
  if (options.cacheTtlMs !== undefined && Number.isFinite(Number(options.cacheTtlMs))) {
    return Math.max(0, Number(options.cacheTtlMs));
  }
  return AUTOSTART_STATUS_CACHE_TTL_MS;
}

function resolveSafeExecTimeout(timeout, fallbackMs = AUTOSTART_EXEC_TIMEOUT_MS) {
  const n = Number(timeout);
  if (Number.isFinite(n) && n > 0) {
    return Math.min(AUTOSTART_EXEC_MAX_TIMEOUT_MS, Math.max(200, Math.floor(n)));
  }
  return fallbackMs;
}

function defaultExec(file, args, opts = {}) {
  const safeOpts = opts && typeof opts === 'object' ? opts : {};
  return execFileSync(file, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...safeOpts,
    timeout: resolveSafeExecTimeout(safeOpts.timeout, AUTOSTART_EXEC_TIMEOUT_MS),
    windowsHide: true
  });
}

function invokeAutostartExec(execFn, file, args, opts = {}) {
  const runner = typeof execFn === 'function' ? execFn : defaultExec;
  const safeOpts = opts && typeof opts === 'object' ? opts : {};
  return runner(file, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...safeOpts,
    timeout: resolveSafeExecTimeout(safeOpts.timeout, AUTOSTART_EXEC_TIMEOUT_MS),
    windowsHide: true
  });
}

function readLaunchAgentProgramArguments(plist) {
  const match = plist.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/);
  if (!match) return [];
  return [...match[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) =>
    m[1]
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  );
}

function parseWindowsRunValue(output) {
  const match = String(output || '').match(/REG_SZ\s+(.*)$/m);
  return match ? match[1].trim() : null;
}

function getAutostartStatus(options = {}) {
  const target = resolveAutostartTarget(options);
  const exec = options.exec || defaultExec;
  const platform = target.platform;
  const ttlMs = resolveAutostartCacheTtlMs(options);
  const canUseCache = ttlMs > 0 && options.bypassCache !== true;
  const nowFn = typeof options._now === 'function' ? options._now : Date.now;
  const now = nowFn();
  const cacheKey = buildAutostartCacheKey(target);

  if (target.kind === 'launchagent') {
    const fsImpl = options._fs || fs;
    if (canUseCache) {
      const cached = autostartStatusCache.get(cacheKey);
      if (
        cached
        && cached.fsRef === fsImpl
        && (now - cached.atMs) < Math.min(ttlMs, cached.ttlMs)
      ) {
        autostartStatusCache.delete(cacheKey);
        autostartStatusCache.set(cacheKey, cached);
        autostartCacheStats.hits += 1;
        return cloneAutostartStatusResult(cached.result);
      }
    }
    autostartCacheStats.misses += 1;
    let result;
    if (!fsImpl.existsSync(target.file)) {
      result = { enabled: false, supported: true, platform, kind: target.kind, file: target.file, command: null };
    } else {
      let args = [];
      try {
        args = readLaunchAgentProgramArguments(fsImpl.readFileSync(target.file, 'utf8'));
      } catch {
        args = [];
      }
      result = { enabled: true, supported: true, platform, kind: target.kind, file: target.file, command: args.join(' ') };
    }
    if (ttlMs > 0) {
      setBoundedAutostartStatusCache(cacheKey, {
        execRef: null,
        fsRef: fsImpl,
        atMs: now,
        ttlMs,
        result: cloneAutostartStatusResult(result)
      });
    }
    return cloneAutostartStatusResult(result);
  }

  if (target.kind === 'run-key') {
    if (canUseCache) {
      const cached = autostartStatusCache.get(cacheKey);
      if (
        cached
        && cached.execRef === exec
        && (now - cached.atMs) < Math.min(ttlMs, cached.ttlMs)
      ) {
        autostartStatusCache.delete(cacheKey);
        autostartStatusCache.set(cacheKey, cached);
        autostartCacheStats.hits += 1;
        return cloneAutostartStatusResult(cached.result);
      }
    }
    autostartCacheStats.misses += 1;
    let command = null;
    try {
      const out = invokeAutostartExec(exec, 'reg', ['query', WINDOWS_RUN_KEY, '/v', WINDOWS_VALUE_NAME], {
        timeout: options.timeout
      });
      command = parseWindowsRunValue(out);
    } catch {
      command = null;
    }
    const result = { enabled: Boolean(command), supported: true, platform, kind: target.kind, file: null, command };
    if (ttlMs > 0) {
      setBoundedAutostartStatusCache(cacheKey, {
        execRef: exec,
        fsRef: null,
        atMs: now,
        ttlMs,
        result: cloneAutostartStatusResult(result)
      });
    }
    return cloneAutostartStatusResult(result);
  }

  return { enabled: false, supported: false, platform, kind: 'unsupported', file: null, command: null, reason: '当前平台暂不支持登录自启 · 仅支持 macOS 与 Windows' };
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientBootstrapError(error) {
  const msg = `${error?.message || ''}\n${error?.stderr || ''}\n${error?.stdout || ''}`;
  return /Bootstrap failed:\s*5\b|Input\/output error|service already loaded|in progress/i.test(msg);
}

async function waitForLaunchAgentUnloaded(exec, domainTarget, options = {}) {
  const pollMs = options._pollIntervalMs ?? 100;
  const timeoutMs = options._bootoutWaitTimeoutMs ?? 4000;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    let stillLoaded = false;
    try {
      const out = invokeAutostartExec(exec, 'launchctl', ['print', domainTarget]);

      stillLoaded = Boolean(out && /\bstate\s*=|\bpid\s*=|\bactive count\s*=/i.test(String(out)));
    } catch {
      stillLoaded = false;
    }
    if (!stillLoaded) return true;
    await sleepMs(pollMs);
  }
  return false;
}

function isStaleLaunchAgentNodePath(nodePath, options = {}) {
  if (!nodePath || typeof nodePath !== 'string') return false;
  const trimmed = nodePath.trim();
  if (!trimmed) return false;
  if (isElectronExecutable(trimmed)) return true;
  if (isVolatileOrThirdPartyCacheNodePath(trimmed, options)) return true;
  const existsSyncFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const isHomebrewCellar = /\/Cellar\/[^/]+\/[^/]+\/bin\/node$/i.test(trimmed.replace(/\\/g, '/'));
  if (isHomebrewCellar) {
    try {
      if (!existsSyncFn(trimmed)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function needsLaunchAgentPlistUpgrade(plist, options = {}) {
  if (typeof plist !== 'string' || !plist.trim()) return false;
  const hasBackgroundProcessType = /<key>ProcessType<\/key>\s*<string>\s*Background\s*<\/string>/i.test(plist);
  const hasAbandonProcessGroupTrue = /<key>AbandonProcessGroup<\/key>\s*<true\s*\/>/i.test(plist);
  if (hasBackgroundProcessType || !hasAbandonProcessGroupTrue) return true;
  if (options.checkStaleNode === true) {
    const args = readLaunchAgentProgramArguments(plist);
    if (args.length > 0 && isStaleLaunchAgentNodePath(args[0], options)) {
      return true;
    }
  }
  return false;
}

function upgradeLegacyLaunchAgentPlist(plist, options = {}) {
  if (typeof plist !== 'string' || !plist.trim()) return plist;
  let updated = plist;

  if (options.replacementNodePath && typeof options.replacementNodePath === 'string') {
    const args = readLaunchAgentProgramArguments(updated);
    if (args.length > 0 && args[0] !== options.replacementNodePath && isStaleLaunchAgentNodePath(args[0], options)) {
      const escapedNewNode = escapeXml(options.replacementNodePath);
      updated = updated.replace(
        /(<key>ProgramArguments<\/key>\s*<array>\s*<string>)([\s\S]*?)(<\/string>)/,
        `$1${escapedNewNode}$3`
      );
      const nodeDir = options.replacementNodePath.includes('/') ? path.posix.dirname(options.replacementNodePath) : '';
      if (nodeDir) {
        updated = updated.replace(
          /(<key>PATH<\/key>\s*<string>)([\s\S]*?)(<\/string>)/,
          (full, p1, curPathXml, p3) => {
            const curPath = curPathXml.replace(/&amp;/g, '&');
            if (curPath.split(':').includes(nodeDir)) return full;
            return `${p1}${escapeXml(`${nodeDir}:${curPath}`)}${p3}`;
          }
        );
      }
    }
  }

  if (/<key>ProcessType<\/key>\s*<string>\s*Background\s*<\/string>/i.test(updated)) {
    updated = updated.replace(
      /(<key>ProcessType<\/key>\s*<string>)\s*Background\s*(<\/string>)/i,
      '$1Interactive$2'
    );
  } else if (!/<key>ProcessType<\/key>/i.test(updated)) {
    updated = updated.replace(
      /(\s*<\/dict>\s*<\/plist>)/i,
      '\n  <key>ProcessType</key>\n  <string>Interactive</string>$1'
    );
  }

  if (/<key>AbandonProcessGroup<\/key>\s*<false\s*\/>/i.test(updated)) {
    updated = updated.replace(
      /(<key>AbandonProcessGroup<\/key>\s*)<false\s*\/>/i,
      '$1<true/>'
    );
  } else if (!/<key>AbandonProcessGroup<\/key>\s*<true\s*\/>/i.test(updated)) {
    if (/<key>ProcessType<\/key>\s*<string>[^<]*<\/string>/i.test(updated)) {
      updated = updated.replace(
        /(<key>ProcessType<\/key>\s*<string>[^<]*<\/string>)/i,
        '$1\n  <key>AbandonProcessGroup</key>\n  <true/>'
      );
    } else {
      updated = updated.replace(
        /(\s*<\/dict>\s*<\/plist>)/i,
        '\n  <key>AbandonProcessGroup</key>\n  <true/>$1'
      );
    }
  }

  return updated;
}

async function enableAutostart(options = {}) {
  const effectiveOptions = options.detectChinese === undefined ? { ...options, detectChinese: true } : options;
  const target = resolveAutostartTarget(effectiveOptions);
  assertAutostartWriteIsolated(target, effectiveOptions);
  const exec = effectiveOptions.exec || defaultExec;
  const status = getAutostartStatus({ ...effectiveOptions, bypassCache: true });
  if (!status.supported) {
    return { ok: false, action: 'unsupported', ...status };
  }
  let legacyUpgradedPlist = null;
  if (status.enabled && !effectiveOptions.force) {
    if (target.kind === 'launchagent') {
      try {
        const existingPlist = fs.readFileSync(target.file, 'utf8');
        const existingArgs = readLaunchAgentProgramArguments(existingPlist);
        const staleNode = existingArgs.length > 0 && isStaleLaunchAgentNodePath(existingArgs[0], effectiveOptions);
        const replacementNodePath = staleNode ? resolveNodePath(effectiveOptions.nodePath, effectiveOptions) : null;
        const canReplaceNode = Boolean(
          replacementNodePath &&
          replacementNodePath !== existingArgs[0] &&
          !isStaleLaunchAgentNodePath(replacementNodePath, effectiveOptions)
        );
        if (needsLaunchAgentPlistUpgrade(existingPlist, { ...effectiveOptions, checkStaleNode: canReplaceNode })) {
          legacyUpgradedPlist = upgradeLegacyLaunchAgentPlist(existingPlist, {
            ...effectiveOptions,
            replacementNodePath: canReplaceNode ? replacementNodePath : null
          });
        }
      } catch {
        legacyUpgradedPlist = null;
      }
    }
    if (!legacyUpgradedPlist) {
      return { ok: true, action: 'already_enabled', ...status };
    }
  }

  if (target.kind === 'launchagent') {
    let plist;
    try {
      plist = legacyUpgradedPlist || buildLaunchAgentPlist(effectiveOptions);
    } catch (err) {
      if (err && (err.code === 'EAUTOSTART_ELECTRON_GUI_BLOCKED' || err.code === 'EAUTOSTART_UNSAFE_ARG')) {
        return { ok: false, action: 'rejected', code: err.code, error: err.message, ...status };
      }
      throw err;
    }
    fs.mkdirSync(target.dir, { recursive: true });
    writeFileAtomicSameDirSync(target.file, plist, { encoding: 'utf8' });
    invalidateWindowsAutostartCache();
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    const domain = `gui/${uid}`;
    const serviceTarget = `${domain}/${target.label}`;
    let bootoutAttempted = false;
    try {
      invokeAutostartExec(exec, 'launchctl', ['bootout', serviceTarget]);
      bootoutAttempted = true;
    } catch {
    }
    if (bootoutAttempted) {
      await waitForLaunchAgentUnloaded(exec, serviceTarget, options);
    }
    try {
      invokeAutostartExec(exec, 'launchctl', ['enable', serviceTarget]);
    } catch {
    }
    const maxAttempts = Math.max(1, Number(options._bootstrapMaxAttempts ?? 5));
    const retryBaseMs = Math.max(0, Number(options._bootstrapRetryMs ?? 200));
    let warning = null;
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        invokeAutostartExec(exec, 'launchctl', ['bootstrap', domain, target.file]);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (attempt < maxAttempts && isTransientBootstrapError(error)) {
          try {
            invokeAutostartExec(exec, 'launchctl', ['bootout', serviceTarget]);
          } catch {
          }
          await waitForLaunchAgentUnloaded(exec, serviceTarget, {
            ...options,
            _bootoutWaitTimeoutMs: Math.min(options._bootoutWaitTimeoutMs ?? 4000, 1500)
          });
          if (retryBaseMs > 0) await sleepMs(retryBaseMs * attempt);
          continue;
        }
        break;
      }
    }
    if (lastError) {
      warning = `launchctl bootstrap 失败，登录后仍会生效: ${lastError && lastError.message ? lastError.message : lastError}`;
    }
    return { ok: true, action: status.enabled ? 'updated' : 'enabled', warning, ...getAutostartStatus({ ...options, bypassCache: true }) };
  }

  let windowsRunCmd;
  try {
    windowsRunCmd = buildWindowsRunCommand(effectiveOptions);
  } catch (err) {
    if (err && (err.code === 'EAUTOSTART_ELECTRON_GUI_BLOCKED' || err.code === 'EAUTOSTART_UNSAFE_ARG')) {
      return { ok: false, action: 'rejected', code: err.code, error: err.message, ...status };
    }
    throw err;
  }
  invokeAutostartExec(exec, 'reg', [
    'add', WINDOWS_RUN_KEY, '/v', WINDOWS_VALUE_NAME, '/t', 'REG_SZ', '/d', windowsRunCmd, '/f'
  ]);
  invalidateWindowsAutostartCache();
  return { ok: true, action: status.enabled ? 'updated' : 'enabled', ...getAutostartStatus({ ...effectiveOptions, bypassCache: true }) };
}

async function disableAutostart(options = {}) {
  const target = resolveAutostartTarget(options);
  assertAutostartWriteIsolated(target, options);
  const exec = options.exec || defaultExec;
  const status = getAutostartStatus({ ...options, bypassCache: true });
  if (!status.supported) {
    return { ok: false, action: 'unsupported', ...status };
  }
  if (!status.enabled) {
    return { ok: true, action: 'already_disabled', ...status };
  }

  if (target.kind === 'launchagent') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    try {
      invokeAutostartExec(exec, 'launchctl', ['bootout', `gui/${uid}/${target.label}`]);
    } catch {
    }
    try {
      fs.unlinkSync(target.file);
    } catch {
    }
    invalidateWindowsAutostartCache();
    return { ok: true, action: 'disabled', ...getAutostartStatus({ ...options, bypassCache: true }) };
  }

  invokeAutostartExec(exec, 'reg', ['delete', WINDOWS_RUN_KEY, '/v', WINDOWS_VALUE_NAME, '/f']);
  invalidateAutostartStatusCache();
  return { ok: true, action: 'disabled', ...getAutostartStatus({ ...options, bypassCache: true }) };
}

async function syncAutostart(desiredEnabled, options = {}) {
  const isObjArg = desiredEnabled && typeof desiredEnabled === 'object';
  const enabled = isObjArg ? Boolean(desiredEnabled.enabled) : Boolean(desiredEnabled);
  const effectiveOptions = isObjArg ? desiredEnabled : options;
  invalidateAutostartStatusCache();
  if (enabled) {
    return enableAutostart(effectiveOptions);
  }
  return disableAutostart(effectiveOptions);
}

function shellQuotePosix(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

function sanitizeMacLauncherName(name) {
  const cleaned = String(name || DEFAULT_MAC_LAUNCHER_NAME)
    .replace(/[<>:"/\\|?*\r\n\0]/g, '')
    .replace(/\.app$/i, '')
    .trim();
  return cleaned || DEFAULT_MAC_LAUNCHER_NAME;
}

function resolveMacLauncherTarget(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const appName = sanitizeMacLauncherName(options.appName || options.name);
  const appDir = options.outDir ? path.resolve(options.outDir) : path.join(homeDir, 'Applications');
  const appPath = path.join(appDir, `${appName}.app`);
  const contentsDir = path.join(appPath, 'Contents');
  const macosDir = path.join(contentsDir, 'MacOS');
  const resourcesDir = path.join(contentsDir, 'Resources');
  return {
    platform,
    supported: platform === 'darwin',
    appName,
    appDir,
    appPath,
    contentsDir,
    macosDir,
    resourcesDir,
    plistPath: path.join(contentsDir, 'Info.plist'),
    execPath: path.join(macosDir, MAC_LAUNCHER_EXECUTABLE),
    iconPath: path.join(resourcesDir, 'AppIcon.icns'),
    bundleId: options.bundleId || MAC_LAUNCHER_BUNDLE_ID
  };
}

function buildMacLauncherInfoPlist(options = {}) {
  const target = resolveMacLauncherTarget(options);
  let pkgVer = '1.0.60';
  try { pkgVer = String(require('./package.json').version || '1.0.60'); } catch {
    try { pkgVer = String(require('../package.json').version || '1.0.60'); } catch { }
  }
  const version = String(options.version || pkgVer).trim() || '1.0.60';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>${escapeXml(target.appName)}</string>
  <key>CFBundleExecutable</key>
  <string>${escapeXml(MAC_LAUNCHER_EXECUTABLE)}</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>${escapeXml(target.bundleId)}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>${escapeXml(target.appName)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${escapeXml(version)}</string>
  <key>CFBundleVersion</key>
  <string>${escapeXml(version)}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
}

function buildMacLauncherScript(options = {}) {
  const nodePath = resolveNodePath(options.nodePath, options);
  const nodeDir = nodePath && nodePath.includes('/') ? path.posix.dirname(nodePath) : '';
  const cliPath = resolveScriptPath(options.scriptPath);
  const homeDir = options.homeDir || os.homedir();
  const logPath = options.logPath || path.join(homeDir, 'Library', 'Logs', 'antigravity-context-meter-launcher.log');
  const runArgs = ['launcher:run'];
  if (options.port) runArgs.push('--port', String(options.port));
  if (options.asarPath) runArgs.push('--path', String(options.asarPath));
  if (options.noRelaunch === true) runArgs.push('--no-relaunch');
  const quotedRunArgs = runArgs.map(shellQuotePosix).join(' ');
  const pathPrefix = nodeDir ? `${nodeDir}:` : '';

  return `#!/bin/sh
# Antigravity Context Viewer macOS Dock Launcher (Zero-Patch CDP + Watch)
set -u

export PATH="${pathPrefix}\${PATH:-}:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.local/node/bin:/usr/bin:/bin:/usr/sbin:/sbin"
LOG_FILE=${shellQuotePosix(logPath)}
mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true

CLI_PATH=${shellQuotePosix(cliPath)}
NODE_BIN=${shellQuotePosix(nodePath)}

is_valid_node() {
  cand="$1"
  [ -n "$cand" ] && [ -x "$cand" ] || return 1
  ver=$("$cand" -v 2>/dev/null) || return 1
  ver=\${ver#v}
  major=\${ver%%.*}
  rest=\${ver#*.}
  minor=\${rest%%.*}
  case "$major$minor" in
    ''|*[!0-9]*) return 1 ;;
  esac
  [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 4 ]; }
}

if ! is_valid_node "$NODE_BIN"; then
  NODE_BIN=""
  PATH_NODE=$(command -v node 2>/dev/null || true)
  for cand in "$PATH_NODE" /opt/homebrew/bin/node /opt/homebrew/opt/node/bin/node /usr/local/bin/node /usr/local/opt/node/bin/node /usr/bin/node "$HOME/.volta/bin/node" "$HOME/.local/bin/node" "$HOME/.local/bin/node22" "$HOME/.local/node/bin/node"; do
    if is_valid_node "$cand"; then
      NODE_BIN="$cand"
      break
    fi
  done
  if [ -z "$NODE_BIN" ]; then
    for mgr_cand in $(ls -1dr "$HOME/.nvm/versions/node"/v*/bin/node "$HOME/Library/Application Support/fnm/node-versions"/v*/installation/bin/node "$HOME/.local/share/mise/installs/node"/*/bin/node /opt/homebrew/opt/node@*/bin/node /usr/local/opt/node@*/bin/node 2>/dev/null || true); do
      if is_valid_node "$mgr_cand"; then
        NODE_BIN="$mgr_cand"
        break
      fi
    done
  fi
fi

if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  printf '[%s] ERROR: Node.js not found\\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$LOG_FILE"
  /usr/bin/osascript -e 'display alert "Antigravity Context Viewer" message "未找到 Node.js (>= 22.4)，请先安装 Node.js 后重试。" as critical' >/dev/null 2>&1 || true
  exit 1
fi

if [ ! -f "$CLI_PATH" ]; then
  printf '[%s] ERROR: cli.js not found at %s\\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$CLI_PATH" >> "$LOG_FILE"
  /usr/bin/osascript -e 'display alert "Antigravity Context Viewer" message "未找到插件入口 cli.js，请重新运行 node cli.js launcher:install 生成启动器。" as critical' >/dev/null 2>&1 || true
  exit 1
fi

printf '[%s] Dock launcher invoked: %s %s %s%s\\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$NODE_BIN" "$CLI_PATH" ${shellQuotePosix(runArgs.join(' '))} "\${*:+ $*}" >> "$LOG_FILE"
exec "$NODE_BIN" "$CLI_PATH" ${quotedRunArgs} "$@" >> "$LOG_FILE" 2>&1
`;
}

function resolveDockPlistPath(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  return options.dockPlistPath || path.join(homeDir, 'Library', 'Preferences', 'com.apple.dock.plist');
}

function runMacDockPlistHelper(action, appPath, options = {}) {
  const exec = options.exec || defaultExec;
  const dockPlistPath = resolveDockPlistPath(options);
  const pyScript = [
    'import json, os, plistlib, secrets, sys, urllib.parse',
    'action, plist_path, app_path = sys.argv[1], sys.argv[2], os.path.abspath(sys.argv[3])',
    'def norm(p): return os.path.normpath(p).rstrip("/")',
    'target_norm = norm(app_path)',
    'def extract_path(entry):',
    '  td = entry.get("tile-data") if isinstance(entry, dict) else None',
    '  fd = td.get("file-data") if isinstance(td, dict) else None',
    '  raw = fd.get("_CFURLString") if isinstance(fd, dict) else None',
    '  if not raw: return ""',
    '  u = urllib.parse.urlparse(raw)',
    '  p = urllib.parse.unquote(u.path) if u.scheme == "file" else raw',
    '  return norm(p)',
    'if not os.path.exists(plist_path):',
    '  print(json.dumps({"ok": True, "present": False, "changed": False, "missingPlist": True}))',
    '  sys.exit(0)',
    'with open(plist_path, "rb") as f:',
    '  data = plistlib.load(f)',
    'apps = data.get("persistent-apps")',
    'if not isinstance(apps, list): apps = []',
    'matches = [i for i, e in enumerate(apps) if extract_path(e) == target_norm]',
    'if action == "check":',
    '  print(json.dumps({"ok": True, "present": len(matches) > 0, "index": matches[0] if matches else -1}))',
    '  sys.exit(0)',
    'changed = False',
    'if action == "add":',
    '  if not matches:',
    '    url = "file://" + urllib.parse.quote(target_norm + "/", safe="/")',
    '    entry = {"tile-data": {"file-data": {"_CFURLString": url, "_CFURLStringType": 15}}, "tile-type": "file-tile"}',
    '    apps.append(entry)',
    '    data["persistent-apps"] = apps',
    '    changed = True',
    'elif action == "remove":',
    '  if matches:',
    '    data["persistent-apps"] = [e for i, e in enumerate(apps) if i not in set(matches)]',
    '    changed = True',
    'if changed:',
    '  tmp = os.path.join(os.path.dirname(plist_path), "." + os.path.basename(plist_path) + ".ag-tmp-" + str(os.getpid()) + "-" + secrets.token_hex(6))',
    '  try:',
    '    with open(tmp, "wb") as f:',
    '      plistlib.dump(data, f, fmt=plistlib.FMT_BINARY)',
    '    os.replace(tmp, plist_path)',
    '  except Exception:',
    '    try:',
    '      if os.path.exists(tmp): os.unlink(tmp)',
    '    except Exception: pass',
    '    raise',
    'print(json.dumps({"ok": True, "present": action == "add" or (action != "remove" and len(matches) > 0), "changed": changed}))'
  ].join('\n');
  const pythonBin = options.pythonPath || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const raw = invokeAutostartExec(exec, pythonBin, ['-c', pyScript, action, dockPlistPath, appPath]);
  return JSON.parse(String(raw || '{}').trim() || '{}');
}

function isAppInMacDock(appPath, options = {}) {
  try {
    const res = runMacDockPlistHelper('check', appPath, options);
    return Boolean(res && res.present);
  } catch {
    return false;
  }
}

function addAppToMacDock(appPath, options = {}) {
  const exec = options.exec || defaultExec;
  try {
    const res = runMacDockPlistHelper('add', appPath, options);
    if (res.changed && options.restartDock !== false) {
      try {
        invokeAutostartExec(exec, 'killall', ['Dock']);
      } catch {
      }
    }
    return { ok: true, added: Boolean(res.changed), alreadyInDock: !res.changed && Boolean(res.present) };
  } catch (error) {
    return { ok: false, added: false, alreadyInDock: false, error: error?.message || String(error) };
  }
}

function removeAppFromMacDock(appPath, options = {}) {
  const exec = options.exec || defaultExec;
  try {
    const res = runMacDockPlistHelper('remove', appPath, options);
    if (res.changed && options.restartDock !== false) {
      try {
        invokeAutostartExec(exec, 'killall', ['Dock']);
      } catch { }
    }
    return { ok: true, removed: Boolean(res.changed) };
  } catch (error) {
    return { ok: false, removed: false, error: error?.message || String(error) };
  }
}

function getMacDockLauncherStatus(options = {}) {
  const target = resolveMacLauncherTarget(options);
  if (!target.supported) {
    return {
      supported: false,
      installed: false,
      inDock: false,
      platform: target.platform,
      appPath: null,
      reason: 'Dock 启动器仅支持 macOS'
    };
  }
  const installed = fs.existsSync(target.appPath) && fs.existsSync(target.execPath) && fs.existsSync(target.plistPath);
  const inDock = installed ? isAppInMacDock(target.appPath, options) : false;
  return {
    supported: true,
    installed,
    inDock,
    platform: target.platform,
    appName: target.appName,
    appPath: target.appPath,
    execPath: target.execPath,
    plistPath: target.plistPath,
    iconPresent: fs.existsSync(target.iconPath)
  };
}

function installMacDockLauncher(options = {}) {
  const target = resolveMacLauncherTarget(options);
  const exec = options.exec || defaultExec;
  if (!target.supported) {
    return { ok: false, supported: false, platform: target.platform, reason: 'Dock 启动器仅支持 macOS' };
  }
  if (process.env.AG_METER_TEST_MODE === '1' && options.allowNonIsolatedInTest !== true && !isIsolatedTestPath(target.appPath)) {
    throw new Error(`测试模式禁止写入非隔离 macOS 启动器路径: ${target.appPath}`);
  }

  fs.mkdirSync(target.macosDir, { recursive: true });
  fs.mkdirSync(target.resourcesDir, { recursive: true });

  const cleanedEntries = cleanupManagedMacLauncherEntries(target.macosDir, MAC_LAUNCHER_EXECUTABLE);
  const codeSigDir = path.join(target.contentsDir, '_CodeSignature');
  try {
    if (fs.existsSync(codeSigDir)) fs.rmSync(codeSigDir, { recursive: true, force: true });
  } catch { }

  const plistContent = buildMacLauncherInfoPlist(options);
  const scriptContent = buildMacLauncherScript(options);
  writeFileAtomicSameDirSync(target.plistPath, plistContent, { encoding: 'utf8' });
  writeFileAtomicSameDirSync(target.execPath, scriptContent, { encoding: 'utf8', mode: 0o755 });

  let iconCopied = false;
  const sourceAppPath = options.sourceAppPath || '/Applications/Antigravity.app';
  const sourceIconCandidates = Array.from(new Set([
    path.join(sourceAppPath, 'Contents', 'Resources', 'icon.icns'),
    path.join(sourceAppPath, 'Contents', 'Resources', 'electron.icns'),
    path.join(sourceAppPath, 'Contents', 'Resources', 'AppIcon.icns'),
    '/Applications/Antigravity.app/Contents/Resources/icon.icns',
    '/Applications/Antigravity.app/Contents/Resources/electron.icns',
    '/Applications/Antigravity.app/Contents/Resources/AppIcon.icns'
  ]));
  for (const cand of sourceIconCandidates) {
    try {
      if (fs.existsSync(cand)) {
        fs.copyFileSync(cand, target.iconPath);
        iconCopied = true;
        break;
      }
    } catch { }
  }

  try {
    invokeAutostartExec(exec, 'xattr', ['-dr', 'com.apple.quarantine', target.appPath]);
  } catch { }

  let signed = false;
  let signRecovered = false;
  let signWarning = null;
  if (options.sign !== false) {
    try {
      invokeAutostartExec(exec, 'codesign', ['--force', '--sign', '-', target.appPath]);
      signed = true;
    } catch (err) {
      const errMsg = String(err?.stderr || err?.message || err || '').trim();
      if (/detritus|resource fork|finder information|subcomponent|sealed resource/i.test(errMsg)) {
        try { invokeAutostartExec(exec, 'xattr', ['-cr', target.appPath]); } catch { }
        try {
          invokeAutostartExec(exec, 'codesign', ['--force', '--sign', '-', target.appPath]);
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

  let dockResult = { ok: true, added: false, alreadyInDock: isAppInMacDock(target.appPath, options) };
  if (options.addToDock === true) {
    dockResult = addAppToMacDock(target.appPath, options);
  }
  if (!options.appName && !options.name) {
    const legacyAppPath = path.join(path.dirname(target.appPath), `${LEGACY_MAC_LAUNCHER_NAME}.app`);
    if (legacyAppPath !== target.appPath && fs.existsSync(legacyAppPath)) {
      try { removeAppFromMacDock(legacyAppPath, options); } catch { }
      try { fs.rmSync(legacyAppPath, { recursive: true, force: true }); } catch { }
    }
  }

  return {
    ok: true,
    supported: true,
    installed: true,
    platform: target.platform,
    appName: target.appName,
    appPath: target.appPath,
    execPath: target.execPath,
    plistPath: target.plistPath,
    iconCopied,
    cleanedEntries,
    signed,
    signRecovered,
    signWarning,
    inDock: Boolean(dockResult.added || dockResult.alreadyInDock),
    addedToDock: Boolean(dockResult.added),
    alreadyInDock: Boolean(dockResult.alreadyInDock),
    dockError: dockResult.ok ? null : (dockResult.error || null)
  };
}

function removeMacDockLauncher(options = {}) {
  const target = resolveMacLauncherTarget(options);
  if (!target.supported) {
    return { ok: false, supported: false, platform: target.platform, reason: 'Dock 启动器仅支持 macOS' };
  }
  if (process.env.AG_METER_TEST_MODE === '1' && options.allowNonIsolatedInTest !== true && !isIsolatedTestPath(target.appPath)) {
    throw new Error(`测试模式禁止移除非隔离 macOS 启动器路径: ${target.appPath}`);
  }
  const existed = fs.existsSync(target.appPath);
  let dockRemoved = false;
  if (options.removeFromDock !== false) {
    const dockRes = removeAppFromMacDock(target.appPath, options);
    dockRemoved = Boolean(dockRes.removed);
  }
  if (existed) {
    fs.rmSync(target.appPath, { recursive: true, force: true });
  }
  let legacyRemoved = false;
  if (!options.appName && !options.name) {
    const legacyAppPath = path.join(path.dirname(target.appPath), `${LEGACY_MAC_LAUNCHER_NAME}.app`);
    if (legacyAppPath !== target.appPath && fs.existsSync(legacyAppPath)) {
      if (options.removeFromDock !== false) {
        try {
          const legacyDockRes = removeAppFromMacDock(legacyAppPath, options);
          if (legacyDockRes.removed) dockRemoved = true;
        } catch { }
      }
      fs.rmSync(legacyAppPath, { recursive: true, force: true });
      legacyRemoved = true;
    }
  }
  return {
    ok: true,
    supported: true,
    existed: existed || legacyRemoved,
    removed: existed || legacyRemoved,
    legacyRemoved,
    dockRemoved,
    appPath: target.appPath
  };
}

module.exports = {
  LABEL,
  WINDOWS_RUN_KEY,
  WINDOWS_VALUE_NAME,
  DEFAULT_MAC_LAUNCHER_NAME,
  MAC_LAUNCHER_BUNDLE_ID,
  MAC_LAUNCHER_EXECUTABLE,
  MANAGED_MAC_LAUNCHER_ENTRIES,
  resolveAutostartTarget,
  escapeXml,
  isElectronExecutable,
  isVolatileOrThirdPartyCacheNodePath,
  isStaleLaunchAgentNodePath,
  parseNodeVersion,
  isSupportedNodeVersion,
  isUsableNodeBinary,
  cleanupManagedMacLauncherEntries,
  isSimplifiedChineseEnabled,
  findStandaloneNodePath,
  resolveHomebrewStableNodePath,
  resolveNodePath,
  buildWatchArgs,
  buildLaunchAgentPlist,
  needsLaunchAgentPlistUpgrade,
  upgradeLegacyLaunchAgentPlist,
  quoteWindowsArg,
  buildWindowsRunCommand,
  readLaunchAgentProgramArguments,
  getAutostartStatus,
  AUTOSTART_STATUS_CACHE_TTL_MS,
  AUTOSTART_STATUS_CACHE_MAX_ENTRIES,
  AUTOSTART_EXEC_TIMEOUT_MS,
  WINDOWS_AUTOSTART_CACHE_TTL_MS,
  invalidateWindowsAutostartCache,
  invalidateAutostartStatusCache,
  clearAutostartCacheForTest,
  getAutostartCacheStats,
  resetAutostartCacheStats,
  enableAutostart,
  disableAutostart,
  syncAutostart,
  isTransientBootstrapError,
  waitForLaunchAgentUnloaded,
  resolveMacLauncherTarget,
  buildMacLauncherInfoPlist,
  buildMacLauncherScript,
  isAppInMacDock,
  addAppToMacDock,
  removeAppFromMacDock,
  getMacDockLauncherStatus,
  installMacDockLauncher,
  removeMacDockLauncher
};
