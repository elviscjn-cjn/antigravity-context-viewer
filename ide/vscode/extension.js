'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { resolveVscodeLang, t } = require('./i18n');
const { formatStatusBarState } = require('./status-bar');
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
  let refreshTimer = null;
  let refreshInFlight = null;
  let pendingRefreshForce = false;
  let disposed = false;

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

  function getActiveWebviews() {
    const list = [];
    if (sidebarView?.webview) list.push(sidebarView.webview);
    if (editorPanel?.webview) list.push(editorPanel.webview);
    return list;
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
    const msg = buildSessionsMessage();
    for (const wv of getActiveWebviews()) {
      try { wv.postMessage(msg); } catch { }
    }
  }

  function loadPanelLocaleBundle(rawLang) {
    const clean = String(rawLang || '').trim();
    if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(clean)) return null;
    if (clean === 'en' || clean === 'zh-CN' || clean === 'zh-TW') return null;
    const candidates = [
      path.join(runtimeDir, 'locales', `${clean}.json`),
      path.join(runtimeDir, 'src', 'renderer', 'locales', `${clean}.json`),
      path.join(runtimeDir, '..', 'src', 'renderer', 'locales', `${clean}.json`)
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch { }
    }
    return null;
  }

  function renderWebviewContent(webview, viewMode = 'sidebar') {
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
    const preloadedBundle = loadPanelLocaleBundle(curLang);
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
    const disp = webview.onDidReceiveMessage(async msg => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'bridge-invoke' && msg.reqId) {
        try {
          const body = msg.body && typeof msg.body === 'object' ? { ...msg.body } : {};
          if (msg.route === '/context-env-inventory' && body.workspacePath === undefined) {
            body.workspacePath = getWorkspacePath(vscodeApi);
          }
          const result = await bridge.dispatch(msg.route, body);
          await webview.postMessage({ type: 'bridge-result', reqId: msg.reqId, result });
        } catch (err) {
          await webview.postMessage({
            type: 'bridge-result',
            reqId: msg.reqId,
            error: err?.message || String(err || 'Bridge invocation failed')
          });
        }
        return;
      }
      if (msg.type === 'load-panel-locale' && msg.reqId) {
        const bundle = loadPanelLocaleBundle(msg.lang);
        await webview.postMessage({
          type: 'bridge-result',
          reqId: msg.reqId,
          result: { ok: Boolean(bundle), lang: msg.lang, bundle: bundle || null }
        });
        return;
      }
      if (msg.type === 'webview-ready') {
        try { webview.postMessage(buildSessionsMessage()); } catch { }
        try {
          webview.postMessage({
            type: 'show-panel',
            panel: lastPanel || readConfiguration(vscodeApi).defaultPanel
          });
        } catch { }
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
      if (force) pendingRefreshForce = true;
      return refreshInFlight;
    }

    const runRefresh = async () => {
      const cfg = readConfiguration(vscodeApi);
      const curLang = lang();
      const wsPath = getWorkspacePath(vscodeApi);
      try {
        const sessionsRes = await bridge.dispatch('/ide-sessions', {
          workspacePath: wsPath,
          strictWorkspaceIsolation: true,
          sessionId: pinnedSessionId || undefined
        });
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
      }

      try {
        const summary = await bridge.dispatch('/ide-status-summary', {
          workspacePath: wsPath,
          strictWorkspaceIsolation: true,
          sessionId: pinnedSessionId || undefined,
          force
        });
        if (cfg.showStatusBar) {
          const sb = formatStatusBarState(summary, { ...cfg, lang: curLang });
          statusBarItem.text = sb.text;
          statusBarItem.tooltip = sb.tooltip;
          if (vscodeApi.ThemeColor) {
            statusBarItem.backgroundColor = sb.isWarning
              ? new vscodeApi.ThemeColor('statusBarItem.warningBackground')
              : undefined;
          }
          statusBarItem.show();
        } else {
          statusBarItem.hide();
        }
        return summary;
      } catch (err) {
        logDiag(`refreshAll /ide-status-summary failed: ${err?.message || err}`);
        if (cfg.showStatusBar) {
          const sb = formatStatusBarState({ connected: false }, { ...cfg, lang: curLang });
          statusBarItem.text = sb.text;
          statusBarItem.tooltip = sb.tooltip;
          statusBarItem.show();
        }
        return null;
      }
    };

    refreshInFlight = runRefresh().finally(() => {
      refreshInFlight = null;
      if (pendingRefreshForce && !disposed) {
        pendingRefreshForce = false;
        void refreshAll({ force: true });
      }
    });
    return refreshInFlight;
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
    editorPanel.onDidDispose(() => {
      for (const d of panelDisposables) {
        try { d.dispose?.(); } catch { }
      }
      editorPanel = null;
    });
    if (panelName) {
      scheduleTimeout(() => {
        try { editorPanel?.webview?.postMessage({ type: 'show-panel', panel: panelName }); } catch { }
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
      persistWorkspaceState();
      postSessionsToWebviews();
      await refreshAll({ force: true });
      return null;
    }
    if (picked?.sessionId) {
      pinnedSessionId = picked.sessionId;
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
      fs.writeFileSync(saveUri.fsPath, res.content, 'utf8');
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
    if (disposed) return;
    const { refreshIntervalMs } = readConfiguration(vscodeApi);
    refreshTimer = timers.setInterval(() => {
      void refreshAll({ force: false });
    }, refreshIntervalMs);
    if (typeof refreshTimer?.unref === 'function') refreshTimer.unref();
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
      statusBarItem.text = initSb.text;
      statusBarItem.tooltip = initSb.tooltip;
      statusBarItem.show();
    }

    const provider = {
      resolveWebviewView(webviewView) {
        sidebarView = webviewView;
        renderWebviewContent(webviewView.webview, 'sidebar');
        const viewDisposables = [];
        wireWebviewMessages(webviewView.webview, viewDisposables);
        if (typeof webviewView.onDidChangeVisibility === 'function') {
          const visDisp = webviewView.onDidChangeVisibility(() => {
            if (webviewView.visible) {
              try {
                webviewView.webview.postMessage({
                  type: 'ensure-panel',
                  panel: lastPanel || readConfiguration(vscodeApi).defaultPanel
                });
              } catch { }
              void refreshAll({ force: false });
            }
          });
          if (visDisp) viewDisposables.push(visDisp);
        }
        webviewView.onDidDispose?.(() => {
          for (const d of viewDisposables) {
            try { d.dispose?.(); } catch { }
          }
          if (sidebarView === webviewView) sidebarView = null;
        });
        scheduleTimeout(() => {
          if (disposed || sidebarView !== webviewView) return;
          try {
            webviewView.webview.postMessage({
              type: 'show-panel',
              panel: lastPanel || readConfiguration(vscodeApi).defaultPanel
            });
          } catch { }
        }, 300);
        void refreshAll({ force: false });
      }
    };

    if (vscodeApi.window.registerWebviewViewProvider) {
      subs.push(vscodeApi.window.registerWebviewViewProvider(VIEW_TYPE_SIDEBAR, provider, {
        webviewOptions: { retainContextWhenHidden: true }
      }));
    }

    const regCmd = (id, fn) => {
      if (vscodeApi.commands?.registerCommand) {
        subs.push(vscodeApi.commands.registerCommand(id, fn));
      }
    };
    regCmd('antigravityContextViewer.openDashboard', () => openDashboardPanel(lastPanel || readConfiguration(vscodeApi).defaultPanel));
    regCmd('antigravityContextViewer.openQuota', () => focusOrOpenPanel('quota'));
    regCmd('antigravityContextViewer.openTokens', () => focusOrOpenPanel('tokens'));
    regCmd('antigravityContextViewer.refresh', async () => {
      await refreshAll({ force: true });
      for (const wv of getActiveWebviews()) {
        try { wv.postMessage({ type: 'refresh' }); } catch { }
      }
    });
    regCmd('antigravityContextViewer.selectSession', () => selectSessionViaQuickPick());
    regCmd('antigravityContextViewer.switchAccount', () => switchAccountViaQuickPick());
    regCmd('antigravityContextViewer.exportSession', () => exportCurrentSession());

    if (vscodeApi.workspace?.onDidChangeConfiguration) {
      subs.push(vscodeApi.workspace.onDidChangeConfiguration(ev => {
        if (ev?.affectsConfiguration?.('antigravityContextViewer')) {
          resetPollingTimer();
          void refreshAll({ force: false });
        }
      }));
    }

    resetPollingTimer();
    void refreshAll({ force: false });
  }

  function dispose() {
    disposed = true;
    if (refreshTimer) {
      timers.clearInterval(refreshTimer);
      refreshTimer = null;
    }
    clearAllTimeouts();
    try { statusBarItem.dispose?.(); } catch { }
    try { editorPanel?.dispose?.(); } catch { }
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
      hasEditorPanel: Boolean(editorPanel)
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
