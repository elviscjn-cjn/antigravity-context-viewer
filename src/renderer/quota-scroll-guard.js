(function (root) {
  'use strict';

  const DEFAULT_RESTORE_STEPS_MS = Object.freeze([0, 120, 400, 1200, 2200]);
  const DEFAULT_USER_INTENT_GRACE_MS = 350;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar']);
  const PASSIVE_LISTENER_OPTIONS = Object.freeze({ passive: true });
  const PASSIVE_GESTURE_EVENTS = Object.freeze(['wheel', 'touchstart', 'touchmove', 'mousedown', 'pointerdown']);
  const PASSIVE_POINTER_GESTURE_EVENTS = Object.freeze(['wheel', 'touchstart', 'touchmove', 'pointerdown']);
  const PASSIVE_MOUSE_GESTURE_EVENTS = Object.freeze(['wheel', 'touchstart', 'touchmove', 'mousedown']);

  function clampScrollValue(desiredTop, scrollHeight, clientHeight) {
    const raw = Math.max(0, Number(desiredTop) || 0);
    if (Number.isFinite(scrollHeight) && Number.isFinite(clientHeight) && scrollHeight > 0 && clientHeight > 0) {
      return Math.min(raw, Math.max(0, scrollHeight - clientHeight));
    }
    return raw;
  }

  function isAtBottomMetrics(scrollHeight, clientHeight, scrollTop, thresholdPx = 12) {
    if (!Number.isFinite(scrollHeight) || !Number.isFinite(clientHeight) || !Number.isFinite(scrollTop) || scrollHeight <= clientHeight) {
      return false;
    }
    return (scrollHeight - clientHeight - scrollTop) <= thresholdPx;
  }

  function clampScrollTop(node, desiredTop) {
    const raw = Math.max(0, Number(desiredTop) || 0);
    const sh = Number(node?.scrollHeight);
    const ch = Number(node?.clientHeight);
    return clampScrollValue(raw, sh, ch);
  }

  function isAtBottom(node, thresholdPx = 12) {
    if (!node) return false;
    const sh = Number(node.scrollHeight);
    const ch = Number(node.clientHeight);
    const st = Number(node.scrollTop);
    return isAtBottomMetrics(sh, ch, st, thresholdPx);
  }

  function createQuotaScrollGuard(options = {}) {
    const resolveContainers = typeof options.resolveContainers === 'function'
      ? options.resolveContainers
      : () => [];
    const isPanelVisible = typeof options.isPanelVisible === 'function'
      ? options.isPanelVisible
      : () => true;
    const docRef = options.document || (typeof document !== 'undefined' ? document : null);
    const winRef = options.window || docRef?.defaultView || (typeof window !== 'undefined' ? window : null);
    const passiveGestureEvents = winRef
      ? (typeof winRef.PointerEvent === 'function' ? PASSIVE_POINTER_GESTURE_EVENTS : PASSIVE_MOUSE_GESTURE_EVENTS)
      : PASSIVE_GESTURE_EVENTS;
    const isPageHidden = typeof options.isPageHidden === 'function'
      ? options.isPageHidden
      : () => {
        try {
          if (docRef && (docRef.hidden === true || docRef.visibilityState === 'hidden')) return true;
          if (winRef && (Number(winRef.screenX) <= MINIMIZED_SCREEN_COORD_THRESHOLD || Number(winRef.screenY) <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
            return true;
          }
          return false;
        } catch {
          return false;
        }
      };
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const setTimer = typeof options.setTimeout === 'function' ? options.setTimeout : setTimeout;
    const clearTimer = typeof options.clearTimeout === 'function' ? options.clearTimeout : clearTimeout;
    const rafFn = typeof options.requestAnimationFrame === 'function'
      ? options.requestAnimationFrame
      : (typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (root && typeof root.requestAnimationFrame === 'function'
          ? root.requestAnimationFrame.bind(root)
          : null));
    const cancelRafFn = typeof options.cancelAnimationFrame === 'function'
      ? options.cancelAnimationFrame
      : (typeof cancelAnimationFrame === 'function'
        ? cancelAnimationFrame
        : (root && typeof root.cancelAnimationFrame === 'function'
          ? root.cancelAnimationFrame.bind(root)
          : null));
    const restoreStepsMs = Array.isArray(options.restoreStepsMs) && options.restoreStepsMs.length
      ? options.restoreStepsMs.slice()
      : DEFAULT_RESTORE_STEPS_MS;
    const userIntentGraceMs = Number.isFinite(Number(options.userIntentGraceMs))
      ? Math.max(50, Number(options.userIntentGraceMs))
      : DEFAULT_USER_INTENT_GRACE_MS;

    const anchorsById = new Map();
    let boundNodes = new WeakSet();
    const boundListeners = [];
    let restoreTimers = [];
    let userIntentAtMs = 0;
    let programmatic = false;
    let disposed = false;
    let roundLogs = [];
    let skippedHiddenCount = 0;
    let skippedHiddenReflowCount = 0;
    let lastWriteCount = 0;
    let visibilityBound = false;
    let pendingHiddenRestore = false;
    let pendingHiddenRestoreEntries = null;
    let pendingHiddenRestoreReason = 'visibility_resume';
    let visibilityFrameId = null;
    let visibilityFrameKind = null;

    function addTrackedPassiveListener(target, evt, fn) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(evt, fn, PASSIVE_LISTENER_OPTIONS);
      boundListeners.push({ target, evt, fn, options: PASSIVE_LISTENER_OPTIONS });
    }

    function cancelVisibilityFrame() {
      if (visibilityFrameId === null) return false;
      const id = visibilityFrameId;
      const kind = visibilityFrameKind;
      visibilityFrameId = null;
      visibilityFrameKind = null;
      try {
        if (kind === 'raf' && typeof cancelRafFn === 'function') {
          cancelRafFn(id);
        } else if (kind === 'timer') {
          clearTimer(id);
        }
      } catch { }
      return true;
    }

    function clearTimers() {
      for (const tid of restoreTimers) {
        try { clearTimer(tid); } catch { }
      }
      restoreTimers = [];
    }

    function cancelRestore() {
      const hadPending = restoreTimers.length > 0 || visibilityFrameId !== null || pendingHiddenRestore;
      clearTimers();
      cancelVisibilityFrame();
      pendingHiddenRestore = false;
      pendingHiddenRestoreEntries = null;
      return hadPending;
    }

    function scheduleVisibleResumeFlush() {
      if (disposed || visibilityFrameId !== null) return false;
      const flush = () => {
        visibilityFrameId = null;
        visibilityFrameKind = null;
        if (disposed) return;
        if (isPageHidden()) {
          pendingHiddenRestore = true;
          return;
        }
        const entries = pendingHiddenRestoreEntries;
        const reason = pendingHiddenRestoreReason || 'visibility_resume';
        pendingHiddenRestore = false;
        pendingHiddenRestoreEntries = null;
        if (isPanelVisible()) {
          applyRestoreOnce(entries, reason);
        }
      };
      if (typeof rafFn === 'function') {
        visibilityFrameKind = 'raf';
        visibilityFrameId = rafFn(flush);
      } else {
        visibilityFrameKind = 'timer';
        visibilityFrameId = setTimer(flush, 0);
      }
      return true;
    }

    function ensureVisibilityListener() {
      if (visibilityBound || disposed) return;
      const canBindDoc = Boolean(docRef && typeof docRef.addEventListener === 'function');
      const canBindWin = Boolean(winRef && typeof winRef.addEventListener === 'function');
      if (!canBindDoc && !canBindWin) return;
      visibilityBound = true;
      const onVisibilityChange = () => {
        if (disposed) return;
        if (isPageHidden()) {
          if (restoreTimers.length > 0) {
            pendingHiddenRestore = true;
          }
          clearTimers();
          cancelVisibilityFrame();
          return;
        }
        if (pendingHiddenRestore) {
          scheduleVisibleResumeFlush();
        }
      };
      if (canBindDoc) {
        addTrackedPassiveListener(docRef, 'visibilitychange', onVisibilityChange);
      }
      if (canBindWin) {
        addTrackedPassiveListener(winRef, 'focus', onVisibilityChange);
        addTrackedPassiveListener(winRef, 'resize', onVisibilityChange);
        addTrackedPassiveListener(winRef, 'blur', onVisibilityChange);
      }
    }

    function recordAnchorForNode(id, node) {
      if (disposed) return false;
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        return false;
      }
      if (!id || !node) return false;
      const rawTop = node.scrollTop;
      if (typeof rawTop !== 'number') return false;
      const nextTop = Math.max(0, Number(rawTop) || 0);
      const nextScrollHeight = Number(node.scrollHeight) || 0;
      const nextClientHeight = Number(node.clientHeight) || 0;
      const nextStickBottom = isAtBottomMetrics(nextScrollHeight, nextClientHeight, nextTop);
      const prev = anchorsById.get(id);
      if (
        prev
        && prev.scrollTop === nextTop
        && prev.stickBottom === nextStickBottom
        && prev.scrollHeight === nextScrollHeight
        && prev.clientHeight === nextClientHeight
      ) {
        return false;
      }
      anchorsById.set(id, {
        scrollTop: nextTop,
        stickBottom: nextStickBottom,
        scrollHeight: nextScrollHeight,
        clientHeight: nextClientHeight,
        recordedAtMs: nowFn()
      });
      return true;
    }

    function bindContainers() {
      if (disposed) return 0;
      ensureVisibilityListener();
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        return 0;
      }
      let newlyBound = 0;
      const list = resolveContainers() || [];
      for (const item of list) {
        if (!item || !item.node || !item.id || boundNodes.has(item.node)) continue;
        const { id, node } = item;
        if (typeof node.addEventListener !== 'function') continue;
        boundNodes.add(node);
        newlyBound += 1;

        const onUserGesture = () => {
          if (disposed) return;
          if (isPageHidden()) {
            skippedHiddenCount += 1;
            skippedHiddenReflowCount += 1;
            return;
          }
          userIntentAtMs = nowFn();
          cancelRestore();
          recordAnchorForNode(id, node);
        };
        for (const evt of passiveGestureEvents) {
          addTrackedPassiveListener(node, evt, onUserGesture);
        }
        addTrackedPassiveListener(node, 'scroll', () => {
          if (programmatic || disposed) return;
          if (isPageHidden()) {
            skippedHiddenCount += 1;
            skippedHiddenReflowCount += 1;
            return;
          }
          userIntentAtMs = nowFn();
          cancelRestore();
          recordAnchorForNode(id, node);
        });
        addTrackedPassiveListener(node, 'keydown', (ev) => {
          if (disposed) return;
          if (ev && SCROLL_KEYS.has(ev.key)) {
            onUserGesture();
          }
        });
      }
      return newlyBound;
    }

    function captureSnapshot() {
      if (disposed) return [];
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        return [];
      }
      bindContainers();
      const captured = [];
      const list = resolveContainers() || [];
      for (const item of list) {
        if (!item || !item.node || !item.id) continue;
        const rawTop = item.node.scrollTop;
        if (typeof rawTop !== 'number') continue;
        const prev = anchorsById.get(item.id) || null;
        const curTop = Math.max(0, Number(rawTop) || 0);
        const scrollHeight = Number(item.node.scrollHeight) || 0;
        const clientHeight = Number(item.node.clientHeight) || 0;
        const preservePrev = curTop === 0 && prev && prev.scrollTop > 0 && (nowFn() - userIntentAtMs) >= userIntentGraceMs;
        const effectiveTop = preservePrev ? prev.scrollTop : curTop;
        const stickBottom = preservePrev ? Boolean(prev.stickBottom) : isAtBottomMetrics(scrollHeight, clientHeight, curTop);
        if (
          !prev
          || prev.scrollTop !== effectiveTop
          || prev.stickBottom !== stickBottom
          || prev.scrollHeight !== scrollHeight
          || prev.clientHeight !== clientHeight
        ) {
          anchorsById.set(item.id, {
            scrollTop: effectiveTop,
            stickBottom,
            scrollHeight,
            clientHeight,
            recordedAtMs: nowFn()
          });
        }
        captured.push({ id: item.id, node: item.node, scrollTop: effectiveTop, stickBottom });
      }
      return captured;
    }

    function applyRestoreOnce(entries, reason = 'redraw') {
      if (disposed) return { applied: false, changed: false, writeCount: 0, skippedReason: 'hidden_or_disposed' };
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        return { applied: false, changed: false, writeCount: 0, skippedReason: 'page_hidden' };
      }
      if (!isPanelVisible()) return { applied: false, changed: false, writeCount: 0, skippedReason: 'hidden_or_disposed' };
      const elapsedSinceIntent = nowFn() - userIntentAtMs;
      if (userIntentAtMs > 0 && elapsedSinceIntent < userIntentGraceMs) {
        return { applied: false, changed: false, writeCount: 0, skippedReason: 'user_intent_active' };
      }

      const targets = Array.isArray(entries) && entries.length
        ? entries
        : (resolveContainers() || [])
            .filter(item => item && item.node && item.id && anchorsById.has(item.id))
            .map(item => ({ id: item.id, node: item.node, ...anchorsById.get(item.id) }));

      const plan = [];
      for (const t of targets) {
        if (!t || !t.node) continue;
        const rawTop = t.node.scrollTop;
        if (typeof rawTop !== 'number') continue;
        const curTop = rawTop;
        const sh = Number(t.node.scrollHeight);
        const ch = Number(t.node.clientHeight);
        const desired = t.stickBottom && Number.isFinite(sh) && Number.isFinite(ch) && sh > ch
          ? Math.max(0, sh - ch)
          : t.scrollTop;
        const clamped = clampScrollValue(desired, sh, ch);
        const needsWrite = Math.abs(curTop - clamped) > 1;
        plan.push({
          id: t.id,
          node: t.node,
          curTop,
          clamped,
          stickBottom: Boolean(t.stickBottom),
          needsWrite
        });
      }

      const appliedList = [];
      let writeCount = 0;
      programmatic = true;
      try {
        for (const p of plan) {
          if (p.needsWrite) {
            p.node.scrollTop = p.clamped;
            writeCount += 1;
          }
          appliedList.push({
            id: p.id,
            scrollTop: p.needsWrite ? p.clamped : p.curTop,
            desired: p.clamped,
            stickBottom: p.stickBottom,
            written: p.needsWrite
          });
        }
      } finally {
        programmatic = false;
      }

      lastWriteCount = writeCount;
      if (writeCount > 0) {
        roundLogs.push({ atMs: nowFn(), reason, writeCount, targets: appliedList });
        if (roundLogs.length > 40) roundLogs.shift();
      }
      return { applied: true, changed: writeCount > 0, writeCount, targets: appliedList };
    }

    function armRestoreAfterRedraw(entries = null, reason = 'redraw') {
      clearTimers();
      cancelVisibilityFrame();
      if (disposed || !isPanelVisible()) return;
      ensureVisibilityListener();
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        pendingHiddenRestore = true;
        pendingHiddenRestoreEntries = Array.isArray(entries) ? entries.slice() : null;
        pendingHiddenRestoreReason = reason;
        return;
      }
      pendingHiddenRestore = false;
      pendingHiddenRestoreEntries = null;
      const snap = Array.isArray(entries) ? entries : captureSnapshot();
      if (!snap.length) return;
      for (const delay of restoreStepsMs) {
        if (delay === 0) {
          applyRestoreOnce(snap, `${reason}:immediate`);
        } else {
          let tid = null;
          tid = setTimer(() => {
            const idx = restoreTimers.indexOf(tid);
            if (idx >= 0) restoreTimers.splice(idx, 1);
            if (disposed) return;
            if (isPageHidden()) {
              skippedHiddenCount += 1;
              skippedHiddenReflowCount += 1;
              pendingHiddenRestore = true;
              pendingHiddenRestoreEntries = snap;
              pendingHiddenRestoreReason = reason;
              return;
            }
            applyRestoreOnce(snap, `${reason}:t${delay}`);
          }, delay);
          restoreTimers.push(tid);
        }
      }
    }

    function restoreOnReopen() {
      if (disposed) return;
      ensureVisibilityListener();
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        skippedHiddenReflowCount += 1;
        pendingHiddenRestore = true;
        pendingHiddenRestoreEntries = null;
        pendingHiddenRestoreReason = 'reopen';
        return;
      }
      bindContainers();
      armRestoreAfterRedraw(null, 'reopen');
    }

    function unbindAll() {
      for (const item of boundListeners) {
        try {
          if (item.target && typeof item.target.removeEventListener === 'function') {
            item.target.removeEventListener(item.evt, item.fn);
          }
        } catch { }
      }
      boundListeners.length = 0;
      boundNodes = new WeakSet();
      visibilityBound = false;
    }

    function getState() {
      const anchors = {};
      for (const [k, v] of anchorsById.entries()) anchors[k] = { ...v };
      return {
        anchors,
        activeTimerCount: restoreTimers.length,
        userIntentAtMs,
        skippedHiddenCount,
        skippedHiddenReflowCount,
        pendingHiddenRestore,
        hasPendingVisibilityFrame: visibilityFrameId !== null,
        lastWriteCount,
        boundListenerCount: boundListeners.length,
        disposed,
        roundLogs: roundLogs.slice()
      };
    }

    function destroy() {
      if (disposed) return;
      disposed = true;
      clearTimers();
      cancelVisibilityFrame();
      pendingHiddenRestore = false;
      pendingHiddenRestoreEntries = null;
      unbindAll();
      anchorsById.clear();
      roundLogs = [];
    }

    return {
      bindContainers,
      unbindAll,
      captureSnapshot,
      applyRestoreOnce,
      armRestoreAfterRedraw,
      restoreOnReopen,
      cancelRestore,
      getState,
      destroy
    };
  }

  const exportsObj = {
    DEFAULT_RESTORE_STEPS_MS,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    clampScrollTop,
    isAtBottom,
    createQuotaScrollGuard
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  if (root && typeof root === 'object') {
    root.__AGQuotaScrollGuard = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
