// =========================================================================
// 宿主传输层与能力抽象 (Host Transport & Capability Abstraction)
// 允许同一套渲染层运行于 Electron 桌面端 (IPC)、VS Code Webview (postMessage)
// 或标准 IDE/浏览器本地 HTTP+SSE 宿主，桌面端默认不修改宿主结构。
// =========================================================================

const DEFAULT_DESKTOP_HOST_CAPABILITIES = {
  embedMode: 'desktop-overlay',
  nativeTitlebar: true,
  nativeSettings: true,
  nextPrompt: true,
  asarInstall: true,
  chineseLocalization: true,
  proxyNoTun: true,
  scan: true,
  turnState: true,
  tokenHistory: true,
  sessionTimeline: true,
  quota: true,
  quotaLedger: true,
  recordCalls: true,
  quotaAutoStart: true,
  settings: true,
  launchCli: true,
  accounts: true,
  accountAutoSwitch: true,
  syncPricing: true,
  checkUpdate: true,
  applyUpdate: true,
  contextUnlock: true,
  enhance: true,
  rehydrate: true,
  visualExplain: true,
  visualExplainEnv: true,
  modules: true,
  restartHost: true,
  hotReload: true,
  hostGuard: true,
  hostTheme: true,
  hostInstallPath: true,
  exportSession: true,
  revealLocalFile: true,
  openLocalFile: true,
  openContextItem: true,
  workspaceFs: true,
  readWorkspaceFile: true,
  writeWorkspaceFile: true,
  composerDrafts: true,
  listSiblingMedia: true,
  readLocalMedia: true,
  openExternal: true,
  launcherControl: true,
  cloudCodeContextProxy: true,
  nativeMigration: true,
  pluginState: true,
  autoguard: true,
  workStepsTranslate: true,
  starBadge: true,
  communitySubmit: true
};

const HOST_TRANSPORT_ROUTE_CAPABILITY_MAP = {
  '/scan': 'scan',
  '/turn-state': 'turnState',
  '/token-history': 'tokenHistory',
  '/session-timeline': 'sessionTimeline',
  '/quota': 'quota',
  '/get-quota-ledger': 'quotaLedger',
  '/record-calls': 'recordCalls',
  '/quota-autostart-action': 'quotaAutoStart',
  '/record-task-quota': 'recordCalls',
  '/sync-daily-usage-compare': 'settings',
  '/get-settings': 'settings',
  '/save-settings': 'settings',
  '/star-badge-status': 'starBadge',
  '/star-badge-verify': 'starBadge',
  '/community-submit-status': 'communitySubmit',
  '/community-submit-issue': 'communitySubmit',
  '/community-submit-pr': 'communitySubmit',
  '/community-auth-start': 'communitySubmit',
  '/community-auth-poll': 'communitySubmit',
  '/community-auth-cancel': 'communitySubmit',
  '/community-auth-disconnect': 'communitySubmit',
  '/community-lounge-feed': 'communitySubmit',
  '/community-lounge-comment': 'communitySubmit',
  '/launch-cli': 'launchCli',
  '/accounts-overview': 'accounts',
  '/accounts-action': 'accounts',
  '/sync-pricing': 'syncPricing',
  '/check-update': 'checkUpdate',
  '/apply-update': 'applyUpdate',
  '/context-unlock-status': 'contextUnlock',
  '/context-unlock-apply': 'contextUnlock',
  '/context-unlock-restore': 'contextUnlock',
  '/enhance-status': 'enhance',
  '/enhance-apply': 'enhance',
  '/enhance-restore': 'enhance',
  '/restart-language-servers': 'enhance',
  '/rehydrate-status': 'rehydrate',
  '/rehydrate-apply': 'rehydrate',
  '/rehydrate-disable': 'rehydrate',
  '/rehydrate-restore': 'rehydrate',
  '/rehydrate-install-python': 'rehydrate',
  '/anti-silence-nudge-status': 'rehydrate',
  '/anti-silence-nudge-apply': 'rehydrate',
  '/anti-silence-nudge-disable': 'rehydrate',
  '/translate-work-steps': 'workStepsTranslate',
  '/sync-work-steps-rule': 'workStepsTranslate',
  '/visual-explain-config': 'visualExplain',
  '/visual-explain-env': 'visualExplainEnv',
  '/autoguard-status': 'autoguard',
  '/autoguard-apply': 'autoguard',
  '/autoguard-disable': 'autoguard',
  '/autoguard-restore': 'autoguard',
  '/modules-status': 'modules',
  '/toggle-module': 'modules',
  '/test-proxy': 'modules',
  '/restart-host': 'restartHost',
  '/predict-next-prompt': 'nextPrompt',
  '/export-session-meta': 'exportSession',
  '/export-session': 'exportSession',
  '/reveal-local-file': 'revealLocalFile',
  '/open-local-file': 'openLocalFile',
  '/probe-local-html': 'openLocalFile',
  '/open-context-item': 'openContextItem',
  '/workspace-fs': 'workspaceFs',
  '/read-workspace-file': 'readWorkspaceFile',
  '/write-workspace-file': 'writeWorkspaceFile',
  '/composer-drafts': 'composerDrafts',
  '/list-sibling-media': 'listSiblingMedia',
  '/read-local-media': 'readLocalMedia',
  '/connector-names': 'scan',
  '/personal-instructions': 'scan',
  '/project-memory': 'scan',
  '/context-env-inventory': 'scan',
  '/read-context-item': 'scan',
  '/reveal-context-item': 'scan',
  '/open-context-item': 'scan',
  '/open-external': 'openExternal',
  '/launcher-status': 'launcherControl',
  '/launcher-configure': 'launcherControl',
  '/launcher-relaunch': 'launcherControl',
  '/cloudcode-context-status': 'cloudCodeContextProxy',
  '/cloudcode-context-save': 'cloudCodeContextProxy',
  '/native-migration-status': 'nativeMigration',
  '/native-migration-restore-asar': 'nativeMigration',
  '/native-mount-mode': 'launcherControl',
  '/host-theme': 'hostTheme',
  '/host-install-path': 'hostInstallPath',
  '/host-guard-status': 'hostGuard',
  '/host-guard-action': 'hostGuard',
  '/plugin-state': 'pluginState'
};

function normalizeHostCapabilities(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_DESKTOP_HOST_CAPABILITIES };
  }
  return { ...DEFAULT_DESKTOP_HOST_CAPABILITIES, ...raw };
}

function getActiveHostTransport() {
  if (typeof globalThis === 'undefined') return null;
  const transport = globalThis.__AGContextMeterHostTransport;
  if (!transport || typeof transport !== 'object' || typeof transport.invoke !== 'function') {
    return null;
  }
  return transport;
}

function hasHostTransport() {
  return Boolean(getActiveHostTransport());
}

function getHostCapabilities() {
  const transport = getActiveHostTransport();
  const rawCaps = transport?.capabilities
    || (typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterHostCapabilities : null)
    || null;
  return normalizeHostCapabilities(rawCaps);
}

function isEmbeddedIdeHost() {
  if (!hasHostTransport()) return false;
  const caps = getHostCapabilities();
  return caps.embedMode === 'ide-panel' || caps.nativeSettings === false;
}

function hasHostTransportRoute(routePath) {
  if (!hasHostTransport()) return false;
  const cleanRoute = String(routePath || '').trim();
  if (!cleanRoute) return false;
  if (
    cleanRoute === '/runtime-info'
    || cleanRoute === '/ide-sessions'
    || cleanRoute === '/ide-status-summary'
    || cleanRoute === '/open-dashboard-browser'
  ) {
    const caps = getHostCapabilities();
    return cleanRoute === '/open-dashboard-browser' ? caps.openDashboardBrowser !== false : true;
  }
  const capKey = HOST_TRANSPORT_ROUTE_CAPABILITY_MAP[cleanRoute];
  if (!capKey) return true;
  return getHostCapabilities()[capKey] !== false;
}

const HOST_TRANSPORT_READONLY_ROUTES = new Set([
  '/scan',
  '/turn-state',
  '/token-history',
  '/session-timeline',
  '/quota',
  '/get-quota-ledger',
  '/get-settings',
  '/star-badge-status',
  '/community-submit-status',
  '/community-lounge-feed',
  '/accounts-overview',
  '/context-unlock-status',
  '/enhance-status',
  '/rehydrate-status',
  '/anti-silence-nudge-status',
  '/autoguard-status',
  '/modules-status',
  '/export-session-meta',
  '/connector-names',
  '/personal-instructions',
  '/project-memory',
  '/context-env-inventory',
  '/read-context-item',
  '/launcher-status',
  '/cloudcode-context-status',
  '/native-migration-status',
  '/host-theme',
  '/host-install-path',
  '/host-guard-status',
  '/plugin-state',
  '/runtime-info',
  '/ide-sessions',
  '/ide-status-summary'
]);

const HOST_TRANSPORT_MUTATING_BODY_FLAGS = [
  'force',
  'refresh',
  'forceRefresh',
  'bypassCache',
  'noCache'
];

const HOST_TRANSPORT_UUID_FALLBACK_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_TRANSPORT_NON_COALESCABLE_SETTINGS_KEYS = new Set([
  'clearPlan',
  'customPlan',
  'quotaAutoStartPatch',
  'quotaAutoStart',
  'clearContextPreference',
  'clearContextPreferences',
  'contextPreference',
  'contextScopeMode',
  'contextUnifiedPreference',
  'customInstallPath',
  'webhookNotification',
  'sessionStatusMap',
  'starBadge',
  'saveSeq',
  'settingsPath',
  'targetDir',
  'agDir',
  'stateDir',
  'account',
  'email'
]);
const hostTransportInFlightByInstance = new WeakMap();
const hostTransportSettingsCoalescerByInstance = new WeakMap();
const hostTransportSingleFlightStats = {
  dedupedHits: 0,
  inFlightCreations: 0,
  bypassedRequests: 0,
  coalescedSettingsPatches: 0,
  abortedCalls: 0,
  timedOutCalls: 0,
  activeTimers: 0
};

function getHostTransportInFlightMap(transport) {
  let map = hostTransportInFlightByInstance.get(transport);
  if (!map) {
    map = new Map();
    hostTransportInFlightByInstance.set(transport, map);
  }
  return map;
}

function getHostTransportSettingsCoalescer(transport) {
  let state = hostTransportSettingsCoalescerByInstance.get(transport);
  if (!state) {
    state = {
      inFlight: false,
      queuedPatch: null,
      queuedWaiters: []
    };
    hostTransportSettingsCoalescerByInstance.set(transport, state);
  }
  return state;
}

function isPlainCoalescableSettingsPatch(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const keys = Object.keys(payload);
  if (keys.length === 0) return false;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (HOST_TRANSPORT_NON_COALESCABLE_SETTINGS_KEYS.has(k)) return false;
    if (k === 'uiPreferences') {
      const ui = payload.uiPreferences;
      if (!ui || typeof ui !== 'object' || Array.isArray(ui)) return false;
      if (
        Object.prototype.hasOwnProperty.call(ui, 'quotaAutoStart')
        || Object.prototype.hasOwnProperty.call(ui, 'webhookNotification')
        || Object.prototype.hasOwnProperty.call(ui, 'sessionStatusMap')
        || Object.prototype.hasOwnProperty.call(ui, 'starBadge')
      ) {
        return false;
      }
    }
  }
  return true;
}

function mergePlainSettingsPatchPayloads(basePatch, nextPatch) {
  const merged = { ...(basePatch || {}), ...(nextPatch || {}) };
  if (
    basePatch?.uiPreferences && typeof basePatch.uiPreferences === 'object' && !Array.isArray(basePatch.uiPreferences)
    && nextPatch?.uiPreferences && typeof nextPatch.uiPreferences === 'object' && !Array.isArray(nextPatch.uiPreferences)
  ) {
    merged.uiPreferences = { ...basePatch.uiPreferences, ...nextPatch.uiPreferences };
  } else if (nextPatch?.uiPreferences && typeof nextPatch.uiPreferences === 'object' && !Array.isArray(nextPatch.uiPreferences)) {
    merged.uiPreferences = { ...nextPatch.uiPreferences };
  } else if (basePatch?.uiPreferences && typeof basePatch.uiPreferences === 'object' && !Array.isArray(basePatch.uiPreferences)) {
    merged.uiPreferences = { ...basePatch.uiPreferences };
  }
  return merged;
}

function invalidateHostTransportInFlightByPrefix(transport, routePrefix) {
  const map = hostTransportInFlightByInstance.get(transport);
  if (!map || map.size === 0) return 0;
  const prefix = `${routePrefix}::`;
  let removed = 0;
  for (const key of Array.from(map.keys())) {
    if (key.startsWith(prefix)) {
      map.delete(key);
      removed += 1;
    }
  }
  return removed;
}

function invokeCoalescedSettingsPatch(transport, cleanRoute, payload, callOpts) {
  const state = getHostTransportSettingsCoalescer(transport);
  const dispatchNow = (patchToSend, waiters) => {
    state.inFlight = true;
    invalidateHostTransportInFlightByPrefix(transport, '/get-settings');
    let p;
    try {
      p = Promise.resolve(transport.invoke(cleanRoute, patchToSend, callOpts));
    } catch (syncErr) {
      p = Promise.reject(syncErr);
    }
    p.then(
      (res) => {
        for (let i = 0; i < waiters.length; i++) waiters[i].resolve(res);
      },
      (err) => {
        for (let i = 0; i < waiters.length; i++) waiters[i].reject(err);
      }
    ).finally(() => {
      const nextPatch = state.queuedPatch;
      const nextWaiters = state.queuedWaiters;
      if (nextPatch && nextWaiters.length > 0) {
        state.queuedPatch = null;
        state.queuedWaiters = [];
        dispatchNow(nextPatch, nextWaiters);
      } else {
        state.inFlight = false;
      }
    });
  };

  return new Promise((resolve, reject) => {
    const waiter = { resolve, reject };
    if (!state.inFlight) {
      dispatchNow(mergePlainSettingsPatchPayloads(null, payload), [waiter]);
      return;
    }
    hostTransportSingleFlightStats.coalescedSettingsPatches += 1;
    state.queuedPatch = mergePlainSettingsPatchPayloads(state.queuedPatch, payload);
    state.queuedWaiters.push(waiter);
  });
}

function stableSerializeHostPayload(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return 'null';
  const t = typeof value;
  if (t === 'boolean' || t === 'number') {
    return Number.isFinite(value) || t === 'boolean' ? JSON.stringify(value) : 'null';
  }
  if (t === 'string') return JSON.stringify(value);
  if (t === 'function' || t === 'symbol' || t === 'bigint') return null;
  if (typeof value === 'object') {
    if (seen.has(value)) return null;
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        const items = [];
        for (let i = 0; i < value.length; i++) {
          const itemStr = stableSerializeHostPayload(value[i], seen);
          if (itemStr === null) return null;
          items.push(itemStr);
        }
        return `[${items.join(',')}]`;
      }
      if (value instanceof Date) {
        return JSON.stringify(value.toISOString());
      }
      const keys = Object.keys(value).sort();
      const parts = [];
      for (const k of keys) {
        const v = value[k];
        if (v === undefined) continue;
        const valStr = stableSerializeHostPayload(v, seen);
        if (valStr === null) return null;
        parts.push(`${JSON.stringify(k)}:${valStr}`);
      }
      return `{${parts.join(',')}}`;
    } finally {
      seen.delete(value);
    }
  }
  return null;
}

function serializeHostTransportSignature(routePath, body = {}) {
  const cleanRoute = String(routePath || '').trim();
  if (!cleanRoute) return null;
  const normalizedBody = body && typeof body === 'object' ? body : {};
  const bodySig = stableSerializeHostPayload(normalizedBody);
  if (bodySig === null) return null;
  return `${cleanRoute}::${bodySig}`;
}

function isHostTransportReadOnlyRequest(routePath, body = {}, opts = {}) {
  const cleanRoute = String(routePath || '').trim();
  if (!cleanRoute) return false;
  const o = opts && typeof opts === 'object' ? opts : {};
  if (o.singleFlight === false || o.bypassSingleFlight === true || o.noDedup === true) {
    return false;
  }
  if (typeof o.method === 'string' && o.method.trim() && o.method.trim().toUpperCase() !== 'GET' && !HOST_TRANSPORT_READONLY_ROUTES.has(cleanRoute)) {
    return false;
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const flag of HOST_TRANSPORT_MUTATING_BODY_FLAGS) {
      if (body[flag] === true) return false;
    }
    if (typeof body.action === 'string' && body.action.trim()) return false;
    if (typeof body.mutation === 'string' && body.mutation.trim()) return false;
    if (body.write === true || body.mutate === true) return false;
  }
  if (HOST_TRANSPORT_READONLY_ROUTES.has(cleanRoute)) {
    return true;
  }
  return o.readOnly === true && !Object.prototype.hasOwnProperty.call(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP, cleanRoute);
}

function createHostTransportAbortError(message = 'HOST_TRANSPORT_ABORTED') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'ABORT_ERR';
  return err;
}

function createHostTransportTimeoutError(routePath, timeoutMs) {
  const err = new Error(`HOST_TRANSPORT_TIMEOUT (${routePath}, ${timeoutMs}ms)`);
  err.name = 'TimeoutError';
  err.code = 'ETIMEDOUT';
  err.timeoutMs = timeoutMs;
  err.route = routePath;
  return err;
}

function awaitHostTransportWithGuards(workPromise, cleanRoute, opts = {}, onCallerCancel = null) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const signal = o.signal || null;
  const timeoutMs = Number.isFinite(Number(o.timeoutMs)) && Number(o.timeoutMs) > 0 ? Number(o.timeoutMs) : 0;
  const setTimer = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
  const clearTimer = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;

  if (signal && signal.aborted) {
    hostTransportSingleFlightStats.abortedCalls += 1;
    if (typeof onCallerCancel === 'function') {
      try { onCallerCancel('abort'); } catch { }
    }
    return Promise.reject(createHostTransportAbortError());
  }
  if (!signal && timeoutMs <= 0) {
    return workPromise;
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timerId = null;

    const cleanup = () => {
      if (timerId !== null) {
        try { clearTimer(timerId); } catch { }
        timerId = null;
        hostTransportSingleFlightStats.activeTimers = Math.max(0, hostTransportSingleFlightStats.activeTimers - 1);
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        try { signal.removeEventListener('abort', onAbort); } catch { }
      }
    };

    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };

    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      if (settled) return;
      hostTransportSingleFlightStats.abortedCalls += 1;
      if (typeof onCallerCancel === 'function') {
        try { onCallerCancel('abort'); } catch { }
      }
      finishReject(createHostTransportAbortError());
    };

    if (signal && typeof signal.addEventListener === 'function') {
      try {
        signal.addEventListener('abort', onAbort, { once: true });
      } catch {
        signal.addEventListener('abort', onAbort);
      }
    }

    if (timeoutMs > 0) {
      hostTransportSingleFlightStats.activeTimers += 1;
      timerId = setTimer(() => {
        timerId = null;
        hostTransportSingleFlightStats.activeTimers = Math.max(0, hostTransportSingleFlightStats.activeTimers - 1);
        if (settled) return;
        hostTransportSingleFlightStats.timedOutCalls += 1;
        if (typeof onCallerCancel === 'function') {
          try { onCallerCancel('timeout'); } catch { }
        }
        finishReject(createHostTransportTimeoutError(cleanRoute, timeoutMs));
      }, timeoutMs);
    }

    Promise.resolve(workPromise).then(finishResolve, finishReject);
  });
}

function getHostTransportSingleFlightStats() {
  const transport = getActiveHostTransport();
  const inFlightSize = transport ? (hostTransportInFlightByInstance.get(transport)?.size || 0) : 0;
  return {
    ...hostTransportSingleFlightStats,
    inFlightSize
  };
}

function clearHostTransportInFlight(transportOverride = null) {
  const target = transportOverride || getActiveHostTransport();
  if (!target) return 0;
  const map = hostTransportInFlightByInstance.get(target);
  if (!map) return 0;
  const count = map.size;
  for (const entry of map.values()) {
    try { entry.abortController?.abort?.(); } catch { }
  }
  map.clear();
  return count;
}

async function invokeHostTransport(routePath, body = {}, opts = {}) {
  const transport = getActiveHostTransport();
  if (!transport) {
    throw new Error('HOST_TRANSPORT_UNAVAILABLE');
  }
  const cleanRoute = String(routePath || '').trim();
  if (!hasHostTransportRoute(cleanRoute)) {
    return {
      ok: false,
      supported: false,
      code: 'UNSUPPORTED_IN_IDE_HOST',
      route: cleanRoute,
      error: '当前 IDE 宿主模式不支持该桌面端专属功能'
    };
  }
  const payload = body || {};
  const callOpts = opts && typeof opts === 'object' ? opts : {};

  if (callOpts.signal && callOpts.signal.aborted) {
    hostTransportSingleFlightStats.abortedCalls += 1;
    throw createHostTransportAbortError();
  }

  const readOnlyEligible = isHostTransportReadOnlyRequest(cleanRoute, payload, callOpts);
  const sigKey = readOnlyEligible ? serializeHostTransportSignature(cleanRoute, payload) : null;

  if (!sigKey) {
    hostTransportSingleFlightStats.bypassedRequests += 1;
    if (cleanRoute === '/save-settings') {
      invalidateHostTransportInFlightByPrefix(transport, '/get-settings');
    }
    const hasSignalGuard = Boolean(callOpts.signal);
    const hasTimeoutGuard = Number.isFinite(Number(callOpts.timeoutMs)) && Number(callOpts.timeoutMs) > 0;
    // 无取消/超时守卫的普通设置补丁：若显式开启 coalesceSettingsPatch 则启用零延迟单飞衔接，否则零额外对象开销直通
    if (!hasSignalGuard && !hasTimeoutGuard) {
      if (
        cleanRoute === '/save-settings'
        && callOpts.coalesceSettingsPatch === true
        && isPlainCoalescableSettingsPatch(payload)
      ) {
        return await invokeCoalescedSettingsPatch(transport, cleanRoute, payload, callOpts);
      }
      return await Promise.resolve(transport.invoke(cleanRoute, payload, callOpts));
    }
    const localController = typeof AbortController === 'function' ? new AbortController() : null;
    const downstreamOpts = { ...callOpts };
    if (localController && !downstreamOpts.signal) {
      downstreamOpts.signal = localController.signal;
    }
    let rawPromise;
    try {
      rawPromise = Promise.resolve(transport.invoke(cleanRoute, payload, downstreamOpts));
    } catch (syncErr) {
      rawPromise = Promise.reject(syncErr);
    }
    return await awaitHostTransportWithGuards(rawPromise, cleanRoute, callOpts, () => {
      try { localController?.abort?.(); } catch { }
    });
  }

  const inFlightMap = getHostTransportInFlightMap(transport);
  let entry = inFlightMap.get(sigKey);
  if (entry) {
    hostTransportSingleFlightStats.dedupedHits += 1;
  } else {
    hostTransportSingleFlightStats.inFlightCreations += 1;
    const sharedController = typeof AbortController === 'function' ? new AbortController() : null;
    const baseOpts = { ...callOpts };
    delete baseOpts.signal;
    delete baseOpts.timeoutMs;
    delete baseOpts.setTimeout;
    delete baseOpts.clearTimeout;
    if (sharedController) {
      baseOpts.signal = sharedController.signal;
    }
    entry = {
      key: sigKey,
      abortController: sharedController,
      activeWaiters: 0,
      promise: null
    };
    let invokedPromise;
    try {
      invokedPromise = Promise.resolve(transport.invoke(cleanRoute, payload, baseOpts));
    } catch (syncErr) {
      invokedPromise = Promise.reject(syncErr);
    }
    const workPromise = invokedPromise.finally(() => {
      if (inFlightMap.get(sigKey) === entry) {
        inFlightMap.delete(sigKey);
      }
    });
    // 防止全部等待者提前取消后底层 Promise 拒绝产生未捕获异常
    workPromise.catch(() => { });
    entry.promise = workPromise;
    inFlightMap.set(sigKey, entry);
  }

  entry.activeWaiters += 1;
  let waiterReleased = false;
  const releaseWaiter = (wasCancelled) => {
    if (waiterReleased) return;
    waiterReleased = true;
    entry.activeWaiters = Math.max(0, entry.activeWaiters - 1);
    if (wasCancelled && entry.activeWaiters === 0) {
      if (inFlightMap.get(sigKey) === entry) {
        inFlightMap.delete(sigKey);
      }
      try { entry.abortController?.abort?.(); } catch { }
    }
  };

  try {
    return await awaitHostTransportWithGuards(entry.promise, cleanRoute, callOpts, () => {
      releaseWaiter(true);
    });
  } finally {
    releaseWaiter(false);
  }
}

function getHostTransportRouteOverride() {
  const transport = getActiveHostTransport();
  if (!transport || typeof transport.getActiveRoute !== 'function') {
    return null;
  }
  const uuidRe = typeof UUID_STRICT_RE !== 'undefined' ? UUID_STRICT_RE : HOST_TRANSPORT_UUID_FALLBACK_RE;
  try {
    const raw = transport.getActiveRoute();
    if (!raw) return null;
    if (typeof raw === 'string') {
      const id = raw.trim();
      return uuidRe.test(id) ? { activeId: id, panes: [id] } : null;
    }
    if (typeof raw === 'object') {
      const panes = [];
      const seen = new Set();
      const rawPanes = Array.isArray(raw.panes) ? raw.panes : [];
      for (const item of rawPanes) {
        const id = String(item || '').trim();
        const lower = id.toLowerCase();
        if (uuidRe.test(id) && !seen.has(lower)) {
          seen.add(lower);
          panes.push(id);
        }
      }
      const activeRaw = typeof raw.activeId === 'string' ? raw.activeId.trim() : '';
      let activeId = null;
      if (uuidRe.test(activeRaw)) {
        activeId = panes.find(p => p.toLowerCase() === activeRaw.toLowerCase()) || activeRaw;
        if (!seen.has(activeRaw.toLowerCase())) {
          panes.unshift(activeId);
        }
      } else {
        activeId = panes[0] || null;
      }
      if (!activeId && panes.length === 0) return null;
      return { activeId, panes };
    }
  } catch { }
  return null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_DESKTOP_HOST_CAPABILITIES,
    HOST_TRANSPORT_ROUTE_CAPABILITY_MAP,
    HOST_TRANSPORT_READONLY_ROUTES,
    normalizeHostCapabilities,
    getActiveHostTransport,
    hasHostTransport,
    getHostCapabilities,
    isEmbeddedIdeHost,
    hasHostTransportRoute,
    isHostTransportReadOnlyRequest,
    isPlainCoalescableSettingsPatch,
    mergePlainSettingsPatchPayloads,
    serializeHostTransportSignature,
    getHostTransportSingleFlightStats,
    clearHostTransportInFlight,
    invokeHostTransport,
    getHostTransportRouteOverride
  };
}
