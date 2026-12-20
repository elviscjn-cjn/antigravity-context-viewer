'use strict';
// Preserve Electron ASAR support in the host process.

/**
 * Antigravity Win10 Auto 智能审批 Hook 生命周期管理模块 (meter-autoguard.js)
 * 职责：
 * 1. 管理 ~/.gemini/config/hooks/auto_guard_hook.js 的部署、哈希校验、备份与移除；
 * 2. 以 fail-closed 方式安全读写 ~/.gemini/config/hooks.json 中的 "antigravity-auto-guard" 条目，
 *    严格保留用户其他已有 Hook（如 post-compact-rehydrate、rtk 等）；
 * 3. 解析 Node.js 运行时并生成跨平台兼容的 PreToolUse Hook 命令；在 Antigravity 2.39.0 中钩子失败会放行工具，
 *    因此 auto_guard_hook.js 在护栏开启时遇到读取/解析/求值异常均以退出码 0 主动输出 decision: "deny"；
 * 4. 在测试模式下强制隔离路径，不触碰真实宿主环境配置。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { getStateDir } = require('./asar-engine');
const { loadModulesConfig, saveModulesConfig } = require('./modules-config');
const {
  lstatIfPresent,
  commandTargetsScript,
  createHookPaths,
  hasUnsafeChildPath,
  readHooksJsonSafe,
  archiveScriptBackup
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
const bundledScriptCache = new Map();
const deployedScriptShaCache = new Map();
let lastDefaultBundledScriptPath = null;

function setBoundedMapEntry(map, key, val, maxEntries) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

function clearAutoGuardCachesForTest() {
  bundledScriptCache.clear();
  deployedScriptShaCache.clear();
  nodeProbeCache.clear();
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
  if (process.env.AG_METER_NODE && process.env.AG_METER_NODE.trim()) {
    pushCandidate(process.env.AG_METER_NODE.trim(), false);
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
const nodeProbeCache = new Map();

function resolveNodeForHook(options = {}) {
  if (typeof options._nodeProbe === 'function') {
    return options._nodeProbe();
  }
  const platform = options.platform || process.platform;
  const cacheKey = `${platform}|${process.env.AG_METER_NODE || ''}|${process.env.PATH || ''}`;
  const cached = nodeProbeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < NODE_PROBE_CACHE_TTL_MS) {
    return { ...cached.value };
  }

  for (const cand of collectNodeCandidates(options)) {
    try {
      const out = childProcess.execFileSync(cand.command, ['-p', 'process.versions.electron ? "electron" : process.version'], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim();
      if (out && out !== 'electron') {
        const res = {
          ok: true,
          command: cand.preferBare ? 'node' : cand.command,
          version: out
        };
        setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: Date.now(), value: res }, NODE_PROBE_CACHE_MAX);
        return res;
      }
    } catch {}
  }
  return { ok: false, command: null, version: null };
}

async function resolveNodeForHookAsync(options = {}) {
  if (typeof options._nodeProbe === 'function') {
    return await options._nodeProbe();
  }
  const platform = options.platform || process.platform;
  const cacheKey = `${platform}|${process.env.AG_METER_NODE || ''}|${process.env.PATH || ''}`;
  const cached = nodeProbeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < NODE_PROBE_CACHE_TTL_MS) {
    return { ...cached.value };
  }

  for (const cand of collectNodeCandidates(options)) {
    const out = await new Promise((resolve) => {
      childProcess.execFile(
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
      setBoundedMapEntry(nodeProbeCache, cacheKey, { ts: Date.now(), value: res }, NODE_PROBE_CACHE_MAX);
      return res;
    }
  }
  return { ok: false, command: null, version: null };
}

const WIN_UNSAFE_RE = /[\s"&|<>^%()!']/;
const POSIX_SAFE_RE = /^[A-Za-z0-9_./:@+-]+$/;
const SINGLE_QUOTE_RE = /'/g;
const CMD_ESCAPE_RE = /([\^&|<>()])/g;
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
  return String(val || '').replace(CMD_ESCAPE_RE, '^$1');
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
  return `call "${nodeBin}" ${runnerArgs}`;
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
  const cfg = loadModulesConfig(getAutoGuardCfgOpts(options));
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
  Object.defineProperties(state, {
    _configCorrupted: { value: Boolean(cfg?.__configCorrupted), enumerable: false },
    _configError: { value: cfg?.__configError || null, enumerable: false }
  });
  return state;
}

function writeAutoGuardModuleState(patch, options = {}) {
  const cfgOpts = getAutoGuardCfgOpts(options);
  const cfg = loadModulesConfig(cfgOpts);
  if (cfg && cfg.__configCorrupted) {
    throw new Error(CORRUPT_MODULES_CFG_ERR);
  }
  if (!cfg.modules) cfg.modules = {};
  cfg.modules.autoguard = {
    enabled: false,
    managed: false,
    baselineCaptured: false,
    mode: 'smart',
    protectOutsideWorkspace: true,
    hadPreexistingHook: false,
    preexistingHook: null,
    hadPreexistingScript: false,
    preexistingScriptBackupPath: null,
    ...(cfg.modules.autoguard || {}),
    ...patch,
    lastUpdated: new Date().toISOString()
  };
  saveModulesConfig(cfg, cfgOpts);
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

function changeAutoGuard(options, nodeInfo, operation) {
  const { paths, hooksRead, platform } = openAutoGuardConfig(options);
  const bundled = resolveBundledAutoGuardScript(options);
  const result = data => ({ ...data, status: buildAutoGuardStatus(options, nodeInfo, bundled) });
  if (!hooksRead.valid) {
    return result({ ok: false, errorKey: hooksRead.errorKey, error: hooksRead.error });
  }
  const modState = readAutoGuardModuleState(options);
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
  return changeAutoGuard(options, await resolveNodeForHookAsync(options), executeApplyAutoGuard);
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
  return changeAutoGuard(options, await resolveNodeForHookAsync(options), executeDisableAutoGuard);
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
  // A migrated legacy install can no longer prove ownership by its command
  // and deployed script once restore starts replacing them.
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
    // Keep the original available if the metadata commit fails and the user retries.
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
  return changeAutoGuard(options, await resolveNodeForHookAsync(options), executeRestoreAutoGuard);
}

module.exports = {
  HOOK_NAME,
  SCRIPT_FILENAME,
  TOOL_MATCHER,
  TOOL_MATCHER_LIST,
  TOOL_MATCHER_RE,
  VALID_MODES,
  isWatchedAutoGuardTool,
  normalizeAutoGuardMode,
  sanitizeAutoGuardRendererOptions,
  resolveGeminiConfigDir,
  resolveBundledAutoGuardScript,
  resolveNodeForHook,
  resolveNodeForHookAsync,
  buildAutoGuardHookCommand,
  getAutoGuardStatus,
  getAutoGuardStatusAsync,
  applyAutoGuard,
  applyAutoGuardAsync,
  disableAutoGuard,
  disableAutoGuardAsync,
  restoreAutoGuard,
  restoreAutoGuardAsync,
  clearAutoGuardCachesForTest
};
