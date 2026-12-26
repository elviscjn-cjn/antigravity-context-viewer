'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { getStateDir, getAppDataDir, isIsolatedTestPath } = require('./asar-engine');
const { discoverAntigravityCdp, createCdpClient } = require('./local-api');
const {
  loadModulesConfig,
  normalizeBrandTitle,
  normalizeClientLanguage
} = require('./modules-config');

const BUNDLE_CACHE_LIMIT = 16;
const ASSET_CACHE_LIMIT = 32;
const VERIFIED_TARGET_CACHE_LIMIT = 64;
const DEFAULT_VERIFIED_TARGET_TTL_MS = 1500;
const RUNTIME_I18N_IDLE_RELEASE_MS = 30000;
const DEFAULT_PROBE_CONCURRENCY = 4;
const MAX_PROBE_CONCURRENCY = 16;
const bundleCache = new Map();
const assetFileCache = new Map();
const verifiedTargetCache = new Map();
let runtimeI18nLastBundleAccessAt = 0;
let runtimeI18nIdleReleaseTimer = null;
const runtimeI18nCacheStats = {
  bundleHits: 0,
  bundleMisses: 0,
  assetStatHits: 0,
  assetReads: 0,
  evictions: 0,
  targetMemoHits: 0,
  targetMemoMisses: 0,
  targetMemoInvalidations: 0
};

function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet(map, key, val, limit) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
    runtimeI18nCacheStats.evictions++;
  }
}

function cancelRuntimeI18nIdleReleaseTimer() {
  if (runtimeI18nIdleReleaseTimer) {
    clearTimeout(runtimeI18nIdleReleaseTimer);
    runtimeI18nIdleReleaseTimer = null;
  }
}

function trimRuntimeI18nCaches() {
  cancelRuntimeI18nIdleReleaseTimer();
  const releasedCount = assetFileCache.size + bundleCache.size;
  assetFileCache.clear();
  bundleCache.clear();
  return releasedCount;
}

function touchRuntimeI18nBundleActivity(idleMs = RUNTIME_I18N_IDLE_RELEASE_MS) {
  const resolvedIdleMs = Number.isFinite(Number(idleMs)) && Number(idleMs) > 0
    ? Math.max(10, Math.floor(Number(idleMs)))
    : RUNTIME_I18N_IDLE_RELEASE_MS;
  runtimeI18nLastBundleAccessAt = Date.now();
  cancelRuntimeI18nIdleReleaseTimer();
  runtimeI18nIdleReleaseTimer = setTimeout(() => {
    runtimeI18nIdleReleaseTimer = null;
    const elapsed = Date.now() - runtimeI18nLastBundleAccessAt;
    if (elapsed >= resolvedIdleMs) {
      assetFileCache.clear();
      bundleCache.clear();
    } else {
      touchRuntimeI18nBundleActivity(resolvedIdleMs - elapsed);
    }
  }, resolvedIdleMs);
  if (typeof runtimeI18nIdleReleaseTimer.unref === 'function') {
    runtimeI18nIdleReleaseTimer.unref();
  }
}

function getRuntimeI18nCacheStats() {
  return {
    bundleSize: bundleCache.size,
    bundleCacheSize: bundleCache.size,
    bundleLimit: BUNDLE_CACHE_LIMIT,
    assetSize: assetFileCache.size,
    assetCacheSize: assetFileCache.size,
    assetLimit: ASSET_CACHE_LIMIT,
    verifiedTargetSize: verifiedTargetCache.size,
    verifiedTargetLimit: VERIFIED_TARGET_CACHE_LIMIT,
    defaultVerifiedTargetTtlMs: DEFAULT_VERIFIED_TARGET_TTL_MS,
    idleReleaseMs: RUNTIME_I18N_IDLE_RELEASE_MS,
    hasIdleReleaseTimer: Boolean(runtimeI18nIdleReleaseTimer),
    ...runtimeI18nCacheStats
  };
}

function clearRuntimeI18nCacheForTest() {
  cancelRuntimeI18nIdleReleaseTimer();
  runtimeI18nLastBundleAccessAt = 0;
  bundleCache.clear();
  assetFileCache.clear();
  verifiedTargetCache.clear();
  runtimeI18nCacheStats.bundleHits = 0;
  runtimeI18nCacheStats.bundleMisses = 0;
  runtimeI18nCacheStats.assetStatHits = 0;
  runtimeI18nCacheStats.assetReads = 0;
  runtimeI18nCacheStats.evictions = 0;
  runtimeI18nCacheStats.targetMemoHits = 0;
  runtimeI18nCacheStats.targetMemoMisses = 0;
  runtimeI18nCacheStats.targetMemoInvalidations = 0;
}

const closedCdpClients = new WeakSet();

function isIgnoredCdpTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('about:') ||
    lower.startsWith('devtools:') ||
    lower.startsWith('chrome-devtools:')
  ) {
    return true;
  }
  return lower.includes('agy-loading.invalid');
}

function isIgnoredCdpPageTarget(target) {
  if (!target || typeof target !== 'object') return true;
  const rawType = typeof target.type === 'string' ? target.type.trim().toLowerCase() : '';
  if (rawType && rawType !== 'page' && rawType !== 'iframe') return true;
  return isIgnoredCdpTargetUrl(target.url);
}

function safeCloseCdpClient(client) {
  if (!client || typeof client !== 'object') return;
  if (closedCdpClients.has(client)) return;
  closedCdpClients.add(client);
  if (typeof client.close === 'function') {
    try {
      const res = client.close();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {}
    return;
  }
  if (client.ws && typeof client.ws.close === 'function') {
    try {
      const res = client.ws.close();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {}
  }
}

function resolvePositiveTimeoutMs(value, fallbackMs) {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.max(20, Math.floor(n));
  return fallbackMs;
}

async function openCdpClientWithTimeout(clientFactory, wsUrl, timeoutMs) {
  if (!isLoopbackWsUrl(wsUrl)) {
    return Promise.reject(new Error('仅允许连接本机回环 CDP WebSocket 地址'));
  }
  const effectiveTimeout = resolvePositiveTimeoutMs(timeoutMs, 5000);
  let timedOut = false;
  let timer = null;
  let connectPromise;
  try {
    connectPromise = Promise.resolve(clientFactory(wsUrl, { timeoutMs: effectiveTimeout }));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  connectPromise.then((lateClient) => {
    if (timedOut) safeCloseCdpClient(lateClient);
  }, () => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`CDP connect timeout (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      connectPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function evaluateCdpValueWithTimeout(client, expression, timeoutMs, label = 'evaluate') {
  const effectiveTimeout = resolvePositiveTimeoutMs(timeoutMs, 5000);
  let timer = null;
  let evalPromise;
  try {
    evalPromise = Promise.resolve(client.evaluateValue(expression, { timeoutMs: effectiveTimeout }));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  evalPromise.catch(() => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        safeCloseCdpClient(client);
        reject(new Error(`CDP ${label} timeout (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      evalPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

function callCdpMethodWithGuardTimeout(client, method, params, timeoutMs) {
  const effectiveTimeout = resolvePositiveTimeoutMs(timeoutMs, 3500);
  let timer = null;
  let timedOut = false;
  let callPromise;
  try {
    callPromise = Promise.resolve(client.call(method, params, effectiveTimeout));
  } catch (syncErr) {
    return { promise: Promise.reject(syncErr), didTimeout: () => false, rawPromise: null };
  }
  callPromise.catch(() => {});
  const guarded = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      const err = new Error(`CDP call timeout: ${method} (${effectiveTimeout}ms)`);
      err.code = 'CDP_CALL_TIMEOUT';
      reject(err);
    }, effectiveTimeout);
    if (typeof timer.unref === 'function') timer.unref();
    callPromise.then(resolve, reject);
  }).finally(() => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  });
  return { promise: guarded, didTimeout: () => timedOut, rawPromise: callPromise };
}

async function evaluateCdpInContextWithTimeout(client, expression, contextId, timeoutMs, label = 'evaluate-isolated') {
  if (!client || typeof client.call !== 'function' || !Number.isInteger(contextId)) {
    return null;
  }
  const effectiveTimeout = resolvePositiveTimeoutMs(timeoutMs, 5000);
  const guarded = callCdpMethodWithGuardTimeout(client, 'Runtime.evaluate', {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true
  }, effectiveTimeout);
  const res = await guarded.promise;
  if (!res || res.exceptionDetails) {
    return null;
  }
  return res.result ? res.result.value : undefined;
}

async function withIsolatedExecutionContexts(client, timeoutMs, workerFn) {
  if (!client || typeof client.call !== 'function' || typeof client.onEvent !== 'function') {
    return workerFn([]);
  }
  const effectiveTimeout = resolvePositiveTimeoutMs(timeoutMs, 3500);
  const disableTimeout = Math.min(effectiveTimeout, 1500);
  const isolatedIds = [];
  const seen = new Set();
  let unsubscribed = false;
  let off = null;
  const onExecutionContextCreated = (msg) => {
    if (unsubscribed || !msg || msg.method !== 'Runtime.executionContextCreated') return;
    const ctx = msg.params && msg.params.context;
    const aux = ctx && ctx.auxData;
    if (ctx && Number.isInteger(ctx.id) && aux && aux.type === 'isolated' && !seen.has(ctx.id)) {
      seen.add(ctx.id);
      isolatedIds.push(ctx.id);
    }
  };
  const unsubscribe = () => {
    if (unsubscribed) return;
    unsubscribed = true;
    try {
      if (typeof off === 'function') {
        off();
      } else if (off && typeof off.dispose === 'function') {
        off.dispose();
      } else if (typeof client.offEvent === 'function') {
        client.offEvent(onExecutionContextCreated);
      } else if (typeof client.removeListener === 'function') {
        client.removeListener('event', onExecutionContextCreated);
      }
    } catch {}
  };
  const isClientClosed = () => Boolean(
    (typeof client.isClosed === 'function' && client.isClosed()) ||
    (client.ws && typeof client.ws.isClosed === 'function' && client.ws.isClosed())
  );
  let disableSent = false;
  const sendRuntimeDisableOnce = (allowRepeat = false) => {
    if ((disableSent && !allowRepeat) || isClientClosed()) return;
    disableSent = true;
    try {
      const p = client.call('Runtime.disable', {}, disableTimeout);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  };

  let enableAttempted = false;
  try {
    off = client.onEvent(onExecutionContextCreated);
    enableAttempted = true;
    const enableGuard = callCdpMethodWithGuardTimeout(client, 'Runtime.enable', {}, effectiveTimeout);
    try {
      await enableGuard.promise;
    } catch {
      unsubscribe();
      if (enableGuard.didTimeout() && enableGuard.rawPromise) {
        enableGuard.rawPromise.then(() => {
          sendRuntimeDisableOnce(true);
        }, () => {});
      }
      sendRuntimeDisableOnce();
      return await workerFn([]);
    }
    unsubscribe();
    return await workerFn(isolatedIds);
  } finally {
    unsubscribe();
    if (enableAttempted) {
      sendRuntimeDisableOnce();
    }
  }
}

async function disposeIsolatedPreloadI18nContexts(client, chineseConfig, timeoutMs) {
  const brandTitle = chineseConfig && typeof chineseConfig.brandTitle === 'string'
    ? chineseConfig.brandTitle
    : 'english';
  return withIsolatedExecutionContexts(client, timeoutMs, async (isolatedIds) => {
    if (!Array.isArray(isolatedIds) || isolatedIds.length === 0) {
      return { checkedCount: 0, activeCount: 0, disposedCount: 0, reloadRequired: false };
    }
    let activeCount = 0;
    let disposedCount = 0;
    let reloadRequired = false;
    const expr = `(() => {
      const init = Boolean(window.__AGY_I18N_INITIALIZED__);
      if (!init) return { active: false };
      const hasHot = typeof window.__AGY_I18N_HOT_UPDATE__ === 'function';
      const hasDispose = typeof window.__AGY_I18N_DISPOSE__ === 'function';
      if (!hasHot && !hasDispose) {
        return { active: true, disposed: false, reloadRequired: true };
      }
      const offCfg = {
        enabled: false,
        language: 'en',
        brandTitle: ${JSON.stringify(brandTitle)},
        shouldInject: false
      };
      try {
        if (hasHot) window.__AGY_I18N_HOT_UPDATE__(null, offCfg);
      } catch (e) {}
      try {
        if (window.__AGY_I18N_CONFIG__) window.__AGY_I18N_CONFIG__.enabled = false;
        if (window.__AGY_CHINESE_CONFIG__) window.__AGY_CHINESE_CONFIG__.enabled = false;
      } catch (e) {}
      try {
        if (hasDispose) window.__AGY_I18N_DISPOSE__();
      } catch (e) {}
      try {
        window.__AGY_I18N_INITIALIZED__ = false;
        window.__AGY_RUNTIME_I18N_META__ = null;
      } catch (e) {}
      return { active: true, disposed: true, reloadRequired: false };
    })()`;
    for (const ctxId of isolatedIds) {
      let res = null;
      try {
        res = await evaluateCdpInContextWithTimeout(client, expr, ctxId, timeoutMs, 'dispose-isolated');
      } catch {
        res = null;
      }
      if (!res || !res.active) continue;
      activeCount += 1;
      if (res.reloadRequired) {
        reloadRequired = true;
      } else if (res.disposed) {
        disposedCount += 1;
      }
    }
    return { checkedCount: isolatedIds.length, activeCount, disposedCount, reloadRequired };
  });
}

async function probeIsolatedPreloadI18nContext(client, timeoutMs) {
  return withIsolatedExecutionContexts(client, timeoutMs, async (isolatedIds) => {
    if (!Array.isArray(isolatedIds) || isolatedIds.length === 0) return null;
    const expr = `(() => {
      const init = Boolean(window.__AGY_I18N_INITIALIZED__);
      if (!init) return null;
      const cfg = window.__AGY_I18N_CONFIG__ || null;
      return {
        i18nActive: true,
        chineseActive: Boolean(!cfg || (cfg.enabled !== false && cfg.language !== 'en')),
        mode: window.__AGY_RUNTIME_I18N_META__?.mode || 'preload-isolated',
        buildHash: window.__AGY_RUNTIME_I18N_META__?.buildHash || null,
        configSig: window.__AGY_RUNTIME_I18N_META__?.configSig || null,
        dictEntries: window.__AGY_RUNTIME_I18N_META__?.dictEntries || null
      };
    })()`;
    for (const ctxId of isolatedIds) {
      let res = null;
      try {
        res = await evaluateCdpInContextWithTimeout(client, expr, ctxId, timeoutMs, 'probe-isolated');
      } catch {
        res = null;
      }
      if (res && res.i18nActive) return res;
    }
    return null;
  });
}

function buildVerifiedTargetKey(target) {
  const ws = typeof target?.webSocketDebuggerUrl === 'string' ? target.webSocketDebuggerUrl.trim() : '';
  const id = target?.id ? String(target.id) : '';
  const type = target?.type ? String(target.type) : '';
  return `${ws}|${id}|${type}`;
}

function resolveVerifiedTargetTtlMs(options = {}) {
  if (options.force === true) return 0;
  if (typeof options.verifiedTargetTtlMs === 'number' && Number.isFinite(options.verifiedTargetTtlMs)) {
    return Math.max(0, options.verifiedTargetTtlMs);
  }
  if (options.useVerifiedTargetCache === true) {
    return DEFAULT_VERIFIED_TARGET_TTL_MS;
  }
  return 0;
}

function invalidateVerifiedTarget(target) {
  const key = buildVerifiedTargetKey(target);
  if (verifiedTargetCache.delete(key)) {
    runtimeI18nCacheStats.targetMemoInvalidations++;
  }
}

function extractTargetOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.origin && u.origin !== 'null') {
      return u.origin.toLowerCase();
    }
    if (u.protocol === 'plugin:' && u.host) {
      return `${u.protocol}//${u.host}`.toLowerCase();
    }
    if (u.protocol === 'file:') {
      return sanitizeTargetUrl(trimmed);
    }
    if (u.host) {
      return `${u.protocol}//${u.host}`.toLowerCase();
    }
    return sanitizeTargetUrl(trimmed);
  } catch {
    return sanitizeTargetUrl(trimmed);
  }
}

function isSameTargetOrigin(cached, targetOrigin, rawUrl) {
  if (!cached) return false;
  const cachedOrigin = typeof cached.origin === 'string'
    ? cached.origin
    : extractTargetOrigin(cached.rawUrl);
  if (cachedOrigin && targetOrigin) {
    return cachedOrigin === targetOrigin;
  }
  return cachedOrigin === targetOrigin && cached.rawUrl === rawUrl;
}

function recordVerifiedTarget(target, cleanUrl, meta) {
  const key = buildVerifiedTargetKey(target);
  const existing = verifiedTargetCache.get(key);
  const rawUrl = typeof target?.url === 'string' ? target.url : '';
  const origin = extractTargetOrigin(rawUrl);
  const nowMs = Date.now();
  const sameOrigin = Boolean(existing && isSameTargetOrigin(existing, origin, rawUrl));
  const sameSignature = Boolean(
    existing &&
    existing.buildHash === (meta.buildHash || null) &&
    existing.configSig === (meta.configSig || null)
  );
  const nextEntry = {
    id: target?.id || null,
    type: target?.type || null,
    rawUrl,
    cleanUrl,
    origin,
    buildHash: meta.buildHash || null,
    configSig: meta.configSig || null,
    aliveMarker: meta.aliveMarker !== false,
    contextMeterActive: Boolean(meta.contextMeterActive),
    verifiedAt: nowMs,
    probeSnap: sameOrigin && sameSignature
      ? existing.probeSnap
      : null,
    probedAt: sameOrigin && sameSignature
      ? existing.probedAt
      : 0,
    probedConfigSig: sameOrigin && sameSignature
      ? (existing.probedConfigSig || null)
      : null
  };
  lruSet(verifiedTargetCache, key, nextEntry, VERIFIED_TARGET_CACHE_LIMIT);
}

const DEFAULT_BUILTIN_PLUGIN_PREFIXES = [
  'plugin://swarm/',
  'plugin://swarm--',
  'plugin://antigravity/',
  'plugin://antigravity--',
  'plugin://agy/',
  'plugin://agy--',
  'plugin://google-antigravity/',
  'plugin://google-antigravity--',
  'plugin://builtin/',
  'plugin://builtin--'
];

function resolveBundledAssetPath(candidates) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function isAllowedPluginIframeUrl(url, options = {}) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  if (!lower.startsWith('plugin://')) return false;
  if (options.includeAllPluginIframes === true) return true;
  const allowlist = Array.isArray(options.pluginIframeAllowlist) && options.pluginIframeAllowlist.length > 0
    ? options.pluginIframeAllowlist
    : DEFAULT_BUILTIN_PLUGIN_PREFIXES;
  return allowlist.some(rule => {
    if (!rule) return false;
    if (rule instanceof RegExp) return rule.test(url);
    return lower.startsWith(String(rule).trim().toLowerCase());
  });
}

function sanitizeTargetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return `${u.origin}${u.pathname}`;
    }
    if (u.protocol === 'plugin:') {
      return rawUrl.split(/[?#]/)[0];
    }
    return rawUrl.split(/[?#]/)[0];
  } catch {
    return String(rawUrl).split(/[?#]/)[0];
  }
}

function shouldBlockTestCdpAccess(options = {}) {
  const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
  if (!isTestEnv) return false;
  const hasExplicitTestTarget = Boolean(
    options.port ||
    options.appDataDir ||
    options._discoverCdp ||
    isIsolatedTestPath(getAppDataDir(options))
  );
  return !hasExplicitTestTarget;
}

function resolveRuntimeChineseConfig(options = {}) {
  const cfg = options.modulesConfig || loadModulesConfig({ stateDir: options.stateDir });
  const stored = cfg?.modules?.chinese || {};

  const hasExplicitEnable = typeof options.enabled === 'boolean';
  const language = options.language !== undefined
    ? normalizeClientLanguage(options.language, hasExplicitEnable ? options.enabled : true)
    : hasExplicitEnable
      ? (options.enabled
          ? normalizeClientLanguage(stored.language === 'en' ? '' : stored.language, true)
          : 'en')
      : normalizeClientLanguage(stored.language, stored.enabled);
  const enabled = hasExplicitEnable
    ? (options.enabled && language !== 'en')
    : Boolean(stored.enabled && language !== 'en');
  const brandTitle = options.brandTitle !== undefined
    ? normalizeBrandTitle(options.brandTitle)
    : normalizeBrandTitle(stored.brandTitle);

  return {
    enabled,
    language: enabled ? 'zh-CN' : 'en',
    brandTitle,
    shouldInject: Boolean(enabled || brandTitle !== 'english')
  };
}

function buildConfigSignature(chineseConfig) {
  const enabled = chineseConfig?.enabled === true && chineseConfig?.language !== 'en';
  const lang = enabled ? 'zh-CN' : 'en';
  const brand = normalizeBrandTitle(chineseConfig?.brandTitle);
  return `${enabled ? 1 : 0}:${lang}:${brand}`;
}

function buildEmptyRuntimeI18nProbe(options = {}) {
  const cfg = options.chineseConfig || resolveRuntimeChineseConfig({
    ...options,
    stateDir: options.stateDir || getStateDir()
  });
  return {
    configEnabled: cfg.enabled,
    language: cfg.language,
    brandTitle: cfg.brandTitle,
    cdpPort: null,
    activeTargets: 0,
    chineseActiveTargets: 0,
    totalTargets: 0,
    targets: []
  };
}

function buildRuntimeI18nBundle(options = {}) {
  const defaultRoot = fs.existsSync(path.join(__dirname, 'i18n', 'zh-CN.json'))
    ? __dirname
    : (fs.existsSync(path.join(__dirname, '..', 'i18n', 'zh-CN.json')) ? path.resolve(__dirname, '..') : __dirname);
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : defaultRoot;
  const dictPath = options.dictPath || resolveBundledAssetPath([
    path.join(rootDir, 'i18n', 'zh-CN.json'),
    path.join(rootDir, 'src', 'i18n', 'zh-CN.json'),
    path.join(rootDir, '..', 'i18n', 'zh-CN.json')
  ]);
  const runtimePath = options.runtimePath || resolveBundledAssetPath([
    path.join(rootDir, 'i18n', 'i18n-runtime.js'),
    path.join(rootDir, 'src', 'i18n', 'i18n-runtime.js'),
    path.join(rootDir, '..', 'i18n', 'i18n-runtime.js')
  ]);

  if (!dictPath || !runtimePath) {
    throw new Error('未找到内置客户端汉化词典 (i18n/zh-CN.json) 或运行时引擎 (i18n/i18n-runtime.js)');
  }

  touchRuntimeI18nBundleActivity(options.idleReleaseMs);
  const chineseConfig = options.chineseConfig || resolveRuntimeChineseConfig(options);
  const configSig = buildConfigSignature(chineseConfig);
  const assetKey = `${dictPath}|${runtimePath}`;
  let assetEntry = null;
  try {
    const dictStat = fs.statSync(dictPath);
    const runtimeStat = fs.statSync(runtimePath);
    const cachedAsset = lruGet(assetFileCache, assetKey);
    const nowMs = Date.now();
    const dictAgeMs = nowMs - dictStat.mtimeMs;
    const runtimeAgeMs = nowMs - runtimeStat.mtimeMs;
    const isStableMtime = !(dictAgeMs >= 0 && dictAgeMs <= 50) && !(runtimeAgeMs >= 0 && runtimeAgeMs <= 50);
    if (
      cachedAsset &&
      isStableMtime &&
      cachedAsset.dictMtimeMs === dictStat.mtimeMs &&
      cachedAsset.dictSize === dictStat.size &&
      cachedAsset.runtimeMtimeMs === runtimeStat.mtimeMs &&
      cachedAsset.runtimeSize === runtimeStat.size
    ) {
      assetEntry = cachedAsset;
      runtimeI18nCacheStats.assetStatHits++;
    } else {
      const dictRaw = fs.readFileSync(dictPath, 'utf8');
      const runtimeRaw = fs.readFileSync(runtimePath, 'utf8');
      runtimeI18nCacheStats.assetReads++;
      const buildHash = crypto
        .createHash('sha256')
        .update(dictRaw, 'utf8')
        .update('\n--runtime--\n', 'utf8')
        .update(runtimeRaw, 'utf8')
        .digest('hex')
        .slice(0, 12);
      const dictObj = JSON.parse(dictRaw);
      const dictEntries = dictObj?.exact && typeof dictObj.exact === 'object'
        ? Object.keys(dictObj.exact).length
        : 0;
      assetEntry = {
        dictMtimeMs: dictStat.mtimeMs,
        dictSize: dictStat.size,
        runtimeMtimeMs: runtimeStat.mtimeMs,
        runtimeSize: runtimeStat.size,
        buildHash,
        dictJson: JSON.stringify(dictObj),
        dictEntries,
        runtimeRaw
      };
      lruSet(assetFileCache, assetKey, assetEntry, ASSET_CACHE_LIMIT);
    }
  } catch {
    const dictRaw = fs.readFileSync(dictPath, 'utf8');
    const runtimeRaw = fs.readFileSync(runtimePath, 'utf8');
    runtimeI18nCacheStats.assetReads++;
    const buildHash = crypto
      .createHash('sha256')
      .update(dictRaw, 'utf8')
      .update('\n--runtime--\n', 'utf8')
      .update(runtimeRaw, 'utf8')
      .digest('hex')
      .slice(0, 12);
    const dictObj = JSON.parse(dictRaw);
    const dictEntries = dictObj?.exact && typeof dictObj.exact === 'object'
      ? Object.keys(dictObj.exact).length
      : 0;
    assetEntry = { buildHash, dictJson: JSON.stringify(dictObj), dictEntries, runtimeRaw };
  }

  const { buildHash, dictJson, dictEntries, runtimeRaw } = assetEntry;
  const cacheKey = `${buildHash}|${configSig}`;
  const cachedBundle = lruGet(bundleCache, cacheKey);
  if (cachedBundle) {
    runtimeI18nCacheStats.bundleHits++;
    return cachedBundle;
  }
  runtimeI18nCacheStats.bundleMisses++;

  const publicConfig = {
    enabled: Boolean(chineseConfig.enabled),
    language: chineseConfig.language || (chineseConfig.enabled ? 'zh-CN' : 'en'),
    brandTitle: normalizeBrandTitle(chineseConfig.brandTitle)
  };

  const code = [
    '(function () {',
    '  var _win = typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null);',
    '  var _wasInit = Boolean(_win && _win.__AGY_I18N_INITIALIZED__);',
    '  var _canHotUpdate = Boolean(_wasInit && typeof _win.__AGY_I18N_HOT_UPDATE__ === "function");',
    '  if (_wasInit && !_canHotUpdate) {',
    '    return {',
    '      init: true,',
    '      hotUpdated: false,',
    '      reloadRequired: true,',
    '      meta: _win.__AGY_RUNTIME_I18N_META__ || null,',
    '      contextMeterActive: Boolean(_win && _win.__AGContextMeter)',
    '    };',
    '  }',
    `  var _cfg = ${JSON.stringify(publicConfig)};`,
    `  var _dict = ${dictJson};`,
    '  if (typeof window !== "undefined") {',
    '    window.__AGY_CHINESE_CONFIG__ = _cfg;',
    '    window.__AGY_I18N_CONFIG__ = _cfg;',
    '    window.__AGY_I18N_DATA__ = _dict;',
    '  }',
    '  if (typeof globalThis !== "undefined") {',
    '    globalThis.__AGY_CHINESE_CONFIG__ = _cfg;',
    '    globalThis.__AGY_I18N_CONFIG__ = _cfg;',
    '    globalThis.__AGY_I18N_DATA__ = _dict;',
    '  }',
    runtimeRaw,
    '  var _meta = {',
    '    mode: "cdp-runtime",',
    '    source: "bundled-i18n",',
    `    dictEntries: ${dictEntries},`,
    `    buildHash: ${JSON.stringify(buildHash)},`,
    `    configSig: ${JSON.stringify(configSig)},`,
    '    injectedAt: Date.now()',
    '  };',
    '  if (typeof window !== "undefined") {',
    '    window.__AGY_RUNTIME_I18N_META__ = _meta;',
    '  }',
    '  return {',
    '    init: Boolean(_win && _win.__AGY_I18N_INITIALIZED__),',
    '    hotUpdated: _wasInit,',
    '    reloadRequired: false,',
    '    meta: _meta,',
    '    contextMeterActive: Boolean(_win && _win.__AGContextMeter)',
    '  };',
    '})()'
  ].join('\n');

  new vm.Script(code, { filename: 'live-i18n-bundle.js' });

  const bundle = {
    code,
    buildHash,
    configSig,
    dictEntries,
    chineseConfig: publicConfig,
    source: 'bundled-i18n'
  };
  lruSet(bundleCache, cacheKey, bundle, BUNDLE_CACHE_LIMIT);
  return bundle;
}

const LOOPBACK_IPV4_RE = /^127(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function isIpv6LoopbackLiteral(rawAddr) {
  if (typeof rawAddr !== 'string') return false;
  const addr = rawAddr.trim().toLowerCase();
  if (!addr || !addr.includes(':') || !/^[0-9a-f:]+$/.test(addr)) return false;
  if (!net.isIPv6(addr)) return false;
  const doubleParts = addr.split('::');
  if (doubleParts.length > 2) return false;
  const left = doubleParts[0] ? doubleParts[0].split(':') : [];
  const right = doubleParts.length === 2 && doubleParts[1] ? doubleParts[1].split(':') : [];
  const missing = doubleParts.length === 2 ? (8 - left.length - right.length) : 0;
  if (doubleParts.length === 2 ? missing < 1 : left.length !== 8) return false;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return false;
  for (let i = 0; i < 7; i += 1) {
    if (parseInt(groups[i], 16) !== 0) return false;
  }
  return parseInt(groups[7], 16) === 1;
}

function normalizeLoopbackHostValue(rawHost) {
  if (typeof rawHost !== 'string') return null;
  const raw = rawHost.trim().toLowerCase();
  if (!raw || /[\s\x00-\x1f\x7f%]/.test(raw)) return null;
  if (raw.startsWith('[') || raw.endsWith(']')) {
    if (!raw.startsWith('[') || !raw.endsWith(']')) return null;
    return isIpv6LoopbackLiteral(raw.slice(1, -1)) ? '::1' : null;
  }
  if (raw === 'localhost') return 'localhost';
  if (LOOPBACK_IPV4_RE.test(raw)) return raw;
  return isIpv6LoopbackLiteral(raw) ? '::1' : null;
}

function isLoopbackHost(hostname) {
  return normalizeLoopbackHostValue(hostname) !== null;
}

function parseLoopbackWsEndpoint(wsUrl) {
  if (typeof wsUrl !== 'string') return null;
  const trimmed = wsUrl.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) return null;
  if (trimmed.slice(0, 5).toLowerCase() !== 'ws://') return null;
  const afterScheme = trimmed.slice(5);
  const slashIdx = afterScheme.search(/[/?#]/);
  const authority = slashIdx >= 0 ? afterScheme.slice(0, slashIdx) : afterScheme;
  if (!authority || authority.includes('@') || authority.includes('\\')) return null;
  let rawHostPart = '';
  let portPart = '';
  if (authority.startsWith('[')) {
    const m = authority.match(/^(\[[^\]]+\]):([1-9]\d{0,4})$/);
    if (!m) return null;
    rawHostPart = m[1];
    portPart = m[2];
  } else {
    const m = authority.match(/^([^:\[\]]+):([1-9]\d{0,4})$/);
    if (!m) return null;
    rawHostPart = m[1];
    portPart = m[2];
  }
  const port = Number(portPart);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const normRawHost = normalizeLoopbackHostValue(rawHostPart);
  if (!normRawHost) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'ws:' || u.username || u.password || u.hash) return null;
    const normUrlHost = normalizeLoopbackHostValue(u.hostname);
    if (!normUrlHost || normUrlHost !== normRawHost) return null;
    if (u.port !== '' && Number(u.port) !== port) return null;
    return {
      url: u,
      port,
      hostname: normUrlHost,
      formattedHost: normUrlHost === '::1' ? '[::1]' : normUrlHost
    };
  } catch {
    return null;
  }
}

function isLoopbackWsUrl(wsUrl) {
  return parseLoopbackWsEndpoint(wsUrl) !== null;
}

function collectLocalizationTargets(cdp, options = {}) {
  const seenWs = new Set();
  const targets = [];

  const pushTarget = (item, fallbackType) => {
    if (!item || isIgnoredCdpPageTarget(item) || !isLoopbackWsUrl(item.webSocketDebuggerUrl)) return;
    if (seenWs.has(item.webSocketDebuggerUrl)) return;
    seenWs.add(item.webSocketDebuggerUrl);
    targets.push({
      id: item.id || null,
      type: item.type || fallbackType,
      title: item.title || '',
      url: item.url || '',
      webSocketDebuggerUrl: item.webSocketDebuggerUrl,
      ...(item.alive === false ? { alive: false } : {}),
      ...(item.runtimeAlive === false ? { runtimeAlive: false } : {})
    });
  };

  for (const page of (Array.isArray(cdp?.pages) ? cdp.pages : [])) {
    if (!page || typeof page !== 'object') continue;
    const rawType = typeof page.type === 'string' ? page.type.trim().toLowerCase() : '';
    if (rawType === 'iframe') {
      if (isAllowedPluginIframeUrl(page.url, options)) {
        pushTarget(page, 'iframe');
      }
      continue;
    }
    if (rawType && rawType !== 'page') continue;
    pushTarget(page, 'page');
  }
  for (const item of (Array.isArray(cdp?.allPages) ? cdp.allPages : [])) {
    if (item && item.type === 'iframe' && isAllowedPluginIframeUrl(item.url, options)) {
      pushTarget(item, 'iframe');
    }
  }
  return targets;
}

async function injectRuntimeI18nTarget(target, bundleInfo, options = {}) {
  const cleanUrl = sanitizeTargetUrl(target?.url);
  if (!target || isIgnoredCdpPageTarget(target)) {
    return {
      ok: true,
      skipped: true,
      reason: 'ignored_non_workbench_target',
      id: target?.id || null,
      type: target?.type || 'page',
      url: cleanUrl
    };
  }
  if (!isLoopbackWsUrl(target.webSocketDebuggerUrl)) {
    invalidateVerifiedTarget(target);
    throw new Error('仅允许连接本机回环 CDP WebSocket 地址');
  }
  const clientFactory = typeof options._createCdpClient === 'function'
    ? options._createCdpClient
    : createCdpClient;
  const rawUrl = typeof target?.url === 'string' ? target.url : '';
  const targetOrigin = extractTargetOrigin(rawUrl);
  const targetKey = buildVerifiedTargetKey(target);
  const memoTtlMs = resolveVerifiedTargetTtlMs(options);
  const targetAliveHint = target?.alive !== false && target?.runtimeAlive !== false;

  if (memoTtlMs > 0) {
    const cached = lruGet(verifiedTargetCache, targetKey);
    if (cached) {
      const nowMs = Date.now();
      const withinTtl = nowMs >= cached.verifiedAt && (nowMs - cached.verifiedAt) <= memoTtlMs;
      const sameOrigin = isSameTargetOrigin(cached, targetOrigin, rawUrl);
      const sameTarget =
        targetAliveHint &&
        cached.aliveMarker === true &&
        cached.id === (target?.id || null) &&
        sameOrigin &&
        cached.buildHash === bundleInfo.buildHash &&
        cached.configSig === bundleInfo.configSig;
      if (withinTtl && sameTarget) {
        runtimeI18nCacheStats.targetMemoHits++;
        return {
          ok: true,
          skipped: true,
          id: target.id,
          type: target.type,
          url: cleanUrl,
          buildHash: cached.buildHash,
          configSig: cached.configSig,
          contextMeterActive: Boolean(cached.contextMeterActive)
        };
      }
      verifiedTargetCache.delete(targetKey);
      runtimeI18nCacheStats.targetMemoInvalidations++;
    }
    runtimeI18nCacheStats.targetMemoMisses++;
  } else if (options.force === true && verifiedTargetCache.has(targetKey)) {
    verifiedTargetCache.delete(targetKey);
    runtimeI18nCacheStats.targetMemoInvalidations++;
  }

  const connectTimeoutMs = resolvePositiveTimeoutMs(options.connectTimeoutMs ?? options.cdpTimeoutMs, 5000);
  const evalTimeoutMs = resolvePositiveTimeoutMs(options.evalTimeoutMs ?? options.cdpTimeoutMs, 5000);
  const injectTimeoutMs = resolvePositiveTimeoutMs(options.injectTimeoutMs ?? options.cdpTimeoutMs, 12000);

  let client = null;
  try {
    client = await openCdpClientWithTimeout(clientFactory, target.webSocketDebuggerUrl, connectTimeoutMs);
    const pre = await evaluateCdpValueWithTimeout(client, `(() => ({
      init: Boolean(window.__AGY_I18N_INITIALIZED__),
      hasHotUpdate: typeof window.__AGY_I18N_HOT_UPDATE__ === 'function',
      meta: window.__AGY_RUNTIME_I18N_META__ || null,
      config: window.__AGY_I18N_CONFIG__ || null,
      contextMeterActive: Boolean(window.__AGContextMeter),
      isHostPage: Boolean(
        window.__APP_CONFIG__ ||
        window.__AGContextMeter ||
        window.contextMeterAPI ||
        (typeof document !== 'undefined' && (
          document.getElementById?.('workbench') ||
          document.querySelector?.('.monaco-workbench, [data-testid="new-conversation-button"], [data-testid="title-menu-bar-item"]')
        ))
      )
    }))()`, evalTimeoutMs, 'pre-check');

    if (target.type === 'page' && pre && pre.isHostPage === false && options.skipHostCheck !== true) {
      invalidateVerifiedTarget(target);
      return {
        ok: true,
        skipped: true,
        reason: 'non_host_page',
        id: target.id,
        type: target.type,
        url: cleanUrl
      };
    }

    const isolatedCleanup = await disposeIsolatedPreloadI18nContexts(client, bundleInfo.chineseConfig, evalTimeoutMs);
    if (isolatedCleanup.reloadRequired) {
      invalidateVerifiedTarget(target);
      return {
        ok: false,
        skipped: false,
        reloadRequired: true,
        reason: 'already_initialized_reload_required',
        error: '窗口已加载旧版或外部汉化运行时，请刷新窗口 (Cmd/Ctrl+R) 后生效',
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: pre?.meta?.buildHash || null,
        configSig: pre?.meta?.configSig || null,
        contextMeterActive: Boolean(pre?.contextMeterActive)
      };
    }

    if (
      pre &&
      pre.init &&
      pre.meta &&
      pre.meta.buildHash === bundleInfo.buildHash &&
      pre.meta.configSig === bundleInfo.configSig
    ) {
      recordVerifiedTarget(target, cleanUrl, {
        buildHash: pre.meta.buildHash,
        configSig: pre.meta.configSig,
        contextMeterActive: Boolean(pre.contextMeterActive)
      });
      return {
        ok: true,
        skipped: isolatedCleanup.disposedCount === 0,
        ...(isolatedCleanup.disposedCount > 0 ? { isolatedDisposedCount: isolatedCleanup.disposedCount } : {}),
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: pre.meta.buildHash,
        configSig: pre.meta.configSig,
        contextMeterActive: Boolean(pre.contextMeterActive)
      };
    }

    if (pre && pre.init && !pre.hasHotUpdate) {
      invalidateVerifiedTarget(target);
      return {
        ok: false,
        skipped: false,
        reloadRequired: true,
        reason: 'already_initialized_reload_required',
        error: '窗口已加载旧版或外部汉化运行时，请刷新窗口 (Cmd/Ctrl+R) 后生效',
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: pre.meta?.buildHash || null,
        configSig: pre.meta?.configSig || null,
        contextMeterActive: Boolean(pre.contextMeterActive)
      };
    }

    const sameBaseBundle = Boolean(
      pre &&
      pre.init &&
      pre.hasHotUpdate &&
      (
        (pre.meta && pre.meta.buildHash === bundleInfo.buildHash) ||
        (!pre.meta && !bundleInfo.chineseConfig.enabled)
      )
    );
    if (sameBaseBundle) {
      const hasPreEnabled = Boolean(pre.config && typeof pre.config.enabled === 'boolean');
      const brandOnly = hasPreEnabled && pre.config.enabled === Boolean(bundleInfo.chineseConfig.enabled);
      const updated = await evaluateCdpValueWithTimeout(client, `(() => {
        const nextCfg = ${JSON.stringify(bundleInfo.chineseConfig)};
        const nextSig = ${JSON.stringify(bundleInfo.configSig)};
        const nextBuildHash = ${JSON.stringify(bundleInfo.buildHash)};
        const nextDictEntries = ${bundleInfo.dictEntries};
        const brandOnly = ${brandOnly ? 'true' : 'false'};
        if (brandOnly) {
          if (window.__AGY_I18N_CONFIG__) window.__AGY_I18N_CONFIG__.brandTitle = nextCfg.brandTitle;
          if (window.__AGY_CHINESE_CONFIG__) window.__AGY_CHINESE_CONFIG__.brandTitle = nextCfg.brandTitle;
          if (window.__AGY_RUNTIME_I18N_META__) {
            window.__AGY_RUNTIME_I18N_META__.configSig = nextSig;
            if (!window.__AGY_RUNTIME_I18N_META__.buildHash) window.__AGY_RUNTIME_I18N_META__.buildHash = nextBuildHash;
            if (!window.__AGY_RUNTIME_I18N_META__.dictEntries) window.__AGY_RUNTIME_I18N_META__.dictEntries = nextDictEntries;
          } else {
            window.__AGY_RUNTIME_I18N_META__ = {
              mode: 'cdp-runtime',
              source: 'bundled-i18n',
              dictEntries: nextDictEntries,
              buildHash: nextBuildHash,
              configSig: nextSig,
              injectedAt: Date.now()
            };
          }
          if (typeof window.__AGY_RUN_FULL_SCAN__ === 'function') window.__AGY_RUN_FULL_SCAN__();
        } else {
          window.__AGY_I18N_HOT_UPDATE__(null, nextCfg);
          if (window.__AGY_RUNTIME_I18N_META__) {
            window.__AGY_RUNTIME_I18N_META__.configSig = nextSig;
            if (!window.__AGY_RUNTIME_I18N_META__.buildHash) window.__AGY_RUNTIME_I18N_META__.buildHash = nextBuildHash;
            if (!window.__AGY_RUNTIME_I18N_META__.dictEntries) window.__AGY_RUNTIME_I18N_META__.dictEntries = nextDictEntries;
          } else {
            window.__AGY_RUNTIME_I18N_META__ = {
              mode: 'cdp-runtime',
              source: 'bundled-i18n',
              dictEntries: nextDictEntries,
              buildHash: nextBuildHash,
              configSig: nextSig,
              injectedAt: Date.now()
            };
          }
        }
        return {
          init: Boolean(window.__AGY_I18N_INITIALIZED__),
          meta: window.__AGY_RUNTIME_I18N_META__ || null,
          contextMeterActive: Boolean(window.__AGContextMeter)
        };
      })()`, evalTimeoutMs, 'hot-update');

      const ok = Boolean(updated && updated.init && updated.meta?.configSig === bundleInfo.configSig);
      const resolvedBuildHash = updated?.meta?.buildHash || bundleInfo.buildHash;
      const resolvedConfigSig = updated?.meta?.configSig || bundleInfo.configSig;
      if (ok) {
        recordVerifiedTarget(target, cleanUrl, {
          buildHash: resolvedBuildHash,
          configSig: resolvedConfigSig,
          contextMeterActive: Boolean(updated?.contextMeterActive)
        });
      } else {
        invalidateVerifiedTarget(target);
      }
      return {
        ok,
        skipped: false,
        ...(brandOnly ? { brandRefreshed: true } : { hotUpdated: true }),
        ...(isolatedCleanup.disposedCount > 0 ? { isolatedDisposedCount: isolatedCleanup.disposedCount } : {}),
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: resolvedBuildHash,
        configSig: resolvedConfigSig,
        contextMeterActive: Boolean(updated?.contextMeterActive),
        ...(ok ? {} : { error: 'runtime_i18n_hot_update_failed' })
      };
    }

    if (!bundleInfo.chineseConfig.enabled && (!pre || !pre.init) && isolatedCleanup.disposedCount > 0) {
      recordVerifiedTarget(target, cleanUrl, {
        buildHash: bundleInfo.buildHash,
        configSig: bundleInfo.configSig,
        contextMeterActive: Boolean(pre?.contextMeterActive)
      });
      return {
        ok: true,
        skipped: false,
        hotUpdated: true,
        isolatedDisposedCount: isolatedCleanup.disposedCount,
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: bundleInfo.buildHash,
        configSig: bundleInfo.configSig,
        contextMeterActive: Boolean(pre?.contextMeterActive)
      };
    }

    const post = await evaluateCdpValueWithTimeout(client, bundleInfo.code, injectTimeoutMs, 'inject');
    if (post && post.reloadRequired) {
      invalidateVerifiedTarget(target);
      return {
        ok: false,
        skipped: false,
        reloadRequired: true,
        reason: 'already_initialized_reload_required',
        error: '窗口已加载旧版或外部汉化运行时，请刷新窗口 (Cmd/Ctrl+R) 后生效',
        id: target.id,
        type: target.type,
        url: cleanUrl,
        buildHash: post.meta?.buildHash || null,
        configSig: post.meta?.configSig || null,
        contextMeterActive: Boolean(post.contextMeterActive)
      };
    }

    const ok = Boolean(
      post &&
      post.init &&
      post.meta &&
      post.meta.buildHash === bundleInfo.buildHash &&
      post.meta.configSig === bundleInfo.configSig
    );
    if (ok) {
      recordVerifiedTarget(target, cleanUrl, {
        buildHash: post.meta.buildHash,
        configSig: post.meta.configSig,
        contextMeterActive: Boolean(post.contextMeterActive)
      });
    } else {
      invalidateVerifiedTarget(target);
    }
    return {
      ok,
      skipped: false,
      ...(post?.hotUpdated || isolatedCleanup.disposedCount > 0 ? { hotUpdated: true } : {}),
      ...(isolatedCleanup.disposedCount > 0 ? { isolatedDisposedCount: isolatedCleanup.disposedCount } : {}),
      id: target.id,
      type: target.type,
      url: cleanUrl,
      buildHash: post?.meta?.buildHash || null,
      configSig: post?.meta?.configSig || null,
      contextMeterActive: Boolean(post?.contextMeterActive),
      ...(ok ? {} : { error: 'runtime_i18n_verification_failed' })
    };
  } catch (err) {
    invalidateVerifiedTarget(target);
    throw err;
  } finally {
    safeCloseCdpClient(client);
  }
}

async function injectRuntimeI18nIntoTargets(options = {}) {
  if (shouldBlockTestCdpAccess(options)) {
    return { ok: false, reason: 'test_mode_isolated', targetCount: 0, injectedCount: 0, skippedCount: 0, failedCount: 0, targets: [] };
  }

  const chineseConfig = options.chineseConfig || resolveRuntimeChineseConfig(options);
  if (!chineseConfig.shouldInject && options.force !== true) {
    return {
      ok: true,
      skipped: true,
      reason: 'chinese_disabled',
      targetCount: 0,
      injectedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      targets: []
    };
  }

  const bundleInfo = buildRuntimeI18nBundle({ ...options, chineseConfig });
  const discoverFn = typeof options._discoverCdp === 'function' ? options._discoverCdp : discoverAntigravityCdp;

  let cdp;
  try {
    cdp = await discoverFn(options);
  } catch (err) {
    return {
      ok: false,
      reason: 'cdp_not_enabled',
      error: err?.message || String(err),
      targetCount: 0,
      injectedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      targets: []
    };
  }

  const targets = collectLocalizationTargets(cdp, options);
  if (targets.length === 0) {
    return {
      ok: false,
      reason: 'no_page_targets',
      cdpPort: cdp?.port || null,
      targetCount: 0,
      injectedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      targets: []
    };
  }

  const results = await Promise.all(targets.map(async (target) => {
    try {
      return await injectRuntimeI18nTarget(target, bundleInfo, options);
    } catch (err) {
      return {
        ok: false,
        skipped: false,
        id: target.id,
        type: target.type,
        url: sanitizeTargetUrl(target.url),
        error: err?.message || String(err)
      };
    }
  }));

  const pageResults = results.filter(r => r.type === 'page');
  const allPagesNonHost = pageResults.length > 0 && pageResults.every(r => r.reason === 'non_host_page');
  const nonHostOnly = (results.length > 0 && results.every(r => r.reason === 'non_host_page')) || allPagesNonHost;
  const reloadRequired = results.some(r => r.reloadRequired === true);
  return {
    ok: !nonHostOnly && results.length > 0 && results.every(r => r.ok),
    ...(nonHostOnly ? { reason: 'no_host_page_targets' } : {}),
    ...(reloadRequired ? { reloadRequired: true } : {}),
    cdpPort: cdp?.port || null,
    buildHash: bundleInfo.buildHash,
    configSig: bundleInfo.configSig,
    dictEntries: bundleInfo.dictEntries,
    targetCount: targets.length,
    injectedCount: results.filter(r => r.ok && !r.skipped).length,
    skippedCount: results.filter(r => r.ok && r.skipped).length,
    failedCount: results.filter(r => !r.ok).length,
    targets: results
  };
}

async function mapWithBoundedConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(MAX_PROBE_CONCURRENCY, Math.floor(Number(concurrency) || DEFAULT_PROBE_CONCURRENCY), list.length));
  const results = new Array(list.length);
  let cursor = 0;
  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= list.length) break;
      results[idx] = await worker(list[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

async function probeRuntimeI18nTargets(options = {}) {
  const base = buildEmptyRuntimeI18nProbe(options);
  if (shouldBlockTestCdpAccess(options)) {
    return { ...base, isolated: true, reason: 'test_mode_isolated' };
  }

  const discoverFn = typeof options._discoverCdp === 'function' ? options._discoverCdp : discoverAntigravityCdp;
  const clientFactory = typeof options._createCdpClient === 'function' ? options._createCdpClient : createCdpClient;

  let cdp;
  try {
    cdp = await discoverFn(options);
  } catch {
    return base;
  }

  const targets = collectLocalizationTargets(cdp, options);
  base.cdpPort = cdp?.port || null;
  base.totalTargets = targets.length;

  const memoTtlMs = resolveVerifiedTargetTtlMs(options);
  const connectTimeoutMs = resolvePositiveTimeoutMs(options.connectTimeoutMs ?? options.cdpTimeoutMs, 3500);
  const evalTimeoutMs = resolvePositiveTimeoutMs(options.evalTimeoutMs ?? options.cdpTimeoutMs, 3500);
  const probeConcurrency = options.probeConcurrency ?? options.concurrency ?? DEFAULT_PROBE_CONCURRENCY;
  const explicitConfigSig = typeof options.configSig === 'string' && options.configSig.trim()
    ? options.configSig.trim()
    : null;
  const hasExplicitConfig = Boolean(
    explicitConfigSig ||
    options.chineseConfig ||
    options.modulesConfig ||
    options.stateDir ||
    options.enabled !== undefined ||
    options.language !== undefined ||
    options.brandTitle !== undefined
  );
  const expectedConfigSig = explicitConfigSig || buildConfigSignature({
    enabled: base.configEnabled,
    language: base.language,
    brandTitle: base.brandTitle
  });

  const probedList = await mapWithBoundedConcurrency(targets, probeConcurrency, async (target) => {
    const cleanUrl = sanitizeTargetUrl(target.url);
    const rawUrl = typeof target?.url === 'string' ? target.url : '';
    const targetOrigin = extractTargetOrigin(rawUrl);
    const targetKey = buildVerifiedTargetKey(target);
    const targetAliveHint = target?.alive !== false && target?.runtimeAlive !== false;

    if (memoTtlMs > 0) {
      const cached = lruGet(verifiedTargetCache, targetKey);
      if (cached) {
        const nowMs = Date.now();
        const sameOrigin = isSameTargetOrigin(cached, targetOrigin, rawUrl);
        const sameConfig =
          cached.probedConfigSig === expectedConfigSig &&
          (!hasExplicitConfig || cached.configSig === expectedConfigSig);
        const sameTarget =
          targetAliveHint &&
          cached.aliveMarker === true &&
          cached.id === (target?.id || null) &&
          sameOrigin &&
          sameConfig;
        const validProbe =
          Boolean(cached.probeSnap) &&
          cached.probedAt > 0 &&
          nowMs >= cached.probedAt &&
          (nowMs - cached.probedAt) <= memoTtlMs;
        if (sameTarget && validProbe) {
          runtimeI18nCacheStats.targetMemoHits++;
          return { id: target.id, type: target.type, url: cleanUrl, ...cached.probeSnap };
        }
        if (!sameTarget || (cached.probedAt > 0 && (nowMs < cached.probedAt || (nowMs - cached.probedAt) > memoTtlMs))) {
          verifiedTargetCache.delete(targetKey);
          runtimeI18nCacheStats.targetMemoInvalidations++;
        }
      }
      runtimeI18nCacheStats.targetMemoMisses++;
    } else if (options.force === true && verifiedTargetCache.has(targetKey)) {
      verifiedTargetCache.delete(targetKey);
      runtimeI18nCacheStats.targetMemoInvalidations++;
    }

    let client = null;
    try {
      client = await openCdpClientWithTimeout(clientFactory, target.webSocketDebuggerUrl, connectTimeoutMs);
      let snap = await evaluateCdpValueWithTimeout(client, `(() => {
        const init = Boolean(window.__AGY_I18N_INITIALIZED__);
        const cfg = window.__AGY_I18N_CONFIG__ || null;
        return {
          i18nActive: init,
          chineseActive: Boolean(init && (!cfg || (cfg.enabled !== false && cfg.language !== 'en'))),
          mode: window.__AGY_RUNTIME_I18N_META__?.mode || (init ? 'preload-or-external' : null),
          buildHash: window.__AGY_RUNTIME_I18N_META__?.buildHash || null,
          configSig: window.__AGY_RUNTIME_I18N_META__?.configSig || null,
          dictEntries: window.__AGY_RUNTIME_I18N_META__?.dictEntries || null,
          contextMeterActive: Boolean(window.__AGContextMeter)
        };
      })()`, evalTimeoutMs, 'probe');
      if (!snap?.i18nActive) {
        const isoSnap = await probeIsolatedPreloadI18nContext(client, evalTimeoutMs);
        if (isoSnap && isoSnap.i18nActive) {
          snap = { ...(snap || {}), ...isoSnap, contextMeterActive: Boolean(snap?.contextMeterActive) };
        }
      }
      if (snap?.i18nActive) {
        const nowMs = Date.now();
        const prev = verifiedTargetCache.get(targetKey);
        const samePrevOrigin = Boolean(prev && isSameTargetOrigin(prev, targetOrigin, rawUrl));
        lruSet(verifiedTargetCache, targetKey, {
          id: target?.id || null,
          type: target?.type || null,
          rawUrl,
          cleanUrl,
          origin: targetOrigin,
          buildHash: snap.buildHash || null,
          configSig: snap.configSig || null,
          probedConfigSig: expectedConfigSig,
          aliveMarker: true,
          contextMeterActive: Boolean(snap.contextMeterActive),
          verifiedAt: samePrevOrigin && prev.buildHash === (snap.buildHash || null) && prev.configSig === (snap.configSig || null)
            ? prev.verifiedAt
            : nowMs,
          probeSnap: { ...snap },
          probedAt: nowMs
        }, VERIFIED_TARGET_CACHE_LIMIT);
      } else {
        invalidateVerifiedTarget(target);
      }
      return { id: target.id, type: target.type, url: cleanUrl, ...(snap || {}) };
    } catch (err) {
      invalidateVerifiedTarget(target);
      return { id: target.id, type: target.type, url: cleanUrl, i18nActive: false, chineseActive: false, error: err?.message || String(err) };
    } finally {
      safeCloseCdpClient(client);
    }
  });

  for (const item of probedList) {
    if (item?.i18nActive) base.activeTargets++;
    if (item?.chineseActive) base.chineseActiveTargets++;
    base.targets.push(item);
  }
  return base;
}

module.exports = {
  DEFAULT_BUILTIN_PLUGIN_PREFIXES,
  BUNDLE_CACHE_LIMIT,
  ASSET_CACHE_LIMIT,
  VERIFIED_TARGET_CACHE_LIMIT,
  DEFAULT_VERIFIED_TARGET_TTL_MS,
  RUNTIME_I18N_IDLE_RELEASE_MS,
  isAllowedPluginIframeUrl,
  isIgnoredCdpTargetUrl,
  isIgnoredCdpPageTarget,
  isLoopbackHost,
  isLoopbackWsUrl,
  openCdpClientWithTimeout,
  evaluateCdpValueWithTimeout,
  evaluateCdpInContextWithTimeout,
  withIsolatedExecutionContexts,
  disposeIsolatedPreloadI18nContexts,
  probeIsolatedPreloadI18nContext,
  extractTargetOrigin,
  sanitizeTargetUrl,
  shouldBlockTestCdpAccess,
  buildEmptyRuntimeI18nProbe,
  resolveRuntimeChineseConfig,
  buildConfigSignature,
  buildRuntimeI18nBundle,
  trimRuntimeI18nCaches,
  getRuntimeI18nCacheStats,
  clearRuntimeI18nCacheForTest,
  collectLocalizationTargets,
  injectRuntimeI18nTarget,
  injectRuntimeI18nIntoTargets,
  probeRuntimeI18nTargets
};
