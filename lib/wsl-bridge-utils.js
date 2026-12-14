'use strict';

/**
 * Antigravity Context Viewer · WSL2 远程模式跨端环境与路径桥接工具 (Issue #224)
 *
 * 职责与安全边界：
 * 1. 纯只读检测与路径映射，绝不自动写入或唤醒停止中的 WSL 发行版，也不触碰真实凭据。
 * 2. 所有外部依赖（platform / env / procVersion / fs / mountPrefix）均可注入，支持 100% os.tmpdir() 沙箱单测。
 * 3. 兼容 WSL2 下 Windows 宿主与 Linux 子系统双侧路径互转及宿主数据/插件目录诊断。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const IGNORED_WINDOWS_USERS = new Set([
  'all users',
  'default',
  'default user',
  'defaultapppool',
  'public',
  'wdagutilityaccount',
  'desktop.ini'
]);

/**
 * 读取 /proc/version 内容（仅 Linux 下且允许测试注入）
 */
function readProcVersionSafe(options = {}) {
  if (typeof options.procVersion === 'string') return options.procVersion;
  const platform = options.platform || process.platform;
  if (platform !== 'linux') return '';
  const fsImpl = options.fs || fs;
  try {
    return String(fsImpl.readFileSync('/proc/version', 'utf8') || '');
  } catch {
    return '';
  }
}

/**
 * 探测当前运行环境是否为 WSL1 / WSL2 及跨端宿主形态
 */
function detectWslRuntime(options = {}) {
  const platform = String(options.platform || process.platform || '').trim() || 'linux';
  const env = options.env || process.env || {};
  const distroName = String(env.WSL_DISTRO_NAME || '').trim() || null;
  const hasInterop = Boolean(String(env.WSL_INTEROP || '').trim());
  const procVersion = platform === 'linux' ? readProcVersionSafe(options) : '';
  const hasMicrosoftKernel = /microsoft|wsl/i.test(procVersion);

  const isWsl = platform === 'linux' && Boolean(distroName || hasInterop || hasMicrosoftKernel);
  let wslVersion = null;
  if (isWsl) {
    if (hasInterop || /wsl2|microsoft-standard/i.test(procVersion)) {
      wslVersion = 2;
    } else if (/microsoft/i.test(procVersion)) {
      wslVersion = 1;
    } else {
      wslVersion = 2;
    }
  }

  let hostKind = 'linux';
  if (platform === 'win32') hostKind = 'windows';
  else if (platform === 'darwin') hostKind = 'macos';
  else if (isWsl) hostKind = wslVersion === 1 ? 'wsl1' : 'wsl2';

  return {
    platform,
    isWsl,
    wslVersion,
    distroName,
    hasInterop,
    hostKind
  };
}

/**
 * 解析 /etc/wsl.conf 中 [automount] 段落的 root = ... 配置（忽略注释行与其他段落）
 */
function parseWslConfAutomountRoot(wslConfContent) {
  if (typeof wslConfContent !== 'string' || !wslConfContent.trim()) return null;
  let inAutomount = false;
  const lines = wslConfContent.split(/\r?\n/);
  for (const rawLine of lines) {
    const noComment = rawLine.replace(/[#;].*$/, '').trim();
    if (!noComment) continue;
    const secMatch = noComment.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      inAutomount = secMatch[1].trim().toLowerCase() === 'automount';
      continue;
    }
    if (!inAutomount) continue;
    const kvMatch = noComment.match(/^root\s*=\s*(.+)$/i);
    if (kvMatch) {
      const val = kvMatch[1].trim().replace(/^["']|["']$/g, '').trim();
      if (val) return val;
    }
  }
  return null;
}

/**
 * 规范化 WSL 挂载前缀（默认 /mnt，支持自定义如 /）
 */
function normalizeMountPrefix(mountPrefix) {
  const raw = String(mountPrefix == null ? '/mnt' : mountPrefix).trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
}

/**
 * 将 Windows 路径（盘符路径或 \\wsl.localhost\<distro>\...）无损转换为 WSL POSIX 路径
 */
function windowsPathToWslPath(winPath, options = {}) {
  let raw = String(winPath || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!raw) return null;
  // 剥离 Windows 长路径扩展前缀 \\?\UNC\... 与 \\?\C:\...
  if (/^\\\\\?\\UNC\\/i.test(raw)) {
    raw = '\\\\' + raw.slice(8);
  } else if (/^\\\\\?\\[A-Za-z]:/i.test(raw)) {
    raw = raw.slice(4);
  }
  const mountPrefix = normalizeMountPrefix(options.mountPrefix);

  // 1. 识别 \\wsl.localhost\<distro>\... 或 \\wsl$\<distro>\...
  const uncMatch = raw.match(/^(?:\\\\|\/\/)wsl(?:\.localhost|\$)\\?\/?([^\\/]+)(?:[\\/](.*))?$/i);
  if (uncMatch) {
    const rest = String(uncMatch[2] || '').replace(/\\/g, '/').replace(/^\/+/, '');
    return rest ? `/${rest}` : '/';
  }

  // 2. 识别 Windows 盘符路径 C:\Users\... 或 C:/Users/...
  const driveMatch = raw.match(/^([A-Za-z]):(?:[\\/](.*))?$/);
  if (driveMatch) {
    const drive = driveMatch[1].toLowerCase();
    const rest = String(driveMatch[2] || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    const driveRoot = mountPrefix ? `${mountPrefix}/${drive}` : `/${drive}`;
    return rest ? `${driveRoot}/${rest}` : driveRoot;
  }

  // 3. 已经是 POSIX 绝对路径时直接规范化
  if (raw.startsWith('/')) {
    return raw.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
  }
  return null;
}

/**
 * 将 WSL POSIX 路径无损转换为 Windows 路径：
 * - 位于 /mnt/<drive>/... 下时直接还原为原生盘符路径（如 C:\Users\...）
 * - 位于 Linux 根文件系统下时转换为 \\wsl.localhost\<distro>\...
 */
function wslPathToWindowsUncPath(linuxPath, distroName, options = {}) {
  const raw = String(linuxPath || '').trim();
  if (!raw || !raw.startsWith('/')) return null;
  const cleaned = raw.replace(/\/+/g, '/');
  const mountPrefix = normalizeMountPrefix(options.mountPrefix);

  // 检测挂载的 Windows 盘符路径
  const driveRe = mountPrefix
    ? new RegExp(`^${mountPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([a-zA-Z])(?:/(.*))?$`)
    : /^\/([a-zA-Z])(?:\/(.*))?$/;
  const driveHit = cleaned.match(driveRe);
  if (driveHit) {
    const drive = driveHit[1].toUpperCase();
    const rest = String(driveHit[2] || '').replace(/\//g, '\\').replace(/^\\+/, '');
    return rest ? `${drive}:\\${rest}` : `${drive}:\\`;
  }

  const distro = String(distroName || options.distroName || '').trim();
  if (!distro) return null;
  const uncPrefix = options.legacyWslDollar === true ? '\\\\wsl$' : '\\\\wsl.localhost';
  const rest = cleaned.replace(/^\/+/, '').replace(/\//g, '\\');
  return rest ? `${uncPrefix}\\${distro}\\${rest}` : `${uncPrefix}\\${distro}`;
}

/**
 * 在 WSL2 环境下只读探测 Windows 宿主用户目录及 Antigravity 数据/插件桥接路径
 */
function probeWindowsHostPathsFromWsl(options = {}) {
  const runtime = detectWslRuntime(options);
  const env = options.env || process.env || {};
  const fsImpl = options.fs || fs;
  const homeDir = options.homeDir || os.homedir();
  let rawMountPrefix = options.mountPrefix;
  if (rawMountPrefix == null) {
    let wslConfRaw = typeof options.wslConfContent === 'string' ? options.wslConfContent : null;
    if (wslConfRaw === null && runtime.platform === 'linux') {
      try { wslConfRaw = String(fsImpl.readFileSync('/etc/wsl.conf', 'utf8') || ''); } catch { wslConfRaw = ''; }
    }
    const parsedRoot = parseWslConfAutomountRoot(wslConfRaw);
    rawMountPrefix = parsedRoot != null ? parsedRoot : '/mnt';
  }
  const mountPrefix = normalizeMountPrefix(rawMountPrefix);
  const rawSysDrive = String(options.systemDrive || env.AG_METER_WIN_SYSTEM_DRIVE || env.SystemDrive || 'C').trim();
  const sysDriveMatch = rawSysDrive.match(/^([A-Za-z])/);
  const sysDriveLetter = sysDriveMatch ? sysDriveMatch[1].toLowerCase() : 'c';
  const cUsersRoot = options.winUsersRoot
    ? String(options.winUsersRoot).replace(/\\/g, '/').replace(/\/+$/, '')
    : `${mountPrefix || ''}/${sysDriveLetter}/Users`;

  const wslGeminiDir = path.posix.join(String(homeDir).replace(/\\/g, '/'), '.gemini');
  const wslPluginDir = path.posix.join(wslGeminiDir, 'config', 'plugins', 'context-viewer');

  const safeExists = (p) => {
    if (!p) return false;
    try { return Boolean(fsImpl.existsSync(p)); } catch { return false; }
  };
  const safeIsDir = (p) => {
    if (!p) return false;
    try { return Boolean(fsImpl.statSync(p).isDirectory()); } catch { return false; }
  };

  const toWslCandidate = (rawVal) => {
    const s = String(rawVal || '').trim();
    if (!s) return null;
    return windowsPathToWslPath(s, { mountPrefix: rawMountPrefix }) || s.replace(/\\/g, '/');
  };

  let winUserProfileWsl = null;
  let discoverySource = 'none';
  const inspectedUsers = [];

  // 1. 显式环境变量优先（支持 Windows 路径或 POSIX 路径）
  const envUserProfile = toWslCandidate(env.AG_METER_WIN_USERPROFILE || env.WIN_USERPROFILE || env.USERPROFILE);
  if (envUserProfile && safeIsDir(envUserProfile)) {
    winUserProfileWsl = envUserProfile;
    discoverySource = 'env_userprofile';
  }

  // 2. 扫描 /mnt/c/Users/* 评分匹配包含 Antigravity / ContextMeter 数据的宿主用户
  if (!winUserProfileWsl && safeIsDir(cUsersRoot)) {
    let entries = [];
    try {
      entries = fsImpl.readdirSync(cUsersRoot);
    } catch {
      entries = [];
    }
    let best = null;
    for (const rawName of entries) {
      const name = String(rawName || '').trim();
      if (!name || IGNORED_WINDOWS_USERS.has(name.toLowerCase())) continue;
      const candidate = `${cUsersRoot}/${name}`;
      if (!safeIsDir(candidate)) continue;

      const hasStateDir = safeIsDir(`${candidate}/AppData/Local/AntigravityContextMeter`);
      const hasHostAppData = safeIsDir(`${candidate}/AppData/Roaming/Antigravity`);
      const hasHostInstall = safeIsDir(`${candidate}/AppData/Local/Programs/antigravity`)
        || safeIsDir(`${candidate}/AppData/Local/Programs/Antigravity`);
      const hasGeminiPlugin = safeIsDir(`${candidate}/.gemini/config/plugins/context-viewer`)
        || safeIsDir(`${candidate}/.gemini/config/plugins/context-meter`);

      let score = 0;
      if (hasStateDir) score += 8;
      if (hasHostAppData) score += 6;
      if (hasGeminiPlugin) score += 4;
      if (hasHostInstall) score += 3;

      inspectedUsers.push({
        user: name,
        score,
        hasStateDir,
        hasHostAppData,
        hasGeminiPlugin,
        hasHostInstall
      });

      if (score > 0 && (!best || score > best.score || (score === best.score && name.localeCompare(best.name) < 0))) {
        best = { name, candidate, score };
      }
    }
    if (best) {
      winUserProfileWsl = best.candidate;
      discoverySource = 'mnt_users_scored';
    }
  }

  const explicitLocalAppData = toWslCandidate(env.AG_METER_WIN_LOCALAPPDATA);
  const explicitAppData = toWslCandidate(env.AG_METER_WIN_APPDATA);

  const winLocalAppDataWsl = explicitLocalAppData
    || (winUserProfileWsl ? `${winUserProfileWsl}/AppData/Local` : null);
  const winAppDataWsl = explicitAppData
    || (winUserProfileWsl ? `${winUserProfileWsl}/AppData/Roaming` : null);

  const winStateDir = winLocalAppDataWsl ? `${winLocalAppDataWsl}/AntigravityContextMeter` : null;
  const winHostAppDataDir = winAppDataWsl ? `${winAppDataWsl}/Antigravity` : null;
  const winPluginDir = winUserProfileWsl ? `${winUserProfileWsl}/.gemini/config/plugins/context-viewer` : null;
  const winLegacyPluginDir = winUserProfileWsl ? `${winUserProfileWsl}/.gemini/config/plugins/context-meter` : null;

  const hasWinStateDir = safeExists(winStateDir);
  const hasWinHostAppData = safeExists(winHostAppDataDir);
  const hasWinPlugin = safeExists(winPluginDir) || safeExists(winLegacyPluginDir);
  const hasWslPlugin = safeExists(wslPluginDir);

  const syncRecommendations = [];
  if (runtime.isWsl) {
    if (winStateDir) {
      syncRecommendations.push(`Set AG_METER_STATE_DIR="${winStateDir}" inside WSL2 to share Windows host state and history.`);
    }
    if (!hasWslPlugin && hasWinPlugin) {
      syncRecommendations.push(`Windows plugin exists at "${winPluginDir || winLegacyPluginDir}", but WSL plugin directory "${wslPluginDir}" is not installed yet.`);
    }
    if (!winUserProfileWsl) {
      syncRecommendations.push('Set AG_METER_WIN_USERPROFILE="/mnt/c/Users/<YourWindowsUser>" if Windows drives are mounted outside /mnt/c.');
    }
  }

  return {
    runtime,
    mountPrefix: mountPrefix || '/',
    discoverySource,
    winUserProfileWsl,
    winUserProfileWin: winUserProfileWsl ? wslPathToWindowsUncPath(winUserProfileWsl, runtime.distroName, { mountPrefix: rawMountPrefix }) : null,
    winStateDir,
    winHostAppDataDir,
    winPluginDir,
    wslGeminiDir,
    wslPluginDir,
    wslPluginDirWinUnc: runtime.distroName ? wslPathToWindowsUncPath(wslPluginDir, runtime.distroName, { mountPrefix: rawMountPrefix }) : null,
    exists: {
      winStateDir: hasWinStateDir,
      winHostAppData: hasWinHostAppData,
      winPlugin: hasWinPlugin,
      wslPlugin: hasWslPlugin
    },
    inspectedUsers,
    syncRecommendations
  };
}

/**
 * 构建零隐私的 WSL2 跨端同步健康摘要（严禁暴露 Windows 用户名或完整本地路径，适合 MCP / 远程诊断）
 */
function buildWslSyncDiagnosticSummary(probeResult, options = {}) {
  const probe = probeResult && typeof probeResult === 'object' ? probeResult : probeWindowsHostPathsFromWsl(options);
  const env = options.env || process.env || {};
  const configuredStateRaw = String(env.AG_METER_STATE_DIR || '').trim();
  const normCmp = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const stateDirBridged = Boolean(
    configuredStateRaw && probe.winStateDir && normCmp(configuredStateRaw) === normCmp(probe.winStateDir)
  );
  const hasWinStateDir = Boolean(probe.exists?.winStateDir);
  const hasWinHostAppData = Boolean(probe.exists?.winHostAppData);
  const hasWinPlugin = Boolean(probe.exists?.winPlugin);
  const hasWslPlugin = Boolean(probe.exists?.wslPlugin);
  const ready = Boolean(probe.runtime?.isWsl && hasWinStateDir && stateDirBridged && hasWslPlugin);

  return {
    isWsl: Boolean(probe.runtime?.isWsl),
    wslVersion: probe.runtime?.wslVersion ?? null,
    distroName: probe.runtime?.distroName || null,
    mountPrefix: probe.mountPrefix || '/mnt',
    discoverySource: probe.discoverySource || 'none',
    stateDirBridged,
    hasWinStateDir,
    hasWinHostAppData,
    hasWinPlugin,
    hasWslPlugin,
    ready
  };
}

/**
 * 一站式纯只读 WSL2 共享 stateDir 推荐解析器（绝不创建目录、绝不改写宿主机状态）
 */
function resolveWslSharedStateDir(options = {}) {
  const runtime = detectWslRuntime(options);
  const env = options.env || process.env || {};
  const homeDir = options.homeDir || os.homedir();
  const explicitStateDir = String(env.AG_METER_STATE_DIR || '').trim();

  if (!runtime.isWsl) {
    const base = runtime.platform === 'win32'
      ? (env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local'))
      : (runtime.platform === 'darwin'
          ? path.posix.join(String(homeDir).replace(/\\/g, '/'), 'Library', 'Application Support')
          : (env.XDG_STATE_HOME || path.posix.join(String(homeDir).replace(/\\/g, '/'), '.local', 'state')));
    const defaultDir = runtime.platform === 'win32'
      ? path.win32.join(base, 'AntigravityContextMeter')
      : path.posix.join(base, 'AntigravityContextMeter');
    return {
      stateDir: explicitStateDir || defaultDir,
      source: explicitStateDir ? 'env_explicit' : 'platform_default',
      bridgedToWindows: runtime.platform === 'win32',
      needsExportHint: false,
      runtime,
      probe: null
    };
  }

  const probe = probeWindowsHostPathsFromWsl(options);
  if (explicitStateDir) {
    const normCmp = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const bridged = Boolean(probe.winStateDir && normCmp(explicitStateDir) === normCmp(probe.winStateDir));
    return {
      stateDir: explicitStateDir,
      source: 'env_explicit',
      bridgedToWindows: bridged,
      needsExportHint: false,
      runtime,
      probe
    };
  }

  if (probe.winStateDir && probe.exists?.winStateDir) {
    return {
      stateDir: probe.winStateDir,
      source: 'wsl_windows_host_auto',
      bridgedToWindows: true,
      needsExportHint: true,
      runtime,
      probe
    };
  }

  const fallbackLinuxBase = String(env.XDG_STATE_HOME || '').trim()
    || path.posix.join(String(homeDir).replace(/\\/g, '/'), '.local', 'state');
  return {
    stateDir: path.posix.join(fallbackLinuxBase.replace(/\\/g, '/'), 'AntigravityContextMeter'),
    source: 'wsl_linux_fallback',
    bridgedToWindows: false,
    needsExportHint: Boolean(probe.winStateDir),
    runtime,
    probe
  };
}

/**
 * 解析 Windows <-> WSL2 官方 WSLENV 透传变量（如 AG_METER_STATE_DIR/p:AG_METER_WIN_USERPROFILE/p）
 * 返回当前已配置的透传项与推荐合并值，帮助用户一键配置跨端状态目录同步。
 */
function inspectWslEnvForwarding(wslEnvRaw = '') {
  const raw = String(wslEnvRaw || '').trim();
  const entries = [];
  const byName = new Map();
  if (raw) {
    for (const seg of raw.split(':')) {
      const clean = seg.trim();
      if (!clean) continue;
      const slashIdx = clean.indexOf('/');
      const name = (slashIdx >= 0 ? clean.slice(0, slashIdx) : clean).trim();
      const flags = slashIdx >= 0 ? clean.slice(slashIdx + 1).trim().toLowerCase() : '';
      if (!name) continue;
      const item = {
        name,
        flags,
        isPathTranslated: flags.includes('p') || flags.includes('l')
      };
      entries.push(item);
      byName.set(name.toUpperCase(), item);
    }
  }
  const stateDirEntry = byName.get('AG_METER_STATE_DIR') || null;
  const userProfileEntry = byName.get('AG_METER_WIN_USERPROFILE') || null;
  const hasStateDirPathForward = Boolean(stateDirEntry && stateDirEntry.isPathTranslated);
  const hasUserProfilePathForward = Boolean(userProfileEntry && userProfileEntry.isPathTranslated);

  const mergedParts = entries.map((e) => (e.flags ? `${e.name}/${e.flags}` : e.name));
  if (!stateDirEntry) mergedParts.push('AG_METER_STATE_DIR/p');
  else if (!stateDirEntry.isPathTranslated) {
    const idx = entries.indexOf(stateDirEntry);
    mergedParts[idx] = `${stateDirEntry.name}/${stateDirEntry.flags}p`;
  }
  if (!userProfileEntry) mergedParts.push('AG_METER_WIN_USERPROFILE/p');
  else if (!userProfileEntry.isPathTranslated) {
    const idx = entries.indexOf(userProfileEntry);
    mergedParts[idx] = `${userProfileEntry.name}/${userProfileEntry.flags}p`;
  }

  return {
    entries,
    hasStateDirPathForward,
    hasUserProfilePathForward,
    recommendedWslEnvValue: mergedParts.join(':')
  };
}

/**
 * 基于只读 WSL2 探测结果与 WSLENV 分析生成结构化跨端同步计划（零写盘副作用）
 */
function buildWslPluginSyncPlan(probeResult, options = {}) {
  const probe = probeResult && typeof probeResult === 'object' ? probeResult : probeWindowsHostPathsFromWsl(options);
  const env = options.env || process.env || {};
  const diag = buildWslSyncDiagnosticSummary(probe, options);
  const wslEnvInfo = inspectWslEnvForwarding(env.WSLENV || '');

  if (!diag.isWsl) {
    return {
      action: 'not_wsl',
      ready: true,
      steps: [],
      envSnippet: null,
      wslEnvRecommended: null,
      diagnostics: diag
    };
  }

  const steps = [];
  let action = 'synced';
  if (!probe.winUserProfileWsl) {
    action = 'configure_win_profile';
    steps.push('Export AG_METER_WIN_USERPROFILE="/mnt/c/Users/<YourWindowsUser>" so WSL2 can locate the Windows host profile.');
  } else if (!diag.stateDirBridged && probe.winStateDir) {
    action = 'bridge_state_dir';
    steps.push(`Export AG_METER_STATE_DIR="${probe.winStateDir}" inside WSL2 (or forward via WSLENV).`);
  }
  if (!diag.hasWslPlugin) {
    if (action === 'synced') action = 'install_in_wsl';
    steps.push('Install native-plugin inside WSL2 (~/.gemini/config/plugins/context-viewer) so the remote workspace loads the sidecar.');
  }

  const envSnippet = probe.winStateDir
    ? `export AG_METER_STATE_DIR="${probe.winStateDir}"`
    : 'export AG_METER_WIN_USERPROFILE="/mnt/c/Users/<YourWindowsUser>"';

  return {
    action,
    ready: diag.ready,
    steps,
    envSnippet,
    wslEnvRecommended: wslEnvInfo.recommendedWslEnvValue,
    diagnostics: diag
  };
}

module.exports = {
  detectWslRuntime,
  parseWslConfAutomountRoot,
  windowsPathToWslPath,
  wslPathToWindowsUncPath,
  probeWindowsHostPathsFromWsl,
  buildWslSyncDiagnosticSummary,
  resolveWslSharedStateDir,
  inspectWslEnvForwarding,
  buildWslPluginSyncPlan
};
