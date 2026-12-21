/**
 * 共享轻量横向溢出滚动增强器 (hstrip-nav.js)
 *
 * 职责：
 * 1. 强制隐藏宿主/Chromium 浮压滚动条（!important 双重隔离 + scrollbar-none 标记），保护紧凑胶囊下半区点击热区；
 * 2. 由 ResizeObserver / MutationObserver / scroll 动态维护 data-overflow-left 与 data-overflow-right，
 *    自动呈现边缘渐隐遮罩与不侵占热区的紧凑 < / > 滚动微调按钮（浅色/深色自适应回退 + RTL 负 scrollLeft 坐标支持）；
 * 3. 将非 Ctrl/Cmd 的普通鼠标纵向 wheel(deltaY) 映射为横向滚动（到头自动交还页面纵滚，按 rAF 合帧），
 *    保留 5px 防误触左键拖拽平移与键盘聚焦 scrollIntoView；
 * 4. 完整支持 Light DOM 与 Shadow DOM，并在 dispose() 中零残留清理监听与观察器。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  }
  if (root && typeof root === 'object') {
    root.AGHStripNav = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STYLE_ID = 'ag-hstrip-nav-styles';
  const BOUND_KEY = '__agHStripNavHandle';
  const WHEEL_BOUND_KEY = '__agHStripWheelDispose';

  function isStripRtl(stripEl, winOverride) {
    try {
      if (stripEl?.getAttribute?.('dir') === 'rtl') return true;
      const win = winOverride || stripEl?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (win?.getComputedStyle?.(stripEl)?.direction === 'rtl') return true;
    } catch { }
    return false;
  }

  function clampStripScroll(val, maxScroll, rtl) {
    return rtl ? Math.max(-maxScroll, Math.min(0, val)) : Math.max(0, Math.min(maxScroll, val));
  }

  function handleHorizontalWheelEvent(stripEl, e) {
    if (!stripEl || !e || e.ctrlKey || e.metaKey) return false;
    const sw = Math.round(Number(stripEl.scrollWidth || 0));
    const cw = Math.round(Number(stripEl.clientWidth || 0));
    const maxScroll = Math.max(0, sw - cw);
    if (maxScroll <= 1) return false;
    const dx = Number(e.deltaX || 0);
    let dy = Number(e.deltaY || 0);
    if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return false;
    if (e.deltaMode === 1) dy *= 40;
    else if (e.deltaMode === 2) dy *= Math.max(240, cw);
    const rtl = isStripRtl(stripEl);
    const stepDelta = rtl ? -dy : dy;
    const cur = clampStripScroll(Number(stripEl.scrollLeft || 0), maxScroll, rtl);
    const absCur = Math.abs(cur);
    const canLeft = rtl ? absCur < maxScroll - 1 : absCur > 1;
    const canRight = rtl ? absCur > 1 : absCur < maxScroll - 1;
    const wantsVisualRight = stepDelta > 0;
    if ((wantsVisualRight && !canRight) || (!wantsVisualRight && !canLeft)) return false;
    e.preventDefault?.();
    e.stopPropagation?.();
    const next = clampStripScroll(cur + stepDelta, maxScroll, rtl);
    if (typeof stripEl.scrollTo === 'function') {
      try {
        stripEl.scrollTo({ left: next, behavior: 'instant' });
        return true;
      } catch { }
    }
    stripEl.scrollLeft = next;
    return true;
  }

  function bindHorizontalWheelScroll(stripEl) {
    if (!stripEl || typeof stripEl.addEventListener !== 'function') return () => {};
    try {
      stripEl.setAttribute?.('data-native-scrollbar', 'true');
      removeClassSafe(stripEl, 'scrollbar-none');
    } catch { }
    if (typeof stripEl[WHEEL_BOUND_KEY] === 'function') {
      return stripEl[WHEEL_BOUND_KEY];
    }
    const onWheel = (e) => {
      handleHorizontalWheelEvent(stripEl, e);
    };
    stripEl.addEventListener('wheel', onWheel, { passive: false });
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      try { stripEl.removeEventListener('wheel', onWheel); } catch { }
      try { delete stripEl[WHEEL_BOUND_KEY]; } catch { stripEl[WHEEL_BOUND_KEY] = null; }
    };
    stripEl[WHEEL_BOUND_KEY] = dispose;
    return dispose;
  }

  const HSTRIP_CSS = `
    .ag-hstrip-scroller {
      display: flex;
      flex-wrap: nowrap !important;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: none !important;
      -ms-overflow-style: none !important;
      scroll-padding-inline: 28px;
    }
    .ag-hstrip-scroller::-webkit-scrollbar {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
    }
    .ag-hstrip-scroller[data-overflow-left="true"]:not([data-overflow-right="true"]) {
      -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 100%);
      mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 100%);
    }
    .ag-hstrip-scroller[data-overflow-right="true"]:not([data-overflow-left="true"]) {
      -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
      mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
    }
    .ag-hstrip-scroller[data-overflow-left="true"][data-overflow-right="true"] {
      -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
      mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
    }
    .ag-hstrip-scroller.is-panning {
      cursor: grabbing !important;
      user-select: none !important;
      -webkit-user-select: none !important;
      scroll-behavior: auto !important;
    }
    .ag-hstrip-box {
      --ag-hs-btn-bg: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #22252d)));
      --ag-hs-btn-fg: var(--ag-host-fg, #f4f4f6);
      --ag-hs-btn-border: var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.28)));
      --ag-hs-btn-hover-bg: var(--ag-panel-row-bg, var(--ag-panel-surface, #2b303b));
      --ag-hs-btn-shadow: 0 2px 8px rgba(0, 0, 0, 0.32);
      position: relative;
      display: flex;
      align-items: center;
      min-width: 0;
      max-width: 100%;
    }
    :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-hstrip-box,
    :host([data-panel-tone="light"]) .ag-hstrip-box,
    :root[data-theme="light"]:not([data-panel-tone="dark"]) .ag-hstrip-box,
    :root[data-panel-tone="light"] .ag-hstrip-box,
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-hstrip-box,
    [data-panel-tone="light"] .ag-hstrip-box,
    [data-ag-page-theme="light"] .ag-hstrip-box,
    .th-light .ag-hstrip-box,
    .ag-hstrip-box[data-theme="light"] {
      --ag-hs-btn-bg: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff)));
      --ag-hs-btn-fg: var(--ag-host-fg, #1c1d22);
      --ag-hs-btn-border: var(--ag-host-control-border, var(--ag-host-border, rgba(15, 23, 42, 0.22)));
      --ag-hs-btn-hover-bg: var(--ag-panel-row-bg, var(--ag-panel-surface, #f4f4f6));
      --ag-hs-btn-shadow: 0 2px 8px rgba(15, 23, 42, 0.14);
    }
    .ag-hstrip-box > .ag-hstrip-scroller {
      flex: 1 1 auto;
      min-width: 0;
    }
    .ag-hstrip-btn {
      position: absolute;
      top: 0;
      bottom: 0;
      margin: auto 0;
      z-index: 6;
      display: none;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 22px;
      padding: 0;
      border-radius: 999px;
      border: 1px solid var(--ag-hs-btn-border);
      background: var(--ag-hs-btn-bg);
      color: var(--ag-hs-btn-fg);
      box-shadow: var(--ag-hs-btn-shadow);
      font-size: 11px;
      line-height: 1;
      cursor: pointer;
      transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), border-color 140ms ease, background-color 140ms ease, color 140ms ease;
    }
    .ag-hstrip-btn[data-ag-hstrip-dir="left"] { left: 2px; }
    .ag-hstrip-btn[data-ag-hstrip-dir="right"] { right: 2px; }
    .ag-hstrip-box[data-overflow-left="true"] > .ag-hstrip-btn[data-ag-hstrip-dir="left"],
    .ag-hstrip-box[data-overflow-right="true"] > .ag-hstrip-btn[data-ag-hstrip-dir="right"] {
      display: inline-flex;
    }
    .ag-hstrip-btn:hover {
      border-color: var(--ag-host-fg, var(--ag-hs-btn-fg));
      background: var(--ag-hs-btn-hover-bg);
      color: var(--ag-hs-btn-fg);
    }
    .ag-hstrip-btn:active {
      transform: scale(0.94);
    }
    .ag-hstrip-btn:focus-visible {
      outline: 2px solid var(--ag-host-control-border, var(--ag-hs-btn-fg));
      outline-offset: 1px;
      opacity: 1;
      pointer-events: auto;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-hstrip-btn { transition: none; }
    }
  `;

  function ensureStylesForNode(node, docOverride) {
    try {
      const doc = docOverride || node?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc || typeof doc.createElement !== 'function') return;
      const rootNode = typeof node?.getRootNode === 'function' ? node.getRootNode() : doc;
      // Only treat real ShadowRoot (with .host) as a shadow injection root; never inject <style> into a DocumentFragment.
      const isShadowRoot = Boolean(rootNode && rootNode !== doc && rootNode.host && typeof rootNode.querySelector === 'function');
      if (isShadowRoot) {
        if (rootNode.querySelector(`#${STYLE_ID}`)) return;
        const st = doc.createElement('style');
        st.id = STYLE_ID;
        st.textContent = HSTRIP_CSS;
        rootNode.appendChild(st);
      } else {
        if (doc.getElementById?.(STYLE_ID)) return;
        const st = doc.createElement('style');
        st.id = STYLE_ID;
        st.textContent = HSTRIP_CSS;
        (doc.head || doc.documentElement || doc.body)?.appendChild?.(st);
      }
    } catch { }
  }

  function detectLightContext(node, doc) {
    try {
      const checkNode = (el) => {
        if (!el || typeof el.getAttribute !== 'function') return null;
        const tone = el.getAttribute('data-panel-tone');
        if (tone === 'light') return true;
        if (tone === 'dark') return false;
        const pageTheme = el.getAttribute('data-ag-page-theme');
        if (pageTheme === 'light') return true;
        if (pageTheme === 'dark') return false;
        const th = el.getAttribute('data-theme');
        if (th === 'light') return true;
        if (th === 'dark') return false;
        if (el.classList?.contains?.('th-light')) return true;
        return null;
      };
      let cur = node;
      let steps = 0;
      while (cur && steps < 16) {
        const hit = checkNode(cur);
        if (hit !== null) return hit;
        cur = cur.parentElement || cur.parentNode || null;
        if (cur && cur.host) {
          const hostHit = checkNode(cur.host);
          if (hostHit !== null) return hostHit;
          cur = cur.host.parentElement || null;
        }
        steps++;
      }
      const rootHit = checkNode(doc?.documentElement);
      if (rootHit !== null) return rootHit;
      const bodyHit = checkNode(doc?.body);
      if (bodyHit !== null) return bodyHit;
    } catch { }
    return false;
  }

  function resolveArrowLabel(dir, options = {}) {
    const custom = dir === 'left' ? options.prevLabel : options.nextLabel;
    if (typeof custom === 'string' && custom.trim()) return custom.trim();
    const key = dir === 'left' ? 'accountsPage.pagePrev' : 'accountsPage.pageNext';
    try {
      const trFn = (typeof t === 'function' ? t : (typeof globalThis !== 'undefined' && typeof globalThis.t === 'function' ? globalThis.t : null));
      if (trFn) {
        const res = trFn(key);
        if (typeof res === 'string' && res.trim() && res !== key) return res.trim();
      }
    } catch { }
    return dir === 'left' ? '‹' : '›';
  }

  function addClassSafe(el, cls) {
    if (!el) return;
    if (el.classList && typeof el.classList.add === 'function') {
      el.classList.add(cls);
      return;
    }
    const cur = String(el.className || '').split(/\s+/).filter(Boolean);
    if (!cur.includes(cls)) {
      cur.push(cls);
      el.className = cur.join(' ');
    }
  }

  function removeClassSafe(el, cls) {
    if (!el) return;
    if (el.classList && typeof el.classList.remove === 'function') {
      el.classList.remove(cls);
      return;
    }
    const cur = String(el.className || '').split(/\s+/).filter((x) => x && x !== cls);
    el.className = cur.join(' ');
  }

  function makeArrowBtn(doc, dir, label) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'ag-hstrip-btn';
    btn.setAttribute('data-ag-hstrip-dir', dir);
    btn.setAttribute('data-ag-plugin-i18n', 'true');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('tabindex', '-1');
    btn.innerHTML = dir === 'left'
      ? '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return btn;
  }

  function enhanceHorizontalStrip(stripEl, options = {}) {
    if (!stripEl || typeof stripEl.addEventListener !== 'function') {
      return { update() {}, dispose() {}, box: null };
    }
    if (stripEl[BOUND_KEY] && !stripEl[BOUND_KEY].disposed) {
      stripEl[BOUND_KEY].update();
      return stripEl[BOUND_KEY];
    }

    const doc = options.doc || stripEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = options.win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    ensureStylesForNode(stripEl, doc);
    addClassSafe(stripEl, 'scrollbar-none');
    addClassSafe(stripEl, 'ag-hstrip-scroller');

    const showButtons = options.showButtons !== false;
    const enableDrag = options.enableDrag !== false;
    const stepPxOpt = Number(options.stepPx) || 0;

    let boxEl = options.boxEl || null;
    let createdBox = false;
    let leftBtn = null;
    let rightBtn = null;

    if (showButtons && doc && typeof doc.createElement === 'function') {
      const parent = stripEl.parentElement || stripEl.parentNode;
      const parentIsFragment = Boolean(parent && parent.nodeType === 11 && !parent.host);
      if (!boxEl && parent && !parentIsFragment && typeof parent.insertBefore === 'function' && !String(parent.className || '').includes('ag-hstrip-box')) {
        boxEl = doc.createElement('div');
        boxEl.className = 'ag-hstrip-box';
        boxEl.setAttribute('data-ag-plugin-i18n', 'true');
        parent.insertBefore(boxEl, stripEl);
        boxEl.appendChild(stripEl);
        createdBox = true;
      } else if (!boxEl && parent && String(parent.className || '').includes('ag-hstrip-box')) {
        boxEl = parent;
      }
      if (boxEl) {
        leftBtn = boxEl.querySelector?.('[data-ag-hstrip-dir="left"]') || makeArrowBtn(doc, 'left', resolveArrowLabel('left', options));
        rightBtn = boxEl.querySelector?.('[data-ag-hstrip-dir="right"]') || makeArrowBtn(doc, 'right', resolveArrowLabel('right', options));
        if (!leftBtn.parentElement) boxEl.appendChild(leftBtn);
        if (!rightBtn.parentElement) boxEl.appendChild(rightBtn);
      }
    }

    const isRtl = () => isStripRtl(stripEl, win);

    const clampScroll = (val, maxScroll, rtl) => clampStripScroll(val, maxScroll, rtl);

    // 整数几何与属性脏检查缓存，避免每次滚动/滚轮微事件重复读写 DOM 属性引发回流
    let lastScrollLeftInt = -1;
    let lastScrollWidthInt = -1;
    let lastClientWidthInt = -1;
    let lastRtl = null;
    let lastOverflowLeft = null;
    let lastOverflowRight = null;
    let lastLightTheme = null;
    let lastLeftLabel = '';
    let lastRightLabel = '';
    let cachedOverflow = { left: false, right: false, maxScroll: 0, rtl: false };

    // requestAnimationFrame 合并调度状态（同时合帧处理 wheel 增量与溢出遮罩更新）
    let pendingUpdateRaf = null;
    let initRafId = null;
    let pendingWheelDelta = 0;
    let pendingThemeSync = false;
    let deferredWhileHidden = false;
    const perfStats = {
      rafScheduled: 0,
      rafExecuted: 0,
      attrWrites: 0,
      dirtySkips: 0
    };

    const getRaf = () => {
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame.bind(win);
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame;
      return null;
    };
    const getCancelRaf = () => {
      if (win && typeof win.cancelAnimationFrame === 'function') return win.cancelAnimationFrame.bind(win);
      if (typeof cancelAnimationFrame === 'function') return cancelAnimationFrame;
      return null;
    };

    const computeOverflow = (forceRead = false) => {
      const swInt = Math.round(Number(stripEl.scrollWidth || 0));
      const cwInt = Math.round(Number(stripEl.clientWidth || 0));
      const slInt = Math.round(Math.abs(Number(stripEl.scrollLeft || 0)));
      const rtl = isRtl();
      if (!forceRead && slInt === lastScrollLeftInt && swInt === lastScrollWidthInt && cwInt === lastClientWidthInt && rtl === lastRtl) {
        return { ...cachedOverflow, unchanged: true };
      }
      lastScrollLeftInt = slInt;
      lastScrollWidthInt = swInt;
      lastClientWidthInt = cwInt;
      lastRtl = rtl;
      const maxScroll = Math.max(0, swInt - cwInt);
      if (maxScroll <= 1) {
        cachedOverflow = { left: false, right: false, maxScroll: 0, rtl };
      } else if (rtl) {
        // In Chromium RTL negative-scrollLeft coordinates, scrollLeft=0 aligns to visual right edge,
        // so initial overflow lies to visual LEFT and grows toward -maxScroll.
        cachedOverflow = {
          left: slInt < maxScroll - 1,
          right: slInt > 1,
          maxScroll,
          rtl: true
        };
      } else {
        cachedOverflow = {
          left: slInt > 1,
          right: slInt < maxScroll - 1,
          maxScroll,
          rtl: false
        };
      }
      return { ...cachedOverflow, unchanged: false };
    };

    const syncThemeAttr = (force = false) => {
      if (!boxEl || typeof boxEl.setAttribute !== 'function') return;
      const isLight = detectLightContext(stripEl, doc);
      if (!force && isLight === lastLightTheme) return;
      lastLightTheme = isLight;
      if (isLight) boxEl.setAttribute('data-theme', 'light');
      else boxEl.removeAttribute?.('data-theme');
      perfStats.attrWrites += 1;
    };

    const applyOverflowAttrs = (left, right, force = false) => {
      const leftChanged = force || left !== lastOverflowLeft;
      const rightChanged = force || right !== lastOverflowRight;
      if (!leftChanged && !rightChanged) return false;
      lastOverflowLeft = left;
      lastOverflowRight = right;
      const applyTo = (node) => {
        if (!node || typeof node.setAttribute !== 'function') return;
        if (leftChanged) {
          if (left) node.setAttribute('data-overflow-left', 'true');
          else node.removeAttribute?.('data-overflow-left');
          perfStats.attrWrites += 1;
        }
        if (rightChanged) {
          if (right) node.setAttribute('data-overflow-right', 'true');
          else node.removeAttribute?.('data-overflow-right');
          perfStats.attrWrites += 1;
        }
      };
      applyTo(stripEl);
      if (boxEl) applyTo(boxEl);
      return true;
    };

    const flushUpdate = (opts = {}) => {
      if (handle.disposed) return;
      const force = Boolean(opts.force);
      const needTheme = force || opts.syncTheme !== false || pendingThemeSync;
      pendingThemeSync = false;
      if (needTheme) syncThemeAttr(force);
      if (leftBtn) {
        const lbl = resolveArrowLabel('left', options);
        if (force || lbl !== lastLeftLabel) {
          lastLeftLabel = lbl;
          leftBtn.setAttribute('aria-label', lbl);
          perfStats.attrWrites += 1;
        }
      }
      if (rightBtn) {
        const lbl = resolveArrowLabel('right', options);
        if (force || lbl !== lastRightLabel) {
          lastRightLabel = lbl;
          rightBtn.setAttribute('aria-label', lbl);
          perfStats.attrWrites += 1;
        }
      }
      const { left, right, unchanged } = computeOverflow(force);
      if (!force && unchanged && lastOverflowLeft !== null && lastOverflowRight !== null) {
        perfStats.dirtySkips += 1;
        return;
      }
      applyOverflowAttrs(left, right, force);
    };

    const applyScrollTarget = (next) => {
      if (typeof stripEl.scrollTo === 'function') {
        try {
          stripEl.scrollTo({ left: next, behavior: 'instant' });
          return;
        } catch { }
      }
      stripEl.scrollLeft = next;
    };

    const flushPendingFrame = () => {
      pendingUpdateRaf = null;
      if (handle.disposed) {
        pendingWheelDelta = 0;
        return;
      }
      if (doc?.hidden === true && pendingWheelDelta === 0) {
        deferredWhileHidden = true;
        return;
      }
      perfStats.rafExecuted += 1;
      if (pendingWheelDelta !== 0) {
        const delta = pendingWheelDelta;
        pendingWheelDelta = 0;
        const { maxScroll, rtl } = computeOverflow(true);
        if (maxScroll > 1) {
          const next = clampScroll(Number(stripEl.scrollLeft || 0) + delta, maxScroll, rtl);
          applyScrollTarget(next);
        }
      }
      flushUpdate({ syncTheme: pendingThemeSync });
    };

    const scheduleUpdate = (opts = {}) => {
      if (handle.disposed) return;
      if (opts.syncTheme) pendingThemeSync = true;
      if (doc?.hidden === true && pendingWheelDelta === 0) {
        deferredWhileHidden = true;
        return;
      }
      const raf = getRaf();
      if (!raf) {
        flushPendingFrame();
        return;
      }
      if (pendingUpdateRaf !== null) return;
      perfStats.rafScheduled += 1;
      pendingUpdateRaf = raf(flushPendingFrame);
    };

    const update = () => {
      flushUpdate({ syncTheme: true });
    };

    const scrollByStep = (dir) => {
      const step = stepPxOpt > 0 ? stepPxOpt : Math.max(110, Math.round((stripEl.clientWidth || 200) * 0.65));
      const delta = dir === 'left' ? -step : step;
      if (typeof stripEl.scrollBy === 'function') {
        try {
          stripEl.scrollBy({ left: delta, behavior: 'smooth' });
        } catch {
          const ov = computeOverflow(true);
          stripEl.scrollLeft = clampScroll(Number(stripEl.scrollLeft || 0) + delta, ov.maxScroll, ov.rtl);
        }
      } else {
        const ov = computeOverflow(true);
        stripEl.scrollLeft = clampScroll(Number(stripEl.scrollLeft || 0) + delta, ov.maxScroll, ov.rtl);
      }
      scheduleUpdate();
    };

    const onLeftClick = (e) => {
      e.preventDefault?.();
      e.stopPropagation?.();
      scrollByStep('left');
    };
    const onRightClick = (e) => {
      e.preventDefault?.();
      e.stopPropagation?.();
      scrollByStep('right');
    };
    leftBtn?.addEventListener('click', onLeftClick);
    rightBtn?.addEventListener('click', onRightClick);

    const onScroll = () => scheduleUpdate();
    stripEl.addEventListener('scroll', onScroll, { passive: true });

    // Non-Ctrl/Cmd vertical mouse wheel -> horizontal scroll (hands back to page at edges; RTL-aware), coalesced per rAF
    const onWheel = (e) => {
      if (!e || e.ctrlKey || e.metaKey) return;
      const { maxScroll, rtl } = computeOverflow(pendingWheelDelta === 0);
      if (maxScroll <= 1) return;
      const dx = Number(e.deltaX || 0);
      let dy = Number(e.deltaY || 0);
      if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
      if (e.deltaMode === 1) dy *= 40;
      else if (e.deltaMode === 2) dy *= Math.max(240, Math.round(Number(stripEl.clientWidth || 0)));
      const stepDelta = rtl ? -dy : dy;
      const curSl = Number(stripEl.scrollLeft || 0);
      const effectiveSl = clampScroll(curSl + pendingWheelDelta, maxScroll, rtl);
      const absEffective = Math.abs(effectiveSl);
      const canLeft = rtl ? absEffective < maxScroll - 1 : absEffective > 1;
      const canRight = rtl ? absEffective > 1 : absEffective < maxScroll - 1;
      const wantsVisualRight = stepDelta > 0;
      if ((wantsVisualRight && !canRight) || (!wantsVisualRight && !canLeft)) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const raf = getRaf();
      if (raf) {
        const clampedTarget = clampScroll(effectiveSl + stepDelta, maxScroll, rtl);
        pendingWheelDelta = clampedTarget - curSl;
        scheduleUpdate();
      } else {
        const next = clampScroll(curSl + stepDelta, maxScroll, rtl);
        applyScrollTarget(next);
        flushUpdate({ syncTheme: false });
      }
    };
    stripEl.addEventListener('wheel', onWheel, { passive: false });

    // Keyboard focus stays visible inside scroll-padding-inline
    const onFocusIn = (e) => {
      const target = e?.target;
      if (target && target !== stripEl && typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { }
      }
      scheduleUpdate();
    };
    stripEl.addEventListener('focusin', onFocusIn);

    // Drag-to-pan with 5px click-guard threshold
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startScrollLeft = 0;
    let dragMaxScroll = 0;
    let dragRtl = false;
    let suppressClick = false;
    let suppressTimer = null;
    let winBound = false;

    const unbindWin = () => {
      if (!winBound) return;
      winBound = false;
      win?.removeEventListener?.('pointermove', onPointerMove);
      win?.removeEventListener?.('pointerup', onPointerUp);
      win?.removeEventListener?.('pointercancel', onPointerUp);
    };
    const onPointerMove = (e) => {
      if (!dragging) return;
      const dx = Number(e.clientX || 0) - startX;
      if (!moved && Math.abs(dx) >= 5) {
        moved = true;
        addClassSafe(stripEl, 'is-panning');
      }
      if (moved) {
        stripEl.scrollLeft = clampScroll(startScrollLeft - dx, dragMaxScroll, dragRtl);
        scheduleUpdate();
      }
    };
    const onPointerUp = () => {
      unbindWin();
      if (!dragging) return;
      dragging = false;
      removeClassSafe(stripEl, 'is-panning');
      if (moved) {
        suppressClick = true;
        if (suppressTimer) clearTimeout(suppressTimer);
        suppressTimer = setTimeout(() => { suppressClick = false; }, 120);
      }
    };
    const onPointerDown = (e) => {
      if (!enableDrag) return;
      if (e.pointerType === 'touch') return;
      if (e.button !== undefined && e.button !== 0) return;
      const ov = computeOverflow(true);
      if (ov.maxScroll <= 1) return;
      dragging = true;
      moved = false;
      startX = Number(e.clientX || 0);
      startScrollLeft = Number(stripEl.scrollLeft || 0);
      dragMaxScroll = ov.maxScroll;
      dragRtl = ov.rtl;
      if (!winBound && win?.addEventListener) {
        winBound = true;
        win.addEventListener('pointermove', onPointerMove, { passive: true });
        win.addEventListener('pointerup', onPointerUp, { passive: true });
        win.addEventListener('pointercancel', onPointerUp, { passive: true });
      }
    };
    const onClickCapture = (e) => {
      if (!suppressClick) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      suppressClick = false;
    };
    if (enableDrag) {
      stripEl.addEventListener('pointerdown', onPointerDown);
      stripEl.addEventListener('click', onClickCapture, true);
    }

    const onThemeChange = () => {
      if (!handle.disposed) scheduleUpdate({ syncTheme: true });
    };
    const onVisibilityChange = () => {
      if (handle.disposed || doc?.hidden === true || !deferredWhileHidden) return;
      deferredWhileHidden = false;
      scheduleUpdate({ syncTheme: pendingThemeSync });
    };
    win?.addEventListener?.('ag-host-theme-palette-change', onThemeChange);
    doc?.addEventListener?.('visibilitychange', onVisibilityChange);

    let resizeObs = null;
    if (typeof ResizeObserver === 'function') {
      try {
        resizeObs = new ResizeObserver(() => scheduleUpdate());
        resizeObs.observe(stripEl);
      } catch { resizeObs = null; }
    }
    let mutObs = null;
    if (typeof MutationObserver === 'function') {
      try {
        mutObs = new MutationObserver(() => scheduleUpdate());
        mutObs.observe(stripEl, { childList: true, subtree: false });
      } catch { mutObs = null; }
    }

    const handle = {
      disposed: false,
      box: boxEl,
      update,
      scheduleUpdate,
      getPerfStats: () => ({ ...perfStats }),
      dispose() {
        if (handle.disposed) return;
        handle.disposed = true;
        pendingWheelDelta = 0;
        const cancelRaf = getCancelRaf();
        if (pendingUpdateRaf !== null) {
          try { cancelRaf?.(pendingUpdateRaf); } catch { }
          pendingUpdateRaf = null;
        }
        if (initRafId !== null) {
          try { cancelRaf?.(initRafId); } catch { }
          initRafId = null;
        }
        unbindWin();
        if (suppressTimer) { clearTimeout(suppressTimer); suppressTimer = null; }
        win?.removeEventListener?.('ag-host-theme-palette-change', onThemeChange);
        doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
        deferredWhileHidden = false;
        stripEl.removeEventListener('scroll', onScroll);
        stripEl.removeEventListener('wheel', onWheel);
        stripEl.removeEventListener('focusin', onFocusIn);
        if (enableDrag) {
          stripEl.removeEventListener('pointerdown', onPointerDown);
          stripEl.removeEventListener('click', onClickCapture, true);
        }
        leftBtn?.removeEventListener('click', onLeftClick);
        rightBtn?.removeEventListener('click', onRightClick);
        try { resizeObs?.disconnect?.(); } catch { }
        try { mutObs?.disconnect?.(); } catch { }
        const boxParent = boxEl ? (boxEl.parentElement || boxEl.parentNode) : null;
        if (createdBox && boxEl && boxParent) {
          try {
            boxParent.insertBefore(stripEl, boxEl);
            boxEl.remove();
          } catch { }
        }
        try { delete stripEl[BOUND_KEY]; } catch { stripEl[BOUND_KEY] = null; }
      }
    };

    stripEl[BOUND_KEY] = handle;
    flushUpdate({ force: true });
    const rafInit = getRaf();
    if (rafInit) {
      try {
        initRafId = rafInit(() => {
          initRafId = null;
          if (handle.disposed) return;
          if (doc?.hidden === true && pendingWheelDelta === 0) {
            deferredWhileHidden = true;
            return;
          }
          flushUpdate({ syncTheme: false });
        });
      } catch { initRafId = null; }
    }
    return handle;
  }

  return {
    STYLE_ID,
    HSTRIP_CSS,
    enhanceHorizontalStrip,
    handleHorizontalWheelEvent,
    bindHorizontalWheelScroll
  };
});
