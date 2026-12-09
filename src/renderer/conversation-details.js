function chatContextRows(data) {
  if (Array.isArray(data?.unifiedRows)) {
    const keyMap = {
      messages: 'messages',
      toolResults: 'toolResults',
      mcpTools: 'mcp',
      systemTools: 'tools',
      tools: 'tools',
      system: 'system',
      memoryFiles: 'memory',
      skills: 'skills',
      mcpInstructions: 'mcpInstructions',
      injection: 'injection',
      other: 'other',
      unaccounted: 'unaccounted'
    };
    const rows = [];
    for (const r of data.unifiedRows) {
      if (!r) continue;
      const mappedKey = keyMap[r.key] || r.key;
      const val = Number.isFinite(Number(r.tokens)) ? Number(r.tokens) : (Number.isFinite(Number(r.rawTokens)) ? Number(r.rawTokens) : null);
      if (val === null) continue;
      const children = Array.isArray(r.children)
        ? r.children.map(c => ({
          label: String(c?.label || c?.name || ''),
          tokens: Number.isFinite(Number(c?.tokens)) ? Number(c.tokens) : (Number.isFinite(Number(c?.rawTokens)) ? Number(c.rawTokens) : 0)
        })).filter(c => c.label)
        : [];
      rows.push({
        key: mappedKey,
        label: r.label || mappedKey,
        value: val,
        children,
        estimated: r.source === 'estimated'
      });
    }
    const deferredList = Array.isArray(data.unifiedDeferred) ? data.unifiedDeferred : [];
    for (const df of deferredList) {
      const val = Number(df?.tokens);
      if (!Number.isFinite(val) || val <= 0) continue;
      const isMcp = /mcp/i.test(String(df?.key || df?.label || ''));
      rows.push({
        key: isMcp ? 'deferredMcp' : 'deferredTools',
        label: df.label || (isMcp ? 'MCP tools (deferred)' : 'System tools (deferred)'),
        value: val,
        children: [],
        estimated: false
      });
    }
    return rows;
  }
  const aliases = {
    messages: ['chat messages', 'messages'], mcp: ['mcp tools'], tools: ['tools', 'system tools'],
    system: ['system prompt', 'system instructions'], memory: ['memory files', 'memories'],
    skills: ['skills'], mcpInstructions: ['mcp server instructions', 'mcp instructions'],
    rules: ['rules'], plugins: ['plugins'], agents: ['subagents'],
    deferredMcp: ['deferred mcp tools', 'mcp tools (deferred)'], deferredTools: ['deferred tools', 'system tools (deferred)']
  };
  const rows = new Map();
  for (const item of data.groups || []) {
    const name = String(item.label || '').trim(), lower = name.toLowerCase();
    const key = Object.keys(aliases).find(k => aliases[k].includes(lower)) || name;
    if (!key || item.tokens == null || !Number.isFinite(Number(item.tokens))) continue;
    const entry = rows.get(key) || { key, label: name, value: 0, children: [], estimated: false };
    entry.value += Number(item.tokens);
    if (Array.isArray(item.children)) entry.children.push(...item.children);
    rows.set(key, entry);
  }
  const rules = rows.get('rules');
  if (rules && !rows.has('memory')) {
    const files = rules.children.filter(c => /(?:^|[/\\])(?:agy-project-memory|memory)\.md$/i.test(c.label));
    const sum = files.reduce((v, c) => v + (Number(c.tokens) || 0), 0);
    if (files.length && sum <= rules.value) {
      rows.set('memory', { key: 'memory', value: sum, children: files });
      rules.value -= sum;
      rules.children = rules.children.filter(c => !files.includes(c));
    }
  }
  if (!rows.size) {
    const mappings = { user: 'messages', assistant: 'messages', thinking: 'messages', toolResults: 'messages', system: 'system', definitions: 'tools', skills: 'skills' };
    for (const item of data.estimates || []) {
      const key = mappings[item.key];
      if (!key || !(item.median > 0)) continue;
      const row = rows.get(key) || { key, value: 0, estimated: true, children: [] };
      row.value += item.median;
      rows.set(key, row);
    }
  }
  const ordered = ['messages', 'mcp', 'tools', 'system', 'memory', 'skills', 'mcpInstructions'];
  for (const key of rows.keys()) if (!ordered.includes(key) && !key.startsWith('deferred')) ordered.push(key);
  return [...ordered, 'deferredMcp', 'deferredTools'].map(key => rows.get(key) || { key, value: null, children: [] });
}

const CONVERSATION_DETAILS_FALLBACK_COPY = {
  'convDetails.title': 'Conversation details',
  'convDetails.resize': 'Resize conversation details',
  'convDetails.close': 'Close',
  'convDetails.moreActions': 'More actions',
  'convDetails.envHeading': 'Environment',
  'convDetails.noFolder': 'Not working in a folder',
  'convDetails.remoteCloud': 'Cloud',
  'convDetails.remoteControl': 'Remote Control',
  'convDetails.contextHeading': 'Context',
  'convDetails.usedPrefix': 'Used ',
  'convDetails.autoCompactThreshold': 'Auto-compaction threshold',
  'convDetails.auto': 'Auto',
  'convDetails.off': 'Off',
  'convDetails.thresholdSaveFailed': 'Could not save threshold',
  'convDetails.thresholdHint': 'Lower thresholds compact earlier messages sooner.',
  'convDetails.untilCompaction': 'Until compaction: ',
  'convDetails.autoCompactDefault': 'Using client default auto-compaction',
  'convDetails.autoCompactOff': 'Auto-compaction is off',
  'convDetails.compactChat': 'Compact chat',
  'convDetails.compactRetryHint': 'Retry in an idle local chat with an empty composer.',
  'convDetails.pluginsHeading': 'Plugins',
  'convDetails.loadPlugins': 'Load conversation plugins',
  'convDetails.reloadPlugins': 'Reload plugins',
  'convDetails.noPlugins': 'No plugins available in this chat',
  'convDetails.connectorsHeading': 'Connectors',
  'convDetails.noConnectors': 'No connectors configured',
  'convDetails.connectorsUnavailable': 'Connectors unavailable',
  'convDetails.outputsHeading': 'Outputs',
  'convDetails.showLess': 'Show less',
  'convDetails.showMore': 'Show more',
  'convDetails.catMessages': 'Messages',
  'convDetails.catToolResults': 'Tool results',
  'convDetails.catMcp': 'MCP tools',
  'convDetails.catTools': 'System tools',
  'convDetails.catSystem': 'System prompt',
  'convDetails.catMemory': 'Memory files',
  'convDetails.catSkills': 'Skills',
  'convDetails.catMcpInstructions': 'MCP server instructions',
  'convDetails.catRules': 'Project rules',
  'convDetails.catPlugins': 'Plugins',
  'convDetails.catAgents': 'Subagents',
  'convDetails.catInjection': 'Injections & rules',
  'convDetails.catOther': 'Other',
  'convDetails.catUnaccounted': 'Unattributed',
  'convDetails.catBuffer': 'Auto-compaction buffer',
  'convDetails.catFree': 'Available space',
  'convDetails.catDeferredMcp': 'MCP tools (deferred)',
  'convDetails.catDeferredTools': 'System tools (deferred)'
};

const CONVERSATION_DETAILS_STYLE_ID = 'ag-ws-conversation-details-style';

/**
 * 判定同时打开会话详情和右侧概览面板是否会挤压或盖住输入框右侧与发送按钮。
 * 剩余给中间会话区/输入框的可用宽度低于 minComposerWidth（默认 440px）时返回 true。
 */
function shouldTemporarilyCollapseOverview(metrics = {}) {
  const overviewW = Number(metrics.overviewWidth) || 0;
  const drawerW = Number(metrics.drawerWidth) || 0;
  if (overviewW <= 0 || drawerW <= 0) return false;
  const minComposer = Number.isFinite(Number(metrics.minComposerWidth)) ? Number(metrics.minComposerWidth) : 440;
  const composerW = Number(metrics.composerWidth);
  if (metrics.overviewOverlay) {
    const paneW = Number(metrics.paneWidth) || Number(metrics.dockWidth) || 0;
    if (paneW > 0) {
      // 2.39 原生概览为绝对定位浮层覆盖在对话区右侧，打开详情后会把对话区压窄 drawerW
      // 居中输入框右侧净余白不足 overviewW + 16px 时，概览会压住输入框右侧与发送按钮
      const paneAfterDrawer = Math.max(0, paneW - drawerW);
      const effectiveComposer = (Number.isFinite(composerW) && composerW > 0) ? composerW : 640;
      const rightGap = (paneAfterDrawer - effectiveComposer) / 2;
      return rightGap < (overviewW + 16);
    }
  }
  if (Number.isFinite(composerW) && composerW > 0) {
    // 若当前已有输入框宽度信息，扣除即将新增的会话详情宽度后不足 minComposer 则会遮挡右侧和发送按钮
    if ((composerW - drawerW) < minComposer && composerW < (minComposer + drawerW)) {
      return true;
    }
  }
  const dockW = Number(metrics.dockWidth) || 0;
  if (dockW > 0) {
    const leftW = Math.max(0, Number(metrics.leftSidebarWidth) || 0);
    const remaining = dockW - leftW - overviewW - drawerW;
    if (remaining < minComposer) return true;
  }
  return false;
}

/**
 * 协调会话详情打开时的概览暂收与关闭后的自动恢复；若用户中途自行操作过概览则以用户为准。
 */
function createOverviewAvoidanceController(bridge = null) {
  let tempCollapsed = false;
  let userTouched = false;
  let unsub = null;

  const onUserManualOverviewChange = () => {
    userTouched = true;
    tempCollapsed = false;
  };

  if (bridge && typeof bridge.onUserManualChange === 'function') {
    try {
      const maybeUnsub = bridge.onUserManualChange(onUserManualOverviewChange);
      if (typeof maybeUnsub === 'function') unsub = maybeUnsub;
    } catch { }
  }

  return {
    onDrawerOpen(metrics = {}) {
      if (!bridge || typeof bridge.isOpen !== 'function' || !bridge.isOpen()) return false;
      const overviewWidth = typeof bridge.getWidth === 'function' ? Number(bridge.getWidth()) || 0 : (Number(metrics.overviewWidth) || 0);
      if (!shouldTemporarilyCollapseOverview({ ...metrics, overviewWidth })) return false;
      tempCollapsed = true;
      userTouched = false;
      try { bridge.collapse?.(); } catch { }
      return true;
    },
    onDrawerClose(opts = {}) {
      if (opts.preserve) return false;
      const shouldRestore = tempCollapsed && !userTouched;
      tempCollapsed = false;
      userTouched = false;
      if (shouldRestore) {
        try { bridge.restore?.(); } catch { }
        return true;
      }
      return false;
    },
    onUserManualOverviewChange,
    isTemporarilyCollapsed() { return tempCollapsed && !userTouched; },
    dispose() {
      tempCollapsed = false;
      userTouched = false;
      try { unsub?.(); } catch { }
      unsub = null;
    }
  };
}

/**
 * 计算会话详情顶栏右侧预留宽度，仅避让真正位于面板右上角重叠区的原生控件，
 * 并限制最大留空比例，避免中文或长标题被挤成单字或竖排。
 */
function computeDrawerHeadEndPadding(bounds, bottom, controlRects = []) {
  const bLeft = Number(bounds?.left) || 0;
  const bRight = Number(bounds?.right) || 0;
  const bTop = Number(bounds?.top) || 0;
  const bWidth = Number(bounds?.width) || Math.max(0, bRight - bLeft);
  const overlapping = (Array.isArray(controlRects) ? controlRects : []).filter(r => {
    if (!r) return false;
    const w = Number(r.width) || 0;
    const l = Number(r.left);
    const t = Number(r.top);
    if (!(w > 0 && Number.isFinite(l) && Number.isFinite(t))) return false;
    return l >= (bLeft + Math.min(120, Math.floor(bWidth * 0.45))) && l < (bRight + 4) && t < (bTop + bottom);
  });
  if (!overlapping.length) return 12;
  const rawEnd = bRight - Math.min(...overlapping.map(r => Number(r.left))) + 6;
  const maxSafeEnd = Math.max(12, Math.floor(bWidth * 0.32));
  return Math.max(12, Math.min(Math.round(rawEnd), maxSafeEnd));
}

function createConversationDetails(deps) {
  if (typeof MutationObserver !== 'function' || typeof requestAnimationFrame !== 'function' || !document.body?.ownerDocument?.defaultView) {
    return { dispose() {}, schedule() {} };
  }
  const $ = (sel, scope = document) => scope.querySelector(sel);
  const tid = id => '[data-testid="' + id + '"]';
  const tr = (key, vars) => {
    if (typeof deps?.t === 'function') {
      const out = deps.t(key, vars);
      if (out && out !== key) return out;
    }
    return CONVERSATION_DETAILS_FALLBACK_COPY[key] || key;
  };
  const el = (tag, cls, copy) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (copy != null) node.textContent = copy;
    return node;
  };
  const markOwned = node => {
    if (!node || node.nodeType !== 1) return node;
    if (typeof markPluginOwnedNode === 'function') return markPluginOwnedNode(node);
    if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') return globalThis.__AG_MARK_PLUGIN_NODE__(node);
    try { node.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
    try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    return node;
  };
  const isRtlLang = () => {
    try {
      const lang = String(deps.language?.() || '').trim().toLowerCase();
      return lang === 'ar' || lang.startsWith('ar-');
    } catch {
      return false;
    }
  };
  const button = (label, action, cls = 'ag-ws-button') => {
    const node = el('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', event => { event.stopPropagation(); action(node); });
    return node;
  };
  const heading = label => el('h3', 'ag-ws-heading', label);

  let drawer, more, drawerWidth, stopSizing, contextTimer, onVisibilityChange, boundSid;
  let disposed = false, pluginBridge = false, frame = 0, previousRoute;
  let pressedTrigger;
  const overviewAvoidance = deps?.overviewBridge ? createOverviewAvoidanceController(deps.overviewBridge) : null;

  async function openRemoteControl() {
    closeDrawer();
    if (!$(tid('settings-sidebar'))) deps.openSettings();
    async function waitFor(selector) {
      for (let i = 0; i < 50 && !disposed; i++) {
        const node = $(selector);
        if (node) return node;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    const nav = await waitFor(tid('settings-nav-item-App'));
    if (!nav) return;
    nav.click();
    const target = await waitFor('#remote-control');
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.dispatchEvent(new CustomEvent('ag-settings-target', { bubbles: true, composed: true }));
  }

  function stopRefreshTimer() {
    if (contextTimer) {
      clearInterval(contextTimer);
      contextTimer = null;
    }
  }

  function closeDrawer(opts = {}) {
    stopRefreshTimer();
    if (onVisibilityChange) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      onVisibilityChange = null;
    }
    if (!drawer) return;
    const dockEl = drawer.parentElement;
    dockEl?.classList.remove('ag-ws-docked');
    dockEl?.classList.remove('ag-ws-shell-fallback');
    drawer.remove();
    more?.removeAttribute('aria-pressed');
    drawer = null;
    more = null;
    boundSid = null;
    stopSizing?.();
    stopSizing = null;
    overviewAvoidance?.onDrawerClose({ preserve: Boolean(opts.preserveOverview) });
  }

  function folderLabel() {
    return tr('convDetails.noFolder');
  }

  function environmentIcon(kind) {
    const paths = {
      folder: 'M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      cloud: 'M6 18a4.5 4.5 0 0 1-.7-8.94A7 7 0 0 1 18.8 9.5 4.25 4.25 0 0 1 18 18Z',
      computer: 'M3 5h18v12H3z M9 21h6m-3-4v4',
      remote: 'M3 4h18v13H3z M9 21h6m-3-4v4 M7 11h8m-3-3 3 3-3 3'
    };
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), pathNode = document.createElementNS(ns, 'path');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
      svg.setAttribute(key, value);
    }
    svg.classList.add('ag-ws-env-icon');
    pathNode.setAttribute('d', paths[kind]);
    svg.append(pathNode);
    return svg;
  }

  function mountDrawer(trigger, opts = {}) {
    try {
      closeDrawer({ preserveOverview: Boolean(opts.preserveOverview) });
      const sheet = trigger.closest('.agy-sheet') || $(tid('aux-pane-split'))?.closest('.agy-sheet') || $('.agy-sheet');
      const dock = sheet || document.getElementById('root')?.parentElement || document.body;
      const estimatedDockWidth = dock.getBoundingClientRect().width || innerWidth;
      const estimatedDrawerWidth = drawerWidth || Math.min(390, Math.max(300, estimatedDockWidth * 0.22));
      if (!opts.preserveOverview && overviewAvoidance) {
        const paneScope = trigger.closest?.('[data-pane-id], [data-cascade-id], [data-testid="conversation-view"]')
          || $(tid('overview-panel-host'), document)
          || dock;
        const overviewHost = $(tid('overview-panel-host'), paneScope) || $(tid('overview-panel-host'), document);
        const overviewGutter = $(tid('overview-panel-host-gutter'), paneScope) || $(tid('overview-panel-host-gutter'), document);
        const overviewOverlay = Boolean(
          overviewGutter
          && (overviewGutter.getBoundingClientRect().width > 20 || $(tid('overview-panel'), document)?.getBoundingClientRect?.().width > 20)
          && getComputedStyle(overviewGutter).position === 'absolute'
        );
        const paneW = Number(overviewHost?.getBoundingClientRect?.().width)
          || Number(paneScope?.getBoundingClientRect?.().width)
          || estimatedDockWidth;
        const composerInput = $(tid('composer'), paneScope)
          || $(tid('chat-input'), paneScope)
          || $('[contenteditable="true"], textarea', paneScope);
        const composerNode = composerInput?.closest?.('form') || composerInput || paneScope;
        const composerW = Number(composerNode?.getBoundingClientRect?.().width) || 0;
        const sidebarNode = $('[data-testid="sidebar"], aside[data-sidebar], nav[aria-label]', document);
        const leftSidebarW = (sidebarNode && !dock.contains(sidebarNode))
          ? (Number(sidebarNode.getBoundingClientRect?.().width) || 0)
          : 0;
        overviewAvoidance.onDrawerOpen({
          dockWidth: estimatedDockWidth,
          paneWidth: paneW,
          leftSidebarWidth: leftSidebarW,
          drawerWidth: estimatedDrawerWidth,
          composerWidth: composerW,
          overviewOverlay
        });
      }
      const panel = markOwned(el('aside', 'ag-ws-drawer ag-ws-surface'));
      panel.setAttribute('dir', isRtlLang() ? 'rtl' : 'ltr');
      panel.setAttribute('aria-label', tr('convDetails.title'));
      dock.classList.add('ag-ws-docked');
      if (!sheet) dock.classList.add('ag-ws-shell-fallback');
      const splitter = el('div', 'ag-ws-sash');
      splitter.setAttribute('role', 'separator');
      splitter.setAttribute('aria-orientation', 'vertical');
      splitter.tabIndex = 0;
      splitter.setAttribute('aria-label', tr('convDetails.resize'));
      panel.append(splitter);
      dock.append(panel);
      const resize = (value) => {
        const total = dock.getBoundingClientRect().width || innerWidth;
        const min = Math.min(244, Math.floor(total * 0.48)), max = Math.max(min, Math.min(720, Math.floor(total * 0.65)));
        const width = Math.max(min, Math.min(max, value));
        panel.style.setProperty('--ag-ws-width', width + 'px');
        splitter.setAttribute('aria-valuemin', min);
        splitter.setAttribute('aria-valuemax', max);
        splitter.setAttribute('aria-valuenow', width);
      };
      const fit = () => {
        resize(drawerWidth || Math.min(390, Math.max(300, dock.clientWidth * 0.22)));
        const bounds = panel.getBoundingClientRect();
        const strip = [...dock.querySelectorAll('[data-side-panel-strip], [data-main-content-header]')].find(n => n.getBoundingClientRect().height > 0);
        const ref = strip?.getBoundingClientRect() || trigger.getBoundingClientRect();
        const bottom = Math.max(32, ref.bottom - bounds.top);
        const center = trigger.getBoundingClientRect();
        const topInset = Math.max(0, center.top + center.height / 2 - bounds.top - bottom / 2);
        panel.style.setProperty('--ag-ws-head-height', bottom + 'px');
        panel.style.setProperty('--ag-ws-head-inset', (topInset * 2) + 'px');
        const controlRects = [...document.querySelectorAll('[data-testid="toggle-aux-sidebar"],[data-testid="toggle-maximize-pane"]')]
          .map(n => n.getBoundingClientRect());
        panel.style.setProperty('--ag-ws-head-end', computeDrawerHeadEndPadding(bounds, bottom, controlRects) + 'px');
      };
      let drag;
      const end = () => { drag = null; panel.classList.remove('ag-ws-dragging'); };
      splitter.onpointerdown = e => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag = { x: e.clientX, width: panel.getBoundingClientRect().width };
        splitter.setPointerCapture(e.pointerId);
        panel.classList.add('ag-ws-dragging');
      };
      splitter.onpointermove = e => {
        if (drag) {
          resize(drag.width + drag.x - e.clientX);
          drawerWidth = Number(splitter.getAttribute('aria-valuenow'));
        }
      };
      splitter.onpointerup = splitter.onpointercancel = splitter.onlostpointercapture = end;
      splitter.onkeydown = e => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const delta = e.key === 'Home' ? -Infinity : e.key === 'End' ? Infinity : e.key === 'ArrowLeft' ? 16 : -16;
        resize(panel.getBoundingClientRect().width + delta);
        drawerWidth = Number(splitter.getAttribute('aria-valuenow'));
      };
      const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
      observer?.observe(dock);
      observer?.observe(panel);
      const layoutObserver = new MutationObserver(fit);
      layoutObserver.observe(dock, { attributes: true, subtree: true, attributeFilter: ['data-side-panel-docked', 'data-aux-pane-open', 'data-side-panel-maximized'] });
      fit();
      stopSizing = () => {
        observer?.disconnect();
        layoutObserver.disconnect();
        dock.classList.remove('ag-ws-shell-fallback');
      };
      drawer = panel;
      more = trigger;
      trigger.setAttribute('aria-pressed', 'true');
      const content = el('div', 'ag-ws-drawer-scroll');
      panel.append(content);
      installDrawer(content, trigger);
    } catch {
      closeDrawer();
      setTimeout(() => {
        try {
          if (trigger?.isConnected) trigger.click();
        } catch { }
      }, 0);
    }
  }

  // Only inspect the native extension menu on explicit user click; never disturb open menus or steal focus.
  async function nativePluginItems(trigger, onItems) {
    if (!trigger.matches(tid('titlebar-more-actions'))) { onItems([]); return true; }
    if (pluginBridge) return false;
    const existingMenu = document.querySelector('[role="menu"]');
    if (existingMenu && existingMenu.isConnected) return false;
    pluginBridge = true;
    const prevActive = document.activeElement;
    const wait = async (find) => {
      for (let i = 0; i < 24; i++) {
        const value = find();
        if (value) return value;
        await new Promise(r => setTimeout(r, 20));
      }
    };
    const popup = control => document.getElementById(control.getAttribute('aria-controls') || '') ||
      (control.id && [...document.querySelectorAll('[role="menu"]')].find(m => m.getAttribute('aria-labelledby') === control.id));
    const key = (node, value) => node.dispatchEvent(new KeyboardEvent('keydown', { key: value, code: value, bubbles: true, cancelable: true }));
    let menu, sub, entry;
    try {
      if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
      menu = await wait(() => popup(trigger));
      if (!menu) return false;
      menu.classList.add('ag-ws-menu-source');
      entry = $(tid('plugins-submenu-trigger'), menu);
      if (!entry) { onItems([]); return true; }
      entry.focus({ preventScroll: true });
      key(entry, 'ArrowRight');
      const nodes = () => popup(entry) || [...document.querySelectorAll('[role="menu"]')].find(m =>
        m !== menu && $(tid('plugins-submenu-item') + ',' + tid('plugins-submenu-mcp-app-item') + ',' + tid('plugins-submenu-empty'), m));
      sub = await wait(nodes);
      if (!sub) { entry.click(); sub = await wait(nodes); }
      if (!sub) return false;
      sub.classList.add('ag-ws-menu-source');
      onItems([...sub.querySelectorAll(tid('plugins-submenu-item') + ',' + tid('plugins-submenu-mcp-app-item'))]);
      return true;
    } finally {
      if (sub?.isConnected) key(sub, 'Escape');
      if (menu?.isConnected) key(menu, 'Escape');
      if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
      menu?.classList.remove('ag-ws-menu-source');
      sub?.classList.remove('ag-ws-menu-source');
      pluginBridge = false;
      try {
        if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') {
          prevActive.focus({ preventScroll: true });
        }
      } catch { }
    }
  }

  function renderDrawerContext(box, sid, menu) {
    const colors = {
      messages: '#357bea',
      toolResults: '#e76624',
      mcp: '#00a888',
      tools: '#e76624',
      system: '#efa900',
      memory: '#888',
      skills: '#9c9c9c',
      mcpInstructions: '#888',
      injection: '#95959d',
      other: '#9c9c9c',
      unaccounted: '#707078',
      buffer: '#b8b8b8',
      free: '#e3e3e3'
    };
    const getLabels = () => ({
      messages: tr('convDetails.catMessages'),
      toolResults: tr('convDetails.catToolResults'),
      mcp: tr('convDetails.catMcp'),
      tools: tr('convDetails.catTools'),
      system: tr('convDetails.catSystem'),
      memory: tr('convDetails.catMemory'),
      skills: tr('convDetails.catSkills'),
      mcpInstructions: tr('convDetails.catMcpInstructions'),
      rules: tr('convDetails.catRules'),
      plugins: tr('convDetails.catPlugins'),
      agents: tr('convDetails.catAgents'),
      injection: tr('convDetails.catInjection'),
      other: tr('convDetails.catOther'),
      unaccounted: tr('convDetails.catUnaccounted'),
      buffer: tr('convDetails.catBuffer'),
      free: tr('convDetails.catFree'),
      deferredMcp: tr('convDetails.catDeferredMcp'),
      deferredTools: tr('convDetails.catDeferredTools')
    });
    const langTag = () => {
      try { return deps.language?.() || 'en'; } catch { return 'en'; }
    };
    const fmt = n => {
      if (n == null) return '—';
      const sharedFmt = globalThis.__AGCompactRightPane?.formatTokensDisplay;
      if (typeof sharedFmt === 'function') {
        return sharedFmt(n, langTag(), { dashWhenMissing: true });
      }
      return new Intl.NumberFormat(langTag(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    };
    const pct = (n, total) => {
      if (n == null || !(total > 0)) return '—';
      const sharedPct = globalThis.__AGCompactRightPane?.formatPctDisplay;
      if (typeof sharedPct === 'function') {
        return sharedPct(100 * n / total, { lang: langTag(), dashWhenMissing: true });
      }
      return (100 * n / total).toLocaleString(langTag(), { maximumFractionDigits: 1 }) + '%';
    };
    let previous = '', busy = false;
    function draw(force = false) {
      if (!menu.isConnected || document.hidden || (busy && !force)) return;
      const data = deps.context(sid) || {};
      const { used, limit, threshold, automatic } = data;
      const rows = chatContextRows(data);
      const signature = JSON.stringify([langTag(), used, limit, threshold, automatic, data.canCompact, rows]);
      if (!force && (signature === previous || box.contains(document.activeElement))) return;
      previous = signature;
      const prevScrollTop = menu.scrollTop;
      const opened = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.group));
      const labels = getLabels();
      box.replaceChildren(heading(tr('convDetails.contextHeading')));
      const title = el('div', 'ag-ws-line ag-ws-ctx-title');
      title.append(el('span', '', tr('convDetails.usedPrefix') + pct(used, limit)), el('span', 'ag-ws-muted', fmt(used) + ' / ' + fmt(limit)));
      box.append(title);
      const gauge = el('div', 'ag-ws-context-bar');
      gauge.setAttribute('aria-label', title.textContent);
      box.append(gauge);
      const fill = (value, color) => {
        if (!(limit > 0 && value > 0)) return;
        const segment = el('i');
        segment.style.width = Math.max(0, 100 * value / limit) + '%';
        segment.style.background = color;
        gauge.append(segment);
      };
      const segments = rows.filter(r => !r.key.startsWith('deferred') && r.value > 0);
      const sum = segments.reduce((n, r) => n + r.value, 0);
      if (used != null && limit > 0) {
        const scale = sum > used ? used / sum : 1;
        for (const r of segments) fill(r.value * scale, colors[r.key] || '#959595');
        fill(Math.max(0, used - sum), '#92baf4');
      }
      const target = limit > 0 && automatic ? Math.round(limit * threshold / 100) : null;
      const rawFree = used != null && limit > 0 ? Math.max(0, limit - used) : null;
      const reserve = rawFree == null ? null : target == null ? 0 : Math.min(rawFree, limit - target);
      const free = rawFree == null ? null : rawFree - reserve;
      fill(reserve, colors.buffer);
      const line = el('label', 'ag-ws-line ag-ws-ctx-threshold');
      line.append(el('span', '', tr('convDetails.autoCompactThreshold')));
      const select = el('select');
      select.setAttribute('aria-label', line.textContent);
      const off = el('option', '', tr('convDetails.auto'));
      off.value = 'off';
      select.append(off);
      for (const value of [...new Set([50, 65, 75, 85, 90, 95, 99, threshold].filter(Number.isInteger))].sort((a, b) => a - b)) {
        const o = el('option', '', (limit ? fmt(Math.round(limit * value / 100)) + ' · ' : '') + value + '%');
        o.value = String(value);
        select.append(o);
      }
      select.value = automatic ? String(threshold) : 'off';
      select.disabled = typeof deps.setThreshold !== 'function';
      select.onchange = async () => {
        busy = true;
        select.disabled = true;
        let result;
        try { result = await deps.setThreshold(select.value === 'off' ? null : Number(select.value)); }
        finally { busy = false; draw(true); }
        if (!result?.ok) box.append(el('small', 'ag-ws-error', tr('convDetails.thresholdSaveFailed')));
      };
      line.append(select);
      box.append(line, el('small', 'ag-ws-muted', tr('convDetails.thresholdHint')));
      function metric(row) {
        const item = el('div', 'ag-ws-ctx-metric');
        item.dataset.group = row.key;
        const dot = el('i');
        dot.style.background = colors[row.key] || '#aaa';
        const label = labels[row.key] || row.label || row.key;
        const value = (row.estimated ? '≈ ' : '') + fmt(row.value);
        item.append(dot, el('span', '', label), el('span', '', value), el('span', '', row.key.startsWith('deferred') ? '—' : pct(row.value, limit)));
        return item;
      }
      const list = el('div', 'ag-ws-ctx-metrics');
      for (const row of rows.filter(r => !r.key.startsWith('deferred'))) list.append(metric(row));
      list.append(metric({ key: 'buffer', value: reserve }), metric({ key: 'free', value: free }));
      for (const row of rows.filter(r => r.key.startsWith('deferred'))) list.append(metric(row));
      box.append(list);
      for (const row of rows.filter(r => r.children.length)) {
        const details = el('details', 'ag-ws-ctx-details');
        details.dataset.group = row.key;
        details.open = opened.has(row.key);
        const summary = el('summary', '', (labels[row.key] || row.label) + ' · ' + row.children.length);
        details.append(summary);
        for (const child of row.children) {
          const item = el('div', 'ag-ws-line');
          item.append(el('span', '', child.label), el('span', 'ag-ws-muted', fmt(child.tokens)));
          details.append(item);
        }
        box.append(details);
      }
      const footer = el('div', 'ag-ws-line ag-ws-ctx-footer');
      const remaining = target != null && used != null ? Math.max(0, target - used) : null;
      footer.append(el('span', 'ag-ws-muted', automatic ? tr('convDetails.untilCompaction') + fmt(remaining) : tr('convDetails.autoCompactDefault')));
      const compact = button(tr('convDetails.compactChat'), async () => {
        busy = true;
        compact.disabled = true;
        let ok = false;
        try { ok = await deps.compact(sid); } finally { busy = false; draw(true); }
        if (!ok && box.isConnected) box.append(el('small', 'ag-ws-muted', tr('convDetails.compactRetryHint')));
      });
      compact.disabled = !data.canCompact;
      footer.append(compact);
      box.append(footer);
      menu.scrollTop = prevScrollTop;
    }
    draw();
    if (sid) Promise.resolve(deps.refreshContext?.(sid)).then(() => draw()).catch(() => { });
    return draw;
  }

  function installDrawer(menu, trigger) {
    const intro = el('section', 'ag-ws-intro'), title = el('header', 'ag-ws-line');
    title.append(heading(tr('convDetails.title')), button('×', closeDrawer));
    title.lastChild.setAttribute('aria-label', tr('convDetails.close'));
    if (trigger.matches(tid('titlebar-more-actions'))) {
      const nativeMenu = button('⋮', () => trigger.click());
      nativeMenu.title = tr('convDetails.moreActions');
      nativeMenu.setAttribute('aria-label', nativeMenu.title);
      title.insertBefore(nativeMenu, title.lastChild);
      title.firstChild.style.marginInlineEnd = 'auto';
    }
    const scope = trigger.closest('[data-pane-id], [data-cascade-id], [data-testid="conversation-view"]') || document;

    const environment = el('div', 'ag-ws-section');
    environment.append(heading(tr('convDetails.envHeading')));
    const location = $(tid('location-selector-trigger'), scope) || $(tid('location-selector-trigger'));
    const sid = deps.conversation(trigger);
    boundSid = sid;
    const info = deps.environment(sid);
    const remote = info.remote || /cloud|remote|ssh|\u8fdc\u7a0b|\u9060\u7aef/i.test((location?.getAttribute('aria-label') || '') + ' ' + (location?.textContent || ''));

    const projectControl = $(tid('project-selector-trigger'), scope) || $(tid('project-selector-trigger'));
    const folderHint = (projectControl?.getAttribute('aria-label') || '').match(/\(((?:[a-z]:[\\/]|\/|\\\\).*)\)\s*$/i)?.[1];
    const rawProject = projectControl?.textContent?.trim() || '';
    const project = /^(?:no project|outside of projects?|\u65e0\u9879\u76ee|\u7121\u5c08\u6848|\u672a\u9009\u62e9\u9879\u76ee)$/i.test(rawProject) ? '' : rawProject;
    const where = el('p', 'ag-ws-place ag-ws-env-row');
    const setPlace = p => {
      const label = remote ? tr('convDetails.remoteCloud') : p || folderLabel();
      where.replaceChildren(environmentIcon(remote ? 'cloud' : p ? 'folder' : 'computer'), el('span', '', label));
      where.title = label;
    };
    setPlace(info.path || folderHint || project);
    environment.append(where);
    const addAction = (icon, label, action) => {
      const node = button(label, action, 'ag-ws-action ag-ws-env-row');
      node.prepend(environmentIcon(icon));
      environment.append(node);
    };
    // Optional environment actions can mount here without owning the drawer.
    document.dispatchEvent(new CustomEvent('ag-conversation-environment', {
      detail: { container: environment, conversation: sid, remote, close: closeDrawer }
    }));
    addAction('remote', tr('convDetails.remoteControl'), openRemoteControl);
    const ctx = el('div', 'ag-ws-section ag-ws-context');
    title.classList.add('ag-ws-drawer-head');
    menu.before(title);
    intro.append(environment, ctx);
    menu.prepend(intro);
    const drawContext = renderDrawerContext(ctx, sid, menu);

    const plugins = el('section', 'ag-ws-section');
    plugins.append(heading(tr('convDetails.pluginsHeading')));
    menu.append(plugins);
    const entries = el('div', 'ag-ws-plugin-list');
    plugins.append(entries);
    const pluginName = item => item.querySelector('.truncate')?.textContent.trim() || item.textContent.trim();
    const pluginKey = item => [item.dataset.testid, item.dataset.sidecarId || '', pluginName(item)].join('/');
    const showPlugins = async () => {
      const empty = () => entries.replaceChildren(el('small', 'ag-ws-muted', tr('convDetails.noPlugins')));
      entries.textContent = '';
      const ok = await nativePluginItems(trigger, items => {
        if (!entries.isConnected) return;
        if (!items.length) { empty(); return; }
        for (const item of items) {
          const id = pluginKey(item);
          const btn = button(pluginName(item), async () => {
            const opened = await nativePluginItems(trigger, current => {
              const match = current.find(it => pluginKey(it) === id);
              if (match) match.click(); else void setTimeout(showPlugins, 0);
            });
            if (!opened && entries.isConnected) void showPlugins();
          }, 'ag-ws-action ag-ws-plugin');
          const icon = item.firstElementChild;
          if (icon && icon !== item.querySelector('.truncate') && icon.querySelector('img,svg')) {
            const copy = icon.cloneNode(true);
            copy.setAttribute('aria-hidden', 'true');
            btn.prepend(copy);
          }
          entries.append(btn);
        }
      });
      if (!ok && entries.isConnected) {
        entries.replaceChildren(button(tr('convDetails.reloadPlugins'), showPlugins, 'ag-ws-action ag-ws-plugin-load'));
      }
    };
    // Read native plugin items only when the user explicitly clicks, avoiding menu flashes or focus theft.
    if (trigger.matches(tid('titlebar-more-actions'))) {
      entries.replaceChildren(button(tr('convDetails.loadPlugins'), showPlugins, 'ag-ws-action ag-ws-plugin-load'));
    } else {
      entries.replaceChildren(el('small', 'ag-ws-muted', tr('convDetails.noPlugins')));
    }

    const connectors = el('section', 'ag-ws-section');
    connectors.append(heading(tr('convDetails.connectorsHeading')));
    menu.append(connectors);
    const outputs = el('section', 'ag-ws-section');
    connectors.after(outputs);
    let outputKey, showAll = false;
    const showOutputs = () => {
      const langNow = (() => { try { return deps.language?.() || 'en'; } catch { return 'en'; } })();
      const files = deps.outputs?.(sid) || [], keyStr = JSON.stringify([langNow, showAll, files]);
      if (keyStr === outputKey) return;
      outputKey = keyStr;
      outputs.hidden = !files.length;
      outputs.replaceChildren();
      if (!files.length) return;
      outputs.append(heading(tr('convDetails.outputsHeading')));
      for (const p of (showAll ? files : files.slice(0, 5))) {
        const file = el('p', 'ag-ws-output', p.split(/[\\/]/).pop());
        file.title = p;
        outputs.append(file);
      }
      if (files.length > 5) {
        outputs.append(button(showAll ? tr('convDetails.showLess') : tr('convDetails.showMore'), () => { showAll = !showAll; showOutputs(); }));
      }
    };
    showOutputs();

    const startRefreshTimer = () => {
      stopRefreshTimer();
      if (document.hidden || disposed || !menu.isConnected) return;
      contextTimer = setInterval(() => {
        if (document.hidden) { stopRefreshTimer(); return; }
        if (menu.isConnected && drawer?.contains(menu)) {
          drawContext();
          showOutputs();
        } else {
          stopRefreshTimer();
        }
      }, 2000);
    };
    onVisibilityChange = () => {
      if (document.hidden) {
        stopRefreshTimer();
      } else if (menu.isConnected && drawer?.contains(menu)) {
        drawContext();
        showOutputs();
        startRefreshTimer();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    startRefreshTimer();

    Promise.resolve(remote ? { ok: false } : deps.connectors()).catch(() => ({ ok: false })).then(res => {
      if (!connectors.isConnected) return;
      if (res.ok && res.connectors?.length) {
        for (const name of res.connectors) connectors.append(el('p', '', name));
      } else {
        connectors.append(el('p', 'ag-ws-muted', res.ok ? tr('convDetails.noConnectors') : tr('convDetails.connectorsUnavailable')));
      }
    });
  }

  function sync() {
    frame = 0;
    if (disposed) return;
    const currentRoute = deps.conversation();
    if (drawer && (!drawer.isConnected || !more?.isConnected)) {
      closeDrawer();
    } else if (drawer && boundSid) {
      const triggerSidNow = deps.conversation(more);
      if (triggerSidNow && triggerSidNow !== boundSid) {
        closeDrawer();
      }
    } else if (drawer && previousRoute !== currentRoute) {
      closeDrawer();
    }
    previousRoute = currentRoute;
    for (const toolbar of document.querySelectorAll(tid('pane-titlebar-toolbar'))) {
      const native = $(tid('titlebar-more-actions'), toolbar.parentElement), old = $('.ag-ws-fallback', toolbar);
      if (native) { old?.remove(); continue; }
      if (!old) {
        const trigger = markOwned(button('⋮', node => drawer ? closeDrawer() : mountDrawer(node), 'ag-ws-button ag-ws-fallback'));
        trigger.setAttribute('aria-label', tr('convDetails.title'));
        toolbar.append(trigger);
      }
    }
  }

  function schedule() { if (!disposed && !frame) frame = requestAnimationFrame(sync); }

  const keyHandler = event => {
    if (event.key === 'Escape' && drawer?.contains(event.target)) {
      const trigger = more;
      closeDrawer();
      trigger?.focus();
    }
  };
  const triggerEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown'];
  const onMore = event => {
    const trigger = event.target.closest?.(tid('titlebar-more-actions'));
    if (!trigger || (pluginBridge && !event.isTrusted) || (event.button != null && event.button !== 0)) return;
    if (event.shiftKey || event.altKey) return;
    if (event.type === 'pointerdown') pressedTrigger = trigger;
    if (event.type === 'click') {
      const userActivation = event.isTrusted || pressedTrigger === trigger;
      pressedTrigger = null;
      if (!userActivation) return;
    }
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'click' || (event.type === 'keydown' && !event.repeat)) {
      if (drawer && more === trigger) closeDrawer(); else mountDrawer(trigger);
    }
  };
  for (const event of triggerEvents) document.addEventListener(event, onMore, true);

  const isTypingActive = () => {
    const ts = Number(globalThis.__AG_METER_LAST_TYPING_AT__ || 0);
    if (!ts) return false;
    const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
    return (now - ts) >= 0 && (now - ts) < 400;
  };
  const watch = [tid('pane-titlebar-toolbar'), tid('titlebar-more-actions'), '[data-cascade-id]'].join(',');
  const observer = new MutationObserver(records => {
    const activeEl = document.activeElement;
    const activeEditable = activeEl && activeEl.nodeType === 1 && (activeEl.isContentEditable === true || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') ? activeEl : null;
    const filtered = activeEditable
      ? records.filter(r => r.target !== activeEditable && !activeEditable.contains?.(r.target))
      : records;
    if (!filtered.length) return;
    if (isTypingActive() && filtered.every(r => r.type !== 'attributes' && !(r.target?.getAttribute?.('data-ag-typing-fx') === null && [...r.addedNodes, ...r.removedNodes].some(n => n?.matches?.(watch))))) {
      return;
    }
    if (filtered.some(r => r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes]
      .some(n => n.matches?.(watch) || n.querySelector?.(watch)))) schedule();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-cascade-id'] });
  document.addEventListener('keydown', keyHandler, true);
  document.getElementById(CONVERSATION_DETAILS_STYLE_ID)?.remove();
  const style = el('style');
  style.id = CONVERSATION_DETAILS_STYLE_ID;
  style.textContent = conversationDetailsCss;
  document.head.append(style);
  sync();

  function setLang() {
    if (disposed) return;
    document.querySelectorAll('.ag-ws-fallback').forEach(node => {
      node.setAttribute('aria-label', tr('convDetails.title'));
    });
    if (!drawer || !drawer.isConnected || !more?.isConnected) return;
    const prevScrollEl = $('.ag-ws-drawer-scroll', drawer);
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
    const openedGroups = new Set([...drawer.querySelectorAll('details[open]')].map(d => d.dataset.group).filter(Boolean));
    const triggerRef = more;
    mountDrawer(triggerRef, { preserveOverview: true });
    if (!drawer) return;
    const nextScrollEl = $('.ag-ws-drawer-scroll', drawer);
    for (const d of drawer.querySelectorAll('details.ag-ws-ctx-details')) {
      if (openedGroups.has(d.dataset.group)) d.open = true;
    }
    if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;
  }

  return {
    schedule,
    setLang,
    dispose() {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      closeDrawer();
      overviewAvoidance?.dispose?.();
      style.remove();
      document.querySelectorAll('.ag-ws-fallback').forEach(n => n.remove());
      document.removeEventListener('keydown', keyHandler, true);
      for (const event of triggerEvents) document.removeEventListener(event, onMore, true);
    }
  };
}

const conversationDetailsCss = `
.ag-ws-surface{box-sizing:border-box;color:var(--foreground,CanvasText);background:var(--background,Canvas);font:inherit}
.ag-ws-line{display:flex;align-items:center;justify-content:space-between;gap:6px}
.ag-ws-heading{font-size:inherit;font-weight:600;line-height:1.45;margin:0}
.ag-ws-button,.ag-ws-action{font:inherit;cursor:pointer;text-align:start;padding:4px 8px;border-radius:7px}
.ag-ws-action{display:block;width:100%;padding:7px 8px}
.ag-ws-button:hover,.ag-ws-action:hover{background:var(--secondary,#8882);color:var(--foreground,currentColor)}
.ag-ws-muted{color:var(--muted-foreground,GrayText)}
.ag-ws-section{border-top:1px solid var(--border,#8884);margin-top:10px;padding-top:10px}
.ag-ws-error{color:#c84942}
.ag-ws-docked{min-width:0}.ag-ws-shell-fallback{display:flex!important;flex-direction:row!important}.ag-ws-shell-fallback>#root,.ag-ws-docked>[data-testid="aux-pane-split"]{min-width:0;flex:1 1 0%}.ag-ws-drawer{position:relative;align-self:stretch;width:var(--ag-ws-width);min-width:0;flex:0 0 var(--ag-ws-width);height:100%;border:0;border-inline-start:1px solid var(--border,#8884);border-radius:0;overflow:visible;z-index:1}.ag-ws-drawer{display:flex;flex-direction:column}.ag-ws-drawer-head{box-sizing:border-box;min-height:var(--ag-ws-head-height,40px);height:var(--ag-ws-head-height,40px);flex:none;padding-block-start:var(--ag-ws-head-inset,0px);padding-block-end:0;padding-inline-start:14px;padding-inline-end:var(--ag-ws-head-end,12px);border-bottom:1px solid var(--border,#8884);background:var(--shell-canvas,var(--background,Canvas))}.ag-ws-drawer-head h3{line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1 1 auto}.ag-ws-drawer-head .ag-ws-button{flex:0 0 auto}.ag-ws-drawer-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:14px 16px;box-sizing:border-box}.ag-ws-sash{position:absolute;inset-block:0;inset-inline-start:-4px;inset-inline-end:auto;width:8px;cursor:col-resize;touch-action:none;z-index:2}.ag-ws-sash:is(:hover,:focus-visible)::after,.ag-ws-dragging .ag-ws-sash::after{content:'';position:absolute;inset:0 3px;background:var(--primary,#4783d4)}.ag-ws-dragging::after{content:'';position:fixed;inset:0;z-index:1;cursor:col-resize}.ag-ws-menu-source{opacity:0!important;pointer-events:none!important}.ag-ws-drawer .ag-ws-section p{margin:6px 0;font-size:13px}.ag-ws-env-row,.ag-ws-plugin{display:flex;align-items:center;gap:10px;width:100%;min-height:32px}.ag-ws-drawer .ag-ws-env-row{padding:4px 6px;margin:0}.ag-ws-env-icon{width:16px;height:16px;flex-shrink:0;color:var(--muted-foreground,GrayText)}.ag-ws-env-row span{min-width:0;overflow-wrap:anywhere}
.ag-ws-context{font-size:13px}.ag-ws-ctx-title{margin:12px 0 4px;font-variant-numeric:tabular-nums}.ag-ws-context-bar{height:5px;border-radius:4px;overflow:hidden;background:var(--border,#8884);display:flex;gap:0}.ag-ws-context-bar i{display:block;flex-shrink:0;border-inline-end:1px solid var(--background,Canvas)}.ag-ws-ctx-threshold{margin:10px 0 3px}.ag-ws-ctx-threshold select{background:var(--background,Canvas);color:inherit;border:0;text-align:end;max-width:48%;cursor:pointer}.ag-ws-context>small{display:block}.ag-ws-ctx-metrics{margin:10px 0 8px;display:grid;gap:4px}.ag-ws-ctx-metric{display:grid;grid-template-columns:10px minmax(0,1fr) max-content 50px;gap:7px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums}.ag-ws-ctx-metric>i{width:9px;height:9px;border-radius:2px}.ag-ws-ctx-metric>span:nth-last-child(-n+2){text-align:end}.ag-ws-ctx-metric[data-group="buffer"]{margin-top:7px}.ag-ws-ctx-details summary{cursor:pointer;padding:3px 0;color:color-mix(in srgb,var(--foreground,CanvasText) 64%,var(--background,Canvas))}.ag-ws-ctx-details summary:is(:hover,:focus-visible){color:var(--foreground,CanvasText)}.ag-ws-ctx-details .ag-ws-line{padding-block:2px;padding-inline-start:14px;padding-inline-end:0;overflow-wrap:anywhere}.ag-ws-ctx-footer{margin:10px 0 0}.ag-ws-ctx-footer button{background:var(--secondary,#8882)}.ag-ws-ctx-footer button:disabled{opacity:.5;cursor:default}
.ag-ws-place{overflow-wrap:anywhere}`;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    chatContextRows,
    shouldTemporarilyCollapseOverview,
    createOverviewAvoidanceController,
    computeDrawerHeadEndPadding,
    createConversationDetails
  };
}
