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
  modules: true,
  restartHost: true,
  hotReload: true,
  hostGuard: true,
  hostTheme: true,
  hostInstallPath: true,
  exportSession: true,
  revealLocalFile: true,
  openExternal: true,
  launcherControl: true,
  cloudCodeContextProxy: true,
  nativeMigration: true,
  pluginState: true,
  autoguard: true,
  workStepsTranslate: true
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
  return await transport.invoke(cleanRoute, body || {}, opts || {});
}

function getHostTransportRouteOverride() {
  const transport = getActiveHostTransport();
  if (!transport || typeof transport.getActiveRoute !== 'function') {
    return null;
  }
  try {
    const raw = transport.getActiveRoute();
    if (!raw) return null;
    if (typeof raw === 'string') {
      const id = raw.trim();
      return UUID_STRICT_RE.test(id) ? { activeId: id, panes: [id] } : null;
    }
    if (typeof raw === 'object') {
      const panes = [];
      const seen = new Set();
      const rawPanes = Array.isArray(raw.panes) ? raw.panes : [];
      for (const item of rawPanes) {
        const id = String(item || '').trim();
        const lower = id.toLowerCase();
        if (UUID_STRICT_RE.test(id) && !seen.has(lower)) {
          seen.add(lower);
          panes.push(id);
        }
      }
      const activeRaw = typeof raw.activeId === 'string' ? raw.activeId.trim() : '';
      let activeId = null;
      if (UUID_STRICT_RE.test(activeRaw)) {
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
