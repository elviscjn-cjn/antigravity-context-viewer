function createHostSettingsController(deps = {}) {
  const {
    t = (k) => k,
    getSnapshot = () => ({}),
    getNativeSettingsSnapshot = null,
    getCompactionProgressSnapshot = null,
    getAccountsPageSnapshot = null,
    getComposerGlowSnapshot = null,
    getModelsPaneElement = null,
    onModelsPageActivated = null,
    onModelsPageDeactivated = null,
    onNativeSettingChange = null,
    onComposerGlowChange = null,
    onComposerGlowReset = null,
    onNativeColorChange = null,
    onNativeResetColors = null,
    onNativeAction = null,
    onAccountsPageAction = null,
    refreshSingleAccountForAll = null,
    refreshAllThrottleMs = 0,
    refreshAllConcurrency = 4,
    onHostModalVisibilityChange = null,
    syncThemeTarget = null,
    onCheckUpdate = () => { },
    onApplyUpdate = () => { },
    onRestartHost = () => { },
    onVerifyRuntime = () => { },
    onOpenPluginPanel = () => { },
    onOpenProfileBilling = null,
    onOpenChat = null,
    isProfileHomeEnabled = null,
    onOpenReleasePage = () => { },
    onCopyDiagnostics = null,
    onHostPageActivated = null,
    onHostPageDeactivated = null,
    applyStaticTranslations = null
  } = deps;

  const NAV_ID = 'ag-cm-host-settings-nav';
  const NAV_COMPACT_ID = 'ag-cm-host-settings-compact-nav';
  const NAV_ACCOUNTS_ID = 'ag-cm-host-settings-accounts-nav';
  const NAV_MODELS_ID = 'ag-cm-host-settings-models-nav';
  const NAV_GLOW_ID = 'ag-cm-host-settings-glow-nav';
  const NAV_GROUP_HEADER_ID = 'ag-cm-host-settings-group-header';
  const NAV_GROUP_SECTION_ATTR = 'data-ag-hs-group-section';
  const NAV_GROUP_LIST_ATTR = 'data-ag-hs-group-list';
  const NAV_ICON_BRAND_SVG = '<svg class="ag-hs-nav-icon ag-hs-nav-icon-brand" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6.2" width="13.8" height="14.3" rx="3.4"/><path d="M8.8 6.2L9.5 4.1A2.8 2.8 0 0 1 13.0 2.3L19.0 4.2A2.8 2.8 0 0 1 20.8 7.7L19.0 13.6A2.8 2.8 0 0 1 16.3 15.5"/><path d="M6.0 11.6H12.8M6.0 15.4H9.5M11.5 15.4H12.8"/></svg>';
  const NAV_ICON_ACCOUNTS_SVG = '<svg class="ag-hs-nav-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="3"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16.2c.7-1.4 1.8-2.1 3.2-2.1s2.5.7 3.2 2.1M15 9.5h3.5M15 13.5h2.5"/></svg>';
  const NAV_ICON_MODELS_SVG = '<svg class="ag-hs-nav-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="8" width="15" height="11.2" rx="3.2"/><path d="M12 8V5.4"/><circle cx="12" cy="3.9" r="1.4"/><path d="M2.5 13.6h2M19.5 13.6h2M9.5 12.5v2.2M14.5 12.5v2.2"/></svg>';
  const NAV_ICON_COMPACT_SVG = '<svg class="ag-hs-nav-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8.5 4.8L12 12.6 3.5 7.8 12 3z"/><path d="M3.5 12.2L12 17l8.5-4.8M3.5 16.4L12 21.2l8.5-4.8"/></svg>';
  const NAV_ICON_GLOW_SVG = '<svg class="ag-hs-nav-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.2 6.3L20.5 11.5l-6.3 2.2L12 20l-2.2-6.3L3.5 11.5l6.3-2.2L12 3z"/></svg>';
  const NAV_WRAPPER_ATTR = 'data-ag-hs-nav-wrapper';
  const NAV_COMPACT_WRAPPER_ATTR = 'data-ag-hs-compact-nav-wrapper';
  const NAV_ACCOUNTS_WRAPPER_ATTR = 'data-ag-hs-accounts-nav-wrapper';
  const NAV_MODELS_WRAPPER_ATTR = 'data-ag-hs-models-nav-wrapper';
  const NAV_GLOW_WRAPPER_ATTR = 'data-ag-hs-glow-nav-wrapper';
  const NAV_USAGE_BILLING_WRAPPER_ATTR = 'data-ag-hs-usage-billing-nav-wrapper';
  const PAGE_USAGE_BILLING_ID = 'ag-cm-host-usage-billing-page';
  const NAV_USAGE_BILLING_ID = 'ag-cm-host-settings-usage-billing-nav';
  const NAV_ICON_USAGE_BILLING = '<svg class="ag-hs-nav-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19a10 10 0 1 1 16 0M13.5 10.5 19 5M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/></svg>';
  let billingNav = null, billingNavItemEl = null, billingPage = null, billingMount = null;
  let navGroupHeaderEl = null, navGroupSectionEl = null, navGroupListEl = null;
  let activeGroupHeaderSampleEl = null, activeGroupSectionSampleEl = null, activeGroupAnchorBtnEl = null;
  const PAGE_ID = 'ag-cm-host-settings-page';
  const PAGE_COMPACT_ID = 'ag-cm-host-compact-progress-page';
  const PAGE_ACCOUNTS_ID = 'ag-cm-host-accounts-page';
  const PAGE_MODELS_ID = 'ag-cm-host-models-page';
  const PAGE_GLOW_ID = 'ag-cm-host-composer-glow-page';
  const STYLE_ID = 'ag-cm-host-settings-styles';
  const HIDDEN_ATTR = 'data-ag-hs-hidden';
  const controllerToken = typeof Symbol === 'function' ? Symbol('ag-cm-host-settings-ctrl') : `ag_hs_${Date.now()}_${Math.random()}`;

  let disposed = false;
  let observer = null;
  let scanTimer = null;
  let syncRafId = 0;
  let pageEnterTimer = null;
  let lastEnteredPageKey = '';
  let lastStableMountSig = '';
  let lastMountedNativeActiveBtn = null;
  const perfStats = {
    fullScanCount: 0,
    fastShortCircuitCount: 0,
    rafBatchCount: 0,
    observerIgnoredOutsideCount: 0,
    minimizedSkipCount: 0,
    focusResumeSyncCount: 0
  };
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  let pendingMinimizedSync = false;
  let pendingRightPaneRescan = false;
  let windowFocusResumeHandler = null;
  let boundFocusResumeWin = null;
  let boundVisibilityResumeDoc = null;

  function resolveHostWindow() {
    if (typeof window !== 'undefined' && window) return window;
    if (typeof document !== 'undefined' && document?.defaultView) return document.defaultView;
    return null;
  }

  function isWindowMinimizedOffscreen(winObj = resolveHostWindow()) {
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

  function isHostWindowHiddenOrMinimized() {
    try {
      if (typeof document !== 'undefined' && (document.visibilityState === 'hidden' || document.hidden === true)) {
        return true;
      }
      return isWindowMinimizedOffscreen();
    } catch {
      return false;
    }
  }
  let activeModal = null;
  let activeSidebar = null;
  let activeNavList = null;
  let activeSplitRow = null;
  let activeContentPane = null;
  let navItemEl = null;
  let navButtonEl = null;
  let compactNavItemEl = null;
  let compactNavButtonEl = null;
  let accountsNavItemEl = null;
  let accountsNavButtonEl = null;
  let modelsNavItemEl = null;
  let modelsNavButtonEl = null;
  let glowNavItemEl = null;
  let glowNavButtonEl = null;
  let pageEl = null;
  let pageShadow = null;
  let compactPageEl = null;
  let compactPageShadow = null;
  let accountsPageEl = null;
  let accountsPageShadow = null;
  let modelsPageEl = null;
  let modelsPageShadow = null;
  let modelsPaneHome = null;
  let glowPageEl = null;
  let glowPageShadow = null;
  let hostSelected = false;
  let activeCustomPage = null;
  let activeSettingsView = 'hub';
  let activeSettingsSubpage = null;
  let lastReportedModalOpen = false;
  let savedHiddenNodes = [];
  let markedRightPaneAncestors = [];
  let hiddenRightOverlayScrollbars = [];
  let rightPaneResizeObserver = null;
  let rightPaneResizeListener = null;
  let rightPaneResizeDebounceTimer = null;
  let savedPageScrollTop = 0;
  let savedCompactPageScrollTop = 0;
  let savedAccountsPageScrollTop = 0;
  let savedModelsPageScrollTop = 0;
  let savedGlowPageScrollTop = 0;
  let savedNativePaneScrollTop = 0;
  let lastMountDiagnostic = 'not_mounted';
  let activeEnsureTimer = null;
  let activeLateEnsureTimer = null;
  let modalMissSinceTs = 0;
  let subpageRenderRaf = 0;
  const TRI_FORWARD_CLICK = false;
  let triGesture = null;
  let triLastTarget = null;
  let triEatUntil = 0;
  let triPassThroughBound = false;
  let themeFlipGuardUntil = 0;
  let themeFlipResume = null;
  let themeAttrObserver = null;
  let pendingOpenTimer = null;
  let pendingOpenSeq = 0;
  let searchActiveIndex = 0;
  let lastSearchQuery = '';
  let lastSearchLangSig = '';
  let lastSearchRenderSig = '';
  let lastSearchMatches = [];
  let searchSyncScheduled = false;
  let activeSearchInputEl = null;
  let activeSearchResultsEl = null;
  let fallbackSearchResultsEl = null;
  let searchFocusEl = null;
  let searchFocusTimer = null;
  let searchNavRetryTimer = null;
  let searchInputSyncTimer = null;
  let fastpickSyncTimer = null;
  let fastpickJumpTimer = null;
  let searchNavSeq = 0;
  let lastSearchNavEntryId = '';
  let lastSearchNavAtMs = 0;
  const boundNavContainers = typeof WeakSet === 'function' ? new WeakSet() : null;
  const boundSearchInputs = typeof WeakSet === 'function' ? new WeakSet() : null;
  const boundSearchResultsLists = typeof WeakSet === 'function' ? new WeakSet() : null;
  let questionNavSyncHandler = null;
  let questionNavStorageHandler = null;
  let configBackupImportedHandler = null;
  const remoteControlLocalCache = {
    remoteControlMcpEnabled: undefined,
    remoteControlAllowSwitch: undefined
  };

  function readQuestionNavCapsulePref() {
    try {
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      const saved = store && typeof store.getItem === 'function' ? store.getItem('ag_question_nav_capsule_enabled') : null;
      return saved !== 'false';
    } catch {
      return true;
    }
  }

  function formatLoopbackHostForUrl(rawHost) {
    const clean = String(rawHost == null ? '' : rawHost).trim();
    if (!clean) return '127.0.0.1';
    const unbracketed = clean.startsWith('[') && clean.endsWith(']') ? clean.slice(1, -1).trim() : clean;
    if (!unbracketed) return '127.0.0.1';
    return unbracketed.includes(':') ? `[${unbracketed}]` : unbracketed;
  }

  function resolveLiveSaveSettingsUrl(liveSession) {
    if (!liveSession || typeof liveSession !== 'object') return '';
    const portNum = Number(liveSession.port);
    const validPort = Number.isInteger(portNum) && portNum > 0 && portNum <= 65535 ? portNum : 0;
    const rawOrigin = typeof liveSession.origin === 'string' ? liveSession.origin.trim().replace(/\/+$/, '') : '';
    if (rawOrigin) {
      const bareIpv6OriginMatch = rawOrigin.match(/^(https?):\/\/(::1):(\d+)$/i);
      if (bareIpv6OriginMatch) {
        return `${bareIpv6OriginMatch[1].toLowerCase()}://[${bareIpv6OriginMatch[2]}]:${bareIpv6OriginMatch[3]}/save-settings`;
      }
      try {
        const parsed = new URL(rawOrigin);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          if (parsed.port) {
            return `${parsed.origin}/save-settings`;
          }
          if (validPort) {
            return `${parsed.protocol}//${formatLoopbackHostForUrl(parsed.hostname)}:${validPort}/save-settings`;
          }
          return `${parsed.origin}/save-settings`;
        }
      } catch { }
    }
    if (!validPort) return '';
    let rawHost = String(liveSession.host || liveSession.hostname || '').trim();
    if (!rawHost && typeof window !== 'undefined' && window.location && typeof window.location.hostname === 'string') {
      const pageHost = window.location.hostname.trim();
      if (pageHost === '::1' || pageHost === '[::1]' || pageHost === 'localhost' || pageHost === '127.0.0.1') {
        rawHost = pageHost;
      }
    }
    return `http://${formatLoopbackHostForUrl(rawHost || '127.0.0.1')}:${validPort}/save-settings`;
  }

  function persistQuestionNavCapsulePref(nextVal, persistOpts = {}) {
    const enabled = Boolean(nextVal);
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
        localStorage.setItem('ag_question_nav_capsule_enabled', enabled ? 'true' : 'false');
      }
    } catch { }
    if (persistOpts.emitEvent !== false) {
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          const CEvt = typeof window.CustomEvent === 'function' ? window.CustomEvent : (typeof CustomEvent === 'function' ? CustomEvent : null);
          const ev = CEvt
            ? new CEvt('ag:question-nav-capsule-toggle', { detail: { enabled, source: 'host-settings' } })
            : { type: 'ag:question-nav-capsule-toggle', detail: { enabled, source: 'host-settings' } };
          window.dispatchEvent(ev);
        }
      } catch { }
    }
    try {
      const payload = { questionNavCapsuleEnabled: enabled, uiPreferences: { questionNavCapsuleEnabled: enabled } };
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.saveSettings === 'function') {
        Promise.resolve(window.contextMeterAPI.saveSettings(payload)).catch(() => { });
      } else if (typeof window !== 'undefined' && window.__AGContextMeterLive?.token && typeof fetch === 'function') {
        const saveUrl = resolveLiveSaveSettingsUrl(window.__AGContextMeterLive);
        if (saveUrl) {
          fetch(saveUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-AG-Context-Token': String(window.__AGContextMeterLive.token)
            },
            body: JSON.stringify(payload)
          }).catch(() => { });
        }
      }
    } catch { }
  }

  function getBrandLabel() {
    const navTxt = t('hostSettings.navLabel');
    return (navTxt && navTxt !== 'hostSettings.navLabel') ? navTxt : 'Context Viewer';
  }

  function getModelsNavLabel() {
    const navTxt = t('modelsPage.navLabel');
    return (navTxt && navTxt !== 'modelsPage.navLabel') ? navTxt : 'Model Providers';
  }

  function getSettingsAriaLabel() {
    const ariaTxt = t('ns.settings.aria');
    return (ariaTxt && ariaTxt !== 'ns.settings.aria') ? ariaTxt : 'Context Viewer 设置';
  }

  const AC_UPGRADE_I18N = {
    refreshAll: { 'zh-CN': '刷新全部账号', 'zh-TW': '重新整理全部帳號', en: 'Refresh All Accounts' },
    refreshProgress: { 'zh-CN': '正在刷新 {done}/{total}', 'zh-TW': '正在重新整理 {done}/{total}', en: 'Refreshing {done}/{total}' },
    cancelRefresh: { 'zh-CN': '取消刷新', 'zh-TW': '取消重新整理', en: 'Cancel Refresh' },
    refreshAllDone: { 'zh-CN': '全部账号刷新完成 · 成功 {ok}/{total}', 'zh-TW': '全部帳號重新整理完成 · 成功 {ok}/{total}', en: 'All accounts refreshed · {ok}/{total} succeeded' },
    refreshAllPartial: { 'zh-CN': '刷新完成 · 成功 {ok} · 失败 {fail} · 已保留旧快照 · {reason}', 'zh-TW': '重新整理完成 · 成功 {ok} · 失敗 {fail} · 已保留舊快照 · {reason}', en: 'Refresh finished · {ok} ok · {fail} failed · Kept prior snapshot · {reason}' },
    refreshAllCancelled: { 'zh-CN': '已取消批量刷新 · 已完成 {done}/{total}', 'zh-TW': '已取消批次重新整理 · 已完成 {done}/{total}', en: 'Batch refresh cancelled · Completed {done}/{total}' },
    refreshAllEmpty: { 'zh-CN': '暂无可刷新的已登记账号', 'zh-TW': '暫無可重新整理的已登記帳號', en: 'No registered accounts available to refresh' },
    noRefreshCred: { 'zh-CN': '缺少可刷新凭据', 'zh-TW': '缺少可重新整理憑據', en: 'Missing refresh credential' },
    switchBestBtn: { 'zh-CN': '切换到余量充足账号', 'zh-TW': '切換至餘量充足帳號', en: 'Switch to Highest Quota' },
    switchBestAlready: { 'zh-CN': '当前账号已是余量最高账号', 'zh-TW': '目前帳號已是餘量最高帳號', en: 'Current account already has the highest quota' },
    switchBestNone: { 'zh-CN': '暂无可切换的余量充足账号', 'zh-TW': '暫無可切換的餘量充足帳號', en: 'No eligible account available to switch' },
    switchBestTrigger: { 'zh-CN': '正在切换至余量充足账号 {target} · 可用度 {score}%', 'zh-TW': '正在切換至餘量充足帳號 {target} · 可用度 {score}%', en: 'Switching to {target} · Availability {score}%' },
    autoSwitchToggleTitle: { 'zh-CN': '自动切号规则总开关', 'zh-TW': '自動切號規則總開關', en: 'Auto Switch Rule Master Toggle' },
    autoSwitchToggleDesc: { 'zh-CN': '开启后按下方监控额度与阈值条件监控并在保存后生效', 'zh-TW': '開啟後依下方監控額度與閾值條件監控並在儲存後生效', en: 'Monitor the selected quota target and threshold after saving' }
  };

  const refreshAllState = {
    running: false,
    cancelled: false,
    spinning: false,
    refreshDone: false,
    startedAtMs: 0,
    seq: 0,
    done: 0,
    total: 0,
    okCount: 0,
    failCount: 0,
    currentEmail: '',
    errors: [],
    waitTimer: null,
    waitResolve: null,
    spinHoldTimer: null,
    doneTimer: null,
    staggerWaiters: new Set()
  };
  let switchBestInFlight = false;
  let switchBestTimer = null;
  const pageRenderedLangMap = typeof WeakMap === 'function' ? new WeakMap() : null;
  const dirtyHiddenPages = new Set();

  function setTextIfChanged(node, value) {
    if (!node) return false;
    const next = String(value ?? '');
    if (node.textContent === next) return false;
    node.textContent = next;
    return true;
  }

  function setAttrIfChanged(node, attr, value) {
    if (!node || typeof node.setAttribute !== 'function') return false;
    const next = String(value);
    if (node.getAttribute?.(attr) === next) return false;
    node.setAttribute(attr, next);
    return true;
  }

  function updateNavButtonLabel(btn, nextLabel) {
    if (!btn) return false;
    const lbl = btn.querySelector?.('.ag-hs-nav-label');
    return setTextIfChanged(lbl, nextLabel);
  }

  function initNavButtonStructure(btn, iconSvg, labelText) {
    if (!btn) return btn;
    const existingLabel = btn.querySelector?.('.ag-hs-nav-label');
    if (existingLabel) {
      setTextIfChanged(existingLabel, labelText);
      return btn;
    }
    btn.innerHTML = `${iconSvg}<span class="ag-hs-nav-label" style="pointer-events:none"></span>`;
    updateNavButtonLabel(btn, labelText);
    return btn;
  }

  function applyStaticTranslationsOncePerLang(rootNode, langKey) {
    if (!rootNode || typeof applyStaticTranslations !== 'function') return;
    const sig = String(langKey || 'zh-CN');
    const prev = pageRenderedLangMap ? pageRenderedLangMap.get(rootNode) : rootNode.__agLastStaticI18nLang;
    if (prev === sig) return;
    if (pageRenderedLangMap) pageRenderedLangMap.set(rootNode, sig);
    else rootNode.__agLastStaticI18nLang = sig;
    try { applyStaticTranslations(rootNode); } catch { }
  }

  function detectAccountsUpgradeLang() {
    try {
      const snap = typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : null;
      const rootSnap = typeof getSnapshot === 'function' ? getSnapshot() : null;
      const rawLang = String(snap?.lang || rootSnap?.lang || (typeof document !== 'undefined' ? document.documentElement?.lang : '') || '').trim();
      if (rawLang && typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
        return globalThis.__AG_NORMALIZE_PANEL_LANG__(rawLang);
      }
      const low = rawLang.toLowerCase();
      if (low.includes('zh-tw') || low.includes('zh-hk') || low.includes('hant')) return 'zh-TW';
      if (low.startsWith('en')) return 'en';
      if (low.startsWith('zh')) return 'zh-CN';
      const navLbl = String(t('accountsPage.navLabel') || '');
      if (navLbl.includes('帳號') || navLbl.includes('額度')) return 'zh-TW';
      if (/^[A-Za-z0-9\s&/.-]+$/.test(navLbl) && navLbl && navLbl !== 'accountsPage.navLabel') return 'en';
    } catch { }
    return 'zh-CN';
  }

  function tu(key, vars = null) {
    const entry = AC_UPGRADE_I18N[key];
    if (!entry) return key;
    const lang = detectAccountsUpgradeLang();
    const mappedVars = vars && typeof vars === 'object' ? { ...vars } : null;
    if (mappedVars) {
      if (mappedVars.failed === undefined && mappedVars.fail !== undefined) mappedVars.failed = mappedVars.fail;
      if (mappedVars.total === undefined && mappedVars.ok !== undefined && mappedVars.failed !== undefined) {
        mappedVars.total = Number(mappedVars.ok || 0) + Number(mappedVars.failed || 0);
      }
      if (mappedVars.email === undefined && mappedVars.target !== undefined) mappedVars.email = mappedVars.target;
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {
      const i18nKey = `acUpgrade.${key}`;
      const hit = globalThis.__AG_T_FOR_LANG__(lang, i18nKey, mappedVars);
      if (hit && hit !== i18nKey) return String(hit);
    }
    let str = '';
    if (lang === 'zh-CN' || lang === 'zh-TW' || lang === 'en') {
      str = entry[lang] || entry.en || entry['zh-CN'] || key;
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function') {
      str = globalThis.__AG_TR__(lang, entry['zh-CN'], entry['zh-TW'], entry.en, mappedVars);
      return str;
    } else {
      str = entry.en || entry['zh-CN'] || key;
    }
    if (mappedVars) {
      for (const [k, v] of Object.entries(mappedVars)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
      }
    }
    return str;
  }

  function syncPluginPageDir(rootNode, langCode) {
    if (!rootNode) return;
    const isRtl = typeof globalThis !== 'undefined' && typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
      ? Boolean(globalThis.__AG_IS_RTL_PANEL_LANG__(langCode))
      : String(langCode || '').toLowerCase().startsWith('ar');
    const dir = isRtl ? 'rtl' : 'ltr';
    const sec = typeof rootNode.querySelector === 'function' ? rootNode.querySelector('.ag-ns-page') : null;
    if (sec && typeof sec.setAttribute === 'function') {
      sec.setAttribute('dir', dir);
      sec.setAttribute('data-panel-lang', String(langCode || 'zh-CN'));
    }
  }

  function buildAccountsUpgradeExtraCss() {
    return `
      .ag-ac-pill-btn {
        border-radius: 999px !important;
        padding-left: 12px !important;
        padding-right: 12px !important;
        gap: 6px;
        transition: background-color 160ms ease, border-color 160ms ease, transform 140ms ease, opacity 140ms ease;
      }
      .ag-ac-refresh-progress-btn.is-running,
      .ag-ac-refresh-progress-btn.is-spinning {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 48%, transparent) !important;
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent) !important;
      }
      .ag-ac-refresh-progress-btn.is-running svg,
      .ag-ac-refresh-progress-btn.is-spinning svg {
        animation: ag-ac-pill-spin 1.1s linear infinite;
        will-change: transform;
      }
      .ag-ac-refresh-progress-btn.is-refresh-done {
        border-color: color-mix(in srgb, #10b981 52%, transparent) !important;
        background: color-mix(in srgb, #10b981 16%, transparent) !important;
        color: #10b981 !important;
      }
      @keyframes ag-ac-pill-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-ac-refresh-progress-btn.is-running svg,
        .ag-ac-refresh-progress-btn.is-spinning svg {
          animation: none !important;
        }
      }
      .ag-ac-cancel-pill {
        border-radius: 999px !important;
        padding: 5px 10px !important;
        font-size: 11.5px !important;
        border-color: color-mix(in srgb, #ef4444 38%, transparent) !important;
        color: #ef4444 !important;
      }
      .ag-ac-switch-best-btn {
        border-radius: 999px !important;
        border-color: color-mix(in srgb, #10b981 42%, transparent) !important;
        background: color-mix(in srgb, #10b981 12%, transparent) !important;
      }
      .ag-ac-switch-best-btn:hover:not(:disabled) {
        background: color-mix(in srgb, #10b981 20%, transparent) !important;
      }
      .ag-ac-autoswitch-toggle {
        appearance: none;
        -webkit-appearance: none;
        position: relative;
        display: inline-block;
        width: 36px;
        height: 20px;
        min-width: 36px;
        min-height: 20px;
        margin: 0;
        padding: 0;
        border-radius: 999px;
        border: 0;
        box-shadow: inset 0 0 0 1px var(--ag-ns-switch-off-border, rgba(255, 255, 255, 0.16));
        background: var(--ag-ns-switch-off, rgba(255, 255, 255, 0.14));
        cursor: pointer;
        vertical-align: middle;
        transition: background-color 160ms ease, box-shadow 160ms ease;
      }
      .ag-ac-autoswitch-toggle::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.26);
        transform: translate3d(0, 0, 0);
        transition: transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .ag-ac-autoswitch-toggle:checked {
        background: var(--ag-ns-switch-on, var(--ag-host-accent, var(--primary, #3274f6)));
        box-shadow: none;
      }
      .ag-ac-autoswitch-toggle:checked::after {
        transform: translate3d(16px, 0, 0);
      }
    `;
  }

  function showAccountsLocalToast(root, message, tone = 'info') {
    if (!root || !message) return;
    const toast = (typeof root.getElementById === 'function' ? root.getElementById('ag-ac-toast') : null)
      || root.querySelector?.('#ag-ac-toast');
    if (toast) {
      toast.textContent = String(message);
      toast.hidden = false;
      if (toast._agAcLocalToastTimer) clearTimeout(toast._agAcLocalToastTimer);
      toast._agAcLocalToastTimer = setTimeout(() => {
        toast.hidden = true;
      }, 3600);
    }
    const fb = (typeof root.getElementById === 'function' ? root.getElementById('ag-ac-feedback') : null)
      || root.querySelector?.('#ag-ac-feedback');
    if (fb && (tone === 'error' || tone === 'success')) {
      fb.textContent = String(message);
      fb.hidden = false;
      fb.className = 'ag-ns-note-box' + (tone === 'error' ? ' is-error' : '');
    }
  }

  function computeBalancedQuotaScore(acc) {
    if (!acc || acc.suspended) return { score: -1, valid: false, detail: null };
    const pools = Array.isArray(acc.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    if (!pools.length) return { score: -1, valid: false, detail: null };

    const pickBucketPct = (pool, targetWin) => {
      if (!pool || pool.noPermission) return null;
      const bkts = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
      const hit = bkts.find((b) => {
        const wk = String(b.windowKey || '').toLowerCase();
        const ws = String(b.windowShort || '').toLowerCase();
        const bid = String(b.bucketId || '').toLowerCase();
        if (targetWin === '5h') return wk === '5h' || ws === '5h' || bid.includes('5h') || bid.includes('hour');
        return wk === 'weekly' || ws === '7d' || bid.includes('week') || bid.includes('7d');
      }) || null;
      const frac = hit ? hit.remainingFraction : null;
      if (frac !== null && frac !== undefined && Number.isFinite(Number(frac))) {
        return Math.max(0, Math.min(100, Number(frac) * 100));
      }
      return null;
    };

    const scorePool = (pool) => {
      if (!pool || pool.noPermission) return null;
      const p5 = pickBucketPct(pool, '5h');
      const p7 = pickBucketPct(pool, 'weekly');
      if (p5 !== null && p7 !== null) {
        const bottleneckPenalty = Math.min(p5, p7) <= 5 ? 30 : 0;
        return Math.max(0, 0.55 * p5 + 0.45 * p7 - bottleneckPenalty);
      }
      if (p5 !== null) return p5;
      if (p7 !== null) return p7;
      if (pool.remainingFraction !== null && pool.remainingFraction !== undefined && Number.isFinite(Number(pool.remainingFraction))) {
        return Math.max(0, Math.min(100, Number(pool.remainingFraction) * 100));
      }
      return null;
    };

    const isPoolDepleted = (pool, computedScore) => {
      if (!pool || pool.noPermission) return false;
      const p5 = pickBucketPct(pool, '5h');
      const p7 = pickBucketPct(pool, 'weekly');
      if (p5 !== null && p5 <= 0) return true;
      if (p7 !== null && p7 <= 0) return true;
      if (p5 === null && p7 === null && pool.remainingFraction !== null && pool.remainingFraction !== undefined && Number.isFinite(Number(pool.remainingFraction))) {
        return Number(pool.remainingFraction) <= 0;
      }
      return computedScore !== null && computedScore <= 0;
    };

    const gemPool = pools.find((p) => p.poolKey === 'shared_gemini_main') || null;
    const heliumPool = pools.find((p) => p.poolKey === 'shared_gemini_helium') || null;
    const carbonPool = pools.find((p) => p.poolKey === 'shared_gemini_carbon') || null;
    const p3Pool = pools.find((p) => p.poolKey === 'shared_3p_pool') || null;
    const gemScore = scorePool(gemPool);
    const heliumScore = scorePool(heliumPool);
    const carbonScore = scorePool(carbonPool);
    const p3Score = scorePool(p3Pool);

    const corePoolEntries = [
      { key: 'shared_gemini_main', pool: gemPool, score: gemScore, weight: 1.0 },
      { key: 'shared_gemini_helium', pool: heliumPool, score: heliumScore, weight: 0.95 },
      { key: 'shared_gemini_carbon', pool: carbonPool, score: carbonScore, weight: 0.9 },
      { key: 'shared_3p_pool', pool: p3Pool, score: p3Score, weight: 0.85 }
    ];

    let weightedSum = 0;
    let weightTotal = 0;
    const depletedCorePools = [];
    for (const entry of corePoolEntries) {
      if (entry.score !== null) {
        weightedSum += entry.score * entry.weight;
        weightTotal += entry.weight;
        if (isPoolDepleted(entry.pool, entry.score)) {
          depletedCorePools.push(entry.key);
        }
      }
    }
    if (weightTotal === 0) {
      let bestFallback = -1;
      for (const pl of pools) {
        const s = scorePool(pl);
        if (s !== null && s > bestFallback) bestFallback = s;
      }
      if (bestFallback < 0) return { score: -1, valid: false, detail: null };
      return { score: Math.round(bestFallback), valid: true, detail: { fallback: bestFallback } };
    }
    const baseScore = weightedSum / weightTotal;
    const finalScore = depletedCorePools.length > 0
      ? Math.max(0, baseScore * Math.pow(0.55, depletedCorePools.length) - depletedCorePools.length * 10)
      : baseScore;
    return {
      score: Math.round(finalScore),
      rawScore: finalScore,
      valid: true,
      detail: { gemScore, heliumScore, carbonScore, p3Score, depletedCorePools }
    };
  }

  function pickBestQuotaAccount(accounts = []) {
    const list = Array.isArray(accounts) ? accounts.filter(Boolean) : [];
    const activeAcc = list.find((a) => Boolean(a.isActive)) || null;
    let bestOverall = null;
    let bestOverallScore = -1;
    let bestSwitchable = null;
    let bestSwitchableScore = -1;
    let activeScore = -1;

    for (const acc of list) {
      if (acc.suspended) continue;
      const scored = computeBalancedQuotaScore(acc);
      if (!scored.valid) continue;
      const val = scored.rawScore ?? scored.score;
      if (acc.isActive) activeScore = val;
      if (val > bestOverallScore) {
        bestOverallScore = val;
        bestOverall = { acc, score: scored.score, rawScore: val };
      }
      const canSwitch = !acc.isActive && acc.hasRefreshToken !== false && !acc.authInvalid;
      if (canSwitch && val > bestSwitchableScore) {
        bestSwitchableScore = val;
        bestSwitchable = { acc, score: scored.score, rawScore: val };
      }
    }

    return { activeAcc, activeScore, bestOverall, bestSwitchable };
  }

  function sleepAbortable(ms) {
    const delay = Math.max(0, Number(ms) || 0);
    if (delay <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      refreshAllState.waitResolve = resolve;
      refreshAllState.waitTimer = setTimeout(() => {
        refreshAllState.waitTimer = null;
        refreshAllState.waitResolve = null;
        resolve();
      }, delay);
    });
  }

  function clearRefreshAllAnimTimers() {
    if (refreshAllState.spinHoldTimer) {
      clearTimeout(refreshAllState.spinHoldTimer);
      refreshAllState.spinHoldTimer = null;
    }
    if (refreshAllState.doneTimer) {
      clearTimeout(refreshAllState.doneTimer);
      refreshAllState.doneTimer = null;
    }
  }

  function clearRefreshAllStaggerWaiters() {
    for (const waiter of Array.from(refreshAllState.staggerWaiters)) {
      try { clearTimeout(waiter.timer); } catch { }
      refreshAllState.staggerWaiters.delete(waiter);
      try { waiter.resolve(); } catch { }
    }
  }

  function sleepWorkerStagger(ms) {
    const delay = Math.max(0, Number(ms) || 0);
    if (delay <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = { timer: null, resolve };
      waiter.timer = setTimeout(() => {
        refreshAllState.staggerWaiters.delete(waiter);
        resolve();
      }, delay);
      refreshAllState.staggerWaiters.add(waiter);
    });
  }

  function findAccountsRefreshAllButton(acRoot) {
    if (!acRoot) return null;
    const findNode = (id) => (typeof acRoot.getElementById === 'function' ? acRoot.getElementById(id) : null) || acRoot.querySelector?.(`#${id}`);
    return findNode('ag-ac-btn-refresh-all') || findNode('ag-ac-btn-refresh') || null;
  }

  function isReducedMotionPreferred() {
    try {
      const hostWin = resolveHostWindow();
      return Boolean(hostWin && typeof hostWin.matchMedia === 'function' && hostWin.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      return false;
    }
  }

  function cancelRefreshAllAccounts() {
    if (!refreshAllState.running) return false;
    refreshAllState.cancelled = true;
    refreshAllState.spinning = false;
    refreshAllState.refreshDone = false;
    clearRefreshAllAnimTimers();
    clearRefreshAllStaggerWaiters();
    if (refreshAllState.waitTimer) {
      clearTimeout(refreshAllState.waitTimer);
      refreshAllState.waitTimer = null;
    }
    if (typeof refreshAllState.waitResolve === 'function') {
      const r = refreshAllState.waitResolve;
      refreshAllState.waitResolve = null;
      try { r(); } catch { }
    }
    const acRoot = accountsPageShadow || accountsPageEl;
    if (acRoot && typeof abortAllAccountQuotaRefreshMotions === 'function') {
      try { abortAllAccountQuotaRefreshMotions(acRoot); } catch { }
    }
    syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : null);
    return true;
  }

  function syncAccountsTopPillButtons(acRoot, acData) {
    if (!acRoot) return;
    const findNode = (id) => (typeof acRoot.getElementById === 'function' ? acRoot.getElementById(id) : null) || acRoot.querySelector?.(`#${id}`);
    const rfBtn = findAccountsRefreshAllButton(acRoot);
    if (rfBtn) {
      rfBtn.classList?.add?.('ag-ac-pill-btn', 'ag-ac-refresh-progress-btn');
      const isSpinActive = Boolean(refreshAllState.running || refreshAllState.spinning);
      const isDoneActive = Boolean(!isSpinActive && refreshAllState.refreshDone);
      rfBtn.classList?.toggle?.('is-running', Boolean(refreshAllState.running));
      rfBtn.classList?.toggle?.('is-spinning', isSpinActive);
      rfBtn.classList?.toggle?.('is-refresh-done', isDoneActive);
      if (isSpinActive) setAttrIfChanged(rfBtn, 'data-ag-ac-batch-spinning', 'true');
      else rfBtn.removeAttribute?.('data-ag-ac-batch-spinning');
      setAttrIfChanged(rfBtn, 'aria-busy', isSpinActive);
      const lblSpan = rfBtn.querySelector?.('span');
      if (lblSpan) {
        lblSpan.removeAttribute?.('data-i18n');
        const nextRfTxt = refreshAllState.running
          ? tu('refreshProgress', { done: Math.min(refreshAllState.total, refreshAllState.done + 1), total: refreshAllState.total })
          : tu('refreshAll');
        setTextIfChanged(lblSpan, nextRfTxt);
      }
      const nextRfTitle = refreshAllState.running ? tu('cancelRefresh') : tu('refreshAll');
      if (rfBtn.title !== nextRfTitle) rfBtn.title = nextRfTitle;
    }
    const cancelBtn = findNode('ag-ac-btn-refresh-cancel');
    if (cancelBtn) {
      cancelBtn.hidden = !refreshAllState.running;
      if (cancelBtn.style) cancelBtn.style.display = refreshAllState.running ? 'inline-flex' : 'none';
      setTextIfChanged(cancelBtn, tu('cancelRefresh'));
    }
    const bestBtn = findNode('ag-ac-btn-switch-best');
    if (bestBtn) {
      const bestSpan = bestBtn.querySelector?.('.ag-ac-switch-best-lbl');
      const nextBestTxt = tu('switchBestBtn');
      setTextIfChanged(bestSpan, nextBestTxt);
      if (bestBtn.title !== nextBestTxt) bestBtn.title = nextBestTxt;
      bestBtn.disabled = Boolean(acData?.busy || refreshAllState.running || switchBestInFlight);
      setAttrIfChanged(bestBtn, 'aria-busy', Boolean(switchBestInFlight));
    }
  }

  function ensureAutoSwitchMasterToggle(acRoot, acData) {
    if (!acRoot) return;
    const findNode = (id) => (typeof acRoot.getElementById === 'function' ? acRoot.getElementById(id) : null) || acRoot.querySelector?.(`#${id}`);
    const secEl = findNode('ag-ns-sec-accounts');
    if (!secEl) return;
    const bodyEl = secEl.querySelector?.('.ag-ac-details-body');
    if (!bodyEl) return;
    const existingRows = typeof acRoot.querySelectorAll === 'function'
      ? Array.from(acRoot.querySelectorAll('#ag-ns-row-autoSwitchEnabled') || [])
      : [];
    for (let rIdx = 1; rIdx < existingRows.length; rIdx++) {
      try { existingRows[rIdx].remove?.(); } catch { }
    }
    let chk = findNode('ag-ns-chk-autoSwitchEnabled');
    if (!chk && existingRows.length === 0 && typeof document !== 'undefined') {
      const row = document.createElement('div');
      row.className = 'ag-ns-row';
      row.id = 'ag-ns-row-autoSwitchEnabled';
      row.innerHTML = `
        <div class="ag-ns-row-text">
          <div id="ag-ns-lbl-autoSwitchEnabled-title" class="ag-ns-row-title">${tu('autoSwitchToggleTitle')}</div>
          <div id="ag-ns-lbl-autoSwitchEnabled-desc" class="ag-ns-row-desc">${tu('autoSwitchToggleDesc')}</div>
        </div>
        <div class="ag-ns-control">
          <input type="checkbox" id="ag-ns-chk-autoSwitchEnabled" class="ag-ac-autoswitch-toggle" />
        </div>
      `;
      if (bodyEl.firstElementChild) bodyEl.insertBefore(row, bodyEl.firstElementChild);
      else bodyEl.appendChild(row);
      chk = findNode('ag-ns-chk-autoSwitchEnabled');
      if (chk && !chk.__agHsAutoSwitchBound) {
        chk.__agHsAutoSwitchBound = true;
        chk.addEventListener?.('change', () => {
          if (typeof onNativeSettingChange === 'function') {
            onNativeSettingChange('autoSwitchEnabled', Boolean(chk.checked), { sourceEl: chk });
          }
        });
      }
    }
    const titleEl = findNode('ag-ns-lbl-autoSwitchEnabled-title');
    const descEl = findNode('ag-ns-lbl-autoSwitchEnabled-desc');
    setTextIfChanged(titleEl, tu('autoSwitchToggleTitle'));
    setTextIfChanged(descEl, tu('autoSwitchToggleDesc'));
    if (chk && acRoot.activeElement !== chk) {
      const enabledVal = acData?.rules?.autoSwitchEnabled ?? acData?.autoSwitch?.enabled;
      if (enabledVal !== undefined) chk.checked = Boolean(enabledVal);
    }
  }

  function enhanceAccountsPageToolbar(acRoot) {
    if (!acRoot || typeof document === 'undefined') return;
    const findNode = (id) => (typeof acRoot.getElementById === 'function' ? acRoot.getElementById(id) : null) || acRoot.querySelector?.(`#${id}`);
    const rfBtn = findAccountsRefreshAllButton(acRoot);
    if (rfBtn && !rfBtn.__agHsUpgraded) {
      rfBtn.__agHsUpgraded = true;
      rfBtn.setAttribute?.('data-ag-ac-action', 'refreshAll');
      const lblSpan = rfBtn.querySelector?.('span');
      if (lblSpan) {
        lblSpan.removeAttribute?.('data-i18n');
        lblSpan.textContent = tu('refreshAll');
      }
      const parent = rfBtn.parentElement;
      if (parent && !findNode('ag-ac-btn-refresh-cancel')) {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.id = 'ag-ac-btn-refresh-cancel';
        cancelBtn.className = 'ag-ns-btn ag-ac-cancel-pill';
        cancelBtn.hidden = true;
        if (cancelBtn.style) cancelBtn.style.display = 'none';
        cancelBtn.textContent = tu('cancelRefresh');
        cancelBtn.addEventListener?.('click', (e) => {
          e?.stopPropagation?.();
          cancelRefreshAllAccounts();
        });
        if (typeof rfBtn.after === 'function') rfBtn.after(cancelBtn);
        else parent.appendChild(cancelBtn);
      }
      if (parent && !findNode('ag-ac-btn-switch-best')) {
        const bestBtn = document.createElement('button');
        bestBtn.type = 'button';
        bestBtn.id = 'ag-ac-btn-switch-best';
        bestBtn.className = 'ag-ns-btn ag-ac-pill-btn ag-ac-switch-best-btn';
        bestBtn.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.2 1.8 3.6 9h4.2l-.9 5.2L12.4 7H8.2l1-5.2Z"/></svg><span class="ag-ac-switch-best-lbl">${tu('switchBestBtn')}</span>`;
        bestBtn.addEventListener?.('click', (e) => {
          e?.stopPropagation?.();
          void switchToBestQuotaAccount();
        });
        const anchorNode = findNode('ag-ac-btn-refresh-cancel') || rfBtn;
        if (typeof anchorNode.after === 'function') anchorNode.after(bestBtn);
        else parent.appendChild(bestBtn);
      }
    }
    syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : null);
  }

  async function refreshAllAccounts() {
    const acRoot = accountsPageShadow || accountsPageEl;
    if (refreshAllState.running) {
      cancelRefreshAllAccounts();
      return { ok: false, cancelled: true };
    }
    const snap = typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : null;
    const allAccounts = Array.isArray(snap?.accounts) ? snap.accounts.filter((a) => a && a.email && !a.suspended) : [];
    if (!allAccounts.length) {
      showAccountsLocalToast(acRoot, tu('refreshAllEmpty'), 'info');
      return { ok: false, empty: true, total: 0, okCount: 0, failCount: 0 };
    }
    const ordered = [
      ...allAccounts.filter((a) => Boolean(a.isActive)),
      ...allAccounts.filter((a) => !a.isActive)
    ];

    const mySeq = ++refreshAllState.seq;
    clearRefreshAllAnimTimers();
    clearRefreshAllStaggerWaiters();
    refreshAllState.running = true;
    refreshAllState.cancelled = false;
    refreshAllState.spinning = true;
    refreshAllState.refreshDone = false;
    refreshAllState.startedAtMs = Date.now();
    refreshAllState.done = 0;
    refreshAllState.total = ordered.length;
    refreshAllState.okCount = 0;
    refreshAllState.failCount = 0;
    refreshAllState.currentEmail = '';
    refreshAllState.errors = [];
    syncAccountsTopPillButtons(acRoot, snap);

    const hasRefreshHook = typeof refreshSingleAccountForAll === 'function';
    const ipcAccountsAction = typeof window !== 'undefined'
      && typeof window?.contextMeterAPI?.accountsAction === 'function'
      ? (payload) => window.contextMeterAPI.accountsAction(payload)
      : null;
    const usesSerializedMainActionFallback = !hasRefreshHook
      && !ipcAccountsAction
      && typeof onAccountsPageAction === 'function';
    const rawConcurrency = Number(refreshAllConcurrency);
    const configuredWorkerLimit = Number.isFinite(rawConcurrency) && rawConcurrency >= 1
      ? Math.min(5, Math.floor(rawConcurrency))
      : 4;
    const workerLimit = usesSerializedMainActionFallback ? 1 : configuredWorkerLimit;
    const workerCount = Math.min(ordered.length, Math.max(1, workerLimit));
    const hasExplicitThrottleOpt = Object.prototype.hasOwnProperty.call(deps || {}, 'refreshAllThrottleMs')
      && deps.refreshAllThrottleMs !== undefined
      && deps.refreshAllThrottleMs !== null;
    const rawThrottleMs = hasExplicitThrottleOpt ? Number(refreshAllThrottleMs) : NaN;
    const isExplicitZeroThrottle = hasExplicitThrottleOpt && rawThrottleMs === 0;
    const hasDomRuntime = typeof document !== 'undefined';
    const staggerUnitMs = hasExplicitThrottleOpt && Number.isFinite(rawThrottleMs) && rawThrottleMs > 0
      ? rawThrottleMs
      : 80;
    const errorSlots = new Array(ordered.length).fill(null);
    let nextIndex = 0;

    try {
      const runWorker = async (workerIdx) => {
        if (workerIdx > 0 && workerCount > 1) {
          if (isExplicitZeroThrottle) {
            const staggerDelayMs = Math.min(20, workerIdx * 5);
            if (staggerDelayMs > 0) await sleepWorkerStagger(staggerDelayMs);
          } else if (hasExplicitThrottleOpt || hasDomRuntime) {
            const staggerDelayMs = workerIdx * staggerUnitMs;
            if (staggerDelayMs > 0) await sleepWorkerStagger(staggerDelayMs);
          } else {
            for (let tick = 0; tick < workerIdx; tick++) {
              await Promise.resolve();
            }
          }
        }
        while (true) {
          if (disposed || refreshAllState.cancelled || refreshAllState.seq !== mySeq) break;
          const idx = nextIndex++;
          if (idx >= ordered.length) break;
          const acc = ordered[idx];
          refreshAllState.currentEmail = acc.email;
          syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);

          const canRefresh = Boolean(acc.isActive || acc.hasRefreshToken);
          if (!canRefresh) {
            refreshAllState.failCount += 1;
            errorSlots[idx] = { email: acc.email, error: tu('noRefreshCred') };
            refreshAllState.errors = errorSlots.filter(Boolean);
            refreshAllState.done += 1;
            syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
            continue;
          }

          if (!usesSerializedMainActionFallback && acRoot && typeof beginAccountQuotaRefreshMotion === 'function') {
            try { beginAccountQuotaRefreshMotion(acRoot, acc.email); } catch { }
          }

          let res = null;
          let usedMainAction = false;
          try {
            if (hasRefreshHook) {
              res = await refreshSingleAccountForAll(acc);
            } else if (ipcAccountsAction) {
              res = await ipcAccountsAction({
                action: 'refresh_quota',
                email: acc.email,
                force: true,
                manual: true
              });
            } else if (usesSerializedMainActionFallback) {
              usedMainAction = true;
              const ret = onAccountsPageAction('refreshAccount', {
                email: acc.email,
                isActive: Boolean(acc.isActive),
                hasRefreshToken: Boolean(acc.hasRefreshToken)
              });
              if (ret && typeof ret.then === 'function') {
                res = await ret;
              } else {
                res = { ok: true };
              }
            } else {
              res = { ok: false, error: 'refresh_unavailable' };
            }
          } catch (err) {
            res = { ok: false, error: err?.message || String(err || 'refresh_error') };
          }

          if (refreshAllState.seq !== mySeq) break;

          const isOk = Boolean(res && res.ok !== false);
          if (isOk) {
            refreshAllState.okCount += 1;
          } else {
            refreshAllState.failCount += 1;
            errorSlots[idx] = {
              email: acc.email,
              error: String(res?.error || res?.message || 'refresh_failed')
            };
            refreshAllState.errors = errorSlots.filter(Boolean);
          }

          if (!refreshAllState.cancelled && !disposed && !usedMainAction && acRoot && typeof completeAccountQuotaRefreshMotion === 'function') {
            const latestSnap = typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap;
            try {
              completeAccountQuotaRefreshMotion(acRoot, acc.email, {
                ok: isOk,
                data: latestSnap
              });
            } catch { }
          }

          refreshAllState.done += 1;
          syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
        }
      };

      await Promise.all(Array.from({ length: workerCount }, (_, workerIdx) => runWorker(workerIdx)));
    } finally {
      clearRefreshAllStaggerWaiters();
      const wasCancelled = Boolean(refreshAllState.cancelled);
      const summary = {
        ok: !wasCancelled && refreshAllState.failCount === 0,
        partialOk: !wasCancelled && refreshAllState.okCount > 0 && refreshAllState.failCount > 0,
        cancelled: wasCancelled,
        done: refreshAllState.done,
        total: refreshAllState.total,
        okCount: refreshAllState.okCount,
        failCount: refreshAllState.failCount,
        errors: refreshAllState.errors.slice()
      };
      refreshAllState.running = false;
      refreshAllState.currentEmail = '';

      const rfBtnNow = findAccountsRefreshAllButton(acRoot);
      const finishToDoneAndReset = () => {
        if (disposed || refreshAllState.seq !== mySeq || refreshAllState.running) return;
        refreshAllState.spinning = false;
        refreshAllState.refreshDone = true;
        syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
        refreshAllState.doneTimer = setTimeout(() => {
          refreshAllState.doneTimer = null;
          if (disposed || refreshAllState.seq !== mySeq || refreshAllState.running) return;
          refreshAllState.refreshDone = false;
          syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
        }, 400);
      };

      if (wasCancelled || disposed || !rfBtnNow) {
        clearRefreshAllAnimTimers();
        refreshAllState.spinning = false;
        refreshAllState.refreshDone = false;
        syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
      } else {
        const elapsedMs = Math.max(0, Date.now() - (refreshAllState.startedAtMs || 0));
        const minSpinRemainMs = isReducedMotionPreferred() ? 0 : Math.max(0, 500 - elapsedMs);
        if (minSpinRemainMs > 0) {
          refreshAllState.spinning = true;
          refreshAllState.refreshDone = false;
          syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
          refreshAllState.spinHoldTimer = setTimeout(() => {
            refreshAllState.spinHoldTimer = null;
            finishToDoneAndReset();
          }, minSpinRemainMs);
        } else {
          finishToDoneAndReset();
        }
      }

      if (wasCancelled) {
        showAccountsLocalToast(acRoot, tu('refreshAllCancelled', { done: summary.done, total: summary.total }), 'info');
      } else if (summary.failCount > 0) {
        const firstReason = summary.errors[0]?.error || '';
        showAccountsLocalToast(acRoot, tu('refreshAllPartial', { ok: summary.okCount, fail: summary.failCount, reason: firstReason }), 'error');
      } else {
        showAccountsLocalToast(acRoot, tu('refreshAllDone', { ok: summary.okCount, total: summary.total }), 'success');
      }
      return summary;
    }
  }

  function switchToBestQuotaAccount() {
    const acRoot = accountsPageShadow || accountsPageEl;
    if (switchBestInFlight) {
      return { ok: false, busy: true, reason: 'switch_in_flight' };
    }
    const snap = typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : null;
    const accounts = Array.isArray(snap?.accounts) ? snap.accounts : [];
    const { activeAcc, activeScore, bestOverall, bestSwitchable } = pickBestQuotaAccount(accounts);

    if (activeAcc && bestOverall && bestOverall.acc.email === activeAcc.email) {
      showAccountsLocalToast(acRoot, tu('switchBestAlready'), 'info');
      return { ok: true, alreadyBest: true, targetEmail: activeAcc.email, score: bestOverall.score };
    }
    if (!bestSwitchable) {
      showAccountsLocalToast(acRoot, activeAcc ? tu('switchBestAlready') : tu('switchBestNone'), 'info');
      return { ok: false, alreadyBest: Boolean(activeAcc), reason: 'no_eligible_account' };
    }
    if (activeAcc && activeScore >= 0 && activeScore >= bestSwitchable.rawScore) {
      showAccountsLocalToast(acRoot, tu('switchBestAlready'), 'info');
      return { ok: true, alreadyBest: true, targetEmail: activeAcc.email, score: Math.round(activeScore) };
    }

    const targetAcc = bestSwitchable.acc;
    const displayTarget = snap?.hideEmail
      ? (targetAcc.maskedEmail || targetAcc.email)
      : (targetAcc.email || targetAcc.maskedEmail);
    switchBestInFlight = true;
    if (switchBestTimer) { clearTimeout(switchBestTimer); switchBestTimer = null; }
    syncAccountsTopPillButtons(acRoot, snap);
    showAccountsLocalToast(acRoot, tu('switchBestTrigger', { target: displayTarget, score: bestSwitchable.score }), 'success');

    const releaseSwitchBest = () => {
      if (switchBestTimer) { clearTimeout(switchBestTimer); switchBestTimer = null; }
      if (!switchBestInFlight) return;
      switchBestInFlight = false;
      if (!disposed) {
        syncAccountsTopPillButtons(acRoot, typeof getAccountsPageSnapshot === 'function' ? getAccountsPageSnapshot() : snap);
      }
    };

    let actionRet;
    try {
      if (typeof onAccountsPageAction === 'function') {
        actionRet = onAccountsPageAction('switchAccount', { email: targetAcc.email, account: targetAcc });
      } else if (typeof onNativeAction === 'function') {
        actionRet = onNativeAction('switchAccount', { email: targetAcc.email, account: targetAcc });
      }
    } catch (err) {
      releaseSwitchBest();
      throw err;
    }
    if (actionRet && typeof actionRet.then === 'function') {
      actionRet.then(releaseSwitchBest, releaseSwitchBest);
    } else {
      switchBestTimer = setTimeout(releaseSwitchBest, 450);
    }
    return { ok: true, switched: true, targetEmail: targetAcc.email, score: bestSwitchable.score };
  }

  function setHiddenSafe(node, hidden, origDisplay = '') {
    if (!node) return;
    node.hidden = Boolean(hidden);
    if (!node.style) return;
    if (hidden) {
      if (typeof node.style.setProperty === 'function') {
        node.style.setProperty('display', 'none', 'important');
      } else {
        node.style.display = 'none';
      }
    } else if (typeof node.style.removeProperty === 'function') {
      node.style.removeProperty('display');
      if (origDisplay) node.style.display = origDisplay;
    } else {
      node.style.display = origDisplay || '';
    }
  }

  let instructionsRow = null;

  function syncPersonalInstructions(pane) {
    if (typeof deps.personalInstructions !== 'function') return;
    const permissions = pane.querySelector?.('#agent-permissions');
    if (!permissions) return;
    const card = permissions.querySelector('.agy-card') || permissions;
    const langNow = detectAccountsUpgradeLang();
    if (instructionsRow?.parentElement === card) {
      applyStaticTranslationsOncePerLang(instructionsRow, langNow);
      return;
    }
    instructionsRow?.remove();
    const row = document.createElement('section');
    instructionsRow = row;
    row.id = 'ag-personal-instructions';
    row.className = 'ag-personal-instructions';
    if (typeof markPluginOwnedNode === 'function') markPluginOwnedNode(row);
    else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(row);
    else {
      try { row.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
      try { row.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    }
    row.innerHTML = `<div class="ag-instructions-heading">
      <strong data-i18n="personalInstructions.title"></strong>
      <button type="button" aria-expanded="false" aria-controls="ag-instructions-editor" data-i18n="personalInstructions.edit"></button>
    </div>
    <p class="ag-instructions-hint" data-i18n="personalInstructions.hint"></p>
    <div id="ag-instructions-editor" hidden>
      <textarea rows="4" spellcheck="true" data-i18n-aria="personalInstructions.title" data-i18n-placeholder="personalInstructions.example"></textarea>
      <div class="ag-instructions-actions"><button type="button" data-i18n="personalInstructions.cancel"></button><button type="button" data-i18n="personalInstructions.save"></button></div>
    </div>
    <span role="status" aria-live="polite"></span>`;
    applyStaticTranslations?.(row);
    const [edit, cancel, save] = row.querySelectorAll('button');
    const editor = row.querySelector('#ag-instructions-editor');
    const input = row.querySelector('textarea');
    const status = row.querySelector('[role="status"]');
    function showStatus(key) {
      if (key) status.dataset.i18n = key;
      else delete status.dataset.i18n;
      status.textContent = key ? t(key) : '';
    }
    let previous = '';
    function expanded(open) {
      editor.hidden = !open;
      edit.hidden = open;
      edit.setAttribute('aria-expanded', String(open));
      if (open) input.focus(); else edit.focus();
    }
    function showFailure(result) {
      if (result?.code === 'size') showStatus('personalInstructions.tooLong');
      else if (result?.code === 'conflict') showStatus('personalInstructions.conflict');
      else showStatus('personalInstructions.unavailable');
    }
    edit.onclick = async () => {
      edit.disabled = true;
      edit.setAttribute?.('aria-busy', 'true');
      showStatus(null);
      try {
        const result = await deps.personalInstructions({ action: 'read' });
        if (!result?.ok) { showFailure(result); return; }
        input.value = previous = result.text;
        expanded(true);
      } catch { showFailure(); }
      finally { edit.disabled = false; edit.removeAttribute?.('aria-busy'); }
    };
    cancel.onclick = () => { showStatus(null); expanded(false); };
    save.onclick = async () => {
      save.disabled = cancel.disabled = input.disabled = true;
      save.setAttribute?.('aria-busy', 'true');
      try {
        const result = await deps.personalInstructions({ action: 'save', previous, text: input.value });
        if (!result?.ok) { showFailure(result); return; }
        expanded(false);
        showStatus(result.text ? 'prefs.saved' : 'personalInstructions.cleared');
      } catch { showFailure(); }
      finally { save.disabled = cancel.disabled = input.disabled = false; save.removeAttribute?.('aria-busy'); }
    };
    card.prepend(row);
  }

  function syncComposerGlowPreviewState() {
    if (!glowPageEl) return;
    const cgRoot = glowPageShadow || glowPageEl;
    const rootSec = typeof cgRoot.getElementById === 'function'
      ? cgRoot.getElementById('ag-cg-root')
      : cgRoot.querySelector?.('#ag-cg-root');
    const previewCtrl = rootSec?.__agCgPreviewCtrl || null;
    if (!previewCtrl) return;
    const isPreviewActive = Boolean(lastReportedModalOpen && hostSelected && activeCustomPage === 'composer-glow' && !glowPageEl.hidden);
    try { previewCtrl.setActive(isPreviewActive); } catch { }
  }

  function notifyHostModalVisibility(isOpen) {
    const next = Boolean(isOpen);
    if (next === lastReportedModalOpen) return;
    lastReportedModalOpen = next;
    syncComposerGlowPreviewState();
    try { onHostModalVisibilityChange?.(next); } catch { }
  }

  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    const alignedNavCss = typeof window?.AGHostSettingsNavAlign?.buildAlignedHostSettingsNavCss === 'function'
      ? window.AGHostSettingsNavAlign.buildAlignedHostSettingsNavCss([NAV_ID, NAV_COMPACT_ID, NAV_ACCOUNTS_ID, NAV_MODELS_ID, NAV_GLOW_ID, NAV_USAGE_BILLING_ID])
      : `
      #${NAV_ID},
      #${NAV_COMPACT_ID},
      #${NAV_ACCOUNTS_ID},
      #${NAV_MODELS_ID},
      #${NAV_USAGE_BILLING_ID},
      #${NAV_GLOW_ID} {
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
      #${NAV_ID}:active,
      #${NAV_COMPACT_ID}:active,
      #${NAV_ACCOUNTS_ID}:active,
      #${NAV_MODELS_ID}:active,
      #${NAV_USAGE_BILLING_ID}:active,
      #${NAV_GLOW_ID}:active {
        transform: scale(0.985) translate3d(0, 0, 0) !important;
      }
      #${NAV_ID} > .ag-hs-nav-icon,
      #${NAV_COMPACT_ID} > .ag-hs-nav-icon,
      #${NAV_ACCOUNTS_ID} > .ag-hs-nav-icon,
      #${NAV_MODELS_ID} > .ag-hs-nav-icon,
      #${NAV_USAGE_BILLING_ID} > .ag-hs-nav-icon,
      #${NAV_GLOW_ID} > .ag-hs-nav-icon {
        width: 16px !important;
        height: 16px !important;
        flex: 0 0 16px !important;
        display: inline-block !important;
        pointer-events: none !important;
        vertical-align: middle !important;
        transition: color 150ms ease, opacity 150ms ease !important;
      }
      #${NAV_ID}[data-active="false"] > .ag-hs-nav-icon,
      #${NAV_COMPACT_ID}[data-active="false"] > .ag-hs-nav-icon,
      #${NAV_ACCOUNTS_ID}[data-active="false"] > .ag-hs-nav-icon,
      #${NAV_MODELS_ID}[data-active="false"] > .ag-hs-nav-icon,
      #${NAV_USAGE_BILLING_ID}[data-active="false"] > .ag-hs-nav-icon,
      #${NAV_GLOW_ID}[data-active="false"] > .ag-hs-nav-icon {
        color: var(--muted-foreground, var(--secondary-foreground, currentColor)) !important;
      }
      #${NAV_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_COMPACT_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_ACCOUNTS_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_MODELS_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_USAGE_BILLING_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_GLOW_ID}[data-active="false"]:hover > .ag-hs-nav-icon,
      #${NAV_ID}[data-active="true"] > .ag-hs-nav-icon,
      #${NAV_COMPACT_ID}[data-active="true"] > .ag-hs-nav-icon,
      #${NAV_ACCOUNTS_ID}[data-active="true"] > .ag-hs-nav-icon,
      #${NAV_MODELS_ID}[data-active="true"] > .ag-hs-nav-icon,
      #${NAV_USAGE_BILLING_ID}[data-active="true"] > .ag-hs-nav-icon,
      #${NAV_GLOW_ID}[data-active="true"] > .ag-hs-nav-icon {
        color: var(--foreground, var(--ag-hs-active-color, currentColor)) !important;
      }
      #${NAV_ID} > .ag-hs-nav-label,
      #${NAV_COMPACT_ID} > .ag-hs-nav-label,
      #${NAV_ACCOUNTS_ID} > .ag-hs-nav-label,
      #${NAV_MODELS_ID} > .ag-hs-nav-label,
      #${NAV_USAGE_BILLING_ID} > .ag-hs-nav-label,
      #${NAV_GLOW_ID} > .ag-hs-nav-label {
        pointer-events: none !important;
        font-family: inherit !important;
        font-size: inherit !important;
        font-weight: inherit !important;
        line-height: inherit !important;
        letter-spacing: inherit !important;
        color: inherit !important;
      }
      #${NAV_ID}[data-active="false"],
      #${NAV_COMPACT_ID}[data-active="false"],
      #${NAV_ACCOUNTS_ID}[data-active="false"],
      #${NAV_MODELS_ID}[data-active="false"],
      #${NAV_USAGE_BILLING_ID}[data-active="false"],
      #${NAV_GLOW_ID}[data-active="false"] {
        background: transparent !important;
        background-color: transparent !important;
      }
      #${NAV_ID}[data-active="true"],
      #${NAV_COMPACT_ID}[data-active="true"],
      #${NAV_ACCOUNTS_ID}[data-active="true"],
      #${NAV_MODELS_ID}[data-active="true"],
      #${NAV_USAGE_BILLING_ID}[data-active="true"],
      #${NAV_GLOW_ID}[data-active="true"] {
        background: var(--sidebar-secondary, var(--ag-hs-active-bg, var(--vscode-list-activeSelectionBackground, color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 16%, transparent)))) !important;
        color: var(--foreground, var(--ag-hs-active-color, var(--vscode-list-activeSelectionForeground, inherit))) !important;
        opacity: 1 !important;
      }
      @media (prefers-reduced-motion: reduce) {
        #${NAV_ID},
        #${NAV_COMPACT_ID},
        #${NAV_ACCOUNTS_ID},
        #${NAV_MODELS_ID},
        #${NAV_USAGE_BILLING_ID},
        #${NAV_GLOW_ID},
        #${NAV_ID} > .ag-hs-nav-icon,
        #${NAV_COMPACT_ID} > .ag-hs-nav-icon,
        #${NAV_ACCOUNTS_ID} > .ag-hs-nav-icon,
        #${NAV_MODELS_ID} > .ag-hs-nav-icon,
        #${NAV_USAGE_BILLING_ID} > .ag-hs-nav-icon,
        #${NAV_GLOW_ID} > .ag-hs-nav-icon {
          transition: none !important;
          transform: none !important;
        }
      }`;
    style.textContent = `
      ${alignedNavCss}
      .ag-personal-instructions { padding: .65rem .8rem; color: inherit; border-radius: .6rem; transition: background-color 220ms ease, box-shadow 220ms ease; }
      .ag-personal-instructions.ag-ns-search-focus {
        background: color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 14%, transparent);
        box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 55%, transparent);
      }
      .ag-instructions-heading, .ag-instructions-actions { display: flex; align-items: center; gap: .5rem; }
      .ag-instructions-heading { justify-content: space-between; }
      .ag-instructions-heading strong { font-weight: 400; }
      .ag-personal-instructions p, .ag-personal-instructions [role=status] { font-size: .875em; color: var(--muted-foreground, currentColor); margin: .2rem 0; }
      .ag-personal-instructions button { font: inherit; color: inherit; border: 0; border-radius: .5rem; background: var(--secondary, rgba(128,128,128,.15)); cursor: pointer; padding: .25rem .7rem; }
      .ag-personal-instructions textarea { font: inherit; box-sizing: border-box; color: inherit; border: 1px solid var(--border, #aaa); border-radius: .5rem; background: transparent; padding: .6rem; width: 100%; margin-top: .5rem; resize: vertical; outline: none; }
      .ag-personal-instructions textarea:focus, .ag-personal-instructions textarea:focus-visible { outline: none !important; box-shadow: none !important; }
      .ag-instructions-actions { justify-content: end; margin-top: .35rem; }
      .ag-personal-instructions [hidden] { display: none !important; }
      [data-ag-hs-custom-active="true"] button[id^="settings-nav-item-"],
      [data-ag-hs-custom-active="true"] button[data-testid^="settings-nav-item-"],
      [data-ag-hs-custom-active="true"] [role="tab"]:not(#${NAV_ID}):not(#${NAV_COMPACT_ID}):not(#${NAV_ACCOUNTS_ID}):not(#${NAV_MODELS_ID}):not(#${NAV_GLOW_ID}):not(#${NAV_USAGE_BILLING_ID}),
      [data-ag-hs-custom-active="true"] [data-ag-hs-muted="true"] {
        background: transparent !important;
        background-color: transparent !important;
        box-shadow: none !important;
      }
      [data-ag-hs-custom-active="true"] button[id^="settings-nav-item-"]:not(:hover),
      [data-ag-hs-custom-active="true"] button[data-testid^="settings-nav-item-"]:not(:hover),
      [data-ag-hs-custom-active="true"] [role="tab"]:not(#${NAV_ID}):not(#${NAV_COMPACT_ID}):not(#${NAV_ACCOUNTS_ID}):not(#${NAV_MODELS_ID}):not(#${NAV_GLOW_ID}):not(#${NAV_USAGE_BILLING_ID}):not(:hover),
      [data-ag-hs-custom-active="true"] [data-ag-hs-muted="true"]:not(:hover),
      [data-ag-hs-custom-active="true"] button[id^="settings-nav-item-"]:not(:hover) *,
      [data-ag-hs-custom-active="true"] button[data-testid^="settings-nav-item-"]:not(:hover) *,
      [data-ag-hs-custom-active="true"] [role="tab"]:not(#${NAV_ID}):not(#${NAV_COMPACT_ID}):not(#${NAV_ACCOUNTS_ID}):not(#${NAV_MODELS_ID}):not(#${NAV_GLOW_ID}):not(#${NAV_USAGE_BILLING_ID}):not(:hover) *,
      [data-ag-hs-custom-active="true"] [data-ag-hs-muted="true"]:not(:hover) * {
        color: var(--secondary-foreground, var(--ag-hs-inactive-color, inherit)) !important;
        font-weight: var(--ag-hs-inactive-weight, inherit) !important;
      }
      [data-ag-hs-custom-active="true"] button[id^="settings-nav-item-"]:hover,
      [data-ag-hs-custom-active="true"] button[data-testid^="settings-nav-item-"]:hover,
      [data-ag-hs-custom-active="true"] [data-ag-hs-muted="true"]:hover {
        background: var(--sidebar-muted, rgba(128, 128, 128, 0.10)) !important;
        color: var(--foreground, var(--ag-hs-active-color, inherit)) !important;
      }
      [data-ag-hs-custom-active="true"] button[id^="settings-nav-item-"]:hover *,
      [data-ag-hs-custom-active="true"] button[data-testid^="settings-nav-item-"]:hover *,
      [data-ag-hs-custom-active="true"] [data-ag-hs-muted="true"]:hover * {
        color: var(--foreground, var(--ag-hs-active-color, inherit)) !important;
      }
      [data-ag-cm-host-open="true"] {
        --ag-hs-surface: var(--ag-custom-panel-bg, var(--ag-host-bg, #181818));
        background-color: var(--ag-hs-surface) !important;
        overflow: hidden !important;
      }
      [data-ag-cm-host-open="true"][data-ag-cm-host-tone="light"] {
        --ag-hs-surface: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
      }
      [data-ag-cm-host-open="true"] button.no-focus-ring,
      [data-ag-cm-host-open="true"] button[data-testid*="close" i],
      [data-ag-cm-host-open="true"] button[aria-label*="Close" i],
      [data-ag-cm-host-open="true"] button[aria-label*="关闭"],
      [data-ag-cm-host-open="true"] button[aria-label*="關閉"],
      [data-ag-cm-host-open="true"] button[data-ag-cm-close-btn="true"] {
        outline: none !important;
        box-shadow: none !important;
      }
      [data-ag-cm-host-open="true"] button[data-testid*="close" i]:not(.no-focus-ring):focus-visible,
      [data-ag-cm-host-open="true"] button[aria-label*="Close" i]:not(.no-focus-ring):focus-visible,
      [data-ag-cm-host-open="true"] button[aria-label*="关闭"]:not(.no-focus-ring):focus-visible,
      [data-ag-cm-host-open="true"] button[aria-label*="關閉"]:not(.no-focus-ring):focus-visible {
        outline: 1.5px solid color-mix(in srgb, var(--foreground, #ececef) 42%, transparent) !important;
        outline-offset: 2px;
        box-shadow: none !important;
      }
      [data-ag-cm-host-open="true"] [data-ag-cm-split-row="true"] {
        min-height: 0 !important;
        overflow: hidden !important;
      }
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"],
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"],
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] [data-radix-scroll-area-viewport],
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"] [data-radix-scroll-area-viewport] {
        min-height: 0 !important;
        overflow: hidden !important;
        scrollbar-width: none !important;
      }
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"]::-webkit-scrollbar,
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"]::-webkit-scrollbar,
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] [data-radix-scroll-area-viewport]::-webkit-scrollbar,
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"] [data-radix-scroll-area-viewport]::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] [data-testid="overlay-scrollbar"],
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] [data-overlay-scrollbar-track],
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] [data-radix-scroll-area-scrollbar],
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"] [data-testid="overlay-scrollbar"],
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"] [data-overlay-scrollbar-track],
      [data-ag-cm-host-open="true"] [data-ag-cm-pane-ancestor="true"] [data-radix-scroll-area-scrollbar],
      [data-ag-cm-overlay-sb-suppressed="true"] {
        display: none !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
      #${PAGE_ID} > #ag-ns-root,
      #${PAGE_COMPACT_ID} > #ag-cp-root,
      #${PAGE_ACCOUNTS_ID} > #ag-ac-root,
      #${PAGE_MODELS_ID} > .ag-models-slot,
      #${PAGE_GLOW_ID} > #ag-cg-root {
        overflow-y: visible !important;
        max-height: none !important;
      }
      [data-ag-cm-host-open="true"] [data-ag-cm-right-pane="true"] > :not(#${PAGE_ID}):not(#${PAGE_COMPACT_ID}):not(#${PAGE_ACCOUNTS_ID}):not(#${PAGE_MODELS_ID}):not(#${PAGE_GLOW_ID}):not(#${PAGE_USAGE_BILLING_ID}):not(button):not([data-testid*="close"]):not([aria-label*="Close" i]):not([aria-label*="关闭"]):not([aria-label*="關閉"]) {
        display: none !important;
      }
      :is(#${PAGE_ID}, #${PAGE_COMPACT_ID}, #${PAGE_ACCOUNTS_ID}, #${PAGE_MODELS_ID}, #${PAGE_USAGE_BILLING_ID}, #${PAGE_GLOW_ID}) {
        --ag-hs-surface: var(--ag-custom-panel-bg, var(--ag-host-bg, #181818));
      }
      :is(#${PAGE_ID}, #${PAGE_COMPACT_ID}, #${PAGE_ACCOUNTS_ID}, #${PAGE_MODELS_ID}, #${PAGE_USAGE_BILLING_ID}, #${PAGE_GLOW_ID}):is([data-theme="light"]:not([data-panel-tone="dark"]), [data-panel-tone="light"]) {
        --ag-hs-surface: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
      }
      #${PAGE_ID}[hidden],
      #${PAGE_COMPACT_ID}[hidden],
      #${PAGE_ACCOUNTS_ID}[hidden],
      #${PAGE_MODELS_ID}[hidden],
      #${PAGE_USAGE_BILLING_ID}[hidden],
      #${PAGE_GLOW_ID}[hidden] {
        display: none !important;
      }
      @keyframes ag-hs-page-enter {
        from {
          opacity: 0.75;
          transform: translate3d(0, 5px, 0);
        }
        to {
          opacity: 1;
          transform: translate3d(0, 0, 0);
        }
      }
      #${PAGE_ID}[data-ag-hs-entering="true"],
      #${PAGE_COMPACT_ID}[data-ag-hs-entering="true"],
      #${PAGE_ACCOUNTS_ID}[data-ag-hs-entering="true"],
      #${PAGE_MODELS_ID}[data-ag-hs-entering="true"],
      #${PAGE_USAGE_BILLING_ID}[data-ag-hs-entering="true"],
      #${PAGE_GLOW_ID}[data-ag-hs-entering="true"] {
        animation: ag-hs-page-enter 130ms cubic-bezier(0.22, 1, 0.36, 1) both;
        will-change: opacity, transform;
      }
      @media (prefers-reduced-motion: reduce) {
        #${PAGE_ID}[data-ag-hs-entering="true"],
        #${PAGE_COMPACT_ID}[data-ag-hs-entering="true"],
        #${PAGE_ACCOUNTS_ID}[data-ag-hs-entering="true"],
        #${PAGE_MODELS_ID}[data-ag-hs-entering="true"],
        #${PAGE_USAGE_BILLING_ID}[data-ag-hs-entering="true"],
        #${PAGE_GLOW_ID}[data-ag-hs-entering="true"] {
          animation: none !important;
          will-change: auto !important;
        }
      }
      #${PAGE_ID},
      #${PAGE_COMPACT_ID},
      #${PAGE_ACCOUNTS_ID},
      #${PAGE_MODELS_ID},
      #${PAGE_USAGE_BILLING_ID},
      #${PAGE_GLOW_ID} {
        display: none;
        position: relative;
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        max-height: 100%;
        min-width: 0;
        min-height: 0;
        flex: 1 1 0%;
        overflow-y: auto;
        overflow-x: hidden;
        padding: 0;
        margin: 0;
        isolation: isolate;
        background-color: var(--ag-hs-surface, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #181818))));
        overscroll-behavior: contain;
        scroll-padding-block: 24px 32px;
        color: var(--ag-host-fg, var(--foreground, #ececef));
        font-family: inherit;
        -webkit-app-region: no-drag !important;
        app-region: no-drag !important;
      }
      #${PAGE_ID}::-webkit-scrollbar,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar,
      #${PAGE_MODELS_ID}::-webkit-scrollbar,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar,
      #${PAGE_GLOW_ID}::-webkit-scrollbar {
        width: 6px;
        height: 6px;
      }
      #${PAGE_ID}::-webkit-scrollbar-button,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar-button,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar-button,
      #${PAGE_MODELS_ID}::-webkit-scrollbar-button,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar-button,
      #${PAGE_GLOW_ID}::-webkit-scrollbar-button {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      #${PAGE_ID}::-webkit-scrollbar-track,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar-track,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar-track,
      #${PAGE_MODELS_ID}::-webkit-scrollbar-track,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar-track,
      #${PAGE_GLOW_ID}::-webkit-scrollbar-track,
      #${PAGE_ID}::-webkit-scrollbar-corner,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar-corner,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar-corner,
      #${PAGE_MODELS_ID}::-webkit-scrollbar-corner,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar-corner,
      #${PAGE_GLOW_ID}::-webkit-scrollbar-corner {
        background: transparent !important;
      }
      #${PAGE_ID}::-webkit-scrollbar-thumb,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar-thumb,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar-thumb,
      #${PAGE_MODELS_ID}::-webkit-scrollbar-thumb,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar-thumb,
      #${PAGE_GLOW_ID}::-webkit-scrollbar-thumb {
        background: rgba(140, 140, 156, 0.28);
        border-radius: 999px;
      }
      #${PAGE_ID}::-webkit-scrollbar-thumb:hover,
      #${PAGE_COMPACT_ID}::-webkit-scrollbar-thumb:hover,
      #${PAGE_ACCOUNTS_ID}::-webkit-scrollbar-thumb:hover,
      #${PAGE_MODELS_ID}::-webkit-scrollbar-thumb:hover,
      #${PAGE_USAGE_BILLING_ID}::-webkit-scrollbar-thumb:hover,
      #${PAGE_GLOW_ID}::-webkit-scrollbar-thumb:hover {
        background: rgba(140, 140, 156, 0.46);
      }
      #${PAGE_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb,
      #${PAGE_COMPACT_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb,
      #${PAGE_ACCOUNTS_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb,
      #${PAGE_MODELS_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb,
      #${PAGE_USAGE_BILLING_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb,
      #${PAGE_GLOW_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb {
        background: rgba(15, 23, 42, 0.22);
      }
      #${PAGE_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
      #${PAGE_COMPACT_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
      #${PAGE_ACCOUNTS_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
      #${PAGE_MODELS_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
      #${PAGE_USAGE_BILLING_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
      #${PAGE_GLOW_ID}:is([data-theme="light"], [data-panel-tone="light"])::-webkit-scrollbar-thumb:hover {
        background: rgba(15, 23, 42, 0.36);
      }
      #${PAGE_ID} *,
      #${PAGE_COMPACT_ID} *,
      #${PAGE_ACCOUNTS_ID} *,
      #${PAGE_MODELS_ID} *,
      #${PAGE_USAGE_BILLING_ID} *,
      #${PAGE_GLOW_ID} * {
        -webkit-app-region: no-drag !important;
        app-region: no-drag !important;
      }
      [data-ag-cm-host-open="true"] #${PAGE_ID}:not([hidden]),
      [data-ag-cm-host-open="true"] #${PAGE_COMPACT_ID}:not([hidden]),
      [data-ag-cm-host-open="true"] #${PAGE_ACCOUNTS_ID}:not([hidden]),
      [data-ag-cm-host-open="true"] #${PAGE_MODELS_ID}:not([hidden]),
      [data-ag-cm-host-open="true"] #${PAGE_USAGE_BILLING_ID}:not([hidden]),
      [data-ag-cm-host-open="true"] #${PAGE_GLOW_ID}:not([hidden]) {
        display: block !important;
      }
      [${NAV_GROUP_SECTION_ATTR}="true"],
      [${NAV_GROUP_LIST_ATTR}="true"] {
        position: relative;
      }
      #${NAV_GROUP_HEADER_ID} {
        display: block;
        user-select: none;
        -webkit-user-select: none;
        pointer-events: none;
      }
      [data-ag-hs-search-active="true"] [${NAV_GROUP_SECTION_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_GROUP_LIST_ATTR}="true"],
      [data-ag-hs-search-active="true"] #${NAV_GROUP_HEADER_ID},
      [data-ag-hs-search-active="true"] [${NAV_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_COMPACT_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_ACCOUNTS_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_MODELS_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_USAGE_BILLING_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] [${NAV_GLOW_WRAPPER_ATTR}="true"],
      [data-ag-hs-search-active="true"] #${NAV_ID},
      [data-ag-hs-search-active="true"] #${NAV_COMPACT_ID},
      [data-ag-hs-search-active="true"] #${NAV_ACCOUNTS_ID},
      [data-ag-hs-search-active="true"] #${NAV_MODELS_ID},
      [data-ag-hs-search-active="true"] #${NAV_USAGE_BILLING_ID},
      [data-ag-hs-search-active="true"] #${NAV_GLOW_ID} {
        display: none !important;
      }
      [data-testid="settings-search-results"][data-ag-has-plugin-results="true"],
      ul[data-ag-search-fallback-list="true"] {
        display: flex !important;
        flex-direction: column !important;
        visibility: visible !important;
        opacity: 1 !important;
        list-style: none !important;
        margin: 0 !important;
        padding: 4px 0 !important;
        gap: 2px !important;
      }
      [data-ag-hs-has-plugin-results="true"] [data-testid="settings-search-empty"] {
        display: none !important;
      }
      li[data-ag-search-result="true"] {
        font-family: inherit !important;
        user-select: none;
        -webkit-user-select: none;
      }
    `;
    document.head.appendChild(style);
  }

  function isPluginOwnedNode(node) {
    if (!node) return false;
    const target = node.nodeType === 3 ? (node.parentElement || node.parentNode) : node;
    if (!target || target.nodeType !== 1) return false;
    const tid = typeof target.id === 'string' ? target.id : '';
    if (
      tid === 'ag-context-meter' ||
      tid === 'ag-context-meter-radial-host' ||
      tid === 'ag-context-meter-csb-float-host' ||
      tid === 'ag-context-meter-modal-host' ||
      tid === 'ag-sidebar-account-host' ||
      tid.startsWith('ag-cm-host-') ||
      tid === NAV_ID ||
      tid === NAV_COMPACT_ID ||
      tid === NAV_ACCOUNTS_ID ||
      tid === NAV_MODELS_ID ||
      tid === NAV_USAGE_BILLING_ID || tid === NAV_GLOW_ID ||
      tid === NAV_GROUP_HEADER_ID ||
      tid === PAGE_ID ||
      tid === PAGE_COMPACT_ID ||
      tid === PAGE_ACCOUNTS_ID ||
      tid === PAGE_MODELS_ID ||
      tid === PAGE_USAGE_BILLING_ID || tid === PAGE_GLOW_ID ||
      target.getAttribute?.(NAV_GROUP_SECTION_ATTR) === 'true' ||
      target.getAttribute?.(NAV_GROUP_LIST_ATTR) === 'true' ||
      target.getAttribute?.(NAV_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.(NAV_COMPACT_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.(NAV_GLOW_WRAPPER_ATTR) === 'true' ||
      target.getAttribute?.('data-ag-search-result') === 'true' ||
      target.getAttribute?.('data-ag-search-fallback-list') === 'true' ||
      target.getAttribute?.('data-ag-fastpick-section') === 'true' ||
      target.getAttribute?.('data-ag-plugin-i18n') === 'true' ||
      target.getAttribute?.('data-ag-glisse-svg-defs') === '1' ||
      target.classList?.contains?.('ag-seg-hover-pill') ||
      target.classList?.contains?.('ag-seg-active-pill')
    ) return true;
    return Boolean(
      typeof target.closest === 'function' &&
      target.closest(`.ag-personal-instructions, [id^="ag-cm-host-"], [data-ag-plugin-i18n="true"], [data-ag-fastpick-section="true"], #ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host, #ag-context-meter-modal-host, #ag-sidebar-account-host, #${NAV_ID}, #${NAV_COMPACT_ID}, #${NAV_ACCOUNTS_ID}, #${NAV_MODELS_ID}, #${NAV_USAGE_BILLING_ID}, #${NAV_GLOW_ID}, #${NAV_GROUP_HEADER_ID}, #${PAGE_ID}, #${PAGE_COMPACT_ID}, #${PAGE_ACCOUNTS_ID}, #${PAGE_MODELS_ID}, #${PAGE_USAGE_BILLING_ID}, #${PAGE_GLOW_ID}, [${NAV_GROUP_SECTION_ATTR}="true"], [${NAV_GROUP_LIST_ATTR}="true"], [${NAV_WRAPPER_ATTR}="true"], [${NAV_COMPACT_WRAPPER_ATTR}="true"], [${NAV_ACCOUNTS_WRAPPER_ATTR}="true"], [${NAV_MODELS_WRAPPER_ATTR}="true"], [${NAV_USAGE_BILLING_WRAPPER_ATTR}="true"], [${NAV_GLOW_WRAPPER_ATTR}="true"], [data-ag-search-result="true"], [data-ag-search-fallback-list="true"], svg[data-ag-glisse-svg-defs="1"]`)
    );
  }

  function isHostNavTestId(node) {
    if (!node) return false;
    const id = String(node.id || '');
    const tid = String(node.getAttribute?.('data-testid') || '');
    return id.startsWith('settings-nav-item-') || tid.startsWith('settings-nav-item-');
  }

  function getNavButtons(container) {
    if (!container) return [];
    const notOurs = (b) => b && b.id !== NAV_ID && b.id !== NAV_COMPACT_ID && b.id !== NAV_ACCOUNTS_ID && b.id !== NAV_MODELS_ID && b.id !== NAV_USAGE_BILLING_ID && b.id !== NAV_GLOW_ID && !isPluginOwnedNode(b);
    if (typeof container.querySelectorAll === 'function') {
      const explicit = Array.from(container.querySelectorAll('button[id^="settings-nav-item-"], button[data-testid^="settings-nav-item-"]') || [])
        .filter(notOurs);
      if (explicit.length > 0) return explicit;
      const fallback = Array.from(container.querySelectorAll('button, [role="tab"]') || [])
        .filter(notOurs);
      return fallback;
    }
    return Array.from(container.children || []).filter(notOurs);
  }

  function resolveNavRowInList(navList, btn) {
    if (!btn) return null;
    if (!navList) return btn;
    let cur = btn;
    let depth = 0;
    while (cur && cur.parentElement && depth < 6) {
      if (cur.parentElement === navList) return cur;
      cur = cur.parentElement;
      depth += 1;
    }
    return btn;
  }

  function isProtectedNativeNode(node) {
    if (!node) return true;
    if (node.id === PAGE_ID || node.id === PAGE_COMPACT_ID || node.id === PAGE_ACCOUNTS_ID || node.id === PAGE_MODELS_ID || node.id === PAGE_USAGE_BILLING_ID || node.id === PAGE_GLOW_ID || node.tagName === 'STYLE' || isPluginOwnedNode(node)) return true;
    if (node.tagName === 'BUTTON') return true;
    const testId = String(node.getAttribute?.('data-testid') || '');
    const ariaLbl = String(node.getAttribute?.('aria-label') || '');
    const cls = String(node.className || '');
    if (/close/i.test(testId) || /close|关闭|關閉/i.test(ariaLbl)) return true;
    if (/\bclose\b/i.test(cls) && !node.children?.length) return true;
    return false;
  }

  const SETTINGS_CATEGORY_LABEL_RE = /^(?:general|browser|account|models?|appearance|keybindings?|shortcuts?|notifications?|privacy|agent|editor|terminal|mcp|extensions?|plugins?|billing|通用|应用|应用设置|應用|應用設定|浏览器|瀏覽器|账号|帳號|账户|帳戶|模型|外观|外觀|快捷键|快捷鍵|通知|隐私|隱私|代理|编辑器|編輯器|终端|終端|扩展|擴展|插件)$/i;

  function hasExplicitSettingsModalSignal(modal, browserBtn, navBtns) {
    if (!modal) return false;
    const cls = String(modal.className || '');
    if (/\bsettings-modal-container\b/.test(cls)) return true;
    if (browserBtn) return true;
    if (Array.isArray(navBtns) && navBtns.some((b) => isHostNavTestId(b))) return true;
    if (typeof modal.querySelector === 'function') {
      if (modal.querySelector('[data-testid="settings-sidebar"], #settings-nav-item-Browser, [data-testid="settings-nav-item-Browser"], button[id^="settings-nav-item-"], button[data-testid^="settings-nav-item-"], [data-settings-content-pane="true"], .settings-content-pane')) {
        return true;
      }
    }
    return false;
  }

  function getMatchedSettingsCategoryButtons(navBtns) {
    return (Array.isArray(navBtns) ? navBtns : []).filter((b) => {
      const label = String(b?.textContent || '').replace(/\s+/g, ' ').trim();
      return Boolean(label && SETTINGS_CATEGORY_LABEL_RE.test(label));
    });
  }

  function isLikelyRealHostSettingsModal(modal) {
    if (!modal || isPluginOwnedNode(modal)) return false;
    const role = String(modal.getAttribute?.('role') || '').toLowerCase();
    if (role === 'alertdialog' || role === 'status' || role === 'alert') return false;
    if (modal.hasAttribute?.('aria-live') && String(modal.getAttribute?.('aria-live') || '').toLowerCase() !== 'off') {
      return false;
    }
    const cls = String(modal.className || '');
    const testId = String(modal.getAttribute?.('data-testid') || '');
    if (/\btoast\b|\bsnackbar\b|\bnotification\b|\barchive\b|\btoaster\b|\bsonner\b/i.test(`${cls} ${testId}`)) return false;
    if (modal.classList?.contains?.('settings-modal-container')) return true;
    const btns = getNavButtons(modal);
    const hasExplicitSettingsAnchor = hasExplicitSettingsModalSignal(modal, null, btns);
    if (hasExplicitSettingsAnchor) return true;
    if (modal.querySelector?.('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')) {
      return false;
    }
    const rawText = String(modal.textContent || '');
    if (/conversation\s+archived|view\s+archived|archived\s+in\s+the\s+sidebar|对话已归档|對話已歸檔|已归档会话|已歸檔會話/i.test(rawText)) {
      return false;
    }
    if (typeof modal.getBoundingClientRect === 'function') {
      try {
        const rect = modal.getBoundingClientRect();
        if (rect && Number(rect.width) > 0 && Number(rect.width) < 420) return false;
      } catch { }
    }
    if (btns.length < 2) return false;
    const nonSettingsActionRe = /^(dismiss|undo|archive|unarchive|view\s+archive|cancel|confirm|continue|proceed|ok|yes|no|close|delete|remove|×|✕|关闭|關閉|取消|确认|確認|继续|繼續|撤销|撤銷|归档|歸檔|查看归档|查看歸檔|知道了|忽略)$/i;
    const nonSettingsActionCount = btns.filter((b) => nonSettingsActionRe.test(String(b.textContent || b.getAttribute?.('aria-label') || '').trim())).length;
    if (nonSettingsActionCount > 0 && nonSettingsActionCount >= Math.max(1, btns.length - 1)) return false;
    const matchedBtns = getMatchedSettingsCategoryButtons(btns);
    const matchedNavNames = new Set(matchedBtns.map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()));
    return matchedNavNames.size >= 2;
  }

  function findBrowserAnchorButton(navList, explicitBrowserBtn = null) {
    if (explicitBrowserBtn) {
      if (!navList || explicitBrowserBtn.parentElement === navList || navList.contains?.(explicitBrowserBtn)) {
        return explicitBrowserBtn;
      }
    }
    const items = getNavButtons(navList);
    return (
      items.find((b) => b.id === 'settings-nav-item-Browser' || b.getAttribute?.('data-testid') === 'settings-nav-item-Browser') ||
      items.find((b) => /browser|浏览器|瀏覽器/i.test(String(b.textContent || b.id || b.getAttribute?.('data-testid') || ''))) ||
      items[items.length - 1] ||
      null
    );
  }

  function findRealSidebarAndGroup() {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return null;
    const sidebar = document.querySelector('[data-testid="settings-sidebar"]');
    if (!sidebar || isPluginOwnedNode(sidebar)) return null;
    const sidebarDirectKids = Array.from(sidebar.children || []).filter((ch) => ch && !isPluginOwnedNode(ch));
    const listRoot = sidebarDirectKids.find((ch) => getNavButtons(ch).length > 0) || sidebar.firstElementChild || sidebar;
    const groups = Array.from(listRoot?.children || []).filter((ch) => ch && !isPluginOwnedNode(ch));
    let targetGroup = null;
    let browserBtn = sidebar.querySelector?.('#settings-nav-item-Browser, [data-testid="settings-nav-item-Browser"]') || null;
    if (browserBtn) {
      let cur = browserBtn.parentElement;
      let hop = 0;
      while (cur && hop < 4) {
        if (groups.includes(cur)) {
          targetGroup = cur;
          break;
        }
        cur = cur.parentElement;
        hop += 1;
      }
    }
    if (!targetGroup) {
      targetGroup = groups.find((grp) => {
        const btns = getNavButtons(grp);
        return btns.some((b) => (
          b.id === 'settings-nav-item-Browser' ||
          b.id === 'settings-nav-item-General' ||
          b.getAttribute?.('data-testid') === 'settings-nav-item-Browser' ||
          b.getAttribute?.('data-testid') === 'settings-nav-item-General' ||
          /general|browser|通用|应用|浏览器|瀏覽器/i.test(String(b.textContent || b.id || b.getAttribute?.('data-testid') || ''))
        ));
      }) || groups.find((grp) => getNavButtons(grp).length > 0) || null;
    }
    const navList = (targetGroup && getNavButtons(targetGroup).length > 1)
      ? targetGroup
      : (getNavButtons(listRoot).length > 0 ? listRoot : (targetGroup || sidebar));
    if (!browserBtn) browserBtn = findBrowserAnchorButton(navList, null);
    const splitRow = sidebar.closest?.('.relative.flex.w-full.h-full') || sidebar.parentElement || null;
    let rightPane = null;
    if (splitRow) {
      const sibs = Array.from(splitRow.children || []).filter((child) => (
        child &&
        child !== sidebar &&
        !child.contains?.(sidebar) &&
        !isProtectedNativeNode(child)
      ));
      rightPane = sibs.find((child) => (
        child.getAttribute?.('data-settings-content-pane') === 'true'
        || Boolean(child.querySelector?.('[data-settings-content-pane="true"]'))
      )) || sibs.find((child) => {
        const cls = String(child.className || '');
        if (/\bw-px\b|\bw-\[1px\]|\bdivider\b/i.test(cls) && !(child.children && child.children.length)) return false;
        const childCount = child.children ? child.children.length : 0;
        return /\bflex-1\b|\boverflow-y-auto\b|\boverflow-hidden\b/.test(cls) || childCount > 0 || String(child.textContent || '').trim().length > 0;
      }) || sibs[0] || null;
      if (rightPane && rightPane.getAttribute?.('data-settings-content-pane') !== 'true') {
        const innerExplicit = rightPane.querySelector?.('[data-settings-content-pane="true"]');
        if (innerExplicit && !innerExplicit.contains?.(sidebar)) rightPane = innerExplicit;
      }
    }
    const modal = splitRow?.closest?.('.settings-modal-container, [role="dialog"]') || splitRow?.parentElement || splitRow || sidebar;
    if (!rightPane) {
      rightPane = findContentPane(modal, sidebar);
    }
    if (!navList || !rightPane) return null;
    return { modal, sidebar, navList, splitRow, anchorBtn: browserBtn, contentPane: rightPane };
  }

  function findContentPane(modal, navListOrSidebar) {
    if (!modal || !navListOrSidebar) return null;
    if (typeof modal.querySelector === 'function') {
      const explicitPane = modal.querySelector('[data-settings-content-pane="true"], .settings-content-pane');
      if (explicitPane && !explicitPane.contains?.(navListOrSidebar) && explicitPane !== navListOrSidebar) {
        return explicitPane;
      }
    }
    const sidebarHost = (typeof navListOrSidebar.closest === 'function' ? navListOrSidebar.closest('[data-testid="settings-sidebar"]') : null) || navListOrSidebar;
    let cursor = sidebarHost;
    while (cursor && cursor !== modal) {
      const parent = cursor.parentElement;
      if (!parent) break;
      const children = Array.from(parent.children || []).filter(Boolean);
      const siblings = children.filter((child) => (
        child !== cursor &&
        !child.contains?.(sidebarHost) &&
        !isProtectedNativeNode(child)
      ));
      const candidate = siblings.find((child) => {
        if (child.getAttribute?.('data-testid') === 'settings-sidebar') return false;
        const textLen = String(child.textContent || '').trim().length;
        const childCount = child.children ? child.children.length : 0;
        const role = typeof child.getAttribute === 'function' ? child.getAttribute('role') : '';
        return role === 'tabpanel' || childCount > 0 || textLen > 0;
      }) || siblings[0] || null;
      if (candidate) return candidate;
      cursor = parent;
    }
    return null;
  }

  const SETTINGS_MODAL_LABEL_RE = /(settings|preferences|设置|設置|偏好)/i;
  const NON_SETTINGS_DIALOG_LABEL_RE = /(search|command|quick\s*open|conversations?|switcher|搜索|对话管理|對話管理)/i;
  const SEARCH_INPUT_HINT_RE = /(search|filter|find|conversation|command|搜索|查找|筛选|篩選|对话|對話)/i;

  function hasDescendantMatching(root, predicate, maxNodes = 400) {
    if (!root) return false;
    const queue = Array.from(root.children || []);
    let visited = 0;
    while (queue.length && visited < maxNodes) {
      const node = queue.shift();
      if (!node || isPluginOwnedNode(node)) continue;
      visited += 1;
      if (predicate(node)) return true;
      if (node.children && node.children.length) {
        queue.push(...Array.from(node.children));
      }
    }
    return false;
  }

  function isSearchOrCommandInput(node) {
    if (!node) return false;
    const tag = String(node.tagName || '').toUpperCase();
    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    if (role === 'combobox' || role === 'searchbox') return true;
    if (tag !== 'INPUT') return false;
    const type = String(node.getAttribute?.('type') || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === '';
  }

  function isSettingsCategoryButton(node) {
    if (!node || isPluginOwnedNode(node)) return false;
    if (isHostNavTestId(node)) return true;
    const label = String(node.textContent || node.getAttribute?.('aria-label') || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!label || label.length > 32) return false;
    return SETTINGS_CATEGORY_LABEL_RE.test(label);
  }

  function hasExplicitSettingsMarkers(modal, browserBtn, navBtns) {
    if (!modal) return false;
    if (browserBtn) return true;
    if (modal.classList?.contains?.('settings-modal-container')) return true;
    if (String(modal.className || '').split(/\s+/).includes('settings-modal-container')) return true;
    if (modal.querySelector?.('[data-testid="settings-sidebar"], [data-settings-content-pane="true"], .settings-content-pane')) {
      return true;
    }
    if (Array.isArray(navBtns) && navBtns.some((b) => isHostNavTestId(b))) return true;
    return false;
  }

  function isSearchOrPickerDialog(modal) {
    if (!modal) return false;
    const ariaLbl = String(modal.getAttribute?.('aria-label') || '');
    if (NON_SETTINGS_DIALOG_LABEL_RE.test(ariaLbl)) return true;
    return hasDescendantMatching(modal, (node) => {
      const role = String(node.getAttribute?.('role') || '').toLowerCase();
      if (role === 'combobox' || role === 'searchbox' || role === 'listbox') return true;
      if (isSearchOrCommandInput(node)) {
        const ph = String(node.getAttribute?.('placeholder') || '');
        const al = String(node.getAttribute?.('aria-label') || '');
        if (SEARCH_INPUT_HINT_RE.test(`${ph} ${al}`)) return true;
      }
      return false;
    });
  }

  const SIDEBAR_GROUP_ROLE_RULES = [
    ['preferences', /^(?:preferences?|settings|general|首选项|首選項|偏好设置|偏好設定|常规|常規|環境設定|기본\s*설정)$/i],
    ['agent', /^(?:agents?|智能体|智能體|代理|エージェント|에이전트)$/i],
    ['system', /^(?:system|follow\s+system|app|application|跟随系统|跟隨系統|系统|系統|应用|應用|システム|시스템)$/i],
    ['projects', /^(?:projects?|workspaces?|项目列表|項目列表|项目|項目|工作区|工作區|プロジェクト|프로젝트)$/i],
    ['account', /^(?:account|accounts|profile|账户|帳戶|账号|帳號|アカウント|계정)$/i]
  ];
  const SIDEBAR_ENV_BTN_RE = /^(?:environment|environments|环境|環境|環境設定|환경)$/i;
  const SIDEBAR_HEADER_TAGS = new Set(['DIV', 'P', 'SPAN', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LABEL', 'HEADER', 'LI', 'DT']);

  function classifySidebarGroupHeaderRole(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > 32) return null;
    for (const [role, re] of SIDEBAR_GROUP_ROLE_RULES) {
      if (re.test(clean)) return role;
    }
    return null;
  }

  function isEnvironmentNavButton(btn) {
    if (!btn || isPluginOwnedNode(btn)) return false;
    const id = String(btn.id || '');
    const tid = String(btn.getAttribute?.('data-testid') || '');
    if (/settings-nav-item-environment/i.test(id) || /settings-nav-item-environment/i.test(tid)) return true;
    const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim();
    return Boolean(txt && SIDEBAR_ENV_BTN_RE.test(txt));
  }

  function containsInteractiveNavControl(node) {
    if (!node) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'A' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'SVG') return true;
    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    if (role === 'tab' || role === 'button' || role === 'option' || role === 'listbox' || role === 'combobox' || role === 'searchbox') return true;
    if (typeof node.querySelector === 'function') {
      return Boolean(node.querySelector('button, a, input, textarea, select, [role="tab"], [role="button"], [role="option"], [role="listbox"]'));
    }
    const queue = Array.from(node.children || []);
    let visited = 0;
    while (queue.length && visited < 80) {
      const cur = queue.shift();
      visited += 1;
      if (!cur) continue;
      const cTag = String(cur.tagName || '').toUpperCase();
      if (cTag === 'BUTTON' || cTag === 'INPUT' || cTag === 'A' || cTag === 'TEXTAREA' || cTag === 'SELECT') return true;
      const cRole = String(cur.getAttribute?.('role') || '').toLowerCase();
      if (cRole === 'tab' || cRole === 'button' || cRole === 'option' || cRole === 'listbox') return true;
      if (cur.children && cur.children.length) queue.push(...Array.from(cur.children));
    }
    return false;
  }

  function isHeaderLikeStructuralElement(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (/^H[1-6]$/.test(tag) || tag === 'DT' || tag === 'LABEL') return true;
    const role = String(el.getAttribute?.('role') || '').toLowerCase();
    if (role === 'heading') return true;
    const cls = String(el.className || '');
    const tid = String(el.getAttribute?.('data-testid') || '');
    const id = String(el.id || '');
    return /(?:header|heading|title|section|group-label|category|uppercase|tracking-|text-xs|text-\[1[012]px\]|text-muted)/i.test(`${cls} ${tid} ${id}`);
  }

  function findNativeSidebarGroupHeaders(scope) {
    if (!scope) return [];
    const rawHits = [];
    const walk = (node, depth) => {
      if (!node || depth > 10 || isPluginOwnedNode(node)) return;
      if (node.hidden === true || node.style?.display === 'none') return;
      const tid = String(node.getAttribute?.('data-testid') || '');
      if (tid === 'settings-search-results' || tid === 'settings-search-empty') return;
      if (node !== scope) {
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SVG' || tag === 'A' || tag === 'UL') {
          if (tag !== 'UL') return;
        }
        if (SIDEBAR_HEADER_TAGS.has(tag) && !containsInteractiveNavControl(node)) {
          const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
          if (text && text.length <= 32) {
            const role = classifySidebarGroupHeaderRole(text);
            const hasSiblingNav = Boolean(
              node.parentElement &&
              getNavButtons(node.parentElement).length > 0 &&
              isHeaderLikeStructuralElement(node)
            );
            if (role || hasSiblingNav) {
              const inSearchBox = Boolean(node.closest?.('[data-testid="settings-search-results"], [data-testid="settings-search-empty"]'));
              if (!inSearchBox) {
                rawHits.push({ el: node, text, role: role || 'other' });
                return;
              }
            }
          }
        }
      }
      const kids = Array.from(node.children || []);
      for (const ch of kids) walk(ch, depth + 1);
    };
    walk(scope, 0);
    return rawHits;
  }

  function findSectionContainerForHeader(headerEl, allHeaderEls, rootBound) {
    if (!headerEl || !rootBound) return null;
    let cur = headerEl.parentElement;
    let hops = 0;
    while (cur && cur !== rootBound && hops < 6) {
      const containsOtherHeader = allHeaderEls.some((other) => other !== headerEl && (cur === other || cur.contains?.(other)));
      if (containsOtherHeader) return null;
      if (getNavButtons(cur).length > 0) return cur;
      cur = cur.parentElement;
      hops += 1;
    }
    return null;
  }

  function resolveDirectChildOf(container, descendant) {
    if (!container || !descendant) return null;
    let cur = descendant;
    let hops = 0;
    while (cur && cur.parentElement && hops < 8) {
      if (cur.parentElement === container) return cur;
      cur = cur.parentElement;
      hops += 1;
    }
    return null;
  }

  function pickNativeHeaderStyleSample(headers) {
    if (!Array.isArray(headers) || !headers.length) return null;
    const byRole = (r) => headers.find((h) => h.role === r)?.el || null;
    return byRole('system') || byRole('agent') || byRole('projects') || headers[1]?.el || headers[0]?.el || null;
  }

  function discoverHostSidebarGroupPlan(sidebar, navList, anchorBtn, useRowWrapper) {
    const scope = sidebar || navList;
    const nativeHeaders = scope ? findNativeSidebarGroupHeaders(scope) : [];
    const allNativeBtns = getNavButtons(scope);
    const envBtn = allNativeBtns.find((b) => isEnvironmentNavButton(b)) || null;

    if (nativeHeaders.length > 0) {
      const headerEls = nativeHeaders.map((h) => h.el);
      const sampleHeader = pickNativeHeaderStyleSample(nativeHeaders);
      const secondaryHeader = nativeHeaders.find((h) => h.el !== sampleHeader && h.role !== 'preferences')?.el
        || nativeHeaders[1]?.el
        || null;

      const annotated = nativeHeaders.map((h) => ({
        ...h,
        sectionEl: findSectionContainerForHeader(h.el, headerEls, sidebar || navList?.parentElement || navList)
      }));
      const distinctSections = [];
      for (const item of annotated) {
        if (item.sectionEl && !distinctSections.includes(item.sectionEl)) {
          distinctSections.push(item.sectionEl);
        }
      }
      if (distinctSections.length >= 2) {
        const parentCounts = new Map();
        for (const sec of distinctSections) {
          const p = sec.parentElement;
          if (!p) continue;
          parentCounts.set(p, (parentCounts.get(p) || 0) + 1);
        }
        let groupsParent = null;
        let bestCount = 0;
        for (const [p, cnt] of parentCounts.entries()) {
          if (cnt > bestCount) { bestCount = cnt; groupsParent = p; }
        }
        if (groupsParent && bestCount >= 2) {
          const sameLevelAnnotated = annotated.filter((h) => h.sectionEl && h.sectionEl.parentElement === groupsParent);
          const projectsHit = sameLevelAnnotated.find((h) => h.role === 'projects') || null;
          let systemHit = sameLevelAnnotated.find((h) => h.role === 'system') || null;
          if (!systemHit && envBtn) {
            systemHit = sameLevelAnnotated.find((h) => h.sectionEl && h.role !== 'projects' && h.sectionEl.contains?.(envBtn)) || null;
          }
          const agentHit = sameLevelAnnotated.find((h) => h.role === 'agent') || null;
          const nonProjectHits = sameLevelAnnotated.filter((h) => h.role !== 'projects');
          const lastRegularSection = nonProjectHits.length ? nonProjectHits[nonProjectHits.length - 1].sectionEl : sameLevelAnnotated[sameLevelAnnotated.length - 1]?.sectionEl;
          const sampleSection = systemHit?.sectionEl || agentHit?.sectionEl || nonProjectHits[nonProjectHits.length - 1]?.sectionEl || distinctSections[0];
          const sampleHeaderInSection = (systemHit?.sectionEl === sampleSection && systemHit?.el)
            || (agentHit?.sectionEl === sampleSection && agentHit?.el)
            || sampleHeader;
          let sampleInnerList = null;
          if (sampleSection && sampleHeaderInSection) {
            const headerDirectChild = resolveDirectChildOf(sampleSection, sampleHeaderInSection);
            const otherDirectKids = Array.from(sampleSection.children || []).filter((ch) => ch && ch !== headerDirectChild && !isPluginOwnedNode(ch));
            if (otherDirectKids.length === 1 && getNavButtons(otherDirectKids[0]).length > 0) {
              const onlyKid = otherDirectKids[0];
              if (onlyKid.tagName !== 'BUTTON' && onlyKid.getAttribute?.('role') !== 'tab') {
                const kidBtns = getNavButtons(onlyKid);
                const anchorRowSample = resolveNavRowInList(navList, anchorBtn);
                const looksLikeSingleRowWrap = kidBtns.length === 1 && anchorRowSample && anchorRowSample !== anchorBtn && onlyKid.className === anchorRowSample.className;
                if (!looksLikeSingleRowWrap) {
                  sampleInnerList = onlyKid;
                }
              }
            }
          }
          const sectionStyleAnchorBtn = (systemHit?.sectionEl && getNavButtons(systemHit.sectionEl)[0])
            || (agentHit?.sectionEl && getNavButtons(agentHit.sectionEl)[0])
            || anchorBtn;
          return {
            mode: 'multi-section',
            sampleHeader: sampleHeaderInSection || sampleHeader,
            secondaryHeader,
            sampleSection,
            sampleInnerList,
            styleAnchorBtn: sectionStyleAnchorBtn,
            groupsParent,
            insertBeforeNode: projectsHit?.sectionEl || null,
            insertAfterNode: projectsHit?.sectionEl ? null : (systemHit?.sectionEl || lastRegularSection || null),
            flatContainer: null
          };
        }
      }

      const flatParentCounts = new Map();
      for (const h of nativeHeaders) {
        const p = h.el.parentElement;
        if (!p) continue;
        flatParentCounts.set(p, (flatParentCounts.get(p) || 0) + 1);
      }
      let flatContainer = navList;
      let maxFlatCnt = 0;
      for (const [p, cnt] of flatParentCounts.entries()) {
        if (cnt > maxFlatCnt) { maxFlatCnt = cnt; flatContainer = p; }
      }
      if (!flatContainer) flatContainer = navList;
      const projectsH = nativeHeaders.find((h) => h.role === 'projects') || null;
      const systemH = nativeHeaders.find((h) => h.role === 'system') || null;
      const projectsRow = projectsH ? resolveDirectChildOf(flatContainer, projectsH.el) : null;
      let insertAfterNode = null;
      if (!projectsRow) {
        const envRow = envBtn ? resolveDirectChildOf(flatContainer, envBtn) : null;
        if (envRow) {
          insertAfterNode = envRow;
        } else if (systemH) {
          const sysRow = resolveDirectChildOf(flatContainer, systemH.el);
          if (sysRow) {
            let cur = sysRow.nextElementSibling;
            let lastRow = sysRow;
            while (cur) {
              if (!isPluginOwnedNode(cur)) {
                const isNextHeader = headerEls.some((he) => he === cur || cur.contains?.(he));
                if (isNextHeader) break;
                lastRow = cur;
              }
              cur = cur.nextElementSibling;
            }
            insertAfterNode = lastRow;
          }
        }
        if (!insertAfterNode) {
          const nonPluginKids = Array.from(flatContainer.children || []).filter((ch) => ch && !isPluginOwnedNode(ch));
          insertAfterNode = nonPluginKids.length ? nonPluginKids[nonPluginKids.length - 1] : null;
        }
      }
      return {
        mode: 'flat-headed',
        sampleHeader,
        secondaryHeader,
        sampleSection: null,
        sampleInnerList: null,
        styleAnchorBtn: envBtn || anchorBtn,
        groupsParent: null,
        insertBeforeNode: projectsRow || null,
        insertAfterNode: projectsRow ? null : insertAfterNode,
        flatContainer
      };
    }

    if (sidebar && useRowWrapper) {
      return {
        mode: 'legacy-vx-inline',
        sampleHeader: null,
        secondaryHeader: null,
        sampleSection: null,
        sampleInnerList: null,
        styleAnchorBtn: anchorBtn,
        groupsParent: null,
        insertBeforeNode: null,
        insertAfterNode: null,
        flatContainer: navList
      };
    }

    return {
      mode: 'legacy-bare',
      sampleHeader: null,
      secondaryHeader: null,
      sampleSection: null,
      sampleInnerList: null,
      styleAnchorBtn: anchorBtn,
      groupsParent: null,
      insertBeforeNode: null,
      insertAfterNode: null,
      flatContainer: navList
    };
  }

  function ensureNavGroupHeaderElement() {
    const label = getBrandLabel();
    if (navGroupHeaderEl && navGroupHeaderEl.__agHsCtrlToken === controllerToken) {
      if (navGroupHeaderEl.textContent !== label) navGroupHeaderEl.textContent = label;
      return navGroupHeaderEl;
    }
    const hdr = document.createElement('div');
    hdr.id = NAV_GROUP_HEADER_ID;
    hdr.setAttribute('data-ag-hs-group-header', 'true');
    hdr.setAttribute('role', 'presentation');
    hdr.__agHsCtrlToken = controllerToken;
    hdr.textContent = label;
    navGroupHeaderEl = hdr;
    return hdr;
  }

  function resolveDeepestSingleTextChild(el) {
    if (!el) return null;
    let cur = el;
    let depth = 0;
    while (cur && depth < 8) {
      const children = Array.from(cur.children || []).filter((ch) => {
        if (!ch) return false;
        if (ch.hidden === true || ch.style?.display === 'none') return false;
        const tag = String(ch.tagName || '').toUpperCase();
        if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') return false;
        return true;
      });
      if (children.length !== 1) break;
      const onlyChild = children[0];
      const curText = String(cur.textContent || '').replace(/\s+/g, ' ').trim();
      const childText = String(onlyChild.textContent || '').replace(/\s+/g, ' ').trim();
      if (!childText || (curText && childText !== curText)) break;
      cur = onlyChild;
      depth += 1;
    }
    return cur;
  }

  function parseCssRgbColor(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) {
      let a = 1;
      if (m[4] !== undefined) {
        a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      }
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: Number.isFinite(a) ? a : 1 };
    }
    const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      const h = hex[1];
      if (h.length === 3) {
        return {
          r: parseInt(h[0] + h[0], 16),
          g: parseInt(h[1] + h[1], 16),
          b: parseInt(h[2] + h[2], 16),
          a: 1
        };
      }
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1
      };
    }
    return null;
  }

  function isLightHostSidebarThemeNow() {
    try {
      const rootEl = document?.documentElement;
      const bodyEl = document?.body;
      const dt = String(rootEl?.getAttribute?.('data-theme') || bodyEl?.getAttribute?.('data-theme') || '').toLowerCase();
      if (dt === 'light') return true;
      if (dt === 'dark') return false;
      const cls = `${rootEl?.className || ''} ${bodyEl?.className || ''}`;
      if (/\blight(?:-theme)?\b/i.test(cls) && !/\bdark(?:-theme)?\b/i.test(cls)) return true;
      if (typeof getEffectiveTheme === 'function') return getEffectiveTheme() === 'light';
    } catch { }
    return false;
  }

  function syncNavGroupHeaderStyle(headerEl, sampleHeader, anchorBtn, opts = {}) {
    if (!headerEl || !headerEl.style) return;
    const { secondaryHeader = null, sampleSection = null, sectionEl = null, sampleInnerList = null, innerListEl = null, mode = '' } = opts;
    const winObj = typeof window !== 'undefined' ? window : null;
    const getCS = typeof winObj?.getComputedStyle === 'function'
      ? (el) => { try { return el ? winObj.getComputedStyle(el) : null; } catch { return null; } }
      : () => null;
    const isLightTheme = isLightHostSidebarThemeNow();

    const anchorTextEl = anchorBtn
      ? (resolveDeepestSingleTextChild(anchorBtn) || anchorBtn.querySelector?.('span, div, p') || anchorBtn)
      : null;
    const anchorTextCs = anchorTextEl ? getCS(anchorTextEl) : null;
    const anchorBtnCs = anchorBtn ? getCS(anchorBtn) : null;
    const btnPx = parseFloat(anchorTextCs?.fontSize || anchorBtnCs?.fontSize || anchorBtn?.style?.fontSize || '');

    if (sampleHeader) {
      const sampleCls = String(sampleHeader.className || '').trim();
      const nextCls = sampleCls ? `${sampleCls} ag-cm-host-group-header` : 'ag-cm-host-group-header';
      if (headerEl.className !== nextCls) headerEl.className = nextCls;

      const boxCs = getCS(sampleHeader);
      const textSampleEl = resolveDeepestSingleTextChild(sampleHeader) || sampleHeader;
      const textCs = textSampleEl !== sampleHeader ? getCS(textSampleEl) : boxCs;
      const secCs = secondaryHeader && secondaryHeader !== sampleHeader ? getCS(secondaryHeader) : null;
      const pickBox = (prop, fallback = '') => (boxCs && boxCs[prop]) || sampleHeader.style?.[prop] || fallback;
      const pickText = (prop, fallback = '') => (
        (textCs && textCs[prop])
        || textSampleEl?.style?.[prop]
        || (boxCs && boxCs[prop])
        || sampleHeader.style?.[prop]
        || fallback
      );

      const fontFamily = pickText('fontFamily');
      let fontSize = pickText('fontSize');
      let fontWeight = pickText('fontWeight');
      let lineHeight = pickText('lineHeight');
      const letterSpacing = pickText('letterSpacing');
      const textTransform = pickText('textTransform');
      let color = pickText('color');
      const opacity = pickText('opacity');
      const paddingTop = pickBox('paddingTop');
      const paddingRight = pickBox('paddingRight');
      const paddingBottom = pickBox('paddingBottom');
      const paddingLeft = pickBox('paddingLeft');
      let marginTop = pickBox('marginTop');
      const marginRight = pickBox('marginRight');
      const marginBottom = pickBox('marginBottom');
      const marginLeft = pickBox('marginLeft');

      if ((marginTop === '0px' || !marginTop) && secCs && secCs.marginTop && secCs.marginTop !== '0px') {
        marginTop = secCs.marginTop;
      }

      const sampledPx = parseFloat(fontSize);
      if (!Number.isFinite(sampledPx) || sampledPx <= 0 || (Number.isFinite(btnPx) && btnPx > 0 && sampledPx >= btnPx - 0.5)) {
        fontSize = '11.5px';
        fontWeight = '500';
        lineHeight = '1.35';
      }

      const parsedColor = parseCssRgbColor(color);
      const parsedOpacity = parseFloat(opacity);
      const effectiveOpacity = (Number.isFinite(parsedOpacity) ? parsedOpacity : 1) * (parsedColor ? parsedColor.a : 1);
      const isNearPureWhite = Boolean(
        parsedColor
        && parsedColor.r > 220
        && parsedColor.g > 220
        && parsedColor.b > 220
        && effectiveOpacity >= 0.95
      );
      if (!color || isNearPureWhite) {
        color = isLightTheme
          ? 'var(--muted-foreground, rgba(113, 113, 122, 0.85))'
          : 'var(--muted-foreground, rgba(161, 161, 170, 0.76))';
      } else if (isLightTheme && parsedColor && parsedColor.r < 32 && parsedColor.g < 32 && parsedColor.b < 32 && effectiveOpacity >= 0.95) {
        color = 'var(--muted-foreground, rgba(113, 113, 122, 0.85))';
      }

      if (fontFamily) headerEl.style.fontFamily = fontFamily;
      if (fontSize) headerEl.style.fontSize = fontSize;
      if (fontWeight) headerEl.style.fontWeight = fontWeight;
      if (lineHeight) headerEl.style.lineHeight = lineHeight;
      if (letterSpacing) headerEl.style.letterSpacing = letterSpacing;
      if (textTransform) headerEl.style.textTransform = textTransform;
      if (color) headerEl.style.color = color;
      if (opacity) headerEl.style.opacity = opacity;
      if (paddingTop) headerEl.style.paddingTop = paddingTop;
      if (paddingRight) headerEl.style.paddingRight = paddingRight;
      if (paddingBottom) headerEl.style.paddingBottom = paddingBottom;
      if (paddingLeft) headerEl.style.paddingLeft = paddingLeft;
      if (marginTop) headerEl.style.marginTop = marginTop;
      if (marginRight) headerEl.style.marginRight = marginRight;
      if (marginBottom) headerEl.style.marginBottom = marginBottom;
      if (marginLeft) headerEl.style.marginLeft = marginLeft;
    } else {
      const nextCls = 'ag-cm-host-group-header';
      if (headerEl.className !== nextCls) headerEl.className = nextCls;
      const alignedLeft = anchorBtnCs?.paddingLeft || anchorBtn?.style?.paddingLeft || '10px';
      const alignedRight = anchorBtnCs?.paddingRight || anchorBtn?.style?.paddingRight || '10px';
      const anchorFont = anchorTextCs?.fontFamily || anchorBtnCs?.fontFamily || '';
      if (anchorFont) headerEl.style.fontFamily = anchorFont;
      headerEl.style.fontSize = '11.5px';
      headerEl.style.fontWeight = '500';
      headerEl.style.lineHeight = '1.35';
      headerEl.style.letterSpacing = '0.02em';
      headerEl.style.color = isLightTheme
        ? 'var(--muted-foreground, rgba(113, 113, 122, 0.85))'
        : 'var(--muted-foreground, rgba(161, 161, 170, 0.76))';
      headerEl.style.paddingTop = mode === 'legacy-multi-group' ? '2px' : '6px';
      headerEl.style.paddingBottom = '4px';
      headerEl.style.paddingLeft = alignedLeft;
      headerEl.style.paddingRight = alignedRight;
      headerEl.style.marginTop = mode === 'legacy-multi-group' ? '0px' : '8px';
      headerEl.style.marginBottom = '2px';
    }

    if (sectionEl && sampleSection && sectionEl.style) {
      const secCls = String(sampleSection.className || '').trim();
      if (sectionEl.className !== secCls) sectionEl.className = secCls;
      const sCs = getCS(sampleSection);
      if (sCs) {
        if (sCs.display && sCs.display !== 'none') sectionEl.style.display = sCs.display;
        if (sCs.flexDirection) sectionEl.style.flexDirection = sCs.flexDirection;
        if (sCs.rowGap && sCs.rowGap !== 'normal') sectionEl.style.rowGap = sCs.rowGap;
        if (sCs.marginTop) sectionEl.style.marginTop = sCs.marginTop;
        if (sCs.marginBottom) sectionEl.style.marginBottom = sCs.marginBottom;
        if (sCs.paddingTop) sectionEl.style.paddingTop = sCs.paddingTop;
        if (sCs.paddingBottom) sectionEl.style.paddingBottom = sCs.paddingBottom;
      }
    }
    if (innerListEl && sampleInnerList && innerListEl.style) {
      const listCls = String(sampleInnerList.className || '').trim();
      if (innerListEl.className !== listCls) innerListEl.className = listCls;
      const lCs = getCS(sampleInnerList);
      if (lCs) {
        if (lCs.display && lCs.display !== 'none') innerListEl.style.display = lCs.display;
        if (lCs.flexDirection) innerListEl.style.flexDirection = lCs.flexDirection;
        if (lCs.rowGap && lCs.rowGap !== 'normal') innerListEl.style.rowGap = lCs.rowGap;
      }
    }
  }

  function placeSequentialSiblings(parent, nodes, opts = {}) {
    if (!parent || !Array.isArray(nodes) || !nodes.length) return;
    const { insertBeforeNode = null, insertAfterNode = null } = opts;
    if (insertBeforeNode && insertBeforeNode.parentElement === parent) {
      const alreadyInPlace = nodes.every((n, i) => (
        n.parentElement === parent &&
        (i === nodes.length - 1 ? n.nextElementSibling === insertBeforeNode : n.nextElementSibling === nodes[i + 1])
      ));
      if (!alreadyInPlace) {
        for (const n of nodes) {
          if (typeof parent.insertBefore === 'function') {
            parent.insertBefore(n, insertBeforeNode);
          } else if (typeof insertBeforeNode.before === 'function') {
            insertBeforeNode.before(n);
          } else {
            parent.appendChild(n);
          }
        }
      }
      return;
    }
    if (insertAfterNode && insertAfterNode.parentElement === parent) {
      const alreadyInPlace = nodes.every((n, i) => (
        n.parentElement === parent &&
        (i === 0 ? insertAfterNode.nextElementSibling === n : nodes[i - 1].nextElementSibling === n)
      ));
      if (!alreadyInPlace) {
        let prev = insertAfterNode;
        for (const n of nodes) {
          if (typeof prev.after === 'function') {
            prev.after(n);
          } else if (prev.nextElementSibling && typeof parent.insertBefore === 'function') {
            parent.insertBefore(n, prev.nextElementSibling);
          } else {
            parent.appendChild(n);
          }
          prev = n;
        }
      }
      return;
    }
    const alreadyAtEnd = nodes.every((n, i) => (
      n.parentElement === parent &&
      (i === 0 ? true : nodes[i - 1].nextElementSibling === n)
    )) && parent.lastElementChild === nodes[nodes.length - 1];
    if (!alreadyAtEnd) {
      for (const n of nodes) {
        if (n.parentElement !== parent || parent.lastElementChild !== n) {
          parent.appendChild(n);
        }
      }
    }
  }

  function findHostSettingsTargets() {
    if (typeof document === 'undefined') {
      lastMountDiagnostic = 'no_document';
      return null;
    }
    const realTarget = findRealSidebarAndGroup();
    if (realTarget) {
      lastMountDiagnostic = 'matched_settings_sidebar_splitrow';
      return realTarget;
    }

    const candidates = [];
    if (typeof document.querySelectorAll === 'function') {
      const found = Array.from(document.querySelectorAll('.settings-modal-container, [role="dialog"]') || []);
      for (const n of found) {
        if (n && !isPluginOwnedNode(n) && !candidates.includes(n)) candidates.push(n);
      }
    }
    const browserById = typeof document.querySelector === 'function'
      ? document.querySelector('#settings-nav-item-Browser, [data-testid="settings-nav-item-Browser"]')
      : (typeof document.getElementById === 'function' ? document.getElementById('settings-nav-item-Browser') : null);
    if (browserById && !isPluginOwnedNode(browserById)) {
      const modalFromBrowser = browserById.closest?.('.settings-modal-container, [role="dialog"]') || browserById.parentElement?.parentElement || null;
      if (modalFromBrowser && !candidates.includes(modalFromBrowser)) candidates.unshift(modalFromBrowser);
    }

    for (const modal of candidates) {
      if (!isLikelyRealHostSettingsModal(modal)) continue;
      const browserBtn = modal.querySelector?.('#settings-nav-item-Browser, [data-testid="settings-nav-item-Browser"]') || (browserById && (modal.contains?.(browserById) || browserById.parentElement?.parentElement === modal) ? browserById : null);
      const navBtns = getNavButtons(modal);
      if (!browserBtn && navBtns.length === 0) continue;
      const isExplicitSettingsModal = hasExplicitSettingsModalSignal(modal, browserBtn, navBtns);
      if (!isExplicitSettingsModal && isSearchOrPickerDialog(modal)) continue;
      const matchedCategoryBtns = getMatchedSettingsCategoryButtons(navBtns);
      if (!isExplicitSettingsModal && matchedCategoryBtns.length < 2) continue;
      let navList = null;
      if (browserBtn) {
        const directParent = browserBtn.parentElement;
        const grandParent = directParent?.parentElement;
        if (grandParent && getNavButtons(grandParent).length > getNavButtons(directParent).length) {
          navList = grandParent;
        } else {
          navList = directParent;
        }
      } else {
        const sampleBtn = matchedCategoryBtns[0]
          || (isExplicitSettingsModal ? navBtns.find((b) => isHostNavTestId(b)) : null);
        if (!sampleBtn) continue;
        const directParent = sampleBtn.parentElement;
        const grandParent = directParent?.parentElement;
        navList = (grandParent && modal.contains?.(grandParent) && grandParent !== modal && getNavButtons(grandParent).length > getNavButtons(directParent).length)
          ? grandParent
          : directParent;
      }
      if (!navList || navList === modal || (typeof modal.contains === 'function' && !modal.contains(navList))) continue;
      if (!isExplicitSettingsModal && hasDescendantMatching(navList, isSearchOrCommandInput, 80)) {
        continue;
      }
      const anchorBtn = findBrowserAnchorButton(navList, browserBtn);
      const contentPane = findContentPane(modal, navList);
      if (!contentPane || contentPane === navList || contentPane === modal || (typeof modal.contains === 'function' && !modal.contains(contentPane))) continue;
      lastMountDiagnostic = 'matched_settings_modal_container';
      return { modal, sidebar: null, navList, splitRow: contentPane.parentElement || null, anchorBtn, contentPane };
    }
    lastMountDiagnostic = candidates.length > 0 ? 'host_settings_structure_unrecognized' : 'host_settings_modal_not_open';
    return null;
  }

  function stopRightPaneScrollbarWatch() {
    if (rightPaneResizeDebounceTimer) {
      try { clearTimeout(rightPaneResizeDebounceTimer); } catch { }
      rightPaneResizeDebounceTimer = null;
    }
    if (rightPaneResizeObserver) {
      try { rightPaneResizeObserver.disconnect(); } catch { }
      rightPaneResizeObserver = null;
    }
    if (rightPaneResizeListener) {
      const winObj = document?.defaultView || (typeof window !== 'undefined' ? window : null);
      try { winObj?.removeEventListener?.('resize', rightPaneResizeListener); } catch { }
      rightPaneResizeListener = null;
    }
  }

  function clearRightPaneAncestorsAndOverlaySbs() {
    stopRightPaneScrollbarWatch();
    for (const node of markedRightPaneAncestors) {
      try { node?.removeAttribute?.('data-ag-cm-pane-ancestor'); } catch { }
    }
    markedRightPaneAncestors = [];
    for (const sb of hiddenRightOverlayScrollbars) {
      try { sb?.removeAttribute?.('data-ag-cm-overlay-sb-suppressed'); } catch { }
    }
    hiddenRightOverlayScrollbars = [];
  }

  function suppressRightPaneOverlayScrollbarsOnce() {
    if (!activeContentPane) return;
    if (typeof document?.querySelectorAll !== 'function' || typeof activeContentPane.getBoundingClientRect !== 'function') return;
    try {
      const rpRect = activeContentPane.getBoundingClientRect();
      if (!rpRect || rpRect.width <= 0 || rpRect.height <= 0) return;
      const sbSel = '[data-testid="overlay-scrollbar"], [data-overlay-scrollbar-track], [data-radix-scroll-area-scrollbar]';
      const candidates = new Set();
      for (const sb of Array.from(document.querySelectorAll('body > [data-testid="overlay-scrollbar"], body > [data-overlay-scrollbar-track], body > [data-radix-scroll-area-scrollbar]') || [])) {
        if (sb) candidates.add(sb);
      }
      if (activeModal && typeof activeModal.querySelectorAll === 'function') {
        for (const sb of Array.from(activeModal.querySelectorAll(sbSel) || [])) {
          if (!sb) continue;
          if (activeSidebar && typeof activeSidebar.contains === 'function' && activeSidebar.contains(sb)) continue;
          candidates.add(sb);
        }
      }
      for (const sb of candidates) {
        if (!sb || sb.getAttribute?.('data-orientation') === 'horizontal') continue;
        if (sb.getAttribute?.('data-ag-cm-overlay-sb-suppressed') === 'true') continue;
        const sr = sb.getBoundingClientRect?.();
        if (!sr || sr.width <= 0 || sr.height <= 0) continue;
        const inRightX = sr.left >= rpRect.left - 8 && sr.right <= rpRect.right + 16;
        const inRightY = sr.bottom > rpRect.top && sr.top < rpRect.bottom;
        if (inRightX && inRightY) {
          sb.setAttribute?.('data-ag-cm-overlay-sb-suppressed', 'true');
          hiddenRightOverlayScrollbars.push(sb);
        }
      }
    } catch { }
  }

  function markRightPaneAncestorsAndSuppressOverlaySbs() {
    clearRightPaneAncestorsAndOverlaySbs();
    if (!activeContentPane) return;
    let cur = activeContentPane.parentElement;
    let depth = 0;
    while (cur && cur !== activeSplitRow && cur !== activeModal && cur !== document?.body && depth < 10) {
      if (cur !== activeSidebar && !cur.contains?.(activeSidebar)) {
        cur.setAttribute?.('data-ag-cm-pane-ancestor', 'true');
        markedRightPaneAncestors.push(cur);
      }
      cur = cur.parentElement;
      depth += 1;
    }
    suppressRightPaneOverlayScrollbarsOnce();

    const scheduleRescan = () => {
      if (!hostSelected || !activeContentPane) return;
      if (isHostWindowHiddenOrMinimized()) {
        pendingRightPaneRescan = true;
        return;
      }
      if (rightPaneResizeDebounceTimer) {
        try { clearTimeout(rightPaneResizeDebounceTimer); } catch { }
      }
      rightPaneResizeDebounceTimer = setTimeout(() => {
        rightPaneResizeDebounceTimer = null;
        if (isHostWindowHiddenOrMinimized()) {
          pendingRightPaneRescan = true;
          return;
        }
        if (hostSelected && activeContentPane) {
          suppressRightPaneOverlayScrollbarsOnce();
          syncCloseButtonSafeInset();
        }
      }, 60);
    };
    const winObj = document?.defaultView || (typeof window !== 'undefined' ? window : null);
    const RO = winObj?.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    const observeTargets = Array.from(new Set([activeModal, activeSplitRow, activeContentPane].filter(Boolean)));
    if (RO && observeTargets.length > 0) {
      try {
        rightPaneResizeObserver = new RO(scheduleRescan);
        for (const t of observeTargets) {
          try { rightPaneResizeObserver.observe(t); } catch { }
        }
      } catch {
        rightPaneResizeObserver = null;
      }
    }
    if (winObj && typeof winObj.addEventListener === 'function') {
      rightPaneResizeListener = scheduleRescan;
      try { winObj.addEventListener('resize', rightPaneResizeListener, { passive: true }); } catch { }
    }
  }

  function restoreHiddenNativeNodes() {
    clearRightPaneAncestorsAndOverlaySbs();
    if (activeContentPane && activeContentPane.children) {
      for (const child of Array.from(activeContentPane.children)) {
        if (!child || child.id === PAGE_ID) continue;
        if (child.getAttribute?.(HIDDEN_ATTR) !== 'true') continue;
        const saved = savedHiddenNodes.find((item) => item.node === child);
        child.removeAttribute?.(HIDDEN_ATTR);
        setHiddenSafe(child, Boolean(saved?.origHidden), saved?.origDisplay || '');
      }
    }
    for (const entry of savedHiddenNodes) {
      try {
        if (entry?.node?.getAttribute?.(HIDDEN_ATTR) === 'true') {
          entry.node.removeAttribute?.(HIDDEN_ATTR);
          setHiddenSafe(entry.node, Boolean(entry.origHidden), entry.origDisplay || '');
        }
      } catch { }
    }
    savedHiddenNodes = [];
  }

  function hideNativeContentNodes() {
    if (!activeContentPane) return;
    for (const child of Array.from(activeContentPane.children || [])) {
      if (isProtectedNativeNode(child)) continue;
      if (child.getAttribute?.(HIDDEN_ATTR) === 'true') {
        if (!child.hidden) setHiddenSafe(child, true);
        continue;
      }
      const origDisplay = child.style?.getPropertyValue?.('display') || child.style?.display || '';
      const origHidden = Boolean(child.hidden);
      savedHiddenNodes.push({ node: child, origDisplay, origHidden });
      child.setAttribute?.(HIDDEN_ATTR, 'true');
      setHiddenSafe(child, true);
    }
  }

  function clearNavBtnActiveClasses(btn) {
    if (!btn?.classList) return;
    btn.classList.remove(
      'active', 'is-active', 'selected',
      'bg-accent', 'bg-ide-input-background', 'bg-sidebar-secondary', 'bg-sidebar-accent', 'bg-muted',
      'text-foreground', 'text-white', 'font-semibold', 'font-bold', 'font-medium'
    );
  }

  function sanitizeNavBaseClass(anchorBtn) {
    return String(anchorBtn?.className || '')
      .replace(/\b(bg-sidebar-secondary|bg-sidebar-accent|bg-ide-input-background|bg-accent|bg-muted|is-active|active|selected|text-foreground|text-white|font-semibold|font-bold|font-medium)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function syncPluginNavTypography(preferredAnchorBtn = null) {
    try {
      const navAlign = typeof window !== 'undefined' ? window.AGHostSettingsNavAlign : null;
      const scope = activeSidebar || activeModal || activeNavList;
      const nativeBtns = getNavButtons(scope);
      const anchor = preferredAnchorBtn || findBrowserAnchorButton(activeNavList, null) || nativeBtns[0] || null;
      const pluginBtns = [navButtonEl, compactNavButtonEl, accountsNavButtonEl, modelsNavButtonEl, billingNav, glowNavButtonEl]
        .filter((btn) => Boolean(btn) && btn !== navGroupHeaderEl);
      if (!pluginBtns.length) return;
      if (typeof navAlign?.alignHostSettingsNavTypography === 'function') {
        const picked = typeof navAlign.pickUnselectedNativeNavRef === 'function'
          ? navAlign.pickUnselectedNativeNavRef(nativeBtns, anchor)
          : { unselectedRef: anchor, activeRef: null };
        if (picked.unselectedRef) {
          const navScope = activeSidebar || activeModal || activeNavList;
          const isCustomActiveNow = navScope?.getAttribute?.('data-ag-hs-custom-active') === 'true';
          const res = navAlign.alignHostSettingsNavTypography(picked.unselectedRef, pluginBtns, typeof window !== 'undefined' ? window : null, {
            activeNativeRefBtn: isCustomActiveNow ? null : picked.activeRef
          });
          if (navScope?.style?.setProperty && res?.metrics) {
            try {
              const rootCs = typeof window?.getComputedStyle === 'function' && document?.documentElement
                ? window.getComputedStyle(document.documentElement)
                : null;
              const hasLiveHostThemeVars = Boolean(
                rootCs &&
                typeof rootCs.getPropertyValue === 'function' &&
                String(rootCs.getPropertyValue('--foreground') || '').trim() &&
                String(rootCs.getPropertyValue('--secondary-foreground') || '').trim()
              );
              if (res.metrics.fontWeight) navScope.style.setProperty('--ag-hs-inactive-weight', res.metrics.fontWeight);
              if (hasLiveHostThemeVars) {
                navScope.style.removeProperty?.('--ag-hs-inactive-color');
                navScope.style.removeProperty?.('--ag-hs-active-color');
              } else {
                if (res.metrics.color) navScope.style.setProperty('--ag-hs-inactive-color', res.metrics.color);
                if (!isCustomActiveNow && picked.activeRef && typeof window?.getComputedStyle === 'function') {
                  const actInner = picked.activeRef.querySelector?.('span, div, p') || picked.activeRef;
                  const actCol = window.getComputedStyle(actInner)?.color || window.getComputedStyle(picked.activeRef)?.color || '';
                  if (actCol) navScope.style.setProperty('--ag-hs-active-color', actCol);
                }
              }
            } catch { }
          }
        }
      }
    } catch { }
  }

  function syncNavHighlightState(active, opts = {}) {
    const { clickedNativeBtn = null } = opts;
    const isSettingsActive = Boolean(active && (activeCustomPage === 'settings' || activeCustomPage === 'compaction' || activeCustomPage === 'composer-glow'));
    const isCompactActive = Boolean(active && activeCustomPage === 'compaction');
    const isAccountsActive = Boolean(active && activeCustomPage === 'accounts');
    const isModelsActive = Boolean(active && activeCustomPage === 'models');
    const isGlowActive = Boolean(active && activeCustomPage === 'composer-glow');
    const syncAriaCurrent = (el, on) => {
      if (!el) return;
      if (on) {
        if (el.getAttribute?.('aria-current') !== 'page') el.setAttribute?.('aria-current', 'page');
      } else if (el.hasAttribute?.('aria-current')) {
        el.removeAttribute?.('aria-current');
      }
    };
    if (billingNav) {
      const selected = Boolean(active && activeCustomPage === 'usage-billing');
      setAttrIfChanged(billingNav, 'data-active', String(selected));
      setAttrIfChanged(billingNav, 'aria-selected', String(selected));
      syncAriaCurrent(billingNav, selected);
      if (!selected) clearNavBtnActiveClasses(billingNav);
      updateNavButtonLabel(billingNav, t('usageBilling.title'));
    }
    if (navButtonEl) {
      setAttrIfChanged(navButtonEl, 'data-active', isSettingsActive ? 'true' : 'false');
      setAttrIfChanged(navButtonEl, 'aria-selected', isSettingsActive ? 'true' : 'false');
      syncAriaCurrent(navButtonEl, isSettingsActive);
      if (!isSettingsActive) clearNavBtnActiveClasses(navButtonEl);
      updateNavButtonLabel(navButtonEl, getBrandLabel());
    }
    if (compactNavButtonEl) {
      setAttrIfChanged(compactNavButtonEl, 'data-active', isCompactActive ? 'true' : 'false');
      setAttrIfChanged(compactNavButtonEl, 'aria-selected', isCompactActive ? 'true' : 'false');
      syncAriaCurrent(compactNavButtonEl, isCompactActive);
      if (!isCompactActive) clearNavBtnActiveClasses(compactNavButtonEl);
      updateNavButtonLabel(compactNavButtonEl, t('compactProgress.navLabel'));
    }
    if (accountsNavButtonEl) {
      setAttrIfChanged(accountsNavButtonEl, 'data-active', isAccountsActive ? 'true' : 'false');
      setAttrIfChanged(accountsNavButtonEl, 'aria-selected', isAccountsActive ? 'true' : 'false');
      syncAriaCurrent(accountsNavButtonEl, isAccountsActive);
      if (!isAccountsActive) clearNavBtnActiveClasses(accountsNavButtonEl);
      updateNavButtonLabel(accountsNavButtonEl, t('accountsPage.navLabel'));
    }
    if (modelsNavButtonEl) {
      setAttrIfChanged(modelsNavButtonEl, 'data-active', isModelsActive ? 'true' : 'false');
      setAttrIfChanged(modelsNavButtonEl, 'aria-selected', isModelsActive ? 'true' : 'false');
      syncAriaCurrent(modelsNavButtonEl, isModelsActive);
      if (!isModelsActive) clearNavBtnActiveClasses(modelsNavButtonEl);
      updateNavButtonLabel(modelsNavButtonEl, getModelsNavLabel());
    }
    if (glowNavButtonEl) {
      setAttrIfChanged(glowNavButtonEl, 'data-active', isGlowActive ? 'true' : 'false');
      setAttrIfChanged(glowNavButtonEl, 'aria-selected', isGlowActive ? 'true' : 'false');
      syncAriaCurrent(glowNavButtonEl, isGlowActive);
      if (!isGlowActive) clearNavBtnActiveClasses(glowNavButtonEl);
      updateNavButtonLabel(glowNavButtonEl, t('composerGlow.navLabel'));
    }
    const navScope = activeSidebar || activeModal || activeNavList;
    const wasCustomActive = navScope?.getAttribute?.('data-ag-hs-custom-active') === 'true';
    if (active && !wasCustomActive) {
      syncPluginNavTypography();
    }
    if (navScope) {
      if (active) setAttrIfChanged(navScope, 'data-ag-hs-custom-active', 'true');
      else if (wasCustomActive) navScope.removeAttribute?.('data-ag-hs-custom-active');
    }
    if (!navScope) return;
    for (const btn of getNavButtons(navScope)) {
      if (!btn || btn === navButtonEl || btn === compactNavButtonEl || btn === accountsNavButtonEl || btn === modelsNavButtonEl || btn === billingNav || btn === glowNavButtonEl) continue;
      if (active) {
        setAttrIfChanged(btn, 'data-ag-hs-muted', 'true');
        const wasSel = btn.getAttribute?.('aria-selected') === 'true'
          || btn.getAttribute?.('data-active') === 'true'
          || btn.classList?.contains?.('active')
          || btn.classList?.contains?.('bg-accent')
          || btn.classList?.contains?.('bg-sidebar-secondary');
        if (wasSel) {
          setAttrIfChanged(btn, 'data-ag-hs-prev-selected', 'true');
          setAttrIfChanged(btn, 'aria-selected', 'false');
          if (btn.hasAttribute?.('data-active')) setAttrIfChanged(btn, 'data-active', 'false');
        }
      } else {
        if (btn.hasAttribute?.('data-ag-hs-muted')) btn.removeAttribute?.('data-ag-hs-muted');
        const hadPrev = btn.getAttribute?.('data-ag-hs-prev-selected') === 'true';
        if (hadPrev) {
          btn.removeAttribute('data-ag-hs-prev-selected');
          if (!clickedNativeBtn) {
            setAttrIfChanged(btn, 'aria-selected', 'true');
            if (btn.hasAttribute?.('data-active')) setAttrIfChanged(btn, 'data-active', 'true');
          }
        }
      }
    }
    if (!active || wasCustomActive) {
      syncPluginNavTypography();
    }
  }

  function getActiveUiRoot() {
    return pageShadow || pageEl;
  }

  function syncHostTypographyToPages() {
    try {
      const bodyCs = (typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.body)
        ? getComputedStyle(document.body)
        : null;
      const hostFont = String(bodyCs?.fontFamily || '').trim();
      const parsedWeight = parseFloat(bodyCs?.fontWeight);
      const hostWeight = (Number.isFinite(parsedWeight) && parsedWeight >= 300 && parsedWeight <= 450)
        ? String(parsedWeight)
        : '350';
      if (typeof document !== 'undefined' && document.documentElement?.style?.setProperty) {
        if (hostFont) document.documentElement.style.setProperty('--ag-host-font-family', hostFont);
        document.documentElement.style.setProperty('--ag-host-font-weight', hostWeight);
      }
      for (const hostNode of [pageEl, compactPageEl, accountsPageEl, modelsPageEl, billingPage, glowPageEl]) {
        if (hostNode?.style?.setProperty) {
          if (hostFont) {
            hostNode.style.setProperty('--ag-host-font-family', hostFont);
            hostNode.style.fontFamily = hostFont;
          }
          hostNode.style.setProperty('--ag-host-font-weight', hostWeight);
        }
      }
    } catch { }
  }

  function sampleNativeHostModalSurfaceBg(isLightTone) {
    try {
      if (typeof getComputedStyle !== 'function' || typeof document === 'undefined') return '';
      const normFn = typeof normalizeHex === 'function' ? normalizeHex : null;
      const lumFn = typeof parseRgbLuminance === 'function' ? parseRgbLuminance : null;
      const isMatchingOpaque = (raw) => {
        const s = String(raw || '').trim();
        if (!s || s === 'transparent' || s === 'rgba(0, 0, 0, 0)') return '';
        if (normFn) {
          const hex = normFn(s);
          if (!hex) return '';
          if (lumFn) {
            const l = lumFn(hex);
            if (l != null && (isLightTone ? l <= 0.45 : l > 0.55)) return '';
          }
          return hex;
        }
        if (/^rgba\(/i.test(s) && !/,\s*1\s*\)$/.test(s)) return '';
        return s;
      };
      if (activeModal && activeModal.__agSampledNativeBg) {
        const cachedHit = isMatchingOpaque(activeModal.__agSampledNativeBg);
        if (cachedHit) return cachedHit;
      }
      const chain = [];
      const pushUnique = (n) => { if (n && !chain.includes(n)) chain.push(n); };
      pushUnique(activeSidebar);
      let cur = activeModal?.parentElement || null;
      let hops = 0;
      while (cur && hops < 10) {
        pushUnique(cur);
        cur = cur.parentElement;
        hops++;
      }
      pushUnique(document.body);
      pushUnique(document.documentElement);
      if (activeModal && activeModal.getAttribute?.('data-ag-cm-host-open') !== 'true') {
        chain.unshift(activeModal);
      }
      if (activeContentPane && activeContentPane.getAttribute?.('data-ag-cm-host-open') !== 'true') {
        chain.unshift(activeContentPane);
      }
      for (const node of chain) {
        const cs = getComputedStyle(node);
        const bgHit = isMatchingOpaque(cs?.backgroundColor);
        if (bgHit) return bgHit;
        const varHostHit = isMatchingOpaque(cs?.getPropertyValue?.('--ag-host-bg'));
        if (varHostHit) return varHostHit;
        const varBgHit = isMatchingOpaque(cs?.getPropertyValue?.('--background'));
        if (varBgHit) return varBgHit;
      }
    } catch { }
    return '';
  }

  function syncThemeToPageHost() {
    syncHostTypographyToPages();
    const pages = [pageEl, compactPageEl, accountsPageEl, modelsPageEl, billingPage, glowPageEl].filter(Boolean);
    if (typeof syncThemeTarget === 'function') {
      for (const p of pages) {
        try { syncThemeTarget(p); } catch { }
      }
    }
    const visiblePage = pages.find((n) => !n.hidden) || pages[0] || null;
    const isLightHostTone = Boolean(
      (visiblePage?.getAttribute?.('data-panel-tone') || visiblePage?.getAttribute?.('data-theme')) === 'light'
    );
    const customPanelBg = String(
      visiblePage?.style?.getPropertyValue?.('--ag-custom-panel-bg')
      || (typeof document !== 'undefined' ? document.documentElement?.style?.getPropertyValue?.('--ag-custom-panel-bg') : '')
      || ''
    ).trim();
    const themed = typeof document !== 'undefined' && document.documentElement?.style?.getPropertyValue?.('--ag-host-theme-bg');
    const sampled = themed || sampleNativeHostModalSurfaceBg(isLightHostTone);

    const useDefault = !themed && (!sampled || (typeof isStockHostSurface === 'function' && isStockHostSurface(sampled)));
    const sampledModalBg = useDefault ? (isLightHostTone ? '#ffffff' : '#181818') : sampled;
    for (const p of pages) {
      if (!p?.style?.setProperty) continue;
      if (p === billingPage) {
        const surface = getComputedStyle(document.documentElement).getPropertyValue('--ag-host-bg').trim();
        if (surface) {
          p.style.setProperty('--ag-host-bg', surface);
          continue;
        }
      }
      p.style.setProperty('--ag-host-bg', useDefault ? 'initial' : sampledModalBg);
    }
    for (const hostContainer of [activeModal, activeContentPane]) {
      if (!hostContainer) continue;
      if (isLightHostTone) hostContainer.setAttribute?.('data-ag-cm-host-tone', 'light');
      else hostContainer.removeAttribute?.('data-ag-cm-host-tone');
      if (hostContainer.style?.setProperty) {
        if (customPanelBg) {
          hostContainer.style.setProperty('--ag-custom-panel-bg', customPanelBg);
        } else {
          hostContainer.style.removeProperty?.('--ag-custom-panel-bg');
        }
        if (sampledModalBg) {
          hostContainer.style.setProperty('--ag-host-bg', sampledModalBg);
        }
      }
    }
    if (navGroupHeaderEl && navGroupHeaderEl.isConnected !== false) {
      syncNavGroupHeaderStyle(navGroupHeaderEl, activeGroupHeaderSampleEl, activeGroupAnchorBtnEl, {
        sampleSection: activeGroupSectionSampleEl,
        sectionEl: navGroupSectionEl
      });
    }
  }

  function clearSearchFocusHighlight() {
    if (searchFocusTimer) {
      clearTimeout(searchFocusTimer);
      searchFocusTimer = null;
    }
    if (searchFocusEl) {
      try { searchFocusEl.classList?.remove?.('ag-ns-search-focus'); } catch { }
      searchFocusEl = null;
    }
  }

  function clearFastpickJumpTimer() {
    if (fastpickJumpTimer) {
      clearTimeout(fastpickJumpTimer);
      fastpickJumpTimer = null;
    }
  }

  function clearSearchAuxTimers() {
    clearSearchFocusHighlight();
    if (searchNavRetryTimer) {
      clearTimeout(searchNavRetryTimer);
      searchNavRetryTimer = null;
    }
    if (searchInputSyncTimer) {
      clearTimeout(searchInputSyncTimer);
      searchInputSyncTimer = null;
    }
    if (fastpickSyncTimer) {
      clearTimeout(fastpickSyncTimer);
      fastpickSyncTimer = null;
    }
    clearFastpickJumpTimer();
  }

  function isImeComposingEvent(e) {
    return Boolean(e && (e.isComposing || e.nativeEvent?.isComposing || e.keyCode === 229));
  }

  function resolveFastpickDialog(fpInput) {
    if (!fpInput || fpInput.isConnected === false || fpInput.hidden) return null;
    if (typeof fpInput.checkVisibility === 'function') {
      try {
        if (!fpInput.checkVisibility()) return null;
      } catch { }
    }
    const semanticDlg = fpInput.closest?.('[role="dialog"], [aria-modal="true"], [data-testid*="fastpick-dialog"], [data-testid*="fastpick-modal"]');
    if (semanticDlg && semanticDlg !== document.body) {
      return semanticDlg.hidden ? null : semanticDlg;
    }
    let cur = fpInput.parentElement;
    let fallback = cur;
    let hops = 0;
    while (cur && cur.parentElement && cur.parentElement !== document.body && hops < 8) {
      if (cur.hidden) return null;
      if (
        cur.getAttribute?.('role') === 'dialog'
        || cur.getAttribute?.('aria-modal') === 'true'
        || cur.querySelector?.('[role="listbox"], .overflow-y-auto, [data-ag-fastpick-section="true"]')
      ) {
        return cur;
      }
      fallback = cur;
      cur = cur.parentElement;
      hops += 1;
    }
    if (cur && cur.hidden) return null;
    return cur || fallback || null;
  }

  function expandTargetContainer(expandTarget) {
    if (!expandTarget) return;
    if (expandTarget === 'colors-drawer') {
      openColorsDrawer();
      return;
    }
    if (expandTarget === 'cg-advanced') {
      const advBody = findElInPage('ag-cg-advanced-body');
      const advBtn = findElInPage('ag-cg-toggle-advanced');
      const advLbl = findElInPage('ag-cg-toggle-advanced-label');
      if (advBody) advBody.hidden = false;
      if (advBtn) {
        advBtn.setAttribute?.('aria-expanded', 'true');
        if (advLbl) {
          const collapseTxt = advBtn.getAttribute?.('data-label-collapse') || t('composerGlow.advanced.collapse');
          if (collapseTxt && collapseTxt !== 'composerGlow.advanced.collapse') advLbl.textContent = collapseTxt;
        }
      }
      return;
    }
    if (expandTarget === 'tfx-advanced') {
      const pBody = findElInPage('ag-tfx-params-body');
      const pBtn = findElInPage('ag-tfx-toggle-params');
      const pLbl = findElInPage('ag-tfx-toggle-params-label');
      const tfxSec = findElInPage('ag-ns-sec-typing-fx');
      if (tfxSec) tfxSec.__agTfxParamsManualOpen = true;
      if (pBody) pBody.hidden = false;
      if (pBtn) {
        pBtn.setAttribute?.('aria-expanded', 'true');
        if (pLbl) {
          const pCol = pBtn.getAttribute?.('data-label-collapse') || t('typingPredictionFx.params.collapse');
          if (pCol && pCol !== 'typingPredictionFx.params.collapse') pLbl.textContent = pCol;
        }
      }
      const advBody = findElInPage('ag-tfx-advanced-body');
      const advBtn = findElInPage('ag-tfx-toggle-advanced');
      const advLbl = findElInPage('ag-tfx-toggle-advanced-label');
      if (advBody) advBody.hidden = false;
      if (advBtn) {
        advBtn.setAttribute?.('aria-expanded', 'true');
        if (advLbl) {
          const collapseTxt = advBtn.getAttribute?.('data-label-collapse') || t('typingPredictionFx.advanced.collapse');
          if (collapseTxt && collapseTxt !== 'typingPredictionFx.advanced.collapse') advLbl.textContent = collapseTxt;
        }
      }
      return;
    }
    if (expandTarget === 'dbg-advanced') {
      const pBody = findElInPage('ag-dbg-params-body');
      const pBtn = findElInPage('ag-dbg-toggle-params');
      const pLbl = findElInPage('ag-dbg-toggle-params-label');
      const dbgSec = findElInPage('ag-ns-sec-dynamic-bg');
      if (dbgSec) dbgSec.__agDbgParamsManualOpen = true;
      if (pBody) pBody.hidden = false;
      if (pBtn) {
        pBtn.setAttribute?.('aria-expanded', 'true');
        if (pLbl) {
          const pCol = pBtn.getAttribute?.('data-label-collapse') || t('dynamicBg.params.collapse');
          if (pCol && pCol !== 'dynamicBg.params.collapse') pLbl.textContent = pCol;
        }
      }
      const advBody = findElInPage('ag-dbg-advanced-body');
      const advBtn = findElInPage('ag-dbg-toggle-advanced');
      const advLbl = findElInPage('ag-dbg-toggle-advanced-label');
      if (advBody) advBody.hidden = false;
      if (advBtn) {
        advBtn.setAttribute?.('aria-expanded', 'true');
        if (advLbl) {
          const collapseTxt = advBtn.getAttribute?.('data-label-collapse') || t('dynamicBg.advanced.collapse');
          if (collapseTxt && collapseTxt !== 'dynamicBg.advanced.collapse') advLbl.textContent = collapseTxt;
        }
      }
      return;
    }
    if (expandTarget === 'ac-rules-details') {
      const det = findElInPage('ag-ns-sec-accounts');
      if (det) det.open = true;
      return;
    }
    if (expandTarget === 'ac-compare-details') {
      const det = findElInPage('ag-ac-sec-compare');
      if (det) det.open = true;
    }
  }

  function resolvePageContainerAndRoot(pageName) {
    if (pageName === 'compaction') return { host: compactPageEl, root: compactPageShadow || compactPageEl };
    if (pageName === 'accounts') return { host: accountsPageEl, root: accountsPageShadow || accountsPageEl };
    if (pageName === 'models') return { host: modelsPageEl, root: modelsPageShadow || modelsPageEl };
    if (pageName === 'composer-glow') return { host: glowPageEl, root: glowPageShadow || glowPageEl };
    return { host: pageEl, root: pageShadow || pageEl };
  }

  function findTargetInRoot(uiRoot, targetId, targetSelector) {
    if (!uiRoot) return null;
    let el = null;
    if (targetSelector && typeof uiRoot.querySelector === 'function') {
      el = uiRoot.querySelector(targetSelector);
    }
    if (!el && targetId) {
      if (typeof uiRoot.getElementById === 'function') el = uiRoot.getElementById(targetId);
      if (!el && typeof uiRoot.querySelector === 'function') {
        el = uiRoot.querySelector(`#${targetId}`) || uiRoot.querySelector(`[data-section-id="${targetId}"]`);
      }
    }
    if (el && String(el.tagName || '').toUpperCase() === 'SELECT' && el.id) {
      const ddTrigger = (typeof uiRoot.getElementById === 'function' ? uiRoot.getElementById(`${el.id}-trigger`) : null)
        || uiRoot.querySelector?.(`#${el.id}-trigger`);
      if (ddTrigger) return ddTrigger;
    }
    return el;
  }

  const WHOLE_PAGE_CONTAINER_IDS = new Set([
    'ag-ns-root',
    'ag-cg-root',
    'ag-cp-root',
    'ag-ac-root',
    'ag-md-root',
    'panel',
    'pane-ctx-settings',
    'ag-cm-settings-workspace',
    'ag-context-meter'
  ]);

  function isWholePageHighlightContainer(target, host, root) {
    if (!target || target === host || target === root) return true;
    if (target.id && WHOLE_PAGE_CONTAINER_IDS.has(target.id)) return true;
    if (target.classList?.contains?.('ag-ns-page')) return true;
    return false;
  }

  function clearShortcutTargetHighlight() {
    if (typeof document === 'undefined' || typeof document.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    try {
      document.dispatchEvent(new CustomEvent('ag-settings-target-clear'));
    } catch {
    }
  }

  function focusAndScrollTarget(opts = {}) {
    const pageName = opts.page || activeCustomPage || 'settings';
    if (opts.expandTarget) expandTargetContainer(opts.expandTarget);
    const { host, root } = resolvePageContainerAndRoot(pageName);
    if (!host || !root) return false;
    const target = findTargetInRoot(root, opts.targetId || opts.section, opts.targetSelector);
    if (!target) return false;
    try {
      if (pageName === 'settings' && typeof setContextSettingsView === 'function') {
        const flatGroup = target.closest?.('[data-ag-ns-flat-tab]');
        const flatTabId = flatGroup?.getAttribute?.('data-ag-ns-flat-tab');
        if (flatTabId) {
          activeSettingsView = 'flat';
          activeSettingsSubpage = flatTabId;
          setContextSettingsView(root, { view: 'flat', subpage: flatTabId, targetId: opts.targetId || opts.section || null, t });
        }
      }
      let cur = target;
      while (cur) {
        if (String(cur.tagName || '').toUpperCase() === 'DETAILS' && !cur.open) {
          cur.open = true;
        }
        if (cur.id === 'ag-tfx-params-body' && cur.hidden) {
          const tfxSec = root.getElementById ? root.getElementById('ag-ns-sec-typing-fx') : root.querySelector?.('#ag-ns-sec-typing-fx');
          if (tfxSec) tfxSec.__agTfxParamsManualOpen = true;
          cur.hidden = false;
          const b = root.getElementById ? root.getElementById('ag-tfx-toggle-params') : root.querySelector?.('#ag-tfx-toggle-params');
          const l = root.getElementById ? root.getElementById('ag-tfx-toggle-params-label') : root.querySelector?.('#ag-tfx-toggle-params-label');
          if (b) {
            b.setAttribute?.('aria-expanded', 'true');
            if (l && b.getAttribute?.('data-label-collapse')) l.textContent = b.getAttribute('data-label-collapse');
          }
        } else if (cur.id === 'ag-tfx-advanced-body' && cur.hidden) {
          expandTargetContainer('tfx-advanced');
        } else if (cur.id === 'ag-dbg-params-body' && cur.hidden) {
          const dbgSec = root.getElementById ? root.getElementById('ag-ns-sec-dynamic-bg') : root.querySelector?.('#ag-ns-sec-dynamic-bg');
          if (dbgSec) dbgSec.__agDbgParamsManualOpen = true;
          cur.hidden = false;
          const b = root.getElementById ? root.getElementById('ag-dbg-toggle-params') : root.querySelector?.('#ag-dbg-toggle-params');
          const l = root.getElementById ? root.getElementById('ag-dbg-toggle-params-label') : root.querySelector?.('#ag-dbg-toggle-params-label');
          if (b) {
            b.setAttribute?.('aria-expanded', 'true');
            if (l && b.getAttribute?.('data-label-collapse')) l.textContent = b.getAttribute('data-label-collapse');
          }
        } else if (cur.id === 'ag-dbg-advanced-body' && cur.hidden) {
          expandTargetContainer('dbg-advanced');
        } else if (cur.id === 'ag-ns-colors-body' && cur.hidden) {
          expandTargetContainer('colors');
        }
        cur = cur.parentElement;
      }
      if (typeof host.getBoundingClientRect === 'function' && typeof target.getBoundingClientRect === 'function') {
        const pRect = host.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        if (pRect && tRect && pRect.height > 0) {
          const tabs = root.querySelector?.('#ag-ns-flat-tabs');
          const offsetBias = Math.max(32, (tabs?.offsetHeight || 0) + 32);
          const nextTop = Math.max(0, Math.round((host.scrollTop || 0) + (tRect.top - pRect.top) - offsetBias));
          host.scrollTop = nextTop;
          if (pageName === 'settings') savedPageScrollTop = nextTop;
          else if (pageName === 'compaction') savedCompactPageScrollTop = nextTop;
          else if (pageName === 'accounts') savedAccountsPageScrollTop = nextTop;
          else if (pageName === 'models') savedModelsPageScrollTop = nextTop;
          else if (pageName === 'composer-glow') savedGlowPageScrollTop = nextTop;
        } else if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      } else if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center', behavior: 'auto' });
      }
      if (opts.highlight === true) {
        clearShortcutTargetHighlight();
        clearSearchFocusHighlight();
        target.classList?.add?.('ag-ns-search-focus');
        searchFocusEl = target;
        searchFocusTimer = setTimeout(() => {
          clearSearchFocusHighlight();
        }, 3000);
      } else if (opts.highlightTarget === true) {
        clearSearchFocusHighlight();
        if (!isWholePageHighlightContainer(target, host, root) && typeof target.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          target.dispatchEvent(new CustomEvent('ag-settings-target', { bubbles: true, composed: true }));
        }
      }
    } catch {
    }
    return true;
  }

  function scrollToSection(sectionId, opts = {}) {
    if (!sectionId) return false;
    const shouldHighlightTarget = opts?.highlightTarget === true;
    const route = typeof resolveSubpageForSection === 'function' ? resolveSubpageForSection(sectionId) : null;
    if (route) {
      if (route.page === 'settings' && route.subpage) {
        activeSettingsView = 'subpage';
        activeSettingsSubpage = route.subpage;
        if (typeof setContextSettingsView === 'function') {
          setContextSettingsView(getActiveUiRoot(), { view: 'subpage', subpage: route.subpage, t });
        }
      }
      return focusAndScrollTarget({
        page: route.page || 'settings',
        targetId: route.targetId || sectionId,
        expandTarget: route.expandTarget || null,
        highlight: false,
        highlightTarget: shouldHighlightTarget
      });
    }
    return focusAndScrollTarget({
      page: activeCustomPage || 'settings',
      targetId: sectionId,
      expandTarget: (sectionId === 'ag-ns-colors-body' || sectionId === 'colors') ? 'colors-drawer' : null,
      highlight: false,
      highlightTarget: shouldHighlightTarget
    });
  }

  function computeStableSubpageScrollTop(targetScroller) {
    const scroller = targetScroller || pageEl;
    if (!scroller || typeof scroller.scrollTop !== 'number') return 0;
    const curScroll = Math.max(0, scroller.scrollTop);
    if (curScroll === 0) return 0;
    const header = findElInPage('ag-ns-header-hub');
    if (!header || header.hidden) return 0;
    const flatTabs = findElInPage('ag-ns-flat-tabs');
    let naturalTabsTop = 0;
    try {
      const sr = typeof scroller.getBoundingClientRect === 'function' ? scroller.getBoundingClientRect() : null;
      const hr = typeof header.getBoundingClientRect === 'function' ? header.getBoundingClientRect() : null;
      const fr = flatTabs && typeof flatTabs.getBoundingClientRect === 'function' ? flatTabs.getBoundingClientRect() : null;
      if (sr && hr && sr.height > 0 && hr.height > 0) {
        let headerMarginBottom = 18;
        if (typeof getComputedStyle === 'function') {
          const parsedMb = parseFloat(getComputedStyle(header)?.marginBottom);
          if (Number.isFinite(parsedMb) && parsedMb >= 0) headerMarginBottom = parsedMb;
        }
        naturalTabsTop = Math.round((hr.bottom - sr.top) + curScroll + headerMarginBottom);
        if (fr && fr.height > 0 && fr.top > sr.top + 20) {
          naturalTabsTop = Math.round((fr.top - sr.top) + curScroll);
        }
      }
    } catch { }
    if (!(naturalTabsTop > 0)) {
      naturalTabsTop = (header.offsetTop || 0) + (header.offsetHeight || 0) + 18;
    }
    const stickyThreshold = Math.max(0, naturalTabsTop - 14);
    return Math.min(curScroll, stickyThreshold);
  }

  function isReducedMotionPreferred() {
    try {
      return Boolean(
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)')?.matches
      );
    } catch {
      return false;
    }
  }

  function clearPageEnterTransition() {
    if (pageEnterTimer) {
      clearTimeout(pageEnterTimer);
      pageEnterTimer = null;
    }
    for (const hostNode of [pageEl, compactPageEl, accountsPageEl, modelsPageEl, billingPage, glowPageEl]) {
      try { hostNode?.removeAttribute?.('data-ag-hs-entering'); } catch { }
    }
  }

  function triggerPageEnterTransition(targetNode, routeKey) {
    if (!targetNode || !routeKey || routeKey === lastEnteredPageKey) return;
    lastEnteredPageKey = routeKey;
    clearPageEnterTransition();
    if (isReducedMotionPreferred()) return;
    try {
      targetNode.setAttribute?.('data-ag-hs-entering', 'true');
    } catch { }
    pageEnterTimer = setTimeout(() => {
      pageEnterTimer = null;
      try { targetNode.removeAttribute?.('data-ag-hs-entering'); } catch { }
    }, 200);
  }

  function scheduleSubpageRender() {
    if (subpageRenderRaf || typeof requestAnimationFrame !== 'function') return;
    subpageRenderRaf = requestAnimationFrame(() => {
      subpageRenderRaf = 0;
      if (!disposed && hostSelected && activeCustomPage === 'settings') renderPage();
    });
  }

  function syncCloseButtonSafeInset() {
    if (!pageEl || !activeModal || typeof pageEl.getBoundingClientRect !== 'function') return;
    try {
      const closeBtn = activeModal.querySelector?.('button[data-ag-cm-close-btn="true"], button[aria-label="Close" i], button[aria-label*="关闭"], button[aria-label*="關閉"]');
      if (!closeBtn || isPluginOwnedNode(closeBtn)) return;
      const cr = closeBtn.getBoundingClientRect();
      const pr = pageEl.getBoundingClientRect();
      if (!(cr.width > 0 && pr.width > 0)) return;
      const root = findElInPage('ag-ns-root');
      const pageBox = root?.getBoundingClientRect?.() || pr;
      const isRtl = root?.getAttribute?.('dir') === 'rtl';
      const PAD_END = 40;
      const GAP = 10;
      const overlap = isRtl
        ? (cr.right + GAP) - pageBox.left - PAD_END
        : pageBox.right - (cr.left - GAP) - PAD_END;
      pageEl.style.setProperty('--ag-ns-close-safe-end', `${Math.max(0, Math.ceil(overlap))}px`);
    } catch { }
  }

  function navigateToSettingsCategory(catId) {
    if (!catId) return false;
    if (catId === 'models') {
      return activateHostPage({ page: 'models' });
    }
    if (catId === 'glow' || catId === 'composer-glow') {
      return activateHostPage({ page: 'composer-glow' });
    }
    if (catId === 'compact-progress') {
      return activateHostPage({ page: 'compaction' });
    }
    const nextSubpage = String(catId);
    const pageHasScroll = Boolean(pageEl && (
      ((pageEl.scrollHeight || 0) > (pageEl.clientHeight || 0) + 4) ||
      (typeof pageEl.scrollTop === 'number' && pageEl.scrollTop > 0)
    ));
    const paneHasScroll = Boolean(
      activeContentPane &&
      activeContentPane !== pageEl &&
      ((activeContentPane.scrollHeight || 0) > (activeContentPane.clientHeight || 0) + 4) &&
      typeof activeContentPane.scrollTop === 'number' &&
      activeContentPane.scrollTop > 0
    );
    const stableTop = pageHasScroll ? computeStableSubpageScrollTop(pageEl) : 0;
    const stablePaneTop = paneHasScroll ? computeStableSubpageScrollTop(activeContentPane) : 0;

    if (hostSelected && activeCustomPage === 'settings' && pageEl && pageEl.isConnected !== false && !pageEl.hidden && verifyHostPagePresented()) {
      activeSettingsView = 'subpage';
      activeSettingsSubpage = nextSubpage;
      if (typeof setContextSettingsView === 'function') {
        setContextSettingsView(getActiveUiRoot(), { view: activeSettingsView, subpage: activeSettingsSubpage, t });
      }
      if (typeof pageEl.scrollTop === 'number') pageEl.scrollTop = stableTop;
      if (paneHasScroll && activeContentPane) activeContentPane.scrollTop = stablePaneTop;
      savedPageScrollTop = stableTop;
      scheduleSubpageRender();
      try { onHostPageActivated?.({ section: null, page: 'settings', subpage: activeSettingsSubpage }); } catch { }
      return true;
    }

    activeSettingsView = 'subpage';
    activeSettingsSubpage = nextSubpage;
    savedPageScrollTop = stableTop;
    const ok = activateHostPage({ page: 'settings', subpage: activeSettingsSubpage });
    if (pageEl && typeof pageEl.scrollTop === 'number') pageEl.scrollTop = stableTop;
    if (paneHasScroll && activeContentPane) activeContentPane.scrollTop = stablePaneTop;
    scheduleSubpageRender();
    return ok;
  }

  function backToSettingsHub() {
    activeSettingsView = 'hub';
    activeSettingsSubpage = null;
    savedPageScrollTop = 0;
    clearSearchFocusHighlight();
    const ok = activateHostPage({ page: 'settings', view: 'hub' });
    if (pageEl && typeof pageEl.scrollTop === 'number') pageEl.scrollTop = 0;
    return ok;
  }

  function clearPendingOpenWaiter() {
    pendingOpenSeq += 1;
    if (pendingOpenTimer) {
      clearTimeout(pendingOpenTimer);
      pendingOpenTimer = null;
    }
  }

  function verifyHostPagePresented() {
    if (disposed || !hostSelected) return false;
    if (!activeModal || activeModal.isConnected === false) return false;
    if (!activeContentPane || activeContentPane.isConnected === false) return false;
    const isCompact = activeCustomPage === 'compaction';
    const isAccounts = activeCustomPage === 'accounts';
    const isModels = activeCustomPage === 'models';
    const isGlow = activeCustomPage === 'composer-glow';
    const curPage = activeCustomPage === 'usage-billing' ? billingPage : isCompact ? compactPageEl : (isAccounts ? accountsPageEl : (isModels ? modelsPageEl : (isGlow ? glowPageEl : pageEl)));
    const curBtn = activeCustomPage === 'usage-billing' ? billingNav : isAccounts ? accountsNavButtonEl : (isModels ? modelsNavButtonEl : navButtonEl);
    if (!curPage || curPage.isConnected === false || curPage.hidden) return false;
    if (typeof activeContentPane.contains === 'function' && !activeContentPane.contains(curPage)) return false;
    if (curBtn?.getAttribute?.('data-active') !== 'true') return false;
    if (activeCustomPage === 'settings' && !findElInPage('ag-ns-root')) return false;
    if (activeCustomPage === 'accounts' && !findElInPage('ag-ac-root')) return false;
    if (activeCustomPage === 'models' && !findElInPage('ag-md-root')) return false;
    if (activeCustomPage === 'composer-glow' && !findElInPage('ag-cg-root')) return false;
    const unhiddenNative = Array.from(activeContentPane.children || []).some((child) => (
      child && !isProtectedNativeNode(child) && child.getAttribute?.(HIDDEN_ATTR) !== 'true' && !child.hidden
    ));
    if (unhiddenNative) return false;
    return true;
  }

  function deactivateHostPage(opts = {}) {
    if (!opts || !opts.keepThemeResume) themeFlipResume = null;
    clearPendingOpenWaiter();
    if (activeEnsureTimer) {
      clearTimeout(activeEnsureTimer);
      activeEnsureTimer = null;
    }
    if (activeLateEnsureTimer) {
      clearTimeout(activeLateEnsureTimer);
      activeLateEnsureTimer = null;
    }
    if (subpageRenderRaf && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(subpageRenderRaf); } catch { }
      subpageRenderRaf = 0;
    }
    clearPageEnterTransition();
    lastEnteredPageKey = '';
    lastStableMountSig = '';
    modalMissSinceTs = 0;
    if (pageEl && typeof pageEl.scrollTop === 'number') {
      savedPageScrollTop = pageEl.scrollTop;
    }
    if (compactPageEl && typeof compactPageEl.scrollTop === 'number') {
      savedCompactPageScrollTop = compactPageEl.scrollTop;
    }
    if (accountsPageEl && typeof accountsPageEl.scrollTop === 'number') {
      savedAccountsPageScrollTop = accountsPageEl.scrollTop;
    }
    if (modelsPageEl && typeof modelsPageEl.scrollTop === 'number') {
      savedModelsPageScrollTop = modelsPageEl.scrollTop;
    }
    if (glowPageEl && typeof glowPageEl.scrollTop === 'number') {
      savedGlowPageScrollTop = glowPageEl.scrollTop;
    }
    const wasModels = activeCustomPage === 'models';
    hostSelected = false;
    activeCustomPage = null;
    activeModal?.removeAttribute?.('data-ag-cm-host-open');
    activeModal?.removeAttribute?.('data-ag-cm-host-tone');
    activeModal?.style?.removeProperty?.('--ag-custom-panel-bg');
    activeModal?.style?.removeProperty?.('--ag-host-bg');
    if (activeModal) delete activeModal.__agSampledNativeBg;
    activeSplitRow?.removeAttribute?.('data-ag-cm-host-open');
    activeContentPane?.removeAttribute?.('data-ag-cm-host-open');
    activeContentPane?.removeAttribute?.('data-ag-cm-host-tone');
    activeContentPane?.style?.removeProperty?.('--ag-custom-panel-bg');
    activeContentPane?.style?.removeProperty?.('--ag-host-bg');
    if (pageEl) {
      setHiddenSafe(pageEl, true);
    }
    if (compactPageEl) {
      setHiddenSafe(compactPageEl, true);
    }
    if (accountsPageEl) {
      setHiddenSafe(accountsPageEl, true);
    }
    if (modelsPageEl) {
      setHiddenSafe(modelsPageEl, true);
    }
    restoreModelsPaneHome();
    if (wasModels) {
      try { onModelsPageDeactivated?.(); } catch { }
    }
    if (billingPage) setHiddenSafe(billingPage, true);
    if (glowPageEl) {
      setHiddenSafe(glowPageEl, true);
    }
    syncComposerGlowPreviewState();
    restoreHiddenNativeNodes();
    if (activeContentPane && typeof activeContentPane.scrollTop === 'number' && savedNativePaneScrollTop > 0) {
      activeContentPane.scrollTop = savedNativePaneScrollTop;
    }
    syncNavHighlightState(false, { clickedNativeBtn: opts?.clickedNativeBtn || null });
    try { onHostPageDeactivated?.(); } catch { }
  }

  function applyHostPageActivePresentation() {
    if (!hostSelected || disposed || !activeContentPane) return;
    const isCompact = activeCustomPage === 'compaction';
    const isAccounts = activeCustomPage === 'accounts';
    const isModels = activeCustomPage === 'models';
    const isGlow = activeCustomPage === 'composer-glow';
    const isBilling = activeCustomPage === 'usage-billing';
    const isSettings = !isBilling && !isCompact && !isAccounts && !isModels && !isGlow;
    if (!pageEl) createPageElement();
    if (pageEl.parentElement !== activeContentPane) {
      activeContentPane.appendChild(pageEl);
    }
    if (!compactPageEl) createCompactPageElement();
    if (compactPageEl && compactPageEl.parentElement !== activeContentPane) {
      activeContentPane.appendChild(compactPageEl);
    }
    if (!accountsPageEl) createAccountsPageElement();
    if (accountsPageEl && accountsPageEl.parentElement !== activeContentPane) {
      activeContentPane.appendChild(accountsPageEl);
    }
    if (!modelsPageEl) createModelsPageElement();
    if (modelsPageEl && modelsPageEl.parentElement !== activeContentPane) {
      activeContentPane.appendChild(modelsPageEl);
    }
    if (!glowPageEl) createComposerGlowPageElement();
    if (glowPageEl && glowPageEl.parentElement !== activeContentPane) {
      activeContentPane.appendChild(glowPageEl);
    }
    if (isBilling && !billingPage) {
      billingPage = document.createElement('section');
      billingPage.id = PAGE_USAGE_BILLING_ID;
      billingPage.setAttribute('aria-label', t('usageBilling.title'));
    }
    if (billingPage && billingPage.parentElement !== activeContentPane) {
      activeContentPane.appendChild(billingPage);
    }
    if (activeModal && activeModal.getAttribute?.('data-ag-cm-host-open') !== 'true') {
      try {
        if (typeof getComputedStyle === 'function') {
          const paneBg = activeContentPane ? getComputedStyle(activeContentPane)?.backgroundColor : '';
          const modalBg = getComputedStyle(activeModal)?.backgroundColor || '';
          const pickRaw = [paneBg, modalBg].find((c) => c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)');
          if (pickRaw) activeModal.__agSampledNativeBg = pickRaw;
        }
      } catch { }
    }
    hideNativeContentNodes();
    const wasBillingHidden = billingPage ? billingPage.hidden : true;
    setHiddenSafe(pageEl, !isSettings);
    if (compactPageEl) setHiddenSafe(compactPageEl, !isCompact);
    if (accountsPageEl) setHiddenSafe(accountsPageEl, !isAccounts);
    if (modelsPageEl) setHiddenSafe(modelsPageEl, !isModels);
    if (billingPage) setHiddenSafe(billingPage, !isBilling);
    if (glowPageEl) setHiddenSafe(glowPageEl, !isGlow);
    syncNavHighlightState(true);

    setAttrIfChanged(activeModal, 'data-ag-cm-host-open', 'true');
    setAttrIfChanged(activeSplitRow, 'data-ag-cm-split-row', 'true');
    setAttrIfChanged(activeContentPane, 'data-ag-cm-right-pane', 'true');
    setAttrIfChanged(activeContentPane, 'data-ag-cm-host-open', 'true');
    try {
      for (const xIcon of Array.from(activeModal?.querySelectorAll?.('button svg.lucide-x') || [])) {
        const btn = xIcon.closest?.('button');
        if (btn && btn.getAttribute?.('data-ag-cm-close-btn') !== 'true') {
          btn.setAttribute?.('data-ag-cm-close-btn', 'true');
        }
      }
    } catch { }
    for (const hostNode of [pageEl, compactPageEl, accountsPageEl, modelsPageEl, billingPage, glowPageEl]) {
      if (hostNode && hostNode.getAttribute?.('data-native-scrollbar') !== 'true') {
        hostNode.setAttribute?.('data-native-scrollbar', 'true');
      }
    }
    markRightPaneAncestorsAndSuppressOverlaySbs();
    try {
      const actEl = document.activeElement;
      if (
        actEl &&
        actEl.tagName === 'BUTTON' &&
        activeModal?.contains?.(actEl) &&
        (actEl.classList?.contains?.('no-focus-ring') ||
          actEl.querySelector?.('svg.lucide-x') ||
          /close|关闭|關閉/i.test(String(actEl.getAttribute?.('aria-label') || '')))
      ) {
        actEl.blur?.();
      }
    } catch { }
    if (typeof activeContentPane.scrollTop === 'number' && activeContentPane.scrollTop !== 0) {
      savedNativePaneScrollTop = activeContentPane.scrollTop;
      activeContentPane.scrollTop = 0;
    }
    if (billingPage) {
      if (isBilling && billingMount && wasBillingHidden) billingMount.render();
      if (isBilling && !billingMount) {
        billingMount = deps.usageBillingCenter.mount(billingPage, {
          plan: () => {
            if (!onOpenProfileBilling?.({ modal: activeModal })) activateHostPage({ page: 'settings', targetId: 'ag-ns-row-profile-home-enabled' });
          },
          openChat: (info) => onOpenChat?.(info, { modal: activeModal })
        });
      }
    }
    if (isModels) {
      mountModelsPaneIntoHost();
    } else {
      restoreModelsPaneHome();
    }
    if (isSettings && savedPageScrollTop > 0 && typeof pageEl.scrollTop === 'number' && pageEl.scrollTop !== savedPageScrollTop) {
      pageEl.scrollTop = savedPageScrollTop;
    }
    if (isCompact && compactPageEl && savedCompactPageScrollTop > 0 && typeof compactPageEl.scrollTop === 'number' && compactPageEl.scrollTop !== savedCompactPageScrollTop) {
      compactPageEl.scrollTop = savedCompactPageScrollTop;
    }
    if (isAccounts && accountsPageEl && savedAccountsPageScrollTop > 0 && typeof accountsPageEl.scrollTop === 'number' && accountsPageEl.scrollTop !== savedAccountsPageScrollTop) {
      accountsPageEl.scrollTop = savedAccountsPageScrollTop;
    }
    if (isModels && modelsPageEl && savedModelsPageScrollTop > 0 && typeof modelsPageEl.scrollTop === 'number' && modelsPageEl.scrollTop !== savedModelsPageScrollTop) {
      modelsPageEl.scrollTop = savedModelsPageScrollTop;
    }
    if (isGlow && glowPageEl && savedGlowPageScrollTop > 0 && typeof glowPageEl.scrollTop === 'number' && glowPageEl.scrollTop !== savedGlowPageScrollTop) {
      glowPageEl.scrollTop = savedGlowPageScrollTop;
    }
    const activePageHost = isBilling ? billingPage : (isCompact ? compactPageEl : (isAccounts ? accountsPageEl : (isModels ? modelsPageEl : (isGlow ? glowPageEl : pageEl))));
    const activeRouteKey = activeCustomPage === 'settings'
      ? `settings:${activeSettingsView}:${activeSettingsSubpage || ''}`
      : String(activeCustomPage || 'settings');
    triggerPageEnterTransition(activePageHost, activeRouteKey);
    syncThemeToPageHost();
    renderPage({ activeOnly: true });
    syncCloseButtonSafeInset();
  }

  function activateHostPage(opts = {}) {
    clearPendingOpenWaiter();
    const resolvedRoute = opts?.section && typeof resolveSubpageForSection === 'function'
      ? resolveSubpageForSection(opts.section)
      : null;
    const requestedPage = opts?.page || resolvedRoute?.page || 'settings';
    const targetCustomPage = requestedPage === 'usage-billing' && deps.usageBillingCenter ? 'usage-billing' : requestedPage === 'compaction'
      ? 'compaction'
      : (requestedPage === 'accounts'
        ? 'accounts'
        : (requestedPage === 'models'
          ? 'models'
          : (requestedPage === 'composer-glow' ? 'composer-glow' : 'settings')));
    if (targetCustomPage === 'settings') {
      if (opts?.view === 'hub') {
        activeSettingsView = 'hub';
        activeSettingsSubpage = null;
      } else if (opts?.subpage) {
        activeSettingsView = 'subpage';
        activeSettingsSubpage = String(opts.subpage);
      } else if (resolvedRoute?.subpage) {
        activeSettingsView = 'subpage';
        activeSettingsSubpage = resolvedRoute.subpage;
      }
    }
    const freshTargets = findHostSettingsTargets();
    if (freshTargets) {
      const targetChanged = freshTargets.modal !== activeModal
        || freshTargets.sidebar !== activeSidebar
        || freshTargets.navList !== activeNavList
        || freshTargets.contentPane !== activeContentPane
        || activeContentPane?.isConnected === false;
      if (targetChanged) {
        activeModal = freshTargets.modal;
        activeSidebar = freshTargets.sidebar || null;
        activeNavList = freshTargets.navList;
        activeSplitRow = freshTargets.splitRow || null;
        activeContentPane = freshTargets.contentPane;
        bindNavSwitchHandler(activeModal);
        bindNavSwitchHandler(activeSidebar || activeNavList);
      }
    }
    if (!activeModal || !activeContentPane) return false;
    ensureStyles();
    hostSelected = true;
    activeCustomPage = targetCustomPage;
    applyHostPageActivePresentation();
    const focusTargetId = opts?.targetId || resolvedRoute?.targetId || (opts?.section || null);
    const focusSelector = opts?.targetSelector || null;
    const expandTarget = opts?.expandTarget || resolvedRoute?.expandTarget || null;
    const hasAsyncRefocus = typeof Promise === 'function';
    if (focusTargetId || focusSelector) {
      focusAndScrollTarget({
        page: targetCustomPage,
        targetId: focusTargetId,
        targetSelector: focusSelector,
        expandTarget,
        highlight: opts?.highlight === true,
        highlightTarget: !hasAsyncRefocus && opts?.highlightTarget === true
      });
    } else if (targetCustomPage === 'settings' && pageEl && savedPageScrollTop > 0 && typeof pageEl.scrollTop === 'number') {
      pageEl.scrollTop = savedPageScrollTop;
    } else if (targetCustomPage === 'compaction' && compactPageEl && savedCompactPageScrollTop > 0 && typeof compactPageEl.scrollTop === 'number') {
      compactPageEl.scrollTop = savedCompactPageScrollTop;
    } else if (targetCustomPage === 'accounts' && accountsPageEl && savedAccountsPageScrollTop > 0 && typeof accountsPageEl.scrollTop === 'number') {
      accountsPageEl.scrollTop = savedAccountsPageScrollTop;
    } else if (targetCustomPage === 'models' && modelsPageEl && savedModelsPageScrollTop > 0 && typeof modelsPageEl.scrollTop === 'number') {
      modelsPageEl.scrollTop = savedModelsPageScrollTop;
    } else if (targetCustomPage === 'composer-glow' && glowPageEl && savedGlowPageScrollTop > 0 && typeof glowPageEl.scrollTop === 'number') {
      glowPageEl.scrollTop = savedGlowPageScrollTop;
    }
    if (hasAsyncRefocus) {
      Promise.resolve().then(() => {
        if (disposed || !hostSelected) return;
        if (!verifyHostPagePresented()) {
          syncModalMount();
          applyHostPageActivePresentation();
        }
        if (focusTargetId || focusSelector) {
          focusAndScrollTarget({
            page: targetCustomPage,
            targetId: focusTargetId,
            targetSelector: focusSelector,
            expandTarget,
            highlight: opts?.highlight === true,
            highlightTarget: opts?.highlightTarget === true
          });
        }
      });
    }
    const ensurePresented = () => {
      if (!disposed && hostSelected && !verifyHostPagePresented()) {
        syncModalMount();
        applyHostPageActivePresentation();
      }
    };
    if (activeEnsureTimer) clearTimeout(activeEnsureTimer);
    activeEnsureTimer = setTimeout(() => { activeEnsureTimer = null; ensurePresented(); }, 35);
    if (activeLateEnsureTimer) clearTimeout(activeLateEnsureTimer);
    activeLateEnsureTimer = setTimeout(() => { activeLateEnsureTimer = null; ensurePresented(); }, 120);
    try { onHostPageActivated?.({ section: opts?.section || null, page: targetCustomPage, subpage: activeSettingsSubpage }); } catch { }
    return verifyHostPagePresented();
  }

  function bindNavButtonEvents(btn, targetPage = 'settings') {
    if (!btn || btn.__agHsCtrlToken === controllerToken) return btn;
    btn.__agHsCtrlToken = controllerToken;
    const triggerOpen = (e) => {
      if (disposed) return;
      e?.stopPropagation?.();
      e?.preventDefault?.();
      if (targetPage === 'settings' && hostSelected && activeCustomPage === 'settings' && activeSettingsView === 'subpage') {
        backToSettingsHub();
        return;
      }
      activateHostPage({ page: targetPage });
    };
    btn.addEventListener?.('click', triggerOpen);
    btn.addEventListener?.('keydown', (e) => {
      if (disposed) return;
      const key = e?.key;
      if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
        triggerOpen(e);
        return;
      }
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
        const keyNavScope = navGroupSectionEl || activeSidebar || activeNavList || btn.parentElement;
        const navList = keyNavScope
          ? Array.from(keyNavScope.querySelectorAll?.('.ag-cm-host-nav-item:not([disabled])') || []).filter((n) => !n.hidden)
          : [];
        const idx = navList.indexOf(btn);
        if (idx >= 0 && navList.length > 1) {
          e.preventDefault?.();
          const nextIdx = key === 'Home'
            ? 0
            : (key === 'End'
              ? navList.length - 1
              : (idx + (key === 'ArrowDown' ? 1 : -1) + navList.length) % navList.length);
          try { navList[nextIdx]?.focus?.({ preventScroll: true }); } catch { }
        }
      }
    });
    return btn;
  }

  function createCompactNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_COMPACT_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_COMPACT_SVG, t('compactProgress.navLabel'));
    return bindNavButtonEvents(btn, 'compaction');
  }

  function createCompactPageElement() {
    const wrap = document.createElement('section');
    wrap.id = PAGE_COMPACT_ID;
    wrap.setAttribute('data-ag-no-drag-surface', 'true');
    wrap.setAttribute('data-native-scrollbar', 'true');
    wrap.setAttribute('aria-label', t('compactProgress.navLabel'));
    wrap.tabIndex = 0;
    wrap.hidden = true;
    wrap.scrollTop = 0;
    wrap.addEventListener?.('scroll', () => {
      if (hostSelected && activeCustomPage === 'compaction' && typeof wrap.scrollTop === 'number') {
        savedCompactPageScrollTop = wrap.scrollTop;
      }
    }, { passive: true });
    compactPageShadow = typeof wrap.attachShadow === 'function' ? wrap.attachShadow({ mode: 'open' }) : null;
    const uiTarget = compactPageShadow || wrap;

    const cssText = typeof buildNativeSettingsPageCss === 'function'
      ? buildNativeSettingsPageCss()
      : ':host { display: block; width: 100%; height: auto; overflow: visible; }';
    const htmlText = typeof buildCompactionProgressPageHtml === 'function'
      ? buildCompactionProgressPageHtml()
      : `<section id="ag-cp-root" class="ag-ns-page"><h1>${t('compactProgress.navLabel')}</h1></section>`;

    const styleEl = document.createElement('style');
    styleEl.id = 'ag-cm-hs-compact-style';
    styleEl.textContent = cssText;

    if (compactPageShadow) {
      const containerWrap = document.createElement('div');
      containerWrap.innerHTML = htmlText;
      compactPageShadow.appendChild(styleEl);
      if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(compactPageShadow);
      const kids = Array.from(containerWrap.children || []);
      if (kids.length > 0) {
        for (const kid of kids) compactPageShadow.appendChild(kid);
      } else {
        compactPageShadow.appendChild(containerWrap);
      }
    } else {
      wrap.innerHTML = htmlText;
    }

    const bindAction = (id, handler) => {
      const elNode = (uiTarget.getElementById ? uiTarget.getElementById(id) : null) || uiTarget.querySelector?.(`#${id}`);
      if (elNode && !elNode.__agCpBound) {
        elNode.__agCpBound = true;
        elNode.addEventListener?.('click', handler);
      }
    };
    bindAction('ag-cp-btn-open-settings', () => activateHostPage({ page: 'settings', section: 'rehydrate-hook-card', highlightTarget: true }));
    bindAction('ag-cp-btn-refresh', () => {
      if (typeof onNativeAction === 'function') onNativeAction('compactionRefresh', null);
    });
    bindAction('ag-cp-btn-manual-compact', () => {
      if (typeof onNativeAction === 'function') onNativeAction('manualCompactNow', null);
    });

    compactPageEl = wrap;
    return wrap;
  }

  function createAccountsNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_ACCOUNTS_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_ACCOUNTS_SVG, t('accountsPage.navLabel'));
    return bindNavButtonEvents(btn, 'accounts');
  }

  function createAccountsPageElement() {
    const wrap = document.createElement('section');
    wrap.id = PAGE_ACCOUNTS_ID;
    wrap.setAttribute('data-ag-no-drag-surface', 'true');
    wrap.setAttribute('data-native-scrollbar', 'true');
    wrap.setAttribute('aria-label', t('accountsPage.navLabel'));
    wrap.tabIndex = 0;
    wrap.hidden = true;
    wrap.scrollTop = 0;
    wrap.addEventListener?.('scroll', () => {
      if (hostSelected && activeCustomPage === 'accounts' && typeof wrap.scrollTop === 'number') {
        savedAccountsPageScrollTop = wrap.scrollTop;
      }
    }, { passive: true });
    accountsPageShadow = typeof wrap.attachShadow === 'function' ? wrap.attachShadow({ mode: 'open' }) : null;
    const uiTarget = accountsPageShadow || wrap;

    const cssText = typeof buildNativeSettingsPageCss === 'function'
      ? buildNativeSettingsPageCss()
      : ':host { display: block; width: 100%; height: auto; overflow: visible; }';
    const htmlText = typeof buildHostAccountsPageHtml === 'function'
      ? buildHostAccountsPageHtml()
      : `<section id="ag-ac-root" class="ag-ns-page"><h1>${t('accountsPage.navLabel')}</h1></section>`;

    const styleEl = document.createElement('style');
    styleEl.id = 'ag-cm-hs-accounts-style';
    styleEl.textContent = `${cssText}\n${buildAccountsUpgradeExtraCss()}`;

    if (accountsPageShadow) {
      const containerWrap = document.createElement('div');
      containerWrap.innerHTML = htmlText;
      accountsPageShadow.appendChild(styleEl);
      if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(accountsPageShadow);
      const kids = Array.from(containerWrap.children || []);
      if (kids.length > 0) {
        for (const kid of kids) accountsPageShadow.appendChild(kid);
      } else {
        accountsPageShadow.appendChild(containerWrap);
      }
    } else {
      wrap.innerHTML = htmlText;
    }

    enhanceAccountsPageToolbar(uiTarget);

    if (typeof initHostAccountsPage === 'function') {
      initHostAccountsPage(uiTarget, {
        onChange: (key, value, meta) => {
          if (typeof onNativeSettingChange === 'function') onNativeSettingChange(key, value, meta);
        },
        onAction: (actionName, payload) => {
          if (actionName === 'refreshCurrent' || actionName === 'refreshAll') {
            void refreshAllAccounts();
            return;
          }
          if (typeof onAccountsPageAction === 'function') {
            onAccountsPageAction(actionName, payload);
            return;
          }
          if (typeof onNativeAction === 'function') onNativeAction(actionName, payload);
        }
      });
    }

    accountsPageEl = wrap;
    return wrap;
  }

  function buildHostModelsPageCss() {
    return `
      :host {
        --ag-ns-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #18181b));
        --ag-ns-card-bg: var(--ag-panel-card, rgba(255, 255, 255, 0.035));
        --ag-ns-inset-bg: rgba(255, 255, 255, 0.055);
        --ag-ns-border: rgba(255, 255, 255, 0.11);
        --ag-ns-text: var(--ag-host-fg, #ececef);
        --ag-ns-muted: var(--ag-host-fg-muted, #9ca3af);
        --ag-ns-accent: var(--ag-host-accent, var(--primary, #3274f6));
        --ag-text-primary: var(--ag-host-fg, #ececef);
        --ag-text-secondary: var(--ag-host-fg-secondary, #d4d4d8);
        --ag-text-muted: var(--ag-host-fg-muted, #9ca3af);
        color-scheme: dark;
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])),
      :host([data-panel-tone="light"]) {
        --ag-ns-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
        --ag-ns-card-bg: var(--ag-panel-card, #ffffff);
        --ag-ns-inset-bg: #f4f5f8;
        --ag-ns-border: rgba(15, 23, 42, 0.13);
        --ag-ns-text: var(--ag-host-fg, #18181b);
        --ag-ns-muted: var(--ag-host-fg-muted, #52525b);
        --ag-ns-accent: var(--ag-host-accent, var(--primary, #2563eb));
        --ag-text-primary: var(--ag-host-fg, #18181b);
        --ag-text-secondary: var(--ag-host-fg-secondary, #3f3f46);
        --ag-text-muted: var(--ag-host-fg-muted, #52525b);
        color-scheme: light;
      }
      .ag-models-page {
        max-width: 980px;
        padding: 14px 20px 36px;
        color: var(--ag-ns-text);
      }
      .ag-models-page .ag-ns-header {
        margin-bottom: 10px;
        padding-inline-end: 40px;
      }
      .ag-models-page .ag-ns-title {
        font-size: 20px;
        line-height: 1.25;
        margin: 0 0 2px;
      }
      .ag-models-page .ag-ns-subtitle {
        font-size: 12px;
        margin: 0;
      }
      .ag-models-slot {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-width: 0;
        container-type: inline-size;
      }
      .ag-models-slot #pane-ctx-models {
        display: flex !important;
        flex-direction: column;
        gap: 10px;
        padding: 0 !important;
        margin: 0 !important;
        width: 100%;
        min-width: 0;
        color: var(--ag-ns-text, #ececef);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.45;
      }
      #ag-md-root.ag-models-page {
        max-width: 100% !important;
        padding: 16px 40px 36px 24px !important;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      #ag-md-root.ag-models-page > .ag-ns-header {
        margin-bottom: 12px !important;
      }
      .ag-models-slot,
      .ag-models-slot #pane-ctx-models,
      .ag-models-slot .ctx-models-workspace,
      .ag-models-slot .ctx-models-sidebar-col,
      .ag-models-slot .ctx-models-detail-col {
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .ag-models-slot .ctx-proxy-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 12px 15px;
        border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--ag-ns-accent, #3274f6) 36%, var(--ag-ns-border, rgba(255, 255, 255, 0.12)));
        background: color-mix(in srgb, var(--ag-ns-accent, #3274f6) 10%, var(--ag-ns-card-bg, rgba(255, 255, 255, 0.03)));
      }
      .ag-models-slot .ctx-proxy-banner-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1 1 260px;
      }
      .ag-models-slot .ctx-proxy-banner-text strong {
        font-size: 13px;
        font-weight: 450;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-proxy-banner-text span {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.68));
        line-height: 1.45;
      }
      .ag-models-slot .ctx-cap-pending-meta-note {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.65));
        line-height: 1.45;
        margin-bottom: 8px;
        padding: 6px 10px;
        border-radius: 8px;
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.08));
      }
      .ag-models-slot .ctx-models-workspace {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .ag-models-slot .ctx-models-sidebar-col,
      .ag-models-slot .ctx-models-detail-col {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .ag-models-slot #pane-ctx-models[data-scope-mode="unified"] .ctx-models-sidebar-col {
        display: none;
      }
      .ag-models-slot .ctx-status-bar,
      .ag-models-slot .ctx-detail-card,
      .ag-models-slot .ctx-adjust-box,
      .ag-models-slot .tech-drawer,
      .ag-models-slot .ctx-models-toolbar {
        background: var(--ag-ns-card-bg, rgba(255, 255, 255, 0.03));
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.09));
        border-radius: 12px;
        padding: 12px 15px;
        box-sizing: border-box;
      }
      :host([data-theme="light"]) .ag-models-slot .ctx-status-bar,
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-status-bar,
      :host([data-theme="light"]) .ag-models-slot .ctx-detail-card,
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-detail-card,
      :host([data-theme="light"]) .ag-models-slot .ctx-adjust-box,
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-adjust-box,
      :host([data-theme="light"]) .ag-models-slot .tech-drawer,
      :host([data-panel-tone="light"]) .ag-models-slot .tech-drawer,
      :host([data-theme="light"]) .ag-models-slot .ctx-models-toolbar,
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-models-toolbar {
        background: var(--ag-ns-card-bg, #ffffff);
        border-color: var(--ag-ns-border, rgba(15, 23, 42, 0.10));
      }
      .ag-models-slot .ctx-status-bar-main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .ag-models-slot .ctx-status-left {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .ag-models-slot .ctx-client-status-text {
        font-size: 13px;
        font-weight: 400;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-status-subnote,
      .ag-models-slot .ctx-manual-restart-note,
      .ag-models-slot .ctx-selector-hint,
      .ag-models-slot .ctx-plain-help,
      .ag-models-slot .ctx-validation-msg,
      .ag-models-slot .ctx-reset-notice {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.62));
        line-height: 1.55;
      }
      .ag-models-slot .ctx-status-subnote,
      .ag-models-slot .ctx-manual-restart-note {
        margin-top: 8px;
      }
      .ag-models-slot .ctx-restart-confirm {
        margin-top: 12px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.12));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.08));
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .ag-models-slot .ctx-restart-confirm[hidden],
      .ag-models-slot [hidden] {
        display: none !important;
      }
      .ag-models-slot .ctx-restart-confirm-actions,
      .ag-models-slot .ctx-pref-actions,
      .ag-models-slot .unlock-actions-row,
      .ag-models-slot .unlock-result-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .ag-models-slot .key-pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 400;
        line-height: 1.3;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.12));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.14));
        color: var(--ag-ns-text, #ececef);
        max-width: 100%;
        white-space: normal;
        overflow-wrap: anywhere;
        box-sizing: border-box;
      }
      .ag-models-slot .key-pill.pill-ok {
        border-color: rgba(16, 185, 129, 0.35);
        background: rgba(16, 185, 129, 0.14);
        color: #34d399;
      }
      .ag-models-slot .key-pill.pill-warn {
        border-color: rgba(245, 158, 11, 0.35);
        background: rgba(245, 158, 11, 0.14);
        color: #f59e0b;
      }
      .ag-models-slot .key-pill.pill-danger {
        border-color: rgba(239, 68, 68, 0.35);
        background: rgba(239, 68, 68, 0.14);
        color: #ef4444;
      }
      .ag-models-slot .key-pill.pill-info {
        border-color: rgba(56, 189, 248, 0.35);
        background: rgba(56, 189, 248, 0.14);
        color: #38bdf8;
      }
      :host([data-theme="light"]) .ag-models-slot .key-pill.pill-ok,
      :host([data-panel-tone="light"]) .ag-models-slot .key-pill.pill-ok { color: #047857; }
      :host([data-theme="light"]) .ag-models-slot .key-pill.pill-warn,
      :host([data-panel-tone="light"]) .ag-models-slot .key-pill.pill-warn { color: #b45309; }
      :host([data-theme="light"]) .ag-models-slot .key-pill.pill-info,
      :host([data-panel-tone="light"]) .ag-models-slot .key-pill.pill-info { color: #0369a1; }
      .ag-models-slot .ctx-scope-mode-toggle {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }
      .ag-models-slot .ctx-mode-tab-btn {
        appearance: none;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 3px;
        text-align: start;
        padding: 10px 14px;
        border-radius: 12px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.10));
        background: var(--ag-ns-card-bg, rgba(255, 255, 255, 0.03));
        color: var(--ag-ns-text, #ececef);
        cursor: pointer;
        transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
      }
      .ag-models-slot .ctx-mode-tab-btn:hover {
        border-color: var(--ag-ns-accent, #3274f6);
      }
      .ag-models-slot .ctx-mode-tab-btn.is-active {
        border-color: var(--ag-ns-accent, #3274f6);
        background: color-mix(in srgb, var(--ag-ns-accent, #3274f6) 11%, var(--ag-ns-card-bg, transparent));
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--ag-ns-accent, #3274f6) 28%, transparent);
      }
      .ag-models-slot .ctx-mode-tab-title {
        font-size: 13.5px;
        font-weight: 450;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-mode-tab-desc {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.62));
      }
      .ag-models-slot .ctx-header-model-ctrl {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }
      .ag-models-slot .ctx-selector-role-lbl {
        font-size: 12.5px;
        font-weight: 400;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.66));
      }
      .ag-models-slot .ag-dropdown-wrapper {
        position: relative;
        min-width: 240px;
        flex: 0 1 320px;
      }
      .ag-models-slot .ag-dropdown-trigger {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        height: 34px;
        padding: 0 12px;
        border-radius: 8px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.14));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.08));
        color: var(--ag-ns-text, #ececef);
        font-size: 12.5px;
        cursor: pointer;
      }
      .ag-models-slot .ag-dropdown-menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 4px);
        z-index: 40;
        max-height: 280px;
        overflow-y: auto;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.14));
        background: var(--ag-ns-bg, #1c1d21);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.34);
        padding: 4px;
        display: none;
      }
      .ag-models-slot .ag-dropdown-menu.open,
      .ag-models-slot .ag-dropdown-wrapper.open .ag-dropdown-menu {
        display: block;
      }
      .ag-models-slot .ag-dropdown-group-header {
        font-size: 11px;
        font-weight: 450;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.56));
        padding: 6px 8px 3px;
      }
      .ag-models-slot .ag-dropdown-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 9px;
        border-radius: 7px;
        font-size: 12.5px;
        color: var(--ag-ns-text, #ececef);
        cursor: pointer;
      }
      .ag-models-slot .ag-dropdown-item:hover,
      .ag-models-slot .ag-dropdown-item.selected {
        background: color-mix(in srgb, var(--ag-ns-accent, #3274f6) 16%, transparent);
      }
      .ag-models-slot .ctx-model-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .ag-models-slot .ctx-model-group,
      .ag-models-slot .ctx-vendor-group {
        background: var(--ag-ns-card-bg);
        border: 1px solid var(--ag-ns-border);
        border-radius: 12px;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ag-models-slot .ctx-model-group-hdr,
      .ag-models-slot .ctx-vendor-header {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 12px;
        font-weight: 450;
        color: var(--ag-ns-muted);
        margin-bottom: 4px;
      }
      .ag-models-slot .ctx-vendor-items {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 8px;
      }
      .ag-models-slot .ctx-product-row,
      .ag-models-slot .ctx-model-row {
        appearance: none;
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 12px;
        border-radius: 9px;
        border: 1px solid var(--ag-ns-border);
        background: var(--ag-ns-inset-bg);
        color: var(--ag-ns-text);
        font-family: inherit;
        font-size: 12.5px;
        cursor: pointer;
        text-align: start;
        transition: border-color 140ms ease, background-color 140ms ease;
      }
      .ag-models-slot .ctx-product-row:hover,
      .ag-models-slot .ctx-product-row.is-active,
      .ag-models-slot .ctx-model-row.is-selected,
      .ag-models-slot .ctx-model-row:hover {
        border-color: var(--ag-ns-accent);
        background: color-mix(in srgb, var(--ag-ns-accent) 12%, var(--ag-ns-card-bg));
      }
      .ag-models-slot .ctx-product-row-left,
      .ag-models-slot .ctx-product-row-right {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      .ag-models-slot .ctx-product-row-name {
        font-weight: 400;
        color: var(--ag-ns-text);
        overflow-wrap: anywhere;
        text-wrap: pretty;
      }
      .ag-models-slot .ctx-product-row-val {
        font-size: 11px;
        color: var(--ag-ns-muted);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .ag-models-slot .ctx-model-quota-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 7px 1px 4px;
        border-radius: 999px;
        background: rgba(127, 127, 127, 0.12);
        border: 1px solid rgba(127, 127, 127, 0.22);
        font-size: 10.5px;
        font-weight: 450;
        line-height: 15px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-ns-muted);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .ag-models-slot .ctx-model-quota-prefix {
        font-weight: 400;
        opacity: 0.85;
      }
      .ag-models-slot .ctx-quota-ring-svg {
        width: 12px;
        height: 12px;
        display: block;
        flex-shrink: 0;
        overflow: visible;
      }
      .ag-models-slot .ctx-quota-ring-track {
        stroke: rgba(160, 160, 172, 0.26);
      }
      .ag-models-slot .ctx-quota-ring-fill {
        stroke: #22c55e;
      }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="available"] {
        background: rgba(34, 197, 94, 0.11);
        border-color: rgba(34, 197, 94, 0.30);
        color: #4ade80;
      }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="available"] .ctx-quota-ring-fill { stroke: #22c55e; }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="low"] {
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.34);
        color: #fbbf24;
      }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="low"] .ctx-quota-ring-fill { stroke: #f59e0b; }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="exhausted"] {
        background: rgba(239, 68, 68, 0.12);
        border-color: rgba(239, 68, 68, 0.34);
        color: #f87171;
      }
      .ag-models-slot .ctx-model-quota-chip[data-quota-state="exhausted"] .ctx-quota-ring-fill { stroke: #ef4444; }
      :host([data-theme="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="available"],
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="available"] {
        background: rgba(22, 163, 74, 0.10);
        border-color: rgba(22, 163, 74, 0.28);
        color: #15803d;
      }
      :host([data-theme="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="low"],
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="low"] {
        background: rgba(217, 119, 6, 0.10);
        border-color: rgba(217, 119, 6, 0.30);
        color: #b45309;
      }
      :host([data-theme="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="exhausted"],
      :host([data-panel-tone="light"]) .ag-models-slot .ctx-model-quota-chip[data-quota-state="exhausted"] {
        background: rgba(220, 38, 38, 0.10);
        border-color: rgba(220, 38, 38, 0.30);
        color: #b91c1c;
      }
      .ag-models-slot .ag-dropdown-badge,
      .ag-models-slot .ctx-product-row-history-tag,
      .ag-models-slot .ctx-product-row-unavailable-tag,
      .ag-models-slot .ctx-product-row-notice-tag {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 400;
        border: 1px solid var(--ag-ns-border);
        background: color-mix(in srgb, var(--ag-ns-accent) 14%, transparent);
        color: var(--ag-ns-text);
        white-space: nowrap;
      }
      .ag-models-slot .ctx-product-row-history-tag {
        background: var(--ag-ns-inset-bg);
        color: var(--ag-ns-muted);
      }
      .ag-models-slot .ctx-card-top {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-bottom: 14px;
      }
      .ag-models-slot .ctx-card-vendor-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.62));
      }
      .ag-models-slot .ctx-card-vendor-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .ag-models-slot .ag-vendor-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--ag-ns-accent, #3274f6);
        display: inline-block;
      }
      .ag-models-slot .ctx-card-product-name {
        font-size: 17px;
        font-weight: 450;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-card-efforts-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.62));
      }
      .ag-models-slot .ctx-summary-highlight-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
        gap: 10px;
        margin-bottom: 14px;
      }
      .ag-models-slot .ctx-summary-item {
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.08));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.06));
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .ag-models-slot .ctx-summary-label,
      .ag-models-slot .ctx-cap-lbl {
        font-size: 11.5px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.60));
      }
      .ag-models-slot .ctx-summary-value,
      .ag-models-slot .ctx-cap-val {
        font-size: 13.5px;
        font-weight: 450;
        color: var(--ag-ns-text, #ececef);
        font-variant-numeric: tabular-nums;
      }
      .ag-models-slot .ctx-summary-length-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ag-models-slot .ctx-cap-ref-card {
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.08));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.04));
        padding: 12px 14px;
        margin-bottom: 12px;
      }
      .ag-models-slot .ctx-cap-ref-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px 14px;
      }
      .ag-models-slot .ctx-cap-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .ag-models-slot .ctx-cap-val {
        text-wrap: balance;
      }
      .ag-models-slot #ctx-cap-range {
        white-space: nowrap;
      }
      .ag-models-slot .ctx-cap-note {
        font-size: 11px;
        color: var(--ag-ns-muted);
        line-height: 1.4;
        text-wrap: pretty;
      }
      .ag-models-slot .ctx-cap-item-wide {
        grid-column: 1 / -1;
        padding-top: 6px;
        border-top: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.07));
      }
      .ag-models-slot .ctx-cap-sub {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.68));
      }
      .ag-models-slot .ctx-cap-verify-strip {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.07));
        font-size: 12px;
      }
      .ag-models-slot .ctx-cap-v-cell em {
        font-style: normal;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.6));
        margin-inline-end: 4px;
      }
      .ag-models-slot .ctx-preset-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 9px;
        margin-bottom: 14px;
      }
      .ag-models-slot .ctx-preset-btn {
        appearance: none;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 3px;
        text-align: start;
        padding: 11px 13px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.10));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.06));
        color: var(--ag-ns-text, #ececef);
        cursor: pointer;
        transition: border-color 140ms ease, background-color 140ms ease;
      }
      .ag-models-slot .ctx-preset-btn:hover {
        border-color: var(--ag-ns-accent, #3274f6);
      }
      .ag-models-slot .ctx-preset-btn[aria-pressed="true"],
      .ag-models-slot .ctx-custom-input-wrap.is-custom {
        border-color: var(--ag-ns-accent);
        background: color-mix(in srgb, var(--ag-ns-accent) 13%, var(--ag-ns-card-bg));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-ns-accent) 48%, transparent);
      }
      .ag-models-slot .ctx-preset-btn[aria-pressed="true"] .ctx-preset-title::before {
        content: "✓";
        margin-inline-end: 5px;
      }
      .ag-models-slot .ctx-preset-btn:focus-visible {
        outline: 2px solid var(--ag-ns-accent);
        outline-offset: 2px;
      }
      .ag-models-slot .ctx-custom-input-wrap:focus-within {
        outline: none;
        box-shadow: none;
        border-color: color-mix(in srgb, var(--ag-ns-text, #ececef) 30%, var(--ag-ns-border, rgba(255, 255, 255, 0.14)));
      }
      .ag-models-slot .ctx-preset-title {
        font-size: 13px;
        font-weight: 450;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-preset-sub {
        font-size: 11.5px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.60));
        text-wrap: balance;
      }
      .ag-models-slot .ctx-custom-row {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }
      .ag-models-slot .ctx-small-label {
        font-size: 12.5px;
        font-weight: 400;
        color: var(--ag-ns-text, #ececef);
      }
      .ag-models-slot .ctx-custom-input-wrap {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 0 12px;
        height: 34px;
        border-radius: 8px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.14));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.08));
      }
      .ag-models-slot .ctx-custom-input {
        border: 0;
        outline: 0;
        background: transparent;
        color: var(--ag-ns-text, #ececef);
        font-size: 13px;
        font-variant-numeric: tabular-nums;
        width: 290px;
        min-width: 180px;
        max-width: 100%;
      }
      .ag-models-slot .ctx-input-unit {
        font-size: 11.5px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.56));
      }
      .ag-models-slot .ctx-pref-actions {
        margin-top: 12px;
        margin-bottom: 10px;
      }
      .ag-models-slot .unlock-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 32px;
        padding: 0 14px;
        border-radius: 8px;
        font-size: 12.5px;
        font-weight: 400;
        cursor: pointer;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.14));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.10));
        color: var(--ag-ns-text, #ececef);
        transition: background-color 140ms ease, border-color 140ms ease;
      }
      .ag-models-slot .unlock-btn:hover {
        border-color: var(--ag-ns-accent, #3274f6);
      }
      .ag-models-slot .unlock-btn-primary {
        background: var(--ag-ns-accent, #3274f6);
        border-color: var(--ag-ns-accent, #3274f6);
        color: #ffffff;
      }
      .ag-models-slot .unlock-btn-primary:hover {
        filter: brightness(1.06);
      }
      .ag-models-slot .ctx-text-action-btn,
      .ag-models-slot .ctx-mini-link-btn,
      .ag-models-slot .unlock-copy-link-btn {
        appearance: none;
        background: transparent;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.14));
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.72));
        border-radius: 8px;
        height: 30px;
        padding: 0 11px;
        font-size: 12px;
        cursor: pointer;
      }
      .ag-models-slot .ctx-text-action-btn:hover,
      .ag-models-slot .ctx-mini-link-btn:hover,
      .ag-models-slot .unlock-copy-link-btn:hover {
        color: var(--ag-ns-text, #ececef);
        border-color: var(--ag-ns-accent, #3274f6);
      }
      .ag-models-slot .drawer-trigger {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        background: transparent;
        border: 0;
        padding: 4px 0;
        color: var(--ag-ns-text, #ececef);
        font-size: 13px;
        font-weight: 400;
        cursor: pointer;
      }
      .ag-models-slot .drawer-arrow {
        font-size: 11.5px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.56));
      }
      .ag-models-slot .drawer-body {
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.08));
      }
      .ag-models-slot .ctx-card-metrics {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ag-models-slot .ctx-metric-row {
        display: grid;
        grid-template-columns: 110px minmax(0, 1fr) auto;
        gap: 10px;
        align-items: center;
        font-size: 12.5px;
      }
      .ag-models-slot .ctx-metric-label,
      .ag-models-slot .ctx-metric-side {
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.58));
        font-size: 12px;
      }
      .ag-models-slot .unlock-notice-list {
        margin: 0 0 12px;
        padding-inline-start: 18px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.72));
      }
      .ag-models-slot .unlock-meta-dl {
        display: grid;
        grid-template-columns: 130px minmax(0, 1fr);
        gap: 6px 12px;
        margin: 10px 0;
        font-size: 12px;
      }
      .ag-models-slot .unlock-meta-dl dt {
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.58));
      }
      .ag-models-slot .unlock-meta-dl dd {
        margin: 0;
        color: var(--ag-ns-text, #ececef);
        word-break: break-all;
      }
      .ag-models-slot .unlock-result-box {
        margin-top: 12px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.12));
        background: var(--ag-ns-inset-bg, rgba(128, 128, 128, 0.08));
        font-size: 12.5px;
      }
      .ag-models-slot .unlock-credit-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.08));
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(255, 255, 255, 0.6));
      }
      .ag-models-slot .unlock-author-link {
        color: var(--ag-ns-accent, #3274f6);
        text-decoration: none;
      }
      .ag-models-slot .unlock-author-link:hover {
        text-decoration: underline;
      }
      @container (min-width: 600px) {
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-status-bar {
          padding: 8px 12px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-mode-tab-btn {
          padding: 7px 12px;
          gap: 2px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-mode-tab-title {
          font-size: 12.5px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-mode-tab-desc {
          font-size: 11px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-models-workspace {
          display: grid;
          grid-template-columns: clamp(214px, 32%, 268px) minmax(0, 1fr);
          gap: 12px;
          align-items: start;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-models-sidebar-col {
          gap: 8px;
          position: static;
          height: auto !important;
          max-height: none !important;
          overflow: visible !important;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-model-list {
          max-height: none !important;
          height: auto !important;
          overflow: visible !important;
          padding-inline-end: 0;
          padding-bottom: 12px;
          gap: 8px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-model-group {
          padding: 8px 9px;
          gap: 5px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-product-row {
          flex-direction: column;
          align-items: stretch;
          gap: 4px;
          padding: 7px 9px;
          font-size: 12px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-product-row-left {
          width: 100%;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 6px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-product-row-name {
          flex: 1 1 auto;
          min-width: 0;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-product-row-right {
          width: 100%;
          justify-content: space-between;
          gap: 6px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-models-detail-col {
          gap: 8px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-detail-card,
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-adjust-box {
          padding: 10px 13px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-card-top {
          margin-bottom: 6px;
          gap: 2px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-card-product-name {
          font-size: 15px;
          line-height: 1.25;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-card-efforts-row {
          font-size: 11.5px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-summary-highlight-grid {
          grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr);
          gap: 6px;
          margin-bottom: 7px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-summary-item {
          padding: 6px 9px;
          gap: 2px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-summary-label,
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-lbl {
          font-size: 11px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-summary-value {
          font-size: 12.5px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-val {
          font-size: 12px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-ref-card {
          padding: 7px 10px;
          margin-bottom: 6px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-ref-grid {
          gap: 6px 8px;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.48fr);
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] #ctx-cap-range {
          white-space: nowrap;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-item-wide {
          padding-top: 4px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-sub {
          font-size: 11px;
          line-height: 1.35;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-verify-strip {
          margin-top: 5px;
          padding-top: 5px;
          gap: 8px;
          font-size: 11px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-grid {
          gap: 6px;
          margin-bottom: 8px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-btn {
          padding: 6px 9px;
          gap: 1px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-title {
          font-size: 12px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-btn {
          padding: 6px 10px;
          gap: 2px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-grid {
          gap: 6px;
          margin-bottom: 7px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-detail-card {
          padding: 10px 13px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-card-top {
          margin-bottom: 6px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-preset-sub {
          font-size: 10.5px;
          line-height: 1.25;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-custom-row {
          margin-bottom: 4px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-custom-input-wrap {
          height: 30px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-pref-actions {
          margin-top: 7px;
          margin-bottom: 4px;
        }
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-plain-help {
          font-size: 11px;
          line-height: 1.35;
        }
      }
      @container (min-width: 600px) and (max-width: 725px) {
        .ag-models-slot #pane-ctx-models[data-scope-mode="per_model"] .ctx-cap-ref-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @container (max-width: 450px) {
        .ag-models-slot #ctx-cap-range {
          white-space: normal;
        }
        .ag-models-slot .ctx-scope-mode-toggle,
        .ag-models-slot .ctx-summary-highlight-grid,
        .ag-models-slot .ctx-cap-ref-grid,
        .ag-models-slot .ctx-preset-grid {
          grid-template-columns: 1fr;
        }
      }
    `;
  }

  function mountModelsPaneIntoHost() {
    if (!modelsPageEl) createModelsPageElement();
    const mdRoot = modelsPageShadow || modelsPageEl;
    const slot = mdRoot && typeof mdRoot.getElementById === 'function'
      ? mdRoot.getElementById('ag-models-host-slot')
      : mdRoot?.querySelector?.('#ag-models-host-slot');
    const pane = typeof getModelsPaneElement === 'function' ? getModelsPaneElement() : null;
    if (!slot || !pane) return false;
    if (!modelsPaneHome && pane.parentNode && pane.parentNode !== slot) {
      modelsPaneHome = { parent: pane.parentNode, next: pane.nextSibling };
    }
    if (pane.parentNode !== slot) {
      slot.appendChild(pane);
    }
    pane.hidden = false;
    if (pane.style) pane.style.display = '';
    pane.classList?.add?.('is-host-models-page');
    try { onModelsPageActivated?.(); } catch { }
    return true;
  }

  function restoreModelsPaneHome() {
    const pane = typeof getModelsPaneElement === 'function' ? getModelsPaneElement() : null;
    if (!pane || !modelsPaneHome || !modelsPaneHome.parent) return false;
    if (pane.parentNode !== modelsPaneHome.parent) {
      try {
        const ref = modelsPaneHome.next && modelsPaneHome.next.parentNode === modelsPaneHome.parent
          ? modelsPaneHome.next
          : null;
        modelsPaneHome.parent.insertBefore(pane, ref);
      } catch { }
    }
    pane.classList?.remove?.('is-host-models-page');
    return true;
  }

  function createModelsNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_MODELS_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_MODELS_SVG, getModelsNavLabel());
    return bindNavButtonEvents(btn, 'models');
  }

  function createModelsPageElement() {
    const wrap = document.createElement('section');
    wrap.id = PAGE_MODELS_ID;
    wrap.setAttribute('data-ag-no-drag-surface', 'true');
    wrap.setAttribute('data-native-scrollbar', 'true');
    wrap.setAttribute('aria-label', getModelsNavLabel());
    wrap.tabIndex = 0;
    wrap.hidden = true;
    wrap.scrollTop = 0;
    wrap.addEventListener?.('scroll', () => {
      if (hostSelected && activeCustomPage === 'models' && typeof wrap.scrollTop === 'number') {
        savedModelsPageScrollTop = wrap.scrollTop;
      }
    }, { passive: true });
    modelsPageShadow = typeof wrap.attachShadow === 'function' ? wrap.attachShadow({ mode: 'open' }) : null;
    const uiTarget = modelsPageShadow || wrap;

    const baseCss = typeof buildNativeSettingsPageCss === 'function'
      ? buildNativeSettingsPageCss()
      : ':host { display: block; width: 100%; height: auto; overflow: visible; }';
    const extModelsCss = typeof buildExternalModelsCenterCss === 'function'
      ? buildExternalModelsCenterCss()
      : '';
    const cssText = `${baseCss}\n${buildHostModelsPageCss()}\n${extModelsCss}`;
    const modelsTitle = getModelsNavLabel();
    const htmlText = `
<section id="ag-md-root" class="ag-ns-page ag-models-page" aria-label="${modelsTitle}">
  <header class="ag-ns-header">
    <div class="ag-ns-title-wrap">
      <h1 id="ag-md-title" class="ag-ns-title" data-i18n="modelsPage.navLabel">${modelsTitle}</h1>
      <p id="ag-md-subtitle" class="ag-ns-subtitle" data-i18n="ns.cat.models.desc">${t('ns.cat.models.desc')}</p>
    </div>
  </header>
  <div id="ag-models-host-slot" class="ag-models-slot"></div>
</section>`;

    const styleEl = document.createElement('style');
    styleEl.id = 'ag-cm-hs-models-style';
    styleEl.textContent = cssText;

    if (modelsPageShadow) {
      const containerWrap = document.createElement('div');
      containerWrap.innerHTML = htmlText;
      modelsPageShadow.appendChild(styleEl);
      if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(modelsPageShadow);
      const kids = Array.from(containerWrap.children || []);
      if (kids.length > 0) {
        for (const kid of kids) modelsPageShadow.appendChild(kid);
      } else {
        modelsPageShadow.appendChild(containerWrap);
      }
    } else {
      wrap.innerHTML = htmlText;
    }

    const backHubBtn = (uiTarget.getElementById ? uiTarget.getElementById('ag-md-btn-back-hub') : null)
      || uiTarget.querySelector?.('#ag-md-btn-back-hub');
    if (backHubBtn && !backHubBtn.__agMdBackBound) {
      backHubBtn.__agMdBackBound = true;
      backHubBtn.addEventListener?.('click', () => { backToSettingsHub(); });
    }

    modelsPageEl = wrap;
    return wrap;
  }

  function createUsageBillingNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_USAGE_BILLING_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_USAGE_BILLING, t('usageBilling.title'));
    return bindNavButtonEvents(btn, 'usage-billing');
  }

  function createComposerGlowNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_GLOW_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_GLOW_SVG, t('composerGlow.navLabel'));
    return bindNavButtonEvents(btn, 'composer-glow');
  }

  function createComposerGlowPageElement() {
    const wrap = document.createElement('section');
    wrap.id = PAGE_GLOW_ID;
    wrap.setAttribute('data-ag-no-drag-surface', 'true');
    wrap.setAttribute('data-native-scrollbar', 'true');
    wrap.setAttribute('aria-label', t('composerGlow.navLabel'));
    wrap.tabIndex = 0;
    wrap.hidden = true;
    wrap.scrollTop = 0;
    wrap.addEventListener?.('scroll', () => {
      if (hostSelected && activeCustomPage === 'composer-glow' && typeof wrap.scrollTop === 'number') {
        savedGlowPageScrollTop = wrap.scrollTop;
      }
    }, { passive: true });
    glowPageShadow = typeof wrap.attachShadow === 'function' ? wrap.attachShadow({ mode: 'open' }) : null;
    const uiTarget = glowPageShadow || wrap;

    const cssText = typeof buildNativeSettingsPageCss === 'function'
      ? buildNativeSettingsPageCss()
      : ':host { display: block; width: 100%; height: auto; overflow: visible; }';
    const htmlText = typeof buildComposerGlowPageHtml === 'function'
      ? buildComposerGlowPageHtml()
      : `<section id="ag-cg-root" class="ag-ns-page"><h1>${t('composerGlow.navLabel')}</h1></section>`;

    const styleEl = document.createElement('style');
    styleEl.id = 'ag-cm-hs-glow-style';
    styleEl.textContent = cssText;

    if (glowPageShadow) {
      const containerWrap = document.createElement('div');
      containerWrap.innerHTML = htmlText;
      glowPageShadow.appendChild(styleEl);
      if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(glowPageShadow);
      const kids = Array.from(containerWrap.children || []);
      if (kids.length > 0) {
        for (const kid of kids) glowPageShadow.appendChild(kid);
      } else {
        glowPageShadow.appendChild(containerWrap);
      }
    } else {
      wrap.innerHTML = htmlText;
    }

    if (typeof initComposerGlowPage === 'function') {
      initComposerGlowPage(uiTarget, {
        onPatch: (patch) => {
          if (typeof onComposerGlowChange === 'function') {
            onComposerGlowChange(patch);
          } else if (typeof onNativeSettingChange === 'function') {
            onNativeSettingChange('composerGlowPatch', patch);
          }
        },
        onReset: () => {
          if (typeof onComposerGlowReset === 'function') {
            onComposerGlowReset();
          } else if (typeof onNativeAction === 'function') {
            onNativeAction('resetComposerGlow', null);
          }
        },
        onRequestUnlockFoundersGold: (payload) => {
          if (typeof onNativeAction === 'function') {
            onNativeAction('starBadgeJumpToClaim', payload || { from: 'composer-glow' });
          }
        }
      });
    }

    const backHubBtn = (uiTarget.getElementById ? uiTarget.getElementById('ag-cg-btn-back-hub') : null)
      || uiTarget.querySelector?.('#ag-cg-btn-back-hub');
    if (backHubBtn && !backHubBtn.__agCgBackBound) {
      backHubBtn.__agCgBackBound = true;
      backHubBtn.addEventListener?.('click', () => { backToSettingsHub(); });
    }
    if (typeof enhanceRangeSliders === 'function') {
      try { enhanceRangeSliders(uiTarget); } catch { }
    } else if (typeof globalThis?.enhanceRangeSliders === 'function') {
      try { globalThis.enhanceRangeSliders(uiTarget); } catch { }
    }

    glowPageEl = wrap;
    return wrap;
  }

  function createNavButton(anchorBtn) {
    const btn = document.createElement('button');
    btn.id = NAV_ID;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('data-active', 'false');
    const baseClass = sanitizeNavBaseClass(anchorBtn);
    btn.className = baseClass ? `${baseClass} ag-cm-host-nav-item` : 'ag-cm-host-nav-item';
    initNavButtonStructure(btn, NAV_ICON_BRAND_SVG, getBrandLabel());
    return bindNavButtonEvents(btn);
  }

  function findElInPage(id) {
    if (!id) return null;
    const searchRoots = [pageShadow, pageEl, accountsPageShadow, accountsPageEl, modelsPageShadow, modelsPageEl, compactPageShadow, compactPageEl, glowPageShadow, glowPageEl].filter(Boolean);
    for (const root of searchRoots) {
      if (typeof root.getElementById === 'function') {
        const hit = root.getElementById(id);
        if (hit) return hit;
      }
      if (typeof root.querySelector === 'function') {
        const hit = root.querySelector(`#${id}`);
        if (hit) return hit;
      }
    }
    if (pageEl) {
      const queue = Array.from(pageEl.children || []);
      while (queue.length) {
        const cur = queue.shift();
        if (!cur) continue;
        if (cur.id === id) return cur;
        if (cur.children && cur.children.length) queue.push(...Array.from(cur.children));
      }
    }
    return null;
  }

  function createPageElement() {
    const wrap = document.createElement('section');
    wrap.id = PAGE_ID;
    wrap.setAttribute('data-ag-no-drag-surface', 'true');
    wrap.setAttribute('data-native-scrollbar', 'true');
    wrap.setAttribute('aria-label', getSettingsAriaLabel());
    wrap.tabIndex = 0;
    wrap.hidden = true;
    wrap.scrollTop = 0;
    wrap.addEventListener?.('scroll', () => {
      if (hostSelected && typeof wrap.scrollTop === 'number') {
        savedPageScrollTop = wrap.scrollTop;
      }
    }, { passive: true });
    pageShadow = typeof wrap.attachShadow === 'function' ? wrap.attachShadow({ mode: 'open' }) : null;
    const uiTarget = pageShadow || wrap;

    const cssText = typeof buildNativeSettingsPageCss === 'function'
      ? buildNativeSettingsPageCss()
      : ':host { display: block; width: 100%; height: auto; overflow: visible; }';
    const htmlText = typeof buildNativeSettingsPageHtml === 'function'
      ? buildNativeSettingsPageHtml()
      : `<section id="ag-ns-root" class="ag-ns-page"><h1>${getBrandLabel()}</h1></section>`;

    const styleEl = document.createElement('style');
    styleEl.id = 'ag-cm-hs-workspace-style';
    styleEl.textContent = cssText;

    if (pageShadow) {
      const containerWrap = document.createElement('div');
      containerWrap.innerHTML = htmlText;
      pageShadow.appendChild(styleEl);
      if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(pageShadow);
      const kids = Array.from(containerWrap.children || []);
      if (kids.length > 0) {
        for (const kid of kids) pageShadow.appendChild(kid);
      } else {
        pageShadow.appendChild(containerWrap);
      }
    } else {
      wrap.innerHTML = htmlText;
    }
    pageEl = wrap;

    if (typeof initContextSettingsUI === 'function') {
      initContextSettingsUI(uiTarget, {
        onNavigateCategory: (catId) => {
          navigateToSettingsCategory(catId);
        },
        onBackToHub: () => {
          backToSettingsHub();
        },
        onChange: (key, value, meta) => {
          if (key === 'questionNavCapsuleEnabled') {
            persistQuestionNavCapsulePref(Boolean(value), { emitEvent: !meta?.sourceEl });
          }
          if (key === 'remoteControlMcpEnabled' || key === 'remoteControlAllowSwitch') {
            remoteControlLocalCache[key] = Boolean(value);
          }
          if (typeof onNativeSettingChange === 'function') {
            onNativeSettingChange(key, value, meta);
          }
        },
        onColorChange: (colorKey, hex) => {
          if (typeof onNativeColorChange === 'function') {
            onNativeColorChange(colorKey, hex);
          }
        },
        onResetColors: () => {
          if (typeof onNativeResetColors === 'function') {
            onNativeResetColors();
          }
        },
        onAction: (actionName, payload) => {
          if (actionName === 'refreshConfigSyncSettings') {
            remoteControlLocalCache.remoteControlMcpEnabled = undefined;
            remoteControlLocalCache.remoteControlAllowSwitch = undefined;
            if (typeof onNativeAction === 'function') {
              onNativeAction(actionName, payload);
            }
            if (!disposed) renderPage({ activeOnly: true });
            return;
          }
          const readLiveUpdateProxyPayload = () => {
            const rootNode = getActiveUiRoot();
            if (!rootNode) return undefined;
            const activeModeBtn = rootNode.querySelector?.('[data-ag-ns-seg="updateProxyMode"] .ag-ns-seg-btn.is-active');
            const inpEl = findElInPage('ag-ns-input-updateProxyUrl');
            const out = {};
            const modeVal = activeModeBtn?.getAttribute?.('data-val');
            if (modeVal === 'auto' || modeVal === 'custom' || modeVal === 'direct') {
              out.updateProxyMode = modeVal;
            }
            if (inpEl && typeof inpEl.value === 'string') {
              out.updateProxyUrl = inpEl.value.trim();
            }
            return Object.keys(out).length ? out : undefined;
          };
          if (actionName === 'checkUpdate' || actionName === 'applyUpdate') {
            const liveProxyPayload = readLiveUpdateProxyPayload();
            const mergedPayload = liveProxyPayload
              ? { ...(payload && typeof payload === 'object' ? payload : {}), ...liveProxyPayload }
              : payload;
            if (typeof onNativeAction === 'function') {
              return onNativeAction(actionName, mergedPayload);
            }
            if (actionName === 'checkUpdate') void onCheckUpdate('host-settings', mergedPayload);
            else if (actionName === 'applyUpdate') void onApplyUpdate('host-settings', mergedPayload);
            return;
          }
          if (typeof onNativeAction === 'function') {
            return onNativeAction(actionName, payload);
          }
          if (actionName === 'checkUpdate') void onCheckUpdate('host-settings');
          else if (actionName === 'applyUpdate') void onApplyUpdate('host-settings');
          else if (actionName === 'restartHost') void onRestartHost();
          else if (actionName === 'verifyRuntime') void onVerifyRuntime();
          else if (actionName === 'openReleasePage') void onOpenReleasePage();
          else if (actionName === 'openAccountsTab') void onOpenPluginPanel('accounts');
          else if (actionName === 'openQuotaBoard') void onOpenPluginPanel('quota');
          else if (actionName === 'openTokensBoard') void onOpenPluginPanel('tokens');
          else if (actionName === 'copyDiag' && typeof onCopyDiagnostics === 'function') void onCopyDiagnostics();
        }
      });
    }
    if (typeof enhanceRangeSliders === 'function') {
      try { enhanceRangeSliders(uiTarget); } catch { }
    } else if (typeof globalThis?.enhanceRangeSliders === 'function') {
      try { globalThis.enhanceRangeSliders(uiTarget); } catch { }
    }

    return wrap;
  }

  function renderPage(opts = {}) {
    if (disposed) return;
    const activePanelLang = detectAccountsUpgradeLang();
    const nextLangSig = `${activePanelLang}|${getBrandLabel()}|${t('ns.cat.topbar.title')}`;
    const langChanged = nextLangSig !== lastSearchLangSig;
    const activeOnly = Boolean(opts && opts.activeOnly && hostSelected && activeCustomPage);
    const shouldRenderSubpage = (pageKey, hostEl) => {
      if (!hostEl) return false;
      if (langChanged || !activeOnly) return true;
      if (activeCustomPage === pageKey || !hostEl.hidden) {
        dirtyHiddenPages.delete(pageKey);
        return true;
      }
      dirtyHiddenPages.add(pageKey);
      return false;
    };

    if (shouldRenderSubpage('compaction', compactPageEl) && typeof getCompactionProgressSnapshot === 'function' && typeof renderCompactionProgressPage === 'function') {
      const cpRoot = compactPageShadow || compactPageEl;
      syncPluginPageDir(cpRoot, activePanelLang);
      applyStaticTranslationsOncePerLang(cpRoot, activePanelLang);
      const cpData = getCompactionProgressSnapshot();
      if (cpData) renderCompactionProgressPage(cpRoot, cpData);
    }
    updateNavButtonLabel(compactNavButtonEl, t('compactProgress.navLabel'));
    if (shouldRenderSubpage('accounts', accountsPageEl) && typeof getAccountsPageSnapshot === 'function' && typeof renderHostAccountsPage === 'function') {
      const acRoot = accountsPageShadow || accountsPageEl;
      syncPluginPageDir(acRoot, activePanelLang);
      applyStaticTranslationsOncePerLang(acRoot, activePanelLang);
      const acData = getAccountsPageSnapshot();
      if (acData) renderHostAccountsPage(acRoot, acData);
      enhanceAccountsPageToolbar(acRoot);
      syncAccountsTopPillButtons(acRoot, acData);
      ensureAutoSwitchMasterToggle(acRoot, acData);
    }
    updateNavButtonLabel(accountsNavButtonEl, t('accountsPage.navLabel'));
    if (shouldRenderSubpage('models', modelsPageEl)) {
      const mdRoot = modelsPageShadow || modelsPageEl;
      syncPluginPageDir(mdRoot, activePanelLang);
      applyStaticTranslationsOncePerLang(mdRoot, activePanelLang);
      const mdTitle = (mdRoot.getElementById ? mdRoot.getElementById('ag-md-title') : null) || mdRoot.querySelector?.('#ag-md-title');
      setTextIfChanged(mdTitle, getModelsNavLabel());
      const mdSub = (mdRoot.getElementById ? mdRoot.getElementById('ag-md-subtitle') : null) || mdRoot.querySelector?.('#ag-md-subtitle');
      setTextIfChanged(mdSub, t('ns.cat.models.desc'));
      if (hostSelected && activeCustomPage === 'models') {
        mountModelsPaneIntoHost();
      }
    }
    if (modelsNavButtonEl) {
      const isModelsActive = Boolean(hostSelected && activeCustomPage === 'models');
      setAttrIfChanged(modelsNavButtonEl, 'data-active', isModelsActive ? 'true' : 'false');
      setAttrIfChanged(modelsNavButtonEl, 'aria-selected', isModelsActive ? 'true' : 'false');
      if (!isModelsActive) clearNavBtnActiveClasses(modelsNavButtonEl);
      updateNavButtonLabel(modelsNavButtonEl, getModelsNavLabel());
    }
    if (shouldRenderSubpage('composer-glow', glowPageEl) && typeof getComposerGlowSnapshot === 'function' && typeof renderComposerGlowPage === 'function') {
      const cgRoot = glowPageShadow || glowPageEl;
      syncPluginPageDir(cgRoot, activePanelLang);
      applyStaticTranslationsOncePerLang(cgRoot, activePanelLang);
      const cgData = getComposerGlowSnapshot();
      if (cgData) {
        const isPreviewActive = Boolean(lastReportedModalOpen && hostSelected && activeCustomPage === 'composer-glow' && !glowPageEl.hidden);
        renderComposerGlowPage(cgRoot, {
          ...cgData,
          previewActive: isPreviewActive,
          labels: {
            expand: t('composerGlow.advanced.expand'),
            collapse: t('composerGlow.advanced.collapse')
          }
        });
      }
    }
    updateNavButtonLabel(glowNavButtonEl, t('composerGlow.navLabel'));
    updateNavButtonLabel(navButtonEl, getBrandLabel());
    updateNavButtonLabel(billingNav, t('usageBilling.title'));
    if (langChanged) {
      lastSearchLangSig = nextLangSig;
      if (activeSearchInputEl && String(activeSearchInputEl.value || '').trim()) {
        syncHostSearchResults();
      }
    }
    if (!shouldRenderSubpage('settings', pageEl)) return;
    syncPluginPageDir(getActiveUiRoot(), activePanelLang);
    setAttrIfChanged(pageEl, 'aria-label', getSettingsAriaLabel());
    applyStaticTranslationsOncePerLang(getActiveUiRoot(), activePanelLang);
    const brandTitleEl = findElInPage('ag-ns-title');
    setTextIfChanged(brandTitleEl, getBrandLabel());
    if (typeof setContextSettingsView === 'function') {
      setContextSettingsView(getActiveUiRoot(), {
        view: activeSettingsView,
        subpage: activeSettingsSubpage,
        t
      });
    }
    const snap = getSnapshot() || {};
    const upd = snap.strictUpdateState || { stage: 'idle' };
    const stage = upd.stage || 'idle';
    const frontendVer = snap.rendererDisplayVersion || snap.rendererVersion || '--';
    const backendVer = snap.backendDisplayVersion || snap.backendVersion || t('hostSettings.notDetected');
    const sourceLabel = snap.backendSource || t('hostSettings.sourceUnknown');
    const pidLabel = snap.backendPid ? `PID ${snap.backendPid}` : '';
    const targetVer = upd.targetVersion ? (snap.formatVersion ? snap.formatVersion(upd.targetVersion) : upd.targetVersion) : frontendVer;

    const setText = (id, text) => {
      setTextIfChanged(findElInPage(id), text);
    };

    if (typeof getNativeSettingsSnapshot === 'function' && typeof renderContextSettingsUI === 'function') {
      const nativeData = getNativeSettingsSnapshot();
      if (nativeData) {
        const mergedSettings = nativeData.settings && typeof nativeData.settings === 'object'
          ? {
            ...nativeData.settings,
            ...(nativeData.settings.questionNavCapsuleEnabled === undefined
              ? { questionNavCapsuleEnabled: readQuestionNavCapsulePref() }
              : {}),
            ...(typeof remoteControlLocalCache.remoteControlMcpEnabled === 'boolean'
              ? { remoteControlMcpEnabled: remoteControlLocalCache.remoteControlMcpEnabled }
              : {}),
            ...(typeof remoteControlLocalCache.remoteControlAllowSwitch === 'boolean'
              ? { remoteControlAllowSwitch: remoteControlLocalCache.remoteControlAllowSwitch }
              : {})
          }
          : {
            questionNavCapsuleEnabled: readQuestionNavCapsulePref(),
            ...(typeof remoteControlLocalCache.remoteControlMcpEnabled === 'boolean'
              ? { remoteControlMcpEnabled: remoteControlLocalCache.remoteControlMcpEnabled }
              : {}),
            ...(typeof remoteControlLocalCache.remoteControlAllowSwitch === 'boolean'
              ? { remoteControlAllowSwitch: remoteControlLocalCache.remoteControlAllowSwitch }
              : {})
          };
        renderContextSettingsUI(getActiveUiRoot(), { ...nativeData, settings: mergedSettings });
      }
    }

    setText('ag-ns-subtitle', t('hostSettings.subtitle'));
    setText('ag-hs-btn-open-accounts', t('tab.accounts'));
    setText('ag-hs-btn-open-quota', t('hostSettings.btn.quota'));
    setText('ag-hs-btn-open-tokens', t('hostSettings.btn.tokens'));
    setText('ag-hs-sec-version', t('hostSettings.sec.version'));
    setText('ag-hs-lbl-frontend', t('hostSettings.lbl.frontend'));
    setText('ag-hs-lbl-backend', t('hostSettings.lbl.backend'));
    setText('ag-hs-lbl-bridge', t('hostSettings.lbl.bridge'));
    setText('ag-hs-lbl-target', t('hostSettings.lbl.target'));
    setText('ag-hs-sec-diag', t('hostSettings.sec.diag'));
    setText('ag-hs-btn-copy-diag', t('hostSettings.btn.copyDiag'));
    setText('ag-hs-btn-verify-runtime', t('hostSettings.btn.verify'));
    setText('ag-hs-btn-release-page', t('update.viewRelease'));

    setText('ag-hs-val-frontend', frontendVer);
    setText('ag-hs-val-backend', `${backendVer}${pidLabel ? ` · ${pidLabel}` : ''}`);
    setText('ag-hs-val-bridge', `${sourceLabel}${snap.backendMismatch ? ` · ${t('hostSettings.versionMismatchShort')}` : ''}`);
    setText('ag-hs-val-target', targetVer);

    const stagePill = findElInPage('ag-hs-update-stage-pill');
    const stageKeyMap = {
      idle: 'hostSettings.stage.idle',
      latest: 'hostSettings.stage.latest',
      checking: 'hostSettings.stage.checking',
      available: 'hostSettings.stage.available',
      downloading: 'hostSettings.stage.downloading',
      downloaded: 'hostSettings.stage.downloaded',
      pending_restart: 'hostSettings.stage.pendingRestart',
      active: 'hostSettings.stage.active',
      error: 'hostSettings.stage.error',
      unavailable: 'hostSettings.stage.unavailable'
    };
    if (stagePill) {
      stagePill.setAttribute('data-stage', stage);
      stagePill.textContent = t(stageKeyMap[stage] || 'hostSettings.stage.idle');
    }

    let detailText = '';
    if (stage === 'unavailable') detailText = t('update.unavailableBody');
    else if (stage === 'checking') detailText = t('update.connecting');
    else if (stage === 'available') detailText = t('update.foundBody', { ver: targetVer, notes: snap.releaseNotes || t('update.defaultNotes') });
    else if (stage === 'downloading') detailText = t('update.downloading');
    else if (stage === 'downloaded') detailText = t('update.doneLiveSynced', { ver: targetVer });
    else if (stage === 'pending_restart') {
      const pendingKey = upd.deferredOnExit
        ? 'update.doneDeferredExit'
        : (upd.nativePluginUpdated ? 'update.nativeUpdatedRestart' : 'update.doneDisk');
      detailText = (snap.hostSupportsRestart || upd.nativePluginUpdated)
        ? t(pendingKey, { ver: targetVer })
        : `${t(pendingKey, { ver: targetVer })} ${t('client.restart.hostNotSupported')}`;
    } else if (stage === 'active') detailText = t('update.doneHotFull', { ver: targetVer });
    else if (stage === 'error') detailText = t('update.failStatus', { err: snap.errorText || t('msg.unknownErr') });
    else if (stage === 'latest') detailText = t('update.latestBody', { ver: frontendVer });
    else detailText = t('hostSettings.stage.idleHint');
    setText('ag-hs-update-detail', detailText);

    const btnCheck = findElInPage('ag-hs-btn-check-update');
    if (btnCheck) {
      const isChecking = stage === 'checking';
      btnCheck.disabled = isChecking || stage === 'downloading';
      btnCheck.classList?.toggle?.('is-busy', isChecking);
      const nextLabel = isChecking ? t('update.checkingTitle') : t('hostSettings.btn.check');
      const btnCheckLabel = findElInPage('ag-hs-btn-check-update-label');
      if (btnCheckLabel) btnCheckLabel.textContent = nextLabel;
      else btnCheck.textContent = nextLabel;
    }
    const btnApply = findElInPage('ag-hs-btn-apply-update');
    if (btnApply) {
      const showApply = stage === 'available' || (stage === 'error' && Boolean(snap.hasCachedRelease));
      btnApply.hidden = !showApply;
      if (btnApply.style) btnApply.style.display = showApply ? 'inline-flex' : 'none';
      btnApply.disabled = stage === 'downloading';
      btnApply.textContent = stage === 'error' ? t('update.btnRetry') : t('update.applyNow');
    }
    const btnRestart = findElInPage('ag-hs-btn-restart-host');
    if (btnRestart) {
      const showRestart = stage === 'pending_restart' && Boolean(snap.hostSupportsRestart);
      btnRestart.hidden = !showRestart;
      if (btnRestart.style) btnRestart.style.display = showRestart ? 'inline-flex' : 'none';
      btnRestart.textContent = t('update.restartBtn');
    }

    const diagLines = [
      `${t('hostSettings.diag.route')}: ${snap.activeRoute || '--'}`,
      `${t('hostSettings.diag.latency')}: ${Number.isFinite(snap.lastQuotaDurationMs) ? `${snap.lastQuotaDurationMs} ms` : '--'}`,
      `${t('hostSettings.diag.mismatch')}: ${snap.backendMismatch ? t('hostSettings.diag.yes') : t('hostSettings.diag.no')}`,
      snap.diagError ? `${t('hostSettings.diag.lastErr')}: ${snap.diagError}` : ''
    ].filter(Boolean);
    setText('ag-hs-diag-summary', diagLines.join(' · '));

    const toggleColorsBtn = findElInPage('ag-ns-toggle-colors');
    const toggleColorsLabel = findElInPage('ag-ns-toggle-colors-label');
    const colorsBody = findElInPage('ag-ns-colors-body');
    if (toggleColorsBtn) {
      toggleColorsBtn.setAttribute('data-label-expand', t('ns.colors.expand'));
      toggleColorsBtn.setAttribute('data-label-collapse', t('ns.colors.collapse'));
      if (toggleColorsLabel && colorsBody) {
        toggleColorsLabel.textContent = colorsBody.hidden ? t('ns.colors.expand') : t('ns.colors.collapse');
      }
    }
  }

  function bindNavSwitchHandler(container) {
    if (!container) return;
    if (boundNavContainers) {
      if (boundNavContainers.has(container)) return;
      boundNavContainers.add(container);
    } else if (container.__agHsBound) {
      return;
    } else {
      container.__agHsBound = true;
    }
    const onNativeNavClick = (ev) => {
      if (disposed) return;
      try {
        const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
        for (const node of [pageEl, compactPageEl, accountsPageEl, modelsPageEl, billingPage, glowPageEl]) {
          if (node && path.includes(node)) return;
        }
      } catch { }
      const target = ev?.target;
      const hitOption = typeof target?.closest === 'function'
        ? target.closest('li[role="option"]')
        : null;
      if (hitOption && hitOption.getAttribute?.('data-ag-search-result') !== 'true' && !isPluginOwnedNode(hitOption)) {
        if (hostSelected) deactivateHostPage({ clickedNativeBtn: hitOption });
        return;
      }
      const hitBtn = typeof target?.closest === 'function'
        ? target.closest('button, [role="tab"]')
        : target;
      if (!hitBtn || hitBtn.id === NAV_ID || hitBtn.id === NAV_COMPACT_ID || hitBtn.id === NAV_ACCOUNTS_ID || hitBtn.id === NAV_MODELS_ID || hitBtn.id === NAV_USAGE_BILLING_ID || hitBtn.id === NAV_GLOW_ID || isPluginOwnedNode(hitBtn)) return;
      if (hitBtn.parentElement?.querySelector?.('input[data-settings-search="true"], [data-testid="settings-search-input"]')) return;
      const navScope = activeSidebar || activeNavList;
      const isNavBtn = (navScope && (navScope.contains?.(hitBtn) || Array.from(navScope.children || []).includes(hitBtn)))
        || isHostNavTestId(hitBtn);
      if (isNavBtn && hostSelected) {
        deactivateHostPage({ clickedNativeBtn: hitBtn });
      }
    };
    container.addEventListener?.('click', onNativeNavClick, true);
  }

  function getCurrentSearchIndex() {
    if (typeof buildPluginSettingsSearchIndex !== 'function') return [];
    const acSnap = typeof getAccountsPageSnapshot === 'function' ? (getAccountsPageSnapshot() || {}) : {};
    const rootSnap = typeof getSnapshot === 'function' ? (getSnapshot() || {}) : {};
    return buildPluginSettingsSearchIndex({
      t,
      lang: rootSnap.lang || detectAccountsUpgradeLang(),
      capabilities: {
        toolsAvailable: Boolean(acSnap.toolsAvailable),
        inlineMediaAvailable: rootSnap.inlineMediaAvailable !== false,
        desktopUiTogglesAvailable: rootSnap.desktopUiTogglesAvailable !== false,
        questionNavCapsuleAvailable: rootSnap.questionNavCapsuleAvailable !== false,
        profileHomeEnabled: typeof isProfileHomeEnabled === 'function' ? Boolean(isProfileHomeEnabled()) : true
      }
    });
  }

  function findHostSearchNodes(scope) {
    const root = scope || activeSidebar || activeModal;
    if (!root || typeof root.querySelector !== 'function') return { input: null, results: null, empty: null };
    const input = root.querySelector('input[data-settings-search="true"], [data-testid="settings-search-input"]');
    const results = root.querySelector('[data-testid="settings-search-results"]');
    const empty = root.querySelector('[data-testid="settings-search-empty"]');
    return { input, results, empty };
  }

  function setSearchActiveFlags(isActive, hasPluginResults) {
    const targets = [activeSidebar, activeModal].filter(Boolean);
    for (const node of targets) {
      if (isActive) node.setAttribute?.('data-ag-hs-search-active', 'true');
      else node.removeAttribute?.('data-ag-hs-search-active');
      if (isActive && hasPluginResults) node.setAttribute?.('data-ag-hs-has-plugin-results', 'true');
      else node.removeAttribute?.('data-ag-hs-has-plugin-results');
    }
  }

  function removeFallbackSearchList() {
    if (fallbackSearchResultsEl) {
      try { fallbackSearchResultsEl.remove?.(); } catch { }
      fallbackSearchResultsEl = null;
    }
    const scope = activeSidebar || activeModal;
    if (scope && typeof scope.querySelectorAll === 'function') {
      for (const stale of Array.from(scope.querySelectorAll('ul[data-ag-search-fallback-list="true"]') || [])) {
        try { stale.remove?.(); } catch { }
      }
    }
  }

  function removeInjectedSearchItems(resultsEl) {
    const list = resultsEl || activeSearchResultsEl;
    if (list) {
      const oldItems = typeof list.querySelectorAll === 'function'
        ? Array.from(list.querySelectorAll('li[data-ag-search-result="true"]') || [])
        : Array.from(list.children || []).filter((ch) => ch?.getAttribute?.('data-ag-search-result') === 'true');
      for (const li of oldItems) {
        try { li.remove?.(); } catch { }
      }
      list.removeAttribute?.('data-ag-has-plugin-results');
      list.removeAttribute?.('data-ag-search-render-sig');
    }
    removeFallbackSearchList();
    lastSearchRenderSig = '';
  }

  function isElementActuallyHidden(node) {
    if (!node) return true;
    if (typeof getComputedStyle === 'function') {
      try {
        let cur = node;
        let hops = 0;
        while (cur && cur.nodeType === 1 && hops < 6) {
          const cs = getComputedStyle(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
          cur = cur.parentElement;
          hops += 1;
        }
        return false;
      } catch { }
    }
    return false;
  }

  function ensureFallbackSearchList(scope, emptyEl, inputEl) {
    const doc = scope?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return null;
    if (fallbackSearchResultsEl && fallbackSearchResultsEl.isConnected !== false) {
      return fallbackSearchResultsEl;
    }
    const ul = doc.createElement('ul');
    ul.id = 'ag-hs-search-fallback-results';
    ul.setAttribute('role', 'listbox');
    ul.setAttribute('data-ag-search-fallback-list', 'true');
    ul.setAttribute('data-ag-has-plugin-results', 'true');
    ul.className = 'flex flex-col gap-0.5 py-1 overflow-y-auto';
    if (emptyEl && emptyEl.parentElement) {
      emptyEl.parentElement.insertBefore(ul, emptyEl);
    } else if (inputEl && inputEl.parentElement && inputEl.parentElement.parentElement) {
      const hostWrap = inputEl.parentElement.parentElement;
      hostWrap.insertBefore(ul, inputEl.parentElement.nextSibling || null);
    } else if (scope) {
      scope.appendChild(ul);
    }
    fallbackSearchResultsEl = ul;
    return ul;
  }

  function getActiveSearchResultsContainer() {
    if (fallbackSearchResultsEl && fallbackSearchResultsEl.isConnected !== false) {
      return fallbackSearchResultsEl;
    }
    return findHostSearchNodes(activeSidebar || activeModal).results || activeSearchResultsEl || null;
  }

  function clearHostSearchInput() {
    const input = activeSearchInputEl || findHostSearchNodes(activeSidebar || activeModal).input;
    removeInjectedSearchItems(activeSearchResultsEl);
    setSearchActiveFlags(false, false);
    lastSearchQuery = '';
    lastSearchRenderSig = '';
    lastSearchMatches = [];
    searchActiveIndex = 0;
    if (!input) return;
    const clearBtn = input.parentElement?.querySelector?.('button[type="button"], button') || null;
    if (clearBtn && typeof clearBtn.click === 'function') {
      try { clearBtn.click(); } catch { }
    }
    if (String(input.value || '').trim() !== '') {
      try {
        const desc = typeof HTMLInputElement !== 'undefined'
          ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
          : null;
        if (desc && typeof desc.set === 'function') desc.set.call(input, '');
        else input.value = '';
        input.dispatchEvent?.(new Event('input', { bubbles: true }));
        input.dispatchEvent?.(new Event('change', { bubbles: true }));
      } catch {
        try { input.value = ''; } catch { }
      }
    }
  }

  function navigateToPluginSearchEntry(entry) {
    if (!entry) return false;
    const nowMs = Date.now();
    if (entry.id && entry.id === lastSearchNavEntryId && (nowMs - lastSearchNavAtMs) < 120) {
      return true;
    }
    lastSearchNavEntryId = entry.id || '';
    lastSearchNavAtMs = nowMs;
    const mySeq = ++searchNavSeq;
    const cachedModal = activeModal;
    const cachedSidebar = activeSidebar;
    const cachedContentPane = activeContentPane;
    clearHostSearchInput();
    syncModalMount();
    if (!activeModal && cachedModal && cachedModal.isConnected !== false) activeModal = cachedModal;
    if (!activeSidebar && cachedSidebar && cachedSidebar.isConnected !== false) activeSidebar = cachedSidebar;
    if (!activeContentPane && cachedContentPane && cachedContentPane.isConnected !== false) activeContentPane = cachedContentPane;
    const targetPage = entry.page || 'settings';
    if (targetPage === 'host-native') {
      if (hostSelected) deactivateHostPage();
      const focusHostTarget = () => {
        if (disposed || mySeq !== searchNavSeq) return false;
        const pane = activeContentPane || cachedContentPane || activeModal || cachedModal || document;
        if (!pane || typeof pane.querySelector !== 'function') return false;
        let targetEl = (entry.targetId && pane.querySelector(`#${entry.targetId}`))
          || (entry.targetSelector && pane.querySelector(entry.targetSelector))
          || null;
        if (!targetEl && activeSidebar) {
          const navBtns = Array.from(activeSidebar.querySelectorAll('button[id^="settings-nav-item-"], button[data-testid^="settings-nav-item-"], [role="tab"]') || [])
            .filter((b) => b.id !== NAV_ID && b.id !== NAV_COMPACT_ID && b.id !== NAV_ACCOUNTS_ID && b.id !== NAV_MODELS_ID && b.id !== NAV_USAGE_BILLING_ID && b.id !== NAV_GLOW_ID);
          const agentBtn = navBtns.find((b) => /agent|智能体|エージェント|에이전트|agente|агент/i.test(String(b.id || '') + ' ' + String(b.textContent || ''))) || navBtns[0];
          if (agentBtn && typeof agentBtn.click === 'function') {
            try { agentBtn.click(); } catch { }
          }
          syncPersonalInstructions(pane);
          targetEl = (entry.targetId && pane.querySelector(`#${entry.targetId}`))
            || (entry.targetSelector && pane.querySelector(entry.targetSelector))
            || null;
        }
        if (!targetEl) return false;
        try {
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ block: 'center', behavior: 'auto' });
          }
          clearShortcutTargetHighlight();
          clearSearchFocusHighlight();
          targetEl.classList?.add?.('ag-ns-search-focus');
          searchFocusEl = targetEl;
          searchFocusTimer = setTimeout(() => {
            clearSearchFocusHighlight();
          }, 3000);
          return true;
        } catch {
          return false;
        }
      };
      const immediateOk = focusHostTarget();
      if (!immediateOk) {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { focusHostTarget(); });
        if (searchNavRetryTimer) clearTimeout(searchNavRetryTimer);
        searchNavRetryTimer = setTimeout(() => {
          searchNavRetryTimer = null;
          focusHostTarget();
        }, 100);
      }
      return true;
    }
    if (targetPage === 'profile-billing') {
      const profileOn = typeof isProfileHomeEnabled === 'function' ? Boolean(isProfileHomeEnabled()) : true;
      if (profileOn && typeof onOpenProfileBilling === 'function') {
        const res = onOpenProfileBilling({
          focusField: entry.focusField || 'tier',
          entryId: entry.id || '',
          modal: activeModal || cachedModal || null
        });
        return Boolean(res !== false);
      }
      const fallbackOpts = {
        page: 'settings',
        subpage: 'session',
        targetId: 'ag-ns-row-profile-home-enabled',
        highlight: true
      };
      const okFallback = activateHostPage(fallbackOpts);
      if (typeof showNativeSettingsToast === 'function') {
        try { showNativeSettingsToast(t('ns.billing.profileDisabledHint')); } catch { }
      } else if (typeof onNativeAction === 'function') {
        try { onNativeAction('showToast', { message: t('ns.billing.profileDisabledHint') }); } catch { }
      }
      const refocusDisabled = () => {
        if (disposed || !hostSelected || mySeq !== searchNavSeq) return;
        syncModalMount();
        applyHostPageActivePresentation();
        focusAndScrollTarget(fallbackOpts);
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(refocusDisabled);
      if (searchNavRetryTimer) clearTimeout(searchNavRetryTimer);
      searchNavRetryTimer = setTimeout(() => {
        searchNavRetryTimer = null;
        refocusDisabled();
      }, 80);
      return okFallback;
    }
    const activateOpts = {
      page: targetPage,
      targetId: entry.targetId || null,
      targetSelector: entry.targetSelector || null,
      expandTarget: entry.expandTarget || null,
      highlight: true
    };
    if (targetPage === 'settings') {
      if (entry.subpage) {
        activateOpts.subpage = entry.subpage;
      } else {
        activateOpts.view = 'hub';
      }
    }
    const ok = activateHostPage(activateOpts);
    if (entry.requiresProfileHome === true && typeof onNativeAction === 'function') {
      try { onNativeAction('showToast', { message: t('ns.billing.profileDisabledHint') }); } catch { }
    }
    const refocus = () => {
      if (disposed || !hostSelected || mySeq !== searchNavSeq) return;
      syncModalMount();
      applyHostPageActivePresentation();
      focusAndScrollTarget({
        page: targetPage,
        targetId: entry.targetId || null,
        targetSelector: entry.targetSelector || null,
        expandTarget: entry.expandTarget || null,
        highlight: true
      });
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(refocus);
    }
    if (searchNavRetryTimer) clearTimeout(searchNavRetryTimer);
    searchNavRetryTimer = setTimeout(() => {
      searchNavRetryTimer = null;
      refocus();
    }, 80);
    return ok;
  }

  function getAllSearchOptionElements(resultsEl) {
    if (!resultsEl) return [];
    if (typeof resultsEl.querySelectorAll === 'function') {
      return Array.from(resultsEl.querySelectorAll('li[role="option"]') || []);
    }
    return Array.from(resultsEl.children || []).filter((ch) => ch?.getAttribute?.('role') === 'option');
  }

  function syncCombinedSearchHighlight(resultsEl, inputEl) {
    if (!resultsEl) return;
    const allOpts = getAllSearchOptionElements(resultsEl);
    const hasPlugin = allOpts.some((li) => li.getAttribute?.('data-ag-search-result') === 'true');
    if (!hasPlugin || !allOpts.length) return;
    if (searchActiveIndex < 0 || searchActiveIndex >= allOpts.length) {
      searchActiveIndex = 0;
    }
    for (let i = 0; i < allOpts.length; i++) {
      const li = allOpts[i];
      const isSel = i === searchActiveIndex;
      li.setAttribute?.('aria-selected', isSel ? 'true' : 'false');
      if (li.classList) {
        li.classList.toggle('bg-sidebar-secondary', isSel);
        li.classList.toggle('hover:bg-sidebar-muted', !isSel);
      }
    }
    const activeLi = allOpts[searchActiveIndex];
    if (inputEl && activeLi) {
      inputEl.setAttribute?.('aria-expanded', 'true');
      if (activeLi.id) inputEl.setAttribute?.('aria-activedescendant', activeLi.id);
    }
  }

  function syncHostSearchResults() {
    if (disposed) return;
    const scope = activeSidebar || activeModal;
    const { input, results, empty } = findHostSearchNodes(scope);
    activeSearchInputEl = input || null;
    activeSearchResultsEl = results || null;
    if (!input) {
      setSearchActiveFlags(false, false);
      removeFallbackSearchList();
      lastSearchRenderSig = '';
      return;
    }
    const query = String(input.value || '').trim();
    if (!query) {
      removeInjectedSearchItems(results);
      setSearchActiveFlags(false, false);
      lastSearchQuery = '';
      lastSearchRenderSig = '';
      lastSearchMatches = [];
      searchActiveIndex = 0;
      return;
    }

    const queryChanged = query !== lastSearchQuery;
    lastSearchQuery = query;
    if (queryChanged) searchActiveIndex = 0;

    const index = getCurrentSearchIndex();
    const matched = typeof matchPluginSettingsSearch === 'function'
      ? matchPluginSettingsSearch(index, query)
      : [];
    lastSearchMatches = matched;

    setSearchActiveFlags(true, matched.length > 0);
    if (!matched.length) {
      removeInjectedSearchItems(results);
      return;
    }

    let targetList = null;
    if (results) {
      results.setAttribute?.('data-ag-has-plugin-results', 'true');
      const hasNativeItems = getAllSearchOptionElements(results).some((li) => li.getAttribute?.('data-ag-search-result') !== 'true');
      const nativeListHidden = !hasNativeItems && isElementActuallyHidden(results);
      if (!nativeListHidden) {
        removeFallbackSearchList();
        targetList = results;
      }
    }
    if (!targetList) {
      if (results) {
        const oldInNative = typeof results.querySelectorAll === 'function'
          ? Array.from(results.querySelectorAll('li[data-ag-search-result="true"]') || [])
          : [];
        for (const li of oldInNative) { try { li.remove?.(); } catch { } }
        results.removeAttribute?.('data-ag-has-plugin-results');
      }
      targetList = ensureFallbackSearchList(scope, empty, input);
    }
    if (!targetList) return;

    const langSig = String((typeof getSnapshot === 'function' ? getSnapshot()?.lang : '') || detectAccountsUpgradeLang() || '');
    const renderSig = `${langSig}|${query}|${matched.map((e) => `${e.id}:${e.label}`).join(',')}`;
    const existingPluginItems = typeof targetList.querySelectorAll === 'function'
      ? Array.from(targetList.querySelectorAll('li[data-ag-search-result="true"]') || [])
      : Array.from(targetList.children || []).filter((ch) => ch?.getAttribute?.('data-ag-search-result') === 'true');
    if (
      existingPluginItems.length === matched.length
      && targetList.getAttribute?.('data-ag-search-render-sig') === renderSig
      && lastSearchRenderSig === renderSig
    ) {
      targetList.setAttribute?.('data-ag-has-plugin-results', 'true');
      syncCombinedSearchHighlight(targetList, input);
      return;
    }

    for (const li of existingPluginItems) {
      try { li.remove?.(); } catch { }
    }

    const listId = targetList.id || 'ag-hs-search-results';
    const doc = targetList.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;

    for (let i = 0; i < matched.length; i++) {
      const entry = matched[i];
      const li = doc.createElement('li');
      li.id = `${listId}-ag-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.setAttribute('data-ag-search-result', 'true');
      li.setAttribute('data-ag-search-id', entry.id);
      li.className = 'mx-2 px-2 py-1 rounded-lg cursor-pointer flex flex-col scroll-mt-14 hover:bg-sidebar-muted';

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'text-sm text-foreground truncate';
      titleSpan.title = entry.label;
      titleSpan.textContent = entry.label;
      li.appendChild(titleSpan);

      if (entry.path && entry.path !== entry.label) {
        const pathSpan = doc.createElement('span');
        pathSpan.className = 'text-xs text-muted-foreground truncate';
        pathSpan.title = entry.path;
        pathSpan.textContent = entry.path;
        li.appendChild(pathSpan);
      }

      li.addEventListener?.('mousedown', (ev) => {
        if (ev && typeof ev.button === 'number' && ev.button !== 0) return;
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        ev?.stopImmediatePropagation?.();
        navigateToPluginSearchEntry(entry);
      });
      li.addEventListener?.('mousemove', () => {
        const allOpts = getAllSearchOptionElements(targetList);
        const idx = allOpts.indexOf(li);
        if (idx !== -1 && idx !== searchActiveIndex) {
          searchActiveIndex = idx;
          syncCombinedSearchHighlight(targetList, input);
        }
      });
      li.addEventListener?.('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        ev?.stopImmediatePropagation?.();
        navigateToPluginSearchEntry(entry);
      });

      targetList.appendChild(li);
    }

    targetList.setAttribute?.('data-ag-has-plugin-results', 'true');
    targetList.setAttribute?.('data-ag-search-render-sig', renderSig);
    lastSearchRenderSig = renderSig;
    syncCombinedSearchHighlight(targetList, input);
  }

  function bindFastpickSearchIntegration() {
    if (disposed || typeof document === 'undefined') return;
    const fpInput = document.querySelector?.('[data-testid="fastpick-input"]');
    if (!fpInput) {
      const stale = document.querySelector?.('[data-ag-fastpick-section="true"]');
      if (stale) try { stale.remove?.(); } catch { }
      return;
    }
    const alreadyBound = boundSearchInputs
      ? boundSearchInputs.has(fpInput)
      : fpInput.__agHsFastpickBoundToken === controllerToken;
    if (!alreadyBound) {
      if (boundSearchInputs) boundSearchInputs.add(fpInput);
      else fpInput.__agHsFastpickBoundToken = controllerToken;
      const onFpChange = () => {
        if (disposed) return;
        syncFastpickSettingsResults();
        if (fastpickSyncTimer) clearTimeout(fastpickSyncTimer);
        fastpickSyncTimer = setTimeout(() => {
          fastpickSyncTimer = null;
          if (!disposed) syncFastpickSettingsResults();
        }, 50);
      };
      fpInput.addEventListener?.('input', onFpChange);
      fpInput.addEventListener?.('change', onFpChange);
      fpInput.addEventListener?.('compositionend', onFpChange);
      fpInput.addEventListener?.('keyup', (e) => {
        if (disposed || isImeComposingEvent(e)) return;
        onFpChange();
      });
    }
    syncFastpickSettingsResults();
  }

  function syncFastpickSettingsResults() {
    if (disposed || typeof document === 'undefined') return;
    const fpInput = document.querySelector?.('[data-testid="fastpick-input"]');
    if (!fpInput) return;
    const dlg = resolveFastpickDialog(fpInput);
    if (!dlg) return;

    const query = String(fpInput.value || '').trim();
    const existingSection = dlg.querySelector?.('[data-ag-fastpick-section="true"]') || null;
    if (!query) {
      if (existingSection) try { existingSection.remove?.(); } catch { }
      return;
    }

    const index = getCurrentSearchIndex();
    const matched = typeof matchPluginSettingsSearch === 'function'
      ? matchPluginSettingsSearch(index, query).slice(0, 6)
      : [];
    if (!matched.length) {
      if (existingSection) try { existingSection.remove?.(); } catch { }
      return;
    }

    const langSig = String((typeof getSnapshot === 'function' ? getSnapshot()?.lang : '') || detectAccountsUpgradeLang() || '');
    const sig = `${langSig}|${query}|${matched.map((e) => e.id).join(',')}`;
    if (existingSection && existingSection.getAttribute?.('data-ag-fastpick-sig') === sig) {
      return;
    }
    if (existingSection) try { existingSection.remove?.(); } catch { }

    const doc = dlg.ownerDocument || document;
    const section = doc.createElement('div');
    section.setAttribute('data-ag-fastpick-section', 'true');
    section.setAttribute('data-ag-fastpick-sig', sig);
    section.setAttribute('data-ag-plugin-i18n', 'true');
    section.className = 'ag-i18n-skip-editor-instance border-t border-border/50 mt-1 pt-1 px-2 pb-2';

    const hdr = doc.createElement('div');
    hdr.className = 'px-2 py-1 text-xs font-medium text-muted-foreground';
    hdr.textContent = 'Context Viewer';
    section.appendChild(hdr);

    for (let i = 0; i < matched.length; i++) {
      const entry = matched[i];
      const item = doc.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('data-ag-fastpick-result', 'true');
      item.setAttribute('data-ag-search-id', entry.id);
      item.className = 'w-full text-left px-2 py-1.5 rounded-lg cursor-pointer flex flex-col hover:bg-sidebar-muted';

      const lbl = doc.createElement('span');
      lbl.className = 'text-sm text-foreground truncate';
      lbl.textContent = entry.label;
      item.appendChild(lbl);

      if (entry.path && entry.path !== entry.label) {
        const sub = doc.createElement('span');
        sub.className = 'text-xs text-muted-foreground truncate';
        sub.textContent = entry.path;
        item.appendChild(sub);
      }

      const jump = (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        clearFastpickJumpTimer();
        try {
          doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        } catch { }
        const openAndJump = () => {
          fastpickJumpTimer = null;
          if (disposed) return;
          const hasSettingsModal = Boolean(findHostSettingsTargets());
          if (!hasSettingsModal) {
            const setBtn = doc.querySelector?.('[data-testid="settings-button"]');
            if (setBtn && typeof setBtn.click === 'function') setBtn.click();
          }
          let tries = 0;
          const waitAndNav = () => {
            fastpickJumpTimer = null;
            if (disposed) return;
            syncModalMount();
            if (activeModal && activeContentPane) {
              navigateToPluginSearchEntry(entry);
              return;
            }
            if (++tries < 20) {
              fastpickJumpTimer = setTimeout(waitAndNav, 60);
            }
          };
          fastpickJumpTimer = setTimeout(waitAndNav, 80);
        };
        fastpickJumpTimer = setTimeout(openAndJump, 40);
      };
      item.addEventListener?.('mousedown', jump);
      item.addEventListener?.('click', jump);
      section.appendChild(item);
    }

    const scrollHost = dlg.querySelector?.('[role="listbox"], .overflow-y-auto') || dlg;
    scrollHost.appendChild(section);
  }

  function scheduleHostSearchSync() {
    if (disposed || searchSyncScheduled) return;
    searchSyncScheduled = true;
    const run = () => {
      searchSyncScheduled = false;
      if (disposed) return;
      syncHostSearchResults();
    };
    if (typeof Promise === 'function') Promise.resolve().then(run);
    else setTimeout(run, 0);
  }

  function bindHostSearchIntegration(scope) {
    const { input, results } = findHostSearchNodes(scope);
    activeSearchInputEl = input || null;
    activeSearchResultsEl = results || null;
    if (!input) return;

    const alreadyBoundInput = boundSearchInputs
      ? boundSearchInputs.has(input)
      : input.__agHsSearchBoundToken === controllerToken;
    if (!alreadyBoundInput) {
      if (boundSearchInputs) boundSearchInputs.add(input);
      else input.__agHsSearchBoundToken = controllerToken;

      const onSearchValueChange = () => {
        if (disposed) return;
        scheduleHostSearchSync();
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (!disposed) syncHostSearchResults();
          });
        }
        if (searchInputSyncTimer) clearTimeout(searchInputSyncTimer);
        searchInputSyncTimer = setTimeout(() => {
          searchInputSyncTimer = null;
          if (!disposed) {
            syncHostSearchResults();
            if (!String(input.value || '').trim()) syncModalMount();
          }
        }, 45);
      };

      input.addEventListener?.('input', onSearchValueChange);
      input.addEventListener?.('change', onSearchValueChange);
      input.addEventListener?.('compositionend', onSearchValueChange);
      input.addEventListener?.('search', onSearchValueChange);
      input.addEventListener?.('keyup', (e) => {
        if (disposed || isImeComposingEvent(e)) return;
        if (e?.key === 'ArrowDown' || e?.key === 'ArrowUp' || e?.key === 'Enter' || e?.key === 'Escape') return;
        scheduleHostSearchSync();
      });
      input.addEventListener?.('keydown', (e) => {
        if (disposed || isImeComposingEvent(e)) return;
        const query = String(input.value || '').trim();
        if (!query) return;
        const curResults = getActiveSearchResultsContainer();
        if (!curResults) return;
        const allOpts = getAllSearchOptionElements(curResults);
        const hasPlugin = allOpts.some((li) => li.getAttribute?.('data-ag-search-result') === 'true');
        if (!hasPlugin || !allOpts.length) {
          if (e.key === 'Enter' && allOpts.length > 0 && hostSelected) {
            deactivateHostPage();
          }
          return;
        }

        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault?.();
          e.stopImmediatePropagation?.();
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          searchActiveIndex = (searchActiveIndex + delta + allOpts.length) % allOpts.length;
          syncCombinedSearchHighlight(curResults, input);
          try { allOpts[searchActiveIndex]?.scrollIntoView?.({ block: 'nearest' }); } catch { }
          return;
        }
        if (e.key === 'Enter') {
          const activeLi = allOpts[searchActiveIndex];
          if (!activeLi) return;
          e.preventDefault?.();
          e.stopImmediatePropagation?.();
          if (activeLi.getAttribute?.('data-ag-search-result') === 'true') {
            const entryId = activeLi.getAttribute?.('data-ag-search-id');
            const hit = lastSearchMatches.find((item) => item.id === entryId) || null;
            if (hit) navigateToPluginSearchEntry(hit);
          } else {
            if (hostSelected) deactivateHostPage({ clickedNativeBtn: activeLi });
            try { activeLi.click?.(); } catch { }
          }
          return;
        }
        if (e.key === 'Escape') {
          if (searchInputSyncTimer) clearTimeout(searchInputSyncTimer);
          searchInputSyncTimer = setTimeout(() => {
            searchInputSyncTimer = null;
            if (!disposed) {
              syncHostSearchResults();
              syncModalMount();
            }
          }, 20);
        }
      }, true);
    }

    if (results) {
      const alreadyBoundList = boundSearchResultsLists
        ? boundSearchResultsLists.has(results)
        : results.__agHsListBoundToken === controllerToken;
      if (!alreadyBoundList) {
        if (boundSearchResultsLists) boundSearchResultsLists.add(results);
        else results.__agHsListBoundToken = controllerToken;

        results.addEventListener?.('mousemove', (ev) => {
          if (disposed) return;
          const li = ev?.target?.closest?.('li[role="option"]');
          if (!li || li.getAttribute?.('data-ag-search-result') === 'true') return;
          const allOpts = getAllSearchOptionElements(results);
          if (!allOpts.some((item) => item.getAttribute?.('data-ag-search-result') === 'true')) return;
          const idx = allOpts.indexOf(li);
          if (idx !== -1 && idx !== searchActiveIndex) {
            searchActiveIndex = idx;
            syncCombinedSearchHighlight(results, input);
          }
        });
      }
    }
  }

  function removeDuplicateNavNodes(keepBtn, keepItem, keepCompactBtn, keepCompactItem, keepAccountsBtn, keepAccountsItem, keepModelsBtn, keepModelsItem, keepGlowBtn, keepGlowItem, navList, keepBillingBtn = null, keepBillingItem = null, keepGroupHeader = null, keepGroupSection = null) {
    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      const cleanSet = [
        [NAV_ID, NAV_WRAPPER_ATTR, keepBtn, keepItem],
        [NAV_COMPACT_ID, NAV_COMPACT_WRAPPER_ATTR, keepCompactBtn, keepCompactItem],
        [NAV_ACCOUNTS_ID, NAV_ACCOUNTS_WRAPPER_ATTR, keepAccountsBtn, keepAccountsItem],
        [NAV_MODELS_ID, NAV_MODELS_WRAPPER_ATTR, keepModelsBtn, keepModelsItem],
        [NAV_USAGE_BILLING_ID, NAV_USAGE_BILLING_WRAPPER_ATTR, keepBillingBtn, keepBillingItem],
        [NAV_GLOW_ID, NAV_GLOW_WRAPPER_ATTR, keepGlowBtn, keepGlowItem]
      ];
      for (const [nid, wattr, kBtn, kItem] of cleanSet) {
        const allNavs = Array.from(document.querySelectorAll(`#${nid}`) || []);
        for (const n of allNavs) {
          if (n !== kBtn) {
            const wrap = n.parentElement?.getAttribute?.(wattr) === 'true' ? n.parentElement : null;
            try { (wrap && wrap !== kItem ? wrap : n).remove?.(); } catch { }
          }
        }
        const allWraps = Array.from(document.querySelectorAll(`[${wattr}="true"]`) || []);
        for (const w of allWraps) {
          if (w !== kItem) {
            try { w.remove?.(); } catch { }
          }
        }
      }
      for (const hdr of Array.from(document.querySelectorAll(`#${NAV_GROUP_HEADER_ID}`) || [])) {
        if (hdr !== keepGroupHeader) {
          try { hdr.remove?.(); } catch { }
        }
      }
      for (const sec of Array.from(document.querySelectorAll(`[${NAV_GROUP_SECTION_ATTR}="true"]`) || [])) {
        if (sec !== keepGroupSection) {
          try { sec.remove?.(); } catch { }
        }
      }
    }
    if (navList && navList.children) {
      for (const child of Array.from(navList.children)) {
        if (
          !child ||
          child === keepItem || child === keepBtn ||
          child === keepCompactItem || child === keepCompactBtn ||
          child === keepAccountsItem || child === keepAccountsBtn ||
          child === keepModelsItem || child === keepModelsBtn ||
          child === keepBillingItem || child === keepBillingBtn ||
          child === keepGlowItem || child === keepGlowBtn ||
          child === keepGroupHeader || child === keepGroupSection
        ) continue;
        if (
          child.id === NAV_ID || child.id === NAV_COMPACT_ID || child.id === NAV_ACCOUNTS_ID || child.id === NAV_MODELS_ID || child.id === NAV_USAGE_BILLING_ID || child.id === NAV_GLOW_ID || child.id === NAV_GROUP_HEADER_ID ||
          child.getAttribute?.(NAV_GROUP_SECTION_ATTR) === 'true' ||
          child.getAttribute?.(NAV_WRAPPER_ATTR) === 'true' ||
          child.getAttribute?.(NAV_COMPACT_WRAPPER_ATTR) === 'true' ||
          child.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) === 'true' ||
          child.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) === 'true' ||
          child.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) === 'true' ||
          child.getAttribute?.(NAV_GLOW_WRAPPER_ATTR) === 'true'
        ) {
          try { child.remove?.(); } catch { }
        }
      }
    }
  }

  function isHostModalActuallyVisible(modal) {
    if (!modal || modal.isConnected === false) return false;
    let modalRectVisible = false;
    if (typeof modal.getBoundingClientRect === 'function') {
      try {
        const mr = modal.getBoundingClientRect();
        modalRectVisible = Boolean(mr && Number(mr.width) > 0 && Number(mr.height) > 0);
      } catch { }
    }
    let cur = modal;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden === true || cur.hasAttribute?.('hidden')) return false;

      if (cur.getAttribute?.('aria-hidden') === 'true') {
        if (cur === modal || !modalRectVisible) return false;
      }
      if (cur.style && cur.style.display === 'none') return false;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const cs = window.getComputedStyle(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
        } catch { }
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function findThemeTriSwitch() {
    try { return document.querySelector('[data-ag-theme-tri-switch]'); } catch { return null; }
  }

  function pointInRect(x, y, r, pad = 0) {
    return Boolean(r && r.width > 0 && r.height > 0 && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad);
  }

  function resolveTriSwitchHitTarget(sw, x, y) {
    try {
      const sr = sw.shadowRoot;
      if (sr && typeof sr.elementsFromPoint === 'function') {
        const inner = sr.elementsFromPoint(x, y).find((n) => n && sr.contains(n));
        if (inner) return inner;
      }
      if (sr && typeof sr.querySelector === 'function') {
        const fallbackInner = sr.querySelector('.track, .tri-track, [role="slider"], [role="radiogroup"], .wrap, .tri-wrap') || sr.firstElementChild;
        if (fallbackInner) return fallbackInner;
      }
      const list = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(x, y) : [];
      return list.find((n) => n && (n === sw || sw.contains(n))) || sw;
    } catch {
      return sw;
    }
  }

  function forwardToTriSwitch(target, e, type) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    const init = {
      bubbles: true, cancelable: true, composed: true,
      clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      button: e.button, buttons: e.buttons, detail: e.detail,
      pointerId: e.pointerId, pointerType: e.pointerType || 'mouse', isPrimary: e.isPrimary !== false,
      width: e.width, height: e.height, pressure: e.pressure
    };
    try {
      const usePointer = type.startsWith('pointer') && typeof PointerEvent === 'function';
      if (usePointer) {
        target.dispatchEvent(new PointerEvent(type, init));
      } else if (typeof MouseEvent === 'function') {
        target.dispatchEvent(new MouseEvent(type, init));
      } else {
        target.dispatchEvent(Object.assign({ type, isTrusted: false }, init));
      }
    } catch {
      try { target.dispatchEvent(Object.assign({ type, isTrusted: false }, init)); } catch { }
    }
  }

  const onTriPassThroughCapture = (e) => {
    if (disposed || !e || e.isTrusted === false) return;
    const type = e.type;
    if (type === 'pointermove' && !triGesture) return;
    if (!activeModal || activeModal.isConnected === false || !isHostModalActuallyVisible(activeModal)) {
      triGesture = null;
      return;
    }
    const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
    if (triGesture && (type === 'pointermove' || type === 'pointerup' || type === 'pointercancel')) {
      if (e.pointerId !== triGesture.pointerId) return;
      e.preventDefault?.();
      e.stopImmediatePropagation?.();
      forwardToTriSwitch(triGesture.target, e, type);
      if (type !== 'pointermove') {
        triGesture = null;
        triEatUntil = now + 500;
      }
      return;
    }
    if (type === 'mousedown' || type === 'mouseup' || type === 'click' || type === 'dblclick' || type === 'auxclick') {
      if (now <= triEatUntil) {
        const pathEat = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (activeModal && (pathEat.includes(activeModal) || pointInRect(e.clientX, e.clientY, activeModal.getBoundingClientRect?.(), 0))) {
          return;
        }
        e.preventDefault?.();
        e.stopImmediatePropagation?.();
        if (type === 'click') {
          triEatUntil = 0;
          if (TRI_FORWARD_CLICK) forwardToTriSwitch(triLastTarget, e, 'click');
        }
      }
      return;
    }
    if (type !== 'pointerdown' || (e.button !== undefined && e.button !== 0)) return;
    const sw = findThemeTriSwitch();
    if (!sw) return;
    if (!pointInRect(e.clientX, e.clientY, sw.getBoundingClientRect?.(), 1)) return;
    if (pointInRect(e.clientX, e.clientY, activeModal.getBoundingClientRect?.(), 0)) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (path.includes(sw)) return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    const target = resolveTriSwitchHitTarget(sw, e.clientX, e.clientY);
    triGesture = { pointerId: e.pointerId, target };
    triLastTarget = target;
    triEatUntil = now + 500;
    forwardToTriSwitch(target, e, 'pointerdown');
  };

  const TRI_EVENT_TYPES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick'];

  function bindTriSwitchPassThrough() {
    if (triPassThroughBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    triPassThroughBound = true;
    for (const evType of TRI_EVENT_TYPES) window.addEventListener(evType, onTriPassThroughCapture, true);
  }

  function unbindTriSwitchPassThrough() {
    if (!triPassThroughBound || typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
    triPassThroughBound = false;
    triGesture = null;
    triLastTarget = null;
    triEatUntil = 0;
    for (const evType of TRI_EVENT_TYPES) window.removeEventListener(evType, onTriPassThroughCapture, true);
  }

  function noteThemeFlip(ms = 1500) {
    lastStableMountSig = '';
    themeFlipGuardUntil = Date.now() + ms;
    if (isHostWindowHiddenOrMinimized()) {
      pendingMinimizedSync = true;
    }
    if (hostSelected && activeCustomPage) {
      themeFlipResume = {
        page: activeCustomPage,
        subpage: activeSettingsSubpage,
        view: activeSettingsView,
        scrollTop: (pageEl && typeof pageEl.scrollTop === 'number') ? pageEl.scrollTop : savedPageScrollTop
      };
    }
  }

  function findCurrentSelectedNativeBtn(scope) {
    if (!scope || typeof scope.querySelector !== 'function') return null;
    try {
      const hit = scope.querySelector(
        'button[id^="settings-nav-item-"][aria-selected="true"], button[data-testid^="settings-nav-item-"][aria-selected="true"], button[id^="settings-nav-item-"].bg-sidebar-secondary, button[data-testid^="settings-nav-item-"].bg-sidebar-secondary'
      );
      return hit && !isPluginOwnedNode(hit) ? hit : null;
    } catch {
      return null;
    }
  }

  function computeCurrentMountEnvSig() {
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    const themeAttr = docEl?.getAttribute?.('data-theme') || docEl?.getAttribute?.('data-agy-theme') || '';
    const themeCls = docEl?.className || '';
    const lang = detectAccountsUpgradeLang();
    const billingFlag = deps.usageBillingCenter ? '1' : '0';
    return [
      lang,
      themeAttr,
      themeCls,
      getBrandLabel(),
      getModelsNavLabel(),
      billingFlag,
      hostSelected ? '1' : '0',
      activeCustomPage || '',
      activeSettingsView || '',
      activeSettingsSubpage || ''
    ].join('|');
  }

  function canFastShortCircuitMount() {
    if (!lastStableMountSig || themeFlipResume) return false;
    if (!activeModal || !activeNavList || !activeContentPane) return false;
    if (activeModal.isConnected === false || activeNavList.isConnected === false || activeContentPane.isConnected === false) return false;
    if (activeSidebar && (activeSidebar.isConnected === false || activeModal.contains?.(activeSidebar) === false)) return false;
    if (!isHostModalActuallyVisible(activeModal)) return false;
    if (typeof document !== 'undefined' && document.head && !document.getElementById?.(STYLE_ID)) return false;

    const navScope = activeSidebar || activeModal;
    const requiredNavs = [navButtonEl, accountsNavButtonEl, modelsNavButtonEl];
    if (deps.usageBillingCenter) requiredNavs.push(billingNav);
    for (let i = 0; i < requiredNavs.length; i++) {
      const btn = requiredNavs[i];
      if (!btn || btn.__agHsCtrlToken !== controllerToken || btn.isConnected === false) return false;
      if (typeof navScope.contains === 'function' && !navScope.contains(btn)) return false;
    }
    if (navGroupHeaderEl && (navGroupHeaderEl.isConnected === false || (typeof navScope.contains === 'function' && !navScope.contains(navGroupHeaderEl)))) {
      return false;
    }
    if (navGroupSectionEl && (navGroupSectionEl.isConnected === false || (typeof navScope.contains === 'function' && !navScope.contains(navGroupSectionEl)))) {
      return false;
    }
    if (!pageEl || pageEl.parentElement !== activeContentPane) return false;
    if (!accountsPageEl || accountsPageEl.parentElement !== activeContentPane) return false;
    if (!modelsPageEl || modelsPageEl.parentElement !== activeContentPane) return false;

    if (lastSearchQuery) return false;
    if (activeSearchInputEl) {
      if (activeSearchInputEl.isConnected === false) return false;
      if (String(activeSearchInputEl.value || '').trim()) return false;
    }

    if (computeCurrentMountEnvSig() !== lastStableMountSig) return false;
    const currentNativeActive = findCurrentSelectedNativeBtn(navScope);
    if (currentNativeActive !== lastMountedNativeActiveBtn) return false;

    if (hostSelected) {
      if (!verifyHostPagePresented()) return false;
    } else if (typeof deps.personalInstructions === 'function') {
      const permissions = activeContentPane.querySelector?.('#agent-permissions');
      if (permissions && (!instructionsRow || !permissions.contains?.(instructionsRow))) return false;
    }
    return true;
  }

  function syncModalMount(opts = {}) {
    if (disposed) return false;
    if (opts?.forceWhenHidden !== true && isHostWindowHiddenOrMinimized()) {
      pendingMinimizedSync = true;
      perfStats.minimizedSkipCount += 1;
      return false;
    }
    pendingMinimizedSync = false;
    if (opts?.force !== true && canFastShortCircuitMount()) {
      perfStats.fastShortCircuitCount += 1;
      return true;
    }
    perfStats.fullScanCount += 1;
    const targets = findHostSettingsTargets();
    if (!targets || !isHostModalActuallyVisible(targets.modal)) {
      if (Date.now() < themeFlipGuardUntil && (hostSelected || themeFlipResume)) {
        scheduleSync();
        return false;
      }
      if (hostSelected && activeModal && activeModal.isConnected !== false && isHostModalActuallyVisible(activeModal)) {
        const nowTs = Date.now();
        if (!modalMissSinceTs) modalMissSinceTs = nowTs;
        if (nowTs - modalMissSinceTs < 180) {
          scheduleSync();
          return false;
        }
      }
      modalMissSinceTs = 0;
      bindFastpickSearchIntegration();
      if (activeModal && (activeModal.isConnected === false || !isHostModalActuallyVisible(activeModal))) {
        deactivateHostPage({ keepThemeResume: true });
        clearSearchFocusHighlight();
        removeInjectedSearchItems(activeSearchResultsEl);
        removeFallbackSearchList();
        setSearchActiveFlags(false, false);
        activeSettingsView = 'hub';
        activeSettingsSubpage = null;
        lastSearchQuery = '';
        lastSearchRenderSig = '';
        lastSearchMatches = [];
        searchActiveIndex = 0;
        activeSearchInputEl = null;
        activeSearchResultsEl = null;
        savedPageScrollTop = 0;
        savedCompactPageScrollTop = 0;
        savedAccountsPageScrollTop = 0;
        savedModelsPageScrollTop = 0;
        savedGlowPageScrollTop = 0;
        savedNativePaneScrollTop = 0;
        activeModal = null;
        activeSidebar = null;
        activeNavList = null;
        activeSplitRow = null;
        activeContentPane = null;
        lastStableMountSig = '';
        lastMountedNativeActiveBtn = null;
        navGroupHeaderEl = null;
    navGroupSectionEl = null;
    navGroupListEl = null;
    activeGroupHeaderSampleEl = null;
    activeGroupSectionSampleEl = null;
    activeGroupAnchorBtnEl = null;
    navItemEl = null;
        navButtonEl = null;
        compactNavItemEl = null;
        compactNavButtonEl = null;
        accountsNavItemEl = null;
        accountsNavButtonEl = null;
        modelsNavItemEl = null;
        modelsNavButtonEl = null;
        billingNav = null;
        billingNavItemEl = null;
        navGroupHeaderEl = null;
        navGroupSectionEl = null;
        navGroupListEl = null;
        activeGroupHeaderSampleEl = null;
        activeGroupSectionSampleEl = null;
        activeGroupAnchorBtnEl = null;
        glowNavItemEl = null;
        glowNavButtonEl = null;
      }
      unbindTriSwitchPassThrough();
      notifyHostModalVisibility(false);
      return false;
    }

    modalMissSinceTs = 0;
    bindTriSwitchPassThrough();
    notifyHostModalVisibility(true);

    const { modal, sidebar, navList, splitRow, anchorBtn, contentPane } = targets;
    const modalChanged = modal !== activeModal
      || sidebar !== activeSidebar
      || navList !== activeNavList
      || contentPane !== activeContentPane
      || activeContentPane?.isConnected === false;
    if (modalChanged) {
      if (activeModal && activeModal !== modal) {
        deactivateHostPage({ keepThemeResume: true });
        savedPageScrollTop = 0;
        savedNativePaneScrollTop = 0;
      }
      activeModal = modal;
      activeSidebar = sidebar || null;
      activeNavList = navList;
      activeSplitRow = splitRow || null;
      activeContentPane = contentPane;
      bindNavSwitchHandler(activeModal);
      bindNavSwitchHandler(activeSidebar || navList);
    }

    ensureStyles();
    bindHostSearchIntegration(sidebar || modal);

    const searchNodes = findHostSearchNodes(sidebar || modal);
    const activeSearchQueryNow = String(searchNodes.input?.value || '').trim();
    if (activeSearchQueryNow) {
      syncHostSearchResults();
      return true;
    }
    setSearchActiveFlags(false, false);
    removeInjectedSearchItems(searchNodes.results);

    let anchorRow = resolveNavRowInList(navList, anchorBtn);
    let useRowWrapper = Boolean(anchorBtn && anchorRow && anchorRow !== anchorBtn);
    const groupPlan = discoverHostSidebarGroupPlan(sidebar, navList, anchorBtn, useRowWrapper);
    if (groupPlan.mode === 'flat-headed' && groupPlan.flatContainer && groupPlan.flatContainer !== navList) {
      const flatAnchorRow = resolveNavRowInList(groupPlan.flatContainer, anchorBtn);
      if (flatAnchorRow && flatAnchorRow !== anchorBtn) {
        anchorRow = flatAnchorRow;
        useRowWrapper = true;
      }
    }
    const styleAnchorBtn = groupPlan.styleAnchorBtn || anchorBtn;
    const navSearchScope = sidebar || modal || navList;

    const findExistingNavBtn = (id) => {
      if (typeof navSearchScope?.querySelector === 'function') {
        const hit = navSearchScope.querySelector(`#${id}`);
        if (hit) return hit;
      }
      if (navList && navList.children) {
        for (const ch of Array.from(navList.children)) {
          if (!ch) continue;
          if (ch.id === id) return ch;
          const nested = typeof ch.querySelector === 'function'
            ? ch.querySelector(`#${id}`)
            : Array.from(ch.children || []).find((sub) => sub && sub.id === id);
          if (nested) return nested;
        }
      }
      return null;
    };

    const existingBtn = findExistingNavBtn(NAV_ID);
    if (existingBtn && existingBtn.__agHsCtrlToken === controllerToken) {
      navButtonEl = existingBtn;
    } else {
      if (existingBtn && existingBtn.__agHsCtrlToken !== controllerToken) {
        const oldWrap = existingBtn.parentElement?.getAttribute?.(NAV_WRAPPER_ATTR) === 'true'
          ? existingBtn.parentElement
          : null;
        try { (oldWrap || existingBtn).remove?.(); } catch { }
      }
      if (!navButtonEl || navButtonEl.__agHsCtrlToken !== controllerToken) {
        navButtonEl = createNavButton(styleAnchorBtn);
      }
    }
    bindNavButtonEvents(navButtonEl);

    if (useRowWrapper) {
      if (
        !navItemEl ||
        navItemEl === navButtonEl ||
        navItemEl.getAttribute?.(NAV_WRAPPER_ATTR) !== 'true'
      ) {
        const existingWrap = navButtonEl.parentElement?.getAttribute?.(NAV_WRAPPER_ATTR) === 'true'
          ? navButtonEl.parentElement
          : null;
        navItemEl = existingWrap || document.createElement('div');
        navItemEl.setAttribute?.(NAV_WRAPPER_ATTR, 'true');
      }
      const rowCls = String(anchorRow?.className || 'relative group/nav-item mx-2').trim();
      if (navItemEl.className !== rowCls) navItemEl.className = rowCls;
      if (navButtonEl.parentElement !== navItemEl) {
        navItemEl.appendChild(navButtonEl);
      }
    } else {
      if (navItemEl && navItemEl !== navButtonEl && navItemEl.getAttribute?.(NAV_WRAPPER_ATTR) === 'true') {
        try { navItemEl.remove?.(); } catch { }
      }
      navItemEl = navButtonEl;
    }

    for (const staleSelector of [`#${NAV_COMPACT_ID}`, `[${NAV_COMPACT_WRAPPER_ATTR}="true"]`, `#${NAV_GLOW_ID}`, `[${NAV_GLOW_WRAPPER_ATTR}="true"]`]) {
      try {
        for (const staleNode of Array.from(navSearchScope?.querySelectorAll?.(staleSelector) || [])) {
          staleNode?.remove?.();
        }
      } catch { }
    }
    compactNavButtonEl = null;
    compactNavItemEl = null;
    glowNavButtonEl = null;
    glowNavItemEl = null;

    const existingAccountsBtn = findExistingNavBtn(NAV_ACCOUNTS_ID);
    if (existingAccountsBtn && existingAccountsBtn.__agHsCtrlToken === controllerToken) {
      accountsNavButtonEl = existingAccountsBtn;
    } else {
      if (existingAccountsBtn && existingAccountsBtn.__agHsCtrlToken !== controllerToken) {
        const oldWrap = existingAccountsBtn.parentElement?.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) === 'true'
          ? existingAccountsBtn.parentElement
          : null;
        try { (oldWrap || existingAccountsBtn).remove?.(); } catch { }
      }
      if (!accountsNavButtonEl || accountsNavButtonEl.__agHsCtrlToken !== controllerToken) {
        accountsNavButtonEl = createAccountsNavButton(styleAnchorBtn);
      }
    }
    bindNavButtonEvents(accountsNavButtonEl, 'accounts');

    if (useRowWrapper) {
      if (
        !accountsNavItemEl ||
        accountsNavItemEl === accountsNavButtonEl ||
        accountsNavItemEl.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) !== 'true'
      ) {
        const existingWrap = accountsNavButtonEl.parentElement?.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) === 'true'
          ? accountsNavButtonEl.parentElement
          : null;
        accountsNavItemEl = existingWrap || document.createElement('div');
        accountsNavItemEl.setAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR, 'true');
      }
      const rowCls = String(anchorRow?.className || 'relative group/nav-item mx-2').trim();
      if (accountsNavItemEl.className !== rowCls) accountsNavItemEl.className = rowCls;
      if (accountsNavButtonEl.parentElement !== accountsNavItemEl) {
        accountsNavItemEl.appendChild(accountsNavButtonEl);
      }
    } else {
      if (accountsNavItemEl && accountsNavItemEl !== accountsNavButtonEl && accountsNavItemEl.getAttribute?.(NAV_ACCOUNTS_WRAPPER_ATTR) === 'true') {
        try { accountsNavItemEl.remove?.(); } catch { }
      }
      accountsNavItemEl = accountsNavButtonEl;
    }

    const existingModelsBtn = findExistingNavBtn(NAV_MODELS_ID);
    if (existingModelsBtn && existingModelsBtn.__agHsCtrlToken === controllerToken) {
      modelsNavButtonEl = existingModelsBtn;
    } else {
      if (existingModelsBtn && existingModelsBtn.__agHsCtrlToken !== controllerToken) {
        const oldWrap = existingModelsBtn.parentElement?.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) === 'true'
          ? existingModelsBtn.parentElement
          : null;
        try { (oldWrap || existingModelsBtn).remove?.(); } catch { }
      }
      if (!modelsNavButtonEl || modelsNavButtonEl.__agHsCtrlToken !== controllerToken) {
        modelsNavButtonEl = createModelsNavButton(styleAnchorBtn);
      }
    }
    bindNavButtonEvents(modelsNavButtonEl, 'models');

    if (useRowWrapper) {
      if (
        !modelsNavItemEl ||
        modelsNavItemEl === modelsNavButtonEl ||
        modelsNavItemEl.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) !== 'true'
      ) {
        const existingWrap = modelsNavButtonEl.parentElement?.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) === 'true'
          ? modelsNavButtonEl.parentElement
          : null;
        modelsNavItemEl = existingWrap || document.createElement('div');
        modelsNavItemEl.setAttribute?.(NAV_MODELS_WRAPPER_ATTR, 'true');
      }
      const rowCls = String(anchorRow?.className || 'relative group/nav-item mx-2').trim();
      if (modelsNavItemEl.className !== rowCls) modelsNavItemEl.className = rowCls;
      if (modelsNavButtonEl.parentElement !== modelsNavItemEl) {
        modelsNavItemEl.appendChild(modelsNavButtonEl);
      }
    } else {
      if (modelsNavItemEl && modelsNavItemEl !== modelsNavButtonEl && modelsNavItemEl.getAttribute?.(NAV_MODELS_WRAPPER_ATTR) === 'true') {
        try { modelsNavItemEl.remove?.(); } catch { }
      }
      modelsNavItemEl = modelsNavButtonEl;
    }

    if (deps.usageBillingCenter) {
      const existingBillingBtn = findExistingNavBtn(NAV_USAGE_BILLING_ID);
      if (existingBillingBtn && existingBillingBtn.__agHsCtrlToken === controllerToken) {
        billingNav = existingBillingBtn;
      } else {
        if (existingBillingBtn && existingBillingBtn.__agHsCtrlToken !== controllerToken) {
          const oldWrap = existingBillingBtn.parentElement?.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) === 'true'
            ? existingBillingBtn.parentElement
            : null;
          try { (oldWrap || existingBillingBtn).remove?.(); } catch { }
        }
        if (!billingNav || billingNav.__agHsCtrlToken !== controllerToken) {
          billingNav = createUsageBillingNavButton(styleAnchorBtn);
        }
      }
      bindNavButtonEvents(billingNav, 'usage-billing');
      if (useRowWrapper) {
        if (
          !billingNavItemEl ||
          billingNavItemEl === billingNav ||
          billingNavItemEl.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) !== 'true'
        ) {
          const existingWrap = billingNav.parentElement?.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) === 'true'
            ? billingNav.parentElement
            : null;
          billingNavItemEl = existingWrap || document.createElement('div');
          billingNavItemEl.setAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR, 'true');
        }
        const rowCls = String(anchorRow?.className || 'relative group/nav-item mx-2').trim();
        if (billingNavItemEl.className !== rowCls) billingNavItemEl.className = rowCls;
        if (billingNav.parentElement !== billingNavItemEl) {
          billingNavItemEl.appendChild(billingNav);
        }
      } else {
        if (billingNavItemEl && billingNavItemEl !== billingNav && billingNavItemEl.getAttribute?.(NAV_USAGE_BILLING_WRAPPER_ATTR) === 'true') {
          try { billingNavItemEl.remove?.(); } catch { }
        }
        billingNavItemEl = billingNav;
      }
    } else {
      try { (billingNavItemEl || billingNav)?.remove?.(); } catch { }
      billingNav = null;
      billingNavItemEl = null;
    }

    const pluginNavItems = [navItemEl, accountsNavItemEl, modelsNavItemEl, ...(billingNavItemEl ? [billingNavItemEl] : [])].filter(Boolean);
    const needsGroupHeader = groupPlan.mode !== 'legacy-bare';
    const headerEl = needsGroupHeader ? ensureNavGroupHeaderElement() : null;
    if (!needsGroupHeader && navGroupHeaderEl) {
      try { navGroupHeaderEl.remove?.(); } catch { }
      navGroupHeaderEl = null;
    }

    const needsGroupSection = groupPlan.mode === 'multi-section' || groupPlan.mode === 'legacy-multi-group';
    if (needsGroupSection) {
      if (!navGroupSectionEl || navGroupSectionEl.__agHsCtrlToken !== controllerToken) {
        navGroupSectionEl = document.createElement('div');
        navGroupSectionEl.setAttribute(NAV_GROUP_SECTION_ATTR, 'true');
        navGroupSectionEl.__agHsCtrlToken = controllerToken;
      }
      if (groupPlan.sampleInnerList) {
        if (!navGroupListEl || navGroupListEl.__agHsCtrlToken !== controllerToken) {
          navGroupListEl = document.createElement('div');
          navGroupListEl.setAttribute(NAV_GROUP_LIST_ATTR, 'true');
          navGroupListEl.__agHsCtrlToken = controllerToken;
        }
        placeSequentialSiblings(navGroupSectionEl, [headerEl, navGroupListEl].filter(Boolean));
        placeSequentialSiblings(navGroupListEl, pluginNavItems);
      } else {
        if (navGroupListEl) {
          try { navGroupListEl.remove?.(); } catch { }
          navGroupListEl = null;
        }
        placeSequentialSiblings(navGroupSectionEl, [headerEl, ...pluginNavItems].filter(Boolean));
      }
      placeSequentialSiblings(groupPlan.groupsParent, [navGroupSectionEl], {
        insertBeforeNode: groupPlan.insertBeforeNode,
        insertAfterNode: groupPlan.insertAfterNode
      });
      const navGliderHost = navGroupListEl || navGroupSectionEl;
      const attachNavGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
        || globalThis?.attachMagneticSegmentedGlider
        || null;
      if (navGliderHost && attachNavGlider) {
        try { attachNavGlider(navGliderHost, '.ag-cm-host-nav-item', { activePill: false, prependPill: true }); } catch { }
      }
    } else {
      if (navGroupListEl) {
        try { navGroupListEl.remove?.(); } catch { }
        navGroupListEl = null;
      }
      if (navGroupSectionEl) {
        try { navGroupSectionEl.remove?.(); } catch { }
        navGroupSectionEl = null;
      }
      if (groupPlan.mode === 'flat-headed') {
        placeSequentialSiblings(groupPlan.flatContainer || navList, [headerEl, ...pluginNavItems].filter(Boolean), {
          insertBeforeNode: groupPlan.insertBeforeNode,
          insertAfterNode: groupPlan.insertAfterNode
        });
      } else if (groupPlan.mode === 'legacy-vx-inline') {
        if (headerEl && navItemEl && navButtonEl && navItemEl !== navButtonEl) {
          if (navItemEl.style && !navItemEl.style.display) navItemEl.style.display = 'block';
          if (headerEl.parentElement !== navItemEl || headerEl.nextElementSibling !== navButtonEl) {
            if (typeof navItemEl.insertBefore === 'function') {
              navItemEl.insertBefore(headerEl, navButtonEl);
            } else if (typeof navItemEl.prepend === 'function') {
              navItemEl.prepend(headerEl);
            }
          }
        }
        placeSequentialSiblings(navList, pluginNavItems, { insertAfterNode: anchorRow });
      } else if (groupPlan.mode === 'legacy-flat-sidebar') {
        placeSequentialSiblings(navList, [headerEl, ...pluginNavItems].filter(Boolean), { insertAfterNode: anchorRow });
      } else {
        placeSequentialSiblings(navList, pluginNavItems, { insertAfterNode: anchorRow });
      }
    }

    activeGroupHeaderSampleEl = groupPlan.sampleHeader || null;
    activeGroupSectionSampleEl = groupPlan.sampleSection || null;
    activeGroupAnchorBtnEl = styleAnchorBtn || null;
    if (headerEl) {
      syncNavGroupHeaderStyle(headerEl, groupPlan.sampleHeader, styleAnchorBtn, {
        secondaryHeader: groupPlan.secondaryHeader,
        sampleSection: groupPlan.sampleSection,
        sectionEl: navGroupSectionEl,
        sampleInnerList: groupPlan.sampleInnerList,
        innerListEl: navGroupListEl,
        mode: groupPlan.mode
      });
    }

    removeDuplicateNavNodes(
      navButtonEl, navItemEl,
      null, null,
      accountsNavButtonEl, accountsNavItemEl,
      modelsNavButtonEl, modelsNavItemEl,
      null, null,
      navList,
      billingNav, billingNavItemEl,
      headerEl, navGroupSectionEl
    );

    syncPluginNavTypography(styleAnchorBtn);

    if (!pageEl) createPageElement();
    if (pageEl.parentElement !== contentPane) {
      contentPane.appendChild(pageEl);
    }
    if (!compactPageEl) createCompactPageElement();
    if (compactPageEl.parentElement !== contentPane) {
      contentPane.appendChild(compactPageEl);
    }
    if (!accountsPageEl) createAccountsPageElement();
    if (accountsPageEl.parentElement !== contentPane) {
      contentPane.appendChild(accountsPageEl);
    }
    if (!modelsPageEl) createModelsPageElement();
    if (modelsPageEl.parentElement !== contentPane) {
      contentPane.appendChild(modelsPageEl);
    }
    if (!glowPageEl) createComposerGlowPageElement();
    if (glowPageEl.parentElement !== contentPane) {
      contentPane.appendChild(glowPageEl);
    }
    if (!hostSelected) syncPersonalInstructions(contentPane);
    setHiddenSafe(pageEl, !(hostSelected && activeCustomPage === 'settings'));
    setHiddenSafe(compactPageEl, !(hostSelected && activeCustomPage === 'compaction'));
    setHiddenSafe(accountsPageEl, !(hostSelected && activeCustomPage === 'accounts'));
    setHiddenSafe(modelsPageEl, !(hostSelected && activeCustomPage === 'models'));
    setHiddenSafe(glowPageEl, !(hostSelected && activeCustomPage === 'composer-glow'));
    if (hostSelected) {
      if (modalChanged || !verifyHostPagePresented()) {
        applyHostPageActivePresentation();
      } else {
        hideNativeContentNodes();
        syncThemeToPageHost();
      }
    } else {
      syncNavHighlightState(false, { clickedNativeBtn: true });
    }
    if (themeFlipResume) {
      if (!hostSelected && Date.now() < themeFlipGuardUntil + 500) {
        const r = themeFlipResume;
        themeFlipResume = null;
        activateHostPage({
          page: r.page,
          subpage: r.page === 'settings' && r.view !== 'hub' ? r.subpage : undefined,
          view: r.view === 'hub' ? 'hub' : undefined
        });
        if (r.page === 'settings' && pageEl && typeof pageEl.scrollTop === 'number') {
          pageEl.scrollTop = r.scrollTop || 0;
          savedPageScrollTop = r.scrollTop || 0;
        }
      } else if (Date.now() > themeFlipGuardUntil + 500) {
        themeFlipResume = null;
      }
    }
    lastStableMountSig = computeCurrentMountEnvSig();
    lastMountedNativeActiveBtn = findCurrentSelectedNativeBtn(activeSidebar || activeModal);
    return true;
  }

  function findNativeSettingsTriggerButton() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const explicit = Array.from(document.querySelectorAll('button[data-testid*="settings" i], button[aria-label*="Settings" i], button[aria-label*="设置" i], button[aria-label*="設定" i]') || []);
    const hitExplicit = explicit.find((btn) => btn && !isPluginOwnedNode(btn));
    if (hitExplicit) return hitExplicit;
    const allButtons = Array.from(document.querySelectorAll('button') || []);
    return allButtons.find((btn) => {
      if (!btn || isPluginOwnedNode(btn)) return false;
      const label = String(btn.textContent || btn.getAttribute?.('aria-label') || '').trim();
      return /^(Settings|设置|設定)$/i.test(label);
    }) || null;
  }

  function openHostSettingsPage(opts = {}) {
    if (disposed) return { ok: false, mode: 'fallback', reason: 'controller_disposed' };
    clearPendingOpenWaiter();
    const targetFocused = Boolean(opts?.section || opts?.targetId || opts?.targetSelector);
    if (syncModalMount()) {
      const ok = activateHostPage(opts);
      if (ok && verifyHostPagePresented()) {
        return { ok: true, mode: 'host', reason: lastMountDiagnostic, targetFocused };
      }
      return { ok: false, mode: 'fallback', reason: 'host_page_presentation_failed' };
    }
    if (opts.autoOpenHost !== false) {
      const nativeTrigger = findNativeSettingsTriggerButton();
      if (nativeTrigger && typeof nativeTrigger.click === 'function') {
        try { nativeTrigger.click(); } catch { }
        if (syncModalMount()) {
          const ok = activateHostPage(opts);
          if (ok && verifyHostPagePresented()) {
            return { ok: true, mode: 'host', reason: lastMountDiagnostic, targetFocused };
          }
          return { ok: false, mode: 'fallback', reason: 'host_page_presentation_failed' };
        }
        const mySeq = ++pendingOpenSeq;
        const startedAt = Date.now();
        const pollWait = () => {
          if (disposed || mySeq !== pendingOpenSeq) return;
          if (syncModalMount()) {
            const ok = activateHostPage(opts);
            if (ok && verifyHostPagePresented()) {
              clearPendingOpenWaiter();
              if (typeof opts.onResolved === 'function') {
                opts.onResolved({ ok: true, mode: 'host', reason: lastMountDiagnostic, targetFocused });
              }
              return;
            }
          }
          if (Date.now() - startedAt >= 650) {
            clearPendingOpenWaiter();
            if (typeof opts.onResolved === 'function') {
              opts.onResolved({ ok: false, mode: 'fallback', reason: lastMountDiagnostic || 'host_settings_modal_timeout' });
            }
            return;
          }
          pendingOpenTimer = setTimeout(pollWait, 25);
        };
        pendingOpenTimer = setTimeout(pollWait, 20);
        return { ok: false, pending: true, mode: 'host_opening', reason: 'awaiting_host_modal_mount' };
      }
    }
    return { ok: false, mode: 'fallback', reason: lastMountDiagnostic || 'host_settings_unavailable' };
  }

  function scheduleSync(opts = {}) {
    if (disposed) return;
    if (isHostWindowHiddenOrMinimized()) {
      pendingMinimizedSync = true;
      perfStats.minimizedSkipCount += 1;
      return;
    }
    if (scanTimer || syncRafId) return;
    if (typeof document !== 'undefined' && document.getElementById?.('ag-context-meter')?.getAttribute?.('data-pane-resizing') === 'true') {
      return;
    }
    if (opts?.useTimerFallback !== true && typeof requestAnimationFrame === 'function') {
      syncRafId = requestAnimationFrame(() => {
        syncRafId = 0;
        if (disposed) return;
        if (isHostWindowHiddenOrMinimized()) {
          pendingMinimizedSync = true;
          perfStats.minimizedSkipCount += 1;
          return;
        }
        perfStats.rafBatchCount += 1;
        syncModalMount({ fromObserver: true });
      });
      return;
    }
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (disposed) return;
      if (isHostWindowHiddenOrMinimized()) {
        pendingMinimizedSync = true;
        perfStats.minimizedSkipCount += 1;
        return;
      }
      syncModalMount({ fromObserver: true });
    }, 120);
  }

  function mutationTouchesNode(nodeList, predicate) {
    if (!nodeList || !nodeList.length) return false;
    for (let i = 0; i < nodeList.length; i++) {
      if (predicate(nodeList[i])) return true;
    }
    return false;
  }

  const CHAT_STREAM_TESTIDS = new Set([
    'conversation-view',
    'message-list',
    'autoscroll-viewport',
    'chat-scroll-viewport',
    'messages-scroll',
    'chat-viewport',
    'conversation-messages',
    'chat-messages',
    'agent-response',
    'assistant-message',
    'user-message',
    'user-input-step',
    'cascade-message'
  ]);
  const CHAT_STREAM_CLASS_RE = /\b(?:markdown-body|prose|msg-body|ag-chat-scroll-viewport|chat-scroll-viewport|conversation-scroll-viewport)\b/;
  const knownChatStreamNodes = typeof WeakSet === 'function' ? new WeakSet() : null;

  const SETTINGS_MODAL_SUBTREE_SELECTOR = [
    '[data-testid="settings-sidebar"]',
    '.settings-modal-container',
    '[class*="settings-modal"]',
    '[role="dialog"]',
    '#settings-nav-item-Browser',
    'button[id^="settings-nav-item-"]',
    'button[data-testid^="settings-nav-item-"]',
    '[id^="settings-nav-item-"]',
    '[data-testid^="settings-nav-item-"]',
    '[data-settings-content-pane="true"]',
    '.settings-content-pane',
    'input[data-settings-search="true"]',
    '[data-settings-search="true"]',
    '[data-testid="fastpick-input"]',
    '#agent-permissions'
  ].join(', ');

  function isSettingsModalFeatureSelf(n) {
    if (!n || n.nodeType !== 1) return false;
    if (n === activeModal) return true;
    const id = typeof n.id === 'string' ? n.id : '';
    if (id && (id.startsWith('settings-nav-item-') || id === 'agent-permissions')) return true;
    const tid = typeof n.getAttribute === 'function' ? String(n.getAttribute('data-testid') || '') : '';
    if (
      tid === 'settings-sidebar'
      || tid === 'fastpick-input'
      || tid.startsWith('settings-nav-item-')
      || tid.includes('settings-modal')
      || tid.includes('settings-dialog')
      || tid.includes('fastpick-dialog')
      || tid.includes('fastpick-modal')
    ) {
      return true;
    }
    const role = typeof n.getAttribute === 'function' ? n.getAttribute('role') : null;
    if (role === 'dialog') return true;
    if (typeof n.getAttribute === 'function') {
      if (n.getAttribute('data-settings-content-pane') === 'true' || n.getAttribute('data-settings-search') === 'true') {
        return true;
      }
    }
    const cls = n.classList;
    if (cls && typeof cls.contains === 'function' && (cls.contains('settings-modal-container') || cls.contains('settings-content-pane'))) {
      return true;
    }
    const rawCls = typeof n.className === 'string' ? n.className : '';
    if (rawCls && rawCls.includes('settings-modal')) return true;
    return false;
  }

  function isChatStreamNodeSelf(node) {
    if (!node || node.nodeType !== 1) return false;
    if (knownChatStreamNodes && knownChatStreamNodes.has(node)) return true;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'PRE' || tag === 'CODE') return true;
    const tid = typeof node.getAttribute === 'function' ? node.getAttribute('data-testid') : null;
    if (tid && CHAT_STREAM_TESTIDS.has(tid)) return true;
    if (
      typeof node.hasAttribute === 'function'
      && (
        node.hasAttribute('data-markdown-root')
        || node.hasAttribute('data-turn-index')
        || node.hasAttribute('data-bubble-side')
        || node.getAttribute?.('data-ag-chat-viewport') === 'true'
      )
    ) {
      return true;
    }
    const cls = node.classList;
    if (
      cls && typeof cls.contains === 'function' && (
        cls.contains('markdown-body')
        || cls.contains('prose')
        || cls.contains('msg-body')
        || cls.contains('ag-chat-scroll-viewport')
        || cls.contains('chat-scroll-viewport')
        || cls.contains('conversation-scroll-viewport')
      )
    ) {
      return true;
    }
    const rawCls = typeof node.className === 'string' ? node.className : '';
    if (rawCls && CHAT_STREAM_CLASS_RE.test(rawCls)) return true;
    return false;
  }

  function isInsideChatStreamFast(node) {
    if (!node || node.nodeType !== 1) return false;
    if (knownChatStreamNodes && knownChatStreamNodes.has(node)) return true;
    const docBody = typeof document !== 'undefined' ? document.body : null;
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    let cur = node;
    let matchedChatEl = null;
    const visited = [];
    let hops = 0;
    while (cur && cur.nodeType === 1 && hops < 24) {
      if (cur === activeModal || isSettingsModalFeatureSelf(cur)) return false;
      if (knownChatStreamNodes && knownChatStreamNodes.has(cur)) {
        matchedChatEl = cur;
        visited.push(cur);
        break;
      }
      if (isChatStreamNodeSelf(cur)) {
        matchedChatEl = cur;
        visited.push(cur);
        const tid = typeof cur.getAttribute === 'function' ? cur.getAttribute('data-testid') : null;
        if (tid && CHAT_STREAM_TESTIDS.has(tid)) break;
      } else {
        visited.push(cur);
      }
      if (cur === docBody || cur === docEl) break;
      cur = cur.parentElement;
      hops += 1;
    }
    if (!matchedChatEl) return false;
    if (knownChatStreamNodes) {
      for (let i = 0; i < visited.length; i++) {
        knownChatStreamNodes.add(visited[i]);
        if (visited[i] === matchedChatEl) break;
      }
    }
    return true;
  }

  function hasPotentialSettingsAncestor(node) {
    let cur = node;
    let hops = 0;
    const docBody = typeof document !== 'undefined' ? document.body : null;
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    while (cur && cur.nodeType === 1 && cur !== docBody && cur !== docEl && hops < 12) {
      if (isSettingsModalFeatureSelf(cur)) return true;
      cur = cur.parentElement;
      hops += 1;
    }
    return false;
  }

  function isPotentialSettingsContainerNode(n) {
    if (!n || n.nodeType !== 1) return false;
    if (isPluginOwnedNode(n)) return false;
    if (isChatStreamNodeSelf(n)) {
      knownChatStreamNodes?.add(n);
      return false;
    }
    if (isSettingsModalFeatureSelf(n)) return true;
    const childEls = n.children;
    if (childEls) {
      if (childEls.length === 0) return false;
      if (childEls.length === 1 && isChatStreamNodeSelf(childEls[0])) {
        knownChatStreamNodes?.add(childEls[0]);
        return false;
      }
    } else if (n.childElementCount === 0) {
      return false;
    }
    return Boolean(n.querySelector?.(SETTINGS_MODAL_SUBTREE_SELECTOR));
  }

  function start(opts = {}) {
    if (disposed) return;
    syncModalMount();
    if (opts.watchDom === true && typeof MutationObserver === 'function' && typeof document !== 'undefined') {
      const rootTarget = document.body || document.documentElement;
      if (rootTarget && !observer) {
        observer = new MutationObserver((mutations) => {
          if (disposed || !mutations || !mutations.length) return;
          if (isHostWindowHiddenOrMinimized()) {
            for (let i = 0; i < mutations.length; i++) {
              const m = mutations[i];
              const rawTarget = m?.target;
              const mt = rawTarget?.nodeType === 3 ? (rawTarget.parentElement || rawTarget.parentNode) : rawTarget;
              if (!isInsideChatStreamFast(mt)) {
                pendingMinimizedSync = true;
                break;
              }
            }
            perfStats.minimizedSkipCount += 1;
            return;
          }
          let shouldSchedule = false;
          let needHideNative = false;
          let needSearchSync = false;
          const hasActiveModal = activeModal !== null;
          const modalAlive = Boolean(hasActiveModal && activeModal.isConnected !== false);
          if (hasActiveModal && !modalAlive) {
            shouldSchedule = true;
          }
          for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            const rawTarget = m?.target;
            const mt = rawTarget?.nodeType === 3 ? (rawTarget.parentElement || rawTarget.parentNode) : rawTarget;
            if ((!modalAlive || (mt && mt !== activeModal && typeof activeModal.contains === 'function' && !activeModal.contains(mt))) && isInsideChatStreamFast(mt)) {
              perfStats.observerIgnoredOutsideCount += 1;
              continue;
            }
            if (isPluginOwnedNode(mt)) continue;
            if (
              mt
              && (
                mt.className === 'textLayer'
                || mt.className === 'pdf-viewport'
                || mt.className === 'annotationLayer'
                || mt.className === 'page-container'
                || mt.closest?.('.textLayer, .pdf-viewport, .annotationLayer, .page-container, [data-testid="pdf-text-layer"], [data-testid="pdf-viewport"], [data-testid="page-container"]')
              )
            ) {
              continue;
            }
            const added = m?.addedNodes;
            const removed = m?.removedNodes;
            const totalChanged = (added?.length || 0) + (removed?.length || 0);
            if (totalChanged > 0) {
              let allPlugin = true;
              if (added) {
                for (let k = 0; k < added.length; k++) {
                  if (!isPluginOwnedNode(added[k])) { allPlugin = false; break; }
                }
              }
              if (allPlugin && removed) {
                for (let k = 0; k < removed.length; k++) {
                  if (!isPluginOwnedNode(removed[k])) { allPlugin = false; break; }
                }
              }
              if (allPlugin) continue;
            }
            if (!modalAlive) {
              let touchesSettingsModal = false;
              if (m?.type === 'attributes') {
                touchesSettingsModal = hasPotentialSettingsAncestor(mt) || isPotentialSettingsContainerNode(mt);
              } else {
                touchesSettingsModal = mutationTouchesNode(added, isPotentialSettingsContainerNode)
                  || (Boolean(added && added.length > 0) && hasPotentialSettingsAncestor(mt));
              }
              if (!touchesSettingsModal) {
                if (!hasActiveModal) perfStats.observerIgnoredOutsideCount += 1;
                continue;
              }
            } else if (mt && mt !== activeModal && typeof activeModal.contains === 'function' && !activeModal.contains(mt)) {
              const touchesModalOrDialog = mutationTouchesNode(added, isPotentialSettingsContainerNode)
                || mutationTouchesNode(removed, (n) => n === activeModal || (n?.nodeType === 1 && typeof n.contains === 'function' && n.contains(activeModal)))
                || (m?.type === 'attributes' && typeof mt.contains === 'function' && mt.contains(activeModal));
              if (!touchesModalOrDialog) {
                perfStats.observerIgnoredOutsideCount += 1;
                continue;
              }
            }
            if (hostSelected && activeContentPane && (mt === activeContentPane || activeContentPane.contains?.(mt))) {
              needHideNative = true;
            }
            if (activeSearchResultsEl && (mt === activeSearchResultsEl || activeSearchResultsEl.contains?.(mt))) {
              needSearchSync = true;
            } else if (activeSidebar && (mt === activeSidebar || activeSidebar.contains?.(mt))) {
              bindHostSearchIntegration(activeSidebar);
              needSearchSync = true;
            } else if (added && added.length > 0) {
              for (let k = 0; k < added.length; k++) {
                const n = added[k];
                if (n?.nodeType === 1 && !isChatStreamNodeSelf(n) && (n.getAttribute?.('data-testid') === 'settings-sidebar' || (n.children?.length > 0 && n.querySelector?.('[data-testid="settings-sidebar"], input[data-settings-search="true"]')))) {
                  bindHostSearchIntegration(n);
                  needSearchSync = true;
                  break;
                }
              }
            }
            shouldSchedule = true;
          }
          if (needHideNative) hideNativeContentNodes();
          if (needSearchSync) scheduleHostSearchSync();
          if (shouldSchedule) scheduleSync();
        });
        try {
          observer.observe(rootTarget, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['hidden', 'aria-hidden', 'data-state']
          });
        } catch { }
      }
    }
    if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && !themeAttrObserver) {
      themeAttrObserver = new MutationObserver(() => { if (!disposed) noteThemeFlip(); });
      try {
        const filter = ['class', 'data-theme', 'data-agy-theme', 'data-color-scheme', 'data-mode'];
        if (document.documentElement) themeAttrObserver.observe(document.documentElement, { attributes: true, attributeFilter: filter });
        if (document.body) themeAttrObserver.observe(document.body, { attributes: true, attributeFilter: filter });
      } catch { }
    }
    const hostWinForFocus = resolveHostWindow();
    if (hostWinForFocus && typeof hostWinForFocus.addEventListener === 'function' && !windowFocusResumeHandler) {
      windowFocusResumeHandler = () => {
        if (disposed || isHostWindowHiddenOrMinimized()) return;
        const hadPendingSchedule = Boolean(syncRafId || scanTimer);
        const needSync = pendingMinimizedSync || hadPendingSchedule;
        const needPaneRescan = pendingRightPaneRescan;
        if (!needSync && !needPaneRescan) return;
        pendingMinimizedSync = false;
        pendingRightPaneRescan = false;
        if (syncRafId && typeof cancelAnimationFrame === 'function') {
          try { cancelAnimationFrame(syncRafId); } catch { }
          syncRafId = 0;
        }
        if (scanTimer) {
          clearTimeout(scanTimer);
          scanTimer = null;
        }
        perfStats.focusResumeSyncCount += 1;
        if (needSync) {
          syncModalMount({ fromFocusResume: true });
        }
        if (needPaneRescan && hostSelected && activeContentPane) {
          suppressRightPaneOverlayScrollbarsOnce();
          syncCloseButtonSafeInset();
        }
      };
      boundFocusResumeWin = hostWinForFocus;
      hostWinForFocus.addEventListener('focus', windowFocusResumeHandler);
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        boundVisibilityResumeDoc = document;
        document.addEventListener('visibilitychange', windowFocusResumeHandler);
      }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !questionNavSyncHandler) {
      questionNavSyncHandler = (ev) => {
        if (disposed) return;
        if (ev?.detail?.source === 'host-settings') return;
        if (hostSelected && activeCustomPage === 'settings') renderPage({ activeOnly: true });
      };
      questionNavStorageHandler = (ev) => {
        if (disposed || !ev || ev.key !== 'ag_question_nav_capsule_enabled') return;
        if (hostSelected && activeCustomPage === 'settings') renderPage({ activeOnly: true });
      };
      window.addEventListener('ag:question-nav-capsule-toggle', questionNavSyncHandler);
      window.addEventListener('storage', questionNavStorageHandler);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !configBackupImportedHandler) {
      configBackupImportedHandler = () => {
        if (disposed) return;
        remoteControlLocalCache.remoteControlMcpEnabled = undefined;
        remoteControlLocalCache.remoteControlAllowSwitch = undefined;
        if (hostSelected && activeCustomPage === 'settings') renderPage({ activeOnly: true });
      };
      window.addEventListener('ag:config-backup-imported', configBackupImportedHandler);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (windowFocusResumeHandler) {
      try { boundFocusResumeWin?.removeEventListener?.('focus', windowFocusResumeHandler); } catch { }
      try { boundVisibilityResumeDoc?.removeEventListener?.('visibilitychange', windowFocusResumeHandler); } catch { }
      windowFocusResumeHandler = null;
      boundFocusResumeWin = null;
      boundVisibilityResumeDoc = null;
    }
    pendingMinimizedSync = false;
    pendingRightPaneRescan = false;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (questionNavSyncHandler) {
        try { window.removeEventListener('ag:question-nav-capsule-toggle', questionNavSyncHandler); } catch { }
        questionNavSyncHandler = null;
      }
      if (questionNavStorageHandler) {
        try { window.removeEventListener('storage', questionNavStorageHandler); } catch { }
        questionNavStorageHandler = null;
      }
      if (configBackupImportedHandler) {
        try { window.removeEventListener('ag:config-backup-imported', configBackupImportedHandler); } catch { }
        configBackupImportedHandler = null;
      }
    }
    unbindTriSwitchPassThrough();
    try { themeAttrObserver?.disconnect?.(); } catch { }
    themeAttrObserver = null;
    themeFlipGuardUntil = 0;
    themeFlipResume = null;
    instructionsRow?.remove();
    instructionsRow = null;
    try {
      document.querySelectorAll?.('.ag-personal-instructions')?.forEach?.((el) => el.remove?.());
    } catch { }
    clearSearchAuxTimers();
    removeInjectedSearchItems(activeSearchResultsEl);
    setSearchActiveFlags(false, false);
    cancelRefreshAllAccounts();
    if (switchBestTimer) {
      clearTimeout(switchBestTimer);
      switchBestTimer = null;
    }
    switchBestInFlight = false;
    dirtyHiddenPages.clear();
    clearPendingOpenWaiter();
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (syncRafId && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(syncRafId); } catch { }
      syncRafId = 0;
    }
    clearPageEnterTransition();
    lastEnteredPageKey = '';
    lastStableMountSig = '';
    lastMountedNativeActiveBtn = null;
    if (activeEnsureTimer) {
      clearTimeout(activeEnsureTimer);
      activeEnsureTimer = null;
    }
    if (activeLateEnsureTimer) {
      clearTimeout(activeLateEnsureTimer);
      activeLateEnsureTimer = null;
    }
    if (subpageRenderRaf && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(subpageRenderRaf); } catch { }
      subpageRenderRaf = 0;
    }
    clearPageEnterTransition();
    lastEnteredPageKey = '';
    lastStableMountSig = '';
    modalMissSinceTs = 0;
    try { observer?.disconnect?.(); } catch { }
    observer = null;
    deactivateHostPage();
    notifyHostModalVisibility(false);
    try { navGroupHeaderEl?.remove?.(); } catch { }
    try { navGroupListEl?.remove?.(); } catch { }
    try { navGroupSectionEl?.remove?.(); } catch { }
    try { (navItemEl || navButtonEl)?.remove?.(); } catch { }
    try { navButtonEl?.remove?.(); } catch { }
    try { (compactNavItemEl || compactNavButtonEl)?.remove?.(); } catch { }
    try { compactNavButtonEl?.remove?.(); } catch { }
    try { (accountsNavItemEl || accountsNavButtonEl)?.remove?.(); } catch { }
    try { accountsNavButtonEl?.remove?.(); } catch { }
    try { (modelsNavItemEl || modelsNavButtonEl)?.remove?.(); } catch { }
    try { modelsNavButtonEl?.remove?.(); } catch { }
    try { (glowNavItemEl || glowNavButtonEl)?.remove?.(); } catch { }
    try { glowNavButtonEl?.remove?.(); } catch { }
    const settingsPreviewRoots = [];
    if (pageShadow) settingsPreviewRoots.push(pageShadow);
    if (pageEl && pageEl !== pageShadow) settingsPreviewRoots.push(pageEl);
    for (const settingsRoot of settingsPreviewRoots) {
      const previewControllers = [
        ['ag-ns-sec-typing-fx', '__agTfxPreviewCtrl'],
        ['ag-ns-sec-dynamic-bg', '__agDbgPreviewCtrl']
      ];
      for (const [secId, ctrlProp] of previewControllers) {
        const secEl = typeof settingsRoot.getElementById === 'function'
          ? settingsRoot.getElementById(secId)
          : settingsRoot.querySelector?.(`#${secId}`);
        if (secEl && secEl[ctrlProp]) {
          try { secEl[ctrlProp]?.dispose?.(); } catch { }
          try { secEl[ctrlProp] = null; } catch { }
        }
      }
    }
    try { pageEl?.remove?.(); } catch { }
    try { compactPageEl?.remove?.(); } catch { }
    try { accountsPageEl?.remove?.(); } catch { }
    restoreModelsPaneHome();
    billingMount?.destroy();
    try { (billingNavItemEl || billingNav)?.remove?.(); } catch { }
    billingNav?.remove?.();
    billingPage?.remove?.();
    billingMount = billingPage = billingNav = billingNavItemEl = null;
    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      try {
        for (const stale of Array.from(document.querySelectorAll(`#${NAV_GROUP_HEADER_ID}, [${NAV_GROUP_SECTION_ATTR}="true"], [${NAV_GROUP_LIST_ATTR}="true"], [${NAV_USAGE_BILLING_WRAPPER_ATTR}="true"]`) || [])) {
          stale?.remove?.();
        }
      } catch { }
    }
    try { modelsPageEl?.remove?.(); } catch { }
    if (glowPageEl) {
      const cgRoot = glowPageShadow || glowPageEl;
      const rootSec = typeof cgRoot.getElementById === 'function'
        ? cgRoot.getElementById('ag-cg-root')
        : cgRoot.querySelector?.('#ag-cg-root');
      try { rootSec?.__agCgPreviewCtrl?.dispose?.(); } catch { }
    }
    try { glowPageEl?.remove?.(); } catch { }
    if (typeof document !== 'undefined') {
      try { document.getElementById(STYLE_ID)?.remove?.(); } catch { }
    }
    clearRefreshAllAnimTimers();
    clearRefreshAllStaggerWaiters();
    navGroupHeaderEl = null;
    navGroupSectionEl = null;
    navGroupListEl = null;
    activeGroupHeaderSampleEl = null;
    activeGroupSectionSampleEl = null;
    activeGroupAnchorBtnEl = null;
    navItemEl = null;
    navButtonEl = null;
    compactNavItemEl = null;
    compactNavButtonEl = null;
    accountsNavItemEl = null;
    accountsNavButtonEl = null;
    modelsNavItemEl = null;
    modelsNavButtonEl = null;
    glowNavItemEl = null;
    glowNavButtonEl = null;
    pageEl = null;
    pageShadow = null;
    compactPageEl = null;
    compactPageShadow = null;
    accountsPageEl = null;
    accountsPageShadow = null;
    modelsPageEl = null;
    modelsPageShadow = null;
    modelsPaneHome = null;
    glowPageEl = null;
    glowPageShadow = null;
    activeModal = null;
    activeSidebar = null;
    activeNavList = null;
    activeSplitRow = null;
    activeContentPane = null;
  }

  function openColorsDrawer() {
    const colorsBody = findElInPage('ag-ns-colors-body');
    const colorsBtn = findElInPage('ag-ns-toggle-colors');
    const colorsLbl = findElInPage('ag-ns-toggle-colors-label');
    if (colorsBody) colorsBody.hidden = false;
    if (colorsBtn) colorsBtn.setAttribute?.('aria-expanded', 'true');
    if (colorsLbl) colorsLbl.textContent = t('ns.colors.collapse');
  }

  return {
    start,
    dispose,
    syncModalMount,
    noteThemeFlip,
    scheduleSync,
    renderPage,
    activateHostPage,
    deactivateHostPage,
    openHostSettingsPage,
    openHostModalToPage: (page, opts = {}) => openHostSettingsPage({ ...opts, page }),
    openHostCompactionProgressPage: (opts = {}) => openHostSettingsPage({ ...opts, page: 'compaction' }),
    openHostAccountsPage: (opts = {}) => openHostSettingsPage({ ...opts, page: 'accounts' }),
    openHostModelsPage: (opts = {}) => openHostSettingsPage({ ...opts, page: 'models' }),
    openHostComposerGlowPage: (opts = {}) => openHostSettingsPage({ ...opts, page: 'composer-glow' }),
    restoreModelsPaneHome,
    navigateToSettingsCategory,
    backToSettingsHub,
    scrollToSection,
    focusAndScrollTarget,
    openColorsDrawer,
    getSearchIndexForTest: getCurrentSearchIndex,
    searchSettingsForTest: (q) => (typeof matchPluginSettingsSearch === 'function' ? matchPluginSettingsSearch(getCurrentSearchIndex(), q) : []),
    navigateToSearchEntryForTest: (entryOrId) => {
      const entry = typeof entryOrId === 'string'
        ? getCurrentSearchIndex().find((item) => item.id === entryOrId) || null
        : entryOrId;
      return navigateToPluginSearchEntry(entry);
    },
    syncHostSearchForTest: syncHostSearchResults,
    getSettingsNavigationStateForTest: () => ({
      activeCustomPage,
      view: activeSettingsView,
      subpage: activeSettingsSubpage,
      searchQuery: lastSearchQuery,
      searchResultCount: lastSearchMatches.length,
      searchActiveIndex
    }),
    findElementById: findElInPage,
    getPageRoot: () => pageShadow || pageEl || null,
    getPageHost: () => pageEl || null,
    getCompactPageRoot: () => compactPageShadow || compactPageEl || null,
    getCompactPageHost: () => compactPageEl || null,
    getAccountsPageRoot: () => accountsPageShadow || accountsPageEl || null,
    getAccountsPageHost: () => accountsPageEl || null,
    getModelsPageRoot: () => modelsPageShadow || modelsPageEl || null,
    getModelsPageHost: () => modelsPageEl || null,
    getPersonalInstructionsRoot: () => instructionsRow,
    getComposerGlowPageRoot: () => glowPageShadow || glowPageEl || null,
    getComposerGlowPageHost: () => glowPageEl || null,
    getUsageBillingPageHost: () => billingPage || null,
    refreshAllAccounts,
    cancelRefreshAllAccounts,
    switchToBestQuotaAccount,
    computeBalancedQuotaScoreForTest: computeBalancedQuotaScore,
    pickBestQuotaAccountForTest: pickBestQuotaAccount,
    persistQuestionNavCapsulePrefForTest: persistQuestionNavCapsulePref,
    resolveLiveSaveSettingsUrlForTest: resolveLiveSaveSettingsUrl,
    getRefreshAllStateForTest: () => ({
      running: refreshAllState.running,
      cancelled: refreshAllState.cancelled,
      done: refreshAllState.done,
      total: refreshAllState.total,
      okCount: refreshAllState.okCount,
      failCount: refreshAllState.failCount,
      currentEmail: refreshAllState.currentEmail,
      errors: refreshAllState.errors.slice()
    }),
    getAccountsUpgradeI18nForTest: () => AC_UPGRADE_I18N,
    beginAccountsRefreshMotion: (email) => {
      const root = accountsPageShadow || accountsPageEl || null;
      if (!root || typeof beginAccountQuotaRefreshMotion !== 'function') return null;
      return beginAccountQuotaRefreshMotion(root, email);
    },
    completeAccountsRefreshMotion: (email, payload) => {
      const root = accountsPageShadow || accountsPageEl || null;
      if (!root || typeof completeAccountQuotaRefreshMotion !== 'function') return false;
      return completeAccountQuotaRefreshMotion(root, email, payload);
    },
    abortAllAccountsRefreshMotions: () => {
      const root = accountsPageShadow || accountsPageEl || null;
      if (!root || typeof abortAllAccountQuotaRefreshMotions !== 'function') return 0;
      return abortAllAccountQuotaRefreshMotions(root);
    },
    getAccountsMotionStateForTest: (email) => {
      const root = accountsPageShadow || accountsPageEl || null;
      const container = root && typeof root.getElementById === 'function' ? root.getElementById('ag-ac-root') : root?.querySelector?.('#ag-ac-root');
      const ls = container?._agAcLocalState || null;
      if (!ls) return null;
      if (email) {
        const m = ls.refreshMotions?.get?.(String(email).trim().toLowerCase());
        return m ? { phase: m.phase, seq: m.seq, reduced: m.reduced, drainDurationMs: m.drainDurationMs, pauseDurationMs: m.pauseDurationMs, chargeDurationMs: m.chargeDurationMs } : null;
      }
      const out = {};
      if (ls.refreshMotions) {
        for (const [k, m] of ls.refreshMotions.entries()) {
          out[k] = { phase: m.phase, seq: m.seq, reduced: m.reduced };
        }
      }
      return {
        motions: out,
        refreshingEmails: Array.from(ls.refreshingEmails || [])
      };
    },
    syncThemeToPageHost,
    isHostPageSelected: () => Boolean(hostSelected),
    isHostModalOpen: () => Boolean(lastReportedModalOpen),
    getActiveCustomPage: () => activeCustomPage,
    getLastMountDiagnostic: () => lastMountDiagnostic,
    getPerfStatsForTest: () => ({ ...perfStats }),
    getStateForTest: () => {
      const isNavMountedInModal = (item, btn) => Boolean(
        activeModal && btn && (
          item?.parentElement === activeNavList ||
          btn.parentElement === activeNavList ||
          (navGroupListEl && (item?.parentElement === navGroupListEl || btn.parentElement === navGroupListEl)) ||
          (navGroupSectionEl && (item?.parentElement === navGroupSectionEl || btn.parentElement === navGroupSectionEl)) ||
          activeSidebar?.contains?.(btn) ||
          activeModal?.contains?.(btn)
        )
      );
      return {
        mounted: isNavMountedInModal(navItemEl, navButtonEl),
        compactNavMounted: isNavMountedInModal(compactNavItemEl, compactNavButtonEl),
        accountsNavMounted: isNavMountedInModal(accountsNavItemEl, accountsNavButtonEl),
        modelsNavMounted: isNavMountedInModal(modelsNavItemEl, modelsNavButtonEl),
        usageBillingNavMounted: isNavMountedInModal(billingNavItemEl, billingNav),
        glowNavMounted: isNavMountedInModal(glowNavItemEl, glowNavButtonEl),
        groupHeaderMounted: Boolean(activeModal && navGroupHeaderEl && (navGroupHeaderEl.isConnected !== false) && (activeSidebar?.contains?.(navGroupHeaderEl) || activeModal?.contains?.(navGroupHeaderEl) || Boolean(navGroupHeaderEl.parentElement))),
        groupHeaderId: navGroupHeaderEl?.id || null,
        groupHeaderText: navGroupHeaderEl?.textContent || null,
        groupHeaderCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_GROUP_HEADER_ID}`) || []).length
          : (navGroupHeaderEl ? 1 : 0),
        selected: hostSelected,
        activeCustomPage,
        navId: navButtonEl?.id || null,
        compactNavId: compactNavButtonEl?.id || null,
        accountsNavId: accountsNavButtonEl?.id || null,
        modelsNavId: modelsNavButtonEl?.id || null,
        usageBillingNavId: billingNav?.id || null,
        glowNavId: glowNavButtonEl?.id || null,
        pageHidden: pageEl ? Boolean(pageEl.hidden) : true,
        compactPageHidden: compactPageEl ? Boolean(compactPageEl.hidden) : true,
        accountsPageHidden: accountsPageEl ? Boolean(accountsPageEl.hidden) : true,
        modelsPageHidden: modelsPageEl ? Boolean(modelsPageEl.hidden) : true,
        glowPageHidden: glowPageEl ? Boolean(glowPageEl.hidden) : true,
        hasShadowRoot: Boolean(pageShadow),
        hasAccountsShadowRoot: Boolean(accountsPageShadow),
        hasModelsShadowRoot: Boolean(modelsPageShadow),
        hasGlowShadowRoot: Boolean(glowPageShadow),
        nativeSettingsPageReady: Boolean(findElInPage('ag-ns-root')),
        accountsPageReady: Boolean(findElInPage('ag-ac-root')),
        modelsPageReady: Boolean(findElInPage('ag-md-root')),
        glowPageReady: Boolean(findElInPage('ag-cg-root')),
        scrollTop: pageEl ? Number(pageEl.scrollTop || 0) : 0,
        contentPaneId: activeContentPane?.id || activeContentPane?.getAttribute?.('data-testid') || null,
        hiddenNativeCount: savedHiddenNodes.length,
        navCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_ID}`) || []).length
          : (navButtonEl ? 1 : 0),
        compactNavCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_COMPACT_ID}`) || []).length
          : (compactNavButtonEl ? 1 : 0),
        accountsNavCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_ACCOUNTS_ID}`) || []).length
          : (accountsNavButtonEl ? 1 : 0),
        modelsNavCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_MODELS_ID}`) || []).length
          : (modelsNavButtonEl ? 1 : 0),
        glowNavCountInDoc: typeof document?.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll(`#${NAV_GLOW_ID}`) || []).length
          : (glowNavButtonEl ? 1 : 0)
      };
    }
  };
}
