(function () {
  'use strict';

  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  let bootConfig = {};
  try {
    const raw = document.getElementById('ag-ide-boot-config')?.textContent || '{}';
    bootConfig = JSON.parse(raw);
  } catch { }
  try {
    const rawLocales = document.getElementById('ag-ide-panel-locales')?.textContent || '';
    if (rawLocales) {
      const parsedLocales = JSON.parse(rawLocales);
      if (parsedLocales && typeof parsedLocales === 'object') {
        window.__AG_IDE_PANEL_LOCALES__ = Object.assign({}, window.__AG_IDE_PANEL_LOCALES__ || {}, parsedLocales);
      }
    }
  } catch { }

  const localeStrings = bootConfig.i18n && typeof bootConfig.i18n === 'object' ? bootConfig.i18n : {};
  function msg(key, params) {
    let text = typeof localeStrings[key] === 'string' ? localeStrings[key] : key;
    if (params && typeof params === 'object') {
      text = text.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined && params[k] !== null ? String(params[k]) : ''));
    }
    return text;
  }

  let currentSessionId = typeof bootConfig.activeSessionId === 'string' ? bootConfig.activeSessionId : null;
  let pinnedSessionId = typeof bootConfig.pinnedSessionId === 'string' && bootConfig.pinnedSessionId.trim()
    ? bootConfig.pinnedSessionId.trim()
    : null;
  let currentSessions = Array.isArray(bootConfig.initialSessions) ? bootConfig.initialSessions : [];
  let isConnected = Boolean(bootConfig.connected);
  let workspaceUnmatched = Boolean(bootConfig.workspaceUnmatched);
  let noWorkspaceFolder = Boolean(bootConfig.noWorkspaceFolder);
  let desiredPanel = ['context', 'quota', 'tokens'].includes(bootConfig.defaultPanel)
    ? bootConfig.defaultPanel
    : 'context';
  let pendingReqSeq = 0;
  let filesDrawerReqSeq = 0;
  const pendingRequests = new Map();
  let bootSettled = false;
  let bootWatcherTimer = null;
  let domObserver = null;
  let spinClearTimer = null;

  const EMBED_STYLE_CSS = `
    :host {
      position: relative !important;
      display: block !important;
      width: 100% !important;
      height: 100% !important;
      padding: 0 !important;
      margin: 0 !important;
      box-sizing: border-box !important;
      overflow: hidden !important;
    }
    #panel,
    #panel-tokens,
    #panel-tokens.cost-compact-view,
    #panel-tokens.requests-wide-view,
    #panel-quota {
      position: absolute !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      bottom: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      height: auto !important;
      max-height: none !important;
      margin: 0 !important;
      border-radius: 0 !important;
      border: none !important;
      box-shadow: none !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      transform: none !important;
      --ag-bg-panel-default: var(--vscode-sideBar-background, var(--vscode-editor-background, #141416));
    }
    #badge-overflow,
    #close,
    #close-tokens,
    #close-quota,
    #badge-dock-wake,
    #btn-dock-page-back,
    #tab-ctx-models,
    #pane-ctx-models,
    #btn-goto-model-settings,
    #enhance-preset-card,
    #client-brand-lang-card,
    #enhance-prompt-card,
    #rehydrate-hook-card,
    #anti-silence-nudge-card,
    #chinese-i18n-drawer,
    #proxy-notun-drawer,
    #row-panel-dock-mode,
    #dock-quick-open-actions,
    #settings-about-update-card,
    #btn-restart-host,
    #btn-apply-update,
    #btn-update-restart,
    #btn-quota-banner-restart,
    #quota-accounts-section .quota-subcard,
    #row-code-block-collapse,
    #context-unlock-drawer,
    #color-fxGlow,
    #swatch-fxGlow,
    #reset-fxGlow {
      display: none !important;
    }
    .switch-pill-btn:disabled {
      opacity: 0.42 !important;
      cursor: not-allowed !important;
    }
    #pane-ctx-session .ctx-collab-main-split,
    #pane-ctx-session .ctx-collab-receipt-split {
      align-items: start;
    }
    #pane-ctx-session .ctx-collab-right-col {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    #pane-ctx-session .ctx-collab-topology-list,
    #pane-ctx-session .ctx-collab-swimlane,
    #pane-ctx-session .ctx-collab-tasks,
    #pane-ctx-session .ctx-collab-receipt-stream,
    #pane-ctx-session .ctx-collab-receipt-detail {
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      padding-right: 4px;
    }
    #pane-ctx-session .ctx-collab-topology-list {
      max-height: 300px;
    }
    #pane-ctx-session .ctx-collab-swimlane {
      max-height: 240px;
    }
    #pane-ctx-session .ctx-collab-tasks {
      max-height: 200px;
    }
    #pane-ctx-session .ctx-collab-receipt-stream,
    #pane-ctx-session .ctx-collab-receipt-detail {
      max-height: 220px;
    }
  `;

  function postToHost(payload) {
    if (vscode && typeof vscode.postMessage === 'function') {
      vscode.postMessage(payload);
    }
  }

  function syncViewTabs(panelName) {
    const clean = ['context', 'quota', 'tokens'].includes(panelName) ? panelName : 'context';
    const tabs = document.querySelectorAll('#ag-ide-view-tabs [data-ide-panel]');
    for (const btn of tabs) {
      const active = btn.getAttribute('data-ide-panel') === clean;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
      btn.setAttribute('tabindex', active ? '0' : '-1');
    }
  }

  function resolveAutoSessionId() {
    if (!Array.isArray(currentSessions) || currentSessions.length === 0) return null;
    const matched = currentSessions.find(s => s && s.workspaceMatched && s.id);
    if (matched) return matched.id;
    if (noWorkspaceFolder || workspaceUnmatched) return null;
    return currentSessions.find(s => s && s.id)?.id || null;
  }

  function syncStatusDot() {
    const dot = document.getElementById('ag-ide-status-dot');
    if (!dot) return;
    let state = 'waiting';
    let label = msg('webview.statusWaiting');
    if (isConnected) {
      if ((workspaceUnmatched || noWorkspaceFolder) && !pinnedSessionId && !currentSessionId) {
        state = 'unmatched';
        label = msg('webview.statusUnmatched');
      } else {
        state = 'connected';
        label = msg('webview.statusConnected');
      }
    }
    dot.setAttribute('data-state', state);
    dot.setAttribute('title', label);
    dot.setAttribute('aria-label', label);
  }

  function isAnyMeterPanelVisible() {
    const host = document.getElementById('ag-context-meter');
    const root = host?.shadowRoot;
    if (!root) return false;
    return ['panel', 'panel-tokens', 'panel-quota'].some(id => {
      const node = root.getElementById(id);
      return Boolean(node && node.hidden === false);
    });
  }

  function hideBootOverlay() {
    bootSettled = true;
    if (bootWatcherTimer) {
      clearInterval(bootWatcherTimer);
      bootWatcherTimer = null;
    }
    const overlay = document.getElementById('ag-ide-boot-overlay');
    if (overlay) {
      overlay.classList.remove('is-error');
      overlay.hidden = true;
    }
  }

  function showBootError(errText) {
    if (bootSettled) return;
    if (bootWatcherTimer) {
      clearInterval(bootWatcherTimer);
      bootWatcherTimer = null;
    }
    const overlay = document.getElementById('ag-ide-boot-overlay');
    const textEl = document.getElementById('ag-ide-boot-text');
    const retryEl = document.getElementById('ag-ide-boot-retry');
    if (overlay) {
      overlay.classList.add('is-error');
      overlay.hidden = false;
    }
    if (textEl) {
      textEl.textContent = errText || overlay?.getAttribute('data-error-text') || msg('webview.bootError');
    }
    if (retryEl) {
      retryEl.hidden = false;
    }
  }

  function renderSessionOptions() {
    const sel = document.getElementById('ag-ide-session-select');
    if (!sel) return;
    sel.textContent = '';

    if (!Array.isArray(currentSessions) || currentSessions.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      if (noWorkspaceFolder && !pinnedSessionId) {
        opt.textContent = msg('webview.noFolder');
      } else if (workspaceUnmatched && !pinnedSessionId) {
        opt.textContent = msg('webview.noWorkspaceSession');
      } else {
        opt.textContent = msg('webview.noSession');
      }
      sel.appendChild(opt);
      return;
    }

    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    if (noWorkspaceFolder && !pinnedSessionId) {
      autoOpt.textContent = msg('webview.noFolder');
    } else if (workspaceUnmatched && !pinnedSessionId) {
      autoOpt.textContent = msg('webview.noWorkspaceSession');
    } else {
      const activeSess = currentSessions.find(s => s && s.id === currentSessionId) || null;
      const activeTitle = activeSess?.title
        || (activeSess?.id ? `Session ${String(activeSess.id).slice(0, 8)}` : msg('webview.currentSession'));
      autoOpt.textContent = msg('webview.autoTrackFmt', { title: activeTitle });
    }
    autoOpt.selected = !pinnedSessionId;
    sel.appendChild(autoOpt);

    for (const sess of currentSessions) {
      const opt = document.createElement('option');
      opt.value = sess.id || '';
      const prefix = sess.workspaceMatched ? '★ ' : '';
      const title = sess.title || `Session ${String(sess.id || '').slice(0, 8)}`;
      opt.textContent = `${prefix}${title}`;
      if (pinnedSessionId && sess.id === pinnedSessionId) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    }
  }

  function flattenInventoryItems(inventory) {
    if (!inventory || typeof inventory !== 'object') return [];
    const items = [];
    const seen = new Set();
    const pushItem = (raw, tag) => {
      if (!raw || !raw.itemId || seen.has(raw.itemId)) return;
      seen.add(raw.itemId);
      items.push({
        itemId: raw.itemId,
        label: raw.name || raw.label || raw.itemId,
        meta: raw.scopeLabel || raw.server || tag
      });
    };
    for (const f of (inventory.memoryFiles || [])) pushItem(f, 'Memory');
    for (const s of (inventory.skills || [])) pushItem(s, 'Skill');
    for (const m of (inventory.mcpInstructions || [])) pushItem(m, 'MCP');
    for (const m of (inventory.mcpServers || [])) {
      if (m?.itemId) pushItem(m, 'MCP');
      for (const tool of (m?.tools || [])) pushItem(tool, m.name || 'MCP');
    }
    return items;
  }

  function renderContextFilesList(inventory) {
    const listEl = document.getElementById('ag-ide-files-list');
    const countEl = document.getElementById('ag-ide-files-count');
    if (!listEl) return;
    listEl.textContent = '';

    const items = flattenInventoryItems(inventory);
    if (countEl) {
      countEl.textContent = msg('webview.filesCount', { count: items.length });
    }
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-ide-files-empty';
      empty.textContent = msg('webview.filesEmpty');
      listEl.appendChild(empty);
      return;
    }

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-ide-file-item';
      btn.dataset.itemId = item.itemId;
      btn.title = `${item.label} — ${msg('webview.filesOpenHint')}`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'ag-ide-file-name';
      nameSpan.textContent = item.label;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'ag-ide-file-meta';
      metaSpan.textContent = item.meta || '';

      btn.appendChild(nameSpan);
      btn.appendChild(metaSpan);
      btn.addEventListener('click', () => {
        void window.__AGContextMeterHostTransport.invoke('/open-context-item', { itemId: item.itemId });
      });
      listEl.appendChild(btn);
    }
  }

  async function refreshContextFilesDrawer() {
    const reqSeq = ++filesDrawerReqSeq;
    try {
      const res = await window.__AGContextMeterHostTransport.invoke('/context-env-inventory', {});
      if (reqSeq !== filesDrawerReqSeq) return;
      if (res && res.ok && res.inventory) {
        renderContextFilesList(res.inventory);
      }
    } catch { }
  }

  function closeContextFilesDrawer(restoreFocus = false) {
    const filesBtn = document.getElementById('ag-ide-btn-files');
    const filesDrawer = document.getElementById('ag-ide-files-drawer');
    filesDrawerReqSeq += 1;
    if (filesDrawer) filesDrawer.hidden = true;
    if (filesBtn) {
      filesBtn.setAttribute('aria-pressed', 'false');
      if (restoreFocus && typeof filesBtn.focus === 'function') {
        try { filesBtn.focus({ preventScroll: true }); } catch { try { filesBtn.focus(); } catch { } }
      }
    }
  }

  function isLightVsCodeTheme() {
    const cls = document.body?.classList;
    return Boolean(cls && (cls.contains('vscode-light') || cls.contains('vscode-high-contrast-light')));
  }

  function syncThemeToMeterHost(host) {
    if (!host) return;
    const isLight = isLightVsCodeTheme();
    try {
      host.setAttribute('data-theme', isLight ? 'light' : 'dark');
    } catch { }
  }

  function openMeterPanel(target) {
    const cleanTarget = ['context', 'quota', 'tokens'].includes(target) ? target : 'context';
    desiredPanel = cleanTarget;
    syncViewTabs(cleanTarget);
    if (typeof globalThis.__AGContextMeter?.showPanel === 'function') {
      try {
        globalThis.__AGContextMeter.showPanel(cleanTarget);
        if (isAnyMeterPanelVisible()) {
          hideBootOverlay();
          return true;
        }
      } catch { }
    }
    const host = document.getElementById('ag-context-meter');
    const root = host?.shadowRoot;
    if (!root) return false;
    const btnId = cleanTarget === 'quota'
      ? 'badge-quota'
      : (cleanTarget === 'tokens' ? 'badge-tokens' : 'badge');
    const panelId = cleanTarget === 'quota'
      ? 'panel-quota'
      : (cleanTarget === 'tokens' ? 'panel-tokens' : 'panel');
    const panelNode = root.getElementById(panelId);
    const btnNode = root.getElementById(btnId);
    if (panelNode && panelNode.hidden !== false && btnNode && typeof btnNode.click === 'function') {
      btnNode.click();
    }
    if (isAnyMeterPanelVisible()) {
      hideBootOverlay();
      return true;
    }
    return false;
  }

  function ensurePanelVisible(target) {
    if (isAnyMeterPanelVisible()) {
      hideBootOverlay();
      return true;
    }
    return openMeterPanel(target || desiredPanel || bootConfig.defaultPanel || 'context');
  }

  function applyHostEmbedSetup() {
    const host = document.getElementById('ag-context-meter');
    const mount = document.getElementById('ag-ide-mount');
    if (!host) return false;
    if (mount && host.parentElement !== mount) {
      try { mount.appendChild(host); } catch { }
    }
    syncThemeToMeterHost(host);
    const root = host.shadowRoot;
    if (root && !root.getElementById('ag-ide-embed-style')) {
      const styleEl = document.createElement('style');
      styleEl.id = 'ag-ide-embed-style';
      styleEl.textContent = EMBED_STYLE_CSS;
      root.appendChild(styleEl);
    }
    if (mount && host.parentElement === mount && root && root.getElementById('ag-ide-embed-style')) {
      if (domObserver) {
        try { domObserver.disconnect(); } catch { }
        domObserver = null;
      }
      if (!bootSettled && isAnyMeterPanelVisible()) {
        hideBootOverlay();
      }
    }
    return true;
  }

  window.__AGContextMeterHostTransport = {
    backendSource: 'ide-bridge',
    version: String(bootConfig.version || ''),
    capabilities: bootConfig.capabilities || {},
    getActiveRoute() {
      if (!currentSessionId) return null;
      return { activeId: currentSessionId, panes: [currentSessionId] };
    },
    loadPanelLocale(langCode) {
      const clean = String(langCode || '').trim();
      if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(clean) || clean === 'en' || clean === 'zh-CN' || clean === 'zh-TW') {
        return Promise.resolve(null);
      }
      const existing = window.__AG_IDE_PANEL_LOCALES__ && window.__AG_IDE_PANEL_LOCALES__[clean];
      if (existing && typeof existing === 'object') {
        return Promise.resolve(existing);
      }
      return new Promise((resolve) => {
        const reqId = `locale_${++pendingReqSeq}_${Date.now()}`;
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          pendingRequests.delete(reqId);
          resolve(null);
        }, 8000);
        pendingRequests.set(reqId, {
          resolve: res => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            pendingRequests.delete(reqId);
            const bundle = res && typeof res === 'object' ? (res.bundle || null) : null;
            if (bundle && typeof bundle === 'object') {
              window.__AG_IDE_PANEL_LOCALES__ = Object.assign({}, window.__AG_IDE_PANEL_LOCALES__ || {}, { [clean]: bundle });
            }
            resolve(bundle);
          },
          reject: () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            pendingRequests.delete(reqId);
            resolve(null);
          }
        });
        postToHost({ type: 'load-panel-locale', reqId, lang: clean });
      });
    },
    invoke(route, body, opts) {
      return new Promise((resolve, reject) => {
        if (opts?.signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          return reject(err);
        }
        const reqId = `req_${++pendingReqSeq}_${Date.now()}`;
        let settled = false;
        const defaultRouteTimeoutMs = route === '/apply-update' ? 300000 : (route === '/accounts-action' ? 130000 : 30000);
        const timeoutMs = Number.isFinite(Number(opts?.timeoutMs)) ? Math.max(1000, Number(opts.timeoutMs)) : defaultRouteTimeoutMs;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          pendingRequests.delete(reqId);
          reject(new Error(`Bridge timeout for ${route}`));
        }, timeoutMs);

        const cleanup = () => {
          clearTimeout(timer);
          pendingRequests.delete(reqId);
        };

        if (opts?.signal && typeof opts.signal.addEventListener === 'function') {
          opts.signal.addEventListener('abort', () => {
            if (settled) return;
            settled = true;
            cleanup();
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          }, { once: true });
        }

        pendingRequests.set(reqId, {
          resolve: val => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(val);
          },
          reject: err => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          }
        });

        postToHost({
          type: 'bridge-invoke',
          reqId,
          route,
          body: body || {}
        });
      });
    }
  };

  window.addEventListener('ag-context-meter:booted', () => {
    applyHostEmbedSetup();
    openMeterPanel(desiredPanel);
  });

  window.addEventListener('error', ev => {
    if (!bootSettled) {
      const detail = ev?.message ? `${msg('webview.bootError')} (${ev.message})` : msg('webview.bootError');
      showBootError(detail);
    }
  });

  window.addEventListener('message', event => {
    const data = event?.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'bridge-result' && data.reqId) {
      const pending = pendingRequests.get(data.reqId);
      if (!pending) return;
      if (data.error) pending.reject(new Error(data.error));
      else pending.resolve(data.result);
      return;
    }
    if (data.type === 'sessions-update') {
      if (Array.isArray(data.sessions)) currentSessions = data.sessions;
      if (data.pinnedSessionId !== undefined) pinnedSessionId = data.pinnedSessionId || null;
      if (data.activeSessionId !== undefined) currentSessionId = data.activeSessionId || null;
      if (typeof data.connected === 'boolean') isConnected = data.connected;
      if (typeof data.workspaceUnmatched === 'boolean') workspaceUnmatched = data.workspaceUnmatched;
      if (typeof data.noWorkspaceFolder === 'boolean') noWorkspaceFolder = data.noWorkspaceFolder;
      renderSessionOptions();
      syncStatusDot();
      try { globalThis.__AGContextMeter?.tick?.(); } catch { }
      return;
    }
    if (data.type === 'show-panel' && data.panel) {
      openMeterPanel(data.panel);
      return;
    }
    if (data.type === 'ensure-panel') {
      if (data.panel) {
        desiredPanel = data.panel;
        syncViewTabs(desiredPanel);
      }
      ensurePanelVisible(desiredPanel);
      return;
    }
    if (data.type === 'refresh') {
      try { void globalThis.__AGContextMeter?.refreshQuotaForTest?.(true); } catch { }
      const drawer = document.getElementById('ag-ide-files-drawer');
      if (drawer && !drawer.hidden) {
        void refreshContextFilesDrawer();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) ensurePanelVisible(desiredPanel);
  });

  document.addEventListener('DOMContentLoaded', () => {
    renderSessionOptions();
    syncStatusDot();
    syncViewTabs(desiredPanel);

    document.getElementById('ag-ide-session-bar')?.addEventListener('click', ev => {
      ev.stopPropagation();
    });
    const sel = document.getElementById('ag-ide-session-select');
    sel?.addEventListener('change', () => {
      const nextPinned = sel.value || null;
      pinnedSessionId = nextPinned;
      currentSessionId = nextPinned || resolveAutoSessionId();
      renderSessionOptions();
      syncStatusDot();
      postToHost({ type: 'select-session', sessionId: nextPinned });
      try { globalThis.__AGContextMeter?.tick?.(); } catch { }
    });

    const tabButtons = Array.from(document.querySelectorAll('#ag-ide-view-tabs [data-ide-panel]'));
    for (let idx = 0; idx < tabButtons.length; idx += 1) {
      const tabBtn = tabButtons[idx];
      tabBtn.addEventListener('click', () => {
        const nextPanel = tabBtn.getAttribute('data-ide-panel') || 'context';
        openMeterPanel(nextPanel);
        postToHost({ type: 'panel-changed', panel: nextPanel });
      });
      tabBtn.addEventListener('keydown', ev => {
        if (!ev || tabButtons.length === 0) return;
        const isRtl = document.documentElement?.dir === 'rtl' || Boolean(bootConfig.rtl);
        const key = ev.key;
        let nextIdx = -1;
        if (key === 'ArrowRight') {
          nextIdx = isRtl
            ? (idx - 1 + tabButtons.length) % tabButtons.length
            : (idx + 1) % tabButtons.length;
        } else if (key === 'ArrowLeft') {
          nextIdx = isRtl
            ? (idx + 1) % tabButtons.length
            : (idx - 1 + tabButtons.length) % tabButtons.length;
        } else if (key === 'Home') {
          nextIdx = 0;
        } else if (key === 'End') {
          nextIdx = tabButtons.length - 1;
        } else {
          return;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const nextBtn = tabButtons[nextIdx];
        if (!nextBtn) return;
        const nextPanel = nextBtn.getAttribute('data-ide-panel') || 'context';
        openMeterPanel(nextPanel);
        postToHost({ type: 'panel-changed', panel: nextPanel });
        try { nextBtn.focus({ preventScroll: true }); } catch { try { nextBtn.focus(); } catch { } }
      });
    }

    const filesBtn = document.getElementById('ag-ide-btn-files');
    const filesDrawer = document.getElementById('ag-ide-files-drawer');
    filesBtn?.addEventListener('click', () => {
      if (!filesDrawer) return;
      const nextOpen = filesDrawer.hidden;
      if (nextOpen) {
        filesDrawer.hidden = false;
        filesBtn.setAttribute('aria-pressed', 'true');
        void refreshContextFilesDrawer();
      } else {
        closeContextFilesDrawer(false);
      }
    });
    filesDrawer?.addEventListener('keydown', ev => {
      if (ev?.key === 'Escape' && !filesDrawer.hidden) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeContextFilesDrawer(true);
      }
    });
    document.addEventListener('keydown', ev => {
      if (ev?.key === 'Escape' && filesDrawer && !filesDrawer.hidden) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeContextFilesDrawer(true);
      }
    });
    document.getElementById('ag-ide-btn-export')?.addEventListener('click', () => {
      postToHost({ type: 'export-session' });
    });
    const refreshBtn = document.getElementById('ag-ide-btn-refresh');
    refreshBtn?.addEventListener('click', () => {
      refreshBtn.classList.add('is-spinning');
      if (spinClearTimer) clearTimeout(spinClearTimer);
      spinClearTimer = setTimeout(() => {
        refreshBtn.classList.remove('is-spinning');
        spinClearTimer = null;
      }, 750);
      postToHost({ type: 'refresh-all' });
      try { void globalThis.__AGContextMeter?.refreshQuotaForTest?.(true); } catch { }
      if (filesDrawer && !filesDrawer.hidden) {
        void refreshContextFilesDrawer();
      }
    });
    const tabBtn = document.getElementById('ag-ide-btn-tab');
    if (bootConfig.viewMode === 'panel' && tabBtn) {
      tabBtn.hidden = true;
    } else {
      tabBtn?.addEventListener('click', () => {
        postToHost({ type: 'open-in-tab' });
      });
    }

    const retryBtn = document.getElementById('ag-ide-boot-retry');
    retryBtn?.addEventListener('click', () => {
      const overlay = document.getElementById('ag-ide-boot-overlay');
      const textEl = document.getElementById('ag-ide-boot-text');
      if (overlay) overlay.classList.remove('is-error');
      if (textEl) textEl.textContent = msg('webview.loading');
      retryBtn.hidden = true;
      postToHost({ type: 'retry-boot' });
    });

    domObserver = new MutationObserver(() => {
      applyHostEmbedSetup();
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });

    const themeObserver = new MutationObserver(() => {
      syncThemeToMeterHost(document.getElementById('ag-context-meter'));
    });
    if (document.body) {
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    applyHostEmbedSetup();
    postToHost({ type: 'webview-ready', viewMode: bootConfig.viewMode || 'sidebar' });

    let bootTicks = 0;
    bootWatcherTimer = setInterval(() => {
      bootTicks += 1;
      applyHostEmbedSetup();
      if (ensurePanelVisible(desiredPanel)) {
        hideBootOverlay();
        return;
      }
      if (bootTicks >= 25) {
        showBootError(msg('webview.bootError'));
      }
    }, 200);
    void refreshContextFilesDrawer();
  });
})();
