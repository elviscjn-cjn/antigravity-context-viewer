'use strict';
(function (rootScope) {
  const HOST_SETTINGS_NAV_IDS = Object.freeze([
    'ag-cm-host-settings-nav',
    'ag-cm-host-settings-compact-nav',
    'ag-cm-host-settings-accounts-nav',
    'ag-cm-host-settings-models-nav',
    'ag-cm-host-settings-glow-nav',
    'ag-cm-host-settings-billing-nav',
    'ag-cm-host-settings-usage-billing-nav'
  ]);

  function isNativeNavBtnSelected(btn) {
    if (!btn) return false;
    if (btn.getAttribute?.('aria-selected') === 'true') return true;
    if (btn.getAttribute?.('data-active') === 'true') return true;
    if (btn.getAttribute?.('data-state') === 'active') return true;
    const cls = String(btn.className || '');
    return /\b(active|is-active|selected|bg-sidebar-secondary|bg-sidebar-accent|bg-accent|bg-ide-input-background)\b/.test(cls);
  }

  function pickUnselectedNativeNavRef(nativeBtns, preferredBtn = null) {
    const list = (Array.isArray(nativeBtns) ? nativeBtns : []).filter(Boolean);
    const activeRef = list.find((b) => isNativeNavBtnSelected(b)) || null;
    if (preferredBtn && !isNativeNavBtnSelected(preferredBtn)) {
      return { unselectedRef: preferredBtn, activeRef };
    }
    const unselectedBrowser = list.find((b) => (
      !isNativeNavBtnSelected(b) && (
        b.id === 'settings-nav-item-Browser'
        || b.getAttribute?.('data-testid') === 'settings-nav-item-Browser'
        || /browser|浏览器|瀏覽器/i.test(String(b.textContent || ''))
      )
    ));
    if (unselectedBrowser) return { unselectedRef: unselectedBrowser, activeRef };
    const anyUnselected = list.find((b) => !isNativeNavBtnSelected(b)) || preferredBtn || list[0] || null;
    return { unselectedRef: anyUnselected, activeRef };
  }

  function buildAlignedHostSettingsNavCss(navIds = HOST_SETTINGS_NAV_IDS) {
    const ids = Array.isArray(navIds) && navIds.length ? navIds : HOST_SETTINGS_NAV_IDS;
    const baseSel = ids.map(id => `#${id}`).join(',\n');
    const iconSel = ids.map(id => `#${id} > .ag-hs-nav-icon`).join(',\n');
    const inactiveIconSel = ids.map(id => `#${id}[data-active="false"] > .ag-hs-nav-icon`).join(',\n');
    const activeIconSel = [
      ...ids.map(id => `#${id}[data-active="false"]:hover > .ag-hs-nav-icon`),
      ...ids.map(id => `#${id}[data-active="true"] > .ag-hs-nav-icon`)
    ].join(',\n');
    const labelSel = ids.map(id => `#${id} > .ag-hs-nav-label`).join(',\n');
    const inactiveSel = ids.map(id => `#${id}[data-active="false"]`).join(',\n');
    const inactiveHoverSel = ids.map(id => `#${id}[data-active="false"]:hover`).join(',\n');
    const activeSel = ids.map(id => `#${id}[data-active="true"]`).join(',\n');
    return `
      ${baseSel} {
        display: flex !important;
        align-items: center !important;
        gap: var(--ag-hs-nav-gap, 6px) !important;
        width: 100% !important;
        text-align: left !important;
        cursor: pointer !important;
        font-family: inherit !important;
        font-size: inherit !important;
        font-weight: inherit !important;
        line-height: inherit !important;
        letter-spacing: inherit !important;
        transition: background-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.22, 1, 0.36, 1) !important;
      }
      ${baseSel}:active {
        transform: scale(0.985) translate3d(0, 0, 0) !important;
      }
      ${iconSel} {
        width: 16px !important;
        height: 16px !important;
        flex: 0 0 16px !important;
        display: inline-block !important;
        pointer-events: none !important;
        vertical-align: middle !important;
        transition: color 150ms ease, opacity 150ms ease !important;
      }
      ${inactiveIconSel} {
        color: var(--muted-foreground, var(--secondary-foreground, currentColor)) !important;
      }
      ${activeIconSel} {
        color: var(--foreground, var(--ag-hs-active-color, currentColor)) !important;
      }
      ${labelSel} {
        pointer-events: none !important;
        flex: 1 1 auto !important;
        min-width: 0 !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        user-select: none !important;
        font-family: inherit !important;
        font-size: inherit !important;
        font-weight: inherit !important;
        line-height: inherit !important;
        letter-spacing: inherit !important;
        color: inherit !important;
        vertical-align: middle !important;
      }
      ${inactiveSel} {
        background: transparent !important;
        background-color: transparent !important;
        color: var(--secondary-foreground, var(--ag-hs-inactive-color, inherit)) !important;
        opacity: var(--ag-hs-inactive-opacity, 1) !important;
      }
      ${inactiveHoverSel} {
        background: var(--sidebar-muted, rgba(128, 128, 128, 0.10)) !important;
        color: var(--foreground, var(--ag-hs-active-color, inherit)) !important;
      }
      ${activeSel} {
        background: var(--sidebar-secondary, var(--ag-hs-active-bg, var(--vscode-list-activeSelectionBackground, color-mix(in srgb, var(--primary, var(--ag-host-accent, #3b82f6)) 16%, transparent)))) !important;
        color: var(--foreground, var(--ag-hs-active-color, var(--vscode-list-activeSelectionForeground, inherit))) !important;
        opacity: 1 !important;
      }
      @media (prefers-reduced-motion: reduce) {
        ${baseSel},
        ${iconSel} {
          transition: none !important;
          transform: none !important;
        }
      }
    `;
  }

  function hasForbiddenNavBoldOverride(cssText) {
    const raw = String(cssText || '');
    const normalized = raw.replace(/\$\{[A-Z0-9_]+\}/g, (token) => {
      if (token === '${NAV_ID}') return 'ag-cm-host-settings-nav';
      if (token === '${NAV_COMPACT_ID}') return 'ag-cm-host-settings-compact-nav';
      if (token === '${NAV_ACCOUNTS_ID}') return 'ag-cm-host-settings-accounts-nav';
      if (token === '${NAV_MODELS_ID}') return 'ag-cm-host-settings-models-nav';
      if (token === '${NAV_GLOW_ID}') return 'ag-cm-host-settings-glow-nav';
      if (token === '${NAV_BILLING_ID}') return 'ag-cm-host-settings-billing-nav';
      if (token === '${NAV_USAGE_BILLING_ID}') return 'ag-cm-host-settings-usage-billing-nav';
      return 'ag-cm-placeholder';
    });
    const activeBlockRe = /#ag-cm-host-settings-(?:nav|compact-nav|accounts-nav|models-nav|glow-nav|billing-nav|usage-billing-nav)\[data-active="true"\][^{]*\{([^}]*)\}/g;
    let m;
    while ((m = activeBlockRe.exec(normalized)) !== null) {
      if (/font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)/i.test(m[1])) {
        return true;
      }
    }
    return false;
  }

  const NAV_ALIGN_STYLE_CACHE_TTL_MS = 2000;
  const NAV_ALIGN_STYLE_CACHE_MAX = 16;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const _navAlignStyleCache = [];
  const _navAlignPendingFocusByWin = typeof WeakMap === 'function' ? new WeakMap() : null;
  const _navAlignBoundCleanupFns = new Set();
  const _navAlignCacheStats = {
    hits: 0,
    misses: 0,
    bypasses: 0,
    hiddenSkips: 0,
    minimizedSkips: 0,
    focusResumes: 0,
    invalidations: 0,
    evictions: 0
  };

  function getNavAlignStyleCacheStats() {
    return {
      size: _navAlignStyleCache.length,
      maxEntries: NAV_ALIGN_STYLE_CACHE_MAX,
      ttlMs: NAV_ALIGN_STYLE_CACHE_TTL_MS,
      hits: _navAlignCacheStats.hits,
      misses: _navAlignCacheStats.misses,
      bypasses: _navAlignCacheStats.bypasses,
      hiddenSkips: _navAlignCacheStats.hiddenSkips,
      minimizedSkips: _navAlignCacheStats.minimizedSkips,
      focusResumes: _navAlignCacheStats.focusResumes,
      invalidations: _navAlignCacheStats.invalidations,
      evictions: _navAlignCacheStats.evictions
    };
  }

  function clearNavAlignStyleCacheForTest() {
    _navAlignStyleCache.length = 0;
    for (const cleanup of Array.from(_navAlignBoundCleanupFns)) {
      try { cleanup(); } catch { }
    }
    _navAlignBoundCleanupFns.clear();
    _navAlignCacheStats.hits = 0;
    _navAlignCacheStats.misses = 0;
    _navAlignCacheStats.bypasses = 0;
    _navAlignCacheStats.hiddenSkips = 0;
    _navAlignCacheStats.minimizedSkips = 0;
    _navAlignCacheStats.focusResumes = 0;
    _navAlignCacheStats.invalidations = 0;
    _navAlignCacheStats.evictions = 0;
    return getNavAlignStyleCacheStats();
  }

  function resolveNavAlignDocument(win, opts, nativeRefBtn) {
    return opts?.document || win?.document || nativeRefBtn?.ownerDocument || null;
  }

  function resolveNavAlignWindow(win, doc) {
    if (win && typeof win === 'object') return win;
    if (doc?.defaultView && typeof doc.defaultView === 'object') return doc.defaultView;
    return typeof window !== 'undefined' ? window : null;
  }

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const nx = Number(sx);
        if (Number.isFinite(nx) && nx <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const ny = Number(sy);
        if (Number.isFinite(ny) && ny <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function isNavAlignDocumentHidden(doc, winObj = null) {
    try {
      if (doc && (doc.visibilityState === 'hidden' || doc.hidden === true)) return true;
      const effWin = resolveNavAlignWindow(winObj, doc);
      return isWindowMinimizedOffscreen(effWin);
    } catch {
      return false;
    }
  }

  function scheduleNavAlignResumeOnFocus(effWin, doc, nativeRefBtn, targets, opts) {
    if (!_navAlignPendingFocusByWin || !effWin || typeof effWin.addEventListener !== 'function') return;
    if (!nativeRefBtn || !Array.isArray(targets) || !targets.length) return;
    const existing = _navAlignPendingFocusByWin.get(effWin);
    if (existing) {
      existing.nativeRefBtn = nativeRefBtn;
      existing.targets = targets.slice();
      existing.doc = doc;
      existing.opts = opts ? { ...opts } : {};
      return;
    }
    const state = {
      nativeRefBtn,
      targets: targets.slice(),
      doc,
      opts: opts ? { ...opts } : {},
      cleanup: null
    };
    const onResume = () => {
      const curDoc = state.doc || resolveNavAlignDocument(effWin, state.opts, state.nativeRefBtn);
      if (isNavAlignDocumentHidden(curDoc, effWin)) return;
      if (typeof state.cleanup === 'function') state.cleanup();
      const refBtn = state.nativeRefBtn;
      if (!refBtn || refBtn.isConnected === false) return;
      const liveTargets = (state.targets || []).filter((btn) => btn && btn.isConnected !== false);
      if (!liveTargets.length) return;
      _navAlignCacheStats.focusResumes += 1;
      const resumeOpts = { ...state.opts };
      delete resumeOpts.nowMs;
      alignHostSettingsNavTypography(refBtn, liveTargets, effWin, resumeOpts);
    };
    const cleanup = () => {
      _navAlignPendingFocusByWin.delete(effWin);
      _navAlignBoundCleanupFns.delete(cleanup);
      try { effWin.removeEventListener?.('focus', onResume); } catch { }
      try { doc?.removeEventListener?.('visibilitychange', onResume); } catch { }
    };
    state.cleanup = cleanup;
    _navAlignPendingFocusByWin.set(effWin, state);
    _navAlignBoundCleanupFns.add(cleanup);
    try { effWin.addEventListener('focus', onResume); } catch { }
    try { doc?.addEventListener?.('visibilitychange', onResume); } catch { }
  }

  function resolveNavAlignClock(win, opts) {
    if (Number.isFinite(opts?.nowMs)) {
      return { nowMs: Number(opts.nowMs), clockDomain: 'opts' };
    }
    try {
      if (typeof win?.performance?.now === 'function') {
        const t = Number(win.performance.now());
        if (Number.isFinite(t)) {
          return { nowMs: t, clockDomain: 'win-perf' };
        }
      }
    } catch { }
    return { nowMs: Date.now(), clockDomain: 'date' };
  }

  function resolveNavThemeSignature(doc, opts) {
    const rootEl = doc?.documentElement || null;
    const bodyEl = doc?.body || null;
    const readInlineVar = (el, name) => {
      try {
        if (typeof el?.style?.getPropertyValue === 'function') {
          return String(el.style.getPropertyValue(name) || '').trim();
        }
        return String(el?.style?.[name] || '').trim();
      } catch {
        return '';
      }
    };
    return [
      String(opts?.theme || ''),
      String(rootEl?.getAttribute?.('data-theme') || ''),
      String(rootEl?.getAttribute?.('data-color-mode') || ''),
      String(rootEl?.getAttribute?.('data-color-scheme') || ''),
      String(rootEl?.className || ''),
      String(rootEl?.style?.colorScheme || ''),
      readInlineVar(rootEl, '--foreground'),
      readInlineVar(rootEl, '--secondary-foreground'),
      readInlineVar(rootEl, '--sidebar-secondary'),
      readInlineVar(rootEl, '--background'),
      String(bodyEl?.getAttribute?.('data-theme') || ''),
      String(bodyEl?.className || '')
    ].join('|');
  }

  function readNavRefLightSignature(nativeRefBtn, activeRefBtn, opts) {
    const explicitGeomKey = (opts && opts.refGeometry !== undefined && opts.refGeometry !== null)
      ? (typeof opts.refGeometry === 'object' ? JSON.stringify(opts.refGeometry) : String(opts.refGeometry))
      : '';
    const refStyle = nativeRefBtn?.style || null;
    const inlineKey = [
      String(nativeRefBtn?.id || ''),
      String(nativeRefBtn?.className || ''),
      String(refStyle?.cssText || ''),
      String(refStyle?.fontFamily || ''),
      String(refStyle?.fontSize || ''),
      String(refStyle?.fontWeight || ''),
      String(refStyle?.lineHeight || ''),
      String(refStyle?.letterSpacing || ''),
      String(refStyle?.paddingLeft || ''),
      String(refStyle?.paddingRight || ''),
      String(refStyle?.paddingTop || ''),
      String(refStyle?.paddingBottom || ''),
      String(refStyle?.height || ''),
      String(refStyle?.borderRadius || ''),
      String(refStyle?.gap || ''),
      String(refStyle?.columnGap || ''),
      String(refStyle?.color || ''),
      String(refStyle?.opacity || ''),
      nativeRefBtn?._computedStyle ? JSON.stringify(nativeRefBtn._computedStyle) : ''
    ].join(':');
    const activeStyle = activeRefBtn?.style || null;
    const activeKey = activeRefBtn
      ? [
        String(activeRefBtn.id || ''),
        String(activeRefBtn.className || ''),
        String(activeStyle?.cssText || ''),
        String(activeStyle?.backgroundColor || ''),
        String(activeStyle?.color || ''),
        activeRefBtn._computedStyle ? JSON.stringify(activeRefBtn._computedStyle) : ''
      ].join(':')
      : 'none';
    return `${explicitGeomKey}|${inlineKey}|${activeKey}`;
  }

  function pruneDisconnectedNavAlignCache() {
    for (let i = _navAlignStyleCache.length - 1; i >= 0; i -= 1) {
      const entry = _navAlignStyleCache[i];
      if (entry?.nativeRefBtn?.isConnected === false || (entry?.activeRefBtn && entry.activeRefBtn.isConnected === false)) {
        _navAlignStyleCache.splice(i, 1);
        _navAlignCacheStats.invalidations += 1;
      }
    }
  }

  function lookupNavAlignSnapshot(win, rootEl, nativeRefBtn, activeRefBtn, themeSig, lightSig, nowMs, clockDomain, ttlMs) {
    pruneDisconnectedNavAlignCache();
    for (let i = 0; i < _navAlignStyleCache.length; i += 1) {
      const entry = _navAlignStyleCache[i];
      if (
        entry.win === win
        && entry.rootEl === rootEl
        && entry.nativeRefBtn === nativeRefBtn
        && entry.activeRefBtn === activeRefBtn
      ) {
        const ageMs = nowMs - entry.sampledAt;
        if (
          entry.clockDomain === clockDomain
          && entry.themeSig === themeSig
          && entry.lightSig === lightSig
          && ageMs >= 0
          && ageMs <= ttlMs
        ) {
          _navAlignStyleCache.splice(i, 1);
          _navAlignStyleCache.push(entry);
          _navAlignCacheStats.hits += 1;
          return entry.snapshot;
        }
        _navAlignStyleCache.splice(i, 1);
        _navAlignCacheStats.invalidations += 1;
        return null;
      }
    }
    return null;
  }

  function storeNavAlignSnapshot(win, rootEl, nativeRefBtn, activeRefBtn, themeSig, lightSig, nowMs, clockDomain, snapshot) {
    for (let i = _navAlignStyleCache.length - 1; i >= 0; i -= 1) {
      const entry = _navAlignStyleCache[i];
      if (
        entry.win === win
        && entry.rootEl === rootEl
        && entry.nativeRefBtn === nativeRefBtn
        && entry.activeRefBtn === activeRefBtn
      ) {
        _navAlignStyleCache.splice(i, 1);
      }
    }
    if (_navAlignStyleCache.length >= NAV_ALIGN_STYLE_CACHE_MAX) {
      _navAlignStyleCache.shift();
      _navAlignCacheStats.evictions += 1;
    }
    _navAlignStyleCache.push({
      win,
      rootEl,
      nativeRefBtn,
      activeRefBtn,
      themeSig,
      lightSig,
      sampledAt: nowMs,
      clockDomain,
      snapshot
    });
  }

  function applyDualStyleProp(styleObj, camelProp, kebabProp, value, important = false) {
    if (!styleObj || value === undefined || value === null || value === '') return;
    const strVal = String(value);
    if (styleObj[camelProp] === strVal) {
      if (!important || typeof styleObj.getPropertyPriority !== 'function' || styleObj.getPropertyPriority(kebabProp) === 'important') {
        return;
      }
    }
    try { styleObj[camelProp] = strVal; } catch { }
    if (important && typeof styleObj.setProperty === 'function') {
      try { styleObj.setProperty(kebabProp, strVal, 'important'); } catch { }
    }
  }

  function setCssCustomPropIfChanged(styleObj, propName, value) {
    if (!styleObj || !value || typeof styleObj.setProperty !== 'function') return;
    const strVal = String(value);
    if (typeof styleObj.getPropertyValue === 'function') {
      const cur = String(styleObj.getPropertyValue(propName) || '').trim();
      if (cur === strVal) return;
    } else if (styleObj[propName] === strVal) {
      return;
    }
    styleObj.setProperty(propName, strVal);
  }

  function removeCssCustomPropIfPresent(styleObj, propName) {
    if (!styleObj || typeof styleObj.removeProperty !== 'function') return;
    if (typeof styleObj.getPropertyValue === 'function') {
      const cur = String(styleObj.getPropertyValue(propName) || '').trim();
      if (!cur && !styleObj[propName]) return;
    } else if (styleObj[propName] === undefined || styleObj[propName] === '') {
      return;
    }
    styleObj.removeProperty(propName);
  }

  function applyNavTypographySnapshotToTargets(targets, snapshot) {
    const { metrics, activeBg, activeColor, hasLiveHostThemeVars } = snapshot;
    for (const btn of targets) {
      if (!btn.style) continue;

      if (typeof btn.style.setProperty === 'function') {
        try {
          if (hasLiveHostThemeVars) {
            removeCssCustomPropIfPresent(btn.style, '--ag-hs-inactive-color');
            removeCssCustomPropIfPresent(btn.style, '--ag-hs-active-bg');
            removeCssCustomPropIfPresent(btn.style, '--ag-hs-active-color');
          } else {
            if (metrics.color) setCssCustomPropIfChanged(btn.style, '--ag-hs-inactive-color', metrics.color);
            if (activeBg) setCssCustomPropIfChanged(btn.style, '--ag-hs-active-bg', activeBg);
            if (activeColor) setCssCustomPropIfChanged(btn.style, '--ag-hs-active-color', activeColor);
          }
          if (metrics.opacity) setCssCustomPropIfChanged(btn.style, '--ag-hs-inactive-opacity', metrics.opacity);
          if (metrics.gap) setCssCustomPropIfChanged(btn.style, '--ag-hs-nav-gap', metrics.gap);
        } catch { }
      }

      if (metrics.fontFamily) applyDualStyleProp(btn.style, 'fontFamily', 'font-family', metrics.fontFamily, true);
      if (metrics.fontSize) applyDualStyleProp(btn.style, 'fontSize', 'font-size', metrics.fontSize, true);
      if (metrics.fontWeight) applyDualStyleProp(btn.style, 'fontWeight', 'font-weight', metrics.fontWeight, true);
      if (metrics.lineHeight) applyDualStyleProp(btn.style, 'lineHeight', 'line-height', metrics.lineHeight, true);
      if (metrics.letterSpacing) applyDualStyleProp(btn.style, 'letterSpacing', 'letter-spacing', metrics.letterSpacing, true);
      if (metrics.paddingLeft) applyDualStyleProp(btn.style, 'paddingLeft', 'padding-left', metrics.paddingLeft, true);
      if (metrics.paddingRight) applyDualStyleProp(btn.style, 'paddingRight', 'padding-right', metrics.paddingRight, false);
      if (metrics.paddingTop) applyDualStyleProp(btn.style, 'paddingTop', 'padding-top', metrics.paddingTop, false);
      if (metrics.paddingBottom) applyDualStyleProp(btn.style, 'paddingBottom', 'padding-bottom', metrics.paddingBottom, false);
      if (metrics.borderRadius) applyDualStyleProp(btn.style, 'borderRadius', 'border-radius', metrics.borderRadius, false);

      const lbl = btn.querySelector?.('.ag-hs-nav-label');
      if (lbl && lbl.style) {
        if (lbl.style.fontWeight !== 'inherit') lbl.style.fontWeight = 'inherit';
        if (lbl.style.fontSize !== 'inherit') lbl.style.fontSize = 'inherit';
        if (lbl.style.fontFamily !== 'inherit') lbl.style.fontFamily = 'inherit';
        if (lbl.style.lineHeight !== 'inherit') lbl.style.lineHeight = 'inherit';
        if (lbl.style.letterSpacing !== 'inherit') lbl.style.letterSpacing = 'inherit';
        if (lbl.style.color !== 'inherit') lbl.style.color = 'inherit';
      }
    }
  }

  function alignHostSettingsNavTypography(nativeRefBtn, pluginNavBtns, win = (typeof window !== 'undefined' ? window : null), opts = {}) {
    const doc = resolveNavAlignDocument(win, opts, nativeRefBtn);
    const effWin = resolveNavAlignWindow(win, doc);
    const targets = Array.isArray(pluginNavBtns) ? pluginNavBtns.filter(Boolean) : [];
    if (opts?.forceWhenHidden !== true && isNavAlignDocumentHidden(doc, effWin)) {
      _navAlignCacheStats.hiddenSkips += 1;
      const skippedMinimized = isWindowMinimizedOffscreen(effWin);
      if (skippedMinimized) _navAlignCacheStats.minimizedSkips += 1;
      scheduleNavAlignResumeOnFocus(effWin, doc, nativeRefBtn, targets, opts);
      return { applied: false, skippedHidden: true, skippedMinimized, fromCache: false, metrics: null };
    }
    if (effWin && _navAlignPendingFocusByWin?.has(effWin)) {
      const pending = _navAlignPendingFocusByWin.get(effWin);
      if (typeof pending?.cleanup === 'function') pending.cleanup();
    }
    if (!nativeRefBtn || !targets.length) return { applied: false, metrics: null };

    const activeRefBtn = opts?.activeNativeRefBtn || null;
    const rootEl = doc?.documentElement || null;
    const bypassCache = opts?.bypassCache === true;
    const ttlMs = Number.isFinite(opts?.cacheTtlMs) && opts.cacheTtlMs >= 0
      ? Number(opts.cacheTtlMs)
      : NAV_ALIGN_STYLE_CACHE_TTL_MS;
    const clock = resolveNavAlignClock(win, opts);
    const nowMs = clock.nowMs;
    const clockDomain = clock.clockDomain;
    const themeSig = resolveNavThemeSignature(doc, opts);
    const lightSig = readNavRefLightSignature(nativeRefBtn, activeRefBtn, opts);

    if (bypassCache) {
      _navAlignCacheStats.bypasses += 1;
    } else {
      const cachedSnapshot = lookupNavAlignSnapshot(
        win,
        rootEl,
        nativeRefBtn,
        activeRefBtn,
        themeSig,
        lightSig,
        nowMs,
        clockDomain,
        ttlMs
      );
      if (cachedSnapshot) {
        applyNavTypographySnapshotToTargets(targets, cachedSnapshot);
        return {
          applied: true,
          fromCache: true,
          metrics: { ...cachedSnapshot.metrics }
        };
      }
      _navAlignCacheStats.misses += 1;
    }

    const getCS = typeof win?.getComputedStyle === 'function' ? (el) => {
      try { return win.getComputedStyle(el); } catch { return null; }
    } : () => null;

    const pickInnerTextEl = (btn) => {
      if (!btn) return null;
      if (typeof btn.querySelectorAll === 'function') {
        const candidates = Array.from(btn.querySelectorAll('span, div, p') || []);
        for (const cand of candidates) {
          if (!cand) continue;
          const txt = String(cand.textContent || '').trim();
          if (txt && (!cand.children || cand.children.length === 0)) return cand;
        }
        const withText = candidates.find((cand) => String(cand?.textContent || '').trim().length > 0);
        if (withText) return withText;
      }
      return btn.querySelector?.('span, div, p') || null;
    };

    const cs = getCS(nativeRefBtn);
    const refInnerTextEl = pickInnerTextEl(nativeRefBtn);
    const innerCs = refInnerTextEl ? getCS(refInnerTextEl) : null;

    const pickTextVal = (prop, fallback = '') => (
      (innerCs && innerCs[prop])
      || (cs && cs[prop])
      || (nativeRefBtn.style && nativeRefBtn.style[prop])
      || fallback
    );
    const pickBoxVal = (prop, fallback = '') => (
      (cs && cs[prop])
      || (nativeRefBtn.style && nativeRefBtn.style[prop])
      || fallback
    );

    const rawGapVal = String(pickBoxVal('columnGap') || pickBoxVal('gap') || '').trim();
    const resolvedGapVal = (rawGapVal && rawGapVal !== 'normal' && rawGapVal !== 'initial' && rawGapVal !== 'unset') ? rawGapVal : '';
    const metrics = {
      fontFamily: pickTextVal('fontFamily'),
      fontSize: pickTextVal('fontSize'),
      fontWeight: pickTextVal('fontWeight'),
      lineHeight: pickTextVal('lineHeight'),
      letterSpacing: pickTextVal('letterSpacing'),
      color: pickTextVal('color'),
      opacity: pickBoxVal('opacity'),
      paddingLeft: pickBoxVal('paddingLeft'),
      paddingRight: pickBoxVal('paddingRight'),
      paddingTop: pickBoxVal('paddingTop'),
      paddingBottom: pickBoxVal('paddingBottom'),
      height: pickBoxVal('height'),
      borderRadius: pickBoxVal('borderRadius'),
      gap: resolvedGapVal
    };

    const activeCs = activeRefBtn ? getCS(activeRefBtn) : null;
    const activeInner = activeRefBtn?.querySelector?.('span, div, p') || null;
    const activeInnerCs = activeInner ? getCS(activeInner) : null;
    const activeBg = activeCs?.backgroundColor && activeCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && activeCs.backgroundColor !== 'transparent'
      ? activeCs.backgroundColor
      : '';
    const activeColor = (activeInnerCs?.color || activeCs?.color || '');

    const rootCs = rootEl ? getCS(rootEl) : null;
    const hasLiveHostThemeVars = Boolean(
      rootCs &&
      typeof rootCs.getPropertyValue === 'function' &&
      String(rootCs.getPropertyValue('--foreground') || '').trim() &&
      String(rootCs.getPropertyValue('--secondary-foreground') || '').trim()
    );

    const snapshot = {
      metrics: { ...metrics },
      activeBg,
      activeColor,
      hasLiveHostThemeVars
    };
    if (!bypassCache && ttlMs > 0) {
      storeNavAlignSnapshot(win, rootEl, nativeRefBtn, activeRefBtn, themeSig, lightSig, nowMs, clockDomain, snapshot);
    }

    applyNavTypographySnapshotToTargets(targets, snapshot);
    return { applied: true, fromCache: false, metrics: { ...metrics } };
  }

  const HOST_SETTINGS_PATCH_SPEC = Object.freeze({
    targetFile: 'src/renderer/host-settings.js',
    lineRange: '114-138',
    removeLine: ['font-weight:', '600 !important;'].join(' '),
    addRuleSummary: 'Align 16x16 line-art SVG icons, gap, font-family/font-size/font-weight/line-height/letter-spacing/color/opacity/padding-left from unselected host native sidebar item'
  });

  const exported = {
    HOST_SETTINGS_NAV_IDS,
    HOST_SETTINGS_PATCH_SPEC,
    NAV_ALIGN_STYLE_CACHE_TTL_MS,
    NAV_ALIGN_STYLE_CACHE_MAX,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    isWindowMinimizedOffscreen,
    isNavAlignDocumentHidden,
    isNativeNavBtnSelected,
    pickUnselectedNativeNavRef,
    buildAlignedHostSettingsNavCss,
    hasForbiddenNavBoldOverride,
    alignHostSettingsNavTypography,
    getNavAlignStyleCacheStats,
    clearNavAlignStyleCacheForTest
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGHostSettingsNavAlign = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
