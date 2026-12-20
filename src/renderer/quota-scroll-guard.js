(function (root) {
  'use strict';

  /**
   * 额度看板多层滚动锚点与用户意图保护控制器
   * - 覆盖内层 view-quota、panel-quota 以及外层实际宿主滚动容器
   * - 防止宿主快照刷新、后台用量迟到重绘与关闭重开抢回用户滚动位置
   * - 支持内容缩短时安全夹紧、滚底跨多轮保持底部锚定与用户滚轮/键盘/拖拽立即取消恢复定时器
   */
  const DEFAULT_RESTORE_STEPS_MS = Object.freeze([0, 120, 400, 1200, 2200]);
  const DEFAULT_USER_INTENT_GRACE_MS = 350;
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar']);

  function clampScrollTop(node, desiredTop) {
    const raw = Math.max(0, Number(desiredTop) || 0);
    const sh = Number(node?.scrollHeight);
    const ch = Number(node?.clientHeight);
    if (Number.isFinite(sh) && Number.isFinite(ch) && sh > 0 && ch > 0) {
      return Math.min(raw, Math.max(0, sh - ch));
    }
    return raw;
  }

  function isAtBottom(node, thresholdPx = 12) {
    if (!node) return false;
    const sh = Number(node.scrollHeight);
    const ch = Number(node.clientHeight);
    const st = Number(node.scrollTop);
    if (!Number.isFinite(sh) || !Number.isFinite(ch) || !Number.isFinite(st) || sh <= ch) return false;
    return (sh - ch - st) <= thresholdPx;
  }

  const PASSIVE_GESTURE_EVENTS = Object.freeze(['wheel', 'touchstart', 'touchmove', 'mousedown', 'pointerdown']);

  function createQuotaScrollGuard(options = {}) {
    const resolveContainers = typeof options.resolveContainers === 'function'
      ? options.resolveContainers
      : () => [];
    const isPanelVisible = typeof options.isPanelVisible === 'function'
      ? options.isPanelVisible
      : () => true;
    const docRef = options.document || (typeof document !== 'undefined' ? document : null);
    const isPageHidden = typeof options.isPageHidden === 'function'
      ? options.isPageHidden
      : () => {
        try {
          return Boolean(docRef && (docRef.hidden === true || docRef.visibilityState === 'hidden'));
        } catch {
          return false;
        }
      };
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const setTimer = typeof options.setTimeout === 'function' ? options.setTimeout : setTimeout;
    const clearTimer = typeof options.clearTimeout === 'function' ? options.clearTimeout : clearTimeout;
    const restoreStepsMs = Array.isArray(options.restoreStepsMs) && options.restoreStepsMs.length
      ? options.restoreStepsMs.slice()
      : DEFAULT_RESTORE_STEPS_MS;
    const userIntentGraceMs = Number.isFinite(Number(options.userIntentGraceMs))
      ? Math.max(50, Number(options.userIntentGraceMs))
      : DEFAULT_USER_INTENT_GRACE_MS;

    const anchorsById = new Map();
    const boundNodes = new WeakSet();
    const boundListeners = [];
    let restoreTimers = [];
    let userIntentAtMs = 0;
    let programmatic = false;
    let disposed = false;
    let roundLogs = [];
    let skippedHiddenCount = 0;
    let lastWriteCount = 0;
    let visibilityBound = false;

    function addTrackedPassiveListener(target, evt, fn) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(evt, fn, { passive: true });
      boundListeners.push({ target, evt, fn });
    }

    function ensureVisibilityListener() {
      if (visibilityBound || disposed || !docRef || typeof docRef.addEventListener !== 'function') return;
      visibilityBound = true;
      const onVisibilityChange = () => {
        if (disposed) return;
        if (isPageHidden()) {
          clearTimers();
        }
      };
      addTrackedPassiveListener(docRef, 'visibilitychange', onVisibilityChange);
    }

    function clearTimers() {
      for (const tid of restoreTimers) {
        try { clearTimer(tid); } catch { }
      }
      restoreTimers = [];
    }

    function cancelRestore() {
      if (!restoreTimers.length) return false;
      clearTimers();
      return true;
    }

    function recordAnchorForNode(id, node) {
      if (!id || !node || typeof node.scrollTop !== 'number') return false;
      const nextTop = Math.max(0, Number(node.scrollTop) || 0);
      const nextStickBottom = isAtBottom(node);
      const nextScrollHeight = Number(node.scrollHeight) || 0;
      const nextClientHeight = Number(node.clientHeight) || 0;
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
          if (disposed || isPageHidden()) return;
          userIntentAtMs = nowFn();
          cancelRestore();
          recordAnchorForNode(id, node);
        };
        for (const evt of PASSIVE_GESTURE_EVENTS) {
          addTrackedPassiveListener(node, evt, onUserGesture);
        }
        addTrackedPassiveListener(node, 'scroll', () => {
          if (programmatic || disposed || isPageHidden()) return;
          userIntentAtMs = nowFn();
          cancelRestore();
          recordAnchorForNode(id, node);
        });
        addTrackedPassiveListener(node, 'keydown', (ev) => {
          if (ev && SCROLL_KEYS.has(ev.key)) {
            onUserGesture();
          }
        });
      }
      return newlyBound;
    }

    function captureSnapshot() {
      if (disposed || isPageHidden()) {
        if (!disposed) skippedHiddenCount += 1;
        return [];
      }
      bindContainers();
      const captured = [];
      const list = resolveContainers() || [];
      for (const item of list) {
        if (!item || !item.node || !item.id) continue;
        if (typeof item.node.scrollTop !== 'number') continue;
        const prev = anchorsById.get(item.id) || null;
        const curTop = Math.max(0, Number(item.node.scrollTop) || 0);
        // 若容器刚在重绘中被重置为 0 但先前有非零锚点且非用户主动归顶，则保留先前锚点
        const preservePrev = curTop === 0 && prev && prev.scrollTop > 0 && (nowFn() - userIntentAtMs) >= userIntentGraceMs;
        const effectiveTop = preservePrev ? prev.scrollTop : curTop;
        const stickBottom = preservePrev ? Boolean(prev.stickBottom) : isAtBottom(item.node);
        const scrollHeight = Number(item.node.scrollHeight) || 0;
        const clientHeight = Number(item.node.clientHeight) || 0;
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

      const appliedList = [];
      let writeCount = 0;
      programmatic = true;
      try {
        for (const t of targets) {
          if (!t || !t.node || typeof t.node.scrollTop !== 'number') continue;
          const curTop = Number(t.node.scrollTop);
          const desired = t.stickBottom && Number(t.node.scrollHeight) > Number(t.node.clientHeight)
            ? Math.max(0, Number(t.node.scrollHeight) - Number(t.node.clientHeight))
            : t.scrollTop;
          const clamped = clampScrollTop(t.node, desired);
          const needsWrite = Math.abs(curTop - clamped) > 1;
          if (needsWrite) {
            t.node.scrollTop = clamped;
            writeCount += 1;
          }
          appliedList.push({
            id: t.id,
            scrollTop: needsWrite ? Number(t.node.scrollTop) : curTop,
            desired: clamped,
            stickBottom: Boolean(t.stickBottom),
            written: needsWrite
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
      if (disposed || !isPanelVisible()) return;
      if (isPageHidden()) {
        skippedHiddenCount += 1;
        return;
      }
      ensureVisibilityListener();
      const snap = Array.isArray(entries) ? entries : captureSnapshot();
      if (!snap.length) return;
      for (const delay of restoreStepsMs) {
        if (delay === 0) {
          applyRestoreOnce(snap, `${reason}:immediate`);
        } else {
          const tid = setTimer(() => {
            applyRestoreOnce(snap, `${reason}:t${delay}`);
          }, delay);
          restoreTimers.push(tid);
        }
      }
    }

    function restoreOnReopen() {
      if (disposed || isPageHidden()) {
        if (!disposed) skippedHiddenCount += 1;
        return;
      }
      bindContainers();
      armRestoreAfterRedraw(null, 'reopen');
    }

    function getState() {
      const anchors = {};
      for (const [k, v] of anchorsById.entries()) anchors[k] = { ...v };
      return {
        anchors,
        activeTimerCount: restoreTimers.length,
        userIntentAtMs,
        skippedHiddenCount,
        lastWriteCount,
        boundListenerCount: boundListeners.length,
        roundLogs: roundLogs.slice()
      };
    }

    function destroy() {
      disposed = true;
      clearTimers();
      for (const item of boundListeners) {
        try {
          if (item.target && typeof item.target.removeEventListener === 'function') {
            item.target.removeEventListener(item.evt, item.fn);
          }
        } catch { }
      }
      boundListeners.length = 0;
      visibilityBound = false;
    }

    return {
      bindContainers,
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
