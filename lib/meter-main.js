'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPublicFileAction } = require('./meter-file-reveal');
const { execFile } = require('child_process');
const DEFAULT_SOURCE_ROOT = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
  ? path.resolve(__dirname, '..')
  : __dirname;
let ipcMain = null;
let app = null;
let Menu = null;
let nativeTheme = null;
let shell = null;
try {
  const electron = require('electron');
  if (electron && typeof electron === 'object') {
    ipcMain = electron.ipcMain;
    app = electron.app;
    Menu = electron.Menu;
    nativeTheme = electron.nativeTheme;
    shell = electron.shell || null;
  }
} catch { }
const {
  collect,
  collectTurnState,
  collectTokenHistory,
  getTokenHistoryResponse,
  collectSessionTimelineAsync,
  recordModelCalls,
  recordModelCallsAsync,
  getPluginSettings,
  savePluginSettings,
  savePluginSettingsAsync,
  stripClientSettingsPathOverrides,
  getPendingSettingsWriteCount,
  drainPendingSettingsWritesAsync,
  getStarBadgeStatusAsync,
  verifyStarBadgeAsync,
  getCommunitySubmitCapability,
  startGithubBrowserAuth,
  pollGithubBrowserAuth,
  cancelGithubBrowserAuth,
  disconnectGithubBrowserAuth,
  submitCommunityIssue,
  submitCommunityPr,
  launchCliSession,
  checkUpdateAsync,
  applyUpdateAsync,
  readValidPendingAsarUpdate,
  spawnPendingAsarUpdateApplier,
  resolveNodeRuntime,
  getLiveRuntimeDir,
  getContextUnlockStatus,
  applyContextUnlock,
  applyContextUnlockAsync,
  restoreContextUnlock,
  restoreContextUnlockAsync,
  syncPricingCatalogAsync
} = require('./meter-collector');
const { isValidExternalUrl, compareVersions } = require('./meter-core');
const { fetchCommunityLoungeFeed, submitCommunityLoungeComment, uploadCommunityImage } = require('./meter-community-submit');
const { normalizeLoopbackOrigin } = require('./local-api');
const { cleanupStalePluginDataTempFiles } = require('./meter-storage');

function isMainExternalOpenBlockedInTestMode(env = process.env) {
  return String(env?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(env?.NODE_TEST_CONTEXT);
}

function isHostVersionAtLeast(targetVersion = '2.34.0') {
  try {
    const raw = typeof app?.getVersion === 'function' ? String(app.getVersion() || '').trim() : '';
    if (!raw) return false;
    return compareVersions(raw, targetVersion) >= 0;
  } catch {
    return false;
  }
}
const { PROJECT_VERSION } = require('./modules-config');
const MAIN_STARTED_AT = Date.now();
const MAIN_CAPABILITIES = {
  scan: true,
  tokenHistory: true,
  sessionTimeline: true,
  quota: true,
  recordCalls: true,
  settings: true,
  launchCli: true,
  contextUnlock: true,
  enhance: true,
  rehydrate: true,
  visualExplain: true,
  visualExplainEnv: true,
  autoguard: true,
  modules: true,
  accounts: true,
  checkUpdate: true,
  applyUpdate: true,
  restartHost: true,
  hotReload: true,
  syncPricing: true,
  hostTheme: true,
  hostInstallPath: true,
  cloudCodeContextProxy: true,
  customModels: true,
  swarmNativeBridge: true,
  windowDrag: true,
  workStepsTranslate: true,
  starBadge: true,
  communitySubmit: true,
  openLocalFile: true,
  openContextItem: true,
  workspaceFs: true,
  readWorkspaceFile: true,
  writeWorkspaceFile: true,
  composerDrafts: true,
  listSiblingMedia: true,
  readLocalMedia: true,
  configBackupSync: true
};

const {
  applyProxyEnvironment,
  detectProxyConfig,
  normalizeProxyUrl,
  normalizeBypassListForCompare,
  parseAndValidateProxyUrl,
  redactProxyUrl
} = require('./meter-proxy');
const { getStateDir, isIsolatedTestPath } = require('./asar-engine');

function resolveBootProxySnapshot() {
  const bootInfo = (typeof globalThis !== 'undefined' && globalThis.__AG_PROXY_BOOT_INFO__ && globalThis.__AG_PROXY_BOOT_INFO__.injectedAtStartup)
    ? globalThis.__AG_PROXY_BOOT_INFO__
    : null;
  if (bootInfo) {
    return {
      injectedAtStartup: true,
      enabled: Boolean(bootInfo.active && bootInfo.proxyUrl),
      proxyUrl: bootInfo.proxyUrl || null,
      bypassList: typeof bootInfo.bypassList === 'string' ? bootInfo.bypassList : null
    };
  }
  const envProxy = normalizeProxyUrl(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy || '');
  const envBypass = String(process.env.NO_PROXY || process.env.no_proxy || '').trim() || null;
  return {
    injectedAtStartup: false,
    enabled: Boolean(envProxy),
    proxyUrl: envProxy || null,
    bypassList: envBypass
  };
}

const bootProxySnapshot = resolveBootProxySnapshot();
let languageServerProxy = null;
let mainCloudCodeProxyBootStarted = false;
let mainCustomModelsLsAttachedEndpoint = null;
let mainCustomModelsFileWatcher = null;
let mainCustomModelsPendingRestartTimer = null;
const bootChineseSnapshots = new Map();
const secondInstanceTimers = new Set();
const startupMaintenanceTimers = new Set();
const appLifecycleListeners = [];

function removeEmitterListener(emitter, eventName, listener) {
  if (!emitter || typeof listener !== 'function') return;
  try {
    if (typeof emitter.removeListener === 'function') {
      emitter.removeListener(eventName, listener);
    } else if (typeof emitter.off === 'function') {
      emitter.off(eventName, listener);
    }
  } catch { }
}

function closeMainCustomModelsWatcher() {
  if (mainCustomModelsFileWatcher) {
    try { mainCustomModelsFileWatcher.close?.(); } catch { }
    mainCustomModelsFileWatcher = null;
  }
  if (mainCustomModelsPendingRestartTimer) {
    clearTimeout(mainCustomModelsPendingRestartTimer);
    mainCustomModelsPendingRestartTimer = null;
  }
}

function clearTrackedTimeoutSet(timerSet) {
  for (const timer of timerSet) {
    clearTimeout(timer);
  }
  timerSet.clear();
}

const READONLY_BRIDGE_THROTTLE_MS = 350;
const READONLY_BRIDGE_CACHE_MAX = 32;
const chineseConfigBridgeCache = new Map();
const customModelsBridgeCache = new Map();

function setReadOnlyBridgeCacheEntry(map, key, entry) {
  if (map.has(key)) map.delete(key);
  map.set(key, entry);
  while (map.size > READONLY_BRIDGE_CACHE_MAX) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function invalidateReadOnlyBridgeCache(scope = 'all') {
  if (scope === 'all' || scope === 'chinese') {
    chineseConfigBridgeCache.clear();
  }
  if (scope === 'all' || scope === 'customModels') {
    customModelsBridgeCache.clear();
  }
}

function readChineseConfigBridgeThrottled(options = {}) {
  const ttlMs = Number.isFinite(Number(options.ttlMs))
    ? Math.max(0, Number(options.ttlMs))
    : READONLY_BRIDGE_THROTTLE_MS;
  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const stateKey = String(process.env.AG_METER_STATE_DIR || '__default__');
  const cached = ttlMs > 0 ? chineseConfigBridgeCache.get(stateKey) : null;
  if (cached && cached.expiresAt > now) {
    return { ...cached.value };
  }
  const loader = typeof options.loadModulesConfig === 'function'
    ? options.loadModulesConfig
    : require('./modules-config').loadModulesConfig;
  const cfg = loader();
  const ch = cfg?.modules?.chinese;
  let value;
  if (ch && typeof ch === 'object') {
    const enabled = ch.enabled === true && ch.language !== 'en';
    const language = ch.language || (enabled ? 'zh-CN' : 'en');
    const brandTitle = ch.brandTitle || 'english';
    value = { enabled, language, brandTitle, resolved: true };
  } else {
    value = { enabled: false, language: 'en', brandTitle: 'english', resolved: false };
  }
  if (ttlMs > 0) {
    setReadOnlyBridgeCacheEntry(chineseConfigBridgeCache, stateKey, {
      expiresAt: now + ttlMs,
      value
    });
  }
  return { ...value };
}

function cloneBrandMetaList(list) {
  return Array.isArray(list) ? list.map(item => (item && typeof item === 'object' ? { ...item } : item)) : [];
}

function cloneRoleIdsSnapshot(roles) {
  if (!roles || typeof roles !== 'object') return null;
  return {
    orchestrators: Array.isArray(roles.orchestrators) ? roles.orchestrators.slice() : [],
    executors: Array.isArray(roles.executors) ? roles.executors.slice() : []
  };
}

function readCustomModelsBridgeThrottled(options = {}) {
  const ttlMs = Number.isFinite(Number(options.ttlMs))
    ? Math.max(0, Number(options.ttlMs))
    : READONLY_BRIDGE_THROTTLE_MS;
  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const customModelsMod = options.customModelsMod || require('./custom-models');
  const cfgPath = typeof customModelsMod.resolveCustomModelsConfigPath === 'function'
    ? customModelsMod.resolveCustomModelsConfigPath(options)
    : String(process.env.AG_METER_STATE_DIR || '__default__');
  const cached = ttlMs > 0 ? customModelsBridgeCache.get(cfgPath) : null;
  if (cached && cached.expiresAt > now) {
    return {
      brandMeta: cloneBrandMetaList(cached.brandMeta),
      roleIds: cloneRoleIdsSnapshot(cached.roleIds)
    };
  }
  const cfg = customModelsMod.readConfig(cfgPath);
  const brandMeta = customModelsMod.extractCustomModelBrandMeta(cfg);
  const roleIds = customModelsMod.extractCustomRoleIds(cfg);
  if (ttlMs > 0) {
    setReadOnlyBridgeCacheEntry(customModelsBridgeCache, cfgPath, {
      expiresAt: now + ttlMs,
      brandMeta: cloneBrandMetaList(brandMeta),
      roleIds: cloneRoleIdsSnapshot(roleIds)
    });
  }
  return {
    brandMeta: cloneBrandMetaList(brandMeta),
    roleIds: cloneRoleIdsSnapshot(roleIds)
  };
}

function getMainCloudCodeProxy(options = {}) {
  const { getSharedCloudCodeProxy } = require('./cloudcode-proxy');
  return getSharedCloudCodeProxy(options);
}

function buildCustomModelsCatalogSignature(cfg) {
  try {
    if (!cfg || cfg.enabled !== true || !Array.isArray(cfg.providers)) return 'disabled';
    const items = [];
    for (const p of cfg.providers) {
      if (!p || p.enabled === false || !Array.isArray(p.models)) continue;
      for (const m of p.models) {
        if (!m || m.enabled === false) continue;
        items.push([
          String(p.id || ''),
          String(m.slot ?? ''),
          String(m.id || ''),
          String(m.upstreamId || ''),
          String(m.label || ''),
          String(m.effort || ''),
          Array.isArray(m.levels) ? m.levels.join(',') : '',
          Array.isArray(m.roles) ? [...m.roles].sort().join(',') : '',
          m.vision === true ? '1' : '0',
          m.tools === false ? '0' : '1'
        ].join('|'));
      }
    }
    items.sort();
    return items.length ? items.join(';') : 'disabled';
  } catch {
    return 'unknown';
  }
}

function detectCurrentHostLanguageServer(options = {}) {
  try {
    const lsMod = options.languageServerModule || require('./languageServer');
    if (!lsMod || typeof lsMod.getLsProcess !== 'function') return null;
    const proc = lsMod.getLsProcess();
    if (!proc || !Number.isInteger(Number(proc.pid)) || Number(proc.pid) <= 0) {
      return { lsMod, proc: null, pid: null, running: false };
    }
    const exited = (proc.exitCode ?? null) !== null || (proc.signalCode ?? null) !== null;
    return { lsMod, proc, pid: Number(proc.pid), running: !exited };
  } catch {
    return null;
  }
}

async function awaitHostLanguageServerReady(prevPid, options = {}) {
  const timeoutMs = Number.isFinite(Number(options.lsReadyTimeoutMs))
    ? Math.max(200, Number(options.lsReadyTimeoutMs))
    : 4500;
  const pollMs = Number.isFinite(Number(options.lsReadyPollMs))
    ? Math.max(40, Number(options.lsReadyPollMs))
    : 100;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cur = detectCurrentHostLanguageServer(options);
    if (cur && cur.running && cur.pid && cur.pid !== prevPid) {
      let portOk = true;
      try {
        if (typeof cur.lsMod?.getLsPort === 'function') {
          portOk = Number(cur.lsMod.getLsPort()) > 0;
        }
      } catch { }
      if (portOk) {
        return { ready: true, pid: cur.pid, port: typeof cur.lsMod?.getLsPort === 'function' ? Number(cur.lsMod.getLsPort()) : null };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return { ready: false, pid: null, port: null };
}

async function restartCurrentHostLanguageServer(options = {}) {
  const hostLs = detectCurrentHostLanguageServer(options);
  if (hostLs && hostLs.running && hostLs.proc && hostLs.pid) {
    try {
      if (typeof hostLs.lsMod.setIntentionalTermination === 'function') {
        hostLs.lsMod.setIntentionalTermination(false);
      }
      global.__AG_METER_PLANNED_LS_RESTART__ = true;
      const pid = hostLs.pid;
      if (typeof options._terminateHostProc === 'function') {
        await Promise.resolve(options._terminateHostProc(hostLs.proc, pid));
      } else if (process.platform === 'win32') {
        await new Promise((resolve) => {
          execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
            encoding: 'utf8',
            timeout: 5000,
            windowsHide: true
          }, (err) => {
            if (err) {
              try { hostLs.proc.kill('SIGTERM'); } catch { }
            }
            resolve();
          });
        });
      } else {
        try {
          hostLs.proc.kill('SIGTERM');
        } catch {
          try { process.kill(pid, 'SIGTERM'); } catch { }
        }
      }
      const shouldWaitReady = options.awaitLsReady !== undefined
        ? Boolean(options.awaitLsReady)
        : (typeof options._terminateHostProc !== 'function');
      let readyInfo = { ready: false, pid: null, port: null };
      if (shouldWaitReady) {
        readyInfo = await awaitHostLanguageServerReady(pid, options);
      }
      return {
        ok: true,
        mode: 'host-ls-child',
        killed: [`language_server#${pid}`],
        pid,
        lsReady: readyInfo.ready,
        newPid: readyInfo.pid,
        newPort: readyInfo.port
      };
    } catch (err) {
      global.__AG_METER_PLANNED_LS_RESTART__ = false;
      return { ok: false, mode: 'host-ls-child', error: err?.message || 'restart_host_ls_failed' };
    }
  }
  const { restartLanguageServersAsync } = require('./meter-enhance');
  return await restartLanguageServersAsync({
    includeCli: options.includeCli === true,
    parentPid: process.pid,
    onlyCurrentHostChildren: options.onlyCurrentHostChildren !== false
  });
}

async function resolveCustomModelsLsEndpointIfEnabled(options = {}) {
  try {
    const customModelsMod = require('./custom-models');
    const cfgPath = customModelsMod.resolveCustomModelsConfigPath(options);
    const cfg = customModelsMod.readConfig(cfgPath);
    if (!cfg || cfg.enabled !== true) {
      mainCustomModelsLsAttachedEndpoint = null;
      return null;
    }
    const created = customModelsMod.createModels(cfg);
    if (!created || created.enabled !== true) {
      mainCustomModelsLsAttachedEndpoint = null;
      return null;
    }
    const proxyObj = getMainCloudCodeProxy({ customModels: cfg, fixedEndpoint: true });
    try { proxyObj.updateCustomModels?.(cfg); } catch { }
    const state = await proxyObj.applyConfig({
      enabled: true,
      syncLs: false,
      skipProbe: true
    });
    if (!state || !state.localUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(state.localUrl)) {
      return null;
    }
    mainCustomModelsLsAttachedEndpoint = state.localUrl;
    if (!mainCustomModelsFileWatcher && options.watch !== false) {
      try {
        const watchDir = path.dirname(cfgPath);
        const watchBase = path.basename(cfgPath);
        if (fs.existsSync(watchDir)) {
          mainCustomModelsFileWatcher = fs.watch(watchDir, (_ev, fname) => {
            if (fname && String(fname) !== watchBase) return;
            invalidateReadOnlyBridgeCache('customModels');
            try {
              const latest = customModelsMod.readConfig(cfgPath);
              proxyObj.updateCustomModels?.(latest);
            } catch { }
          });
          mainCustomModelsFileWatcher.unref?.();
        }
      } catch { }
    }
    return state.localUrl;
  } catch {
    return null;
  }
}

async function handleCustomModelsAction(payload = {}, options = {}) {
  const customModelsMod = require('./custom-models');
  const catalog = require('./provider-catalog');
  const pricing = require('./model-pricing');
  const cfgPath = customModelsMod.resolveCustomModelsConfigPath(options);

  if (payload && payload.detect) {
    try {
      const entries = await catalog.detect(payload.detect, cfgPath);
      return { ok: true, entries };
    } catch (err) {
      return { ok: false, error: err?.message || 'detect_failed' };
    }
  }

  let prevConfig = {};
  let prevModelsEnabled = false;
  let prevCatalogSig = 'disabled';
  try {
    prevConfig = customModelsMod.readConfig(cfgPath);
    prevModelsEnabled = Boolean(customModelsMod.createModels(prevConfig).enabled);
    prevCatalogSig = buildCustomModelsCatalogSignature(prevConfig);
  } catch { }

  let savedPanel = null;
  if (payload && payload.saveQuickEffort && typeof payload.saveQuickEffort === 'object') {
    try {
      savedPanel = customModelsMod.saveQuickEffort(
        payload.saveQuickEffort.slot,
        payload.saveQuickEffort.effort,
        cfgPath
      );
    } catch (err) {
      return { ok: false, error: err?.message || 'save_quick_effort_failed' };
    }
  } else if (payload && payload.save) {
    try {
      savedPanel = customModelsMod.saveConfig(payload.save, cfgPath);
    } catch (err) {
      return { ok: false, error: err?.message || 'save_custom_models_failed' };
    }
  }

  let fullConfig = {};
  try {
    fullConfig = customModelsMod.readConfig(cfgPath);
  } catch (err) {
    return { ok: false, error: err?.message || 'read_custom_models_failed' };
  }

  const config = savedPanel || customModelsMod.panelConfig(fullConfig);
  let modelsEnabled = false;
  try {
    modelsEnabled = Boolean(customModelsMod.createModels(fullConfig).enabled);
  } catch {
    modelsEnabled = false;
  }
  const nextCatalogSig = buildCustomModelsCatalogSignature(fullConfig);

  const proxyObj = getMainCloudCodeProxy({ customModels: fullConfig, fixedEndpoint: true });
  let lsRestartScheduled = false;
  let lsRestarted = false;
  let lsReady = false;
  let newLsPid = null;
  if (payload && (payload.save || payload.saveQuickEffort)) {
    invalidateReadOnlyBridgeCache('customModels');
    try {
      proxyObj.updateCustomModels?.(fullConfig);
    } catch { }
    const stNow = proxyObj.getStatus();
    if (modelsEnabled) {
      if (!stNow.running || !stNow.enabled) {
        try {
          await proxyObj.applyConfig({
            enabled: true,
            overrides: stNow.overrides || {},
            syncLs: false,
            skipProbe: true
          });
        } catch { }
      }
    }
    const hostLs = detectCurrentHostLanguageServer(options);
    const hasRunningHostLs = Boolean(hostLs && hostLs.running && hostLs.pid);
    const needAttachLs = Boolean(modelsEnabled && !mainCustomModelsLsAttachedEndpoint);
    const needRefreshCatalog = Boolean(modelsEnabled && payload.save && prevCatalogSig !== nextCatalogSig);
    const needDetachLs = Boolean(prevModelsEnabled && !modelsEnabled && mainCustomModelsLsAttachedEndpoint);
    if (needDetachLs) {
      mainCustomModelsLsAttachedEndpoint = null;
    }
    if ((needAttachLs || needRefreshCatalog || needDetachLs) && hasRunningHostLs && options.autoRestartLs !== false) {
      const delayMs = Number.isFinite(Number(options.lsRestartDelayMs))
        ? Math.max(0, Number(options.lsRestartDelayMs))
        : 0;
      if (mainCustomModelsPendingRestartTimer) {
        clearTimeout(mainCustomModelsPendingRestartTimer);
        mainCustomModelsPendingRestartTimer = null;
      }
      if (delayMs === 0) {
        const restartRes = await restartCurrentHostLanguageServer(options);
        lsRestarted = Boolean(restartRes && restartRes.ok);
        lsRestartScheduled = lsRestarted;
        lsReady = Boolean(restartRes && restartRes.lsReady);
        newLsPid = restartRes?.newPid || null;
      } else {
        lsRestartScheduled = true;
        mainCustomModelsPendingRestartTimer = setTimeout(() => {
          mainCustomModelsPendingRestartTimer = null;
          void restartCurrentHostLanguageServer(options);
        }, delayMs);
        mainCustomModelsPendingRestartTimer.unref?.();
      }
    } else if (modelsEnabled && !stNow.languageServerConnected && !mainCustomModelsLsAttachedEndpoint && options.syncLsOnSave !== false) {
      try {
        await proxyObj.applyConfig({
          enabled: true,
          overrides: stNow.overrides || {},
          syncLs: true,
          skipProbe: true
        });
      } catch { }
    }
  }

  const status = proxyObj.getStatus();
  const lsAttached = Boolean(mainCustomModelsLsAttachedEndpoint || status.languageServerConnected);
  const needsLsRestart = Boolean(modelsEnabled && !lsAttached && !lsRestartScheduled);
  return {
    ok: true,
    config,
    presets: catalog.presets,
    prices: pricing.rates,
    status: status.customModels || [],
    brandMeta: customModelsMod.extractCustomModelBrandMeta(fullConfig),
    modelsEnabled,
    connected: lsAttached,
    lsAttached,
    lsRestartScheduled,
    lsRestarted,
    lsReady,
    newLsPid,
    attachedEndpoint: mainCustomModelsLsAttachedEndpoint || (lsRestartScheduled ? status.localUrl : null),
    needsLsRestart
  };
}

async function handleSwarmSessionStatus(payload = {}, options = {}) {
  const { getSwarmSessionStatus } = require('./swarm-native-bridge');
  const req = (typeof payload === 'string') ? { conversationId: payload } : (payload && typeof payload === 'object' ? payload : {});
  return getSwarmSessionStatus({
    conversationId: req.conversationId || '',
    ...(req.appDataDirs ? { appDataDirs: req.appDataDirs } : {}),
    ...(req.force ? { force: true } : {}),
    ...options
  });
}

function buildMainConfigSyncOptions(request = null, extraOptions = {}) {
  const opts = {};
  const injected = extraOptions && typeof extraOptions === 'object'
    ? (extraOptions.configSyncOptions && typeof extraOptions.configSyncOptions === 'object'
      ? extraOptions.configSyncOptions
      : extraOptions)
    : null;
  if (injected) {
    if (typeof injected.stateDir === 'string' && injected.stateDir.trim()) {
      opts.stateDir = injected.stateDir.trim();
    }
    if (typeof injected.transport === 'function') {
      opts.transport = injected.transport;
    }
    for (const key of ['settingsPath', 'modulesPath', 'customModelsPath', 'accountsPath', 'debounceMs', 'onComplete']) {
      if (injected[key] !== undefined) {
        opts[key] = injected[key];
      }
    }
  }
  if (
    process.env.AG_METER_TEST_MODE === '1'
    && request && typeof request === 'object'
    && typeof request.stateDir === 'string' && request.stateDir.trim()
  ) {
    opts.stateDir = request.stateDir.trim();
  }
  return opts;
}

function notifyConfigChangedQuietly(extraOptions = {}) {
  try {
    const { notifyConfigChangedForAutoSync } = require('./meter-config-sync');
    if (typeof notifyConfigChangedForAutoSync === 'function') {
      notifyConfigChangedForAutoSync(buildMainConfigSyncOptions(null, extraOptions));
    }
  } catch { }
}

async function previewConfigBundleNonBlockingMain(rawBundle, options = {}) {
  const configSync = require('./meter-config-sync');
  if (typeof configSync.previewConfigBundleAsync === 'function') {
    return await configSync.previewConfigBundleAsync(rawBundle, options);
  }
  const passphrase = typeof options?.passphrase === 'string' ? options.passphrase : '';
  const lockedOrPlain = configSync.previewConfigBundle(rawBundle, { passphrase: '' });
  if (!lockedOrPlain || !lockedOrPlain.ok || !lockedOrPlain.requiresPassphrase || !passphrase) {
    return lockedOrPlain;
  }
  let envelopeObj = rawBundle;
  if (typeof rawBundle === 'string') {
    try {
      envelopeObj = JSON.parse(rawBundle.trim());
    } catch {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包 JSON 解析失败，文件可能已损坏' };
    }
  }
  const dec = await configSync.decryptConfigBundleAsync(envelopeObj, passphrase);
  if (!dec || !dec.ok) {
    return dec || { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '解密密码错误或密文校验失败' };
  }
  const plainPreview = configSync.previewConfigBundle(dec.bundle, { passphrase: '' });
  if (!plainPreview || !plainPreview.ok) {
    return plainPreview || { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包预览失败' };
  }
  return {
    ...plainPreview,
    requiresPassphrase: false,
    meta: {
      ...(plainPreview.meta || {}),
      encrypted: true
    }
  };
}

async function handleConfigBackupSyncRoute(routeOrPayload, request, extraOptions = {}) {
  let rawRoute = '';
  let req = {};
  if (routeOrPayload && typeof routeOrPayload === 'object') {
    if (typeof routeOrPayload.route === 'string' && routeOrPayload.route.trim()) {
      rawRoute = routeOrPayload.route.trim();
      if (routeOrPayload.body && typeof routeOrPayload.body === 'object' && !Array.isArray(routeOrPayload.body)) {
        req = routeOrPayload.body;
      } else {
        const rest = { ...routeOrPayload };
        delete rest.route;
        delete rest.body;
        req = rest;
      }
    } else if (typeof routeOrPayload.action === 'string' && routeOrPayload.action.trim()) {
      rawRoute = routeOrPayload.action.trim();
      if (routeOrPayload.body && typeof routeOrPayload.body === 'object' && !Array.isArray(routeOrPayload.body)) {
        req = routeOrPayload.body;
      } else {
        const rest = { ...routeOrPayload };
        delete rest.action;
        delete rest.body;
        req = rest;
      }
    }
  } else {
    rawRoute = String(routeOrPayload || '').trim();
    req = request && typeof request === 'object' && !Array.isArray(request) ? request : {};
  }

  const routePath = rawRoute ? (rawRoute.startsWith('/') ? rawRoute : '/' + rawRoute) : '';

  if (routePath === '/config-backup-export') {
    try {
      const { exportConfigBundleAsync } = require('./meter-config-sync');
      const syncOpts = buildMainConfigSyncOptions(req, extraOptions);
      return await exportConfigBundleAsync({
        ...syncOpts,
        includeCredentials: req?.includeCredentials === true,
        passphrase: typeof req?.passphrase === 'string' ? req.passphrase : '',
        ...(req?.extraUserMetadata && typeof req.extraUserMetadata === 'object'
          ? { extraUserMetadata: req.extraUserMetadata }
          : {})
      });
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_EXPORT_FAILED', error: err?.message || 'config_backup_export_failed' };
    }
  }

  if (routePath === '/config-backup-preview') {
    try {
      return await previewConfigBundleNonBlockingMain(req?.bundle, {
        passphrase: typeof req?.passphrase === 'string' ? req.passphrase : ''
      });
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_INVALID_BUNDLE', error: err?.message || 'config_backup_preview_failed' };
    }
  }

  if (routePath === '/config-backup-import') {
    try {
      const { importConfigBundleAsync } = require('./meter-config-sync');
      const syncOpts = buildMainConfigSyncOptions(req, extraOptions);
      const out = await importConfigBundleAsync(req?.bundle, {
        ...syncOpts,
        passphrase: typeof req?.passphrase === 'string' ? req.passphrase : '',
        ...(typeof req?.includeCredentials === 'boolean' ? { includeCredentials: req.includeCredentials } : {})
      });
      if (out && out.ok) invalidateReadOnlyBridgeCache('all');
      return out;
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_IMPORT_FAILED', error: err?.message || 'config_backup_import_failed' };
    }
  }

  if (routePath === '/config-backup-snapshots') {
    try {
      const { listConfigSnapshots } = require('./meter-config-sync');
      return listConfigSnapshots(buildMainConfigSyncOptions(req, extraOptions));
    } catch (err) {
      return { ok: false, snapshots: [], error: err?.message || 'config_backup_snapshots_failed' };
    }
  }

  if (routePath === '/config-backup-restore-snapshot') {
    try {
      const { restoreConfigSnapshot } = require('./meter-config-sync');
      const out = restoreConfigSnapshot(
        typeof req?.snapshotId === 'string' ? req.snapshotId : '',
        buildMainConfigSyncOptions(req, extraOptions)
      );
      if (out && out.ok) invalidateReadOnlyBridgeCache('all');
      return out;
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_SNAPSHOT_RESTORE_FAILED', error: err?.message || 'config_backup_restore_failed' };
    }
  }

  if (routePath === '/config-sync-status') {
    try {
      const { getSyncStatus } = require('./meter-config-sync');
      return getSyncStatus(buildMainConfigSyncOptions(req, extraOptions));
    } catch (err) {
      return { ok: false, error: err?.message || 'config_sync_status_failed' };
    }
  }

  if (routePath === '/config-sync-save') {
    try {
      const { saveSyncSettings } = require('./meter-config-sync');
      return saveSyncSettings(req && typeof req === 'object' ? req : {}, buildMainConfigSyncOptions(req, extraOptions));
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_SYNC_SAVE_FAILED', error: err?.message || 'config_sync_save_failed' };
    }
  }

  if (routePath === '/config-sync-run') {
    try {
      const { runConfigSync } = require('./meter-config-sync');
      const out = await runConfigSync(
        {
          action: req?.action,
          passphrase: typeof req?.passphrase === 'string' ? req.passphrase : '',
          force: Boolean(req?.force)
        },
        buildMainConfigSyncOptions(req, extraOptions)
      );
      if (out && out.ok && String(req?.action || '').toLowerCase() === 'pull') {
        invalidateReadOnlyBridgeCache('all');
      }
      return out;
    } catch (err) {
      return { ok: false, code: err?.code || 'ERR_SYNC_FAILED', error: err?.message || 'config_sync_run_failed' };
    }
  }

  return { ok: false, code: 'ERR_UNKNOWN_ROUTE', error: 'unknown_config_backup_sync_route' };
}

function buildMainCloudCodeContextStatusPayload() {
  try {
    const proxyObj = getMainCloudCodeProxy();
    const st = proxyObj.getStatus();
    const saved = getPluginSettings();
    return {
      ok: true,
      ...st,
      savedEnabled: Boolean(saved?.cloudCodeContextProxyEnabled),
      savedAutoRebind: Boolean(saved?.cloudCodeContextAutoRebind),
      savedOverrides: (saved?.cloudCodeContextOverrides && typeof saved.cloudCodeContextOverrides === 'object')
        ? saved.cloudCodeContextOverrides
        : {}
    };
  } catch (e) {
    return { ok: false, error: e?.message || 'cloudcode_proxy_unavailable' };
  }
}

function maybeStartMainCloudCodeProxyBootRestore(options = {}) {
  const bypassTestGuard = options.forceForTest === true;
  if (!bypassTestGuard) {
    if (mainCloudCodeProxyBootStarted) return;
    mainCloudCodeProxyBootStarted = true;
    if (
      !app
      || typeof app.whenReady !== 'function'
      || process.env.AG_METER_TEST_MODE === '1'
      || process.env.NODE_ENV === 'test'
      || Boolean(process.env.NODE_TEST_CONTEXT)
    ) {
      return;
    }
  }
  try {
    const readSettings = typeof options.getPluginSettings === 'function' ? options.getPluginSettings : getPluginSettings;
    const saved = readSettings();
    if (saved?.cloudCodeContextProxyEnabled !== true) return { ok: true, skipped: true, reason: 'disabled' };
    const { DEFAULT_CONTEXT_OVERRIDE_SPEC } = require('./cloudcode-proxy');
    const proxyObj = options.proxyObj || getMainCloudCodeProxy();
    const savedOverrides = saved.cloudCodeContextOverrides;
    const hasSavedOverrides = savedOverrides && typeof savedOverrides === 'object' && !Array.isArray(savedOverrides) && Object.keys(savedOverrides).length > 0;
    const effectiveOverrides = hasSavedOverrides ? savedOverrides : { '*': DEFAULT_CONTEXT_OVERRIDE_SPEC };
    const effectiveAutoRebind = saved?.cloudCodeContextAutoRebind === true;

    const attachedEndpoint = options.attachedEndpoint !== undefined
      ? options.attachedEndpoint
      : mainCustomModelsLsAttachedEndpoint;
    if (attachedEndpoint) {
      if (typeof proxyObj.applyConfig === 'function') {
        const syncPromise = Promise.resolve(proxyObj.applyConfig({
          enabled: true,
          overrides: effectiveOverrides,
          autoRebind: effectiveAutoRebind,
          syncLs: false,
          skipProbe: true
        })).catch(() => ({ ok: false }));
        return {
          ok: true,
          mode: 'memory_sync_only',
          attachedEndpoint,
          promise: syncPromise
        };
      }
      return { ok: true, mode: 'memory_sync_only', attachedEndpoint };
    }

    if (typeof proxyObj.startBootRestore !== 'function') return { ok: false, skipped: true, reason: 'unsupported' };
    const task = proxyObj.startBootRestore({
      overrides: effectiveOverrides,
      autoRebind: effectiveAutoRebind,
      syncLs: true,
      isCancelled: () => {
        if (isAppQuitting) return true;
        try {
          return readSettings()?.cloudCodeContextProxyEnabled !== true;
        } catch {
          return false;
        }
      }
    });
    return { ok: true, mode: 'boot_restore', task };
  } catch {
    return { ok: false };
  }
}

function setMainCustomModelsLsAttachedEndpointForTest(nextEndpoint) {
  mainCustomModelsLsAttachedEndpoint = nextEndpoint ? String(nextEndpoint) : null;
}

function resetMainCloudCodeProxyBootStateForTest() {
  mainCloudCodeProxyBootStarted = false;
  mainCustomModelsLsAttachedEndpoint = null;
}

function resolveBootChineseSnapshot(customAsarPath = null) {
  const rawAsarTarget = customAsarPath || process.env.AG_METER_TEST_HOST_ASAR || null;
  const asarKey = rawAsarTarget
    ? (process.platform === 'win32' ? path.resolve(String(rawAsarTarget)).toLowerCase() : path.resolve(String(rawAsarTarget)))
    : '__default_asar__';
  const key = `${String(process.env.AG_METER_STATE_DIR || '__default__')}::${asarKey}`;
  if (bootChineseSnapshots.has(key)) return bootChineseSnapshots.get(key);
  let snap = { enabled: false, language: 'en' };
  try {
    const { loadModulesConfig, inspectDiskModules } = require('./modules-config');
    const cfg = loadModulesConfig();
    const disk = inspectDiskModules(rawAsarTarget);
    const ch = cfg?.modules?.chinese || {};
    const diskReady = disk.chineseReady !== undefined ? Boolean(disk.chineseReady) : Boolean(disk.chinese);
    const active = Boolean(ch.enabled && String(ch.language || '').toLowerCase() !== 'en' && diskReady);
    snap = {
      enabled: active,
      language: String(ch.language || (ch.enabled ? 'zh-CN' : 'en'))
    };
  } catch { }
  bootChineseSnapshots.set(key, snap);
  return snap;
}
try { resolveBootChineseSnapshot(); } catch { }

function buildRuntimeModulesMeta(cfg, customAsarPath = null) {
  const diskProxy = cfg?.modules?.proxy || {};
  const diskEnabled = Boolean(diskProxy.enabled);
  const diskUrl = normalizeProxyUrl(diskProxy.proxyUrl || '');
  const diskBypass = normalizeBypassListForCompare(diskProxy.bypassList || '');
  const runtimeEnabled = Boolean(bootProxySnapshot.enabled);
  const runtimeUrl = normalizeProxyUrl(bootProxySnapshot.proxyUrl || '');
  const runtimeBypass = normalizeBypassListForCompare(bootProxySnapshot.bypassList || '');
  const proxyNeedsRestart = runtimeEnabled !== diskEnabled ||
    (diskEnabled && runtimeEnabled && (diskUrl !== runtimeUrl || diskBypass !== runtimeBypass));
  const bootZh = resolveBootChineseSnapshot(customAsarPath);
  const diskCh = cfg?.modules?.chinese || {};
  const diskZhActive = Boolean(diskCh.enabled && String(diskCh.language || '').toLowerCase() !== 'en');
  return {
    injectedAtStartup: Boolean(bootProxySnapshot.injectedAtStartup),
    proxyActive: runtimeEnabled,
    runtimeProxyUrl: redactProxyUrl(runtimeUrl) || null,
    runtimeBypassList: typeof bootProxySnapshot.bypassList === 'string' ? bootProxySnapshot.bypassList : null,
    proxyNeedsRestart,
    languageServerProxy,
    chineseActive: Boolean(bootZh.enabled),
    chineseBootLanguage: bootZh.language,
    chineseNeedsRestart: diskZhActive !== Boolean(bootZh.enabled)
  };
}

function ensureProxyEnvironment(targetEnv = process.env) {
  try {
    const env = applyProxyEnvironment(targetEnv, { overrideExisting: true });
    if (targetEnv !== process.env) {
      const url = env.HTTPS_PROXY;
      const httpConsistent = Boolean(url && ['HTTP_PROXY', 'http_proxy', 'https_proxy'].every(key => env[key] === url));
      const allConsistent = Boolean(env.ALL_PROXY && env.all_proxy === env.ALL_PROXY);
      languageServerProxy = {
        endpoint: redactProxyUrl(url),
        configured: httpConsistent && allConsistent && env.NODE_USE_ENV_PROXY === '1',
        bypassConsistent: (env.NO_PROXY || '') === (env.no_proxy || '')
      };
    }
    return env;
  } catch {
    return targetEnv;
  }
}
ensureProxyEnvironment(process.env);
exports.ensureProxyEnvironment = ensureProxyEnvironment;

function buildBootBackendPayload() {
  return {
    backendVersion: PROJECT_VERSION,
    backendSource: 'electron-ipc',
    pid: process.pid,
    startedAt: MAIN_STARTED_AT,
    capabilities: { ...MAIN_CAPABILITIES }
  };
}

const DIAGNOSTIC_LOG_MAX_BYTES = 512 * 1024;
const DIAGNOSTIC_LOG_KEEP_BYTES = 128 * 1024;
const DIAGNOSTIC_LOG_MAX_QUEUE = 200;
const diagnosticLogQueue = [];
let diagnosticFlushPromise = null;
let diagnosticDirReadyFor = null;
const LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES = 256 * 1024;
const LARGE_METER_SOURCE_CACHE_TTL_MS = 12000;
const meterSourceFileCache = new Map();
let meterSourceCacheTrimTimer = null;
let meterSourceCacheActiveTtlMs = LARGE_METER_SOURCE_CACHE_TTL_MS;

async function trimDiagnosticLogIfNeeded(logFile) {
  try {
    const st = await fs.promises.stat(logFile).catch(() => null);
    if (!st || !st.isFile() || st.size <= DIAGNOSTIC_LOG_MAX_BYTES) return;
    const keepBytes = Math.min(DIAGNOSTIC_LOG_KEEP_BYTES, st.size);
    const startOffset = Math.max(0, st.size - keepBytes);
    const handle = await fs.promises.open(logFile, 'r');
    try {
      const buf = Buffer.allocUnsafe(keepBytes);
      const { bytesRead } = await handle.read(buf, 0, keepBytes, startOffset);
      let tail = buf.subarray(0, bytesRead).toString('utf8');
      if (startOffset > 0) {
        const nlIdx = tail.indexOf('\n');
        if (nlIdx >= 0 && nlIdx + 1 < tail.length) {
          tail = tail.slice(nlIdx + 1);
        }
      }
      await fs.promises.writeFile(logFile, tail, 'utf8');
    } finally {
      await handle.close().catch(() => { });
    }
  } catch { }
}

async function flushDiagnosticLogQueue() {
  while (diagnosticLogQueue.length > 0) {
    const first = diagnosticLogQueue[0];
    const targetDir = first.logDir;
    const targetFile = first.logFile;
    let batch = '';
    while (diagnosticLogQueue.length > 0 && diagnosticLogQueue[0].logFile === targetFile) {
      batch += diagnosticLogQueue.shift().line;
    }
    try {
      if (diagnosticDirReadyFor !== targetDir) {
        await fs.promises.mkdir(targetDir, { recursive: true });
        diagnosticDirReadyFor = targetDir;
      }
      await fs.promises.appendFile(targetFile, batch, 'utf8');
      await trimDiagnosticLogIfNeeded(targetFile);
    } catch {
      diagnosticDirReadyFor = null;
    }
  }
}

function logDiagnostic(stage, details = {}) {
  try {
    const logDir = getStateDir();
    const logFile = path.join(logDir, 'meter-stage-diagnostics.log');
    const time = new Date().toISOString();
    const line = `[${time}] [STAGE:${stage}] ${JSON.stringify(details)}\n`;
    if (diagnosticLogQueue.length >= DIAGNOSTIC_LOG_MAX_QUEUE) {
      diagnosticLogQueue.shift();
    }
    diagnosticLogQueue.push({ logDir, logFile, line });
    if (!diagnosticFlushPromise) {
      const startFlush = () => {
        diagnosticFlushPromise = flushDiagnosticLogQueue()
          .catch(() => { })
          .finally(() => {
            diagnosticFlushPromise = null;
            if (diagnosticLogQueue.length > 0) {
              startFlush();
            }
          });
      };
      startFlush();
    }
  } catch { }
}

async function flushDiagnosticLogsForTest() {
  while (diagnosticFlushPromise || diagnosticLogQueue.length > 0) {
    if (diagnosticFlushPromise) {
      await diagnosticFlushPromise;
    } else {
      await flushDiagnosticLogQueue();
    }
  }
}

function cancelMeterSourceCacheTrimTimer() {
  if (meterSourceCacheTrimTimer) {
    clearTimeout(meterSourceCacheTrimTimer);
    meterSourceCacheTrimTimer = null;
  }
}

function scheduleLargeMeterSourceCacheTrim(ttlMs = LARGE_METER_SOURCE_CACHE_TTL_MS) {
  const resolvedTtlMs = Number.isFinite(Number(ttlMs)) && Number(ttlMs) > 0
    ? Math.max(10, Math.floor(Number(ttlMs)))
    : LARGE_METER_SOURCE_CACHE_TTL_MS;
  meterSourceCacheActiveTtlMs = resolvedTtlMs;
  cancelMeterSourceCacheTrimTimer();
  meterSourceCacheTrimTimer = setTimeout(() => {
    meterSourceCacheTrimTimer = null;
    const now = Date.now();
    let nextExpireWaitMs = Infinity;
    for (const [key, entry] of Array.from(meterSourceFileCache.entries())) {
      if (!entry || Number(entry.size || 0) <= LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES) continue;
      const entryTtlMs = Number.isFinite(Number(entry.ttlMs)) && Number(entry.ttlMs) > 0
        ? Number(entry.ttlMs)
        : meterSourceCacheActiveTtlMs;
      const ageMs = now - Number(entry.lastAccessAt || 0);
      if (ageMs >= entryTtlMs) {
        meterSourceFileCache.delete(key);
      } else {
        nextExpireWaitMs = Math.min(nextExpireWaitMs, Math.max(10, entryTtlMs - ageMs));
      }
    }
    if (Number.isFinite(nextExpireWaitMs)) {
      scheduleLargeMeterSourceCacheTrim(nextExpireWaitMs);
    }
  }, resolvedTtlMs);
  if (typeof meterSourceCacheTrimTimer.unref === 'function') {
    meterSourceCacheTrimTimer.unref();
  }
}

function getMeterSourceCacheStatsForTest() {
  let cachedBytes = 0;
  let largeEntryCount = 0;
  let largeCachedBytes = 0;
  for (const entry of meterSourceFileCache.values()) {
    const bytes = Number(entry?.byteLength ?? entry?.size ?? 0);
    cachedBytes += bytes;
    if (Number(entry?.size || 0) > LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES) {
      largeEntryCount += 1;
      largeCachedBytes += bytes;
    }
  }
  return {
    entryCount: meterSourceFileCache.size,
    size: meterSourceFileCache.size,
    cachedBytes,
    totalBytes: cachedBytes,
    largeEntryCount,
    largeCachedBytes,
    hasTrimTimer: Boolean(meterSourceCacheTrimTimer),
    largeThresholdBytes: LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES,
    largeTtlMs: LARGE_METER_SOURCE_CACHE_TTL_MS
  };
}

function trimMeterSourceCache(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const includeAll = opts.includeAll === true;
  const hasMaxIdle = opts.maxIdleMs !== undefined && Number.isFinite(Number(opts.maxIdleMs));
  const maxIdleMs = hasMaxIdle ? Math.max(0, Number(opts.maxIdleMs)) : 0;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  let trimmedEntries = 0;
  let trimmedBytes = 0;
  if (includeAll) {
    cancelMeterSourceCacheTrimTimer();
    for (const entry of meterSourceFileCache.values()) {
      trimmedEntries += 1;
      trimmedBytes += Number(entry?.byteLength ?? entry?.size ?? 0);
    }
    meterSourceFileCache.clear();
    return {
      trimmedEntries,
      trimmedBytes,
      remainingEntries: 0,
      cachedBytes: 0
    };
  }
  let remainingLarge = 0;
  for (const [key, entry] of Array.from(meterSourceFileCache.entries())) {
    const size = Number(entry?.size || 0);
    if (size <= LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES) continue;
    const idleElapsed = nowMs - Number(entry?.lastAccessAt || 0);
    const shouldEvict = !hasMaxIdle || (maxIdleMs <= 0 ? idleElapsed >= 0 : idleElapsed >= maxIdleMs);
    if (shouldEvict) {
      trimmedEntries += 1;
      trimmedBytes += Number(entry?.byteLength ?? size);
      meterSourceFileCache.delete(key);
    } else {
      remainingLarge += 1;
    }
  }
  if (remainingLarge === 0) {
    cancelMeterSourceCacheTrimTimer();
  }
  const afterStats = getMeterSourceCacheStatsForTest();
  return {
    trimmedEntries,
    trimmedBytes,
    remainingEntries: afterStats.entryCount,
    cachedBytes: afterStats.cachedBytes
  };
}

function readCachedSourceFile(filePath, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const ttlMs = Number.isFinite(Number(opts.ttlMs)) && Number(opts.ttlMs) > 0
    ? Math.max(10, Math.floor(Number(opts.ttlMs)))
    : LARGE_METER_SOURCE_CACHE_TTL_MS;
  const resolved = path.resolve(filePath);
  const st = fs.statSync(resolved);
  const isLarge = st.size > LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES;
  const cached = meterSourceFileCache.get(resolved);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
    const effectiveTtl = Number.isFinite(Number(cached.ttlMs)) && Number(cached.ttlMs) > 0 ? Number(cached.ttlMs) : ttlMs;
    if (!isLarge || (nowMs - Number(cached.lastAccessAt || 0)) < effectiveTtl) {
      cached.lastAccessAt = nowMs;
      if (isLarge) {
        cached.ttlMs = ttlMs;
        scheduleLargeMeterSourceCacheTrim(ttlMs);
      }
      return cached.content;
    }
    meterSourceFileCache.delete(resolved);
  }
  const content = fs.readFileSync(resolved, 'utf8');
  const byteLength = Buffer.byteLength(content, 'utf8');
  meterSourceFileCache.set(resolved, {
    size: st.size,
    byteLength,
    mtimeMs: st.mtimeMs,
    lastAccessAt: nowMs,
    ...(isLarge ? { ttlMs } : {}),
    content
  });
  if (isLarge) {
    scheduleLargeMeterSourceCacheTrim(ttlMs);
  }
  return content;
}

function clearMeterSourceCacheForTest() {
  trimMeterSourceCache({ includeAll: true });
}

function getMeterSource() {
  try {
    const coreCode = readCachedSourceFile(path.join(__dirname, 'meter-core.js'));
    const rendererCode = readCachedSourceFile(path.join(__dirname, 'meter-renderer.js'));
    let bootstrap = `window.__AGContextMeterBootBackend = ${JSON.stringify(buildBootBackendPayload())};\n`;
    try {
      const settingsSnap = getPluginSettings();
      if (settingsSnap && settingsSnap.ok) {
        bootstrap += `window.__AGContextMeterSettings = ${JSON.stringify(settingsSnap)};\n`;
      }
    } catch { }
    try {
      const { readHostThemeConfig } = require('./local-api');
      const hostThemeSnap = readHostThemeConfig();
      if (hostThemeSnap && hostThemeSnap.ok) {
        bootstrap += `window.__AGHostThemeConfig = ${JSON.stringify(hostThemeSnap)};\n`;
      }
    } catch { }
    try {
      const { loadModulesConfig } = require('./modules-config');
      const mCfg = loadModulesConfig();
      if (mCfg?.modules?.chinese) {
        bootstrap += `window.__AGY_CHINESE_CONFIG__ = ${JSON.stringify(mCfg.modules.chinese)};\n`;
      }
    } catch { }
    try {
      const { readOfficialPluginEnabledState } = require('./host-guard');
      const pState = readOfficialPluginEnabledState();
      if (pState && typeof pState === 'object') {
        bootstrap += `window.__AGContextMeterOfficialPluginState = ${JSON.stringify(pState)};\n`;
      }
    } catch { }
    return `(() => {
  try {
    ${bootstrap}
    ${coreCode}
    ${rendererCode}
    return true;
  } catch (fatalErr) {
    const msg = String(fatalErr && fatalErr.stack ? fatalErr.stack : fatalErr);
    console.error('[Context Meter Fatal Init Error]:', msg);
    try { window.__AGContextMeterFatalError = msg; } catch {}
    try { window.__AGContextMeterActiveHost?.__agForceDispose?.(); } catch {}
    return false;
  }
})();`;
  } catch (e) {
    return '';
  }
}

function isLoopbackHostname(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

function isLocalMainFrameSender(event) {
  try {
    const rawUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    const url = new URL(rawUrl);
    const portNum = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : (url.protocol === 'http:' ? 80 : 0));
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !isLoopbackHostname(url.hostname) || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    if (event.senderFrame && event.sender?.mainFrame && event.senderFrame !== event.sender.mainFrame) return null;
    return url;
  } catch {
    return null;
  }
}

async function readRendererCsrfTokenFromSender(sender, expectedOrigin) {
  const safeOrigin = normalizeLoopbackOrigin(expectedOrigin);
  if (!safeOrigin || !sender || sender.isDestroyed?.() || typeof sender.executeJavaScript !== 'function') {
    return null;
  }
  try {
    const curUrl = typeof sender.getURL === 'function' ? String(sender.getURL() || '') : '';
    if (curUrl) {
      const curOrigin = normalizeLoopbackOrigin(curUrl);
      if (curOrigin && curOrigin !== safeOrigin) return null;
    }
  } catch {
    return null;
  }
  const script = `(() => {
    try {
      if (window.location && window.location.origin !== ${JSON.stringify(safeOrigin)}) return '';
      const cfg = window.__APP_CONFIG__;
      const direct = typeof cfg?.csrfToken === 'string' ? cfg.csrfToken.trim() : '';
      if (direct) return direct;
      for (const store of [window.localStorage, window.sessionStorage]) {
        try {
          const v = String(store?.getItem?.('agy_session_csrf_token') || '').trim();
          if (v) return v;
        } catch {}
      }
      return '';
    } catch { return ''; }
  })()`;
  try {
    const res = await Promise.race([
      sender.executeJavaScript(script, true),
      new Promise(resolve => setTimeout(() => resolve(''), 600))
    ]);
    const clean = typeof res === 'string' ? res.trim() : '';
    return clean || null;
  } catch {
    return null;
  }
}

function createSenderCsrfResolver(event, expectedOrigin) {
  const sender = event?.sender;
  if (!sender || sender.isDestroyed?.() || typeof sender.executeJavaScript !== 'function' || !expectedOrigin) {
    return undefined;
  }
  return async (targetOrigin) => {
    if (targetOrigin && targetOrigin !== expectedOrigin) return null;
    return readRendererCsrfTokenFromSender(sender, expectedOrigin);
  };
}

function createSenderQuotaRpcFetcher(event, expectedOrigin) {
  const sender = event?.sender;
  if (!sender || sender.isDestroyed?.() || typeof sender.executeJavaScript !== 'function' || !expectedOrigin) {
    return undefined;
  }
  return async (targetOrigin) => {
    if (targetOrigin && targetOrigin !== expectedOrigin) return null;
    if (sender.isDestroyed?.()) return null;
    try {
      const curUrl = typeof sender.getURL === 'function' ? String(sender.getURL() || '') : '';
      if (curUrl && new URL(curUrl).origin !== expectedOrigin) return null;
    } catch {
      return null;
    }
    const script = `(async () => {
      try {
        if (window.location && window.location.origin !== ${JSON.stringify(expectedOrigin)}) return null;
        if (typeof fetch !== 'function') return null;
        const cfg = window.__APP_CONFIG__;
        let csrf = typeof cfg?.csrfToken === 'string' ? cfg.csrfToken.trim() : '';
        if (!csrf) {
          for (const store of [window.localStorage, window.sessionStorage]) {
            try {
              const v = String(store?.getItem?.('agy_session_csrf_token') || '').trim();
              if (v) { csrf = v; break; }
            } catch {}
          }
        }
        const headers = { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' };
        if (csrf) headers['x-codeium-csrf-token'] = csrf;
        const callRpc = async (method) => {
          const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
          try {
            const resp = await fetch('/exa.language_server_pb.LanguageServerService/' + method, {
              method: 'POST',
              credentials: 'same-origin',
              headers,
              body: '{}',
              ...(ctrl ? { signal: ctrl.signal } : {})
            });
            if (!resp || !resp.ok) return null;
            return await resp.json();
          } catch {
            return null;
          } finally {
            if (timer) clearTimeout(timer);
          }
        };
        const [userStatusRes, quotaSummaryRes] = await Promise.all([
          callRpc('GetUserStatus'),
          callRpc('RetrieveUserQuotaSummary')
        ]);
        if (!userStatusRes && !quotaSummaryRes) return null;
        return { userStatusRes: userStatusRes || null, quotaSummaryRes: quotaSummaryRes || null };
      } catch {
        return null;
      }
    })()`;
    try {
      const out = await Promise.race([
        sender.executeJavaScript(script, true),
        new Promise(resolve => setTimeout(() => resolve(null), 12000))
      ]);
      return (out && typeof out === 'object') ? out : null;
    } catch {
      return null;
    }
  };
}

function matchesSenderWebContents(candidate, sender) {
  if (!candidate || !sender) return false;
  if (candidate === sender) return true;
  if (sender.id != null && candidate.id != null && candidate.id === sender.id) return true;
  return false;
}

function windowContainsSenderView(win, sender) {
  if (!win || !sender || win.isDestroyed?.()) return false;
  if (matchesSenderWebContents(win.webContents, sender)) return true;

  const visited = new Set();
  const stack = [];
  const pushView = (v) => {
    if (!v || typeof v !== 'object' || visited.has(v)) return;
    visited.add(v);
    stack.push(v);
  };

  try {
    if (win.contentView) pushView(win.contentView);
  } catch { }
  try {
    if (typeof win.getBrowserViews === 'function') {
      for (const bv of win.getBrowserViews() || []) pushView(bv);
    }
  } catch { }

  while (stack.length > 0) {
    const view = stack.pop();
    try {
      if (matchesSenderWebContents(view.webContents, sender)) return true;
    } catch { }
    try {
      const children = view.children;
      if (Array.isArray(children)) {
        for (const child of children) pushView(child);
      }
    } catch { }
    try {
      if (view.contentView) pushView(view.contentView);
    } catch { }
  }
  return false;
}

function resolveTargetWindow(sender, deps = null) {
  if (!sender) return null;
  let electronMod = deps && deps.electron ? deps.electron : null;
  if (!electronMod) {
    try { electronMod = require('electron'); } catch { electronMod = null; }
  }
  const BrowserWindowCls = electronMod?.BrowserWindow;
  const BaseWindowCls = electronMod?.BaseWindow;

  try {
    if (BrowserWindowCls && typeof BrowserWindowCls.fromWebContents === 'function') {
      const direct = BrowserWindowCls.fromWebContents(sender);
      if (direct && !direct.isDestroyed?.()) return direct;
    }
  } catch { }

  try {
    const utils = (deps && Object.prototype.hasOwnProperty.call(deps, 'hostUtils'))
      ? deps.hostUtils
      : require('./utils');
    if (utils && typeof utils.resolveHubWindowFromWebContents === 'function') {
      const hubWin = utils.resolveHubWindowFromWebContents(sender);
      if (hubWin && !hubWin.isDestroyed?.()) return hubWin;
    }
  } catch { }

  const candidateWins = new Set();
  try {
    if (BaseWindowCls && typeof BaseWindowCls.getAllWindows === 'function') {
      for (const w of BaseWindowCls.getAllWindows() || []) {
        if (w && !w.isDestroyed?.()) candidateWins.add(w);
      }
    }
  } catch { }
  try {
    if (BrowserWindowCls && typeof BrowserWindowCls.getAllWindows === 'function') {
      for (const w of BrowserWindowCls.getAllWindows() || []) {
        if (w && !w.isDestroyed?.()) candidateWins.add(w);
      }
    }
  } catch { }

  for (const win of candidateWins) {
    if (windowContainsSenderView(win, sender)) return win;
  }
  return null;
}

function createWindowDragController(deps = {}) {
  const sessions = new Map();
  const destroyHookedSenders = new WeakSet();
  const clampNum = (val, min, max) => Math.min(max, Math.max(min, val));

  const getElectron = () => {
    if (deps && deps.electron) return deps.electron;
    try { return require('electron'); } catch { return null; }
  };

  const resolveWin = (sender) => {
    if (typeof deps?.resolveTargetWindow === 'function') {
      return deps.resolveTargetWindow(sender);
    }
    return resolveTargetWindow(sender, deps);
  };

  const checkLocalSender = (event) => {
    if (typeof deps?.isLocalMainFrameSender === 'function') {
      return deps.isLocalMainFrameSender(event);
    }
    return isLocalMainFrameSender(event);
  };

  const getSenderKey = (sender) => {
    if (!sender) return null;
    if (sender.id != null) return `id:${sender.id}`;
    return sender;
  };

  const readCursorScreenPoint = (payload) => {
    try {
      const electronMod = getElectron();
      if (electronMod?.screen && typeof electronMod.screen.getCursorScreenPoint === 'function') {
        const pt = electronMod.screen.getCursorScreenPoint();
        if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
          return { x: Number(pt.x), y: Number(pt.y), source: 'screen' };
        }
      }
    } catch { }
    const sx = Number(payload?.screenX);
    const sy = Number(payload?.screenY);
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      return { x: sx, y: sy, source: 'renderer' };
    }
    return null;
  };

  const readWindowBounds = (win) => {
    try {
      const b = typeof win?.getBounds === 'function' ? win.getBounds() : null;
      if (!b || typeof b !== 'object') return null;
      const x = Number(b.x);
      const y = Number(b.y);
      const width = Number(b.width);
      const height = Number(b.height);
      if (![x, y, width, height].every(Number.isFinite)) return null;
      return { x, y, width, height };
    } catch {
      return null;
    }
  };

  const applyWindowBounds = (win, bounds) => {
    if (!win || !bounds) return false;
    if (typeof win.setBounds === 'function') {
      win.setBounds({
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height)
      });
      return true;
    }
    if (typeof win.setPosition === 'function') {
      win.setPosition(Math.round(bounds.x), Math.round(bounds.y));
      return true;
    }
    return false;
  };

  const bindSenderDestroyCleanup = (sender, senderKey) => {
    if (!sender || typeof sender !== 'object' || destroyHookedSenders.has(sender)) return;
    if (typeof sender.once !== 'function') return;
    destroyHookedSenders.add(sender);
    try {
      sender.once('destroyed', () => {
        sessions.delete(senderKey);
      });
    } catch { }
  };

  const handleMove = (event, payload = {}) => {
    if (!checkLocalSender(event)) return { ok: false, reason: 'forbidden' };
    const senderKey = getSenderKey(event?.sender);
    if (senderKey == null) return { ok: false, reason: 'no_sender' };
    const session = sessions.get(senderKey);
    if (!session) return { ok: false, reason: 'no_session' };

    const win = session.win;
    if (!win || win.isDestroyed?.() || win.isFullScreen?.()) {
      sessions.delete(senderKey);
      return { ok: false, reason: 'unavailable' };
    }

    const cursor = readCursorScreenPoint(payload);
    if (!cursor) return { ok: false, reason: 'no_cursor' };

    const dx = cursor.x - session.startCursor.x;
    const dy = cursor.y - session.startCursor.y;

    if (session.wasMaximized) {
      if (Math.hypot(dx, dy) < 5) {
        return { ok: true, skipped: true, maximized: true };
      }
      try { win.unmaximize?.(); } catch { }
      const restored = readWindowBounds(win) || session.startBounds;
      const ratioX = clampNum(
        (session.startCursor.x - session.startBounds.x) / Math.max(1, session.startBounds.width),
        0.08,
        0.92
      );
      const anchorX = Math.round(cursor.x - restored.width * ratioX);
      const anchorY = Math.round(cursor.y - clampNum(session.clientY || 18, 8, 36));
      session.wasMaximized = false;
      session.startCursor = { x: cursor.x, y: cursor.y };
      session.startBounds = {
        x: anchorX,
        y: anchorY,
        width: restored.width,
        height: restored.height
      };
      applyWindowBounds(win, session.startBounds);
      return { ok: true, unmaximized: true, bounds: { ...session.startBounds } };
    }

    const nextBounds = {
      x: Math.round(session.startBounds.x + dx),
      y: Math.round(session.startBounds.y + dy),
      width: session.startBounds.width,
      height: session.startBounds.height
    };
    applyWindowBounds(win, nextBounds);
    return { ok: true, bounds: nextBounds };
  };

  const handleAction = (event, payload = {}) => {
    if (!checkLocalSender(event)) return { ok: false, reason: 'forbidden' };
    const sender = event?.sender;
    const senderKey = getSenderKey(sender);
    if (senderKey == null) return { ok: false, reason: 'no_sender' };

    const action = String(payload?.action || '').trim().toLowerCase();
    if (action === 'end') {
      sessions.delete(senderKey);
      return { ok: true };
    }
    if (action === 'move') {
      return handleMove(event, payload);
    }
    if (action === 'start') {
      const win = resolveWin(sender);
      if (!win || win.isDestroyed?.() || win.isFullScreen?.()) {
        sessions.delete(senderKey);
        return { ok: false, reason: 'unavailable' };
      }
      const startCursor = readCursorScreenPoint(payload);
      const startBounds = readWindowBounds(win);
      if (!startCursor || !startBounds) {
        sessions.delete(senderKey);
        return { ok: false, reason: 'unavailable' };
      }
      const wasMaximized = Boolean(win.isMaximized?.());
      const rawClientY = Number(payload?.clientY);
      const clientY = Number.isFinite(rawClientY) ? rawClientY : 18;
      sessions.set(senderKey, {
        win,
        startCursor: { x: startCursor.x, y: startCursor.y },
        startBounds,
        wasMaximized,
        clientY
      });
      bindSenderDestroyCleanup(sender, senderKey);
      return { ok: true, maximized: wasMaximized };
    }
    if (action === 'toggle-maximize') {
      sessions.delete(senderKey);
      const win = resolveWin(sender);
      if (!win || win.isDestroyed?.() || win.isFullScreen?.()) {
        return { ok: false, reason: 'unavailable' };
      }
      if (win.isMaximized?.()) {
        try { win.unmaximize?.(); } catch { }
      } else {
        try { win.maximize?.(); } catch { }
      }
      return { ok: true, maximized: Boolean(win.isMaximized?.()) };
    }
    return { ok: false, reason: 'unknown_action' };
  };

  return {
    handleAction,
    handleMove,
    getSessionCount: () => sessions.size,
    hasSession: (sender) => {
      const key = getSenderKey(sender);
      return key != null && sessions.has(key);
    },
    clearAllSessions: () => sessions.clear()
  };
}

const CAPTURED_CSRF_MAX_ENTRIES = 64;
const capturedCsrfByOrigin = new Map();
const capturedCsrfBySession = new WeakMap();
const csrfCaptureBoundSessions = new WeakSet();

function extractCsrfHeaderValue(requestHeaders) {
  if (!requestHeaders || typeof requestHeaders !== 'object') return '';
  for (const [key, val] of Object.entries(requestHeaders)) {
    if (String(key || '').toLowerCase() !== 'x-codeium-csrf-token') continue;
    if (Array.isArray(val)) {
      const first = val.find(item => typeof item === 'string' && item.trim());
      return first ? first.trim() : '';
    }
    return typeof val === 'string' ? val.trim() : '';
  }
  return '';
}

function recordCapturedCsrfToken(rawUrlOrOrigin, rawToken, ses = null) {
  const safeOrigin = normalizeLoopbackOrigin(rawUrlOrOrigin);
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!safeOrigin || !token) return false;
  if (capturedCsrfByOrigin.has(safeOrigin)) capturedCsrfByOrigin.delete(safeOrigin);
  capturedCsrfByOrigin.set(safeOrigin, token);
  while (capturedCsrfByOrigin.size > CAPTURED_CSRF_MAX_ENTRIES) {
    const oldest = capturedCsrfByOrigin.keys().next().value;
    capturedCsrfByOrigin.delete(oldest);
  }
  if (ses && typeof ses === 'object') {
    let sesMap = capturedCsrfBySession.get(ses);
    if (!sesMap) {
      sesMap = new Map();
      capturedCsrfBySession.set(ses, sesMap);
    }
    if (sesMap.has(safeOrigin)) sesMap.delete(safeOrigin);
    sesMap.set(safeOrigin, token);
    while (sesMap.size > CAPTURED_CSRF_MAX_ENTRIES) {
      const oldest = sesMap.keys().next().value;
      sesMap.delete(oldest);
    }
  }
  return true;
}

function getCapturedCsrfToken(rawOrigin, ses = null) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin) return null;
  if (ses && typeof ses === 'object') {
    const sesToken = capturedCsrfBySession.get(ses)?.get(safeOrigin);
    if (sesToken) return sesToken;
  }
  return capturedCsrfByOrigin.get(safeOrigin) || null;
}

function clearCapturedCsrfToken(rawOrigin, ses = null) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin) return;
  if (ses && typeof ses === 'object') {
    capturedCsrfBySession.get(ses)?.delete(safeOrigin);
  }
  capturedCsrfByOrigin.delete(safeOrigin);
}

function attachSessionCsrfCapture(ses) {
  if (!ses || typeof ses !== 'object' || csrfCaptureBoundSessions.has(ses)) return false;
  const webRequest = ses.webRequest;
  if (!webRequest || typeof webRequest !== 'object') return false;
  const filter = { urls: ['http://127.0.0.1:*/*', 'https://127.0.0.1:*/*'] };
  const handleHeaders = (details) => {
    try {
      const token = extractCsrfHeaderValue(details?.requestHeaders);
      if (token) {
        recordCapturedCsrfToken(details?.url, token, ses);
      }
    } catch { }
  };
  try {
    if (typeof webRequest.onSendHeaders === 'function') {
      webRequest.onSendHeaders(filter, handleHeaders);
      csrfCaptureBoundSessions.add(ses);
      return true;
    }
    if (typeof webRequest.onBeforeSendHeaders === 'function') {
      webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        handleHeaders(details);
        if (typeof callback === 'function') callback({ cancel: false });
      });
      csrfCaptureBoundSessions.add(ses);
      return true;
    }
  } catch { }
  return false;
}

function isRemoteSenderSession(sender) {
  if (!sender || typeof sender !== 'object') return false;
  if (sender.__isRemoteSession === true) return true;
  try {
    const wb = require('./remote/windowBackends');
    if (typeof wb.remoteBackendOf === 'function' && wb.remoteBackendOf(sender)) return true;
  } catch { }
  try {
    const rws = require('./remote/remoteWindowSecurity');
    if (typeof rws.isRemoteContents === 'function' && rws.isRemoteContents(sender)) return true;
  } catch { }
  try {
    const electron = require('electron');
    const defaultSes = electron?.session?.defaultSession;
    if (sender.session && defaultSes && sender.session !== defaultSes) return true;
  } catch { }
  return false;
}

function buildSenderOriginAuthOptions(event, origin) {
  const sender = event?.sender || null;
  const senderSession = sender?.session || null;
  if (senderSession) {
    attachSessionCsrfCapture(senderSession);
  }
  const safeOrigin = normalizeLoopbackOrigin(origin);
  const useSessionFetch = Boolean(
    safeOrigin &&
    senderSession &&
    typeof senderSession.fetch === 'function' &&
    isRemoteSenderSession(sender)
  );
  return {
    getCapturedCsrfToken: (targetOrigin) => getCapturedCsrfToken(targetOrigin, senderSession),
    onCapturedCsrfRejected: (targetOrigin) => clearCapturedCsrfToken(targetOrigin, senderSession),
    refreshCapturedCsrfToken: async (targetOrigin) => {
      const existing = getCapturedCsrfToken(targetOrigin, senderSession);
      if (existing) return existing;
      const fromRenderer = await readRendererCsrfTokenFromSender(sender, targetOrigin);
      if (fromRenderer) {
        recordCapturedCsrfToken(targetOrigin, fromRenderer, senderSession);
        return fromRenderer;
      }
      return null;
    },
    ...(useSessionFetch ? { sessionFetch: (u, init) => senderSession.fetch(u, init) } : {})
  };
}

let registered = false;
let isAppQuitting = false;
const inFlightSaveSettingsWrites = new Set();
let quitDrainInProgress = false;
let quitDrainAttempts = 0;
let quitDrainTimedOut = false;
let quitDrainResetTimer = null;

function hasPendingMainSettingsWrites() {
  if (inFlightSaveSettingsWrites.size > 0) return true;
  if (typeof getPendingSettingsWriteCount === 'function') {
    try { return getPendingSettingsWriteCount() > 0; } catch { }
  }
  return false;
}

function maybeDrainPendingSettingsWritesOnQuit(event, appRef = app, options = {}) {
  if (quitDrainTimedOut) return false;
  if (quitDrainInProgress) {
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
      return true;
    }
    return false;
  }
  if (!hasPendingMainSettingsWrites()) return false;
  if (quitDrainAttempts >= 2) return false;
  if (!event || typeof event.preventDefault !== 'function') return false;
  if (quitDrainResetTimer) {
    clearTimeout(quitDrainResetTimer);
    quitDrainResetTimer = null;
  }
  const timeoutMs = Math.max(50, Math.min(5000, Number(options?.timeoutMs) || 2500));
  event.preventDefault();
  quitDrainInProgress = true;
  quitDrainAttempts += 1;
  const tasks = Array.from(inFlightSaveSettingsWrites).map((p) => Promise.resolve(p).catch(() => null));
  if (typeof drainPendingSettingsWritesAsync === 'function') {
    tasks.push(drainPendingSettingsWritesAsync({ timeoutMs }).catch(() => null));
  }
  let hardTimer = null;
  const drainRace = Promise.race([
    Promise.allSettled(tasks).then((settled) => {
      const innerTimedOut = settled.some((r) => r.status === 'fulfilled' && r.value && r.value.timedOut === true);
      return innerTimedOut || hasPendingMainSettingsWrites();
    }),
    new Promise((resolve) => {
      hardTimer = setTimeout(() => resolve(true), timeoutMs);
      hardTimer.unref?.();
    })
  ]);
  void drainRace
    .then((hitTimeout) => {
      if (hitTimeout === true) {
        quitDrainTimedOut = true;
      }
    })
    .catch(() => { })
    .finally(() => {
      if (hardTimer) clearTimeout(hardTimer);
      quitDrainInProgress = false;
      try {
        if (appRef && typeof appRef.quit === 'function') {
          appRef.quit();
        }
      } catch { }
      if (quitDrainResetTimer) {
        clearTimeout(quitDrainResetTimer);
      }
      quitDrainResetTimer = setTimeout(() => {
        quitDrainResetTimer = null;
        if (!quitDrainInProgress) {
          quitDrainAttempts = 0;
          quitDrainTimedOut = false;
        }
      }, 3000);
      quitDrainResetTimer.unref?.();
    });
  return true;
}

function resetQuitSettingsDrainStateForTest() {
  if (quitDrainResetTimer) {
    clearTimeout(quitDrainResetTimer);
    quitDrainResetTimer = null;
  }
  quitDrainInProgress = false;
  quitDrainAttempts = 0;
  quitDrainTimedOut = false;
}
const boundWindows = new WeakSet();
const activeBoundWindows = new Set();
const windowCleanupFns = new WeakMap();
const boundWebContents = new WeakSet();
const wcCleanupFns = new WeakMap();
const injectionTimers = new WeakMap();
const deferredInPageProbeTimers = new WeakMap();
const inFlightInjections = new WeakMap();
const pendingForceInjections = new WeakMap();
const wcProbeTimers = new WeakMap();
const lastOverlayHeightByWin = new WeakMap();
const ipcHandlerRegistry = new WeakMap();
const nativeCtxHookRegistry = new WeakMap();
const stagedCtxDestroyHookedSenders = new WeakSet();

function setAppQuitting(val = true) {
  isAppQuitting = Boolean(val);
}

function getAppQuitting() {
  return isAppQuitting;
}

async function handleModulesStatus(event, customAsar = null) {
  const url = isLocalMainFrameSender(event);
  if (!url) throw new Error('仅允许本机主聊天窗口');
  try {
    const { loadModulesConfig, inspectDiskModules, readLaunchProxyStatus } = require('./modules-config');
    const cfg = loadModulesConfig();
    return {
      ok: true,
      data: cfg,
      disk: inspectDiskModules(customAsar),
      runtime: buildRuntimeModulesMeta(cfg, customAsar),
      launchProxyStatus: readLaunchProxyStatus({ modulesConfig: cfg }),
      configCorrupted: Boolean(cfg.__configCorrupted),
      configError: cfg.__configError || null,
      corruptedConfigPath: cfg.__corruptedConfigPath || null
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function validateProxyUrlInput(proxyUrlStr) {
  return parseAndValidateProxyUrl(proxyUrlStr);
}

function getRecordedInstallerDir() {
  try {
    const manifestPath = path.join(getStateDir(), 'installation.json');
    if (!fs.existsSync(manifestPath)) return null;
    const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (m && typeof m.installerDir === 'string' && m.installerDir.trim()) {
      return m.installerDir.trim();
    }
  } catch { }
  return null;
}

function formatInstallCommandHint(subCommand = 'install', installerDir = getRecordedInstallerDir()) {
  const cmdPart = process.platform === 'win32' && subCommand === 'install'
    ? 'install.bat（或在外部终端运行 node cli.js install）'
    : `node cli.js ${subCommand}`;
  if (installerDir) {
    return process.platform === 'win32'
      ? `在目录「${installerDir}」打开外部终端运行 ${cmdPart}`
      : `在目录「${installerDir}」的终端执行 ${cmdPart}`;
  }
  return `在插件安装包目录打开外部终端运行 ${cmdPart}`;
}

async function handleToggleModule(event, moduleName, enable, extraOpts = {}) {
  const url = isLocalMainFrameSender(event);
  if (!url) throw new Error('仅允许本机主聊天窗口');
  try {
    const { loadModulesConfig, saveModulesConfig, inspectDiskModules } = require('./modules-config');
    const cfg = loadModulesConfig();
    if (!cfg.modules[moduleName]) throw new Error(`未知的模块标识: ${moduleName}`);

    const targetEnable = Boolean(enable);
    const disk = inspectDiskModules(extraOpts?.asarPath || null);

    const hasDiskCapability = (() => {
      if (moduleName === 'chinese') {
        return Boolean(disk.chineseReady);
      } else if (moduleName === 'proxy') {
        return Boolean(disk.proxyReady || (process.platform === 'darwin' && !extraOpts?.asarPath));
      } else if (moduleName === 'meter') {
        return Boolean(disk.meterReady);
      }
      return false;
    })();

    if (hasDiskCapability) {
      resolveBootChineseSnapshot(extraOpts?.asarPath);
      const prevChineseEnabled = Boolean(cfg.modules.chinese?.enabled);
      const prevChineseLang = cfg.modules.chinese?.language || (prevChineseEnabled ? 'zh-CN' : 'en');
      let validatedProxyUrl = null;
      let proxyProbe = null;
      const redactResponseCfg = (rawCfg) => {
        if (!rawCfg || typeof rawCfg !== 'object') return rawCfg;
        const p = rawCfg.modules?.proxy;
        if (!p || !p.proxyUrl) return rawCfg;
        return {
          ...rawCfg,
          modules: {
            ...rawCfg.modules,
            proxy: {
              ...p,
              proxyUrl: redactProxyUrl(p.proxyUrl) || p.proxyUrl
            }
          }
        };
      };
      if (moduleName === 'proxy') {
        if (targetEnable) {
          const candidateUrl = extraOpts?.proxyUrl !== undefined ? extraOpts.proxyUrl : cfg.modules.proxy.proxyUrl;
          if (!candidateUrl || !String(candidateUrl).trim()) {
            return {
              ok: false,
              status: 'invalid_config',
              errorCode: 'proxy_url_empty',
              messageCode: 'proxy_url_empty',
              messageParams: {},
              data: redactResponseCfg(cfg),
              disk,
              runtime: buildRuntimeModulesMeta(cfg, extraOpts?.asarPath),
              error: '开启免 TUN 前请填写有效的本地代理地址',
              restartRequired: false
            };
          }
          const check = validateProxyUrlInput(candidateUrl);
          if (!check.ok) {
            return {
              ok: false,
              status: 'invalid_config',
              errorCode: check.errorCode || 'proxy_url_invalid_format',
              messageCode: check.errorCode || 'proxy_url_invalid_format',
              messageParams: {},
              data: redactResponseCfg(cfg),
              disk,
              runtime: buildRuntimeModulesMeta(cfg, extraOpts?.asarPath),
              error: check.error,
              restartRequired: false
            };
          }
          validatedProxyUrl = check.value;
          const safeValidatedUrl = redactProxyUrl(validatedProxyUrl) || `${check.protocol}//${check.hostname}:${check.port}`;
          const probeFn = typeof extraOpts?._testProxyHealth === 'function'
            ? extraOpts._testProxyHealth
            : require('./modules-config').testProxyHealth;
          let probe = null;
          try {
            probe = await probeFn(validatedProxyUrl, { timeout: 3000, connectOnly: true });
          } catch (probeErr) {
            probe = { configValid: true, proxyReachable: false, errorCode: 'proxy_probe_error', error: `代理连接检测异常: ${probeErr?.message || String(probeErr)}` };
          }
          proxyProbe = probe;
          if (!probe || !probe.configValid || !probe.proxyReachable || probe.authFailed) {
            const failCode = probe?.errorCode || (probe?.authFailed ? 'proxy_auth_failed' : 'proxy_port_unreachable');
            return {
              ok: false,
              status: probe?.authFailed ? 'proxy_auth_failed' : 'proxy_unreachable',
              errorCode: failCode,
              messageCode: failCode,
              messageParams: {
                endpoint: probe?.endpoint || `${check.hostname}:${check.port}`,
                url: safeValidatedUrl,
                suggestedProxyUrl: probe?.suggestedProxyUrl || null,
                detectedSystemProxy: probe?.detectedSystemProxy || null,
                httpStatus: probe?.httpStatus || null
              },
              data: redactResponseCfg(cfg),
              disk,
              runtime: buildRuntimeModulesMeta(cfg, extraOpts?.asarPath),
              error: probe?.error || `代理地址 (${safeValidatedUrl}) 连接失败，已保留原设置`,
              suggestedProxyUrl: probe?.suggestedProxyUrl || null,
              detectedSystemProxy: probe?.detectedSystemProxy || null,
              protocolMismatch: probe?.protocolMismatch || null,
              httpStatus: probe?.httpStatus || null,
              probe,
              restartRequired: false
            };
          }
          cfg.modules.proxy.proxyUrl = validatedProxyUrl;
        } else if (extraOpts?.proxyUrl !== undefined && String(extraOpts.proxyUrl).trim()) {
          const check = validateProxyUrlInput(extraOpts.proxyUrl);
          if (check.ok) cfg.modules.proxy.proxyUrl = check.value;
        }
        if (typeof extraOpts?.bypassList === 'string') {
          cfg.modules.proxy.bypassList = extraOpts.bypassList.trim();
        }
        cfg.modules.proxy.lastUpdated = new Date().toISOString();
      }

      if (moduleName === 'chinese') {
        const { normalizeBrandTitle, normalizeClientLanguage } = require('./modules-config');
        const nextLang = normalizeClientLanguage(extraOpts?.language, targetEnable);
        const nextBrand = extraOpts?.brandTitle !== undefined
          ? normalizeBrandTitle(extraOpts.brandTitle)
          : cfg.modules.chinese.brandTitle;
        cfg.modules.chinese.language = nextLang;
        cfg.modules.chinese.enabled = nextLang === 'zh-CN';
        cfg.modules.chinese.brandTitle = nextBrand;
        cfg.modules.chinese.lastUpdated = new Date().toISOString();
      } else {
        cfg.modules[moduleName].enabled = targetEnable;
      }

      saveModulesConfig(cfg);
      if (moduleName === 'chinese') {
        invalidateReadOnlyBridgeCache('chinese');
      }
      if (moduleName === 'proxy' && !targetEnable) {
        try {
          const { stripManagedProxyEnv, configureDesktopLaunchEntries } = require('./launcher-config');
          const bootManaged = Boolean(globalThis.__AG_PROXY_BOOT_INFO__?.active);
          stripManagedProxyEnv(process.env, { inPlace: true, forceManaged: bootManaged });
          configureDesktopLaunchEntries({
            cdpMode: 'preserve',
            proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' }
          });
        } catch { }
      }
      if (moduleName === 'chinese' && extraOpts?.brandTitle !== undefined) {
        try {
          const utils = require('./utils');
          const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
          for (const w of wins) {
            const wc = getWindowWebContents(w);
            if (wc && !wc.isDestroyed()) {
              wc.send('context-meter:brand-title-changed', cfg.modules.chinese.brandTitle);
            }
          }
        } catch { }
      }

      const runtime = buildRuntimeModulesMeta(cfg, extraOpts?.asarPath);
      const langChanged = moduleName === 'chinese' && (
        Boolean(cfg.modules.chinese.enabled) !== prevChineseEnabled ||
        cfg.modules.chinese.language !== prevChineseLang
      );
      const brandOnlyUpdate = moduleName === 'chinese' && extraOpts?.brandTitle !== undefined && !langChanged;
      const restartRequired = moduleName === 'proxy'
        ? Boolean(runtime.proxyNeedsRestart)
        : (brandOnlyUpdate ? false : Boolean(runtime.chineseNeedsRestart));
      const isEnabledNow = cfg.modules[moduleName].enabled;
      let messageCode = null;
      const safeProxyUrlForMsg = redactProxyUrl(cfg.modules.proxy.proxyUrl) || '';
      const messageParams = moduleName === 'proxy'
        ? {
            url: safeProxyUrlForMsg,
            endpoint: proxyProbe?.endpoint || null,
            httpStatus: proxyProbe?.httpStatus || null
          }
        : {};
      if (moduleName === 'proxy') {
        if (!isEnabledNow) {
          messageCode = restartRequired ? 'proxy_disabled_restart' : 'proxy_disabled_active';
        } else if (proxyProbe?.upstreamSlow) {
          messageCode = restartRequired ? 'proxy_enabled_upstream_slow_restart' : 'proxy_enabled_upstream_slow_active';
        } else if (proxyProbe?.upstreamError) {
          messageCode = restartRequired ? 'proxy_enabled_upstream_unreachable_restart' : 'proxy_enabled_upstream_unreachable_active';
        } else {
          messageCode = restartRequired ? 'proxy_enabled_restart' : 'proxy_synced_active';
        }
      }
      const msg = brandOnlyUpdate
        ? '已保存并热同步品牌标题设置'
        : (!restartRequired
          ? (moduleName === 'proxy' && !isEnabledNow
            ? '已关闭免 TUN 代理并清除插件写入的启动参数与环境变量，已恢复直连'
            : (moduleName === 'proxy' && proxyProbe?.upstreamSlow
              ? '代理端口可连接，但上游节点响应较慢，已保存并同步当前状态'
              : (moduleName === 'proxy' && proxyProbe?.upstreamError
                ? `代理端口可连接，但外网或上游暂时不通${proxyProbe.httpStatus ? ` (HTTP ${proxyProbe.httpStatus})` : ''}，已保存并同步当前状态`
                : '已同步回当前运行状态，无需重启')))
          : (isEnabledNow
            ? (moduleName === 'proxy'
              ? (proxyProbe?.upstreamSlow
                ? '代理端口可连接，但上游节点响应较慢，已保存设置，请完全退出（含托盘图标）后重新打开客户端生效'
                : (proxyProbe?.upstreamError
                  ? `代理端口可连接，但外网或上游暂时不通${proxyProbe.httpStatus ? ` (HTTP ${proxyProbe.httpStatus})` : ''}，已保存设置，请完全退出（含托盘图标）后重新打开客户端生效`
                  : '代理连接测试通过并已保存，请完全退出（含托盘图标）后重新打开客户端生效'))
              : '已更新并保存设置，重启客户端后生效')
            : (moduleName === 'chinese' && cfg.modules.chinese.brandTitle !== 'english')
              ? '已保存品牌标题设置，重启客户端后生效'
              : (moduleName === 'proxy'
                ? '已关闭代理并清除插件写入的启动参数与环境变量，重启客户端后恢复直连'
                : '已关闭配置，重启客户端后生效')));
      return {
        ok: true,
        status: 'config_toggled',
        ...(messageCode ? { messageCode, messageParams } : {}),
        ...(proxyProbe?.warningCode ? { warningCode: proxyProbe.warningCode } : {}),
        data: redactResponseCfg(cfg),
        disk,
        runtime,
        restartRequired,
        message: msg
      };
    }

    if (!targetEnable && !(moduleName === 'chinese' && extraOpts?.brandTitle && extraOpts.brandTitle !== 'english')) {
      cfg.modules[moduleName].enabled = false;
      if (moduleName === 'chinese') {
        cfg.modules.chinese.language = 'en';
        if (extraOpts?.brandTitle !== undefined) {
          const { normalizeBrandTitle } = require('./modules-config');
          cfg.modules.chinese.brandTitle = normalizeBrandTitle(extraOpts.brandTitle);
        }
      }
      if (moduleName === 'proxy' && extraOpts) {
        if (typeof extraOpts.proxyUrl === 'string' && extraOpts.proxyUrl.trim()) {
          cfg.modules.proxy.proxyUrl = extraOpts.proxyUrl.trim();
        }
        if (typeof extraOpts.bypassList === 'string') {
          cfg.modules.proxy.bypassList = extraOpts.bypassList.trim();
        }
        cfg.modules.proxy.lastUpdated = new Date().toISOString();
      }
      saveModulesConfig(cfg);
      if (moduleName === 'chinese') {
        invalidateReadOnlyBridgeCache('chinese');
      }
      if (moduleName === 'proxy') {
        try {
          const { stripManagedProxyEnv, configureDesktopLaunchEntries } = require('./launcher-config');
          const bootManaged = Boolean(globalThis.__AG_PROXY_BOOT_INFO__?.active);
          stripManagedProxyEnv(process.env, { inPlace: true, forceManaged: bootManaged });
          configureDesktopLaunchEntries({
            cdpMode: 'preserve',
            proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' }
          });
        } catch { }
      }
      if (moduleName === 'chinese' && extraOpts?.brandTitle !== undefined) {
        try {
          const utils = require('./utils');
          const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
          for (const w of wins) {
            const wc = getWindowWebContents(w);
            if (wc && !wc.isDestroyed()) {
              wc.send('context-meter:brand-title-changed', cfg.modules.chinese.brandTitle);
            }
          }
        } catch { }
      }
      return {
        ok: true,
        status: 'config_toggled',
        data: cfg,
        disk,
        runtime: buildRuntimeModulesMeta(cfg, extraOpts?.asarPath),
        restartRequired: false,
        message: '模块未注入，配置保持关闭'
      };
    }

    const installerDir = fs.existsSync(path.join(DEFAULT_SOURCE_ROOT, 'package.json')) ? DEFAULT_SOURCE_ROOT : getLiveRuntimeDir();
    const installBrandSupport = moduleName === 'chinese' && extraOpts.brandTitle && extraOpts.brandTitle !== 'english';
    if ((targetEnable || installBrandSupport) && disk.meterReady && disk.asarPath && ['proxy', 'chinese'].includes(moduleName)
      && (fs.existsSync(path.join(installerDir, 'install.js')) || fs.existsSync(path.join(installerDir, 'lib', 'install.js')))) {
      const patch = { enabled: true };
      if (moduleName === 'proxy') {
        const proxy = validateProxyUrlInput(extraOpts.proxyUrl ?? cfg.modules.proxy.proxyUrl);
        if (!proxy.ok) return { ok: false, status: 'invalid_config', error: proxy.error };
        patch.proxyUrl = proxy.value;
        if (typeof extraOpts.bypassList === 'string') patch.bypassList = extraOpts.bypassList.trim();
      } else {
        const { normalizeBrandTitle, normalizeClientLanguage } = require('./modules-config');
        patch.language = normalizeClientLanguage(extraOpts.language, targetEnable);
        patch.enabled = patch.language === 'zh-CN';
        if (extraOpts.brandTitle !== undefined) patch.brandTitle = normalizeBrandTitle(extraOpts.brandTitle);
      }
      resolveBootChineseSnapshot(disk.asarPath);
      const rt = resolveNodeRuntime();
      const installModRel = fs.existsSync(path.join(installerDir, 'install.js')) ? './install' : './lib/install';
      const argv = [
        ...rt.args, '-e',
        `process.noAsar = true; const args = JSON.parse(process.env.AG_OPTIONAL_MODULE_INSTALL); require(${JSON.stringify(installModRel)}).install(args).catch(e => { console.error(e.message); process.exitCode = 1; });`
      ];
      try {
        await new Promise((resolve, reject) => {
          execFile(rt.runtime, argv, {
            cwd: installerDir,
            env: {
              ...rt.env, AG_METER_STATE_DIR: getStateDir(), AG_OPTIONAL_MODULE_INSTALL: JSON.stringify({
                path: disk.asarPath, modules: { [moduleName]: patch }, noHotInject: true
              })
            },
            windowsHide: true,
            timeout: 60000
          }, (error, _stdout, stderr) => {
            if (error) reject(new Error(String(stderr || '可选模块安装未完成').trim()));
            else resolve();
          });
        });
        const installed = inspectDiskModules(disk.asarPath, { forceRefresh: true });
        const next = loadModulesConfig();
        const ready = moduleName === 'proxy' ? installed.proxyReady : installed.chineseReady;
        if (!ready) throw new Error('磁盘校验未找到可选模块');
        return {
          ok: true, status: 'config_toggled', data: next, disk: installed,
          runtime: buildRuntimeModulesMeta(next, disk.asarPath), restartRequired: true,
          message: '可选模块已安装，重启客户端后生效'
        };
      } catch (error) {
        return {
          ok: false, status: 'install_failed', data: loadModulesConfig(),
          disk: inspectDiskModules(disk.asarPath, { forceRefresh: true }),
          restartRequired: false, error: error.message
        };
      }
    }

    const modLabel = moduleName === 'chinese' ? '汉化' : (moduleName === 'proxy' ? '免 TUN 代理' : '核心监控');
    const partialReason = moduleName === 'chinese'
      ? (disk.chinese && !disk.chineseReady ? (disk.chineseReason || '汉化资源或门禁不完整') : '')
      : (moduleName === 'proxy'
        ? (disk.proxy && !disk.proxyReady ? (disk.proxyReason || '代理拦截代码不完整') : '')
        : (disk.meter && !disk.meterReady ? (disk.meterReason || '核心监控资源不完整') : ''));
    const subCmd = moduleName === 'proxy' ? 'proxy:enable' : (moduleName === 'chinese' ? 'chinese:enable' : 'install');
    const cmdHint = formatInstallCommandHint(subCmd);
    const detailSuffix = partialReason ? `原因：${partialReason}。` : '';
    return {
      ok: false,
      status: 'install_failed',
      data: cfg,
      disk,
      runtime: buildRuntimeModulesMeta(cfg, extraOpts?.asarPath),
      error: `当前客户端磁盘 ASAR 未注入${modLabel}组件（或组件不完整）。${detailSuffix}请先从系统托盘/菜单完全退出 Antigravity（仅点关闭按钮可能后台驻留锁定 app.asar），然后${cmdHint} 完成注入后再重启。`,
      restartRequired: false
    };
  } catch (e) {
    console.error(`[AntigravityContextMeter] 切换模块 ${moduleName} 异常:`, e);
    return { ok: false, status: 'error', error: e.message };
  }
}

let hostRestartInFlight = false;
let deferredAsarUpdateHelperDispatched = false;

async function handleRestartHost(event, options = {}) {
  const url = isLocalMainFrameSender(event);
  if (!url) throw new Error('仅允许本机主聊天窗口');
  const targetApp = options?.appOverride || app;
  if (!targetApp || typeof targetApp.relaunch !== 'function' || typeof targetApp.quit !== 'function') {
    return { ok: true, supported: false };
  }
  const useGlobalGuard = !options?.appOverride;
  if (useGlobalGuard && hostRestartInFlight) {
    return { ok: true, supported: true, duplicate: true };
  }
  const args = Array.isArray(options?.args)
    ? options.args
    : (Array.isArray(process.argv) ? process.argv.slice(1) : []);
  const rawDelay = options?.delayMs;
  const delayMs = (rawDelay !== null && rawDelay !== undefined && typeof rawDelay !== 'boolean' && !(typeof rawDelay === 'string' && !rawDelay.trim()) && Number.isFinite(Number(rawDelay)))
    ? Number(rawDelay)
    : 80;
  let deferredApplied = null;
  try {
    if (useGlobalGuard) hostRestartInFlight = true;
    try { delete process.env.AG_METER_PROXY_BYPASSED; } catch { }
    try { delete process.env.AG_METER_PROXY_BYPASS_REASON; } catch { }
    try { delete process.env.AG_METER_NO_TUN_LAUNCH; } catch { }
    const shouldCheckPendingAsar = options?.skipPendingAsarApply !== true && (
      options?.pendingAsarUpdateOverride !== undefined ||
      !options?.appOverride ||
      Boolean(options?.stateDir)
    );
    const pendingUpdate = shouldCheckPendingAsar
      ? (options?.pendingAsarUpdateOverride !== undefined
        ? options.pendingAsarUpdateOverride
        : readValidPendingAsarUpdate({
          stateDir: options?.stateDir,
          currentVersion: options?.currentVersion || PROJECT_VERSION
        }))
      : null;
    if (pendingUpdate) {
      const spawnRes = spawnPendingAsarUpdateApplier({
        stateDir: options?.stateDir,
        currentVersion: options?.currentVersion || PROJECT_VERSION,
        pendingUpdate,
        relaunch: true,
        hostPid: options?.hostPid || process.pid,
        hostExecPath: options?.hostExecPath || process.execPath,
        relaunchArgs: args,
        _spawn: options?._spawn
      });
      if (!spawnRes || !spawnRes.ok) {
        if (useGlobalGuard) hostRestartInFlight = false;
        return { ok: false, supported: true, error: spawnRes?.error || '无法启动退出后更新落盘进程' };
      }
      if (useGlobalGuard) deferredAsarUpdateHelperDispatched = true;
      deferredApplied = {
        deferredUpdateApplying: true,
        targetVersion: pendingUpdate.targetVersion || null,
        helperPid: spawnRes.pid || null
      };
    } else {
      targetApp.relaunch({ args });
    }
  } catch (error) {
    if (useGlobalGuard) hostRestartInFlight = false;
    return { ok: false, supported: true, error: error.message };
  }
  const triggerRestart = () => {
    try {
      setAppQuitting(true);
      try {
        const hostUtils = require('./utils');
        if (typeof hostUtils?.setShowQuitConfirmation === 'function') {
          hostUtils.setShowQuitConfirmation(false);
        }
      } catch { }
      targetApp.quit();
    } catch { }
  };
  if (delayMs <= 0) {
    triggerRestart();
  } else {
    setTimeout(triggerRestart, delayMs);
  }
  return deferredApplied ? { ok: true, supported: true, ...deferredApplied } : { ok: true, supported: true };
}

function dispatchDeferredAsarUpdateOnWillQuit(options = {}) {
  const useGlobalGuard = !options?.stateDir && !options?._spawn && options?.pendingAsarUpdateOverride === undefined;
  if (useGlobalGuard && deferredAsarUpdateHelperDispatched) {
    return { ok: true, skipped: true, reason: 'already_dispatched' };
  }
  const pendingUpdate = options?.pendingAsarUpdateOverride !== undefined
    ? options.pendingAsarUpdateOverride
    : readValidPendingAsarUpdate({
      stateDir: options?.stateDir,
      currentVersion: options?.currentVersion || PROJECT_VERSION
    });
  if (!pendingUpdate) {
    return { ok: false, skipped: true, reason: 'no_pending_update' };
  }
  const spawnRes = spawnPendingAsarUpdateApplier({
    stateDir: options?.stateDir,
    currentVersion: options?.currentVersion || PROJECT_VERSION,
    pendingUpdate,
    relaunch: false,
    hostPid: options?.hostPid || process.pid,
    hostExecPath: options?.hostExecPath || process.execPath,
    _spawn: options?._spawn
  });
  if (spawnRes && spawnRes.ok && useGlobalGuard) {
    deferredAsarUpdateHelperDispatched = true;
  }
  return spawnRes;
}

function registerIpcOnce() {
  if (registered || !ipcMain) return;
  registered = true;
  try {
    const electron = require('electron');
    if (electron?.session?.defaultSession) {
      attachSessionCsrfCapture(electron.session.defaultSession);
    }
  } catch { }
  registerMeterIpcHandlers(ipcMain);
}

const STAGED_NATIVE_CTX_MAX_ENTRIES = 64;
const stagedNativeContextMenus = new Map();

function pruneExpiredStagedNativeContextMenus(now = Date.now()) {
  for (const [key, entry] of stagedNativeContextMenus) {
    if (!entry || entry.expiresAt < now) {
      stagedNativeContextMenus.delete(key);
    }
  }
  while (stagedNativeContextMenus.size > STAGED_NATIVE_CTX_MAX_ENTRIES) {
    const oldestKey = stagedNativeContextMenus.keys().next().value;
    stagedNativeContextMenus.delete(oldestKey);
  }
}

function sanitizeNativeContextMenuItems(items, depth = 0) {
  if (!Array.isArray(items) || depth > 2) return [];
  const out = [];
  for (const raw of items.slice(0, 24)) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.type === 'separator') {
      out.push({ type: 'separator' });
      continue;
    }
    const id = typeof raw.id === 'string' ? raw.id.slice(0, 120) : '';
    const label = typeof raw.label === 'string' ? raw.label.slice(0, 120) : '';
    if (!label) continue;
    if (raw.type === 'submenu' && Array.isArray(raw.submenu)) {
      out.push({
        id,
        label,
        type: 'submenu',
        disabled: raw.disabled === true,
        submenu: sanitizeNativeContextMenuItems(raw.submenu, depth + 1)
      });
    } else {
      out.push({
        id,
        label,
        type: (raw.type === 'radio' || raw.type === 'checkbox') ? raw.type : 'normal',
        checked: raw.checked === true,
        disabled: raw.disabled === true
      });
    }
  }
  return out;
}

function wrapShowContextMenuHandler(origHandler) {
  if (typeof origHandler !== 'function' || origHandler.__agNativeCtxWrapped) return origHandler;
  const wrapped = async function agWrappedShowContextMenu(event, items, ...rest) {
    const senderId = event?.sender?.id;
    const staged = senderId != null ? stagedNativeContextMenus.get(senderId) : null;
    if (staged) stagedNativeContextMenus.delete(senderId);
    const useStaged = Boolean(
      staged
      && staged.expiresAt >= Date.now()
      && Array.isArray(items)
      && items.length > 0
      && Array.isArray(staged.items)
      && staged.items.length > 0
    );
    const mergedItems = useStaged ? [...items, ...staged.items] : items;
    const selectedId = await origHandler.call(this, event, mergedItems, ...rest);
    if (useStaged && typeof selectedId === 'string' && selectedId.startsWith('__ag_cm_')) {
      try {
        event?.sender?.send?.('context-meter:native-context-menu-action', {
          actionId: selectedId,
          sessionId: staged.sessionId,
          sessionTitle: staged.sessionTitle,
          x: staged.x,
          y: staged.y
        });
      } catch { }
      return null;
    }
    return selectedId;
  };
  wrapped.__agNativeCtxWrapped = true;
  wrapped.__agNativeCtxOrig = origHandler;
  return wrapped;
}

function installNativeContextMenuAugmentHook(ipcTarget) {
  if (!ipcTarget || typeof ipcTarget.handle !== 'function') return false;
  let record = nativeCtxHookRegistry.get(ipcTarget);
  if (!record) {
    record = { stageListener: null, rawHandle: null, wrappedHandle: null };
    nativeCtxHookRegistry.set(ipcTarget, record);
  }
  if (typeof ipcTarget.on === 'function' && !ipcTarget.__agStageCtxMenuListenerBound) {
    ipcTarget.__agStageCtxMenuListenerBound = true;
    const stageListener = (event, payload) => {
      try {
        const sender = event?.sender;
        const senderId = sender?.id;
        if (senderId == null) return;
        pruneExpiredStagedNativeContextMenus();
        if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) {
          stagedNativeContextMenus.delete(senderId);
          return;
        }
        const items = sanitizeNativeContextMenuItems(payload.items);
        if (!items.length) {
          stagedNativeContextMenus.delete(senderId);
          return;
        }
        if (stagedNativeContextMenus.has(senderId)) stagedNativeContextMenus.delete(senderId);
        stagedNativeContextMenus.set(senderId, {
          sessionId: String(payload.sessionId || '').slice(0, 200),
          sessionTitle: String(payload.sessionTitle || '').slice(0, 200),
          x: Number.isFinite(Number(payload.x)) ? Math.round(Number(payload.x)) : 0,
          y: Number.isFinite(Number(payload.y)) ? Math.round(Number(payload.y)) : 0,
          items,
          expiresAt: Date.now() + 2000
        });
        if (sender && typeof sender.once === 'function' && !stagedCtxDestroyHookedSenders.has(sender)) {
          stagedCtxDestroyHookedSenders.add(sender);
          try {
            sender.once('destroyed', () => {
              stagedNativeContextMenus.delete(senderId);
            });
          } catch { }
        }
      } catch { }
    };
    record.stageListener = stageListener;
    ipcTarget.on('context-meter:stage-native-context-menu', stageListener);
  }

  try {
    const handlersMap = ipcTarget._invokeHandlers;
    if (handlersMap && typeof handlersMap.get === 'function' && handlersMap.has('window:show-context-menu')) {
      const existing = handlersMap.get('window:show-context-menu');
      if (typeof existing === 'function' && !existing.__agNativeCtxWrapped) {
        if (typeof ipcTarget.removeHandler === 'function') {
          ipcTarget.removeHandler('window:show-context-menu');
          ipcTarget.handle('window:show-context-menu', wrapShowContextMenuHandler(existing));
        } else {
          handlersMap.set('window:show-context-menu', wrapShowContextMenuHandler(existing));
        }
      }
    }
  } catch { }

  if (!ipcTarget.__agCtxMenuHandleWrapped) {
    const rawHandle = ipcTarget.handle;
    const origHandle = rawHandle.bind(ipcTarget);
    const wrappedHandle = function agPatchedIpcHandle(channel, listener, ...rest) {
      if (channel === 'window:show-context-menu' && typeof listener === 'function') {
        return origHandle(channel, wrapShowContextMenuHandler(listener), ...rest);
      }
      return origHandle(channel, listener, ...rest);
    };
    record.rawHandle = rawHandle;
    record.wrappedHandle = wrappedHandle;
    ipcTarget.__agCtxMenuHandleWrapped = true;
    ipcTarget.handle = wrappedHandle;
  }
  return true;
}

function uninstallNativeContextMenuAugmentHook(ipcTarget) {
  if (!ipcTarget) return false;
  const record = nativeCtxHookRegistry.get(ipcTarget);
  if (record) {
    if (record.stageListener) {
      removeEmitterListener(ipcTarget, 'context-meter:stage-native-context-menu', record.stageListener);
      record.stageListener = null;
    }
    if (record.rawHandle && ipcTarget.handle === record.wrappedHandle) {
      ipcTarget.handle = record.rawHandle;
    }
    nativeCtxHookRegistry.delete(ipcTarget);
  }
  try { delete ipcTarget.__agStageCtxMenuListenerBound; } catch { ipcTarget.__agStageCtxMenuListenerBound = false; }
  try { delete ipcTarget.__agCtxMenuHandleWrapped; } catch { ipcTarget.__agCtxMenuHandleWrapped = false; }
  try {
    const handlersMap = ipcTarget._invokeHandlers;
    if (handlersMap && typeof handlersMap.get === 'function' && handlersMap.has('window:show-context-menu')) {
      const current = handlersMap.get('window:show-context-menu');
      if (current && current.__agNativeCtxWrapped && typeof current.__agNativeCtxOrig === 'function') {
        if (typeof ipcTarget.removeHandler === 'function') {
          ipcTarget.removeHandler('window:show-context-menu');
          ipcTarget.handle('window:show-context-menu', current.__agNativeCtxOrig);
        } else {
          handlersMap.set('window:show-context-menu', current.__agNativeCtxOrig);
        }
      }
    }
  } catch { }
  stagedNativeContextMenus.clear();
  return true;
}

function cleanupHostConfigWatch(entry) {
  if (!entry || typeof entry !== 'object') return false;
  let cleaned = false;
  entry.hostConfigDisposed = true;
  if (entry.hostConfigWatchTimer) {
    clearTimeout(entry.hostConfigWatchTimer);
    entry.hostConfigWatchTimer = null;
    cleaned = true;
  }
  if (entry.hostConfigWatcher) {
    const watcher = entry.hostConfigWatcher;
    entry.hostConfigWatcher = null;
    try { watcher.close?.(); } catch { }
    cleaned = true;
  }
  return cleaned;
}

const DEFAULT_PDF_RENDER_TIMEOUT_MS = 15000;

function runPromiseWithTimeout(promise, timeoutMs, errorMessage, activeTimers) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      activeTimers.delete(timer);
      reject(new Error(errorMessage));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    activeTimers.add(timer);

    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeTimers.delete(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeTimers.delete(timer);
        reject(err);
      }
    );
  });
}

async function renderPdfBufferWithTimeout({
  html,
  BrowserWindowCtor,
  timeoutMs = DEFAULT_PDF_RENDER_TIMEOUT_MS,
  loadTimeoutMs,
  printTimeoutMs,
  settleDelayMs
} = {}) {
  let WindowCtor = BrowserWindowCtor;
  if (typeof WindowCtor !== 'function') {
    try { WindowCtor = require('electron').BrowserWindow; } catch { WindowCtor = null; }
  }
  if (typeof WindowCtor !== 'function') {
    throw new Error('BrowserWindow unavailable');
  }
  const baseTimeoutMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Math.floor(Number(timeoutMs))
    : DEFAULT_PDF_RENDER_TIMEOUT_MS;
  const resolvedLoadTimeoutMs = Number.isFinite(Number(loadTimeoutMs)) && Number(loadTimeoutMs) > 0
    ? Math.floor(Number(loadTimeoutMs))
    : baseTimeoutMs;
  const resolvedPrintTimeoutMs = Number.isFinite(Number(printTimeoutMs)) && Number(printTimeoutMs) > 0
    ? Math.floor(Number(printTimeoutMs))
    : baseTimeoutMs;
  const resolvedSettleDelayMs = Number.isFinite(Number(settleDelayMs)) && Number(settleDelayMs) >= 0
    ? Math.floor(Number(settleDelayMs))
    : Math.min(120, Math.max(0, Math.floor(baseTimeoutMs / 4)));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-export-pdf-'));
  const tmpHtml = path.join(tmpDir, 'export.html');
  const activeTimers = new Set();
  let pdfWin = null;
  try {
    fs.writeFileSync(tmpHtml, String(html || ''), 'utf8');
    pdfWin = new WindowCtor({
      show: false,
      width: 960,
      height: 1200,
      backgroundColor: '#ffffff',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false
      }
    });
    await runPromiseWithTimeout(
      pdfWin.loadFile(tmpHtml),
      resolvedLoadTimeoutMs,
      `PDF render loadFile timeout after ${resolvedLoadTimeoutMs}ms`,
      activeTimers
    );
    if (resolvedSettleDelayMs > 0) {
      await new Promise((resolve) => {
        const settleTimer = setTimeout(() => {
          activeTimers.delete(settleTimer);
          resolve();
        }, resolvedSettleDelayMs);
        if (typeof settleTimer.unref === 'function') settleTimer.unref();
        activeTimers.add(settleTimer);
      });
    }
    if (typeof pdfWin.isDestroyed === 'function' && pdfWin.isDestroyed()) {
      throw new Error('PDF render window destroyed before printToPDF');
    }
    return await runPromiseWithTimeout(
      pdfWin.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: 'A4',
        margins: { top: 0, bottom: 0, left: 0, right: 0 }
      }),
      resolvedPrintTimeoutMs,
      `PDF render printToPDF timeout after ${resolvedPrintTimeoutMs}ms`,
      activeTimers
    );
  } finally {
    for (const timer of activeTimers) {
      clearTimeout(timer);
    }
    activeTimers.clear();
    try {
      if (pdfWin && !(typeof pdfWin.isDestroyed === 'function' && pdfWin.isDestroyed())) {
        pdfWin.destroy?.();
      }
    } catch { }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
}

function unregisterMeterIpcHandlers(ipcTarget = ipcMain) {
  if (!ipcTarget) return false;
  const entry = ipcHandlerRegistry.get(ipcTarget);
  if (entry) {
    if (typeof ipcTarget.removeHandler === 'function') {
      for (const channel of entry.handles) {
        try { ipcTarget.removeHandler(channel); } catch { }
      }
    }
    for (const item of entry.listeners) {
      removeEmitterListener(ipcTarget, item.channel, item.listener);
    }
    try { entry.windowDragCtrl?.clearAllSessions?.(); } catch { }
    cleanupHostConfigWatch(entry);
    ipcHandlerRegistry.delete(ipcTarget);
  }
  uninstallNativeContextMenuAugmentHook(ipcTarget);
  if (ipcTarget === ipcMain) {
    registered = false;
  }
  return Boolean(entry);
}

const RECORD_CALLS_HEARTBEAT_STALE_MS = 120000;
const RECORD_CALLS_HEARTBEAT_COOLDOWN_MS = 60000;
const RECORD_CALLS_HEARTBEAT_TIMEOUT_MS = 1500;
const recordCallsHeartbeatByMgr = new WeakMap();

async function resolveRecordCallsAttributionOptions(mgr, opts = {}) {
  if (!mgr || typeof mgr.getOverviewState !== 'function') return {};
  const staleMs = Number.isFinite(Number(opts.staleMs)) ? Number(opts.staleMs) : RECORD_CALLS_HEARTBEAT_STALE_MS;
  const cooldownMs = Number.isFinite(Number(opts.cooldownMs)) ? Number(opts.cooldownMs) : RECORD_CALLS_HEARTBEAT_COOLDOWN_MS;
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : RECORD_CALLS_HEARTBEAT_TIMEOUT_MS;
  const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : Date.now;

  let ov = mgr.getOverviewState();
  let switchInFlight = Boolean(mgr.isSwitchInFlight?.() || ov?.switchInProgress);
  let activeEmail = !switchInFlight ? (ov?.activeAccountEmail || null) : null;
  let sessions = Array.isArray(ov?.accountSessions) ? ov.accountSessions : [];
  const findOpenSession = (list, email) => (email
    ? list.slice().reverse().find(s => s && String(s.email || '').trim().toLowerCase() === String(email).trim().toLowerCase() && s.endAtMs == null)
    : null);
  let openSess = findOpenSession(sessions, activeEmail);

  const nowMs = Number(nowFn());
  const needsHeartbeat = !switchInFlight && (!openSess || (nowMs - Number(openSess.lastVerifiedAtMs || 0)) >= staleMs);
  const lastBeatAt = recordCallsHeartbeatByMgr.get(mgr) || 0;
  if (needsHeartbeat && typeof mgr.detectCurrentActiveAccount === 'function' && (nowMs - lastBeatAt) >= cooldownMs) {
    recordCallsHeartbeatByMgr.set(mgr, nowMs);
    let timer = null;
    try {
      const detected = await Promise.race([
        Promise.resolve().then(() => mgr.detectCurrentActiveAccount()),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
          if (timer && typeof timer.unref === 'function') timer.unref();
        })
      ]);
      if (detected && detected.switchInProgress) {
        switchInFlight = true;
        activeEmail = null;
        openSess = null;
      } else {
        const refreshedOv = mgr.getOverviewState({ bypassCache: true });
        const refreshedSwitch = Boolean(mgr.isSwitchInFlight?.() || refreshedOv?.switchInProgress);
        if (refreshedSwitch) {
          switchInFlight = true;
          activeEmail = null;
          openSess = null;
        } else if (refreshedOv) {
          ov = refreshedOv;
          if (refreshedOv.activeAccountEmail) {
            activeEmail = refreshedOv.activeAccountEmail;
          }
          if (Array.isArray(refreshedOv.accountSessions) && refreshedOv.accountSessions.length > 0) {
            sessions = refreshedOv.accountSessions;
          }
          openSess = findOpenSession(sessions, activeEmail);
        }
      }
    } catch { } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const safeNowMs = Number(nowFn());
  const sameActiveOpenSess = Boolean(
    !switchInFlight &&
    activeEmail &&
    openSess &&
    String(openSess.email || '').trim().toLowerCase() === String(activeEmail).trim().toLowerCase() &&
    openSess.endAtMs == null
  );
  const effectiveVerifiedAtMs = sameActiveOpenSess
    ? Math.max(Number(openSess.lastVerifiedAtMs || 0), safeNowMs)
    : (Number(openSess?.lastVerifiedAtMs || 0) || safeNowMs);

  return {
    accountSessions: sessions,
    ...(!switchInFlight && activeEmail ? {
      confirmedAccountEmail: activeEmail,
      liveConfirmedAccount: {
        email: activeEmail,
        verifiedAtMs: effectiveVerifiedAtMs,
        sessionStartMs: openSess?.startAtMs || safeNowMs
      }
    } : {})
  };
}

function registerMeterIpcHandlers(ipcTarget, options = {}) {
  if (!ipcTarget) return;
  if (ipcHandlerRegistry.has(ipcTarget)) {
    unregisterMeterIpcHandlers(ipcTarget);
  }
  installNativeContextMenuAugmentHook(ipcTarget);
  const registryEntry = {
    handles: new Set(),
    listeners: [],
    windowDragCtrl: null,
    hostConfigWatcher: null,
    hostConfigWatchTimer: null,
    hostConfigDisposed: false
  };
  ipcHandlerRegistry.set(ipcTarget, registryEntry);
  const ipcMain = {
    handle(channel, listener, ...rest) {
      registryEntry.handles.add(channel);
      return ipcTarget.handle(channel, listener, ...rest);
    },
    ...(typeof ipcTarget.on === 'function' ? {
      on(channel, listener, ...rest) {
        registryEntry.listeners.push({ channel, listener });
        return ipcTarget.on(channel, listener, ...rest);
      }
    } : {})
  };

  ipcMain.handle('context-meter:diag-probe', async (event, payload) => {
    try { logDiagnostic('swarm:probe', payload && typeof payload === 'object' ? payload : {}); } catch { }
    return { ok: true };
  });

  ipcMain.handle('context-meter:runtime-info', async (event) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return {
      ok: true,
      ...buildBootBackendPayload()
    };
  });

  ipcMain.handle('context-meter:scan', async (event, id, force) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      const fallbackOrigins = getActiveHubWindowOrigins().filter(o => o !== url.origin);
      const collected = await collect(url.origin, id, {
        force: force === true,
        supersedePrevious: true,
        ...senderAuthOpts,
        ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
        allowHostOriginFallback: true,
        fallbackOrigins
      });
      const ccSnap = buildMainCloudCodeContextStatusPayload();
      if (ccSnap && ccSnap.ok && ccSnap.enabled && !mainCustomModelsLsAttachedEndpoint) {
        try {
          const proxyObj = getMainCloudCodeProxy();
          if (typeof proxyObj.ensureLanguageServerBound === 'function') {
            void proxyObj.ensureLanguageServerBound().catch(() => {});
          }
        } catch { }
      }
      return {
        ok: true,
        data: {
          ...(collected || {}),
          ...(ccSnap && ccSnap.ok ? { cloudCodeContextStatus: ccSnap } : {})
        }
      };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('context-meter:turn-state', async (event, id) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      return { ok: true, data: await collectTurnState(url.origin, id, { ...senderAuthOpts, ...(resolveCsrfToken ? { resolveCsrfToken } : {}) }) };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('context-meter:quota-autostart-action', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-collector').quotaAutoStartAction(payload, { origin: url.origin });
  });

  ipcMain.handle('context-meter:record-task-quota', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safe = payload && typeof payload === 'object' ? payload : {};
      if (JSON.stringify(safe).length > 64 * 1024) return { ok: false, error: 'payload_too_large' };
      const { mergeRendererTaskQuotaObservation } = require('./meter-collector');
      return mergeRendererTaskQuotaObservation(safe);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:sync-daily-usage-compare', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safe = payload && typeof payload === 'object' ? payload : {};
      if (JSON.stringify(safe).length > 512 * 1024) return { ok: false, error: 'payload_too_large' };
      const { syncDailyUsageCompareState } = require('./meter-collector');
      return syncDailyUsageCompareState(safe);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:record-calls', async (event, calls) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      let recOpts = {};
      try {
        const { getSharedAccountsManager } = require('./meter-accounts');
        const mgr = getSharedAccountsManager({ origin: url.origin, getLiveOrigins: getActiveHubWindowOrigins, preserveAuthHooks: true });
        recOpts = await resolveRecordCallsAttributionOptions(mgr);
      } catch { }
      const res = typeof recordModelCallsAsync === 'function'
        ? await recordModelCallsAsync(calls, recOpts)
        : recordModelCalls(calls, recOpts);
      if (res && typeof res === 'object') {
        if (res.ok === false) {
          return {
            ok: false,
            error: res.error || '入账失败',
            ...(res.phase ? { phase: res.phase } : {}),
            ...(res.code ? { code: res.code } : {}),
            changed: false
          };
        }
        return { ok: true, changed: !!res.changed };
      }
      return { ok: true, changed: !!res };
    } catch (e) {
      return { ok: false, error: e.message, changed: false };
    }
  });

  ipcMain.handle('context-meter:token-history', async (event, force, knownRevision, knownAccountKey) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      return await getTokenHistoryResponse({
        force: force === true,
        knownRevision,
        knownAccountKey,
        origin: url.origin,
        allowDaemonFallback: isRemoteSenderSession(event?.sender),
        ...senderAuthOpts,
        ...(resolveCsrfToken ? { resolveCsrfToken } : {})
      });
    }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('context-meter:session-timeline', async (event, id, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const opts = options && typeof options === 'object' ? options : {};
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const safeOpts = {
        origin: url.origin,
        force: opts.force === true,
        ...senderAuthOpts,
        ...(Array.isArray(opts.liveSteps) ? { liveSteps: opts.liveSteps } : {}),
        ...(Array.isArray(opts.liveCalls) ? { liveCalls: opts.liveCalls } : {}),
        ...(Array.isArray(opts.cascadeModelConfigs) ? { cascadeModelConfigs: opts.cascadeModelConfigs } : {}),
        ...(opts.userStatus && typeof opts.userStatus === 'object' ? { userStatus: opts.userStatus } : {})
      };
      const data = await collectSessionTimelineAsync(id, safeOpts);
      return { ok: true, data: { ...(data || {}), backendVersion: PROJECT_VERSION, backendSource: 'electron-ipc' } };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:get-quota-ledger', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-collector').getQuotaLedger(payload, { origin: url.origin });
  });

  ipcMain.handle('context-meter:get-quota', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const collector = require('./meter-collector');
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      const rendererRpcFetcher = createSenderQuotaRpcFetcher(event, url.origin);
      const isRemoteSender = isRemoteSenderSession(event?.sender);
      const fallbackOrigins = getActiveHubWindowOrigins().filter(o => o !== url.origin);
      const opts = {
        force: options === true || options?.force === true,
        manual: options?.manual === true,
        isBackground: options?.isBackground === true,
        resetKey: typeof options?.resetKey === 'string' ? options.resetKey : '',
        enforceAutoQuotaGate: true,
        allowEmptyCacheRetry: options?.allowEmptyCacheRetry === true,
        source: typeof options?.source === 'string' ? options.source : undefined,
        expectedAccountScopeKey: typeof options?.expectedAccountScopeKey === 'string' ? options.expectedAccountScopeKey : undefined,
        currentModel: typeof options?.currentModel === 'string' ? options.currentModel : null,
        browsePoolKey: typeof options?.browsePoolKey === 'string' ? options.browsePoolKey : null,
        origin: url.origin,
        backendSource: 'electron-ipc',
        allowDaemonFallback: isRemoteSender,
        ...senderAuthOpts,
        ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
        ...(rendererRpcFetcher ? { rendererRpcFetcher } : {}),
        allowHostOriginFallback: true,
        fallbackOrigins
      };
      const res = await collector.fetchQuotaSnapshotFromHost(opts);
      const { _raw, ...safePayload } = res || {};
      const pluginSettingsNow = typeof collector.getPluginSettings === 'function' ? collector.getPluginSettings() : {};
      const autoQuotaEnabledNow = pluginSettingsNow?.autoQuotaRefreshEnabled !== false;
      const directBackupQueryEnabledNow = pluginSettingsNow?.directBackupAccountQuotaQueryEnabled === true;
      let accountSyncResult = null;
      let syncedAccountsOverview = null;
      try {
        const { getSharedAccountsManager, deriveTrustedAutoSwitchQuotaContext, isNonLiveQuotaCacheResult } = require('./meter-accounts');
        const mgr = getSharedAccountsManager({
          origin: url.origin,
          getLiveOrigins: getActiveHubWindowOrigins,
          isRemoteSender,
          allowDaemonFallback: isRemoteSender,
          allowHostOriginFallback: true,
          ...senderAuthOpts,
          ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
          ...(rendererRpcFetcher ? { rendererRpcFetcher } : {})
        });
        const switchInFlight = Boolean(mgr.isSwitchInFlight?.());
        const isCachedQuota = typeof isNonLiveQuotaCacheResult === 'function' ? isNonLiveQuotaCacheResult(res) : false;
        const isDiscardedOrInvalidIdentity = Boolean(
          res?.staleDiscarded === true ||
          res?.accountIdentityMismatch === true ||
          res?.identityVerified === false ||
          res?.errorKind === 'account_mismatch' ||
          res?.errorKind === 'unverified_account'
        );
        const sourceEmail = (!switchInFlight && !isDiscardedOrInvalidIdentity && !isCachedQuota)
          ? (res?.email || _raw?.planStatus?.email || _raw?.userStatus?.email || _raw?.email || res?.planStatus?.email || null)
          : null;
        const ovBeforeQuotaSync = !switchInFlight ? mgr.getOverviewState?.() : null;
        if (!switchInFlight && !isDiscardedOrInvalidIdentity && !isCachedQuota && sourceEmail && ovBeforeQuotaSync?.pendingRestartTargetEmail) {
          await mgr.detectCurrentActiveAccount();
        }
        const activeDetectedEmail = !switchInFlight
          ? (sourceEmail || (await mgr.detectCurrentActiveAccount())?.email || null)
          : null;
        const trustCtx = deriveTrustedAutoSwitchQuotaContext({
          res,
          raw: _raw,
          activeEmail: activeDetectedEmail
        });
        const shouldSkipAutoSwitchEval = Boolean(
          isDiscardedOrInvalidIdentity ||
          trustCtx.syncState === 'stale_discarded' ||
          trustCtx.syncState === 'account_mismatch' ||
          trustCtx.syncState === 'unverified_account'
        );
        if (!switchInFlight && !shouldSkipAutoSwitchEval && !isCachedQuota && trustCtx.trusted && trustCtx.email && res?.snapshot) {
          mgr.syncActiveHostQuotaSnapshot(res, trustCtx.email);
          syncedAccountsOverview = mgr.getOverviewState();
        }
        const ov = syncedAccountsOverview || mgr.getOverviewState();
        if (!switchInFlight && !shouldSkipAutoSwitchEval && ov.autoSwitch?.enabled) {
          const { buildAutoSwitchRuleSignature } = require('./meter-accounts');
          const requiresClientRestart = isHostVersionAtLeast('2.34.0');
          const autoRestartEnabled = ov.autoSwitch?.autoRestartClient !== false;
          const openWindowCount = countOpenHostWindows();
          const hasRestartApi = typeof app?.relaunch === 'function' && typeof app?.quit === 'function';
          const isGeneratingNow = options?.isGenerating === true;
          const hasUnsavedDraft = options?.hasUnsavedDraft === true;
          const canRestart = requiresClientRestart
            && autoRestartEnabled
            && !isGeneratingNow
            && !hasUnsavedDraft
            && openWindowCount <= 1
            && hasRestartApi;
          const blockedRestartReason = !requiresClientRestart
            ? undefined
            : (!autoRestartEnabled
              ? 'auto_restart_disabled_by_user'
              : (isGeneratingNow
                ? 'generation_in_progress'
                : (hasUnsavedDraft
                  ? 'unsaved_draft_present'
                  : (openWindowCount > 1 ? 'multi_window_open' : (!hasRestartApi ? 'client_restart_requires_idle_window' : undefined)))));
          const expectedActiveEmail = (trustCtx.email || activeDetectedEmail)
            ? String(trustCtx.email || activeDetectedEmail).trim().toLowerCase()
            : null;
          const snapshotRuleSig = buildAutoSwitchRuleSignature(ov.autoSwitch);
          const queryLiveGuardState = async () => {
            if (typeof options?.getLiveGuardState === 'function') {
              try {
                const live = await options.getLiveGuardState();
                if (live && typeof live === 'object') return live;
              } catch { }
            }
            if (event?.sender && !event.sender.isDestroyed?.() && typeof event.sender.executeJavaScript === 'function') {
              try {
                const live = await Promise.race([
                  event.sender.executeJavaScript('window.__AGContextMeter?.getLiveAutoSwitchGuardState?.() || null', true),
                  new Promise(resolve => setTimeout(() => resolve(null), 500))
                ]);
                if (live && typeof live === 'object') return live;
              } catch { }
            }
            return {
              isGenerating: options?.isGenerating === true,
              hasComposerDraft: false,
              hasRuleDraft: options?.hasUnsavedDraft === true
            };
          };
          const evalSyncState = trustCtx.trusted
            ? 'fresh'
            : (trustCtx.syncState && trustCtx.syncState !== 'fresh' ? trustCtx.syncState : 'untrusted');
          accountSyncResult = await mgr.evaluateAutoSwitch({
            activeEmail: expectedActiveEmail,
            activeSnapshot: res?.snapshot || null,
            syncState: evalSyncState,
            autoQuotaEnabled: autoQuotaEnabledNow,
            directBackupAccountQuotaQueryEnabled: directBackupQueryEnabledNow,
            autoQuotaGate: (req) => collector.evaluateSharedAutoQuotaGate({
              manual: false,
              source: req?.source || 'autoswitch_candidate_backfill',
              nowMs: req?.nowMs,
              isBackground: options?.isBackground === true
            }),
            allowLiveCandidateRefresh: autoQuotaEnabledNow && directBackupQueryEnabledNow,
            isGenerating: isGeneratingNow,
            hasUnsavedDraft,
            openWindowCount,
            requiresClientRestart,
            blockedRestartReason,
            preRestartNoticeDelayMs: (options?.preRestartNoticeDelayMs !== null && options?.preRestartNoticeDelayMs !== undefined && typeof options?.preRestartNoticeDelayMs !== 'boolean' && !(typeof options?.preRestartNoticeDelayMs === 'string' && !options.preRestartNoticeDelayMs.trim()) && Number.isFinite(Number(options.preRestartNoticeDelayMs)))
              ? Number(options.preRestartNoticeDelayMs)
              : (event?.sender && typeof event.sender.executeJavaScript === 'function' ? 2000 : 0),
            onBeforeRestartNotice: async (meta) => {
              if (event?.sender && !event.sender.isDestroyed?.() && typeof event.sender.executeJavaScript === 'function') {
                try {
                  await event.sender.executeJavaScript(
                    `window.__AGContextMeter?.showAutoSwitchPreRestartNotice?.(${JSON.stringify(meta)})`,
                    true
                  );
                } catch { }
              }
            },
            onAbortRestartNotice: async (abortInfo) => {
              if (event?.sender && !event.sender.isDestroyed?.() && typeof event.sender.executeJavaScript === 'function') {
                try {
                  await event.sender.executeJavaScript(
                    `window.__AGContextMeter?.clearAutoSwitchPreRestartNotice?.(${JSON.stringify(abortInfo?.error || '')})`,
                    true
                  );
                } catch { }
              }
            },
            preCommitCheck: async ({ phase } = {}) => {
              const latestOv = mgr.getOverviewState();
              if (!latestOv?.autoSwitch?.enabled) {
                return { ok: false, deferred: true, reason: 'auto_switch_disabled', error: '自动切号已被关闭，取消切换' };
              }
              const latestRuleSig = buildAutoSwitchRuleSignature(latestOv.autoSwitch);
              if (latestRuleSig !== snapshotRuleSig) {
                return { ok: false, deferred: true, reason: 'rule_changed_before_commit', error: '自动切号规则已变更，已中止旧切换并回滚' };
              }
              if (expectedActiveEmail && latestOv.activeAccountEmail && String(latestOv.activeAccountEmail).trim().toLowerCase() !== expectedActiveEmail) {
                return { ok: false, deferred: true, reason: 'active_account_changed', error: '当前激活账号已发生变化，取消旧上下文切换' };
              }
              const latestWinCount = countOpenHostWindows();
              if (latestWinCount > 1) {
                return { ok: false, deferred: true, reason: 'multi_window_open', error: '检测到新打开的 Antigravity 窗口，已延后切号与重启' };
              }
              const liveGuard = await queryLiveGuardState();
              if (liveGuard?.isGenerating === true) {
                return { ok: false, deferred: true, reason: 'generation_in_progress', error: phase === 'before_restart' ? '会话开始生成，已中止并回滚本次切换' : '当前有会话正在生成，已延后自动切号' };
              }
              if (liveGuard?.hasComposerDraft === true || liveGuard?.hasRuleDraft === true) {
                return { ok: false, deferred: true, reason: 'unsaved_draft_present', error: '检测到未发送的聊天草稿或未保存规则，已延后自动切号并回滚' };
              }
              return { ok: true };
            },
            restartClient: canRestart ? () => handleRestartHost(event) : undefined
          });
          if (accountSyncResult && typeof accountSyncResult === 'object') {
            accountSyncResult.overview = mgr.getOverviewState();
          }
        }
      } catch { }
      return { ok: true, data: safePayload, accountSyncResult, ...(syncedAccountsOverview ? { accountsOverview: syncedAccountsOverview } : {}) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:connector-names', event => {
    if (!isLocalMainFrameSender(event)) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-storage').getConnectorNames();
  });

  ipcMain.handle('context-meter:project-memory', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url || isRemoteSenderSession(event.sender)) return { ok: false, code: 'no-project' };
    return require('./meter-collector').projectMemoryRequest(url.origin, payload, {
      ...buildSenderOriginAuthOptions(event, url.origin), resolveCsrfToken: createSenderCsrfResolver(event, url.origin),
      projectMemoryLocal: true
    });
  });
  ipcMain.handle('context-meter:personal-instructions', (event, request) => {
    if (!isLocalMainFrameSender(event)) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-storage').personalInstructions(request);
  });

  ipcMain.handle('context-meter:get-settings', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safeOpts = typeof stripClientSettingsPathOverrides === 'function'
        ? stripClientSettingsPathOverrides(options)
        : (options || {});
      const settingsRes = getPluginSettings(safeOpts);
      try {
        const localApiMod = require('./local-api');
        const themeCfg = typeof localApiMod.readHostThemeConfigAsync === 'function'
          ? await localApiMod.readHostThemeConfigAsync()
          : localApiMod.readHostThemeConfig();
        if (themeCfg && themeCfg.ok && settingsRes && typeof settingsRes === 'object') {
          settingsRes.hostThemeConfig = themeCfg;
        }
      } catch { }
      return settingsRes;
    }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('context-meter:save-settings', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    const safePayload = typeof stripClientSettingsPathOverrides === 'function'
      ? stripClientSettingsPathOverrides(payload)
      : (payload || {});
    const writeTask = (async () => {
      const out = typeof savePluginSettingsAsync === 'function'
        ? await savePluginSettingsAsync(safePayload)
        : savePluginSettings(safePayload);
      const shouldSync = Boolean(
        out
        && out.ok !== false
        && out.skipped !== true
        && !(out.sessionStatusOnly === true && out.syncRelevant === false)
      );
      if (shouldSync) {
        notifyConfigChangedQuietly(options);
      }
      return out;
    })();
    inFlightSaveSettingsWrites.add(writeTask);
    try { return await writeTask; }
    catch (e) { return { ok: false, error: e.message }; }
    finally { inFlightSaveSettingsWrites.delete(writeTask); }
  });

  ipcMain.handle('context-meter:star-badge-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safeOpts = {
        force: Boolean(options && options.force === true),
        offlineOnly: Boolean(options && options.offlineOnly === true)
      };
      return await getStarBadgeStatusAsync(safeOpts);
    } catch (e) {
      return { ok: false, degraded: true, error: e?.message || 'star_badge_status_failed' };
    }
  });

  ipcMain.handle('context-meter:star-badge-verify', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safePayload = {
        username: typeof payload === 'string' ? payload : String(payload?.username || ''),
        oneClick: Boolean(payload && typeof payload === 'object' && payload.oneClick === true),
        activateTheme: Boolean(payload && typeof payload === 'object' && payload.activateTheme === true)
      };
      return await verifyStarBadgeAsync(safePayload);
    } catch (e) {
      return { ok: false, reason: 'network_error', error: e?.message || 'star_badge_verify_failed' };
    }
  });

  ipcMain.handle('context-meter:community-submit-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const safeOpts = {
        force: Boolean(options && typeof options === 'object' && options.force === true)
      };
      return await getCommunitySubmitCapability(safeOpts);
    } catch (e) {
      return { ok: false, ghAvailable: false, ghAuthenticated: false, ghLogin: '', hasSavedToken: false, error: e?.message || 'community_status_failed' };
    }
  });

  ipcMain.handle('context-meter:community-submit-issue', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await submitCommunityIssue({
        title: typeof p.title === 'string' ? p.title : '',
        category: typeof p.category === 'string' ? p.category : 'feedback',
        body: typeof p.body === 'string' ? p.body : '',
        ...(typeof p.includeEnv === 'boolean' ? { includeEnv: p.includeEnv } : {}),
        ...(p.minimalTitleOnly === true ? { minimalTitleOnly: true } : {}),
        ...(typeof p.allowEmptyBody === 'boolean' ? { allowEmptyBody: p.allowEmptyBody } : {}),
        ...(p.requireBody === true ? { requireBody: true } : {}),
        runtimeMeta: (p.runtimeMeta && typeof p.runtimeMeta === 'object') ? p.runtimeMeta : {},
        githubToken: typeof p.githubToken === 'string' ? p.githubToken : '',
        saveToken: p.saveToken === true,
        clearSavedToken: p.clearSavedToken === true
      });
    } catch (e) {
      return { ok: false, fallbackWeb: true, reason: 'ipc_submit_failed', message: e?.message || 'community_issue_failed' };
    }
  });

  ipcMain.handle('context-meter:community-submit-pr', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await submitCommunityPr({
        title: typeof p.title === 'string' ? p.title : '',
        head: typeof p.head === 'string' ? p.head : '',
        base: typeof p.base === 'string' ? p.base : 'main',
        body: typeof p.body === 'string' ? p.body : '',
        checklistConfirmed: p.checklistConfirmed !== false && p.appendChecklist !== false,
        runtimeMeta: (p.runtimeMeta && typeof p.runtimeMeta === 'object') ? p.runtimeMeta : {},
        githubToken: typeof p.githubToken === 'string' ? p.githubToken : '',
        saveToken: p.saveToken === true,
        clearSavedToken: p.clearSavedToken === true
      });
    } catch (e) {
      return { ok: false, fallbackWeb: true, reason: 'ipc_submit_failed', message: e?.message || 'community_pr_failed' };
    }
  });

  ipcMain.handle('context-meter:community-auth-start', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await startGithubBrowserAuth({
        force: p.force === true,
        preferEngine: typeof p.preferEngine === 'string' ? p.preferEngine : 'auto',
        autoOpenBrowser: p.autoOpenBrowser === true
      });
    } catch (e) {
      return { ok: false, fallbackManual: true, reason: 'ipc_auth_start_failed', message: e?.message || 'community_auth_start_failed' };
    }
  });

  ipcMain.handle('context-meter:community-auth-poll', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await pollGithubBrowserAuth({
        sessionId: typeof p.sessionId === 'string' ? p.sessionId : ''
      });
    } catch (e) {
      return { ok: false, status: 'error', reason: 'ipc_auth_poll_failed', message: e?.message || 'community_auth_poll_failed' };
    }
  });

  ipcMain.handle('context-meter:community-auth-cancel', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return cancelGithubBrowserAuth({
        sessionId: typeof p.sessionId === 'string' ? p.sessionId : ''
      });
    } catch (e) {
      return { ok: false, error: e?.message || 'community_auth_cancel_failed' };
    }
  });

  ipcMain.handle('context-meter:community-auth-disconnect', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return disconnectGithubBrowserAuth({
        clearPat: p.clearPat !== false
      });
    } catch (e) {
      return { ok: false, error: e?.message || 'community_auth_disconnect_failed' };
    }
  });

  ipcMain.handle('context-meter:community-lounge-feed', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await fetchCommunityLoungeFeed(
        {
          mode: typeof p.mode === 'string' ? p.mode : undefined,
          state: typeof p.state === 'string' ? p.state : undefined,
          number: p.number,
          force: p.force === true,
          fullReload: p.fullReload === true,
          limit: p.limit,
          perPage: p.perPage
        },
        {
          readSavedToken: () => {
            try { return getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
          }
        }
      );
    } catch (e) {
      return { ok: false, issueNumber: 161, comments: [], error: e?.message || 'community_lounge_feed_failed' };
    }
  });

  ipcMain.handle('context-meter:community-lounge-comment', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await submitCommunityLoungeComment(
        {
          ...(typeof p.action === 'string' && p.action.trim() ? { action: p.action.trim() } : {}),
          ...(typeof p.targetType === 'string' && p.targetType.trim() ? { targetType: p.targetType.trim() } : {}),
          ...(p.commentId !== undefined ? { commentId: p.commentId } : {}),
          ...(typeof p.content === 'string' ? { content: p.content } : {}),
          number: p.number,
          body: typeof p.body === 'string' ? p.body : '',
          githubToken: typeof p.githubToken === 'string' ? p.githubToken : ''
        },
        {
          readSavedToken: () => {
            try { return getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
          }
        }
      );
    } catch (e) {
      return { ok: false, reason: 'ipc_comment_failed', message: e?.message || 'community_lounge_comment_failed' };
    }
  });

  ipcMain.handle('context-meter:community-upload-image', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const p = (payload && typeof payload === 'object') ? payload : {};
      return await uploadCommunityImage(
        {
          ...(typeof p.dataBase64 === 'string' ? { dataBase64: p.dataBase64 } : {}),
          ...(typeof p.dataUrl === 'string' ? { dataUrl: p.dataUrl } : {}),
          ...(typeof p.fileName === 'string' ? { fileName: p.fileName } : {}),
          ...(typeof p.altText === 'string' ? { altText: p.altText } : {}),
          ...(typeof p.githubToken === 'string' ? { githubToken: p.githubToken } : {})
        },
        {
          readSavedToken: () => {
            try { return getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
          }
        }
      );
    } catch (e) {
      return { ok: false, errorCode: 'ipc_upload_failed', error: e?.message || 'community_upload_image_failed' };
    }
  });

  ipcMain.handle('context-meter:launch-cli', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const targetWin = resolveTargetWindow(event.sender);
      let ownerHwndStr = '0';
      let hostBounds = null;
      if (targetWin && !targetWin.isDestroyed()) {
        try {
          const buf = targetWin.getNativeWindowHandle();
          if (buf && buf.length >= 8) {
            ownerHwndStr = buf.readBigInt64LE(0).toString();
          } else if (buf && buf.length >= 4) {
            ownerHwndStr = buf.readInt32LE(0).toString();
          }
        } catch { }
        try {
          hostBounds = targetWin.getBounds();
        } catch { }
      }
      const res = await launchCliSession({
        ...options,
        ownerHwnd: ownerHwndStr,
        hostBounds
      }, ownerHwndStr);

      try {
        console.log('[AntigravityContextMeter:CLI] launch-cli result:', JSON.stringify({
          ok: res?.ok,
          terminalSpawned: res?.terminalSpawned,
          cliAlive: res?.cliAlive,
          isCentered: res?.isCentered,
          isForeground: res?.isForeground,
          pid: res?.pid,
          runtimeInfo: res?.runtimeInfo,
          telemetry: res?.telemetry
        }));
      } catch { }

      return res;
    }
    catch (e) {
      console.error('[AntigravityContextMeter:CLI] launch-cli exception:', e);
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:sync-overlay', async (event, options) => {
    if (!isLocalMainFrameSender(event)) {
      return { ok: false, rejected: 'non_main_frame' };
    }
    try {
      const targetWin = resolveTargetWindow(event.sender);
      if (!targetWin || targetWin.isDestroyed?.()) return { ok: false };
      if (process.platform === 'win32') {
        try {
          if (typeof targetWin.setMenuBarVisibility === 'function' && (typeof targetWin.isMenuBarVisible !== 'function' || targetWin.isMenuBarVisible() !== false)) {
            targetWin.setMenuBarVisibility(false);
          }
          if (targetWin.autoHideMenuBar !== true) {
            targetWin.autoHideMenuBar = true;
          }
        } catch { }
        syncWin11WindowFrameBorder(targetWin, {
          color: typeof options?.frameColor === 'string' && /^#[0-9a-f]{6}$/i.test(options.frameColor)
            ? options.frameColor
            : (typeof options?.color === 'string' && /^#[0-9a-f]{6}$/i.test(options.color) ? options.color : ''),
          isDark: typeof options?.isDark === 'boolean' ? options.isDark : undefined,
          themeMode: typeof options?.themeMode === 'string' ? options.themeMode : undefined
        });
      }
      if (isWindowUsingCustomControls(targetWin, options) || typeof targetWin.setTitleBarOverlay !== 'function') {
        return { ok: true, customWindowControls: isWindowUsingCustomControls(targetWin, options) };
      }
      const patch = {};
      if (options && typeof options.color === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(options.color.trim())) {
        patch.color = options.color.trim();
      }
      if (options && typeof options.symbolColor === 'string') patch.symbolColor = options.symbolColor;
      const rawHeight = options?.height ?? options?.heightCssPx;
      if (options && Number.isFinite(Number(rawHeight)) && Number(rawHeight) >= 24) {
        patch.height = Math.max(26, Math.min(32, Math.round(Number(rawHeight))));
      } else {
        patch.height = 30;
      }
      targetWin.setTitleBarOverlay(patch);
      return { ok: true, patch };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:check-update', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try { return await checkUpdateAsync(options || {}); }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('context-meter:apply-update', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const updateRes = await applyUpdateAsync({
        version: typeof options?.version === 'string' ? options.version : undefined,
        allowBetaUpdates: typeof options?.allowBetaUpdates === 'boolean' ? options.allowBetaUpdates : undefined,
        diskOnly: true
      });
      if (updateRes && updateRes.ok && (updateRes.deferredOnExit || updateRes.stagedForRestart)) {
        deferredAsarUpdateHelperDispatched = false;
      }
      return updateRes.ok ? { ...updateRes, restartRequired: true } : updateRes;
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:open-external', async (event, targetUrl) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    if (typeof targetUrl !== 'string' || /[\r\n\t\x00-\x1f\x7f]/.test(targetUrl) || !isValidExternalUrl(targetUrl)) {
      return { ok: false, error: '仅允许打开官方白名单链接（GitHub 仓库或作者署名主页）' };
    }
    if (isMainExternalOpenBlockedInTestMode()) {
      return { ok: false, blockedInTestMode: true, url: targetUrl, error: 'Blocked external browser launch in test mode' };
    }
    try {
      const { shell } = require('electron');
      await shell.openExternal(targetUrl);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:context-unlock-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      return { ok: true, data: await getContextUnlockStatus(undefined, options || {}) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:context-unlock-apply', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const opts = (options && typeof options === 'object') ? { ...options } : {};
      if (opts.syncConfigFiles === undefined && !opts.backupDir) opts.syncConfigFiles = true;
      return await applyContextUnlockAsync(opts);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:context-unlock-restore', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const opts = (options && typeof options === 'object') ? { ...options } : {};
      if (opts.syncConfigFiles === undefined && !opts.backupDir) opts.syncConfigFiles = true;
      return await restoreContextUnlockAsync(opts);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:rehydrate-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getRehydrateStatusAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return { ok: true, data: await getRehydrateStatusAsync(sanitizeRehydrateRendererOptions(options, 'status')) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:rehydrate-apply', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { applyRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await applyRehydrateAsync(sanitizeRehydrateRendererOptions(options, 'apply'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:rehydrate-disable', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { disableRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await disableRehydrateAsync(sanitizeRehydrateRendererOptions(options, 'disable'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:rehydrate-restore', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { restoreRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await restoreRehydrateAsync(sanitizeRehydrateRendererOptions(options, 'restore'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:rehydrate-install-python', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { installPythonRuntimeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await installPythonRuntimeAsync(sanitizeRehydrateRendererOptions(options, 'install-python'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:anti-silence-nudge-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getAntiSilenceNudgeStatusAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return { ok: true, data: await getAntiSilenceNudgeStatusAsync(sanitizeRehydrateRendererOptions(options, 'status')) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:anti-silence-nudge-apply', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { applyAntiSilenceNudgeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await applyAntiSilenceNudgeAsync(sanitizeRehydrateRendererOptions(options, 'apply'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:anti-silence-nudge-disable', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { disableAntiSilenceNudgeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await disableAntiSilenceNudgeAsync(sanitizeRehydrateRendererOptions(options, 'disable'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:translate-work-steps', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { translateWorkStepsBatchAsync } = require('./meter-step-translator');
      const safePayload = {
        texts: Array.isArray(payload?.texts) ? payload.texts.slice(0, 24) : [],
        targetLang: typeof payload?.targetLang === 'string' ? payload.targetLang : 'zh-CN'
      };
      return await translateWorkStepsBatchAsync(safePayload);
    } catch (e) {
      return { ok: false, translations: {}, source: 'unavailable', error: e.message };
    }
  });

  ipcMain.handle('context-meter:sync-work-steps-rule', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { syncWorkStepsGeminiRuleAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
      return await syncWorkStepsGeminiRuleAsync(sanitizeRehydrateRendererOptions(payload, 'work-steps'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:visual-explain-config', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-rehydrate').handleVisualExplainConfig(payload);
  });

  ipcMain.handle('context-meter:visual-explain-env', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-rehydrate').handleVisualExplainEnv(payload);
  });

  ipcMain.handle('context-meter:autoguard-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getAutoGuardStatusAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
      return { ok: true, data: await getAutoGuardStatusAsync(sanitizeAutoGuardRendererOptions(options, 'status')) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:autoguard-apply', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { applyAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
      return await applyAutoGuardAsync(sanitizeAutoGuardRendererOptions(options, 'apply'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:autoguard-disable', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { disableAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
      return await disableAutoGuardAsync(sanitizeAutoGuardRendererOptions(options, 'disable'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:autoguard-restore', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { restoreAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
      return await restoreAutoGuardAsync(sanitizeAutoGuardRendererOptions(options, 'restore'));
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:restart-host', handleRestartHost);

  ipcMain.handle('context-meter:get-plugin-state', async (event, opts) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { readOfficialPluginEnabledState } = require('./host-guard');
      return readOfficialPluginEnabledState({
        configPath: typeof opts?.configPath === 'string' ? opts.configPath : undefined
      });
    } catch (e) {
      let fallbackName = 'context-viewer';
      try { fallbackName = require('./host-guard').resolveSelfPluginName(); } catch { }
      return { ok: true, pluginName: fallbackName, enabled: true, explicit: false, error: e?.message || String(e) };
    }
  });

  if (typeof ipcMain.on === 'function') {
    ipcMain.on('context-meter:get-chinese-config-sync', (event) => {
      const url = isLocalMainFrameSender(event);
      if (!url) {
        event.returnValue = { enabled: false, language: 'en', brandTitle: 'english', resolved: false };
        return;
      }
      try {
        event.returnValue = readChineseConfigBridgeThrottled();
      } catch (e) {
        event.returnValue = { enabled: false, language: 'en', brandTitle: 'english', resolved: false };
      }
    });
  }

  ipcMain.handle('context-meter:enhance-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getEnhanceStatusAsync } = require('./meter-enhance');
      return { ok: true, data: await getEnhanceStatusAsync(options && typeof options === 'object' ? options : {}) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:enhance-apply', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { applyEnhancePatchAsync } = require('./meter-enhance');
      return await applyEnhancePatchAsync(payload && typeof payload === 'object' ? payload : {});
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:enhance-restore', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { restoreAllEnhanceAsync } = require('./meter-enhance');
      return await restoreAllEnhanceAsync(options && typeof options === 'object' ? options : {});
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:restart-language-servers', async (event, opts) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      if (opts?.includeCli !== true) {
        return await restartCurrentHostLanguageServer({ includeCli: false, onlyCurrentHostChildren: false });
      }
      const { restartLanguageServersAsync } = require('./meter-enhance');
      return await restartLanguageServersAsync({ includeCli: true });
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:modules-status', handleModulesStatus);
  ipcMain.handle('context-meter:toggle-module', async (event, name, enable, modOpts) => {
    const out = await handleToggleModule(event, name, enable, {
      language: modOpts?.language,
      brandTitle: modOpts?.brandTitle,
      proxyUrl: modOpts?.proxyUrl,
      bypassList: modOpts?.bypassList,
      asarPath: modOpts?.asarPath
    });
    if (out && out.ok) {
      notifyConfigChangedQuietly(options);
    }
    return out;
  });

  ipcMain.handle('context-meter:test-proxy', async (event, proxyUrl) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { testProxyHealth } = require('./modules-config');
      const report = await testProxyHealth(proxyUrl);
      return { ok: true, data: report };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:accounts-overview', async (event) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getSharedAccountsManager } = require('./meter-accounts');
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      const rendererRpcFetcher = createSenderQuotaRpcFetcher(event, url.origin);
      const isRemoteSender = isRemoteSenderSession(event?.sender);
      const mgr = getSharedAccountsManager({
        origin: url.origin,
        getLiveOrigins: getActiveHubWindowOrigins,
        isRemoteSender,
        allowDaemonFallback: isRemoteSender,
        allowHostOriginFallback: true,
        ...senderAuthOpts,
        ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
        ...(rendererRpcFetcher ? { rendererRpcFetcher } : {})
      });
      await mgr.detectCurrentActiveAccount();
      if (typeof mgr.hydrateMissingAvatars === 'function') {
        void mgr.hydrateMissingAvatars({ limit: 4, allowRemoteFetch: false }).catch(() => { });
      }
      const overviewState = mgr.getOverviewState();
      let accountUsageByScope = {};
      try {
        const collector = require('./meter-collector');
        if (typeof collector.computeAccountApiUsageSummary === 'function') {
          accountUsageByScope = collector.computeAccountApiUsageSummary(overviewState.accounts || []);
        }
      } catch { }
      return {
        ...overviewState,
        accountUsageByScope,
        openWindowCount: Math.max(1, getActiveHubWindowOrigins().length)
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:accounts-action', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const collector = require('./meter-collector');
      const { getSharedAccountsManager, dispatchAccountsAction, openExternalUrlWithOsFallback } = require('./meter-accounts');
      const senderAuthOpts = buildSenderOriginAuthOptions(event, url.origin);
      const resolveCsrfToken = createSenderCsrfResolver(event, url.origin);
      const rendererRpcFetcher = createSenderQuotaRpcFetcher(event, url.origin);
      const isRemoteSender = isRemoteSenderSession(event?.sender);
      const fallbackOrigins = getActiveHubWindowOrigins().filter(o => o !== url.origin);
      const mgr = getSharedAccountsManager({
        origin: url.origin,
        getLiveOrigins: getActiveHubWindowOrigins,
        isRemoteSender,
        allowDaemonFallback: isRemoteSender,
        allowHostOriginFallback: true,
        ...senderAuthOpts,
        ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
        ...(rendererRpcFetcher ? { rendererRpcFetcher } : {})
      });
      const openWindowCount = Math.max(1, getActiveHubWindowOrigins().length);
      const requiresClientRestart = isHostVersionAtLeast('2.34.0');
      const hasRestartApi = typeof app?.relaunch === 'function' && typeof app?.quit === 'function';
      const deferRestart = payload?.deferRestart === true;
      const canAutoRestart = Boolean(requiresClientRestart && hasRestartApi);
      const restartClient = (!deferRestart && canAutoRestart)
        ? () => handleRestartHost(event)
        : undefined;
      const openExternal = (targetUrl) => {
        const isRealElectronRuntime = Boolean(process.versions?.electron);
        const effectiveShell = (isRealElectronRuntime && isMainExternalOpenBlockedInTestMode()) ? null : shell;
        if (effectiveShell && typeof effectiveShell.openExternal === 'function') {
          return effectiveShell.openExternal(targetUrl);
        }
        return openExternalUrlWithOsFallback(targetUrl);
      };
      return await dispatchAccountsAction(mgr, payload || {}, {
        openExternal,
        restartClient,
        requiresClientRestart,
        canAutoRestart,
        deferRestart,
        allowManualRestartPending: true,
        persistOnVerifyMismatch: payload?.persistOnVerifyMismatch !== false,
        fetchActiveHostSnapshot: async ({ force, manual, accountScopeKey }) => collector.fetchQuotaSnapshotFromHost({
          origin: url.origin,
          force: Boolean(force),
          manual: manual !== false,
          source: manual !== false ? 'manual_account_refresh' : 'auto_poll',
          allowDaemonFallback: isRemoteSender,
          allowHostOriginFallback: true,
          fallbackOrigins,
          ...(accountScopeKey ? { expectedAccountScopeKey: accountScopeKey } : {}),
          ...senderAuthOpts,
          ...(resolveCsrfToken ? { resolveCsrfToken } : {}),
          ...(rendererRpcFetcher ? { rendererRpcFetcher } : {})
        }),
        openWindowCount
      });
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:sync-pricing', async (event, opts) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      return await syncPricingCatalogAsync({ force: opts?.force !== false });
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:open-dashboard-browser', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { startCliUiServer } = require('./meter-cli-ui');
      const rawSid = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
      const cleanSid = (rawSid && !/[/\\]|\.\./.test(rawSid)) ? rawSid : '';
      const rawSrc = typeof payload?.source === 'string' ? payload.source.trim().toLowerCase() : 'desktop';
      const cleanSrc = (rawSrc === 'cli' || rawSrc === 'desktop') ? rawSrc : 'desktop';
      const shouldOpenExternal = payload?.openExternal === true && !isMainExternalOpenBlockedInTestMode();
      const srv = await startCliUiServer({
        open: false,
        sessionId: cleanSid || undefined,
        source: cleanSid ? cleanSrc : undefined
      });
      const baseUrl = srv.baseUrl || srv.url || `http://127.0.0.1:${srv.port || 56780}`;
      const dashboardUrl = cleanSid
        ? `${baseUrl}/?sessionId=${encodeURIComponent(cleanSid)}&source=${encodeURIComponent(cleanSrc)}`
        : baseUrl;
      if (shouldOpenExternal) {
        const { shell } = require('electron');
        if (shell && typeof shell.openExternal === 'function') {
          await shell.openExternal(dashboardUrl);
        }
      }
      return {
        ok: true,
        baseUrl,
        url: dashboardUrl,
        port: srv.port,
        pid: srv.pid,
        sessionId: cleanSid || null,
        source: cleanSrc,
        openedExternal: shouldOpenExternal
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:host-guard-status', async (event, options) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getHostGuardOverview } = require('./host-guard');
      return getHostGuardOverview(options || {});
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:host-guard-action', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const action = String(payload?.action || '').trim().toLowerCase();
      const { enableHostGuard, disableHostGuard, getHostGuardOverview } = require('./host-guard');
      const { recoverHostInstallation } = require('./host-recovery');
      if (action === 'enable') {
        return await enableHostGuard({
          asarPath: typeof payload?.asarPath === 'string' ? payload.asarPath : undefined,
          port: payload?.port ? Number(payload.port) : undefined,
          liveOnly: Boolean(payload?.liveOnly)
        });
      }
      if (action === 'disable') {
        return await disableHostGuard({
          asarPath: typeof payload?.asarPath === 'string' ? payload.asarPath : undefined
        });
      }
      if (action === 'recover') {
        const rec = await recoverHostInstallation({
          asarPath: typeof payload?.asarPath === 'string' ? payload.asarPath : undefined,
          noHotInject: true
        });
        return { ...rec, overview: getHostGuardOverview({}) };
      }
      if (action === 'check' || action === 'status') {
        return { ok: true, overview: getHostGuardOverview({}) };
      }
      return { ok: false, error: '不支持的恢复操作' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  let lastBroadcastHostThemeSig = '';
  const broadcastHostThemeConfigToOpenWindows = async () => {
    try {
      const localApiMod = require('./local-api');
      const cfg = typeof localApiMod.readHostThemeConfigAsync === 'function'
        ? await localApiMod.readHostThemeConfigAsync()
        : localApiMod.readHostThemeConfig();
      if (!cfg || !cfg.ok) return;
      const sig = JSON.stringify({
        mode: cfg.mode,
        conversationWidth: cfg.conversationWidth,
        hasExplicitConversationWidth: Boolean(cfg.hasExplicitConversationWidth),
        accentDark: cfg.accentDark,
        accentLight: cfg.accentLight,
        seedsDark: cfg.seedsDark,
        seedsLight: cfg.seedsLight
      });
      if (sig === lastBroadcastHostThemeSig) return;
      lastBroadcastHostThemeSig = sig;
      const script = `try { window.__AGHostThemeConfig = ${JSON.stringify(cfg)}; window.dispatchEvent(new CustomEvent('ag-host-theme-config-updated', { detail: window.__AGHostThemeConfig })); } catch {}`;
      const { BrowserWindow, BaseWindow } = require('electron');
      const wins = [
        ...(typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []),
        ...(typeof BaseWindow?.getAllWindows === 'function' ? BaseWindow.getAllWindows() : [])
      ];
      const seenWc = new Set();
      for (const w of wins) {
        const wc = getWindowWebContents(w);
        if (!wc || seenWc.has(wc) || wc.isDestroyed?.()) continue;
        seenWc.add(wc);
        try {
          const u = String(wc.getURL?.() || '');
          if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u)) {
            void wc.executeJavaScript(script).catch(() => {});
          }
        } catch { }
      }
      if (process.platform === 'win32') {
        const activeSeeds = cfg.mode === 'light' ? cfg.seedsLight : (cfg.mode === 'dark' ? cfg.seedsDark : null);
        syncAllOpenWin11WindowFrames({
          themeMode: cfg.mode,
          ...(activeSeeds?.background ? { color: activeSeeds.background } : {})
        });
      }
    } catch { }
  };
  const watchOptions = (options && typeof options === 'object') ? options : {};
  const shouldWatchHostConfig = (
    watchOptions.watchHostConfig === true
    || typeof watchOptions.watchFs === 'function'
    || typeof watchOptions.hostConfigDir === 'string'
  ) || process.env.AG_METER_TEST_MODE !== '1';
  const watchDebounceMs = Number.isFinite(Number(watchOptions.hostConfigWatchDebounceMs))
    ? Math.max(0, Number(watchOptions.hostConfigWatchDebounceMs))
    : 120;
  try {
    if (shouldWatchHostConfig) {
      const cfgDir = typeof watchOptions.hostConfigDir === 'string' && watchOptions.hostConfigDir
        ? watchOptions.hostConfigDir
        : path.join(os.homedir(), '.gemini', 'config');
      const watchFn = typeof watchOptions.watchFs === 'function' ? watchOptions.watchFs : fs.watch;
      if (typeof watchOptions.watchFs === 'function' || fs.existsSync(cfgDir)) {
        const watcher = watchFn(cfgDir, { persistent: false }, (_evt, filename) => {
          if (registryEntry.hostConfigDisposed) return;
          if (filename && String(filename).toLowerCase() !== 'config.json') return;
          if (registryEntry.hostConfigWatchTimer) {
            clearTimeout(registryEntry.hostConfigWatchTimer);
            registryEntry.hostConfigWatchTimer = null;
          }
          const timer = setTimeout(() => {
            if (registryEntry.hostConfigWatchTimer === timer) {
              registryEntry.hostConfigWatchTimer = null;
            }
            if (registryEntry.hostConfigDisposed) return;
            if (typeof watchOptions.onHostConfigChange === 'function') {
              watchOptions.onHostConfigChange();
              return;
            }
            broadcastHostThemeConfigToOpenWindows();
          }, watchDebounceMs);
          if (typeof timer.unref === 'function') timer.unref();
          registryEntry.hostConfigWatchTimer = timer;
        });
        registryEntry.hostConfigWatcher = watcher || null;
        watcher?.on?.('error', () => {});
      }
    }
  } catch { }

  ipcMain.handle('context-meter:host-theme', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { readHostThemeConfig, readHostThemeConfigAsync, writeHostThemeMode } = require('./local-api');
      const action = String(payload?.action || 'get').trim().toLowerCase();
      if (action === 'set') {
        const res = await writeHostThemeMode(payload?.mode, { origin: url.origin });
        if (res && res.ok && process.platform === 'win32') {
          try {
            const targetMode = String(payload?.mode || '').trim().toLowerCase();
            const targetSeeds = targetMode === 'light' ? res.seedsLight : (targetMode === 'dark' ? res.seedsDark : null);
            syncAllOpenWin11WindowFrames({
              themeMode: targetMode,
              isDark: targetMode === 'dark' ? true : (targetMode === 'light' ? false : undefined),
              ...(targetSeeds?.background ? { color: targetSeeds.background } : {}),
              force: true
            });
          } catch { }
        }
        return res;
      }
      return typeof readHostThemeConfigAsync === 'function'
        ? await readHostThemeConfigAsync()
        : readHostThemeConfig();
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:host-install-path', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const {
        resolveAsarTarget,
        getConfiguredCustomAsarPath,
        saveConfiguredCustomAsarPath,
        clearConfiguredCustomAsarPath,
        inspectCustomAsarPath,
        buildHostInstallPathStatusPayload
      } = require('./asar-engine');
      const action = String(payload?.action || 'get').trim().toLowerCase();
      if (action === 'browse') {
        const { dialog } = require('electron');
        const targetWin = resolveTargetWindow(event.sender);
        if (!dialog || typeof dialog.showOpenDialog !== 'function') {
          return { ok: false, supported: false, error: '当前环境不支持目录选择对话框，请直接填写路径' };
        }
        const pickRes = await dialog.showOpenDialog(targetWin || undefined, {
          title: '选择 Antigravity 安装目录或 app.asar',
          properties: ['openDirectory', 'openFile'],
          filters: [{ name: 'Antigravity ASAR / App', extensions: ['asar', 'exe', 'app'] }]
        });
        if (!pickRes || pickRes.canceled || !Array.isArray(pickRes.filePaths) || !pickRes.filePaths[0]) {
          return { ok: false, cancelled: true };
        }
        const picked = pickRes.filePaths[0];
        const inspected = inspectCustomAsarPath(picked);
        return { ...inspected, inspection: inspected, selectedPath: picked };
      }
      if (action === 'set') {
        const res = saveConfiguredCustomAsarPath(payload?.path || payload?.customPath || '');
        const resolved = resolveAsarTarget(null, {});
        const statusPayload = buildHostInstallPathStatusPayload(res?.ok ? res.customPath : getConfiguredCustomAsarPath(), resolved);
        return {
          ...statusPayload,
          ...res,
          resolved: statusPayload.resolved,
          effectiveAsarPath: statusPayload.effectiveAsarPath,
          effectiveSource: statusPayload.effectiveSource,
          hostVersion: res?.hostVersion || statusPayload.hostVersion
        };
      }
      if (action === 'clear') {
        const res = clearConfiguredCustomAsarPath();
        const resolved = resolveAsarTarget(null, {});
        const statusPayload = buildHostInstallPathStatusPayload(null, resolved);
        return {
          ...statusPayload,
          ...res,
          resolved: statusPayload.resolved,
          effectiveAsarPath: statusPayload.effectiveAsarPath,
          effectiveSource: statusPayload.effectiveSource,
          hostVersion: statusPayload.hostVersion
        };
      }
      const customPath = getConfiguredCustomAsarPath();
      const resolved = resolveAsarTarget(null, {});
      return {
        ok: true,
        ...buildHostInstallPathStatusPayload(customPath, resolved)
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:predict-next-prompt', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const settings = getPluginSettings();
      const isTypingPredictorReq = payload?.mode === 'inline' || payload?.source === 'typing-predictor';
      const featureAllowed = isTypingPredictorReq
        ? (settings.typingPredictionFx?.predictEnabled !== false)
        : (settings.nextPromptEnabled === true);
      if (!featureAllowed && payload?.allowWhenDisabled !== true) {
        return { ok: true, abstained: true, suggestion: '', reason: 'feature_disabled', requestCount: 0 };
      }
      const { predictNextPromptAsync, extractTurnsFromRawSteps } = require('./meter-next-prompt');
      const reqCascadeId = typeof payload?.cascadeId === 'string' ? payload.cascadeId.trim() : '';
      const validCascadeId = (reqCascadeId && reqCascadeId.toLowerCase() !== 'default' && !reqCascadeId.startsWith('new:')) ? reqCascadeId : '';
      let turns = Array.isArray(payload?.turns) ? payload.turns : [];
      let turnsSource = turns.length > 0 ? 'renderer_turns' : 'none';
      const hasValidPair = turns.some(t => t && (t.role === 'user' || t.sourceType === 'user') && (t.text || t.content))
        && turns.some(t => t && (t.role === 'assistant' || t.sourceType === 'assistant') && (t.text || t.content));
      if (!hasValidPair && validCascadeId) {
        try {
          const tl = await collectSessionTimelineAsync(validCascadeId, { force: true });
          const tlId = String(tl?.cascadeId || tl?.conversationId || tl?.sessionId || '').trim();
          const idMatches = Boolean(tlId && tlId.toLowerCase() === validCascadeId.toLowerCase());
          if (idMatches) {
            const recentTurns = Array.isArray(tl?.recentConversationTurns) && tl.recentConversationTurns.length > 0
              ? tl.recentConversationTurns
              : extractTurnsFromRawSteps(tl?.rawSteps || [], 8);
            if (recentTurns.length > 0) {
              turns = recentTurns;
              turnsSource = Array.isArray(tl?.recentConversationTurns) && tl.recentConversationTurns.length > 0
                ? 'timeline_recent_turns'
                : 'timeline_raw_steps';
            }
          }
        } catch { }
      }
      const safeInput = {
        mode: payload?.mode === 'inline' ? 'inline' : undefined,
        draftPrefix: typeof payload?.draftPrefix === 'string' ? payload.draftPrefix : undefined,
        contextSummary: typeof payload?.contextSummary === 'string' ? payload.contextSummary : undefined,
        cascadeId: validCascadeId || undefined,
        turnId: typeof payload?.turnId === 'string' ? payload.turnId : undefined,
        language: typeof payload?.language === 'string' ? payload.language : undefined,
        turns,
        preferences: Array.isArray(payload?.preferences) ? payload.preferences : [],
        verificationEvidence: typeof payload?.verificationEvidence === 'string' ? payload.verificationEvidence : undefined,
        taskMarkdown: typeof payload?.taskMarkdown === 'string' ? payload.taskMarkdown : undefined
      };
      const tfx = settings.typingPredictionFx || {};
      const out = await predictNextPromptAsync(safeInput, {
        mode: payload?.mode === 'inline' ? 'inline' : undefined,
        origin: url.origin,
        model: typeof payload?.model === 'string' && payload.model.trim() ? payload.model.trim() : undefined,
        allowGetModelResponseFallback: payload?.allowGetModelResponseFallback !== false,
        predictBackend: payload?.predictBackend || tfx.predictBackend || 'host_account',
        predictExternalModel: payload?.predictExternalModel ?? tfx.predictExternalModel ?? 'auto',
        predictCustomBaseUrl: payload?.predictCustomBaseUrl ?? tfx.predictCustomBaseUrl ?? '',
        predictMaxTokens: payload?.predictMaxTokens ?? tfx.predictMaxTokens,
        predictInlineMaxTokens: payload?.predictInlineMaxTokens ?? tfx.predictInlineMaxTokens,
        predictReasoningEffort: payload?.predictReasoningEffort ?? tfx.predictReasoningEffort,
        predictCustomModel: payload?.predictCustomModel ?? tfx.predictCustomModel ?? '',
        predictCustomApiKey: (typeof payload?.predictCustomApiKey === 'string' && payload.predictCustomApiKey)
          ? payload.predictCustomApiKey
          : (tfx.predictCustomApiKey || ''),
        predictStrictIsolation: typeof payload?.predictStrictIsolation === 'boolean'
          ? payload.predictStrictIsolation
          : (tfx.predictStrictIsolation !== false)
      });
      return { ...out, ...(validCascadeId ? { cascadeId: validCascadeId } : {}), turnsSource };
    } catch (e) {
      return { ok: false, abstained: true, suggestion: '', error: e.message };
    }
  });

  ipcMain.handle('context-meter:export-session-meta', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { getSessionExportMetaAsync } = require('./meter-session-export');
      return await getSessionExportMetaAsync(payload?.conversationId || payload?.sessionId || '');
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:export-session', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { exportSessionTranscriptAsync } = require('./meter-session-export');
      const { dialog, BrowserWindow } = require('electron');
      const targetWin = resolveTargetWindow(event.sender);
      const useDialog = payload?.useSaveDialog !== false && dialog && typeof dialog.showSaveDialog === 'function';
      const pdfTimeoutMs = Number.isFinite(Number(payload?.pdfTimeoutMs)) && Number(payload.pdfTimeoutMs) > 0
        ? Math.floor(Number(payload.pdfTimeoutMs))
        : DEFAULT_PDF_RENDER_TIMEOUT_MS;
      const pdfLoadTimeoutMs = Number.isFinite(Number(payload?.pdfLoadTimeoutMs)) && Number(payload.pdfLoadTimeoutMs) > 0
        ? Math.floor(Number(payload.pdfLoadTimeoutMs))
        : undefined;
      const pdfPrintTimeoutMs = Number.isFinite(Number(payload?.pdfPrintTimeoutMs)) && Number(payload.pdfPrintTimeoutMs) > 0
        ? Math.floor(Number(payload.pdfPrintTimeoutMs))
        : undefined;
      const renderPdfBuffer = (typeof BrowserWindow === 'function')
        ? async ({ html }) => renderPdfBufferWithTimeout({
          html,
          BrowserWindowCtor: BrowserWindow,
          timeoutMs: pdfTimeoutMs,
          ...(pdfLoadTimeoutMs !== undefined ? { loadTimeoutMs: pdfLoadTimeoutMs } : {}),
          ...(pdfPrintTimeoutMs !== undefined ? { printTimeoutMs: pdfPrintTimeoutMs } : {})
        })
        : undefined;
      return await exportSessionTranscriptAsync(payload || {}, {
        showSaveDialog: useDialog ? async ({ defaultPath, format }) => {
          const filters = format === 'pdf'
            ? [{ name: 'PDF Document', extensions: ['pdf'] }]
            : (format === 'html'
              ? [{ name: 'HTML Document', extensions: ['html'] }]
              : [{ name: 'Markdown Document', extensions: ['md'] }]);
          return await dialog.showSaveDialog(targetWin || undefined, {
            title: '导出会话记录',
            defaultPath,
            filters
          });
        } : undefined,
        renderPdfBuffer
      });
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:export-ledger', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { exportLedgerToDiskAsync, pickLedgerExportRequest } = require('./meter-ledger-export');
      const { dialog } = require('electron');
      const targetWin = resolveTargetWindow(event.sender);
      if (!dialog || typeof dialog.showSaveDialog !== 'function') {
        return { ok: false, error: 'save_dialog_unavailable' };
      }
      const safePayload = pickLedgerExportRequest(payload, { allowUsageHistory: true });
      return await exportLedgerToDiskAsync(safePayload, {
        showSaveDialog: async ({ defaultPath, format }) => {
          const filters = format === 'json'
            ? [{ name: 'JSON', extensions: ['json'] }]
            : [{ name: 'CSV', extensions: ['csv'] }];
          return await dialog.showSaveDialog(targetWin || undefined, {
            defaultPath,
            filters
          });
        }
      });
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  let draftPickerBusy = false;
  ipcMain.handle('context-meter:composer-drafts', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const collector = require('./meter-collector');
      if (['attach', 'readAttachment', 'forgetAttachments', 'beginAttachment', 'appendAttachment',
        'finishAttachment', 'cancelAttachment'].includes(payload?.action)) {
        return collector.handleComposerDraftFile(payload);
      }
      if (payload?.action === 'openFolder') {
        const { shell } = require('electron');
        const meta = collector.getComposerDraftLocationMeta();
        if (!meta?.currentDir || !shell?.openPath) return { ok: false, error: 'picker_unavailable' };
        if (meta.missingDir || !fs.existsSync(meta.currentDir)) return { ok: false, error: 'path_not_found' };
        const errText = await shell.openPath(meta.currentDir);
        return errText ? { ok: false, error: 'path_not_found' } : { ok: true };
      }
      if (payload?.action === 'resetFolder') {
        if (draftPickerBusy) return { ok: false, error: 'busy' };
        draftPickerBusy = true;
        try {
          const moved = collector.resetComposerDraftsFolder();
          const meta = collector.getComposerDraftLocationMeta();
          return {
            ...moved,
            folder: meta.folderLabel,
            isCustom: meta.isCustom,
            draftCount: meta.draftCount,
            unavailable: meta.unavailable,
            missingDir: meta.missingDir
          };
        } finally {
          draftPickerBusy = false;
        }
      }
      if (payload?.action !== 'chooseFolder') return collector.dispatchComposerDrafts(payload, undefined, true);

      if (draftPickerBusy) return { ok: false, error: 'busy' };
      const { dialog } = require('electron');
      const owner = resolveTargetWindow(event.sender);
      if (!owner || !dialog?.showOpenDialog) return { ok: false, error: 'picker_unavailable' };
      const preMeta = collector.getComposerDraftLocationMeta();
      const existingDraftCount = Number.isFinite(Number(preMeta?.draftCount)) ? Number(preMeta.draftCount) : 0;
      const title = existingDraftCount > 0
        ? (payload.lang === 'zh-TW' ? `選擇資料夾並遷移 ${existingDraftCount} 筆未送出草稿`
          : payload.lang === 'zh-CN' ? `选择文件夹并迁移 ${existingDraftCount} 条未发送草稿`
            : `Choose a folder and move ${existingDraftCount} unsent drafts`)
        : (payload.lang === 'zh-TW' ? '選擇草稿儲存目錄'
          : payload.lang === 'zh-CN' ? '选择草稿保存目录' : 'Choose draft save folder');
      const buttonLabel = existingDraftCount > 0
        ? (payload.lang === 'zh-TW' ? '更改並遷移目錄' : payload.lang === 'zh-CN' ? '更改并迁移目录' : 'Change & move folder')
        : (payload.lang === 'zh-TW' ? '設為儲存目錄' : payload.lang === 'zh-CN' ? '设为保存目录' : 'Set save folder');
      draftPickerBusy = true;
      try {
        const selected = await dialog.showOpenDialog(owner, {
          title, buttonLabel, defaultPath: collector.getComposerDraftPickerPath(),
          properties: ['openDirectory', 'createDirectory']
        });
        if (selected?.canceled || selected?.filePaths?.length !== 1) return { ok: true, cancelled: true };
        if (owner.isDestroyed?.() || !isLocalMainFrameSender(event)) return { ok: false, error: 'picker_unavailable' };
        const moved = collector.moveComposerDrafts(selected.filePaths[0]);
        const meta = collector.getComposerDraftLocationMeta();
        return {
          ...moved,
          folder: meta.folderLabel,
          isCustom: meta.isCustom,
          draftCount: meta.draftCount,
          unavailable: meta.unavailable,
          missingDir: meta.missingDir
        };
      } finally {
        draftPickerBusy = false;
      }
    } catch {
      return { ok: false, error: 'draft_operation_failed' };
    }
  });

  ipcMain.handle('context-meter:list-sibling-media', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-media-preview').handleMediaRequest('/list-sibling-media', payload, url.origin);
  });

  ipcMain.handle('context-meter:read-local-media', async (event, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return require('./meter-media-preview').handleMediaRequest('/read-local-media', payload, url.origin);
  });

  ipcMain.handle('context-meter:reveal-local-file', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { revealLocalFileInManager } = require('./meter-file-reveal');
      const { shell } = require('electron');
      const rawUri = typeof payload === 'string' ? payload : (payload?.uri || payload?.path || '');
      const trimmedUri = String(rawUri || '').trim();
      const literalPath = !/^file:/i.test(trimmedUri)
        && !/^https?:\/\//i.test(trimmedUri)
        && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
      const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
      const effectiveShell = isMainExternalOpenBlockedInTestMode() ? null : shell;
      return runPublicFileAction(() => revealLocalFileInManager(effectiveUri, { electronShell: effectiveShell, literalPath }), 'reveal_failed');
    } catch {
      return { ok: false, status: 'reveal_failed', errorCode: 'reveal_failed' };
    }
  });

  ipcMain.handle('context-meter:open-local-file', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { openLocalFileSafe } = require('./meter-file-reveal');
      const { shell } = require('electron');
      const rawUri = typeof payload === 'string' ? payload : (payload?.uri || payload?.path || payload?.url || '');
      const mode = (payload && typeof payload === 'object' && typeof payload.mode === 'string') ? payload.mode : 'default';
      const trimmedUri = String(rawUri || '').trim();
      const literalPath = !/^file:/i.test(trimmedUri)
        && !/^https?:\/\//i.test(trimmedUri)
        && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
      const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
      const effectiveShell = isMainExternalOpenBlockedInTestMode() ? null : shell;
      return runPublicFileAction(() => openLocalFileSafe(effectiveUri, { mode, electronShell: effectiveShell, literalPath }));
    } catch {
      return { ok: false, status: 'open_failed', errorCode: 'open_failed' };
    }
  });

  ipcMain.handle('context-meter:probe-local-html', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { probeLocalHtmlRisk } = require('./meter-file-reveal');
      const rawUri = typeof payload === 'string' ? payload : (payload?.uri || payload?.path || '');
      return runPublicFileAction(() => probeLocalHtmlRisk(rawUri, {}), 'probe_failed');
    } catch {
      return { ok: false, isHtml: false, risky: false, errorCode: 'probe_failed' };
    }
  });

  ipcMain.handle('context-meter:workspace-fs', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { shell } = require('electron');
      const { handleWorkspaceFsAction } = require('./meter-workspace-fs');
      return await handleWorkspaceFsAction(payload, { electronShell: shell });
    } catch {
      return { ok: false, errorCode: 'fs_error' };
    }
  });

  ipcMain.handle('context-meter:read-workspace-file', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { readWorkspaceFile } = require('./meter-workspace-fs');
      return readWorkspaceFile(payload, {});
    } catch {
      return { ok: false, errorCode: 'read_failed' };
    }
  });

  ipcMain.handle('context-meter:write-workspace-file', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { writeWorkspaceFile } = require('./meter-workspace-fs');
      return writeWorkspaceFile(payload, {});
    } catch {
      return { ok: false, errorCode: 'write_failed' };
    }
  });

  ipcMain.handle('context-meter:session-batch-action', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const batchMod = require('./meter-session-batch');
      const dispatchFn = batchMod.dispatchSessionBatchAction || batchMod.handleSessionBatchAction;
      return typeof dispatchFn === 'function'
        ? await dispatchFn(payload && typeof payload === 'object' ? payload : {})
        : { ok: false, error: 'session_batch_dispatcher_unavailable' };
    } catch (err) {
      return { ok: false, error: err?.message || 'session_batch_failed' };
    }
  });

  ipcMain.handle('context-meter:session-storage-stats', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    let storageMod = null;
    try {
      storageMod = require('./meter-session-storage-stats');
      const rawReq = payload && typeof payload === 'object' ? payload : {};
      const reqBody = typeof storageMod.sanitizeStorageRequestPayload === 'function'
        ? storageMod.sanitizeStorageRequestPayload(rawReq, { allowTestOverrides: process.env.AG_METER_TEST_MODE === '1' })
        : { ...rawReq };
      let out;
      if (typeof storageMod.querySessionStorageStats === 'function') {
        out = await storageMod.querySessionStorageStats(reqBody);
      } else if (reqBody.conversationId && reqBody.singleOnly === true && typeof storageMod.scanSessionStorage === 'function') {
        out = await storageMod.scanSessionStorage(reqBody.conversationId, reqBody);
      } else if (typeof storageMod.scanAllSessionsStorage === 'function') {
        out = await storageMod.scanAllSessionsStorage(reqBody);
      } else {
        out = { ok: false, error: 'session_storage_stats_unavailable' };
      }
      return typeof storageMod.sanitizeStorageResponseForClient === 'function'
        ? storageMod.sanitizeStorageResponseForClient(out, { fallbackError: 'session_storage_stats_failed' })
        : out;
    } catch (err) {
      if (storageMod && typeof storageMod.buildSanitizedStorageErrorResponse === 'function') {
        return storageMod.buildSanitizedStorageErrorResponse(err, 'session_storage_stats_failed');
      }
      return { ok: false, error: 'session_storage_stats_failed' };
    }
  });

  ipcMain.handle('context-meter:session-storage-reclaim', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    let storageMod = null;
    try {
      storageMod = require('./meter-session-storage-stats');
      const rawReq = payload && typeof payload === 'object' ? payload : {};
      const reqBody = typeof storageMod.sanitizeStorageRequestPayload === 'function'
        ? storageMod.sanitizeStorageRequestPayload(rawReq, { allowTestOverrides: process.env.AG_METER_TEST_MODE === '1', clampVaultBackupMax: true })
        : { ...rawReq };
      let out;
      if (typeof storageMod.dispatchStorageCleanupAction === 'function') {
        out = await storageMod.dispatchStorageCleanupAction(reqBody);
        if (out && out.ok !== false && (out.draftsChanged === true || out.bookmarksChanged === true)) {
          notifyConfigChangedQuietly(options);
          if (out.bookmarksChanged === true) {
            try { notifyConfigChangedForAutoSync(); } catch { }
          }
        }
      } else if (reqBody.action === 'restore' && typeof storageMod.restoreReclaimedStorage === 'function') {
        out = await storageMod.restoreReclaimedStorage(reqBody.txId, reqBody);
        if (out && out.ok !== false && (out.draftsChanged === true || out.bookmarksChanged === true)) {
          notifyConfigChangedQuietly(options);
          if (out.bookmarksChanged === true) {
            try { notifyConfigChangedForAutoSync(); } catch { }
          }
        }
      } else if (reqBody.action === 'listTransactions' && typeof storageMod.listReclaimTransactions === 'function') {
        const txs = await storageMod.listReclaimTransactions(reqBody);
        out = { ok: true, transactions: txs };
      } else if (typeof storageMod.reclaimSessionTempStorage === 'function') {
        out = await storageMod.reclaimSessionTempStorage(reqBody);
      } else {
        out = { ok: false, error: 'session_storage_reclaim_unavailable' };
      }
      return typeof storageMod.sanitizeStorageResponseForClient === 'function'
        ? storageMod.sanitizeStorageResponseForClient(out, { fallbackError: 'session_storage_reclaim_failed' })
        : out;
    } catch (err) {
      if (storageMod && typeof storageMod.buildSanitizedStorageErrorResponse === 'function') {
        return storageMod.buildSanitizedStorageErrorResponse(err, 'session_storage_reclaim_failed');
      }
      return { ok: false, error: 'session_storage_reclaim_failed' };
    }
  });

  ipcMain.handle('context-meter:session-search-query', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const searchMod = require('./meter-session-search-index');
      const searchFn = searchMod.searchSessions || searchMod.dispatchSessionSearch;
      return typeof searchFn === 'function'
        ? await searchFn(payload && typeof payload === 'object' ? payload : {})
        : { ok: false, error: 'session_search_unavailable' };
    } catch (err) {
      return { ok: false, error: err?.message || 'session_search_failed' };
    }
  });

  ipcMain.handle('context-meter:session-tags-action', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const searchMod = require('./meter-session-search-index');
      const tagFn = searchMod.dispatchSessionTagsAction || searchMod.handleSessionTagsAction;
      return typeof tagFn === 'function'
        ? await tagFn(payload && typeof payload === 'object' ? payload : {})
        : { ok: false, error: 'session_tags_unavailable' };
    } catch (err) {
      return { ok: false, error: err?.message || 'session_tags_failed' };
    }
  });

  ipcMain.handle('context-meter:session-bookmarks-action', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    let bmMod = null;
    try {
      bmMod = require('./meter-session-bookmarks');
      const bmFn = bmMod.dispatchSessionBookmarksAction || bmMod.handleSessionBookmarksAction;
      const rawReq = payload && typeof payload === 'object' ? payload : {};
      const reqBody = { ...rawReq };
      delete reqBody.stateDir;
      delete reqBody.storageDir;
      delete reqBody.dataDir;
      delete reqBody.filePath;
      delete reqBody.fs;
      delete reqBody.fsp;
      delete reqBody.customFs;
      delete reqBody.env;
      delete reqBody.homeDir;
      delete reqBody.platform;
      delete reqBody.cliProfilesDir;
      const bmOpts = {};
      if (process.env.AG_METER_TEST_MODE === '1' && typeof rawReq.stateDir === 'string' && rawReq.stateDir.trim()) {
        bmOpts.stateDir = rawReq.stateDir.trim();
      }
      const out = typeof bmFn === 'function'
        ? await bmFn(reqBody, bmOpts)
        : { ok: false, error: 'session_bookmarks_unavailable' };
      if (out && out.ok !== false && out.written === true) {
        try { require('./meter-config-sync').notifyConfigChangedForAutoSync(); } catch { }
      }
      return typeof bmMod.sanitizeBookmarksResponseForClient === 'function'
        ? bmMod.sanitizeBookmarksResponseForClient(out, { fallbackError: 'session_bookmarks_failed' })
        : out;
    } catch (err) {
      if (bmMod && typeof bmMod.sanitizeBookmarksResponseForClient === 'function') {
        return bmMod.sanitizeBookmarksResponseForClient(
          { ok: false, error: err?.message || 'session_bookmarks_failed' },
          { fallbackError: 'session_bookmarks_failed' }
        );
      }
      return { ok: false, error: 'session_bookmarks_failed' };
    }
  });

  ipcMain.handle('context-meter:sidebar-decorations-action', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    let decorMod = null;
    try {
      decorMod = require('./meter-sidebar-decorations');
      const decorFn = decorMod.dispatchSidebarDecorationsAction || decorMod.handleSidebarDecorationsAction;
      const rawReq = payload && typeof payload === 'object' ? payload : {};
      const reqBody = typeof decorMod.stripUntrustedDecorationRequestFields === 'function'
        ? decorMod.stripUntrustedDecorationRequestFields(rawReq)
        : {};
      const decorOpts = {
        ...(typeof decorMod.resolveRuntimeDecorationOptions === 'function'
          ? decorMod.resolveRuntimeDecorationOptions(rawReq)
          : {}),
        clientRequest: true
      };
      const out = typeof decorFn === 'function'
        ? await decorFn(reqBody, decorOpts)
        : { ok: false, error: 'sidebar_decorations_unavailable' };
      return typeof decorMod.sanitizeDecorationsResponseForClient === 'function'
        ? decorMod.sanitizeDecorationsResponseForClient(out, { fallbackError: 'sidebar_decorations_failed' })
        : out;
    } catch (err) {
      if (decorMod && typeof decorMod.sanitizeDecorationsResponseForClient === 'function') {
        return decorMod.sanitizeDecorationsResponseForClient(
          { ok: false, error: err?.message || 'sidebar_decorations_failed' },
          { fallbackError: 'sidebar_decorations_failed' }
        );
      }
      return { ok: false, error: 'sidebar_decorations_failed' };
    }
  });

  ipcMain.handle('context-meter:code-snippet-open-editor', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { openCodeSnippetSafe } = require('./meter-file-reveal');
      const { shell } = require('electron');
      const blocked = isMainExternalOpenBlockedInTestMode();
      const snippetExt = (typeof payload?.ext === 'string' && payload.ext.trim())
        ? payload.ext
        : ((typeof payload?.language === 'string' && payload.language.trim()) ? payload.language : 'txt');
      const out = await openCodeSnippetSafe(
        {
          content: typeof payload?.content === 'string' ? payload.content : (typeof payload?.code === 'string' ? payload.code : ''),
          ext: snippetExt
        },
        {
          blockedInTestMode: blocked,
          electronShell: blocked ? null : shell
        }
      );
      return {
        ok: Boolean(out?.ok),
        ...(out?.opened ? { opened: true } : {}),
        ...(typeof out?.openedAsText === 'boolean' ? { openedAsText: out.openedAsText } : {}),
        ...(out?.blockedInTestMode ? { blockedInTestMode: true } : {}),
        ...(out?.status ? { status: out.status } : {}),
        ...(out?.filePath ? { filePath: out.filePath } : {}),
        ...(out?.extension ? { extension: out.extension } : {}),
        ...(typeof out?.downgradedExtension === 'boolean' ? { downgradedExtension: out.downgradedExtension } : {}),
        ...(out?.error ? { error: out.error } : {})
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'open_editor_failed' };
    }
  });


  ipcMain.handle('context-meter:read-context-item', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    const { readContextInventoryItemById } = require('./meter-collector');
    const itemId = typeof payload === 'string' ? payload : (payload?.itemId || '');
    return readContextInventoryItemById(itemId);
  });

  ipcMain.handle('context-meter:reveal-context-item', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { revealContextInventoryItemById } = require('./meter-collector');
      const { shell } = require('electron');
      const itemId = typeof payload === 'string' ? payload : (payload?.itemId || '');
      const effectiveShell = isMainExternalOpenBlockedInTestMode() ? null : shell;
      return runPublicFileAction(() => revealContextInventoryItemById(itemId, { electronShell: effectiveShell }), 'reveal_failed');
    } catch {
      return { ok: false, errorCode: 'reveal_failed' };
    }
  });

  ipcMain.handle('context-meter:open-context-item', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const { openContextInventoryItemById } = require('./meter-collector');
      const { shell } = require('electron');
      const itemId = typeof payload === 'string' ? payload : (payload?.itemId || '');
      const mode = (payload && typeof payload === 'object' && typeof payload.mode === 'string') ? payload.mode : 'default';
      const effectiveShell = isMainExternalOpenBlockedInTestMode() ? null : shell;
      return runPublicFileAction(() => openContextInventoryItemById(itemId, { mode, electronShell: effectiveShell }));
    } catch {
      return { ok: false, errorCode: 'open_failed', status: 'open_failed', openedAsText: false };
    }
  });

  ipcMain.handle('context-meter:read-session-file', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    const { readSessionTouchedFile } = require('./meter-collector');
    return readSessionTouchedFile(payload && typeof payload === 'object' ? payload : {});
  });

  ipcMain.handle('context-meter:cloudcode-context-status', async (event) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return buildMainCloudCodeContextStatusPayload();
  });

  ipcMain.handle('context-meter:cloudcode-context-save', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const {
        DEFAULT_CONTEXT_OVERRIDE_SPEC,
        normalizeContextOverrides
      } = require('./cloudcode-proxy');
      const proxyObj = getMainCloudCodeProxy();
      const request = (payload && typeof payload === 'object') ? payload : {};
      const saved = getPluginSettings();
      const hasExplicitEnabled = Object.prototype.hasOwnProperty.call(request, 'enabled');
      const hasExplicitOverrides = Object.prototype.hasOwnProperty.call(request, 'overrides');
      const hasExplicitAutoRebind = Object.prototype.hasOwnProperty.call(request, 'autoRebind');
      const nextAutoRebind = hasExplicitAutoRebind
        ? request.autoRebind === true
        : Boolean(saved?.cloudCodeContextAutoRebind);
      if (!hasExplicitEnabled && !hasExplicitOverrides && hasExplicitAutoRebind) {
        proxyObj.setAutoRebind?.(nextAutoRebind);
        if (typeof savePluginSettingsAsync === 'function') {
          await savePluginSettingsAsync({ cloudCodeContextAutoRebind: nextAutoRebind });
        } else {
          savePluginSettings({ cloudCodeContextAutoRebind: nextAutoRebind });
        }
        return {
          ok: true,
          ...proxyObj.getStatus(),
          savedEnabled: Boolean(saved?.cloudCodeContextProxyEnabled),
          savedAutoRebind: nextAutoRebind,
          savedOverrides: (saved?.cloudCodeContextOverrides && typeof saved.cloudCodeContextOverrides === 'object')
            ? saved.cloudCodeContextOverrides
            : {}
        };
      }
      const nextEnabled = request.enabled === true;
      const rawOverrides = hasExplicitOverrides
        ? request.overrides
        : (saved?.cloudCodeContextOverrides || {});
      let nextOverrides = normalizeContextOverrides(rawOverrides);
      if (nextEnabled && !hasExplicitOverrides && Object.keys(nextOverrides).length === 0) {
        nextOverrides = { '*': DEFAULT_CONTEXT_OVERRIDE_SPEC };
      }
      const out = await proxyObj.applyConfig({
        enabled: nextEnabled,
        overrides: nextOverrides,
        autoRebind: nextAutoRebind,
        syncLs: request.syncLs !== false
      });
      const effectiveSavedEnabled = nextEnabled ? Boolean(out && out.ok) : false;
      const cloudCodeSavePayload = {
        cloudCodeContextProxyEnabled: effectiveSavedEnabled,
        cloudCodeContextAutoRebind: nextAutoRebind,
        cloudCodeContextOverrides: nextOverrides
      };
      if (typeof savePluginSettingsAsync === 'function') {
        await savePluginSettingsAsync(cloudCodeSavePayload);
      } else {
        savePluginSettings(cloudCodeSavePayload);
      }
      return {
        ...out,
        savedEnabled: effectiveSavedEnabled,
        savedAutoRebind: nextAutoRebind,
        savedOverrides: nextOverrides
      };
    } catch (e) {
      return { ok: false, error: e?.message || 'cloudcode_context_save_failed' };
    }
  });

  ipcMain.handle('context-meter:custom-models', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    const req = payload && typeof payload === 'object' ? payload : {};
    const out = await handleCustomModelsAction(req);
    if (out && out.ok && (req.save || req.saveQuickEffort)) {
      notifyConfigChangedQuietly(options);
    }
    return out;
  });

  ipcMain.handle('context-meter:config-backup-sync', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    return handleConfigBackupSyncRoute(payload, undefined, options);
  });

  ipcMain.handle('context-meter:swarm-session-status', async (event, payload = {}) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      return await handleSwarmSessionStatus(payload, { senderUrl: url });
    } catch (e) {
      return { ok: false, hasSwarm: false, sidecarFound: false, error: e?.message || 'swarm_status_failed' };
    }
  });

  if (typeof ipcMain.on === 'function') {
    ipcMain.on('context-meter:custom-model-labels-sync', (event) => {
      if (!isLocalMainFrameSender(event)) {
        event.returnValue = [];
        return;
      }
      try {
        event.returnValue = readCustomModelsBridgeThrottled().brandMeta;
      } catch {
        event.returnValue = [];
      }
    });
    ipcMain.on('context-meter:custom-role-ids-sync', (event) => {
      if (!isLocalMainFrameSender(event)) {
        event.returnValue = null;
        return;
      }
      try {
        event.returnValue = readCustomModelsBridgeThrottled().roleIds;
      } catch {
        event.returnValue = null;
      }
    });
  }

  const windowDragCtrl = createWindowDragController();
  registryEntry.windowDragCtrl = windowDragCtrl;
  ipcMain.handle('context-meter:window-drag-action', async (event, payload = {}) => {
    try {
      return windowDragCtrl.handleAction(event, payload && typeof payload === 'object' ? payload : {});
    } catch {
      return { ok: false, reason: 'internal_error' };
    }
  });
  if (typeof ipcMain.on === 'function') {
    ipcMain.on('context-meter:window-drag-move', (event, payload = {}) => {
      try {
        windowDragCtrl.handleMove(event, payload && typeof payload === 'object' ? payload : {});
      } catch { }
    });
  }
}

function getWindowWebContents(win) {
  if (!win || win.isDestroyed?.()) return null;

  try {
    const utils = require('./utils');
    if (typeof utils.getHubWebContents === 'function') {
      const wc = utils.getHubWebContents(win);
      if (wc && !wc.isDestroyed?.()) return wc;
    }
  } catch { }

  if (win.webContents && !win.webContents.isDestroyed?.()) return win.webContents;

  try {
    const children = win.contentView?.children;
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child?.webContents && !child.webContents.isDestroyed?.()) {
          const url = child.webContents.getURL?.() || '';
          if (/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i.test(url)) return child.webContents;
        }
      }
      for (const child of children) {
        if (child?.webContents && !child.webContents.isDestroyed?.()) {
          const url = child.webContents.getURL?.() || '';
          if (!url.startsWith('data:')) return child.webContents;
        }
      }
    }
  } catch { }
  return null;
}

function getActiveHubWindowOrigins() {
  const origins = [];
  const pushUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return;
    try {
      const m = rawUrl.trim().match(/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+/i);
      if (!m) return;
      const o = new URL(rawUrl.trim()).origin;
      if (o && !origins.includes(o)) origins.push(o);
    } catch { }
  };
  try {
    const utils = require('./utils');
    const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
    for (const win of wins) {
      const wc = getWindowWebContents(win);
      if (wc && !wc.isDestroyed?.()) pushUrl(wc.getURL?.());
    }
  } catch { }
  try {
    const { BrowserWindow, BaseWindow } = require('electron');
    const seenWins = new Set();
    const allWins = [
      ...(typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []),
      ...(typeof BaseWindow?.getAllWindows === 'function' ? BaseWindow.getAllWindows() : [])
    ];
    for (const win of allWins) {
      if (!win || seenWins.has(win)) continue;
      seenWins.add(win);
      const wc = getWindowWebContents(win);
      if (wc && !wc.isDestroyed?.()) pushUrl(wc.getURL?.());
    }
  } catch { }
  return origins;
}

function countOpenHostWindows() {
  const seenWins = new Set();
  const seenWcIds = new Set();
  let count = 0;
  const collectWin = (win) => {
    if (!win || seenWins.has(win) || win.isDestroyed?.()) return;
    seenWins.add(win);
    try {
      if (typeof win.isVisible === 'function' && !win.isVisible() && !win.isMinimized?.()) return;
      const wc = getWindowWebContents(win);
      if (wc && !wc.isDestroyed?.()) {
        const url = String(wc.getURL?.() || '').trim();
        if (url && !/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+/i.test(url)) return;
        const wcId = wc.id;
        if (wcId != null) {
          if (seenWcIds.has(wcId)) return;
          seenWcIds.add(wcId);
        }
      }
    } catch { }
    count += 1;
  };
  try {
    const utils = require('./utils');
    const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
    for (const w of wins) collectWin(w);
  } catch { }
  try {
    const { BrowserWindow, BaseWindow } = require('electron');
    const allWins = [
      ...(typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []),
      ...(typeof BaseWindow?.getAllWindows === 'function' ? BaseWindow.getAllWindows() : [])
    ];
    for (const w of allWins) collectWin(w);
  } catch { }
  if (count > 0) return count;
  return getActiveHubWindowOrigins().length;
}


const DWM_COLOR_NONE = 0xFFFFFFFE;
const DWM_COLOR_DEFAULT = 0xFFFFFFFF;
let lastDwmFrameSigByWin = new WeakMap();
const DWM_CIRCUIT_FILE_NAME = 'dwm-helper-circuit.json';
let dwmHelperCircuitLoaded = false;
let dwmHelperCircuitBroken = false;
let dwmHelperCircuitReason = null;
let dwmHelperCircuitLogged = false;
let dwmHelperProbeInFlight = false;
let dwmHelperVerifiedOnce = false;

function getDwmCircuitFilePath(options = {}) {
  const dir = options._stateDir || getStateDir();
  return path.join(dir, DWM_CIRCUIT_FILE_NAME);
}

function loadPersistedDwmHelperCircuit(options = {}) {
  if (options._skipPersistedCircuit === true) return dwmHelperCircuitBroken;
  if (dwmHelperCircuitLoaded && !options._stateDir) return dwmHelperCircuitBroken;
  if (!options._stateDir) dwmHelperCircuitLoaded = true;
  try {
    const fp = getDwmCircuitFilePath(options);
    if (!fs.existsSync(fp)) return dwmHelperCircuitBroken;
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (
      raw
      && raw.disabled === true
      && raw.reason !== 'netfx_unavailable'
      && String(raw.pluginVersion || '') === String(PROJECT_VERSION || '')
    ) {
      dwmHelperCircuitBroken = true;
      dwmHelperCircuitReason = String(raw.reason || 'helper_circuit_open');
    }
  } catch { }
  return dwmHelperCircuitBroken;
}

function tripDwmHelperCircuit(reason, details = {}, options = {}) {
  const safeReason = String(reason || 'helper_failed');
  dwmHelperCircuitBroken = true;
  dwmHelperCircuitReason = safeReason;
  dwmHelperCircuitLoaded = true;
  dwmHelperProbeInFlight = false;
  if (!dwmHelperCircuitLogged) {
    dwmHelperCircuitLogged = true;
    logDiagnostic('win11_dwm_frame:circuit_open', {
      reason: safeReason,
      pluginVersion: PROJECT_VERSION,
      ...details
    });
  }
  const shouldPersist = (
    options._skipPersistedCircuit !== true
    && safeReason !== 'netfx_unavailable'
    && (!details?.simulated || Boolean(options._stateDir))
  );
  if (shouldPersist) {
    try {
      const fp = getDwmCircuitFilePath(options);
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, JSON.stringify({
        disabled: true,
        pluginVersion: PROJECT_VERSION,
        reason: safeReason,
        error: details?.error ? String(details.error).slice(0, 300) : null,
        updatedAt: new Date().toISOString()
      }, null, 2), 'utf8');
    } catch { }
  }
}

function resetWin11DwmHelperStateForTest() {
  lastDwmFrameSigByWin = new WeakMap();
  dwmHelperCircuitLoaded = false;
  dwmHelperCircuitBroken = false;
  dwmHelperCircuitReason = null;
  dwmHelperCircuitLogged = false;
  dwmHelperProbeInFlight = false;
  dwmHelperVerifiedOnce = false;
  try {
    const { resetNetFrameworkCheckCacheForTest } = require('./meter-cli-launcher');
    if (typeof resetNetFrameworkCheckCacheForTest === 'function') {
      resetNetFrameworkCheckCacheForTest();
    }
  } catch { }
}

function isWindowUsingCustomControls(win, options = null) {
  if (options && options.customWindowControls === true) return true;
  if (!win) return false;
  try {
    const utils = require('./utils');
    if (typeof utils?.hasCustomWindowControls === 'function') {
      return Boolean(utils.hasCustomWindowControls(win));
    }
  } catch { }
  if (process.platform !== 'darwin') {
    try {
      const cwc = require('./customWindowControls');
      if (cwc && (typeof cwc.CUSTOM_WINDOW_CONTROLS_ARG === 'string' || typeof cwc.windowControlsHtml === 'function')) {
        return true;
      }
    } catch { }
  }
  return false;
}

function hexToWin32ColorRef(hexOrKeyword) {
  const raw = String(hexOrKeyword || '').trim().toLowerCase();
  if (raw === 'none') return DWM_COLOR_NONE;
  if (raw === 'default') return DWM_COLOR_DEFAULT;
  const m = raw.match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

function isDarkHexColor(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
}

function parseNativeWindowHandleId(win) {
  try {
    if (!win || typeof win.getNativeWindowHandle !== 'function') return '';
    const buf = win.getNativeWindowHandle();
    if (!Buffer.isBuffer(buf) || buf.length < 4) return '';
    if (buf.length >= 8 && typeof buf.readBigUInt64LE === 'function') {
      const val = buf.readBigUInt64LE(0);
      return val > 0n ? val.toString(10) : '';
    }
    const val32 = buf.readUInt32LE(0);
    return val32 > 0 ? String(val32) : '';
  } catch {
    return '';
  }
}

function syncNativeThemeSourceForHost(options = {}) {
  const themeObj = options._nativeTheme || nativeTheme;
  if (!themeObj || typeof themeObj !== 'object') return null;
  let mode = String(options.themeMode || '').trim().toLowerCase();
  if (mode !== 'dark' && mode !== 'light' && mode !== 'auto' && mode !== 'system') {
    try {
      const readCfg = options._readHostThemeConfig || require('./local-api').readHostThemeConfig;
      const cfg = typeof readCfg === 'function' ? readCfg() : null;
      if (cfg && typeof cfg.mode === 'string') {
        mode = cfg.mode.trim().toLowerCase();
      }
    } catch { }
  }
  const targetSource = mode === 'dark'
    ? 'dark'
    : (mode === 'light' ? 'light' : (mode === 'auto' || mode === 'system' ? 'system' : null));
  if (targetSource && themeObj.themeSource !== targetSource) {
    try { themeObj.themeSource = targetSource; } catch { }
  }
  return { mode: mode || 'auto', themeSource: themeObj.themeSource || null };
}

function resolvePreferredHostDarkState(options = {}) {
  if (typeof options.isDark === 'boolean') return options.isDark;
  const fromColor = isDarkHexColor(options.color);
  if (fromColor !== null) return fromColor;
  const explicitMode = String(options.themeMode || '').trim().toLowerCase();
  if (explicitMode === 'dark') return true;
  if (explicitMode === 'light') return false;
  try {
    const readCfg = options._readHostThemeConfig || require('./local-api').readHostThemeConfig;
    const cfg = typeof readCfg === 'function' ? readCfg() : null;
    if (cfg?.mode === 'dark') return true;
    if (cfg?.mode === 'light') return false;
  } catch { }
  const themeObj = options._nativeTheme || nativeTheme;
  if (themeObj && typeof themeObj.shouldUseDarkColors === 'boolean') {
    return themeObj.shouldUseDarkColors;
  }
  return true;
}

function syncWin11WindowFrameBorder(win, options = {}) {
  const platform = options._platform || process.platform;
  if (platform !== 'win32' || !win || win.isDestroyed?.()) {
    return { applied: false, skipped: true, reason: 'unsupported_or_destroyed' };
  }
  syncNativeThemeSourceForHost(options);
  const isDark = resolvePreferredHostDarkState(options);
  const rawColor = String(options.color || '').trim();
  const surfaceHex = /^#[0-9a-f]{6}$/i.test(rawColor)
    ? rawColor.toLowerCase()
    : (isDark ? '#212121' : '#fafafa');

  try {
    if (typeof win.setBackgroundColor === 'function') {
      win.setBackgroundColor(surfaceHex);
    }
  } catch { }

  const hwndStr = options._hwndStr || parseNativeWindowHandleId(win);
  if (!hwndStr) {
    return { applied: false, skipped: true, reason: 'no_hwnd', isDark, surfaceHex };
  }

  const borderColorRef = isDark
    ? (hexToWin32ColorRef(surfaceHex) ?? hexToWin32ColorRef('#212121'))
    : DWM_COLOR_DEFAULT;
  const captionColorRef = isDark
    ? (hexToWin32ColorRef(surfaceHex) ?? hexToWin32ColorRef('#212121'))
    : DWM_COLOR_DEFAULT;

  loadPersistedDwmHelperCircuit(options);
  if (dwmHelperCircuitBroken) {
    return {
      applied: false,
      skipped: true,
      circuitBroken: true,
      reason: dwmHelperCircuitReason || 'helper_circuit_open',
      isDark,
      surfaceHex
    };
  }

  const sig = `${hwndStr}|${isDark ? 1 : 0}|${borderColorRef}|${captionColorRef}`;
  if (!options.force && lastDwmFrameSigByWin.get(win) === sig) {
    return { applied: false, skipped: true, reason: 'unchanged', sig, isDark, surfaceHex };
  }

  const execFn = options._execFile || execFile;
  const allowSimulated = (
    process.env.AG_METER_TEST_MODE === '1'
    || Boolean(options._stateDir)
    || options._allowSimulate === true
  );
  const simNetFxUnavailable = allowSimulated && String(process.env.AG_SIMULATE_NETFX_UNAVAILABLE || '').trim() === '1';
  const simHelperFail = allowSimulated && String(process.env.AG_SIMULATE_HELPER_FAIL || '').trim() === '1';
  if (
    process.env.AG_METER_TEST_MODE === '1'
    && !options._execFile
    && !options._checkNetFx
    && !options._queryRegistry
    && !options._execFileSync
    && !simNetFxUnavailable
    && !simHelperFail
  ) {
    lastDwmFrameSigByWin.set(win, sig);
    return { applied: true, simulated: true, sig, isDark, surfaceHex, borderColorRef, captionColorRef };
  }

  let netfxStatus = null;
  try {
    if (typeof options._checkNetFx === 'function') {
      netfxStatus = options._checkNetFx();
    } else {
      const { checkNetFramework45Available } = require('./meter-cli-launcher');
      netfxStatus = checkNetFramework45Available({
        _platform: options._platform,
        _queryRegistry: options._queryRegistry,
        _execFileSync: options._execFileSync,
        _env: options._env,
        _allowSimulate: allowSimulated
      });
    }
  } catch {
    netfxStatus = { available: false, release: null, reason: 'netfx_unavailable' };
  }
  if (!netfxStatus || !netfxStatus.available) {
    tripDwmHelperCircuit('netfx_unavailable', {
      hwnd: hwndStr,
      release: netfxStatus?.release ?? null,
      simulated: Boolean(netfxStatus?.simulated)
    }, options);
    return {
      applied: false,
      skipped: true,
      circuitBroken: true,
      reason: 'netfx_unavailable',
      isDark,
      surfaceHex
    };
  }

  if (!dwmHelperVerifiedOnce && dwmHelperProbeInFlight) {
    return {
      applied: false,
      skipped: true,
      reason: 'probe_in_flight',
      isDark,
      surfaceHex
    };
  }

  let helperPath = options._helperPath || '';
  if (!helperPath) {
    try {
      const { resolveHelperExecutable } = require('./meter-cli-launcher');
      const probed = typeof resolveHelperExecutable === 'function' ? resolveHelperExecutable() : null;
      helperPath = probed?.ok && probed.helperPath ? probed.helperPath : '';
    } catch { }
  }
  if (!helperPath) {
    return { applied: false, skipped: true, reason: 'helper_not_found', isDark, surfaceHex };
  }

  const args = [
    '--set-dwm-frame',
    hwndStr,
    isDark ? '1' : '0',
    `0x${(borderColorRef >>> 0).toString(16).padStart(8, '0')}`,
    `0x${(captionColorRef >>> 0).toString(16).padStart(8, '0')}`
  ];
  lastDwmFrameSigByWin.set(win, sig);

  if (simHelperFail && !options._execFile) {
    tripDwmHelperCircuit('helper_failed', {
      hwnd: hwndStr,
      simulated: true,
      error: 'Simulated helper startup failure'
    }, options);
    return {
      applied: false,
      circuitBroken: true,
      reason: 'helper_failed',
      simulated: true,
      isDark,
      surfaceHex
    };
  }

  if (!dwmHelperVerifiedOnce) {
    dwmHelperProbeInFlight = true;
  }

  try {
    execFn(helperPath, args, { windowsHide: true, timeout: 3000 }, (err, stdout) => {
      dwmHelperProbeInFlight = false;
      if (!err) {
        dwmHelperVerifiedOnce = true;
        return;
      }
      const outText = String(stdout || '');
      const isTransientWindowGone = (
        Boolean(win.isDestroyed?.())
        || Number(err?.code) === 3
        || /window not found/i.test(outText)
      );
      if (isTransientWindowGone) {
        try { lastDwmFrameSigByWin.delete(win); } catch { }
        return;
      }
      tripDwmHelperCircuit('helper_failed', {
        hwnd: hwndStr,
        code: err?.code ?? null,
        killed: Boolean(err?.killed),
        error: err?.message || String(err)
      }, options);
    });
    return { applied: true, sig, hwnd: hwndStr, isDark, surfaceHex, borderColorRef, captionColorRef, args };
  } catch (err) {
    tripDwmHelperCircuit('helper_spawn_error', {
      hwnd: hwndStr,
      error: err?.message || String(err)
    }, options);
    return { applied: false, circuitBroken: true, reason: 'helper_spawn_error', error: err?.message || String(err) };
  }
}

function syncAllOpenWin11WindowFrames(options = {}) {
  if ((options._platform || process.platform) !== 'win32') return 0;
  const seen = new Set();
  const list = [];
  const pushWin = (w) => {
    if (!w || seen.has(w) || w.isDestroyed?.()) return;
    seen.add(w);
    list.push(w);
  };
  try {
    const utils = require('./utils');
    const wins = typeof utils?.getHubWindows === 'function' ? utils.getHubWindows() : [];
    for (const w of wins) pushWin(w);
  } catch { }
  try {
    const { BrowserWindow, BaseWindow } = require('electron');
    for (const w of (typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : [])) pushWin(w);
    for (const w of (typeof BaseWindow?.getAllWindows === 'function' ? BaseWindow.getAllWindows() : [])) pushWin(w);
  } catch { }
  for (const w of list) {
    syncWin11WindowFrameBorder(w, options);
  }
  return list.length;
}

function syncWindowOverlayHeight(win) {
  try {
    if (!win || process.platform === 'darwin' || win.isDestroyed?.() || isWindowUsingCustomControls(win) || typeof win.setTitleBarOverlay !== 'function') return;
    const wc = getWindowWebContents(win);
    const zf = typeof wc?.getZoomFactor === 'function' ? wc.getZoomFactor() : 1;
    const baseH = 30;
    const targetH = Math.max(26, Math.min(48, Math.round(baseH * (Number.isFinite(zf) && zf > 0 ? zf : 1))));
    if (lastOverlayHeightByWin.get(win) === targetH) return;
    win.setTitleBarOverlay({ height: targetH });
    lastOverlayHeightByWin.set(win, targetH);
  } catch { }
}

const INJECT_RETRY_DELAYS_MS = Object.freeze([300, 600, 1000, 1500, 2500]);
const INJECT_ERROR_RETRY_DELAYS_MS = Object.freeze([350, 1000, 2500]);
const IN_PAGE_NAV_ALIVE_COOLDOWN_MS = 60000;
const IN_PAGE_SKIP_PROBE_COOLDOWN_MS = IN_PAGE_NAV_ALIVE_COOLDOWN_MS;
const IN_PAGE_IDLE_PROBE_DEFER_MS = 1200;
const SOFT_EVENT_ALIVE_COOLDOWN_MS = IN_PAGE_NAV_ALIVE_COOLDOWN_MS;
const DID_START_LOADING_DIAG_THROTTLE_MS = 5000;
const COOLDOWN_ARMOR_TRIGGERS = new Set([
  'did-navigate-in-page',
  'win-focus',
  'win-show',
  'win-restore',
  'app-activate',
  'second-instance',
  'focus-hook'
]);

function safeDiagnosticUrl(wcOrUrl) {
  try {
    const raw = typeof wcOrUrl === 'string'
      ? wcOrUrl
      : (typeof wcOrUrl?.getURL === 'function' ? String(wcOrUrl.getURL() || '') : '');
    if (!raw) return '';
    try {
      const parsed = new URL(raw);
      return `${parsed.origin}${parsed.pathname}`.slice(0, 64);
    } catch {
      return raw.slice(0, 64);
    }
  } catch {
    return '';
  }
}

function clearDeferredInPageProbeTimer(wc) {
  if (!wc) return;
  const prev = deferredInPageProbeTimers.get(wc);
  if (prev) {
    clearTimeout(prev);
    deferredInPageProbeTimers.delete(wc);
  }
}

function resetWebContentsAliveState(wc) {
  if (!wc) return;
  clearDeferredInPageProbeTimer(wc);
  wc.__agDocumentAliveConfirmed = false;
  wc.__agLastAliveConfirmedAt = 0;
  wc.__agLastAliveOrigin = '';
}

function scheduleDeferredInPageIdleProbe(win, wc, expectedOrigin, delayMs = IN_PAGE_IDLE_PROBE_DEFER_MS, trigger = 'did-navigate-in-page') {
  if (!win || win.isDestroyed?.() || !wc || wc.isDestroyed?.()) return false;
  clearDeferredInPageProbeTimer(wc);
  const waitMs = Number.isFinite(Number(delayMs)) ? Math.max(50, Number(delayMs)) : IN_PAGE_IDLE_PROBE_DEFER_MS;
  const timer = setTimeout(() => {
    if (deferredInPageProbeTimers.get(wc) === timer) {
      deferredInPageProbeTimers.delete(wc);
    }
    if (!win || win.isDestroyed?.() || !wc || wc.isDestroyed?.()) return;
    const currentUrl = wc.getURL?.() || '';
    const currentOrigin = (() => { try { return new URL(currentUrl).origin; } catch { return ''; } })();
    if (!currentOrigin || (expectedOrigin && currentOrigin !== expectedOrigin)) return;
    void ensureMeterInjected(win, {
      force: false,
      softEvent: true,
      inPageNavigation: true,
      idleProbeExecution: true,
      trigger: String(trigger || 'did-navigate-in-page')
    });
  }, waitMs);
  timer.unref?.();
  deferredInPageProbeTimers.set(wc, timer);
  return true;
}

function scheduleInjectionRetry(win, options, delays) {
  const attempt = Number(options.attempt || 0);
  if (attempt >= delays.length || !win || win.isDestroyed?.()) return false;
  const prevTimer = injectionTimers.get(win);
  if (prevTimer) clearTimeout(prevTimer);
  const t = setTimeout(() => {
    injectionTimers.delete(win);
    if (!win || win.isDestroyed?.()) return;
    void ensureMeterInjected(win, { ...options, attempt: attempt + 1 });
  }, delays[attempt]);
  t.unref?.();
  injectionTimers.set(win, t);
  return true;
}

async function runEnsureMeterInjected(win, options = {}) {
  try {
    if (!win || win.isDestroyed?.()) return false;
    const wc = getWindowWebContents(win);
    if (!wc || wc.isDestroyed?.()) {
      scheduleInjectionRetry(win, options, INJECT_RETRY_DELAYS_MS);
      return false;
    }
    const url = wc.getURL?.() || '';
    if (!/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i.test(url)) {
      scheduleInjectionRetry(win, options, INJECT_RETRY_DELAYS_MS);
      return false;
    }

    syncWindowOverlayHeight(win);
    const curOrigin = (() => { try { return new URL(url).origin; } catch { return ''; } })();
    const trigger = String(options?.trigger || 'unknown');

    if (!options.force) {
      const nowAliveCheck = Date.now();
      const lastAliveAt = wc.__agLastAliveConfirmedAt || 0;
      const lastAliveOrigin = wc.__agLastAliveOrigin || '';
      const docAliveConfirmed = wc.__agDocumentAliveConfirmed === true;
      const sameAliveDocument = Boolean(
        docAliveConfirmed
        && lastAliveAt > 0
        && url
        && curOrigin
        && curOrigin === lastAliveOrigin
      );
      const isCooldownWakeTrigger = Boolean(
        options.softEvent === true
        || options.inPageNavigation === true
        || COOLDOWN_ARMOR_TRIGGERS.has(trigger)
      );

      if (sameAliveDocument && isCooldownWakeTrigger) {
        const elapsed = nowAliveCheck - lastAliveAt;
        const cooldownMs = Number.isFinite(Number(options.inPageCooldownMs))
          ? Math.max(0, Number(options.inPageCooldownMs))
          : IN_PAGE_NAV_ALIVE_COOLDOWN_MS;
        if (elapsed < cooldownMs) {
          return false;
        }
        if (options.inPageNavigation === true && !options.idleProbeExecution) {
          scheduleDeferredInPageIdleProbe(win, wc, curOrigin, options.idleProbeDelayMs, trigger);
          return true;
        }
      }

      try {

        const probeScript = '((window.__AGContextMeter && (window.__AGContextMeter.isPluginSuspended?.() === true || window.__AGContextMeterPluginGate?.isSuspended?.() === true)) || (window.__AGContextMeter && document.getElementById("ag-context-meter") && window.__AGContextMeter.alive !== false)) ? true : (window.__AGContextMeter && window.__AGContextMeter.alive !== false ? "detached" : false)';
        const probeStartMs = Date.now();
        const probeResult = await wc.executeJavaScript(probeScript, false);
        const ipcMs = Math.max(0, Date.now() - probeStartMs);

        if (probeResult === true || probeResult === 'alive') {
          clearDeferredInPageProbeTimer(wc);
          wc.__agLastAliveConfirmedAt = Date.now();
          wc.__agLastAliveOrigin = curOrigin;
          wc.__agDocumentAliveConfirmed = true;
          logDiagnostic('inject:alive_already', {
            wcId: wc.id,
            trigger,
            ipcMs,
            url: safeDiagnosticUrl(wc)
          });
          return true;
        }

        if (probeResult === 'detached') {
          const healStartMs = Date.now();
          const healed = await wc.executeJavaScript(
            'Boolean(window.__AGContextMeter && typeof window.__AGContextMeter.ensureAlive === "function" && window.__AGContextMeter.ensureAlive() === true)',
            false
          );
          const healIpcMs = Math.max(0, Date.now() - healStartMs);
          if (healed === true) {
            clearDeferredInPageProbeTimer(wc);
            wc.__agLastAliveConfirmedAt = Date.now();
            wc.__agLastAliveOrigin = curOrigin;
            wc.__agDocumentAliveConfirmed = true;
            logDiagnostic('inject:healed_detached', {
              wcId: wc.id,
              trigger,
              ipcMs: ipcMs + healIpcMs,
              url: safeDiagnosticUrl(wc)
            });
            return true;
          }
        }
      } catch { }
    } else {
      clearDeferredInPageProbeTimer(wc);
    }

    const runtimeSource = getMeterSource();
    if (!runtimeSource) {
      logDiagnostic('inject:empty_source', { wcId: wc.id, trigger });
      return false;
    }

    const res = await wc.executeJavaScript(runtimeSource);
    if (res !== false) {
      wc.__agLastAliveConfirmedAt = Date.now();
      wc.__agLastAliveOrigin = curOrigin;
      wc.__agDocumentAliveConfirmed = true;
    }
    logDiagnostic('inject:executed', { wcId: wc.id, trigger, result: res, url: safeDiagnosticUrl(wc) });
    return res !== false;
  } catch (error) {
    const attempt = Number(options.attempt || 0);
    logDiagnostic('inject:catch_error', { attempt, trigger: String(options?.trigger || 'unknown'), error: error?.message || String(error) });
    if (!scheduleInjectionRetry(win, options, INJECT_ERROR_RETRY_DELAYS_MS)) {
      console.warn('[Context Meter]', error?.message || String(error));
    }
    return false;
  }
}

async function ensureMeterInjected(win, options = {}) {
  if (!win || win.isDestroyed?.()) return false;
  const existing = inFlightInjections.get(win);
  if (!existing && pendingForceInjections.has(win)) {
    return pendingForceInjections.get(win).promise;
  }
  if (existing) {
    if (options?.force === true && !existing.isForce) {
      let pending = pendingForceInjections.get(win);
      if (!pending) {
        pending = { options: { ...options, attempt: 0 }, promise: null };
        pending.promise = existing.promise.then(() => {
          if (pendingForceInjections.get(win) === pending) {
            pendingForceInjections.delete(win);
          }
          if (!win || win.isDestroyed?.()) return false;
          return ensureMeterInjected(win, pending.options);
        });
        pendingForceInjections.set(win, pending);
      } else {
        pending.options = { ...options, attempt: 0 };
      }
      return pending.promise;
    }
    const pending = pendingForceInjections.get(win);
    return pending ? pending.promise : existing.promise;
  }

  const isForce = options?.force === true;
  const task = (async () => {
    try {
      return await runEnsureMeterInjected(win, options);
    } finally {
      if (inFlightInjections.get(win)?.promise === task) {
        inFlightInjections.delete(win);
      }
    }
  })();
  inFlightInjections.set(win, { promise: task, isForce });
  return task;
}

exports.ensureMeterInjected = ensureMeterInjected;

let disposeQuotaClock = null;
let quotaAutoStartHost;
const quotaWindows = new Set();
function localQuotaWindows() {
  const windows = [];
  for (const win of quotaWindows) {
    if (!win || win.isDestroyed?.()) { quotaWindows.delete(win); continue; }
    const sender = getWindowWebContents(win);
    if (!sender || sender.isDestroyed?.() || isRemoteSenderSession(sender)) continue;
    const origin = normalizeLoopbackOrigin(sender.getURL?.());
    if (origin) windows.push({ origin, sender });
  }
  return windows;
}

async function connectLocalQuotaWindow({ origin }) {
  const found = localQuotaWindows().find(w => w.origin === origin);
  if (!found) throw Error('quota_window_unavailable');
  const event = { sender: found.sender };
  const client = await require('./local-api').connect({
    origin, allowDaemonFallback: false,
    ...buildSenderOriginAuthOptions(event, origin),
    resolveCsrfToken: createSenderCsrfResolver(event, origin)
  });
  if (client?.origin !== origin || !localQuotaWindows().some(w => w.origin === origin && w.sender === found.sender)) {
    throw Error('quota_window_changed');
  }
  return client;
}

async function isQuotaRendererBusy() {
  for (const { sender } of localQuotaWindows()) {
    let timeout;
    try {
      const busy = await Promise.race([
        sender.executeJavaScript('window.__AGContextMeter?.getLiveAutoSwitchGuardState?.()?.isGenerating === true'),
        new Promise(resolve => { timeout = setTimeout(() => resolve(true), 1500); })
      ]);
      if (busy) return true;
    } catch { return true; }
    finally { clearTimeout(timeout); }
  }
  return false;
}

function detachWebContentsMeter(wc) {
  if (!wc) return false;
  clearDeferredInPageProbeTimer(wc);
  const cleanup = wcCleanupFns.get(wc);
  if (typeof cleanup === 'function') {
    wcCleanupFns.delete(wc);
    try { cleanup(); } catch { }
    return true;
  }
  boundWebContents.delete(wc);
  return false;
}

function clearWindowPendingTimers(win) {
  if (!win) return;
  const injTimer = injectionTimers.get(win);
  if (injTimer) {
    clearTimeout(injTimer);
    injectionTimers.delete(win);
  }
  const probeTimer = wcProbeTimers.get(win);
  if (probeTimer) {
    clearInterval(probeTimer);
    wcProbeTimers.delete(win);
  }
}

function detachWindowMeter(win) {
  if (!win) return false;
  clearWindowPendingTimers(win);
  inFlightInjections.delete(win);
  pendingForceInjections.delete(win);
  lastOverlayHeightByWin.delete(win);
  quotaWindows.delete(win);
  activeBoundWindows.delete(win);
  const cleanup = windowCleanupFns.get(win);
  if (typeof cleanup === 'function') {
    windowCleanupFns.delete(win);
    try { cleanup(); } catch { }
    return true;
  }
  boundWindows.delete(win);
  return false;
}

function disposeMeterMain(options = {}) {
  const targetIpc = options.ipcMain || ipcMain;
  for (const win of Array.from(activeBoundWindows)) {
    detachWindowMeter(win);
  }
  closeMainCustomModelsWatcher();
  clearTrackedTimeoutSet(secondInstanceTimers);
  clearTrackedTimeoutSet(startupMaintenanceTimers);
  try { disposeQuotaClock?.(); } catch { }
  disposeQuotaClock = null;
  try { quotaAutoStartHost?.dispose?.(); } catch { }
  quotaAutoStartHost = null;
  quotaWindows.clear();
  stagedNativeContextMenus.clear();
  capturedCsrfByOrigin.clear();
  invalidateReadOnlyBridgeCache('all');
  trimMeterSourceCache({ includeAll: true });
  deferredAsarUpdateHelperDispatched = false;
  hostRestartInFlight = false;

  if (options.unbindApp !== false && app && appLifecycleListeners.length > 0) {
    while (appLifecycleListeners.length > 0) {
      const item = appLifecycleListeners.pop();
      removeEmitterListener(app, item.event, item.listener);
    }
  }
  const targetEntry = targetIpc ? ipcHandlerRegistry.get(targetIpc) : null;
  if (targetEntry) {
    cleanupHostConfigWatch(targetEntry);
  }
  unregisterMeterIpcHandlers(targetIpc);
  return { ok: true };
}

function getMeterMainLifecycleStatsForTest(ipcTarget = ipcMain) {
  const ipcEntry = ipcTarget ? ipcHandlerRegistry.get(ipcTarget) : null;
  return {
    activeBoundWindows: activeBoundWindows.size,
    quotaWindows: quotaWindows.size,
    stagedNativeContextMenus: stagedNativeContextMenus.size,
    secondInstanceTimers: secondInstanceTimers.size,
    startupMaintenanceTimers: startupMaintenanceTimers.size,
    appLifecycleListeners: appLifecycleListeners.length,
    hasCustomModelsWatcher: Boolean(mainCustomModelsFileWatcher),
    hasPendingLsRestartTimer: Boolean(mainCustomModelsPendingRestartTimer),
    hasHostConfigWatcher: Boolean(ipcEntry && ipcEntry.hostConfigWatcher),
    hasHostConfigWatchTimer: Boolean(ipcEntry && ipcEntry.hostConfigWatchTimer),
    registeredIpcHandles: ipcEntry ? ipcEntry.handles.size : 0,
    registeredIpcListeners: ipcEntry ? ipcEntry.listeners.length : 0,
    chineseBridgeCacheSize: chineseConfigBridgeCache.size,
    customModelsBridgeCacheSize: customModelsBridgeCache.size
  };
}

exports.installContextMeter = function (win) {
  registerIpcOnce();
  maybeStartMainCloudCodeProxyBootRestore();
  if (!win || win.isDestroyed?.()) return;

  logDiagnostic('install:win_called', { winId: win.id, isDestroyed: win.isDestroyed?.() });

  const attachedWcs = new Set();

  if (!boundWindows.has(win)) {
    boundWindows.add(win);
    activeBoundWindows.add(win);
    if (app) {
      quotaWindows.add(win);
      if (!disposeQuotaClock) {
        let powerMonitor;
        try { powerMonitor = require('electron').powerMonitor; } catch {  }
        disposeQuotaClock = require('./meter-collector').startQuotaBoundaryClock({
          getOrigins: () => localQuotaWindows().map(w => w.origin),
          connect: connectLocalQuotaWindow, powerMonitor
        });
      }
      quotaAutoStartHost ||= require('./meter-collector').startQuotaAutoStartHost({
        getOrigins: () => localQuotaWindows().map(w => w.origin),
        connect: connectLocalQuotaWindow,
        isGenerating: isQuotaRendererBusy
      });
    }
    const ensureHiddenMenuBar = () => {
      if (process.platform !== 'win32') return;
      try {
        if (typeof win.setMenuBarVisibility === 'function' && (typeof win.isMenuBarVisible !== 'function' || win.isMenuBarVisible() !== false)) {
          win.setMenuBarVisibility(false);
        }
        if (win.autoHideMenuBar !== true) {
          win.autoHideMenuBar = true;
        }
      } catch { }
    };
    ensureHiddenMenuBar();
    syncWin11WindowFrameBorder(win);
    const createWinVisibleOrActiveHandler = (trigger) => () => {
      ensureHiddenMenuBar();
      syncWin11WindowFrameBorder(win);
      void ensureMeterInjected(win, { force: false, softEvent: true, trigger });
    };
    const onWinShow = createWinVisibleOrActiveHandler('win-show');
    const onWinRestore = createWinVisibleOrActiveHandler('win-restore');
    const onWinFocus = createWinVisibleOrActiveHandler('win-focus');
    const onWinUnmaximize = () => {
      ensureHiddenMenuBar();
      syncWin11WindowFrameBorder(win, { force: true });
    };
    const onWinClose = (event) => {
      if (shouldInterceptWindowClose(win)) {
        if (typeof event?.preventDefault === 'function') {
          event.preventDefault();
          if (typeof win.hide === 'function') win.hide();
        }
      }
    };
    const onWinClosed = () => {
      detachWindowMeter(win);
    };

    win.on?.('show', onWinShow);
    win.on?.('restore', onWinRestore);
    win.on?.('focus', onWinFocus);
    win.on?.('unmaximize', onWinUnmaximize);

    try {
      win.on?.('close', onWinClose);
    } catch { }
    try {
      win.once?.('closed', onWinClosed);
    } catch { }

    windowCleanupFns.set(win, () => {
      clearWindowPendingTimers(win);
      removeEmitterListener(win, 'show', onWinShow);
      removeEmitterListener(win, 'restore', onWinRestore);
      removeEmitterListener(win, 'focus', onWinFocus);
      removeEmitterListener(win, 'unmaximize', onWinUnmaximize);
      removeEmitterListener(win, 'close', onWinClose);
      removeEmitterListener(win, 'closed', onWinClosed);
      for (const boundWc of attachedWcs) {
        detachWebContentsMeter(boundWc);
      }
      attachedWcs.clear();
      boundWindows.delete(win);
    });
  }

  const bindToWc = (wc) => {
    if (!wc || boundWebContents.has(wc)) return;
    boundWebContents.add(wc);
    attachedWcs.add(wc);
    attachSessionCsrfCapture(wc.session);
    logDiagnostic('bind:wc_attached', { wcId: wc.id, url: wc.getURL?.()?.slice(0, 32) });

    const onDidStartLoading = () => {

      const now = Date.now();
      const prevLogAt = Number(wc.__agLastDidStartLoadingLogAt || 0);
      if (now - prevLogAt >= DID_START_LOADING_DIAG_THROTTLE_MS) {
        wc.__agLastDidStartLoadingLogAt = now;
        const isMainFrame = typeof wc.isLoadingMainFrame === 'function' ? Boolean(wc.isLoadingMainFrame()) : null;
        logDiagnostic('event:did-start-loading', { wcId: wc.id, isMainFrame, url: safeDiagnosticUrl(wc) });
      }
    };
    const onRenderProcessGone = () => {
      resetWebContentsAliveState(wc);
      logDiagnostic('event:render-process-gone', { wcId: wc.id });
    };
    const onDidFinishLoad = () => {
      clearDeferredInPageProbeTimer(wc);
      logDiagnostic('event:did-finish-load', { wcId: wc.id });
      void ensureMeterInjected(win, { force: true, trigger: 'did-finish-load' });
    };
    const onDomReady = () => {
      logDiagnostic('event:dom-ready', { wcId: wc.id });
      void ensureMeterInjected(win, { force: false, trigger: 'dom-ready' });
    };
    const onDidNavigate = () => {
      resetWebContentsAliveState(wc);
      logDiagnostic('event:did-navigate', { wcId: wc.id });
      void ensureMeterInjected(win, { force: false, trigger: 'did-navigate' });
    };
    const onDidNavigateInPage = (_event, _url, isMainFrame) => {
      if (isMainFrame === false) return;
      logDiagnostic('event:did-navigate-in-page', { wcId: wc.id, isMainFrame: isMainFrame !== false });
      void ensureMeterInjected(win, {
        force: false,
        softEvent: true,
        inPageNavigation: true,
        trigger: 'did-navigate-in-page'
      });
    };
    const onZoomChanged = () => syncWindowOverlayHeight(win);
    const onConsoleMessage = function (event) {
      const isModernEvent = event && typeof event === 'object' && typeof event.message === 'string';
      const level = isModernEvent ? event.level : arguments[1];
      const message = isModernEvent ? event.message : String(arguments[2] ?? '');
      const line = isModernEvent ? event.lineNumber : arguments[3];
      const isWarnOrError = typeof level === 'string'
        ? (level === 'warning' || level === 'error')
        : Number(level) >= 2;
      if (message.includes('Context Meter') || message.includes('ag-context-meter') || isWarnOrError) {
        logDiagnostic('renderer:console', { level, line, message: message.slice(0, 200) });
      }
    };
    const onWcDestroyed = () => {
      detachWebContentsMeter(wc);
    };

    wc.on('did-start-loading', onDidStartLoading);
    wc.on('render-process-gone', onRenderProcessGone);
    wc.on('did-finish-load', onDidFinishLoad);
    wc.on('dom-ready', onDomReady);
    wc.on('did-navigate', onDidNavigate);
    wc.on('did-navigate-in-page', onDidNavigateInPage);
    wc.on('zoom-changed', onZoomChanged);
    wc.on('console-message', onConsoleMessage);
    wc.once?.('destroyed', onWcDestroyed);

    wcCleanupFns.set(wc, () => {
      clearDeferredInPageProbeTimer(wc);
      removeEmitterListener(wc, 'did-start-loading', onDidStartLoading);
      removeEmitterListener(wc, 'render-process-gone', onRenderProcessGone);
      removeEmitterListener(wc, 'did-finish-load', onDidFinishLoad);
      removeEmitterListener(wc, 'dom-ready', onDomReady);
      removeEmitterListener(wc, 'did-navigate', onDidNavigate);
      removeEmitterListener(wc, 'did-navigate-in-page', onDidNavigateInPage);
      removeEmitterListener(wc, 'zoom-changed', onZoomChanged);
      removeEmitterListener(wc, 'console-message', onConsoleMessage);
      removeEmitterListener(wc, 'destroyed', onWcDestroyed);
      attachedWcs.delete(wc);
      boundWebContents.delete(wc);
    });
  };

  const initialWc = getWindowWebContents(win);
  if (initialWc) {
    bindToWc(initialWc);
  } else {
    const prevProbe = wcProbeTimers.get(win);
    if (prevProbe) clearInterval(prevProbe);

    let retries = 0;
    const probeInterval = setInterval(() => {
      retries++;
      const candidateWc = getWindowWebContents(win);
      if (candidateWc) {
        clearInterval(probeInterval);
        wcProbeTimers.delete(win);
        bindToWc(candidateWc);
        void ensureMeterInjected(win, { force: false, trigger: 'wc-probe-attached' });
      } else if (retries >= 10 || !win || win.isDestroyed?.()) {
        clearInterval(probeInterval);
        wcProbeTimers.delete(win);
      }
    }, 150);
    probeInterval.unref?.();
    wcProbeTimers.set(win, probeInterval);
  }
};

try {
  if (app && typeof app.on === 'function') {
    const trackAppListener = (eventName, listener) => {
      appLifecycleListeners.push({ event: eventName, listener });
      return listener;
    };
    app.on('before-quit', trackAppListener('before-quit', (event) => {
      if (maybeDrainPendingSettingsWritesOnQuit(event, app)) return;
      isAppQuitting = true;
      closeMainCustomModelsWatcher();
      clearTrackedTimeoutSet(secondInstanceTimers);
      clearTrackedTimeoutSet(startupMaintenanceTimers);
      for (const win of Array.from(activeBoundWindows)) {
        clearWindowPendingTimers(win);
      }
      disposeQuotaClock?.();
      disposeQuotaClock = null;
      quotaAutoStartHost?.dispose();
      quotaAutoStartHost = null;
      quotaWindows.clear();
      stagedNativeContextMenus.clear();
      invalidateReadOnlyBridgeCache('all');
      try {
        const proxyObj = getMainCloudCodeProxy();
        proxyObj.cancelBootRestore?.();
        if (proxyObj.getStatus?.().running) {
          void proxyObj.stop({ restoreUpstream: true }).catch(() => { });
        }
      } catch { }
    }));
    app.on('will-quit', trackAppListener('will-quit', (event) => {
      if (maybeDrainPendingSettingsWritesOnQuit(event, app)) return;
      isAppQuitting = true;
      closeMainCustomModelsWatcher();
      clearTrackedTimeoutSet(secondInstanceTimers);
      clearTrackedTimeoutSet(startupMaintenanceTimers);
      try {
        const proxyObj = getMainCloudCodeProxy();
        proxyObj.cancelBootRestore?.();
      } catch { }
      try {
        dispatchDeferredAsarUpdateOnWillQuit();
      } catch { }
    }));
    const handleCreated = (_event, win) => {
      try {
        exports.installContextMeter(win);
        void ensureMeterInjected(win, { force: false, trigger: 'window-created' });
      } catch { }
    };
    app.on('browser-window-created', trackAppListener('browser-window-created', handleCreated));
    app.on('base-window-created', trackAppListener('base-window-created', handleCreated));
    app.on('activate', trackAppListener('activate', () => {
      try {
        const utils = require('./utils');
        const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
        for (const w of wins) {
          exports.installContextMeter(w);
          void ensureMeterInjected(w, { force: false, softEvent: true, trigger: 'app-activate' });
        }
      } catch { }
    }));
    app.on('second-instance', trackAppListener('second-instance', () => {
      try {
        const utils = require('./utils');
        const t = setTimeout(() => {
          secondInstanceTimers.delete(t);
          try {
            const wins = typeof utils.getHubWindows === 'function' ? utils.getHubWindows() : [];
            for (const w of wins) {
              exports.installContextMeter(w);
              void ensureMeterInjected(w, { force: false, softEvent: true, trigger: 'second-instance' });
            }
          } catch { }
        }, 120);
        t.unref?.();
        secondInstanceTimers.add(t);
      } catch { }
    }));
  }
} catch { }

function isHostRunInBackgroundEnabled() {
  try {
    if (process.platform === 'darwin') return true;
    let storagePath = null;
    if (app && typeof app.getPath === 'function') {
      try {
        storagePath = path.join(app.getPath('userData'), 'app_storage.json');
      } catch { }
    }
    if (!storagePath) {
      const home = typeof os.homedir === 'function' ? os.homedir() : '';
      const appData = process.env.APPDATA || (process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : path.join(home, '.config'));
      storagePath = path.join(appData, 'Antigravity', 'app_storage.json');
    }
    if (!fs.existsSync(storagePath)) return false;
    const content = fs.readFileSync(storagePath, 'utf8');
    const data = JSON.parse(content);
    return data?.runInBackground === 'true' || data?.runInBackground === true;
  } catch {
    return false;
  }
}

function shouldInterceptWindowClose(win, options = {}) {
  try {
    if (isAppQuitting) return false;

    const isBgEnabled = typeof options.isBackgroundEnabled === 'function'
      ? options.isBackgroundEnabled()
      : isHostRunInBackgroundEnabled();
    if (!isBgEnabled) return false;

    let wins = null;
    if (typeof options.getHubWindows === 'function') {
      wins = options.getHubWindows();
    } else {
      try {
        const utils = require('./utils');
        if (typeof utils.getHubWindows === 'function') wins = utils.getHubWindows();
      } catch { }
    }

    if (!Array.isArray(wins) || !wins.includes(win)) return false;

    const remainingVisible = wins.filter(
      w => w !== win && !w.isDestroyed?.() && (typeof w.isVisible === 'function' ? w.isVisible() : true)
    );
    return remainingVisible.length === 0;
  } catch {
    return false;
  }
}

function defaultPostLiveHttpJson(port, token, routePath, origin, body = {}, timeoutMs = 2500) {
  return new Promise((resolve) => {
    try {
      const http = require('http');
      const net = require('net');
      const dataStr = JSON.stringify(body || {});
      const numPort = Number(port);
      const req = http.request({
        hostname: '127.0.0.1',
        port: numPort,
        path: routePath,
        method: 'POST',
        agent: false,
        createConnection: () => net.connect(numPort, '127.0.0.1'),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(dataStr),
          'Origin': origin,
          'X-AG-Context-Token': String(token || '')
        }
      }, res => {
        let raw = '';
        res.on('data', c => raw += c);
        res.on('end', () => {
          try { resolve({ statusCode: res.statusCode, ...JSON.parse(raw || '{}') }); }
          catch { resolve({ ok: false, statusCode: res.statusCode }); }
        });
      });
      req.setTimeout(timeoutMs, () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
      req.on('error', e => resolve({ ok: false, error: e.message }));
      req.end(dataStr);
    } catch (e) {
      resolve({ ok: false, error: e.message });
    }
  });
}

async function tryInAppHotReloadAfterUpdate(updateRes, options = {}) {
  if (!updateRes || !updateRes.ok || !updateRes.diskInstalled) {
    return updateRes;
  }
  const targetVer = updateRes.version || updateRes.installedVersion;
  if (updateRes.liveInjected && updateRes.backendHotReloaded && updateRes.backendVersion === targetVer) {
    return updateRes;
  }
  const stateDir = options._stateDir || getStateDir();
  const runtimeDir = updateRes.liveRuntimeDir || getLiveRuntimeDir(stateDir);
  if (
    !runtimeDir ||
    !fs.existsSync(path.join(runtimeDir, 'live-host.js')) ||
    !fs.existsSync(path.join(runtimeDir, 'meter-core.js')) ||
    !fs.existsSync(path.join(runtimeDir, 'meter-renderer.js'))
  ) {
    return {
      ...updateRes,
      liveInjected: false,
      backendHotReloaded: false,
      restartRequired: true,
      hotReloadReason: 'missing_live_runtime'
    };
  }

  let wins = [];
  if (typeof options._getHubWindows === 'function') {
    wins = options._getHubWindows() || [];
  } else {
    try {
      const utils = require('./utils');
      wins = typeof utils.getHubWindows === 'function' ? (utils.getHubWindows() || []) : [];
    } catch { }
  }
  const activeTargets = [];
  for (const w of wins) {
    const wc = getWindowWebContents(w);
    if (!wc || wc.isDestroyed?.() || typeof wc.executeJavaScript !== 'function') continue;
    const rawUrl = wc.getURL?.() || '';
    if (!/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i.test(rawUrl)) continue;
    try {
      activeTargets.push({ win: w, wc, origin: new URL(rawUrl).origin });
    } catch { }
  }
  if (!activeTargets.length) {
    return {
      ...updateRes,
      liveInjected: false,
      backendHotReloaded: false,
      restartRequired: true,
      hotReloadReason: 'no_active_hub_windows'
    };
  }

  const origins = Array.from(new Set(activeTargets.map(t => t.origin)));
  const liveSessionPath = path.join(stateDir, '.live-session.json');
  let previousLiveInfo = null;
  try {
    if (fs.existsSync(liveSessionPath)) {
      previousLiveInfo = JSON.parse(fs.readFileSync(liveSessionPath, 'utf8'));
    }
  } catch { }

  const probeFn = typeof options._probeLiveHost === 'function'
    ? options._probeLiveHost
    : (info, origin) => defaultPostLiveHttpJson(info.port, info.token, '/runtime-info', origin, {}, 2500);
  const shutdownFn = typeof options._shutdownLiveHost === 'function'
    ? options._shutdownLiveHost
    : async (info) => {
      if (!info) return;
      const o = info.origin || (Array.isArray(info.origins) && info.origins[0]) || origins[0];
      if (info.port && info.token) {
        await defaultPostLiveHttpJson(info.port, info.token, '/shutdown', o, {}, 1200);
      }
      if (info.pid) {
        try { process.kill(info.pid); } catch { }
      }
    };

  let newLiveInfo = null;
  let stagingStamp = null;
  let spawnedChild = null;
  if (typeof options._startLiveHost === 'function') {
    newLiveInfo = await options._startLiveHost({ runtimeDir, origins, targetVer, stateDir });
  } else {
    stagingStamp = path.join(stateDir, `.live-session.inapp.${process.pid}.${Date.now()}.json`);
    const rt = (typeof options._resolveNodeRuntime === 'function' ? options._resolveNodeRuntime() : resolveNodeRuntime());
    const spawner = options._spawn || require('child_process').spawn;
    const childEnv = {
      ...(rt.env || process.env),
      AG_LIVE_STAMP_PATH: stagingStamp,
      AG_LIVE_ORIGINS: JSON.stringify(origins),
      AG_LIVE_HOST_PID: String(process.pid)
    };
    try {
      spawnedChild = spawner(rt.runtime, [...(rt.args || []), path.join(runtimeDir, 'live-host.js')], {
        cwd: runtimeDir,
        env: childEnv,
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      spawnedChild.unref?.();
    } catch (e) {
      return {
        ...updateRes,
        liveInjected: false,
        backendHotReloaded: false,
        restartRequired: true,
        hotReloadReason: `spawn_live_host_failed:${e.message}`
      };
    }

    const deadline = Date.now() + (options._probeTimeoutMs || 6000);
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 150));
      if (!fs.existsSync(stagingStamp)) continue;
      try {
        const cand = JSON.parse(fs.readFileSync(stagingStamp, 'utf8'));
        if (cand && cand.port && cand.token) {
          const probe = await probeFn(cand, origins[0]);
          if (probe && probe.ok && (!targetVer || probe.backendVersion === targetVer)) {
            newLiveInfo = {
              ...cand,
              version: probe.backendVersion || cand.version || targetVer,
              backendSource: 'live-host',
              capabilities: probe.capabilities || cand.capabilities || null,
              origins: probe.origins || cand.origins || origins
            };
            break;
          }
        }
      } catch { }
    }
    try { if (fs.existsSync(stagingStamp)) fs.unlinkSync(stagingStamp); } catch { }
  }

  if (!newLiveInfo || !newLiveInfo.port || !newLiveInfo.token) {
    if (spawnedChild?.pid) {
      try { process.kill(spawnedChild.pid); } catch { }
    }
    return {
      ...updateRes,
      liveInjected: false,
      backendHotReloaded: false,
      restartRequired: true,
      hotReloadReason: 'live_host_unavailable'
    };
  }

  try {
    const { renameFileWithTransientRetrySync } = require('./meter-storage');
    const tmpMain = `${liveSessionPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    try {
      fs.writeFileSync(tmpMain, JSON.stringify(newLiveInfo, null, 2));
      renameFileWithTransientRetrySync(fs, tmpMain, liveSessionPath);
    } finally {
      try { if (fs.existsSync(tmpMain)) fs.unlinkSync(tmpMain); } catch { }
    }
  } catch {
    try { fs.writeFileSync(liveSessionPath, JSON.stringify(newLiveInfo, null, 2)); } catch { }
  }

  let injectedCount = 0;
  let backendVerified = false;
  try {
    const coreCode = fs.readFileSync(path.join(runtimeDir, 'meter-core.js'), 'utf8');
    const rendererCode = fs.readFileSync(path.join(runtimeDir, 'meter-renderer.js'), 'utf8');
    let settingsBootstrap = '';
    try {
      const settingsSnap = getPluginSettings();
      if (settingsSnap && settingsSnap.ok) {
        settingsBootstrap = `window.__AGContextMeterSettings = ${JSON.stringify(settingsSnap)};\n`;
      }
    } catch { }
    try {
      const { readHostThemeConfig } = require('./local-api');
      const hostThemeSnap = readHostThemeConfig();
      if (hostThemeSnap && hostThemeSnap.ok) {
        settingsBootstrap += `window.__AGHostThemeConfig = ${JSON.stringify(hostThemeSnap)};\n`;
      }
    } catch { }
    let chineseBootstrap = '';
    try {
      const { loadModulesConfig } = require('./modules-config');
      const mCfg = loadModulesConfig();
      if (mCfg?.modules?.chinese) {
        chineseBootstrap = `window.__AGY_CHINESE_CONFIG__ = ${JSON.stringify(mCfg.modules.chinese)};\n`;
      }
    } catch { }
    let officialPluginStateBootstrap = '';
    try {
      const { readOfficialPluginEnabledState } = require('./host-guard');
      const pState = readOfficialPluginEnabledState();
      if (pState && typeof pState === 'object') {
        officialPluginStateBootstrap = `window.__AGContextMeterOfficialPluginState = ${JSON.stringify(pState)};\n`;
      }
    } catch { }

    for (const target of activeTargets) {
      const targetIsRemote = isRemoteSenderSession(target.wc);
      const liveBridgeObj = {
        port: newLiveInfo.port,
        token: newLiveInfo.token,
        origin: target.origin,
        origins: newLiveInfo.origins || origins,
        version: newLiveInfo.version || targetVer,
        backendSource: 'live-host',
        capabilities: newLiveInfo.capabilities || null,
        verified: true
      };
      const hotCtxObj = {
        expectedVersion: targetVer,
        source: 'in-app-update',
        hotInjectedAt: Date.now(),
        preferLiveHost: !targetIsRemote
      };
      const injectScript = `
window.__AGContextMeterLive = ${JSON.stringify(liveBridgeObj)};
window.__AGContextMeterHotReloadContext = ${JSON.stringify(hotCtxObj)};
${settingsBootstrap}${chineseBootstrap}${officialPluginStateBootstrap}
${coreCode}
${rendererCode}
true;`;
      const resExec = await target.wc.executeJavaScript(injectScript);
      if (resExec !== false) {
        injectedCount++;
        try {
          const verify = await target.wc.executeJavaScript(`(async () => {
            const api = window.__AGContextMeter;
            if (!api) return null;
            if (typeof api.verifyHotReloadAndRefreshQuota === 'function') {
              return await api.verifyHotReloadAndRefreshQuota();
            }
            return { rendererVersion: api.version || null };
          })()`);
          if (verify && (!targetVer || verify.backendVersion === targetVer)) {
            backendVerified = true;
          }
        } catch { }
      }
    }
  } catch (injectErr) {
    if (injectedCount === 0) {
      await shutdownFn(newLiveInfo).catch(() => { });
      if (previousLiveInfo) {
        try { fs.writeFileSync(liveSessionPath, JSON.stringify(previousLiveInfo, null, 2)); } catch { }
      }
      return {
        ...updateRes,
        liveInjected: false,
        backendHotReloaded: false,
        restartRequired: true,
        hotReloadReason: `window_inject_failed:${injectErr.message}`
      };
    }
  }

  if (injectedCount === 0) {
    await shutdownFn(newLiveInfo).catch(() => { });
    if (previousLiveInfo) {
      try { fs.writeFileSync(liveSessionPath, JSON.stringify(previousLiveInfo, null, 2)); } catch { }
    }
    return {
      ...updateRes,
      liveInjected: false,
      backendHotReloaded: false,
      restartRequired: true,
      hotReloadReason: 'no_windows_injected'
    };
  }

  if (previousLiveInfo && (!previousLiveInfo.pid || previousLiveInfo.pid !== newLiveInfo.pid)) {
    await shutdownFn(previousLiveInfo).catch(() => { });
  }

  return {
    ...updateRes,
    liveInjected: true,
    backendHotReloaded: Boolean(backendVerified || newLiveInfo.version === targetVer),
    backendVersion: newLiveInfo.version || targetVer,
    backendSource: 'live-host',
    injectedWindowCount: injectedCount,
    totalWindowCount: activeTargets.length
  };
}

function isLoopbackHubUrlLike(value) {
  try {
    const parsed = new URL(String(value || ''));
    if (parsed.protocol !== 'https:') return false;
    const host = String(parsed.hostname || '').toLowerCase();
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) return false;
    const port = Number(parsed.port);
    return Number.isInteger(port) && port > 0;
  } catch {
    return false;
  }
}

function probeLoopbackPort(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    let settled = false;
    let socket = null;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket?.destroy(); } catch { }
      resolve(ok);
    };
    try {
      socket = require('node:net').connect({ host, port });
      socket.setTimeout(Math.max(120, Number(timeoutMs) || 400));
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));
    } catch {
      finish(false);
    }
  });
}

function isRemoteHubWindow(win, options = {}) {
  if (!win || typeof win !== 'object') return false;
  if (win.__isRemoteWindow === true || win.__isRemoteSession === true) return true;
  const wb = options.windowBackends || (() => {
    try { return require('./remote/windowBackends'); } catch { return null; }
  })();
  if (wb && typeof wb === 'object') {
    try {
      if (typeof wb.remoteBackendOfWindow === 'function' && wb.remoteBackendOfWindow(win)) {
        return true;
      }
      if (!win.isDestroyed?.() && typeof wb.isLocalAppWindow === 'function' && wb.isLocalAppWindow(win) === false) {
        return true;
      }
    } catch { }
  }
  const wc = typeof options.getWebContents === 'function'
    ? options.getWebContents(win)
    : getWindowWebContents(win);
  if (wc && isRemoteSenderSession(wc)) return true;
  return false;
}

async function resolveStaleHubUrlBeforeLoad(rawUrl, win = null, options = {}) {
  const url = String(rawUrl || '');
  if (!url || !isLoopbackHubUrlLike(url)) return rawUrl;
  if (isRemoteHubWindow(win, options)) return rawUrl;
  let target = null;
  try {
    target = new URL(url);
  } catch {
    return rawUrl;
  }
  const stalePort = Number(target.port);
  let authBootstrap = options.authBootstrap || null;
  if (!authBootstrap) {
    try {
      authBootstrap = require('./authBootstrap');
    } catch {
      authBootstrap = null;
    }
  }
  const readActivePort = () => {
    try {
      const port = authBootstrap && typeof authBootstrap.getActiveLsPort === 'function'
        ? Number(authBootstrap.getActiveLsPort())
        : 0;
      return Number.isInteger(port) && port > 0 ? port : 0;
    } catch {
      return 0;
    }
  };
  const rebase = (nextPort) => {
    try {
      target.port = String(nextPort);
      return target.toString();
    } catch {
      return rawUrl;
    }
  };
  const probeFn = typeof options.probePort === 'function' ? options.probePort : probeLoopbackPort;
  if (await probeFn(target.hostname, stalePort)) return rawUrl;
  const activeNow = readActivePort();
  if (activeNow > 0 && activeNow !== stalePort) {
    return rebase(activeNow);
  }
  const startedAt = Date.now();
  const parseMainPosNum = (v, fb, minVal = 0) => {
    if (v === null || v === undefined || typeof v === 'boolean') return fb;
    if (typeof v === 'string' && !v.trim()) return fb;
    const n = Number(v);
    return Number.isFinite(n) && n >= minVal ? n : fb;
  };
  const timeoutMs = parseMainPosNum(options.waitTimeoutMs, 12000, 0);
  const pollIntervalMs = parseMainPosNum(options.pollIntervalMs, 200, 10);
  const deadline = startedAt + timeoutMs;
  while (Date.now() < deadline) {
    if (win && typeof win.isDestroyed === 'function' && win.isDestroyed()) return rawUrl;
    const nextPort = readActivePort();
    if (nextPort > 0 && nextPort !== stalePort) {
      try {
        console.log(`[HubReadyGuard] stale hub port ${stalePort} -> ${nextPort} after ${Date.now() - startedAt}ms`);
      } catch { }
      return rebase(nextPort);
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  return rawUrl;
}

let cachedNativeMenuEngine = undefined;

function getNativeMenuI18nEngine() {
  if (cachedNativeMenuEngine !== undefined) return cachedNativeMenuEngine;
  let liveDir = null;
  try {
    liveDir = typeof getLiveRuntimeDir === 'function' ? getLiveRuntimeDir() : null;
  } catch { }
  const dictPath = [
    path.join(__dirname, 'i18n', 'zh-CN.json'),
    path.join(__dirname, 'src', 'i18n', 'zh-CN.json'),
    path.join(DEFAULT_SOURCE_ROOT, 'i18n', 'zh-CN.json'),
    ...(liveDir ? [path.join(liveDir, 'i18n', 'zh-CN.json')] : [])
  ].find(p => fs.existsSync(p));
  const runtimePath = [
    path.join(__dirname, 'i18n', 'i18n-runtime.js'),
    path.join(__dirname, 'src', 'i18n', 'i18n-runtime.js'),
    path.join(DEFAULT_SOURCE_ROOT, 'i18n', 'i18n-runtime.js'),
    ...(liveDir ? [path.join(liveDir, 'i18n', 'i18n-runtime.js')] : [])
  ].find(p => fs.existsSync(p));
  if (!dictPath || !runtimePath) {
    cachedNativeMenuEngine = null;
    return null;
  }
  const { createI18nEngine } = require(runtimePath);
  const dictData = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
  cachedNativeMenuEngine = createI18nEngine(dictData);
  return cachedNativeMenuEngine;
}

function isNativeMenuChineseEnabled() {
  try {
    const { loadModulesConfig } = require('./modules-config');
    const ch = loadModulesConfig()?.modules?.chinese;
    return Boolean(ch && ch.enabled !== false && String(ch.language || '').toLowerCase() !== 'en');
  } catch {
    return false;
  }
}

function translateMenuTemplate(template, engine) {
  if (!Array.isArray(template) || !engine) return template;
  return template.map((item) => {
    if (!item || typeof item !== 'object') return item;
    let next = null;
    for (const key of ['label', 'sublabel', 'toolTip']) {
      if (typeof item[key] === 'string' && item[key]) {
        const translated = engine.translate(item[key]);
        if (translated && translated !== item[key]) {
          if (!next) next = { ...item };
          next[key] = translated;
        }
      }
    }
    if (Array.isArray(item.submenu)) {
      const translatedSub = translateMenuTemplate(item.submenu, engine);
      if (translatedSub !== item.submenu) {
        if (!next) next = { ...item };
        next.submenu = translatedSub;
      }
    }
    return next || item;
  });
}

function installNativeMenuTranslation(MenuObj = Menu) {
  if (!MenuObj || typeof MenuObj.buildFromTemplate !== 'function') return false;
  if (MenuObj.buildFromTemplate.__agI18nWrapped) return true;
  const origBuildFromTemplate = MenuObj.buildFromTemplate;
  const wrappedBuildFromTemplate = function (template) {
    if (Array.isArray(template) && isNativeMenuChineseEnabled()) {
      try {
        const engine = getNativeMenuI18nEngine();
        if (engine) {
          return origBuildFromTemplate.call(this, translateMenuTemplate(template, engine));
        }
      } catch { }
    }
    return origBuildFromTemplate.call(this, template);
  };
  wrappedBuildFromTemplate.__agI18nWrapped = true;
  MenuObj.buildFromTemplate = wrappedBuildFromTemplate;
  return true;
}

installNativeMenuTranslation(Menu);
installNativeContextMenuAugmentHook(ipcMain);

if (
  app
  && typeof app.whenReady === 'function'
  && process.env.AG_METER_TEST_MODE !== '1'
  && process.env.NODE_ENV !== 'test'
  && !process.env.NODE_TEST_CONTEXT
  && !isIsolatedTestPath(getStateDir())
) {
  Promise.resolve(app.whenReady()).then(() => {
    const timer = setTimeout(() => {
      startupMaintenanceTimers.delete(timer);
      try {
        const { ensureHostGuardSelfHealOnStartup } = require('./host-guard');
        const selfAsarPath = process.resourcesPath ? path.join(process.resourcesPath, 'app.asar') : undefined;
        Promise.resolve(ensureHostGuardSelfHealOnStartup({
          asarPath: (selfAsarPath && fs.existsSync(selfAsarPath)) ? selfAsarPath : undefined,
          sourceDir: getLiveRuntimeDir() || DEFAULT_SOURCE_ROOT
        })).catch(() => {});
      } catch {}
      try {
        const { syncManagedRehydrateUpgradeAsync } = require('./meter-rehydrate');
        Promise.resolve(syncManagedRehydrateUpgradeAsync()).catch(() => {});
      } catch {}
    }, 2500);
    if (typeof timer.unref === 'function') timer.unref();
    startupMaintenanceTimers.add(timer);

    const tmpCleanTimer = setTimeout(() => {
      startupMaintenanceTimers.delete(tmpCleanTimer);
      try {
        const homeDir = os.homedir();
        for (const sub of ['antigravity', 'antigravity-cli']) {
          const dir = path.join(homeDir, '.gemini', sub);
          if (fs.existsSync(dir)) {
            cleanupStalePluginDataTempFiles(dir);
          }
        }
      } catch {}
    }, 8000);
    if (typeof tmpCleanTimer.unref === 'function') tmpCleanTimer.unref();
    startupMaintenanceTimers.add(tmpCleanTimer);
  }).catch(() => {});
}

exports.MAIN_CAPABILITIES = MAIN_CAPABILITIES;
exports.resolveCustomModelsLsEndpointIfEnabled = resolveCustomModelsLsEndpointIfEnabled;
exports.maybeStartMainCloudCodeProxyBootRestore = maybeStartMainCloudCodeProxyBootRestore;
exports.setMainCustomModelsLsAttachedEndpointForTest = setMainCustomModelsLsAttachedEndpointForTest;
exports.resetMainCloudCodeProxyBootStateForTest = resetMainCloudCodeProxyBootStateForTest;
exports.handleCustomModelsAction = handleCustomModelsAction;
exports.handleConfigBackupSyncRoute = handleConfigBackupSyncRoute;
exports.detectCurrentHostLanguageServer = detectCurrentHostLanguageServer;
exports.restartCurrentHostLanguageServer = restartCurrentHostLanguageServer;
exports.handleSwarmSessionStatus = handleSwarmSessionStatus;
exports.installNativeContextMenuAugmentHook = installNativeContextMenuAugmentHook;
exports.uninstallNativeContextMenuAugmentHook = uninstallNativeContextMenuAugmentHook;
exports.resolveStaleHubUrlBeforeLoad = resolveStaleHubUrlBeforeLoad;
exports.tryInAppHotReloadAfterUpdate = tryInAppHotReloadAfterUpdate;
exports.handleModulesStatus = handleModulesStatus;
exports.handleToggleModule = handleToggleModule;
exports.handleRestartHost = handleRestartHost;
exports.dispatchDeferredAsarUpdateOnWillQuit = dispatchDeferredAsarUpdateOnWillQuit;
exports.registerMeterIpcHandlers = registerMeterIpcHandlers;
exports.unregisterMeterIpcHandlers = unregisterMeterIpcHandlers;
exports.detachWindowMeter = detachWindowMeter;
exports.detachWebContentsMeter = detachWebContentsMeter;
exports.disposeMeterMain = disposeMeterMain;
exports.readChineseConfigBridgeThrottled = readChineseConfigBridgeThrottled;
exports.readCustomModelsBridgeThrottled = readCustomModelsBridgeThrottled;
exports.invalidateReadOnlyBridgeCache = invalidateReadOnlyBridgeCache;
exports.getMeterMainLifecycleStatsForTest = getMeterMainLifecycleStatsForTest;
exports.setAppQuitting = setAppQuitting;
exports.getAppQuitting = getAppQuitting;
exports.maybeDrainPendingSettingsWritesOnQuit = maybeDrainPendingSettingsWritesOnQuit;
exports.resetQuitSettingsDrainStateForTest = resetQuitSettingsDrainStateForTest;
exports.shouldInterceptWindowClose = shouldInterceptWindowClose;
exports.isHostRunInBackgroundEnabled = isHostRunInBackgroundEnabled;
exports.getWindowWebContents = getWindowWebContents;
exports.getActiveHubWindowOrigins = getActiveHubWindowOrigins;
exports.countOpenHostWindows = countOpenHostWindows;
exports.LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES = LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES;
exports.LARGE_METER_SOURCE_CACHE_TTL_MS = LARGE_METER_SOURCE_CACHE_TTL_MS;
exports.readCachedSourceFile = readCachedSourceFile;
exports.getMeterSource = getMeterSource;
exports.trimMeterSourceCache = trimMeterSourceCache;
exports.getMeterSourceCacheStatsForTest = getMeterSourceCacheStatsForTest;
exports.clearMeterSourceCacheForTest = clearMeterSourceCacheForTest;
exports.logDiagnostic = logDiagnostic;
exports.flushDiagnosticLogsForTest = flushDiagnosticLogsForTest;
exports.attachSessionCsrfCapture = attachSessionCsrfCapture;
exports.recordCapturedCsrfToken = recordCapturedCsrfToken;
exports.getCapturedCsrfToken = getCapturedCsrfToken;
exports.clearCapturedCsrfToken = clearCapturedCsrfToken;
exports.buildSenderOriginAuthOptions = buildSenderOriginAuthOptions;
exports.translateMenuTemplate = translateMenuTemplate;
exports.installNativeMenuTranslation = installNativeMenuTranslation;
exports.hexToWin32ColorRef = hexToWin32ColorRef;
exports.parseNativeWindowHandleId = parseNativeWindowHandleId;
exports.syncNativeThemeSourceForHost = syncNativeThemeSourceForHost;
exports.syncWin11WindowFrameBorder = syncWin11WindowFrameBorder;
exports.resetWin11DwmHelperStateForTest = resetWin11DwmHelperStateForTest;
exports.resolveTargetWindow = resolveTargetWindow;
exports.createWindowDragController = createWindowDragController;
exports.IN_PAGE_NAV_ALIVE_COOLDOWN_MS = IN_PAGE_NAV_ALIVE_COOLDOWN_MS;
exports.IN_PAGE_SKIP_PROBE_COOLDOWN_MS = IN_PAGE_SKIP_PROBE_COOLDOWN_MS;
exports.IN_PAGE_IDLE_PROBE_DEFER_MS = IN_PAGE_IDLE_PROBE_DEFER_MS;
exports.SOFT_EVENT_ALIVE_COOLDOWN_MS = SOFT_EVENT_ALIVE_COOLDOWN_MS;
exports.safeDiagnosticUrl = safeDiagnosticUrl;
exports.resetWebContentsAliveStateForTest = resetWebContentsAliveState;
exports.DEFAULT_PDF_RENDER_TIMEOUT_MS = DEFAULT_PDF_RENDER_TIMEOUT_MS;
exports.renderPdfBufferWithTimeout = renderPdfBufferWithTimeout;
exports.resolveRecordCallsAttributionOptions = resolveRecordCallsAttributionOptions;
