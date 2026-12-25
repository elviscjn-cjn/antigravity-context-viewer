(function (rootScope) {
  'use strict';

  const QUICK_PIN_STYLE_ID = 'ag-sidebar-quick-pin-styles';
  const QUICK_PIN_ATTR = 'data-ag-quick-pin';
  const QUICK_PIN_ROW_ATTR = 'data-ag-has-quick-pin';
  const QUICK_PIN_WRAP_ATTR = 'data-ag-quick-pin-actions-wrap';
  const QUICK_PIN_SIG_ATTR = 'data-ag-quick-pin-sig';
  const QUICK_PIN_SIG_DATA_KEY = 'agQuickPinSig';
  const ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const RECENT_ROW_SELECTOR = '[data-ag-recent-row="true"]';
  const ANY_ROW_SELECTOR = `${ROW_SELECTOR}, ${RECENT_ROW_SELECTOR}`;
  const ARCHIVE_BTN_SELECTOR = 'button[data-testid="conversation-archive-button"]';
  const KEBAB_BTN_SELECTOR = 'button[data-testid="conversation-kebab"]';
  const PIN_MENU_ITEM_TESTID = 'conversation-pin-menu-item';
  const ROW_TIME_BADGE_RE = /^(?:now|just\s+now|\u521a\u521a|\u525b\u525b|\u521a\u624d|\u525b\u624d|\d+\s*(?:s|sec|secs|m|min|mins|h|hr|hrs|d|day|days|w|wk|wks|mo|mon|mos|y|yr|yrs|\u79d2|\u5206|\u5206\u949f|\u5206\u9418|\u5c0f\u65f6|\u5c0f\u6642|\u5929|\u5468|\u9031|\u6708|\u5e74))$/i;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const n = Number(sx);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const n = Number(sy);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function dismissFloatingHostMenu(doc, anchorEl = null) {
    if (!doc) return false;
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const KeyEventCtor = win?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
    const buildEscapeEvent = () => {
      if (typeof KeyEventCtor === 'function') {
        return new KeyEventCtor('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true
        });
      }
      return {
        type: 'keydown',
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true
      };
    };
    let dispatched = false;
    let reachedDoc = false;
    const probe = () => { reachedDoc = true; };
    const canListenDoc = typeof doc.addEventListener === 'function' && typeof doc.removeEventListener === 'function';
    const openMenu = doc.querySelector?.('[role="menu"], [data-radix-menu-content], [data-slot="dropdown-menu-content"]') || null;
    if (openMenu && typeof openMenu.dispatchEvent === 'function') {
      if (canListenDoc) {
        try { doc.addEventListener('keydown', probe, false); } catch { }
      }
      try {
        openMenu.dispatchEvent(buildEscapeEvent());
        dispatched = true;
      } catch { } finally {
        if (canListenDoc) {
          try { doc.removeEventListener('keydown', probe, false); } catch { }
        }
      }
    }
    if (!reachedDoc && typeof doc.dispatchEvent === 'function') {
      try {
        doc.dispatchEvent(buildEscapeEvent());
        dispatched = true;
      } catch { }
    }
    if (!dispatched && anchorEl && typeof anchorEl.dispatchEvent === 'function') {
      try {
        anchorEl.dispatchEvent(buildEscapeEvent());
        dispatched = true;
      } catch { }
    }
    if (!dispatched && win && typeof win.dispatchEvent === 'function') {
      try {
        win.dispatchEvent(buildEscapeEvent());
        dispatched = true;
      } catch { }
    }
    return dispatched;
  }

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

  const PIN_OUTLINE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></svg>';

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
      ${ROW_SELECTOR}[data-pinned="true"]:focus-within button[${QUICK_PIN_ATTR}="true"],
      ${RECENT_ROW_SELECTOR}:hover button[${QUICK_PIN_ATTR}="true"],
      ${RECENT_ROW_SELECTOR}:focus-within button[${QUICK_PIN_ATTR}="true"] {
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

  function invokeNativePinAction(row, doc, fallbackOptions = null) {
    if (!row) return { ok: false, method: 'none' };
    if (row.getAttribute?.('data-ag-recent-row') === 'true') {
      const cid = String(row.getAttribute?.('data-cascade-id') || '').trim();
      if (cid && doc && typeof doc.querySelectorAll === 'function') {
        const lowerCid = cid.toLowerCase();
        const nativeRows = Array.from(doc.querySelectorAll(ROW_SELECTOR) || []);
        const targetNative = nativeRows.find((r) => String(r.getAttribute?.('data-cascade-id') || '').trim().toLowerCase() === lowerCid);
        if (targetNative) {
          const delegatedOpts = fallbackOptions
            ? {
                ...fallbackOptions,
                onMenuItemClicked: (info) => {
                  const asyncPinned = targetNative.getAttribute?.('data-pinned');
                  if (asyncPinned === 'true' || asyncPinned === 'false') {
                    row.setAttribute?.('data-pinned', asyncPinned);
                  }
                  clearNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
                  if (typeof fallbackOptions.onMenuItemClicked === 'function') {
                    try { fallbackOptions.onMenuItemClicked({ ...info, recentRow: row, delegatedFromRecent: true }); } catch { }
                  }
                }
              }
            : null;
          const delegated = invokeNativePinAction(targetNative, doc, delegatedOpts);
          if (delegated && delegated.ok) {
            const updatedNativePinned = targetNative.getAttribute?.('data-pinned');
            if (updatedNativePinned === 'true' || updatedNativePinned === 'false') {
              row.setAttribute?.('data-pinned', updatedNativePinned);
            }
            return { ...delegated, delegatedFromRecent: true };
          }
        }
      }
      if (cid && typeof fallbackOptions?.onFallbackTogglePinById === 'function') {
        const nextPinned = !isRowPinned(row);
        try {
          const fbRes = fallbackOptions.onFallbackTogglePinById(cid, nextPinned);
          if (fbRes !== false) {
            row.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
            return { ok: true, method: 'fallback-by-id', delegatedFromRecent: true };
          }
        } catch { }
      }
      return { ok: false, method: 'unavailable' };
    }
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

    const kebab = typeof row.querySelector === 'function' ? row.querySelector(KEBAB_BTN_SELECTOR) : null;
    if (!kebab || !doc) return { ok: false, method: 'unavailable' };

    const schedulePoll = typeof fallbackOptions?.setTimer === 'function'
      ? fallbackOptions.setTimer
      : (typeof doc?.defaultView?.setTimeout === 'function' ? doc.defaultView.setTimeout.bind(doc.defaultView) : setTimeout);
    const cancelPoll = typeof fallbackOptions?.clearTimer === 'function'
      ? fallbackOptions.clearTimer
      : (typeof doc?.defaultView?.clearTimeout === 'function' ? doc.defaultView.clearTimeout.bind(doc.defaultView) : clearTimeout);
    const onTimerChange = typeof fallbackOptions?.onTimerChange === 'function' ? fallbackOptions.onTimerChange : null;
    const onMenuItemClicked = typeof fallbackOptions?.onMenuItemClicked === 'function' ? fallbackOptions.onMenuItemClicked : null;

    let clicked = false;
    let canceled = false;
    let menuDismissed = false;
    let pollTimerId = null;

    const clearCurrentPoll = () => {
      if (pollTimerId !== null) {
        try { cancelPoll(pollTimerId); } catch { }
        pollTimerId = null;
      }
      if (onTimerChange) {
        try { onTimerChange(null); } catch { }
      }
    };

    const dismissMenuOnce = () => {
      if (clicked || menuDismissed) return;
      menuDismissed = true;
      dismissFloatingHostMenu(doc, kebab);
    };

    const cancel = () => {
      canceled = true;
      clearCurrentPoll();
      dismissMenuOnce();
    };

    const tryClickMenuItem = (attempt) => {
      if (clicked || canceled) {
        clearCurrentPoll();
        return false;
      }
      const menuItem = doc.querySelector?.(`[data-testid="${PIN_MENU_ITEM_TESTID}"]`);
      if (menuItem && typeof menuItem.click === 'function') {
        clicked = true;
        clearCurrentPoll();
        menuItem.click();
        clearNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
        if (onMenuItemClicked) {
          try { onMenuItemClicked({ row, method: 'kebab-fallback', attempt }); } catch { }
        }
        try {
          const target = doc.defaultView || doc;
          if (target && typeof target.dispatchEvent === 'function') {
            const EvtCtor = doc.defaultView?.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
            const detail = { cascadeId: String(row.getAttribute?.('data-cascade-id') || '').trim(), method: 'kebab-fallback' };
            const evt = EvtCtor
              ? new EvtCtor('ag-sidebar-pin-state-sync', { detail })
              : { type: 'ag-sidebar-pin-state-sync', detail };
            target.dispatchEvent(evt);
          }
        } catch { }
        return true;
      }
      if (attempt < 6) {
        pollTimerId = schedulePoll(() => {
          pollTimerId = null;
          if (onTimerChange) {
            try { onTimerChange(null); } catch { }
          }
          tryClickMenuItem(attempt + 1);
        }, 30);
        if (onTimerChange) {
          try { onTimerChange(pollTimerId); } catch { }
        }
      } else {
        clearCurrentPoll();
        dismissMenuOnce();
      }
      return false;
    };

    try {
      kebab.click();
      tryClickMenuItem(0);
      return { ok: true, method: 'kebab-fallback', cancel };
    } catch {
      cancel();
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
  const SHORTCUT_BADGE_TEXT_RE = /^(?:(?:ctrl|cmd|meta|alt|opt|option|shift|win|super|mod|⌘|⌃|⌥|⇧|⊞)\s*[+-]?\s*)*(?:[0-9]|f(?:1[0-2]|[1-9])|[a-z]|esc|escape|tab|enter|return|space|del|delete|backspace|ins|insert|home|end|pgup|pgdn|up|down|left|right|[↑↓←→↩⌫⇥⎋+\-=/\\[\].,;`'])$/i;
  const SHORTCUT_HEAL_STATE_KEY = '__AG_SHORTCUT_HEAL_STATE__';
  const SHORTCUT_HEAL_SCAN_DEDUP_MS = 32;
  const SHORTCUT_HEAL_GLOBAL_COOLDOWN_MS = 220;

  function resolveSidebarShortcutScopeRoot(doc, scopeRoot = null) {
    if (scopeRoot && scopeRoot.isConnected !== false && typeof scopeRoot.querySelectorAll === 'function') {
      return scopeRoot;
    }
    if (!doc || typeof doc.querySelector !== 'function') return doc;
    try {
      const listEl = doc.querySelector('[data-testid="conversation-list-sidebar"]') || null;
      if (listEl && listEl.isConnected !== false) {
        const outer = typeof listEl.closest === 'function'
          ? listEl.closest('[data-testid="left-sidebar"], aside, [role="navigation"]')
          : null;
        if (outer && outer.isConnected !== false && outer !== doc.body && outer !== doc.documentElement) {
          return outer;
        }
        return listEl;
      }
      const leftEl = doc.querySelector('[data-testid="left-sidebar"]') || null;
      if (leftEl && leftEl.isConnected !== false) return leftEl;
    } catch { }
    return doc;
  }

  function isShortcutBadgeCandidateEl(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    if (el.getAttribute?.('aria-hidden') === 'true') return false;
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') return false;
    if (el.offsetParent === null && el.style?.position !== 'fixed') return false;
    const rawText = String(el.textContent || '').trim();
    if (rawText.length > 24) return false;
    if (rawText.length > 0) return SHORTCUT_BADGE_TEXT_RE.test(rawText);
    return el.getAttribute?.('data-testid') === 'sidebar-row-shortcut-badge';
  }

  function getSharedShortcutHealState(win, doc) {
    const host = (win && typeof win === 'object') ? win : ((doc && typeof doc === 'object') ? doc : null);
    if (!host) return null;
    try {
      let state = host[SHORTCUT_HEAL_STATE_KEY];
      if (!state || typeof state !== 'object') {
        state = { lastEvent: null, lastEventType: '', lastScanAt: 0, lastHealAt: 0 };
        host[SHORTCUT_HEAL_STATE_KEY] = state;
      }
      return state;
    } catch {
      return null;
    }
  }

  function hasVisibleStuckShortcutBadge(doc, win, scopeRoot = null) {
    const queryRoot = resolveSidebarShortcutScopeRoot(doc, scopeRoot);
    if (!queryRoot || typeof queryRoot.querySelectorAll !== 'function') return false;
    try {
      const badges = Array.from(queryRoot.querySelectorAll(SHORTCUT_BADGE_SELECTOR) || []);
      for (const el of badges) {
        if (!isShortcutBadgeCandidateEl(el)) continue;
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

  function isModifierKeyReleaseEvent(ev) {
    if (!ev) return false;
    const key = String(ev.key || '');
    if (key === 'Control' || key === 'Meta' || key === 'Alt') return true;
    const code = String(ev.code || '');
    return /^(?:Control|Meta|Alt)(?:Left|Right)?$/.test(code);
  }

  function healStuckSidebarShortcutBadges(doc, win, opts = null) {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.__AG_SHORTCUT_HEAL_IN_FLIGHT__) return false;
    const target = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const scopeRoot = opts && typeof opts === 'object' ? (opts.scopeRoot || null) : null;
    const srcEvent = opts && typeof opts === 'object' ? (opts.event || null) : null;
    const eventType = opts && typeof opts === 'object' ? String(opts.eventType || srcEvent?.type || '') : '';
    const force = Boolean(opts && typeof opts === 'object' && opts.force === true);
    const now = Date.now();
    const sharedState = getSharedShortcutHealState(target, doc);
    if (sharedState && (srcEvent || eventType)) {
      if (srcEvent && sharedState.lastEvent === srcEvent) return false;
      if (!force && eventType && sharedState.lastEventType === eventType && (now - sharedState.lastScanAt) < SHORTCUT_HEAL_SCAN_DEDUP_MS) {
        return false;
      }
      if (!force && sharedState.lastHealAt > 0 && (now - sharedState.lastHealAt) < SHORTCUT_HEAL_GLOBAL_COOLDOWN_MS) {
        return false;
      }
      if (srcEvent) sharedState.lastEvent = srcEvent;
      if (eventType) sharedState.lastEventType = eventType;
      sharedState.lastScanAt = now;
    }
    if (!hasVisibleStuckShortcutBadge(doc, target, scopeRoot)) return false;
    if (!target || typeof target.dispatchEvent !== 'function') return false;
    if (g) g.__AG_SHORTCUT_HEAL_IN_FLIGHT__ = true;
    try {
      const KeyEventCtor = target.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
      const ev = typeof KeyEventCtor === 'function'
        ? new KeyEventCtor('keyup', { key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true })
        : { type: 'keyup', key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true };
      target.dispatchEvent(ev);
      if (doc && doc !== target && typeof doc.dispatchEvent === 'function') {
        try { doc.dispatchEvent(ev); } catch { }
      }
      if (sharedState) sharedState.lastHealAt = now;
      return true;
    } catch {
      return false;
    } finally {
      if (g) g.__AG_SHORTCUT_HEAL_IN_FLIGHT__ = false;
    }
  }

  function createSidebarQuickPinController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const getT = typeof options.getT === 'function' ? options.getT : (() => options.t || null);
    const invokePinImpl = typeof options.invokeNativePinAction === 'function'
      ? options.invokeNativePinAction
      : invokeNativePinAction;

    let currentLang = options.lang || 'zh-CN';
    let started = false;
    let disposed = false;
    let observer = null;
    const cachedConvViews = new Set();
    let cachedConvViewsScanAt = 0;
    let cachedSidebarEl = null;
    let cachedSidebarScanAt = 0;
    let scanTimer = null;
    let toggleSyncTimer = null;
    let kebabFallbackTimer = null;
    let cancelPendingKebabFallback = null;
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
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        const targetWin = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
        if (isWindowMinimizedOffscreen(targetWin)) return true;
        return false;
      } catch {
        return false;
      }
    }

    function cancelKebabFallbackPoll() {
      if (typeof cancelPendingKebabFallback === 'function') {
        const cancelFn = cancelPendingKebabFallback;
        cancelPendingKebabFallback = null;
        try { cancelFn(); } catch { }
      }
      if (kebabFallbackTimer !== null) {
        try { clearTimer(kebabFallbackTimer); } catch { }
        kebabFallbackTimer = null;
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
      const row = (typeof btn?.closest === 'function' ? btn.closest(ANY_ROW_SELECTOR) : null) || fallbackRow;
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

      const schedulePostToggleSync = (delayMs) => {
        if (toggleSyncTimer !== null) {
          try { clearTimer(toggleSyncTimer); } catch { }
          toggleSyncTimer = null;
        }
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
        }, delayMs);
      };

      cancelKebabFallbackPoll();
      const res = invokePinImpl === invokeNativePinAction
        ? invokeNativePinAction(row, doc, {
            setTimer,
            clearTimer,
            onFallbackTogglePinById: options.onFallbackTogglePinById,
            onTimerChange: (timerId) => {
              kebabFallbackTimer = timerId;
            },
            onMenuItemClicked: () => {
              if (disposed) return;
              cancelPendingKebabFallback = null;
              clearNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
              syncPinButtonState(btn, row);
              if (isPageHidden()) {
                pendingHiddenSync = true;
              } else {
                syncAllRows();
              }
              schedulePostToggleSync(40);
            }
          })
        : invokePinImpl(row, doc, options);
      if (res && typeof res.cancel === 'function') {
        cancelPendingKebabFallback = res.cancel;
      }
      if (res && res.ok) {
        if (res.delegatedFromRecent) {
          clearNodeData(row, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
          syncPinButtonState(btn, row);
        }
        schedulePostToggleSync(60);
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
        for (const el of candidates) {
          if (!el || el === actionsEl) continue;
          if (actionsEl && typeof actionsEl.contains === 'function' && actionsEl.contains(el)) continue;
          if (el.children && el.children.length > 0) continue;
          const txt = String(el.textContent || '').trim();
          if (txt && txt.length <= 16 && ROW_TIME_BADGE_RE.test(txt)) {
            if (el.getAttribute?.('data-ag-row-time') !== 'true') {
              el.setAttribute?.('data-ag-row-time', 'true');
            }
          } else if (el.getAttribute?.('data-ag-row-time') === 'true') {
            el.removeAttribute?.('data-ag-row-time');
          }
        }
      } catch { }
    }

    function syncRecentRowsOnly() {
      if (disposed || !doc || typeof doc.querySelectorAll !== 'function') return 0;
      const recentRows = Array.from(doc.querySelectorAll(RECENT_ROW_SELECTOR) || []);
      let mounted = 0;
      for (const row of recentRows) {
        if (ensurePinButtonForRow(row)) mounted += 1;
      }
      return mounted;
    }

    function syncAllRows() {
      if (disposed || !doc || typeof doc.querySelectorAll !== 'function') return 0;
      perfStats.fullSyncCount += 1;
      const rows = Array.from(doc.querySelectorAll(ROW_SELECTOR) || []);
      let mounted = 0;
      for (const row of rows) {
        if (ensurePinButtonForRow(row)) mounted += 1;
      }
      syncRecentRowsOnly();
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

    function pruneDisconnectedConvViews() {
      let pruned = false;
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          pruned = true;
        }
      }
      return pruned;
    }

    function absorbConvViewsFromMutations(mutations) {
      if (!mutations) return;
      for (let i = 0; i < mutations.length; i += 1) {
        // A message batch cannot mount a sibling pane. Avoid walking every message in it.
        if (mutations[i]?.target?.getAttribute?.('data-testid') === 'message-list') continue;
        const added = mutations[i]?.addedNodes;
        if (!added) continue;
        for (let j = 0; j < added.length; j += 1) {
          const n = added[j];
          if (n && n.nodeType === 1 && n.isConnected !== false && n.getAttribute?.('data-testid') === 'conversation-view') {
            cachedConvViews.add(n);
            cachedConvViewsScanAt = Date.now();
          }
        }
      }
    }

    function refreshCachedConvViews(force = false, mutations = null) {
      pruneDisconnectedConvViews();
      if (mutations) absorbConvViewsFromMutations(mutations);
      const now = Date.now();
      const shouldScan = force || (cachedConvViews.size === 0 && (cachedConvViewsScanAt === 0 || (now - cachedConvViewsScanAt) >= 400));
      if (shouldScan && doc) {
        cachedConvViewsScanAt = now;
        try {
          if (typeof doc.querySelectorAll === 'function') {
            const list = doc.querySelectorAll('[data-testid="conversation-view"]') || [];
            for (const view of list) {
              if (view && view.isConnected !== false) cachedConvViews.add(view);
            }
          } else if (typeof doc.querySelector === 'function') {
            const one = doc.querySelector('[data-testid="conversation-view"]');
            if (one && one.isConnected !== false) cachedConvViews.add(one);
          }
        } catch { }
      }
      return cachedConvViews;
    }

    function refreshCachedSidebarEl(force = false) {
      if (cachedSidebarEl && cachedSidebarEl.isConnected !== false) return cachedSidebarEl;
      const wasDisconnected = Boolean(cachedSidebarEl);
      cachedSidebarEl = null;
      const now = Date.now();
      if (!force && !wasDisconnected && (now - cachedSidebarScanAt) < 400) return null;
      cachedSidebarScanAt = now;
      if (!doc || typeof doc.querySelector !== 'function') return null;
      try {
        const listEl = doc.querySelector('[data-testid="conversation-list-sidebar"]') || null;
        if (listEl && listEl.isConnected !== false) {
          const outer = typeof listEl.closest === 'function'
            ? listEl.closest('[data-testid="left-sidebar"], aside, [role="navigation"]')
            : null;
          cachedSidebarEl = (outer && outer.isConnected !== false && outer !== doc.body && outer !== doc.documentElement)
            ? outer
            : listEl;
          return cachedSidebarEl;
        }
        const leftEl = doc.querySelector('[data-testid="left-sidebar"]') || null;
        if (leftEl && leftEl.isConnected !== false) {
          cachedSidebarEl = leftEl;
          return cachedSidebarEl;
        }
      } catch { }
      return null;
    }

    function isIgnoredNonSidebarTargetFast(node) {
      if (!node) return false;
      const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
      if (!el || el.nodeType !== 1) return false;
      if (el === doc?.body || el === doc?.documentElement) return false;
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          continue;
        }
        if (el === view || (typeof view.contains === 'function' && view.contains(el))) return true;
      }
      const sidebarEl = refreshCachedSidebarEl();
      if (sidebarEl && sidebarEl.isConnected !== false && typeof sidebarEl.contains === 'function') {
        if (el === sidebarEl || sidebarEl.contains(el)) {
          if (el.id === 'ag-context-meter' || el.getAttribute?.('data-ag-ws-owned') === 'true') return true;
          return false;
        }
        if (typeof el.contains === 'function' && el.contains(sidebarEl)) {
          return false;
        }
        const directTid = el.getAttribute?.('data-testid');
        if (
          directTid !== 'conversation-list-sidebar'
          && directTid !== 'conversation-row-sidebar'
          && directTid !== 'left-sidebar'
          && directTid !== 'ag-sidebar-recent-section'
        ) {
          return true;
        }
      }
      let cur = el;
      for (let step = 0; step < 32 && cur && cur.nodeType === 1; step += 1) {
        if (cur === doc?.body || cur === doc?.documentElement) return false;
        if (cur.id === 'ag-context-meter') return true;
        if (cur.getAttribute?.('data-ag-ws-owned') === 'true') return true;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'conversation-list-sidebar' || tid === 'conversation-row-sidebar' || tid === 'left-sidebar') return false;
        if (tid && IGNORED_NON_SIDEBAR_TESTIDS.has(tid)) {
          if (tid === 'conversation-view' && cur.isConnected !== false) cachedConvViews.add(cur);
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
        if (tid === 'conversation-view' && node.isConnected !== false) cachedConvViews.add(node);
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
        || Boolean(node.getAttribute('data-ag-sidebar-filter'))
        || Boolean(node.getAttribute('data-ag-sidebar-recent'));
    }

    function collectMutationRows(m) {
      if (!m || m.type !== 'childList') return false;
      const target = m.target;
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
        clearNodeData(targetRow, QUICK_PIN_SIG_DATA_KEY, QUICK_PIN_SIG_ATTR);
        pendingRows.add(targetRow);
        touched = true;
      }
      return touched;
    }

    function tryHealStuckShortcutBadges(force = false, ev = null, eventType = '') {
      if (disposed || !started) return false;
      const now = Date.now();
      if (!force && (now - lastShortcutHealAt) < SHORTCUT_HEAL_COOLDOWN_MS) return false;
      const scopeRoot = refreshCachedSidebarEl(false);
      const healed = healStuckSidebarShortcutBadges(doc, win, {
        scopeRoot,
        event: ev || null,
        eventType: String(eventType || ev?.type || ''),
        force: Boolean(force)
      });
      if (healed) lastShortcutHealAt = now;
      return healed;
    }

    function onWindowBlurForShortcutHeal(ev) {
      tryHealStuckShortcutBadges(true, ev || null, 'blur');
    }

    function onWindowFocusForShortcutHeal(ev) {
      if (!disposed && started) {
        if (isPageHidden()) {
          if (syncRafId !== null || scanTimer !== null || needsFullSync || pendingRows.size > 0) {
            pendingHiddenSync = true;
          }
          cancelScheduledSync();
        } else if (pendingHiddenSync || needsFullSync || pendingRows.size > 0) {
          if (pendingHiddenSync) {
            needsFullSync = true;
          }
          cancelScheduledSync();
          flushPendingSync();
        }
      }
      tryHealStuckShortcutBadges(true, ev || null, 'focus');
    }

    function onModifierKeyUpForShortcutHeal(ev) {
      if (!ev || ev.ctrlKey || ev.metaKey) return;
      if (!isModifierKeyReleaseEvent(ev)) return;
      tryHealStuckShortcutBadges(false, ev, 'keyup');
    }

    function onRecentRenderedForQuickPin() {
      if (!disposed && started) {
        if (isPageHidden()) {
          pendingHiddenSync = true;
        } else {
          syncRecentRowsOnly();
        }
      }
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      ensureQuickPinStyles(doc);
      refreshCachedSidebarEl(true);
      if (isPageHidden()) {
        pendingHiddenSync = true;
      } else {
        syncAllRows();
      }
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('blur', onWindowBlurForShortcutHeal); } catch { }
      try { win?.addEventListener?.('focus', onWindowFocusForShortcutHeal); } catch { }
      try { win?.addEventListener?.('keyup', onModifierKeyUpForShortcutHeal); } catch { }
      try { win?.addEventListener?.('ag-sidebar-recent-rendered', onRecentRenderedForQuickPin); } catch { }

      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc.body) {
        refreshCachedConvViews();
        observer = new MO((mutations) => {
          if (disposed || !mutations || mutations.length === 0) return;
          refreshCachedConvViews(false, mutations);
          refreshCachedSidebarEl();
          if (isPageHidden()) {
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
              if (row && (row.getAttribute?.('data-testid') === 'conversation-row-sidebar' || row.getAttribute?.('data-ag-recent-row') === 'true')) {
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
      cancelKebabFallbackPoll();
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlurForShortcutHeal); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocusForShortcutHeal); } catch { }
      try { win?.removeEventListener?.('keyup', onModifierKeyUpForShortcutHeal); } catch { }
      try { win?.removeEventListener?.('ag-sidebar-recent-rendered', onRecentRenderedForQuickPin); } catch { }
      try { observer?.disconnect?.(); } catch { }
      observer = null;
      cachedConvViews.clear();
      cachedConvViewsScanAt = 0;
      cachedSidebarEl = null;
      cachedSidebarScanAt = 0;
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
    ROW_TIME_BADGE_RE,
    buildQuickPinStyleSheet,
    resolveQuickPinCopy,
    findPinMenuItemFromFiber,
    dismissFloatingHostMenu,
    invokeNativePinAction,
    hasVisibleStuckShortcutBadge,
    isModifierKeyReleaseEvent,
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
