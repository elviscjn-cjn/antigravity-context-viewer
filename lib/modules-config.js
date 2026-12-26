'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const tls = require('tls');
const net = require('net');
const crypto = require('crypto');
const { getStateDir, isIsolatedTestPath } = require('./asar-engine');
const {
  safeWriteJsonSync,
  renameFileWithTransientRetrySync,
  unlinkTempWithDeferredRetry
} = require('./meter-storage');
const { parseAndValidateProxyUrl, isLoopbackHost } = require('./meter-proxy');

const SCHEMA_VERSION = '0.8.8';
const FALLBACK_PROJECT_VERSION = '1.1.77';
const FALLBACK_DISPLAY_VERSION = '1.1.77';

function resolveProjectVersion() {
  for (const pkgPath of [
    path.join(__dirname, 'package.json'),
    path.join(__dirname, '..', 'package.json')
  ]) {
    try {
      if (fs.existsSync(pkgPath)) {
        const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (
          parsed &&
          parsed.name === 'antigravity-context-viewer' &&
          typeof parsed.version === 'string' &&
          parsed.version.trim()
        ) {
          return parsed.version.trim();
        }
      }
    } catch { }
  }
  return FALLBACK_PROJECT_VERSION;
}

function resolveDisplayVersion() {
  for (const pkgPath of [
    path.join(__dirname, 'package.json'),
    path.join(__dirname, '..', 'package.json')
  ]) {
    try {
      if (fs.existsSync(pkgPath)) {
        const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (parsed && parsed.name === 'antigravity-context-viewer' && typeof parsed.displayVersion === 'string' && parsed.displayVersion.trim()) {
          return parsed.displayVersion.trim();
        }
      }
    } catch { }
  }
  return FALLBACK_DISPLAY_VERSION;
}

const PROJECT_VERSION = resolveProjectVersion();
const DISPLAY_VERSION = resolveDisplayVersion();

const DEFAULT_CONFIG = {
  schemaVersion: SCHEMA_VERSION,
  modules: {
    meter: {
      enabled: true,
      geminiResetAnnouncementEnabled: false
    },
    chinese: {
      enabled: false,
      language: 'en',
      brandTitle: 'english',
      desktopOnly: true,
      lastUpdated: null
    },
    proxy: {
      enabled: false,
      proxyUrl: 'http://127.0.0.1:7897',
      bypassList: 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,<local>',
      lastTestedAt: null
    },
    enhance: {
      promptTier: 0,
      chineseTitle: false,
      lastAppliedAt: null,
      targetBuilds: {}
    },
    rehydrate: {
      enabled: false,
      managed: false,
      baselineCaptured: false,
      hadPreexistingHook: false,
      preexistingHook: null,
      hadPreexistingScript: false,
      preexistingScriptBackupPath: null,
      adoptedExternalBackup: false,
      lastUpdated: null
    },
    visualExplain: { enabled: false, mode: 'lite' },
    antiSilenceNudge: {
      enabled: false,
      managed: false,
      adoptedExternalBackup: false,
      adoptedExternalGeminiMdBackup: false,
      lastUpdated: null
    },
    autoguard: {
      enabled: false,
      managed: false,
      baselineCaptured: false,
      mode: 'smart',
      protectOutsideWorkspace: true,
      hadPreexistingHook: false,
      preexistingHook: null,
      hadPreexistingScript: false,
      preexistingScriptBackupPath: null,
      lastUpdated: null
    },
    hostGuard: {
      enabled: true,
      preference: 'default',
      disabledBy: null,
      legacyPromptHandled: true,
      mode: 'auto',
      targetPath: null,
      cdpPort: null,
      lastUpdated: null
    },
    hostInstall: {
      customPath: null,
      lastUpdated: null
    }
  }
};

function normalizeBrandTitle(val) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'hidden' || s === 'hide' || s === 'off' || s === 'none') return 'hidden';
  if (s === 'translated' || s === 'zh' || s === 'cn' || s === 'fanzhongli' || s === 'anti-gravity') return 'translated';
  return 'english';
}

function normalizeClientLanguage(val, enabledHint) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'zh-cn' || s === 'zh' || s === 'zh-hans' || s === 'cn') return 'zh-CN';
  if (s === 'en' || s === 'english' || s === 'en-us') return 'en';
  if (enabledHint === true) return 'zh-CN';
  return 'en';
}

function resolveModulesStateDir(options = {}) {
  if (typeof options === 'string' && options.trim()) {
    return path.resolve(options.trim());
  }
  if (options && typeof options.configPath === 'string' && options.configPath.trim()) {
    return path.dirname(path.resolve(options.configPath.trim()));
  }
  if (options && typeof options.stateDir === 'string' && options.stateDir.trim()) {
    return path.resolve(options.stateDir.trim());
  }
  return getStateDir();
}

function getModulesConfigPath(options = {}) {
  if (options && typeof options.configPath === 'string' && options.configPath.trim()) {
    return path.resolve(options.configPath.trim());
  }
  return path.join(resolveModulesStateDir(options), 'modules.json');
}

function detectAndMigrateLegacyConfigs(options = {}) {
  if (options && options.allowLegacyMigration === false) {
    return { proxy: null, chinese: null };
  }
  const home = options.homeDir || os.homedir();
  const platform = options.platform || process.platform;
  const localApp = platform === 'win32'
    ? (options.localAppData || process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'))
    : platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support')
      : (process.env.XDG_STATE_HOME || path.join(home, '.local', 'state'));

  const explicitTargetDir = options && typeof options.configPath === 'string' && options.configPath.trim()
    ? path.dirname(path.resolve(options.configPath.trim()))
    : (options && typeof options.stateDir === 'string' && options.stateDir.trim() ? options.stateDir : '');
  if (
    explicitTargetDir &&
    options.localAppData === undefined &&
    options.homeDir === undefined &&
    options.allowLegacyMigration !== true &&
    isIsolatedTestPath(explicitTargetDir) &&
    !isIsolatedTestPath(localApp)
  ) {
    return { proxy: null, chinese: null };
  }

  const legacyProxyPaths = [
    path.join(localApp, 'AntigravityProxyNoTun', 'config.json'),
    path.join(resolveModulesStateDir(options), 'proxy.json')
  ];
  let legacyProxyFound = null;
  for (const lp of legacyProxyPaths) {
    if (fs.existsSync(lp)) {
      try {
        const raw = JSON.parse(fs.readFileSync(lp, 'utf8'));
        if (raw.proxyUrl || raw.httpProxy) {
          legacyProxyFound = {
            enabled: raw.enabled === true,
            proxyUrl: raw.proxyUrl || raw.httpProxy || 'http://127.0.0.1:7897',
            bypassList: raw.bypassList || raw.noProxy || DEFAULT_CONFIG.modules.proxy.bypassList,
            source: lp
          };
          break;
        }
      } catch { }
    }
  }

  const legacyZhConfigPath = path.join(localApp, 'AntigravityChinese', 'config.json');
  const legacyZhInstallPath = path.join(localApp, 'AntigravityChinese', 'installation.json');
  let legacyChineseFound = null;
  if (fs.existsSync(legacyZhConfigPath)) {
    try {
      const rawZh = JSON.parse(fs.readFileSync(legacyZhConfigPath, 'utf8'));
      const langLower = String(rawZh?.language || '').trim().toLowerCase();
      if (rawZh && rawZh.enabled === true && langLower !== 'en') {
        legacyChineseFound = {
          detected: true,
          source: legacyZhConfigPath
        };
      }
    } catch { }
  } else if (fs.existsSync(legacyZhInstallPath)) {
    try {
      const rawInst = JSON.parse(fs.readFileSync(legacyZhInstallPath, 'utf8'));
      const langLower = String(rawInst?.language || '').trim().toLowerCase();
      if (rawInst && rawInst.enabled === true && langLower !== 'en') {
        legacyChineseFound = {
          detected: true,
          source: legacyZhInstallPath
        };
      }
    } catch { }
  }

  return {
    proxy: legacyProxyFound,
    chinese: legacyChineseFound
  };
}

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function validateModulesSchema(parsed) {
  if (!isPlainObject(parsed)) return { ok: false, error: '配置文件根节点必须是 JSON 对象' };
  if (!isPlainObject(parsed.modules)) return { ok: false, error: '配置文件缺少有效的 modules 对象' };
  const mods = parsed.modules;
  for (const key of ['meter', 'chinese', 'proxy', 'enhance', 'rehydrate', 'antiSilenceNudge', 'visualExplain', 'hostGuard', 'hostInstall', 'autoguard']) {
    if (mods[key] !== undefined && !isPlainObject(mods[key])) {
      return { ok: false, error: `配置文件中 modules.${key} 字段格式非法` };
    }
  }
  if (mods.meter) {
    if (mods.meter.geminiResetAnnouncementEnabled !== undefined && typeof mods.meter.geminiResetAnnouncementEnabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.meter.geminiResetAnnouncementEnabled 必须为布尔值' };
    }
  }
  if (mods.hostInstall) {
    if (mods.hostInstall.customPath !== undefined && mods.hostInstall.customPath !== null && typeof mods.hostInstall.customPath !== 'string') {
      return { ok: false, error: '配置文件中 modules.hostInstall.customPath 必须为字符串' };
    }
  }
  if (mods.hostGuard) {
    if (mods.hostGuard.enabled !== undefined && typeof mods.hostGuard.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.hostGuard.enabled 必须为布尔值' };
    }
    if (mods.hostGuard.targetPath !== undefined && mods.hostGuard.targetPath !== null && typeof mods.hostGuard.targetPath !== 'string') {
      return { ok: false, error: '配置文件中 modules.hostGuard.targetPath 必须为字符串' };
    }
  }
  if (mods.rehydrate) {
    if (mods.rehydrate.enabled !== undefined && typeof mods.rehydrate.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.rehydrate.enabled 必须为布尔值' };
    }
  }
  if (mods.visualExplain) {
    const { enabled, mode } = mods.visualExplain;
    if (enabled !== undefined && typeof enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.visualExplain.enabled 必须为布尔值' };
    }
    if (mode !== undefined && mode !== 'lite' && mode !== 'balanced') {
      return { ok: false, error: '配置文件中 modules.visualExplain.mode 必须为 lite 或 balanced' };
    }
  }
  if (mods.antiSilenceNudge) {
    if (mods.antiSilenceNudge.enabled !== undefined && typeof mods.antiSilenceNudge.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.antiSilenceNudge.enabled 必须为布尔值' };
    }
  }
  if (mods.autoguard) {
    if (mods.autoguard.enabled !== undefined && typeof mods.autoguard.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.autoguard.enabled 必须为布尔值' };
    }
    if (mods.autoguard.mode !== undefined && typeof mods.autoguard.mode !== 'string') {
      return { ok: false, error: '配置文件中 modules.autoguard.mode 必须为字符串' };
    }
  }
  if (mods.proxy) {
    if (mods.proxy.enabled !== undefined && typeof mods.proxy.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.proxy.enabled 必须为布尔值' };
    }
    if (mods.proxy.proxyUrl !== undefined && mods.proxy.proxyUrl !== null && typeof mods.proxy.proxyUrl !== 'string') {
      return { ok: false, error: '配置文件中 modules.proxy.proxyUrl 必须为字符串' };
    }
  }
  if (mods.chinese) {
    if (mods.chinese.enabled !== undefined && typeof mods.chinese.enabled !== 'boolean') {
      return { ok: false, error: '配置文件中 modules.chinese.enabled 必须为布尔值' };
    }
    if (mods.chinese.language !== undefined && mods.chinese.language !== null && typeof mods.chinese.language !== 'string') {
      return { ok: false, error: '配置文件中 modules.chinese.language 必须为字符串' };
    }
  }
  return { ok: true };
}

const MODULES_CONFIG_CACHE_MAX = 32;
const _modulesConfigCache = new Map();
const _modulesConfigCacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
  evictions: 0
};

function normalizeModulesConfigCacheKey(cfgPath) {
  const resolved = path.resolve(String(cfgPath || ''));
  return process.platform === 'win32'
    ? resolved.replace(/\\/g, '/').toLowerCase()
    : resolved;
}

function cloneModulesConfigSnapshot(snapshot) {
  if (typeof structuredClone === 'function') {
    return structuredClone(snapshot);
  }
  return JSON.parse(JSON.stringify(snapshot));
}

function invalidateModulesConfigCacheByPath(cfgPath) {
  if (!cfgPath) return false;
  const key = normalizeModulesConfigCacheKey(cfgPath);
  if (_modulesConfigCache.delete(key)) {
    _modulesConfigCacheStats.invalidations += 1;
    return true;
  }
  return false;
}

function putModulesConfigCacheEntry(cacheKey, mtimeMs, size, snapshot) {
  if (_modulesConfigCache.has(cacheKey)) {
    _modulesConfigCache.delete(cacheKey);
  } else if (_modulesConfigCache.size >= MODULES_CONFIG_CACHE_MAX) {
    const oldestKey = _modulesConfigCache.keys().next().value;
    if (oldestKey !== undefined) {
      _modulesConfigCache.delete(oldestKey);
      _modulesConfigCacheStats.evictions += 1;
    }
  }
  _modulesConfigCache.set(cacheKey, {
    mtimeMs,
    size,
    snapshot: cloneModulesConfigSnapshot(snapshot)
  });
}

function getModulesConfigCacheStats() {
  return {
    size: _modulesConfigCache.size,
    maxEntries: MODULES_CONFIG_CACHE_MAX,
    hits: _modulesConfigCacheStats.hits,
    misses: _modulesConfigCacheStats.misses,
    invalidations: _modulesConfigCacheStats.invalidations,
    evictions: _modulesConfigCacheStats.evictions
  };
}

function clearModulesConfigCacheForTest() {
  _modulesConfigCache.clear();
  _modulesConfigCacheStats.hits = 0;
  _modulesConfigCacheStats.misses = 0;
  _modulesConfigCacheStats.invalidations = 0;
  _modulesConfigCacheStats.evictions = 0;
}

function attachConfigCorruptionMeta(target, cfgPath, errorMsg) {
  Object.defineProperties(target, {
    __configCorrupted: { value: true, enumerable: false, configurable: true },
    __configError: { value: errorMsg, enumerable: false, configurable: true },
    __corruptedConfigPath: { value: cfgPath, enumerable: false, configurable: true }
  });
  return target;
}

function loadModulesConfig(options = {}) {
  const cfgPath = getModulesConfigPath(options);
  const cacheKey = normalizeModulesConfigCacheKey(cfgPath);
  const useCache = options?.bypassCache !== true && options?.forceRefresh !== true;

  let stat = null;
  let statFailedNonMissing = null;
  try {
    stat = fs.statSync(cfgPath);
  } catch (statErr) {
    if (statErr && statErr.code !== 'ENOENT' && statErr.code !== 'ENOTDIR') {
      statFailedNonMissing = statErr;
    }
  }

  if (stat && useCache) {
    const cached = _modulesConfigCache.get(cacheKey);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      _modulesConfigCache.delete(cacheKey);
      _modulesConfigCache.set(cacheKey, cached);
      _modulesConfigCacheStats.hits += 1;
      return cloneModulesConfigSnapshot(cached.snapshot);
    }
  }

  _modulesConfigCacheStats.misses += 1;
  const current = cloneModulesConfigSnapshot(DEFAULT_CONFIG);

  if (statFailedNonMissing) {
    invalidateModulesConfigCacheByPath(cfgPath);
    return attachConfigCorruptionMeta(
      current,
      cfgPath,
      `配置文件解析失败 (${statFailedNonMissing.message || '状态读取异常'})，已保持模块默认关闭状态并保留原文件`
    );
  }

  if (stat) {
    try {
      const rawText = fs.readFileSync(cfgPath, 'utf8');
      if (!rawText || !rawText.trim()) {
        invalidateModulesConfigCacheByPath(cfgPath);
        return attachConfigCorruptionMeta(current, cfgPath, '配置文件为空，已保持模块默认关闭状态并保留原文件');
      }
      const parsed = JSON.parse(rawText);
      const schemaCheck = validateModulesSchema(parsed);
      if (!schemaCheck.ok) {
        invalidateModulesConfigCacheByPath(cfgPath);
        return attachConfigCorruptionMeta(
          current,
          cfgPath,
          `${schemaCheck.error}，已保持模块默认关闭状态并保留原文件`
        );
      }

      current.modules.meter = Object.assign({}, DEFAULT_CONFIG.modules.meter, parsed.modules.meter || {});
      current.modules.meter.geminiResetAnnouncementEnabled = parsed.modules.meter?.geminiResetAnnouncementEnabled === true;
      const rawZh = isPlainObject(parsed.modules.chinese) ? parsed.modules.chinese : {};
      current.modules.chinese = Object.assign({}, DEFAULT_CONFIG.modules.chinese, rawZh);
      if (rawZh.enabled === false) {
        current.modules.chinese.enabled = false;
        current.modules.chinese.language = 'en';
      } else {
        const explicitEnabled = rawZh.enabled === true;
        current.modules.chinese.language = explicitEnabled
          ? normalizeClientLanguage(rawZh.language, true)
          : 'en';
        current.modules.chinese.enabled = explicitEnabled && current.modules.chinese.language === 'zh-CN';
      }
      current.modules.chinese.brandTitle = normalizeBrandTitle(rawZh.brandTitle);
      current.modules.proxy = Object.assign({}, DEFAULT_CONFIG.modules.proxy, parsed.modules.proxy || {});
      current.modules.enhance = Object.assign(
        {},
        DEFAULT_CONFIG.modules.enhance,
        parsed.modules.enhance || {},
        {
          targetBuilds: Object.assign({}, parsed.modules.enhance?.targetBuilds || {})
        }
      );
      current.modules.rehydrate = Object.assign(
        {},
        DEFAULT_CONFIG.modules.rehydrate,
        parsed.modules.rehydrate || {}
      );
      current.modules.visualExplain = {
        ...DEFAULT_CONFIG.modules.visualExplain,
        ...parsed.modules.visualExplain
      };
      current.modules.antiSilenceNudge = Object.assign(
        {},
        DEFAULT_CONFIG.modules.antiSilenceNudge,
        parsed.modules.antiSilenceNudge || {}
      );
      const rawHostGuard = isPlainObject(parsed.modules.hostGuard) ? parsed.modules.hostGuard : null;
      if (!rawHostGuard) {
        current.modules.hostGuard = Object.assign({}, DEFAULT_CONFIG.modules.hostGuard, {
          enabled: false,
          preference: 'legacy_ambiguous',
          disabledBy: null,
          legacyPromptHandled: false
        });
      } else {
        const mergedGuard = Object.assign({}, DEFAULT_CONFIG.modules.hostGuard, rawHostGuard);
        const rawPref = typeof rawHostGuard.preference === 'string' ? rawHostGuard.preference.trim() : '';
        if (rawPref === 'enabled' || rawPref === 'disabled' || rawPref === 'default' || rawPref === 'legacy_ambiguous') {
          mergedGuard.preference = rawPref;
          if (rawPref === 'disabled') {
            mergedGuard.enabled = false;
            mergedGuard.disabledBy = mergedGuard.disabledBy || 'user';
            mergedGuard.legacyPromptHandled = true;
          } else if (rawPref === 'enabled') {
            mergedGuard.enabled = true;
            mergedGuard.disabledBy = null;
            mergedGuard.legacyPromptHandled = true;
          } else if (rawPref === 'legacy_ambiguous') {
            mergedGuard.enabled = false;
            mergedGuard.legacyPromptHandled = rawHostGuard.legacyPromptHandled === true;
          }
        } else if (rawHostGuard.enabled === true) {
          mergedGuard.preference = 'enabled';
          mergedGuard.enabled = true;
          mergedGuard.disabledBy = null;
          mergedGuard.legacyPromptHandled = true;
        } else if (rawHostGuard.enabled === false) {
          if (rawHostGuard.disabledBy === 'user') {
            mergedGuard.preference = 'disabled';
            mergedGuard.enabled = false;
            mergedGuard.legacyPromptHandled = true;
          } else {
            mergedGuard.preference = 'legacy_ambiguous';
            mergedGuard.enabled = false;
            mergedGuard.disabledBy = null;
            mergedGuard.legacyPromptHandled = rawHostGuard.legacyPromptHandled === true;
          }
        }
        current.modules.hostGuard = mergedGuard;
      }
      current.modules.hostInstall = Object.assign(
        {},
        DEFAULT_CONFIG.modules.hostInstall,
        parsed.modules.hostInstall || {}
      );
      current.modules.autoguard = Object.assign(
        {},
        DEFAULT_CONFIG.modules.autoguard,
        parsed.modules.autoguard || {}
      );
      if (!current.__configCorrupted) {
        let freshStat = stat;
        try {
          freshStat = fs.statSync(cfgPath);
        } catch { }
        if (freshStat) {
          putModulesConfigCacheEntry(cacheKey, freshStat.mtimeMs, freshStat.size, current);
        }
      }
      return current;
    } catch (e) {
      invalidateModulesConfigCacheByPath(cfgPath);
      return attachConfigCorruptionMeta(
        current,
        cfgPath,
        `配置文件解析失败 (${e?.message || 'JSON 语法错误'})，已保持模块默认关闭状态并保留原文件`
      );
    }
  }

  invalidateModulesConfigCacheByPath(cfgPath);

  const effectivePlatform = options.platform || process.platform;
  if (effectivePlatform === 'darwin') {
    current.modules.hostGuard.enabled = false;
    current.modules.hostGuard.preference = 'default';
    current.modules.hostGuard.legacyPromptHandled = true;
  }
  const legacy = detectAndMigrateLegacyConfigs(options);
  if (legacy.proxy) {
    current.modules.proxy.proxyUrl = legacy.proxy.proxyUrl;
    current.modules.proxy.bypassList = legacy.proxy.bypassList;
    current.modules.proxy.migratedFrom = legacy.proxy.source;
  }
  if (legacy.chinese && legacy.chinese.detected) {
    current.modules.chinese.migratedFrom = legacy.chinese.source;
  }

  if (options.persistDefaults !== false) saveModulesConfig(current, options);
  return current;
}

function saveModulesConfig(cfg, options = {}) {
  const cfgPath = getModulesConfigPath(options);
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(cfgPath)
  ) {
    throw new Error(`测试模式禁止写入非隔离模块配置路径: ${cfgPath}`);
  }
  invalidateModulesConfigCacheByPath(cfgPath);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  if (fs.existsSync(cfgPath)) {
    try {
      const existingRaw = fs.readFileSync(cfgPath, 'utf8');
      const parsed = existingRaw && existingRaw.trim() ? JSON.parse(existingRaw) : null;
      if (!parsed || !validateModulesSchema(parsed).ok) {
        const bakPath = `${cfgPath}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(cfgPath, bakPath);
      }
    } catch {
      try {
        const bakPath = `${cfgPath}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(cfgPath, bakPath);
      } catch { }
    }
  }
  const res = safeWriteJsonSync(cfgPath, cfg, {
    validate: (data) => isPlainObject(data) && validateModulesSchema(data).ok
  });
  invalidateModulesConfigCacheByPath(cfgPath);
  if (!res.ok) {
    throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
  }
}

function safeDecodeURIComponent(val) {
  const s = String(val ?? '');
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function sanitizeProxyText(text, secrets = []) {
  let out = String(text ?? '');
  if (!out) return '';
  out = out.replace(/((?:https?|socks5h?):\/\/)([^/@\s]+)@/gi, '$1');
  for (const secret of Array.isArray(secrets) ? secrets : []) {
    const s = String(secret || '');
    if (s) out = out.split(s).join('***');
  }
  return out;
}

function probeSocks5RequiresAuth(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const sock = net.createConnection({ host, port });
    const done = (requiresAuth) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { }
      resolve(Boolean(requiresAuth));
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    sock.setTimeout(timeoutMs, () => {
      clearTimeout(timer);
      done(false);
    });
    sock.on('error', () => {
      clearTimeout(timer);
      done(false);
    });
    sock.on('connect', () => {
      sock.write(Buffer.from([0x05, 0x01, 0x02]));
    });
    let chunks = [];
    sock.on('data', (chunk) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.length < 2) return;
      clearTimeout(timer);
      done(buf[0] === 0x05 && buf[1] === 0x02);
    });
    sock.on('close', () => {
      clearTimeout(timer);
      done(false);
    });
  });
}

function testSocks5Proxy(host, port, targetHost = null, targetPort = 80, timeoutMs = 2500, auth = null) {
  const hasCreds = Boolean(auth && (auth.username || auth.password));
  return new Promise((resolve) => {
    let settled = false;
    let tcpConnected = false;
    const sock = net.createConnection({ host, port });
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch { }
      resolve(result);
    };
    const sendConnectRequest = () => {
      const hostBuf = Buffer.from(targetHost, 'utf8');
      const req = Buffer.alloc(7 + hostBuf.length);
      req[0] = 0x05;
      req[1] = 0x01;
      req[2] = 0x00;
      req[3] = 0x03;
      req[4] = hostBuf.length;
      hostBuf.copy(req, 5);
      req.writeUInt16BE(targetPort, 5 + hostBuf.length);
      sock.write(req);
    };
    const timer = setTimeout(() => {
      done({
        ok: false,
        tcpConnected,
        proxyReachable: false,
        protocolInvalid: tcpConnected && stage === 'greeting',
        errorCode: tcpConnected && stage === 'greeting' ? 'proxy_protocol_invalid' : 'proxy_port_unreachable',
        detail: 'timeout'
      });
    }, timeoutMs);
    sock.setTimeout(timeoutMs, () => {
      done({
        ok: false,
        tcpConnected,
        proxyReachable: false,
        protocolInvalid: tcpConnected && stage === 'greeting',
        errorCode: tcpConnected && stage === 'greeting' ? 'proxy_protocol_invalid' : 'proxy_port_unreachable',
        detail: 'timeout'
      });
    });
    sock.on('error', (e) => {
      done({
        ok: false,
        tcpConnected,
        proxyReachable: false,
        errorCode: 'proxy_port_unreachable',
        detail: e?.code || e?.message || 'socket_error'
      });
    });
    sock.on('close', () => {
      done({
        ok: false,
        tcpConnected,
        proxyReachable: false,
        protocolInvalid: tcpConnected && stage === 'greeting',
        errorCode: tcpConnected && stage === 'greeting' ? 'proxy_protocol_invalid' : 'proxy_port_unreachable',
        detail: 'socket_closed'
      });
    });

    let stage = 'greeting';
    let chunks = [];
    sock.on('connect', () => {
      tcpConnected = true;
      sock.write(hasCreds ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));
    });
    sock.on('data', (chunk) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        if (buf[0] !== 0x05) {
          return done({
            ok: false,
            tcpConnected: true,
            proxyReachable: false,
            protocolInvalid: true,
            errorCode: 'proxy_protocol_invalid',
            detail: 'socks5_invalid_version'
          });
        }
        const method = buf[1];
        if (method === 0xff) {
          if (hasCreds) {
            return done({
              ok: false,
              tcpConnected: true,
              proxyReachable: true,
              authFailed: true,
              errorCode: 'proxy_auth_failed',
              detail: 'socks5_auth_method_rejected'
            });
          }
          clearTimeout(timer);
          settled = true;
          try { sock.destroy(); } catch { }
          probeSocks5RequiresAuth(host, port, Math.min(timeoutMs, 1500)).then((requiresAuth) => {
            if (requiresAuth) {
              resolve({
                ok: false,
                tcpConnected: true,
                proxyReachable: true,
                authFailed: true,
                authRequired: true,
                errorCode: 'proxy_auth_required',
                detail: 'socks5_auth_required'
              });
            } else {
              resolve({
                ok: false,
                tcpConnected: true,
                proxyReachable: false,
                protocolInvalid: true,
                errorCode: 'proxy_protocol_invalid',
                detail: 'socks5_greeting_rejected'
              });
            }
          });
          return;
        }
        if (method === 0x02) {
          if (!hasCreds) {
            return done({
              ok: false,
              tcpConnected: true,
              proxyReachable: true,
              authFailed: true,
              authRequired: true,
              errorCode: 'proxy_auth_required',
              detail: 'socks5_auth_required'
            });
          }
          const uBuf = Buffer.from(String(auth.username || ''), 'utf8');
          const pBuf = Buffer.from(String(auth.password || ''), 'utf8');
          if (uBuf.length > 255 || pBuf.length > 255) {
            return done({
              ok: false,
              tcpConnected: true,
              proxyReachable: true,
              authFailed: true,
              errorCode: 'proxy_auth_failed',
              detail: 'socks5_auth_too_long'
            });
          }
          chunks = [buf.subarray(2)];
          stage = 'auth';
          const authPacket = Buffer.concat([
            Buffer.from([0x01, uBuf.length]),
            uBuf,
            Buffer.from([pBuf.length]),
            pBuf
          ]);
          sock.write(authPacket);
          return;
        }
        if (method !== 0x00) {
          return done({
            ok: false,
            tcpConnected: true,
            proxyReachable: false,
            protocolInvalid: true,
            errorCode: 'proxy_protocol_invalid',
            detail: `socks5_method_${method}`
          });
        }
        if (!targetHost) {
          return done({ ok: true, tcpConnected: true, proxyReachable: true, detail: null });
        }
        chunks = [buf.subarray(2)];
        stage = 'connect';
        sendConnectRequest();
        return;
      }
      if (stage === 'auth') {
        if (buf.length < 2) return;
        if (buf[1] !== 0x00) {
          return done({
            ok: false,
            tcpConnected: true,
            proxyReachable: true,
            authFailed: true,
            errorCode: 'proxy_auth_failed',
            detail: 'socks5_auth_failed'
          });
        }
        if (!targetHost) {
          return done({ ok: true, tcpConnected: true, proxyReachable: true, authenticated: true, detail: null });
        }
        chunks = [buf.subarray(2)];
        stage = 'connect';
        sendConnectRequest();
        return;
      }
      if (stage === 'connect') {
        if (buf.length < 4) return;
        if (buf[0] === 0x05 && buf[1] === 0x00) {
          stage = 'http';
          chunks = [];
          sock.write(
            `GET /generate_204 HTTP/1.1\r\nHost: ${targetHost}\r\nConnection: close\r\n\r\n`
          );
          return;
        }
        return done({
          ok: false,
          tcpConnected: true,
          proxyReachable: true,
          upstreamError: true,
          warningCode: 'proxy_upstream_unreachable',
          detail: `socks5_connect_err_${buf[1]}`
        });
      }
      if (stage === 'http') {
        const text = buf.toString('latin1');
        const m = text.match(/^HTTP\/\d\.\d\s+(\d{3})/);
        if (m) {
          const code = Number(m[1]);
          done({
            ok: code >= 200 && code < 400,
            tcpConnected: true,
            proxyReachable: true,
            httpStatus: code,
            detail: `http_${code}`
          });
        }
      }
    });
  });
}

function classifyHttpProxyStatus(statusCode, hasAuth) {
  if (statusCode === 407) {
    return {
      ok: false,
      tcpConnected: true,
      proxyReachable: true,
      authFailed: true,
      authRequired: !hasAuth,
      httpStatus: 407,
      errorCode: hasAuth ? 'proxy_auth_failed' : 'proxy_auth_required',
      error: 'HTTP 407'
    };
  }
  if (statusCode >= 200 && statusCode < 400) {
    return {
      ok: true,
      tcpConnected: true,
      proxyReachable: true,
      httpStatus: statusCode,
      error: null
    };
  }
  return {
    ok: true,
    tcpConnected: true,
    proxyReachable: true,
    upstreamError: true,
    httpStatus: statusCode,
    warningCode: 'proxy_upstream_unreachable',
    error: `HTTP ${statusCode}`
  };
}

const MAX_PROXY_PROBE_RESPONSE_BYTES = 4096;

function probeHttpLikeProxyPort(host, port, options = {}) {
  const useTls = options.useTls === true;
  const allowInsecure = options.allowInsecure === true;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 2500;
  const authHeader = options.authHeader || null;
  const hasAuth = Boolean(authHeader);

  if (!useTls) {
    return new Promise((resolve) => {
      let done = false;
      let tcpConnected = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        resolve(result);
      };
      const headers = authHeader ? { 'Proxy-Authorization': authHeader } : undefined;
      const req = http.request({
        host,
        port,
        method: 'CONNECT',
        path: 'www.google.com:443',
        timeout: timeoutMs,
        headers
      });
      req.on('socket', (sock) => {
        if (sock.readyState === 'open' || sock.connecting === false) {
          tcpConnected = true;
        }
        sock.on('connect', () => {
          tcpConnected = true;
        });
      });
      req.on('connect', (res, socket) => {
        tcpConnected = true;
        try { socket?.destroy(); } catch { }
        req.destroy();
        finish(classifyHttpProxyStatus(Number(res?.statusCode || 200), hasAuth));
      });
      req.on('response', (res) => {
        tcpConnected = true;
        const code = Number(res?.statusCode || 0);
        res.resume();
        req.destroy();
        finish(classifyHttpProxyStatus(code, hasAuth));
      });
      req.on('error', (err) => {
        req.destroy();
        const code = String(err?.code || '');
        if (code.startsWith('HPE_')) {
          finish({
            ok: false,
            tcpConnected,
            proxyReachable: false,
            protocolInvalid: true,
            errorCode: 'proxy_protocol_invalid',
            error: code
          });
          return;
        }
        finish({
          ok: false,
          tcpConnected,
          proxyReachable: false,
          errorCode: 'proxy_port_unreachable',
          error: code || err?.message || 'connect_error'
        });
      });
      req.on('timeout', () => {
        req.destroy();
        if (tcpConnected) {
          finish({
            ok: true,
            tcpConnected: true,
            proxyReachable: true,
            upstreamSlow: true,
            warningCode: 'proxy_upstream_slow',
            error: 'upstream_timeout'
          });
        } else {
          finish({
            ok: false,
            tcpConnected: false,
            proxyReachable: false,
            errorCode: 'proxy_port_unreachable',
            error: 'timeout'
          });
        }
      });
      req.end();
    });
  }

  return new Promise((resolve) => {
    let done = false;
    let tlsEstablished = false;
    let buf = '';
    let receivedBytes = 0;
    const finish = (result) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch { }
      resolve(result);
    };
    const tlsOpts = {
      host,
      port,
      rejectUnauthorized: !allowInsecure,
      timeout: timeoutMs
    };
    if (!net.isIP(host)) tlsOpts.servername = host;
    const sock = tls.connect(tlsOpts, () => {
      tlsEstablished = true;
      const authLine = authHeader ? `Proxy-Authorization: ${authHeader}\r\n` : '';
      sock.write(`CONNECT www.google.com:443 HTTP/1.1\r\nHost: www.google.com:443\r\n${authLine}\r\n`);
    });
    sock.setTimeout(timeoutMs);
    sock.on('data', (chunk) => {
      const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      receivedBytes += chunkBuf.length;
      const currentBytes = Buffer.byteLength(buf, 'utf8');
      const remaining = MAX_PROXY_PROBE_RESPONSE_BYTES - currentBytes;
      if (remaining > 0) {
        buf += chunkBuf.subarray(0, remaining).toString('utf8');
      }
      const headEnd = buf.indexOf('\r\n');
      if (headEnd !== -1) {
        const statusLine = buf.slice(0, headEnd);
        const m = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/i);
        if (m) {
          finish({ ...classifyHttpProxyStatus(Number(m[1]), hasAuth), tlsEstablished: true });
        } else {
          finish({
            ok: false,
            tcpConnected: true,
            tlsEstablished,
            proxyReachable: false,
            protocolInvalid: true,
            errorCode: 'proxy_protocol_invalid',
            error: 'invalid_http_response'
          });
        }
        return;
      }
      if (receivedBytes > MAX_PROXY_PROBE_RESPONSE_BYTES || Buffer.byteLength(buf, 'utf8') >= MAX_PROXY_PROBE_RESPONSE_BYTES) {
        finish({
          ok: false,
          tcpConnected: true,
          tlsEstablished,
          proxyReachable: false,
          protocolInvalid: true,
          errorCode: 'proxy_protocol_invalid',
          error: 'proxy_probe_response_too_large'
        });
      }
    });
    sock.on('timeout', () => {
      if (tlsEstablished) {
        finish({
          ok: true,
          tcpConnected: true,
          tlsEstablished: true,
          proxyReachable: true,
          upstreamSlow: true,
          warningCode: 'proxy_upstream_slow',
          error: 'upstream_timeout'
        });
      } else {
        finish({
          ok: false,
          tcpConnected: false,
          tlsEstablished: false,
          proxyReachable: false,
          tlsFailed: true,
          errorCode: 'proxy_tls_failed',
          error: 'tls_timeout'
        });
      }
    });
    sock.on('error', (err) => {
      const code = String(err?.code || '');
      const isConnectRefused = code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH';
      finish({
        ok: false,
        tcpConnected: false,
        tlsEstablished,
        proxyReachable: false,
        tlsFailed: !tlsEstablished && !isConnectRefused,
        errorCode: (tlsEstablished || isConnectRefused) ? 'proxy_port_unreachable' : 'proxy_tls_failed',
        error: code || err?.message || 'tls_handshake_failed'
      });
    });
    sock.on('close', () => {
      finish({
        ok: false,
        tcpConnected: false,
        tlsEstablished,
        proxyReachable: false,
        tlsFailed: !tlsEstablished,
        protocolInvalid: tlsEstablished,
        errorCode: tlsEstablished ? 'proxy_protocol_invalid' : 'proxy_tls_failed',
        error: 'tls_eof'
      });
    });
  });
}

const PROXY_AUTH_CHROMIUM_UNSUPPORTED_CODE = 'proxy_auth_chromium_unsupported';
const PROXY_AUTH_CHROMIUM_UNSUPPORTED_MSG = '客户端主窗口不支持带用户名和密码的代理地址，界面请求不会走这个代理。建议在代理软件里使用不需要密码的本地端口。';

async function testProxyHealth(proxyUrlStr, options = {}) {
  const {
    redactProxyUrl,
    detectSystemProxy,
    isLanOrPrivateProxyHost,
    markLanProxyHostBlocked,
    getElectronNetModule,
    requestViaElectronNet
  } = require('./meter-proxy');
  const report = {
    configValid: false,
    proxyReachable: false,
    internetReachable: false,
    modelCallVerified: false,
    hasCredentials: false,
    authFailed: false,
    authRequired: false,
    upstreamSlow: false,
    upstreamError: false,
    httpStatus: null,
    normalizedProxyUrl: null,
    endpoint: null,
    protocolMismatch: null,
    suggestedProxyUrl: null,
    detectedSystemProxy: null,
    errorCode: null,
    warningCode: null,
    warningCodes: [],
    error: null,
    warning: null,
    warnings: [],
    testedAt: new Date().toISOString()
  };

  const parsedCheck = parseAndValidateProxyUrl(proxyUrlStr);
  if (!parsedCheck.ok) {
    report.errorCode = parsedCheck.errorCode || 'proxy_url_invalid_format';
    report.error = parsedCheck.error;
    return report;
  }
  const u = new URL(parsedCheck.value);
  const isSocks = parsedCheck.isSocks;
  const isHttpsProxy = u.protocol === 'https:';
  const port = parsedCheck.port;
  const endpoint = `${u.hostname}:${port}`;
  const decodedUser = safeDecodeURIComponent(parsedCheck.username || '');
  const decodedPass = safeDecodeURIComponent(parsedCheck.password || '');
  const secretsToScrub = [parsedCheck.password, decodedPass].filter(Boolean);
  const safeNormalizedUrl = redactProxyUrl(parsedCheck.value) || `${u.protocol}//${endpoint}`;

  report.configValid = true;
  report.normalizedProxyUrl = safeNormalizedUrl;
  report.endpoint = endpoint;

  const probeTimeout = Number.isFinite(options?.timeout) && options.timeout > 0 ? options.timeout : 2500;
  const hasCreds = Boolean(decodedUser || decodedPass);
  report.hasCredentials = hasCreds;
  const authHeader = hasCreds
    ? `Basic ${Buffer.from(`${decodedUser}:${decodedPass}`).toString('base64')}`
    : null;
  const socksAuth = hasCreds ? { username: decodedUser, password: decodedPass } : null;

  const finalizeReachableWarnings = () => {
    if (report.warningCode && !report.warningCodes.includes(report.warningCode)) {
      report.warningCodes.push(report.warningCode);
    }
    if (report.warning && !report.warnings.includes(report.warning)) {
      report.warnings.push(report.warning);
    } else if (report.error && report.warningCode && !report.warnings.includes(report.error)) {
      report.warnings.push(report.error);
    }
    if (hasCreds && report.configValid && report.proxyReachable && !report.authFailed) {
      if (!report.warningCodes.includes(PROXY_AUTH_CHROMIUM_UNSUPPORTED_CODE)) {
        report.warningCodes.push(PROXY_AUTH_CHROMIUM_UNSUPPORTED_CODE);
      }
      if (!report.warnings.includes(PROXY_AUTH_CHROMIUM_UNSUPPORTED_MSG)) {
        report.warnings.push(PROXY_AUTH_CHROMIUM_UNSUPPORTED_MSG);
      }
      if (!report.warningCode) {
        report.warningCode = PROXY_AUTH_CHROMIUM_UNSUPPORTED_CODE;
      }
      report.warning = report.warnings.join(' ');
    }
    return report;
  };

  try {
    let pRes;
    if (isSocks) {
      pRes = await testSocks5Proxy(u.hostname, port, null, 80, probeTimeout, socksAuth);
    } else {
      pRes = await probeHttpLikeProxyPort(u.hostname, port, {
        useTls: isHttpsProxy,
        allowInsecure: options?.allowInsecure === true,
        timeoutMs: probeTimeout,
        authHeader
      });
    }

    if (pRes.authFailed) {
      report.proxyReachable = true;
      report.authFailed = true;
      report.authRequired = Boolean(pRes.authRequired);
      report.httpStatus = pRes.httpStatus || null;
      report.errorCode = pRes.errorCode || (hasCreds ? 'proxy_auth_failed' : 'proxy_auth_required');
      report.error = report.errorCode === 'proxy_auth_required'
        ? `代理 (${endpoint}) 需要用户名和密码认证`
        : `代理 (${endpoint}) 用户名或密码认证失败`;
      return report;
    }

    report.proxyReachable = Boolean(pRes.proxyReachable);
    if (!report.proxyReachable) {
      if (isHttpsProxy) {
        const httpFallbackRes = await probeHttpLikeProxyPort(u.hostname, port, {
          useTls: false,
          timeoutMs: Math.min(probeTimeout, 1800),
          authHeader
        });
        if (httpFallbackRes.proxyReachable) {
          const suggestedUrl = redactProxyUrl(parsedCheck.value.replace(/^https:\/\//i, 'http://')) || `http://${endpoint}`;
          report.protocolMismatch = 'https_to_http';
          report.suggestedProxyUrl = suggestedUrl;
          report.errorCode = 'proxy_https_to_http';
          report.error = `代理端口 (${endpoint}) 使用了 https:// 但 TLS 握手失败，而 http:// 可以连通，建议改为 ${suggestedUrl}`;
          return report;
        }
      }
      if (!pRes.protocolInvalid && isLanOrPrivateProxyHost(u.hostname) && (process.platform === 'darwin' || options?._platform === 'darwin') && getElectronNetModule(options)) {
        try {
          const eRes = await requestViaElectronNet('https://www.gstatic.com/generate_204', {
            method: 'GET',
            timeoutMs: Math.max(probeTimeout, 5000),
            _electronNet: options?._electronNet
          });
          const status = Number(eRes.statusCode || 0);
          eRes.resume();
          if (status >= 200 && status < 400) {
            markLanProxyHostBlocked(u.hostname);
            report.proxyReachable = true;
            report.internetReachable = true;
            report.httpStatus = status;
            report.warningCode = 'macos_lan_proxy_electron_net_fallback';
            report.warning = `macOS 本地网络限制了主进程直连局域网代理 (${endpoint})，已自动通过系统网络栈（Chromium NetworkService）连通。`;
            return finalizeReachableWarnings();
          }
        } catch {}
      }
      const sysProxy = detectSystemProxy();
      const safeSysProxy = sysProxy.detected && sysProxy.proxyUrl ? redactProxyUrl(sysProxy.proxyUrl) : null;
      report.detectedSystemProxy = safeSysProxy;
      const hint = (safeSysProxy && safeSysProxy !== safeNormalizedUrl)
        ? `（检测到当前系统代理为 ${safeSysProxy}，请核对端口是否一致）`
        : '';
      if (pRes.protocolInvalid) {
        report.errorCode = 'proxy_protocol_invalid';
        report.error = `代理端口 (${endpoint}) 协议不匹配，请确认填写的协议与代理软件一致${hint}`;
      } else if (isHttpsProxy && pRes.tlsFailed) {
        report.errorCode = 'proxy_tls_failed';
        const safeErrDetail = sanitizeProxyText(pRes.error || pRes.detail || '', secretsToScrub);
        report.error = `代理端口 (${endpoint}) TLS 握手失败${safeErrDetail ? `（${safeErrDetail}）` : ''}，请确认协议与端口填写正确${hint}`;
      } else {
        report.errorCode = 'proxy_port_unreachable';
        report.error = `本地代理端口 (${endpoint}) 无法连接，请确认代理软件已启动且协议与端口填写正确${hint}`;
      }
      return report;
    }

    if (pRes.upstreamSlow || pRes.upstreamError) {
      report.upstreamSlow = Boolean(pRes.upstreamSlow);
      report.upstreamError = Boolean(pRes.upstreamError);
      report.httpStatus = pRes.httpStatus || null;
      report.warningCode = pRes.warningCode || (pRes.upstreamSlow ? 'proxy_upstream_slow' : 'proxy_upstream_unreachable');
      report.warning = report.upstreamSlow
        ? `代理端口 (${endpoint}) 可连接，但上游节点响应较慢`
        : `代理端口 (${endpoint}) 可连接，但上游节点返回异常${report.httpStatus ? ` (HTTP ${report.httpStatus})` : ''}`;
      if (options?.connectOnly === true) {
        return finalizeReachableWarnings();
      }
      report.internetReachable = false;
      report.errorCode = report.warningCode;
      report.error = report.warning;
      return finalizeReachableWarnings();
    }
  } catch (e) {
    report.errorCode = 'proxy_probe_error';
    report.error = `本地代理端口检测异常: ${sanitizeProxyText(e?.message || String(e), secretsToScrub)}`;
    return report;
  }

  if (options?.connectOnly === true) {
    return finalizeReachableWarnings();
  }

  try {
    let internetOk = false;
    let internetHttpStatus = null;
    if (isSocks) {
      const netRes = await testSocks5Proxy(u.hostname, port, 'www.google.com', 80, 3500, socksAuth);
      internetOk = Boolean(netRes.ok);
      internetHttpStatus = netRes.httpStatus || null;
    } else if (isHttpsProxy) {
      internetOk = await new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(v); } };
        const req = https.request({
          host: u.hostname,
          port,
          method: 'GET',
          path: 'http://www.google.com/generate_204',
          timeout: 3500,
          rejectUnauthorized: false,
          headers: {
            Host: 'www.google.com',
            ...(authHeader ? { 'Proxy-Authorization': authHeader } : {})
          }
        }, (res) => {
          internetHttpStatus = res.statusCode;
          res.resume();
          finish(res.statusCode >= 200 && res.statusCode < 400);
        });
        req.on('error', () => finish(false));
        req.on('timeout', () => { req.destroy(); finish(false); });
        req.end();
      });
    } else {
      internetOk = await new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(v); } };
        const req = http.request({
          host: u.hostname,
          port,
          method: 'GET',
          path: 'http://www.google.com/generate_204',
          timeout: 3500,
          headers: {
            Host: 'www.google.com',
            ...(authHeader ? { 'Proxy-Authorization': authHeader } : {})
          }
        }, (res) => {
          internetHttpStatus = res.statusCode;
          res.resume();
          finish(res.statusCode >= 200 && res.statusCode < 400);
        });
        req.on('error', () => finish(false));
        req.on('timeout', () => { req.destroy(); finish(false); });
        req.end();
      });
    }
    report.internetReachable = internetOk;
    if (internetHttpStatus) report.httpStatus = internetHttpStatus;
    if (!internetOk) {
      report.warningCode = 'proxy_internet_unreachable';
      report.errorCode = 'proxy_internet_unreachable';
      report.error = '代理端口可连接，但外网访问无响应，可能节点异常或未接通公网';
    }
  } catch (e) {
    report.errorCode = 'proxy_internet_test_error';
    report.error = `外网连通性测试异常: ${sanitizeProxyText(e?.message || String(e), secretsToScrub)}`;
  }

  return finalizeReachableWarnings();
}

const LAUNCH_PROXY_STATUS_FILENAME = 'launch-proxy-status.json';

function getLaunchProxyStatusPath(options = {}) {
  if (options && typeof options.statusFile === 'string' && options.statusFile.trim()) {
    return path.resolve(options.statusFile.trim());
  }
  return path.join(resolveModulesStateDir(options), LAUNCH_PROXY_STATUS_FILENAME);
}

function sanitizeLaunchProxyStatus(raw, options = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const { redactProxyUrl } = require('./meter-proxy');
  const rawUrl = typeof raw.proxyUrlRedacted === 'string'
    ? raw.proxyUrlRedacted
    : (typeof raw.proxyUrl === 'string' ? raw.proxyUrl : '');
  const safeUrl = rawUrl ? (redactProxyUrl(rawUrl) || '') : '';
  const safeSuggested = typeof raw.suggestedProxyUrl === 'string' && raw.suggestedProxyUrl
    ? (redactProxyUrl(raw.suggestedProxyUrl) || '')
    : null;
  const ts = Number(raw.ts || 0);
  return {
    ts: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
    bypassed: Boolean(raw.bypassed),
    reason: typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : null,
    proxyUrlRedacted: safeUrl || null,
    suggestedProxyUrl: safeSuggested || null,
    entry: typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim() : null,
    elapsedMs: Number.isFinite(Number(raw.elapsedMs)) ? Math.max(0, Math.round(Number(raw.elapsedMs))) : 0,
    attempts: Number.isFinite(Number(raw.attempts)) ? Math.max(1, Math.round(Number(raw.attempts))) : 1
  };
}

function writeLaunchProxyStatus(status, options = {}) {
  const statusPath = getLaunchProxyStatusPath(options);
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(statusPath)
  ) {
    return { ok: false, blocked: true, path: statusPath };
  }
  const safe = sanitizeLaunchProxyStatus(status, options);
  if (!safe) return { ok: false, path: statusPath };
  const fsImpl = (options && options.fs) ? options.fs : fs;
  const dir = path.dirname(statusPath);
  const baseName = path.basename(statusPath);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);
  try {
    fsImpl.mkdirSync(dir, { recursive: true });
    fsImpl.writeFileSync(tmpPath, JSON.stringify(safe, null, 2) + '\n', 'utf8');
    renameFileWithTransientRetrySync(fsImpl, tmpPath, statusPath, options);
    return { ok: true, path: statusPath, status: safe };
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, path: statusPath, error: err?.message || String(err) };
  }
}

function clearLaunchProxyStatus(options = {}) {
  const statusPath = getLaunchProxyStatusPath(options);
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(statusPath)
  ) {
    return { ok: false, blocked: true };
  }
  try {
    if (fs.existsSync(statusPath)) fs.unlinkSync(statusPath);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function readLaunchProxyStatus(options = {}) {
  const statusPath = getLaunchProxyStatusPath(options);
  let status = null;
  try {
    if (fs.existsSync(statusPath)) {
      const parsed = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      status = sanitizeLaunchProxyStatus(parsed, options);
    }
  } catch {
    status = null;
  }
  if (!status && globalThis.__AG_PROXY_BOOT_INFO__ && globalThis.__AG_PROXY_BOOT_INFO__.bypassed === true) {
    const bootInfo = globalThis.__AG_PROXY_BOOT_INFO__;
    status = sanitizeLaunchProxyStatus({
      ts: Date.parse(bootInfo.recordedAt || '') || Date.now(),
      bypassed: true,
      reason: String(bootInfo.bypassReason || '').trim() || 'proxy_port_unreachable',
      proxyUrlRedacted: bootInfo.bypassedProxyRedacted || null,
      entry: 'standard-main'
    }, options);
  }
  if (!status && String(process.env.AG_METER_PROXY_BYPASSED || '').trim() === '1') {
    status = sanitizeLaunchProxyStatus({
      ts: Date.now(),
      bypassed: true,
      reason: String(process.env.AG_METER_PROXY_BYPASS_REASON || '').trim() || 'proxy_port_unreachable',
      proxyUrlRedacted: String(process.env.AG_METER_PROXY_BYPASS_URL || '').trim() || null,
      entry: String(process.env.AG_METER_PROXY_BYPASS_ENTRY || '').trim() || 'process-env'
    }, options);
  }
  if (!status || !status.bypassed) {
    return { bypassed: false, reason: null, proxyUrlRedacted: null, suggestedProxyUrl: null, ts: status?.ts || null };
  }
  try {
    const cfg = options.modulesConfig || loadModulesConfig(options);
    const pCfg = cfg?.modules?.proxy;
    if (!pCfg || pCfg.enabled !== true) {
      return { bypassed: false, reason: null, proxyUrlRedacted: null, suggestedProxyUrl: null, ts: status.ts };
    }
    if (status.proxyUrlRedacted && pCfg.proxyUrl) {
      const { redactProxyUrl } = require('./meter-proxy');
      const curParsed = parseAndValidateProxyUrl(pCfg.proxyUrl);
      const curRedacted = redactProxyUrl(curParsed.ok ? curParsed.value : pCfg.proxyUrl) || '';
      if (curRedacted && curRedacted !== status.proxyUrlRedacted) {
        return { bypassed: false, reason: null, proxyUrlRedacted: null, suggestedProxyUrl: null, ts: status.ts };
      }
    }
  } catch { }
  return status;
}

async function probeProxyForLaunch(proxyUrlStr, options = {}) {
  const startedAt = Date.now();
  const maxWaitMs = Number.isFinite(Number(options.maxWaitMs)) && Number(options.maxWaitMs) >= 200
    ? Math.min(5000, Math.round(Number(options.maxWaitMs)))
    : 5000;
  const retryIntervalMs = Number.isFinite(Number(options.retryIntervalMs)) && Number(options.retryIntervalMs) >= 50
    ? Math.min(1000, Math.round(Number(options.retryIntervalMs)))
    : 300;
  const perAttemptCapMs = Number.isFinite(Number(options.perAttemptTimeoutMs)) && Number(options.perAttemptTimeoutMs) >= 200
    ? Math.min(2500, Math.round(Number(options.perAttemptTimeoutMs)))
    : 1200;
  const probeFn = typeof options._testProxyHealth === 'function' ? options._testProxyHealth : testProxyHealth;
  const { redactProxyUrl } = require('./meter-proxy');
  const fallbackRedacted = redactProxyUrl(String(proxyUrlStr || '').trim()) || null;

  let attempts = 0;
  let lastReport = null;

  while (true) {
    attempts += 1;
    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(150, maxWaitMs - elapsed);
    const attemptTimeout = Math.min(perAttemptCapMs, remaining);
    lastReport = await probeFn(proxyUrlStr, { timeout: attemptTimeout, connectOnly: true });

    const safeUrl = lastReport?.normalizedProxyUrl || fallbackRedacted;
    const safeSuggested = lastReport?.suggestedProxyUrl ? (redactProxyUrl(lastReport.suggestedProxyUrl) || null) : null;

    if (!lastReport?.configValid) {
      const out = {
        useProxy: false,
        bypassed: true,
        reason: lastReport?.errorCode || 'proxy_url_invalid_format',
        proxyUrlRedacted: safeUrl,
        suggestedProxyUrl: safeSuggested,
        attempts,
        elapsedMs: Date.now() - startedAt,
        entry: options.entry || null
      };
      if (options.statusFile || options.stateDir) writeLaunchProxyStatus({ ...out, ts: Date.now() }, options);
      return out;
    }

    if (lastReport.authFailed || lastReport.authRequired) {
      const out = {
        useProxy: false,
        bypassed: true,
        reason: lastReport.errorCode || (lastReport.authRequired ? 'proxy_auth_required' : 'proxy_auth_failed'),
        proxyUrlRedacted: safeUrl,
        suggestedProxyUrl: safeSuggested,
        attempts,
        elapsedMs: Date.now() - startedAt,
        entry: options.entry || null
      };
      if (options.statusFile || options.stateDir) writeLaunchProxyStatus({ ...out, ts: Date.now() }, options);
      return out;
    }

    if (lastReport.proxyReachable) {
      const out = {
        useProxy: true,
        bypassed: false,
        reason: null,
        proxyUrlRedacted: safeUrl,
        suggestedProxyUrl: null,
        upstreamSlow: Boolean(lastReport.upstreamSlow),
        upstreamError: Boolean(lastReport.upstreamError),
        httpStatus: lastReport.httpStatus || null,
        attempts,
        elapsedMs: Date.now() - startedAt,
        entry: options.entry || null
      };
      if (options.statusFile || options.stateDir) writeLaunchProxyStatus({ ...out, ts: Date.now() }, options);
      return out;
    }

    const errCode = String(lastReport.errorCode || 'proxy_port_unreachable');
    const isDeterministicMismatch = errCode === 'proxy_https_to_http'
      || errCode === 'proxy_tls_failed'
      || errCode === 'proxy_protocol_invalid';
    const nowElapsed = Date.now() - startedAt;
    if (isDeterministicMismatch || nowElapsed + 150 >= maxWaitMs) {
      const out = {
        useProxy: false,
        bypassed: true,
        reason: errCode,
        proxyUrlRedacted: safeUrl,
        suggestedProxyUrl: safeSuggested,
        attempts,
        elapsedMs: nowElapsed,
        entry: options.entry || null
      };
      if (options.statusFile || options.stateDir) writeLaunchProxyStatus({ ...out, ts: Date.now() }, options);
      return out;
    }

    const sleepMs = Math.min(retryIntervalMs, Math.max(50, maxWaitMs - nowElapsed - 100));
    await new Promise((resolve) => setTimeout(resolve, sleepMs));
  }
}

function isInsideMacAppBundlePath(targetPath) {
  return /(?:^|[\\/])[^\\/]+\.app[\\/]Contents(?:[\\/]|$)/i.test(String(targetPath || ''));
}

function resolveFileLockPath(targetPath, options = {}) {
  const rawTarget = String(targetPath || '');
  const resolvedTarget = path.resolve(rawTarget);
  const explicitLockDir = options && typeof options.lockDir === 'string' && options.lockDir.trim()
    ? path.resolve(options.lockDir.trim())
    : '';
  const explicitStateDir = options && typeof options.stateDir === 'string' && options.stateDir.trim()
    ? path.resolve(options.stateDir.trim())
    : '';
  const useExternalDir = Boolean(explicitLockDir || explicitStateDir || isInsideMacAppBundlePath(resolvedTarget));
  if (!useExternalDir) {
    return rawTarget + '.lock';
  }
  let lockDir = explicitLockDir || (explicitStateDir ? path.join(explicitStateDir, 'locks') : path.join(getStateDir(), 'locks'));
  try {
    fs.mkdirSync(lockDir, { recursive: true });
  } catch {
    lockDir = path.join(os.tmpdir(), 'ag-context-meter-locks');
    fs.mkdirSync(lockDir, { recursive: true });
  }
  const keyHash = crypto
    .createHash('sha256')
    .update(resolvedTarget.replace(/\\/g, '/').toLowerCase())
    .digest('hex')
    .slice(0, 16);
  const safeBase = path.basename(resolvedTarget).replace(/[^a-zA-Z0-9._-]/g, '_') || 'target';
  return path.join(lockDir, `${safeBase}-${keyHash}.lock`);
}

function cleanupStaleBundleLockFile(targetPath, options = {}) {
  const legacyLock = String(targetPath || '') + '.lock';
  if (!legacyLock || !isInsideMacAppBundlePath(targetPath)) return false;
  const killFn = (options && typeof options._kill === 'function')
    ? options._kill
    : ((pid, sig) => process.kill(pid, sig));
  try {
    if (!fs.existsSync(legacyLock)) return false;
    const pid = parseInt(fs.readFileSync(legacyLock, 'utf8'), 10);
    let running = false;
    if (pid && !isNaN(pid) && pid !== process.pid) {
      running = true;
      try {
        killFn(pid, 0);
      } catch (err) {
        if (err && err.code === 'EPERM') {
          running = true;
        } else {
          running = false;
        }
      }
    }
    if (!running) {
      fs.unlinkSync(legacyLock);
      return true;
    }
  } catch { }
  return false;
}

const DEFAULT_EMPTY_LOCK_GRACE_MS = 1500;
const DEFAULT_MAX_STALE_LOCK_MS = 300000;
const DEFAULT_LOCK_POLL_MS = 50;
const MAX_READABLE_LOCK_BYTES = 4096;

function parseLockDurationMs(raw, fallback, allowZero = false) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return fallback;
  if (typeof raw === 'string' && !raw.trim()) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  if (allowZero ? n < 0 : n <= 0) return fallback;
  return n;
}

function sleepSyncMs(ms) {
  const waitMs = Math.max(1, Math.round(Number(ms) || 1));
  try {
    if (typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object' && typeof Atomics.wait === 'function') {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
      return;
    }
  } catch { }
  const endWait = Date.now() + waitMs;
  while (Date.now() < endWait) { }
}

function isSameLockFileIdentity(prevStat, nextStat) {
  return Boolean(
    prevStat
    && nextStat
    && nextStat.isFile()
    && nextStat.nlink === 1
    && nextStat.dev === prevStat.dev
    && nextStat.ino === prevStat.ino
    && nextStat.ctimeMs === prevStat.ctimeMs
    && nextStat.size === prevStat.size
  );
}

function unlinkVerifiedLockFile(lockFile, expectedStat, expectedRaw = null) {
  try {
    const now = fs.lstatSync(lockFile);
    if (!isSameLockFileIdentity(expectedStat, now)) return false;
    if (expectedRaw !== null && fs.readFileSync(lockFile, 'utf8') !== expectedRaw) return false;
    fs.unlinkSync(lockFile);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }
}

function removeExitedWriterLock(lockFile, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const emptyGraceMs = parseLockDurationMs(opts.emptyGraceMs, DEFAULT_EMPTY_LOCK_GRACE_MS, true);
  const maxStaleMs = parseLockDurationMs(
    opts.maxStaleMs !== undefined ? opts.maxStaleMs : opts.staleMs,
    DEFAULT_MAX_STALE_LOCK_MS,
    false
  );
  const nowMs = typeof opts._now === 'function' ? Number(opts._now()) : Date.now();
  const killFn = typeof opts._kill === 'function' ? opts._kill : ((pid, sig) => process.kill(pid, sig));
  try {
    const stat = fs.lstatSync(lockFile);
    if (!stat.isFile() || stat.nlink !== 1) return false;
    const lockTimestampMs = Number(stat.mtimeMs) || Number(stat.ctimeMs) || 0;
    const lockAgeMs = Math.max(0, nowMs - lockTimestampMs);

    if (stat.size === 0 || stat.size > MAX_READABLE_LOCK_BYTES) {
      if (lockAgeMs < emptyGraceMs) return false;
      return unlinkVerifiedLockFile(lockFile, stat, stat.size === 0 ? '' : null);
    }

    const raw = fs.readFileSync(lockFile, 'utf8');
    const trimmed = raw.trim();
    const isValidPid = /^[1-9]\d{0,9}$/.test(trimmed) && Number(trimmed) <= 0x7fffffff;
    if (!isValidPid) {
      if (lockAgeMs < emptyGraceMs) return false;
      return unlinkVerifiedLockFile(lockFile, stat, raw);
    }

    const pid = Number(trimmed);
    let pidExited = false;
    try {
      killFn(pid, 0);
    } catch (error) {
      if (error && error.code === 'ESRCH') {
        pidExited = true;
      } else if (error && error.code === 'EPERM') {
        pidExited = false;
      } else {
        if (lockAgeMs < maxStaleMs) return false;
      }
    }

    if (!pidExited && lockAgeMs < maxStaleMs) return false;
    return unlinkVerifiedLockFile(lockFile, stat, raw);
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }
}

function createFileLock(lockFile) {
  const fd = fs.openSync(lockFile, 'wx');
  let owner;
  let released = false;
  const release = () => {
    if (released || !owner) return;
    released = true;
    try {
      const now = fs.lstatSync(lockFile);
      if (isSameLockFileIdentity(owner, now)) {
        fs.unlinkSync(lockFile);
      }
    } catch { }
  };
  try {
    try {
      owner = fs.fstatSync(fd);
      const pid = String(process.pid);
      if (fs.writeSync(fd, pid) !== pid.length) throw new Error('写入互斥锁失败');
      owner = fs.fstatSync(fd);
    } finally {
      try { owner = fs.fstatSync(fd); } catch { }
      fs.closeSync(fd);
    }
  } catch (error) {
    release();
    throw error;
  }
  return { lockFile, release };
}

function acquireFileLock(targetPath, timeoutMs = 6000, options = {}) {
  const opts = (typeof timeoutMs === 'object' && timeoutMs !== null)
    ? timeoutMs
    : ((options && typeof options === 'object') ? options : {});
  const effectiveTimeoutMs = (typeof timeoutMs === 'object' && timeoutMs !== null)
    ? parseLockDurationMs(opts.timeoutMs, 6000, true)
    : parseLockDurationMs(timeoutMs, 6000, true);
  const pollMs = parseLockDurationMs(opts.pollMs, DEFAULT_LOCK_POLL_MS, false);
  const lockFile = resolveFileLockPath(targetPath, opts);
  const start = Date.now();
  let consecutiveReclaims = 0;
  while (true) {
    try {
      return createFileLock(lockFile);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (consecutiveReclaims < 3 && removeExitedWriterLock(lockFile, opts)) {
        consecutiveReclaims += 1;
        continue;
      }
      const elapsed = Date.now() - start;
      if (elapsed >= effectiveTimeoutMs) {
        throw new Error(`获取目标文件互斥锁超时 (${lockFile})：当前有其他安装或卸载任务正在操作该目标。`);
      }
      consecutiveReclaims = 0;
      const waitMs = Math.min(pollMs, Math.max(1, effectiveTimeoutMs - elapsed));
      sleepSyncMs(waitMs);
    }
  }
}

const diskModulesCache = new Map();

function invalidateDiskModulesCache(customPath = null) {
  if (!customPath) {
    diskModulesCache.clear();
    return;
  }
  diskModulesCache.delete(path.resolve(String(customPath)));
}

function inspectDiskModules(customPath = null, options = {}) {
  const { findAsarPath, builtinAsar, loadAsarEngine, getRawFs } = require('./asar-engine');
  const { TAGS } = require('./modular-installer');
  const rawFs = typeof getRawFs === 'function' ? getRawFs() : fs;
  let asarPath = null;
  try { asarPath = findAsarPath(customPath); } catch { }
  if ((!asarPath || !rawFs.existsSync(asarPath)) && !customPath) {
    try {
      const manifestPath = path.join(resolveModulesStateDir(options), 'installation.json');
      if (rawFs.existsSync(manifestPath)) {
        const m = JSON.parse(rawFs.readFileSync(manifestPath, 'utf8'));
        const recPath = m && (m.installed || m.targetPath);
        if (typeof recPath === 'string' && recPath.trim() && rawFs.existsSync(recPath.trim())) {
          asarPath = recPath.trim();
        }
      }
    } catch { }
  }
  if (!asarPath || !rawFs.existsSync(asarPath)) {
    return {
      found: false,
      asarPath: null,
      meter: false,
      meterReady: false,
      chinese: false,
      chineseReady: false,
      chineseStatus: 'unknown',
      chineseReason: '未找到 Antigravity 宿主 app.asar',
      proxy: false,
      proxyReady: false,
      proxyStatus: 'unknown',
      proxyReason: '未找到 Antigravity 宿主 app.asar'
    };
  }

  const useCache = !options._asar && !options._builtinAsar && options.forceRefresh !== true;
  const cacheKey = path.resolve(asarPath);
  let statSig = null;
  if (useCache) {
    try {
      const st = rawFs.statSync(asarPath);
      statSig = `${st.size}:${st.mtimeMs}`;
      const hit = diskModulesCache.get(cacheKey);
      if (hit && hit.statSig === statSig) {
        return { ...hit.result };
      }
    } catch { }
  }

  let utilsStr = '';
  let preloadStr = '';
  let entries = [];
  try {
    const asar = options._asar || loadAsarEngine();
    const primaryAsar = options._builtinAsar || builtinAsar;
    try {
      utilsStr = primaryAsar.extractFile(asarPath, 'dist/utils.js').toString('utf8');
    } catch {
      utilsStr = asar.extractFile(asarPath, 'dist/utils.js').toString('utf8');
    }
    try {
      preloadStr = primaryAsar.extractFile(asarPath, 'dist/preload.js').toString('utf8');
    } catch {
      preloadStr = asar.extractFile(asarPath, 'dist/preload.js').toString('utf8');
    }
    try {
      entries = primaryAsar.listPackage(asarPath);
    } catch {
      entries = asar.listPackage(asarPath);
    }
  } catch (e) {
    return {
      found: false,
      asarPath,
      meter: false,
      meterReady: false,
      chinese: false,
      chineseReady: false,
      chineseStatus: 'unknown',
      chineseReason: '读取或解构 ASAR 归档异常: ' + e.message,
      proxy: false,
      proxyReady: false,
      proxyStatus: 'unknown',
      proxyReason: '读取或解构 ASAR 归档异常: ' + e.message
    };
  }

  const normalizedEntries = new Set(
    (Array.isArray(entries) ? entries : []).map(item => {
      const clean = String(item || '').replace(/\\/g, '/').replace(/^\/+/, '');
      return clean ? '/' + clean : '';
    }).filter(Boolean)
  );

  const meterInjected = utilsStr.includes(TAGS.METER_UTILS_START) || utilsStr.includes('installContextMeter');
  const meterPreload = preloadStr.includes(TAGS.METER_PRELOAD_START) || preloadStr.includes('contextMeterAPI');
  const meterFilesOk = normalizedEntries.has('/dist/meter-main.js') && normalizedEntries.has('/dist/meter-core.js');
  const meterReady = meterInjected && meterPreload && meterFilesOk;

  const chineseHasTags = preloadStr.includes(TAGS.CHINESE_START) && preloadStr.includes(TAGS.CHINESE_END);
  let chineseStatus = 'not_injected';
  let chineseReady = false;
  let chineseReason = null;

  if (!chineseHasTags) {
    chineseStatus = 'not_injected';
    chineseReady = false;
    chineseReason = '磁盘尚未注入汉化脚本代码';
  } else {
    const hasDictData = preloadStr.includes('__AGY_I18N_DATA__') && preloadStr.includes('_dictData');
    const hasRuntimeEngine = preloadStr.includes('createI18nEngine') || preloadStr.includes('translateSingleUnit') || preloadStr.includes('MutationObserver');
    const hasGateLogic = (
      preloadStr.includes('chinese.enabled === false')
      || (preloadStr.includes('_ch.enabled === true') && preloadStr.includes('!_i18nConfig.enabled'))
    ) && preloadStr.includes('modules.json');

    const dictStartIdx = preloadStr.indexOf('_dictData');
    let dictNonEmpty = false;
    if (dictStartIdx >= 0) {
      const afterDict = preloadStr.slice(dictStartIdx, dictStartIdx + 500000);
      const eqIdx = afterDict.indexOf('{');
      const endWinIdx = afterDict.indexOf('window.__AGY_I18N_CONFIG__');
      const sliceLen = endWinIdx > eqIdx ? (endWinIdx - eqIdx) : (eqIdx >= 0 ? afterDict.length - eqIdx : 0);
      if (eqIdx >= 0 && sliceLen > 500 && afterDict.slice(eqIdx, eqIdx + Math.min(sliceLen, 2000)).includes('"')) {
        dictNonEmpty = true;
      }
    }
    if (!dictNonEmpty && normalizedEntries.has('/dist/i18n/zh-CN.json')) {
      dictNonEmpty = true;
    }

    if (!hasDictData || !dictNonEmpty) {
      chineseStatus = 'missing_resources';
      chineseReady = false;
      chineseReason = '磁盘已注入汉化标记，但汉化词库字典数据缺失或为空，无法实际生效';
    } else if (!hasRuntimeEngine) {
      chineseStatus = 'missing_resources';
      chineseReady = false;
      chineseReason = '磁盘已注入汉化标记，但汉化运行时引擎核心执行逻辑缺失';
    } else if (!hasGateLogic) {
      chineseStatus = 'missing_gate';
      chineseReady = false;
      chineseReason = '磁盘汉化代码缺少运行时配置门禁或有效配置路径，无法通过配置中心安全动态切换';
    } else {
      chineseStatus = 'ready';
      chineseReady = true;
      chineseReason = null;
    }
  }

  const proxyHasTags = utilsStr.includes(TAGS.PROXY_START) && utilsStr.includes(TAGS.PROXY_END);
  let proxyStatus = 'not_injected';
  let proxyReady = false;
  let proxyReason = null;

  if (!proxyHasTags) {
    proxyStatus = 'not_injected';
    proxyReady = false;
    proxyReason = '磁盘尚未注入免 TUN 代理拦截代码';
  } else {
    const hasProxyDynamicRead = utilsStr.includes('modules.json') && utilsStr.includes('_cfgCandidates') && utilsStr.includes('_proxyUrl = null');
    const hasProxySet = utilsStr.includes('setProxy') || utilsStr.includes('HTTP_PROXY');
    if (hasProxyDynamicRead && hasProxySet) {
      proxyStatus = 'ready';
      proxyReady = true;
      proxyReason = null;
    } else {
      proxyStatus = 'unknown';
      proxyReady = false;
      proxyReason = '磁盘代理代码不完整，缺少动态配置读取或 Electron session 代理拦截实现';
    }
  }

  const result = {
    found: true,
    asarPath,
    meter: meterInjected,
    meterReady,
    chinese: chineseHasTags,
    chineseReady,
    chineseGate: chineseStatus === 'ready',
    chineseStatus,
    chineseReason,
    proxy: proxyHasTags,
    proxyReady,
    proxyStatus,
    proxyReason
  };
  if (useCache && statSig) {
    diskModulesCache.set(cacheKey, { statSig, result });
  }
  return result;
}

const _hostCoreBuildCache = new Map();

function resolveCoreFileForHash(root, filename) {
  const direct = path.join(root, filename);
  if (fs.existsSync(direct)) return direct;
  const inLib = path.join(root, 'lib', filename);
  if (fs.existsSync(inLib)) return inLib;
  const inParent = path.join(root, '..', filename);
  if (fs.existsSync(inParent)) return inParent;
  return null;
}

function getHostCoreBuildId(baseDir = null) {
  try {
    const defaultRoot = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
      ? path.resolve(__dirname, '..')
      : __dirname;
    const root = baseDir || defaultRoot;
    const files = ['cli.js', 'install.js', 'restore.js', 'live-host.js', 'live-i18n.js', 'host-recovery.js', 'local-api.js', 'meter-collector.js', 'meter-storage.js', 'model-pricing.js', 'meter-quota-autostart.js', 'meter-proxy.js', 'meter-cli-launcher.js', 'meter-context-unlock.js', 'meter-enhance.js', 'meter-task-quota.js', 'meter-quota-ledger.js', 'macos-binary-utils.js', 'modules-config.js', 'asar-engine.js', 'package.json', 'meter-workspace-fs.js', 'meter-media-preview.js'];
    const statParts = [];
    const existingPaths = [];
    for (const f of files) {
      const p = resolveCoreFileForHash(root, f);
      if (!p) continue;
      try {
        const st = fs.statSync(p);
        statParts.push(`${f}:${st.size}:${st.mtimeMs}`);
        existingPaths.push([f, p]);
      } catch { }
    }
    const statSig = statParts.join('|');
    const cached = _hostCoreBuildCache.get(root);
    if (cached && cached.statSig === statSig) return cached.hash;

    const h = crypto.createHash('sha256');
    for (const [f, p] of existingPaths) {
      h.update(f + ':').update(fs.readFileSync(p));
    }
    const hash = h.digest('hex').slice(0, 12);
    _hostCoreBuildCache.set(root, { statSig, hash });
    return hash;
  } catch {
    return null;
  }
}

module.exports = {
  SCHEMA_VERSION,
  PROJECT_VERSION,
  DISPLAY_VERSION,
  DEFAULT_CONFIG,
  normalizeBrandTitle,
  normalizeClientLanguage,
  parseAndValidateProxyUrl,
  getModulesConfigPath,
  validateModulesSchema,
  loadModulesConfig,
  saveModulesConfig,
  getModulesConfigCacheStats,
  clearModulesConfigCacheForTest,
  detectAndMigrateLegacyConfigs,
  MAX_PROXY_PROBE_RESPONSE_BYTES,
  probeHttpLikeProxyPort,
  testProxyHealth,
  probeProxyForLaunch,
  getLaunchProxyStatusPath,
  writeLaunchProxyStatus,
  readLaunchProxyStatus,
  clearLaunchProxyStatus,
  DEFAULT_EMPTY_LOCK_GRACE_MS,
  DEFAULT_MAX_STALE_LOCK_MS,
  isSameLockFileIdentity,
  createFileLock,
  removeExitedWriterLock,
  acquireFileLock,
  resolveFileLockPath,
  cleanupStaleBundleLockFile,
  isInsideMacAppBundlePath,
  inspectDiskModules,
  invalidateDiskModulesCache,
  getHostCoreBuildId
};
