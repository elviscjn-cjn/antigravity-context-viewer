'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { resolveVscodeLang, t, loadPanelLocaleBundle } = require('./i18n');
const { formatStatusBarState, applyStatusBarState, resetStatusBarCommitCache } = require('./status-bar');
const { buildWebviewHtml } = require('./webview-html');

const VIEW_TYPE_SIDEBAR = 'antigravityContextViewer.sidebarView';
const VIEW_TYPE_PANEL = 'antigravityContextViewer.panel';
const STATE_KEY_PINNED_SESSION = 'antigravityContextViewer.pinnedSessionId';
const STATE_KEY_LAST_PANEL = 'antigravityContextViewer.lastPanel';

function resolveRuntimeDir(baseDir = __dirname) {
  const packagedRuntime = path.join(baseDir, 'runtime');
  if (fs.existsSync(path.join(packagedRuntime, 'ide-bridge.js'))) {
    return packagedRuntime;
  }
  const repoLibRuntime = path.resolve(baseDir, '..', '..', 'lib');
  if (fs.existsSync(path.join(repoLibRuntime, 'ide-bridge.js'))) {
    return repoLibRuntime;
  }
  return path.resolve(baseDir, '..', '..');
}

function getWorkspacePath(vscodeApi) {
  const folders = vscodeApi?.workspace?.workspaceFolders;
  if (Array.isArray(folders) && folders.length > 0) {
    return folders[0]?.uri?.fsPath || null;
  }
  return null;
}

function getVscodeLanguage(vscodeApi) {
  return resolveVscodeLang(vscodeApi?.env?.language || 'en');
}

function readConfiguration(vscodeApi) {
  const cfg = vscodeApi?.workspace?.getConfiguration?.('antigravityContextViewer');
  const get = (key, fallback) => (cfg && typeof cfg.get === 'function' ? cfg.get(key, fallback) : fallback);
  const refreshIntervalMs = Math.max(2000, Number(get('refreshIntervalMs', 5000)) || 5000);
  const showStatusBar = get('showStatusBar', true) !== false;
  const defaultPanel = ['context', 'quota', 'tokens'].includes(get('defaultPanel', 'context'))
    ? get('defaultPanel', 'context')
    : 'context';
  const lowQuotaThresholdPct = Math.min(90, Math.max(1, Number(get('lowQuotaThresholdPct', 20)) || 20));
  return { refreshIntervalMs, showStatusBar, defaultPanel, lowQuotaThresholdPct };
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
  } catch { }
  return false;
}

function writeFileAtomicUtf8(targetPath, content) {
  const resolvedPath = path.resolve(targetPath);
  const dir = path.dirname(resolvedPath);
  const base = path.basename(resolvedPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, resolvedPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch { }
    throw err;
  }
}

function formatAccountQuotaDetail(acc) {
  const names = {
    shared_gemini_main: 'Gemini',
    shared_3p_pool: 'Claude/3P'
  };
  const parts = [];
  for (const p of (acc?.quotaSnapshot?.pools || [])) {
    if (!p || p.noPermission || !names[p.poolKey]) continue;
    const buckets = Array.isArray(p.buckets) ? p.buckets.filter(Boolean) : [];
    const b5h = buckets.find(b => b.windowKey === '5h' || b.windowShort === '5h');
    const b7d = buckets.find(b => b.windowKey === 'weekly' || b.windowShort === '7d');
    const fmt = b => {
      if (!b) return '';
      if (b.percentText && b.percentText !== '未知') return b.percentText;
      if (b.remainingFraction != null && Number.isFinite(Number(b.remainingFraction))) {
        return `${Math.round(Number(b.remainingFraction) * 100)}%`;
      }
      return '';
    };
    const s5 = fmt(b5h);
    const s7 = fmt(b7d);
    if (s5 && s7) parts.push(`${names[p.poolKey]}: 5h ${s5} / 7d ${s7}`);
    else if (s5 || s7) parts.push(`${names[p.poolKey]}: ${s5 || s7}`);
    else if (p.percentText && p.percentText !== '未知') parts.push(`${names[p.poolKey]}: ${p.percentText}`);
  }
  return parts.join(' | ');
}

function formatAccountLoginMode(acc, lang) {
  if (!acc?.hasRefreshToken) return t(lang, 'account.modeNoCred');
  if (acc.authInvalid) return t(lang, 'account.modeReauth');
  if (acc.source === 'oauth_login') return t(lang, 'account.modeOAuth');
  return t(lang, 'account.modeImported');
}

function createExtensionController(vscodeApi, options = {}) {
  const extensionDir = options.extensionDir || __dirname;
  const runtimeDir = options.runtimeDir || resolveRuntimeDir(extensionDir);
  const ideBridgeMod = options.ideBridgeModule || require(path.join(runtimeDir, 'ide-bridge.js'));
  const { createIdeBridge, IDE_BRIDGE_CAPABILITIES } = ideBridgeMod;
  const timers = {
    setInterval: options.timers?.setInterval || setInterval,
    clearInterval: options.timers?.clearInterval || clearInterval,
    setTimeout: options.timers?.setTimeout || setTimeout,
    clearTimeout: options.timers?.clearTimeout || clearTimeout
  };
  const pkgVersion = (() => {
    try {
      return String(JSON.parse(fs.readFileSync(path.join(extensionDir, 'package.json'), 'utf8')).version || '').trim();
    } catch {
      return '';
    }
  })();
  const reloadDelayMs = Number.isFinite(Number(options.reloadDelayMs))
    ? Math.max(0, Number(options.reloadDelayMs))
    : 0;

  const lang = () => getVscodeLanguage(vscodeApi);
  const pendingTimeouts = new Set();

  function scheduleTimeout(fn, ms) {
    if (disposed) return null;
    let id = null;
    id = timers.setTimeout(() => {
      pendingTimeouts.delete(id);
      if (!disposed) fn();
    }, ms);
    if (id !== null && id !== undefined) {
      pendingTimeouts.add(id);
      if (typeof id.unref === 'function') id.unref();
    }
    return id;
  }

  function clearAllTimeouts() {
    for (const id of Array.from(pendingTimeouts)) {
      try { timers.clearTimeout(id); } catch { }
    }
    pendingTimeouts.clear();
  }

  const openExternalUrl = async (rawUrl) => {
    if (!isAllowedExternalUrl(rawUrl)) return false;
    try {
      return Boolean(await vscodeApi.env?.openExternal?.(vscodeApi.Uri.parse(rawUrl)));
    } catch {
      return false;
    }
  };

  const openContextItemInEditor = async (realPath) => {
    if (!realPath || typeof vscodeApi.workspace?.openTextDocument !== 'function') {
      return false;
    }
    try {
      const uri = vscodeApi.Uri?.file ? vscodeApi.Uri.file(realPath) : realPath;
      const doc = await vscodeApi.workspace.openTextDocument(uri);
      if (typeof vscodeApi.window?.showTextDocument === 'function') {
        await vscodeApi.window.showTextDocument(doc, { preview: false });
      }
      return true;
    } catch (err) {
      vscodeApi.window?.showErrorMessage?.(t(lang(), 'file.openFailed', { err: err?.message || String(err || '') }));
      return false;
    }
  };

  const confirmAccountSwitch = async ({ email, activeEmail }) => {
    const curLang = lang();
    const activeNote = activeEmail ? t(curLang, 'account.switchActiveNote', { activeEmail }) : '';
    const message = t(curLang, 'account.switchConfirmMsg', { email, activeNote });
    const confirmBtn = t(curLang, 'account.switchConfirmBtn');
    const picked = await vscodeApi.window?.showWarningMessage?.(
      message,
      { modal: true },
      confirmBtn
    );
    return picked === confirmBtn;
  };

  const restartHost = async () => {
    const curLang = lang();
    if (typeof vscodeApi.commands?.executeCommand !== 'function') {
      return { ok: false, supported: false, error: t(curLang, 'account.reloadUnavailable') };
    }
    if (reloadDelayMs > 0) {
      await new Promise(resolve => {
        scheduleTimeout(resolve, reloadDelayMs);
      });
    }
    try {
      await vscodeApi.commands.executeCommand('workbench.action.reloadWindow');
      return { ok: true, supported: true };
    } catch (err) {
      return {
        ok: false,
        supported: true,
        error: t(curLang, 'account.reloadFailed', { err: err?.message || String(err || '') })
      };
    }
  };

  const bridge = options.bridge || createIdeBridge({
    workspacePath: getWorkspacePath(vscodeApi),
    preferredHostKind: 'vscode',
    strictWorkspaceIsolation: true,
    openExternal: openExternalUrl,
    openContextItem: openContextItemInEditor,
    confirmAccountSwitch,
    restartHost
  });

  let workspaceState = null;
  let pinnedSessionId = null;
  let lastPanel = null;
  let lastSessionsPayload = {
    connected: false,
    sessions: [],
    activeSessionId: null,
    workspaceUnmatched: false,
    noWorkspaceFolder: false
  };
  let sidebarView = null;
  let editorPanel = null;
  let sidebarDisposables = [];
  let editorPanelDisposables = [];
  const registeredDisposables = new Set();
  const readyWebviews = new WeakSet();
  let sidebarPendingSessionsDirty = false;
  let sidebarPendingPanel = null;
  let sidebarPendingRefresh = false;
  let editorPanelPendingSessionsDirty = false;
  let editorPanelPendingPanel = null;
  let editorPanelPendingRefresh = false;
  let skippedHiddenPosts = 0;
  let flushedVisiblePosts = 0;
  let statusBarUpdatedCount = 0;
  let statusBarSkippedCount = 0;
  let currentPollingIntervalMs = 0;
  let refreshTimer = null;
  let refreshInFlight = null;
  let refreshMutationEpoch = 0;
  let inFlightRefreshEpoch = -1;
  let pendingRefreshRequested = false;
  let pendingRefreshForce = false;
  let pendingRefreshWaiter = null;
  let resolvePendingRefreshWaiter = null;
  let disposed = false;

  function ensurePendingRefreshWaiter() {
    if (!pendingRefreshWaiter) {
      pendingRefreshWaiter = new Promise(resolve => {
        resolvePendingRefreshWaiter = resolve;
      });
    }
    return pendingRefreshWaiter;
  }

  function bumpRefreshMutationEpoch() {
    refreshMutationEpoch += 1;
    if (refreshInFlight) {
      pendingRefreshRequested = true;
    }
  }

  const hiddenRefreshMultiplier = Number.isFinite(Number(options.hiddenRefreshMultiplier))
    ? Math.max(1, Number(options.hiddenRefreshMultiplier))
    : 3;

  const outputChannel = typeof vscodeApi.window?.createOutputChannel === 'function'
    ? vscodeApi.window.createOutputChannel('Antigravity Context Viewer')
    : null;

  function logDiag(msg) {
    try { outputChannel?.appendLine?.(`[${new Date().toISOString()}] ${String(msg)}`); } catch { }
  }

  const statusBarItem = vscodeApi.window.createStatusBarItem(
    vscodeApi.StatusBarAlignment?.Right ?? 2,
    100
  );
  statusBarItem.command = 'antigravityContextViewer.openDashboard';

  function trackDisposable(disp, subs) {
    if (!disp) return;
    registeredDisposables.add(disp);
    if (Array.isArray(subs)) subs.push(disp);
  }

  function disposeList(list) {
    while (list.length > 0) {
      const d = list.pop();
      try { d?.dispose?.(); } catch { }
    }
  }

  function commitStatusBar(state, visible) {
    const res = applyStatusBarState(statusBarItem, state, {
      visible,
      ThemeColor: vscodeApi.ThemeColor
    });
    if (res.updated) statusBarUpdatedCount += 1;
    else if (visible) statusBarSkippedCount += 1;
    return res;
  }

  function isSidebarVisible() {
    return Boolean(sidebarView?.webview && sidebarView.visible !== false);
  }

  function isEditorPanelVisible() {
    return Boolean(editorPanel?.webview && editorPanel.visible !== false);
  }

  function isBackgroundFolded() {
    const sidebarFolded = Boolean(sidebarView?.webview && sidebarView.visible === false);
    const panelVisible = isEditorPanelVisible();
    return sidebarFolded && !panelVisible;
  }

  function computeEffectivePollingIntervalMs(cfg) {
    const baseMs = cfg.refreshIntervalMs;
    if (isBackgroundFolded()) {
      return Math.max(baseMs * hiddenRefreshMultiplier, 15000);
    }
    return baseMs;
  }

  function persistWorkspaceState() {
    if (!workspaceState || typeof workspaceState.update !== 'function') return;
    try {
      void workspaceState.update(STATE_KEY_PINNED_SESSION, pinnedSessionId || null);
      if (lastPanel) {
        void workspaceState.update(STATE_KEY_LAST_PANEL, lastPanel);
      }
    } catch { }
  }

  function getEffectiveSessionId() {
    return pinnedSessionId || lastSessionsPayload.activeSessionId || null;
  }

  function buildSessionsMessage() {
    return {
      type: 'sessions-update',
      connected: Boolean(lastSessionsPayload.connected),
      sessions: lastSessionsPayload.sessions || [],
      activeSessionId: getEffectiveSessionId(),
      pinnedSessionId,
      workspaceUnmatched: Boolean(lastSessionsPayload.workspaceUnmatched),
      noWorkspaceFolder: Boolean(lastSessionsPayload.noWorkspaceFolder)
    };
  }

  function postSessionsToWebviews() {
    const canPostSidebar = isSidebarVisible();
    const canPostPanel = isEditorPanelVisible();

    if (sidebarView?.webview && !canPostSidebar) {
      sidebarPendingSessionsDirty = true;
      skippedHiddenPosts += 1;
    }
    if (editorPanel?.webview && !canPostPanel) {
      editorPanelPendingSessionsDirty = true;
      skippedHiddenPosts += 1;
    }
    if (!canPostSidebar && !canPostPanel) return;

    const msg = buildSessionsMessage();
    if (canPostSidebar) {
      sidebarPendingSessionsDirty = false;
      try { sidebarView.webview.postMessage(msg); } catch { }
    }
    if (canPostPanel) {
      editorPanelPendingSessionsDirty = false;
      try { editorPanel.webview.postMessage(msg); } catch { }
    }
  }

  function postRefreshToWebviews() {
    if (sidebarView?.webview) {
      if (isSidebarVisible()) {
        sidebarPendingRefresh = false;
        try { sidebarView.webview.postMessage({ type: 'refresh' }); } catch { }
      } else {
        sidebarPendingRefresh = true;
        skippedHiddenPosts += 1;
      }
    }
    if (editorPanel?.webview) {
      if (isEditorPanelVisible()) {
        editorPanelPendingRefresh = false;
        try { editorPanel.webview.postMessage({ type: 'refresh' }); } catch { }
      } else {
        editorPanelPendingRefresh = true;
        skippedHiddenPosts += 1;
      }
    }
  }

  function flushPendingSidebarMessages(webviewView) {
    if (!webviewView?.webview || webviewView.visible === false) return;
    if (sidebarPendingSessionsDirty) {
      sidebarPendingSessionsDirty = false;
      flushedVisiblePosts += 1;
      try { webviewView.webview.postMessage(buildSessionsMessage()); } catch { }
    }
    const targetPanel = sidebarPendingPanel || lastPanel || readConfiguration(vscodeApi).defaultPanel;
    const msgType = sidebarPendingPanel ? 'show-panel' : 'ensure-panel';
    sidebarPendingPanel = null;
    try {
      webviewView.webview.postMessage({
        type: msgType,
        panel: targetPanel
      });
    } catch { }
    if (sidebarPendingRefresh) {
      sidebarPendingRefresh = false;
      flushedVisiblePosts += 1;
      try { webviewView.webview.postMessage({ type: 'refresh' }); } catch { }
    }
  }

  function flushPendingEditorPanelMessages(panel) {
    if (!panel?.webview || panel.visible === false) return;
    if (editorPanelPendingSessionsDirty) {
      editorPanelPendingSessionsDirty = false;
      flushedVisiblePosts += 1;
      try { panel.webview.postMessage(buildSessionsMessage()); } catch { }
    }
    if (editorPanelPendingPanel) {
      const targetPanel = editorPanelPendingPanel;
      editorPanelPendingPanel = null;
      flushedVisiblePosts += 1;
      try { panel.webview.postMessage({ type: 'show-panel', panel: targetPanel }); } catch { }
    }
    if (editorPanelPendingRefresh) {
      editorPanelPendingRefresh = false;
      flushedVisiblePosts += 1;
      try { panel.webview.postMessage({ type: 'refresh' }); } catch { }
    }
  }

  function loadCachedPanelLocaleBundle(rawLang) {
    return loadPanelLocaleBundle(rawLang, runtimeDir);
  }

  function renderWebviewContent(webview, viewMode = 'sidebar') {
    readyWebviews.delete(webview);
    const nonce = crypto.randomBytes(16).toString('hex');
    const fileUri = filePath => webview.asWebviewUri(vscodeApi.Uri.file(filePath)).toString();
    const coreUri = fileUri(path.join(runtimeDir, 'meter-core.js'));
    const ideRendererPath = path.join(runtimeDir, 'meter-renderer-ide.js');
    const rendererPath = fs.existsSync(ideRendererPath)
      ? ideRendererPath
      : path.join(runtimeDir, 'meter-renderer.js');
    const rendererUri = fileUri(rendererPath);
    const bootstrapUri = fileUri(path.join(extensionDir, 'webview-bootstrap.js'));
    const cfg = readConfiguration(vscodeApi);
    const curLang = lang();
    const preloadedBundle = loadCachedPanelLocaleBundle(curLang);
    const preloadedPanelLocales = preloadedBundle ? { [curLang]: preloadedBundle } : null;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscodeApi.Uri.file(extensionDir),
        vscodeApi.Uri.file(runtimeDir)
      ]
    };

    webview.html = buildWebviewHtml({
      cspSource: webview.cspSource || "'self'",
      coreUri,
      bootstrapUri,
      rendererUri,
      nonce,
      lang: curLang,
      preloadedPanelLocales,
      bootConfig: {
        version: pkgVersion,
        viewMode,
        lang: curLang,
        defaultPanel: lastPanel || cfg.defaultPanel,
        capabilities: bridge.capabilities || IDE_BRIDGE_CAPABILITIES,
        connected: Boolean(lastSessionsPayload.connected),
        initialSessions: lastSessionsPayload.sessions || [],
        activeSessionId: getEffectiveSessionId(),
        pinnedSessionId,
        workspaceUnmatched: Boolean(lastSessionsPayload.workspaceUnmatched),
        noWorkspaceFolder: Boolean(lastSessionsPayload.noWorkspaceFolder)
      }
    });
  }

  function wireWebviewMessages(webview, disposablesTarget = []) {
    let panelDisposed = false;
    disposablesTarget.push({
      dispose() {
        panelDisposed = true;
      }
    });
    const isWebviewAlive = () => !disposed && !panelDisposed;
    const safePostMessage = async payload => {
      if (!isWebviewAlive()) return false;
      try {
        return await webview.postMessage(payload);
      } catch {
        return false;
      }
    };
    const disp = webview.onDidReceiveMessage(async msg => {
      if (!isWebviewAlive() || !msg || typeof msg !== 'object') return;
      if (msg.type === 'bridge-invoke' && msg.reqId) {
        try {
          const body = msg.body && typeof msg.body === 'object' ? { ...msg.body } : {};
          if (msg.route === '/context-env-inventory' && body.workspacePath === undefined) {
            body.workspacePath = getWorkspacePath(vscodeApi);
          }
          const result = await bridge.dispatch(msg.route, body);
          if (!isWebviewAlive()) return;
          await safePostMessage({ type: 'bridge-result', reqId: msg.reqId, result });
        } catch (err) {
          if (!isWebviewAlive()) return;
          await safePostMessage({
            type: 'bridge-result',
            reqId: msg.reqId,
            error: err?.message || String(err || 'Bridge invocation failed')
          });
        }
        return;
      }
      if (msg.type === 'load-panel-locale' && msg.reqId) {
        const bundle = loadCachedPanelLocaleBundle(msg.lang);
        if (!isWebviewAlive()) return;
        await safePostMessage({
          type: 'bridge-result',
          reqId: msg.reqId,
          result: { ok: Boolean(bundle), lang: msg.lang, bundle: bundle || null }
        });
        return;
      }
      if (msg.type === 'webview-ready') {
        readyWebviews.add(webview);
        await safePostMessage(buildSessionsMessage());
        await safePostMessage({
          type: 'show-panel',
          panel: lastPanel || readConfiguration(vscodeApi).defaultPanel
        });
        if (!lastSessionsPayload.connected) {
          void refreshAll({ force: false });
        }
        return;
      }
      if (msg.type === 'panel-changed') {
        if (['context', 'quota', 'tokens'].includes(msg.panel)) {
          lastPanel = msg.panel;
          persistWorkspaceState();
        }
        return;
      }
      if (msg.type === 'retry-boot') {
        const viewMode = webview === editorPanel?.webview ? 'panel' : 'sidebar';
        logDiag(`Retrying webview boot (${viewMode})`);
        renderWebviewContent(webview, viewMode);
        void refreshAll({ force: true });
        return;
      }
      if (msg.type === 'select-session') {
        pinnedSessionId = typeof msg.sessionId === 'string' && msg.sessionId.trim() ? msg.sessionId.trim() : null;
        bumpRefreshMutationEpoch();
        persistWorkspaceState();
        postSessionsToWebviews();
        void refreshAll({ force: true });
        return;
      }
      if (msg.type === 'refresh-all') {
        void refreshAll({ force: true });
        return;
      }
      if (msg.type === 'open-in-tab') {
        openDashboardPanel(lastPanel || readConfiguration(vscodeApi).defaultPanel);
        return;
      }
      if (msg.type === 'export-session') {
        void exportCurrentSession();
        return;
      }
      if (msg.type === 'open-external' && isAllowedExternalUrl(msg.url)) {
        try { await vscodeApi.env?.openExternal?.(vscodeApi.Uri.parse(msg.url)); } catch { }
      }
    });
    if (disp) disposablesTarget.push(disp);
  }

  async function refreshAll({ force = false } = {}) {
    if (disposed) return null;
    if (refreshInFlight) {
      if (force) {
        pendingRefreshForce = true;
        pendingRefreshRequested = true;
      } else if (refreshMutationEpoch !== inFlightRefreshEpoch) {
        pendingRefreshRequested = true;
      }
      if (pendingRefreshRequested) {
        return ensurePendingRefreshWaiter();
      }
      return refreshInFlight;
    }

    const runEpoch = refreshMutationEpoch;
    const targetPinnedSessionId = pinnedSessionId;
    inFlightRefreshEpoch = runEpoch;

    const runRefresh = async () => {
      const cfg = readConfiguration(vscodeApi);
      const curLang = lang();
      const wsPath = getWorkspacePath(vscodeApi);
      try {
        const sessionsRes = await bridge.dispatch('/ide-sessions', {
          workspacePath: wsPath,
          strictWorkspaceIsolation: true,
          sessionId: targetPinnedSessionId || undefined
        });
        if (disposed || runEpoch !== refreshMutationEpoch) return null;
        if (sessionsRes && Array.isArray(sessionsRes.sessions)) {
          lastSessionsPayload = {
            connected: Boolean(sessionsRes.connected),
            sessions: sessionsRes.sessions,
            activeSessionId: sessionsRes.activeSessionId || null,
            workspaceUnmatched: Boolean(sessionsRes.workspaceUnmatched),
            noWorkspaceFolder: Boolean(sessionsRes.noWorkspaceFolder)
          };
          postSessionsToWebviews();
        }
      } catch (err) {
        logDiag(`refreshAll /ide-sessions failed: ${err?.message || err}`);
        if (disposed || runEpoch !== refreshMutationEpoch) return null;
      }

      try {
        const summary = await bridge.dispatch('/ide-status-summary', {
          workspacePath: wsPath,
          strictWorkspaceIsolation: true,
          sessionId: targetPinnedSessionId || undefined,
          force
        });
        if (disposed || runEpoch !== refreshMutationEpoch) return null;
        if (cfg.showStatusBar) {
          const sb = formatStatusBarState(summary, { ...cfg, lang: curLang });
          commitStatusBar(sb, true);
        } else {
          commitStatusBar(null, false);
        }
        return summary;
      } catch (err) {
        logDiag(`refreshAll /ide-status-summary failed: ${err?.message || err}`);
        if (disposed || runEpoch !== refreshMutationEpoch) return null;
        if (cfg.showStatusBar) {
          const sb = formatStatusBarState({ connected: false }, { ...cfg, lang: curLang });
          commitStatusBar(sb, true);
        } else {
          commitStatusBar(null, false);
        }
        return null;
      }
    };

    const currentRun = runRefresh().finally(() => {
      if (refreshInFlight === currentRun) {
        refreshInFlight = null;
        inFlightRefreshEpoch = -1;
      }
      const shouldFollowUp = !disposed && (pendingRefreshRequested || pendingRefreshForce || runEpoch !== refreshMutationEpoch);
      const resolveWaiter = resolvePendingRefreshWaiter;
      pendingRefreshWaiter = null;
      resolvePendingRefreshWaiter = null;
      if (shouldFollowUp) {
        const nextForce = pendingRefreshForce;
        pendingRefreshRequested = false;
        pendingRefreshForce = false;
        const nextRun = refreshAll({ force: nextForce });
        if (resolveWaiter) resolveWaiter(nextRun);
      } else {
        pendingRefreshRequested = false;
        pendingRefreshForce = false;
        if (resolveWaiter) resolveWaiter(null);
      }
    });
    refreshInFlight = currentRun;
    return currentRun;
  }

  function openDashboardPanel(targetPanel = null) {
    const panelName = targetPanel || lastPanel || readConfiguration(vscodeApi).defaultPanel;
    lastPanel = panelName;
    persistWorkspaceState();
    if (editorPanel) {
      editorPanel.reveal(vscodeApi.ViewColumn?.Beside ?? 2);
      if (panelName) {
        try { editorPanel.webview.postMessage({ type: 'show-panel', panel: panelName }); } catch { }
      }
      return editorPanel;
    }
    const panelDisposables = [];
    editorPanelDisposables = panelDisposables;
    editorPanelPendingSessionsDirty = false;
    editorPanelPendingPanel = null;
    editorPanelPendingRefresh = false;
    editorPanel = vscodeApi.window.createWebviewPanel(
      VIEW_TYPE_PANEL,
      t(lang(), 'app.name'),
      vscodeApi.ViewColumn?.Beside ?? 2,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    if (vscodeApi.Uri?.file) {
      editorPanel.iconPath = {
        light: vscodeApi.Uri.file(path.join(extensionDir, 'media', 'icon-light.png')),
        dark: vscodeApi.Uri.file(path.join(extensionDir, 'media', 'icon-dark.png'))
      };
    }
    renderWebviewContent(editorPanel.webview, 'panel');
    wireWebviewMessages(editorPanel.webview, panelDisposables);
    if (typeof editorPanel.onDidChangeViewState === 'function') {
      const stateDisp = editorPanel.onDidChangeViewState(() => {
        if (!editorPanel || disposed) return;
        syncPollingCadence();
        if (editorPanel.visible !== false) {
          flushPendingEditorPanelMessages(editorPanel);
        }
      });
      if (stateDisp) panelDisposables.push(stateDisp);
    }
    const panelRef = editorPanel;
    const disposeDisp = editorPanel.onDidDispose(() => {
      readyWebviews.delete(panelRef.webview);
      disposeList(panelDisposables);
      if (editorPanelDisposables === panelDisposables) editorPanelDisposables = [];
      if (editorPanel === panelRef) {
        editorPanel = null;
        editorPanelPendingSessionsDirty = false;
        editorPanelPendingPanel = null;
        editorPanelPendingRefresh = false;
        syncPollingCadence();
      }
    });
    if (disposeDisp) panelDisposables.push(disposeDisp);
    syncPollingCadence();
    if (panelName) {
      scheduleTimeout(() => {
        if (disposed || editorPanel !== panelRef || readyWebviews.has(panelRef.webview)) return;
        const latestPanelName = lastPanel || readConfiguration(vscodeApi).defaultPanel;
        if (!latestPanelName) return;
        if (editorPanel.visible === false) {
          editorPanelPendingPanel = latestPanelName;
          return;
        }
        try { editorPanel?.webview?.postMessage({ type: 'show-panel', panel: latestPanelName }); } catch { }
      }, 300);
    }
    return editorPanel;
  }

  function focusOrOpenPanel(targetPanel) {
    lastPanel = targetPanel;
    persistWorkspaceState();
    if (sidebarView?.webview) {
      try {
        sidebarView.show?.(true);
        sidebarView.webview.postMessage({ type: 'show-panel', panel: targetPanel });
        return;
      } catch { }
    }
    openDashboardPanel(targetPanel);
  }

  async function selectSessionViaQuickPick() {
    const curLang = lang();
    const sessions = lastSessionsPayload.sessions || [];
    if (sessions.length === 0) {
      await refreshAll({ force: true });
    }
    const items = (lastSessionsPayload.sessions || []).map(s => ({
      label: s.title || s.id,
      description: s.workspaceMatched ? t(curLang, 'session.currentWorkspace') : (s.workspacePath || ''),
      detail: `ID: ${s.id} · Steps: ${s.stepCount || 0}`,
      sessionId: s.id
    }));
    if (items.length === 0) {
      vscodeApi.window.showInformationMessage?.(t(curLang, 'session.noneFound'));
      return null;
    }
    items.push({
      label: `$(sync) ${t(curLang, 'session.autoTrack')}`,
      description: pinnedSessionId ? t(curLang, 'session.unpinDesc') : t(curLang, 'session.enabledDesc'),
      detail: t(curLang, 'session.autoTrackDetail'),
      sessionId: null,
      isAutoTrack: true
    });
    const picked = await vscodeApi.window.showQuickPick?.(items, {
      placeHolder: t(curLang, 'session.pickPlaceholder')
    });
    if (picked?.isAutoTrack) {
      pinnedSessionId = null;
      bumpRefreshMutationEpoch();
      persistWorkspaceState();
      postSessionsToWebviews();
      await refreshAll({ force: true });
      return null;
    }
    if (picked?.sessionId) {
      pinnedSessionId = picked.sessionId;
      bumpRefreshMutationEpoch();
      persistWorkspaceState();
      postSessionsToWebviews();
      await refreshAll({ force: true });
    }
    return picked?.sessionId || null;
  }

  async function switchAccountViaQuickPick() {
    const curLang = lang();
    const overview = await bridge.dispatch('/accounts-overview', {});
    const accounts = Array.isArray(overview?.accounts) ? overview.accounts : [];
    if (accounts.length === 0) {
      vscodeApi.window?.showInformationMessage?.(t(curLang, 'account.noneFound'));
      return null;
    }
    const items = accounts.map(acc => {
      const descParts = [];
      if (acc.isActive) descParts.push(t(curLang, 'account.currentTag'));
      descParts.push(formatAccountLoginMode(acc, curLang));
      if (acc.tierName || acc.tierId) descParts.push(acc.tierName || acc.tierId);
      return {
        label: acc.maskedEmail || acc.email,
        description: descParts.join(' · '),
        detail: formatAccountQuotaDetail(acc) || acc.email,
        email: acc.email,
        isActive: Boolean(acc.isActive),
        hasRefreshToken: Boolean(acc.hasRefreshToken),
        authInvalid: Boolean(acc.authInvalid)
      };
    });
    const picked = await vscodeApi.window?.showQuickPick?.(items, {
      placeHolder: t(curLang, 'account.pickPlaceholder')
    });
    if (!picked?.email) return null;
    if (picked.isActive) {
      vscodeApi.window?.showInformationMessage?.(t(curLang, 'account.alreadyActive'));
      return null;
    }
    if (!picked.hasRefreshToken || picked.authInvalid) {
      const reauthBtn = t(curLang, 'account.reauthBtn');
      const actionPick = await vscodeApi.window?.showWarningMessage?.(
        t(curLang, 'account.missingCredMsg', { label: picked.label }),
        { modal: true },
        reauthBtn
      );
      if (actionPick === reauthBtn) {
        return await bridge.dispatch('/accounts-action', { action: 'oauth_login' });
      }
      return { ok: false, cancelled: true, reason: 'missing_refresh_token' };
    }
    const res = await bridge.dispatch('/accounts-action', {
      action: 'switch',
      email: picked.email
    });
    if (res?.ok === false && !res.cancelled && res.error) {
      vscodeApi.window?.showErrorMessage?.(res.error);
    }
    return res;
  }

  async function exportCurrentSession() {
    const curLang = lang();
    let sessionId = getEffectiveSessionId();
    if (!sessionId) {
      await refreshAll({ force: true });
      sessionId = getEffectiveSessionId();
    }
    if (!sessionId) {
      vscodeApi.window?.showInformationMessage?.(t(curLang, 'export.noSession'));
      return null;
    }

    const picked = await vscodeApi.window?.showQuickPick?.(
      [
        {
          label: t(curLang, 'export.mdLabel'),
          detail: t(curLang, 'export.mdDetail'),
          format: 'md'
        },
        {
          label: t(curLang, 'export.htmlLabel'),
          detail: t(curLang, 'export.htmlDetail'),
          format: 'html'
        }
      ],
      { placeHolder: t(curLang, 'export.pickPlaceholder') }
    );
    if (!picked?.format) return null;

    const res = await bridge.dispatch('/export-session', {
      conversationId: sessionId,
      format: picked.format,
      returnContent: true
    });
    if (!res?.ok || typeof res.content !== 'string') {
      vscodeApi.window?.showErrorMessage?.(t(curLang, 'export.failed', { err: res?.error || '' }));
      return res;
    }

    if (picked.format === 'md') {
      const doc = await vscodeApi.workspace?.openTextDocument?.({
        language: 'markdown',
        content: res.content
      });
      if (doc && typeof vscodeApi.window?.showTextDocument === 'function') {
        await vscodeApi.window.showTextDocument(doc, { preview: false });
      }
      return { ok: true, format: 'md', openedInEditor: true };
    }

    if (typeof vscodeApi.window?.showSaveDialog === 'function') {
      const defaultUri = vscodeApi.Uri?.file && getWorkspacePath(vscodeApi)
        ? vscodeApi.Uri.file(path.join(getWorkspacePath(vscodeApi), res.suggestedFilename || 'session.html'))
        : undefined;
      const saveUri = await vscodeApi.window.showSaveDialog({
        ...(defaultUri ? { defaultUri } : {}),
        filters: { HTML: ['html'] }
      });
      if (!saveUri?.fsPath) {
        return { ok: false, cancelled: true };
      }
      try {
        writeFileAtomicUtf8(saveUri.fsPath, res.content);
      } catch (err) {
        vscodeApi.window?.showErrorMessage?.(t(curLang, 'export.failed', { err: err?.message || String(err || '') }));
        return { ok: false, format: 'html', error: err?.message || String(err || '') };
      }
      vscodeApi.window?.showInformationMessage?.(t(curLang, 'export.saved', { path: saveUri.fsPath }));
      return { ok: true, format: 'html', savedPath: saveUri.fsPath };
    }

    const htmlDoc = await vscodeApi.workspace?.openTextDocument?.({
      language: 'html',
      content: res.content
    });
    if (htmlDoc && typeof vscodeApi.window?.showTextDocument === 'function') {
      await vscodeApi.window.showTextDocument(htmlDoc, { preview: false });
    }
    return { ok: true, format: 'html', openedInEditor: true };
  }

  function resetPollingTimer() {
    if (refreshTimer) {
      timers.clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (disposed) {
      currentPollingIntervalMs = 0;
      return;
    }
    const cfg = readConfiguration(vscodeApi);
    const intervalMs = computeEffectivePollingIntervalMs(cfg);
    currentPollingIntervalMs = intervalMs;
    refreshTimer = timers.setInterval(() => {
      const latestCfg = readConfiguration(vscodeApi);
      if (!latestCfg.showStatusBar && !isSidebarVisible() && !isEditorPanelVisible()) {
        return;
      }
      void refreshAll({ force: false });
    }, intervalMs);
    if (typeof refreshTimer?.unref === 'function') refreshTimer.unref();
  }

  function syncPollingCadence() {
    if (disposed || !refreshTimer) return;
    const nextIntervalMs = computeEffectivePollingIntervalMs(readConfiguration(vscodeApi));
    if (nextIntervalMs !== currentPollingIntervalMs) {
      resetPollingTimer();
    }
  }

  function register(context) {
    const subs = context?.subscriptions || [];
    workspaceState = context?.workspaceState || null;
    if (workspaceState && typeof workspaceState.get === 'function') {
      const savedPinned = workspaceState.get(STATE_KEY_PINNED_SESSION, null);
      if (typeof savedPinned === 'string' && savedPinned.trim()) {
        pinnedSessionId = savedPinned.trim();
      }
      const savedPanel = workspaceState.get(STATE_KEY_LAST_PANEL, null);
      if (['context', 'quota', 'tokens'].includes(savedPanel)) {
        lastPanel = savedPanel;
      }
    }
    subs.push(statusBarItem);
    const initCfg = readConfiguration(vscodeApi);
    if (initCfg.showStatusBar) {
      const initSb = formatStatusBarState({ connected: false }, { ...initCfg, lang: lang() });
      commitStatusBar(initSb, true);
    } else {
      commitStatusBar(null, false);
    }

    const provider = {
      resolveWebviewView(webviewView) {
        disposeList(sidebarDisposables);
        sidebarView = webviewView;
        sidebarPendingSessionsDirty = false;
        sidebarPendingPanel = null;
        sidebarPendingRefresh = false;
        renderWebviewContent(webviewView.webview, 'sidebar');
        const viewDisposables = [];
        sidebarDisposables = viewDisposables;
        wireWebviewMessages(webviewView.webview, viewDisposables);
        if (typeof webviewView.onDidChangeVisibility === 'function') {
          const visDisp = webviewView.onDidChangeVisibility(() => {
            if (disposed || sidebarView !== webviewView) return;
            syncPollingCadence();
            if (webviewView.visible) {
              flushPendingSidebarMessages(webviewView);
              void refreshAll({ force: false });
            }
          });
          if (visDisp) viewDisposables.push(visDisp);
        }
        const disposeDisp = webviewView.onDidDispose?.(() => {
          readyWebviews.delete(webviewView.webview);
          disposeList(viewDisposables);
          if (sidebarDisposables === viewDisposables) sidebarDisposables = [];
          if (sidebarView === webviewView) {
            sidebarView = null;
            sidebarPendingSessionsDirty = false;
            sidebarPendingPanel = null;
            sidebarPendingRefresh = false;
            syncPollingCadence();
          }
        });
        if (disposeDisp) viewDisposables.push(disposeDisp);
        syncPollingCadence();
        scheduleTimeout(() => {
          if (disposed || sidebarView !== webviewView || readyWebviews.has(webviewView.webview)) return;
          const targetPanel = lastPanel || readConfiguration(vscodeApi).defaultPanel;
          if (webviewView.visible === false) {
            sidebarPendingPanel = targetPanel;
            return;
          }
          try {
            webviewView.webview.postMessage({
              type: 'show-panel',
              panel: targetPanel
            });
          } catch { }
        }, 300);
        void refreshAll({ force: false });
      }
    };

    if (vscodeApi.window.registerWebviewViewProvider) {
      trackDisposable(vscodeApi.window.registerWebviewViewProvider(VIEW_TYPE_SIDEBAR, provider, {
        webviewOptions: { retainContextWhenHidden: true }
      }), subs);
    }

    const regCmd = (id, fn) => {
      if (vscodeApi.commands?.registerCommand) {
        trackDisposable(vscodeApi.commands.registerCommand(id, fn), subs);
      }
    };
    regCmd('antigravityContextViewer.openDashboard', () => openDashboardPanel(lastPanel || readConfiguration(vscodeApi).defaultPanel));
    regCmd('antigravityContextViewer.openQuota', () => focusOrOpenPanel('quota'));
    regCmd('antigravityContextViewer.openTokens', () => focusOrOpenPanel('tokens'));
    regCmd('antigravityContextViewer.refresh', async () => {
      await refreshAll({ force: true });
      postRefreshToWebviews();
    });
    regCmd('antigravityContextViewer.selectSession', () => selectSessionViaQuickPick());
    regCmd('antigravityContextViewer.switchAccount', () => switchAccountViaQuickPick());
    regCmd('antigravityContextViewer.exportSession', () => exportCurrentSession());

    if (vscodeApi.workspace?.onDidChangeConfiguration) {
      trackDisposable(vscodeApi.workspace.onDidChangeConfiguration(ev => {
        if (ev?.affectsConfiguration?.('antigravityContextViewer')) {
          bumpRefreshMutationEpoch();
          resetPollingTimer();
          void refreshAll({ force: false });
        }
      }), subs);
    }

    resetPollingTimer();
    void refreshAll({ force: false });
  }

  function dispose() {
    disposed = true;
    refreshMutationEpoch += 1;
    pendingRefreshRequested = false;
    pendingRefreshForce = false;
    if (resolvePendingRefreshWaiter) {
      const resolveWaiter = resolvePendingRefreshWaiter;
      pendingRefreshWaiter = null;
      resolvePendingRefreshWaiter = null;
      resolveWaiter(null);
    }
    if (refreshTimer) {
      timers.clearInterval(refreshTimer);
      refreshTimer = null;
    }
    currentPollingIntervalMs = 0;
    clearAllTimeouts();
    disposeList(sidebarDisposables);
    disposeList(editorPanelDisposables);
    for (const d of Array.from(registeredDisposables)) {
      try { d?.dispose?.(); } catch { }
    }
    registeredDisposables.clear();
    sidebarView = null;
    sidebarPendingSessionsDirty = false;
    sidebarPendingPanel = null;
    sidebarPendingRefresh = false;
    editorPanelPendingSessionsDirty = false;
    editorPanelPendingPanel = null;
    editorPanelPendingRefresh = false;
    resetStatusBarCommitCache(statusBarItem);
    try { statusBarItem.dispose?.(); } catch { }
    try { editorPanel?.dispose?.(); } catch { }
    editorPanel = null;
    try { bridge.dispose?.(); } catch { }
    try { outputChannel?.dispose?.(); } catch { }
  }

  return {
    bridge,
    statusBarItem,
    register,
    refreshAll,
    openDashboardPanel,
    focusOrOpenPanel,
    selectSessionViaQuickPick,
    switchAccountViaQuickPick,
    exportCurrentSession,
    dispose,
    getStateForTest: () => ({
      selectedSessionId: pinnedSessionId,
      pinnedSessionId,
      lastPanel,
      activeSessionId: getEffectiveSessionId(),
      isSessionPinned: Boolean(pinnedSessionId),
      sessionsCount: lastSessionsPayload.sessions?.length || 0,
      workspaceUnmatched: Boolean(lastSessionsPayload.workspaceUnmatched),
      noWorkspaceFolder: Boolean(lastSessionsPayload.noWorkspaceFolder),
      hasSidebarView: Boolean(sidebarView),
      hasEditorPanel: Boolean(editorPanel),
      sidebarVisible: isSidebarVisible(),
      editorPanelVisible: isEditorPanelVisible(),
      sidebarPendingSessionsDirty,
      editorPanelPendingSessionsDirty,
      skippedHiddenPosts,
      flushedVisiblePosts,
      currentPollingIntervalMs,
      statusBarUpdatedCount,
      statusBarSkippedCount
    })
  };
}

let activeController = null;

function activate(context) {
  const vscode = require('vscode');
  try {
    activeController = createExtensionController(vscode);
    activeController.register(context);
    context?.subscriptions?.push({
      dispose: () => {
        activeController?.dispose?.();
        activeController = null;
      }
    });
    return activeController;
  } catch (err) {
    try {
      const ch = vscode?.window?.createOutputChannel?.('Antigravity Context Viewer');
      ch?.appendLine?.(`Activation failed: ${err?.stack || err?.message || err}`);
    } catch { }
    return null;
  }
}

function deactivate() {
  activeController?.dispose?.();
  activeController = null;
}

module.exports = {
  VIEW_TYPE_SIDEBAR,
  VIEW_TYPE_PANEL,
  resolveRuntimeDir,
  isAllowedExternalUrl,
  createExtensionController,
  activate,
  deactivate
};
