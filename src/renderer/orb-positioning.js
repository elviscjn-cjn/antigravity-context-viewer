'use strict';
(function (rootScope) {
  const ORB_SIZE_PX = 46;
  const DEFAULT_DRAG_THRESHOLD_PX = 5;
  const DEFAULT_EDGE_MARGIN_PX = 12;
  const DEFAULT_TOP_MARGIN_PX = 48;
  const TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION = Object.freeze({ width: 140, height: 56 });
  const DEFAULT_EDGE_SNAP_THRESHOLD_PX = 56;
  const DEFAULT_INERTIA_MS = 120;
  const DEFAULT_FLICK_VELOCITY_PX_MS = 0.55;
  const SPRING_EASING = 'cubic-bezier(0.22, 1.28, 0.36, 1)';
  const SNAP_DURATION_MS = 260;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const ORB_THINKING_CALM_ATTR = 'data-ag-thinking-calm';
  const LITE_MODE_ATTR = 'data-ag-lite-mode';
  const MODAL_PROBE_CACHE_TTL_MS = 120;
  const FULLPAGE_ID_ENTRIES = Object.freeze([
    Object.freeze(['ag-context-insights-page', 'context-insights']),
    Object.freeze(['ag-profile-home-page', 'profile-home']),
    Object.freeze(['ag-community-lounge-page', 'community-lounge']),
    Object.freeze(['ag-cm-host-settings-page', 'fullpage-overlay']),
    Object.freeze(['ag-cm-host-accounts-page', 'fullpage-overlay']),
    Object.freeze(['ag-cm-host-models-page', 'fullpage-overlay']),
    Object.freeze(['ag-cm-host-compact-progress-page', 'fullpage-overlay']),
    Object.freeze(['ag-cm-host-composer-glow-page', 'fullpage-overlay']),
    Object.freeze(['ag-cm-host-usage-billing-page', 'fullpage-overlay']),
    Object.freeze(['ag-om-session-views-stage', 'fullpage-overlay']),
    Object.freeze(['ag-dual-mode-showcase-overlay', 'fullpage-overlay'])
  ]);
  const FULLPAGE_ATTR_SELECTOR = [
    '[data-ag-community-page="true"]',
    '[data-ag-community-fullpage="true"]',
    '[data-om-fullpage-active="true"]',
    '[data-om-context-insights="true"]',
    '[data-om-profile-home="true"]',
    '[data-om-session-views-stage="true"]'
  ].join(',');
  const FULLPAGE_FALLBACK_SELECTOR = [
    ...FULLPAGE_ID_ENTRIES.map(([id]) => `#${id}`),
    FULLPAGE_ATTR_SELECTOR
  ].join(',');
  const MODAL_NO_CLASS_SELECTOR = [
    '[aria-modal="true"]',
    '[data-ag-media-lightbox]',
    '[data-testid="settings-sidebar"]',
    '[data-testid*="attachment-preview" i]',
    '[data-testid*="image-preview" i]',
    '[data-testid*="lightbox" i]',
    '[data-testid*="media-preview" i]'
  ].join(',');
  const MODAL_FULL_SELECTOR = `.settings-modal-container,${MODAL_NO_CLASS_SELECTOR}`;
  const modalProbeCache = new WeakMap();

  function isWindowMinimizedOrHidden(win = null, doc = null) {
    try {
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      if (win && (
        Number(win.screenX) <= MINIMIZED_SCREEN_COORD_THRESHOLD
        || Number(win.screenY) <= MINIMIZED_SCREEN_COORD_THRESHOLD
      )) return true;
    } catch { }
    return false;
  }

  function isLiteModeActive(doc = null) {
    try {
      return Boolean(
        doc?.documentElement?.getAttribute?.(LITE_MODE_ATTR) === 'true'
        || doc?.body?.getAttribute?.(LITE_MODE_ATTR) === 'true'
      );
    } catch {
      return false;
    }
  }

  function isReducedMotionPreferred(win = null, override = undefined) {
    if (typeof override === 'boolean') return override;
    const w = win || (typeof window !== 'undefined' ? window : null);
    try {
      if (w && typeof w.matchMedia === 'function') {
        return Boolean(w.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

  function buildRadialMotionProfile(win = null, opts = {}) {
    const reducedMotion = isReducedMotionPreferred(win, opts.prefersReducedMotion);
    return {
      reducedMotion,
      snapEasing: reducedMotion ? 'linear' : SPRING_EASING,
      snapDurationMs: reducedMotion ? 0 : SNAP_DURATION_MS,
      radialEasing: reducedMotion ? 'linear' : 'cubic-bezier(0.22, 1.18, 0.36, 1)',
      radialStaggerMs: reducedMotion ? 0 : 34
    };
  }

  function computeSafeOrbBounds(vw, vh, orbSize = ORB_SIZE_PX, opts = {}) {
    const safeW = Number.isFinite(Number(vw)) && Number(vw) > 0 ? Number(vw) : 1280;
    const safeH = Number.isFinite(Number(vh)) && Number(vh) > 0 ? Number(vh) : 800;
    const size = Number.isFinite(Number(orbSize)) && Number(orbSize) > 0 ? Number(orbSize) : ORB_SIZE_PX;
    const edgeMargin = Number.isFinite(Number(opts.edgeMargin)) && Number(opts.edgeMargin) >= 0
      ? Number(opts.edgeMargin)
      : DEFAULT_EDGE_MARGIN_PX;
    const topMargin = Number.isFinite(Number(opts.topMargin)) && Number(opts.topMargin) >= 0
      ? Number(opts.topMargin)
      : DEFAULT_TOP_MARGIN_PX;
    const bottomMargin = Number.isFinite(Number(opts.bottomMargin)) && Number(opts.bottomMargin) >= 0
      ? Number(opts.bottomMargin)
      : edgeMargin;

    let minX = 0;
    let maxX = 0;
    if (safeW >= size) {
      const remW = safeW - size;
      const effSide = Math.min(edgeMargin, Math.floor(remW / 2));
      minX = Math.max(0, effSide);
      maxX = Math.max(minX, Math.floor(safeW - size - effSide));
    }

    let minY = 0;
    let maxY = 0;
    if (safeH >= size) {
      const remH = safeH - size;
      if (remH >= topMargin + bottomMargin) {
        minY = topMargin;
        maxY = Math.floor(safeH - size - bottomMargin);
      } else {
        const effBottom = Math.min(bottomMargin, Math.floor(remH / 2));
        const effTop = Math.min(topMargin, Math.max(0, Math.floor(remH - effBottom)));
        minY = Math.max(0, effTop);
        maxY = Math.max(minY, Math.floor(safeH - size - effBottom));
      }
    }

    return { safeW, safeH, orbSize: size, minX, maxX, minY, maxY };
  }

  function avoidTopRightWindowControls(pos, vw, vh, orbSize = ORB_SIZE_PX, opts = {}) {
    const bounds = computeSafeOrbBounds(vw, vh, orbSize, opts);
    let x = Math.round(Math.max(bounds.minX, Math.min(bounds.maxX, Number(pos?.x))));
    let y = Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, Number(pos?.y))));
    const exclW = Number.isFinite(Number(opts.topRightExclusionWidth))
      ? Math.max(0, Number(opts.topRightExclusionWidth))
      : TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION.width;
    const exclH = Number.isFinite(Number(opts.topRightExclusionHeight))
      ? Math.max(0, Number(opts.topRightExclusionHeight))
      : TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION.height;
    if (exclW <= 0 || exclH <= 0) return { x, y, avoidedTopRight: false };
    const distFromRight = bounds.safeW - (x + bounds.orbSize);
    const inTopRightZone = (distFromRight < exclW) && (y < exclH);
    if (!inTopRightZone) return { x, y, avoidedTopRight: false };

    if (bounds.maxY >= exclH) {
      y = Math.round(Math.min(bounds.maxY, Math.max(bounds.minY, exclH)));
      return { x, y, avoidedTopRight: true };
    }
    const safeLeftX = Math.floor(bounds.safeW - exclW - bounds.orbSize);
    if (safeLeftX >= bounds.minX) {
      x = Math.round(Math.min(bounds.maxX, safeLeftX));
      return { x, y, avoidedTopRight: true };
    }
    return { x, y, avoidedTopRight: false };
  }

  function clampOrbCoord(pos, vw, vh, orbSize = ORB_SIZE_PX, opts = {}) {
    const bounds = computeSafeOrbBounds(vw, vh, orbSize, opts);
    const rawX = Number(pos?.x);
    const rawY = Number(pos?.y);
    const defaultY = Math.round(bounds.safeH * 0.62);
    const clamped = {
      x: Math.round(Math.max(bounds.minX, Math.min(bounds.maxX, Number.isFinite(rawX) ? rawX : bounds.maxX))),
      y: Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, Number.isFinite(rawY) ? rawY : defaultY)))
    };
    if (opts.allowTopRightZone === true) return clamped;
    const avoided = avoidTopRightWindowControls(clamped, vw, vh, orbSize, opts);
    return { x: avoided.x, y: avoided.y };
  }

  function computeEdgeSnapCoord(pos, vw, vh, opts = {}) {
    const orbSize = Number.isFinite(Number(opts.orbSize)) && Number(opts.orbSize) > 0 ? Number(opts.orbSize) : ORB_SIZE_PX;
    const bounds = computeSafeOrbBounds(vw, vh, orbSize, opts);
    const clamped = clampOrbCoord(pos, vw, vh, orbSize, opts);
    const mode = opts.mode === 'always' || opts.mode === 'none' ? opts.mode : 'magnet';
    if (mode === 'none' || bounds.maxX <= bounds.minX) {
      return { ...clamped, snapped: false, edge: null };
    }

    const vx = Number.isFinite(Number(opts.velocityX)) ? Number(opts.velocityX) : 0;
    const vy = Number.isFinite(Number(opts.velocityY)) ? Number(opts.velocityY) : 0;
    const inertiaMs = Number.isFinite(Number(opts.inertiaMs)) && Number(opts.inertiaMs) >= 0
      ? Number(opts.inertiaMs)
      : DEFAULT_INERTIA_MS;
    const snapThresholdPx = Number.isFinite(Number(opts.snapThresholdPx)) && Number(opts.snapThresholdPx) >= 0
      ? Number(opts.snapThresholdPx)
      : DEFAULT_EDGE_SNAP_THRESHOLD_PX;
    const flickThreshold = Number.isFinite(Number(opts.flickVelocityThreshold)) && Number(opts.flickVelocityThreshold) > 0
      ? Number(opts.flickVelocityThreshold)
      : DEFAULT_FLICK_VELOCITY_PX_MS;

    const projectedX = clamped.x + vx * inertiaMs;
    const projectedY = clamped.y + vy * (inertiaMs * 0.45);
    const snappedY = Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, projectedY)));
    const distLeft = Math.max(0, projectedX - bounds.minX);
    const distRight = Math.max(0, bounds.maxX - projectedX);

    if (mode === 'always') {
      const edge = distLeft <= distRight ? 'left' : 'right';
      const targetX = edge === 'left' ? bounds.minX : bounds.maxX;
      const safeTarget = avoidTopRightWindowControls({ x: targetX, y: snappedY }, vw, vh, orbSize, opts);
      return {
        x: safeTarget.x,
        y: safeTarget.y,
        snapped: safeTarget.x !== clamped.x || safeTarget.y !== clamped.y,
        edge
      };
    }

    const fastFlickLeft = vx <= -flickThreshold;
    const fastFlickRight = vx >= flickThreshold;
    if (fastFlickLeft || distLeft <= snapThresholdPx) {
      const safeTarget = avoidTopRightWindowControls({
        x: bounds.minX,
        y: Math.abs(vy) >= flickThreshold ? snappedY : clamped.y
      }, vw, vh, orbSize, opts);
      return {
        x: safeTarget.x,
        y: safeTarget.y,
        snapped: safeTarget.x !== clamped.x || safeTarget.y !== clamped.y,
        edge: 'left'
      };
    }
    if (fastFlickRight || distRight <= snapThresholdPx) {
      const safeTarget = avoidTopRightWindowControls({
        x: bounds.maxX,
        y: Math.abs(vy) >= flickThreshold ? snappedY : clamped.y
      }, vw, vh, orbSize, opts);
      return {
        x: safeTarget.x,
        y: safeTarget.y,
        snapped: safeTarget.x !== clamped.x || safeTarget.y !== clamped.y,
        edge: 'right'
      };
    }
    return { ...clamped, snapped: false, edge: null };
  }

  function isDomNodeRenderable(node) {
    if (!node || node.hidden || node.isConnected === false) return false;
    if (node.style?.display === 'none' || node.style?.visibility === 'hidden') return false;
    if (typeof node.getBoundingClientRect === 'function') {
      const r = node.getBoundingClientRect();
      if (r && (r.width <= 0 || r.height <= 0)) return false;
    }
    return true;
  }

  function classifyFullPageNode(node) {
    const id = String(node.id || '');
    if (id === 'ag-context-insights-page' || node.getAttribute?.('data-om-context-insights') === 'true') {
      return 'context-insights';
    }
    if (id === 'ag-profile-home-page' || node.getAttribute?.('data-om-profile-home') === 'true') {
      return 'profile-home';
    }
    if (
      id === 'ag-community-lounge-page'
      || node.getAttribute?.('data-ag-community-page') === 'true'
      || node.getAttribute?.('data-ag-community-fullpage') === 'true'
    ) {
      return 'community-lounge';
    }
    return 'fullpage-overlay';
  }

  function isHostModalCandidateNode(node) {
    if (!node) return false;
    if (node.closest?.('#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host')) return false;
    const cls = String(node.className || '');
    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    if (role === 'status' || role === 'alert' || /\btoast\b|\bsnackbar\b|\bnotification\b/i.test(cls)) return false;
    return true;
  }

  function isMediaLightboxNodeActive(node) {
    if (!node || node.hidden || node.isConnected === false) return false;
    if (node.getAttribute?.('aria-hidden') === 'true') return false;
    if (node.style?.display === 'none' || node.style?.visibility === 'hidden') return false;
    const hasLightboxMarker = node.getAttribute?.('data-ag-media-lightbox') !== null
      || String(node.getAttribute?.('data-testid') || '') === 'ag-media-lightbox';
    if (!hasLightboxMarker) return false;
    if (node.shadowRoot && typeof node.shadowRoot.querySelector === 'function') {
      const openDialog = node.shadowRoot.querySelector('dialog[open]');
      if (openDialog && !openDialog.hidden && openDialog.style?.display !== 'none') return true;
      if (node.shadowRoot.querySelector('dialog') && !openDialog) return false;
    }
    return isDomNodeRenderable(node);
  }

  function classifyHostModalNode(node) {
    if (!isHostModalCandidateNode(node)) return null;
    const hasLightboxAttr = node.getAttribute?.('data-ag-media-lightbox') !== null;
    if (hasLightboxAttr) {
      return isMediaLightboxNodeActive(node) ? 'attachment-preview' : null;
    }
    if (!isDomNodeRenderable(node)) return null;
    const cls = String(node.className || '');
    const tid = String(node.getAttribute?.('data-testid') || '');
    if (/settings/i.test(`${cls} ${tid}`)) return 'host-settings';
    if (/preview|lightbox|media/i.test(`${cls} ${tid}`)) return 'attachment-preview';
    return 'host-modal';
  }

  function isNodeQuickHidden(node) {
    return Boolean(
      !node
      || node.hidden
      || node.isConnected === false
      || node.style?.display === 'none'
      || node.style?.visibility === 'hidden'
    );
  }

  function snapshotHiddenOverlayNode(node) {
    return {
      node,
      wasHidden: Boolean(node.hidden),
      wasDisplayNone: node.style?.display === 'none',
      wasVisibilityHidden: node.style?.visibility === 'hidden'
    };
  }

  function hasWatchedHiddenNodeRevealed(watchedHiddenNodes) {
    if (!Array.isArray(watchedHiddenNodes) || watchedHiddenNodes.length === 0) return false;
    for (let i = 0; i < watchedHiddenNodes.length; i += 1) {
      const entry = watchedHiddenNodes[i];
      const node = entry?.node;
      if (!node || node.isConnected === false) continue;
      if (!entry.wasHidden && !entry.wasDisplayNone && !entry.wasVisibilityHidden) continue;
      if (!node.hidden && node.style?.display !== 'none' && node.style?.visibility !== 'hidden') {
        return true;
      }
    }
    return false;
  }

  function invalidateModalProbeCache(doc) {
    if (doc && typeof doc === 'object') {
      modalProbeCache.delete(doc);
    }
  }

  function detectBlockingHostModal(doc, opts = {}) {
    if (opts.hostSettingsModalOpen) return { blocked: true, reason: 'host-settings' };
    if (opts.marketplaceActive) return { blocked: true, reason: 'marketplace' };
    if (opts.insightsPageActive) return { blocked: true, reason: 'context-insights' };
    if (opts.profileHomeActive) return { blocked: true, reason: 'profile-home' };
    if (opts.communityLoungeActive) return { blocked: true, reason: 'community-lounge' };
    if (opts.fullPageActive) return { blocked: true, reason: 'fullpage-overlay' };
    if (!doc || (typeof doc.querySelector !== 'function' && typeof doc.querySelectorAll !== 'function')) {
      return { blocked: false, reason: null };
    }

    const now = typeof opts.now === 'function' ? Number(opts.now()) : Date.now();
    const ttlMs = Number.isFinite(Number(opts.cacheTtlMs)) && Number(opts.cacheTtlMs) >= 0
      ? Number(opts.cacheTtlMs)
      : MODAL_PROBE_CACHE_TTL_MS;
    const bodyChildCount = doc.body?.children?.length ?? -1;
    const rootChildCount = doc.body?.firstElementChild?.children?.length ?? -1;
    const canUseCache = !opts.bypassCache && !opts.force && ttlMs > 0;
    const hasGetById = typeof doc.getElementById === 'function';

    const commitCache = (result, matchedNode = null, watchedHiddenNodes = null) => {
      if (ttlMs > 0) {
        modalProbeCache.set(doc, {
          at: now,
          bodyChildCount,
          rootChildCount,
          matchedNode,
          watchedHiddenNodes,
          result: { blocked: result.blocked, reason: result.reason }
        });
      }
      return result;
    };

    if (canUseCache) {
      const cached = modalProbeCache.get(doc);
      if (
        cached
        && now >= cached.at
        && (now - cached.at) < ttlMs
        && cached.bodyChildCount === bodyChildCount
        && cached.rootChildCount === rootChildCount
      ) {
        if (cached.result.blocked) {
          const matchedNodeStillValid = !cached.matchedNode || !isNodeQuickHidden(cached.matchedNode);
          if (matchedNodeStillValid) {
            return { blocked: cached.result.blocked, reason: cached.result.reason };
          }
        } else {
          let negativeStillValid = !hasWatchedHiddenNodeRevealed(cached.watchedHiddenNodes);
          if (negativeStillValid && hasGetById) {
            for (let i = 0; i < FULLPAGE_ID_ENTRIES.length; i += 1) {
              const [elId, reason] = FULLPAGE_ID_ENTRIES[i];
              let el = null;
              try { el = doc.getElementById(elId); } catch { el = null; }
              if (el && !isNodeQuickHidden(el) && isDomNodeRenderable(el)) {
                return commitCache({ blocked: true, reason }, el, null);
              }
            }
          }
          if (negativeStillValid) {
            return { blocked: false, reason: null };
          }
        }
      }
    }

    const watchedHiddenNodes = [];
    const seenHiddenNodes = new Set();
    const recordHiddenOverlayNode = (node) => {
      if (!node || watchedHiddenNodes.length >= 16 || seenHiddenNodes.has(node)) return;
      seenHiddenNodes.add(node);
      watchedHiddenNodes.push(snapshotHiddenOverlayNode(node));
    };

    const hasQuerySingle = typeof doc.querySelector === 'function';
    const hasQueryAll = typeof doc.querySelectorAll === 'function';

    if (hasGetById) {
      for (let i = 0; i < FULLPAGE_ID_ENTRIES.length; i += 1) {
        const [elId, reason] = FULLPAGE_ID_ENTRIES[i];
        let el = null;
        try { el = doc.getElementById(elId); } catch { el = null; }
        if (el) {
          if (isDomNodeRenderable(el)) {
            return commitCache({ blocked: true, reason }, el, null);
          }
          recordHiddenOverlayNode(el);
        }
      }
    }

    const fpSelector = hasGetById ? FULLPAGE_ATTR_SELECTOR : FULLPAGE_FALLBACK_SELECTOR;
    let firstFullPage = null;
    if (hasQuerySingle) {
      try { firstFullPage = doc.querySelector(fpSelector); } catch { firstFullPage = null; }
      if (firstFullPage) {
        if (isDomNodeRenderable(firstFullPage)) {
          return commitCache({ blocked: true, reason: classifyFullPageNode(firstFullPage) }, firstFullPage, null);
        }
        recordHiddenOverlayNode(firstFullPage);
        if (hasQueryAll) {
          let fullPageNodes = [];
          try { fullPageNodes = Array.from(doc.querySelectorAll(fpSelector) || []); } catch { fullPageNodes = []; }
          for (const node of fullPageNodes) {
            if (node === firstFullPage) continue;
            if (isDomNodeRenderable(node)) {
              return commitCache({ blocked: true, reason: classifyFullPageNode(node) }, node, null);
            }
            recordHiddenOverlayNode(node);
          }
        }
      }
    } else if (hasQueryAll) {
      let fullPageNodes = [];
      try { fullPageNodes = Array.from(doc.querySelectorAll(fpSelector) || []); } catch { fullPageNodes = []; }
      for (const node of fullPageNodes) {
        if (isDomNodeRenderable(node)) {
          return commitCache({ blocked: true, reason: classifyFullPageNode(node) }, node, null);
        }
        recordHiddenOverlayNode(node);
      }
    }

    const hasGetByClass = typeof doc.getElementsByClassName === 'function';
    if (hasGetByClass) {
      let settingsNodes = null;
      try { settingsNodes = doc.getElementsByClassName('settings-modal-container'); } catch { settingsNodes = null; }
      if (settingsNodes && settingsNodes.length > 0) {
        for (let i = 0; i < settingsNodes.length; i += 1) {
          const node = settingsNodes[i];
          const reason = classifyHostModalNode(node);
          if (reason) return commitCache({ blocked: true, reason }, node, null);
          if (isHostModalCandidateNode(node)) recordHiddenOverlayNode(node);
        }
      }
    }

    const modalSelector = hasGetByClass ? MODAL_NO_CLASS_SELECTOR : MODAL_FULL_SELECTOR;
    if (hasQuerySingle) {
      let firstModal = null;
      try { firstModal = doc.querySelector(modalSelector); } catch { firstModal = null; }
      if (!firstModal) {
        return commitCache({ blocked: false, reason: null }, null, watchedHiddenNodes.length > 0 ? watchedHiddenNodes : null);
      }
      const firstReason = classifyHostModalNode(firstModal);
      if (firstReason) {
        return commitCache({ blocked: true, reason: firstReason }, firstModal, null);
      }
      if (isHostModalCandidateNode(firstModal)) recordHiddenOverlayNode(firstModal);
      if (hasQueryAll) {
        let nodes = [];
        try { nodes = Array.from(doc.querySelectorAll(modalSelector) || []); } catch { nodes = []; }
        for (const node of nodes) {
          if (node === firstModal) continue;
          const reason = classifyHostModalNode(node);
          if (reason) return commitCache({ blocked: true, reason }, node, null);
          if (isHostModalCandidateNode(node)) recordHiddenOverlayNode(node);
        }
      }
      return commitCache({ blocked: false, reason: null }, null, watchedHiddenNodes.length > 0 ? watchedHiddenNodes : null);
    }

    if (hasQueryAll) {
      let nodes = [];
      try { nodes = Array.from(doc.querySelectorAll(modalSelector) || []); } catch { nodes = []; }
      for (const node of nodes) {
        const reason = classifyHostModalNode(node);
        if (reason) return commitCache({ blocked: true, reason }, node, null);
        if (isHostModalCandidateNode(node)) recordHiddenOverlayNode(node);
      }
    }
    return commitCache({ blocked: false, reason: null }, null, watchedHiddenNodes.length > 0 ? watchedHiddenNodes : null);
  }

  function createOrbPositioningController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    const orbSize = Number.isFinite(Number(deps.orbSize)) ? Number(deps.orbSize) : ORB_SIZE_PX;
    const dragThresholdPx = Number.isFinite(Number(deps.dragThresholdPx))
      ? Number(deps.dragThresholdPx)
      : DEFAULT_DRAG_THRESHOLD_PX;
    const edgeSnapMode = deps.edgeSnapMode === 'always' || deps.edgeSnapMode === 'none'
      ? deps.edgeSnapMode
      : 'magnet';
    const edgeSnapThresholdPx = Number.isFinite(Number(deps.edgeSnapThresholdPx))
      ? Number(deps.edgeSnapThresholdPx)
      : DEFAULT_EDGE_SNAP_THRESHOLD_PX;
    const listenResize = deps.listenResize !== false;

    const getRaf = () => {
      if (typeof deps.requestAnimationFrame === 'function') return deps.requestAnimationFrame;
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame.bind(win);
      return null;
    };
    const getCancelRaf = () => {
      if (typeof deps.cancelAnimationFrame === 'function') return deps.cancelAnimationFrame;
      if (win && typeof win.cancelAnimationFrame === 'function') return win.cancelAnimationFrame.bind(win);
      return null;
    };
    const nowMs = () => {
      if (typeof deps.now === 'function') return Number(deps.now()) || 0;
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
      return Date.now();
    };
    const isReducedMotion = () => isReducedMotionPreferred(win, deps.prefersReducedMotion);

    const getViewport = () => {
      if (typeof deps.getViewportSize === 'function') {
        const v = deps.getViewportSize();
        if (v && v.width > 0 && v.height > 0) return v;
      }
      return {
        width: Number(win?.innerWidth) || 1280,
        height: Number(win?.innerHeight) || 800
      };
    };

    const computeAnchorYRatio = (y, bounds) => {
      const span = bounds.maxY - bounds.minY;
      if (span <= 0) return 0;
      return Math.max(0, Math.min(1, (y - bounds.minY) / span));
    };

    const buildUserAnchor = (pos, vw, vh, snapEdgeOverride = undefined, yRatioOverride = undefined) => {
      const bounds = computeSafeOrbBounds(vw, vh, orbSize);
      const clamped = clampOrbCoord(pos, vw, vh, orbSize);
      let snapEdge = null;
      if (snapEdgeOverride === 'left' || snapEdgeOverride === 'right') {
        snapEdge = snapEdgeOverride;
      } else if (snapEdgeOverride === null) {
        snapEdge = null;
      } else if (pos && (pos.snapEdge === 'left' || pos.snapEdge === 'right')) {
        snapEdge = pos.snapEdge;
      } else if (pos && pos.snapEdge === null) {
        snapEdge = null;
      } else if (bounds.maxX > bounds.minX) {
        if (clamped.x <= bounds.minX) snapEdge = 'left';
        else if (clamped.x >= bounds.maxX) snapEdge = 'right';
      }
      const rawRatio = Number.isFinite(Number(yRatioOverride))
        ? Number(yRatioOverride)
        : (pos && Number.isFinite(Number(pos.yRatio))
          ? Number(pos.yRatio)
          : computeAnchorYRatio(clamped.y, bounds));
      const yRatio = Math.max(0, Math.min(1, rawRatio));
      return { x: clamped.x, y: clamped.y, snapEdge, yRatio };
    };

    const serializeUserAnchor = (anchor) => {
      if (anchor.snapEdge === 'left' || anchor.snapEdge === 'right') {
        return { x: anchor.x, y: anchor.y, snapEdge: anchor.snapEdge, yRatio: anchor.yRatio };
      }
      return { x: anchor.x, y: anchor.y };
    };

    const resolveAnchorForViewport = (anchor, vw, vh) => {
      if (anchor.snapEdge === 'left' || anchor.snapEdge === 'right') {
        const bounds = computeSafeOrbBounds(vw, vh, orbSize);
        const targetX = anchor.snapEdge === 'left' ? bounds.minX : bounds.maxX;
        const ratio = Number.isFinite(Number(anchor.yRatio))
          ? Math.max(0, Math.min(1, Number(anchor.yRatio)))
          : computeAnchorYRatio(anchor.y, bounds);
        const targetY = Math.round(bounds.minY + ratio * Math.max(0, bounds.maxY - bounds.minY));
        return clampOrbCoord({ x: targetX, y: targetY }, vw, vh, orbSize);
      }
      return clampOrbCoord(anchor, vw, vh, orbSize);
    };

    const computeAvoided = (anchor, vw, vh) => {
      const resolved = resolveAnchorForViewport(anchor, vw, vh);
      if (typeof deps.computeAvoidance === 'function') {
        const out = deps.computeAvoidance(resolved, vw, vh);
        if (out && Number.isFinite(Number(out.x)) && Number.isFinite(Number(out.y))) {
          return clampOrbCoord(out, vw, vh, orbSize);
        }
      }
      return resolved;
    };

    const initialViewport = getViewport();
    let userAnchor = buildUserAnchor(deps.initialAnchor || null, initialViewport.width, initialViewport.height);
    let displayPos = { x: userAnchor.x, y: userAnchor.y };
    let enabled = deps.enabled !== false;
    let hiddenByModal = false;
    let hiddenReason = null;
    let preModalDisplayPos = null;
    let preModalViewportKey = '';
    let lastLayoutSig = '';
    let orbEl = null;
    let disposed = false;

    let drag = null;
    let dragWindowListenersBound = false;
    let dragRafId = null;
    let pendingDragMove = null;
    let frameSyncRafId = null;
    let pendingWakeSync = false;
    let pendingResizeWhileHidden = false;
    let pendingThinkingSyncWhileHidden = false;
    let pendingThinkingTarget = null;
    let lastKnownViewportKey = `${Math.round(initialViewport.width)}x${Math.round(initialViewport.height)}`;
    let snapTimer = null;
    let snapEndCleanup = null;
    let suppressNextClick = false;
    let lastDragTrace = null;
    let thinkingCalmActive = false;
    let liteModeGlassSuppressed = false;
    let savedInlineGlassStyle = null;
    let thinkingAttrObserver = null;
    let thinkingObserverObserving = false;
    let timerLeafEl = null;
    let lastTimerText = '';
    let metrics = {
      pointerMoveEvents: 0,
      dragFrameFlushes: 0,
      snapAnimations: 0,
      reducedMotionDirectSnaps: 0,
      resizeRelayouts: 0,
      timerTextWrites: 0,
      timerSkippedTicks: 0,
      thinkingCalmToggles: 0
    };

    function buildViewportKey(vw, vh) {
      return `${Math.round(vw)}x${Math.round(vh)}`;
    }

    function cancelPendingDragRaf() {
      if (dragRafId != null) {
        const cancelRaf = getCancelRaf();
        if (cancelRaf) {
          try { cancelRaf(dragRafId); } catch { }
        }
        dragRafId = null;
      }
      pendingDragMove = null;
    }

    function cancelPendingResizeRaf() {
      if (frameSyncRafId != null) {
        const cancelRaf = getCancelRaf();
        if (cancelRaf) {
          try { cancelRaf(frameSyncRafId); } catch { }
        }
        frameSyncRafId = null;
      }
    }

    function clearSnapAnimation(commitPos = null) {
      const wasSnapping = Boolean(
        snapTimer != null
        || typeof snapEndCleanup === 'function'
        || orbEl?.classList?.contains?.('is-snapping')
      );
      if (snapTimer != null) {
        try { clearTimeout(snapTimer); } catch { }
        snapTimer = null;
      }
      if (typeof snapEndCleanup === 'function') {
        try { snapEndCleanup(); } catch { }
        snapEndCleanup = null;
      }
      if (orbEl) {
        orbEl.classList?.remove?.('is-snapping');
        if (orbEl.style) {
          if (orbEl.style.transition) orbEl.style.transition = '';
          if (orbEl.style.transform) orbEl.style.transform = '';
          if (orbEl.style.willChange) orbEl.style.willChange = '';
        }
      }
      if (commitPos) {
        writePositionToDom(commitPos);
      } else if (wasSnapping) {
        writePositionToDom(displayPos);
      }
    }

    function readVisiblePositionFromDom(vw, vh) {
      if (orbEl && typeof orbEl.getBoundingClientRect === 'function') {
        const r = orbEl.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0 && Number.isFinite(r.left) && Number.isFinite(r.top)) {
          return clampOrbCoord({ x: r.left, y: r.top }, vw, vh, orbSize);
        }
      }
      if (orbEl && orbEl.style) {
        const lx = parseFloat(orbEl.style.left);
        const ty = parseFloat(orbEl.style.top);
        if (Number.isFinite(lx) && Number.isFinite(ty)) {
          return clampOrbCoord({ x: lx, y: ty }, vw, vh, orbSize);
        }
      }
      return clampOrbCoord(displayPos, vw, vh, orbSize);
    }

    function writePositionToDom(pos) {
      displayPos = { x: Math.round(pos.x), y: Math.round(pos.y) };
      if (orbEl && orbEl.style) {
        const leftCss = `${displayPos.x}px`;
        const topCss = `${displayPos.y}px`;
        if (orbEl.style.left !== leftCss) orbEl.style.left = leftCss;
        if (orbEl.style.top !== topCss) orbEl.style.top = topCss;
      }
    }

    function writeDragCompositeOffset(basePos, nextPos) {
      displayPos = { x: Math.round(nextPos.x), y: Math.round(nextPos.y) };
      if (orbEl && orbEl.style) {
        const dx = Math.round(displayPos.x - basePos.x);
        const dy = Math.round(displayPos.y - basePos.y);
        if (orbEl.style.willChange !== 'transform') orbEl.style.willChange = 'transform';
        if (orbEl.style.transition !== 'none') orbEl.style.transition = 'none';
        orbEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
    }

    function flushPendingDragMove() {
      dragRafId = null;
      if (disposed || !drag || !pendingDragMove) {
        pendingDragMove = null;
        return;
      }
      const move = pendingDragMove;
      pendingDragMove = null;
      const { width: vw, height: vh } = getViewport();
      const nextPos = clampOrbCoord(
        { x: move.cx - drag.grabOffsetX, y: move.cy - drag.grabOffsetY },
        vw,
        vh,
        orbSize
      );
      const rawDt = move.ts - drag.lastSampleTs;
      if (rawDt >= 4 && rawDt <= 250) {
        const rawVx = (nextPos.x - drag.currentPos.x) / rawDt;
        const rawVy = (nextPos.y - drag.currentPos.y) / rawDt;
        drag.vx = Math.max(-3.5, Math.min(3.5, rawVx));
        drag.vy = Math.max(-3.5, Math.min(3.5, rawVy));
      } else if (rawDt > 250) {
        drag.vx = 0;
        drag.vy = 0;
      }
      drag.lastSampleTs = move.ts;
      if (!drag.trace.firstMovePos) drag.trace.firstMovePos = { ...nextPos };
      drag.currentPos = nextPos;
      metrics.dragFrameFlushes += 1;
      writeDragCompositeOffset(drag.startDisplayPos, nextPos);
    }

    function bindDragWindowListeners() {
      if (dragWindowListenersBound || !win) return;
      dragWindowListenersBound = true;
      win.addEventListener?.('pointermove', onPointerMove);
      win.addEventListener?.('pointerup', onPointerUp);
      win.addEventListener?.('pointercancel', onPointerCancel);
      win.addEventListener?.('blur', onWindowBlur);
      win.addEventListener?.('keydown', onKeyDown, true);
    }

    function unbindDragWindowListeners() {
      if (!dragWindowListenersBound || !win) return;
      dragWindowListenersBound = false;
      win.removeEventListener?.('pointermove', onPointerMove);
      win.removeEventListener?.('pointerup', onPointerUp);
      win.removeEventListener?.('pointercancel', onPointerCancel);
      win.removeEventListener?.('blur', onWindowBlur);
      win.removeEventListener?.('keydown', onKeyDown, true);
    }

    function cancelActiveDrag(reason = 'cancel') {
      if (!drag) {
        unbindDragWindowListeners();
        return false;
      }
      cancelPendingDragRaf();
      clearSnapAnimation();
      const prevDrag = drag;
      drag = null;
      unbindDragWindowListeners();
      if (orbEl) {
        orbEl.classList?.remove?.('is-pressing', 'is-dragging', 'is-snapping');
        if (orbEl.style) {
          orbEl.style.transform = '';
          orbEl.style.transition = '';
          orbEl.style.willChange = '';
        }
        if (prevDrag.pointerId != null && typeof orbEl.releasePointerCapture === 'function') {
          try { orbEl.releasePointerCapture(prevDrag.pointerId); } catch { }
        }
      }
      writePositionToDom(prevDrag.startDisplayPos);
      lastDragTrace = {
        ...prevDrag.trace,
        cancelled: true,
        cancelReason: reason,
        restoredPos: { ...prevDrag.startDisplayPos },
        savedAnchor: serializeUserAnchor(userAnchor)
      };
      return true;
    }

    function syncVisibilityAndPosition(opts = {}) {
      if (disposed) return { visible: false, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
      if (!opts.forceWhenHidden && isWindowMinimizedOrHidden(win, doc)) {
        pendingWakeSync = true;
        pendingResizeWhileHidden = true;
        return {
          visible: Boolean(enabled && !hiddenByModal),
          deferred: true,
          reason: 'minimized_or_hidden',
          displayPos: { ...displayPos },
          userAnchor: serializeUserAnchor(userAnchor)
        };
      }
      const { width: vw, height: vh } = getViewport();
      lastKnownViewportKey = buildViewportKey(vw, vh);
      const modalState = detectBlockingHostModal(doc, {
        hostSettingsModalOpen: Boolean(opts.hostSettingsModalOpen ?? deps.isHostSettingsModalOpen?.()),
        marketplaceActive: Boolean(opts.marketplaceActive ?? deps.isMarketplaceActive?.()),
        insightsPageActive: Boolean(opts.insightsPageActive ?? deps.isInsightsPageActive?.()),
        profileHomeActive: Boolean(opts.profileHomeActive ?? deps.isProfileHomeActive?.()),
        communityLoungeActive: Boolean(opts.communityLoungeActive ?? deps.isCommunityLoungeActive?.()),
        fullPageActive: Boolean(opts.fullPageActive ?? deps.isFullPageActive?.()),
        now: typeof deps.now === 'function' ? deps.now : undefined
      });

      const shouldBlock = modalState.blocked;
      const shouldShow = enabled && !shouldBlock;

      if (!shouldShow) {
        if (!hiddenByModal && shouldBlock) {
          preModalDisplayPos = readVisiblePositionFromDom(vw, vh);
          preModalViewportKey = buildViewportKey(vw, vh);
        }
        if (drag) cancelActiveDrag(modalState.reason || 'modal-open');
        clearSnapAnimation();
        hiddenByModal = shouldBlock;
        hiddenReason = modalState.reason;
        if (orbEl) {
          orbEl.hidden = true;
          orbEl.setAttribute?.('data-orb-modal-hidden', shouldBlock ? 'true' : 'false');
          if (orbEl.style) {
            orbEl.style.display = 'none';
            orbEl.style.pointerEvents = 'none';
          }
        }
        if (typeof deps.onCloseRadialMenu === 'function') {
          deps.onCloseRadialMenu(true);
        }
        return { visible: false, reason: hiddenReason, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
      }

      const wasHiddenByModal = hiddenByModal;
      hiddenByModal = false;
      hiddenReason = null;

      if (orbEl) {
        orbEl.hidden = false;
        orbEl.removeAttribute?.('data-orb-modal-hidden');
        if (orbEl.style) {
          orbEl.style.display = '';
          orbEl.style.pointerEvents = 'auto';
        }
      }

      if (drag && drag.moved) {
        return { visible: true, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
      }

      const curVpKey = buildViewportKey(vw, vh);
      const blockerSig = typeof deps.getBlockerSignature === 'function' ? String(deps.getBlockerSignature() || '') : '';
      const nextLayoutSig = `${curVpKey}|${blockerSig}|${userAnchor.x},${userAnchor.y}|${userAnchor.snapEdge || ''}`;

      if (wasHiddenByModal && preModalDisplayPos && preModalViewportKey === curVpKey && !opts.forceRecompute) {
        clearSnapAnimation();
        writePositionToDom(preModalDisplayPos);
        preModalDisplayPos = null;
        lastLayoutSig = nextLayoutSig;
        return { visible: true, restoredPreModal: true, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
      }
      preModalDisplayPos = null;

      if (!opts.forceRecompute && lastLayoutSig && nextLayoutSig === lastLayoutSig) {
        return { visible: true, skippedUnchanged: true, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
      }

      clearSnapAnimation();
      if (userAnchor.snapEdge === 'left' || userAnchor.snapEdge === 'right') {
        const resolved = resolveAnchorForViewport(userAnchor, vw, vh);
        userAnchor = {
          x: resolved.x,
          y: resolved.y,
          snapEdge: userAnchor.snapEdge,
          yRatio: userAnchor.yRatio
        };
      }
      const avoided = computeAvoided(userAnchor, vw, vh);
      writePositionToDom(avoided);
      lastLayoutSig = `${curVpKey}|${blockerSig}|${userAnchor.x},${userAnchor.y}|${userAnchor.snapEdge || ''}`;
      return { visible: true, displayPos: { ...displayPos }, userAnchor: serializeUserAnchor(userAnchor) };
    }

    function onPointerDown(ev) {
      if (disposed || !orbEl || hiddenByModal) return;
      if (ev?.button != null && ev.button !== 0) return;
      const modalState = detectBlockingHostModal(doc, {
        hostSettingsModalOpen: Boolean(deps.isHostSettingsModalOpen?.()),
        marketplaceActive: Boolean(deps.isMarketplaceActive?.()),
        insightsPageActive: Boolean(deps.isInsightsPageActive?.()),
        profileHomeActive: Boolean(deps.isProfileHomeActive?.()),
        communityLoungeActive: Boolean(deps.isCommunityLoungeActive?.()),
        fullPageActive: Boolean(deps.isFullPageActive?.()),
        now: typeof deps.now === 'function' ? deps.now : undefined
      });
      if (modalState.blocked) {
        syncVisibilityAndPosition();
        return;
      }

      const { width: vw, height: vh } = getViewport();
      const isSnappingNow = Boolean(snapTimer != null || snapEndCleanup != null || orbEl.classList?.contains?.('is-snapping'));
      const liveSnapPos = isSnappingNow ? readVisiblePositionFromDom(vw, vh) : null;
      clearSnapAnimation(liveSnapPos);
      const startDisplayPos = liveSnapPos || readVisiblePositionFromDom(vw, vh);
      writePositionToDom(startDisplayPos);
      const clientX = Number(ev?.clientX ?? 0);
      const clientY = Number(ev?.clientY ?? 0);
      const ts = (Number.isFinite(Number(ev?.timeStamp)) && Number(ev.timeStamp) > 0) ? Number(ev.timeStamp) : nowMs();

      drag = {
        pointerId: ev?.pointerId ?? null,
        startClientX: clientX,
        startClientY: clientY,
        grabOffsetX: clientX - startDisplayPos.x,
        grabOffsetY: clientY - startDisplayPos.y,
        startDisplayPos,
        moved: false,
        currentPos: { ...startDisplayPos },
        vx: 0,
        vy: 0,
        lastSampleTs: ts,
        trace: {
          pointerDownClient: { x: clientX, y: clientY },
          startDisplayPos: { ...startDisplayPos },
          startAnchor: serializeUserAnchor(userAnchor),
          firstMovePos: null,
          dropPos: null,
          snapped: false,
          snapEdge: null,
          reducedMotion: isReducedMotion()
        }
      };

      orbEl.classList?.add?.('is-pressing');
      bindDragWindowListeners();
      if (drag.pointerId != null && typeof orbEl.setPointerCapture === 'function') {
        try { orbEl.setPointerCapture(drag.pointerId); } catch { }
      }
    }

    function onPointerMove(ev) {
      if (disposed || !drag) return;
      if (drag.pointerId != null && ev?.pointerId != null && ev.pointerId !== drag.pointerId) return;
      if (typeof ev?.buttons === 'number' && ev.buttons === 0) {
        onPointerUp(ev);
        return;
      }
      metrics.pointerMoveEvents += 1;
      const cx = Number(ev?.clientX ?? 0);
      const cy = Number(ev?.clientY ?? 0);
      const dx = cx - drag.startClientX;
      const dy = cy - drag.startClientY;

      if (!drag.moved && Math.hypot(dx, dy) > dragThresholdPx) {
        drag.moved = true;
        orbEl?.classList?.add?.('is-dragging');
        if (typeof deps.onCloseRadialMenu === 'function') deps.onCloseRadialMenu(true);
      }

      if (drag.moved) {
        const moveTs = (Number.isFinite(Number(ev?.timeStamp)) && Number(ev.timeStamp) > 0) ? Number(ev.timeStamp) : nowMs();
        pendingDragMove = { cx, cy, ts: moveTs };
        const rafFn = getRaf();
        if (rafFn) {
          if (dragRafId == null) {
            dragRafId = rafFn(flushPendingDragMove);
          }
        } else {
          flushPendingDragMove();
        }
      }
    }

    function commitSnapDrop(startBasePos, dropPos, snapResult, vw, vh) {
      const reduced = isReducedMotion();
      const finalPos = { x: snapResult.x, y: snapResult.y };
      const nextSnapEdge = snapResult.edge === 'left' || snapResult.edge === 'right' ? snapResult.edge : null;
      userAnchor = buildUserAnchor(finalPos, vw, vh, nextSnapEdge);
      displayPos = { x: userAnchor.x, y: userAnchor.y };

      const needsSnapAnim = Boolean(
        snapResult.snapped
        && orbEl
        && orbEl.style
        && (finalPos.x !== dropPos.x || finalPos.y !== dropPos.y)
      );

      if (needsSnapAnim && !reduced) {
        metrics.snapAnimations += 1;
        const targetDx = Math.round(finalPos.x - startBasePos.x);
        const targetDy = Math.round(finalPos.y - startBasePos.y);
        orbEl.classList?.add?.('is-snapping');
        orbEl.style.willChange = 'transform';
        orbEl.style.transition = `transform ${SNAP_DURATION_MS}ms ${SPRING_EASING}`;
        orbEl.style.transform = `translate3d(${targetDx}px, ${targetDy}px, 0)`;

        const finalizeSnap = () => {
          if (snapTimer != null) {
            try { clearTimeout(snapTimer); } catch { }
            snapTimer = null;
          }
          if (typeof snapEndCleanup === 'function') {
            const fn = snapEndCleanup;
            snapEndCleanup = null;
            try { fn(); } catch { }
          }
          if (disposed || !orbEl) return;
          orbEl.classList?.remove?.('is-snapping');
          if (orbEl.style) {
            orbEl.style.transition = '';
            orbEl.style.transform = '';
            orbEl.style.willChange = '';
          }
          writePositionToDom(finalPos);
        };

        if (typeof orbEl.addEventListener === 'function') {
          const onEnd = (te) => {
            if (te && te.propertyName && te.propertyName !== 'transform') return;
            finalizeSnap();
          };
          orbEl.addEventListener('transitionend', onEnd);
          snapEndCleanup = () => {
            try { orbEl?.removeEventListener?.('transitionend', onEnd); } catch { }
          };
        }
        snapTimer = setTimeout(finalizeSnap, SNAP_DURATION_MS + 36);
      } else {
        if (needsSnapAnim && reduced) metrics.reducedMotionDirectSnaps += 1;
        if (orbEl) {
          orbEl.classList?.remove?.('is-snapping');
          if (orbEl.style) {
            orbEl.style.transition = reduced ? 'none' : '';
            orbEl.style.transform = '';
            orbEl.style.willChange = '';
          }
        }
        writePositionToDom(finalPos);
      }
    }

    function onPointerUp(ev) {
      if (disposed || !drag) return;
      if (drag.pointerId != null && ev?.pointerId != null && ev.pointerId !== drag.pointerId) return;
      if (drag.moved && pendingDragMove) {
        if (dragRafId != null) {
          const cancelRaf = getCancelRaf();
          if (cancelRaf) {
            try { cancelRaf(dragRafId); } catch { }
          }
          dragRafId = null;
        }
        flushPendingDragMove();
      } else {
        cancelPendingDragRaf();
      }

      const snap = drag;
      drag = null;
      unbindDragWindowListeners();
      if (orbEl) {
        orbEl.classList?.remove?.('is-pressing', 'is-dragging');
        if (snap.pointerId != null && typeof orbEl.releasePointerCapture === 'function') {
          try { orbEl.releasePointerCapture(snap.pointerId); } catch { }
        }
      }
      if (snap.moved) {
        suppressNextClick = true;
        const { width: vw, height: vh } = getViewport();
        const snappedRes = computeEdgeSnapCoord(snap.currentPos, vw, vh, {
          orbSize,
          mode: edgeSnapMode,
          snapThresholdPx: edgeSnapThresholdPx,
          velocityX: snap.vx,
          velocityY: snap.vy
        });
        commitSnapDrop(snap.startDisplayPos, snap.currentPos, snappedRes, vw, vh);
        const blockerSig = typeof deps.getBlockerSignature === 'function' ? String(deps.getBlockerSignature() || '') : '';
        lastLayoutSig = `${buildViewportKey(vw, vh)}|${blockerSig}|${userAnchor.x},${userAnchor.y}|${userAnchor.snapEdge || ''}`;
        const serializedAnchor = serializeUserAnchor(userAnchor);
        lastDragTrace = {
          ...snap.trace,
          cancelled: false,
          dropPos: { x: userAnchor.x, y: userAnchor.y },
          savedAnchor: serializedAnchor,
          snapped: snappedRes.snapped,
          snapEdge: snappedRes.edge,
          reducedMotion: isReducedMotion()
        };
        if (typeof deps.onPersistAnchor === 'function') {
          deps.onPersistAnchor(serializedAnchor);
        }
      } else if (orbEl?.style) {
        orbEl.style.transition = '';
        orbEl.style.transform = '';
        orbEl.style.willChange = '';
      }
    }

    function onLostPointerCapture(ev) {
      if (disposed || !drag) return;
      if (drag.pointerId != null && ev?.pointerId != null && ev.pointerId !== drag.pointerId) return;
      onPointerUp(ev);
    }

    function onPointerCancel() {
      cancelActiveDrag('pointercancel');
    }

    function onWindowBlur() {
      cancelActiveDrag('blur');
    }

    function isDocHiddenOrMinimized() {
      return isWindowMinimizedOrHidden(win, doc);
    }

    function isLiteModeNow() {
      return isLiteModeActive(doc);
    }

    function ensureThinkingObserverActive() {
      if (disposed || !orbEl) return;
      if (!thinkingAttrObserver) {
        const MoCtor = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
        if (typeof MoCtor === 'function' && doc?.documentElement) {
          try {
            thinkingAttrObserver = new MoCtor(() => {
              if (disposed) return;
              if (isDocHiddenOrMinimized()) {
                pendingWakeSync = true;
                pendingThinkingSyncWhileHidden = true;
                pendingThinkingTarget = null;
                return;
              }
              syncThinkingCalmState();
            });
          } catch {
            thinkingAttrObserver = null;
          }
        }
      }
      if (thinkingAttrObserver && !thinkingObserverObserving && doc?.documentElement) {
        try {
          thinkingAttrObserver.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: [THINKING_ACTIVE_ATTR, LITE_MODE_ATTR]
          });
          thinkingObserverObserving = true;
        } catch {
          thinkingObserverObserving = false;
        }
      }
    }

    function suspendThinkingObserver() {
      if (thinkingAttrObserver && thinkingObserverObserving) {
        try { thinkingAttrObserver.disconnect?.(); } catch { }
        thinkingObserverObserving = false;
      }
    }

    function suspendForHiddenOrMinimized() {
      if (frameSyncRafId != null) {
        pendingWakeSync = true;
        pendingResizeWhileHidden = true;
      }
      if (drag) {
        cancelActiveDrag('hidden');
      }
      cancelPendingDragRaf();
      cancelPendingResizeRaf();
      const isSnappingNow = Boolean(
        snapTimer != null
        || typeof snapEndCleanup === 'function'
        || orbEl?.classList?.contains?.('is-snapping')
      );
      if (isSnappingNow) {
        clearSnapAnimation();
      }
    }

    function flushPendingWakeWork() {
      if (disposed || isDocHiddenOrMinimized()) return;
      ensureThinkingObserverActive();
      const curVp = getViewport();
      const curVpKey = buildViewportKey(curVp.width, curVp.height);
      const viewportDrifted = curVpKey !== lastKnownViewportKey;
      const docThinkingNow = doc?.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === 'true';
      const liteNow = isLiteModeNow();
      const needThinkingSync = Boolean(
        pendingWakeSync
        || pendingThinkingSyncWhileHidden
        || docThinkingNow !== thinkingCalmActive
        || liteNow !== liteModeGlassSuppressed
      );
      const needRelayout = Boolean(pendingResizeWhileHidden || viewportDrifted);
      pendingWakeSync = false;
      if (needThinkingSync) {
        const explicitTarget = pendingThinkingTarget;
        pendingThinkingSyncWhileHidden = false;
        pendingThinkingTarget = null;
        if (explicitTarget !== null && doc?.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === null) {
          applyThinkingCalmSurface(explicitTarget);
        } else {
          syncThinkingCalmState();
        }
      }
      if (needRelayout) {
        pendingResizeWhileHidden = false;
        if (orbEl) {
          if (!hiddenByModal) metrics.resizeRelayouts += 1;
          syncVisibilityAndPosition({ forceRecompute: true });
        }
      }
    }

    function schedulePendingWakeFlush() {
      if (disposed || isDocHiddenOrMinimized()) return;
      ensureThinkingObserverActive();
      const curVp = getViewport();
      const viewportDrifted = buildViewportKey(curVp.width, curVp.height) !== lastKnownViewportKey;
      const docThinkingNow = doc?.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === 'true';
      const liteNow = isLiteModeNow();
      const hasWork = Boolean(
        pendingWakeSync
        || pendingResizeWhileHidden
        || pendingThinkingSyncWhileHidden
        || viewportDrifted
        || docThinkingNow !== thinkingCalmActive
        || liteNow !== liteModeGlassSuppressed
      );
      if (!hasWork) return;
      const runFlush = () => {
        frameSyncRafId = null;
        flushPendingWakeWork();
      };
      const rafFn = getRaf();
      if (rafFn) {
        if (frameSyncRafId != null) return;
        frameSyncRafId = rafFn(runFlush);
      } else {
        runFlush();
      }
    }

    function onVisibilityChange() {
      if (disposed) return;
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        suspendForHiddenOrMinimized();
        return;
      }
      cancelPendingResizeRaf();
      flushPendingWakeWork();
    }

    function onWindowFocus() {
      if (disposed) return;
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        suspendForHiddenOrMinimized();
        return;
      }
      schedulePendingWakeFlush();
    }

    function onWindowResize() {
      if (disposed || !orbEl) return;
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingResizeWhileHidden = true;
        suspendForHiddenOrMinimized();
        return;
      }
      ensureThinkingObserverActive();
      if (hiddenByModal) {
        if (pendingWakeSync || pendingThinkingSyncWhileHidden) schedulePendingWakeFlush();
        return;
      }
      pendingResizeWhileHidden = true;
      schedulePendingWakeFlush();
    }

    function onKeyDown(ev) {
      if (!drag || !ev) return;
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        cancelActiveDrag('escape');
      }
    }

    function onOrbClick(ev) {
      ev?.stopPropagation?.();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      if (hiddenByModal) return;
      if (typeof deps.onOrbClick === 'function') deps.onOrbClick(ev);
    }

    function isLightSurfaceNow() {
      try {
        if (doc?.documentElement?.classList?.contains?.('ag-dynbg-light')) return true;
        const themeAttr = orbEl?.getAttribute?.('data-theme') || doc?.documentElement?.getAttribute?.('data-theme') || '';
        return String(themeAttr).trim().toLowerCase() === 'light';
      } catch {
        return false;
      }
    }

    function captureInlineGlassStyleIfNeeded() {
      if (savedInlineGlassStyle || !orbEl || !orbEl.style) return;
      savedInlineGlassStyle = {
        backdropFilter: orbEl.style.backdropFilter || '',
        webkitBackdropFilter: orbEl.style.webkitBackdropFilter || '',
        backgroundColor: orbEl.style.backgroundColor || ''
      };
    }

    function applyThinkingCalmSurface(active, opts = {}) {
      const next = Boolean(active);
      if (!opts.force && isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingThinkingSyncWhileHidden = true;
        pendingThinkingTarget = next;
        return thinkingCalmActive;
      }
      if (!orbEl || !orbEl.style) {
        thinkingCalmActive = next;
        return thinkingCalmActive;
      }
      const liteNow = opts.ignoreLiteMode ? false : isLiteModeNow();
      if (next) {
        if (!thinkingCalmActive) {
          captureInlineGlassStyleIfNeeded();
          metrics.thinkingCalmToggles += 1;
        }
        thinkingCalmActive = true;
        liteModeGlassSuppressed = liteNow;
        if (orbEl.style.backdropFilter !== 'none') orbEl.style.backdropFilter = 'none';
        if (orbEl.style.webkitBackdropFilter !== 'none') orbEl.style.webkitBackdropFilter = 'none';
        const calmBg = isLightSurfaceNow() ? 'rgba(252, 252, 253, 0.96)' : 'rgba(24, 24, 28, 0.94)';
        if (orbEl.style.backgroundColor !== calmBg) orbEl.style.backgroundColor = calmBg;
        if (orbEl.getAttribute?.(ORB_THINKING_CALM_ATTR) !== 'true') {
          orbEl.setAttribute?.(ORB_THINKING_CALM_ATTR, 'true');
        }
        if (liteNow) {
          if (orbEl.getAttribute?.(LITE_MODE_ATTR) !== 'true') {
            orbEl.setAttribute?.(LITE_MODE_ATTR, 'true');
          }
        } else if (orbEl.getAttribute?.(LITE_MODE_ATTR) !== null) {
          orbEl.removeAttribute?.(LITE_MODE_ATTR);
        }
        return true;
      }

      if (thinkingCalmActive) {
        metrics.thinkingCalmToggles += 1;
      }
      thinkingCalmActive = false;
      if (orbEl.getAttribute?.(ORB_THINKING_CALM_ATTR) !== null) {
        orbEl.removeAttribute?.(ORB_THINKING_CALM_ATTR);
      }

      if (liteNow) {
        const curBf = String(orbEl.style.backdropFilter || '');
        const curWbf = String(orbEl.style.webkitBackdropFilter || '');
        const hasActiveBlur = (curBf && curBf !== 'none') || (curWbf && curWbf !== 'none');
        if (hasActiveBlur) {
          captureInlineGlassStyleIfNeeded();
          if (orbEl.style.backdropFilter !== 'none') orbEl.style.backdropFilter = 'none';
          if (orbEl.style.webkitBackdropFilter !== 'none') orbEl.style.webkitBackdropFilter = 'none';
        }
        if (savedInlineGlassStyle) {
          const liteBg = isLightSurfaceNow() ? 'rgba(252, 252, 253, 0.96)' : 'rgba(24, 24, 28, 0.94)';
          if (orbEl.style.backgroundColor && orbEl.style.backgroundColor !== liteBg && savedInlineGlassStyle.backgroundColor) {
            orbEl.style.backgroundColor = liteBg;
          }
        }
        liteModeGlassSuppressed = true;
        if (orbEl.getAttribute?.(LITE_MODE_ATTR) !== 'true') {
          orbEl.setAttribute?.(LITE_MODE_ATTR, 'true');
        }
        return false;
      }

      liteModeGlassSuppressed = false;
      if (orbEl.getAttribute?.(LITE_MODE_ATTR) !== null) {
        orbEl.removeAttribute?.(LITE_MODE_ATTR);
      }
      if (savedInlineGlassStyle) {
        if (orbEl.style.backdropFilter !== savedInlineGlassStyle.backdropFilter) {
          orbEl.style.backdropFilter = savedInlineGlassStyle.backdropFilter;
        }
        if (orbEl.style.webkitBackdropFilter !== savedInlineGlassStyle.webkitBackdropFilter) {
          orbEl.style.webkitBackdropFilter = savedInlineGlassStyle.webkitBackdropFilter;
        }
        if (orbEl.style.backgroundColor !== savedInlineGlassStyle.backgroundColor) {
          orbEl.style.backgroundColor = savedInlineGlassStyle.backgroundColor;
        }
        savedInlineGlassStyle = null;
      }
      return false;
    }

    function syncThinkingCalmState() {
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingThinkingSyncWhileHidden = true;
        pendingThinkingTarget = null;
        return thinkingCalmActive;
      }
      const active = doc?.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === 'true';
      return applyThinkingCalmSurface(active);
    }

    function syncThinkingSurfaceFromDoc() {
      return syncThinkingCalmState();
    }

    function resolveTimerLeaf() {
      if (timerLeafEl && timerLeafEl.isConnected !== false) return timerLeafEl;
      if (typeof deps.getTimerLeafEl === 'function') {
        const provided = deps.getTimerLeafEl(orbEl);
        if (provided) {
          timerLeafEl = provided;
          return timerLeafEl;
        }
      }
      if (orbEl && typeof orbEl.querySelector === 'function') {
        timerLeafEl = orbEl.querySelector('[data-orb-timer-leaf="true"], .ctx-orb-timer, .ctx-orb-val') || null;
      }
      return timerLeafEl;
    }

    function setTimerLeafElement(el) {
      timerLeafEl = el || null;
      lastTimerText = timerLeafEl ? String(timerLeafEl.textContent || '') : '';
    }

    function updateThinkingTimerText(nextText) {
      if (disposed || isDocHiddenOrMinimized()) return false;
      const leaf = resolveTimerLeaf();
      if (!leaf) return false;
      const textStr = String(nextText ?? '');
      if (textStr === lastTimerText) {
        metrics.timerSkippedTicks += 1;
        return false;
      }
      lastTimerText = textStr;
      if (leaf.textContent !== textStr) {
        leaf.textContent = textStr;
        metrics.timerTextWrites += 1;
      }
      return true;
    }

    function attach(element) {
      if (disposed || !element) return;
      detach();
      orbEl = element;
      timerLeafEl = null;
      lastTimerText = '';
      orbEl.addEventListener('pointerdown', onPointerDown);
      orbEl.addEventListener('lostpointercapture', onLostPointerCapture);
      orbEl.addEventListener('click', onOrbClick);
      doc?.addEventListener?.('visibilitychange', onVisibilityChange);
      win?.addEventListener?.('focus', onWindowFocus);
      if (listenResize) win?.addEventListener?.('resize', onWindowResize);
      ensureThinkingObserverActive();
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingThinkingSyncWhileHidden = true;
        pendingResizeWhileHidden = true;
        return;
      }
      syncThinkingCalmState();
      syncVisibilityAndPosition({ forceRecompute: true });
    }

    function detach() {
      if (drag) cancelActiveDrag('detach');
      unbindDragWindowListeners();
      cancelPendingDragRaf();
      cancelPendingResizeRaf();
      pendingWakeSync = false;
      pendingResizeWhileHidden = false;
      pendingThinkingSyncWhileHidden = false;
      pendingThinkingTarget = null;
      clearSnapAnimation();
      applyThinkingCalmSurface(false, { force: true, ignoreLiteMode: true });
      suspendThinkingObserver();
      thinkingAttrObserver = null;
      timerLeafEl = null;
      lastTimerText = '';
      if (orbEl) {
        orbEl.removeEventListener('pointerdown', onPointerDown);
        orbEl.removeEventListener('lostpointercapture', onLostPointerCapture);
        orbEl.removeEventListener('click', onOrbClick);
      }
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      win?.removeEventListener?.('focus', onWindowFocus);
      if (listenResize) win?.removeEventListener?.('resize', onWindowResize);
      orbEl = null;
    }

    function setAnchorFromExternal(anchor, opts = {}) {
      if (drag && drag.moved) return false;
      const { width: vw, height: vh } = getViewport();
      userAnchor = buildUserAnchor(anchor, vw, vh);
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingResizeWhileHidden = true;
        return true;
      }
      clearSnapAnimation();
      syncVisibilityAndPosition({ forceRecompute: Boolean(opts.forceRecompute) });
      return true;
    }

    function setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
      if (isDocHiddenOrMinimized()) {
        pendingWakeSync = true;
        pendingResizeWhileHidden = true;
        return;
      }
      syncVisibilityAndPosition({ forceRecompute: true });
    }

    function destroy() {
      disposed = true;
      detach();
    }

    return {
      attach,
      detach,
      syncVisibilityAndPosition,
      cancelActiveDrag,
      setAnchorFromExternal,
      setEnabled,
      setThinkingActive: applyThinkingCalmSurface,
      syncThinkingCalmState,
      syncThinkingSurfaceFromDoc,
      setTimerLeafElement,
      updateThinkingTimerText,
      getState: () => ({
        enabled,
        hiddenByModal,
        hiddenReason,
        isDragging: Boolean(drag?.moved),
        thinkingCalmActive,
        liteModeActive: isLiteModeNow(),
        liteModeGlassSuppressed,
        pendingWakeSync,
        thinkingObserverActive: thinkingObserverObserving,
        userAnchor: serializeUserAnchor(userAnchor),
        snapEdge: userAnchor.snapEdge,
        yRatio: userAnchor.yRatio,
        displayPos: { ...displayPos },
        lastDragTrace: lastDragTrace ? { ...lastDragTrace } : null,
        metrics: { ...metrics },
        reducedMotion: isReducedMotion()
      }),
      destroy,
      dispose: destroy
    };
  }

  const exported = {
    FULLPAGE_ID_ENTRIES,
    ORB_SIZE_PX,
    DEFAULT_EDGE_MARGIN_PX,
    DEFAULT_TOP_MARGIN_PX,
    TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION,
    DEFAULT_EDGE_SNAP_THRESHOLD_PX,
    SPRING_EASING,
    SNAP_DURATION_MS,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    MODAL_PROBE_CACHE_TTL_MS,
    THINKING_ACTIVE_ATTR,
    ORB_THINKING_CALM_ATTR,
    LITE_MODE_ATTR,
    isWindowMinimizedOrHidden,
    isLiteModeActive,
    isReducedMotionPreferred,
    buildRadialMotionProfile,
    computeSafeOrbBounds,
    avoidTopRightWindowControls,
    clampOrbCoord,
    computeEdgeSnapCoord,
    invalidateModalProbeCache,
    detectBlockingHostModal,
    createOrbPositioningController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGOrbPositioning = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
