/* global __AG_LOCALIZE_DICT__, AGStatusPill */
/**
 * Antigravity 统一上下文右键分发器与原生风菜单模块 (context-menu-hub.js)
 *
 * 第三方实现参考声明：
 * 对话区本地文件链接选择器与右键弹出交互参考自 agy-powertools (MIT License) 的
 * lib/native-ui.js (showFileContextMenu)。
 *
 * 职责：
 * 1. 作为统一 contextmenu 分发器，避免多模块重复注册冲突。
 * 2. 左侧会话行右键：提供「设置状态 › 9 种状态 / 清除状态」、「导出会话」与「更多原生选项」。
 * 3. 对话区本地文件链接右键：提供「在资源管理器中显示 / 在 Finder 中显示」与「复制文件路径」，
 *    对普通文本、普通网页链接、图片与代码块不做任何拦截，保持宿主原生右键。
 * 4. 暴露幂等 start() / dispose() 以支持运行时热切换与启停门禁。
 */
(function (rootScope) {
  'use strict';

  const CONTEXT_MENU_I18N = {
    'zh-CN': {
      revealWindows: '在资源管理器中显示',
      revealMac: '在 Finder 中显示',
      revealLinux: '在文件管理器中显示',
      copyFilePath: '复制文件路径',
      copiedPath: '已复制路径',
      parentOpenedHint: '目标文件已删除，已打开所在目录',
      pathNotFoundHint: '路径不存在',
      revealFailedHint: '无法打开文件管理器',
      setStatus: '设置状态',
      clearStatus: '清除状态',
      exportSession: '导出会话',
      nativeMoreOptions: '更多原生选项'
    },
    'zh-TW': {
      revealWindows: '在檔案總管中顯示',
      revealMac: '在 Finder 中顯示',
      revealLinux: '在檔案管理員中顯示',
      copyFilePath: '複製檔案路徑',
      copiedPath: '已複製路徑',
      parentOpenedHint: '目標檔案已刪除，已開啟所在目錄',
      pathNotFoundHint: '路徑不存在',
      revealFailedHint: '無法開啟檔案管理員',
      setStatus: '設定狀態',
      clearStatus: '清除狀態',
      exportSession: '匯出工作階段',
      nativeMoreOptions: '更多原生選項'
    },
    en: {
      revealWindows: 'Reveal in File Explorer',
      revealMac: 'Reveal in Finder',
      revealLinux: 'Reveal in File Manager',
      copyFilePath: 'Copy file path',
      copiedPath: 'File path copied',
      parentOpenedHint: 'File was deleted, opened parent folder instead',
      pathNotFoundHint: 'Path does not exist',
      revealFailedHint: 'Unable to open file manager',
      setStatus: 'Set status',
      clearStatus: 'Clear status',
      exportSession: 'Export conversation',
      nativeMoreOptions: 'More native options'
    }
  };

  const SIDEBAR_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"], [data-ag-sb-result-row="true"]';
  const SIDEBAR_CONTEXT_MENU_MODES = Object.freeze(['enhanced', 'compat', 'native']);
  const VALID_SIDEBAR_CONTEXT_MENU_MODES = new Set(SIDEBAR_CONTEXT_MENU_MODES);

  function normalizeSidebarContextMenuMode(raw, fallbackEnabled = true) {
    if (typeof raw === 'string') {
      const v = raw.trim().toLowerCase();
      if (VALID_SIDEBAR_CONTEXT_MENU_MODES.has(v)) return v;
    }
    return fallbackEnabled === false ? 'native' : 'enhanced';
  }

  function isNativeContextMenuCompatSupported(win, options) {
    if (options && typeof options.onStageNativeContextMenu === 'function') return true;
    const api = win && win.contextMeterAPI;
    return typeof api?.stageNativeContextMenu === 'function'
      && typeof api?.onNativeContextMenuAction === 'function';
  }
  const CONVERSATION_SCOPE_SELECTOR = '[data-testid="agent-response"], [data-testid="user-input-step"], [data-testid="conversation-view"], [data-testid="cascade-message"], [data-testid="message-list"], [data-testid="assistant-message"], [data-testid="user-message-content"], [data-testid="mcp-tool-step"], [data-markdown-root], [data-role="assistant"], [data-role="user"]';
  const FILE_LINK_SELECTOR = '[data-uri^="file://"], a[href^="file://"], [data-file-path], [data-local-path]';

  function getMenuCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, CONTEXT_MENU_I18N, 'contextMenuHub');
    }
    return CONTEXT_MENU_I18N[norm] || CONTEXT_MENU_I18N.en;
  }

  function detectClientPlatform(win) {
    try {
      const plat = String(win?.navigator?.userAgentData?.platform || win?.navigator?.platform || win?.navigator?.userAgent || '').toLowerCase();
      if (plat.includes('mac') || plat.includes('darwin')) return 'darwin';
      if (plat.includes('win')) return 'win32';
      return 'linux';
    } catch {
      return 'win32';
    }
  }

  /**
   * 渲染层本地路径解码工具（供复制路径使用，与后端 meter-file-reveal.js 保持一致）。
   */
  function decodeLocalPathForCopy(rawInput, platform = 'win32') {
    const raw = String(rawInput || '').trim();
    if (!raw || /[\x00\r\n]/.test(raw)) return '';
    if (/^(?:https?|javascript|vbscript|data|mailto):/i.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) {
      return '';
    }
    let text = raw;
    const hadFile = /^file:\/\//i.test(text);
    if (hadFile) text = text.replace(/^file:\/\/(?:localhost)?/i, '');
    const hashIdx = text.indexOf('#');
    if (hashIdx >= 0) text = text.slice(0, hashIdx);
    const qIdx = text.indexOf('?');
    if (qIdx >= 0) text = text.slice(0, qIdx);
    if (hadFile || /%[0-9a-fA-F]{2}/.test(text)) {
      try { text = decodeURIComponent(text); } catch { text = text.replace(/%20/g, ' '); }
    }
    text = text.replace(/^([A-Za-z]:)?(.*)$/, (_m, drive = '', rest = '') => `${drive}${rest.replace(/:\d+(?::\d+)?(?:-\d+(?::\d+)?)?$/, '')}`);
    if (/^\/[A-Za-z]:[\\/]/.test(text)) text = text.slice(1);
    const isWin = /^[A-Za-z]:[\\/]/.test(text) || /^\\\\[^\\]+\\[^\\]+/.test(text);
    if (platform === 'win32' || isWin) {
      text = text.replace(/\//g, '\\');
      if (/^[a-z]:\\/.test(text)) text = text[0].toUpperCase() + text.slice(1);
    }
    return text;
  }

  function looksLikeLocalPathString(text) {
    const s = String(text || '').trim();
    if (!s || s.length > 520 || /[\r\n]/.test(s)) return false;
    if (/^file:\/\//i.test(s)) return true;
    if (/^[A-Za-z]:[\\/][^<>|"?*\r\n]+$/.test(s)) return true;
    if (/^\/(?:Users|home|opt|var|etc|tmp|Volumes|mnt|srv)\/[^<>|"?*\r\n]+$/.test(s)) return true;
    return false;
  }

  /**
   * 判定右键事件是否命中对话区本地文件链接（严格排除网页链接、图片、代码块与普通文本）。
   */
  function extractLocalFileTargetFromEvent(target) {
    if (!target || typeof target !== 'object') return null;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || typeof el.closest !== 'function') return null;

    // 1. 排除自身浮层、输入编辑器、图片媒体、围栏代码块
    if (el.closest('[data-ag-ws-owned="true"], [data-lexical-editor="true"], [contenteditable="true"], textarea, input')) {
      return null;
    }
    if (el.closest('img, video, audio, canvas, pre')) {
      return null;
    }
    // 若点击在普通 http/https/mailto 网页链接上，直接放行宿主原生右键
    const anyAnchor = el.closest('a[href]');
    if (anyAnchor) {
      const hrefVal = String(anyAnchor.getAttribute('href') || '').trim();
      if (/^(?:https?|mailto|tel):/i.test(hrefVal)) {
        return null;
      }
    }

    // 2. 必须在对话区域内
    const inConversation = Boolean(el.closest(CONVERSATION_SCOPE_SELECTOR));
    if (!inConversation) return null;

    // 3. 优先命中显式 file:// 链接或 data-uri / data-file-path 属性
    const explicit = el.closest(FILE_LINK_SELECTOR);
    if (explicit) {
      const rawUri = explicit.getAttribute('data-uri')
        || explicit.getAttribute('href')
        || explicit.getAttribute('data-file-path')
        || explicit.getAttribute('data-local-path')
        || '';
      if (looksLikeLocalPathString(rawUri)) {
        return { rawUri: rawUri.trim(), element: explicit };
      }
    }

    // 4. 兼容宿主带 title 或本地路径文本的文件芯片与内联 <code> 路径（严格排除 <pre> 围栏代码块）
    const chip = el.closest('button, a, [role="link"], [role="button"], span[title], code');
    if (chip && !chip.closest('pre')) {
      const titleAttr = String(chip.getAttribute?.('title') || '').trim();
      if (looksLikeLocalPathString(titleAttr)) {
        return { rawUri: titleAttr, element: chip };
      }
      const txt = String(chip.textContent || '').trim();
      if (looksLikeLocalPathString(txt) && txt.length >= 6) {
        return { rawUri: txt, element: chip };
      }
    }

    return null;
  }

  /**
   * 判定右键事件是否命中左侧会话列表行。
   */
  function extractSidebarRowFromEvent(target) {
    if (!target || typeof target !== 'object') return null;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || typeof el.closest !== 'function') return null;
    const row = el.closest(SIDEBAR_ROW_SELECTOR);
    if (!row) return null;
    const isFilterResultRow = row.getAttribute?.('data-ag-sb-result-row') === 'true';
    if (!isFilterResultRow && el.closest('[data-ag-ws-owned="true"]')) return null;
    let sessionId = String(row.getAttribute?.('data-cascade-id') || '').trim();
    if (!sessionId) {
      const link = row.querySelector?.('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
      if (m) sessionId = m[1];
    }
    if (!sessionId) return null;

    let sessionTitle = '';
    const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, a');
    if (titleEl) {
      sessionTitle = String(titleEl.textContent || '').trim();
    }
    if (!sessionTitle) {
      sessionTitle = String(row.textContent || '').replace(/Ctrl\+\d+/gi, '').trim().slice(0, 80);
    }
    return { row, sessionId, sessionTitle };
  }

  function buildMenuCss() {
    const sharedTokens = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_TOKEN_CSS)
      ? AGStatusPill.SHARED_STATUS_TOKEN_CSS
      : '';
    const sharedAnims = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_ANIMATION_CSS)
      ? AGStatusPill.SHARED_STATUS_ANIMATION_CSS
      : '';
    return `
      :host {
        all: initial;
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        pointer-events: none;
        font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      }
      * { box-sizing: border-box; }
      ${sharedTokens}
      ${sharedAnims}
      .ag-cm-menu, .ag-cm-submenu {
        position: fixed;
        min-width: 196px;
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        padding: 5px;
        border-radius: 11px;
        -webkit-app-region: no-drag;
        app-region: no-drag;
        background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #1d1e23));
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.18)));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
        color: var(--ag-host-fg, #f4f4f6);
        pointer-events: auto;
        user-select: none;
        will-change: transform, opacity;
        animation: agCmIn 120ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .ag-cm-menu[data-theme="light"], .ag-cm-submenu[data-theme="light"] {
        background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #ffffff));
        border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(15, 23, 42, 0.18)));
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.08);
        color: var(--ag-host-fg, #18181b);
      }
      .ag-cm-item {
        display: flex; align-items: center; gap: 8px; width: 100%;
        padding: 6px 9px; border: 0; border-radius: 7px;
        background: transparent; color: var(--ag-host-fg, inherit); cursor: pointer;
        font-family: inherit; font-size: 12.5px; font-weight: 400; text-align: left;
        transition: background-color 110ms ease, color 110ms ease;
      }
      .ag-cm-item:focus-visible { outline: 2px solid var(--ag-host-accent-border, var(--ag-host-fg)); outline-offset: -2px; }
      .ag-cm-item:hover, .ag-cm-item.is-active { background: var(--ag-panel-row-bg, rgba(255, 255, 255, 0.09)); }
      .ag-cm-menu[data-theme="light"] .ag-cm-item:hover,
      .ag-cm-menu[data-theme="light"] .ag-cm-item.is-active,
      .ag-cm-submenu[data-theme="light"] .ag-cm-item:hover { background: var(--ag-panel-row-bg, rgba(15, 23, 42, 0.06)); }
      .ag-cm-item[aria-selected="true"] {
        background: var(--ag-host-accent-soft-bg, rgba(59, 130, 246, 0.16));
        color: var(--ag-host-accent-on-soft, var(--ag-host-fg, inherit));
        font-weight: 500;
      }
      .ag-cm-item-icon {
        width: 15px; height: 15px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
        color: var(--ag-host-fg-secondary, currentColor);
      }
      .ag-cm-item-label { flex: 1; white-space: nowrap; }
      .ag-cm-item-arrow { color: var(--ag-host-fg-muted, currentColor); font-size: 11px; margin-left: 8px; }
      .ag-cm-check { width: 14px; height: 14px; opacity: 0; color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #60a5fa)); flex-shrink: 0; }
      .ag-cm-submenu[data-theme="light"] .ag-cm-check { color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #2563eb)); }
      .ag-cm-item[aria-selected="true"] .ag-cm-check { opacity: 1; }
      .ag-cm-sep { height: 1px; margin: 4px 5px; background: rgba(255, 255, 255, 0.09); }
      .ag-cm-menu[data-theme="light"] .ag-cm-sep,
      .ag-cm-submenu[data-theme="light"] .ag-cm-sep { background: rgba(15, 23, 42, 0.09); }
      .ag-cm-item.is-danger { color: #f87171; }
      .ag-cm-submenu[data-theme="light"] .ag-cm-item.is-danger { color: #dc2626; }
      @keyframes agCmIn {
        from { opacity: 0; transform: scale(0.96); }
        to { opacity: 1; transform: scale(1); }
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-cm-menu, .ag-cm-submenu {
          animation: none !important;
          transition: none !important;
          will-change: auto;
        }
        .ag-cm-item {
          transition: none !important;
        }
      }
    `;
  }

  function setElementClassFlag(el, className, active) {
    if (!el) return;
    if (el.classList && typeof el.classList.toggle === 'function') {
      el.classList.toggle(className, Boolean(active));
      return;
    }
    const parts = String(el.className || '').split(/\s+/).filter(Boolean);
    const idx = parts.indexOf(className);
    if (active && idx < 0) parts.push(className);
    else if (!active && idx >= 0) parts.splice(idx, 1);
    el.className = parts.join(' ');
  }

  function measureMenuDimensions(el, fallbackW, fallbackH) {
    let w = Number(fallbackW) || 200;
    let h = Number(fallbackH) || 100;
    if (el && typeof el.getBoundingClientRect === 'function') {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && Number(rect.width) > 0) w = Math.ceil(Number(rect.width));
        if (rect && Number(rect.height) > 0) h = Math.ceil(Number(rect.height));
      } catch { }
    } else if (el) {
      if (Number(el.offsetWidth) > 0) w = Math.ceil(Number(el.offsetWidth));
      if (Number(el.offsetHeight) > 0) h = Math.ceil(Number(el.offsetHeight));
    }
    return { width: w, height: h };
  }

  /**
   * 视口四边防裁切定位：
   * 当贴近屏幕右边或底边弹出时自动向左/向上翻转，并严格夹紧在安全边距内，
   * 同时返回匹配的 transformOrigin 以便 scale(0.96)->scale(1) 从锚点自然展开。
   */
  function computeMenuPlacement(x, y, width, height, win, margin = 8) {
    const vw = Math.max(120, Number(win?.innerWidth) || 1280);
    const vh = Math.max(120, Number(win?.innerHeight) || 800);
    const m = Math.max(4, Number(margin) || 8);
    const safeW = Math.max(1, Math.min(Math.round(Number(width) || 200), vw - m * 2));
    const safeH = Math.max(1, Math.min(Math.round(Number(height) || 100), vh - m * 2));
    const px = Number(x) || 0;
    const py = Number(y) || 0;

    const overflowRight = px + safeW + m > vw;
    const flippedX = overflowRight && (px - safeW >= m || px > vw - px);
    const rawLeft = flippedX ? (px - safeW) : px;
    const left = Math.max(m, Math.min(Math.round(rawLeft), Math.max(m, vw - safeW - m)));

    const overflowBottom = py + safeH + m > vh;
    const flippedY = overflowBottom && (py - safeH >= m || py > vh - py);
    const rawTop = flippedY ? (py - safeH) : py;
    const top = Math.max(m, Math.min(Math.round(rawTop), Math.max(m, vh - safeH - m)));

    return {
      left,
      top,
      flippedX,
      flippedY,
      transformOrigin: `${flippedX ? 'right' : 'left'} ${flippedY ? 'bottom' : 'top'}`
    };
  }

  function computeSubmenuPlacement(anchorRect, width, height, win, margin = 8) {
    const vw = Math.max(120, Number(win?.innerWidth) || 1280);
    const vh = Math.max(120, Number(win?.innerHeight) || 800);
    const m = Math.max(4, Number(margin) || 8);
    const safeW = Math.max(1, Math.min(Math.round(Number(width) || 196), vw - m * 2));
    const safeH = Math.max(1, Math.min(Math.round(Number(height) || 280), vh - m * 2));
    const aRight = Number(anchorRect?.right ?? 200);
    const aLeft = Number(anchorRect?.left ?? 0);
    const aTop = Number(anchorRect?.top ?? 0);
    const aBottom = Number(anchorRect?.bottom ?? (aTop + 36));

    const flippedX = aRight + safeW + 4 + m > vw;
    const rawLeft = flippedX ? (aLeft - safeW - 4) : (aRight + 4);
    const left = Math.max(m, Math.min(Math.round(rawLeft), Math.max(m, vw - safeW - m)));

    const flippedY = aTop + safeH + m > vh;
    const rawTop = flippedY ? (aBottom - safeH) : aTop;
    const top = Math.max(m, Math.min(Math.round(rawTop), Math.max(m, vh - safeH - m)));

    return {
      left,
      top,
      flippedX,
      flippedY,
      transformOrigin: `${flippedX ? 'right' : 'left'} ${flippedY ? 'bottom' : 'top'}`
    };
  }

  function applyMenuPlacement(menuEl, pos) {
    if (!menuEl || !pos) return;
    menuEl.style.left = `${pos.left}px`;
    menuEl.style.top = `${pos.top}px`;
    menuEl.style.transformOrigin = pos.transformOrigin;
    menuEl.setAttribute?.('data-flip-x', pos.flippedX ? 'true' : 'false');
    menuEl.setAttribute?.('data-flip-y', pos.flippedY ? 'true' : 'false');
  }

  function clampPosition(x, y, width, height, win) {
    const pos = computeMenuPlacement(x, y, width, height, win, 8);
    return { left: pos.left, top: pos.top };
  }

  function createContextMenuHub(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const platform = options.platform || detectClientPlatform(win);

    let fileLinkContextMenuEnabled = options.fileLinkContextMenuEnabled !== false;
    let sidebarContextMenuMode = normalizeSidebarContextMenuMode(
      options.sidebarContextMenuMode,
      options.sidebarContextMenuEnabled !== false
    );
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let menuHost = null;
    let activeMenuEl = null;
    let activeSubmenuEl = null;
    let activeMenuIndex = -1;
    let activeSubmenuIndex = -1;
    let activeSubmenuOpenFn = null;
    let activeSubmenuCloseFn = null;
    let activeSubmenuTriggerEl = null;
    let previousFocusEl = null;
    let closeListenersBound = false;
    let unsubNativeMenuAction = null;

    const getLangNow = () => (typeof options.getLang === 'function' ? (options.getLang() || currentLang) : currentLang);
    const getThemeNow = () => (typeof options.getTheme === 'function' ? (options.getTheme() === 'light' ? 'light' : 'dark') : currentTheme);

    function emitToast(message, tone = 'info') {
      if (typeof options.onToast === 'function') {
        try { options.onToast(String(message || ''), tone); } catch { }
      }
    }

    async function copyText(text) {
      try {
        if (win?.navigator?.clipboard?.writeText) {
          await win.navigator.clipboard.writeText(text);
          return true;
        }
      } catch { }
      try {
        const ta = doc.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        (doc.body || doc.documentElement).appendChild(ta);
        ta.select();
        const ok = doc.execCommand?.('copy');
        ta.remove();
        return Boolean(ok);
      } catch {
        return false;
      }
    }

    function getMenuItems(containerEl) {
      if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return [];
      const raw = containerEl.querySelectorAll('.ag-cm-item');
      const items = [];
      for (let i = 0; i < raw.length; i += 1) {
        const it = raw[i];
        if (!it || it.disabled || it.getAttribute?.('aria-disabled') === 'true') continue;
        items.push(it);
      }
      return items;
    }

    function setFocusedMenuItem(containerEl, nextIndex, isSubmenu) {
      const items = getMenuItems(containerEl);
      if (!items.length) return -1;
      const wrapped = ((nextIndex % items.length) + items.length) % items.length;
      for (let i = 0; i < items.length; i += 1) {
        const active = i === wrapped;
        setElementClassFlag(items[i], 'is-active', active);
        items[i].setAttribute?.('tabindex', active ? '0' : '-1');
      }
      if (isSubmenu) activeSubmenuIndex = wrapped;
      else activeMenuIndex = wrapped;
      try { items[wrapped].focus?.(); } catch { }
      return wrapped;
    }

    function syncMenuHoverIndex(containerEl, itemEl, isSubmenu) {
      const items = getMenuItems(containerEl);
      const idx = items.indexOf(itemEl);
      if (idx >= 0) {
        for (let i = 0; i < items.length; i += 1) {
          setElementClassFlag(items[i], 'is-active', i === idx);
          items[i].setAttribute?.('tabindex', i === idx ? '0' : '-1');
        }
        if (isSubmenu) activeSubmenuIndex = idx;
        else activeMenuIndex = idx;
      }
    }

    function onGlobalPointerDown(ev) {
      if (!menuHost) return;
      const pathArr = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      if (pathArr.includes(menuHost)) return;
      closeMenu();
    }

    function onGlobalKeyDown(ev) {
      if (!menuHost || !ev) return;
      const key = ev.key;
      if (key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu({ restoreFocus: true });
        return;
      }
      const inSubmenu = Boolean(activeSubmenuEl);
      const targetMenu = inSubmenu ? activeSubmenuEl : activeMenuEl;
      if (!targetMenu) return;
      const items = getMenuItems(targetMenu);
      if (!items.length) return;
      const curIdx = inSubmenu ? activeSubmenuIndex : activeMenuIndex;

      if (key === 'ArrowDown') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, curIdx < 0 ? 0 : curIdx + 1, inSubmenu);
      } else if (key === 'ArrowUp') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, curIdx < 0 ? items.length - 1 : curIdx - 1, inSubmenu);
      } else if (key === 'Home') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, 0, inSubmenu);
      } else if (key === 'End') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, items.length - 1, inSubmenu);
      } else if (key === 'ArrowRight' && !inSubmenu) {
        const curItem = curIdx >= 0 ? items[curIdx] : null;
        if (curItem && curItem.getAttribute?.('aria-haspopup') === 'menu' && typeof activeSubmenuOpenFn === 'function') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          activeSubmenuOpenFn({ focusFirst: true });
        }
      } else if (key === 'ArrowLeft' && inSubmenu && typeof activeSubmenuCloseFn === 'function') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        activeSubmenuCloseFn();
        if (activeMenuEl && activeSubmenuTriggerEl) {
          const mainItems = getMenuItems(activeMenuEl);
          const triggerIdx = mainItems.indexOf(activeSubmenuTriggerEl);
          if (triggerIdx >= 0) setFocusedMenuItem(activeMenuEl, triggerIdx, false);
        }
      } else if (key === 'Enter' || key === ' ') {
        const curItem = curIdx >= 0 ? items[curIdx] : null;
        if (curItem) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (curItem.getAttribute?.('aria-haspopup') === 'menu' && !inSubmenu && typeof activeSubmenuOpenFn === 'function') {
            activeSubmenuOpenFn({ focusFirst: true });
          } else {
            curItem.click?.();
          }
        }
      }
    }

    function onGlobalWindowChange() {
      closeMenu();
    }

    function unbindCloseListeners() {
      if (!closeListenersBound) return;
      closeListenersBound = false;
      try { doc?.removeEventListener?.('pointerdown', onGlobalPointerDown, true); } catch { }
      try { doc?.removeEventListener?.('keydown', onGlobalKeyDown, true); } catch { }
      try { doc?.removeEventListener?.('scroll', onGlobalWindowChange, true); } catch { }
      try { win?.removeEventListener?.('resize', onGlobalWindowChange); } catch { }
      try { win?.removeEventListener?.('blur', onGlobalWindowChange); } catch { }
    }

    function bindCloseListeners() {
      if (closeListenersBound) return;
      closeListenersBound = true;
      try { doc?.addEventListener?.('pointerdown', onGlobalPointerDown, true); } catch { }
      try { doc?.addEventListener?.('keydown', onGlobalKeyDown, true); } catch { }
      try { doc?.addEventListener?.('scroll', onGlobalWindowChange, true); } catch { }
      try { win?.addEventListener?.('resize', onGlobalWindowChange); } catch { }
      try { win?.addEventListener?.('blur', onGlobalWindowChange); } catch { }
    }

    function closeMenu(opts = {}) {
      const prevFocus = previousFocusEl;
      unbindCloseListeners();
      if (typeof activeSubmenuCloseFn === 'function') {
        try { activeSubmenuCloseFn(); } catch { }
      }
      activeMenuEl = null;
      activeSubmenuEl = null;
      activeMenuIndex = -1;
      activeSubmenuIndex = -1;
      activeSubmenuOpenFn = null;
      activeSubmenuCloseFn = null;
      activeSubmenuTriggerEl = null;
      previousFocusEl = null;
      if (menuHost) {
        try { menuHost.remove(); } catch { }
        menuHost = null;
      }
      if (opts && opts.restoreFocus && prevFocus && prevFocus.isConnected !== false) {
        try { prevFocus.focus?.(); } catch { }
      }
    }

    function createHostShadow() {
      closeMenu();
      previousFocusEl = doc?.activeElement || null;
      menuHost = doc.createElement('div');
      menuHost.id = 'ag-context-menu-hub-host';
      menuHost.setAttribute('data-ag-ws-owned', 'true');
      menuHost.setAttribute('data-ag-plugin-i18n', 'true');
      menuHost.classList?.add?.('ag-i18n-skip-editor-instance');
      const sr = menuHost.attachShadow ? menuHost.attachShadow({ mode: 'open' }) : menuHost;
      const st = doc.createElement('style');
      st.textContent = buildMenuCss();
      sr.appendChild(st);
      (doc.body || doc.documentElement)?.appendChild?.(menuHost);
      bindCloseListeners();
      return sr;
    }

    function showFileMenu({ x, y, rawUri }) {
      const copy = getMenuCopy(getLangNow());
      const theme = getThemeNow();
      const sr = createHostShadow();
      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', theme);
      menu.setAttribute('data-testid', 'ag-file-link-context-menu');

      const revealLabel = platform === 'darwin'
        ? copy.revealMac
        : (platform === 'win32' ? copy.revealWindows : copy.revealLinux);

      const revealBtn = doc.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'ag-cm-item';
      revealBtn.setAttribute('role', 'menuitem');
      revealBtn.setAttribute('data-testid', 'ag-cm-reveal-file');
      revealBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></span><span class="ag-cm-item-label"></span>`;
      revealBtn.querySelector('.ag-cm-item-label').textContent = revealLabel;
      revealBtn.addEventListener('click', async () => {
        closeMenu();
        if (typeof options.onRevealLocalFile !== 'function') {
          emitToast(copy.revealFailedHint, 'err');
          return;
        }
        try {
          const res = await options.onRevealLocalFile(rawUri);
          if (res?.ok && res?.status === 'parent_opened') {
            emitToast(copy.parentOpenedHint, 'info');
          } else if (!res?.ok) {
            emitToast(res?.status === 'not_found' ? copy.pathNotFoundHint : (res?.error || copy.revealFailedHint), 'err');
          }
        } catch {
          emitToast(copy.revealFailedHint, 'err');
        }
      });

      const copyBtn = doc.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'ag-cm-item';
      copyBtn.setAttribute('role', 'menuitem');
      copyBtn.setAttribute('data-testid', 'ag-cm-copy-path');
      copyBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></span><span class="ag-cm-item-label"></span>`;
      copyBtn.querySelector('.ag-cm-item-label').textContent = copy.copyFilePath;
      copyBtn.addEventListener('click', async () => {
        closeMenu();
        const cleanPath = decodeLocalPathForCopy(rawUri, platform) || rawUri;
        const ok = await copyText(cleanPath);
        if (ok) emitToast(`${copy.copiedPath}: ${cleanPath}`, 'ok');
      });

      revealBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(menu, revealBtn, false));
      copyBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(menu, copyBtn, false));

      menu.appendChild(revealBtn);
      menu.appendChild(copyBtn);
      sr.appendChild(menu);

      activeMenuEl = menu;
      activeMenuIndex = -1;
      const dims = measureMenuDimensions(menu, 224, 86);
      const pos = computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      applyMenuPlacement(menu, pos);
    }

    function buildNativeCompatMenuItems(sessionId) {
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const statusOrder = (typeof AGStatusPill !== 'undefined' && Array.isArray(AGStatusPill.STATUS_ORDER))
        ? AGStatusPill.STATUS_ORDER
        : ['draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'];
      const currentStatus = typeof options.getSessionStatus === 'function' ? options.getSessionStatus(sessionId) : null;
      const statusSubmenu = statusOrder.map((stKey) => ({
        id: `__ag_cm_status__:${stKey}`,
        label: (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function')
          ? AGStatusPill.getStatusLabel(stKey, lang)
          : stKey,
        type: 'radio',
        checked: currentStatus === stKey
      }));
      statusSubmenu.push({ type: 'separator' });
      statusSubmenu.push({ id: '__ag_cm_status_clear__', label: copy.clearStatus, type: 'normal' });
      return [
        { type: 'separator' },
        {
          id: '__ag_cm_status_menu__',
          label: copy.setStatus,
          type: 'submenu',
          submenu: statusSubmenu
        },
        { id: '__ag_cm_export__', label: copy.exportSession, type: 'normal' }
      ];
    }

    function handleNativeCompatMenuAction(payload) {
      if (!payload || typeof payload !== 'object') return;
      const actionId = String(payload.actionId || '');
      const sessionId = String(payload.sessionId || '');
      const sessionTitle = String(payload.sessionTitle || '');
      if (actionId === '__ag_cm_export__') {
        if (typeof options.onExportSession === 'function') {
          options.onExportSession({ sessionId, sessionTitle });
        }
      } else if (actionId === '__ag_cm_status_clear__') {
        if (typeof options.onClearSessionStatus === 'function') {
          options.onClearSessionStatus(sessionId);
        }
      } else if (actionId.startsWith('__ag_cm_status__:')) {
        const stKey = actionId.slice('__ag_cm_status__:'.length);
        if (stKey && typeof options.onSetSessionStatus === 'function') {
          options.onSetSessionStatus(sessionId, stKey);
        }
      }
    }

    function stageCompatNativeMenu(rowHit, x, y) {
      const stageFn = typeof options.onStageNativeContextMenu === 'function'
        ? options.onStageNativeContextMenu
        : win?.contextMeterAPI?.stageNativeContextMenu;
      if (typeof stageFn !== 'function') return;
      try {
        stageFn({
          sessionId: rowHit.sessionId,
          sessionTitle: rowHit.sessionTitle,
          x: x || 0,
          y: y || 0,
          items: buildNativeCompatMenuItems(rowHit.sessionId)
        });
      } catch { }
    }

    function buildStatusSubmenu({ sessionId, lang, theme, copy, anchorRect, onAfterAction }) {
      const statusOrder = (typeof AGStatusPill !== 'undefined' && Array.isArray(AGStatusPill.STATUS_ORDER))
        ? AGStatusPill.STATUS_ORDER
        : ['draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'];
      const currentStatus = typeof options.getSessionStatus === 'function' ? options.getSessionStatus(sessionId) : null;

      const submenu = doc.createElement('div');
      submenu.className = 'ag-cm-submenu';
      submenu.setAttribute('role', 'menu');
      submenu.setAttribute('data-theme', theme);
      submenu.setAttribute('data-testid', 'ag-sidebar-status-submenu');

      for (const stKey of statusOrder) {
        const stBtn = doc.createElement('button');
        stBtn.type = 'button';
        stBtn.className = 'ag-cm-item ag-status-pill-scope';
        stBtn.setAttribute('role', 'menuitemradio');
        stBtn.setAttribute('data-status', stKey);
        stBtn.setAttribute('data-theme', theme);
        stBtn.setAttribute('data-animated', 'true');
        stBtn.setAttribute('data-status-option', stKey);
        stBtn.setAttribute('aria-selected', currentStatus === stKey ? 'true' : 'false');

        const ico = doc.createElement('span');
        ico.className = 'ag-cm-item-icon';
        ico.innerHTML = (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.buildFaceSvgInner === 'function')
          ? AGStatusPill.buildFaceSvgInner(14)
          : '';

        const lbl = doc.createElement('span');
        lbl.className = 'ag-cm-item-label';
        lbl.textContent = (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function')
          ? AGStatusPill.getStatusLabel(stKey, lang)
          : stKey;

        const chk = doc.createElement('span');
        chk.className = 'ag-cm-check';
        chk.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg>';

        stBtn.appendChild(ico);
        stBtn.appendChild(lbl);
        stBtn.appendChild(chk);
        stBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(submenu, stBtn, true));
        stBtn.addEventListener('click', () => {
          closeMenu();
          if (typeof onAfterAction === 'function') onAfterAction();
          if (typeof options.onSetSessionStatus === 'function') {
            options.onSetSessionStatus(sessionId, stKey);
          }
        });
        submenu.appendChild(stBtn);
      }

      const subSep = doc.createElement('div');
      subSep.className = 'ag-cm-sep';
      submenu.appendChild(subSep);

      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ag-cm-item is-danger';
      clearBtn.setAttribute('role', 'menuitem');
      clearBtn.setAttribute('data-testid', 'ag-cm-clear-status');
      clearBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></span><span class="ag-cm-item-label"></span>`;
      clearBtn.querySelector('.ag-cm-item-label').textContent = copy.clearStatus;
      clearBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(submenu, clearBtn, true));
      clearBtn.addEventListener('click', () => {
        closeMenu();
        if (typeof onAfterAction === 'function') onAfterAction();
        if (typeof options.onClearSessionStatus === 'function') {
          options.onClearSessionStatus(sessionId);
        }
      });
      submenu.appendChild(clearBtn);

      const subPos = computeSubmenuPlacement(anchorRect, 196, 340, win, 8);
      applyMenuPlacement(submenu, subPos);
      return submenu;
    }

    function showSidebarSessionMenu({ x, y, row, sessionId, sessionTitle }) {
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const theme = getThemeNow();
      const sr = createHostShadow();
      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', theme);
      menu.setAttribute('data-testid', 'ag-sidebar-session-context-menu');

      let submenu = null;
      let submenuCloseTimer = null;
      const cancelSubmenuClose = () => {
        if (submenuCloseTimer) {
          clearTimeout(submenuCloseTimer);
          submenuCloseTimer = null;
        }
      };
      const closeSubmenu = () => {
        cancelSubmenuClose();
        if (submenu) {
          try { submenu.remove(); } catch { }
          submenu = null;
        }
        activeSubmenuEl = null;
        activeSubmenuIndex = -1;
      };
      const scheduleSubmenuClose = () => {
        cancelSubmenuClose();
        submenuCloseTimer = setTimeout(() => {
          submenuCloseTimer = null;
          closeSubmenu();
        }, 140);
      };
      const openSubmenu = (openOpts = {}) => {
        cancelSubmenuClose();
        if (!submenu) {
          const mRect = menu.getBoundingClientRect
            ? menu.getBoundingClientRect()
            : { right: pos.left + 200, left: pos.left, top: pos.top, bottom: pos.top + 36 };
          submenu = buildStatusSubmenu({ sessionId, lang, theme, copy, anchorRect: mRect });
          submenu.addEventListener('mouseenter', cancelSubmenuClose);
          submenu.addEventListener('mouseleave', scheduleSubmenuClose);
          sr.appendChild(submenu);
          const subDims = measureMenuDimensions(submenu, 196, 340);
          applyMenuPlacement(submenu, computeSubmenuPlacement(mRect, subDims.width, subDims.height, win, 8));
        }
        activeSubmenuEl = submenu;
        if (openOpts && openOpts.focusFirst) {
          const subItems = getMenuItems(submenu);
          const selectedIdx = subItems.findIndex((it) => it.getAttribute?.('aria-selected') === 'true');
          setFocusedMenuItem(submenu, selectedIdx >= 0 ? selectedIdx : 0, true);
        }
      };

      const statusTrigger = doc.createElement('button');
      statusTrigger.type = 'button';
      statusTrigger.className = 'ag-cm-item';
      statusTrigger.setAttribute('role', 'menuitem');
      statusTrigger.setAttribute('aria-haspopup', 'menu');
      statusTrigger.setAttribute('data-testid', 'ag-cm-set-status-trigger');
      statusTrigger.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9 14c.8 1 2 1.5 3 1.5s2.2-.5 3-1.5" stroke-linecap="round"/><circle cx="9.2" cy="10" r="1" fill="currentColor"/><circle cx="14.8" cy="10" r="1" fill="currentColor"/></svg></span><span class="ag-cm-item-label"></span><span class="ag-cm-item-arrow">›</span>`;
      statusTrigger.querySelector('.ag-cm-item-label').textContent = copy.setStatus;
      statusTrigger.addEventListener('mouseenter', () => {
        syncMenuHoverIndex(menu, statusTrigger, false);
        openSubmenu();
      });
      statusTrigger.addEventListener('mouseleave', scheduleSubmenuClose);
      statusTrigger.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        openSubmenu({ focusFirst: false });
      });

      const exportBtn = doc.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'ag-cm-item';
      exportBtn.setAttribute('role', 'menuitem');
      exportBtn.setAttribute('data-testid', 'ag-cm-export-session');
      exportBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></span><span class="ag-cm-item-label"></span>`;
      exportBtn.querySelector('.ag-cm-item-label').textContent = copy.exportSession;
      exportBtn.addEventListener('mouseenter', () => {
        syncMenuHoverIndex(menu, exportBtn, false);
        closeSubmenu();
      });
      exportBtn.addEventListener('click', () => {
        closeMenu();
        if (typeof options.onExportSession === 'function') {
          options.onExportSession({ sessionId, sessionTitle });
        }
      });

      menu.appendChild(statusTrigger);
      menu.appendChild(exportBtn);

      const kebabBtn = row?.querySelector?.('button[data-testid="conversation-kebab"]');
      if (kebabBtn) {
        const sep = doc.createElement('div');
        sep.className = 'ag-cm-sep';
        menu.appendChild(sep);

        const moreBtn = doc.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'ag-cm-item';
        moreBtn.setAttribute('role', 'menuitem');
        moreBtn.setAttribute('data-testid', 'ag-cm-native-more');
        moreBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></span><span class="ag-cm-item-label"></span>`;
        moreBtn.querySelector('.ag-cm-item-label').textContent = copy.nativeMoreOptions;
        moreBtn.addEventListener('mouseenter', () => {
          syncMenuHoverIndex(menu, moreBtn, false);
          closeSubmenu();
        });
        moreBtn.addEventListener('click', () => {
          closeMenu();
          try { kebabBtn.click(); } catch { }
        });
        menu.appendChild(moreBtn);
      }

      sr.appendChild(menu);
      activeMenuEl = menu;
      activeMenuIndex = -1;
      activeSubmenuOpenFn = openSubmenu;
      activeSubmenuCloseFn = closeSubmenu;
      activeSubmenuTriggerEl = statusTrigger;
      const dims = measureMenuDimensions(menu, 210, 128);
      const pos = computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      applyMenuPlacement(menu, pos);
    }

    function handleContextMenu(ev) {
      if (!started || !ev) return;

      // 1. 左侧会话列表行右键（增强模式 / 兼容模式 / 原始模式）
      const rowHit = extractSidebarRowFromEvent(ev.target);
      if (rowHit) {
        if (sidebarContextMenuMode === 'native') {
          return;
        }
        const isFilterResultRow = rowHit.row?.getAttribute?.('data-ag-sb-result-row') === 'true';
        if (sidebarContextMenuMode === 'compat' && !isFilterResultRow && isNativeContextMenuCompatSupported(win, options)) {
          closeMenu();
          stageCompatNativeMenu(rowHit, ev.clientX || 0, ev.clientY || 0);
          return;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        showSidebarSessionMenu({
          x: ev.clientX || 0,
          y: ev.clientY || 0,
          row: rowHit.row,
          sessionId: rowHit.sessionId,
          sessionTitle: rowHit.sessionTitle
        });
        return;
      }

      // 2. 对话区本地文件链接右键（在资源管理器/Finder 中显示 + 复制路径）
      if (fileLinkContextMenuEnabled) {
        const fileHit = extractLocalFileTargetFromEvent(ev.target);
        if (fileHit) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          showFileMenu({
            x: ev.clientX || 0,
            y: ev.clientY || 0,
            rawUri: fileHit.rawUri
          });
          return;
        }
      }
      // 其它区域不拦截，保持宿主原样
    }

    function start() {
      if (started || !doc) return;
      started = true;
      try { doc.addEventListener('contextmenu', handleContextMenu, true); } catch { }
      const subFn = typeof options.onSubscribeNativeContextMenuAction === 'function'
        ? options.onSubscribeNativeContextMenuAction
        : win?.contextMeterAPI?.onNativeContextMenuAction;
      if (typeof subFn === 'function') {
        try { unsubNativeMenuAction = subFn(handleNativeCompatMenuAction); } catch { }
      }
    }

    function setConfig(patch = {}) {
      if (typeof patch.fileLinkContextMenuEnabled === 'boolean') {
        fileLinkContextMenuEnabled = patch.fileLinkContextMenuEnabled;
      }
      if (typeof patch.sidebarContextMenuMode === 'string') {
        sidebarContextMenuMode = normalizeSidebarContextMenuMode(patch.sidebarContextMenuMode);
      } else if (typeof patch.sidebarContextMenuEnabled === 'boolean') {
        sidebarContextMenuMode = patch.sidebarContextMenuEnabled ? 'enhanced' : 'native';
      }
    }

    function setLang(nextLang) {
      if (nextLang) currentLang = String(nextLang);
    }

    function setTheme(nextTheme) {
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
      }
    }

    function dispose() {
      if (doc && started) {
        try { doc.removeEventListener('contextmenu', handleContextMenu, true); } catch { }
      }
      if (typeof unsubNativeMenuAction === 'function') {
        try { unsubNativeMenuAction(); } catch { }
        unsubNativeMenuAction = null;
      }
      started = false;
      closeMenu();
    }

    return {
      start,
      setConfig,
      setLang,
      setTheme,
      closeMenu,
      dispose,
      getSidebarContextMenuMode: () => sidebarContextMenuMode,
      isMenuOpen: () => Boolean(menuHost && menuHost.isConnected),
      getMenuHost: () => menuHost
    };
  }

  const exported = {
    CONTEXT_MENU_I18N,
    SIDEBAR_CONTEXT_MENU_MODES,
    normalizeSidebarContextMenuMode,
    isNativeContextMenuCompatSupported,
    getMenuCopy,
    decodeLocalPathForCopy,
    looksLikeLocalPathString,
    extractLocalFileTargetFromEvent,
    extractSidebarRowFromEvent,
    computeMenuPlacement,
    computeSubmenuPlacement,
    buildMenuCss,
    createContextMenuHub
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGContextMenuHub = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
