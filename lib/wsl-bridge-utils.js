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

const PATH_CACHE_MAX_ENTRIES = 512;
const PATH_CACHE_MAX_KEY_LEN = 4096;
const PROBE_CACHE_MAX_ENTRIES = 64;
const PROBE_CACHE_TTL_MS = 5000;

function createBoundedLruCache(maxSize = PATH_CACHE_MAX_ENTRIES) {
  const limit = Math.max(8, Number(maxSize) || PATH_CACHE_MAX_ENTRIES);
  const store = new Map();
  let hits = 0;
  let misses = 0;
  let evictions = 0;

  return {
    get(key) {
      if (!store.has(key)) {
        misses += 1;
        return undefined;
      }
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      hits += 1;
      return val;
    },
    set(key, val) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
          evictions += 1;
        }
      }
      store.set(key, val);
    },
    clear() {
      store.clear();
      hits = 0;
      misses = 0;
      evictions = 0;
    },
    stats() {
      return {
        size: store.size,
        maxSize: limit,
        hits,
        misses,
        evictions
      };
    }
  };
}

const winToWslCache = createBoundedLruCache(PATH_CACHE_MAX_ENTRIES);
const wslToWinCache = createBoundedLruCache(PATH_CACHE_MAX_ENTRIES);
const mountDriveRegexCache = createBoundedLruCache(64);
const wslConfFileCache = createBoundedLruCache(16);
const hostProbeCache = createBoundedLruCache(PROBE_CACHE_MAX_ENTRIES);

function getMountDriveRegex(mountPrefix) {
  const cached = mountDriveRegexCache.get(mountPrefix);
  if (cached) return cached;
  const re = mountPrefix
    ? new RegExp(`^${mountPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([a-zA-Z])(?:/(.*))?$`)
    : /^\/([a-zA-Z])(?:\/(.*))?$/;
  mountDriveRegexCache.set(mountPrefix, re);
  return re;
}

function readWslConfAutomountRootCached(fsImpl, confPath = '/etc/wsl.conf') {
  try {
    const st = fsImpl.statSync(confPath);
    if (!st || !st.isFile()) return null;
    if (fsImpl === fs) {
      const cached = wslConfFileCache.get(confPath);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
        return cached.root;
      }
    }
    const raw = String(fsImpl.readFileSync(confPath, 'utf8') || '');
    const root = parseWslConfAutomountRoot(raw);
    if (fsImpl === fs) {
      wslConfFileCache.set(confPath, { mtimeMs: st.mtimeMs, size: st.size, root });
    }
    return root;
  } catch {
    return null;
  }
}

function cloneProbeResult(res) {
  if (!res || typeof res !== 'object') return res;
  return {
    ...res,
    runtime: res.runtime ? { ...res.runtime } : res.runtime,
    exists: res.exists ? { ...res.exists } : res.exists,
    inspectedUsers: Array.isArray(res.inspectedUsers) ? res.inspectedUsers.map((u) => ({ ...u })) : [],
    syncRecommendations: Array.isArray(res.syncRecommendations) ? [...res.syncRecommendations] : []
  };
}

function clearWslPathCaches() {
  winToWslCache.clear();
  wslToWinCache.clear();
  mountDriveRegexCache.clear();
  wslConfFileCache.clear();
  hostProbeCache.clear();
}

function getWslCacheStats() {
  return {
    winToWsl: winToWslCache.stats(),
    wslToWin: wslToWinCache.stats(),
    wslConf: wslConfFileCache.stats(),
    hostProbe: hostProbeCache.stats()
  };
}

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
  const inputRaw = String(winPath || '').trim();
  if (!inputRaw) return null;
  const mountPrefix = normalizeMountPrefix(options.mountPrefix);
  const useCache = options.noCache !== true && inputRaw.length <= PATH_CACHE_MAX_KEY_LEN;
  const cacheKey = useCache ? `${mountPrefix}\0${inputRaw}` : '';
  if (useCache) {
    const cached = winToWslCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  let raw = inputRaw.replace(/^["']+|["']+$/g, '').trim();
  let result = null;
  if (raw) {
    // 剥离 Windows 长路径扩展前缀 \\?\UNC\...、//?/UNC/... 与 \\?\C:\...、//?/C:/...
    if (/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]/i.test(raw)) {
      raw = '\\\\' + raw.replace(/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]+/i, '');
    } else if (/^(?:\\\\|\/\/)\?[\\/][A-Za-z]:/i.test(raw)) {
      raw = raw.replace(/^(?:\\\\|\/\/)\?[\\/]+/i, '');
    }

    // 1. 识别 \\wsl.localhost\<distro>\... 或 \\wsl$\<distro>\...（兼容大小写、混合斜杠与连续斜杠）
    const uncMatch = raw.match(/^(?:\\{2,}|\/{2,})wsl(?:\.localhost|\$)(?:[\\/]+([^\\/]+)(?:[\\/](.*))?)?$/i);
    if (uncMatch) {
      const distro = String(uncMatch[1] || '').trim();
      if (distro) {
        const rest = String(uncMatch[2] || '')
          .replace(/\\/g, '/')
          .replace(/\/+/g, '/')
          .replace(/^\/+|\/+$/g, '');
        result = rest ? `/${rest}` : '/';
      }
    } else {
      // 2. 识别 Windows 盘符路径 C:\Users\... 或 C:/Users/...
      const driveMatch = raw.match(/^([A-Za-z]):(?:[\\/](.*))?$/);
      if (driveMatch) {
        const drive = driveMatch[1].toLowerCase();
        const rest = String(driveMatch[2] || '')
          .replace(/\\/g, '/')
          .replace(/\/+/g, '/')
          .replace(/^\/+|\/+$/g, '');
        const driveRoot = mountPrefix ? `${mountPrefix}/${drive}` : `/${drive}`;
        result = rest ? `${driveRoot}/${rest}` : driveRoot;
      } else if (raw.startsWith('/')) {
        // 3. 已经是 POSIX 绝对路径时直接规范化
        result = raw.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
      }
    }
  }

  if (useCache) {
    winToWslCache.set(cacheKey, result);
  }
  return result;
}

/**
 * 将 WSL POSIX 路径无损转换为 Windows 路径：
 * - 位于 /mnt/<drive>/... 下时直接还原为原生盘符路径（如 C:\Users\...）
 * - 位于 Linux 根文件系统下时转换为 \\wsl.localhost\<distro>\...
 */
function wslPathToWindowsUncPath(linuxPath, distroName, options = {}) {
  const raw = String(linuxPath || '').trim();
  if (!raw || !raw.startsWith('/')) return null;
  const mountPrefix = normalizeMountPrefix(options.mountPrefix);
  const distro = String(distroName || options.distroName || '').trim().replace(/^[\\/]+|[\\/]+$/g, '');
  const legacyWslDollar = options.legacyWslDollar === true;
  const useCache = options.noCache !== true && raw.length <= PATH_CACHE_MAX_KEY_LEN;
  const cacheKey = useCache ? `${mountPrefix}\0${distro}\0${legacyWslDollar ? '1' : '0'}\0${raw}` : '';
  if (useCache) {
    const cached = wslToWinCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  const cleaned = raw.replace(/\/+/g, '/');
  const driveRe = getMountDriveRegex(mountPrefix);
  const driveHit = cleaned.match(driveRe);
  let result = null;
  if (driveHit) {
    const drive = driveHit[1].toUpperCase();
    const rest = String(driveHit[2] || '').replace(/\//g, '\\').replace(/^\\+|\\+$/g, '');
    result = rest ? `${drive}:\\${rest}` : `${drive}:\\`;
  } else if (distro && !/[\\/]/.test(distro)) {
    const uncPrefix = legacyWslDollar ? '\\\\wsl$' : '\\\\wsl.localhost';
    const rest = cleaned.replace(/^\/+|\/+$/g, '').replace(/\//g, '\\');
    result = rest ? `${uncPrefix}\\${distro}\\${rest}` : `${uncPrefix}\\${distro}`;
  }

  if (useCache) {
    wslToWinCache.set(cacheKey, result);
  }
  return result;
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
    if (typeof options.wslConfContent === 'string') {
      const parsedRoot = parseWslConfAutomountRoot(options.wslConfContent);
      rawMountPrefix = parsedRoot != null ? parsedRoot : '/mnt';
    } else if (runtime.platform === 'linux') {
      const parsedRoot = readWslConfAutomountRootCached(fsImpl, '/etc/wsl.conf');
      rawMountPrefix = parsedRoot != null ? parsedRoot : '/mnt';
    } else {
      rawMountPrefix = '/mnt';
    }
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

  const safeStatMtime = (p) => {
    if (!p) return -1;
    try {
      const st = fsImpl.statSync(p);
      return Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0;
    } catch {
      return -1;
    }
  };
  const useProbeCache = options.noCache !== true && !options.fs;
  const probeCacheKey = useProbeCache
    ? [
      runtime.platform,
      runtime.hostKind,
      runtime.distroName || '',
      mountPrefix,
      String(homeDir || ''),
      cUsersRoot,
      String(env.AG_METER_WIN_USERPROFILE || env.WIN_USERPROFILE || env.USERPROFILE || ''),
      String(env.AG_METER_WIN_LOCALAPPDATA || ''),
      String(env.AG_METER_WIN_APPDATA || '')
    ].join('\0')
    : '';
  const nowMs = Date.now();
  const usersRootMtime = useProbeCache ? safeStatMtime(cUsersRoot) : -1;
  const mountRootMtime = (useProbeCache && !options.winUsersRoot && mountPrefix)
    ? safeStatMtime(mountPrefix)
    : -1;
  const wslPluginMtime = useProbeCache ? safeStatMtime(wslPluginDir) : -1;
  if (useProbeCache) {
    const cachedProbe = hostProbeCache.get(probeCacheKey);
    if (
      cachedProbe &&
      (nowMs - cachedProbe.at) < PROBE_CACHE_TTL_MS &&
      cachedProbe.usersRootMtime === usersRootMtime &&
      cachedProbe.mountRootMtime === mountRootMtime &&
      cachedProbe.wslPluginMtime === wslPluginMtime
    ) {
      const winStateOk = !cachedProbe.value.winStateDir
        || safeStatMtime(cachedProbe.value.winStateDir) === cachedProbe.winStateMtime;
      if (winStateOk) {
        return cloneProbeResult(cachedProbe.value);
      }
    }
  }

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

  // 2. 扫描 /mnt/<drive>/Users/* 评分匹配包含 Antigravity / ContextMeter 数据的宿主用户（优先系统盘，未命中时自动回退其他挂载盘）
  const scanUsersRoot = (usersRootDir) => {
    if (!usersRootDir || !safeIsDir(usersRootDir)) return null;
    let entries = [];
    try {
      entries = fsImpl.readdirSync(usersRootDir);
    } catch {
      entries = [];
    }
    let best = null;
    for (const rawName of entries) {
      const name = String(rawName || '').trim();
      if (!name || IGNORED_WINDOWS_USERS.has(name.toLowerCase())) continue;
      const candidate = `${usersRootDir}/${name}`;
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
    return best;
  };

  if (!winUserProfileWsl) {
    const primaryBest = scanUsersRoot(cUsersRoot);
    if (primaryBest) {
      winUserProfileWsl = primaryBest.candidate;
      discoverySource = 'mnt_users_scored';
    } else if (!options.winUsersRoot) {
      let altDrives = [];
      if (mountPrefix && safeIsDir(mountPrefix)) {
        try {
          altDrives = fsImpl.readdirSync(mountPrefix)
            .map((d) => String(d || '').trim())
            .filter((d) => /^[a-zA-Z]$/.test(d) && d.toLowerCase() !== sysDriveLetter)
            .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
        } catch {
          altDrives = [];
        }
      } else if (!mountPrefix) {
        altDrives = ['c', 'd', 'e', 'f', 'g', 'h'].filter((d) => d !== sysDriveLetter);
      }
      let bestAlt = null;
      for (const drv of altDrives) {
        const altUsersRoot = mountPrefix ? `${mountPrefix}/${drv}/Users` : `/${drv}/Users`;
        const hit = scanUsersRoot(altUsersRoot);
        if (hit && (!bestAlt || hit.score > bestAlt.score || (hit.score === bestAlt.score && hit.name.localeCompare(bestAlt.name) < 0))) {
          bestAlt = hit;
        }
      }
      if (bestAlt) {
        winUserProfileWsl = bestAlt.candidate;
        discoverySource = 'mnt_users_scored';
      }
    }
  }

  const explicitLocalAppData = toWslCandidate(env.AG_METER_WIN_LOCALAPPDATA);
  const explicitAppData = toWslCandidate(env.AG_METER_WIN_APPDATA);
  if (discoverySource === 'none' && explicitLocalAppData && safeIsDir(explicitLocalAppData)) {
    discoverySource = 'env_localappdata';
  }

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

  const probeResult = {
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

  if (useProbeCache) {
    hostProbeCache.set(probeCacheKey, {
      at: nowMs,
      usersRootMtime,
      mountRootMtime,
      wslPluginMtime,
      winStateMtime: winStateDir ? safeStatMtime(winStateDir) : -1,
      value: cloneProbeResult(probeResult)
    });
  }

  return probeResult;
}

/**
 * 构建零隐私的 WSL2 跨端同步健康摘要（不暴露 Windows 用户名或完整本地路径，适合 MCP / 远程诊断）
 */
function buildWslSyncDiagnosticSummary(probeResult, options = {}) {
  const probe = probeResult && typeof probeResult === 'object' ? probeResult : probeWindowsHostPathsFromWsl(options);
  const env = options.env || process.env || {};
  const configuredStateRaw = String(env.AG_METER_STATE_DIR || '').trim();
  const configuredXdgStateRaw = String(env.XDG_STATE_HOME || '').trim();
  const normCmp = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const configuredStateWsl = configuredStateRaw
    ? (windowsPathToWslPath(configuredStateRaw, { mountPrefix: probe.mountPrefix }) || configuredStateRaw)
    : '';
  const explicitStateDirBridged = Boolean(
    configuredStateRaw
    && probe.winStateDir
    && (
      normCmp(configuredStateRaw) === normCmp(probe.winStateDir)
      || normCmp(configuredStateWsl) === normCmp(probe.winStateDir)
    )
  );
  const autoStateDirBridged = Boolean(
    !configuredStateRaw
    && !configuredXdgStateRaw
    && probe.runtime?.isWsl
    && probe.winStateDir
    && (
      probe.exists?.winStateDir
      || probe.discoverySource === 'env_userprofile'
      || probe.discoverySource === 'env_localappdata'
    )
  );
  const stateDirBridged = explicitStateDirBridged || autoStateDirBridged;
  const stateDirBridgeSource = explicitStateDirBridged
    ? 'env_explicit'
    : (autoStateDirBridged ? 'wsl_windows_host_auto' : 'none');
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
    stateDirBridgeSource,
    hasWinStateDir,
    hasWinHostAppData,
    hasWinPlugin,
    hasWslPlugin,
    ready
  };
}

/**
 * 一站式纯只读 WSL2 共享 stateDir 推荐解析器（不创建目录、不改写宿主机状态）
 */
function resolveWslSharedStateDir(options = {}) {
  const runtime = detectWslRuntime(options);
  const env = options.env || process.env || {};
  const homeDir = options.homeDir || os.homedir();
  const explicitStateDir = String(env.AG_METER_STATE_DIR || '').trim();
  const explicitXdgStateHome = String(env.XDG_STATE_HOME || '').trim();

  if (!runtime.isWsl) {
    const base = runtime.platform === 'win32'
      ? (env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local'))
      : (runtime.platform === 'darwin'
          ? path.posix.join(String(homeDir).replace(/\\/g, '/'), 'Library', 'Application Support')
          : (explicitXdgStateHome || path.posix.join(String(homeDir).replace(/\\/g, '/'), '.local', 'state')));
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
    const explicitStateWsl = windowsPathToWslPath(explicitStateDir, { mountPrefix: probe.mountPrefix }) || explicitStateDir;
    const bridged = Boolean(
      probe.winStateDir
      && (
        normCmp(explicitStateDir) === normCmp(probe.winStateDir)
        || normCmp(explicitStateWsl) === normCmp(probe.winStateDir)
      )
    );
    return {
      stateDir: explicitStateDir,
      source: 'env_explicit',
      bridgedToWindows: bridged,
      needsExportHint: false,
      runtime,
      probe
    };
  }

  if (explicitXdgStateHome) {
    return {
      stateDir: path.posix.join(explicitXdgStateHome.replace(/\\/g, '/'), 'AntigravityContextMeter'),
      source: 'xdg_state_home',
      bridgedToWindows: false,
      needsExportHint: Boolean(probe.winStateDir),
      runtime,
      probe
    };
  }

  const hasAutoWinBridge = Boolean(
    probe.winStateDir
    && (
      probe.exists?.winStateDir
      || probe.discoverySource === 'env_userprofile'
      || probe.discoverySource === 'env_localappdata'
    )
  );
  if (hasAutoWinBridge) {
    return {
      stateDir: probe.winStateDir,
      source: 'wsl_windows_host_auto',
      bridgedToWindows: true,
      needsExportHint: true,
      runtime,
      probe
    };
  }

  const fallbackLinuxBase = path.posix.join(String(homeDir).replace(/\\/g, '/'), '.local', 'state');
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
  const explicitStateDirBridged = diag.stateDirBridgeSource === 'env_explicit';
  if (!probe.winUserProfileWsl) {
    action = 'configure_win_profile';
    steps.push('Export AG_METER_WIN_USERPROFILE="/mnt/c/Users/<YourWindowsUser>" so WSL2 can locate the Windows host profile.');
  } else if ((!diag.stateDirBridged || (!diag.ready && !explicitStateDirBridged)) && probe.winStateDir) {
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
  buildWslPluginSyncPlan,
  clearWslPathCaches,
  getWslCacheStats
};
