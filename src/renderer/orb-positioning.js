'use strict';
/**
 * 悬浮圆球定位、模态层退场与 60fps 合成层防跳变拖动控制器
 *
 * 悬浮球定位与拖动约束：
 * 1. 按下拖动时读取圆球当前实际显示坐标（displayPos / DOM rect），避免直接用未避让的 userAnchor 引起首帧跳变。
 * 2. 拖拽中通过 requestAnimationFrame 合并高频指针事件，冻结 left/top 仅以 GPU 合成层 transform: translate3d(...) 跟手移动。
 * 3. 松手支持靠边磁吸/惯性吸附（弹性曲线），极小视口自动收缩安全边距严格四边夹紧不越界，prefers-reduced-motion: reduce 直切降级。
 * 4. 附件预览遮罩、宿主 Settings 及插件设置页/独立账号页等模态层出现时，圆球与已展开径向菜单同步退出前景与命中，
 *    并取消任何进行中的拖动；模态关闭后按原显示位或新边界稳定恢复，不覆写用户保存锚点。
 * 5. 自动避让、临时隐退、Esc/pointercancel/blur 取消拖动均不覆写 userAnchor；仅合法松手落点持久化一次。
 * 6. 统一 Pointer Events，消除 pointerdown+mousedown 重复绑定，保持单击开菜单与拖后点击抑制。
 */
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

  /**
   * 计算视口四边安全夹紧边界：
   * - 常规窗口保持左/右/底 12px、顶 48px 安全边距；
   * - 极小窗口自动按可用余量对称收缩安全边距，确保 0 <= x <= max(0, vw - orbSize) 且 0 <= y <= max(0, vh - orbSize)，绝不越界。
   */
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

  /**
   * 避让桌面客户端右上角窗口控制区禁区（最小化/最大化/关闭按钮 ×：right < 140px && top < 56px）。
   * 极小窗口（无法同时容纳安全禁区）保持四边合法夹紧不越界。
   */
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
    // 仅在常规视口下执行右上角避让，避免极小窗口（如 48x48）破坏四边安全夹紧
    if (bounds.safeW < exclW + bounds.orbSize + bounds.minX || bounds.safeH < exclH + bounds.orbSize) {
      return { x, y, avoidedTopRight: false };
    }
    const distFromRight = bounds.safeW - (x + bounds.orbSize);
    const inTopRightZone = (distFromRight < exclW) && (y < exclH);
    if (!inTopRightZone) return { x, y, avoidedTopRight: false };

    // 优先向下平滑移出 56px 顶部窗口控制禁区；若垂直受限则左移出 140px 右侧禁区
    const safeY = Math.min(bounds.maxY, Math.max(bounds.minY, exclH));
    if (safeY >= exclH) {
      y = Math.round(safeY);
    } else {
      const safeX = Math.max(bounds.minX, Math.min(bounds.maxX, Math.floor(bounds.safeW - exclW - bounds.orbSize)));
      x = Math.round(safeX);
    }
    return { x, y, avoidedTopRight: true };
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

  /**
   * 计算松手后的靠边惯性吸附坐标：
   * - mode='always'：始终按惯性投影吸附到更近的左/右安全边距；
   * - mode='magnet'（默认）：当落点或轻拂惯性投影进入左右边缘磁吸区，或水平轻拂速度超过阈值时吸附贴边；中间平稳放置保留自由坐标；
   * - mode='none'：仅做四边安全夹紧不吸边。
   */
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

  /**
   * 检测当前页面是否存在占用焦点的宿主模态层或全页覆盖层（Settings、附件预览/图片灯箱、详细上下文页、个人主页、通用 aria-modal 对话框）
   */
  function detectBlockingHostModal(doc, opts = {}) {
    if (opts.hostSettingsModalOpen) return { blocked: true, reason: 'host-settings' };
    if (opts.marketplaceActive) return { blocked: true, reason: 'marketplace' };
    if (opts.insightsPageActive) return { blocked: true, reason: 'context-insights' };
    if (opts.profileHomeActive) return { blocked: true, reason: 'profile-home' };
    if (opts.communityLoungeActive) return { blocked: true, reason: 'community-lounge' };
    if (opts.fullPageActive) return { blocked: true, reason: 'fullpage-overlay' };
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { blocked: false, reason: null };
    }
    const fullPageSelectors = [
      '#ag-context-insights-page',
      '#ag-profile-home-page',
      '#ag-community-lounge-page',
      '[data-ag-community-page="true"]',
      '#ag-cm-host-settings-page',
      '#ag-cm-host-accounts-page',
      '[data-om-fullpage-active="true"]',
      '[data-om-context-insights="true"]',
      '[data-om-profile-home="true"]'
    ];
    let fullPageNodes = [];
    try {
      fullPageNodes = Array.from(doc.querySelectorAll(fullPageSelectors.join(',')) || []);
    } catch {
      fullPageNodes = [];
    }
    for (const node of fullPageNodes) {
      if (!node || node.hidden) continue;
      if (node.style?.display === 'none' || node.style?.visibility === 'hidden') continue;
      if (typeof node.getBoundingClientRect === 'function') {
        const r = node.getBoundingClientRect();
        if (r && (r.width <= 0 || r.height <= 0)) continue;
      }
      const id = String(node.id || '');
      const reason = (id === 'ag-context-insights-page' || node.getAttribute?.('data-om-context-insights') === 'true')
        ? 'context-insights'
        : ((id === 'ag-profile-home-page' || node.getAttribute?.('data-om-profile-home') === 'true')
          ? 'profile-home'
          : ((id === 'ag-community-lounge-page' || node.getAttribute?.('data-ag-community-page') === 'true')
            ? 'community-lounge'
            : 'fullpage-overlay'));
      return { blocked: true, reason };
    }
    const selectors = [
      '.settings-modal-container',
      '[data-testid="settings-sidebar"]',
      '[data-testid*="attachment-preview" i]',
      '[data-testid*="image-preview" i]',
      '[data-testid*="lightbox" i]',
      '[data-testid*="media-preview" i]',
      '[role="dialog"][aria-modal="true"]',
      '[aria-modal="true"]'
    ];
    let nodes = [];
    try {
      nodes = Array.from(doc.querySelectorAll(selectors.join(',')) || []);
    } catch {
      nodes = [];
    }
    for (const node of nodes) {
      if (!node || node.hidden) continue;
      if (node.closest?.('#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host')) continue;
      const cls = String(node.className || '');
      const role = String(node.getAttribute?.('role') || '').toLowerCase();
      if (role === 'status' || role === 'alert' || /\btoast\b|\bsnackbar\b|\bnotification\b/i.test(cls)) continue;
      if (node.style?.display === 'none' || node.style?.visibility === 'hidden') continue;
      if (typeof node.getBoundingClientRect === 'function') {
        const r = node.getBoundingClientRect();
        if (r && (r.width <= 0 || r.height <= 0)) continue;
      }
      const tid = String(node.getAttribute?.('data-testid') || '');
      const reason = /settings/i.test(`${cls} ${tid}`) ? 'host-settings'
        : (/preview|lightbox|media/i.test(`${cls} ${tid}`) ? 'attachment-preview' : 'host-modal');
      return { blocked: true, reason };
    }
    return { blocked: false, reason: null };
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

    const computeAvoided = (anchor, vw, vh) => {
      const clamped = clampOrbCoord(anchor, vw, vh, orbSize);
      if (typeof deps.computeAvoidance === 'function') {
        const out = deps.computeAvoidance(clamped, vw, vh);
        if (out && Number.isFinite(Number(out.x)) && Number.isFinite(Number(out.y))) {
          return clampOrbCoord(out, vw, vh, orbSize);
        }
      }
      return clamped;
    };

    let userAnchor = clampOrbCoord(deps.initialAnchor || null, getViewport().width, getViewport().height, orbSize);
    let displayPos = { ...userAnchor };
    let enabled = deps.enabled !== false;
    let hiddenByModal = false;
    let hiddenReason = null;
    let preModalDisplayPos = null;
    let preModalViewportKey = '';
    let lastLayoutSig = '';
    let orbEl = null;
    let disposed = false;

    // 拖动与合成层动画状态
    let drag = null;
    let dragRafId = null;
    let pendingDragMove = null;
    let resizeRafId = null;
    let snapTimer = null;
    let snapEndCleanup = null;
    let suppressNextClick = false;
    let lastDragTrace = null;
    let metrics = {
      pointerMoveEvents: 0,
      dragFrameFlushes: 0,
      snapAnimations: 0,
      reducedMotionDirectSnaps: 0,
      resizeRelayouts: 0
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
      if (resizeRafId != null) {
        const cancelRaf = getCancelRaf();
        if (cancelRaf) {
          try { cancelRaf(resizeRafId); } catch { }
        }
        resizeRafId = null;
      }
    }

    function clearSnapAnimation(commitPos = null) {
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

    function cancelActiveDrag(reason = 'cancel') {
      if (!drag) return false;
      cancelPendingDragRaf();
      clearSnapAnimation();
      const prevDrag = drag;
      drag = null;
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
      // 取消拖动不覆写 userAnchor，回到拖前显示坐标
      writePositionToDom(prevDrag.startDisplayPos);
      lastDragTrace = {
        ...prevDrag.trace,
        cancelled: true,
        cancelReason: reason,
        restoredPos: { ...prevDrag.startDisplayPos },
        savedAnchor: { ...userAnchor }
      };
      return true;
    }

    function syncVisibilityAndPosition(opts = {}) {
      if (disposed) return { visible: false, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
      const { width: vw, height: vh } = getViewport();
      const modalState = detectBlockingHostModal(doc, {
        hostSettingsModalOpen: Boolean(opts.hostSettingsModalOpen ?? deps.isHostSettingsModalOpen?.()),
        marketplaceActive: Boolean(opts.marketplaceActive ?? deps.isMarketplaceActive?.()),
        insightsPageActive: Boolean(opts.insightsPageActive ?? deps.isInsightsPageActive?.()),
        profileHomeActive: Boolean(opts.profileHomeActive ?? deps.isProfileHomeActive?.()),
        fullPageActive: Boolean(opts.fullPageActive ?? deps.isFullPageActive?.())
      });

      const shouldBlock = modalState.blocked;
      const shouldShow = enabled && !shouldBlock;

      if (!shouldShow) {
        if (!hiddenByModal && shouldBlock) {
          // 记录打开模态层之前的显示坐标与视口，供关闭后原位恢复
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
        return { visible: false, reason: hiddenReason, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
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
        return { visible: true, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
      }

      const curVpKey = buildViewportKey(vw, vh);
      const blockerSig = typeof deps.getBlockerSignature === 'function' ? String(deps.getBlockerSignature() || '') : '';
      const nextLayoutSig = `${curVpKey}|${blockerSig}|${userAnchor.x},${userAnchor.y}`;

      if (wasHiddenByModal && preModalDisplayPos && preModalViewportKey === curVpKey && !opts.forceRecompute) {
        // 模态关闭且工作区布局未变：稳定恢复到打开前的同一显示坐标
        clearSnapAnimation();
        writePositionToDom(preModalDisplayPos);
        preModalDisplayPos = null;
        lastLayoutSig = nextLayoutSig;
        return { visible: true, restoredPreModal: true, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
      }
      preModalDisplayPos = null;

      // 视口与阻挡物都未变化时，阻止自动更新造成圆球跳位或回弹
      if (!opts.forceRecompute && lastLayoutSig && nextLayoutSig === lastLayoutSig) {
        return { visible: true, skippedUnchanged: true, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
      }

      clearSnapAnimation();
      const avoided = computeAvoided(userAnchor, vw, vh);
      writePositionToDom(avoided);
      lastLayoutSig = nextLayoutSig;
      return { visible: true, displayPos: { ...displayPos }, userAnchor: { ...userAnchor } };
    }

    function onPointerDown(ev) {
      if (disposed || !orbEl || hiddenByModal) return;
      if (ev?.button != null && ev.button !== 0) return;
      const modalState = detectBlockingHostModal(doc, {
        hostSettingsModalOpen: Boolean(deps.isHostSettingsModalOpen?.()),
        marketplaceActive: Boolean(deps.isMarketplaceActive?.()),
        insightsPageActive: Boolean(deps.isInsightsPageActive?.()),
        profileHomeActive: Boolean(deps.isProfileHomeActive?.()),
        fullPageActive: Boolean(deps.isFullPageActive?.())
      });
      if (modalState.blocked) {
        syncVisibilityAndPosition();
        return;
      }

      clearSnapAnimation(displayPos);
      const { width: vw, height: vh } = getViewport();
      // 关键修法：从圆球当前真实可见位置（而非原始 userAnchor）开始拖动，消除首帧跳变
      const startDisplayPos = readVisiblePositionFromDom(vw, vh);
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
          startAnchor: { ...userAnchor },
          firstMovePos: null,
          dropPos: null,
          snapped: false,
          snapEdge: null,
          reducedMotion: isReducedMotion()
        }
      };

      orbEl.classList?.add?.('is-pressing');
      if (drag.pointerId != null && typeof orbEl.setPointerCapture === 'function') {
        try { orbEl.setPointerCapture(drag.pointerId); } catch { }
      }
    }

    function onPointerMove(ev) {
      if (disposed || !drag) return;
      if (drag.pointerId != null && ev?.pointerId != null && ev.pointerId !== drag.pointerId) return;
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

    function commitSnapDrop(startBasePos, dropPos, snapResult) {
      const reduced = isReducedMotion();
      const finalPos = { x: snapResult.x, y: snapResult.y };
      userAnchor = { ...finalPos };
      displayPos = { ...finalPos };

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
      // 松手前立刻合入尚未执行的 rAF 坐标，确保终帧零丢失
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
        commitSnapDrop(snap.startDisplayPos, snap.currentPos, snappedRes);
        const blockerSig = typeof deps.getBlockerSignature === 'function' ? String(deps.getBlockerSignature() || '') : '';
        lastLayoutSig = `${buildViewportKey(vw, vh)}|${blockerSig}|${userAnchor.x},${userAnchor.y}`;
        lastDragTrace = {
          ...snap.trace,
          cancelled: false,
          dropPos: { ...userAnchor },
          savedAnchor: { ...userAnchor },
          snapped: snappedRes.snapped,
          snapEdge: snappedRes.edge,
          reducedMotion: isReducedMotion()
        };
        if (typeof deps.onPersistAnchor === 'function') {
          deps.onPersistAnchor({ ...userAnchor });
        }
      } else if (orbEl?.style) {
        orbEl.style.transition = '';
        orbEl.style.transform = '';
        orbEl.style.willChange = '';
      }
    }

    function onPointerCancel() {
      cancelActiveDrag('pointercancel');
    }

    function onWindowBlur() {
      cancelActiveDrag('blur');
    }

    function isDocHiddenOrMinimized() {
      try {
        if (doc && (doc.visibilityState === 'hidden' || doc.hidden === true)) return true;
        if (win && (Number(win.screenX) <= -10000 || Number(win.screenY) <= -10000)) return true;
      } catch { }
      return false;
    }

    function onVisibilityChange() {
      if (disposed) return;
      if (isDocHiddenOrMinimized()) {
        cancelActiveDrag('hidden');
        cancelPendingResizeRaf();
        clearSnapAnimation();
      }
    }

    function onWindowResize() {
      if (disposed || !orbEl || hiddenByModal) return;
      if (isDocHiddenOrMinimized()) return;
      const runResizeRelayout = () => {
        resizeRafId = null;
        if (disposed || !orbEl || hiddenByModal) return;
        metrics.resizeRelayouts += 1;
        syncVisibilityAndPosition({ forceRecompute: true });
      };
      const rafFn = getRaf();
      if (rafFn) {
        if (resizeRafId != null) return;
        resizeRafId = rafFn(runResizeRelayout);
      } else {
        runResizeRelayout();
      }
    }

    function onKeyDown(ev) {
      if (ev?.key === 'Escape' && drag) {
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

    function attach(element) {
      if (disposed || !element) return;
      detach();
      orbEl = element;
      orbEl.addEventListener('pointerdown', onPointerDown);
      orbEl.addEventListener('click', onOrbClick);
      win?.addEventListener?.('pointermove', onPointerMove);
      win?.addEventListener?.('pointerup', onPointerUp);
      win?.addEventListener?.('pointercancel', onPointerCancel);
      win?.addEventListener?.('blur', onWindowBlur);
      win?.addEventListener?.('keydown', onKeyDown, true);
      doc?.addEventListener?.('visibilitychange', onVisibilityChange);
      if (listenResize) win?.addEventListener?.('resize', onWindowResize);
      syncVisibilityAndPosition({ forceRecompute: true });
    }

    function detach() {
      if (drag) cancelActiveDrag('detach');
      cancelPendingDragRaf();
      cancelPendingResizeRaf();
      clearSnapAnimation();
      if (orbEl) {
        orbEl.removeEventListener('pointerdown', onPointerDown);
        orbEl.removeEventListener('click', onOrbClick);
      }
      win?.removeEventListener?.('pointermove', onPointerMove);
      win?.removeEventListener?.('pointerup', onPointerUp);
      win?.removeEventListener?.('pointercancel', onPointerCancel);
      win?.removeEventListener?.('blur', onWindowBlur);
      win?.removeEventListener?.('keydown', onKeyDown, true);
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      if (listenResize) win?.removeEventListener?.('resize', onWindowResize);
      orbEl = null;
    }

    function setAnchorFromExternal(anchor, opts = {}) {
      // 拖动中或刚完成拖动期间，阻止旧配置回包覆盖用户锚点
      if (drag && drag.moved) return false;
      clearSnapAnimation();
      const { width: vw, height: vh } = getViewport();
      userAnchor = clampOrbCoord(anchor, vw, vh, orbSize);
      syncVisibilityAndPosition({ forceRecompute: Boolean(opts.forceRecompute) });
      return true;
    }

    function setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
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
      getState: () => ({
        enabled,
        hiddenByModal,
        hiddenReason,
        isDragging: Boolean(drag?.moved),
        userAnchor: { ...userAnchor },
        displayPos: { ...displayPos },
        lastDragTrace: lastDragTrace ? { ...lastDragTrace } : null,
        metrics: { ...metrics },
        reducedMotion: isReducedMotion()
      }),
      destroy
    };
  }

  const exported = {
    ORB_SIZE_PX,
    DEFAULT_EDGE_MARGIN_PX,
    DEFAULT_TOP_MARGIN_PX,
    TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION,
    DEFAULT_EDGE_SNAP_THRESHOLD_PX,
    SPRING_EASING,
    SNAP_DURATION_MS,
    isReducedMotionPreferred,
    buildRadialMotionProfile,
    computeSafeOrbBounds,
    avoidTopRightWindowControls,
    clampOrbCoord,
    computeEdgeSnapCoord,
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
