'use strict';
(function (rootScope) {
  const AUX_QS_STYLE_ID = 'ag-aux-quick-switch-style';
  const AUX_QS_ROOT_ID = 'ag-aux-quick-switch-bar';
  const AUX_NATIVE_TAB_STYLE_ID = 'ag-aux-native-tab-style';
  const AUX_NATIVE_TAB_ID = 'ag-context-meter-tab';
  const AUX_NATIVE_TAB_WRAP_ID = 'ag-aux-native-tab-wrap';
  const AUX_NATIVE_NEW_TAB_CARD_ID = 'ag-aux-new-tab-card-cm';
  const AUX_NATIVE_PLUS_MENU_ITEM_ID = 'ag-aux-plus-menu-item-cm';
  const MIN_SIDE_BY_SIDE_WIDTH_PX = 620;
  const SPLIT_HYSTERESIS_PX = 24;
  const MIN_MAIN_CHAT_SAFE_WIDTH_PX = 360;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isAuxDocHidden(doc, win) {
    try {
      if (doc && (doc.visibilityState === 'hidden' || doc.hidden === true)) return true;
      const w = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (w) {
        const sx = Number(w.screenX);
        const sy = Number(w.screenY);
        if ((Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function isExplicitPaneScopeRoot(node, doc) {
    if (!node || typeof node !== 'object') return false;
    if (node.nodeType === 9) return false;
    if (doc && (node === doc || node === doc.body || node === doc.documentElement)) return false;
    return true;
  }

  function resolvePaneSheetScope(scopeRoot, doc = null, extraNodes = []) {
    const candidates = [scopeRoot, ...(Array.isArray(extraNodes) ? extraNodes : [])];
    for (const node of candidates) {
      if (!node) continue;
      if (typeof node.matches === 'function' && node.matches('.agy-sheet')) return node;
      const sheet = node.closest?.('.agy-sheet') || null;
      if (sheet) return sheet;
    }
    const hasExplicitScope = candidates.some((node) => isExplicitPaneScopeRoot(node, doc));
    if (hasExplicitScope) return null;
    if (doc && typeof doc.querySelector === 'function') {
      const sheets = typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('.agy-sheet') || [])
        : [];
      if (sheets.length > 1) return null;
      return sheets[0] || doc.querySelector('.agy-sheet') || null;
    }
    return null;
  }

  const AUX_QS_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      barAria: '辅助区布局切换',
      browser: '浏览器',
      context: '上下文',
      contextMeterTab: 'Context Viewer',
      contextMeterTabTitle: '切换到 Context Viewer 实时监控视图',
      closeTabTitle: '关闭 Context Viewer 页签',
      newTabTitle: '新建标签页',
      newTabLauncherTitle: 'Context Viewer',
      newTabLauncherDesc: '会话上下文、额度与实时速度看板',
      sideBySide: '并排',
      exitSideBySide: '标签页',
      swapOrder: '互换',
      browserTitle: '切换到宿主原生浏览器',
      contextTitle: '切换到当前会话上下文',
      sideBySideTitle: '浏览器与上下文并排显示',
      sideBySideNarrowTitle: '当前宽度不足，暂无法并排',
      swapOrderTitle: '交换浏览器与上下文左右位置',
      layoutTab: '标签页',
      layoutSplit: '并排',
      layoutTabTitle: '作为标签页与宿主原生标签并列',
      layoutSplitTitle: '会话、上下文与浏览器同屏并排显示'
    }),
    'zh-TW': Object.freeze({
      barAria: '輔助區版面切換',
      browser: '瀏覽器',
      context: '上下文',
      contextMeterTab: 'Context Viewer',
      contextMeterTabTitle: '切換到 Context Viewer 即時監控視圖',
      closeTabTitle: '關閉 Context Viewer 分頁',
      newTabTitle: '新增分頁',
      newTabLauncherTitle: 'Context Viewer',
      newTabLauncherDesc: '工作階段上下文、額度與即時速度看板',
      sideBySide: '並排',
      exitSideBySide: '分頁',
      swapOrder: '互換',
      browserTitle: '切換到宿主原生瀏覽器',
      contextTitle: '切換到目前工作階段上下文',
      sideBySideTitle: '瀏覽器與上下文並排顯示',
      sideBySideNarrowTitle: '目前寬度不足，暫無法並排',
      swapOrderTitle: '交換瀏覽器與上下文左右位置',
      layoutTab: '分頁',
      layoutSplit: '並排',
      layoutTabTitle: '作為分頁與宿主原生分頁並列',
      layoutSplitTitle: '工作階段、上下文與瀏覽器同屏並排顯示'
    }),
    en: Object.freeze({
      barAria: 'Auxiliary layout switcher',
      browser: 'Browser',
      context: 'Context',
      contextMeterTab: 'Context Viewer',
      contextMeterTabTitle: 'Switch to Context Viewer live monitor view',
      closeTabTitle: 'Close Context Viewer tab',
      newTabTitle: 'New tab',
      newTabLauncherTitle: 'Context Viewer',
      newTabLauncherDesc: 'Session context, quota and live speed dashboard',
      sideBySide: 'Split',
      exitSideBySide: 'Tabs',
      swapOrder: 'Swap',
      browserTitle: 'Switch to native host browser',
      contextTitle: 'Switch to active session context',
      sideBySideTitle: 'Show browser and context side by side',
      sideBySideNarrowTitle: 'Available width too narrow for split view',
      swapOrderTitle: 'Swap browser and context positions',
      layoutTab: 'Tabs',
      layoutSplit: 'Split',
      layoutTabTitle: 'Show as a tab alongside native host tabs',
      layoutSplitTitle: 'Show chat, context and browser side by side'
    })
  });

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
    if (/^en/i.test(raw)) return 'en';
    return 'zh-CN';
  }

  function getAuxQuickSwitchCopy(lang) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, AUX_QS_I18N, 'auxQs');
    }
    return AUX_QS_I18N[norm] || AUX_QS_I18N['zh-CN'];
  }

  function setAttrIfChanged(el, name, value) {
    if (!el || typeof el.setAttribute !== 'function') return false;
    const next = String(value);
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return false;
    el.setAttribute(name, next);
    return true;
  }

  function removeAttrIfPresent(el, name) {
    if (!el || typeof el.removeAttribute !== 'function') return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === null) return false;
    el.removeAttribute(name);
    return true;
  }

  function setPropIfChanged(el, prop, value) {
    if (!el) return false;
    if (el[prop] === value) return false;
    el[prop] = value;
    return true;
  }

  function setTextIfChanged(el, text) {
    if (!el) return false;
    const next = String(text ?? '');
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function toggleClassIfChanged(el, className, active) {
    if (!el || !el.classList || typeof el.classList.toggle !== 'function') return false;
    const next = Boolean(active);
    if (typeof el.classList.contains === 'function' && el.classList.contains(className) === next) return false;
    el.classList.toggle(className, next);
    return true;
  }

  function isDomNodeAliveIn(node, parent) {
    if (!node || !parent) return false;
    if (node.parentElement !== parent) return false;
    if (node.isConnected === false) return false;
    return true;
  }

  const AUX_QS_CSS = `
    .ag-aux-qs-bar {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      height: 24px;
      min-height: 24px;
      max-height: 24px;
      padding: 1px;
      border-radius: 6px;
      background: var(--ag-aux-qs-bg, rgba(255, 255, 255, 0.04));
      border: 1px solid var(--ag-aux-qs-border, rgba(255, 255, 255, 0.10));
      box-sizing: border-box;
      user-select: none;
      -webkit-user-select: none;
      font-family: inherit;
      flex-shrink: 0;
      white-space: nowrap;
    }
    .ag-aux-qs-bar[hidden] {
      display: none !important;
    }
    .ag-aux-qs-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      height: 20px;
    }
    .ag-aux-qs-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 20px;
      min-height: 20px;
      max-height: 20px;
      padding: 0 7px;
      border: 1px solid transparent;
      border-radius: 4.5px;
      background: transparent;
      color: var(--ag-text-secondary, var(--foreground, #a3a3ad));
      font-family: inherit;
      font-size: 11px;
      font-weight: 400;
      line-height: 18px;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      outline: none;
      box-sizing: border-box;
      transition: background-color 140ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, opacity 120ms ease, transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
      transform: none !important;
    }
    .ag-aux-qs-btn:hover:not(:disabled) {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.07));
      color: var(--ag-text-primary, var(--foreground, #ececef));
    }
    .ag-aux-qs-btn:active:not(:disabled) {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.14));
      opacity: 0.88;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.24);
      transform: none !important;
    }
    .ag-aux-qs-btn:focus-visible {
      outline: 1.5px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 1px;
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 24%, transparent);
    }
    .ag-aux-qs-btn[aria-selected="true"],
    .ag-aux-qs-btn[aria-pressed="true"],
    .ag-aux-qs-btn.active {
      background: rgba(255, 255, 255, 0.12);
      border-color: rgba(255, 255, 255, 0.18);
      color: var(--ag-text-primary, #f4f4f6);
      font-weight: 450;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
    }
    .ag-aux-qs-btn[aria-selected="true"]:hover:not(:disabled),
    .ag-aux-qs-btn.active:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.16);
      border-color: rgba(255, 255, 255, 0.22);
      color: var(--ag-text-primary, #ffffff);
    }
    .ag-aux-qs-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .ag-aux-qs-divider {
      width: 1px;
      height: 11px;
      background: var(--ag-aux-qs-border, rgba(255, 255, 255, 0.14));
      flex: 0 0 1px;
    }
    .ag-aux-qs-btn[hidden],
    .ag-aux-qs-divider[hidden] {
      display: none !important;
    }
    .ag-aux-qs-icon {
      width: 11px;
      height: 11px;
      flex: 0 0 11px;
      display: inline-block;
    }
    [data-theme="light"] .ag-aux-qs-bar,
    :host([data-theme="light"]) .ag-aux-qs-bar,
    :host([data-panel-tone="light"]) .ag-aux-qs-bar {
      --ag-aux-qs-bg: rgba(15, 23, 42, 0.045);
      --ag-aux-qs-border: rgba(15, 23, 42, 0.12);
      --ag-btn-hover: rgba(15, 23, 42, 0.06);
      --ag-btn-active: rgba(15, 23, 42, 0.12);
    }
    [data-theme="light"] .ag-aux-qs-btn,
    :host([data-theme="light"]) .ag-aux-qs-btn,
    :host([data-panel-tone="light"]) .ag-aux-qs-btn {
      color: #475569;
    }
    [data-theme="light"] .ag-aux-qs-btn:hover:not(:disabled),
    :host([data-theme="light"]) .ag-aux-qs-btn:hover:not(:disabled),
    :host([data-panel-tone="light"]) .ag-aux-qs-btn:hover:not(:disabled) {
      color: #0f172a;
    }
    [data-theme="light"] .ag-aux-qs-btn:active:not(:disabled),
    :host([data-theme="light"]) .ag-aux-qs-btn:active:not(:disabled),
    :host([data-panel-tone="light"]) .ag-aux-qs-btn:active:not(:disabled) {
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.14);
    }
    [data-theme="light"] .ag-aux-qs-btn[aria-selected="true"],
    [data-theme="light"] .ag-aux-qs-btn[aria-pressed="true"],
    [data-theme="light"] .ag-aux-qs-btn.active,
    :host([data-theme="light"]) .ag-aux-qs-btn[aria-selected="true"],
    :host([data-theme="light"]) .ag-aux-qs-btn[aria-pressed="true"],
    :host([data-theme="light"]) .ag-aux-qs-btn.active,
    :host([data-panel-tone="light"]) .ag-aux-qs-btn[aria-selected="true"],
    :host([data-panel-tone="light"]) .ag-aux-qs-btn[aria-pressed="true"],
    :host([data-panel-tone="light"]) .ag-aux-qs-btn.active {
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.14);
      color: #18181b;
      font-weight: 450;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
    }
    [data-theme="light"] .ag-aux-qs-btn[aria-selected="true"]:hover:not(:disabled),
    [data-theme="light"] .ag-aux-qs-btn.active:hover:not(:disabled),
    :host([data-theme="light"]) .ag-aux-qs-btn[aria-selected="true"]:hover:not(:disabled),
    :host([data-theme="light"]) .ag-aux-qs-btn.active:hover:not(:disabled),
    :host([data-panel-tone="light"]) .ag-aux-qs-btn[aria-selected="true"]:hover:not(:disabled),
    :host([data-panel-tone="light"]) .ag-aux-qs-btn.active:hover:not(:disabled) {
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.2);
      color: #09090b;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-aux-qs-btn {
        transition: none !important;
        animation: none !important;
      }
    }
  `;

  const AUX_NATIVE_TAB_CSS = `
    /* 保持三层滑动内层容器与定宽外框同步贴齐右缘，并在面板最大化时解除外层右槽像素宽度上限（零 Light DOM :has() 选择器，避免 Blink PDF TextLayer O(N^2) 样式重算） */
    [data-testid="aux-pane-split"][data-split-three-layer-slide] > div > [data-split-sized][data-ag-aux-meter-host="true"],
    [data-testid="aux-pane-split"][data-split-three-layer-slide] > div[data-ag-aux-sized="true"] > [data-split-sized]{width:100% !important;}
    .agy-sheet[data-side-panel-maximized="true"] [data-testid="aux-pane-split"] > div:not(:first-child):not([data-split-sash]):not([data-ag-ws-owned="true"]),
    [data-testid="aux-pane-split"] > [data-split-overlaid="true"] ~ div:not([data-split-overlaid="true"]):not([data-split-sash]):not([data-ag-ws-owned="true"]),
    [data-testid="aux-pane-split"][data-ag-has-overlaid="true"] > div:not([data-split-overlaid="true"]):not([data-split-sash]):not([data-ag-ws-owned="true"]){width:100% !important;max-width:none !important;flex-basis:auto !important;}
    [data-testid="aux-pane-split"][data-split-three-layer-slide] > [style*="visibility: hidden"][data-ag-aux-hidden-closed="true"]:not([data-ag-ws-force-keep-open="true"]){min-width:0 !important;max-width:0 !important;flex-basis:0 !important;}
    .ag-aux-native-tab-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      min-width: 48px;
      max-width: 180px;
      height: 28px;
      border-radius: 8px;
      overflow: hidden;
      background: transparent;
      color: var(--secondary-foreground, #9d9d9d);
      transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease, transform 120ms ease;
      -webkit-app-region: no-drag;
      user-select: none;
    }
    .ag-aux-native-tab-wrap[hidden] {
      display: none !important;
    }
    /* 宿主只剩空白新建页时不画自己的 `+`：在 ContextMeter 页签右侧补一个同款 `+`，点开宿主原生新建标签页 */
    .ag-aux-native-plus {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      width: 24px;
      height: 24px;
      margin: 0 2px 0 4px;
      padding: 0;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--muted-foreground, #9d9da3);
      cursor: pointer;
      align-self: center;
      transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease, transform 120ms ease;
      -webkit-app-region: no-drag;
    }
    .ag-aux-native-plus:hover {
      background: var(--muted, rgba(255, 255, 255, 0.08));
      color: var(--foreground, #ececef);
    }
    .ag-aux-native-plus:active {
      opacity: 0.86;
      background: var(--secondary, rgba(255, 255, 255, 0.14));
    }
    .ag-aux-native-plus:focus-visible {
      outline: 1.5px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 1px;
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 24%, transparent);
    }
    .ag-aux-native-plus[hidden] {
      display: none !important;
    }
    .ag-aux-native-plus .ag-aux-qs-icon {
      width: 14px;
      height: 14px;
    }
    .ag-aux-native-tab-wrap:hover {
      background: var(--muted, rgba(255, 255, 255, 0.06));
      color: var(--foreground, #cccccc);
    }
    .ag-aux-native-tab-wrap[data-active="true"] {
      background: var(--secondary, rgba(255, 255, 255, 0.11));
      color: var(--foreground, #ececef);
    }
    .ag-aux-native-tab-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      height: 100%;
      padding: 4px 6px 4px 8px;
      margin: 0;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12.5px;
      font-weight: 400;
      line-height: 1.2;
      white-space: nowrap;
      cursor: pointer;
      outline: none;
      text-align: left;
      transition: opacity 120ms ease, color 120ms ease, background-color 120ms ease, transform 120ms ease;
    }
    .ag-aux-native-tab-btn:active {
      opacity: 0.86;
    }
    .ag-aux-native-tab-btn:focus-visible {
      outline: 1.5px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: -1.5px;
      border-radius: 8px;
    }
    .ag-aux-native-tab-icon {
      width: 15px;
      height: 15px;
      flex: 0 0 15px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--ag-host-accent, var(--primary, #3274f6));
    }
    .ag-aux-native-tab-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-aux-native-tab-close {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      margin-right: 4px;
      padding: 0;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: inherit;
      opacity: 0.6;
      cursor: pointer;
      outline: none;
      flex-shrink: 0;
      transition: opacity 120ms ease, background-color 120ms ease, transform 120ms ease;
    }
    .ag-aux-native-tab-close:hover {
      opacity: 1;
      background: rgba(128, 128, 128, 0.22);
    }
    .ag-aux-native-tab-close:active {
      opacity: 0.82;
      background: rgba(128, 128, 128, 0.30);
    }
    .ag-aux-native-tab-close:focus-visible {
      opacity: 1;
      outline: 1.5px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 1px;
    }
    /* 当 ContextMeter 原生页签激活时，温和弱化宿主原本激活页签的高亮态而不修改 React DOM className */
    [data-side-panel-strip][data-ag-cm-tab-active="true"] .agy-aux-tab:not([data-ag-aux-native-tab-wrap="true"]),
    [data-side-panel-strip][data-ag-cm-tab-active="true"] button[data-tab-id]:not([data-ag-aux-native-tab="true"]) {
      background: transparent !important;
      color: var(--secondary-foreground, #9d9d9d) !important;
    }
    [data-side-panel-strip][data-ag-cm-tab-active="true"] .agy-aux-tab:not([data-ag-aux-native-tab-wrap="true"]):hover,
    [data-side-panel-strip][data-ag-cm-tab-active="true"] button[data-tab-id]:not([data-ag-aux-native-tab="true"]):hover {
      background: var(--muted, rgba(255, 255, 255, 0.06)) !important;
      color: var(--foreground, #ececef) !important;
    }
    .agy-sheet[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer-host"],
    .agy-sheet[data-ag-cm-aux-tab-active="true"] .agy-floating-composer-host,
    .agy-sheet[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer"],
    html[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer-host"],
    html[data-ag-cm-aux-tab-active="true"] .agy-floating-composer-host,
    html[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    /* 死保宿主右侧标签栏末尾原生 + 新建标签按钮始终常驻可见且可点击 */
    [data-side-panel-strip] [data-testid="side-panel-new-tab-button"],
    [data-side-panel-strip] [data-testid="aux-panel-plus-dropdown-trigger"] {
      display: inline-flex !important;
      visibility: visible !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      flex-shrink: 0 !important;
      position: relative !important;
      z-index: 3 !important;
    }
    /* 宿主正文子节点在 ContextMeter 激活时保持宽高与 DOM 子树，避免 Swarm 空白，同时通知 Electron WcvBrowser 隐藏 */
    [data-ag-aux-native-occluded="true"] {
      visibility: hidden !important;
      pointer-events: none !important;
      position: absolute !important;
      inset: 0 !important;
      z-index: 0 !important;
    }
    [data-side-panel-body][data-ag-aux-body-hosted="true"] {
      position: relative !important;
      min-height: 0 !important;
    }
    [data-om-aux-stage="tab"] {
      position: relative;
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      z-index: 2;
      box-sizing: border-box;
    }
    [data-om-aux-stage="tab"][hidden] {
      display: none !important;
    }
    /* SidePanelV2 新建标签页卡片与 Classic + 下拉菜单入口 */
    .ag-aux-new-tab-card {
      appearance: none;
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 12px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--secondary-foreground, #9d9d9d);
      font: inherit;
      font-size: 13px;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease, transform 120ms ease;
    }
    .ag-aux-new-tab-card:hover {
      background: var(--muted, rgba(255, 255, 255, 0.07));
      color: var(--foreground, #ececef);
    }
    .ag-aux-new-tab-card:active {
      opacity: 0.88;
      background: var(--secondary, rgba(255, 255, 255, 0.12));
    }
    .ag-aux-new-tab-card:focus-visible {
      background: var(--muted, rgba(255, 255, 255, 0.07));
      color: var(--foreground, #ececef);
      outline: 1.5px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: -1.5px;
    }
    .ag-aux-new-tab-card-desc {
      margin-left: auto;
      font-size: 11.5px;
      color: var(--muted-foreground, #7a7a85);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-aux-native-tab-wrap,
      .ag-aux-native-tab-btn,
      .ag-aux-native-tab-close,
      .ag-aux-native-plus,
      .ag-aux-new-tab-card {
        transition: none !important;
        animation: none !important;
      }
    }
  `;

  function detectNativeAuxPanelStructure(auxEl, doc = null) {
    const fallback = {
      supported: false,
      scopeEl: null,
      stripEl: null,
      bodyEl: null,
      tabsScrollEl: null,
      plusBtn: null,
      dragSpacer: null,
      nativeTabs: [],
      activeNativeTabId: '',
      activeNativeKind: 'unknown',
      hasSwarmTab: false,
      hasBrowserTab: false,
      newTabViewEl: null,
      isV2: false
    };
    const explicitScope = isExplicitPaneScopeRoot(auxEl, doc);
    const explicitSheet = explicitScope
      ? ((typeof auxEl.matches === 'function' && auxEl.matches('.agy-sheet')) ? auxEl : (auxEl.closest?.('.agy-sheet') || null))
      : null;
    let scope = auxEl && auxEl.getAttribute?.('data-side-panel-focus-scope') === 'true'
      ? auxEl
      : (auxEl?.closest?.('[data-side-panel-focus-scope="true"]')
        || auxEl?.querySelector?.('[data-side-panel-focus-scope="true"]')
        || (!explicitScope ? doc?.querySelector?.('[data-side-panel-open="true"] [data-side-panel-focus-scope="true"]') : null)
        || auxEl
        || null);
    if (!scope || typeof scope.querySelector !== 'function') return fallback;

    let stripEl = scope.querySelector('[data-side-panel-strip="true"], [data-side-panel-strip]') || null;
    let bodyEl = scope.querySelector('[data-side-panel-body="true"], [data-side-panel-body]') || null;
    if (!stripEl || !bodyEl) {
      let ancestor = scope.parentElement?.closest?.('[data-side-panel-focus-scope="true"]') || null;
      while (ancestor && (!stripEl || !bodyEl)) {
        if (explicitSheet && typeof explicitSheet.contains === 'function' && !explicitSheet.contains(ancestor)) {
          break;
        }
        const upStrip = ancestor.querySelector?.('[data-side-panel-strip="true"], [data-side-panel-strip]') || null;
        const upBody = ancestor.querySelector?.('[data-side-panel-body="true"], [data-side-panel-body]') || null;
        if (upStrip && upBody) {
          scope = ancestor;
          stripEl = upStrip;
          bodyEl = upBody;
          break;
        }
        ancestor = ancestor.parentElement?.closest?.('[data-side-panel-focus-scope="true"]') || null;
      }
      if (!explicitScope && (!stripEl || !bodyEl) && typeof doc?.querySelectorAll === 'function') {
        try {
          for (const cand of Array.from(doc.querySelectorAll('[data-side-panel-open="true"] [data-side-panel-focus-scope="true"], [data-aux-pane-open="true"] [data-side-panel-focus-scope="true"]') || [])) {
            if (!cand || cand === scope) continue;
            const cStrip = cand.querySelector?.('[data-side-panel-strip="true"], [data-side-panel-strip]') || null;
            const cBody = cand.querySelector?.('[data-side-panel-body="true"], [data-side-panel-body]') || null;
            if (cStrip && cBody) {
              scope = cand;
              stripEl = cStrip;
              bodyEl = cBody;
              break;
            }
          }
        } catch { }
      }
    }
    if (!stripEl || !bodyEl) return { ...fallback, scopeEl: scope, stripEl, bodyEl };

    const plusBtn = stripEl.querySelector(
      '[data-testid="side-panel-new-tab-button"], [data-testid="aux-panel-plus-dropdown-trigger"]'
    ) || null;
    const dragSpacer = stripEl.querySelector('[data-testid="side-panel-drag-spacer"]') || null;
    const isV2 = Boolean(
      plusBtn?.getAttribute?.('data-testid') === 'side-panel-new-tab-button'
      || stripEl.querySelector('.agy-aux-tab')
      || bodyEl.querySelector('[data-testid="side-panel-new-tab-view"]')
    );

    const nativeTabBtns = Array.from(stripEl.querySelectorAll('button[data-tab-id]') || [])
      .filter(btn => btn && btn.getAttribute?.('data-ag-aux-native-tab') !== 'true' && btn.getAttribute?.('data-ag-aux-file-tab') !== 'true');

    const tabsScrollEl = (() => {
      if (nativeTabBtns.length > 0) {
        const firstTab = nativeTabBtns[0];
        const tabWrapper = firstTab.closest?.('.agy-aux-tab') || firstTab;
        if (tabWrapper.parentElement && tabWrapper.parentElement !== stripEl) {
          return tabWrapper.parentElement;
        }
      }
      return stripEl;
    })();

    const activeNativeTabId = String(stripEl.getAttribute?.('data-active-tab-id') || '').trim();
    const newTabViewEl = bodyEl.querySelector('[data-testid="side-panel-new-tab-view"]') || null;

    let hasSwarmTab = false;
    let hasBrowserTab = false;
    let activeNativeKind = 'other';

    const classifyTab = (id, text) => {
      const combined = `${id || ''} ${text || ''}`.toLowerCase();
      if (/\bswarm\b|集群|蜂群|编队/.test(combined)) return 'swarm';
      if (/\bbrowser\b|preview|浏览器|瀏覽器|预览/.test(combined)) return 'browser';
      if (/\bterminal\b|终端|終端/.test(combined)) return 'terminal';
      if (/\breview\b|审查|審查/.test(combined)) return 'review';
      if (/\bnewtab__empty\b/.test(combined)) return 'new-tab';
      return 'other';
    };

    for (const btn of nativeTabBtns) {
      const tid = String(btn.getAttribute?.('data-tab-id') || '').trim();
      const txt = String(btn.textContent || btn.getAttribute?.('title') || btn.getAttribute?.('aria-label') || '').trim();
      const k = classifyTab(tid, txt);
      if (k === 'swarm') hasSwarmTab = true;
      if (k === 'browser') hasBrowserTab = true;
      if (activeNativeTabId && tid === activeNativeTabId) {
        activeNativeKind = k;
      }
    }

    if (newTabViewEl || activeNativeTabId === 'newTab__empty') {
      activeNativeKind = 'new-tab';
    } else if (activeNativeKind === 'other') {
      const idKind = classifyTab(activeNativeTabId, '');
      if (idKind !== 'other') {
        activeNativeKind = idKind;
      } else if (bodyEl.querySelector('webview, iframe, [data-testid*="browser" i]')) {
        activeNativeKind = 'browser';
        hasBrowserTab = true;
      } else if (bodyEl.querySelector('[data-testid*="swarm" i]') || /\bOverview\b[\s\S]*\bBoard\b[\s\S]*\bMembers\b/i.test(String(bodyEl.textContent || ''))) {
        activeNativeKind = 'swarm';
        hasSwarmTab = true;
      }
    }

    return {
      supported: true,
      scopeEl: scope,
      stripEl,
      bodyEl,
      tabsScrollEl,
      plusBtn,
      dragSpacer,
      nativeTabs: nativeTabBtns,
      activeNativeTabId,
      activeNativeKind,
      hasSwarmTab,
      hasBrowserTab,
      newTabViewEl,
      isV2
    };
  }

  function shouldPreserveNativeAuxWidth(info, mainChatWidthPx = null, minSafeChatPx = MIN_MAIN_CHAT_SAFE_WIDTH_PX) {
    if (info?.supported) return true;
    if (info?.hasSwarmTab || info?.activeNativeKind === 'swarm') return true;
    if (Number.isFinite(Number(mainChatWidthPx)) && Number(mainChatWidthPx) > 0 && Number(mainChatWidthPx) < minSafeChatPx) {
      return true;
    }
    return false;
  }

  function computeAuxQuickSwitchTransition(currentState, action, opts = {}) {
    const prev = {
      mode: currentState?.mode === 'browser' || currentState?.mode === 'both' ? currentState.mode : 'plugin',
      lastSingleMode: currentState?.lastSingleMode === 'browser' ? 'browser' : 'plugin',
      paneOrder: currentState?.paneOrder === 'browser-first' ? 'browser-first' : 'plugin-first',
      splitAutoCollapsed: Boolean(currentState?.splitAutoCollapsed),
      availableWidth: Number.isFinite(Number(opts.availableWidth ?? currentState?.availableWidth))
        ? Number(opts.availableWidth ?? currentState?.availableWidth)
        : 900,
      minSplitWidth: Number.isFinite(Number(opts.minSplitWidth))
        ? Number(opts.minSplitWidth)
        : MIN_SIDE_BY_SIDE_WIDTH_PX,
      hysteresisPx: Number.isFinite(Number(opts.hysteresisPx)) && Number(opts.hysteresisPx) >= 0
        ? Number(opts.hysteresisPx)
        : SPLIT_HYSTERESIS_PX
    };

    const canSplit = prev.availableWidth >= prev.minSplitWidth;
    const canRestoreSplit = prev.availableWidth >= (prev.minSplitWidth + prev.hysteresisPx);
    const next = {
      ...prev,
      canSplit,
      canRestoreSplit,
      changed: false,
      shouldPausePluginWork: false,
      shouldResumePluginWork: false
    };

    if (action === 'select-browser') {
      next.mode = 'browser';
      next.lastSingleMode = 'browser';
      next.splitAutoCollapsed = false;
      next.changed = prev.mode !== 'browser';
    } else if (action === 'select-plugin') {
      next.mode = 'plugin';
      next.lastSingleMode = 'plugin';
      next.splitAutoCollapsed = false;
      next.changed = prev.mode !== 'plugin';
    } else if (action === 'toggle-split') {
      if (prev.mode === 'both') {
        next.mode = prev.lastSingleMode || 'plugin';
        next.splitAutoCollapsed = false;
        next.changed = true;
      } else if (canSplit) {
        next.lastSingleMode = prev.mode === 'browser' ? 'browser' : 'plugin';
        next.mode = 'both';
        next.splitAutoCollapsed = false;
        next.changed = true;
      }
    } else if (action === 'swap-order') {
      if (prev.mode === 'both' && canSplit) {
        next.paneOrder = prev.paneOrder === 'plugin-first' ? 'browser-first' : 'plugin-first';
        next.changed = true;
      }
    } else if (action === 'resize') {
      if (prev.mode === 'both' && !canSplit) {
        next.mode = prev.lastSingleMode || 'plugin';
        next.splitAutoCollapsed = true;
        next.changed = true;
      } else if (prev.splitAutoCollapsed && prev.mode !== 'both' && canRestoreSplit) {
        next.mode = 'both';
        next.splitAutoCollapsed = false;
        next.changed = true;
      }
    }

    const wasPluginVisible = prev.mode === 'plugin' || prev.mode === 'both';
    const isPluginVisible = next.mode === 'plugin' || next.mode === 'both';
    next.shouldPausePluginWork = wasPluginVisible && !isPluginVisible;
    next.shouldResumePluginWork = !wasPluginVisible && isPluginVisible;
    next.cssOrder = next.paneOrder === 'browser-first'
      ? { browser: 1, plugin: 2 }
      : { plugin: 1, browser: 2 };
    next.pluginShellHidden = next.mode === 'browser';
    return next;
  }

  function createSvgIcon(doc, kind) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ag-aux-qs-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.45');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const add = (tag, attrs) => {
      const node = doc.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      svg.appendChild(node);
    };

    if (kind === 'browser') {
      add('circle', { cx: 8, cy: 8, r: 5.8 });
      add('ellipse', { cx: 8, cy: 8, rx: 2.6, ry: 5.8 });
      add('line', { x1: 2.4, y1: 8, x2: 13.6, y2: 8 });
    } else if (kind === 'context') {
      add('circle', { cx: 8, cy: 8, r: 5.6, opacity: 0.32 });
      add('path', { d: 'M8 2.4 A5.6 5.6 0 1 1 3.2 10.9' });
    } else if (kind === 'split') {
      add('rect', { x: 2.2, y: 2.8, width: 11.6, height: 10.4, rx: 1.8 });
      add('line', { x1: 8, y1: 2.8, x2: 8, y2: 13.2 });
    } else if (kind === 'swap') {
      add('path', { d: 'M3 5.5H13M10.5 3L13 5.5L10.5 8' });
      add('path', { d: 'M13 10.5H3M5.5 8L3 10.5L5.5 13' });
    } else if (kind === 'close') {
      add('path', { d: 'M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5' });
    } else if (kind === 'plus') {
      add('path', { d: 'M8 3.2V12.8M3.2 8H12.8' });
    }
    return svg;
  }

  function ensureNativePlusButtonProtected(stripEl, plusBtn = null) {
    if (!stripEl) return null;
    try {
      stripEl.removeAttribute?.('data-ag-aux-native-occluded');
      stripEl.removeAttribute?.('data-ag-aux-host-hidden');
      if (stripEl.hidden) stripEl.hidden = false;
      if (stripEl.style && stripEl.style.display === 'none') stripEl.style.display = '';
      if (stripEl.style && stripEl.style.visibility === 'hidden') stripEl.style.visibility = '';
    } catch { }
    const targetPlus = plusBtn || stripEl.querySelector?.(
      '[data-testid="side-panel-new-tab-button"], [data-testid="aux-panel-plus-dropdown-trigger"]'
    ) || null;
    if (!targetPlus) return null;
    try {
      targetPlus.removeAttribute?.('data-ag-aux-native-occluded');
      targetPlus.removeAttribute?.('data-ag-aux-host-hidden');
      if (targetPlus.hidden) targetPlus.hidden = false;
      if (targetPlus.style) {
        if (targetPlus.style.display === 'none') targetPlus.style.display = '';
        if (targetPlus.style.visibility === 'hidden') targetPlus.style.visibility = '';
        if (targetPlus.style.opacity === '0') targetPlus.style.opacity = '';
        if (targetPlus.style.pointerEvents === 'none') targetPlus.style.pointerEvents = '';
      }
    } catch { }
    return targetPlus;
  }

  const AUX_OWNER_ATTR = 'data-ag-aux-owner-id';
  const AUX_MENU_OWNER_ATTR = 'data-ag-aux-menu-owner';
  const PLUS_MENU_ANCHOR_SELECTOR = '[data-testid="side-panel-plus-open-file"], [data-testid="side-panel-plus-new-preview"]';
  const PLUS_TRIGGER_RECENT_WINDOW_MS = 2400;
  let nativeAuxOwnerSeq = 0;
  const liveNativeAuxRegistry = new Map();
  let recentPlusTriggerClaim = { ownerId: '', ts: 0 };

  function createNativeAuxTabCoexistenceController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const explicitScopeRoot = deps.scopeRoot || null;
    const ownerSeq = ++nativeAuxOwnerSeq;
    const customOwnerId = typeof deps.ownerId === 'string' ? deps.ownerId.trim() : '';
    const ownerId = customOwnerId || `ag-aux-owner-${ownerSeq}`;
    const ownedLauncherNodes = new Set();
    const claimedMenuRoots = new Set();
    const isDocHidden = () => isAuxDocHidden(doc, win);
    let lang = resolveLang(deps.lang);
    let tabOpen = deps.initialTabOpen !== false;
    let active = Boolean(deps.initialActive);
    let currentScopeEl = null;
    let currentStripEl = null;
    let lastMarkedSheetEl = null;
    let currentBodyEl = null;
    let tabStageEl = null;
    let tabWrapEl = null;
    let fallbackPlusEl = null;
    let tabBtnEl = null;
    let tabCloseBtnEl = null;
    let lastActiveNativeTabId = '';
    let lastActiveNativeKind = 'unknown';
    let lastVisualSig = '';
    let lastSyncDomSig = '';
    let skippedSyncCount = 0;
    let occludedNodes = new Set();
    const boundClassicMenuRoots = new Set();
    let plusMenuTimers = [];
    let stripMutationObserver = null;
    let stripResizeObserver = null;
    let observedStripEl = null;
    let stripObserverRafId = 0;
    let hiddenResumeRafId = 0;
    let pendingHiddenSync = false;
    let visibilityBound = false;
    let isInternalSyncing = false;
    let lastSyncTarget = { auxEl: null, pluginHostEl: null, mainChatWidthPx: null };
    let disposed = false;

    function allocateScopedDomId(baseId, alwaysScoped = false) {
      if (alwaysScoped || !doc) return `${baseId}-${ownerSeq}`;
      let existing = null;
      if (typeof doc.getElementById === 'function') {
        try { existing = doc.getElementById(baseId); } catch { existing = null; }
      }
      if (!existing && typeof doc.querySelector === 'function') {
        try { existing = doc.querySelector(`#${baseId}`); } catch { existing = null; }
      }
      if (existing && existing.isConnected !== false && existing.getAttribute?.(AUX_OWNER_ATTR) !== ownerId) {
        return `${baseId}-${ownerSeq}`;
      }
      return baseId;
    }

    function getLocalBoundary(info = null) {
      const sheet = resolvePaneSheetScope(
        explicitScopeRoot || info?.scopeEl || currentScopeEl || lastSyncTarget.auxEl,
        doc,
        [info?.scopeEl, currentScopeEl, info?.stripEl, currentStripEl, info?.bodyEl, currentBodyEl, lastSyncTarget.auxEl]
      );
      if (sheet) return sheet;
      if (isExplicitPaneScopeRoot(explicitScopeRoot, doc)) return explicitScopeRoot;
      return info?.scopeEl || currentScopeEl || info?.bodyEl || currentBodyEl || null;
    }

    function getOwnPlusTrigger(info = null) {
      if (info?.plusBtn) return info.plusBtn;
      const strip = info?.stripEl || currentStripEl || null;
      return strip?.querySelector?.('[data-testid="aux-panel-plus-dropdown-trigger"], [data-testid="side-panel-new-tab-button"]') || null;
    }

    liveNativeAuxRegistry.set(ownerId, {
      ownerId,
      doc,
      isAlive: () => !disposed && Boolean(
        (currentScopeEl && currentScopeEl.isConnected !== false)
        || (currentStripEl && currentStripEl.isConnected !== false)
      ),
      getLocalBoundary: () => getLocalBoundary(null),
      getPlusTrigger: () => getOwnPlusTrigger(null)
    });

    function clearPlusMenuTimers() {
      for (const tid of plusMenuTimers) {
        try { clearTimeout(tid); } catch { }
      }
      plusMenuTimers = [];
    }

    function cancelStripObserverRaf() {
      if (stripObserverRafId) {
        try { win?.cancelAnimationFrame?.(stripObserverRafId); } catch { }
        stripObserverRafId = 0;
      }
    }

    function cancelHiddenResumeRaf() {
      if (hiddenResumeRafId) {
        try { win?.cancelAnimationFrame?.(hiddenResumeRafId); } catch { }
        hiddenResumeRafId = 0;
      }
    }

    function flushHiddenSync() {
      hiddenResumeRafId = 0;
      if (disposed || isDocHidden() || !pendingHiddenSync) return;
      pendingHiddenSync = false;
      lastSyncDomSig = '';
      lastVisualSig = '';
      const targetAux = lastSyncTarget.auxEl || currentScopeEl;
      const targetHost = lastSyncTarget.pluginHostEl || deps.getPluginHost?.() || null;
      if (targetAux) {
        sync(targetAux, targetHost, {
          lang,
          mainChatWidthPx: lastSyncTarget.mainChatWidthPx,
          forceImmediate: true
        });
      }
    }

    const onDocumentVisibilityChange = () => {
      if (disposed) return;
      if (isDocHidden()) {
        cancelStripObserverRaf();
        cancelHiddenResumeRaf();
        return;
      }
      if (!pendingHiddenSync || hiddenResumeRafId) return;
      if (typeof win?.requestAnimationFrame === 'function') {
        hiddenResumeRafId = win.requestAnimationFrame(flushHiddenSync);
      } else {
        flushHiddenSync();
      }
    };

    function ensureVisibilityListener() {
      if (visibilityBound) return;
      visibilityBound = true;
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onDocumentVisibilityChange);
      }
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('focus', onDocumentVisibilityChange);
        win.addEventListener('resize', onDocumentVisibilityChange);
      }
    }

    function detachVisibilityListener() {
      if (!visibilityBound) return;
      visibilityBound = false;
      if (doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', onDocumentVisibilityChange); } catch { }
      }
      if (win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('focus', onDocumentVisibilityChange); } catch { }
        try { win.removeEventListener('resize', onDocumentVisibilityChange); } catch { }
      }
    }

    function disconnectStripObservers() {
      cancelStripObserverRaf();
      try { stripMutationObserver?.disconnect?.(); } catch { }
      try { stripResizeObserver?.disconnect?.(); } catch { }
      stripMutationObserver = null;
      stripResizeObserver = null;
      observedStripEl = null;
    }

    function handleStripObservedChange() {
      if (disposed || isInternalSyncing) return;
      if (isDocHidden()) {
        cancelStripObserverRaf();
        pendingHiddenSync = true;
        return;
      }
      if (stripObserverRafId) return;
      const runObservedSync = () => {
        stripObserverRafId = 0;
        if (disposed || isInternalSyncing) return;
        if (isDocHidden()) {
          pendingHiddenSync = true;
          return;
        }
        const targetAux = lastSyncTarget.auxEl || currentScopeEl;
        if (!targetAux) return;
        sync(targetAux, lastSyncTarget.pluginHostEl || deps.getPluginHost?.() || null, {
          lang,
          mainChatWidthPx: lastSyncTarget.mainChatWidthPx
        });
      };
      if (typeof win?.requestAnimationFrame === 'function') {
        stripObserverRafId = win.requestAnimationFrame(runObservedSync);
      } else {
        runObservedSync();
      }
    }

    function ensureStripObservers(stripEl) {
      if (!stripEl) return;
      if (observedStripEl === stripEl && (stripMutationObserver || stripResizeObserver)) return;
      disconnectStripObservers();
      observedStripEl = stripEl;
      const MO = deps.MutationObserver || win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      const RO = deps.ResizeObserver || win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof MO === 'function') {
        try {
          stripMutationObserver = new MO(handleStripObservedChange);
          stripMutationObserver.observe(stripEl, {
            childList: true,
            attributes: true,
            attributeFilter: ['data-active-tab-id', 'class', 'hidden', 'style']
          });
        } catch {
          stripMutationObserver = null;
        }
      }
      if (typeof RO === 'function') {
        try {
          stripResizeObserver = new RO(handleStripObservedChange);
          stripResizeObserver.observe(stripEl);
        } catch {
          stripResizeObserver = null;
        }
      }
    }

    function ensureNativeStyles() {
      if (!doc || !doc.head) return;
      const existing = doc.getElementById?.(AUX_NATIVE_TAB_STYLE_ID) || doc.head.querySelector?.(`#${AUX_NATIVE_TAB_STYLE_ID}`);
      if (existing) {
        if (existing.textContent !== AUX_NATIVE_TAB_CSS) existing.textContent = AUX_NATIVE_TAB_CSS;
        return;
      }
      const st = doc.createElement('style');
      st.id = AUX_NATIVE_TAB_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = AUX_NATIVE_TAB_CSS;
      doc.head.appendChild(st);
    }

    function restoreOccludedHostNodes(scopeBodyEl = currentBodyEl, scopeRootEl = currentScopeEl) {
      for (const node of Array.from(occludedNodes)) {
        try {
          node?.removeAttribute?.('data-ag-aux-native-occluded');
        } catch { }
      }
      occludedNodes.clear();
      if (scopeBodyEl) {
        try {
          for (const ch of Array.from(scopeBodyEl.children || [])) {
            if (ch?.getAttribute?.('data-ag-aux-native-occluded') === 'true') {
              ch.removeAttribute('data-ag-aux-native-occluded');
            }
          }
          if (typeof scopeBodyEl.querySelectorAll === 'function') {
            for (const node of Array.from(scopeBodyEl.querySelectorAll('[data-ag-aux-native-occluded="true"]') || [])) {
              node?.removeAttribute?.('data-ag-aux-native-occluded');
            }
          }
        } catch { }
      }
      if (scopeRootEl && scopeRootEl !== scopeBodyEl && typeof scopeRootEl.querySelectorAll === 'function') {
        try {
          for (const node of Array.from(scopeRootEl.querySelectorAll('[data-ag-aux-native-occluded="true"]') || [])) {
            node?.removeAttribute?.('data-ag-aux-native-occluded');
          }
        } catch { }
      }
    }

    function ensureTabStageInBody(bodyEl, pluginHostEl) {
      if (!bodyEl || !pluginHostEl) return null;
      if (pluginHostEl.parentElement !== bodyEl) {
        bodyEl.appendChild(pluginHostEl);
      }
      setAttrIfChanged(pluginHostEl, 'data-om-aux-stage', 'tab');
      tabStageEl = pluginHostEl;
      return pluginHostEl;
    }

    function applyBodyOcclusion(bodyEl, pluginHostEl, isPluginActive) {
      if (!bodyEl) return;
      setAttrIfChanged(bodyEl, 'data-ag-aux-body-hosted', 'true');
      if (!isPluginActive) {
        restoreOccludedHostNodes();
        if (pluginHostEl) {
          setPropIfChanged(pluginHostEl, 'hidden', true);
          setAttrIfChanged(pluginHostEl, 'data-aux-native-tab-active', 'false');
        }
        return;
      }
      ensureTabStageInBody(bodyEl, pluginHostEl);
      const nextOccluded = new Set();
      for (const ch of Array.from(bodyEl.children || [])) {
        if (
          !ch
          || ch === pluginHostEl
          || ch === currentStripEl
          || ch.id === 'ag-context-meter'
          || ch.getAttribute?.('data-ag-ws-owned') === 'true'
          || ch.getAttribute?.('data-om-aux-stage')
          || ch.getAttribute?.('data-om-aux-fallback-host') === 'true'
          || ch.getAttribute?.('data-om-mount-root') === 'true'
        ) continue;
        if (
          ch.matches?.('[data-side-panel-strip], [data-testid="side-panel-new-tab-button"], [data-testid="aux-panel-plus-dropdown-trigger"]')
          || ch.querySelector?.('[data-side-panel-strip], [data-testid="side-panel-new-tab-button"], [data-testid="aux-panel-plus-dropdown-trigger"]')
        ) {
          ensureNativePlusButtonProtected(ch);
          continue;
        }
        setAttrIfChanged(ch, 'data-ag-aux-native-occluded', 'true');
        nextOccluded.add(ch);
      }
      for (const prev of Array.from(occludedNodes)) {
        if (!nextOccluded.has(prev)) {
          try { removeAttrIfPresent(prev, 'data-ag-aux-native-occluded'); } catch { }
        }
      }
      occludedNodes = nextOccluded;
      if (pluginHostEl) {
        setPropIfChanged(pluginHostEl, 'hidden', false);
        setAttrIfChanged(pluginHostEl, 'data-aux-native-tab-active', 'true');
        if (pluginHostEl.style) {
          if (pluginHostEl.style.display === 'none') pluginHostEl.style.display = '';
          if (pluginHostEl.style.visibility === 'hidden') pluginHostEl.style.visibility = '';
          if (pluginHostEl.style.position !== 'relative') pluginHostEl.style.position = 'relative';
          if (pluginHostEl.style.zIndex !== '2') pluginHostEl.style.zIndex = '2';
          if (pluginHostEl.style.flex !== '1 1 auto') pluginHostEl.style.flex = '1 1 auto';
          if (pluginHostEl.style.width !== '100%') pluginHostEl.style.width = '100%';
          if (pluginHostEl.style.height !== '100%') pluginHostEl.style.height = '100%';
          if (pluginHostEl.style.minWidth !== '0') pluginHostEl.style.minWidth = '0';
          if (pluginHostEl.style.minHeight !== '0') pluginHostEl.style.minHeight = '0';
        }
      }
    }

    function resolveAuxSheetElement() {
      return resolvePaneSheetScope(
        explicitScopeRoot || currentScopeEl || lastSyncTarget.auxEl,
        doc,
        [currentScopeEl, currentStripEl, currentBodyEl, lastSyncTarget.auxEl]
      );
    }

    function syncAuxTabActiveHostAttrs(isTabActive) {
      const htmlEl = doc?.documentElement || null;
      const sheetEl = resolveAuxSheetElement();
      const hasAnySheet = Boolean(sheetEl || doc?.querySelector?.('.agy-sheet'));
      if (isTabActive) {
        if (lastMarkedSheetEl && lastMarkedSheetEl !== sheetEl) {
          removeAttrIfPresent(lastMarkedSheetEl, 'data-ag-cm-aux-tab-active');
        }
        if (sheetEl) {
          if (htmlEl) removeAttrIfPresent(htmlEl, 'data-ag-cm-aux-tab-active');
          setAttrIfChanged(sheetEl, 'data-ag-cm-aux-tab-active', 'true');
          lastMarkedSheetEl = sheetEl;
        } else {
          if (htmlEl) {
            if (hasAnySheet) {
              removeAttrIfPresent(htmlEl, 'data-ag-cm-aux-tab-active');
            } else {
              setAttrIfChanged(htmlEl, 'data-ag-cm-aux-tab-active', 'true');
            }
          }
          lastMarkedSheetEl = null;
        }
      } else {
        if (htmlEl) removeAttrIfPresent(htmlEl, 'data-ag-cm-aux-tab-active');
        if (sheetEl) removeAttrIfPresent(sheetEl, 'data-ag-cm-aux-tab-active');
        if (lastMarkedSheetEl && lastMarkedSheetEl !== sheetEl) {
          removeAttrIfPresent(lastMarkedSheetEl, 'data-ag-cm-aux-tab-active');
        }
        lastMarkedSheetEl = null;
      }
    }

    function updateMountedPlusMenuCopy(copy) {
      if (!doc || !copy) return;
      if (fallbackPlusEl) {
        setPropIfChanged(fallbackPlusEl, 'title', copy.newTabTitle);
        setAttrIfChanged(fallbackPlusEl, 'aria-label', copy.newTabTitle);
      }
      const newTabView = currentBodyEl?.querySelector?.('[data-testid="side-panel-new-tab-view"]') || null;
      const cardBtn = Array.from(newTabView?.querySelectorAll?.('[data-testid="new-tab-card-context-meter"]') || [])
        .find((el) => el && el.getAttribute?.(AUX_OWNER_ATTR) === ownerId) || null;
      if (cardBtn) {
        const titleSpan = cardBtn.querySelector?.('.ag-aux-new-tab-card-title');
        const descSpan = cardBtn.querySelector?.('.ag-aux-new-tab-card-desc');
        if (titleSpan) setTextIfChanged(titleSpan, copy.newTabLauncherTitle);
        if (descSpan) setTextIfChanged(descSpan, copy.newTabLauncherDesc);
        setPropIfChanged(cardBtn, 'title', copy.contextMeterTabTitle);
        setAttrIfChanged(cardBtn, 'aria-label', copy.newTabLauncherTitle);
      }
      if (typeof doc.querySelectorAll === 'function') {
        const mountedItems = Array.from(doc.querySelectorAll('[data-testid="side-panel-plus-context-meter"]') || []);
        for (const item of mountedItems) {
          if (!item || item.getAttribute?.(AUX_OWNER_ATTR) !== ownerId) continue;
          const titleSpan = item.querySelector?.('.ag-aux-plus-menu-item-title')
            || Array.from(item.querySelectorAll?.('span') || []).find((sp) => !sp.classList?.contains?.('ag-aux-native-tab-icon'))
            || null;
          if (titleSpan) setTextIfChanged(titleSpan, copy.newTabLauncherTitle);
          setPropIfChanged(item, 'title', copy.contextMeterTabTitle);
          setAttrIfChanged(item, 'aria-label', copy.newTabLauncherTitle);
        }
      }
    }

    function updateTabVisuals() {
      const isTabActive = Boolean(active && tabOpen);
      syncAuxTabActiveHostAttrs(isTabActive);
      const nextSig = `${tabOpen ? 1 : 0}|${isTabActive ? 1 : 0}|${lang}|${currentStripEl ? 1 : 0}`;
      if (tabWrapEl && tabWrapEl.isConnected !== false && nextSig === lastVisualSig) {
        return;
      }
      lastVisualSig = nextSig;
      const copy = getAuxQuickSwitchCopy(lang);
      if (tabWrapEl) {
        setPropIfChanged(tabWrapEl, 'hidden', !tabOpen);
        setAttrIfChanged(tabWrapEl, 'data-active', isTabActive ? 'true' : 'false');
      }
      if (tabBtnEl) {
        setAttrIfChanged(tabBtnEl, 'aria-selected', isTabActive ? 'true' : 'false');
        setPropIfChanged(tabBtnEl, 'title', copy.contextMeterTabTitle);
        setAttrIfChanged(tabBtnEl, 'aria-label', copy.contextMeterTab);
        const lbl = tabBtnEl.querySelector('.ag-aux-native-tab-label');
        if (lbl) setTextIfChanged(lbl, copy.contextMeterTab);
      }
      if (tabCloseBtnEl) {
        setPropIfChanged(tabCloseBtnEl, 'title', copy.closeTabTitle);
        setAttrIfChanged(tabCloseBtnEl, 'aria-label', copy.closeTabTitle);
      }
      updateMountedPlusMenuCopy(copy);
      if (currentStripEl) {
        if (isTabActive) {
          setAttrIfChanged(currentStripEl, 'data-ag-cm-tab-active', 'true');
        } else {
          removeAttrIfPresent(currentStripEl, 'data-ag-cm-tab-active');
        }
      }
    }

    function countHostNativeTabs(stripEl = currentStripEl) {
      if (!stripEl || typeof stripEl.querySelectorAll !== 'function') return 0;
      const candidates = Array.from(stripEl.querySelectorAll('button[data-tab-id], [role="tab"], .agy-aux-tab') || []);
      const valid = [];
      for (const node of candidates) {
        if (!node) continue;
        if (node.id === AUX_NATIVE_TAB_ID || node.id === AUX_NATIVE_TAB_WRAP_ID) continue;
        if (node.getAttribute?.('data-tab-id') === AUX_NATIVE_TAB_ID) continue;
        if (node.getAttribute?.('data-ag-ws-owned') === 'true' || node.closest?.('[data-ag-ws-owned="true"]')) continue;
        if (node.hidden === true || node.style?.display === 'none') continue;
        valid.push(node);
      }
      const deduped = valid.filter((node) => !valid.some((other) => other !== node && typeof node.contains === 'function' && node.contains(other)));
      return deduped.length;
    }

    function notifyStateChange(reason) {
      if (typeof deps.onActiveChange === 'function') {
        const nativeTabCount = countHostNativeTabs(currentStripEl);
        deps.onActiveChange(Boolean(active && tabOpen), {
          tabOpen,
          active: Boolean(active && tabOpen),
          reason,
          nativeTabCount,
          hasOtherNativeTabs: nativeTabCount > 0,
          activeNativeTabId: lastActiveNativeTabId,
          activeNativeKind: lastActiveNativeKind,
          bodyEl: currentBodyEl,
          stripEl: currentStripEl
        });
      }
    }

    function activateContextMeter(reason = 'tab-click', pluginHostEl = null) {
      if (disposed) return false;
      const wasActive = active && tabOpen;
      tabOpen = true;
      active = true;
      lastSyncDomSig = '';
      isInternalSyncing = true;
      try {
        updateTabVisuals();
        const hostNode = pluginHostEl || deps.getPluginHost?.() || null;
        applyBodyOcclusion(currentBodyEl, hostNode, true);
        if (currentStripEl) ensureNativePlusButtonProtected(currentStripEl);
      } finally {
        isInternalSyncing = false;
      }
      if (!wasActive) {
        notifyStateChange(reason);
      } else if (typeof deps.onEnsureVisible === 'function') {
        deps.onEnsureVisible(reason);
      }
      return true;
    }

    function deactivateContextMeter(reason = 'host-tab-click', { closeTab = false } = {}) {
      if (disposed) return false;
      const wasActive = active;
      const wasOpen = tabOpen;
      active = false;
      if (closeTab) tabOpen = false;
      lastSyncDomSig = '';
      isInternalSyncing = true;
      try {
        updateTabVisuals();
        applyBodyOcclusion(currentBodyEl, deps.getPluginHost?.() || null, false);
        if (currentStripEl) ensureNativePlusButtonProtected(currentStripEl);
      } finally {
        isInternalSyncing = false;
      }
      if (wasActive || (closeTab && wasOpen)) {
        notifyStateChange(reason);
      }
      return true;
    }

    const onClassicPlusMenuClick = (ev) => {
      if (disposed || !active) return;
      const menuOwner = ev?.currentTarget?.getAttribute?.(AUX_MENU_OWNER_ATTR);
      if (menuOwner && menuOwner !== ownerId) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-testid="side-panel-plus-context-meter"], [data-ag-ws-owned="true"]')) return;
      const hitHostMenuItem = target.closest('[role="menuitem"], button, [data-testid^="side-panel-plus-"]');
      if (hitHostMenuItem) {
        deactivateContextMeter('plus-dropdown-host-item');
      }
    };

    function bindClassicPlusMenuRoot(menuRoot) {
      if (!menuRoot || typeof menuRoot.addEventListener !== 'function') return;
      for (const existingRoot of Array.from(boundClassicMenuRoots)) {
        if (existingRoot && existingRoot.isConnected === false) {
          try { existingRoot.removeEventListener('click', onClassicPlusMenuClick, true); } catch { }
          boundClassicMenuRoots.delete(existingRoot);
        }
      }
      if (boundClassicMenuRoots.has(menuRoot)) return;
      menuRoot.addEventListener('click', onClassicPlusMenuClick, true);
      boundClassicMenuRoots.add(menuRoot);
    }

    function detachClassicPlusMenuListeners() {
      for (const menuRoot of Array.from(boundClassicMenuRoots)) {
        try { menuRoot?.removeEventListener?.('click', onClassicPlusMenuClick, true); } catch { }
      }
      boundClassicMenuRoots.clear();
    }

    const onStripClick = (ev) => {
      if (disposed || !currentStripEl) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest(`[data-ag-aux-native-tab-wrap="true"]`)) return;
      const hitNativeTab = target.closest('button[data-tab-id], .agy-aux-tab');
      const hitClassicPlusDropdown = target.closest('[data-testid="aux-panel-plus-dropdown-trigger"]');
      const hitNewTabPlusBtn = target.closest('[data-testid="side-panel-new-tab-button"]');
      if (hitNativeTab || hitNewTabPlusBtn) {
        if (active) {
          deactivateContextMeter(hitNewTabPlusBtn ? 'host-plus-click' : 'host-tab-click');
        }
      }
      if (hitClassicPlusDropdown || hitNewTabPlusBtn) {
        recentPlusTriggerClaim = { ownerId, ts: Date.now() };
        syncPlusMenuLaunchers(null);
        clearPlusMenuTimers();
        for (const delay of [30, 120]) {
          plusMenuTimers.push(setTimeout(() => {
            if (!disposed) syncPlusMenuLaunchers(null);
          }, delay));
        }
      }
    };

    function detachStripListeners() {
      if (currentStripEl) {
        try { currentStripEl.removeEventListener('click', onStripClick, true); } catch { }
        try { currentStripEl.removeAttribute('data-ag-cm-tab-active'); } catch { }
      }
    }

    function syncFallbackPlusButton(hostPlus) {
      const needed = Boolean(tabWrapEl && tabWrapEl.parentElement && tabOpen && !hostPlus);
      if (!needed) {
        if (fallbackPlusEl) { try { fallbackPlusEl.remove(); } catch { } fallbackPlusEl = null; }
        return null;
      }
      if (!fallbackPlusEl) {
        const copy = getAuxQuickSwitchCopy(lang);
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.id = allocateScopedDomId('ag-aux-native-plus', false);
        btn.className = 'ag-aux-native-plus';
        btn.setAttribute('data-ag-ws-owned', 'true');
        btn.setAttribute('data-ag-aux-native-plus', 'true');
        btn.setAttribute(AUX_OWNER_ATTR, ownerId);
        btn.title = copy.newTabTitle;
        btn.setAttribute('aria-label', copy.newTabTitle);
        btn.appendChild(createSvgIcon(doc, 'plus'));
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          ev?.preventDefault?.();
          recentPlusTriggerClaim = { ownerId, ts: Date.now() };
          deactivateContextMeter('fallback-plus-click');
          clearPlusMenuTimers();
          for (const delay of [30, 120]) {
            plusMenuTimers.push(setTimeout(() => { if (!disposed) syncPlusMenuLaunchers(null); }, delay));
          }
        });
        fallbackPlusEl = btn;
      }
      if (fallbackPlusEl.previousElementSibling !== tabWrapEl || fallbackPlusEl.parentElement !== tabWrapEl.parentElement) {
        tabWrapEl.after(fallbackPlusEl);
      }
      return fallbackPlusEl;
    }

    function buildNativeTabDom() {
      const copy = getAuxQuickSwitchCopy(lang);
      const wrap = doc.createElement('div');
      wrap.id = allocateScopedDomId(AUX_NATIVE_TAB_WRAP_ID, false);
      wrap.className = 'ag-aux-native-tab-wrap agy-aux-tab';
      wrap.setAttribute('data-ag-ws-owned', 'true');
      wrap.setAttribute('data-om-native-tab-wrap', 'true');
      wrap.setAttribute('data-ag-aux-native-tab-wrap', 'true');
      wrap.setAttribute(AUX_OWNER_ATTR, ownerId);
      wrap.setAttribute('data-active', active && tabOpen ? 'true' : 'false');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.id = allocateScopedDomId(AUX_NATIVE_TAB_ID, false);
      btn.className = 'ag-aux-native-tab-btn';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-tab-id', AUX_NATIVE_TAB_ID);
      btn.setAttribute('data-ag-aux-native-tab', 'true');
      btn.setAttribute(AUX_OWNER_ATTR, ownerId);
      btn.setAttribute('aria-selected', active && tabOpen ? 'true' : 'false');
      btn.title = copy.contextMeterTabTitle;
      btn.setAttribute('aria-label', copy.contextMeterTab);

      const iconWrap = doc.createElement('span');
      iconWrap.className = 'ag-aux-native-tab-icon';
      iconWrap.appendChild(createSvgIcon(doc, 'context'));

      const lbl = doc.createElement('span');
      lbl.className = 'ag-aux-native-tab-label';
      lbl.textContent = copy.contextMeterTab;

      btn.appendChild(iconWrap);
      btn.appendChild(lbl);
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        let allowSecondClickToggle = true;
        try {
          const winRef = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
          const storeRef = winRef?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
          if (storeRef && storeRef.getItem('ag_second_click_toggle_dismiss_enabled') === 'false') {
            allowSecondClickToggle = false;
          }
        } catch { }
        if (active && tabOpen && allowSecondClickToggle) {
          deactivateContextMeter('native-tab-toggle');
          return;
        }
        activateContextMeter('native-tab-click');
      });

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-aux-native-tab-close';
      closeBtn.setAttribute('data-ag-aux-native-tab-close', 'true');
      closeBtn.setAttribute(AUX_OWNER_ATTR, ownerId);
      closeBtn.title = copy.closeTabTitle;
      closeBtn.setAttribute('aria-label', copy.closeTabTitle);
      closeBtn.appendChild(createSvgIcon(doc, 'close'));
      closeBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        deactivateContextMeter('native-tab-close', { closeTab: true });
      });

      wrap.appendChild(btn);
      wrap.appendChild(closeBtn);
      tabWrapEl = wrap;
      tabBtnEl = btn;
      tabCloseBtnEl = closeBtn;
      return wrap;
    }

    function isTriggerExpandedState(btn) {
      if (!btn || typeof btn.getAttribute !== 'function') return false;
      return btn.getAttribute('aria-expanded') === 'true' || btn.getAttribute('data-state') === 'open';
    }

    function isMenuLinkedToTriggerByAria(menuRoot, triggerBtn) {
      if (!menuRoot || !triggerBtn || typeof triggerBtn.getAttribute !== 'function') return false;
      const controlledId = String(triggerBtn.getAttribute('aria-controls') || triggerBtn.getAttribute('aria-owns') || '').trim();
      if (controlledId) {
        if (menuRoot.id === controlledId) return true;
        if (typeof menuRoot.closest === 'function' && menuRoot.closest(`#${controlledId}`)) return true;
      }
      const triggerId = String(triggerBtn.id || '').trim();
      if (triggerId) {
        const labelledBy = String(menuRoot.getAttribute?.('aria-labelledby') || '').trim();
        if (labelledBy && labelledBy === triggerId) return true;
        const wrapperLabelled = menuRoot.parentElement && String(menuRoot.parentElement.getAttribute?.('aria-labelledby') || '').trim();
        if (wrapperLabelled && wrapperLabelled === triggerId) return true;
      }
      return false;
    }

    function resolveTargetPlusMenuRoots(info = null) {
      if (!doc || disposed) return [];
      const boundary = getLocalBoundary(info);
      const sheetEl = resolveAuxSheetElement();
      const focusScopeEl = info?.scopeEl || currentScopeEl || null;
      const ownTrigger = getOwnPlusTrigger(info);
      const anchors = [];
      if (boundary && typeof boundary.querySelectorAll === 'function') {
        try { anchors.push(...Array.from(boundary.querySelectorAll(PLUS_MENU_ANCHOR_SELECTOR) || [])); } catch { }
      }
      if (typeof doc.querySelectorAll === 'function') {
        try { anchors.push(...Array.from(doc.querySelectorAll(PLUS_MENU_ANCHOR_SELECTOR) || [])); } catch { }
      } else if (typeof doc.querySelector === 'function') {
        try {
          const single = doc.querySelector(PLUS_MENU_ANCHOR_SELECTOR);
          if (single) anchors.push(single);
        } catch { }
      }
      if (anchors.length === 0) return [];

      const candidateRoots = [];
      for (const anchor of anchors) {
        const root = anchor?.parentElement || null;
        if (!root || root.isConnected === false) continue;
        if (!candidateRoots.includes(root)) candidateRoots.push(root);
      }
      if (candidateRoots.length === 0) return [];

      const peers = [];
      for (const entry of liveNativeAuxRegistry.values()) {
        if (!entry || entry.doc !== doc || entry.ownerId === ownerId) continue;
        if (entry.isAlive()) peers.push(entry);
      }

      const matched = [];
      const portalCandidates = [];

      for (const menuRoot of candidateRoots) {
        const menuSheet = (typeof menuRoot.matches === 'function' && menuRoot.matches('.agy-sheet'))
          ? menuRoot
          : (menuRoot.closest?.('.agy-sheet') || null);
        if (menuSheet) {
          if (sheetEl && menuSheet === sheetEl) {
            matched.push(menuRoot);
          } else if (!sheetEl && boundary && typeof boundary.contains === 'function' && boundary.contains(menuRoot)) {
            matched.push(menuRoot);
          }
          continue;
        }

        const menuFocusScope = (typeof menuRoot.matches === 'function' && menuRoot.matches('[data-side-panel-focus-scope="true"]'))
          ? menuRoot
          : (menuRoot.closest?.('[data-side-panel-focus-scope="true"]') || null);
        if (menuFocusScope) {
          if (
            (focusScopeEl && (
              menuFocusScope === focusScopeEl
              || (typeof focusScopeEl.contains === 'function' && focusScopeEl.contains(menuFocusScope))
              || (typeof menuFocusScope.contains === 'function' && menuFocusScope.contains(focusScopeEl))
            ))
            || (!focusScopeEl && boundary && typeof boundary.contains === 'function' && boundary.contains(menuRoot))
          ) {
            matched.push(menuRoot);
          }
          continue;
        }

        if (boundary && isExplicitPaneScopeRoot(boundary, doc) && typeof boundary.contains === 'function' && boundary.contains(menuRoot)) {
          matched.push(menuRoot);
          continue;
        }

        const insidePeerBoundary = peers.some((peer) => {
          const pb = peer.getLocalBoundary();
          return Boolean(
            pb
            && isExplicitPaneScopeRoot(pb, doc)
            && typeof pb.contains === 'function'
            && pb.contains(menuRoot)
            && (!boundary || typeof pb.contains !== 'function' || !pb.contains(boundary))
          );
        });
        if (insidePeerBoundary) continue;

        portalCandidates.push(menuRoot);
      }

      if (portalCandidates.length === 0) return matched;

      let unclaimedClaimedCount = 0;
      const now = Date.now();
      const recentOwnerAlive = Boolean(
        recentPlusTriggerClaim.ownerId
        && (now - recentPlusTriggerClaim.ts) <= PLUS_TRIGGER_RECENT_WINDOW_MS
        && (
          recentPlusTriggerClaim.ownerId === ownerId
          || peers.some((p) => p.ownerId === recentPlusTriggerClaim.ownerId)
        )
      );
      const ownExpanded = isTriggerExpandedState(ownTrigger);
      const expandedPeers = peers.filter((p) => isTriggerExpandedState(p.getPlusTrigger()));

      for (const menuRoot of portalCandidates) {
        if (isMenuLinkedToTriggerByAria(menuRoot, ownTrigger)) {
          matched.push(menuRoot);
          continue;
        }
        if (peers.some((p) => isMenuLinkedToTriggerByAria(menuRoot, p.getPlusTrigger()))) {
          continue;
        }

        const labelledBy = String(menuRoot.getAttribute?.('aria-labelledby') || '').trim();
        if (labelledBy && ownTrigger?.id && labelledBy !== ownTrigger.id) {
          let labelTarget = null;
          if (typeof doc.getElementById === 'function') {
            try { labelTarget = doc.getElementById(labelledBy); } catch { labelTarget = null; }
          }
          if (labelTarget && (!boundary || typeof boundary.contains !== 'function' || !boundary.contains(labelTarget))) {
            continue;
          }
        }

        const existingItems = Array.from(menuRoot.querySelectorAll?.('[data-testid="side-panel-plus-context-meter"]') || []);
        const existingItemOwner = existingItems[0]?.getAttribute?.(AUX_OWNER_ATTR) || '';
        const existingOwner = String(menuRoot.getAttribute?.(AUX_MENU_OWNER_ATTR) || existingItemOwner || '').trim();
        const existingPeer = existingOwner && existingOwner !== ownerId
          ? peers.find((p) => p.ownerId === existingOwner) || null
          : null;

        if (existingOwner === ownerId) {
          const hijackedByPeer = portalCandidates.length === 1 && (
            (!ownExpanded && expandedPeers.length === 1)
            || (recentOwnerAlive && recentPlusTriggerClaim.ownerId !== ownerId && !ownExpanded)
          );
          if (!hijackedByPeer) {
            matched.push(menuRoot);
          }
          continue;
        }

        if (existingPeer) {
          const peerExpanded = isTriggerExpandedState(existingPeer.getPlusTrigger());
          const shouldTakeOverSharedPortal = portalCandidates.length === 1 && (
            (ownExpanded && !peerExpanded)
            || (recentOwnerAlive && recentPlusTriggerClaim.ownerId === ownerId && !peerExpanded)
          );
          if (shouldTakeOverSharedPortal) {
            matched.push(menuRoot);
          }
          continue;
        }

        if (portalCandidates.length === 1) {
          if (!ownExpanded && expandedPeers.length > 0) continue;
          if (recentOwnerAlive && recentPlusTriggerClaim.ownerId !== ownerId && !ownExpanded) continue;
        }

        if (unclaimedClaimedCount < 1 && matched.length === 0) {
          unclaimedClaimedCount += 1;
          matched.push(menuRoot);
        }
      }

      return matched;
    }

    function syncPlusMenuLaunchers(info) {
      if (!doc || disposed) return;
      const copy = getAuxQuickSwitchCopy(lang);

      const newTabView = info?.newTabViewEl || currentBodyEl?.querySelector?.('[data-testid="side-panel-new-tab-view"]') || null;
      if (newTabView) {
        const existingCards = Array.from(newTabView.querySelectorAll?.('[data-testid="new-tab-card-context-meter"]') || []);
        let cardBtn = null;
        for (const candCard of existingCards) {
          if (!candCard) continue;
          if (candCard.getAttribute?.(AUX_OWNER_ATTR) === ownerId && !cardBtn) {
            cardBtn = candCard;
          } else {
            try { candCard.remove(); } catch { }
          }
        }
        if (!cardBtn) {
          const sampleCard = newTabView.querySelector?.('button[data-testid^="new-tab-card-"]') || null;
          const listParent = sampleCard?.parentElement || newTabView;
          cardBtn = doc.createElement('button');
          cardBtn.id = allocateScopedDomId(AUX_NATIVE_NEW_TAB_CARD_ID, true);
          cardBtn.type = 'button';
          cardBtn.className = 'ag-aux-new-tab-card';
          cardBtn.setAttribute('data-testid', 'new-tab-card-context-meter');
          cardBtn.setAttribute('data-ag-ws-owned', 'true');
          cardBtn.setAttribute(AUX_OWNER_ATTR, ownerId);

          const iconWrap = doc.createElement('span');
          iconWrap.className = 'ag-aux-native-tab-icon';
          iconWrap.appendChild(createSvgIcon(doc, 'context'));

          const titleSpan = doc.createElement('span');
          titleSpan.className = 'ag-aux-new-tab-card-title';
          titleSpan.textContent = copy.newTabLauncherTitle;

          const descSpan = doc.createElement('span');
          descSpan.className = 'ag-aux-new-tab-card-desc';
          descSpan.textContent = copy.newTabLauncherDesc;

          cardBtn.appendChild(iconWrap);
          cardBtn.appendChild(titleSpan);
          cardBtn.appendChild(descSpan);
          cardBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            activateContextMeter('new-tab-card');
          });
          ownedLauncherNodes.add(cardBtn);
          listParent.appendChild(cardBtn);
        } else {
          ownedLauncherNodes.add(cardBtn);
          const titleSpan = cardBtn.querySelector?.('.ag-aux-new-tab-card-title');
          const descSpan = cardBtn.querySelector?.('.ag-aux-new-tab-card-desc');
          if (titleSpan) titleSpan.textContent = copy.newTabLauncherTitle;
          if (descSpan) descSpan.textContent = copy.newTabLauncherDesc;
        }
      }

      const targetMenuRoots = resolveTargetPlusMenuRoots(info);
      for (const menuRoot of targetMenuRoots) {
        if (!menuRoot) continue;
        setAttrIfChanged(menuRoot, AUX_MENU_OWNER_ATTR, ownerId);
        claimedMenuRoots.add(menuRoot);
        bindClassicPlusMenuRoot(menuRoot);
        const existingItems = Array.from(menuRoot.querySelectorAll?.('[data-testid="side-panel-plus-context-meter"]') || []);
        let item = null;
        for (const cand of existingItems) {
          if (!cand) continue;
          if (cand.getAttribute?.(AUX_OWNER_ATTR) === ownerId && !item) {
            item = cand;
          } else {
            try { cand.remove(); } catch { }
          }
        }
        if (!item) {
          item = doc.createElement('button');
          item.id = allocateScopedDomId(AUX_NATIVE_PLUS_MENU_ITEM_ID, true);
          item.type = 'button';
          item.className = 'ag-aux-new-tab-card';
          item.setAttribute('role', 'menuitem');
          item.setAttribute('data-testid', 'side-panel-plus-context-meter');
          item.setAttribute('data-ag-ws-owned', 'true');
          item.setAttribute(AUX_OWNER_ATTR, ownerId);
          item.title = copy.contextMeterTabTitle;
          item.setAttribute('aria-label', copy.newTabLauncherTitle);

          const iconWrap = doc.createElement('span');
          iconWrap.className = 'ag-aux-native-tab-icon';
          iconWrap.appendChild(createSvgIcon(doc, 'context'));

          const titleSpan = doc.createElement('span');
          titleSpan.className = 'ag-aux-plus-menu-item-title';
          titleSpan.textContent = copy.newTabLauncherTitle;

          item.appendChild(iconWrap);
          item.appendChild(titleSpan);
          item.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            activateContextMeter('plus-dropdown-menu');
          });
          ownedLauncherNodes.add(item);
          menuRoot.appendChild(item);
        } else {
          ownedLauncherNodes.add(item);
          const titleSpan = item.querySelector?.('.ag-aux-plus-menu-item-title')
            || Array.from(item.querySelectorAll?.('span') || []).find((sp) => !sp.classList?.contains?.('ag-aux-native-tab-icon'))
            || null;
          if (titleSpan) setTextIfChanged(titleSpan, copy.newTabLauncherTitle);
          setPropIfChanged(item, 'title', copy.contextMeterTabTitle);
          setAttrIfChanged(item, 'aria-label', copy.newTabLauncherTitle);
        }
      }
      updateMountedPlusMenuCopy(copy);
    }

    function sync(auxEl, pluginHostEl = null, opts = {}) {
      if (disposed || !doc) return { supported: false, active: false };
      const effectiveAuxEl = auxEl || explicitScopeRoot || null;
      if (opts.lang) lang = resolveLang(opts.lang);
      if (effectiveAuxEl) lastSyncTarget.auxEl = effectiveAuxEl;
      if (pluginHostEl) lastSyncTarget.pluginHostEl = pluginHostEl;
      if (opts.mainChatWidthPx !== undefined) lastSyncTarget.mainChatWidthPx = opts.mainChatWidthPx;
      ensureVisibilityListener();

      if (isDocHidden() && !opts.forceImmediate) {
        if (typeof opts.forceActive === 'boolean') {
          active = opts.forceActive;
          if (active) tabOpen = true;
        }
        pendingHiddenSync = true;
        return {
          supported: Boolean(currentStripEl && currentBodyEl),
          scopeEl: currentScopeEl,
          stripEl: currentStripEl,
          bodyEl: currentBodyEl,
          tabOpen,
          active: Boolean(active && tabOpen),
          stageEl: tabStageEl,
          hibernated: true
        };
      }

      const info = detectNativeAuxPanelStructure(effectiveAuxEl, doc);
      if (!info.supported) {
        return { ...info, active: false, tabOpen };
      }

      isInternalSyncing = true;
      try {
        ensureNativeStyles();

        if (currentStripEl !== info.stripEl) {
          detachStripListeners();
          currentStripEl = info.stripEl;
          lastVisualSig = '';
          lastSyncDomSig = '';
          currentStripEl.addEventListener('click', onStripClick, true);
        }
        if (currentBodyEl !== info.bodyEl) {
          restoreOccludedHostNodes();
          currentBodyEl = info.bodyEl;
          lastSyncDomSig = '';
        }
        currentScopeEl = info.scopeEl;
        ensureStripObservers(info.stripEl);

        if (lastActiveNativeTabId && info.activeNativeTabId && info.activeNativeTabId !== lastActiveNativeTabId && active && !opts.forceActive) {
          active = false;
          lastSyncDomSig = '';
          notifyStateChange('host-active-tab-changed');
        }
        lastActiveNativeTabId = info.activeNativeTabId;
        lastActiveNativeKind = info.activeNativeKind;

        if (typeof opts.forceActive === 'boolean') {
          active = opts.forceActive;
          if (active) tabOpen = true;
        }

        const hostNode = pluginHostEl || deps.getPluginHost?.() || null;
        const isTabActive = Boolean(active && tabOpen);
        const candPlus = info.plusBtn;
        const candMountParent = candPlus && candPlus.parentElement === info.stripEl
          ? info.stripEl
          : (info.tabsScrollEl || info.stripEl);
        const candRefNode = (candPlus && candPlus.parentElement === candMountParent)
          ? candPlus
          : (candMountParent === info.stripEl && info.dragSpacer ? info.dragSpacer : null);
        const candSiblings = Array.isArray(candMountParent.children) ? candMountParent.children : Array.from(candMountParent.children || []);
        const candTabIdx = tabWrapEl ? candSiblings.indexOf(tabWrapEl) : -1;
        const candRefIdx = candRefNode ? candSiblings.indexOf(candRefNode) : -1;
        const candNeedsInsert = Boolean(
          !tabWrapEl
          || tabWrapEl.parentElement !== candMountParent
          || (candRefNode && candRefNode.parentElement === candMountParent && candRefIdx >= 0 && candTabIdx > candRefIdx)
        );
        const bodyChildren = Array.from(info.bodyEl.children || []);
        const plusHealthy = candPlus
          ? (!candPlus.hidden
            && candPlus.getAttribute?.('data-ag-aux-native-occluded') === null
            && (!candPlus.style || (candPlus.style.display !== 'none' && candPlus.style.visibility !== 'hidden' && candPlus.style.opacity !== '0' && candPlus.style.pointerEvents !== 'none'))
            && !fallbackPlusEl)
          : (Boolean(fallbackPlusEl && tabWrapEl && fallbackPlusEl.parentElement === tabWrapEl.parentElement && fallbackPlusEl.previousElementSibling === tabWrapEl) === Boolean(tabOpen));
        const hostHealthy = !hostNode || (
          hostNode.parentElement === info.bodyEl
          && hostNode.getAttribute?.('data-om-aux-stage') === 'tab'
          && hostNode.hidden === !isTabActive
          && hostNode.getAttribute?.('data-aux-native-tab-active') === (isTabActive ? 'true' : 'false')
        );
        const stripAttrHealthy = isTabActive
          ? info.stripEl.getAttribute?.('data-ag-cm-tab-active') === 'true'
          : info.stripEl.getAttribute?.('data-ag-cm-tab-active') === null;
        const activeSheetEl = resolveAuxSheetElement();
        const hasSheetScope = Boolean(activeSheetEl);
        const hasAnyDocSheet = hasSheetScope || Boolean(doc?.querySelector?.('.agy-sheet'));
        const rootAuxAttrHealthy = hasSheetScope
          ? (
            (isTabActive
              ? activeSheetEl.getAttribute?.('data-ag-cm-aux-tab-active') === 'true'
              : activeSheetEl.getAttribute?.('data-ag-cm-aux-tab-active') === null)
            && (!doc?.documentElement || doc.documentElement.getAttribute?.('data-ag-cm-aux-tab-active') === null)
          )
          : (
            !doc?.documentElement || (
              isTabActive && !hasAnyDocSheet
                ? doc.documentElement.getAttribute?.('data-ag-cm-aux-tab-active') === 'true'
                : doc.documentElement.getAttribute?.('data-ag-cm-aux-tab-active') === null
            )
          );
        const launcherCardHealthy = !info.newTabViewEl || Array.from(
          info.newTabViewEl.querySelectorAll?.('[data-testid="new-tab-card-context-meter"]') || []
        ).some((el) => el && el.getAttribute?.(AUX_OWNER_ATTR) === ownerId);
        const targetPlusMenus = resolveTargetPlusMenuRoots(info);
        const classicMenuHealthy = targetPlusMenus.every((menuRoot) => Array.from(
          menuRoot?.querySelectorAll?.('[data-testid="side-panel-plus-context-meter"]') || []
        ).some((el) => el && el.getAttribute?.(AUX_OWNER_ATTR) === ownerId));
        const nextSyncDomSig = [
          tabOpen ? 1 : 0,
          isTabActive ? 1 : 0,
          lang,
          info.activeNativeTabId,
          info.activeNativeKind,
          info.nativeTabs.length,
          bodyChildren.length,
          candPlus ? 1 : 0,
          info.newTabViewEl ? 1 : 0
        ].join('|');

        if (
          !candNeedsInsert
          && tabWrapEl
          && tabWrapEl.isConnected !== false
          && tabWrapEl.hidden === !tabOpen
          && tabWrapEl.getAttribute?.('data-active') === (isTabActive ? 'true' : 'false')
          && plusHealthy
          && hostHealthy
          && stripAttrHealthy
          && rootAuxAttrHealthy
          && launcherCardHealthy
          && classicMenuHealthy
          && nextSyncDomSig === lastSyncDomSig
        ) {
          skippedSyncCount += 1;
          return {
            ...info,
            tabOpen,
            active: isTabActive,
            stageEl: tabStageEl,
            skippedDomWrite: true,
            preserveNativeWidth: shouldPreserveNativeAuxWidth(info, opts.mainChatWidthPx)
          };
        }

        if (!tabWrapEl) {
          buildNativeTabDom();
        }
        const protectedPlus = ensureNativePlusButtonProtected(info.stripEl, info.plusBtn);
        const mountParent = protectedPlus && protectedPlus.parentElement === info.stripEl
          ? info.stripEl
          : (info.tabsScrollEl || info.stripEl);
        const refNode = (protectedPlus && protectedPlus.parentElement === mountParent)
          ? protectedPlus
          : (mountParent === info.stripEl && info.dragSpacer ? info.dragSpacer : null);
        const siblings = Array.isArray(mountParent.children) ? mountParent.children : Array.from(mountParent.children || []);
        const tabIdx = siblings.indexOf(tabWrapEl);
        const refIdx = refNode ? siblings.indexOf(refNode) : -1;
        const needsInsertBeforeRef = Boolean(
          refNode && refNode.parentElement === mountParent && (tabWrapEl.parentElement !== mountParent || (refIdx >= 0 && tabIdx > refIdx))
        );
        if (needsInsertBeforeRef && typeof mountParent.insertBefore === 'function') {
          mountParent.insertBefore(tabWrapEl, refNode);
        } else if (tabWrapEl.parentElement !== mountParent) {
          if (refNode && refNode.parentElement === mountParent && typeof mountParent.insertBefore === 'function') {
            mountParent.insertBefore(tabWrapEl, refNode);
          } else {
            mountParent.appendChild(tabWrapEl);
          }
        }
        ensureNativePlusButtonProtected(info.stripEl, protectedPlus);
        syncFallbackPlusButton(protectedPlus);

        if (hostNode) {
          ensureTabStageInBody(info.bodyEl, hostNode);
        }

        updateTabVisuals();
        applyBodyOcclusion(info.bodyEl, hostNode, isTabActive);
        syncPlusMenuLaunchers(info);
        try {
          const splitRoot = info.scopeEl?.closest?.('[data-testid="aux-pane-split"]');
          if (splitRoot && Array.isArray( Array.from(splitRoot.children || []) )) {
            let hasOverlaid = false;
            for (const slot of Array.from(splitRoot.children || [])) {
              if (slot?.getAttribute?.('data-split-overlaid') === 'true') hasOverlaid = true;
              const sizedChild = slot?.querySelector?.(':scope > [data-split-sized]');
              const closedInside = Boolean(sizedChild && sizedChild.querySelector?.('[data-side-panel-open="false"]'));
              if (closedInside) {
                if (slot.getAttribute?.('data-ag-aux-hidden-closed') !== 'true') slot.setAttribute?.('data-ag-aux-hidden-closed', 'true');
              } else if (slot?.getAttribute?.('data-ag-aux-hidden-closed') === 'true') {
                slot.removeAttribute?.('data-ag-aux-hidden-closed');
              }
            }
            if (hasOverlaid) {
              if (splitRoot.getAttribute?.('data-ag-has-overlaid') !== 'true') splitRoot.setAttribute?.('data-ag-has-overlaid', 'true');
            } else if (splitRoot.getAttribute?.('data-ag-has-overlaid') === 'true') {
              splitRoot.removeAttribute?.('data-ag-has-overlaid');
            }
          }
        } catch { }

        const refreshedBodyCount = Array.from(info.bodyEl.children || []).length;
        lastSyncDomSig = [
          tabOpen ? 1 : 0,
          isTabActive ? 1 : 0,
          lang,
          info.activeNativeTabId,
          info.activeNativeKind,
          info.nativeTabs.length,
          refreshedBodyCount,
          protectedPlus ? 1 : 0,
          info.newTabViewEl ? 1 : 0
        ].join('|');

        return {
          ...info,
          tabOpen,
          active: isTabActive,
          stageEl: tabStageEl,
          preserveNativeWidth: shouldPreserveNativeAuxWidth(info, opts.mainChatWidthPx)
        };
      } finally {
        isInternalSyncing = false;
      }
    }

    function unmount(opts = {}) {
      clearPlusMenuTimers();
      cancelStripObserverRaf();
      cancelHiddenResumeRaf();
      disconnectStripObservers();
      detachVisibilityListener();
      detachStripListeners();
      detachClassicPlusMenuListeners();
      syncAuxTabActiveHostAttrs(false);
      restoreOccludedHostNodes();
      const hostNode = deps.getPluginHost?.() || null;
      if (hostNode && opts.preserveHostHidden !== true) {
        hostNode.hidden = false;
        hostNode.removeAttribute?.('data-aux-native-tab-active');
      }
      if (tabStageEl) {
        try {
          if (tabStageEl === hostNode) {
            tabStageEl.removeAttribute?.('data-om-aux-stage');
          } else {
            tabStageEl.remove?.();
          }
        } catch { }
        tabStageEl = null;
      }
      if (currentBodyEl) {
        try { currentBodyEl.removeAttribute('data-ag-aux-body-hosted'); } catch { }
      }
      try { tabWrapEl?.remove?.(); } catch { }
      try { fallbackPlusEl?.remove?.(); } catch { }
      fallbackPlusEl = null;
      for (const n of Array.from(ownedLauncherNodes)) {
        if (!n || n === hostNode || n.id === 'ag-context-meter' || (hostNode && typeof n?.contains === 'function' && n.contains(hostNode))) continue;
        try { n.remove?.(); } catch { }
      }
      ownedLauncherNodes.clear();
      for (const menuRoot of Array.from(claimedMenuRoots)) {
        try {
          if (menuRoot?.getAttribute?.(AUX_MENU_OWNER_ATTR) === ownerId) {
            menuRoot.removeAttribute(AUX_MENU_OWNER_ATTR);
          }
        } catch { }
      }
      claimedMenuRoots.clear();
      if (recentPlusTriggerClaim.ownerId === ownerId) {
        recentPlusTriggerClaim = { ownerId: '', ts: 0 };
      }
      const cleanupScope = currentScopeEl || currentBodyEl;
      if (cleanupScope && typeof cleanupScope.querySelectorAll === 'function') {
        try {
          for (const n of Array.from(cleanupScope.querySelectorAll('[data-om-aux-stage="tab"]') || [])) {
            if (!n || n === hostNode || n.id === 'ag-context-meter' || (hostNode && typeof n?.contains === 'function' && n.contains(hostNode))) continue;
            n?.remove?.();
          }
        } catch { }
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        try {
          for (const n of Array.from(doc.querySelectorAll(`[${AUX_OWNER_ATTR}="${ownerId}"]`) || [])) {
            if (!n || n === hostNode || n.id === 'ag-context-meter' || (hostNode && typeof n?.contains === 'function' && n.contains(hostNode))) continue;
            n?.remove?.();
          }
          for (const menuRoot of Array.from(doc.querySelectorAll(`[${AUX_MENU_OWNER_ATTR}="${ownerId}"]`) || [])) {
            menuRoot?.removeAttribute?.(AUX_MENU_OWNER_ATTR);
          }
        } catch { }
      }
      tabWrapEl = null;
      tabBtnEl = null;
      tabCloseBtnEl = null;
      currentScopeEl = null;
      currentStripEl = null;
      currentBodyEl = null;
      lastSyncTarget = { auxEl: null, pluginHostEl: null, mainChatWidthPx: null };
      pendingHiddenSync = false;
      lastVisualSig = '';
      lastSyncDomSig = '';
    }

    function destroy() {
      disposed = true;
      liveNativeAuxRegistry.delete(ownerId);
      unmount();
    }

    return {
      sync,
      activate: (reason) => activateContextMeter(reason),
      activatePluginTab: (reason = 'programmatic-activate') => activateContextMeter(reason),
      deactivate: (reason, opts) => deactivateContextMeter(reason, opts),
      closeTab: (reason = 'native-tab-close') => deactivateContextMeter(reason, { closeTab: true }),
      syncPlusMenuLaunchers,
      getState: () => ({
        ownerId,
        tabOpen,
        active: Boolean(active && tabOpen),
        activeNativeTabId: lastActiveNativeTabId,
        activeNativeKind: lastActiveNativeKind,
        occludedCount: occludedNodes.size,
        hasStrip: Boolean(currentStripEl),
        hasBody: Boolean(currentBodyEl),
        pendingHiddenSync,
        skippedSyncCount,
        disposed
      }),
      unmount,
      destroy
    };
  }

  function createAuxQuickSwitchController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const minSplitWidth = Number.isFinite(Number(deps.minSplitWidth))
      ? Number(deps.minSplitWidth)
      : MIN_SIDE_BY_SIDE_WIDTH_PX;
    const hysteresisPx = Number.isFinite(Number(deps.hysteresisPx)) && Number(deps.hysteresisPx) >= 0
      ? Number(deps.hysteresisPx)
      : SPLIT_HYSTERESIS_PX;
    const initAvailableWidth = Number.isFinite(Number(deps.availableWidth)) ? Number(deps.availableWidth) : 960;
    const initLayoutMode = deps.initialLayoutMode === 'split' ? 'split' : 'tab';
    const initMode = deps.initialMode === 'browser' || deps.initialMode === 'both' ? deps.initialMode : 'plugin';
    const initAutoCollapsed = Boolean(
      deps.initialSplitAutoCollapsed
      || ((initLayoutMode === 'split' || initMode === 'both') && initAvailableWidth < minSplitWidth)
    );

    let state = {
      mode: initAutoCollapsed ? (initMode === 'browser' ? 'browser' : 'plugin') : initMode,
      lastSingleMode: initMode === 'browser' ? 'browser' : 'plugin',
      paneOrder: deps.initialPaneOrder === 'browser-first' ? 'browser-first' : 'plugin-first',
      layoutMode: initLayoutMode,
      splitAutoCollapsed: initAutoCollapsed,
      showLayoutModeSwitch: Boolean(deps.showLayoutModeSwitch),
      compactForNativeTab: Boolean(deps.compactForNativeTab),
      availableWidth: initAvailableWidth,
      lang: resolveLang(deps.lang),
      nativeViewKind: String(deps.nativeViewKind || 'browser'),
      visible: deps.visible !== false,
      canSwap: deps.canSwap !== undefined ? Boolean(deps.canSwap) : true
    };

    let hostContainer = null;
    let barEl = null;
    let layoutGroupEl = null;
    let btnLayoutTab = null;
    let btnLayoutSplit = null;
    let btnSwap = null;
    let dividerEl = null;
    let lastAppliedDomSig = '';
    let skippedDomApplyCount = 0;
    let qsPendingHiddenSync = false;
    let qsHiddenResumeRafId = 0;
    let qsVisibilityBound = false;
    let disposed = false;
    const win = deps.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const isQsDocHidden = () => isAuxDocHidden(doc, win);

    function cancelQsHiddenRaf() {
      if (qsHiddenResumeRafId) {
        try { win?.cancelAnimationFrame?.(qsHiddenResumeRafId); } catch { }
        qsHiddenResumeRafId = 0;
      }
    }

    const onQsVisibilityChange = () => {
      if (disposed) return;
      if (isQsDocHidden()) {
        cancelQsHiddenRaf();
        return;
      }
      if (!qsPendingHiddenSync || qsHiddenResumeRafId) return;
      const flushQs = () => {
        qsHiddenResumeRafId = 0;
        if (disposed || isQsDocHidden() || !qsPendingHiddenSync) return;
        qsPendingHiddenSync = false;
        applyStateToDom(true);
      };
      if (typeof win?.requestAnimationFrame === 'function') {
        qsHiddenResumeRafId = win.requestAnimationFrame(flushQs);
      } else {
        flushQs();
      }
    };

    function bindQsVisibility() {
      if (qsVisibilityBound) return;
      qsVisibilityBound = true;
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onQsVisibilityChange);
      }
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('focus', onQsVisibilityChange);
        win.addEventListener('resize', onQsVisibilityChange);
      }
    }

    function unbindQsVisibility() {
      if (!qsVisibilityBound) return;
      qsVisibilityBound = false;
      if (doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', onQsVisibilityChange); } catch { }
      }
      if (win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('focus', onQsVisibilityChange); } catch { }
        try { win.removeEventListener('resize', onQsVisibilityChange); } catch { }
      }
    }

    function ensureStyle(targetRoot) {
      if (!doc) return;
      const headOrRoot = targetRoot && typeof targetRoot.querySelector === 'function' && targetRoot.nodeType === 11
        ? targetRoot
        : doc.head;
      if (!headOrRoot) return;
      const existing = headOrRoot.querySelector
        ? headOrRoot.querySelector(`#${AUX_QS_STYLE_ID}`)
        : doc.getElementById?.(AUX_QS_STYLE_ID);
      if (existing) return;
      const style = doc.createElement('style');
      style.id = AUX_QS_STYLE_ID;
      style.textContent = AUX_QS_CSS;
      headOrRoot.appendChild(style);
    }

    function applyStateToDom(forceImmediate = false) {
      if (!barEl || disposed) return;
      if (!forceImmediate && lastAppliedDomSig && isQsDocHidden()) {
        qsPendingHiddenSync = true;
        return;
      }
      const isNativeNonBrowser = Boolean(
        state.nativeViewKind && !/^(browser|context|plugin|both|empty)$/i.test(state.nativeViewKind)
      );
      const shouldHide = !state.visible || isNativeNonBrowser;
      const canSplitNow = state.availableWidth >= minSplitWidth;
      const isAutoCollapsed = Boolean(state.splitAutoCollapsed);
      const effectiveSplitActive = state.layoutMode === 'split' && !isAutoCollapsed && canSplitNow;
      const splitDisabled = !canSplitNow;
      const tabActive = !effectiveSplitActive;
      const showSwap = effectiveSplitActive && state.canSwap !== false;
      const effectiveLayoutAttr = effectiveSplitActive ? 'split' : 'tab';
      const nextDomSig = `${shouldHide ? 1 : 0}|${state.mode}|${state.paneOrder}|${effectiveLayoutAttr}|${state.lang}|${showSwap ? 1 : 0}|${splitDisabled ? 1 : 0}|${isAutoCollapsed ? 1 : 0}`;
      if (lastAppliedDomSig === nextDomSig && barEl.isConnected !== false) {
        skippedDomApplyCount += 1;
        return;
      }
      lastAppliedDomSig = nextDomSig;

      const copy = getAuxQuickSwitchCopy(state.lang);
      setPropIfChanged(barEl, 'hidden', shouldHide);
      setAttrIfChanged(barEl, 'aria-label', copy.barAria);
      setAttrIfChanged(barEl, 'data-aux-mode', state.mode);
      setAttrIfChanged(barEl, 'data-aux-order', state.paneOrder);
      setAttrIfChanged(barEl, 'data-aux-layout-mode', effectiveLayoutAttr);
      setAttrIfChanged(barEl, 'data-aux-split-collapsed', isAutoCollapsed ? 'true' : 'false');

      if (layoutGroupEl) {
        setPropIfChanged(layoutGroupEl, 'hidden', false);
      }
      if (btnLayoutTab) {
        setAttrIfChanged(btnLayoutTab, 'aria-selected', tabActive ? 'true' : 'false');
        setAttrIfChanged(btnLayoutTab, 'tabindex', tabActive ? '0' : '-1');
        toggleClassIfChanged(btnLayoutTab, 'active', tabActive);
        setPropIfChanged(btnLayoutTab, 'title', copy.layoutTabTitle);
        setAttrIfChanged(btnLayoutTab, 'aria-label', copy.layoutTab);
        const lbl = btnLayoutTab.querySelector('.ag-aux-qs-label');
        if (lbl) setTextIfChanged(lbl, copy.layoutTab);
      }
      if (btnLayoutSplit) {
        setPropIfChanged(btnLayoutSplit, 'disabled', splitDisabled);
        setAttrIfChanged(btnLayoutSplit, 'aria-disabled', splitDisabled ? 'true' : 'false');
        setAttrIfChanged(btnLayoutSplit, 'aria-selected', effectiveSplitActive ? 'true' : 'false');
        setAttrIfChanged(btnLayoutSplit, 'tabindex', effectiveSplitActive ? '0' : '-1');
        toggleClassIfChanged(btnLayoutSplit, 'active', effectiveSplitActive);
        setPropIfChanged(btnLayoutSplit, 'title', splitDisabled ? copy.sideBySideNarrowTitle : copy.layoutSplitTitle);
        setAttrIfChanged(btnLayoutSplit, 'aria-label', copy.layoutSplit);
        const lbl = btnLayoutSplit.querySelector('.ag-aux-qs-label');
        if (lbl) setTextIfChanged(lbl, copy.layoutSplit);
      }
      if (dividerEl) {
        setPropIfChanged(dividerEl, 'hidden', !showSwap);
      }
      if (btnSwap) {
        setPropIfChanged(btnSwap, 'hidden', !showSwap);
        setPropIfChanged(btnSwap, 'disabled', !showSwap);
        setPropIfChanged(btnSwap, 'title', copy.swapOrderTitle);
        setAttrIfChanged(btnSwap, 'aria-label', copy.swapOrder);
        const lbl = btnSwap.querySelector('.ag-aux-qs-label');
        if (lbl) setTextIfChanged(lbl, copy.swapOrder);
      }
    }

    function dispatchAction(action, extraOpts = {}) {
      if (disposed) return state;
      const prevAutoCollapsed = Boolean(state.splitAutoCollapsed);
      if (action === 'swap-order' && state.layoutMode === 'split' && !state.splitAutoCollapsed && state.availableWidth >= minSplitWidth && state.mode !== 'both') {
        state.mode = 'both';
      }
      if (action === 'resize' && state.layoutMode === 'split' && !state.splitAutoCollapsed && state.mode !== 'both') {
        const nextW = Number.isFinite(Number(extraOpts.availableWidth)) ? Number(extraOpts.availableWidth) : state.availableWidth;
        if (nextW < minSplitWidth) state.mode = 'both';
      }
      const transition = computeAuxQuickSwitchTransition(state, action, {
        availableWidth: extraOpts.availableWidth ?? state.availableWidth,
        minSplitWidth,
        hysteresisPx
      });
      state = {
        ...state,
        mode: transition.mode,
        lastSingleMode: transition.lastSingleMode,
        paneOrder: transition.paneOrder,
        splitAutoCollapsed: transition.splitAutoCollapsed,
        availableWidth: transition.availableWidth
      };
      applyStateToDom();
      if (transition.changed) {
        if (transition.shouldPausePluginWork && typeof deps.onPausePluginRendering === 'function') {
          deps.onPausePluginRendering(state);
        }
        if (transition.shouldResumePluginWork && typeof deps.onResumePluginRendering === 'function') {
          deps.onResumePluginRendering(state);
        }
        if (typeof deps.onApplyAuxViewTab === 'function') {
          deps.onApplyAuxViewTab(state.mode, {
            paneOrder: state.paneOrder,
            cssOrder: transition.cssOrder,
            pluginShellHidden: transition.pluginShellHidden,
            preserveBrowserInstance: true,
            splitAutoCollapsed: state.splitAutoCollapsed
          });
        }
        if (action === 'resize' && typeof deps.onLayoutModeChange === 'function') {
          if (!prevAutoCollapsed && state.splitAutoCollapsed) {
            deps.onLayoutModeChange('tab', { autoCollapsed: true, reason: 'narrow-width' });
          } else if (prevAutoCollapsed && !state.splitAutoCollapsed && state.mode === 'both') {
            deps.onLayoutModeChange('split', { autoRestored: true, reason: 'width-restored' });
          }
        }
        if (action === 'swap-order' && typeof deps.onSwapPaneOrder === 'function') {
          deps.onSwapPaneOrder(state.paneOrder, transition.cssOrder);
        }
      }
      return { ...state, ...transition };
    }

    function setLayoutModeAction(nextLayout) {
      if (disposed) return;
      const clean = nextLayout === 'split' ? 'split' : 'tab';
      if (clean === 'split') {
        if (state.availableWidth < minSplitWidth) return;
        if (state.layoutMode === 'split' && !state.splitAutoCollapsed && state.mode === 'both') return;
        state.layoutMode = 'split';
        state.mode = 'both';
        state.splitAutoCollapsed = false;
      } else {
        if (state.layoutMode === 'tab' && !state.splitAutoCollapsed && state.mode !== 'both') return;
        state.layoutMode = 'tab';
        state.splitAutoCollapsed = false;
        if (state.mode === 'both') state.mode = state.lastSingleMode || 'plugin';
      }
      applyStateToDom();
      if (typeof deps.onLayoutModeChange === 'function') {
        deps.onLayoutModeChange(clean);
      }
    }

    function onKeyDown(ev) {
      if (disposed || !barEl) return;
      const target = ev.target;
      if (target !== btnLayoutTab && target !== btnLayoutSplit) return;
      const canSplitNow = state.availableWidth >= minSplitWidth;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault?.();
        if (!canSplitNow) {
          btnLayoutTab?.focus?.();
          return;
        }
        const nextBtn = target === btnLayoutTab ? btnLayoutSplit : btnLayoutTab;
        nextBtn?.focus?.();
        setLayoutModeAction(nextBtn === btnLayoutSplit ? 'split' : 'tab');
      } else if (ev.key === 'Home') {
        ev.preventDefault?.();
        btnLayoutTab?.focus?.();
        setLayoutModeAction('tab');
      } else if (ev.key === 'End') {
        ev.preventDefault?.();
        if (!canSplitNow) {
          btnLayoutTab?.focus?.();
          return;
        }
        btnLayoutSplit?.focus?.();
        setLayoutModeAction('split');
      }
    }

    function buildButton(id, kind, role, labelText) {
      const btn = doc.createElement('button');
      btn.id = id;
      btn.type = 'button';
      btn.className = 'ag-aux-qs-btn';
      if (role) btn.setAttribute('role', role);
      btn.appendChild(createSvgIcon(doc, kind));
      const span = doc.createElement('span');
      span.className = 'ag-aux-qs-label';
      span.textContent = labelText;
      btn.appendChild(span);
      return btn;
    }

    function mount(container, styleRoot = null) {
      if (disposed || !doc || !container) return null;
      if (hostContainer === container && isDomNodeAliveIn(barEl, container)) {
        applyStateToDom();
        return barEl;
      }
      unmount();
      ensureStyle(styleRoot || (container.getRootNode ? container.getRootNode() : null));

      const copy = getAuxQuickSwitchCopy(state.lang);
      barEl = doc.createElement('div');
      barEl.id = AUX_QS_ROOT_ID;
      barEl.className = 'ag-aux-qs-bar';
      barEl.setAttribute('data-ag-aux-quick-switch', 'true');
      barEl.setAttribute('data-om-layout-switch', 'true');

      layoutGroupEl = doc.createElement('div');
      layoutGroupEl.id = 'ag-aux-qs-layout-group';
      layoutGroupEl.className = 'ag-aux-qs-seg';
      layoutGroupEl.setAttribute('role', 'tablist');

      btnLayoutTab = buildButton('ag-aux-qs-mode-tab', 'context', 'tab', copy.layoutTab);
      btnLayoutTab.setAttribute('data-layout-mode', 'tab');
      btnLayoutSplit = buildButton('ag-aux-qs-mode-split', 'split', 'tab', copy.layoutSplit);
      btnLayoutSplit.setAttribute('data-layout-mode', 'split');

      btnLayoutTab.addEventListener('click', () => setLayoutModeAction('tab'));
      btnLayoutSplit.addEventListener('click', () => setLayoutModeAction('split'));
      layoutGroupEl.appendChild(btnLayoutTab);
      layoutGroupEl.appendChild(btnLayoutSplit);

      dividerEl = doc.createElement('span');
      dividerEl.className = 'ag-aux-qs-divider';
      dividerEl.setAttribute('aria-hidden', 'true');

      btnSwap = buildButton('ag-aux-qs-swap', 'swap', null, copy.swapOrder);
      btnSwap.addEventListener('click', () => dispatchAction('swap-order'));
      barEl.addEventListener('keydown', onKeyDown);

      barEl.appendChild(layoutGroupEl);
      barEl.appendChild(dividerEl);
      barEl.appendChild(btnSwap);

      hostContainer = container;
      container.appendChild(barEl);
      bindQsVisibility();
      applyStateToDom(true);
      return barEl;
    }

    function sync(patch = {}) {
      if (disposed) return state;
      if (patch.mode === 'browser' || patch.mode === 'plugin' || patch.mode === 'both') {
        state.mode = patch.mode;
        if (patch.mode !== 'both') state.lastSingleMode = patch.mode;
        else state.splitAutoCollapsed = false;
      }
      if (patch.paneOrder === 'plugin-first' || patch.paneOrder === 'browser-first') {
        state.paneOrder = patch.paneOrder;
      }
      if (patch.layoutMode === 'tab' || patch.layoutMode === 'split') {
        state.layoutMode = patch.layoutMode;
        if (patch.layoutMode === 'tab') state.splitAutoCollapsed = false;
      }
      if (typeof patch.showLayoutModeSwitch === 'boolean') {
        state.showLayoutModeSwitch = patch.showLayoutModeSwitch;
      }
      if (typeof patch.compactForNativeTab === 'boolean') {
        state.compactForNativeTab = patch.compactForNativeTab;
      }
      if (patch.lang) state.lang = resolveLang(patch.lang);
      if (patch.nativeViewKind !== undefined) state.nativeViewKind = String(patch.nativeViewKind || '');
      if (typeof patch.visible === 'boolean') state.visible = patch.visible;
      if (typeof patch.canSwap === 'boolean') state.canSwap = patch.canSwap;
      if (Number.isFinite(Number(patch.availableWidth))) {
        const nextW = Number(patch.availableWidth);
        state.availableWidth = nextW;
        if (
          ((state.mode === 'both' || (state.layoutMode === 'split' && !state.splitAutoCollapsed)) && nextW < minSplitWidth)
          || state.splitAutoCollapsed
        ) {
          return dispatchAction('resize', { availableWidth: nextW });
        }
      }
      applyStateToDom();
      return { ...state };
    }

    function unmount() {
      cancelQsHiddenRaf();
      unbindQsVisibility();
      qsPendingHiddenSync = false;
      if (barEl) {
        try { barEl.removeEventListener('keydown', onKeyDown); } catch { }
        try { barEl.remove?.(); } catch { }
      }
      barEl = null;
      layoutGroupEl = null;
      btnLayoutTab = null;
      btnLayoutSplit = null;
      btnSwap = null;
      dividerEl = null;
      hostContainer = null;
      lastAppliedDomSig = '';
    }

    function destroy() {
      disposed = true;
      unmount();
    }

    return {
      mount,
      sync,
      dispatchAction,
      getState: () => ({
        ...state,
        canSplit: state.availableWidth >= minSplitWidth,
        canRestoreSplit: state.availableWidth >= (minSplitWidth + hysteresisPx),
        splitHysteresisPx: hysteresisPx,
        pendingHiddenSync: qsPendingHiddenSync,
        skippedDomApplyCount,
        disposed
      }),
      unmount,
      destroy
    };
  }

  const exported = {
    AUX_QS_STYLE_ID,
    AUX_QS_ROOT_ID,
    AUX_QS_CSS,
    AUX_QS_I18N,
    AUX_NATIVE_TAB_STYLE_ID,
    AUX_NATIVE_TAB_ID,
    AUX_NATIVE_TAB_WRAP_ID,
    AUX_NATIVE_NEW_TAB_CARD_ID,
    AUX_NATIVE_PLUS_MENU_ITEM_ID,
    AUX_OWNER_ATTR,
    AUX_NATIVE_TAB_CSS,
    MIN_SIDE_BY_SIDE_WIDTH_PX,
    SPLIT_HYSTERESIS_PX,
    MIN_MAIN_CHAT_SAFE_WIDTH_PX,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    isAuxDocHidden,
    resolvePaneSheetScope,
    getAuxQuickSwitchCopy,
    detectNativeAuxPanelStructure,
    ensureNativePlusButtonProtected,
    shouldPreserveNativeAuxWidth,
    computeAuxQuickSwitchTransition,
    createNativeAuxTabCoexistenceController,
    createAuxQuickSwitchController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGAuxQuickSwitch = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
