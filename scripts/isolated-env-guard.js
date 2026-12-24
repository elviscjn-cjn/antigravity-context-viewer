'use strict';

const path = require('node:path');

const MANAGED_SANDBOX_KEYS_LOWER = new Set([
  'userprofile',
  'home',
  'localappdata',
  'appdata',
  'temp',
  'tmp',
  'tmpdir',
  'xdg_config_home',
  'xdg_cache_home',
  'xdg_data_home'
]);

const CASE_WATCHED_KEYS_LOWER = new Set([
  'userprofile',
  'home',
  'localappdata',
  'appdata',
  'temp',
  'tmp',
  'xdg_config_home',
  'xdg_cache_home'
]);

function isWindowsStylePath(inputPath) {
  const trimmed = String(inputPath || '').trim();
  return /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\');
}

function normalizeSandboxPath(inputPath, options = {}) {
  const raw = String(inputPath || '').trim();
  if (!raw) return '';

  const useWin = options.platform
    ? options.platform === 'win32'
    : (isWindowsStylePath(raw) || (process.platform === 'win32' && !raw.startsWith('/')));

  if (useWin) {
    const resolved = path.win32.resolve(raw.replace(/\//g, '\\'));
    if (/^[a-zA-Z]:\\$/.test(resolved)) return resolved;
    return resolved.replace(/\\+$/, '');
  }

  const resolved = path.posix.resolve(raw.replace(/\\/g, '/'));
  if (resolved === '/') return '/';
  return resolved.replace(/\/+$/, '');
}

function toComparisonKey(normalizedPath, caseInsensitive) {
  return caseInsensitive ? normalizedPath.toLowerCase() : normalizedPath;
}

function isSameOrInsidePath(candidatePath, rootPath, options = {}) {
  const useWin = options.platform
    ? options.platform === 'win32'
    : (isWindowsStylePath(candidatePath) || isWindowsStylePath(rootPath));

  const normCandidate = normalizeSandboxPath(candidatePath, { platform: useWin ? 'win32' : 'posix' });
  const normRoot = normalizeSandboxPath(rootPath, { platform: useWin ? 'win32' : 'posix' });
  if (!normCandidate || !normRoot) return false;

  const candKey = toComparisonKey(normCandidate, useWin);
  const rootKey = toComparisonKey(normRoot, useWin);
  if (candKey === rootKey) return true;

  const sep = useWin ? '\\' : '/';
  const rootWithSep = rootKey.endsWith(sep) ? rootKey : `${rootKey}${sep}`;
  return candKey.startsWith(rootWithSep);
}

function readEnvCaseInsensitive(envObj, targetKey) {
  if (!envObj || typeof envObj !== 'object') return '';
  const targetLower = String(targetKey).toLowerCase();
  let found = '';
  for (const [k, v] of Object.entries(envObj)) {
    if (k.toLowerCase() === targetLower && v !== undefined && v !== null) {
      found = String(v);
    }
  }
  return found;
}

function mergePathLists(primaryPath, fallbackPath, delimiter) {
  const seen = new Set();
  const out = [];
  const caseInsensitive = delimiter === ';';
  const segments = [
    ...String(primaryPath || '').split(delimiter),
    ...String(fallbackPath || '').split(delimiter)
  ];

  for (const seg of segments) {
    const cleaned = seg.trim();
    if (!cleaned) continue;
    const key = caseInsensitive
      ? cleaned.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
      : cleaned.replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out.join(delimiter);
}

function createGuardError(code, message, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.details = details;
  return err;
}

function assertSandboxEnvNoSplitBrain(envObj, realUserProfile, options = {}) {
  if (!envObj || typeof envObj !== 'object' || Array.isArray(envObj)) {
    throw createGuardError('ERR_SANDBOX_ENV_INVALID', '环境变量对象必须是非空普通对象');
  }

  const seenKeys = new Map();
  for (const key of Object.keys(envObj)) {
    const lower = key.toLowerCase();
    if (!CASE_WATCHED_KEYS_LOWER.has(lower)) continue;
    if (seenKeys.has(lower)) {
      throw createGuardError(
        'ERR_SANDBOX_ENV_DUPLICATE_KEY',
        `检测到重复的大小写环境变量键：${seenKeys.get(lower)} 与 ${key}`,
        { firstKey: seenKeys.get(lower), duplicateKey: key }
      );
    }
    seenKeys.set(lower, key);
  }

  const rawUserProfile = readEnvCaseInsensitive(envObj, 'USERPROFILE');
  const rawHome = readEnvCaseInsensitive(envObj, 'HOME');
  const rawExpected = options.expectedSandboxRoot || rawUserProfile || rawHome;
  if (!rawExpected) {
    throw createGuardError('ERR_SANDBOX_ENV_INVALID', '缺少沙盒根目录（USERPROFILE / HOME 均为空）');
  }

  const useWin = options.platform
    ? options.platform === 'win32'
    : (isWindowsStylePath(rawExpected) || isWindowsStylePath(realUserProfile || ''));
  const pathOpts = { platform: useWin ? 'win32' : 'posix' };

  const sandboxRoot = normalizeSandboxPath(rawExpected, pathOpts);
  const userProfile = normalizeSandboxPath(rawUserProfile, pathOpts);
  const home = normalizeSandboxPath(rawHome, pathOpts);
  const realRoot = realUserProfile ? normalizeSandboxPath(realUserProfile, pathOpts) : '';

  if (!userProfile || !home) {
    throw createGuardError(
      'ERR_SANDBOX_ENV_INVALID',
      'USERPROFILE 与 HOME 必须同时设置且非空',
      { userProfile, home }
    );
  }

  const sandboxKey = toComparisonKey(sandboxRoot, useWin);
  if (
    toComparisonKey(userProfile, useWin) !== sandboxKey ||
    toComparisonKey(home, useWin) !== sandboxKey
  ) {
    throw createGuardError(
      'ERR_SANDBOX_ENV_SPLIT_BRAIN',
      `USERPROFILE (${userProfile}) 与 HOME (${home}) 必须同时与沙盒根目录 (${sandboxRoot}) 一致`,
      { sandboxRoot, userProfile, home }
    );
  }

  if (realRoot && toComparisonKey(sandboxRoot, useWin) === toComparisonKey(realRoot, useWin)) {
    throw createGuardError(
      'ERR_SANDBOX_ENV_REAL_HOST',
      `沙盒根目录 (${sandboxRoot}) 不允许直接指向真实宿主用户目录 (${realRoot})`,
      { sandboxRoot, realUserProfile: realRoot }
    );
  }

  const localAppData = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'LOCALAPPDATA'), pathOpts);
  const appData = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'APPDATA'), pathOpts);
  const tempDir = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'TEMP'), pathOpts);
  const tmpDir = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'TMP'), pathOpts);
  const xdgConfigHome = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'XDG_CONFIG_HOME'), pathOpts);
  const xdgCacheHome = normalizeSandboxPath(readEnvCaseInsensitive(envObj, 'XDG_CACHE_HOME'), pathOpts);

  const allowedTempRoots = Array.isArray(options.allowedTempRoots)
    ? options.allowedTempRoots
        .map(p => normalizeSandboxPath(p, pathOpts))
        .filter(Boolean)
    : [];

  const requiredDirs = [
    { key: 'LOCALAPPDATA', val: localAppData, allowTempWhitelist: false },
    { key: 'APPDATA', val: appData, allowTempWhitelist: false },
    { key: 'TEMP', val: tempDir, allowTempWhitelist: true },
    { key: 'TMP', val: tmpDir, allowTempWhitelist: true }
  ];

  const optionalDirs = [
    { key: 'XDG_CONFIG_HOME', val: xdgConfigHome, allowTempWhitelist: false },
    { key: 'XDG_CACHE_HOME', val: xdgCacheHome, allowTempWhitelist: false }
  ];

  for (const item of requiredDirs) {
    if (!item.val) {
      throw createGuardError(
        'ERR_SANDBOX_ENV_SPLIT_BRAIN',
        `缺少必需的隔离目录变量 ${item.key}，当前环境存在半隔离错位风险`,
        { variable: item.key, sandboxRoot }
      );
    }
  }

  for (const item of [...requiredDirs, ...optionalDirs]) {
    if (!item.val) continue;

    if (realRoot && isSameOrInsidePath(item.val, realRoot, pathOpts)) {
      throw createGuardError(
        'ERR_SANDBOX_ENV_SPLIT_BRAIN',
        `拦截半隔离环境错位：USERPROFILE 已隔离至 ${sandboxRoot}，但 ${item.key} (${item.val}) 仍指向真实宿主目录 ${realRoot}`,
        { variable: item.key, value: item.val, sandboxRoot, realUserProfile: realRoot }
      );
    }

    const insideSandbox = isSameOrInsidePath(item.val, sandboxRoot, pathOpts) &&
      toComparisonKey(item.val, useWin) !== sandboxKey;
    const insideAllowedTemp = item.allowTempWhitelist &&
      allowedTempRoots.some(root => isSameOrInsidePath(item.val, root, pathOpts));

    if (!insideSandbox && !insideAllowedTemp) {
      throw createGuardError(
        'ERR_SANDBOX_ENV_OUT_OF_SANDBOX',
        `隔离变量 ${item.key} (${item.val}) 未落在沙盒目录 (${sandboxRoot}) 内部`,
        { variable: item.key, value: item.val, sandboxRoot, allowedTempRoots }
      );
    }
  }

  return {
    ok: true,
    sandboxRoot,
    USERPROFILE: userProfile,
    HOME: home,
    LOCALAPPDATA: localAppData,
    APPDATA: appData,
    TEMP: tempDir,
    TMP: tmpDir,
    XDG_CONFIG_HOME: xdgConfigHome,
    XDG_CACHE_HOME: xdgCacheHome
  };
}

function buildConsistentSandboxEnv(sandboxRoot, baseEnv = process.env, options = {}) {
  const rawSandbox = String(sandboxRoot || '').trim();
  if (!rawSandbox) {
    throw createGuardError('ERR_SANDBOX_ENV_INVALID', 'sandboxRoot 不能为空');
  }

  const sourceEnv = (baseEnv && typeof baseEnv === 'object') ? baseEnv : {};
  const inferredRealHost = options.realUserProfile !== undefined
    ? options.realUserProfile
    : (readEnvCaseInsensitive(sourceEnv, 'USERPROFILE') || readEnvCaseInsensitive(sourceEnv, 'HOME'));

  const useWin = options.platform
    ? options.platform === 'win32'
    : (isWindowsStylePath(rawSandbox) || (!rawSandbox.startsWith('/') && process.platform === 'win32'));
  const pathMod = useWin ? path.win32 : path.posix;
  const pathOpts = { platform: useWin ? 'win32' : 'posix' };
  const pathDelimiter = useWin ? ';' : ':';

  const normalizedRoot = normalizeSandboxPath(rawSandbox, pathOpts);
  const localAppData = pathMod.join(normalizedRoot, 'AppData', 'Local');
  const appData = pathMod.join(normalizedRoot, 'AppData', 'Roaming');
  const tempDir = pathMod.join(localAppData, 'Temp');
  const xdgConfigHome = pathMod.join(normalizedRoot, '.config');
  const xdgCacheHome = pathMod.join(localAppData, 'cache');
  const xdgDataHome = pathMod.join(localAppData, 'share');

  const existingPath = readEnvCaseInsensitive(sourceEnv, 'PATH');
  const cleanedBase = {};
  for (const [k, v] of Object.entries(sourceEnv)) {
    const low = k.toLowerCase();
    if (MANAGED_SANDBOX_KEYS_LOWER.has(low) || low === 'path') continue;
    if (v !== undefined) cleanedBase[k] = String(v);
  }

  const extraEnv = (options.extraEnv && typeof options.extraEnv === 'object') ? options.extraEnv : {};
  const extraPath = readEnvCaseInsensitive(extraEnv, 'PATH');
  const prependJoined = Array.isArray(options.prependPath)
    ? options.prependPath.filter(Boolean).join(pathDelimiter)
    : '';

  const mergedPath = mergePathLists(
    [prependJoined, extraPath].filter(Boolean).join(pathDelimiter),
    existingPath,
    pathDelimiter
  );

  const result = {
    ...cleanedBase,
    USERPROFILE: normalizedRoot,
    HOME: normalizedRoot,
    LOCALAPPDATA: localAppData,
    APPDATA: appData,
    TEMP: tempDir,
    TMP: tempDir,
    TMPDIR: tempDir,
    XDG_CONFIG_HOME: xdgConfigHome,
    XDG_CACHE_HOME: xdgCacheHome,
    XDG_DATA_HOME: xdgDataHome
  };

  if (mergedPath) {
    result.PATH = mergedPath;
  }

  for (const [k, v] of Object.entries(extraEnv)) {
    if (k.toLowerCase() === 'path') continue;
    if (v === undefined) continue;
    const low = k.toLowerCase();
    for (const existingKey of Object.keys(result)) {
      if (existingKey.toLowerCase() === low && existingKey !== k) {
        delete result[existingKey];
      }
    }
    result[k] = String(v);
  }

  const effectiveRealProfile =
    inferredRealHost && normalizeSandboxPath(inferredRealHost, pathOpts) !== normalizedRoot
      ? inferredRealHost
      : (options.realUserProfile || '');

  assertSandboxEnvNoSplitBrain(result, effectiveRealProfile, {
    expectedSandboxRoot: normalizedRoot,
    allowedTempRoots: options.allowedTempRoots,
    platform: pathOpts.platform
  });

  return result;
}

module.exports = {
  isWindowsStylePath,
  normalizeSandboxPath,
  isSameOrInsidePath,
  mergePathLists,
  buildConsistentSandboxEnv,
  assertSandboxEnvNoSplitBrain
};
