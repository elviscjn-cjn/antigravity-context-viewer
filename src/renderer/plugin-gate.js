/**
 * Antigravity 官方 Plugins 一键关闭 / 一键启用运行期门禁 (src/renderer/plugin-gate.js)
 *
 * 职责：
 * 1. 为所有常驻 UI/监听/轮询模块提供统一的注册、幂等全部卸载（suspendAll）与恢复挂载（resumeAll）入口；
 * 2. 通过轻量只读哨兵轮询后端 /plugin-state 或 contextMeterAPI.getPluginState()，监听 ~/.gemini/config/config.json 中 plugins["context-meter"].enabled；
 * 3. 当 enabled 变为 false 时，几秒内无需重启客户端自动卸载全部已注册 UI 挂载并暂停后台轮询，仅保留单一定时哨兵等待恢复；
 * 4. 当 enabled 变回 true（或字段缺省）时，自动按注册顺序恢复全部挂载；
 * 5. 当 document.visibilityState === 'hidden' 时挂起冗余 DOM 扫描、观察器与属性同步，仅置位 pendingHiddenSync，
 *    恢复可见时通过单帧 requestAnimationFrame 合并补刷一次，并用紧凑签名脏检查跳过无变属性改写；
 * 6. destroy() 用于热重载/完全卸载时停掉哨兵、观察器、挂起帧与监听并清理所有模块。
 */
(function initPluginToggleGateModule(globalScope) {
  'use strict';

  function createPluginToggleGate(options) {
    var opts = (options && typeof options === 'object') ? options : {};
    var registry = new Map(); // id -> { id, order, seq, mount, dispose, mounted }
    var nextSeq = 1;
    var enabled = opts.initialEnabled !== false;
    var suspended = !enabled;
    var destroyed = false;
    var pollTimer = null;
    var pollInFlight = false;
    var pollingActive = false;
    var pollingSuspendedForHidden = false;
    var pollIntervalMs = Number.isFinite(Number(opts.pollIntervalMs)) ? Math.max(400, Number(opts.pollIntervalMs)) : 5000;
    var activeFetchState = typeof opts.fetchState === 'function' ? opts.fetchState : null;

    var docRef = opts.document || (typeof document !== 'undefined' ? document : null);
    var setIntervalFn = typeof opts.setInterval === 'function' ? opts.setInterval : setInterval;
    var clearIntervalFn = typeof opts.clearInterval === 'function' ? opts.clearInterval : clearInterval;
    var setTimeoutFn = typeof opts.setTimeout === 'function' ? opts.setTimeout : setTimeout;
    var clearTimeoutFn = typeof opts.clearTimeout === 'function' ? opts.clearTimeout : clearTimeout;
    var rafFn = typeof opts.requestAnimationFrame === 'function'
      ? opts.requestAnimationFrame
      : (typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (globalScope && typeof globalScope.requestAnimationFrame === 'function'
          ? globalScope.requestAnimationFrame.bind(globalScope)
          : null));
    var cancelRafFn = typeof opts.cancelAnimationFrame === 'function'
      ? opts.cancelAnimationFrame
      : (typeof cancelAnimationFrame === 'function'
        ? cancelAnimationFrame
        : (globalScope && typeof globalScope.cancelAnimationFrame === 'function'
          ? globalScope.cancelAnimationFrame.bind(globalScope)
          : null));
    var MutationObserverCtor = typeof opts.MutationObserver === 'function'
      ? opts.MutationObserver
      : (typeof MutationObserver === 'function'
        ? MutationObserver
        : (globalScope && typeof globalScope.MutationObserver === 'function'
          ? globalScope.MutationObserver
          : null));

    var isPageHiddenFn = typeof opts.isPageHidden === 'function'
      ? opts.isPageHidden
      : function () {
        try {
          var d = docRef || (typeof document !== 'undefined' ? document : null);
          return Boolean(d && (d.hidden === true || d.visibilityState === 'hidden'));
        } catch {
          return false;
        }
      };

    var syncDomAttributes = opts.syncDomAttributes !== false;
    var hasExplicitSyncTarget = typeof opts.resolveSyncTarget === 'function' || Boolean(opts.syncTarget);
    var resolveSyncTargetFn = typeof opts.resolveSyncTarget === 'function'
      ? opts.resolveSyncTarget
      : function () {
        if (opts.syncTarget) return opts.syncTarget;
        var d = docRef || (typeof document !== 'undefined' ? document : null);
        return d && d.documentElement ? d.documentElement : null;
      };
    var onSyncDomFn = typeof opts.onSyncDom === 'function' ? opts.onSyncDom : null;

    var visibilityListener = null;
    var visibilityTarget = null;
    var domObserver = null;
    var observedRoot = null;
    var observedConfig = null;
    var observerSuspendedForHidden = false;

    var pendingHiddenSync = false;
    var pendingHiddenPoll = false;
    var resumeFrameId = null;
    var resumeFrameKind = null;

    var lastSyncSignature = '';
    var lastSyncedTarget = null;
    var domSyncCount = 0;
    var domSyncSkippedCount = 0;
    var skippedHiddenSyncs = 0;
    var resumeFlushCount = 0;

    var lastPollAt = null;
    var lastTransitionAt = null;
    var lastReason = 'init';
    var transitionCount = 0;
    var skippedHiddenPolls = 0;

    function getActiveDocument() {
      return docRef || (typeof document !== 'undefined' ? document : null);
    }

    function addPassiveEvent(target, type, fn) {
      if (!target || typeof target.addEventListener !== 'function') return;
      try {
        target.addEventListener(type, fn, { passive: true });
      } catch {
        target.addEventListener(type, fn);
      }
    }

    function cancelResumeFrame() {
      if (resumeFrameId === null) return false;
      var id = resumeFrameId;
      var kind = resumeFrameKind;
      resumeFrameId = null;
      resumeFrameKind = null;
      try {
        if (kind === 'raf' && typeof cancelRafFn === 'function') {
          cancelRafFn(id);
        } else if (kind === 'timer') {
          clearTimeoutFn(id);
        }
      } catch { }
      return true;
    }

    function detachVisibilityListener() {
      if (!visibilityListener) return;
      var target = visibilityTarget || getActiveDocument();
      var fn = visibilityListener;
      visibilityListener = null;
      visibilityTarget = null;
      if (target && typeof target.removeEventListener === 'function') {
        try { target.removeEventListener('visibilitychange', fn); } catch { }
      }
    }

    function clearPollTimerOnly() {
      if (pollTimer !== null) {
        try { clearIntervalFn(pollTimer); } catch { }
        pollTimer = null;
      }
    }

    function armPollTimer() {
      if (destroyed || !pollingActive || !activeFetchState || pollTimer !== null) return;
      pollTimer = setIntervalFn(function () {
        if (destroyed) {
          clearPollTimerOnly();
          return;
        }
        if (isPageHiddenFn()) {
          pendingHiddenSync = true;
          pendingHiddenPoll = true;
          skippedHiddenPolls += 1;
          var activeDoc = getActiveDocument();
          if (activeDoc && typeof activeDoc.addEventListener === 'function') {
            clearPollTimerOnly();
            pollingSuspendedForHidden = true;
            ensureVisibilityListener();
          }
          return;
        }
        void pollOnce();
      }, pollIntervalMs);
      if (pollTimer && typeof pollTimer.unref === 'function') {
        try { pollTimer.unref(); } catch { }
      }
      pollingSuspendedForHidden = false;
    }

    function getOrderedEntries() {
      var list = Array.from(registry.values());
      list.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        return a.seq - b.seq;
      });
      return list;
    }

    function getSyncSignature() {
      var entries = getOrderedEntries();
      var parts = new Array(entries.length);
      for (var i = 0; i < entries.length; i++) {
        parts[i] = entries[i].id + ':' + (entries[i].mounted ? '1' : '0');
      }
      return (enabled ? '1' : '0') + '|' + (suspended ? '1' : '0') + '|' + parts.join(',');
    }

    function setAttributeIfChanged(el, attrName, nextVal) {
      if (!el || typeof el.setAttribute !== 'function') return false;
      var cur = null;
      if (typeof el.getAttribute === 'function') {
        try { cur = el.getAttribute(attrName); } catch { cur = null; }
      }
      if (cur === nextVal) return false;
      try {
        el.setAttribute(attrName, nextVal);
        return true;
      } catch {
        return false;
      }
    }

    function syncDomState(syncOpts) {
      if (destroyed) {
        return { ok: false, synced: false, skipped: true, reason: 'destroyed', writes: 0 };
      }
      if (!syncDomAttributes && !onSyncDomFn) {
        return { ok: true, synced: false, skipped: true, reason: 'sync_disabled', writes: 0 };
      }
      var forceSync = Boolean(syncOpts && typeof syncOpts === 'object' && syncOpts.force === true);
      if (!forceSync && isPageHiddenFn()) {
        pendingHiddenSync = true;
        skippedHiddenSyncs += 1;
        ensureVisibilityListener();
        return {
          ok: true,
          synced: false,
          skipped: true,
          reason: 'page_hidden',
          pendingHiddenSync: true,
          writes: 0
        };
      }

      var target = null;
      try { target = resolveSyncTargetFn(); } catch { target = null; }
      var signature = getSyncSignature();
      if (!forceSync && signature === lastSyncSignature && target === lastSyncedTarget) {
        domSyncSkippedCount += 1;
        pendingHiddenSync = false;
        return {
          ok: true,
          synced: false,
          skipped: true,
          reason: 'unchanged_signature',
          signature: signature,
          writes: 0
        };
      }

      var writes = 0;
      if (syncDomAttributes && target && typeof target.setAttribute === 'function') {
        if (setAttributeIfChanged(target, 'data-ag-plugin-enabled', enabled ? 'true' : 'false')) writes += 1;
        if (setAttributeIfChanged(target, 'data-ag-plugin-suspended', suspended ? 'true' : 'false')) writes += 1;
        if (setAttributeIfChanged(target, 'data-ag-plugin-gate-sig', signature)) writes += 1;
      }
      if (onSyncDomFn) {
        try {
          onSyncDomFn({
            target: target,
            enabled: enabled,
            suspended: suspended,
            signature: signature,
            writes: writes
          });
        } catch { }
      }

      lastSyncSignature = signature;
      lastSyncedTarget = target;
      pendingHiddenSync = false;
      if (writes > 0 || onSyncDomFn) {
        domSyncCount += 1;
      }
      return {
        ok: true,
        synced: Boolean(writes > 0 || onSyncDomFn),
        skipped: false,
        signature: signature,
        writes: writes
      };
    }

    function runResumeFlush() {
      resumeFrameId = null;
      resumeFrameKind = null;
      if (destroyed) return;
      if (isPageHiddenFn()) {
        pendingHiddenSync = true;
        return;
      }
      resumeFlushCount += 1;

      if (observerSuspendedForHidden && domObserver && observedRoot) {
        try {
          domObserver.observe(observedRoot, observedConfig || { childList: true, subtree: true });
          observerSuspendedForHidden = false;
        } catch { }
      }

      if (pendingHiddenSync) {
        syncDomState();
      }

      if (pollingActive && activeFetchState) {
        if (pollingSuspendedForHidden || pollTimer === null) {
          armPollTimer();
        }
        var shouldPollNow = pendingHiddenPoll;
        pendingHiddenPoll = false;
        if (shouldPollNow) {
          void pollOnce();
        }
      } else {
        pendingHiddenPoll = false;
      }
    }

    function scheduleResumeFlush() {
      if (destroyed || resumeFrameId !== null) return false;
      if (typeof rafFn === 'function') {
        resumeFrameKind = 'raf';
        resumeFrameId = rafFn(runResumeFlush);
      } else {
        resumeFrameKind = 'timer';
        resumeFrameId = setTimeoutFn(runResumeFlush, 0);
        if (resumeFrameId && typeof resumeFrameId.unref === 'function') {
          try { resumeFrameId.unref(); } catch { }
        }
      }
      return true;
    }

    function handleVisibilityChange() {
      if (destroyed) return;
      if (isPageHiddenFn()) {
        cancelResumeFrame();
        if (domObserver && !observerSuspendedForHidden) {
          try { domObserver.disconnect(); } catch { }
          observerSuspendedForHidden = true;
          pendingHiddenSync = true;
        }
        if (pollingActive && pollTimer !== null) {
          clearPollTimerOnly();
          pollingSuspendedForHidden = true;
          pendingHiddenPoll = true;
        }
        return;
      }
      if (pendingHiddenSync || pendingHiddenPoll || observerSuspendedForHidden || pollingActive) {
        if (pollingActive) {
          pendingHiddenPoll = true;
        }
        scheduleResumeFlush();
      }
    }

    function ensureVisibilityListener() {
      if (destroyed || visibilityListener) return false;
      var activeDoc = getActiveDocument();
      if (!activeDoc || typeof activeDoc.addEventListener !== 'function') return false;
      visibilityListener = handleVisibilityChange;
      visibilityTarget = activeDoc;
      try { addPassiveEvent(activeDoc, 'visibilitychange', visibilityListener); } catch { }
      return true;
    }

    var HIGH_FREQ_PLUGIN_ROOT_IDS = {
      'ag-context-meter': true,
      'context-meter-root': true,
      'ag-meter-root': true,
      'ag-context-meter-panel': true,
      'ag-community-lounge-page': true,
      'ag-context-insights-page': true,
      'ag-profile-home-page': true,
      'ag-compact-right-pane-root': true,
      'ag-context-meter-radial-host': true,
      'ag-context-meter-csb-float-host': true,
      'ag-context-meter-modal-host': true,
      'ag-ns-root': true
    };

    function isHighFreqPluginNode(node) {
      if (!node) return false;
      var cur = (node.nodeType === 1 || typeof node.getAttribute === 'function')
        ? node
        : (node.parentElement || node.parentNode || null);
      var guard = 0;
      while (cur && guard < 16) {
        var id = typeof cur.id === 'string' ? cur.id : '';
        if (id && (
          HIGH_FREQ_PLUGIN_ROOT_IDS[id] === true ||
          id.indexOf('ag-sidebar-account-') === 0 ||
          id.indexOf('ag-sidebar-quota-') === 0 ||
          id.indexOf('ag-cm-host-') === 0
        )) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          try {
            if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
            if (cur.getAttribute('data-ag-plugin-i18n') === 'true') return true;
            if (cur.getAttribute('data-ag-code-collapse-bar') === 'true') return true;
            if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
            if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
            if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
          } catch { }
        }
        cur = cur.parentElement || cur.parentNode || null;
        guard += 1;
      }
      return false;
    }

    function isAllPluginHighFreqRecords(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (!rec) continue;
        if (isHighFreqPluginNode(rec.target)) continue;
        if (rec.type === 'childList') {
          var added = rec.addedNodes || [];
          var removed = rec.removedNodes || [];
          var total = added.length + removed.length;
          if (total > 0) {
            var allOwn = true;
            for (var a = 0; a < added.length; a++) {
              if (!isHighFreqPluginNode(added[a])) { allOwn = false; break; }
            }
            if (allOwn) {
              for (var r = 0; r < removed.length; r++) {
                if (!isHighFreqPluginNode(removed[r])) { allOwn = false; break; }
              }
            }
            if (allOwn) continue;
          }
        }
        return false;
      }
      return true;
    }

    function startObserving(target, observerOpts) {
      if (destroyed || !MutationObserverCtor) return false;
      var rootNode = target || null;
      if (!rootNode) {
        try { rootNode = resolveSyncTargetFn(); } catch { rootNode = null; }
      }
      if (!rootNode) return false;
      stopObserving();
      observedRoot = rootNode;
      observedConfig = (observerOpts && typeof observerOpts === 'object')
        ? observerOpts
        : { childList: true, subtree: true };
      domObserver = new MutationObserverCtor(function (records) {
        if (destroyed) return;
        if (isAllPluginHighFreqRecords(records)) return;
        if (isPageHiddenFn()) {
          pendingHiddenSync = true;
          skippedHiddenSyncs += 1;
          return;
        }
        pendingHiddenSync = true;
        scheduleResumeFlush();
      });
      ensureVisibilityListener();
      if (isPageHiddenFn()) {
        observerSuspendedForHidden = true;
        pendingHiddenSync = true;
        skippedHiddenSyncs += 1;
        return true;
      }
      try {
        domObserver.observe(observedRoot, observedConfig);
        observerSuspendedForHidden = false;
        return true;
      } catch {
        stopObserving();
        return false;
      }
    }

    function stopObserving() {
      if (domObserver) {
        try { domObserver.disconnect(); } catch { }
        domObserver = null;
      }
      observedRoot = null;
      observedConfig = null;
      observerSuspendedForHidden = false;
    }

    /**
     * 注册一个可被官方 Plugins 开关统一卸载与恢复的模块。
     * @param {string} id 唯一模块标识（如 'core-host-ui', 'host-settings', 'sidebar-account', 'typing-prediction-fx'）
     * @param {{ mount?: Function, start?: Function, dispose?: Function, destroy?: Function, order?: number, initialMounted?: boolean }} hooks
     * @returns {Function} unregister 函数
     */
    function register(id, hooks) {
      var key = String(id || '').trim();
      if (!key) throw new Error('plugin-gate.register: module id is required');
      var h = (hooks && typeof hooks === 'object') ? hooks : {};
      var mountFn = typeof h.mount === 'function' ? h.mount : (typeof h.start === 'function' ? h.start : null);
      var disposeFn = typeof h.dispose === 'function' ? h.dispose : (typeof h.destroy === 'function' ? h.destroy : null);
      var orderVal = Number.isFinite(Number(h.order)) ? Number(h.order) : 100;
      var entry = {
        id: key,
        order: orderVal,
        seq: nextSeq++,
        mount: mountFn,
        dispose: disposeFn,
        mounted: h.initialMounted !== undefined ? Boolean(h.initialMounted) : (!suspended)
      };
      registry.set(key, entry);
      // 若当前已被官方开关关闭，新注册进来的已挂载模块也立即收敛卸载，防止延迟初始化的模块漏网
      if (suspended && entry.mounted && typeof entry.dispose === 'function') {
        try {
          entry.dispose('plugin_disabled_on_register');
        } catch { }
        entry.mounted = false;
      }
      syncDomState();
      return function unregisterModule() {
        unregister(key);
      };
    }

    function unregister(id) {
      var key = String(id || '').trim();
      if (!key) return false;
      var removed = registry.delete(key);
      if (removed) {
        syncDomState();
      }
      return removed;
    }

    function suspendAll(reason) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      if (suspended) {
        return { ok: true, changed: false, suspended: true, enabled: false, disposedModules: [] };
      }
      enabled = false;
      suspended = true;
      lastReason = String(reason || 'plugin_disabled');
      lastTransitionAt = Date.now();
      transitionCount += 1;

      var disposedModules = [];
      var entries = getOrderedEntries().reverse();
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (entry.mounted !== false && typeof entry.dispose === 'function') {
          try {
            entry.dispose(lastReason);
            disposedModules.push(entry.id);
          } catch { }
        }
        entry.mounted = false;
      }
      syncDomState();
      if (typeof opts.onSuspend === 'function') {
        try { opts.onSuspend({ reason: lastReason, disposedModules: disposedModules }); } catch { }
      }
      return { ok: true, changed: true, suspended: true, enabled: false, disposedModules: disposedModules };
    }

    function resumeAll(reason) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      if (!suspended) {
        return { ok: true, changed: false, suspended: false, enabled: true, mountedModules: [] };
      }
      enabled = true;
      suspended = false;
      lastReason = String(reason || 'plugin_enabled');
      lastTransitionAt = Date.now();
      transitionCount += 1;

      var mountedModules = [];
      var entries = getOrderedEntries();
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (entry.mounted !== true && typeof entry.mount === 'function') {
          try {
            entry.mount(lastReason);
            mountedModules.push(entry.id);
          } catch { }
        }
        entry.mounted = true;
      }
      syncDomState();
      if (typeof opts.onResume === 'function') {
        try { opts.onResume({ reason: lastReason, mountedModules: mountedModules }); } catch { }
      }
      return { ok: true, changed: true, suspended: false, enabled: true, mountedModules: mountedModules };
    }

    function setEnabled(nextEnabled, meta) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      var normalized = nextEnabled !== false;
      if (normalized === enabled) {
        syncDomState();
        return {
          ok: true,
          changed: false,
          suspended: suspended,
          enabled: enabled,
          disposedModules: [],
          mountedModules: []
        };
      }
      var reason = (meta && typeof meta.reason === 'string' && meta.reason) ? meta.reason : (normalized ? 'official_plugin_enabled' : 'official_plugin_disabled');
      if (!normalized) {
        return suspendAll(reason);
      }
      return resumeAll(reason);
    }

    async function pollOnce(callOpts) {
      if (destroyed || !activeFetchState || pollInFlight) {
        return { ok: false, skipped: true, enabled: enabled, suspended: suspended };
      }
      var forcePoll = Boolean(callOpts && typeof callOpts === 'object' && callOpts.force === true);
      if (!forcePoll && isPageHiddenFn()) {
        pendingHiddenSync = true;
        pendingHiddenPoll = true;
        skippedHiddenPolls += 1;
        ensureVisibilityListener();
        return { ok: true, skipped: true, reason: 'page_hidden', enabled: enabled, suspended: suspended, changed: false };
      }
      pollInFlight = true;
      try {
        var res = await activeFetchState();
        lastPollAt = Date.now();
        if (res && typeof res === 'object') {
          var nextEnabled = res.enabled !== false;
          var transition = setEnabled(nextEnabled, {
            reason: nextEnabled ? 'official_config_enabled' : 'official_config_disabled',
            source: res
          });
          return {
            ok: true,
            enabled: enabled,
            suspended: suspended,
            changed: Boolean(transition && transition.changed),
            state: res
          };
        }
        return { ok: true, enabled: enabled, suspended: suspended, changed: false };
      } catch (err) {
        return { ok: false, enabled: enabled, suspended: suspended, error: err && err.message ? err.message : String(err) };
      } finally {
        pollInFlight = false;
      }
    }

    function stopPolling() {
      pollingActive = false;
      pollingSuspendedForHidden = false;
      pendingHiddenPoll = false;
      clearPollTimerOnly();
      if (!domObserver && !pendingHiddenSync) {
        cancelResumeFrame();
        detachVisibilityListener();
      }
    }

    function startPolling(pollOpts) {
      if (destroyed) return false;
      var po = (pollOpts && typeof pollOpts === 'object') ? pollOpts : {};
      if (typeof po.fetchState === 'function') {
        activeFetchState = po.fetchState;
      }
      if (typeof po.isPageHidden === 'function') {
        isPageHiddenFn = po.isPageHidden;
      }
      if (Number.isFinite(Number(po.intervalMs))) {
        pollIntervalMs = Math.max(400, Number(po.intervalMs));
      }
      if (!activeFetchState) return false;
      clearPollTimerOnly();
      pollingActive = true;
      ensureVisibilityListener();

      var activeDoc = getActiveDocument();
      if (isPageHiddenFn()) {
        pendingHiddenSync = true;
        pendingHiddenPoll = true;
        if (activeDoc && typeof activeDoc.addEventListener === 'function') {
          pollingSuspendedForHidden = true;
        } else {
          armPollTimer();
        }
        return true;
      }

      armPollTimer();
      if (po.immediate !== false) {
        void pollOnce();
      }
      return true;
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      pollingActive = false;
      pollingSuspendedForHidden = false;
      pendingHiddenSync = false;
      pendingHiddenPoll = false;
      clearPollTimerOnly();
      stopObserving();
      cancelResumeFrame();
      detachVisibilityListener();
      if (!suspended) {
        var entries = getOrderedEntries().reverse();
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].mounted !== false && typeof entries[i].dispose === 'function') {
            try { entries[i].dispose('gate_destroyed'); } catch { }
          }
          entries[i].mounted = false;
        }
      }
      lastSyncedTarget = null;
      lastSyncSignature = '';
      registry.clear();
    }

    if (opts.observeTarget) {
      startObserving(opts.observeTarget, opts.observerOptions);
    } else if (hasExplicitSyncTarget || opts.syncOnInit === true) {
      syncDomState();
    }

    return {
      register: register,
      unregister: unregister,
      suspendAll: suspendAll,
      resumeAll: resumeAll,
      setEnabled: setEnabled,
      startPolling: startPolling,
      stopPolling: stopPolling,
      pollOnce: pollOnce,
      syncDomState: syncDomState,
      getSyncSignature: getSyncSignature,
      startObserving: startObserving,
      stopObserving: stopObserving,
      destroy: destroy,
      isEnabled: function () { return enabled; },
      isSuspended: function () { return suspended; },
      isDestroyed: function () { return destroyed; },
      listModules: function () {
        return getOrderedEntries().map(function (e) {
          return { id: e.id, order: e.order, mounted: e.mounted };
        });
      },
      getStatus: function () {
        return {
          enabled: enabled,
          suspended: suspended,
          destroyed: destroyed,
          polling: Boolean(pollingActive && (pollTimer !== null || pollingSuspendedForHidden)),
          pollTimerActive: pollTimer !== null,
          pollingSuspendedForHidden: pollingSuspendedForHidden,
          pollIntervalMs: pollIntervalMs,
          lastPollAt: lastPollAt,
          lastTransitionAt: lastTransitionAt,
          lastReason: lastReason,
          transitionCount: transitionCount,
          skippedHiddenPolls: skippedHiddenPolls,
          skippedHiddenSyncs: skippedHiddenSyncs,
          pendingHiddenSync: pendingHiddenSync,
          hasPendingResumeFrame: resumeFrameId !== null,
          resumeFlushCount: resumeFlushCount,
          domSyncCount: domSyncCount,
          domSyncSkippedCount: domSyncSkippedCount,
          lastSyncSignature: lastSyncSignature,
          observing: Boolean(domObserver && !observerSuspendedForHidden),
          visibilityListenerBound: Boolean(visibilityListener),
          isPageHidden: Boolean(isPageHiddenFn()),
          moduleCount: registry.size,
          modules: getOrderedEntries().map(function (e) { return e.id; })
        };
      }
    };
  }

  var api = { createPluginToggleGate: createPluginToggleGate };
  if (globalScope && typeof globalScope === 'object') {
    globalScope.AGPluginToggleGate = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
