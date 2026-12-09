/**
 * Antigravity 聊天区超长代码块自动折叠与底部操作栏模块 (code-block-collapse.js)
 *
 * 职责：
 * 1. 自动检测聊天内容中的 <pre> 代码块（同时兼容 Antigravity 原生 .md-code-surface > .code-block > .code-line
 *    行节点结构，以及标准 Markdown <pre><code> 文本换行结构），超过阈值（默认 12 行）时自动折叠为紧凑预览。
 * 2. 在代码块底部紧贴挂载轻量操作栏，提供「展开/收起」与「复制」按钮，
 *    无需为了收起或复制代码反复滚回代码块顶部右上角。
 * 3. 采用非破坏性 DOM 增强（不移动 <pre> 节点、不改写代码正文），
 *    尊重用户手动展开/收起状态，兼容深浅色主题、流式输出与热重载清理。
 */
(function (rootScope) {
  'use strict';

  const CODE_COLLAPSE_STYLE_ID = 'ag-code-block-collapse-styles';
  const CODE_COLLAPSE_BAR_ATTR = 'data-ag-code-collapse-bar';
  const CODE_COLLAPSE_ENHANCED_ATTR = 'data-ag-code-collapse-enhanced';
  const CODE_COLLAPSE_STATE_ATTR = 'data-ag-code-collapsed';
  const CODE_COLLAPSE_USER_ATTR = 'data-ag-code-user-state';
  const CODE_COLLAPSE_LINES_ATTR = 'data-ag-code-lines';
  const CODE_COLLAPSE_IGNORE_ATTR = 'data-ag-code-collapse-ignore';
  const CODE_COLLAPSE_STORAGE_KEY = 'ag_code_collapse_prefs_v1';

  const DEFAULT_THRESHOLD_LINES = 12;
  const DEFAULT_PREVIEW_LINES = 6;
  const SCAN_DEBOUNCE_MS = 180;

  const COPY_DICT = Object.freeze({
    'zh-CN': Object.freeze({
      expand: '展开代码',
      collapse: '收起代码',
      copy: '复制',
      copied: '已复制',
      copyFailed: '复制失败',
      collapsedSummary: (hidden, total) => `已折叠，共 ${total} 行（隐藏 ${hidden} 行）`,
      expandedSummary: (total) => `共 ${total} 行`
    }),
    'zh-TW': Object.freeze({
      expand: '展開程式碼',
      collapse: '收起程式碼',
      copy: '複製',
      copied: '已複製',
      copyFailed: '複製失敗',
      collapsedSummary: (hidden, total) => `已摺疊，共 ${total} 行（隱藏 ${hidden} 行）`,
      expandedSummary: (total) => `共 ${total} 行`
    }),
    en: Object.freeze({
      expand: 'Expand',
      collapse: 'Collapse',
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      collapsedSummary: (hidden, total) => `Collapsed · ${total} lines (${hidden} hidden)`,
      expandedSummary: (total) => `${total} lines`
    })
  });

  function resolveCopy(lang) {
    const raw = String(lang || 'zh-CN').toLowerCase();
    if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk')) return COPY_DICT['zh-TW'];
    if (raw.startsWith('zh')) return COPY_DICT['zh-CN'];
    return COPY_DICT.en;
  }

  function normalizePrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const enabled = src.enabled !== false;
    const rawThreshold = Number(src.thresholdLines);
    const thresholdLines = Number.isFinite(rawThreshold) && rawThreshold >= 3
      ? Math.min(200, Math.round(rawThreshold))
      : DEFAULT_THRESHOLD_LINES;
    const rawPreview = Number(src.previewLines);
    const previewLines = Number.isFinite(rawPreview) && rawPreview >= 2
      ? Math.min(thresholdLines - 1, Math.round(rawPreview))
      : Math.min(DEFAULT_PREVIEW_LINES, Math.max(2, thresholdLines - 1));
    return { enabled, thresholdLines, previewLines };
  }

  function readStoredPrefs(win) {
    try {
      const storage = win && win.localStorage;
      if (!storage) return normalizePrefs(null);
      const raw = storage.getItem(CODE_COLLAPSE_STORAGE_KEY);
      if (!raw) return normalizePrefs(null);
      return normalizePrefs(JSON.parse(raw));
    } catch {
      return normalizePrefs(null);
    }
  }

  function getCodeLineNodes(preEl) {
    if (!preEl || typeof preEl.querySelectorAll !== 'function') return [];
    const lines = preEl.querySelectorAll('.code-line');
    return lines && lines.length > 0 ? Array.from(lines) : [];
  }

  /**
   * 统计 <pre> 代码块的有效行数：
   * 1. 优先统计 Antigravity 原生 .code-line 节点数；
   * 2. 回退至标准 <pre><code> 的换行符统计（忽略末尾单个换行符）。
   */
  function countCodeLines(preEl) {
    if (!preEl) return 0;
    const lineNodes = getCodeLineNodes(preEl);
    if (lineNodes.length > 0) return lineNodes.length;
    const codeEl = typeof preEl.querySelector === 'function' ? preEl.querySelector('code') : null;
    const text = String((codeEl ? codeEl.textContent : preEl.textContent) || '');
    if (!text) return 0;
    const normalized = text.replace(/\r\n/g, '\n').replace(/\n$/, '');
    if (!normalized) return 0;
    return normalized.split('\n').length;
  }

  /**
   * 提取纯代码正文用于底部一键复制：
   * 1. Antigravity 原生 .code-line 结构按 .line-content 逐行拼接 \n（不混入顶部语言标题栏）；
   * 2. 回退至标准 <code> / <pre> 文本。
   */
  function extractCodeText(preEl) {
    if (!preEl) return '';
    const lineNodes = getCodeLineNodes(preEl);
    if (lineNodes.length > 0) {
      return lineNodes
        .map((lineEl) => {
          const contentEl = typeof lineEl.querySelector === 'function' ? lineEl.querySelector('.line-content') : null;
          return String((contentEl ? contentEl.textContent : lineEl.textContent) || '');
        })
        .join('\n');
    }
    const codeEl = typeof preEl.querySelector === 'function' ? preEl.querySelector('code') : null;
    return String((codeEl ? codeEl.textContent : preEl.textContent) || '');
  }

  function shouldSkipPre(preEl) {
    if (!preEl || !preEl.parentNode) return true;
    if (typeof preEl.getAttribute === 'function' && preEl.getAttribute(CODE_COLLAPSE_IGNORE_ATTR) === 'true') {
      return true;
    }
    if (typeof preEl.closest === 'function') {
      if (preEl.closest(`[${CODE_COLLAPSE_IGNORE_ATTR}="true"]`)) return true;
      if (preEl.closest('[contenteditable="true"], textarea, input')) return true;
      if (preEl.closest('#ag-meter-root, #ag-context-meter-panel, [data-ag-meter-ui="true"]')) return true;
    }
    return false;
  }

  function ensureStyles(doc, previewLines) {
    if (!doc || !doc.head) return;
    const existing = doc.getElementById(CODE_COLLAPSE_STYLE_ID);
    const maxHeightRem = Math.max(4, Number(previewLines || DEFAULT_PREVIEW_LINES) * 1.45);
    const cssText = `
      /* Antigravity 原生 .md-code-surface 结构：仅折叠内部 .code-block 正文，保留顶栏完整可见 */
      pre[${CODE_COLLAPSE_STATE_ATTR}="true"] .code-block {
        max-height: ${maxHeightRem.toFixed(2)}rem !important;
        overflow-y: hidden !important;
        position: relative !important;
        mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
      }
      /* 标准 Markdown <pre><code> 兜底折叠 */
      pre[${CODE_COLLAPSE_STATE_ATTR}="true"]:not(:has(.code-block)) {
        max-height: ${maxHeightRem.toFixed(2)}rem !important;
        overflow-y: hidden !important;
        position: relative !important;
        mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: -6px;
        margin-bottom: 10px;
        padding: 5px 12px;
        border-radius: 0 0 10px 10px;
        border: 1px solid rgba(128, 128, 128, 0.22);
        border-top: 1px solid rgba(128, 128, 128, 0.14);
        background: rgba(128, 128, 128, 0.08);
        font-size: 12px;
        line-height: 1.4;
        color: inherit;
        user-select: none;
        box-sizing: border-box;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-meta {
        opacity: 0.78;
        font-size: 11.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 24px;
        padding: 0 9px;
        border-radius: 6px;
        border: 1px solid rgba(128, 128, 128, 0.28);
        background: rgba(128, 128, 128, 0.1);
        color: inherit;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:hover,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:focus-visible {
        background: rgba(128, 128, 128, 0.22);
        border-color: rgba(128, 128, 128, 0.45);
      }
    `;
    if (existing) {
      if (existing.textContent !== cssText) existing.textContent = cssText;
      return;
    }
    const style = doc.createElement('style');
    style.id = CODE_COLLAPSE_STYLE_ID;
    style.textContent = cssText;
    doc.head.appendChild(style);
  }

  function copyTextToClipboard(text, win, doc) {
    try {
      if (win && win.navigator && win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        return Promise.resolve(win.navigator.clipboard.writeText(text)).then(() => true).catch(() => false);
      }
    } catch { }
    try {
      if (doc && doc.body && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        doc.body.appendChild(ta);
        ta.select();
        const ok = Boolean(doc.execCommand('copy'));
        doc.body.removeChild(ta);
        return Promise.resolve(ok);
      }
    } catch { }
    return Promise.resolve(false);
  }

  function createCodeBlockCollapseController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    let currentLang = deps.lang || 'zh-CN';
    let prefs = deps.prefs ? normalizePrefs(deps.prefs) : readStoredPrefs(win);
    let observer = null;
    let scanTimer = null;
    let started = false;

    const barMap = new Map();

    function findExistingBar(preEl) {
      const mapped = barMap.get(preEl);
      if (mapped && mapped.parentNode) return mapped;
      const next = preEl.nextElementSibling;
      if (next && typeof next.getAttribute === 'function' && next.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true') {
        barMap.set(preEl, next);
        return next;
      }
      return null;
    }

    function updateBarView(preEl, barEl, totalLines) {
      const copy = resolveCopy(currentLang);
      const isCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
      const hiddenLines = Math.max(0, totalLines - prefs.previewLines);
      const metaEl = barEl.querySelector('.ag-cc-meta');
      const toggleBtn = barEl.querySelector('button[data-ag-cc-action="toggle"]');
      const copyBtn = barEl.querySelector('button[data-ag-cc-action="copy"]');

      if (metaEl) {
        metaEl.textContent = isCollapsed
          ? copy.collapsedSummary(hiddenLines, totalLines)
          : copy.expandedSummary(totalLines);
      }
      if (toggleBtn) {
        toggleBtn.textContent = isCollapsed ? copy.expand : copy.collapse;
        toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      }
      if (copyBtn && copyBtn.getAttribute('data-ag-cc-copied') !== 'true') {
        copyBtn.textContent = copy.copy;
      }
    }

    function detachBar(preEl) {
      const bar = findExistingBar(preEl);
      if (bar && bar.parentNode) {
        bar.parentNode.removeChild(bar);
      }
      barMap.delete(preEl);
      if (preEl && typeof preEl.removeAttribute === 'function') {
        preEl.removeAttribute(CODE_COLLAPSE_ENHANCED_ATTR);
        preEl.removeAttribute(CODE_COLLAPSE_STATE_ATTR);
        preEl.removeAttribute(CODE_COLLAPSE_USER_ATTR);
        preEl.removeAttribute(CODE_COLLAPSE_LINES_ATTR);
      }
    }

    function attachOrUpdateBar(preEl, totalLines) {
      if (!doc || !preEl.parentNode) return;
      let bar = findExistingBar(preEl);
      if (!bar) {
        bar = doc.createElement('div');
        bar.setAttribute(CODE_COLLAPSE_BAR_ATTR, 'true');
        bar.setAttribute(CODE_COLLAPSE_IGNORE_ATTR, 'true');

        const meta = doc.createElement('span');
        meta.className = 'ag-cc-meta';

        const actions = doc.createElement('span');
        actions.className = 'ag-cc-actions';

        const toggleBtn = doc.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'ag-cc-btn';
        toggleBtn.setAttribute('data-ag-cc-action', 'toggle');
        toggleBtn.addEventListener('click', (ev) => {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          const curCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
          const nextCollapsed = !curCollapsed;
          preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, nextCollapsed ? 'true' : 'false');
          preEl.setAttribute(CODE_COLLAPSE_USER_ATTR, nextCollapsed ? 'collapsed' : 'expanded');
          updateBarView(preEl, bar, countCodeLines(preEl));
        });

        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ag-cc-btn';
        copyBtn.setAttribute('data-ag-cc-action', 'copy');
        copyBtn.addEventListener('click', (ev) => {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          const text = extractCodeText(preEl);
          const copyDict = resolveCopy(currentLang);
          const customCopy = typeof deps.copyText === 'function'
            ? Promise.resolve(deps.copyText(text))
            : copyTextToClipboard(text, win, doc);
          customCopy.then((ok) => {
            copyBtn.setAttribute('data-ag-cc-copied', 'true');
            copyBtn.textContent = ok ? copyDict.copied : copyDict.copyFailed;
            setTimeout(() => {
              copyBtn.removeAttribute('data-ag-cc-copied');
              copyBtn.textContent = resolveCopy(currentLang).copy;
            }, 1500);
          });
        });

        actions.appendChild(toggleBtn);
        actions.appendChild(copyBtn);
        bar.appendChild(meta);
        bar.appendChild(actions);

        if (preEl.nextSibling) {
          preEl.parentNode.insertBefore(bar, preEl.nextSibling);
        } else {
          preEl.parentNode.appendChild(bar);
        }
        barMap.set(preEl, bar);
      }

      const userState = preEl.getAttribute(CODE_COLLAPSE_USER_ATTR);
      if (userState === 'expanded') {
        preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'false');
      } else if (userState === 'collapsed') {
        preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'true');
      } else {
        preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'true');
      }
      preEl.setAttribute(CODE_COLLAPSE_ENHANCED_ATTR, 'true');
      preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(totalLines));
      updateBarView(preEl, bar, totalLines);
    }

    function scanOnce() {
      if (!doc || !prefs.enabled) return 0;
      ensureStyles(doc, prefs.previewLines);
      const pres = typeof doc.querySelectorAll === 'function' ? doc.querySelectorAll('pre') : [];
      let enhancedCount = 0;
      for (let i = 0; i < pres.length; i += 1) {
        const preEl = pres[i];
        if (shouldSkipPre(preEl)) continue;
        const lines = countCodeLines(preEl);
        if (lines > prefs.thresholdLines) {
          attachOrUpdateBar(preEl, lines);
          enhancedCount += 1;
        } else if (preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) === 'true') {
          detachBar(preEl);
        }
      }
      return enhancedCount;
    }

    function scheduleScan() {
      if (!started || !prefs.enabled) return;
      if (scanTimer) clearTimeout(scanTimer);
      scanTimer = setTimeout(() => {
        scanTimer = null;
        try { scanOnce(); } catch { }
      }, SCAN_DEBOUNCE_MS);
    }

    function start() {
      if (started || !doc) return;
      started = true;
      if (prefs.enabled) {
        ensureStyles(doc, prefs.previewLines);
        scanOnce();
      }
      const MutationObserverCtor = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (MutationObserverCtor && doc.body) {
        observer = new MutationObserverCtor((mutations) => {
          for (let i = 0; i < mutations.length; i += 1) {
            const m = mutations[i];
            if (m.target && typeof m.target.getAttribute === 'function' && m.target.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true') {
              continue;
            }
            scheduleScan();
            return;
          }
        });
        observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      }
    }

    function setLang(nextLang) {
      currentLang = nextLang || 'zh-CN';
      for (const [preEl, barEl] of barMap.entries()) {
        if (!preEl || !barEl || !barEl.parentNode) continue;
        updateBarView(preEl, barEl, countCodeLines(preEl));
      }
    }

    function setPrefs(nextPrefs) {
      prefs = normalizePrefs(nextPrefs);
      if (!prefs.enabled) {
        for (const preEl of Array.from(barMap.keys())) {
          detachBar(preEl);
        }
        return prefs;
      }
      ensureStyles(doc, prefs.previewLines);
      scanOnce();
      return prefs;
    }

    function dispose() {
      started = false;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      for (const preEl of Array.from(barMap.keys())) {
        detachBar(preEl);
      }
      barMap.clear();
      if (doc) {
        const style = doc.getElementById(CODE_COLLAPSE_STYLE_ID);
        if (style && style.parentNode) style.parentNode.removeChild(style);
      }
    }

    return {
      start,
      scanOnce,
      setLang,
      setPrefs,
      getPrefs: () => ({ ...prefs }),
      dispose
    };
  }

  const exported = {
    CODE_COLLAPSE_STYLE_ID,
    CODE_COLLAPSE_BAR_ATTR,
    CODE_COLLAPSE_ENHANCED_ATTR,
    CODE_COLLAPSE_STATE_ATTR,
    CODE_COLLAPSE_USER_ATTR,
    CODE_COLLAPSE_STORAGE_KEY,
    DEFAULT_THRESHOLD_LINES,
    DEFAULT_PREVIEW_LINES,
    normalizePrefs,
    countCodeLines,
    extractCodeText,
    shouldSkipPre,
    createCodeBlockCollapseController
  };

  if (rootScope) {
    rootScope.AGCodeBlockCollapse = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
