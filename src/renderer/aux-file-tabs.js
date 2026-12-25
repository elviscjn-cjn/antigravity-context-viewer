(function (rootScope) {
  'use strict';

  const MAX_OPEN_TABS = 12;
  const HTML_SOURCE_SLICE_LIMIT = 64 * 1024;
  const HTML_EXT_RE = /\.(?:html|htm)$/i;
  const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|og[gv])$/i;
  const NATIVE_PASSTHROUGH_EXT_RE = /\.(?:md|markdown|mdx|pdf)$/i;
  const AUX_FILE_TABS_STYLE_ID = 'ag-aux-file-tabs-strip-style';
  const AUX_FILE_TABS_STRIP_CSS = `
    .ag-aux-file-tab-wrap {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      max-width: 196px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-aux-file-tab-wrap[data-ag-aux-file-tab-active="true"] {
      border-color: var(--ag-host-accent-border, #60a5fa);
      background: var(--ag-host-accent-soft-bg, rgba(59, 130, 246, 0.18));
    }
    .ag-aux-file-tab-wrap:not([data-ag-aux-file-tab-active="true"]):hover {
      background: var(--ag-panel-row-bg, rgba(128, 128, 128, 0.12));
    }
    .ag-aux-file-tab-activate {
      display: inline-flex;
      align-items: center;
      min-width: 0;
      max-width: 158px;
      padding: 4px 4px 4px 8px;
      border: 0;
      border-radius: 6px 0 0 6px;
      background: transparent;
      color: var(--ag-host-fg-secondary, inherit);
      font-size: 12px;
      line-height: 1.3;
      cursor: pointer;
      outline: none;
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }
    .ag-aux-file-tab-wrap[data-ag-aux-file-tab-active="true"] .ag-aux-file-tab-activate {
      color: var(--ag-host-accent-on-soft, inherit);
    }
    .ag-aux-file-tab-activate:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, #60a5fa);
      outline-offset: -2px;
      border-radius: 6px;
    }
    .ag-aux-file-tab-activate:active {
      opacity: 0.82;
      transform: scale(0.98);
    }
    .ag-aux-file-tab-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      min-width: 20px;
      height: 20px;
      margin-right: 3px;
      padding: 0 4px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--ag-host-fg-secondary, inherit);
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      outline: none;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      transition: background-color 110ms ease, color 110ms ease, transform 90ms ease;
    }
    .ag-aux-file-tab-close:hover {
      background: var(--ag-panel-row-bg, rgba(128, 128, 128, 0.22));
      color: var(--ag-host-fg, inherit);
    }
    .ag-aux-file-tab-close:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, #60a5fa);
      outline-offset: 1px;
      background: var(--ag-host-accent-soft-bg, rgba(59, 130, 246, 0.22));
      color: var(--ag-host-fg, inherit);
    }
    .ag-aux-file-tab-close:active {
      background: var(--ag-host-accent-soft-bg, rgba(59, 130, 246, 0.32));
      transform: scale(0.92);
    }
  `;

  const FORBIDDEN_SANDBOX_FLAGS = Object.freeze([
    'allow-same-origin',
    'allow-top-navigation',
    'allow-popups-to-escape-sandbox',
    'allow-modals'
  ]);

  const AUX_FILE_TABS_I18N = {
    'zh-CN': {
      tabLimitReached: '最多同时打开 12 个侧栏文件标签页，请先关闭部分标签',
      modeRender: '渲染预览',
      modeSource: '源码',
      scriptsOff: '静态沙箱',
      scriptsOn: '已启用隔离脚本',
      toggleScripts: '启用页面脚本',
      disableScripts: '切回静态沙箱',
      openBrowser: '外部浏览器打开',
      saveBtn: '保存',
      savingBtn: '保存中…',
      savedToast: '已保存文件',
      reloadBtn: '重新加载',
      conflictMsg: '文件已在外部被更新，未覆盖',
      forceSaveBtn: '仍覆盖保存',
      unsavedConfirm: '此文件有未保存的更改，确定关闭标签页？',
      readOnlyLarge: '文件超过 1 MiB，已切换为只读截断预览',
      htmlRiskBanner: '检测到大体积或压缩单行 HTML，为防卡死仅展示前 64 KiB 只读切片',
      htmlSpaBanner: '此 HTML 依赖页面脚本渲染，当前静态沙箱已拦截脚本，请点击启用页面脚本或外部浏览器打开',
      binaryCardTitle: '二进制文件预览',
      openDefault: '默认应用打开',
      openWith: '选择打开方式',
      revealFolder: '在文件夹中显示',
      openLightbox: '增强灯箱预览',
      fileDeletedHint: '该文件已被删除或移至回收站',
      loadFailed: '读取文件失败',
      readOnlyOutsideHint: '工作区外本地文件（只读预览）',
      saveFailed: '保存文件失败',
      closeTabAria: '关闭标签页',
      noSidePanelHint: '请先展开右侧辅助面板后再打开侧栏文件标签页',
      linesLabel: '行'
    },
    'zh-TW': {
      tabLimitReached: '最多同時開啟 12 個側欄檔案分頁，請先關閉部分分頁',
      modeRender: '渲染預覽',
      modeSource: '原始碼',
      scriptsOff: '靜態沙箱',
      scriptsOn: '已啟用隔離腳本',
      toggleScripts: '啟用頁面腳本',
      disableScripts: '切回靜態沙箱',
      openBrowser: '外部瀏覽器開啟',
      saveBtn: '儲存',
      savingBtn: '儲存中…',
      savedToast: '已儲存檔案',
      reloadBtn: '重新載入',
      conflictMsg: '檔案已在外部更新，未覆寫',
      forceSaveBtn: '仍覆寫儲存',
      unsavedConfirm: '此檔案有尚未儲存的變更，確定關閉分頁？',
      readOnlyLarge: '檔案超過 1 MiB，已切換為唯讀截斷預覽',
      htmlRiskBanner: '偵測到大體積或壓縮單行 HTML，為防卡死僅顯示前 64 KiB 唯讀切片',
      htmlSpaBanner: '此 HTML 依賴頁面腳本渲染，目前靜態沙箱已攔截腳本，請點擊啟用頁面腳本或外部瀏覽器開啟',
      binaryCardTitle: '二進位檔案預覽',
      openDefault: '預設應用程式開啟',
      openWith: '選擇開啟方式',
      revealFolder: '在資料夾中顯示',
      openLightbox: '增強燈箱預覽',
      fileDeletedHint: '該檔案已被刪除或移至資源回收筒',
      loadFailed: '讀取檔案失敗',
      readOnlyOutsideHint: '工作區外本機檔案（唯讀預覽）',
      saveFailed: '儲存檔案失敗',
      closeTabAria: '關閉分頁',
      noSidePanelHint: '請先展開右側輔助面板後再開啟側欄檔案分頁',
      linesLabel: '行'
    },
    en: {
      tabLimitReached: 'Up to 12 sidebar file tabs can be open at once; close one first',
      modeRender: 'Preview',
      modeSource: 'Source',
      scriptsOff: 'Static sandbox',
      scriptsOn: 'Isolated scripts on',
      toggleScripts: 'Enable scripts',
      disableScripts: 'Back to static',
      openBrowser: 'Open in browser',
      saveBtn: 'Save',
      savingBtn: 'Saving…',
      savedToast: 'File saved',
      reloadBtn: 'Reload',
      conflictMsg: 'File changed externally; save blocked to prevent overwrite',
      forceSaveBtn: 'Overwrite anyway',
      unsavedConfirm: 'This file has unsaved changes. Close tab anyway?',
      readOnlyLarge: 'File exceeds 1 MiB; opened in read-only truncated view',
      htmlRiskBanner: 'Large or minified HTML detected; showing first 64 KiB read-only slice to prevent freeze',
      htmlSpaBanner: 'This HTML page requires scripts to render; static sandbox blocked scripts. Click Enable scripts or Open in browser',
      binaryCardTitle: 'Binary file preview',
      openDefault: 'Open with default app',
      openWith: 'Open with...',
      revealFolder: 'Reveal in folder',
      openLightbox: 'Open in lightbox',
      fileDeletedHint: 'This file was deleted or moved to Trash',
      loadFailed: 'Failed to read file',
      readOnlyOutsideHint: 'Local file outside workspace (read-only preview)',
      saveFailed: 'Failed to save file',
      closeTabAria: 'Close tab',
      noSidePanelHint: 'Open the right side panel first to use sidebar file tabs',
      linesLabel: 'lines'
    }
  };

  function getCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, AUX_FILE_TABS_I18N, 'auxFileTabs');
    }
    return AUX_FILE_TABS_I18N[norm] || AUX_FILE_TABS_I18N.en;
  }

  function safeDecodePercentSegments(input) {
    try {
      return decodeURIComponent(input);
    } catch {
      return String(input || '').replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
        try { return decodeURIComponent(seq); } catch { return seq; }
      });
    }
  }

  function extractDisplayLocalPath(p) {
    let s = String(p || '').trim();
    if (/^file:\/\//i.test(s)) {
      try {
        s = safeDecodePercentSegments(new URL(s).pathname);
      } catch {
        s = safeDecodePercentSegments(s.replace(/^file:\/\/(?:localhost)?/i, '').split(/[?#]/)[0]);
      }
      if (/^\/[A-Za-z]:\//.test(s)) s = s.slice(1);
    }
    if (/^[A-Za-z]:[\\/]/.test(s)) {
      return s.replace(/\//g, '\\').replace(/\\+$/, '');
    }
    return s.replace(/\/+$/, '');
  }

  function isNativePassthroughFile(rawUriOrPath) {
    let s = String(rawUriOrPath || '').trim();
    if (!s) return false;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
      s = s.split(/[?#]/)[0];
      if (/^file:\/\//i.test(s)) {
        try {
          s = safeDecodePercentSegments(new URL(s).pathname);
        } catch {
          s = safeDecodePercentSegments(s.replace(/^file:\/\/(?:localhost)?/i, ''));
        }
      } else if (/%[0-9A-Fa-f]{2}/.test(s)) {
        s = safeDecodePercentSegments(s);
      }
      s = s.replace(/[\\/]+$/, '');
      return NATIVE_PASSTHROUGH_EXT_RE.test(s);
    }
    s = s.replace(/[\\/]+$/, '');
    if (/%[0-9A-Fa-f]{2}/.test(s)) s = safeDecodePercentSegments(s);
    const lastSep = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    const base = lastSep >= 0 ? s.slice(lastSep + 1) : s;
    if (!base) return false;
    const stripped = base.replace(/(\.[A-Za-z][A-Za-z0-9]{0,9})[?#].*$/, '$1');
    return NATIVE_PASSTHROUGH_EXT_RE.test(stripped);
  }

  function normalizePathKey(p) {
    const s = extractDisplayLocalPath(p);
    if (/^[A-Za-z]:[\\/]/.test(s)) {
      return s.toLowerCase();
    }
    return s;
  }

  function getSandboxAttr(allowScripts) {
    return allowScripts === true ? 'allow-scripts' : '';
  }

  function appendPreviewTicketScriptsParam(ticketUrl, allowScripts) {
    const raw = String(ticketUrl || '').trim();
    const scriptsVal = allowScripts === true ? '1' : '0';
    if (!raw) return '';
    try {
      const parsed = new URL(raw);
      parsed.searchParams.set('scripts', scriptsVal);
      return parsed.toString();
    } catch {
      const hashIdx = raw.indexOf('#');
      const base = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
      const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
      const sep = base.includes('?') ? '&' : '?';
      return `${base}${sep}scripts=${scriptsVal}${hash}`;
    }
  }

  function buildSafeHtmlSandboxSrcdoc(rawHtml, allowScripts = false) {
    const cspPolicy = allowScripts === true
      ? "default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none';"
      : "default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none';";
    const metaTag = `<meta http-equiv="Content-Security-Policy" content="${cspPolicy}">`;
    const html = String(rawHtml || '').replace(/^\ufeff/, '');
    const headOpenMatch = html.match(/^((?:\s*<!doctype\b[^>]*>)?\s*(?:<html\b[^>]*>\s*)?<head\b[^>]*>)/i);
    if (headOpenMatch) {
      return `${headOpenMatch[1]}${metaTag}${html.slice(headOpenMatch[1].length)}`;
    }
    const htmlOpenMatch = html.match(/^((?:\s*<!doctype\b[^>]*>)?\s*<html\b[^>]*>)/i);
    if (htmlOpenMatch) {
      return `${htmlOpenMatch[1]}<head>${metaTag}</head>${html.slice(htmlOpenMatch[1].length)}`;
    }
    const doctypeMatch = html.match(/^(\s*<!doctype\b[^>]*>)/i);
    if (doctypeMatch) {
      return `${doctypeMatch[1]}<head>${metaTag}</head>${html.slice(doctypeMatch[1].length)}`;
    }
    return `<!doctype html><html><head><meta charset="utf-8">${metaTag}</head><body>${html}</body></html>`;
  }

  function formatBytes(n) {
    const v = Number(n || 0);
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KiB`;
    return `${(v / (1024 * 1024)).toFixed(2)} MiB`;
  }

  function createAuxFileTabsController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);

    let enabled = options.enabled !== false;
    let disposed = false;
    let tabSeq = 0;
    const MAX_CONVERSATION_BUCKETS = 24;
    const tabsByConversation = new Map();
    let currentConvKey = '';
    let bodyHostEl = null;
    let bodyShadow = null;
    let currentStripEl = null;
    let currentBodyEl = null;
    let nativeStripClickListener = null;
    let panelCollapseObserver = null;
    let panelCollapseObservedEl = null;
    let editorRestoreRafId = 0;

    const cancelEditorRestoreRaf = () => {
      if (editorRestoreRafId) {
        try { win?.cancelAnimationFrame?.(editorRestoreRafId); } catch { }
        editorRestoreRafId = 0;
      }
    };

    const ensureStripStyle = () => {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(AUX_FILE_TABS_STYLE_ID) || null;
      if (st) {
        if (st.textContent !== AUX_FILE_TABS_STRIP_CSS) st.textContent = AUX_FILE_TABS_STRIP_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = AUX_FILE_TABS_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = AUX_FILE_TABS_STRIP_CSS;
      doc.head.appendChild(st);
    };

    const findTabById = (tabId) => {
      if (!tabId) return null;
      for (const bucket of tabsByConversation.values()) {
        const hit = bucket.tabs.find((t) => t.id === tabId);
        if (hit) return hit;
      }
      return null;
    };

    const captureEditorStateFromElement = (ta, tab) => {
      if (!ta || !tab) return;
      tab.scrollTop = Math.max(0, Number(ta.scrollTop) || 0);
      tab.scrollLeft = Math.max(0, Number(ta.scrollLeft) || 0);
      if (typeof ta.selectionStart === 'number' && Number.isFinite(ta.selectionStart)) {
        tab.selectionStart = ta.selectionStart;
      }
      if (typeof ta.selectionEnd === 'number' && Number.isFinite(ta.selectionEnd)) {
        tab.selectionEnd = ta.selectionEnd;
      }
      if (typeof ta.selectionDirection === 'string') {
        tab.selectionDirection = ta.selectionDirection;
      }
    };

    const captureActiveEditorViewState = (overrideTab = null) => {
      if (!bodyShadow) return;
      const ta = bodyShadow.querySelector?.('[data-testid="ag-aux-text-editor"]') || null;
      if (!ta) return;
      const renderedTabId = ta.getAttribute?.('data-ag-aux-editor-tab-id') || '';
      const tab = overrideTab || (renderedTabId ? findTabById(renderedTabId) : null);
      if (!tab || (renderedTabId && tab.id !== renderedTabId)) return;
      captureEditorStateFromElement(ta, tab);
    };

    const restoreEditorViewState = (ta, tab) => {
      if (!ta || !tab) return;
      cancelEditorRestoreRaf();
      const savedTop = Math.max(0, Number(tab.scrollTop) || 0);
      const savedLeft = Math.max(0, Number(tab.scrollLeft) || 0);
      const hasSel = typeof tab.selectionStart === 'number'
        && typeof tab.selectionEnd === 'number'
        && Number.isFinite(tab.selectionStart)
        && Number.isFinite(tab.selectionEnd);
      if (hasSel) {
        const maxPos = String(ta.value || '').length;
        const start = Math.max(0, Math.min(maxPos, tab.selectionStart));
        const end = Math.max(start, Math.min(maxPos, tab.selectionEnd));
        if (typeof ta.setSelectionRange === 'function') {
          try {
            ta.setSelectionRange(start, end, tab.selectionDirection || 'none');
          } catch {
            try { ta.setSelectionRange(start, end); } catch { }
          }
        } else {
          try {
            ta.selectionStart = start;
            ta.selectionEnd = end;
          } catch { }
        }
      }
      try { ta.scrollTop = savedTop; } catch { }
      try { ta.scrollLeft = savedLeft; } catch { }
      if ((savedTop > 0 || savedLeft > 0) && typeof win?.requestAnimationFrame === 'function') {
        editorRestoreRafId = win.requestAnimationFrame(() => {
          editorRestoreRafId = 0;
          if (disposed || ta.isConnected === false) return;
          if (savedTop > 0 && Number(ta.scrollTop || 0) !== savedTop) {
            try { ta.scrollTop = savedTop; } catch { }
          }
          if (savedLeft > 0 && Number(ta.scrollLeft || 0) !== savedLeft) {
            try { ta.scrollLeft = savedLeft; } catch { }
          }
        });
      }
    };

    const countLinesFast = (str) => {
      const s = String(str || '');
      if (!s) return 1;
      let lines = 1;
      let idx = -1;
      while ((idx = s.indexOf('\n', idx + 1)) !== -1) lines++;
      return lines;
    };

    const isTabStillOpen = (tab) => {
      if (!tab) return false;
      for (const bucket of tabsByConversation.values()) {
        if (bucket.tabs.includes(tab)) return true;
      }
      return false;
    };

    const resolveConvKey = (overrideKey) => {
      if (typeof overrideKey === 'string' && overrideKey.trim()) return overrideKey.trim();
      if (typeof options.getConversationKey === 'function') {
        try {
          const k = String(options.getConversationKey() || '').trim();
          if (k) return k;
        } catch { }
      }
      return currentConvKey || '__draft__';
    };

    const getConvState = (convKey = resolveConvKey()) => {
      const k = String(convKey || '__draft__');
      let bucket = tabsByConversation.get(k);
      if (bucket) {
        tabsByConversation.delete(k);
        tabsByConversation.set(k, bucket);
      } else {
        bucket = { tabs: [], activeTabId: '' };
        tabsByConversation.set(k, bucket);
        while (tabsByConversation.size > MAX_CONVERSATION_BUCKETS) {
          let evictKey = null;
          for (const key of tabsByConversation.keys()) {
            if (key !== k && key !== currentConvKey) { evictKey = key; break; }
          }
          if (evictKey === null) break;
          const evicted = tabsByConversation.get(evictKey);
          tabsByConversation.delete(evictKey);
          if (evicted) {
            for (const oldTab of evicted.tabs) releaseTabPreviewTicket(oldTab);
            evicted.tabs.length = 0;
            evicted.activeTabId = '';
          }
        }
      }
      return bucket;
    };

    const releaseTabPreviewTicket = (tab) => {
      const token = tab?.previewTicket?.token;
      if (!token) return;
      tab.previewTicket = null;
      if (typeof options.onWorkspaceFs === 'function') {
        try { void options.onWorkspaceFs({ action: 'releaseHtmlPreviewTicket', token }); } catch { }
      }
    };

    const removeAllPluginTabWraps = (stripEl = null) => {
      const seen = new Set();
      const targets = [stripEl, currentStripEl, doc].filter(Boolean);
      for (const root of targets) {
        if (typeof root.querySelectorAll !== 'function') continue;
        for (const el of Array.from(root.querySelectorAll('[data-ag-aux-file-tab-wrap="true"]') || [])) {
          if (el && !seen.has(el)) {
            seen.add(el);
            try { el.remove(); } catch { }
          }
        }
      }
    };

    const ensurePanelCollapseObserver = (stripEl) => {
      if (!doc || !win || typeof win.MutationObserver !== 'function') return;
      const panelRoot = stripEl?.closest?.('[data-side-panel-open], [data-aux-pane-open]') || null;
      if (!panelRoot || panelRoot === panelCollapseObservedEl) return;
      try { panelCollapseObserver?.disconnect?.(); } catch { }
      panelCollapseObserver = null;
      panelCollapseObservedEl = panelRoot;
      try {
        panelCollapseObserver = new win.MutationObserver(() => {
          if (disposed) return;
          const openAttr = panelRoot.getAttribute?.('data-side-panel-open') ?? panelRoot.getAttribute?.('data-aux-pane-open');
          if (openAttr === 'false') {
            deactivateFileTabs();
          }
        });
        panelCollapseObserver.observe(panelRoot, {
          attributes: true,
          attributeFilter: ['data-side-panel-open', 'data-aux-pane-open']
        });
      } catch {
        panelCollapseObserver = null;
      }
    };

    const getLangNow = () => (typeof options.getLang === 'function' ? options.getLang() : (options.lang || 'zh-CN'));
    const getThemeNow = () => (typeof options.getTheme === 'function' ? options.getTheme() : 'dark');
    const emitToast = (msg, tone = 'info') => {
      if (typeof options.onToast === 'function') {
        try { options.onToast(String(msg || ''), tone); } catch { }
      }
    };

    function isAuxElementCollapsedOrHidden(el) {
      if (!el || el.isConnected === false) return true;
      if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return true;
      const closedAnc = el.closest?.('[data-side-panel-open="false"], [data-aux-pane-open="false"]');
      if (closedAnc) return true;
      try {
        if (win && typeof win.getComputedStyle === 'function' && typeof Element !== 'undefined' && el instanceof Element) {
          const cs = win.getComputedStyle(el);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) return true;
        }
        if (typeof el.getBoundingClientRect === 'function') {
          const r = el.getBoundingClientRect();
          if (r && (r.width > 0 || r.height > 0) && r.width < 20) return true;
        }
      } catch { }
      return false;
    }

    function normalizeSplitSlotToken(raw) {
      let val = String(raw ?? '').trim();
      if (!val) return '';
      try { val = decodeURIComponent(val); } catch { }
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      }
      return val;
    }

    function parseSplitFocusRoute() {
      const targetWin = win || doc?.defaultView || null;
      const routerLoc = targetWin?.__TANSTACK_ROUTER__?.state?.location || targetWin?.__agRouterLocation || null;
      const pathname = String(
        (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
          ? routerLoc.pathname
          : (targetWin?.location?.pathname || '')
      );
      let focusedSlot = '';
      if (routerLoc && routerLoc.search && typeof routerLoc.search === 'object' && !Array.isArray(routerLoc.search)) {
        focusedSlot = normalizeSplitSlotToken(routerLoc.search.focused);
      }
      if (!focusedSlot) {
        const searchStr = typeof routerLoc?.searchStr === 'string' && routerLoc.searchStr
          ? routerLoc.searchStr
          : (typeof routerLoc?.search === 'string' && routerLoc.search
            ? routerLoc.search
            : String(targetWin?.location?.search || ''));
        if (searchStr) {
          try {
            const sp = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr);
            focusedSlot = normalizeSplitSlotToken(sp.get('focused'));
          } catch {
            const m = searchStr.match(/(?:^|[?&])focused=([^&#]+)/);
            if (m && m[1]) focusedSlot = normalizeSplitSlotToken(m[1]);
          }
        }
      }
      let slots = [];
      const pathMatch = pathname.match(/\/c\/([^/?#]+)/i);
      if (pathMatch && pathMatch[1]) {
        let seg = pathMatch[1];
        try { seg = decodeURIComponent(seg); } catch { }
        if (seg.includes('+')) {
          slots = seg.split('+').map(normalizeSplitSlotToken).filter(Boolean);
        } else {
          const single = normalizeSplitSlotToken(seg);
          if (single) slots = [single];
        }
      }
      const targetSlotIndex = focusedSlot ? slots.indexOf(focusedSlot) : -1;
      return { slots, focusedSlot, targetSlotIndex };
    }

    function resolveDeepActiveElement() {
      let cur = doc?.activeElement || null;
      let depth = 0;
      while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && depth < 12) {
        cur = cur.shadowRoot.activeElement;
        depth += 1;
      }
      return cur;
    }

    function hasPaneFocusMarker(node) {
      if (!node || typeof node !== 'object') return false;
      if (node.closest?.('[data-ag-ws-owned="true"]')) return false;
      if (typeof node.getAttribute === 'function') {
        if (
          node.getAttribute('data-focused') === 'true'
          || node.getAttribute('data-pane-active') === 'true'
          || node.getAttribute('data-active-pane') === 'true'
          || node.getAttribute('aria-current') === 'true'
        ) {
          return true;
        }
      }
      if (node.classList && typeof node.classList.contains === 'function') {
        if (
          node.classList.contains('is-focused')
          || node.classList.contains('focused')
          || node.classList.contains('active-pane')
        ) {
          return true;
        }
      }
      return false;
    }

    function nodeMatchesSplitSlotToken(node, focusedSlot) {
      if (!node || !focusedSlot || typeof node.getAttribute !== 'function') return false;
      for (const attr of ['data-pane-id', 'data-cascade-id', 'data-conversation-id', 'data-session-id']) {
        const val = normalizeSplitSlotToken(node.getAttribute(attr));
        if (val && val === focusedSlot) return true;
      }
      if (focusedSlot === '_new' && node.classList?.contains?.('agy-home')) return true;
      return false;
    }

    function collectExclusiveAncestorsForNodes(node, allNodes, maxSteps = 24) {
      const chain = [];
      let cur = node;
      let steps = 0;
      while (cur && cur !== doc && cur !== doc?.body && cur !== doc?.documentElement && steps < maxSteps) {
        const contained = allNodes.filter((other) => cur === other || cur.contains?.(other));
        if (contained.length > 1) break;
        chain.push(cur);
        cur = cur.parentElement || cur.parentNode || cur.host || null;
        steps += 1;
      }
      return chain;
    }

    function readNodeLeftMetric(node) {
      if (typeof node?.getBoundingClientRect === 'function') {
        try {
          const r = node.getBoundingClientRect();
          if (r && Number.isFinite(Number(r.left))) {
            return Number(r.left);
          }
        } catch { }
      }
      return Number.NaN;
    }

    function sortNodesBySlotOrder(nodes) {
      return nodes
        .map((node, index) => ({ node, index, left: readNodeLeftMetric(node) }))
        .sort((a, b) => {
          const aHas = Number.isFinite(a.left);
          const bHas = Number.isFinite(b.left);
          if (aHas && bHas && a.left !== b.left) return a.left - b.left;
          return a.index - b.index;
        });
    }

    function selectFocusedPaneNode(candidates) {
      if (!Array.isArray(candidates) || candidates.length === 0) return null;
      if (candidates.length === 1) return candidates[0];

      const activeEl = resolveDeepActiveElement();
      if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement && !activeEl.closest?.('[data-ag-ws-owned="true"]')) {
        const directHit = candidates.find((cand) => cand === activeEl || cand.contains?.(activeEl));
        if (directHit) return directHit;

        let ancestor = activeEl.parentElement || activeEl.parentNode || activeEl.host || null;
        let steps = 0;
        while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
          const contained = candidates.filter((cand) => ancestor === cand || ancestor.contains?.(cand));
          if (contained.length === 1) return contained[0];
          if (contained.length > 1) break;
          ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
          steps += 1;
        }
      }

      const exclusiveMap = new Map();
      for (const cand of candidates) {
        exclusiveMap.set(cand, collectExclusiveAncestorsForNodes(cand, candidates, 24));
      }

      const pickByRoute = (pool) => {
        if (pool.length === 1) return pool[0];
        const routeInfo = parseSplitFocusRoute();
        if (routeInfo.focusedSlot) {
          const tokenHits = [];
          for (const cand of pool) {
            const chain = exclusiveMap.get(cand) || [];
            let matched = false;
            for (const anc of chain) {
              if (nodeMatchesSplitSlotToken(anc, routeInfo.focusedSlot)) {
                matched = true;
                break;
              }
            }
            if (!matched && chain.length > 0) {
              const outerScope = chain[chain.length - 1];
              if (typeof outerScope?.querySelectorAll === 'function') {
                const tagged = Array.from(outerScope.querySelectorAll(
                  '[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id], .agy-home'
                ) || []);
                if (tagged.some((el) => nodeMatchesSplitSlotToken(el, routeInfo.focusedSlot))) {
                  matched = true;
                }
              }
            }
            if (matched) tokenHits.push(cand);
          }
          if (tokenHits.length === 1) return tokenHits[0];

          if (routeInfo.slots.length >= 2 && routeInfo.targetSlotIndex >= 0) {
            const ordered = sortNodesBySlotOrder(candidates);
            if (routeInfo.targetSlotIndex < ordered.length) {
              const slotNode = ordered[routeInfo.targetSlotIndex].node;
              if (pool.includes(slotNode)) return slotNode;
            }
          }
          if (tokenHits.length > 1) return tokenHits[tokenHits.length - 1];
        }
        return null;
      };

      const focusHits = [];
      for (const cand of candidates) {
        const chain = exclusiveMap.get(cand) || [];
        let hit = false;
        for (const anc of chain) {
          if (hasPaneFocusMarker(anc)) {
            hit = true;
            break;
          }
        }
        if (!hit && chain.length > 0) {
          const outerScope = chain[chain.length - 1];
          if (typeof outerScope?.querySelectorAll === 'function') {
            const innerFocused = Array.from(outerScope.querySelectorAll(
              '[data-testid="conversation-view"][data-focused="true"], [data-focused="true"], [data-pane-active="true"], [data-active-pane="true"]'
            ) || []);
            if (innerFocused.some((el) => el && el !== cand && !el.closest?.('[data-ag-ws-owned="true"]'))) {
              hit = true;
            }
          }
        }
        if (hit) focusHits.push(cand);
      }
      if (focusHits.length === 1) return focusHits[0];
      if (focusHits.length > 1) {
        const routedHit = pickByRoute(focusHits);
        if (routedHit) return routedHit;
        return focusHits[focusHits.length - 1];
      }

      const routeHit = pickByRoute(candidates);
      if (routeHit) return routeHit;

      return candidates[0];
    }

    function dedupeOutermostNodes(nodes) {
      const list = [];
      for (const n of nodes) {
        if (n && !list.includes(n)) list.push(n);
      }
      return list.filter((node) => !list.some((other) => other !== node && other.contains?.(node)));
    }

    function resolveFocusedSplitPaneContainer() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return null;
      let anchors = dedupeOutermostNodes(Array.from(doc.querySelectorAll('[data-testid="conversation-view"], .agy-home') || []));
      if (anchors.length < 2) {
        const toolbars = dedupeOutermostNodes(
          Array.from(doc.querySelectorAll('[data-testid="pane-titlebar-toolbar"]') || [])
            .filter((el) => el && !el.closest?.('[data-ag-ws-owned="true"]'))
        );
        if (toolbars.length >= 2) anchors = toolbars;
      }
      if (anchors.length < 2) return null;
      const chosenAnchor = selectFocusedPaneNode(anchors);
      if (!chosenAnchor) return null;
      const chain = collectExclusiveAncestorsForNodes(chosenAnchor, anchors, 24);
      return chain.length > 0 ? chain[chain.length - 1] : chosenAnchor;
    }

    function extractPairedAuxFromRoot(panelRoot, allowSingleDocBodyFallback = false) {
      if (!panelRoot) return null;
      const openAttr = panelRoot.getAttribute?.('data-side-panel-open') ?? panelRoot.getAttribute?.('data-aux-pane-open');
      if (openAttr === 'false') return null;

      if (typeof AGAuxQuickSwitch !== 'undefined' && typeof AGAuxQuickSwitch.detectNativeAuxPanelStructure === 'function') {
        const scopeCandidate = panelRoot.getAttribute?.('data-side-panel-focus-scope') === 'true'
          ? panelRoot
          : (panelRoot.querySelector?.('[data-side-panel-focus-scope="true"]') || panelRoot);
        const info = AGAuxQuickSwitch.detectNativeAuxPanelStructure(scopeCandidate, doc);
        if (
          info?.supported
          && info.stripEl
          && info.bodyEl
          && (panelRoot === info.stripEl || panelRoot.contains?.(info.stripEl))
          && (panelRoot === info.bodyEl || panelRoot.contains?.(info.bodyEl))
          && !isAuxElementCollapsedOrHidden(info.stripEl)
        ) {
          return info;
        }
      }

      const isRootStrip = Boolean(
        panelRoot.hasAttribute?.('data-side-panel-strip')
        || panelRoot.getAttribute?.('data-side-panel-strip') === 'true'
      );
      let stripEl = isRootStrip
        ? panelRoot
        : (panelRoot.querySelector?.('[data-side-panel-strip="true"], [data-side-panel-strip]') || null);
      let bodyEl = isRootStrip
        ? null
        : (panelRoot.querySelector?.('[data-side-panel-body="true"], [data-side-panel-body]') || null);

      if (isRootStrip && stripEl) {
        let anc = stripEl.parentElement || stripEl.parentNode || null;
        let steps = 0;
        while (anc && anc !== doc && anc !== doc.body && anc !== doc.documentElement && steps < 12) {
          const stripsInAnc = Array.from(anc.querySelectorAll?.('[data-side-panel-strip="true"], [data-side-panel-strip]') || []);
          if (stripsInAnc.length > 1) break;
          const pairedBody = anc.querySelector?.('[data-side-panel-body="true"], [data-side-panel-body]') || null;
          if (pairedBody) {
            bodyEl = pairedBody;
            break;
          }
          anc = anc.parentElement || anc.parentNode || null;
          steps += 1;
        }
        if (!bodyEl && allowSingleDocBodyFallback && !stripEl.parentElement && !stripEl.parentNode) {
          bodyEl = doc.querySelector?.('[data-side-panel-body="true"], [data-side-panel-body]') || null;
        }
      }

      if (!stripEl || !bodyEl || isAuxElementCollapsedOrHidden(stripEl)) return null;
      const firstNative = stripEl.querySelector?.('button[data-tab-id]:not([data-ag-aux-file-tab="true"])');
      const tabsScrollEl = firstNative?.closest?.('.agy-aux-tab')?.parentElement || stripEl;
      return {
        supported: true,
        stripEl,
        bodyEl,
        tabsScrollEl,
        plusBtn: stripEl.querySelector?.('[data-testid="side-panel-new-tab-button"], [data-testid="aux-panel-plus-dropdown-trigger"]') || null,
        dragSpacer: stripEl.querySelector?.('[data-testid="side-panel-drag-spacer"]') || null
      };
    }

    function detectHostAux() {
      if (!doc) return null;
      const queryAll = (sel) => {
        let list = [];
        if (typeof doc.querySelectorAll === 'function') {
          list = Array.from(doc.querySelectorAll(sel) || []);
        }
        if (list.length === 0 && typeof doc.querySelector === 'function') {
          const single = doc.querySelector(sel);
          if (single) list = [single];
        }
        return list;
      };

      let panelUnits = dedupeOutermostNodes(queryAll('[data-side-panel-open], [data-aux-pane-open]'));
      if (panelUnits.length === 0) {
        panelUnits = dedupeOutermostNodes(queryAll('[data-side-panel-focus-scope="true"]'));
      }
      if (panelUnits.length === 0) {
        panelUnits = dedupeOutermostNodes(queryAll('[data-side-panel-strip="true"], [data-side-panel-strip]'));
      }
      if (panelUnits.length === 0) return null;

      let chosenUnit = null;
      let allowSingleDocBodyFallback = false;
      if (panelUnits.length === 1) {
        chosenUnit = panelUnits[0];
        const focusedPaneContainer = resolveFocusedSplitPaneContainer();
        if (
          focusedPaneContainer
          && chosenUnit !== focusedPaneContainer
          && !focusedPaneContainer.contains?.(chosenUnit)
          && !chosenUnit.contains?.(focusedPaneContainer)
        ) {
          return null;
        }
        allowSingleDocBodyFallback = !focusedPaneContainer;
      } else {
        chosenUnit = selectFocusedPaneNode(panelUnits);
      }

      if (!chosenUnit) return null;
      return extractPairedAuxFromRoot(chosenUnit, allowSingleDocBodyFallback);
    }

    function isExcludedLeftSidebarTrigger(btn) {
      if (!btn || typeof btn !== 'object') return true;
      const tid = String(btn.getAttribute?.('data-testid') || '').trim();
      if (tid === 'sidebar-toggle') return true;
      if (btn.closest?.('[data-testid="sidebar-toggle"]')) return true;
      return false;
    }

    function isTriggerAlreadyExpanded(btn) {
      if (!btn || typeof btn !== 'object') return false;
      if (btn.hidden === true || btn.style?.display === 'none' || btn.getAttribute?.('aria-hidden') === 'true') return true;
      if (btn.getAttribute?.('aria-expanded') === 'true') return true;
      if (btn.getAttribute?.('data-state') === 'open') return true;
      return false;
    }

    function hasDockToLeftIcon(btn) {
      if (!btn || typeof btn !== 'object') return false;
      const checkNode = (node) => {
        if (!node || typeof node !== 'object') return false;
        const attrIcon = String(
          node.getAttribute?.('data-icon')
          || node.getAttribute?.('icon-name')
          || node.getAttribute?.('data-icon-name')
          || node.getAttribute?.('data-testid')
          || ''
        ).toLowerCase();
        if (attrIcon.includes('dock_to_left') || attrIcon.includes('dock-to-left')) return true;
        try {
          const keys = Object.keys(node);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (k.startsWith('__reactProps$')) {
              const p = node[k];
              if (p && (p.iconName === 'dock_to_left' || p.icon === 'dock_to_left' || p.name === 'dock_to_left')) return true;
            } else if (k.startsWith('__reactFiber$')) {
              let fiber = node[k];
              for (let depth = 0; depth < 4 && fiber; depth++) {
                const mp = fiber.memoizedProps;
                if (mp && (mp.iconName === 'dock_to_left' || mp.icon === 'dock_to_left' || mp.name === 'dock_to_left')) return true;
                const cp = fiber.child?.memoizedProps;
                if (cp && (cp.iconName === 'dock_to_left' || cp.icon === 'dock_to_left' || cp.name === 'dock_to_left')) return true;
                fiber = fiber.return || null;
              }
            }
          }
        } catch { }
        return false;
      };
      if (checkNode(btn)) return true;
      if (typeof btn.querySelectorAll === 'function') {
        const descendants = Array.from(btn.querySelectorAll('svg, span, i, [data-icon], [icon-name]') || []);
        for (let i = 0; i < descendants.length && i < 12; i++) {
          if (checkNode(descendants[i])) return true;
        }
      }
      return false;
    }

    function findHostSidePanelExpandTrigger() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return null;

      const isValidTrigger = (btn) => {
        if (!btn || btn.disabled || btn.closest?.('[data-ag-ws-owned="true"]')) return false;
        if (isExcludedLeftSidebarTrigger(btn)) return false;
        if (isTriggerAlreadyExpanded(btn)) return false;
        return true;
      };

      const pickTriggerFromPool = (pool) => {
        if (pool.length === 0) return null;
        if (pool.length === 1) {
          const only = pool[0];
          const focusedPaneContainer = resolveFocusedSplitPaneContainer();
          if (
            focusedPaneContainer
            && only !== focusedPaneContainer
            && !focusedPaneContainer.contains?.(only)
            && !only.contains?.(focusedPaneContainer)
          ) {
            return null;
          }
          return only;
        }
        return selectFocusedPaneNode(pool);
      };

      const directSelectors = [
        '[data-testid="toggle-aux-sidebar"]',
        '[data-testid="toggle-side-panel-button"]',
        '[data-testid="side-panel-toggle"]',
        '[data-testid="toggle-right-panel"]',
        '[data-testid="aux-panel-toggle"]',
        '[data-testid="open-side-panel-button"]',
        '[data-testid="side-panel-expand-button"]',
        'button[aria-controls*="aux-sidebar"]',
        'button[aria-controls*="side-panel"]',
        'button[aria-controls*="aux-panel"]'
      ];
      const directPool = [];
      for (const sel of directSelectors) {
        const candidates = Array.from(doc.querySelectorAll(sel) || []);
        for (const btn of candidates) {
          if (isValidTrigger(btn) && !directPool.includes(btn)) {
            directPool.push(btn);
          }
        }
      }
      const directPicked = pickTriggerFromPool(directPool);
      if (directPicked) return directPicked;

      const allBtns = Array.from(doc.querySelectorAll('button') || []);
      const iconPool = [];
      for (const btn of allBtns) {
        if (isValidTrigger(btn) && hasDockToLeftIcon(btn) && !iconPool.includes(btn)) {
          iconPool.push(btn);
        }
      }
      const iconPicked = pickTriggerFromPool(iconPool);
      if (iconPicked) return iconPicked;

      const fallbackRe = /(?:open|show|toggle|expand)\s+(?:aux|side|right)\s*(?:side\s*)?(?:bar|panel)|\u53f3\u4fa7\u680f|\u53f3\u5074\u6b04|\u4fa7\u680f|\u5074\u6b04|\u8f85\u52a9\u9762\u677f|\u8f14\u52a9\u9762\u677f/i;
      const leftExcludeRe = /\bleft\s*side|\u5de6\u4fa7|\u5de6\u5074/i;
      const labelPool = [];
      for (const btn of allBtns) {
        if (!isValidTrigger(btn)) continue;
        const txt = `${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''} ${btn.getAttribute?.('data-testid') || ''}`;
        if (leftExcludeRe.test(txt)) continue;
        if (fallbackRe.test(txt) && !labelPool.includes(btn)) {
          labelPool.push(btn);
        }
      }
      return pickTriggerFromPool(labelPool);
    }

    async function ensureHostAuxExpanded(maxWaitMs = 1200) {
      const immediate = detectHostAux();
      if (immediate) return immediate;
      const trigger = findHostSidePanelExpandTrigger();
      if (!trigger || typeof trigger.click !== 'function') return null;
      const waitMs = Math.max(80, Math.min(2500, Number(maxWaitMs) || 1200));
      return await new Promise((resolve) => {
        let settled = false;
        let obs = null;
        let pollTimer = null;
        let timeoutTimer = null;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          try { obs?.disconnect?.(); } catch { }
          obs = null;
          if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
          if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
          resolve(result || null);
        };
        const check = () => {
          if (settled) return;
          if (disposed) { finish(null); return; }
          const nextAux = detectHostAux();
          if (nextAux) finish(nextAux);
        };
        if (typeof win?.MutationObserver === 'function' && (doc.body || doc.documentElement)) {
          try {
            obs = new win.MutationObserver(check);
            obs.observe(doc.body || doc.documentElement, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['data-side-panel-open', 'data-aux-pane-open', 'data-side-panel-strip', 'data-side-panel-body', 'hidden', 'style', 'class']
            });
          } catch {
            obs = null;
          }
        }
        try {
          trigger.click();
        } catch {
          finish(null);
          return;
        }
        check();
        if (settled) return;
        pollTimer = setInterval(check, 40);
        timeoutTimer = setTimeout(() => {
          finish(disposed ? null : detectHostAux());
        }, waitMs);
      });
    }

    function releaseNativeOcclusion() {
      if (currentBodyEl && typeof currentBodyEl.querySelectorAll === 'function') {
        for (const el of Array.from(currentBodyEl.querySelectorAll('[data-ag-aux-native-occluded="true"]') || [])) {
          if (el !== bodyHostEl) {
            try { el.removeAttribute('data-ag-aux-native-occluded'); } catch { }
          }
        }
      }
      if (currentStripEl) {
        try { currentStripEl.removeAttribute('data-ag-aux-file-tab-active'); } catch { }
      }
      if (bodyHostEl) bodyHostEl.hidden = true;
    }

    function occludeNativeBody(bodyEl, stripEl) {
      if (!bodyEl) return;
      for (const child of Array.from(bodyEl.children || [])) {
        if (child === bodyHostEl) continue;
        try { child.setAttribute('data-ag-aux-native-occluded', 'true'); } catch { }
      }
      if (stripEl) {
        try { stripEl.setAttribute('data-ag-aux-file-tab-active', 'true'); } catch { }
      }
      if (bodyHostEl) bodyHostEl.hidden = false;
    }

    function ensureBodyHost(bodyEl) {
      if (bodyHostEl && bodyHostEl.parentElement === bodyEl) return bodyShadow;
      if (bodyHostEl) {
        try { bodyHostEl.remove(); } catch { }
      }
      const host = doc.createElement('div');
      host.setAttribute('data-ag-aux-file-host', 'true');
      host.setAttribute('data-ag-ws-owned', 'true');
      host.setAttribute('data-ag-plugin-i18n', 'true');
      host.style.cssText = 'position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;overflow:hidden;';
      host.hidden = true;
      const sr = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
        :host {
          display: flex; flex-direction: column; width: 100%; height: 100%;
          color-scheme: dark;
          background: var(--ag-custom-panel-bg, var(--ag-host-bg, #18181b));
          color: var(--ag-host-fg, #ececef);
        }
        :host([data-theme="light"]:not([data-panel-tone="dark"])),
        :host([data-panel-tone="light"]) {
          color-scheme: light;
          background: var(--ag-custom-panel-bg, var(--ag-host-bg, #f6f6f7));
          color: var(--ag-host-fg, #18181b);
        }
        .bar {
          display: flex; align-items: center; gap: 6px; padding: 6px 10px; flex-wrap: wrap;
          border-bottom: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.28));
          background: var(--ag-panel-row-bg, var(--ag-host-card, rgba(128,128,128,0.08)));
        }
        .path { flex: 1; min-width: 120px; font-size: 11.5px; color: var(--ag-host-fg-secondary, inherit);
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: ltr; }
        .seg { display: inline-flex; padding: 2px; border-radius: 999px; gap: 2px;
          background: var(--ag-panel-row-bg, rgba(128,128,128,0.12));
          border: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.28)); }
        .seg button { border: 0; border-radius: 999px; padding: 3px 9px; font-size: 11.5px; cursor: pointer;
          background: transparent; color: var(--ag-host-fg-secondary, inherit); }
        .seg button:focus-visible { outline: 2px solid var(--ag-host-accent-border, #60a5fa); outline-offset: 1px; }
        .seg button:active { transform: scale(0.96); }
        .seg button.is-active { background: var(--ag-host-accent-soft-bg, rgba(59,130,246,0.2));
          color: var(--ag-host-accent-on-soft, inherit); font-weight: 500; }
        .btn { padding: 4px 9px; border-radius: 7px; font-size: 11.5px; cursor: pointer;
          background: var(--ag-panel-row-bg, rgba(128,128,128,0.12)); color: inherit;
          border: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.32)); }
        .btn:focus-visible { outline: 2px solid var(--ag-host-accent-border, #60a5fa); outline-offset: 1px; }
        .btn:active:not(:disabled) { transform: scale(0.96); }
        .btn.primary { background: var(--ag-host-accent-soft-bg, rgba(59,130,246,0.22));
          color: var(--ag-host-accent-on-soft, inherit); border-color: var(--ag-host-accent-border, #60a5fa); font-weight: 500; }
        .btn:disabled { opacity: 0.5; cursor: default; }
        .banner { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 7px 10px; font-size: 12px;
          background: rgba(245, 158, 11, 0.14); border-bottom: 1px solid rgba(245, 158, 11, 0.38); }
        .banner.err { background: rgba(239, 68, 68, 0.14); border-bottom-color: rgba(239, 68, 68, 0.4); }
        .stage { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; overflow: auto; }
        iframe { flex: 1; width: 100%; height: 100%; border: 0; background: #ffffff; }
        textarea {
          flex: 1; width: 100%; height: 100%; border: 0; resize: none; padding: 10px 12px; outline: none;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; line-height: 1.55;
          background: transparent; color: inherit; tab-size: 2;
        }
        .card { margin: auto; max-width: 380px; padding: 20px; border-radius: 12px; text-align: center;
          background: var(--ag-panel-row-bg, rgba(128,128,128,0.08));
          border: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.28)); }
        .card h4 { margin: 0 0 6px; font-size: 14px; overflow-wrap: anywhere; }
        .card p { margin: 0 0 14px; font-size: 12px; color: var(--ag-host-fg-secondary, inherit); }
        .card .row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
        .foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 10px;
          font-size: 11px; color: var(--ag-host-fg-muted, inherit);
          border-top: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.22)); }
      `;
      sr.appendChild(style);
      const rootWrap = doc.createElement('div');
      rootWrap.className = 'root';
      rootWrap.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;min-height:0;';
      sr.appendChild(rootWrap);
      if (getComputedStyleSafe(bodyEl).position === 'static') {
        bodyEl.style.position = 'relative';
      }
      bodyEl.appendChild(host);
      host.setAttribute('data-theme', getThemeNow() === 'light' ? 'light' : 'dark');
      if (typeof options.syncThemeTarget === 'function') {
        try { options.syncThemeTarget(host); } catch { }
      }
      bodyHostEl = host;
      bodyShadow = sr;
      return sr;
    }

    function getComputedStyleSafe(el) {
      try { return win?.getComputedStyle?.(el) || { position: '' }; }
      catch { return { position: '' }; }
    }

    function bindNativeStripListener(stripEl) {
      if (currentStripEl === stripEl && nativeStripClickListener) return;
      if (currentStripEl && nativeStripClickListener) {
        try { currentStripEl.removeEventListener('click', nativeStripClickListener, true); } catch { }
      }
      currentStripEl = stripEl;
      nativeStripClickListener = (ev) => {
        if (ev?.target?.closest?.('[data-ag-aux-file-tab-wrap="true"]')) return;
        const btn = ev?.target?.closest?.('button[data-tab-id], [data-testid="side-panel-new-tab-button"]');
        if (!btn) return;
        if (btn.getAttribute?.('data-ag-aux-file-tab') === 'true') return;
        const bucket = getConvState();
        if (bucket.activeTabId) {
          captureActiveEditorViewState();
          bucket.activeTabId = '';
          releaseNativeOcclusion();
          renderTabStrip();
        }
      };
      try { stripEl.addEventListener('click', nativeStripClickListener, true); } catch { }
    }

    function deactivateFileTabs() {
      captureActiveEditorViewState();
      const bucket = getConvState();
      bucket.activeTabId = '';
      releaseNativeOcclusion();
      renderTabStrip();
    }

    function syncConversationScope(nextKey) {
      const resolved = resolveConvKey(nextKey);
      if (resolved === currentConvKey) return;
      captureActiveEditorViewState();
      currentConvKey = resolved;
      releaseNativeOcclusion();
      removeAllPluginTabWraps();
      const aux = detectHostAux();
      if (!aux) return;
      renderTabStrip();
      const bucket = getConvState(currentConvKey);
      if (bucket.activeTabId) renderActiveTabBody();
    }

    function updateTabDirtyTitleInPlace(tab) {
      if (!tab) return false;
      const targets = [currentStripEl, doc].filter(Boolean);
      for (const root of targets) {
        if (typeof root.querySelector !== 'function') continue;
        const titleEl = root.querySelector(`[data-ag-aux-tab-id="${tab.id}"] [data-ag-aux-file-title="true"]`);
        if (titleEl) {
          titleEl.textContent = (tab.dirty ? '● ' : '') + tab.name;
          return true;
        }
      }
      return false;
    }

    function createConflictBanner(tab, copy) {
      const b = doc.createElement('div');
      b.className = 'banner err';
      b.setAttribute('data-testid', 'ag-aux-conflict-banner');
      const msg = doc.createElement('span');
      msg.textContent = copy.conflictMsg;
      const rBtn = doc.createElement('button');
      rBtn.type = 'button';
      rBtn.className = 'btn';
      rBtn.textContent = copy.reloadBtn;
      rBtn.addEventListener('click', () => void reloadTab(tab));
      const fBtn = doc.createElement('button');
      fBtn.type = 'button';
      fBtn.className = 'btn primary';
      fBtn.textContent = copy.forceSaveBtn;
      fBtn.addEventListener('click', () => void saveTab(tab, true));
      b.append(msg, rBtn, fBtn);
      return b;
    }

    function syncTabDirtyAndSaveUiInPlace(tab) {
      if (!tab) return;
      if (!updateTabDirtyTitleInPlace(tab)) {
        renderTabStrip();
      }
      const bucket = getConvState();
      if (bucket.activeTabId !== tab.id) return;
      if (!bodyShadow) return;
      const rootWrap = bodyShadow.querySelector?.('.root') || null;
      if (!rootWrap || rootWrap.getAttribute?.('data-ag-aux-rendered-tab-id') !== tab.id) {
        renderActiveTabBody();
        return;
      }
      const copy = getCopy(getLangNow());
      const saveBtn = rootWrap.querySelector?.('[data-testid="ag-aux-save-file"]') || null;
      if (saveBtn) {
        saveBtn.disabled = !tab.dirty || tab.saving;
        saveBtn.textContent = tab.saving ? copy.savingBtn : copy.saveBtn;
      }
      const existingConflict = rootWrap.querySelector?.('[data-testid="ag-aux-conflict-banner"]') || null;
      if (tab.conflictMtime) {
        if (!existingConflict) {
          const banner = createConflictBanner(tab, copy);
          const stageEl = rootWrap.querySelector?.('.stage') || null;
          if (stageEl && stageEl.parentElement === rootWrap) rootWrap.insertBefore(banner, stageEl);
          else rootWrap.appendChild(banner);
        }
      } else if (existingConflict) {
        try { existingConflict.remove(); } catch { }
      }
      const leftInfo = rootWrap.querySelector?.('[data-ag-aux-foot-left="true"]') || null;
      if (leftInfo && !tab.isBinary) {
        leftInfo.textContent = `${countLinesFast(tab.content)} ${copy.linesLabel} · ${formatBytes(tab.sizeBytes)}`;
      }
    }

    function renderTabStrip() {
      const aux = detectHostAux();
      if (!aux) {
        removeAllPluginTabWraps();
        return;
      }
      if ((currentBodyEl && currentBodyEl !== aux.bodyEl) || (currentStripEl && currentStripEl !== aux.stripEl)) {
        releaseNativeOcclusion();
      }
      ensureStripStyle();
      bindNativeStripListener(aux.stripEl);
      ensurePanelCollapseObserver(aux.stripEl);
      currentBodyEl = aux.bodyEl;
      const scrollContainer = aux.tabsScrollEl || aux.stripEl;
      try {
        scrollContainer?.setAttribute?.('data-native-scrollbar', 'true');
        scrollContainer?.classList?.remove?.('scrollbar-none');
      } catch { }

      removeAllPluginTabWraps(aux.stripEl);
      const copy = getCopy(getLangNow());
      const bucket = getConvState();
      const insertBeforeEl = (aux.plusBtn && aux.plusBtn.parentElement === scrollContainer)
        ? aux.plusBtn
        : ((aux.dragSpacer && aux.dragSpacer.parentElement === scrollContainer) ? aux.dragSpacer : null);

      const isKeyboardActivateKey = (ev) => {
        const k = String(ev?.key || '');
        return k === 'Enter' || k === ' ' || k === 'Spacebar';
      };

      const focusTabButtonById = (targetTabId) => {
        if (!targetTabId) return;
        const roots = [currentStripEl, doc].filter(Boolean);
        for (const root of roots) {
          if (typeof root.querySelector !== 'function') continue;
          const nextBtn = root.querySelector(`button[data-ag-aux-file-tab="true"][data-tab-id="${targetTabId}"]`);
          if (nextBtn && typeof nextBtn.focus === 'function') {
            try { nextBtn.focus(); } catch { }
            return;
          }
        }
      };

      const hasActiveFileTab = bucket.tabs.some((t) => t.id === bucket.activeTabId);

      for (let tabIdx = 0; tabIdx < bucket.tabs.length; tabIdx += 1) {
        const tab = bucket.tabs[tabIdx];
        const isAct = tab.id === bucket.activeTabId;
        const isTabbable = hasActiveFileTab ? isAct : tabIdx === 0;
        const wrap = doc.createElement('div');
        wrap.className = 'agy-aux-tab ag-aux-file-tab-wrap';
        wrap.setAttribute('data-ag-aux-file-tab-wrap', 'true');
        wrap.setAttribute('data-ag-aux-tab-id', tab.id);
        wrap.setAttribute('data-ag-aux-file-tab-active', isAct ? 'true' : 'false');
        wrap.setAttribute('data-ag-ws-owned', 'true');
        wrap.setAttribute('data-ag-plugin-i18n', 'true');
        wrap.style.cssText = `display:inline-flex;align-items:center;flex-shrink:0;max-width:196px;border-radius:7px;border:1px solid ${isAct ? 'var(--ag-host-accent-border, #60a5fa)' : 'transparent'};background:${isAct ? 'var(--ag-host-accent-soft-bg, rgba(59,130,246,0.18))' : 'transparent'};-webkit-app-region:no-drag;app-region:no-drag;`;

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-aux-file-tab-activate';
        btn.tabIndex = isTabbable ? 0 : -1;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('data-tab-id', tab.id);
        btn.setAttribute('data-ag-aux-file-tab', 'true');
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
        btn.title = tab.realPath;
        btn.style.cssText = `display:inline-flex;align-items:center;gap:5px;padding:4px 4px 4px 8px;border:0;border-radius:6px 0 0 6px;font-size:12px;cursor:pointer;background:transparent;color:${isAct ? 'var(--ag-host-accent-on-soft, inherit)' : 'var(--ag-host-fg-secondary, inherit)'};max-width:158px;-webkit-app-region:no-drag;app-region:no-drag;`;

        const titleSpan = doc.createElement('span');
        titleSpan.setAttribute('data-ag-aux-file-title', 'true');
        titleSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        titleSpan.textContent = (tab.dirty ? '● ' : '') + tab.name;
        btn.appendChild(titleSpan);

        const closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ag-aux-file-tab-close';
        closeBtn.tabIndex = 0;
        closeBtn.setAttribute('aria-label', copy.closeTabAria);
        closeBtn.setAttribute('data-ag-aux-file-close', tab.id);
        closeBtn.setAttribute('data-ag-ws-owned', 'true');
        closeBtn.textContent = '×';
        closeBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;min-width:20px;height:20px;margin-right:3px;border:0;font-size:13px;line-height:1;padding:0 4px;border-radius:4px;background:transparent;color:var(--ag-host-fg-secondary,inherit);-webkit-app-region:no-drag;app-region:no-drag;cursor:pointer;';
        closeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          closeTab(tab.id, false, wrap);
        });
        closeBtn.addEventListener('keydown', (e) => {
          if (isKeyboardActivateKey(e)) {
            e.preventDefault();
            e.stopPropagation();
            closeTab(tab.id, false, wrap);
          }
        });

        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          activateTab(tab.id);
        });
        btn.addEventListener('keydown', (e) => {
          if (isKeyboardActivateKey(e)) {
            e.preventDefault();
            e.stopPropagation();
            activateTab(tab.id);
            return;
          }
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          const k = String(e?.key || '');
          if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
          const curBucket = getConvState();
          const count = curBucket.tabs.length;
          if (!count) return;
          const curIdx = curBucket.tabs.findIndex((t) => t.id === tab.id);
          if (curIdx < 0) return;
          let nextIdx = curIdx;
          if (k === 'ArrowRight') nextIdx = (curIdx + 1) % count;
          else if (k === 'ArrowLeft') nextIdx = (curIdx - 1 + count) % count;
          else if (k === 'Home') nextIdx = 0;
          else if (k === 'End') nextIdx = count - 1;
          e.preventDefault();
          e.stopPropagation();
          const nextTab = curBucket.tabs[nextIdx];
          if (!nextTab) return;
          activateTab(nextTab.id);
          focusTabButtonById(nextTab.id);
        });
        btn.addEventListener('auxclick', (e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            closeTab(tab.id, false, wrap);
          }
        });

        wrap.appendChild(btn);
        wrap.appendChild(closeBtn);
        if (insertBeforeEl) scrollContainer.insertBefore(wrap, insertBeforeEl);
        else scrollContainer.appendChild(wrap);
      }
    }

    async function saveTab(tab, forceOverwrite = false) {
      if (!tab || !tab.editable || tab.saving || typeof options.onWriteFile !== 'function') return;
      const copy = getCopy(getLangNow());
      const contentSnapshot = tab.content;
      tab.saving = true;
      tab.conflictMtime = null;
      syncTabDirtyAndSaveUiInPlace(tab);
      try {
        const res = await options.onWriteFile({
          path: tab.realPath,
          content: contentSnapshot,
          expectedMtimeMs: tab.mtimeMs,
          forceOverwrite,
          workspaceRoot: tab.workspaceRoot
        });
        if (disposed || !isTabStillOpen(tab)) return;
        if (res?.ok) {
          tab.mtimeMs = res.mtimeMs;
          tab.sizeBytes = res.sizeBytes;
          tab.savedContent = contentSnapshot;
          tab.dirty = tab.content !== contentSnapshot;
          if (!tab.dirty) tab._pendingCloseWarned = false;
          tab.conflictMtime = null;
          emitToast(copy.savedToast, 'ok');
          if (HTML_EXT_RE.test(tab.name) && !tab.isBinary) {
            scheduleHtmlTicketRefreshForTabs([tab]);
          }
        } else if (res?.errorCode === 'conflict_mtime') {
          tab.conflictMtime = res.currentMtimeMs || Date.now();
        } else {
          emitToast(copy.saveFailed, 'err');
        }
      } catch {
        if (!disposed && isTabStillOpen(tab)) emitToast(copy.saveFailed, 'err');
      } finally {
        tab.saving = false;
        if (!disposed && isTabStillOpen(tab)) {
          syncTabDirtyAndSaveUiInPlace(tab);
        }
      }
    }

    async function refreshTabHtmlPreviewTicket(tab, expectedLoadGen = null) {
      if (!tab || !HTML_EXT_RE.test(tab.name) || tab.isBinary || typeof options.onWorkspaceFs !== 'function') return true;
      tab._usesPreviewTicket = true;
      const ticketGen = (tab._ticketGen = (tab._ticketGen || 0) + 1);
      releaseTabPreviewTicket(tab);
      try {
        const ticketRes = await options.onWorkspaceFs({
          action: 'createHtmlPreviewTicket',
          path: tab.realPath,
          workspaceRoot: tab.workspaceRoot,
          allowLocalReadOnly: true,
          allowScripts: tab.allowScripts === true
        });
        const loadStale = expectedLoadGen !== null && tab._loadGen !== expectedLoadGen;
        const superseded = disposed || loadStale || tab._ticketGen !== ticketGen || !isTabStillOpen(tab);
        if (ticketRes?.ok && ticketRes.url && ticketRes.token) {
          if (superseded) {
            try { void options.onWorkspaceFs({ action: 'releaseHtmlPreviewTicket', token: ticketRes.token }); } catch { }
            return false;
          }
          tab.previewTicket = {
            token: ticketRes.token,
            url: ticketRes.url,
            origin: ticketRes.origin || '',
            allowScripts: ticketRes.allowScripts === true
          };
          if (typeof ticketRes.htmlSpaDetected === 'boolean') tab.htmlSpaDetected = ticketRes.htmlSpaDetected;
          return true;
        }
        return !superseded;
      } catch {
        return !disposed && tab._ticketGen === ticketGen && isTabStillOpen(tab);
      }
    }

    async function setTabAllowScripts(tab, nextAllowScripts) {
      if (!tab) return;
      tab.allowScripts = Boolean(nextAllowScripts);
      let shouldRender = true;
      if ((tab.previewTicket?.url || tab._usesPreviewTicket) && typeof options.onWorkspaceFs === 'function') {
        shouldRender = await refreshTabHtmlPreviewTicket(tab, null);
      }
      if (shouldRender && !disposed && isTabStillOpen(tab) && getConvState().activeTabId === tab.id) renderActiveTabBody();
    }

    async function reloadTab(tab) {
      if (!tab || typeof options.onReadFile !== 'function') return;
      const loadGen = (tab._loadGen = (tab._loadGen || 0) + 1);
      tab.loading = true;
      tab.error = '';
      tab.conflictMtime = null;
      tab._pendingCloseWarned = false;
      if (getConvState().activeTabId === tab.id) renderActiveTabBody();
      try {
        const res = await options.onReadFile({
          path: tab.realPath,
          workspaceRoot: tab.workspaceRoot,
          allowLocalReadOnly: true
        });
        if (disposed || tab._loadGen !== loadGen || !isTabStillOpen(tab)) return;
        if (!res?.ok) {
          tab.error = res?.errorCode || 'read_failed';
        } else {
          tab.realPath = res.realPath || tab.realPath;
          tab.name = res.name || tab.name;
          tab.ext = res.ext || tab.ext;
          tab.content = res.content || '';
          tab.savedContent = tab.content;
          tab.mtimeMs = res.mtimeMs || 0;
          tab.sizeBytes = res.sizeBytes || 0;
          tab.isBinary = Boolean(res.isBinary);
          tab.truncated = Boolean(res.truncated);
          tab.editable = Boolean(res.editable);
          tab.readOnlyOutsideWorkspace = Boolean(res.readOnlyOutsideWorkspace);
          tab.htmlRisk = res.htmlRisk || null;
          tab.htmlSpaDetected = Boolean(res.htmlSpaDetected);
          tab.dirty = false;
          tab._pendingCloseWarned = false;
          tab.deleted = false;
          if (HTML_EXT_RE.test(tab.name) && !tab.isBinary && typeof options.onWorkspaceFs === 'function') {
            await refreshTabHtmlPreviewTicket(tab, loadGen);
            if (disposed || tab._loadGen !== loadGen || !isTabStillOpen(tab)) return;
          }
        }
      } catch {
        if (!disposed && tab._loadGen === loadGen && isTabStillOpen(tab)) tab.error = 'read_failed';
      } finally {
        if (tab._loadGen === loadGen) tab.loading = false;
        if (!disposed && isTabStillOpen(tab)) {
          renderTabStrip();
          if (getConvState().activeTabId === tab.id) renderActiveTabBody();
        }
      }
    }

    function renderActiveTabBody() {
      const aux = detectHostAux();
      if (!aux) return;
      if ((currentBodyEl && currentBodyEl !== aux.bodyEl) || (currentStripEl && currentStripEl !== aux.stripEl)) {
        releaseNativeOcclusion();
      }
      bindNativeStripListener(aux.stripEl);
      currentBodyEl = aux.bodyEl;
      const bucket = getConvState();
      if (!bucket.activeTabId) {
        captureActiveEditorViewState();
        releaseNativeOcclusion();
        return;
      }
      const tab = bucket.tabs.find(t => t.id === bucket.activeTabId);
      if (!tab) {
        bucket.activeTabId = '';
        releaseNativeOcclusion();
        return;
      }
      captureActiveEditorViewState();
      const sr = ensureBodyHost(aux.bodyEl);
      occludeNativeBody(aux.bodyEl, aux.stripEl);
      const rootWrap = sr.querySelector('.root');
      rootWrap.innerHTML = '';
      rootWrap.setAttribute('data-ag-aux-rendered-tab-id', tab.id);
      const copy = getCopy(getLangNow());
      const isHtml = HTML_EXT_RE.test(tab.name);
      const isMedia = MEDIA_EXT_RE.test(tab.name);

      const bar = doc.createElement('div');
      bar.className = 'bar';
      const pathSpan = doc.createElement('span');
      pathSpan.className = 'path';
      pathSpan.textContent = tab.realPath;
      pathSpan.title = tab.realPath;
      bar.appendChild(pathSpan);

      if (isHtml && !tab.isBinary) {
        const seg = doc.createElement('div');
        seg.className = 'seg';
        const btnRender = doc.createElement('button');
        btnRender.type = 'button';
        btnRender.textContent = copy.modeRender;
        btnRender.className = tab.viewMode !== 'source' ? 'is-active' : '';
        btnRender.setAttribute('data-testid', 'ag-aux-html-mode-render');
        btnRender.addEventListener('click', () => { captureActiveEditorViewState(tab); tab.viewMode = 'render'; renderActiveTabBody(); });
        const btnSource = doc.createElement('button');
        btnSource.type = 'button';
        btnSource.textContent = copy.modeSource;
        btnSource.className = tab.viewMode === 'source' ? 'is-active' : '';
        btnSource.setAttribute('data-testid', 'ag-aux-html-mode-source');
        btnSource.addEventListener('click', () => { captureActiveEditorViewState(tab); tab.viewMode = 'source'; renderActiveTabBody(); });
        seg.appendChild(btnRender);
        seg.appendChild(btnSource);
        bar.appendChild(seg);

        if (tab.viewMode !== 'source') {
          const scrBtn = doc.createElement('button');
          scrBtn.type = 'button';
          scrBtn.className = 'btn';
          scrBtn.setAttribute('data-testid', 'ag-aux-html-toggle-scripts');
          scrBtn.textContent = tab.allowScripts ? copy.disableScripts : copy.toggleScripts;
          scrBtn.addEventListener('click', () => {
            void setTabAllowScripts(tab, !tab.allowScripts);
          });
          bar.appendChild(scrBtn);
        }

        if (typeof options.onOpenLocalFile === 'function') {
          const extBtn = doc.createElement('button');
          extBtn.type = 'button';
          extBtn.className = 'btn primary';
          extBtn.textContent = copy.openBrowser;
          extBtn.addEventListener('click', () => void options.onOpenLocalFile(tab.realPath, 'browser_html'));
          bar.appendChild(extBtn);
        }
      }

      if (isMedia && typeof options.onOpenLightbox === 'function') {
        const lbBtn = doc.createElement('button');
        lbBtn.type = 'button';
        lbBtn.className = 'btn primary';
        lbBtn.setAttribute('data-testid', 'ag-aux-open-lightbox');
        lbBtn.textContent = copy.openLightbox;
        lbBtn.addEventListener('click', () => void options.onOpenLightbox(tab.realPath));
        bar.appendChild(lbBtn);
      }

      if (!tab.isBinary && tab.editable && (!isHtml || tab.viewMode === 'source') && !(isHtml && tab.htmlRisk?.risky)) {
        const saveBtn = doc.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn primary';
        saveBtn.setAttribute('data-testid', 'ag-aux-save-file');
        saveBtn.disabled = !tab.dirty || tab.saving;
        saveBtn.textContent = tab.saving ? copy.savingBtn : copy.saveBtn;
        saveBtn.addEventListener('click', () => void saveTab(tab, false));
        bar.appendChild(saveBtn);
      }

      const reloadBtn = doc.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'btn';
      reloadBtn.textContent = copy.reloadBtn;
      reloadBtn.addEventListener('click', () => void reloadTab(tab));
      bar.appendChild(reloadBtn);

      rootWrap.appendChild(bar);

      if (tab.deleted) {
        const b = doc.createElement('div');
        b.className = 'banner err';
        b.textContent = copy.fileDeletedHint;
        rootWrap.appendChild(b);
      }
      if (tab.conflictMtime) {
        rootWrap.appendChild(createConflictBanner(tab, copy));
      } else if (tab.truncated && (!isHtml || tab.viewMode === 'source')) {
        const b = doc.createElement('div');
        b.className = 'banner';
        b.textContent = copy.readOnlyLarge;
        rootWrap.appendChild(b);
      }

      const stage = doc.createElement('div');
      stage.className = 'stage';

      let pendingEditorTa = null;
      if (tab.loading) {
        const card = doc.createElement('div');
        card.className = 'card';
        card.textContent = '…';
        stage.appendChild(card);
      } else if (tab.error) {
        const card = doc.createElement('div');
        card.className = 'card';
        card.textContent = `${copy.loadFailed} (${tab.error})`;
        stage.appendChild(card);
      } else if (tab.isBinary || isMedia) {
        const card = doc.createElement('div');
        card.className = 'card';
        const h4 = doc.createElement('h4');
        h4.textContent = tab.name;
        const p = doc.createElement('p');
        p.textContent = `${copy.binaryCardTitle} · ${formatBytes(tab.sizeBytes)}`;
        const row = doc.createElement('div');
        row.className = 'row';
        if (isMedia && typeof options.onOpenLightbox === 'function') {
          const b = doc.createElement('button');
          b.type = 'button'; b.className = 'btn primary'; b.textContent = copy.openLightbox;
          b.addEventListener('click', () => void options.onOpenLightbox(tab.realPath));
          row.appendChild(b);
        }
        if (typeof options.onOpenLocalFile === 'function') {
          const b1 = doc.createElement('button');
          b1.type = 'button'; b1.className = 'btn'; b1.textContent = copy.openDefault;
          b1.addEventListener('click', () => void options.onOpenLocalFile(tab.realPath, 'default'));
          const b2 = doc.createElement('button');
          b2.type = 'button'; b2.className = 'btn'; b2.textContent = copy.openWith;
          b2.addEventListener('click', () => void options.onOpenLocalFile(tab.realPath, 'open_with'));
          row.append(b1, b2);
        }
        if (typeof options.onRevealLocalFile === 'function') {
          const b3 = doc.createElement('button');
          b3.type = 'button'; b3.className = 'btn'; b3.textContent = copy.revealFolder;
          b3.addEventListener('click', () => void options.onRevealLocalFile(tab.realPath));
          row.appendChild(b3);
        }
        card.append(h4, p, row);
        stage.appendChild(card);
      } else if (isHtml && tab.viewMode !== 'source') {
        if (!tab.allowScripts && (tab.htmlSpaDetected || (tab.sizeBytes > 512 * 1024 && /<script\b/i.test(String(tab.content || ''))))) {
          const spaBanner = doc.createElement('div');
          spaBanner.className = 'banner';
          spaBanner.setAttribute('data-testid', 'ag-aux-html-spa-banner');
          const msgSpan = doc.createElement('span');
          msgSpan.textContent = copy.htmlSpaBanner;
          const enableBtn = doc.createElement('button');
          enableBtn.type = 'button';
          enableBtn.className = 'btn primary';
          enableBtn.setAttribute('data-testid', 'ag-aux-spa-enable-scripts');
          enableBtn.textContent = copy.toggleScripts;
          enableBtn.addEventListener('click', () => {
            void setTabAllowScripts(tab, true);
          });
          spaBanner.append(msgSpan, enableBtn);
          if (typeof options.onOpenLocalFile === 'function') {
            const extBtn = doc.createElement('button');
            extBtn.type = 'button';
            extBtn.className = 'btn';
            extBtn.textContent = copy.openBrowser;
            extBtn.addEventListener('click', () => void options.onOpenLocalFile(tab.realPath, 'browser_html'));
            spaBanner.appendChild(extBtn);
          }
          rootWrap.appendChild(spaBanner);
        }
        const iframe = doc.createElement('iframe');
        iframe.setAttribute('data-testid', 'ag-aux-html-sandbox-iframe');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        iframe.setAttribute('sandbox', getSandboxAttr(tab.allowScripts));
        if (tab.previewTicket?.url) {
          iframe.src = appendPreviewTicketScriptsParam(tab.previewTicket.url, tab.allowScripts);
        } else {
          iframe.srcdoc = buildSafeHtmlSandboxSrcdoc(tab.content, tab.allowScripts);
        }
        stage.appendChild(iframe);
      } else {
        const isRiskyHtml = isHtml && Boolean(tab.htmlRisk?.risky);
        if (isRiskyHtml) {
          const b = doc.createElement('div');
          b.className = 'banner';
          b.setAttribute('data-testid', 'ag-aux-html-risk-banner');
          b.textContent = copy.htmlRiskBanner;
          rootWrap.appendChild(b);
        }
        const ta = doc.createElement('textarea');
        ta.setAttribute('data-testid', 'ag-aux-text-editor');
        ta.setAttribute('data-ag-aux-editor-tab-id', tab.id);
        ta.setAttribute('spellcheck', 'false');
        ta.readOnly = !tab.editable || isRiskyHtml;
        ta.value = isRiskyHtml ? String(tab.content || '').slice(0, HTML_SOURCE_SLICE_LIMIT) : String(tab.content || '');
        const persistEditorView = () => captureEditorStateFromElement(ta, tab);
        ta.addEventListener('scroll', persistEditorView);
        ta.addEventListener('keyup', persistEditorView);
        ta.addEventListener('mouseup', persistEditorView);
        ta.addEventListener('select', persistEditorView);
        ta.addEventListener('blur', persistEditorView);
        if (!ta.readOnly) {
          ta.addEventListener('input', () => {
            tab.content = ta.value;
            tab._pendingCloseWarned = false;
            persistEditorView();
            const nextDirty = tab.content !== tab.savedContent;
            if (nextDirty !== tab.dirty) {
              tab.dirty = nextDirty;
              syncTabDirtyAndSaveUiInPlace(tab);
            }
          });
          ta.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
              e.preventDefault();
              e.stopPropagation();
              persistEditorView();
              if (tab.dirty) void saveTab(tab, false);
            }
          });
        }
        stage.appendChild(ta);
        pendingEditorTa = ta;
      }

      rootWrap.appendChild(stage);
      if (pendingEditorTa) {
        restoreEditorViewState(pendingEditorTa, tab);
      }

      const foot = doc.createElement('div');
      foot.className = 'foot';
      const lineCount = tab.isBinary ? 0 : countLinesFast(tab.content);
      const leftInfo = doc.createElement('span');
      leftInfo.setAttribute('data-ag-aux-foot-left', 'true');
      leftInfo.textContent = tab.isBinary
        ? formatBytes(tab.sizeBytes)
        : `${lineCount} ${copy.linesLabel} · ${formatBytes(tab.sizeBytes)}`;
      const rightInfo = doc.createElement('span');
      rightInfo.textContent = isHtml && tab.viewMode !== 'source'
        ? (tab.allowScripts ? copy.scriptsOn : copy.scriptsOff)
        : (tab.ext || '');
      foot.append(leftInfo, rightInfo);
      rootWrap.appendChild(foot);
    }

    function activateTab(tabId) {
      const bucket = getConvState();
      const target = bucket.tabs.find(t => t.id === tabId);
      if (!target) return;
      captureActiveEditorViewState();
      bucket.activeTabId = tabId;
      if (typeof options.onPluginTabActivated === 'function') {
        try { options.onPluginTabActivated(tabId); } catch { }
      }
      renderTabStrip();
      renderActiveTabBody();
    }

    function closeTab(tabId, force = false, orphanWrapEl = null) {
      const bucket = getConvState();
      const idx = bucket.tabs.findIndex(t => t.id === tabId);
      if (idx === -1) {
        let removedAny = false;
        if (orphanWrapEl && typeof orphanWrapEl.remove === 'function') {
          try { orphanWrapEl.remove(); removedAny = true; } catch { }
        }
        if (doc && typeof doc.querySelectorAll === 'function') {
          for (const el of Array.from(doc.querySelectorAll(`[data-ag-aux-tab-id="${tabId}"], [data-ag-aux-file-close="${tabId}"]`) || [])) {
            const wrap = el.closest?.('[data-ag-aux-file-tab-wrap="true"]') || el;
            try { wrap.remove(); removedAny = true; } catch { }
          }
        }
        for (const other of tabsByConversation.values()) {
          const oIdx = other.tabs.findIndex(t => t.id === tabId);
          if (oIdx !== -1) {
            releaseTabPreviewTicket(other.tabs[oIdx]);
            other.tabs.splice(oIdx, 1);
            if (other.activeTabId === tabId) other.activeTabId = other.tabs.length ? other.tabs[Math.max(0, oIdx - 1)].id : '';
            removedAny = true;
          }
        }
        if (removedAny && !bucket.activeTabId) releaseNativeOcclusion();
        return removedAny;
      }
      const tab = bucket.tabs[idx];
      if (!force && tab.dirty) {
        if (!tab._pendingCloseWarned) {
          tab._pendingCloseWarned = true;
          emitToast(getCopy(getLangNow()).unsavedConfirm, 'warn');
          return false;
        }
      }
      releaseTabPreviewTicket(tab);
      bucket.tabs.splice(idx, 1);
      if (bucket.activeTabId === tabId) {
        bucket.activeTabId = bucket.tabs.length ? bucket.tabs[Math.max(0, idx - 1)].id : '';
      }
      renderTabStrip();
      renderActiveTabBody();
      return true;
    }

    function clearAllTabs() {
      for (const bucket of tabsByConversation.values()) {
        for (const tab of bucket.tabs) releaseTabPreviewTicket(tab);
        bucket.tabs.length = 0;
        bucket.activeTabId = '';
      }
      tabsByConversation.clear();
      releaseNativeOcclusion();
      removeAllPluginTabWraps();
      if (bodyHostEl) {
        try { bodyHostEl.hidden = true; } catch { }
      }
    }

    async function openFile(rawPath, meta = {}) {
      if (!enabled || disposed) return { ok: false, errorCode: 'disabled' };
      const cleanPath = String(rawPath || '').trim();
      const displayPath = extractDisplayLocalPath(cleanPath) || cleanPath;
      if (isNativePassthroughFile(cleanPath) || isNativePassthroughFile(displayPath)) {
        return { ok: false, errorCode: 'native_passthrough', passthrough: true };
      }
      const baseName = displayPath.split(/[\\/]/).pop() || 'file';
      if (MEDIA_EXT_RE.test(baseName) && typeof options.onOpenLightbox === 'function'
          && (typeof options.isLightboxEnabled !== 'function' || options.isLightboxEnabled() !== false)) {
        try { options.onOpenLightbox(cleanPath); } catch { }
        return { ok: true, routedToLightbox: true };
      }
      const convKey = resolveConvKey(meta?.conversationKey);
      if (convKey !== currentConvKey) syncConversationScope(convKey);
      const aux = await ensureHostAuxExpanded(1200);
      if (!aux) {
        emitToast(getCopy(getLangNow()).noSidePanelHint, 'info');
        return { ok: false, errorCode: 'no_side_panel' };
      }
      const bucket = getConvState(currentConvKey);
      const key = normalizePathKey(rawPath);
      const existing = bucket.tabs.find(t => t.pathKey === key);
      if (existing) {
        activateTab(existing.id);
        return { ok: true, reused: true, tabId: existing.id };
      }
      if (bucket.tabs.length >= MAX_OPEN_TABS) {
        emitToast(getCopy(getLangNow()).tabLimitReached, 'warn');
        return { ok: false, errorCode: 'tab_limit_reached' };
      }
      const id = `ag-file-tab-${++tabSeq}`;
      const tab = {
        id,
        pathKey: key,
        realPath: cleanPath,
        workspaceRoot: String(meta.workspaceRoot || ''),
        name: baseName,
        ext: (baseName.includes('.') ? '.' + baseName.split('.').pop().toLowerCase() : ''),
        content: '',
        savedContent: '',
        mtimeMs: 0,
        sizeBytes: 0,
        isBinary: false,
        truncated: false,
        editable: false,
        readOnlyOutsideWorkspace: false,
        htmlRisk: null,
        htmlSpaDetected: false,
        previewTicket: null,
        viewMode: HTML_EXT_RE.test(baseName) ? 'render' : 'source',
        allowScripts: false,
        dirty: false,
        saving: false,
        conflictMtime: null,
        deleted: false,
        loading: true,
        error: '',
        scrollTop: 0,
        scrollLeft: 0,
        selectionStart: null,
        selectionEnd: null,
        selectionDirection: 'none'
      };
      bucket.tabs.push(tab);
      activateTab(id);
      await reloadTab(tab);
      if (disposed || !bucket.tabs.includes(tab)) {
        return { ok: false, errorCode: 'tab_closed' };
      }
      if (tab.realPath) {
        const resolvedKey = normalizePathKey(tab.realPath);
        tab.pathKey = resolvedKey;
        const dup = bucket.tabs.find(t => t !== tab && t.pathKey === resolvedKey);
        if (dup) {
          releaseTabPreviewTicket(tab);
          const idx = bucket.tabs.indexOf(tab);
          if (idx >= 0) bucket.tabs.splice(idx, 1);
          if (bucket === getConvState()) activateTab(dup.id);
          else bucket.activeTabId = dup.id;
          return { ok: true, reused: true, tabId: dup.id, tab: dup };
        }
      }
      return { ok: !tab.error, tabId: id, tab };
    }

    function pathPrefixForKey(key) {
      if (!key) return '';
      const sep = /^[a-z]:\\/i.test(key) ? '\\' : '/';
      return key.endsWith(sep) ? key : `${key}${sep}`;
    }

    function scheduleHtmlTicketRefreshForTabs(tabs) {
      if (!Array.isArray(tabs) || tabs.length === 0 || typeof options.onWorkspaceFs !== 'function') return;
      const seen = new Set();
      for (const tab of tabs) {
        if (!tab || seen.has(tab)) continue;
        seen.add(tab);
        if (!HTML_EXT_RE.test(tab.name) || tab.isBinary) continue;
        void refreshTabHtmlPreviewTicket(tab, null).then((shouldRender) => {
          if (shouldRender && !disposed && isTabStillOpen(tab) && getConvState().activeTabId === tab.id) {
            renderActiveTabBody();
          }
        });
      }
    }

    function applyPathRelocation(oldPath, newPath, explicitName = '') {
      const oldKey = normalizePathKey(oldPath);
      if (!oldKey || !newPath) return [];
      const oldPrefix = pathPrefixForKey(oldKey);
      const oldBaseLen = extractDisplayLocalPath(oldPath).length;
      const newBase = String(newPath).replace(/[\\/]+$/, '');
      const useBackslash = /^[A-Za-z]:\\/.test(newBase) || (newBase.includes('\\') && !newBase.includes('/'));
      const sep = useBackslash ? '\\' : '/';
      const relocatedHtmlTabs = [];
      for (const bucket of tabsByConversation.values()) {
        for (const tab of bucket.tabs) {
          if (tab.pathKey === oldKey) {
            releaseTabPreviewTicket(tab);
            tab.realPath = newPath;
            tab.pathKey = normalizePathKey(newPath);
            tab.name = explicitName || newPath.split(/[\\/]/).pop() || tab.name;
            tab.ext = tab.name.includes('.') ? '.' + tab.name.split('.').pop().toLowerCase() : '';
            if (HTML_EXT_RE.test(tab.name) && !tab.isBinary) relocatedHtmlTabs.push(tab);
          } else if (tab.pathKey.startsWith(oldPrefix)) {
            releaseTabPreviewTicket(tab);
            const curDisplay = extractDisplayLocalPath(tab.realPath);
            const relTail = curDisplay.slice(oldBaseLen).replace(/^[\\/]+/, '');
            const nextFull = relTail ? `${newBase}${sep}${useBackslash ? relTail.replace(/\//g, '\\') : relTail.replace(/\\/g, '/')}` : newBase;
            tab.realPath = nextFull;
            tab.pathKey = normalizePathKey(nextFull);
            if (HTML_EXT_RE.test(tab.name) && !tab.isBinary) relocatedHtmlTabs.push(tab);
          }
        }
      }
      scheduleHtmlTicketRefreshForTabs(relocatedHtmlTabs);
      return relocatedHtmlTabs;
    }

    function handleWorkspaceFileMutated(res) {
      if (!res || !res.ok) return;
      if (res.action === 'rename' && res.oldPath && res.realPath) {
        applyPathRelocation(res.oldPath, res.realPath, res.name || '');
        renderTabStrip();
        if (getConvState().activeTabId) renderActiveTabBody();
      } else if (res.action === 'move' && Array.isArray(res.items)) {
        for (const item of res.items) {
          if (item?.oldPath && item?.realPath && !item.unchanged) {
            applyPathRelocation(item.oldPath, item.realPath, item.name || '');
          }
        }
        renderTabStrip();
        if (getConvState().activeTabId) renderActiveTabBody();
      } else if (
        (res.action === 'write' || res.action === 'modify' || res.action === 'update' || res.action === 'change' || res.action === 'save')
        && (res.realPath || res.path)
      ) {
        const modKey = normalizePathKey(res.realPath || res.path);
        const affectedHtmlTabs = [];
        for (const bucket of tabsByConversation.values()) {
          for (const tab of bucket.tabs) {
            if (tab.pathKey === modKey && HTML_EXT_RE.test(tab.name) && !tab.isBinary) {
              affectedHtmlTabs.push(tab);
            }
          }
        }
        scheduleHtmlTicketRefreshForTabs(affectedHtmlTabs);
      } else if (res.action === 'trash' && res.realPath) {
        const delKey = normalizePathKey(res.realPath);
        const delPrefix = pathPrefixForKey(delKey);
        const curBucket = getConvState();
        for (const bucket of tabsByConversation.values()) {
          for (const tab of [...bucket.tabs]) {
            if (tab.pathKey === delKey || tab.pathKey.startsWith(delPrefix)) {
              if (!tab.dirty) {
                releaseTabPreviewTicket(tab);
                const idx = bucket.tabs.indexOf(tab);
                if (idx >= 0) bucket.tabs.splice(idx, 1);
                if (bucket.activeTabId === tab.id) bucket.activeTabId = bucket.tabs.length ? bucket.tabs[Math.max(0, idx - 1)].id : '';
              } else {
                tab.deleted = true;
              }
            }
          }
        }
        renderTabStrip();
        if (curBucket.activeTabId) renderActiveTabBody();
        else releaseNativeOcclusion();
      }
    }

    function setEnabled(next) {
      enabled = Boolean(next);
      if (!enabled) {
        clearAllTabs();
      }
    }

    function syncTheme(nextTheme = null) {
      if (!bodyHostEl) return;
      const theme = (nextTheme === 'light' || nextTheme === 'dark')
        ? nextTheme
        : (getThemeNow() === 'light' ? 'light' : 'dark');
      try {
        bodyHostEl.setAttribute('data-theme', theme);
        if (theme === 'dark' && bodyHostEl.getAttribute?.('data-panel-tone') === 'light') {
          bodyHostEl.removeAttribute('data-panel-tone');
        }
      } catch { }
      if (typeof options.syncThemeTarget === 'function') {
        try { options.syncThemeTarget(bodyHostEl); } catch { }
      }
    }

    function dispose() {
      disposed = true;
      cancelEditorRestoreRaf();
      clearAllTabs();
      try { panelCollapseObserver?.disconnect?.(); } catch { }
      panelCollapseObserver = null;
      panelCollapseObservedEl = null;
      if (currentStripEl && nativeStripClickListener) {
        try { currentStripEl.removeEventListener('click', nativeStripClickListener, true); } catch { }
      }
      if (bodyHostEl) {
        try { bodyHostEl.remove(); } catch { }
        bodyHostEl = null;
        bodyShadow = null;
      }
      currentStripEl = null;
      currentBodyEl = null;
      nativeStripClickListener = null;
    }

    return {
      openFile,
      activateTab,
      closeTab,
      clearAllTabs,
      syncConversationScope,
      deactivateFileTabs,
      handleWorkspaceFileMutated,
      setEnabled,
      syncTheme,
      dispose,
      getTabs: () => getConvState().tabs.map(t => ({ id: t.id, realPath: t.realPath, name: t.name, dirty: t.dirty, viewMode: t.viewMode, allowScripts: t.allowScripts, hasPreviewTicket: Boolean(t.previewTicket?.url) })),
      getActiveTabId: () => getConvState().activeTabId,
      getConversationKey: () => resolveConvKey(),
      getBodyHost: () => bodyHostEl,
      detectHostAux,
      findHostSidePanelExpandTrigger
    };
  }

  const exported = {
    MAX_OPEN_TABS,
    FORBIDDEN_SANDBOX_FLAGS,
    NATIVE_PASSTHROUGH_EXT_RE,
    AUX_FILE_TABS_I18N,
    isNativePassthroughFile,
    getSandboxAttr,
    appendPreviewTicketScriptsParam,
    buildSafeHtmlSandboxSrcdoc,
    createAuxFileTabsController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGAuxFileTabs = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
