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

  const rtlDirectionCache = new WeakMap();

  function buildDirContextSig(stripEl) {
    try {
      const doc = stripEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      const pEl = stripEl?.parentElement || null;
      const rootEl = doc?.documentElement || null;
      const bodyEl = doc?.body || null;
      return [
        stripEl?.getAttribute?.('dir') || '',
        pEl?.getAttribute?.('dir') || '',
        bodyEl?.getAttribute?.('dir') || '',
        rootEl?.getAttribute?.('dir') || '',
        rootEl?.getAttribute?.('lang') || ''
      ].join('|');
    } catch {
      return '';
    }
  }

  function invalidateStripRtlCache(stripEl) {
    if (stripEl) {
      try { rtlDirectionCache.delete(stripEl); } catch { }
    }
  }

  function isStripRtl(stripEl, winOverride, forceRecheck = false) {
    try {
      const ownDir = stripEl?.getAttribute?.('dir');
      if (ownDir === 'rtl') return true;
      if (ownDir === 'ltr') return false;
      const win = winOverride || stripEl?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      const sig = buildDirContextSig(stripEl);
      if (!forceRecheck && stripEl) {
        const cached = rtlDirectionCache.get(stripEl);
        if (cached && cached.sig === sig && cached.win === win) {
          return cached.rtl;
        }
      }
      const rtl = Boolean(win?.getComputedStyle?.(stripEl)?.direction === 'rtl');
      if (stripEl) {
        rtlDirectionCache.set(stripEl, { sig, win, rtl });
      }
      return rtl;
    } catch { }
    return false;
  }

  function clampStripScroll(val, maxScroll, rtl) {
    return rtl ? Math.max(-maxScroll, Math.min(0, val)) : Math.max(0, Math.min(maxScroll, val));
  }

  const wheelFrameStateMap = new WeakMap();

  function getElementWindow(el) {
    return el?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  }

  function getElementRaf(el) {
    const win = getElementWindow(el);
    if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame.bind(win);
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame;
    return null;
  }

  function getElementCancelRaf(el) {
    const win = getElementWindow(el);
    if (win && typeof win.cancelAnimationFrame === 'function') return win.cancelAnimationFrame.bind(win);
    if (typeof cancelAnimationFrame === 'function') return cancelAnimationFrame;
    return null;
  }

  function applyHorizontalScrollTarget(stripEl, next) {
    if (typeof stripEl.scrollTo === 'function') {
      try {
        stripEl.scrollTo({ left: next, behavior: 'instant' });
        return;
      } catch { }
    }
    stripEl.scrollLeft = next;
  }

  function cancelPendingWheelFrame(stripEl) {
    if (!stripEl) return;
    const st = wheelFrameStateMap.get(stripEl);
    if (!st) return;
    if (st.rafId !== null) {
      const caf = getElementCancelRaf(stripEl);
      if (caf) {
        try { caf(st.rafId); } catch { }
      }
      st.rafId = null;
    }
    wheelFrameStateMap.delete(stripEl);
  }

  function handleHorizontalWheelEvent(stripEl, e) {
    if (!stripEl || !e || e.ctrlKey || e.metaKey) return false;
    const dx = Number(e.deltaX || 0);
    let dy = Number(e.deltaY || 0);
    if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return false;

    const raf = getElementRaf(stripEl);
    let state = raf ? wheelFrameStateMap.get(stripEl) : null;
    if (state && state.wasConnected && stripEl.isConnected === false) {
      cancelPendingWheelFrame(stripEl);
      return false;
    }
    if (!state || state.rafId === null) {
      const sw = Math.round(Number(stripEl.scrollWidth || 0));
      const cw = Math.round(Number(stripEl.clientWidth || 0));
      const maxScroll = Math.max(0, sw - cw);
      if (maxScroll <= 1) return false;
      const rtl = isStripRtl(stripEl);
      const cur = clampStripScroll(Number(stripEl.scrollLeft || 0), maxScroll, rtl);
      state = { rafId: null, sw, cw, maxScroll, rtl, targetScroll: cur, wasConnected: stripEl.isConnected === true };
    }

    if (state.maxScroll <= 1) return false;
    if (e.deltaMode === 1) dy *= 40;
    else if (e.deltaMode === 2) dy *= Math.max(240, state.cw);
    const stepDelta = state.rtl ? -dy : dy;
    const cur = state.targetScroll;
    const absCur = Math.abs(cur);
    const canLeft = state.rtl ? absCur < state.maxScroll - 1 : absCur > 1;
    const canRight = state.rtl ? absCur > 1 : absCur < state.maxScroll - 1;
    const wantsVisualRight = stepDelta > 0;
    if ((wantsVisualRight && !canRight) || (!wantsVisualRight && !canLeft)) return false;

    e.preventDefault?.();
    e.stopPropagation?.();
    const next = clampStripScroll(cur + stepDelta, state.maxScroll, state.rtl);

    if (!raf) {
      applyHorizontalScrollTarget(stripEl, next);
      return true;
    }

    state.targetScroll = next;
    wheelFrameStateMap.set(stripEl, state);
    if (state.rafId === null) {
      state.rafId = raf(() => {
        const active = wheelFrameStateMap.get(stripEl);
        if (!active) return;
        active.rafId = null;
        wheelFrameStateMap.delete(stripEl);
        if (active.wasConnected && stripEl.isConnected === false) return;
        applyHorizontalScrollTarget(stripEl, active.targetScroll);
      });
    }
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
    let wasConnected = stripEl.isConnected === true;
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      cancelPendingWheelFrame(stripEl);
      try { stripEl.removeEventListener('wheel', onWheel); } catch { }
      try { delete stripEl[WHEEL_BOUND_KEY]; } catch { stripEl[WHEEL_BOUND_KEY] = null; }
    };
    const onWheel = (e) => {
      if (stripEl.isConnected === true) {
        wasConnected = true;
      } else if (wasConnected && stripEl.isConnected === false) {
        dispose();
        return;
      }
      handleHorizontalWheelEvent(stripEl, e);
    };
    stripEl.addEventListener('wheel', onWheel, { passive: false });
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

    const isRtl = (forceRecheck = false) => isStripRtl(stripEl, win, forceRecheck);

    const clampScroll = (val, maxScroll, rtl) => clampStripScroll(val, maxScroll, rtl);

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

    let pendingUpdateRaf = null;
    let initRafId = null;
    let smoothSettleTimer = null;
    let pendingWheelDelta = 0;
    let pendingWheelBaseScroll = 0;
    let pendingThemeSync = false;
    let deferredWhileHidden = false;
    let wasConnected = stripEl.isConnected === true;
    const perfStats = {
      rafScheduled: 0,
      rafExecuted: 0,
      attrWrites: 0,
      dirtySkips: 0
    };

    const checkDisconnectedAndDispose = () => {
      if (handle.disposed) return true;
      const rootNode = boxEl || stripEl;
      if (stripEl.isConnected === true && rootNode.isConnected !== false) {
        wasConnected = true;
        return false;
      }
      if (wasConnected && (stripEl.isConnected === false || rootNode.isConnected === false)) {
        handle.dispose();
        return true;
      }
      return false;
    };

    const clearSmoothSettleTimer = () => {
      if (smoothSettleTimer !== null) {
        clearTimeout(smoothSettleTimer);
        smoothSettleTimer = null;
      }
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

    const applyThemeAttrValue = (isLight, force = false) => {
      if (!boxEl || typeof boxEl.setAttribute !== 'function') return;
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

    const computeOverflowForScroll = (slVal, swInt, cwInt, rtl) => {
      const slInt = Math.round(Math.abs(Number(slVal || 0)));
      const maxScroll = Math.max(0, swInt - cwInt);
      if (maxScroll <= 1) return { slInt, left: false, right: false, maxScroll: 0, rtl };
      if (rtl) {
        return { slInt, left: slInt < maxScroll - 1, right: slInt > 1, maxScroll, rtl: true };
      }
      return { slInt, left: slInt > 1, right: slInt < maxScroll - 1, maxScroll, rtl: false };
    };

    const flushUpdate = (opts = {}) => {
      if (handle.disposed || checkDisconnectedAndDispose()) return;
      const force = Boolean(opts.force);
      const needTheme = force || opts.syncTheme !== false || pendingThemeSync;
      pendingThemeSync = false;

      const ov = opts.precomputedOverflow || computeOverflow(force);
      const nextLightTheme = needTheme && boxEl ? detectLightContext(stripEl, doc) : lastLightTheme;
      const nextLeftLabel = leftBtn ? resolveArrowLabel('left', options) : '';
      const nextRightLabel = rightBtn ? resolveArrowLabel('right', options) : '';

      if (needTheme && boxEl) applyThemeAttrValue(nextLightTheme, force);
      if (leftBtn && (force || nextLeftLabel !== lastLeftLabel)) {
        lastLeftLabel = nextLeftLabel;
        leftBtn.setAttribute('aria-label', nextLeftLabel);
        perfStats.attrWrites += 1;
      }
      if (rightBtn && (force || nextRightLabel !== lastRightLabel)) {
        lastRightLabel = nextRightLabel;
        rightBtn.setAttribute('aria-label', nextRightLabel);
        perfStats.attrWrites += 1;
      }
      if (!force && ov.unchanged && lastOverflowLeft !== null && lastOverflowRight !== null) {
        perfStats.dirtySkips += 1;
        return;
      }
      applyOverflowAttrs(ov.left, ov.right, force);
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
      if (handle.disposed || checkDisconnectedAndDispose()) {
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
        const swInt = Math.round(Number(stripEl.scrollWidth || 0));
        const cwInt = Math.round(Number(stripEl.clientWidth || 0));
        const curSl = Number(stripEl.scrollLeft || 0);
        const rtl = isRtl();
        const maxScroll = Math.max(0, swInt - cwInt);
        const nextSl = maxScroll > 1 ? clampScroll(curSl + delta, maxScroll, rtl) : curSl;
        const nextOv = computeOverflowForScroll(nextSl, swInt, cwInt, rtl);
        if (maxScroll > 1) {
          applyScrollTarget(nextSl);
        }
        lastScrollLeftInt = nextOv.slInt;
        lastScrollWidthInt = swInt;
        lastClientWidthInt = cwInt;
        lastRtl = rtl;
        cachedOverflow = { left: nextOv.left, right: nextOv.right, maxScroll: nextOv.maxScroll, rtl };
        flushUpdate({
          syncTheme: pendingThemeSync,
          precomputedOverflow: { ...cachedOverflow, unchanged: false }
        });
        return;
      }
      flushUpdate({ syncTheme: pendingThemeSync });
    };

    const scheduleUpdate = (opts = {}) => {
      if (handle.disposed || checkDisconnectedAndDispose()) return;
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
      invalidateStripRtlCache(stripEl);
      flushUpdate({ syncTheme: true });
    };

    const scheduleSmoothSettleCheck = (prevLeft = Number(stripEl.scrollLeft || 0), remainingAttempts = 3) => {
      clearSmoothSettleTimer();
      if (handle.disposed || checkDisconnectedAndDispose()) return;
      smoothSettleTimer = setTimeout(() => {
        smoothSettleTimer = null;
        if (handle.disposed || checkDisconnectedAndDispose()) return;
        const curLeft = Number(stripEl.scrollLeft || 0);
        flushUpdate({ force: true, syncTheme: false });
        if (remainingAttempts > 1 && Math.abs(curLeft - prevLeft) >= 1) {
          scheduleSmoothSettleCheck(curLeft, remainingAttempts - 1);
        }
      }, 360);
    };

    const scrollByStep = (dir) => {
      if (handle.disposed || checkDisconnectedAndDispose()) return;
      const step = stepPxOpt > 0 ? stepPxOpt : Math.max(110, Math.round((stripEl.clientWidth || 200) * 0.65));
      const delta = dir === 'left' ? -step : step;
      const startLeft = Number(stripEl.scrollLeft || 0);
      let usedSmoothScrollBy = false;
      if (typeof stripEl.scrollBy === 'function') {
        try {
          stripEl.scrollBy({ left: delta, behavior: 'smooth' });
          usedSmoothScrollBy = true;
        } catch {
          const ov = computeOverflow(true);
          stripEl.scrollLeft = clampScroll(startLeft + delta, ov.maxScroll, ov.rtl);
        }
      } else {
        const ov = computeOverflow(true);
        stripEl.scrollLeft = clampScroll(startLeft + delta, ov.maxScroll, ov.rtl);
      }
      scheduleUpdate();
      if (usedSmoothScrollBy) {
        scheduleSmoothSettleCheck(startLeft, 3);
      }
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

    const onScroll = () => {
      if (checkDisconnectedAndDispose()) return;
      scheduleUpdate();
    };
    const onScrollEnd = () => {
      clearSmoothSettleTimer();
      if (handle.disposed || checkDisconnectedAndDispose()) return;
      flushUpdate({ force: true, syncTheme: false });
    };
    stripEl.addEventListener('scroll', onScroll, { passive: true });
    stripEl.addEventListener('scrollend', onScrollEnd, { passive: true });

    const onWheel = (e) => {
      if (!e || e.ctrlKey || e.metaKey || checkDisconnectedAndDispose()) return;
      const dx = Number(e.deltaX || 0);
      let dy = Number(e.deltaY || 0);
      if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
      const isNewBatch = pendingWheelDelta === 0;
      const ov = isNewBatch ? computeOverflow(true) : cachedOverflow;
      const maxScroll = ov.maxScroll;
      const rtl = ov.rtl;
      if (maxScroll <= 1) return;
      if (isNewBatch) {
        pendingWheelBaseScroll = Number(stripEl.scrollLeft || 0);
      }
      if (e.deltaMode === 1) dy *= 40;
      else if (e.deltaMode === 2) dy *= Math.max(240, lastClientWidthInt > 0 ? lastClientWidthInt : Math.round(Number(stripEl.clientWidth || 0)));
      const stepDelta = rtl ? -dy : dy;
      const curSl = pendingWheelBaseScroll;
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

    const onFocusIn = (e) => {
      const target = e?.target;
      if (target && target !== stripEl && typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { }
      }
      scheduleUpdate();
    };
    stripEl.addEventListener('focusin', onFocusIn);

    let dragging = false;
    let moved = false;
    let activePointerId = null;
    let hasPointerCapture = false;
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
      win?.removeEventListener?.('pointercancel', onPointerCancel);
      win?.removeEventListener?.('blur', onWindowBlur);
    };
    const finishDrag = (aborted = false) => {
      unbindWin();
      const pid = activePointerId;
      const hadCapture = hasPointerCapture;
      activePointerId = null;
      hasPointerCapture = false;
      if (hadCapture && pid !== null && typeof stripEl.releasePointerCapture === 'function') {
        try { stripEl.releasePointerCapture(pid); } catch { }
      }
      if (!dragging) return;
      const wasMoved = moved;
      dragging = false;
      moved = false;
      removeClassSafe(stripEl, 'is-panning');
      if (wasMoved || aborted) {
        suppressClick = true;
        if (suppressTimer) clearTimeout(suppressTimer);
        suppressTimer = setTimeout(() => { suppressClick = false; suppressTimer = null; }, 120);
      }
    };
    const onPointerMove = (e) => {
      if (!dragging || !e) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      if (typeof e.buttons === 'number' && e.buttons === 0) {
        finishDrag(true);
        return;
      }
      const dx = Number(e.clientX || 0) - startX;
      if (!moved && Math.abs(dx) >= 5) {
        moved = true;
        addClassSafe(stripEl, 'is-panning');
        if (!hasPointerCapture && activePointerId !== null && typeof stripEl.setPointerCapture === 'function') {
          try {
            stripEl.setPointerCapture(activePointerId);
            hasPointerCapture = true;
          } catch { }
        }
      }
      if (moved) {
        stripEl.scrollLeft = clampScroll(startScrollLeft - dx, dragMaxScroll, dragRtl);
        scheduleUpdate();
      }
    };
    const onPointerUp = (e) => {
      if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      finishDrag(false);
    };
    const onPointerCancel = (e) => {
      if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      finishDrag(true);
    };
    const onWindowBlur = () => {
      if (dragging) finishDrag(true);
    };
    const onLostPointerCapture = () => {
      hasPointerCapture = false;
      if (dragging) finishDrag(true);
    };
    const onPointerDown = (e) => {
      if (!enableDrag || checkDisconnectedAndDispose()) return;
      if (e.pointerType === 'touch') return;
      if (e.button !== undefined && e.button !== 0) return;
      const ov = computeOverflow(true);
      if (ov.maxScroll <= 1) return;
      dragging = true;
      moved = false;
      activePointerId = e.pointerId !== undefined ? e.pointerId : null;
      hasPointerCapture = false;
      startX = Number(e.clientX || 0);
      startScrollLeft = Number(stripEl.scrollLeft || 0);
      dragMaxScroll = ov.maxScroll;
      dragRtl = ov.rtl;
      if (!winBound && win?.addEventListener) {
        winBound = true;
        win.addEventListener('pointermove', onPointerMove, { passive: true });
        win.addEventListener('pointerup', onPointerUp, { passive: true });
        win.addEventListener('pointercancel', onPointerCancel, { passive: true });
        win.addEventListener('blur', onWindowBlur);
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
      stripEl.addEventListener('lostpointercapture', onLostPointerCapture);
      stripEl.addEventListener('click', onClickCapture, true);
    }

    const onThemeChange = () => {
      if (checkDisconnectedAndDispose()) return;
      invalidateStripRtlCache(stripEl);
      if (!handle.disposed) scheduleUpdate({ syncTheme: true });
    };
    const onVisibilityChange = () => {
      if (checkDisconnectedAndDispose()) return;
      if (handle.disposed || doc?.hidden === true || !deferredWhileHidden) return;
      deferredWhileHidden = false;
      scheduleUpdate({ syncTheme: pendingThemeSync });
    };
    const onWindowResize = () => {
      if (checkDisconnectedAndDispose()) return;
      if (!handle.disposed) scheduleUpdate();
    };
    win?.addEventListener?.('ag-host-theme-palette-change', onThemeChange);
    win?.addEventListener?.('resize', onWindowResize, { passive: true });
    doc?.addEventListener?.('visibilitychange', onVisibilityChange);

    let resizeObs = null;
    if (typeof ResizeObserver === 'function') {
      try {
        resizeObs = new ResizeObserver(() => {
          if (checkDisconnectedAndDispose()) return;
          scheduleUpdate();
        });
        resizeObs.observe(stripEl);
      } catch { resizeObs = null; }
    }
    let mutObs = null;
    if (typeof MutationObserver === 'function') {
      try {
        mutObs = new MutationObserver((records) => {
          if (checkDisconnectedAndDispose()) return;
          if (Array.isArray(records) && records.some(r => r && r.type === 'attributes' && r.attributeName === 'dir')) {
            invalidateStripRtlCache(stripEl);
          }
          scheduleUpdate();
        });
        mutObs.observe(stripEl, { childList: true, subtree: false, attributes: true, attributeFilter: ['dir'] });
      } catch { mutObs = null; }
    }
    let parentDisconnectObs = null;
    if (wasConnected && typeof MutationObserver === 'function') {
      const hostParent = (boxEl || stripEl).parentNode;
      if (hostParent && typeof hostParent === 'object') {
        try {
          parentDisconnectObs = new MutationObserver(() => {
            checkDisconnectedAndDispose();
          });
          parentDisconnectObs.observe(hostParent, { childList: true, subtree: false });
        } catch { parentDisconnectObs = null; }
      }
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
        cancelPendingWheelFrame(stripEl);
        const cancelRaf = getCancelRaf();
        if (pendingUpdateRaf !== null) {
          try { cancelRaf?.(pendingUpdateRaf); } catch { }
          pendingUpdateRaf = null;
        }
        if (initRafId !== null) {
          try { cancelRaf?.(initRafId); } catch { }
          initRafId = null;
        }
        clearSmoothSettleTimer();
        finishDrag(true);
        if (suppressTimer) { clearTimeout(suppressTimer); suppressTimer = null; }
        win?.removeEventListener?.('ag-host-theme-palette-change', onThemeChange);
        win?.removeEventListener?.('resize', onWindowResize);
        doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
        deferredWhileHidden = false;
        stripEl.removeEventListener('scroll', onScroll);
        stripEl.removeEventListener('scrollend', onScrollEnd);
        stripEl.removeEventListener('wheel', onWheel);
        stripEl.removeEventListener('focusin', onFocusIn);
        if (enableDrag) {
          stripEl.removeEventListener('pointerdown', onPointerDown);
          stripEl.removeEventListener('lostpointercapture', onLostPointerCapture);
          stripEl.removeEventListener('click', onClickCapture, true);
        }
        leftBtn?.removeEventListener('click', onLeftClick);
        rightBtn?.removeEventListener('click', onRightClick);
        try { resizeObs?.disconnect?.(); } catch { }
        try { mutObs?.disconnect?.(); } catch { }
        try { parentDisconnectObs?.disconnect?.(); } catch { }
        parentDisconnectObs = null;
        const boxParent = boxEl ? (boxEl.parentElement || boxEl.parentNode) : null;
        if (createdBox && boxEl && boxParent) {
          try {
            boxParent.insertBefore(stripEl, boxEl);
            boxEl.remove();
          } catch { }
        }
        try { delete stripEl[BOUND_KEY]; } catch { stripEl[BOUND_KEY] = null; }
      },
      destroy() {
        return handle.dispose();
      }
    };

    stripEl[BOUND_KEY] = handle;
    flushUpdate({ force: true });
    const rafInit = getRaf();
    if (rafInit) {
      try {
        initRafId = rafInit(() => {
          initRafId = null;
          if (handle.disposed || checkDisconnectedAndDispose()) return;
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
