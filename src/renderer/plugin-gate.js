(function initPluginToggleGateModule(globalScope) {
  'use strict';

  var DISABLED_ATTR = 'data-ag-plugin-disabled';
  var DISABLED_STYLE_ID = 'ag-plugin-disabled-kill-switch';
  var ENABLED_ROOT_ATTR_FILTER = [
    'data-ag-plugin-enabled',
    'data-ag-plugin-suspended',
    'data-ag-plugin-gate-sig',
    DISABLED_ATTR
  ];
  var ENABLED_ROOT_ATTR_SET = {
    'data-ag-plugin-enabled': true,
    'data-ag-plugin-suspended': true,
    'data-ag-plugin-gate-sig': true,
    'data-ag-plugin-disabled': true
  };
  var ENABLED_ROOT_OBSERVER_CONFIG = {
    attributes: true,
    attributeFilter: ENABLED_ROOT_ATTR_FILTER,
    childList: false,
    subtree: false
  };
  var SUSPENDED_SUBTREE_OBSERVER_CONFIG = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [DISABLED_ATTR]
  };
  var CHAT_STREAM_TESTIDS = {
    'conversation-view': true,
    'autoscroll-viewport': true
  };

  var DISABLED_KILL_SWITCH_SELECTORS = [
    '#ag-context-meter',
    '#context-meter-root',
    '#ag-meter-root',
    '#ag-ctx-meter-host',
    '#ag-context-meter-panel',
    '#ag-context-meter-radial-host',
    '#ag-context-meter-csb-float-host',
    '#ag-context-meter-modal-host',
    '#ag-om-main-capsule-host',
    '[data-om-main-capsule-host]',
    '[data-ag-mtb-toolbar]',
    '#ag-classic-topbar-strip-host',
    '[data-ag-classic-topbar-strip]',
    '#ag-topbar-ws-controls',
    '[data-ag-ws-topbar-controls]',
    '#ag-topbar-storage-wrap',
    '#ag-topbar-storage-popover',
    '#ag-storage-cleanup-modal',
    '[data-ag-session-storage-badge="true"]',
    '#ag-session-status-pill-host',
    '#ag-status-pill-menu-host',
    '[data-ag-status-pill]',
    '[data-ag-status-pill-menu]',
    '#ag-overview-mode-toggle-btn',
    '[data-ag-overview-mode-toggle]',
    '[data-ag-mode-toggle-guide]',
    '[data-ag-dual-mode-showcase]',
    '#ag-compact-right-pane-root',
    '#ag-compact-topbar-host',
    '[data-ag-compact-right-pane]',
    '[data-ag-compact-topbar]',
    '#ag-composer-status-bar',
    '.ag-csb-pane-clone',
    '#ag-theme-tri-switch-host',
    '[data-ag-theme-tri-switch]',
    '#ag-sidebar-account-host',
    '#ag-sidebar-account-popover-host',
    '#ag-sidebar-quota-portal-host',
    '#ag-sidebar-insights-btn',
    '#ag-sidebar-community-btn',
    '[data-ag-sidebar-insights]',
    '[data-ag-sidebar-community]',
    '[data-ag-sidebar-status]',
    '[data-ag-quick-pin]',
    '#ag-community-lounge-page',
    '#ag-community-floating-card',
    '#ag-context-insights-page',
    '#ag-profile-home-page',
    '#ag-om-session-tabs-host',
    '[data-om-session-tabs-root]',
    '[data-om-session-views-root]',
    '#ag-cmdk-nav-root',
    '.ag-sbm-header-bar',
    '.ag-sbm-dock',
    '.ag-sbm-undo-banner',
    '[data-ag-batch-checkbox]',
    '[data-ag-code-collapse-bar="true"]',
    '[data-ag-turn-more-btn="true"]',
    '#ag-turn-branch-menu',
    '#ag-turn-branch-toast',
    '.ag-cm-turn-footer',
    '.ag-cm-compact-footer-detail',
    '.ag-cm-turn-compact-divider',
    '[data-ag-turn-ctx-btn]',
    '[data-ag-media-gallery]',
    '[data-ag-media-lightbox]',
    '[data-ag-composer-glow]',
    '[data-ag-typing-fx]',
    '#ag-dynamic-bg-canvas',
    '[data-ag-dynamic-bg]',
    '#ag-wco-spacer',
    '[data-ag-ws-owned="true"]:not(style)',
    '[data-ag-meter-ui="true"]:not(style)'
  ];

  var DISABLED_KILL_SWITCH_CSS = DISABLED_KILL_SWITCH_SELECTORS.map(function (sel) {
    return 'html[' + DISABLED_ATTR + '="true"] ' + sel + ', :root[' + DISABLED_ATTR + '="true"] ' + sel;
  }).join(',\n') + ' {\n  display: none !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n';

  function createPluginToggleGate(options) {
    var opts = (options && typeof options === 'object') ? options : {};
    var registry = new Map();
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
    var explicitObserverConfig = null;
    var activeObserverMode = null;
    var observerSuspendedForHidden = false;
    var cachedChatStreamContainers = [];

    var pendingHiddenSync = false;
    var pendingHiddenPoll = false;
    var pendingDisabledGuard = false;
    var pendingEnabledRootRepair = false;
    var resumeFrameId = null;
    var resumeFrameKind = null;

    var cachedOrderedEntries = null;
    var cachedSyncSignature = null;
    var registryDirty = true;
    var signatureDirty = true;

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
    var killSwitchActive = false;

    function getActiveDocument() {
      return docRef || (typeof document !== 'undefined' ? document : null);
    }

    function syncDisabledKillSwitch() {
      var activeDoc = getActiveDocument();
      var htmlEl = activeDoc && activeDoc.documentElement ? activeDoc.documentElement : null;
      var shouldLock = Boolean(!destroyed && (suspended || !enabled));

      if (shouldLock) {
        if (htmlEl && typeof htmlEl.setAttribute === 'function') {
          setAttributeIfChanged(htmlEl, DISABLED_ATTR, 'true');
        }
        if (activeDoc && typeof activeDoc.createElement === 'function') {
          var existingStyle = typeof activeDoc.getElementById === 'function'
            ? activeDoc.getElementById(DISABLED_STYLE_ID)
            : null;
          if (!existingStyle) {
            try {
              var st = activeDoc.createElement('style');
              st.id = DISABLED_STYLE_ID;
              if (typeof st.setAttribute === 'function') {
                st.setAttribute('data-ag-plugin-kill-switch', 'true');
              }
              st.textContent = DISABLED_KILL_SWITCH_CSS;
              var styleHost = activeDoc.head || htmlEl || activeDoc.body;
              if (styleHost && typeof styleHost.appendChild === 'function') {
                styleHost.appendChild(st);
              }
            } catch { }
          } else if (existingStyle.textContent !== DISABLED_KILL_SWITCH_CSS) {
            try { existingStyle.textContent = DISABLED_KILL_SWITCH_CSS; } catch { }
          }
        }
        killSwitchActive = true;
        return true;
      }

      if (htmlEl && typeof htmlEl.removeAttribute === 'function') {
        var curDisabled = typeof htmlEl.getAttribute === 'function' ? htmlEl.getAttribute(DISABLED_ATTR) : null;
        if (curDisabled !== null) {
          try { htmlEl.removeAttribute(DISABLED_ATTR); } catch { }
        }
      }
      if (activeDoc && typeof activeDoc.getElementById === 'function') {
        try {
          var oldStyle = activeDoc.getElementById(DISABLED_STYLE_ID);
          if (oldStyle) {
            if (typeof oldStyle.remove === 'function') oldStyle.remove();
            else if (oldStyle.parentNode && typeof oldStyle.parentNode.removeChild === 'function') {
              oldStyle.parentNode.removeChild(oldStyle);
            }
          }
        } catch { }
      }
      killSwitchActive = false;
      return false;
    }

    function isKillSwitchMutationNode(node) {
      if (!node || typeof node !== 'object') return false;
      if (node.id === DISABLED_STYLE_ID) return true;
      if (typeof node.getAttribute === 'function') {
        try {
          if (node.getAttribute('data-ag-plugin-kill-switch') === 'true') return true;
        } catch { }
      }
      return false;
    }

    function isKillSwitchIntact() {
      var activeDoc = getActiveDocument();
      var htmlEl = activeDoc && activeDoc.documentElement ? activeDoc.documentElement : null;
      if (htmlEl && typeof htmlEl.getAttribute === 'function') {
        try {
          if (htmlEl.getAttribute(DISABLED_ATTR) !== 'true') return false;
        } catch {
          return false;
        }
      }
      if (activeDoc && typeof activeDoc.getElementById === 'function' && typeof activeDoc.createElement === 'function') {
        try {
          var existingStyle = activeDoc.getElementById(DISABLED_STYLE_ID);
          if (!existingStyle || existingStyle.textContent !== DISABLED_KILL_SWITCH_CSS) return false;
        } catch {
          return false;
        }
      }
      return true;
    }

    function hasAnyMountedModule() {
      for (var entry of registry.values()) {
        if (entry && entry.mounted === true) return true;
      }
      return false;
    }

    function needsDisabledGuardRecovery() {
      return !isKillSwitchIntact() || hasAnyMountedModule();
    }

    function isKillSwitchSelfRecords(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      var activeDoc = getActiveDocument();
      var htmlEl = activeDoc && activeDoc.documentElement ? activeDoc.documentElement : null;
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (!rec) continue;
        if (rec.type === 'attributes') {
          if (rec.attributeName === DISABLED_ATTR && rec.target === htmlEl && isKillSwitchIntact()) {
            continue;
          }
          if (isKillSwitchMutationNode(rec.target)) continue;
          return false;
        }
        if (isKillSwitchMutationNode(rec.target)) continue;
        if (rec.type === 'childList') {
          var added = rec.addedNodes || [];
          var removed = rec.removedNodes || [];
          if (removed.length > 0) return false;
          if (added.length > 0) {
            var allKillSwitchAdded = true;
            for (var a = 0; a < added.length; a++) {
              if (!isKillSwitchMutationNode(added[a])) {
                allKillSwitchAdded = false;
                break;
              }
            }
            if (allKillSwitchAdded) continue;
          }
        }
        return false;
      }
      return true;
    }

    function enforceDisabledGuard(reason) {
      if (destroyed || !suspended) return { active: false, disposedModules: [] };
      syncDisabledKillSwitch();
      if (!hasAnyMountedModule()) {
        return { active: true, disposedModules: [] };
      }
      var disposedNow = [];
      var entries = getOrderedEntriesRef();
      for (var i = entries.length - 1; i >= 0; i--) {
        var entry = entries[i];
        if (entry.mounted === true && typeof entry.dispose === 'function') {
          try {
            entry.dispose(String(reason || 'plugin_disabled_guard'));
            disposedNow.push(entry.id);
          } catch { }
          entry.mounted = false;
        }
      }
      if (disposedNow.length > 0) {
        invalidateSignatureCache();
      }
      return { active: true, disposedModules: disposedNow };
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

    function invalidateRegistryCache() {
      registryDirty = true;
      signatureDirty = true;
      cachedOrderedEntries = null;
      cachedSyncSignature = null;
    }

    function invalidateSignatureCache() {
      signatureDirty = true;
      cachedSyncSignature = null;
    }

    function getOrderedEntriesRef() {
      if (!registryDirty && cachedOrderedEntries !== null) {
        return cachedOrderedEntries;
      }
      var list = Array.from(registry.values());
      list.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        return a.seq - b.seq;
      });
      cachedOrderedEntries = list;
      registryDirty = false;
      return list;
    }

    function getOrderedEntries() {
      return getOrderedEntriesRef().slice();
    }

    function getSyncSignature() {
      if (!signatureDirty && cachedSyncSignature !== null) {
        return cachedSyncSignature;
      }
      var entries = getOrderedEntriesRef();
      var parts = new Array(entries.length);
      for (var i = 0; i < entries.length; i++) {
        parts[i] = entries[i].id + ':' + (entries[i].mounted ? '1' : '0');
      }
      cachedSyncSignature = (enabled ? '1' : '0') + '|' + (suspended ? '1' : '0') + '|' + parts.join(',');
      signatureDirty = false;
      return cachedSyncSignature;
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
        if (suspended || !enabled) {
          if (setAttributeIfChanged(target, DISABLED_ATTR, 'true')) writes += 1;
        } else if (typeof target.getAttribute === 'function' && target.getAttribute(DISABLED_ATTR) !== null && typeof target.removeAttribute === 'function') {
          try { target.removeAttribute(DISABLED_ATTR); } catch { }
        }
      }
      syncDisabledKillSwitch();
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
          var nextConfig = getEffectiveObserverConfig();
          observedConfig = nextConfig;
          domObserver.observe(observedRoot, nextConfig);
          activeObserverMode = getTargetObserverMode();
          observerSuspendedForHidden = false;
        } catch { }
      }

      var shouldEnforceDisabled = pendingDisabledGuard;
      var shouldRepairEnabledRoot = pendingEnabledRootRepair;
      pendingDisabledGuard = false;
      pendingEnabledRootRepair = false;
      if (shouldRepairEnabledRoot && !suspended) {
        syncDomState({ force: true });
      } else if (pendingHiddenSync) {
        syncDomState();
      }
      if (suspended && (shouldEnforceDisabled || needsDisabledGuardRecovery())) {
        var guardRes = enforceDisabledGuard('plugin_disabled_resume_flush');
        if (guardRes && guardRes.disposedModules && guardRes.disposedModules.length > 0) {
          syncDomState();
        }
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

    function getTargetObserverMode() {
      if (explicitObserverConfig) return 'custom';
      return suspended ? 'suspended' : 'enabled';
    }

    function getEffectiveObserverConfig() {
      if (explicitObserverConfig) return explicitObserverConfig;
      return suspended ? SUSPENDED_SUBTREE_OBSERVER_CONFIG : ENABLED_ROOT_OBSERVER_CONFIG;
    }

    function reconfigureObserverForCurrentMode() {
      if (destroyed || !domObserver || !observedRoot || observerSuspendedForHidden || explicitObserverConfig) {
        return false;
      }
      var targetMode = getTargetObserverMode();
      if (activeObserverMode === targetMode) return false;
      var nextConfig = getEffectiveObserverConfig();
      observedConfig = nextConfig;
      try {
        domObserver.disconnect();
        domObserver.observe(observedRoot, nextConfig);
        activeObserverMode = targetMode;
        return true;
      } catch {
        return false;
      }
    }

    function rememberChatStreamContainer(el) {
      if (!el) return;
      for (var i = cachedChatStreamContainers.length - 1; i >= 0; i--) {
        var existing = cachedChatStreamContainers[i];
        if (!existing || existing.isConnected === false) {
          cachedChatStreamContainers.splice(i, 1);
        } else if (existing === el) {
          return;
        }
      }
      if (cachedChatStreamContainers.length >= 8) {
        cachedChatStreamContainers.shift();
      }
      cachedChatStreamContainers.push(el);
    }

    function isNodeInsideChatStream(node) {
      if (!node) return false;
      var targetEl = (node.nodeType === 1 || typeof node.getAttribute === 'function')
        ? node
        : (node.parentElement || node.parentNode || null);
      if (!targetEl) return false;
      for (var i = cachedChatStreamContainers.length - 1; i >= 0; i--) {
        var container = cachedChatStreamContainers[i];
        if (!container || container.isConnected === false) {
          cachedChatStreamContainers.splice(i, 1);
          continue;
        }
        if (container === targetEl) return true;
        if (typeof container.contains === 'function') {
          try {
            if (container.contains(targetEl)) return true;
          } catch { }
        }
      }
      var cur = targetEl;
      var guard = 0;
      while (cur && guard < 16) {
        if (typeof cur.getAttribute === 'function') {
          try {
            var testId = cur.getAttribute('data-testid');
            if (testId && CHAT_STREAM_TESTIDS[testId] === true) {
              rememberChatStreamContainer(cur);
              return true;
            }
          } catch { }
        }
        cur = cur.parentElement || cur.parentNode || null;
        guard += 1;
      }
      return false;
    }

    function getEnabledRootCheckTarget() {
      if (lastSyncedTarget && lastSyncedTarget.isConnected !== false) {
        return lastSyncedTarget;
      }
      var activeDoc = getActiveDocument();
      return activeDoc && activeDoc.documentElement ? activeDoc.documentElement : null;
    }

    function isEnabledRootAttributesIntact() {
      if (killSwitchActive) return false;
      if (!syncDomAttributes) return true;
      var target = getEnabledRootCheckTarget();
      if (!target || typeof target.getAttribute !== 'function') return true;
      try {
        if (target.getAttribute(DISABLED_ATTR) !== null) return false;
        if (lastSyncedTarget === null) return true;
        if (target.getAttribute('data-ag-plugin-enabled') !== (enabled ? 'true' : 'false')) return false;
        if (target.getAttribute('data-ag-plugin-suspended') !== (suspended ? 'true' : 'false')) return false;
        if (target.getAttribute('data-ag-plugin-gate-sig') !== getSyncSignature()) return false;
      } catch {
        return false;
      }
      return true;
    }

    function isIgnorableEnabledMutationRecords(records) {
      if (!Array.isArray(records) || records.length === 0) {
        return isEnabledRootAttributesIntact() && (!hasExplicitSyncTarget || lastSyncedTarget !== null);
      }
      var activeDoc = getActiveDocument();
      var htmlEl = activeDoc && activeDoc.documentElement ? activeDoc.documentElement : null;
      var syncTarget = lastSyncedTarget || htmlEl;
      var rootIntactChecked = false;
      var rootIntactValue = true;

      function checkRootIntact() {
        if (!rootIntactChecked) {
          rootIntactValue = isEnabledRootAttributesIntact();
          rootIntactChecked = true;
        }
        return rootIntactValue;
      }

      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (!rec) continue;
        if (rec.type === 'characterData') continue;
        if (rec.type === 'attributes') {
          var isRootTarget = (rec.target === htmlEl) || (syncTarget && rec.target === syncTarget);
          if (!isRootTarget) continue;
          if (rec.attributeName && ENABLED_ROOT_ATTR_SET[rec.attributeName] !== true) continue;
          if (!checkRootIntact()) return false;
          continue;
        }
        if (rec.type === 'childList') {
          if (isNodeInsideChatStream(rec.target)) continue;
          if (isHighFreqPluginNode(rec.target)) continue;
          if (checkRootIntact()) {
            if (!hasExplicitSyncTarget || (lastSyncedTarget && lastSyncedTarget.isConnected !== false)) {
              continue;
            }
          }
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
          return false;
        }
        if (isHighFreqPluginNode(rec.target)) continue;
        if (checkRootIntact()) continue;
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
      explicitObserverConfig = (observerOpts && typeof observerOpts === 'object') ? observerOpts : null;
      observedConfig = getEffectiveObserverConfig();
      domObserver = new MutationObserverCtor(function (records) {
        if (destroyed) return;
        if (suspended) {
          if (isKillSwitchSelfRecords(records)) return;
          if (isPageHiddenFn()) {
            if (needsDisabledGuardRecovery()) {
              pendingDisabledGuard = true;
              skippedHiddenSyncs += 1;
            }
            return;
          }
          if (!needsDisabledGuardRecovery()) return;
          pendingDisabledGuard = true;
          scheduleResumeFlush();
          return;
        }
        if (isIgnorableEnabledMutationRecords(records)) return;
        pendingEnabledRootRepair = !isEnabledRootAttributesIntact();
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
        activeObserverMode = getTargetObserverMode();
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
      explicitObserverConfig = null;
      activeObserverMode = null;
      observerSuspendedForHidden = false;
      cachedChatStreamContainers.length = 0;
    }

    function register(id, hooks) {
      var key = String(id || '').trim();
      if (!key) throw new Error('plugin-gate.register: module id is required');
      var h = (hooks && typeof hooks === 'object') ? hooks : {};
      var mountFn = typeof h.mount === 'function' ? h.mount : (typeof h.start === 'function' ? h.start : null);
      var disposeFn = typeof h.dispose === 'function' ? h.dispose : (typeof h.destroy === 'function' ? h.destroy : null);
      var orderVal = Number.isFinite(Number(h.order)) ? Number(h.order) : 100;
      var existing = registry.get(key);
      if (existing && existing.mounted === true) {
        if (typeof existing.dispose === 'function') {
          try {
            existing.dispose('plugin_module_replaced');
          } catch { }
        }
        existing.mounted = false;
      }
      var entry = {
        id: key,
        order: orderVal,
        seq: nextSeq++,
        mount: mountFn,
        dispose: disposeFn,
        mounted: h.initialMounted !== undefined ? Boolean(h.initialMounted) : (!suspended)
      };
      registry.set(key, entry);
      if (suspended && entry.mounted && typeof entry.dispose === 'function') {
        try {
          entry.dispose('plugin_disabled_on_register');
        } catch { }
        entry.mounted = false;
      }
      invalidateRegistryCache();
      syncDomState();
      return function unregisterModule() {
        if (registry.get(key) === entry) {
          unregister(key);
        }
      };
    }

    function unregister(id) {
      var key = String(id || '').trim();
      if (!key) return false;
      var removed = registry.delete(key);
      if (removed) {
        invalidateRegistryCache();
        syncDomState();
      }
      return removed;
    }

    function suspendAll(reason) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      if (suspended) {
        syncDisabledKillSwitch();
        return { ok: true, changed: false, suspended: true, enabled: false, disposedModules: [] };
      }
      enabled = false;
      suspended = true;
      pendingEnabledRootRepair = false;
      lastReason = String(reason || 'plugin_disabled');
      lastTransitionAt = Date.now();
      transitionCount += 1;

      syncDisabledKillSwitch();
      var disposedModules = [];
      var entries = getOrderedEntriesRef();
      for (var i = entries.length - 1; i >= 0; i--) {
        var entry = entries[i];
        if (entry.mounted !== false && typeof entry.dispose === 'function') {
          try {
            entry.dispose(lastReason);
            disposedModules.push(entry.id);
          } catch { }
        }
        entry.mounted = false;
      }
      invalidateSignatureCache();
      reconfigureObserverForCurrentMode();
      syncDomState();
      if (typeof opts.onSuspend === 'function') {
        try { opts.onSuspend({ reason: lastReason, disposedModules: disposedModules }); } catch { }
      }
      return { ok: true, changed: true, suspended: true, enabled: false, disposedModules: disposedModules };
    }

    function resumeAll(reason) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      if (!suspended) {
        syncDisabledKillSwitch();
        return { ok: true, changed: false, suspended: false, enabled: true, mountedModules: [] };
      }
      enabled = true;
      suspended = false;
      pendingDisabledGuard = false;
      lastReason = String(reason || 'plugin_enabled');
      lastTransitionAt = Date.now();
      transitionCount += 1;

      syncDisabledKillSwitch();
      var mountedModules = [];
      var failedModules = [];
      var entries = getOrderedEntriesRef();
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (entry.mounted !== true) {
          if (typeof entry.mount === 'function') {
            try {
              entry.mount(lastReason);
              entry.mounted = true;
              mountedModules.push(entry.id);
            } catch {
              entry.mounted = false;
              failedModules.push(entry.id);
            }
          } else {
            entry.mounted = true;
          }
        }
      }
      invalidateSignatureCache();
      reconfigureObserverForCurrentMode();
      syncDomState();
      if (typeof opts.onResume === 'function') {
        try { opts.onResume({ reason: lastReason, mountedModules: mountedModules, failedModules: failedModules }); } catch { }
      }
      return { ok: true, changed: true, suspended: false, enabled: true, mountedModules: mountedModules, failedModules: failedModules };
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
      var epochBeforePoll = transitionCount;
      pollInFlight = true;
      try {
        var res = await activeFetchState();
        lastPollAt = Date.now();
        if (destroyed) {
          return { ok: false, skipped: true, reason: 'destroyed', enabled: enabled, suspended: suspended, changed: false };
        }
        if (transitionCount !== epochBeforePoll) {
          return {
            ok: true,
            skipped: true,
            stale: true,
            reason: 'stale_poll_epoch',
            enabled: enabled,
            suspended: suspended,
            changed: false,
            state: res
          };
        }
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
      pendingDisabledGuard = false;
      pendingEnabledRootRepair = false;
      clearPollTimerOnly();
      stopObserving();
      cancelResumeFrame();
      detachVisibilityListener();
      if (!suspended) {
        var entries = getOrderedEntriesRef();
        for (var i = entries.length - 1; i >= 0; i--) {
          if (entries[i].mounted !== false && typeof entries[i].dispose === 'function') {
            try { entries[i].dispose('gate_destroyed'); } catch { }
          }
          entries[i].mounted = false;
        }
      }
      lastSyncedTarget = null;
      lastSyncSignature = '';
      registry.clear();
      invalidateRegistryCache();
      syncDisabledKillSwitch();
    }

    if (suspended) {
      syncDisabledKillSwitch();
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
      enforceDisabledGuard: enforceDisabledGuard,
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
        return getOrderedEntriesRef().map(function (e) {
          return { id: e.id, order: e.order, mounted: e.mounted };
        });
      },
      getStatus: function () {
        return {
          enabled: enabled,
          suspended: suspended,
          destroyed: destroyed,
          killSwitchActive: killSwitchActive,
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
          observerMode: activeObserverMode,
          visibilityListenerBound: Boolean(visibilityListener),
          isPageHidden: Boolean(isPageHiddenFn()),
          moduleCount: registry.size,
          modules: getOrderedEntriesRef().map(function (e) { return e.id; })
        };
      }
    };
  }

  var api = {
    createPluginToggleGate: createPluginToggleGate,
    DISABLED_ATTR: DISABLED_ATTR,
    DISABLED_STYLE_ID: DISABLED_STYLE_ID,
    DISABLED_KILL_SWITCH_CSS: DISABLED_KILL_SWITCH_CSS
  };
  if (globalScope && typeof globalScope === 'object') {
    globalScope.AGPluginToggleGate = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
