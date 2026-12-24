/**
 * Antigravity 左侧会话列表快捷置顶小图钉模块 (sidebar-quick-pin.js)
 *
 * 职责：
 * 1. 监听左侧会话行 [data-testid="conversation-row-sidebar"]，在右侧动作区 .agy-row-actions
 *    内归档按钮左侧插入小号 45° 倾斜图钉按钮，沿用宿主按钮尺寸与配色，显隐不导致长标题跳动。
 * 2. 未置顶会话使用线框图钉（悬停或键盘焦点进入该行时显现）；已置顶会话常显填充图钉，
 *    并与宿主 data-pinned 属性及原菜单状态双向实时同步。
 * 3. 点击或键盘 Enter / Space 仅切换该会话的置顶状态，优先复用宿主 React Fiber 原生
 *    conversation-pin-menu-item 置顶回调（带菜单兜底），不切换当前对话或清空输入框草稿。
 */
(function (rootScope) {
  'use strict';

  const QUICK_PIN_STYLE_ID = 'ag-sidebar-quick-pin-styles';
  const QUICK_PIN_ATTR = 'data-ag-quick-pin';
  const QUICK_PIN_ROW_ATTR = 'data-ag-has-quick-pin';
  const QUICK_PIN_WRAP_ATTR = 'data-ag-quick-pin-actions-wrap';
  const QUICK_PIN_SIG_ATTR = 'data-ag-quick-pin-sig';
  const QUICK_PIN_SIG_DATA_KEY = 'agQuickPinSig';
  const ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const ARCHIVE_BTN_SELECTOR = 'button[data-testid="conversation-archive-button"]';
  const KEBAB_BTN_SELECTOR = 'button[data-testid="conversation-kebab"]';
  const PIN_MENU_ITEM_TESTID = 'conversation-pin-menu-item';

  function readNodeData(el, dataKey, attrName) {
    if (!el) return '';
    try {
      if (el.dataset && typeof el.dataset === 'object' && Object.prototype.hasOwnProperty.call(el.dataset, dataKey)) {
        return String(el.dataset[dataKey] || '');
      }
    } catch { }
    return String(el.getAttribute?.(attrName) || '');
  }

  function writeNodeData(el, dataKey, attrName, value) {
    if (!el) return;
    const strVal = String(value ?? '');
    try {
      if (el.dataset && typeof el.dataset === 'object') {
        el.dataset[dataKey] = strVal;
        if (typeof el.getAttribute === 'function' && el.getAttribute(attrName) !== strVal) {
          el.setAttribute?.(attrName, strVal);
        }
        return;
      }
    } catch { }
    try { el.setAttribute?.(attrName, strVal); } catch { }
  }

  function clearNodeData(el, dataKey, attrName) {
    if (!el) return;
    try {
      if (el.dataset && typeof el.dataset === 'object') {
        delete el.dataset[dataKey];
      }
    } catch { }
    try { el.removeAttribute?.(attrName); } catch { }
  }

  const QUICK_PIN_COPY = Object.freeze({
    'zh-CN': Object.freeze({ pin: '置顶会话', unpin: '取消置顶' }),
    'zh-TW': Object.freeze({ pin: '置頂會話', unpin: '取消置頂' }),
    en: Object.freeze({ pin: 'Pin conversation', unpin: 'Unpin conversation' })
  });

  // 45° 右上向左下倾斜线框图钉（未置顶态）
  const PIN_OUTLINE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></svg>';

  // 45° 右上向左下倾斜填充图钉（已置顶态）
  const PIN_FILLED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" fill="currentColor"/></g></svg>';

  function resolveQuickPinCopy(lang, tFn) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    const norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? g.__AG_NORMALIZE_PANEL_LANG__(lang)
      : (String(lang || 'zh-CN').toLowerCase().startsWith('zh-tw') || String(lang || '').toLowerCase().startsWith('zh-hk')
        ? 'zh-TW'
        : (String(lang || 'zh-CN').toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'));
    const fallback = QUICK_PIN_COPY[norm] || QUICK_PIN_COPY.en;
    const lookup = (key, altKey, fb) => {
      if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
        const hit1 = g.__AG_T_FOR_LANG__(norm, key);
        if (hit1 && hit1 !== key) return String(hit1);
        const hit2 = g.__AG_T_FOR_LANG__(norm, altKey);
        if (hit2 && hit2 !== altKey) return String(hit2);
      }
      if (typeof tFn === 'function') {
        const hit1 = tFn(key);
        if (hit1 && hit1 !== key) return String(hit1);
        const hit2 = tFn(altKey);
        if (hit2 && hit2 !== altKey) return String(hit2);
      }
      return fb;
    };
    return {
      pin: lookup('sidebarQuickPin.pin', 'quickPin.pin', fallback.pin),
      unpin: lookup('sidebarQuickPin.unpin', 'quickPin.unpin', fallback.unpin)
    };
  }

  function buildQuickPinStyleSheet() {
    return `
      /* 键盘焦点进入任意会话行时，稳定展开行内动作区以便聚焦图钉 */
      ${ROW_SELECTOR} .agy-row-actions {
        transition: opacity 130ms ease;
      }
      ${ROW_SELECTOR}:focus-within .agy-row-actions,
      ${ROW_SELECTOR}:hover .agy-row-actions {
        opacity: 1 !important;
      }
      /* 未悬停/未聚焦时完整保留原生 .agy-row-status（相对时间）与 .agy-row-shortcut-badge（Ctrl+1~5）的自然宽度预留和左向渐隐遮罩，绝不挤压遮挡 */
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"] > [${QUICK_PIN_WRAP_ATTR}="true"] {
        transition: min-inline-size 130ms ease;
        flex-shrink: 0;
        justify-content: flex-end;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:not(:hover):not(:focus-within) > [${QUICK_PIN_WRAP_ATTR}="true"] {
        min-inline-size: max-content;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:not(:hover):not(:focus-within) .agy-row-status,
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:not(:hover):not(:focus-within) .agy-row-shortcut-badge,
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:not(:hover):not(:focus-within) [data-testid="sidebar-row-shortcut-badge"] {
        flex-shrink: 0;
        white-space: nowrap;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:is(:hover, :focus-within) > [${QUICK_PIN_WRAP_ATTR}="true"] {
        min-inline-size: 80px;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"]:is(:hover, :focus-within) .agy-row-actions {
        padding-inline-start: 4px !important;
        background: transparent !important;
        mask-image: none !important;
        -webkit-mask-image: none !important;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"] > div.min-w-0 {
        overflow: hidden;
      }
      ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"] span.truncate {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      @media (prefers-reduced-motion: reduce) {
        ${ROW_SELECTOR} .agy-row-actions,
        ${ROW_SELECTOR}[${QUICK_PIN_ROW_ATTR}="true"] > [${QUICK_PIN_WRAP_ATTR}="true"],
        button[${QUICK_PIN_ATTR}="true"],
        button[${QUICK_PIN_ATTR}="true"] svg {
          transition: none !important;
        }
        button[${QUICK_PIN_ATTR}="true"],
        button[${QUICK_PIN_ATTR}="true"]:hover,
        button[${QUICK_PIN_ATTR}="true"]:active,
        button[${QUICK_PIN_ATTR}="true"] svg,
        button[${QUICK_PIN_ATTR}="true"][data-pinned-state="true"] svg {
          transform: none !important;
        }
      }
      button[${QUICK_PIN_ATTR}="true"] {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #83868a !important;
        cursor: pointer;
        flex-shrink: 0;
        transition:
          transform 140ms cubic-bezier(0.22, 1, 0.36, 1),
          opacity 140ms ease,
          color 140ms ease,
          background-color 140ms ease,
          box-shadow 140ms ease;
      }
      button[${QUICK_PIN_ATTR}="true"] svg {
        transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      button[${QUICK_PIN_ATTR}="true"]:hover,
      button[${QUICK_PIN_ATTR}="true"]:focus-visible {
        color: var(--foreground, #52525b) !important;
        background-color: rgba(128, 128, 128, 0.14);
      }
      button[${QUICK_PIN_ATTR}="true"]:active {
        transform: scale(0.88);
      }
      ${ROW_SELECTOR}:hover button[${QUICK_PIN_ATTR}="true"][data-pinned-state="true"] svg,
      ${ROW_SELECTOR}:focus-within button[${QUICK_PIN_ATTR}="true"][data-pinned-state="true"] svg {
        transform: scale(1.04);
      }
      button[${QUICK_PIN_ATTR}="true"]:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
        box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.22);
      }
      /* 已置顶会话样式：非悬停且无键盘焦点时不常显图钉，悬停或聚焦时展示填充图钉以便取消置顶 */
      ${ROW_SELECTOR}[data-pinned="true"]:not(:hover):not(:focus-within) .agy-row-actions {
        opacity: 0 !important;
        pointer-events: none !important;
      }
      ${ROW_SELECTOR}[data-pinned="true"]:hover .agy-row-actions,
      ${ROW_SELECTOR}[data-pinned="true"]:focus-within .agy-row-actions {
        opacity: 1 !important;
        pointer-events: auto !important;
      }
      /* 思考/极光沉浸毛玻璃期间透明化行动作区底色，避免出现实心黑灰贴片 */
      html.ag-dynbg-active.ag-dynbg-thinking ${ROW_SELECTOR} .agy-row-actions,
      html.ag-dynbg-active.ag-dynbg-thinking ${ROW_SELECTOR}[data-pinned="true"] .agy-row-actions,
      html.ag-dynbg-active.ag-dynbg-full-immersive ${ROW_SELECTOR} .agy-row-actions,
      html.ag-dynbg-active.ag-dynbg-full-immersive ${ROW_SELECTOR}[data-pinned="true"] .agy-row-actions {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        padding-left: 0 !important;
      }
      ${ROW_SELECTOR}[data-pinned="true"]:hover button[${QUICK_PIN_ATTR}="true"],
      ${ROW_SELECTOR}[data-pinned="true"]:focus-within button[${QUICK_PIN_ATTR}="true"] {
        opacity: 1;
      }
    `;
  }

  function ensureQuickPinStyles(doc) {
    if (!doc || !doc.head) return;
    if (doc.getElementById(QUICK_PIN_STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = QUICK_PIN_STYLE_ID;
    style.textContent = buildQuickPinStyleSheet();
    doc.head.appendChild(style);
  }

  function removeQuickPinStyles(doc) {
    try {
      doc?.getElementById?.(QUICK_PIN_STYLE_ID)?.remove?.();
    } catch { }
  }

  /**
   * 沿 React Fiber 树查找宿主原生的「置顶此会话 / 取消置顶」菜单项（精确排除置顶整个项目）。
   */
  function findPinMenuItemFromFiber(row) {
    if (!row || typeof row !== 'object') return null;
    try {
      const keys = Object.keys(row);
      const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (!fiberKey) return null;
      let cur = row[fiberKey];
      for (let depth = 0; depth < 14 && cur; depth += 1, cur = cur.return) {
        const props = cur.memoizedProps || cur.pendingProps;
        if (!props) continue;
        let items = null;
        if (typeof props.items === 'function') {
          try { items = props.items(); } catch { items = null; }
        } else if (Array.isArray(props.items)) {
          items = props.items;
        }
        if (!Array.isArray(items) || items.length === 0) continue;
        const pinItem = items.find((it) => {
          if (!it || typeof it !== 'object' || typeof it.onClick !== 'function') return false;
          if (it.testId === PIN_MENU_ITEM_TESTID) return true;
          if (it.id === 'pin' && it.testId !== 'conversation-pin-workspace-menu-item') return true;
          return false;
        });
        if (pinItem) return pinItem;
      }
    } catch { }
    return null;
  }

  /**
   * 触发宿主原生置顶动作：
   * 1. 优先直接调用 React Fiber 菜单项的原生 onClick（不弹菜单、不切会话，保持原生排序与持久化同步）。
   * 2. 兜底路径：静默打开该行 kebab 菜单 -> 点击 conversation-pin-menu-item -> 确保关闭菜单。
   */
  function invokeNativePinAction(row, doc) {
    if (!row) return { ok: false, method: 'none' };
    // 优先 0：Antigravity 2.40.1+ 侧边栏行内置原生置顶按钮（排除插件自有按钮）
    const nativePinBtn = typeof row.querySelector === 'function'
      ? row.querySelector(`button[data-testid="conversation-pin-button"]:not([${QUICK_PIN_ATTR}="true"])`)
      : null;
    if (nativePinBtn && typeof nativePinBtn.click === 'function') {
      nativePinBtn.click();
      return { ok: true, method: 'native-button' };
    }
    const pinItem = findPinMenuItemFromFiber(row);
    if (pinItem && typeof pinItem.onClick === 'function') {
      pinItem.onClick();
      return { ok: true, method: 'fiber' };
    }

    // 兜底：通过宿主三点菜单触发原生置顶项
    const kebab = typeof row.querySelector === 'function' ? row.querySelector(KEBAB_BTN_SELECTOR) : null;
    if (!kebab || !doc) return { ok: false, method: 'unavailable' };

    try {
      kebab.click();
      const tryClickMenuItem = (attempt) => {
        const menuItem = doc.querySelector?.(`[data-testid="${PIN_MENU_ITEM_TESTID}"]`);
        if (menuItem && typeof menuItem.click === 'function') {
          menuItem.click();
          return true;
        }
        if (attempt < 6) {
          setTimeout(() => tryClickMenuItem(attempt + 1), 30);
        }
        return false;
      };
      if (!tryClickMenuItem(0)) {
        setTimeout(() => tryClickMenuItem(1), 20);
      }
      return { ok: true, method: 'kebab-fallback' };
    } catch {
      return { ok: false, method: 'error' };
    }
  }

  function isRowPinned(row) {
    return String(row?.getAttribute?.('data-pinned') || '').toLowerCase() === 'true';
  }

  function resolveRowActionsContainer(row) {
    if (!row || typeof row.querySelector !== 'function') return null;
    const explicit = row.querySelector('.agy-row-actions');
    if (explicit) return explicit;
    const arch = row.querySelector(ARCHIVE_BTN_SELECTOR);
    if (arch?.parentElement) return arch.parentElement;
    const kebab = row.querySelector(KEBAB_BTN_SELECTOR);
    if (kebab?.parentElement) return kebab.parentElement;
    return null;
  }

  function resolvePinButtonClassName(actionsEl) {
    const refBtn = actionsEl?.querySelector?.(ARCHIVE_BTN_SELECTOR) || actionsEl?.querySelector?.(KEBAB_BTN_SELECTOR);
    if (refBtn && typeof refBtn.className === 'string' && refBtn.className.trim()) {
      return `${refBtn.className.trim()} ag-quick-pin-btn`;
    }
    return 'agy-button agy-button-icon inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary h-6 w-6 shrink-0 rounded-md ag-quick-pin-btn';
  }

  const SHORTCUT_BADGE_SELECTOR = '[data-testid="sidebar-row-shortcut-badge"], .agy-row-shortcut-badge, .agy-shortcut-keycap';

  /**
   * 检测左侧会话栏是否存在因系统截图快捷键/切窗失焦吞掉 Control keyup 而卡死残留的快捷键徽标。
   */
  function hasVisibleStuckShortcutBadge(doc, win) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return false;
    try {
      const badges = Array.from(doc.querySelectorAll(SHORTCUT_BADGE_SELECTOR) || []);
      for (const el of badges) {
        if (!el || el.hidden || el.isConnected === false) continue;
        if (el.getAttribute?.('aria-hidden') === 'true') continue;
        if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') continue;
        if (typeof win?.getComputedStyle === 'function') {
          try {
            const cs = win.getComputedStyle(el);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) continue;
          } catch { }
        }
        return true;
      }
    } catch { }
    return false;
  }

  /**
   * 修饰键失焦残留自愈：当检测到宿主因吞掉 Control keyup 而残留显示 sidebar-row-shortcut-badge 时，
   * 派发一次安全的 ControlLeft keyup 事件让左栏立即恢复显示相对时间。
   */
  function healStuckSidebarShortcutBadges(doc, win) {
    if (!hasVisibleStuckShortcutBadge(doc, win)) return false;
    const target = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!target || typeof target.dispatchEvent !== 'function') return false;
    try {
      const KeyEventCtor = target.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
      const ev = typeof KeyEventCtor === 'function'
        ? new KeyEventCtor('keyup', { key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true })
        : { type: 'keyup', key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true };
      target.dispatchEvent(ev);
      if (doc && doc !== target && typeof doc.dispatchEvent === 'function') {
        try { doc.dispatchEvent(ev); } catch { }
      }
      return true;
    } catch {
      return false;
    }
  }

  function createSidebarQuickPinController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getT = typeof options.getT === 'function' ? options.getT : (() => options.t || null);
    const invokePinImpl = typeof options.invokeNativePinAction === 'function'
      ? options.invokeNativePinAction
      : invokeNativePinAction;

    let currentLang = options.lang || 'zh-CN';
    let started = false;
    let disposed = false;
    let observer = null;
    let cachedConvView = null;
    let scanTimer = null;
    let toggleSyncTimer = null;
    let syncRafId = null;
    let needsFullSync = false;
    let pendingHiddenSync = false;
    let lastToggleAt = 0;
    let lastToggleKey = '';
    let lastShortcutHealAt = 0;
    const SHORTCUT_HEAL_COOLDOWN_MS = 220;
    const debounceMs = Number.isFinite(Number(options.debounceMs)) ? Math.max(0, Number(options.debounceMs)) : 120;
    const setTimer = typeof win?.setTimeout === 'function' ? win.setTimeout.bind(win) : setTimeout;
    const clearTimer = typeof win?.clearTimeout === 'function' ? win.clearTimeout.bind(win) : clearTimeout;
    const mutationListeners = new Set();
    const pendingRows = new Set();
    const rowCache = new WeakMap();
    const perfStats = {
      fastSkipCount: 0,
      ensureWorkCount: 0,
      batchFlushCount: 0,
      fullSyncCount: 0,
      hiddenSuspendCount: 0
    };

    function isPageHidden() {
      try {
        return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
      } catch {
        return false;
      }
    }

    function cancelScheduledSync() {
      if (syncRafId !== null) {
        try { (win?.cancelAnimationFrame || cancelAnimationFrame)(syncRafId); } catch { }
        syncRafId = null;
      }
      if (scanTimer !== null) {
        try { clearTimer(scanTimer); } catch { }
        scanTimer = null;
      }
      if (toggleSyncTimer !== null) {
        try { clearTimer(toggleSyncTimer); } catch { }
        toggleSyncTimer = null;
      }
    }

    function isActionsMountedInRow(actionsEl, row) {
      if (!actionsEl || !row || actionsEl.isConnected === false) return false;
      let cur = actionsEl.parentElement;
      let hops = 0;
      while (cur && hops < 12) {
        if (cur === row) return true;
        cur = cur.parentElement;
        hops += 1;
      }
      return false;
    }

    function notifyMutationListeners(rows, meta = null) {
      if (mutationListeners.size === 0) return;
      for (const fn of Array.from(mutationListeners)) {
        try { fn(rows, meta); } catch { }
      }
    }

    function addMutationListener(fn) {
      if (typeof fn === 'function') mutationListeners.add(fn);
      return () => mutationListeners.delete(fn);
    }

    function removeMutationListener(fn) {
      mutationListeners.delete(fn);
    }

    function syncPinButtonState(btn, row) {
      if (!btn || !row) return;
      const pinned = isRowPinned(row);
      const copy = resolveQuickPinCopy(currentLang, getT());
      const label = pinned ? copy.unpin : copy.pin;
      const nextState = pinned ? 'true' : 'false';
      const prevState = btn.getAttribute('data-pinned-state');
      if (prevState !== nextState || !btn.innerHTML) {
        btn.setAttribute('data-pinned-state', nextState);
        btn.setAttribute('aria-pressed', nextState);
        btn.innerHTML = pinned ? PIN_FILLED_SVG : PIN_OUTLINE_SVG;
      }
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
      }
      if (btn.getAttribute('title') !== label) {
        btn.setAttribute('title', label);
      }
      const cascadeId = row.getAttribute('data-cascade-id') || '';
      if (cascadeId && btn.getAttribute('data-cascade-id') !== cascadeId) {
        btn.setAttribute('data-cascade-id', cascadeId);
      }
    }

    function handleTogglePin(ev, fallbackRow, btn) {
      if (ev) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
      }
      const row = (typeof btn?.closest === 'function' ? btn.closest(ROW_SELECTOR) : null) || fallbackRow;
      if (!row) return;
      const now = Date.now();
      const toggleKey = `${row.getAttribute?.('data-cascade-id') || ''}:${isRowPinned(row) ? '1' : '0'}`;
      if (debounceMs > 0 && toggleKey === lastToggleKey && (now - lastToggleAt) < debounceMs) return;
      lastToggleAt = now;
      lastToggleKey = toggleKey;

      const prevActive = doc?.activeElement || null;
      const wasInComposer = Boolean(
        prevActive &&
        (prevActive.getAttribute?.('data-lexical-editor') === 'true' ||
          prevActive.getAttribute?.('contenteditable') === 'true' ||
          prevActive.tagName === 'TEXTAREA')
      );

      const res = invokePinImpl(row, doc);
      if (res && res.ok) {
        if (toggleSyncTimer !== null) {
          try { clearTimer(toggleSyncTimer); } catch { }
          toggleSyncTimer = null;
        }
        // 同步刷新一次按钮状态，同时依赖宿主更新 data-pinned 后的 MutationObserver 二次校准
        toggleSyncTimer = setTimer(() => {
          toggleSyncTimer = null;
          if (!disposed) {
            if (isPageHidden()) {
              pendingHiddenSync = true;
            } else {
              syncAllRows();
            }
            if (wasInComposer && prevActive && prevActive.isConnected && doc?.activeElement !== prevActive) {
              try { prevActive.focus?.({ preventScroll: true }); } catch { }
            }
          }
        }, 60);
      }
    }

    function ensurePinButtonForRow(row) {
      if (!row || !doc) return null;
      const pinned = isRowPinned(row);
      const cascadeId = row.getAttribute?.('data-cascade-id') || '';
      const quickSig = `${pinned ? '1' : '0'}|${cascadeId}|${currentLang}`;
      const cached = rowCache.get(row);
      if (cached && readNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR) === quickSig) {
        const currentChildCount = typeof cached.actionsEl?.children?.length === 'number'
          ? cached.actionsEl.children.length
          : -1;
        const btnValid = cached.btn
          && cached.btn.isConnected !== false
          && cached.btn.parentElement === cached.actionsEl
          && isActionsMountedInRow(cached.actionsEl, row)
          && (cached.actionsChildCount === -1 || currentChildCount === cached.actionsChildCount);
        if (btnValid) {
          perfStats.fastSkipCount += 1;
          return cached.btn;
        }
      }

      perfStats.ensureWorkCount += 1;
      const actionsEl = resolveRowActionsContainer(row);
      if (!actionsEl) return null;

      // Antigravity 2.40.1+ 宿主若已渲染原生置顶按钮，避免重复插入双图钉
      const nativePinBtn = actionsEl.querySelector?.(`button[data-testid="conversation-pin-button"]:not([${QUICK_PIN_ATTR}="true"])`) || null;
      if (nativePinBtn) {
        const stalePluginBtn = actionsEl.querySelector?.(`button[${QUICK_PIN_ATTR}="true"]`);
        if (stalePluginBtn) {
          try { stalePluginBtn.remove(); } catch { }
        }
        const actionsChildCount = typeof actionsEl.children?.length === 'number' ? actionsEl.children.length : -1;
        rowCache.set(row, { btn: nativePinBtn, actionsEl, native: true, actionsChildCount });
        writeNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR, quickSig);
        return nativePinBtn;
      }

      let btn = actionsEl.querySelector?.(`button[${QUICK_PIN_ATTR}="true"]`) || null;
      const archiveBtn = actionsEl.querySelector?.(ARCHIVE_BTN_SELECTOR) || null;
      const kebabBtn = actionsEl.querySelector?.(KEBAB_BTN_SELECTOR) || null;

      if (!btn) {
        btn = doc.createElement('button');
        btn.type = 'button';
        btn.tabIndex = 0;
        btn.className = resolvePinButtonClassName(actionsEl);
        btn.setAttribute(QUICK_PIN_ATTR, 'true');
        btn.setAttribute('data-testid', 'ag-conversation-quick-pin-button');
        btn.setAttribute('data-no-drag', '');
        if (typeof markPluginOwnedNode === 'function') markPluginOwnedNode(btn);
        else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(btn);
        else {
          try { btn.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
          try { btn.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
        }

        // 阻止鼠标按下冒泡到会话行或触发链接导航，并避免鼠标点击抢走输入框焦点
        const stopMouse = (e) => {
          e.stopPropagation?.();
          e.preventDefault?.();
        };
        btn.addEventListener('mousedown', stopMouse);
        btn.addEventListener('pointerdown', stopMouse);
        btn.addEventListener('click', (e) => handleTogglePin(e, row, btn));
        btn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            handleTogglePin(e, row, btn);
          }
        });
      }

      // 保证位置：若有归档按钮，始终排在归档左侧；否则排在 kebab 左侧或最前
      const anchor = archiveBtn || kebabBtn || actionsEl.firstElementChild || null;
      if (anchor && anchor !== btn && btn.nextElementSibling !== anchor) {
        actionsEl.insertBefore(btn, anchor);
      } else if (!anchor && btn.parentElement !== actionsEl) {
        actionsEl.appendChild(btn);
      }

      if (row.getAttribute?.(QUICK_PIN_ROW_ATTR) !== 'true') {
        row.setAttribute?.(QUICK_PIN_ROW_ATTR, 'true');
      }
      let wrapCur = actionsEl;
      while (wrapCur && wrapCur.parentElement && wrapCur.parentElement !== row) {
        wrapCur = wrapCur.parentElement;
      }
      if (wrapCur && wrapCur.parentElement === row && wrapCur.getAttribute?.(QUICK_PIN_WRAP_ATTR) !== 'true') {
        wrapCur.setAttribute?.(QUICK_PIN_WRAP_ATTR, 'true');
      }
      syncPinButtonState(btn, row);
      markRowTrailingTimeBadge(row, actionsEl);
      const actionsChildCount = typeof actionsEl.children?.length === 'number' ? actionsEl.children.length : -1;
      rowCache.set(row, { btn, actionsEl, native: false, actionsChildCount });
      writeNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR, quickSig);
      return btn;
    }

    function markRowTrailingTimeBadge(row, actionsEl) {
      if (!row || typeof row.querySelectorAll !== 'function') return;
      try {
        const candidates = row.querySelectorAll('span, time, div');
        const timeRe = /^(?:now|刚刚|刚才|\d+\s*(?:s|m|h|d|w|mo|y|秒|分|分钟|小时|天|周|月|年))$/i;
        for (const el of candidates) {
          if (!el || el === actionsEl) continue;
          if (actionsEl && typeof actionsEl.contains === 'function' && actionsEl.contains(el)) continue;
          if (el.children && el.children.length > 0) continue;
          const txt = String(el.textContent || '').trim();
          if (txt && txt.length <= 10 && timeRe.test(txt)) {
            if (el.getAttribute?.('data-ag-row-time') !== 'true') {
              el.setAttribute?.('data-ag-row-time', 'true');
            }
          } else if (el.getAttribute?.('data-ag-row-time') === 'true') {
            el.removeAttribute?.('data-ag-row-time');
          }
        }
      } catch { }
    }

    function syncAllRows() {
      if (disposed || !doc || typeof doc.querySelectorAll !== 'function') return 0;
      perfStats.fullSyncCount += 1;
      const rows = Array.from(doc.querySelectorAll(ROW_SELECTOR) || []);
      let mounted = 0;
      for (const row of rows) {
        if (ensurePinButtonForRow(row)) mounted += 1;
      }
      notifyMutationListeners(rows, { incremental: false, changedRows: rows });
      return mounted;
    }

    function flushPendingSync() {
      syncRafId = null;
      scanTimer = null;
      if (disposed || !started) return;
      if (isPageHidden()) {
        pendingHiddenSync = true;
        return;
      }
      perfStats.batchFlushCount += 1;
      const doFull = needsFullSync || pendingHiddenSync;
      needsFullSync = false;
      pendingHiddenSync = false;
      const batchRows = Array.from(pendingRows);
      pendingRows.clear();

      if (doFull) {
        syncAllRows();
        return;
      }
      if (batchRows.length === 0) return;

      const processed = [];
      for (const row of batchRows) {
        if (!row || row.isConnected === false) continue;
        ensurePinButtonForRow(row);
        processed.push(row);
      }
      if (processed.length > 0) {
        notifyMutationListeners(null, { incremental: true, changedRows: processed });
      }
    }

    function scheduleSync() {
      if (disposed || !started) return;
      if (isPageHidden()) {
        pendingHiddenSync = true;
        return;
      }
      if (syncRafId !== null || scanTimer !== null) return;
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (typeof rafFn === 'function') {
        syncRafId = rafFn(() => {
          flushPendingSync();
        });
        return;
      }
      scanTimer = setTimer(() => {
        flushPendingSync();
      }, 16);
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isPageHidden()) {
        if (syncRafId !== null || scanTimer !== null || needsFullSync || pendingRows.size > 0) {
          pendingHiddenSync = true;
        }
        cancelScheduledSync();
      } else if (pendingHiddenSync || needsFullSync || pendingRows.size > 0) {
        if (pendingHiddenSync) {
          needsFullSync = true;
        }
        scheduleSync();
      }
    }

    const CHAT_CONTAINER_TESTIDS = new Set([
      'conversation-view',
      'message-list',
      'agent-response',
      'user-message',
      'user-input-step',
      'cascade-message',
      'assistant-message',
      'autoscroll-viewport'
    ]);
    const IGNORED_NON_SIDEBAR_TESTIDS = new Set([
      'conversation-view',
      'pdf-text-layer',
      'pdf-viewport',
      'page-container'
    ]);

    function refreshCachedConvView() {
      if (cachedConvView && cachedConvView.isConnected) return cachedConvView;
      cachedConvView = doc?.querySelector?.('[data-testid="conversation-view"]') || null;
      return cachedConvView;
    }

    /**
     * O(1) 判定目标节点是否位于聊天消息视图、插件自身或 PDF 文本层内，
     * 完全避免在高频 MutationObserver 回调中调用多选择器 closest()。
     */
    function isIgnoredNonSidebarTargetFast(node) {
      if (!node) return false;
      const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
      if (!el || el.nodeType !== 1) return false;
      if (cachedConvView && cachedConvView.isConnected) {
        if (el === cachedConvView || cachedConvView.contains?.(el)) return true;
      }
      let cur = el;
      for (let step = 0; step < 16 && cur && cur.nodeType === 1; step += 1) {
        if (cur === doc?.body || cur === doc?.documentElement) return false;
        if (cur.id === 'ag-context-meter') return true;
        if (cur.getAttribute?.('data-ag-ws-owned') === 'true') return true;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'conversation-list-sidebar' || tid === 'conversation-row-sidebar') return false;
        if (tid && IGNORED_NON_SIDEBAR_TESTIDS.has(tid)) {
          if (tid === 'conversation-view') cachedConvView = cur;
          return true;
        }
        const cl = cur.classList;
        if (cl && (cl.contains?.('textLayer') || cl.contains?.('pdf-viewport') || cl.contains?.('annotationLayer') || cl.contains?.('page-container'))) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }

    function isChatContainerNodeFast(node) {
      if (!node || node.nodeType !== 1) return false;
      const tid = node.getAttribute?.('data-testid');
      if (tid && CHAT_CONTAINER_TESTIDS.has(tid)) {
        if (tid === 'conversation-view' && node.isConnected !== false) cachedConvView = node;
        return true;
      }
      return false;
    }

    function findSidebarRowAncestorFast(node) {
      let cur = node && node.nodeType === 1 ? node : (node?.parentElement || null);
      for (let step = 0; step < 12 && cur && cur.nodeType === 1; step += 1) {
        if (cur.getAttribute?.('data-testid') === 'conversation-row-sidebar') return cur;
        if (cur.getAttribute?.('data-testid') === 'conversation-list-sidebar' || cur === doc?.body) return null;
        cur = cur.parentElement;
      }
      return null;
    }

    function isSelfOwnedMutationNode(node) {
      if (!node || typeof node.getAttribute !== 'function') return false;
      return node.getAttribute(QUICK_PIN_ATTR) === 'true'
        || Boolean(node.getAttribute('data-ag-sidebar-status'))
        || Boolean(node.getAttribute('data-ag-sidebar-filter'));
    }

    function collectMutationRows(m) {
      if (!m || m.type !== 'childList') return false;
      const target = m.target;
      // 聊天消息子树与非侧栏隔离区 O(1) 直接短路，绝不拷贝 NodeList 或扫描子树
      if (isIgnoredNonSidebarTargetFast(target)) return false;

      const added = m.addedNodes;
      const removed = m.removedNodes;
      const addedLen = added ? added.length : 0;
      const removedLen = removed ? removed.length : 0;

      let onlySelfOrChat = true;
      let touched = false;
      for (let i = 0; i < addedLen; i += 1) {
        const n = added[i];
        if (!n) continue;
        if (isSelfOwnedMutationNode(n)) continue;
        if (n.nodeType !== 1) {
          onlySelfOrChat = false;
          continue;
        }
        if (isChatContainerNodeFast(n)) continue;
        onlySelfOrChat = false;
        if (n.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
          pendingRows.add(n);
          touched = true;
        } else if (n.childElementCount > 0 && typeof n.querySelectorAll === 'function') {
          if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) continue;
          const nestedRows = n.querySelectorAll(ROW_SELECTOR);
          if (nestedRows && nestedRows.length > 0) {
            for (let rIdx = 0; rIdx < nestedRows.length; rIdx += 1) pendingRows.add(nestedRows[rIdx]);
            touched = true;
          }
        }
      }
      for (let i = 0; i < removedLen; i += 1) {
        const n = removed[i];
        if (!n) continue;
        if (isSelfOwnedMutationNode(n)) continue;
        if (n.nodeType !== 1) {
          onlySelfOrChat = false;
          continue;
        }
        if (isChatContainerNodeFast(n)) continue;
        onlySelfOrChat = false;
        if (n.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
          needsFullSync = true;
          touched = true;
        } else if (n.childElementCount > 0 && typeof n.querySelector === 'function') {
          if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) continue;
          if (n.querySelector(ROW_SELECTOR)) {
            needsFullSync = true;
            touched = true;
          }
        }
      }
      if (onlySelfOrChat) return false;

      const targetRow = findSidebarRowAncestorFast(target);
      if (targetRow) {
        // 行内部 DOM 子树被宿主改写时，清除签名以便批处理重新校准
        clearNodeData(targetRow, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
        pendingRows.add(targetRow);
        touched = true;
      }
      return touched;
    }

    function tryHealStuckShortcutBadges(force = false) {
      if (disposed || !started) return false;
      const now = Date.now();
      if (!force && (now - lastShortcutHealAt) < SHORTCUT_HEAL_COOLDOWN_MS) return false;
      const healed = healStuckSidebarShortcutBadges(doc, win);
      if (healed) lastShortcutHealAt = now;
      return healed;
    }

    function onWindowBlurForShortcutHeal() {
      tryHealStuckShortcutBadges(true);
    }

    function onPointerActivityForShortcutHeal(ev) {
      if (!ev || ev.ctrlKey || ev.metaKey) return;
      tryHealStuckShortcutBadges(false);
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      ensureQuickPinStyles(doc);
      if (isPageHidden()) {
        pendingHiddenSync = true;
      } else {
        syncAllRows();
      }
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('blur', onWindowBlurForShortcutHeal); } catch { }
      try { win?.addEventListener?.('pointermove', onPointerActivityForShortcutHeal, { passive: true }); } catch { }
      try { win?.addEventListener?.('mousedown', onPointerActivityForShortcutHeal, { passive: true }); } catch { }

      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc.body) {
        observer = new MO((mutations) => {
          if (disposed || !mutations || mutations.length === 0) return;
          refreshCachedConvView();
          if (isPageHidden()) {
            // 页面隐藏时仅当存在非聊天视图变动才标记挂起，防止后台长会话切换引发无效重建
            let hasNonChat = false;
            for (let i = 0; i < mutations.length; i += 1) {
              const m = mutations[i];
              if (m && !isIgnoredNonSidebarTargetFast(m.target)) {
                hasNonChat = true;
                break;
              }
            }
            if (hasNonChat) {
              pendingHiddenSync = true;
              perfStats.hiddenSuspendCount += 1;
            }
            return;
          }
          let needsSchedule = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const m = mutations[i];
            if (m.type === 'attributes' && m.attributeName === 'data-pinned') {
              const row = m.target;
              if (row && row.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
                clearNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
                ensurePinButtonForRow(row);
              }
              continue;
            }
            if (collectMutationRows(m)) {
              needsSchedule = true;
            }
          }
          if (needsSchedule) scheduleSync();
        });
        try {
          observer.observe(doc.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-pinned']
          });
        } catch { }
      }
    }

    function setLang(nextLang) {
      if (!nextLang) return;
      currentLang = String(nextLang);
      if (!disposed && started) {
        if (isPageHidden()) {
          pendingHiddenSync = true;
        } else {
          syncAllRows();
        }
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      needsFullSync = false;
      pendingHiddenSync = false;
      pendingRows.clear();
      mutationListeners.clear();
      cancelScheduledSync();
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlurForShortcutHeal); } catch { }
      try { win?.removeEventListener?.('pointermove', onPointerActivityForShortcutHeal); } catch { }
      try { win?.removeEventListener?.('mousedown', onPointerActivityForShortcutHeal); } catch { }
      try { observer?.disconnect?.(); } catch { }
      observer = null;
      cachedConvView = null;
      if (doc && typeof doc.querySelectorAll === 'function') {
        const btns = Array.from(doc.querySelectorAll(`button[${QUICK_PIN_ATTR}="true"]`) || []);
        for (const b of btns) {
          try { b.remove?.(); } catch { }
        }
        for (const n of Array.from(doc.querySelectorAll(`[${QUICK_PIN_ROW_ATTR}="true"], [${QUICK_PIN_SIG_ATTR}]`) || [])) {
          try { n.removeAttribute?.(QUICK_PIN_ROW_ATTR); } catch { }
          clearNodeData(n, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
        }
        for (const n of Array.from(doc.querySelectorAll(`[${QUICK_PIN_WRAP_ATTR}="true"]`) || [])) {
          try { n.removeAttribute?.(QUICK_PIN_WRAP_ATTR); } catch { }
        }
      }
      removeQuickPinStyles(doc);
    }

    return {
      start,
      syncAllRows,
      setLang,
      addMutationListener,
      removeMutationListener,
      getPerfStats: () => ({
        ...perfStats,
        pendingCount: pendingRows.size,
        pendingHiddenSync,
        rafScheduled: syncRafId !== null,
        timerScheduled: scanTimer !== null
      }),
      dispose
    };
  }

  const exported = {
    QUICK_PIN_STYLE_ID,
    QUICK_PIN_ATTR,
    QUICK_PIN_COPY,
    PIN_OUTLINE_SVG,
    PIN_FILLED_SVG,
    SHORTCUT_BADGE_SELECTOR,
    buildQuickPinStyleSheet,
    resolveQuickPinCopy,
    findPinMenuItemFromFiber,
    invokeNativePinAction,
    hasVisibleStuckShortcutBadge,
    healStuckSidebarShortcutBadges,
    createSidebarQuickPinController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarQuickPin = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
