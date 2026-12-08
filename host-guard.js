'use strict';
/**
 * 宿主更新后常驻守护与自动恢复引擎
 * 职责：
 * 1. 管理一次性启用与停用的常驻守护配置、稳定持久化运行包 (stateDir/live-runtime) 与 Windows 无窗静默启动封装；
 * 2. 提供按安装目标隔离的单实例锁、文件变更去抖稳定观测、同一新版覆盖事件单次处置与安全窗口自动恢复状态机；
 * 3. 在宿主进程运行或未开启 CDP 时不要强杀或抢改锁定文件：有受支持回环通道先走热挂载，退出后再安全补做磁盘恢复；
 * 4. 在 macOS 上严格保持官方 app.asar、Info.plist 与签名不修改，仅执行免改盘热挂载与边界状态报告；
 * 5. 输出分层可观测状态与脱敏诊断日志 (stateDir/host-guard.log)。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const {
  getStateDir,
  isIsolatedTestPath,
  resolveAsarTarget,
  computeAsarTargetKey,
  normalizeTargetPathForCompare
} = require('./asar-engine');
const {
  PROJECT_VERSION,
  loadModulesConfig,
  saveModulesConfig
} = require('./modules-config');
const { safeWriteJsonSync } = require('./meter-storage');
const { inspectHostRecoveryState, recoverHostInstallation } = require('./host-recovery');
const {
  isElectronExecutable,
  resolveNodePath,
  getAutostartStatus,
  enableAutostart,
  disableAutostart
} = require('./autostart');

const MAX_GUARD_LOG_BYTES = 512 * 1024;
const WINDOWS_SILENT_LAUNCHER_NAME = 'host-guard-launcher.vbs';
const OFFICIAL_PLUGIN_NAME = 'context-viewer';
const LEGACY_OFFICIAL_PLUGIN_NAME = 'context-meter';
let _officialPluginStateCache = { path: null, sig: null, value: null };

/**
 * 动态读取当前插件目录内 plugin.json 的 name 字段；
 * 兼容通过旧版更新留在 context-meter 目录的实例，不写死插件名。
 */
function resolveSelfPluginName(pluginRoot = __dirname) {
  const rootDir = path.resolve(String(pluginRoot || __dirname));
  try {
    const manifestPath = path.join(rootDir, 'plugin.json');
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const manifestName = String(parsed?.name || '').trim();
      if (manifestName) return manifestName;
    }
  } catch { }
  const base = path.basename(rootDir);
  if (base === OFFICIAL_PLUGIN_NAME || base === LEGACY_OFFICIAL_PLUGIN_NAME) return base;
  return OFFICIAL_PLUGIN_NAME;
}

/**
 * 只读读取 Antigravity 官方 ~/.gemini/config/config.json 中本插件的 enabled 状态。
 * 不写入该文件；字段缺省或文件不存在/解析失败时默认按 true 兼容。
 */
function readOfficialPluginEnabledState(options = {}) {
  const pluginName = String(options.pluginName || resolveSelfPluginName(options.pluginRoot)).trim() || OFFICIAL_PLUGIN_NAME;
  const configPath = options.configPath
    ? path.resolve(String(options.configPath))
    : (process.env.AG_OFFICIAL_CONFIG_PATH
      ? path.resolve(String(process.env.AG_OFFICIAL_CONFIG_PATH))
      : path.join(options.homeDir || os.homedir(), '.gemini', 'config', 'config.json'));
  try {
    if (!fs.existsSync(configPath)) {
      return {
        ok: true,
        pluginName,
        enabled: true,
        explicit: false,
        exists: false,
        configPath,
        mtimeMs: null
      };
    }
    const st = fs.statSync(configPath);
    const sig = `${st.size}:${Math.floor(Number(st.mtimeMs) || 0)}:${pluginName}`;
    if (!options.bypassCache && _officialPluginStateCache.path === configPath && _officialPluginStateCache.sig === sig && _officialPluginStateCache.value) {
      return { ..._officialPluginStateCache.value };
    }
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    const pluginsMap = (parsed && typeof parsed === 'object' && parsed.plugins && typeof parsed.plugins === 'object')
      ? parsed.plugins
      : null;
    let effectivePluginName = pluginName;
    let entry = pluginsMap ? pluginsMap[pluginName] : null;
    if ((!entry || typeof entry !== 'object' || typeof entry.enabled !== 'boolean') && !options.pluginName && pluginName === OFFICIAL_PLUGIN_NAME && pluginsMap) {
      const legacyEntry = pluginsMap[LEGACY_OFFICIAL_PLUGIN_NAME];
      if (legacyEntry && typeof legacyEntry === 'object' && typeof legacyEntry.enabled === 'boolean') {
        entry = legacyEntry;
        effectivePluginName = LEGACY_OFFICIAL_PLUGIN_NAME;
      }
    }
    const explicit = Boolean(entry && typeof entry === 'object' && typeof entry.enabled === 'boolean');
    const enabled = explicit ? entry.enabled !== false : true;
    const result = {
      ok: true,
      pluginName: effectivePluginName,
      enabled,
      explicit,
      exists: true,
      configPath,
      mtimeMs: st.mtimeMs
    };
    _officialPluginStateCache = { path: configPath, sig, value: result };
    return { ...result };
  } catch (err) {
    return {
      ok: true,
      pluginName,
      enabled: true,
      explicit: false,
      exists: fs.existsSync(configPath),
      configPath,
      mtimeMs: null,
      readError: err?.message || 'parse_error'
    };
  }
}

/**
 * 安装新版成功后同步更新对应 targetKey 的受管守护状态与签名，避免运行中的守护误把合法升级当作异常篡改回退。
 */
function syncGuardStateAfterInstall(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const targetPath = options.targetPath || options.asarPath ? path.resolve(String(options.targetPath || options.asarPath)) : null;
  const targetKey = options.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  if (!targetKey) return { ok: false, skipped: true, reason: 'missing_target_key' };
  const paths = getTargetGuardPaths(stateDir, targetKey);
  const cfg = loadModulesConfig({ stateDir });
  const hasGuardHistory = Boolean(
    cfg?.modules?.hostGuard?.enabled === true
    || fs.existsSync(paths.statePath)
    || fs.existsSync(paths.lockPath)
  );
  if (!hasGuardHistory && options.force !== true) {
    return { ok: true, skipped: true, reason: 'guard_not_present', targetKey };
  }
  const asarSha256 = options.asarSha256 || options.patchedSha256 || null;
  const nowIso = new Date().toISOString();
  const prevLock = readTargetGuardLock(stateDir, targetKey);
  const nextState = writeTargetGuardState(stateDir, targetKey, {
    targetPath,
    hostVersion: options.hostVersion || null,
    meterVersion: options.meterVersion || PROJECT_VERSION,
    diskRendererBuildId: options.diskRendererBuildId || null,
    asarSha256,
    lastProcessedSha: asarSha256 || undefined,
    lastProcessedStatus: 'healthy',
    status: 'healthy',
    waitingReason: null,
    lastError: null,
    lastInstalledAt: nowIso,
    ...(prevLock && isPidAlive(prevLock.pid) ? { daemonPid: prevLock.pid } : {})
  });
  appendGuardDiagnosticLog(stateDir, {
    event: 'install_synced_guard_state',
    targetKey,
    hostVersion: options.hostVersion || null,
    status: 'healthy',
    action: 'sync_after_install',
    asarSha256Prefix: asarSha256 || '',
    detail: `meterVersion=${options.meterVersion || PROJECT_VERSION}, renderer=${options.diskRendererBuildId || 'none'}`
  });
  return { ok: true, synced: true, targetKey, state: nextState };
}

function readFallbackWatchPid(stateDir) {
  try {
    const pidPath = path.join(stateDir, 'watch.pid');
    if (!fs.existsSync(pidPath)) return null;
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const n = Number(parsed?.pid);
      return Number.isInteger(n) && n > 0 ? n : null;
    }
    const n = parseInt(raw, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function stopPidGracefully(pid, graceMs = 2000) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n === process.pid || !isPidAlive(n)) return false;
  try { process.kill(n, 'SIGTERM'); } catch { return false; }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(n)) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  if (isPidAlive(n)) {
    try { process.kill(n, 'SIGKILL'); } catch {}
  }
  return true;
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch {
    return false;
  }
}

function redactDiagnosticText(value) {
  let str = String(value ?? '');
  // 脱敏常见凭据与邮箱，避免诊断日志泄露敏感信息
  str = str.replace(/(authorization|bearer|token|cookie|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  str = str.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
  return str;
}

function getGuardLogPath(stateDir = null) {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  return path.join(dir, 'host-guard.log');
}

function getGuardIndexPath(stateDir = null) {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  return path.join(dir, 'host-guard-state.json');
}

function getTargetGuardPaths(stateDir = null, targetKey = 'default') {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  const safeKey = String(targetKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
  const targetDir = path.join(dir, 'targets', safeKey);
  return {
    stateDir: dir,
    targetKey: safeKey,
    targetDir,
    lockPath: path.join(targetDir, 'guard.lock'),
    statePath: path.join(targetDir, 'guard-state.json'),
    indexPath: getGuardIndexPath(dir),
    logPath: getGuardLogPath(dir),
    vbsLauncherPath: path.join(dir, WINDOWS_SILENT_LAUNCHER_NAME)
  };
}

function appendGuardDiagnosticLog(stateDir, entry = {}) {
  try {
    const logPath = getGuardLogPath(stateDir);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    if (fs.existsSync(logPath)) {
      const st = fs.statSync(logPath);
      if (st.size > MAX_GUARD_LOG_BYTES) {
        const raw = fs.readFileSync(logPath, 'utf8');
        const lines = raw.split(/\r?\n/).filter(Boolean).slice(-200);
        fs.writeFileSync(logPath, lines.join('\n') + '\n', 'utf8');
      }
    }
    const sanitized = {
      ts: new Date().toISOString(),
      pid: process.pid,
      event: String(entry.event || 'info'),
      ...(entry.targetKey ? { targetKey: String(entry.targetKey) } : {}),
      ...(entry.hostVersion ? { hostVersion: String(entry.hostVersion) } : {}),
      ...(entry.status ? { status: String(entry.status) } : {}),
      ...(entry.reason ? { reason: redactDiagnosticText(entry.reason) } : {}),
      ...(entry.action ? { action: String(entry.action) } : {}),
      ...(entry.durationMs !== undefined ? { durationMs: Number(entry.durationMs) } : {}),
      ...(entry.asarSha256Prefix ? { asarSha256Prefix: String(entry.asarSha256Prefix).slice(0, 16) } : {}),
      ...(entry.detail ? { detail: redactDiagnosticText(entry.detail) } : {})
    };
    fs.appendFileSync(logPath, JSON.stringify(sanitized) + '\n', 'utf8');
    return logPath;
  } catch {
    return null;
  }
}

function readTargetGuardState(stateDir, targetKey = 'default') {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    if (fs.existsSync(paths.statePath)) {
      const parsed = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return null;
}

function writeTargetGuardState(stateDir, targetKey, patch = {}) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(paths.targetDir, { recursive: true });
  const prev = readTargetGuardState(stateDir, targetKey) || {};
  const next = {
    ...prev,
    ...patch,
    targetKey: paths.targetKey,
    updatedAt: new Date().toISOString()
  };
  safeWriteJsonSync(paths.statePath, next);

  try {
    let idx = { targets: {} };
    if (fs.existsSync(paths.indexPath)) {
      const raw = JSON.parse(fs.readFileSync(paths.indexPath, 'utf8'));
      if (raw && typeof raw === 'object') {
        idx = { ...raw, targets: (raw.targets && typeof raw.targets === 'object') ? { ...raw.targets } : {} };
      }
    }
    idx.lastTargetKey = paths.targetKey;
    idx.updatedAt = next.updatedAt;
    idx.targets[paths.targetKey] = {
      targetKey: paths.targetKey,
      targetPath: next.targetPath || null,
      targetSource: next.targetSource || null,
      status: next.status || 'idle',
      waitingReason: next.waitingReason || null,
      hostVersion: next.hostVersion || null,
      daemonPid: next.daemonPid || null,
      lastRecovery: next.lastRecovery || null,
      updatedAt: next.updatedAt
    };
    safeWriteJsonSync(paths.indexPath, idx);
  } catch {}

  return next;
}

function hasAutoRestartedForVersion(stateDir, targetKey, hostVersion, shaKey) {
  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  const versions = Array.isArray(persisted.autoRestartedVersions) ? persisted.autoRestartedVersions : [];
  const shas = Array.isArray(persisted.autoRestartedShas) ? persisted.autoRestartedShas : [];
  if (hostVersion && versions.includes(String(hostVersion))) return true;
  if (shaKey && shas.includes(String(shaKey))) return true;
  return false;
}

function markAutoRestartedForVersion(stateDir, targetKey, hostVersion, shaKey) {
  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  const versions = Array.isArray(persisted.autoRestartedVersions) ? [...persisted.autoRestartedVersions] : [];
  const shas = Array.isArray(persisted.autoRestartedShas) ? [...persisted.autoRestartedShas] : [];
  if (hostVersion && !versions.includes(String(hostVersion))) {
    versions.push(String(hostVersion));
  }
  if (shaKey && !shas.includes(String(shaKey))) {
    shas.push(String(shaKey));
  }
  return writeTargetGuardState(stateDir, targetKey, {
    autoRestartedVersions: versions.slice(-20),
    autoRestartedShas: shas.slice(-20),
    lastAutoRestartAt: new Date().toISOString()
  });
}

function readTargetGuardLock(stateDir, targetKey = 'default') {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    if (!fs.existsSync(paths.lockPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(paths.lockPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const pid = Number(parsed.pid);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    return { ...parsed, pid };
  } catch {
    return null;
  }
}

function writeTargetGuardLock(stateDir, targetKey, info = {}) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(paths.targetDir, { recursive: true });
  let defaultRepo = null;
  try { defaultRepo = require('./meter-collector').OFFICIAL_REPO || null; } catch {}
  const payload = {
    pid: Number(info.pid || process.pid),
    targetKey: paths.targetKey,
    targetPath: info.targetPath ? path.resolve(String(info.targetPath)) : null,
    mode: info.mode || 'persistent',
    script: info.script || null,
    version: info.version || PROJECT_VERSION,
    repo: info.repo !== undefined ? info.repo : defaultRepo,
    buildId: info.buildId || null,
    startedAt: info.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  safeWriteJsonSync(paths.lockPath, payload);
  return payload;
}

function releaseTargetGuardLock(stateDir, targetKey, expectedPid = process.pid) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    const cur = readTargetGuardLock(stateDir, targetKey);
    if (cur && cur.pid === Number(expectedPid) && fs.existsSync(paths.lockPath)) {
      fs.unlinkSync(paths.lockPath);
      return true;
    }
  } catch {}
  return false;
}

/**
 * 同步并定位宿主更新不会覆盖的持久化运行包 (stateDir/live-runtime/cli.js)
 */
function ensureStableGuardRuntime(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  let sourceDir = options.sourceDir ? path.resolve(String(options.sourceDir)) : __dirname;
  // 若从 app.asar/dist 内调用，__dirname 不含 cli.js/live-host.js，回退查找安装清单记录的源码目录
  if (!fs.existsSync(path.join(sourceDir, 'live-host.js'))) {
    try {
      const mp = path.join(stateDir, 'installation.json');
      if (fs.existsSync(mp)) {
        const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
        if (m && typeof m.installerDir === 'string' && fs.existsSync(path.join(m.installerDir, 'live-host.js'))) {
          sourceDir = path.resolve(m.installerDir);
        }
      }
    } catch {}
  }
  const runtimeDir = path.join(stateDir, 'live-runtime');
  const stableCliPath = path.join(runtimeDir, 'cli.js');
  let synced = false;
  if (!(options.skipSync === true && fs.existsSync(stableCliPath))) {
    try {
      const { syncLiveRuntimeBundle } = require('./meter-collector');
      const outDir = syncLiveRuntimeBundle(sourceDir, { version: options.version || PROJECT_VERSION, stateDir });
      if (outDir && fs.existsSync(path.join(outDir, 'cli.js'))) {
        synced = true;
      }
    } catch {}
  }
  const cliPath = fs.existsSync(stableCliPath)
    ? stableCliPath
    : path.join(sourceDir, 'cli.js');
  return {
    stateDir,
    runtimeDir,
    cliPath: path.resolve(cliPath),
    isStableRuntime: fs.existsSync(stableCliPath),
    synced
  };
}

function escapeVbsString(value) {
  return String(value ?? '').replace(/"/g, '""');
}

/**
 * 构造纯 ASCII 的 VBScript 字符串表达式：ASCII 原样加引号，非 ASCII（如中文路径）转为 ChrW(码点)，
 * 确保 wscript.exe 在任意系统 ANSI 代码页下都能无损还原 Unicode 路径且不破坏 UTF-8 文件读取。
 */
function buildVbsStringExpr(value) {
  const s = String(value ?? '');
  if (!/[^\x20-\x7e]/.test(s)) {
    return `"${escapeVbsString(s)}"`;
  }
  const parts = [];
  let asciiBuf = '';
  const flushAscii = () => {
    if (asciiBuf) {
      parts.push(`"${escapeVbsString(asciiBuf)}"`);
      asciiBuf = '';
    }
  };
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      asciiBuf += s[i];
    } else {
      flushAscii();
      parts.push(`ChrW(${code})`);
    }
  }
  flushAscii();
  return parts.length ? parts.join(' & ') : '""';
}

function quoteWinCmdArg(value) {
  const s = String(value ?? '');
  return /[\s"]/u.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/**
 * 在用户状态目录生成 Windows 无窗静默 VBScript 启动封装，避免登录后或后台重建弹出黑框
 */
function ensureWindowsSilentLauncher(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const vbsPath = path.join(stateDir, WINDOWS_SILENT_LAUNCHER_NAME);
  const nodePath = resolveNodePath(options.nodePath, {
    platform: 'win32',
    env: options.env,
    homeDir: options.homeDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron
  });
  const needsElectronRunAsNode = isElectronExecutable(nodePath);
  const cliPath = path.resolve(options.cliPath || path.join(stateDir, 'live-runtime', 'cli.js'));
  const args = [cliPath, 'watch', '--persistent', '--no-launch', '--silent'];
  if (options.targetPath) args.push('--path', path.resolve(String(options.targetPath)));
  if (options.port) args.push('--port', String(options.port));
  if (options.liveOnly) args.push('--live-only');
  if (options.stateDir) args.push('--state-dir', stateDir);

  const cmdLine = [quoteWinCmdArg(nodePath), ...args.map(quoteWinCmdArg)].join(' ');
  const vbsLines = [
    '\' Antigravity Context Meter silent host-guard launcher',
    'Option Explicit',
    'Dim shell, cmd',
    'Set shell = CreateObject("WScript.Shell")'
  ];
  if (needsElectronRunAsNode) {
    // 若机器无独立 Node.js 只能回退 Electron 可执行文件，必须注入 ELECTRON_RUN_AS_NODE=1 否则只会拉起 GUI 窗口
    vbsLines.push('shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = "1"');
  }
  vbsLines.push(
    `cmd = ${buildVbsStringExpr(cmdLine)}`,
    'shell.Run cmd, 0, False',
    'Set shell = Nothing'
  );
  const vbsContent = vbsLines.join('\r\n') + '\r\n';

  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(vbsPath, vbsContent, 'utf8');
  return {
    vbsPath,
    nodePath,
    needsElectronRunAsNode,
    cmdLine,
    runCommand: `wscript.exe //B //NoLogo "${vbsPath}"`
  };
}

function removeWindowsSilentLauncher(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const vbsPath = path.join(stateDir, WINDOWS_SILENT_LAUNCHER_NAME);
  try {
    if (fs.existsSync(vbsPath)) {
      fs.unlinkSync(vbsPath);
      return true;
    }
  } catch {}
  return false;
}

/**
 * 统一解析宿主自动恢复的用户选择与平台默认值，将用户选择与运行态严格解耦。
 * Windows 与 Linux 标准版新安装默认开启；macOS 与插件版默认关闭；
 * 旧版本留下的不明 enabled=false 保持关闭并触发一次性面板选择提示。
 */
function resolveHostGuardPreference(guardCfg, options = {}) {
  const platform = options.platform || process.platform;
  const isNativePlugin = Boolean(options.isNativePlugin);
  const defaultEnabled = !isNativePlugin && (platform === 'win32' || platform === 'linux');

  if (!guardCfg || typeof guardCfg !== 'object') {
    return {
      effectiveEnabled: defaultEnabled,
      preference: 'default',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  const rawPref = typeof guardCfg.preference === 'string' ? guardCfg.preference.trim() : '';
  const disabledBy = guardCfg.disabledBy === 'user' ? 'user' : null;
  const legacyHandled = guardCfg.legacyPromptHandled === true;

  if (isNativePlugin) {
    return {
      effectiveEnabled: false,
      preference: rawPref || (guardCfg.enabled === false ? 'disabled' : 'default'),
      disabledBy,
      legacyPromptNeeded: false,
      defaultEnabled: false
    };
  }

  if (rawPref === 'disabled' || disabledBy === 'user') {
    return {
      effectiveEnabled: false,
      preference: 'disabled',
      disabledBy: 'user',
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (rawPref === 'enabled') {
    return {
      effectiveEnabled: true,
      preference: 'enabled',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (rawPref === 'legacy_ambiguous') {
    return {
      effectiveEnabled: false,
      preference: 'legacy_ambiguous',
      disabledBy: null,
      legacyPromptNeeded: defaultEnabled && !legacyHandled,
      defaultEnabled
    };
  }

  if (rawPref === 'default') {
    const effective = guardCfg.enabled === false ? false : defaultEnabled;
    return {
      effectiveEnabled: effective,
      preference: 'default',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (guardCfg.enabled === true) {
    return {
      effectiveEnabled: true,
      preference: 'enabled',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (guardCfg.enabled === false) {
    return {
      effectiveEnabled: false,
      preference: 'legacy_ambiguous',
      disabledBy: null,
      legacyPromptNeeded: defaultEnabled && !legacyHandled,
      defaultEnabled
    };
  }

  return {
    effectiveEnabled: defaultEnabled,
    preference: 'default',
    disabledBy: null,
    legacyPromptNeeded: false,
    defaultEnabled
  };
}

function isTestEnvironment() {
  return process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || Boolean(process.env.NODE_TEST_CONTEXT);
}

/**
 * 检测宿主安装程序或卸载程序是否仍在运行，避免在安装包写文件阶段抢写 app.asar。
 * 检查命令失败或超时时按运行中处理（fail-safe），绝不在无法确认时冒然写盘。
 */
async function checkHostInstallerRunning(targetPath, options = {}) {
  if (typeof options._isInstallerRunning === 'function') {
    try {
      const raw = await options._isInstallerRunning(targetPath);
      if (raw && typeof raw === 'object') {
        return {
          running: Boolean(raw.running),
          uncertain: Boolean(raw.uncertain),
          reason: raw.reason || null
        };
      }
      return { running: Boolean(raw), uncertain: false, reason: null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  const platform = options.platform || process.platform;
  if (isTestEnvironment() && options.bypassTestShortCircuit !== true) {
    return { running: false, uncertain: false, reason: null };
  }
  const execFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  if (platform === 'win32') {
    try {
      const out = execFn('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const lines = String(out || '').split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/^"([^"]+)"/);
        if (!m) continue;
        const img = m[1].toLowerCase();
        if (
          /^antigravity[-_\s]?(x64|arm64|ia32|setup|installer|updater).*\.exe$/i.test(img)
          || img === 'uninstall antigravity.exe'
          || img === 'old-uninstaller.exe'
          || img === 'au_.exe'
        ) {
          return { running: true, uncertain: false, reason: 'installer_running' };
        }
      }
      return { running: false, uncertain: false, reason: null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  if (platform === 'linux') {
    try {
      const out = execFn('ps', ['-eo', 'args='], {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const matched = /(?:dpkg|apt|rpm|dnf|yum|pacman)[^\n]*antigravity/i.test(String(out || ''));
      return { running: matched, uncertain: false, reason: matched ? 'installer_running' : null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  return { running: false, uncertain: false, reason: null };
}

async function isHostInstallerRunning(targetPath, options = {}) {
  const res = await checkHostInstallerRunning(targetPath, options);
  return Boolean(res.running);
}

/**
 * 以非阻塞方式向桌面发送系统通知，告知用户插件已就绪或新版本暂不兼容。
 */
function sendSystemNotification(payload = {}, options = {}) {
  const title = String(payload.title || 'Antigravity Context Viewer').trim();
  const body = String(payload.body || '').trim();
  const kind = String(payload.kind || 'info').trim();
  const record = {
    kind,
    title,
    body,
    at: new Date().toISOString()
  };
  if (typeof options._sendNotification === 'function') {
    try {
      const customRes = options._sendNotification(record);
      return { ok: customRes?.ok !== false, method: 'custom', record };
    } catch (err) {
      return { ok: false, method: 'custom', error: err?.message || String(err), record };
    }
  }
  if (isTestEnvironment()) {
    return { ok: true, method: 'test_noop', record };
  }
  const platform = options.platform || process.platform;
  try {
    if (platform === 'win32') {
      const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, "''");
      const psScript = [
        '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
        '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
        `$xml = "<toast><visual><binding template='ToastGeneric'><text>${esc(title)}</text><text>${esc(body)}</text></binding></visual></toast>"`,
        '$doc = New-Object Windows.Data.Xml.Dom.XmlDocument',
        '$doc.LoadXml($xml)',
        '$toast = New-Object Windows.UI.Notifications.ToastNotification $doc',
        '$appId = "AntigravityContextViewer"',
        '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)'
      ].join('; ');
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();
      return { ok: true, method: 'win32_toast', record };
    }
    if (platform === 'linux') {
      const child = spawn('notify-send', [title, body], {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return { ok: true, method: 'notify_send', record };
    }
  } catch (err) {
    return { ok: false, method: 'spawn_error', error: err?.message || String(err), record };
  }
  return { ok: false, method: 'unsupported', record };
}

function statLightSig(filePath) {
  try {
    if (!filePath) return 'none';
    const st = fs.statSync(filePath);
    return `${st.size}:${Math.floor(Number(st.mtimeMs) || 0)}`;
  } catch {
    return 'missing';
  }
}

function createGuardTracker() {
  return {
    lastFileSig: null,
    lastStableSha: null,
    stableCount: 0,
    unreadableRetries: 0,
    hostWasRunning: false,
    pendingDiskRecoveryAfterExit: false,
    lastProcessedSha: null,
    lastProcessedStatus: null,
    lastNotifiedKey: null,
    lastHealthySig: null,
    lastHealthyStatus: null,
    lastHealthyHostVersion: null,
    lastStateHeartbeatAt: 0
  };
}

/**
 * 单步执行常驻守护的宿主更新观测、去抖与安全自动恢复状态机。
 * 规则：
 * - 文件暂缺或大小/时间戳仍在变化时仅静默等待，不抢写或回写旧备份；
 * - 同一目标与同一 ASAR SHA-256 覆盖事件只处置一次，避免失败死循环；
 * - 宿主正在运行或文件被锁定时不强杀或覆盖，转入 waiting_host_exit_for_recovery；
 * - macOS 或 liveOnly 模式不修改 app.asar，保持官方签名完整；
 * - 用户主动关闭宿主后保持关闭，不反复拉起宿主。
 */
async function evaluateGuardTick(ctx = {}) {
  const stateDir = ctx.stateDir ? path.resolve(String(ctx.stateDir)) : getStateDir();
  const platform = ctx.platform || process.platform;
  const customPath = ctx.customPath || null;
  const liveOnly = Boolean(ctx.liveOnly || platform === 'darwin');
  const debounceStableChecks = Math.max(1, Number(ctx.debounceStableChecks ?? 2));
  const maxUnreadableRetries = Math.max(1, Number(ctx.maxUnreadableRetries ?? 3));
  const tracker = ctx.tracker || createGuardTracker();

  const resolveFn = typeof ctx._resolveTarget === 'function'
    ? ctx._resolveTarget
    : () => resolveAsarTarget(customPath, {
      stateDir,
      platform,
      homeDir: ctx.homeDir,
      localAppData: ctx.localAppData,
      programFiles: ctx.programFiles,
      extraCandidates: ctx.extraCandidates,
      env: ctx.env
    });

  const resolved = resolveFn();
  const targetPath = resolved?.asarPath || (customPath ? path.resolve(String(customPath)) : null);
  const targetKey = resolved?.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  const targetSource = resolved?.source || 'not_found';

  const statFn = typeof ctx._statFile === 'function'
    ? ctx._statFile
    : (p) => (p && fs.existsSync(p) ? fs.statSync(p) : null);

  let fileStat = null;
  try {
    fileStat = targetPath ? statFn(targetPath) : null;
  } catch {
    fileStat = null;
  }

  const manifestSig = statLightSig(path.join(stateDir, 'installation.json'));
  const modulesSig = statLightSig(path.join(stateDir, 'modules.json'));

  // 空闲零消耗快路径：仅凭 stat 确认 app.asar 与配置均未变更且上次已健康，不读文件、不算哈希、不拉子进程、不改写状态文件
  if (fileStat) {
    const quickFileSig = `${fileStat.size}:${Math.floor(Number(fileStat.mtimeMs) || 0)}`;
    const idleSig = `${quickFileSig}|${manifestSig}|${modulesSig}`;
    if (
      !ctx.forceRetry
      && !tracker.pendingDiskRecoveryAfterExit
      && tracker.lastHealthySig === idleSig
      && (tracker.lastHealthyStatus === 'healthy' || tracker.lastHealthyStatus === 'host_closed_by_user')
    ) {
      const heartbeatMs = Number.isFinite(Number(ctx.stateHeartbeatIntervalMs))
        ? Number(ctx.stateHeartbeatIntervalMs)
        : 10 * 60 * 1000;
      if (heartbeatMs > 0 && (Date.now() - Number(tracker.lastStateHeartbeatAt || 0)) >= heartbeatMs) {
        tracker.lastStateHeartbeatAt = Date.now();
        writeTargetGuardState(stateDir, targetKey, {
          targetPath,
          targetSource,
          status: tracker.lastHealthyStatus,
          waitingReason: tracker.lastHealthyStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
          daemonPid: process.pid
        });
      }
      return {
        ok: true,
        action: 'healthy',
        idleFastPath: true,
        status: tracker.lastHealthyStatus,
        waitingReason: tracker.lastHealthyStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  if (!tracker.lastProcessedSha && persisted.lastProcessedSha) {
    tracker.lastProcessedSha = persisted.lastProcessedSha;
    tracker.lastProcessedStatus = persisted.lastProcessedStatus || null;
  }

  if (!targetPath || !fileStat) {
    tracker.lastFileSig = null;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const isTransient = Boolean(persisted.targetPath || customPath || tracker.hostWasRunning);
    const nextStatus = isTransient ? 'waiting_host_update_stable' : 'host_missing';
    const waitingReason = isTransient ? 'target_temporarily_missing' : (resolved?.error || 'host_missing');
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: nextStatus,
      waitingReason,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: isTransient ? 'wait_update_stable' : 'host_missing',
      status: nextStatus,
      waitingReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  const fileSig = `${fileStat.size}:${Math.floor(Number(fileStat.mtimeMs) || 0)}`;
  const currentIdleSig = `${fileSig}|${manifestSig}|${modulesSig}`;

  // 确认宿主安装/卸载程序已退出，安装进行中或无法确认时绝不写入 app.asar
  const installerCheck = await checkHostInstallerRunning(targetPath, {
    platform,
    _isInstallerRunning: ctx._isInstallerRunning,
    _execFileSync: ctx._execFileSync
  });
  if (installerCheck.running) {
    tracker.lastFileSig = fileSig;
    tracker.lastStableSha = null;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const waitReason = installerCheck.uncertain ? 'installer_check_uncertain' : 'installer_running';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'wait_installer_exit',
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  let sampledContentSha = null;
  if (!liveOnly && debounceStableChecks > 1) {
    try {
      sampledContentSha = crypto.createHash('sha256').update(fs.readFileSync(targetPath)).digest('hex');
    } catch {
      sampledContentSha = null;
    }
  }

  const contentChanged = Boolean(sampledContentSha && tracker.lastStableSha && tracker.lastStableSha !== sampledContentSha);
  if (tracker.lastFileSig !== fileSig || contentChanged) {
    tracker.lastFileSig = fileSig;
    tracker.lastStableSha = sampledContentSha;
    tracker.stableCount = 1;
    tracker.unreadableRetries = 0;
    if (debounceStableChecks > 1) {
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        asarSize: fileStat.size,
        asarMtimeMs: fileStat.mtimeMs,
        daemonPid: process.pid
      });
      return {
        ok: true,
        action: 'wait_debounce',
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        targetKey,
        targetPath,
        targetSource
      };
    }
  } else {
    if (sampledContentSha && !tracker.lastStableSha) {
      tracker.lastStableSha = sampledContentSha;
    }
    tracker.stableCount += 1;
    if (tracker.stableCount < debounceStableChecks) {
      return {
        ok: true,
        action: 'wait_debounce',
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  // 免改盘常驻模式不会改写 app.asar，当目标文件签名未变时缓存近期检查结果，避免每次轮询都重复哈希 ASAR 与拉起系统进程探测
  if (
    liveOnly
    && !ctx._inspectRecovery
    && !ctx._isHostRunning
    && tracker.lastLiveOnlySig === fileSig
    && tracker.lastLiveOnlyResult
    && (Date.now() - Number(tracker.lastLiveOnlyAt || 0)) < 15000
  ) {
    return tracker.lastLiveOnlyResult;
  }

  const inspectFn = typeof ctx._inspectRecovery === 'function'
    ? ctx._inspectRecovery
    : (opts) => inspectHostRecoveryState(opts);
  const inspected = inspectFn({
    asarPath: targetPath,
    stateDir,
    _platform: platform,
    _existsSync: ctx._existsSync,
    _readFileSync: ctx._readFileSync,
    _execFileSync: ctx._execFileSync,
    includeAsarSha256: true
  });

  const isHostRunningFn = typeof ctx._isHostRunning === 'function'
    ? ctx._isHostRunning
    : async () => {
      const cli = require('./cli');
      return cli.isAntigravityHostRunning(targetPath, { platform });
    };
  const hostRunning = Boolean(await isHostRunningFn(targetPath));
  const hostJustClosed = tracker.hostWasRunning && !hostRunning;
  tracker.hostWasRunning = hostRunning;

  if (inspected.state === 'partial_or_corrupted' && inspected.reason === 'host_asar_corrupted_or_unreadable') {
    tracker.unreadableRetries += 1;
    if (tracker.unreadableRetries < maxUnreadableRetries) {
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        status: 'waiting_host_update_stable',
        waitingReason: 'asar_incomplete_waiting_write',
        daemonPid: process.pid
      });
      return {
        ok: true,
        action: 'wait_incomplete_write',
        status: 'waiting_host_update_stable',
        waitingReason: 'asar_incomplete_waiting_write',
        targetKey,
        targetPath,
        inspected
      };
    }
  } else {
    tracker.unreadableRetries = 0;
  }

  if (inspected.state === 'healthy') {
    tracker.pendingDiskRecoveryAfterExit = false;
    const status = hostRunning ? 'healthy' : (hostJustClosed || persisted.status === 'host_closed_by_user' ? 'host_closed_by_user' : 'healthy');
    const waitingReason = status === 'host_closed_by_user' ? 'host_closed_stay_closed' : null;
    tracker.lastHealthySig = currentIdleSig;
    tracker.lastHealthyStatus = status;
    tracker.lastHealthyHostVersion = inspected.hostVersion || null;
    tracker.lastStateHeartbeatAt = Date.now();
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      diskRendererBuildId: inspected.diskRendererBuildId || null,
      asarSha256: inspected.asarSha256 || null,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      status,
      waitingReason,
      hostRunning,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'healthy',
      status,
      waitingReason,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  if (inspected.state === 'not_installed') {
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: 'not_installed',
      waitingReason: 'no_prior_installation',
      hostRunning,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'noop_not_installed',
      status: 'not_installed',
      waitingReason: 'no_prior_installation',
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  // macOS 官方签名保护或显式免改盘模式：不修改 app.asar
  const isMacProtected = liveOnly
    || inspected.preflight?.reason === 'macos_asar_integrity_blocked'
    || inspected.preflight?.reason === 'macos_bundle_signature_blocked';
  if (isMacProtected) {
    const status = 'macos_signature_protected';
    const waitingReason = hostRunning ? 'live_mount_only_on_signed_host' : 'waiting_signed_host_launch';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason,
      hostRunning,
      daemonPid: process.pid
    });
    const liveOnlyOut = {
      ok: true,
      action: 'live_only_protected',
      status,
      waitingReason,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
    if (liveOnly) {
      tracker.lastLiveOnlySig = fileSig;
      tracker.lastLiveOnlyAt = Date.now();
      tracker.lastLiveOnlyResult = liveOnlyOut;
    }
    return liveOnlyOut;
  }

  const currentSha = inspected.asarSha256 || `${inspected.hostVersion || 'unknown'}:${fileSig}`;

  // 防回退安全门禁：若目标 app.asar 的哈希与 installation.json 记录的最新受管安装哈希完全一致且磁盘已含 meter 补丁，
  // 说明这是用户/安装器刚刚合法写入的新版构建，不允许旧守护进程用旧版 live-runtime 将其回退覆盖！
  if (inspected.disk?.meter && inspected.asarSha256) {
    try {
      const mp = path.join(stateDir, 'installation.json');
      if (fs.existsSync(mp)) {
        const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
        const scopedTarget = (m?.targets && typeof m.targets === 'object') ? m.targets[targetKey] : null;
        const manifestPatchedSha = scopedTarget?.patchedSha256
          || (m?.installed && targetPath && normalizeTargetPathForCompare(m.installed) === normalizeTargetPathForCompare(targetPath) ? m.patchedSha256 : null);
        if (manifestPatchedSha && manifestPatchedSha === inspected.asarSha256) {
          tracker.pendingDiskRecoveryAfterExit = false;
          tracker.lastProcessedSha = currentSha;
          tracker.lastProcessedStatus = 'healthy';
          const status = hostRunning ? 'healthy' : (hostJustClosed || persisted.status === 'host_closed_by_user' ? 'host_closed_by_user' : 'healthy');
          tracker.lastHealthySig = currentIdleSig;
          tracker.lastHealthyStatus = status;
          tracker.lastHealthyHostVersion = inspected.hostVersion || null;
          tracker.lastStateHeartbeatAt = Date.now();
          writeTargetGuardState(stateDir, targetKey, {
            targetPath,
            targetSource,
            hostVersion: inspected.hostVersion,
            meterVersion: scopedTarget?.meterVersion || m.meterVersion || null,
            diskRendererBuildId: inspected.diskRendererBuildId || null,
            asarSha256: inspected.asarSha256,
            status,
            waitingReason: null,
            lastError: null,
            lastProcessedSha: currentSha,
            lastProcessedStatus: 'healthy',
            hostRunning,
            daemonPid: process.pid
          });
          appendGuardDiagnosticLog(stateDir, {
            event: 'upgrade_detected_skip_rollback',
            targetKey,
            hostVersion: inspected.hostVersion,
            status,
            reason: inspected.state || 'manifest_patched_sha_matches',
            asarSha256Prefix: currentSha,
            detail: `manifestMeterVersion=${scopedTarget?.meterVersion || m.meterVersion || 'unknown'}, guardVersion=${PROJECT_VERSION}`
          });
          return {
            ok: true,
            action: 'upgrade_skip_rollback',
            status,
            waitingReason: null,
            hostRunning,
            targetKey,
            targetPath,
            inspected
          };
        }
      }
    } catch {}
  }

  if (inspected.preflight?.blocked) {
    const status = inspected.preflight.reason === 'host_structure_unsupported'
      ? 'unknown_anchor_blocked'
      : 'recovery_failed';
    const alreadyLogged = tracker.lastProcessedSha === currentSha && tracker.lastProcessedStatus === status;
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = status;
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason: inspected.preflight.reason || 'preflight_blocked',
      lastError: inspected.preflight.guidance || inspected.preflight.reason,
      lastProcessedSha: currentSha,
      lastProcessedStatus: status,
      hostRunning,
      daemonPid: process.pid
    });
    if (!alreadyLogged) {
      const notifRes = sendSystemNotification({
        kind: 'incompatible',
        title: 'Antigravity 新版本暂未适配',
        body: `检测到 Antigravity ${inspected.hostVersion || ''} 与当前插件不兼容，已保留原版客户端正常使用，请等待插件更新。`
      }, { platform, _sendNotification: ctx._sendNotification });
      writeTargetGuardState(stateDir, targetKey, {
        lastNotification: notifRes.record
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_blocked',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: inspected.preflight.reason,
        asarSha256Prefix: currentSha,
        detail: inspected.preflight.guidance
      });
    }
    return {
      ok: false,
      action: 'blocked',
      status,
      reason: inspected.preflight.reason,
      guidance: inspected.preflight.guidance,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  // 同一新版覆盖事件去重（非 waiting_host_exit_for_recovery 且未显式强制重试时不再重复写盘）
  if (
    !ctx.forceRetry
    && tracker.lastProcessedSha === currentSha
    && tracker.lastProcessedStatus
    && tracker.lastProcessedStatus !== 'waiting_host_exit_for_recovery'
  ) {
    return {
      ok: tracker.lastProcessedStatus === 'healthy',
      action: 'deduped_already_handled',
      status: tracker.lastProcessedStatus,
      waitingReason: persisted.waitingReason || null,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  // 若宿主正在运行（例如官方更新器早于恢复直接自动重开了新版宿主）：
  // 不强杀进程或抢改锁定文件，先标记 waiting_host_exit_for_recovery，由外层判断是否满足单次优雅重启或改发系统通知
  if (hostRunning && ctx.allowWriteWhileHostRunning !== true) {
    const firstDefer = !tracker.pendingDiskRecoveryAfterExit || persisted.status !== 'waiting_host_exit_for_recovery';
    tracker.pendingDiskRecoveryAfterExit = true;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    const status = 'waiting_host_exit_for_recovery';
    const waitingReason = 'host_running_defer_disk_recovery';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason,
      hostRunning: true,
      daemonPid: process.pid
    });
    const notifyKey = `defer:${currentSha}`;
    const shouldHandOffNotifyToAutoCycle = Boolean(
      ctx.deferAutoCycleNotification === true
      && platform === 'win32'
      && !liveOnly
      && inspected.state === 'overwritten_by_host_update'
      && !inspected.preflight?.blocked
    );
    let pendingDeferNotify = false;
    if (firstDefer) {
      let notifRecord = null;
      if (tracker.lastNotifiedKey !== notifyKey) {
        if (shouldHandOffNotifyToAutoCycle) {
          pendingDeferNotify = true;
        } else {
          tracker.lastNotifiedKey = notifyKey;
          const notifRes = sendSystemNotification({
            kind: 'restart_required',
            title: '插件已准备好自动恢复',
            body: `检测到 Antigravity ${inspected.hostVersion || ''} 已更新。退出并重新打开客户端即可自动生效，无需重新下载或手动安装。`
          }, { platform, _sendNotification: ctx._sendNotification });
          if (notifRes.ok) {
            notifRecord = notifRes.record;
            writeTargetGuardState(stateDir, targetKey, {
              lastNotification: notifRecord
            });
          }
        }
      }
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_deferred_host_running',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: inspected.reason,
        asarSha256Prefix: currentSha,
        detail: notifRecord ? `notified=${notifRecord.kind}` : (pendingDeferNotify ? 'notify_deferred_for_auto_cycle_check' : undefined)
      });
    }
    return {
      ok: true,
      action: 'defer_until_host_exit',
      status,
      waitingReason,
      hostRunning: true,
      pendingDeferNotify,
      notifyKey,
      targetKey,
      targetPath,
      inspected
    };
  }

  // 真正写盘前再查一次安装程序，防止检测与写入之间安装器重新进入替换阶段
  const preWriteInstallerCheck = await checkHostInstallerRunning(targetPath, {
    platform,
    _isInstallerRunning: ctx._isInstallerRunning,
    _execFileSync: ctx._execFileSync
  });
  if (preWriteInstallerCheck.running) {
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const waitReason = preWriteInstallerCheck.uncertain ? 'installer_check_uncertain' : 'installer_running';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'wait_installer_exit',
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  // 宿主已关闭且文件稳定 -> 安全执行新版备份与无损恢复事务
  const recoverFn = typeof ctx._recoverHost === 'function'
    ? ctx._recoverHost
    : (opts) => recoverHostInstallation(opts);

  const t0 = Date.now();
  try {
    const res = await recoverFn({
      asarPath: inspected.asarPath,
      stateDir,
      noHotInject: true,
      skipGuardRefresh: true,
      silent: true,
      _platform: platform,
      _existsSync: ctx._existsSync,
      _readFileSync: ctx._readFileSync,
      _execFileSync: ctx._execFileSync
    });
    const durationMs = Date.now() - t0;

    if (res?.action === 'locked') {
      tracker.pendingDiskRecoveryAfterExit = true;
      tracker.lastHealthySig = null;
      tracker.lastHealthyStatus = null;
      const status = 'waiting_host_exit_for_recovery';
      const lockNotifyKey = `locked_retry:${currentSha}`;
      let lockNotifRecord = null;
      if (tracker.lastNotifiedKey !== lockNotifyKey) {
        tracker.lastNotifiedKey = lockNotifyKey;
        const notifRes = sendSystemNotification({
          kind: 'locked_retry',
          title: '等待客户端关闭以完成插件恢复',
          body: `Antigravity ${inspected.hostVersion || ''} 文件正在被占用，原文件未受损。请关闭客户端稍等几秒待恢复完成后再打开。`
        }, { platform, _sendNotification: ctx._sendNotification });
        if (notifRes.ok) {
          lockNotifRecord = notifRes.record;
        }
      }
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: inspected.hostVersion,
        asarSha256: inspected.asarSha256 || null,
        status,
        waitingReason: 'host_asar_locked',
        hostRunning: false,
        ...(lockNotifRecord ? { lastNotification: lockNotifRecord } : {}),
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_locked_retry_later',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: res.reason || 'host_asar_locked',
        durationMs,
        asarSha256Prefix: currentSha,
        detail: lockNotifRecord ? `notified=${lockNotifRecord.kind}` : undefined
      });
      return {
        ok: true,
        action: 'locked_deferred',
        status,
        waitingReason: 'host_asar_locked',
        durationMs,
        targetKey,
        targetPath,
        result: res
      };
    }

    if (res?.action === 'blocked') {
      const status = res.reason === 'host_structure_unsupported' ? 'unknown_anchor_blocked' : 'recovery_failed';
      tracker.lastProcessedSha = currentSha;
      tracker.lastProcessedStatus = status;
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: inspected.hostVersion,
        asarSha256: inspected.asarSha256 || null,
        status,
        waitingReason: res.reason || 'preflight_blocked',
        lastError: res.guidance || res.reason,
        lastProcessedSha: currentSha,
        lastProcessedStatus: status,
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_blocked',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: res.reason,
        durationMs,
        asarSha256Prefix: currentSha
      });
      return {
        ok: false,
        action: 'blocked',
        status,
        reason: res.reason,
        durationMs,
        targetKey,
        targetPath,
        result: res
      };
    }

    if (res?.ok && (res.action === 'recovered' || res.action === 'noop')) {
      const postInspect = inspectFn({
        asarPath: targetPath,
        stateDir,
        _platform: platform,
        includeAsarSha256: true
      });
      const postStat = statFn(targetPath);
      const finalStatus = hostJustClosed ? 'host_closed_by_user' : 'healthy';
      if (postStat) {
        const postFileSig = `${postStat.size}:${Math.floor(Number(postStat.mtimeMs) || 0)}`;
        tracker.lastFileSig = postFileSig;
        tracker.lastStableSha = postInspect?.asarSha256 || res.manifest?.patchedSha256 || null;
        tracker.stableCount = debounceStableChecks;
        const postManifestSig = statLightSig(path.join(stateDir, 'installation.json'));
        const postModulesSig = statLightSig(path.join(stateDir, 'modules.json'));
        tracker.lastHealthySig = `${postFileSig}|${postManifestSig}|${postModulesSig}`;
        tracker.lastHealthyStatus = finalStatus;
        tracker.lastHealthyHostVersion = res.hostVersion || inspected.hostVersion || null;
        tracker.lastStateHeartbeatAt = Date.now();
      }
      tracker.pendingDiskRecoveryAfterExit = false;
      tracker.lastProcessedSha = postInspect?.asarSha256 || res.manifest?.patchedSha256 || currentSha;
      tracker.lastProcessedStatus = 'healthy';
      const lastRecovery = {
        ok: true,
        at: new Date().toISOString(),
        durationMs,
        action: res.action,
        fromState: res.previousState || inspected.state,
        hostVersion: res.hostVersion || inspected.hostVersion,
        previousAsarSha256: inspected.asarSha256 || null,
        patchedAsarSha256: postInspect?.asarSha256 || res.manifest?.patchedSha256 || null,
        diskRendererBuildId: postInspect?.diskRendererBuildId || null,
        backupPath: res.versionBackupPath || null
      };
      let recoveredNotifRecord = null;
      if (res.action === 'recovered') {
        const notifyKey = `recovered:${lastRecovery.patchedAsarSha256 || currentSha}`;
        if (tracker.lastNotifiedKey !== notifyKey) {
          tracker.lastNotifiedKey = notifyKey;
          const notifRes = sendSystemNotification({
            kind: 'recovered',
            title: 'Antigravity 插件已自动恢复',
            body: `已为 Antigravity ${lastRecovery.hostVersion || ''} 自动恢复 Context Viewer，重新打开或重启客户端即可生效。`
          }, { platform, _sendNotification: ctx._sendNotification });
          recoveredNotifRecord = notifRes.record;
        }
      }
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: lastRecovery.hostVersion,
        diskRendererBuildId: lastRecovery.diskRendererBuildId,
        asarSha256: lastRecovery.patchedAsarSha256,
        status: finalStatus,
        waitingReason: finalStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
        lastError: null,
        lastRecovery,
        ...(recoveredNotifRecord ? { lastNotification: recoveredNotifRecord } : {}),
        lastProcessedSha: tracker.lastProcessedSha,
        lastProcessedStatus: 'healthy',
        hostRunning: false,
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_succeeded',
        targetKey,
        hostVersion: lastRecovery.hostVersion,
        status: finalStatus,
        action: res.action,
        reason: lastRecovery.fromState,
        durationMs,
        asarSha256Prefix: lastRecovery.patchedAsarSha256 || currentSha,
        detail: recoveredNotifRecord ? `notified=${recoveredNotifRecord.kind}` : undefined
      });
      return {
        ok: true,
        action: res.action,
        status: finalStatus,
        durationMs,
        targetKey,
        targetPath,
        lastRecovery,
        result: res
      };
    }

    const failStatus = 'recovery_failed';
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = failStatus;
    const errMsg = res?.error || res?.reason || 'unknown_recovery_failure';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: failStatus,
      waitingReason: errMsg,
      lastError: errMsg,
      lastProcessedSha: currentSha,
      lastProcessedStatus: failStatus,
      daemonPid: process.pid
    });
    appendGuardDiagnosticLog(stateDir, {
      event: 'recovery_failed',
      targetKey,
      hostVersion: inspected.hostVersion,
      status: failStatus,
      reason: errMsg,
      durationMs,
      asarSha256Prefix: currentSha
    });
    return {
      ok: false,
      action: 'failed',
      status: failStatus,
      reason: errMsg,
      durationMs,
      targetKey,
      targetPath,
      result: res
    };
  } catch (err) {
    const durationMs = Date.now() - t0;
    const msg = err?.message || String(err);
    const rolledBack = /rollback|回滚|中止写入|checksum mismatch|语法编译断言/i.test(msg);
    const failStatus = rolledBack ? 'rolled_back' : 'recovery_failed';
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = failStatus;
    const lastRecovery = {
      ok: false,
      at: new Date().toISOString(),
      durationMs,
      action: failStatus,
      fromState: inspected.state,
      hostVersion: inspected.hostVersion,
      error: redactDiagnosticText(msg)
    };
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: failStatus,
      waitingReason: failStatus,
      lastError: redactDiagnosticText(msg),
      lastRecovery,
      lastProcessedSha: currentSha,
      lastProcessedStatus: failStatus,
      daemonPid: process.pid
    });
    appendGuardDiagnosticLog(stateDir, {
      event: rolledBack ? 'recovery_rolled_back' : 'recovery_exception',
      targetKey,
      hostVersion: inspected.hostVersion,
      status: failStatus,
      reason: msg,
      durationMs,
      asarSha256Prefix: currentSha
    });
    return {
      ok: false,
      action: failStatus,
      status: failStatus,
      reason: redactDiagnosticText(msg),
      durationMs,
      targetKey,
      targetPath
    };
  }
}

/**
 * 静默拉起后台常驻守护进程（Windows 全程无控制台黑框）
 */
function spawnPersistentGuardDaemon(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const runtime = ensureStableGuardRuntime({ stateDir, sourceDir: options.sourceDir || __dirname, skipSync: options.skipRuntimeSync === true });
  const nodePath = resolveNodePath(options.nodePath, {
    platform,
    env: options.env,
    homeDir: options.homeDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron
  });
  const needsElectronRunAsNode = isElectronExecutable(nodePath);
  const runtimeKind = needsElectronRunAsNode ? 'electron_fallback' : 'standalone_node';
  const args = [runtime.cliPath, 'watch', '--persistent', '--no-launch', '--silent'];
  if (options.targetPath) args.push('--path', path.resolve(String(options.targetPath)));
  if (options.port) args.push('--port', String(options.port));
  if (options.liveOnly) args.push('--live-only');
  if (options.stateDir) args.push('--state-dir', stateDir);

  if (typeof options._spawnDaemon === 'function') {
    const pid = options._spawnDaemon(nodePath, args, { stateDir, platform, runtime, needsElectronRunAsNode, runtimeKind });
    return { ok: true, pid: pid || null, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'custom' };
  }

  const childEnv = {
    ...process.env,
    ...(options.stateDir ? { AG_METER_STATE_DIR: stateDir } : {})
  };
  if (needsElectronRunAsNode) {
    // 回退使用 Electron 可执行文件时必须显式保留 ELECTRON_RUN_AS_NODE=1，且不能走会丢弃环境变量的 WMI Create
    childEnv.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete childEnv.ELECTRON_RUN_AS_NODE;
  }

  if (
    platform === 'win32'
    && !needsElectronRunAsNode
    && options.useWmi !== false
    && !isTestEnvironment()
  ) {
    try {
      const { launchBridgeViaWin32Wmi } = require('./cli');
      const cmdLine = [nodePath, ...args].map(a => `"${String(a).replace(/"/g, '""')}"`).join(' ');
      const wmi = launchBridgeViaWin32Wmi(cmdLine, path.dirname(runtime.cliPath), childEnv);
      if (wmi && wmi.ok && wmi.pid) {
        return { ok: true, pid: wmi.pid, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'win32_wmi_hidden' };
      }
    } catch {}
  }

  const child = spawn(nodePath, args, {
    cwd: path.dirname(runtime.cliPath),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: childEnv
  });
  child.unref();
  return { ok: Boolean(child && child.pid), pid: child?.pid || null, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'detached_spawn' };
}

/**
 * 汇总宿主更新常驻守护的完整分层状态（供 CLI status / guard-status / 宿主设置页 / live-host 共用）
 */
function getHostGuardOverview(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const prefInfo = resolveHostGuardPreference(guardCfg, { platform, isNativePlugin: options.isNativePlugin });
  const customPath = options.asarPath || options.path || guardCfg?.targetPath || null;

  const inspected = inspectHostRecoveryState({
    asarPath: customPath,
    stateDir,
    _platform: platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    includeAsarSha256: options.includeAsarSha256 !== false,
    _existsSync: options._existsSync,
    _readFileSync: options._readFileSync,
    _execFileSync: options._execFileSync
  });

  const targetKey = inspected.targetKey || (inspected.asarPath ? computeAsarTargetKey(inspected.asarPath) : 'default');
  const paths = getTargetGuardPaths(stateDir, targetKey);
  const targetState = readTargetGuardState(stateDir, targetKey) || {};
  const targetLock = readTargetGuardLock(stateDir, targetKey);

  let fallbackWatchPid = null;
  const rawWatchPid = readFallbackWatchPid(stateDir);
  if (rawWatchPid && isPidAlive(rawWatchPid)) {
    fallbackWatchPid = rawWatchPid;
  }

  const lockAlive = Boolean(targetLock && isPidAlive(targetLock.pid));
  const daemonPid = lockAlive ? targetLock.pid : fallbackWatchPid;
  const daemonRunning = Boolean(daemonPid);
  const daemonMode = lockAlive ? (targetLock.mode || 'persistent') : (fallbackWatchPid ? 'watch' : null);

  const autostart = getAutostartStatus({
    platform,
    homeDir: options.homeDir,
    exec: options.exec
  });

  const liveRuntimeCliPath = path.join(stateDir, 'live-runtime', 'cli.js');
  const stableRuntimeReady = fs.existsSync(liveRuntimeCliPath);

  const effectiveEnabled = Boolean(prefInfo.effectiveEnabled);
  const isUninstalledHost = inspected.state === 'not_installed';
  const silentLauncherExists = platform === 'win32' ? fs.existsSync(paths.vbsLauncherPath) : false;
  const driftReasons = [];
  if (!effectiveEnabled || isUninstalledHost) {
    if (daemonRunning) driftReasons.push('daemon_running_while_disabled');
    if (autostart.enabled) driftReasons.push('autostart_registered_while_disabled');
    if (silentLauncherExists) driftReasons.push('silent_launcher_leftover');
  } else {
    if (!daemonRunning) driftReasons.push('daemon_not_running_while_enabled');
    if (autostart.supported && !autostart.enabled) driftReasons.push('autostart_missing_while_enabled');
  }
  const configDrift = driftReasons.length > 0;

  let derivedStatus = targetState.status || 'idle';
  if (inspected.state === 'host_missing') {
    derivedStatus = 'host_missing';
  } else if (inspected.state === 'not_installed') {
    derivedStatus = 'not_installed';
  } else if (inspected.preflight?.reason === 'macos_asar_integrity_blocked' || inspected.preflight?.reason === 'macos_bundle_signature_blocked') {
    derivedStatus = 'macos_signature_protected';
  } else if (inspected.preflight?.reason === 'host_structure_unsupported') {
    derivedStatus = 'unknown_anchor_blocked';
  } else if (inspected.state === 'overwritten_by_host_update' || inspected.state === 'stale_host_version' || inspected.state === 'partial_or_corrupted') {
    if (targetState.status === 'waiting_host_exit_for_recovery' || targetState.status === 'recovery_failed' || targetState.status === 'rolled_back') {
      derivedStatus = targetState.status;
    } else {
      derivedStatus = 'overwritten_waiting_recovery';
    }
  } else if (!effectiveEnabled && configDrift) {
    derivedStatus = 'disabled_drift';
  } else if (!effectiveEnabled) {
    derivedStatus = 'disabled';
  } else if (inspected.state === 'healthy') {
    if (targetState.status === 'host_closed_by_user') derivedStatus = 'host_closed_by_user';
    else derivedStatus = 'healthy';
  }

  const supportBoundary = platform === 'darwin'
    ? {
      platform: 'darwin',
      officialEntryAutoRecover: false,
      companionEntrySupported: true,
      diskPatchPolicy: 'official_signature_preserved',
      note: 'macOS 保持官方 app.asar 与代码签名不改盘，普通 Dock 或访达启动无回环调试端口时需通过伴随启动或带参数入口挂载'
    }
    : {
      platform,
      officialEntryAutoRecover: true,
      companionEntrySupported: true,
      diskPatchPolicy: 'safe_window_auto_recover',
      note: 'Windows 启用常驻恢复后，宿主官方更新覆盖或修复安装将在安全窗口自动备份新版并恢复已启用插件；若官方更新器先拉起未开调试端口的窗口，正常退出客户端后立即自动补做磁盘恢复'
    };

  return {
    ok: true,
    enabled: effectiveEnabled,
    preference: prefInfo.preference,
    disabledBy: prefInfo.disabledBy,
    legacyDisabledPromptNeeded: Boolean(prefInfo.legacyPromptNeeded),
    mode: guardCfg?.mode || 'auto',
    platform,
    targetKey,
    targetPath: inspected.asarPath || customPath || null,
    targetSource: inspected.targetSource || 'not_found',
    recordedTargetMissing: Boolean(inspected.recordedTargetMissing),
    recordedTargetPath: inspected.recordedTargetPath || null,
    hostRecordedVersion: inspected.manifestVersion || null,
    hostDiskVersion: inspected.hostVersion || null,
    diskPatched: Boolean(inspected.disk?.meter),
    diskVersion: inspected.pluginVersion || null,
    diskRendererBuildId: inspected.diskRendererBuildId || null,
    recoveryState: inspected.state,
    recoveryReason: inspected.reason || null,
    needsRecovery: Boolean(inspected.needsRecovery),
    preflightBlocked: Boolean(inspected.preflight?.blocked),
    preflightReason: inspected.preflight?.reason || null,
    preflightGuidance: inspected.preflight?.guidance || null,
    status: derivedStatus,
    configDrift,
    driftReasons,
    waitingReason: targetState.waitingReason || (inspected.needsRecovery ? inspected.reason : null),
    lastError: targetState.lastError || null,
    lastRecovery: targetState.lastRecovery || null,
    lastNotification: targetState.lastNotification || null,
    lastEventAt: targetState.updatedAt || null,
    daemonRunning,
    daemonPid,
    daemonMode,
    autostartSupported: Boolean(autostart.supported),
    autostartRegistered: Boolean(autostart.enabled),
    autostartKind: autostart.kind || null,
    autostartCommand: autostart.command || null,
    autostartFile: autostart.file || null,
    silentLauncherExists,
    stableRuntimeReady,
    liveRuntimeCliPath: stableRuntimeReady ? liveRuntimeCliPath : null,
    logPath: paths.logPath,
    supportBoundary
  };
}

/**
 * 一次性启用宿主更新常驻守护与登录自启（仅在用户主动启用时注册）
 */
async function enableHostGuard(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(stateDir)
  ) {
    throw new Error(`测试模式禁止在非隔离目录启用常驻守护: ${stateDir}`);
  }
  const platform = options.platform || process.platform;
  const customPath = options.asarPath || options.path || null;

  const resolved = resolveAsarTarget(customPath, {
    stateDir,
    platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    env: options.env
  });
  if (customPath && !resolved.ok) {
    return { ok: false, action: 'invalid_target', error: resolved.error || '指定的 app.asar 路径不存在' };
  }

  const targetPath = resolved.ok ? resolved.asarPath : null;
  const targetKey = targetPath ? computeAsarTargetKey(targetPath) : 'default';
  const liveOnly = Boolean(options.liveOnly || platform === 'darwin');
  const mode = liveOnly ? 'live-only' : 'auto';

  const runtime = ensureStableGuardRuntime({ stateDir, sourceDir: options.sourceDir || __dirname, skipSync: options.skipRuntimeSync === true });
  const effectiveNodePath = resolveNodePath(options.nodePath, {
    platform,
    env: options.env,
    homeDir: options.homeDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron
  });

  const cfg = loadModulesConfig({ stateDir, platform });
  cfg.modules.hostGuard = {
    enabled: true,
    preference: options.preserveDefaultPreference === true ? 'default' : 'enabled',
    disabledBy: null,
    legacyPromptHandled: true,
    mode,
    targetPath: customPath ? path.resolve(String(customPath)) : (targetPath || null),
    cdpPort: options.port ? Number(options.port) : null,
    registerAutostart: options.registerAutostart !== false,
    lastUpdated: new Date().toISOString()
  };
  saveModulesConfig(cfg, { stateDir });

  let autostartRes = { ok: false, action: 'skipped', supported: false };
  if (options.registerAutostart !== false) {
    let winSilent = null;
    if (platform === 'win32') {
      winSilent = ensureWindowsSilentLauncher({
        stateDir,
        nodePath: effectiveNodePath,
        cliPath: runtime.cliPath,
        targetPath: cfg.modules.hostGuard.targetPath,
        port: cfg.modules.hostGuard.cdpPort,
        liveOnly
      });
    }
    autostartRes = await enableAutostart({
      platform,
      homeDir: options.homeDir,
      exec: options.exec,
      nodePath: effectiveNodePath,
      scriptPath: runtime.cliPath,
      port: cfg.modules.hostGuard.cdpPort || undefined,
      persistent: true,
      noLaunch: true,
      silent: true,
      liveOnly,
      customPath: cfg.modules.hostGuard.targetPath || undefined,
      stateDir: options.stateDir ? stateDir : undefined,
      windowsCommandOverride: winSilent ? winSilent.runCommand : undefined,
      force: true
    });
  }

  let daemonSpawn = { ok: false, pid: null, skipped: true };
  const existingLock = readTargetGuardLock(stateDir, targetKey);
  const alreadyAlive = Boolean(existingLock && isPidAlive(existingLock.pid));
  if (options.spawnDaemon !== false && (!alreadyAlive || options.restartDaemon === true)) {
    if (alreadyAlive && options.restartDaemon === true && existingLock.pid !== process.pid) {
      await stopPidGracefully(existingLock.pid, 2000);
      releaseTargetGuardLock(stateDir, targetKey, existingLock.pid);
    }
    const inTestWithoutHook = isTestEnvironment() && typeof options._spawnDaemon !== 'function';
    if (!inTestWithoutHook) {
      daemonSpawn = spawnPersistentGuardDaemon({
        stateDir,
        platform,
        sourceDir: options.sourceDir || __dirname,
        nodePath: effectiveNodePath,
        targetPath: cfg.modules.hostGuard.targetPath,
        port: cfg.modules.hostGuard.cdpPort,
        liveOnly,
        useWmi: options.useWmi,
        _spawnDaemon: options._spawnDaemon
      });
      // 真实拉起后等待短窗口握手校验 guard.lock 与 PID 存活，避免守护进程秒退却误报 healthy
      if (
        daemonSpawn.ok
        && !daemonSpawn.alreadyRunning
        && typeof options._spawnDaemon !== 'function'
        && options.verifyDaemonStartup !== false
        && !isTestEnvironment()
      ) {
        const deadline = Date.now() + Math.max(400, Number(options.startupVerifyTimeoutMs || 1800));
        let verifiedPid = null;
        while (Date.now() < deadline) {
          const lk = readTargetGuardLock(stateDir, targetKey);
          if (lk && lk.pid && isPidAlive(lk.pid)) {
            verifiedPid = lk.pid;
            break;
          }
          await new Promise(r => setTimeout(r, 120));
        }
        if (verifiedPid) {
          daemonSpawn.pid = verifiedPid;
          daemonSpawn.verified = true;
        } else if (daemonSpawn.pid && isPidAlive(daemonSpawn.pid)) {
          daemonSpawn.verified = true;
        } else {
          daemonSpawn.ok = false;
          daemonSpawn.verified = false;
          daemonSpawn.error = '守护进程启动后立即退出，未写入活跃锁文件';
        }
      }
    }
  } else if (alreadyAlive) {
    daemonSpawn = { ok: true, pid: existingLock.pid, alreadyRunning: true };
  }

  const startFailed = options.spawnDaemon !== false && daemonSpawn.skipped !== true && daemonSpawn.ok === false;
  writeTargetGuardState(stateDir, targetKey, {
    targetPath,
    targetSource: resolved.source || 'not_found',
    status: startFailed ? 'recovery_failed' : 'healthy',
    waitingReason: startFailed ? 'daemon_start_failed' : null,
    lastError: startFailed ? (daemonSpawn.error || '守护进程未能稳定驻留') : null,
    ...(daemonSpawn.pid && !startFailed ? { daemonPid: daemonSpawn.pid } : { daemonPid: null })
  });
  appendGuardDiagnosticLog(stateDir, {
    event: startFailed ? 'guard_daemon_start_failed' : 'guard_enabled',
    targetKey,
    status: startFailed ? 'recovery_failed' : 'enabled',
    action: autostartRes.action || 'enabled',
    detail: `mode=${mode}, stableRuntime=${runtime.isStableRuntime}, runtimeKind=${daemonSpawn.runtimeKind || (isElectronExecutable(effectiveNodePath) ? 'electron_fallback' : 'standalone_node')}, node=${path.basename(effectiveNodePath)}`
  });

  return {
    ok: !startFailed,
    action: startFailed ? 'daemon_start_failed' : 'enabled',
    ...(startFailed ? { error: daemonSpawn.error || '守护进程未能稳定驻留' } : {}),
    runtime,
    autostart: autostartRes,
    daemon: daemonSpawn,
    overview: getHostGuardOverview({ ...options, stateDir, asarPath: targetPath || customPath })
  };
}

/**
 * 停用并清理宿主更新常驻守护、登录自启、静默启动封装与后台进程
 */
async function disableHostGuard(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(stateDir)
  ) {
    throw new Error(`测试模式禁止在非隔离目录停用常驻守护: ${stateDir}`);
  }
  const platform = options.platform || process.platform;
  const cfg = loadModulesConfig({ stateDir, platform });
  const prevTargetPath = options.asarPath || options.path || cfg?.modules?.hostGuard?.targetPath || null;
  const preservePreference = options.preservePreference === true;

  if (!preservePreference) {
    cfg.modules.hostGuard = {
      ...(cfg.modules.hostGuard || {}),
      enabled: false,
      preference: 'disabled',
      disabledBy: 'user',
      legacyPromptHandled: true,
      lastUpdated: new Date().toISOString()
    };
    saveModulesConfig(cfg, { stateDir });
  }

  let autostartRes = { ok: true, action: 'skipped' };
  if (options.unregisterAutostart !== false) {
    autostartRes = await disableAutostart({
      platform,
      homeDir: options.homeDir,
      exec: options.exec
    });
  }

  const vbsRemoved = platform === 'win32' ? removeWindowsSilentLauncher({ stateDir }) : false;

  // 停止全部目标锁下的常驻进程与通用 watch / live-host
  const stoppedPids = [];
  const targetsDir = path.join(stateDir, 'targets');
  if (fs.existsSync(targetsDir)) {
    try {
      for (const entry of fs.readdirSync(targetsDir)) {
        const lock = readTargetGuardLock(stateDir, entry);
        if (lock && lock.pid && lock.pid !== process.pid && isPidAlive(lock.pid)) {
          await stopPidGracefully(lock.pid, 2000);
          stoppedPids.push(lock.pid);
        }
        const lp = path.join(targetsDir, entry, 'guard.lock');
        try { if (fs.existsSync(lp)) fs.unlinkSync(lp); } catch {}
      }
    } catch {}
  }

  let watchStopRes = null;
  if (options.stopDaemon !== false) {
    try {
      const cli = require('./cli');
      watchStopRes = await cli.stopWatchDaemon({ stateDir });
    } catch {}
  }

  const targetKey = prevTargetPath ? computeAsarTargetKey(prevTargetPath) : 'default';
  const waitingReason = preservePreference
    ? (options.reason || 'uninstalled_by_user')
    : 'disabled_by_user';
  writeTargetGuardState(stateDir, targetKey, {
    status: 'disabled',
    waitingReason,
    daemonPid: null
  });
  appendGuardDiagnosticLog(stateDir, {
    event: preservePreference ? 'guard_stopped_for_uninstall' : 'guard_disabled',
    targetKey,
    status: 'disabled',
    reason: waitingReason,
    detail: `stoppedPids=${stoppedPids.join(',') || 'none'}, vbsRemoved=${vbsRemoved}, preservePreference=${preservePreference}`
  });

  return {
    ok: true,
    action: preservePreference ? 'stopped_for_uninstall' : 'disabled',
    preservePreference,
    autostart: autostartRes,
    vbsRemoved,
    stoppedPids,
    watchStop: watchStopRes,
    overview: getHostGuardOverview({ ...options, stateDir, asarPath: prevTargetPath })
  };
}

/**
 * 卸载插件时仅停止常驻守护进程并移除自启项，保留用户在 modules.json 中对自动恢复的偏好选择。
 */
async function stopHostGuardForUninstall(options = {}) {
  return disableHostGuard({
    ...options,
    preservePreference: true,
    reason: options.reason || 'uninstalled_by_user'
  });
}

/**
 * 安装或升级插件后按用户偏好同步守护与自启：新装默认开启（Win/Linux 标准版），尊重用户主动关闭，不擅自改写旧版不明关闭。
 */
async function refreshHostGuardAfterUpgrade(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const cfg = loadModulesConfig({ stateDir, platform });
  const pref = resolveHostGuardPreference(cfg?.modules?.hostGuard, {
    platform,
    isNativePlugin: options.isNativePlugin
  });
  if (!pref.effectiveEnabled) {
    return {
      ok: true,
      action: 'skipped_not_enabled',
      reason: pref.legacyPromptNeeded ? 'legacy_ambiguous_prompt_needed' : (pref.disabledBy === 'user' ? 'disabled_by_user' : 'platform_default_off'),
      preference: pref.preference
    };
  }
  return enableHostGuard({
    ...options,
    stateDir,
    platform,
    sourceDir: options.sourceDir || __dirname,
    asarPath: options.asarPath || cfg.modules.hostGuard.targetPath || undefined,
    port: options.port || cfg.modules.hostGuard.cdpPort || undefined,
    liveOnly: cfg.modules.hostGuard.mode === 'live-only',
    preserveDefaultPreference: pref.preference === 'default',
    registerAutostart: options.registerAutostart !== undefined
      ? options.registerAutostart
      : (cfg.modules.hostGuard.registerAutostart !== false),
    restartDaemon: true
  });
}

/**
 * 安装完成后同步或平稳切换同一 targetKey 下已运行的常驻守护进程，并按用户偏好确保守护已真实启动。
 */
async function refreshActiveTargetGuardAfterInstall(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const targetPath = options.asarPath || options.targetPath ? path.resolve(String(options.asarPath || options.targetPath)) : null;
  const targetKey = options.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  const sourceDir = options.sourceDir ? path.resolve(String(options.sourceDir)) : __dirname;
  const cfg = loadModulesConfig({ stateDir, platform });
  const pref = resolveHostGuardPreference(cfg?.modules?.hostGuard, {
    platform,
    isNativePlugin: options.isNativePlugin
  });

  // 1. 先刷新 live-runtime 运行包与 guard-state 签名
  ensureStableGuardRuntime({ stateDir, sourceDir, version: options.meterVersion || PROJECT_VERSION, skipSync: options.skipRuntimeSync === true });
  syncGuardStateAfterInstall({
    stateDir,
    targetKey,
    targetPath,
    hostVersion: options.hostVersion,
    meterVersion: options.meterVersion || PROJECT_VERSION,
    asarSha256: options.asarSha256 || options.patchedSha256,
    diskRendererBuildId: options.diskRendererBuildId
  });

  // 2. 若按偏好应开启自动恢复（Windows/Linux 标准版新安装默认开启，或用户已开启），走标准启用并如实回报启动结果
  if (pref.effectiveEnabled) {
    const inTestMode = isTestEnvironment();
    const effectiveRegisterAutostart = options.registerAutostart !== undefined
      ? options.registerAutostart
      : (inTestMode && typeof options.exec !== 'function' ? false : undefined);
    try {
      const res = await refreshHostGuardAfterUpgrade({
        stateDir,
        platform,
        sourceDir,
        asarPath: targetPath || undefined,
        exec: options.exec,
        nodePath: options.nodePath,
        registerAutostart: effectiveRegisterAutostart,
        spawnDaemon: options.spawnDaemon,
        verifyDaemonStartup: options.verifyDaemonStartup,
        allowNonIsolatedInTest: options.allowNonIsolatedInTest,
        skipRuntimeSync: true,
        _spawnDaemon: options._spawnDaemon
      });
      return {
        ok: Boolean(res?.ok),
        mode: 'host_guard_enabled',
        refreshed: Boolean(res?.ok),
        ...(res?.error ? { error: res.error } : {}),
        detail: res
      };
    } catch (err) {
      const errMsg = err?.message || String(err);
      appendGuardDiagnosticLog(stateDir, {
        event: 'guard_refresh_after_install_failed',
        targetKey,
        hostVersion: options.hostVersion || null,
        status: 'recovery_failed',
        reason: errMsg
      });
      return {
        ok: false,
        mode: 'host_guard_enabled',
        refreshed: false,
        error: errMsg
      };
    }
  }

  // 3. 若未开启 hostGuard，检查是否仍有针对同一 targetKey 的活跃 persistent 守护进程（例如用户手动执行 watch --persistent）
  const lock = readTargetGuardLock(stateDir, targetKey);
  if (!lock || !lock.pid || lock.pid === process.pid || !isPidAlive(lock.pid)) {
    return { ok: true, mode: 'none', refreshed: false, reason: 'no_active_target_daemon' };
  }

  const inTestWithoutHook = isTestEnvironment() && typeof options._spawnDaemon !== 'function' && options.allowRealDaemonRestartInTest !== true;
  if (inTestWithoutHook) {
    return { ok: true, mode: 'manual_watch_detected', refreshed: false, skippedInTest: true, previousPid: lock.pid };
  }

  await stopPidGracefully(lock.pid, 2000);
  releaseTargetGuardLock(stateDir, targetKey, lock.pid);

  const spawned = spawnPersistentGuardDaemon({
    stateDir,
    platform: options.platform || process.platform,
    sourceDir,
    targetPath: lock.targetPath || targetPath || undefined,
    port: options.port || undefined,
    liveOnly: lock.mode === 'live-only',
    _spawnDaemon: options._spawnDaemon
  });
  appendGuardDiagnosticLog(stateDir, {
    event: 'install_restarted_active_guard_daemon',
    targetKey,
    hostVersion: options.hostVersion || null,
    status: spawned.ok ? 'healthy' : 'recovery_failed',
    action: 'restart_daemon_with_new_runtime',
    detail: `prevPid=${lock.pid}, newPid=${spawned.pid || 'none'}`
  });
  return { ok: Boolean(spawned.ok), mode: 'manual_watch_restarted', refreshed: true, previousPid: lock.pid, daemon: spawned };
}

module.exports = {
  WINDOWS_SILENT_LAUNCHER_NAME,
  OFFICIAL_PLUGIN_NAME,
  LEGACY_OFFICIAL_PLUGIN_NAME,
  resolveSelfPluginName,
  resolveHostGuardPreference,
  checkHostInstallerRunning,
  isHostInstallerRunning,
  sendSystemNotification,
  readOfficialPluginEnabledState,
  syncGuardStateAfterInstall,
  refreshActiveTargetGuardAfterInstall,
  getGuardLogPath,
  getGuardIndexPath,
  getTargetGuardPaths,
  appendGuardDiagnosticLog,
  readTargetGuardState,
  writeTargetGuardState,
  hasAutoRestartedForVersion,
  markAutoRestartedForVersion,
  readTargetGuardLock,
  writeTargetGuardLock,
  releaseTargetGuardLock,
  ensureStableGuardRuntime,
  buildVbsStringExpr,
  ensureWindowsSilentLauncher,
  removeWindowsSilentLauncher,
  createGuardTracker,
  evaluateGuardTick,
  spawnPersistentGuardDaemon,
  getHostGuardOverview,
  enableHostGuard,
  disableHostGuard,
  stopHostGuardForUninstall,
  refreshHostGuardAfterUpgrade
};
