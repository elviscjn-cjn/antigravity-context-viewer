/**
 * Antigravity 官方 Plugins 一键关闭 / 一键启用运行期门禁 (src/renderer/plugin-gate.js)
 *
 * 职责：
 * 1. 为所有常驻 UI/监听/轮询模块提供统一的注册、幂等全部卸载（suspendAll）与恢复挂载（resumeAll）入口；
 * 2. 通过轻量只读哨兵轮询后端 /plugin-state 或 contextMeterAPI.getPluginState()，监听 ~/.gemini/config/config.json 中 plugins["context-meter"].enabled；
 * 3. 当 enabled 变为 false 时，几秒内无需重启客户端自动卸载全部已注册 UI 挂载并暂停后台轮询，仅保留单一定时哨兵等待恢复；
 * 4. 当 enabled 变回 true（或字段缺省）时，自动按注册顺序恢复全部挂载；
 * 5. destroy() 用于热重载/完全卸载时停掉哨兵并清理所有模块。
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
    var pollIntervalMs = Number.isFinite(Number(opts.pollIntervalMs)) ? Math.max(400, Number(opts.pollIntervalMs)) : 5000;
    var activeFetchState = typeof opts.fetchState === 'function' ? opts.fetchState : null;
    var isPageHiddenFn = typeof opts.isPageHidden === 'function'
      ? opts.isPageHidden
      : function () {
        try {
          return typeof document !== 'undefined' && Boolean(document.hidden === true || document.visibilityState === 'hidden');
        } catch {
          return false;
        }
      };
    var visibilityListener = null;
    var lastPollAt = null;
    var lastTransitionAt = null;
    var lastReason = 'init';
    var transitionCount = 0;
    var skippedHiddenPolls = 0;

    function addPassiveEvent(target, type, fn) {
      if (!target || typeof target.addEventListener !== 'function') return;
      try {
        target.addEventListener(type, fn, { passive: true });
      } catch {
        target.addEventListener(type, fn);
      }
    }

    function getOrderedEntries() {
      var list = Array.from(registry.values());
      list.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        return a.seq - b.seq;
      });
      return list;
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
      return function unregisterModule() {
        unregister(key);
      };
    }

    function unregister(id) {
      var key = String(id || '').trim();
      if (!key) return false;
      return registry.delete(key);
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
      if (typeof opts.onResume === 'function') {
        try { opts.onResume({ reason: lastReason, mountedModules: mountedModules }); } catch { }
      }
      return { ok: true, changed: true, suspended: false, enabled: true, mountedModules: mountedModules };
    }

    function setEnabled(nextEnabled, meta) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      var normalized = nextEnabled !== false;
      if (normalized === enabled) {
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
        skippedHiddenPolls += 1;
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
      if (pollTimer) {
        try { clearInterval(pollTimer); } catch { }
        pollTimer = null;
      }
      if (visibilityListener && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        try { document.removeEventListener('visibilitychange', visibilityListener); } catch { }
        visibilityListener = null;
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
      stopPolling();
      pollTimer = setInterval(function () {
        if (isPageHiddenFn()) {
          skippedHiddenPolls += 1;
          return;
        }
        void pollOnce();
      }, pollIntervalMs);
      if (pollTimer && typeof pollTimer.unref === 'function') {
        try { pollTimer.unref(); } catch { }
      }
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        visibilityListener = function () {
          if (!destroyed && !isPageHiddenFn()) {
            void pollOnce();
          }
        };
        try { addPassiveEvent(document, 'visibilitychange', visibilityListener); } catch { }
      }
      if (po.immediate !== false && !isPageHiddenFn()) {
        void pollOnce();
      }
      return true;
    }

    function destroy() {
      if (destroyed) return;
      stopPolling();
      if (!suspended) {
        var entries = getOrderedEntries().reverse();
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].mounted !== false && typeof entries[i].dispose === 'function') {
            try { entries[i].dispose('gate_destroyed'); } catch { }
          }
          entries[i].mounted = false;
        }
      }
      destroyed = true;
      registry.clear();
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
          polling: Boolean(pollTimer),
          pollIntervalMs: pollIntervalMs,
          lastPollAt: lastPollAt,
          lastTransitionAt: lastTransitionAt,
          lastReason: lastReason,
          transitionCount: transitionCount,
          skippedHiddenPolls: skippedHiddenPolls,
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
