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
  const NATIVE_MENU_SELECTOR = '[role="menu"], [data-radix-menu-content]';
  const COMPAT_STYLE_ID = 'ag-cm-compat-style';
  const SIDEBAR_CONTEXT_MENU_MODES = Object.freeze(['enhanced', 'compat', 'native']);
  const VALID_SIDEBAR_CONTEXT_MENU_MODES = new Set(SIDEBAR_CONTEXT_MENU_MODES);

  function normalizeSidebarContextMenuMode(raw, fallbackEnabled = true) {
    if (typeof raw === 'string') {
      const v = raw.trim().toLowerCase();
      if (VALID_SIDEBAR_CONTEXT_MENU_MODES.has(v)) return v;
    }
    return fallbackEnabled === false ? 'native' : 'enhanced';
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
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      * { box-sizing: border-box; }
      ${sharedTokens}
      ${sharedAnims}
      .ag-cm-menu, .ag-cm-submenu {
        position: fixed;
        min-width: 196px;
        padding: 5px;
        border-radius: 11px;
        background: #1d1e23;
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
        color: #f4f4f6;
        pointer-events: auto;
        user-select: none;
        animation: agCmIn 120ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .ag-cm-menu[data-theme="light"], .ag-cm-submenu[data-theme="light"] {
        background: #ffffff;
        border-color: rgba(15, 23, 42, 0.12);
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.08);
        color: #18181b;
      }
      .ag-cm-item {
        display: flex; align-items: center; gap: 8px; width: 100%;
        padding: 6px 9px; border: 0; border-radius: 7px;
        background: transparent; color: inherit; cursor: pointer;
        font-family: inherit; font-size: 12.5px; font-weight: 500; text-align: left;
        transition: background-color 110ms ease;
      }
      .ag-cm-item:hover, .ag-cm-item.is-active { background: rgba(255, 255, 255, 0.09); }
      .ag-cm-menu[data-theme="light"] .ag-cm-item:hover,
      .ag-cm-menu[data-theme="light"] .ag-cm-item.is-active,
      .ag-cm-submenu[data-theme="light"] .ag-cm-item:hover { background: rgba(15, 23, 42, 0.06); }
      .ag-cm-item[aria-selected="true"] { background: rgba(59, 130, 246, 0.16); font-weight: 600; }
      .ag-cm-item-icon {
        width: 15px; height: 15px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; opacity: 0.85;
      }
      .ag-cm-item-label { flex: 1; white-space: nowrap; }
      .ag-cm-item-arrow { opacity: 0.6; font-size: 11px; margin-left: 8px; }
      .ag-cm-check { width: 14px; height: 14px; opacity: 0; color: #60a5fa; flex-shrink: 0; }
      .ag-cm-submenu[data-theme="light"] .ag-cm-check { color: #2563eb; }
      .ag-cm-item[aria-selected="true"] .ag-cm-check { opacity: 1; }
      .ag-cm-sep { height: 1px; margin: 4px 5px; background: rgba(255, 255, 255, 0.09); }
      .ag-cm-menu[data-theme="light"] .ag-cm-sep,
      .ag-cm-submenu[data-theme="light"] .ag-cm-sep { background: rgba(15, 23, 42, 0.09); }
      .ag-cm-item.is-danger { color: #f87171; }
      .ag-cm-submenu[data-theme="light"] .ag-cm-item.is-danger { color: #dc2626; }
      @keyframes agCmIn {
        from { opacity: 0; transform: translateY(-3px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
    `;
  }

  function buildCompatNativeStyleCss() {
    return `
      .ag-cm-compat-group {
        display: flex;
        flex-direction: column;
        padding-top: 2px;
      }
      .ag-cm-compat-sep {
        height: 1px;
        margin: 4px 6px;
        background: rgba(128, 128, 140, 0.24);
      }
      .ag-cm-compat-item {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 6px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 500;
        line-height: 1.3;
        text-align: left;
        user-select: none;
        transition: background-color 110ms ease;
      }
      .ag-cm-compat-item:hover,
      .ag-cm-compat-item:focus-visible {
        background: rgba(128, 128, 140, 0.16);
        outline: none;
      }
      .ag-cm-compat-item-icon {
        width: 15px;
        height: 15px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        opacity: 0.85;
      }
      .ag-cm-compat-item-label {
        flex: 1;
        white-space: nowrap;
      }
      .ag-cm-compat-item-arrow {
        opacity: 0.6;
        font-size: 11px;
        margin-left: 8px;
      }
    `;
  }

  function clampPosition(x, y, width, height, win) {
    const vw = win?.innerWidth || 1280;
    const vh = win?.innerHeight || 800;
    const left = Math.max(8, Math.min(Math.round(x), vw - width - 8));
    const top = Math.max(8, Math.min(Math.round(y), vh - height - 8));
    return { left, top };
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
    let closeListenersBound = false;
    let compatObserver = null;
    let compatTimer = null;
    let compatMenuCleanup = null;
    let activeCompatTrigger = null;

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

    function onGlobalPointerDown(ev) {
      if (!menuHost) return;
      const pathArr = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      if (pathArr.includes(menuHost)) return;
      if (activeCompatTrigger && pathArr.includes(activeCompatTrigger)) return;
      closeMenu();
    }

    function onGlobalKeyDown(ev) {
      if (ev.key === 'Escape' && menuHost) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu();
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

    function closeMenu() {
      unbindCloseListeners();
      if (menuHost) {
        try { menuHost.remove(); } catch { }
        menuHost = null;
      }
    }

    function createHostShadow() {
      closeMenu();
      menuHost = doc.createElement('div');
      menuHost.id = 'ag-context-menu-hub-host';
      menuHost.setAttribute('data-ag-ws-owned', 'true');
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

      menu.appendChild(revealBtn);
      menu.appendChild(copyBtn);
      sr.appendChild(menu);

      const pos = clampPosition(x, y, 224, 86, win);
      menu.style.left = `${pos.left}px`;
      menu.style.top = `${pos.top}px`;
    }

    function cancelCompatWatcher() {
      if (compatTimer != null) {
        try { clearTimeout(compatTimer); } catch { }
        compatTimer = null;
      }
      if (compatObserver) {
        try { compatObserver.disconnect(); } catch { }
        compatObserver = null;
      }
      if (compatMenuCleanup) {
        try { compatMenuCleanup(); } catch { }
        compatMenuCleanup = null;
      }
      activeCompatTrigger = null;
    }

    function ensureCompatStyleInjected() {
      if (!doc || !doc.head || doc.getElementById?.(COMPAT_STYLE_ID)) return;
      const styleEl = doc.createElement('style');
      styleEl.id = COMPAT_STYLE_ID;
      styleEl.textContent = buildCompatNativeStyleCss();
      doc.head.appendChild(styleEl);
    }

    function dismissNativeMenu(nativeMenu) {
      try {
        const KeyEv = win?.KeyboardEvent || (typeof KeyboardEvent !== 'undefined' ? KeyboardEvent : null);
        if (KeyEv && doc?.dispatchEvent) {
          doc.dispatchEvent(new KeyEv('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        }
      } catch { }
      try {
        if (nativeMenu?.isConnected && typeof nativeMenu.blur === 'function') {
          nativeMenu.blur();
        }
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
      clearBtn.addEventListener('click', () => {
        closeMenu();
        if (typeof onAfterAction === 'function') onAfterAction();
        if (typeof options.onClearSessionStatus === 'function') {
          options.onClearSessionStatus(sessionId);
        }
      });
      submenu.appendChild(clearBtn);

      const vw = win?.innerWidth || 1280;
      const subW = 196;
      const subH = 340;
      const subX = (anchorRect.right + subW + 10 <= vw) ? anchorRect.right + 4 : Math.max(8, anchorRect.left - subW - 4);
      const subPos = clampPosition(subX, anchorRect.top, subW, subH, win);
      submenu.style.left = `${subPos.left}px`;
      submenu.style.top = `${subPos.top}px`;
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
      const openSubmenu = () => {
        if (submenu) return;
        const mRect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { right: pos.left + 200, left: pos.left, top: pos.top };
        submenu = buildStatusSubmenu({ sessionId, lang, theme, copy, anchorRect: mRect });
        sr.appendChild(submenu);
      };

      const closeSubmenu = () => {
        if (submenu) {
          try { submenu.remove(); } catch { }
          submenu = null;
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
      statusTrigger.addEventListener('mouseenter', openSubmenu);
      statusTrigger.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        if (submenu) closeSubmenu();
        else openSubmenu();
      });

      const exportBtn = doc.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'ag-cm-item';
      exportBtn.setAttribute('role', 'menuitem');
      exportBtn.setAttribute('data-testid', 'ag-cm-export-session');
      exportBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></span><span class="ag-cm-item-label"></span>`;
      exportBtn.querySelector('.ag-cm-item-label').textContent = copy.exportSession;
      exportBtn.addEventListener('mouseenter', closeSubmenu);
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
        moreBtn.addEventListener('mouseenter', closeSubmenu);
        moreBtn.addEventListener('click', () => {
          closeMenu();
          try { kebabBtn.click(); } catch { }
        });
        menu.appendChild(moreBtn);
      }

      sr.appendChild(menu);
      const pos = clampPosition(x, y, 210, 128, win);
      menu.style.left = `${pos.left}px`;
      menu.style.top = `${pos.top}px`;
    }

    function injectCompatItemsIntoNativeMenu(nativeMenu, { sessionId, sessionTitle }) {
      if (!nativeMenu || !doc) return false;
      if (nativeMenu.querySelector?.('[data-ag-cm-compat-injected="true"]')) return true;

      ensureCompatStyleInjected();
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const theme = getThemeNow();

      const group = doc.createElement('div');
      group.className = 'ag-cm-compat-group';
      group.setAttribute('data-ag-cm-compat-injected', 'true');
      group.setAttribute('data-ag-ws-owned', 'true');

      const sep = doc.createElement('div');
      sep.className = 'ag-cm-compat-sep';
      sep.setAttribute('role', 'separator');

      const openCompatSubmenu = (triggerEl) => {
        if (menuHost && activeCompatTrigger === triggerEl) return;
        const sr = createHostShadow();
        activeCompatTrigger = triggerEl;
        const mRect = nativeMenu.getBoundingClientRect
          ? nativeMenu.getBoundingClientRect()
          : { left: 200, right: 400, top: 120 };
        const tRect = triggerEl.getBoundingClientRect ? triggerEl.getBoundingClientRect() : mRect;
        const anchorRect = { left: mRect.left, right: mRect.right, top: tRect.top || mRect.top };
        const submenu = buildStatusSubmenu({
          sessionId,
          lang,
          theme,
          copy,
          anchorRect,
          onAfterAction: () => {
            activeCompatTrigger = null;
            dismissNativeMenu(nativeMenu);
          }
        });
        sr.appendChild(submenu);
      };

      const statusTrigger = doc.createElement('button');
      statusTrigger.type = 'button';
      statusTrigger.className = 'ag-cm-compat-item';
      statusTrigger.setAttribute('role', 'menuitem');
      statusTrigger.setAttribute('aria-haspopup', 'menu');
      statusTrigger.setAttribute('data-testid', 'ag-cm-compat-set-status');
      statusTrigger.innerHTML = `<span class="ag-cm-compat-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9 14c.8 1 2 1.5 3 1.5s2.2-.5 3-1.5" stroke-linecap="round"/><circle cx="9.2" cy="10" r="1" fill="currentColor"/><circle cx="14.8" cy="10" r="1" fill="currentColor"/></svg></span><span class="ag-cm-compat-item-label"></span><span class="ag-cm-compat-item-arrow">›</span>`;
      statusTrigger.querySelector('.ag-cm-compat-item-label').textContent = copy.setStatus;
      statusTrigger.addEventListener('mouseenter', () => openCompatSubmenu(statusTrigger));
      statusTrigger.addEventListener('click', (ev) => {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (menuHost && activeCompatTrigger === statusTrigger) {
          closeMenu();
          activeCompatTrigger = null;
        } else {
          openCompatSubmenu(statusTrigger);
        }
      });

      const exportBtn = doc.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'ag-cm-compat-item';
      exportBtn.setAttribute('role', 'menuitem');
      exportBtn.setAttribute('data-testid', 'ag-cm-compat-export-session');
      exportBtn.innerHTML = `<span class="ag-cm-compat-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></span><span class="ag-cm-compat-item-label"></span>`;
      exportBtn.querySelector('.ag-cm-compat-item-label').textContent = copy.exportSession;
      exportBtn.addEventListener('mouseenter', () => {
        if (menuHost) {
          closeMenu();
          activeCompatTrigger = null;
        }
      });
      exportBtn.addEventListener('click', (ev) => {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu();
        activeCompatTrigger = null;
        dismissNativeMenu(nativeMenu);
        if (typeof options.onExportSession === 'function') {
          options.onExportSession({ sessionId, sessionTitle });
        }
      });

      group.appendChild(sep);
      group.appendChild(statusTrigger);
      group.appendChild(exportBtn);
      nativeMenu.appendChild(group);

      // 宿主原生菜单关闭或移入其他原生项时自动收起状态子菜单
      const onNativeHover = (ev) => {
        const t = ev?.target;
        if (!t || !group.contains?.(t)) {
          if (menuHost) {
            closeMenu();
            activeCompatTrigger = null;
          }
        }
      };
      nativeMenu.addEventListener?.('mouseover', onNativeHover);
      const RemovalObserverCtor = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      let removalObs = null;
      if (RemovalObserverCtor && (doc.body || doc.documentElement)) {
        removalObs = new RemovalObserverCtor(() => {
          if (!nativeMenu.isConnected) {
            closeMenu();
            if (compatMenuCleanup) {
              const fn = compatMenuCleanup;
              compatMenuCleanup = null;
              fn();
            }
          }
        });
        try { removalObs.observe(doc.body || doc.documentElement, { childList: true, subtree: true }); } catch { }
      }
      compatMenuCleanup = () => {
        try { nativeMenu.removeEventListener?.('mouseover', onNativeHover); } catch { }
        try { removalObs?.disconnect?.(); } catch { }
        activeCompatTrigger = null;
      };
      return true;
    }

    function scheduleCompatNativeMenuAugment(rowHit) {
      cancelCompatWatcher();
      closeMenu();
      if (!doc) return;

      const preExisting = typeof WeakSet === 'function' ? new WeakSet() : null;
      if (preExisting && typeof doc.querySelectorAll === 'function') {
        try {
          for (const existing of doc.querySelectorAll(NATIVE_MENU_SELECTOR)) {
            if (!existing.closest?.('[data-ag-ws-owned="true"]')) {
              preExisting.add(existing);
            }
          }
        } catch { }
      }

      const findCandidateMenu = () => {
        if (typeof doc.querySelectorAll !== 'function') return null;
        let nodes = [];
        try { nodes = Array.from(doc.querySelectorAll(NATIVE_MENU_SELECTOR)); } catch { return null; }
        for (let i = nodes.length - 1; i >= 0; i--) {
          const el = nodes[i];
          if (!el || el.closest?.('[data-ag-ws-owned="true"]')) continue;
          if (preExisting && preExisting.has(el)) continue;
          if (el.querySelector?.('[data-ag-cm-compat-injected="true"]')) continue;
          if (typeof el.getBoundingClientRect === 'function') {
            const r = el.getBoundingClientRect();
            if (r && r.width === 0 && r.height === 0) continue;
          }
          return el;
        }
        return null;
      };

      const tryInject = () => {
        const candidate = findCandidateMenu();
        if (!candidate) return false;
        if (compatTimer != null) {
          try { clearTimeout(compatTimer); } catch { }
          compatTimer = null;
        }
        if (compatObserver) {
          try { compatObserver.disconnect(); } catch { }
          compatObserver = null;
        }
        return injectCompatItemsIntoNativeMenu(candidate, rowHit);
      };

      if (tryInject()) return;

      const ObserverCtor = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      const observeRoot = doc.body || doc.documentElement;
      if (ObserverCtor && observeRoot) {
        compatObserver = new ObserverCtor(() => {
          tryInject();
        });
        try {
          compatObserver.observe(observeRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'hidden', 'style'] });
        } catch { }
      }

      compatTimer = setTimeout(() => {
        tryInject();
        if (compatObserver) {
          try { compatObserver.disconnect(); } catch { }
          compatObserver = null;
        }
        compatTimer = null;
      }, 600);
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
        if (sidebarContextMenuMode === 'compat' && !isFilterResultRow) {
          scheduleCompatNativeMenuAugment(rowHit);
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
    }

    function setConfig(patch = {}) {
      if (typeof patch.fileLinkContextMenuEnabled === 'boolean') {
        fileLinkContextMenuEnabled = patch.fileLinkContextMenuEnabled;
      }
      if (typeof patch.sidebarContextMenuMode === 'string') {
        sidebarContextMenuMode = normalizeSidebarContextMenuMode(patch.sidebarContextMenuMode);
        if (sidebarContextMenuMode !== 'compat') cancelCompatWatcher();
      } else if (typeof patch.sidebarContextMenuEnabled === 'boolean') {
        sidebarContextMenuMode = patch.sidebarContextMenuEnabled ? 'enhanced' : 'native';
        cancelCompatWatcher();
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
      started = false;
      cancelCompatWatcher();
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
    getMenuCopy,
    decodeLocalPathForCopy,
    looksLikeLocalPathString,
    extractLocalFileTargetFromEvent,
    extractSidebarRowFromEvent,
    createContextMenuHub
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGContextMenuHub = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
