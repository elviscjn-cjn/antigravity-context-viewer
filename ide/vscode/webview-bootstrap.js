(function () {
  'use strict';

  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  let bootConfig = {};
  try {
    const raw = document.getElementById('ag-ide-boot-config')?.textContent || '{}';
    bootConfig = JSON.parse(raw);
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
  let workspaceUnmatched = Boolean(bootConfig.workspaceUnmatched);
  let noWorkspaceFolder = Boolean(bootConfig.noWorkspaceFolder);
  let pendingReqSeq = 0;
  const pendingRequests = new Map();
  let initialPanelOpened = false;

  const EMBED_STYLE_CSS = `
    :host {
      position: relative !important;
      display: flex !important;
      align-items: center !important;
      justify-content: flex-start !important;
      gap: 4px !important;
      width: 100% !important;
      height: 36px !important;
      padding: 0 8px !important;
      margin: 0 !important;
      border-bottom: 1px solid var(--ag-divider, rgba(255, 255, 255, 0.08));
      box-sizing: border-box !important;
      overflow-x: auto !important;
      overflow-y: hidden !important;
    }
    #panel,
    #panel-tokens,
    #panel-tokens.cost-compact-view,
    #panel-tokens.requests-wide-view,
    #panel-quota {
      position: absolute !important;
      top: 36px !important;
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
      border-left: none !important;
      border-right: none !important;
      border-bottom: none !important;
      box-shadow: none !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      transform: none !important;
    }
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
    #chinese-i18n-drawer,
    #proxy-notun-drawer,
    #row-panel-dock-mode,
    #dock-quick-open-actions,
    #settings-about-update-card,
    #btn-restart-host,
    #btn-apply-update,
    #btn-update-restart,
    #btn-quota-banner-restart,
    #quota-accounts-section .quota-subcard {
      display: none !important;
    }
    .switch-pill-btn:disabled {
      opacity: 0.42 !important;
      cursor: not-allowed !important;
    }
  `;

  function postToHost(payload) {
    if (vscode && typeof vscode.postMessage === 'function') {
      vscode.postMessage(payload);
    }
  }

  function renderSessionOptions() {
    const sel = document.getElementById('ag-ide-session-select');
    if (!sel) return;
    sel.textContent = '';

    if (!Array.isArray(currentSessions) || currentSessions.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = msg('webview.noSession');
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
    try {
      const res = await window.__AGContextMeterHostTransport.invoke('/context-env-inventory', {});
      if (res && res.ok && res.inventory) {
        renderContextFilesList(res.inventory);
      }
    } catch { }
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
    if (typeof globalThis.__AGContextMeter?.showPanel === 'function') {
      try {
        globalThis.__AGContextMeter.showPanel(cleanTarget);
        return true;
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
      return true;
    }
    return Boolean(panelNode && panelNode.hidden === false);
  }

  function ensurePanelVisible(target) {
    const host = document.getElementById('ag-context-meter');
    const root = host?.shadowRoot;
    if (!root) return false;
    const anyOpen = ['panel', 'panel-tokens', 'panel-quota'].some(id => {
      const node = root.getElementById(id);
      return Boolean(node && node.hidden === false);
    });
    if (!anyOpen) {
      return openMeterPanel(target || bootConfig.defaultPanel || 'context');
    }
    return true;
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
    if (!initialPanelOpened && root) {
      initialPanelOpened = true;
      const targetPanel = bootConfig.defaultPanel || 'context';
      setTimeout(() => {
        ensurePanelVisible(targetPanel);
      }, 40);
      setTimeout(() => {
        ensurePanelVisible(targetPanel);
      }, 260);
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
    invoke(route, body, opts) {
      return new Promise((resolve, reject) => {
        if (opts?.signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          return reject(err);
        }
        const reqId = `req_${++pendingReqSeq}_${Date.now()}`;
        let settled = false;
        const timeoutMs = route === '/accounts-action' ? 130000 : 30000;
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
      if (typeof data.workspaceUnmatched === 'boolean') workspaceUnmatched = data.workspaceUnmatched;
      if (typeof data.noWorkspaceFolder === 'boolean') noWorkspaceFolder = data.noWorkspaceFolder;
      renderSessionOptions();
      try { globalThis.__AGContextMeter?.tick?.(); } catch { }
      return;
    }
    if (data.type === 'show-panel' && data.panel) {
      openMeterPanel(data.panel);
      return;
    }
    if (data.type === 'ensure-panel') {
      ensurePanelVisible(data.panel);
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
    if (!document.hidden) ensurePanelVisible();
  });

  document.addEventListener('DOMContentLoaded', () => {
    renderSessionOptions();
    document.getElementById('ag-ide-session-bar')?.addEventListener('click', ev => {
      ev.stopPropagation();
    });
    const sel = document.getElementById('ag-ide-session-select');
    sel?.addEventListener('change', () => {
      const nextPinned = sel.value || null;
      pinnedSessionId = nextPinned;
      if (nextPinned) {
        currentSessionId = nextPinned;
      }
      postToHost({ type: 'select-session', sessionId: nextPinned });
    });
    const filesBtn = document.getElementById('ag-ide-btn-files');
    const filesDrawer = document.getElementById('ag-ide-files-drawer');
    filesBtn?.addEventListener('click', () => {
      if (!filesDrawer) return;
      const nextOpen = filesDrawer.hidden;
      filesDrawer.hidden = !nextOpen;
      filesBtn.setAttribute('aria-pressed', nextOpen ? 'true' : 'false');
      if (nextOpen) {
        void refreshContextFilesDrawer();
      }
    });
    document.getElementById('ag-ide-btn-refresh')?.addEventListener('click', () => {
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

    const domObserver = new MutationObserver(() => {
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
    void refreshContextFilesDrawer();
  });
})();
