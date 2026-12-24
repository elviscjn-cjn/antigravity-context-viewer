'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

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

function computeWslConfFingerprint(rawContent) {
  return crypto.createHash('sha256').update(String(rawContent || ''), 'utf8').digest('hex').slice(0, 16);
}

function readWslConfInfoCached(fsImpl, confPath = '/etc/wsl.conf') {
  try {
    const st = fsImpl.statSync(confPath);
    if (!st || !st.isFile()) return { root: null, contentHash: 'missing' };
    if (fsImpl === fs) {
      const cached = wslConfFileCache.get(confPath);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
        return { root: cached.root, contentHash: cached.contentHash };
      }
    }
    const raw = String(fsImpl.readFileSync(confPath, 'utf8') || '');
    const root = parseWslConfAutomountRoot(raw);
    const contentHash = computeWslConfFingerprint(raw);
    if (fsImpl === fs) {
      wslConfFileCache.set(confPath, { mtimeMs: st.mtimeMs, size: st.size, root, contentHash });
    }
    return { root, contentHash };
  } catch {
    return { root: null, contentHash: 'missing' };
  }
}

function readWslConfAutomountRootCached(fsImpl, confPath = '/etc/wsl.conf') {
  return readWslConfInfoCached(fsImpl, confPath).root;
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

function quotePosixShellSingle(value) {
  const cleaned = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  return `'${cleaned.replace(/'/g, "'\\''")}'`;
}

function normalizeMountPrefix(mountPrefix) {
  const raw = String(mountPrefix == null ? '/mnt' : mountPrefix).trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
}

function windowsPathToWslPath(winPath, options = {}) {
  const inputRaw = String(winPath || '').trim();
  if (!inputRaw) return null;
  const mountPrefix = normalizeMountPrefix(options.mountPrefix);
  const expectedDistro = String(
    options.distroName !== undefined
      ? (options.distroName || '')
      : (options.env && typeof options.env === 'object' ? (options.env.WSL_DISTRO_NAME || '') : '')
  ).trim();
  const useCache = options.noCache !== true && inputRaw.length <= PATH_CACHE_MAX_KEY_LEN;
  const cacheKey = useCache ? `${mountPrefix}\0${expectedDistro.toLowerCase()}\0${inputRaw}` : '';
  if (useCache) {
    const cached = winToWslCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  let raw = inputRaw.replace(/^["']+|["']+$/g, '').trim();
  let result = null;
  if (raw) {
    if (/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]/i.test(raw)) {
      raw = '\\\\' + raw.replace(/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]+/i, '');
    } else if (/^(?:\\\\|\/\/)\?[\\/][A-Za-z]:/i.test(raw)) {
      raw = raw.replace(/^(?:\\\\|\/\/)\?[\\/]+/i, '');
    }

    const uncMatch = raw.match(/^(?:\\{2,}|\/{2,})wsl(?:\.localhost|\$)(?:[\\/]+([^\\/]+)(?:[\\/](.*))?)?$/i);
    if (uncMatch) {
      const distro = String(uncMatch[1] || '').trim();
      if (distro && (!expectedDistro || distro.toLowerCase() === expectedDistro.toLowerCase())) {
        const rest = String(uncMatch[2] || '')
          .replace(/\\/g, '/')
          .replace(/\/+/g, '/')
          .replace(/^\/+|\/+$/g, '');
        result = rest ? `/${rest}` : '/';
      }
    } else {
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
        result = raw.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
      }
    }
  }

  if (useCache) {
    winToWslCache.set(cacheKey, result);
  }
  return result;
}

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

function probeWindowsHostPathsFromWsl(options = {}) {
  const runtime = detectWslRuntime(options);
  const env = options.env || process.env || {};
  const fsImpl = options.fs || fs;
  const homeDir = options.homeDir || os.homedir();
  let rawMountPrefix = options.mountPrefix;
  let wslConfFingerprint = 'none';
  if (typeof options.wslConfContent === 'string') {
    wslConfFingerprint = computeWslConfFingerprint(options.wslConfContent);
    if (rawMountPrefix == null) {
      const parsedRoot = parseWslConfAutomountRoot(options.wslConfContent);
      rawMountPrefix = parsedRoot != null ? parsedRoot : '/mnt';
    }
  } else if (runtime.platform === 'linux') {
    const confInfo = readWslConfInfoCached(fsImpl, '/etc/wsl.conf');
    wslConfFingerprint = confInfo.contentHash;
    if (rawMountPrefix == null) {
      rawMountPrefix = confInfo.root != null ? confInfo.root : '/mnt';
    }
  } else if (rawMountPrefix == null) {
    rawMountPrefix = '/mnt';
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
      rawSysDrive,
      sysDriveLetter,
      wslConfFingerprint,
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
    const converted = windowsPathToWslPath(s, {
      mountPrefix: rawMountPrefix,
      distroName: runtime.distroName
    });
    if (!converted || !path.posix.isAbsolute(converted)) return null;
    return converted;
  };

  let winUserProfileWsl = null;
  let discoverySource = 'none';
  const inspectedUsers = [];

  const envUserProfile = toWslCandidate(env.AG_METER_WIN_USERPROFILE || env.WIN_USERPROFILE || env.USERPROFILE);
  if (envUserProfile && safeIsDir(envUserProfile)) {
    winUserProfileWsl = envUserProfile;
    discoverySource = 'env_userprofile';
  }

  const scanUsersRoot = (usersRootDir) => {
    if (!usersRootDir || !safeIsDir(usersRootDir)) return { best: null, realUsers: [] };
    let entries = [];
    try {
      entries = fsImpl.readdirSync(usersRootDir);
    } catch {
      entries = [];
    }
    let best = null;
    const realUsers = [];
    for (const rawName of entries) {
      const name = String(rawName || '').trim();
      if (!name || IGNORED_WINDOWS_USERS.has(name.toLowerCase())) continue;
      const candidate = `${usersRootDir}/${name}`;
      if (!safeIsDir(candidate)) continue;

      realUsers.push({ name, candidate });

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
    return { best, realUsers };
  };

  if (!winUserProfileWsl) {
    const primaryScan = scanUsersRoot(cUsersRoot);
    if (primaryScan.best) {
      winUserProfileWsl = primaryScan.best.candidate;
      discoverySource = 'mnt_users_scored';
    } else if (primaryScan.realUsers.length === 1) {
      winUserProfileWsl = primaryScan.realUsers[0].candidate;
      discoverySource = 'mnt_users_single';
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
        const hit = scanUsersRoot(altUsersRoot).best;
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
      syncRecommendations.push(`Set AG_METER_STATE_DIR=${quotePosixShellSingle(winStateDir)} inside WSL2 to share Windows host state and history.`);
    }
    if (!hasWslPlugin && hasWinPlugin) {
      syncRecommendations.push(`Windows plugin exists at ${quotePosixShellSingle(winPluginDir || winLegacyPluginDir)}, but WSL plugin directory ${quotePosixShellSingle(wslPluginDir)} is not installed yet.`);
    }
    if (!winUserProfileWsl) {
      syncRecommendations.push(`Set AG_METER_WIN_USERPROFILE=${quotePosixShellSingle('/mnt/c/Users/<YourWindowsUser>')} if Windows drives are mounted outside /mnt/c.`);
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

function buildWslSyncDiagnosticSummary(probeResult, options = {}) {
  const probe = probeResult && typeof probeResult === 'object' ? probeResult : probeWindowsHostPathsFromWsl(options);
  const env = options.env || process.env || {};
  const configuredStateRaw = String(env.AG_METER_STATE_DIR || '').trim();
  const configuredXdgStateRaw = String(env.XDG_STATE_HOME || '').trim();
  const normCmp = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const configuredStateWsl = configuredStateRaw
    ? windowsPathToWslPath(configuredStateRaw, {
        mountPrefix: probe.mountPrefix,
        distroName: probe.runtime?.distroName
      })
    : null;
  const explicitStateDirBridged = Boolean(
    configuredStateRaw
    && probe.winStateDir
    && (
      normCmp(configuredStateRaw) === normCmp(probe.winStateDir)
      || (configuredStateWsl && normCmp(configuredStateWsl) === normCmp(probe.winStateDir))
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
    const explicitStateWsl = windowsPathToWslPath(explicitStateDir, {
      mountPrefix: probe.mountPrefix,
      distroName: runtime.distroName
    });
    const resolvedExplicitDir = (explicitStateWsl && path.posix.isAbsolute(explicitStateWsl))
      ? explicitStateWsl
      : explicitStateDir;
    const bridged = Boolean(
      probe.winStateDir
      && (
        normCmp(explicitStateDir) === normCmp(probe.winStateDir)
        || (explicitStateWsl && normCmp(explicitStateWsl) === normCmp(probe.winStateDir))
      )
    );
    return {
      stateDir: resolvedExplicitDir,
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
    steps.push(`Export AG_METER_WIN_USERPROFILE=${quotePosixShellSingle('/mnt/c/Users/<YourWindowsUser>')} so WSL2 can locate the Windows host profile.`);
  } else if ((!diag.stateDirBridged || (!diag.ready && !explicitStateDirBridged)) && probe.winStateDir) {
    action = 'bridge_state_dir';
    steps.push(`Export AG_METER_STATE_DIR=${quotePosixShellSingle(probe.winStateDir)} inside WSL2 (or forward via WSLENV).`);
  }
  if (!diag.hasWslPlugin) {
    if (action === 'synced') action = 'install_in_wsl';
    steps.push('Install native-plugin inside WSL2 (~/.gemini/config/plugins/context-viewer) so the remote workspace loads the sidecar.');
  }

  const envSnippet = probe.winStateDir
    ? `export AG_METER_STATE_DIR=${quotePosixShellSingle(probe.winStateDir)}`
    : `export AG_METER_WIN_USERPROFILE=${quotePosixShellSingle('/mnt/c/Users/<YourWindowsUser>')}`;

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
  quotePosixShellSingle,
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
