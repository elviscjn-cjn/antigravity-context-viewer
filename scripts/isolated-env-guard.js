'use strict';

/**
 * 隔离运行器沙盒环境变量构造与一致性校验模块。
 *
 * 用于防止半隔离错位（Split-Brain）：当 USERPROFILE / HOME 已切换到沙盒目录，
 * 但 LOCALAPPDATA / APPDATA / TEMP / TMP 仍指向真实宿主用户目录时，
 * 子进程可能同时污染沙盒目录并读写宿主真实应用数据。
 */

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

/**
 * 判断路径字符串是否属于 Windows 路径风格（盘符或 UNC 路径）。
 *
 * @param {string} inputPath 路径文本
 * @returns {boolean} 是否为 Windows 风格路径
 */
function isWindowsStylePath(inputPath) {
  const trimmed = String(inputPath || '').trim();
  return /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\');
}

/**
 * 按路径所属平台风格规范化绝对路径，并去除末尾多余分隔符（保留根目录符号）。
 *
 * @param {string} inputPath 待规范化路径
 * @param {{ platform?: 'win32' | 'posix' }} [options] 选项
 * @returns {string} 规范化后的绝对路径；为空时返回空字符串
 */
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

/**
 * 生成用于边界比较的路径规范化键（Windows 风格不区分大小写，POSIX 区分大小写）。
 *
 * @param {string} normalizedPath 已规范化的路径
 * @param {boolean} caseInsensitive 是否忽略大小写
 * @returns {string} 比较键
 */
function toComparisonKey(normalizedPath, caseInsensitive) {
  return caseInsensitive ? normalizedPath.toLowerCase() : normalizedPath;
}

/**
 * 判断 candidatePath 是否等于 rootPath 或位于 rootPath 目录树下。
 *
 * @param {string} candidatePath 待检测路径
 * @param {string} rootPath 目标根目录
 * @param {{ platform?: 'win32' | 'posix' }} [options] 选项
 * @returns {boolean} 是否命中目录边界
 */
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

/**
 * 在环境变量对象中按大小写不敏感方式读取键值。
 *
 * @param {Record<string, string | undefined>} envObj 环境变量对象
 * @param {string} targetKey 目标键名
 * @returns {string} 匹配到的值（若不存在返回空字符串）
 */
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

/**
 * 合并 PATH 列表并去重，避免 Windows 下 Path/PATH 大小写分裂导致系统目录丢失。
 *
 * @param {string} primaryPath 优先路径串
 * @param {string} fallbackPath 基础路径串
 * @param {string} delimiter 分隔符（Windows 为 ';', POSIX 为 ':'）
 * @returns {string} 合并后的 PATH 字符串
 */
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

/**
 * 创建带结构化错误码的沙盒环境守卫错误对象。
 *
 * @param {string} code 错误码
 * @param {string} message 错误描述
 * @param {Record<string, unknown>} [details] 附加诊断信息
 * @returns {Error} 带 code 与 details 属性的 Error 实例
 */
function createGuardError(code, message, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.details = details;
  return err;
}

/**
 * 校验环境变量对象是否存在半隔离错位（Split-Brain）或缺失核心沙盒隔离变量。
 *
 * @param {Record<string, string | undefined>} envObj 待校验的环境变量对象
 * @param {string} [realUserProfile] 真实宿主机用户根目录（用于拦截泄漏到宿主机 AppData 等目录）
 * @param {{
 *   expectedSandboxRoot?: string,
 *   allowedTempRoots?: string[],
 *   platform?: 'win32' | 'posix'
 * }} [options] 可选校验参数
 * @returns {{
 *   ok: true,
 *   sandboxRoot: string,
 *   USERPROFILE: string,
 *   HOME: string,
 *   LOCALAPPDATA: string,
 *   APPDATA: string,
 *   TEMP: string,
 *   TMP: string,
 *   XDG_CONFIG_HOME: string,
 *   XDG_CACHE_HOME: string
 * }} 校验通过后的规范化环境摘要
 */
function assertSandboxEnvNoSplitBrain(envObj, realUserProfile, options = {}) {
  if (!envObj || typeof envObj !== 'object' || Array.isArray(envObj)) {
    throw createGuardError('ERR_SANDBOX_ENV_INVALID', '环境变量对象必须是非空普通对象');
  }

  // 1. 拦截大小写重复键（例如同时存在 LOCALAPPDATA 与 LocalAppData）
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

/**
 * 构造完整一致的隔离沙盒环境变量对象，并自动执行启动前 Split-Brain 断言。
 *
 * @param {string} sandboxRoot 沙盒根目录路径
 * @param {Record<string, string | undefined>} [baseEnv] 基础环境变量对象，默认为当前 process.env
 * @param {{
 *   extraEnv?: Record<string, string>,
 *   realUserProfile?: string,
 *   allowedTempRoots?: string[],
 *   platform?: 'win32' | 'posix',
 *   prependPath?: string[]
 * }} [options] 构造选项
 * @returns {Record<string, string>} 已通过一致性断言的沙盒环境变量对象
 */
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

  // 安全合并 extraEnv，覆盖同义大小写键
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
