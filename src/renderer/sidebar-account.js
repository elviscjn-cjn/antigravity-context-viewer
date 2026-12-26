function isToggleInRightOrAuxPanel(node) {
  let cur = node;
  while (cur) {
    if (
      cur.hasAttribute?.('data-side-panel-focus-scope')
      || cur.hasAttribute?.('data-side-panel-body')
      || cur.hasAttribute?.('data-side-panel-open')
      || cur.hasAttribute?.('data-aux-pane-open')
    ) {
      return true;
    }
    if (cur.getAttribute?.('aria-label') === 'File Viewer header') {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function findLeftSidebarFloatHost(node) {
  let cur = node;
  while (cur) {
    if (
      cur.classList?.contains?.('absolute')
      && cur.classList?.contains?.('left-0')
      && cur.classList?.contains?.('top-0')
      && cur.parentElement?.classList?.contains?.('agy-inset-shell')
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function isToggleInLeftSidebarContainer(node) {
  let cur = node;
  while (cur) {
    const tag = String(cur.tagName || '').toLowerCase();
    if (
      tag === 'aside'
      || cur.getAttribute?.('data-testid') === 'left-sidebar'
      || cur.classList?.contains?.('bg-sidebar')
    ) {
      return true;
    }
    const parent = cur.parentElement;
    if (parent && parent.getAttribute?.('data-testid') === 'sidebar-split' && parent.children?.[0] === cur) {
      return true;
    }
    cur = parent;
  }
  return false;
}

function findPrimaryLeftSidebarToggle(doc, options = {}) {
  if (!doc) return null;
  const excludeRoot = options.excludeRoot || null;
  const allowAriaLabelFallback = Boolean(options.allowAriaLabelFallback);
  const vw = Number(doc.defaultView?.innerWidth)
    || (typeof window !== 'undefined' && Number(window.innerWidth))
    || 1280;

  const isExcluded = (node) => Boolean(
    !node
    || (excludeRoot && typeof excludeRoot.contains === 'function' && excludeRoot.contains(node))
    || isToggleInRightOrAuxPanel(node)
  );

  const pickLeftCandidate = (candidates) => {
    const valid = [];
    for (const btn of candidates) {
      if (!isExcluded(btn)) valid.push(btn);
    }
    if (!valid.length) return null;

    const floatMatch = valid.find((btn) => Boolean(findLeftSidebarFloatHost(btn)));
    if (floatMatch) return floatMatch;

    const containerMatch = valid.find((btn) => isToggleInLeftSidebarContainer(btn));
    if (containerMatch) return containerMatch;

    const leftEdgeLimit = Math.max(360, vw * 0.45);
    for (const btn of valid) {
      let rect = null;
      try {
        rect = typeof btn.getBoundingClientRect === 'function' ? btn.getBoundingClientRect() : null;
      } catch {
        rect = null;
      }
      if (!rect || (rect.width === 0 && rect.height === 0 && rect.left === 0 && rect.top === 0)) {
        return btn;
      }
      if (rect.left >= -4 && rect.right > 0 && rect.left < leftEdgeLimit) {
        return btn;
      }
    }
    return null;
  };

  const queryList = (selector) => {
    if (typeof doc.querySelectorAll === 'function') {
      return Array.from(doc.querySelectorAll(selector) || []);
    }
    if (typeof doc.querySelector === 'function') {
      const single = doc.querySelector(selector);
      return single ? [single] : [];
    }
    return [];
  };

  const primaryHit = pickLeftCandidate(queryList('[data-testid="sidebar-toggle"]'));
  if (primaryHit) return primaryHit;

  if (allowAriaLabelFallback) {
    return pickLeftCandidate(
      queryList('button[aria-label="切换侧边栏"], button[aria-label="Toggle sidebar"], button[aria-label="Toggle Sidebar"]')
    );
  }
  return null;
}

if (typeof globalThis !== 'undefined') {
  globalThis.__AG_FIND_LEFT_SIDEBAR_TOGGLE__ = findPrimaryLeftSidebarToggle;
}

function createSidebarAccountController(deps = {}) {
  const {
    t = (k) => k,
    getState = () => ({}),
    syncThemeTarget = null,
    onSwitchAccount = null,
    onRefreshActive = null,
    onAddAccount = null,
    onOpenAccountsPage = null,
    onOpenQuotaBoard = null,
    onOpenNativeSettings = null,
    onSelectLanguage = null,
    onOpenSupportUrl = null,
    onMenuOpen = null,
    onOpenProfileHome = null
  } = deps;

  const HOST_ID = 'ag-sidebar-account-host';
  const POPOVER_HOST_ID = 'ag-sidebar-account-popover-host';
  const QUOTA_PORTAL_HOST_ID = 'ag-sidebar-quota-portal-host';
  const POPOVER_Z_INDEX = 2147483646;
  const ORIG_HIDDEN_ATTR = 'data-ag-orig-settings-hidden';
  const ORIG_DISPLAY_ATTR = 'data-ag-orig-settings-display';
  const THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const HOST_THINKING_ATTR = 'data-thinking-active';
  const LITE_MODE_ATTR = 'data-ag-lite-mode';
  const LITE_MODE_EVENT_NAMES = Object.freeze(['ag:lite-mode-changed', 'ag-lite-mode-change']);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  let disposed = false;
  let hostEl = null;
  let shadowRoot = null;
  let popoverHostEl = null;
  let popoverShadowRoot = null;
  let quotaPortalHostEl = null;
  let quotaPortalShadowRoot = null;
  let origSettingsBtn = null;
  let origHiddenByUs = false;
  let observer = null;
  let observerRaf = null;
  const cachedConvViews = new Set();
  let resizeObserver = null;
  let resizeRaf = null;
  let observedParentEl = null;
  let sidebarStateObserver = null;
  let sidebarStateRaf = null;
  let observedSidebarToggleEl = null;
  let observedSidebarSheetEl = null;
  let observedPeekSurfaceEl = null;
  let syncTimer = null;
  let closeAnimTimer = null;
  let closeTransitionCleanup = null;
  let languageCloseTimer = null;
  let quotaCardCloseTimer = null;
  let quotaCloseTransitionCleanup = null;
  let thinkingActive = false;
  let thinkingAttrObserver = null;
  let thinkingObserverActive = false;
  let liteModeActive = false;
  let liteModeEventState = null;
  let liteModeHandler = null;
  let liteModeAttrObserver = null;
  const switchAutoCloseTimers = new Set();
  let menuOpen = false;
  let menuOpener = null;
  let menuAnchorOverride = null;
  let isClosing = false;
  let languageViewOpen = false;
  let languageWheelCtrl = null;
  let quotaCardOpen = false;
  let quotaCardOpener = null;
  let hoveredQuotaArc = null;
  let lastDualQuota = null;
  const SA_NEUTRAL_PLACEHOLDER = '--';
  const SA_TRANSIENT_SYNC_STATES = new Set([
    'error',
    'loading',
    'offline',
    'unhydrated',
    'pending',
    'timeout',
    'failed',
    's0'
  ]);
  const SA_MAX_ACCOUNT_CACHE = 64;
  const lastValidDualQuotaByAccount = new Map();
  const lastValidCompactHintByAccount = new Map();
  let lastPlanInfo = { text: '', fullText: '', isUltra: false, unknown: true };
  let lastLang = 'zh-CN';
  let switchingEmail = null;
  let refreshingActive = false;
  const SA_REFRESH_TURN_MS = 540;
  const SA_REFRESH_DONE_MS = 400;
  let refreshVisualPhase = 'idle';
  let refreshTurnTimer = null;
  let refreshDoneTimer = null;
  let refreshLastSucceeded = true;
  let lastActionFeedback = '';
  let lastActionTone = 'idle';
  let lastActionFeedbackAction = null;
  let lastActionFeedbackSecondary = null;
  let lastRenderSig = '';
  let lastListSig = '';
  let lastActiveAccountId = null;
  let compactMode = false;
  let sidebarCollapsed = false;
  let mountedOk = false;
  let outsideClickHandler = null;
  let outsidePointerDownHandler = null;
  let outsidePointerUpHandler = null;
  let pointerDownInsidePopover = false;
  let suppressOutsideClickUntil = 0;
  let keydownHandler = null;
  let planMaterialChangeHandler = null;
  let visibilityChangeHandler = null;
  let pendingVisibilitySync = false;
  let pendingCompactSync = false;
  let lastFocusBeforeDispose = false;
  let pillReady = false;
  let activeHoverEl = null;

  function isDocHidden() {
    try {
      if (typeof document !== 'undefined' && (document.hidden === true || document.visibilityState === 'hidden')) {
        return true;
      }
      const winRef = (typeof document !== 'undefined' && document.defaultView)
        || (typeof window !== 'undefined' ? window : null);
      if (winRef && (Number(winRef.screenX) <= -30000 || Number(winRef.screenY) <= -30000)) {
        return true;
      }
    } catch { }
    return false;
  }

  function setAttrIfChanged(el, name, val) {
    if (!el || typeof el.setAttribute !== 'function') return false;
    const next = String(val);
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return false;
    el.setAttribute(name, next);
    return true;
  }

  function removeAttrIfPresent(el, name) {
    if (!el || typeof el.removeAttribute !== 'function') return false;
    if (typeof el.hasAttribute === 'function' && !el.hasAttribute(name)) return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === null) return false;
    el.removeAttribute(name);
    return true;
  }

  function setTextIfChanged(el, val) {
    if (!el) return false;
    const next = String(val ?? '');
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function setTitleIfChanged(el, val) {
    if (!el) return false;
    const next = String(val ?? '');
    if (el.title === next) return false;
    el.title = next;
    return true;
  }

  function setStyleIfChanged(el, prop, val) {
    if (!el || !el.style) return false;
    const next = String(val ?? '');
    if (el.style[prop] === next) return false;
    el.style[prop] = next;
    return true;
  }

  function isMountAnchorHealthy() {
    return Boolean(
      mountedOk
      && hostEl
      && hostEl.isConnected
      && origSettingsBtn
      && origSettingsBtn.isConnected
      && hostEl.parentElement === origSettingsBtn.parentElement
      && hostEl.nextElementSibling === origSettingsBtn
      && origSettingsBtn.hidden === true
    );
  }

  let __agActiveAvatarHatSeq = 0;
  function buildActiveAvatarHatSvgHtml(prefix) {
    __agActiveAvatarHatSeq += 1;
    const uid = `${prefix || 'avh'}-${__agActiveAvatarHatSeq}`;
    return `<svg class="ag-active-avatar-hat-svg" viewBox="-26 -26 52 52" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
      + `<defs>`
      + `<linearGradient id="${uid}-r" x1="-2" y1="-24" x2="21" y2="0" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FF5464"/><stop offset="48%" stop-color="#E52234"/><stop offset="100%" stop-color="#B91C1C"/>`
      + `</linearGradient>`
      + `<linearGradient id="${uid}-b" x1="-4" y1="-20" x2="18" y2="-6" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="68%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#E2E8F0"/>`
      + `</linearGradient>`
      + `<radialGradient id="${uid}-p" cx="36%" cy="34%" r="68%">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="65%" stop-color="#F1F5F9"/><stop offset="100%" stop-color="#CBD5E1"/>`
      + `</radialGradient>`
      + `</defs>`
      + `<path class="sa-xmas-hat-body" d="M -3.14 -17.83 C 0.5 -24.6, 11.4 -26.2, 18.2 -20.8 C 22.8 -17.1, 23.4 -9.2, 21.85 -1.15 L 19.55 -1.45 C 19.85 -4.4, 18.6 -6.4, 16.54 -7.36 A 18.1 18.1 0 0 0 -3.14 -17.83 Z" fill="url(#${uid}-r)" stroke="#991B1B" stroke-width="0.38" stroke-linejoin="round"/>`
      + `<path d="M 1.2 -21.4 C 6.8 -24.0, 13.4 -22.9, 17.2 -18.8" stroke="rgba(255,255,255,0.36)" stroke-width="1.15" stroke-linecap="round"/>`
      + `<path d="M 14.8 -13.6 C 18.0 -11.4, 19.8 -8.2, 20.2 -4.5" stroke="rgba(127,29,29,0.34)" stroke-width="0.9" stroke-linecap="round"/>`
      + `<path class="sa-xmas-hat-brim" d="M -4.48 -19.39 A 19.9 19.9 0 0 1 18.58 -7.13 A 1.85 1.85 0 0 1 15.12 -5.81 A 16.2 16.2 0 0 0 -3.64 -15.79 A 1.85 1.85 0 0 1 -4.48 -19.39 Z" fill="url(#${uid}-b)" stroke="rgba(148,163,184,0.44)" stroke-width="0.45" stroke-linejoin="round"/>`
      + `<circle class="sa-xmas-hat-pom" cx="20.85" cy="-0.45" r="2.45" fill="url(#${uid}-p)" stroke="rgba(148,163,184,0.48)" stroke-width="0.45"/>`
      + `</svg>`;
  }
  function syncActiveAvatarHatNode(doc, ringEl, shouldWear, prefix) {
    if (!ringEl || !doc || typeof doc.createElement !== 'function') return null;
    let hatEl = ringEl.querySelector ? ringEl.querySelector('[data-ag-active-avatar-hat="true"]') : null;
    if (!shouldWear) {
      if (hatEl) hatEl.hidden = true;
      return null;
    }
    if (!hatEl) {
      hatEl = doc.createElement('span');
      hatEl.className = 'ag-active-avatar-hat sa-xmas-hat';
      hatEl.setAttribute('data-ag-active-avatar-hat', 'true');
      hatEl.setAttribute('aria-hidden', 'true');
      hatEl.innerHTML = buildActiveAvatarHatSvgHtml(prefix);
      ringEl.appendChild(hatEl);
    }
    hatEl.hidden = false;
    return hatEl;
  }

  function isValidAvatarSrc(url) {
    if (typeof url !== 'string') return false;
    const s = url.trim();
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(s) || /^https?:\/\//i.test(s);
  }

  function formatAccountEmailForDisplay(acc, hideEmail) {
    if (!acc) return '';
    if (hideEmail === true) return acc.maskedEmail || acc.email || '';
    return acc.email || acc.maskedEmail || '';
  }

  const AVATAR_GRADIENTS = [
    'linear-gradient(135deg, #2563eb, #1d4ed8)',
    'linear-gradient(135deg, #059669, #047857)',
    'linear-gradient(135deg, #d97706, #b45309)',
    'linear-gradient(135deg, #0284c7, #0369a1)',
    'linear-gradient(135deg, #db2777, #9d174d)',
    'linear-gradient(135deg, #0891b2, #0e7490)'
  ];

  function hashColorIdx(seed) {
    const str = String(seed || 'a');
    let h = 0;
    for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return Math.abs(h) % AVATAR_GRADIENTS.length;
  }

  function extractInitial(name, email) {
    const src = String(name || email || '?').trim();
    if (!src) return '?';
    const ch = src[0];
    return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch;
  }

  function prefersReducedMotion() {
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      }
    } catch { }
    return false;
  }

  function readDocLiteModeFlag() {
    try {
      const doc = hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc) return null;
      const rootVal = typeof doc.documentElement?.getAttribute === 'function'
        ? doc.documentElement.getAttribute(LITE_MODE_ATTR)
        : null;
      const bodyVal = typeof doc.body?.getAttribute === 'function'
        ? doc.body.getAttribute(LITE_MODE_ATTR)
        : null;
      if (rootVal === 'true' || bodyVal === 'true') return true;
      if (rootVal === 'false' || bodyVal === 'false') return false;
    } catch { }
    return null;
  }

  function extractLiteModeEventFlag(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const detail = ev.detail;
    if (typeof detail === 'boolean') return detail;
    if (detail && typeof detail === 'object') {
      const keys = ['enabled', 'active', 'liteMode', 'lite', 'litePerformanceMode'];
      for (let i = 0; i < keys.length; i += 1) {
        if (typeof detail[keys[i]] === 'boolean') return detail[keys[i]];
      }
    }
    return null;
  }

  function isLiteModeActive() {
    const domFlag = readDocLiteModeFlag();
    if (domFlag !== null) return domFlag;
    return liteModeEventState === true;
  }

  function shouldSkipMotion() {
    return prefersReducedMotion() || isLiteModeActive();
  }

  function resolvePlanMaterialPrefs(st) {
    const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    const raw = st?.planUiPrefs
      || st?.planStatus?.planUiPrefs
      || (typeof redesign?.getLatestPlanUiPrefs === 'function' ? redesign.getLatestPlanUiPrefs() : null)
      || {};
    if (typeof redesign?.normalizePlanUiPrefs === 'function') {
      return redesign.normalizePlanUiPrefs(raw);
    }
    const plat = ['warm18k', 'pt950', 'champagnePt'].includes(raw.platinumPreset) ? raw.platinumPreset : 'warm18k';
    const gold = ['rose', 'champagne', 'neon'].includes(raw.goldPreset) ? raw.goldPreset : 'rose';
    return { platinumPreset: plat, goldPreset: gold };
  }

  function normalizePlanBadge(acc, quotaView = null, planStatus = null) {
    const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    const core = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
    if (redesign && typeof redesign.resolveAccountVisualTierMeta === 'function') {
      const meta = redesign.resolveAccountVisualTierMeta(acc, planStatus, core);
      if (meta && !meta.unknown && meta.badgeLabel) {
        return {
          text: meta.badgeLabel,
          fullText: meta.fullLabel || meta.badgeLabel,
          isUltra: meta.visualTier === 'ultra5' || meta.visualTier === 'ultra20',
          unknown: false,
          visualTier: meta.visualTier,
          specKey: meta.specKey,
          isPaid: Boolean(meta.isPaid),
          meta
        };
      }
    }

    const code = String(acc?.tierCode || quotaView?.planTierKey || '').trim().toUpperCase();
    const mult = saFiniteNumOrNull(acc?.multiplier ?? acc?.planMultiplier ?? planStatus?.multiplier);
    const raw = String(
      acc?.planLabel
      || acc?.tierName
      || acc?.tierId
      || (typeof acc?.userTier === 'string' ? acc.userTier : acc?.userTier?.name || acc?.userTier?.id || '')
      || quotaView?.planTierName
      || ''
    ).trim();
    const low = raw.toLowerCase();
    if (code === 'PAYG' || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits/.test(low)) {
      return { text: 'PAYG', fullText: 'Workspace Pay-As-You-Go', isUltra: false, unknown: false, visualTier: 'pro', specKey: 'payg', isPaid: true };
    }
    if (code === 'TEAM_PREMIUM' || /team[\s_-]*premium|teams_tier_premium/.test(low)) {
      return { text: '5x TEAM', fullText: 'Team Premium', isUltra: true, unknown: false, visualTier: 'ultra5', specKey: 'team_premium', isPaid: true };
    }
    if (code === 'TEAM_STANDARD' || /team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|code[\s_-]*assist[\s_-]*standard|^(?:g1[\s_-]*)?standard[\s_-]*tier$/.test(low)) {
      return { text: 'TEAM', fullText: 'Team Standard', isUltra: false, unknown: false, visualTier: 'pro', specKey: 'team_standard', isPaid: true };
    }
    if (code === 'ENTERPRISE' || /\benterprise\b|teams_tier_enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(low)) {
      return { text: 'ENTERPRISE', fullText: 'Gemini Enterprise', isUltra: true, unknown: false, visualTier: 'ultra5', specKey: 'enterprise', isPaid: true };
    }
    if (code === 'ULTRA' || low.includes('ultra')) {
      if (/\b20x\b|20\s*倍/.test(low) || mult === 20) {
        return { text: '20x ULTRA', fullText: 'Google AI Ultra 20x', isUltra: true, unknown: false, visualTier: 'ultra20', specKey: 'ultra_20x', isPaid: true };
      }
      if (/\b5x\b|5\s*倍/.test(low) || mult === 5) {
        return { text: '5x ULTRA', fullText: 'Google AI Ultra 5x', isUltra: true, unknown: false, visualTier: 'ultra5', specKey: 'ultra_5x', isPaid: true };
      }
      return { text: 'ULTRA', fullText: 'Google AI Ultra', isUltra: true, unknown: false, visualTier: 'ultra5', specKey: 'ultra', isPaid: true };
    }
    if (code === 'PLUS' || /\bplus\b/.test(low)) {
      return { text: 'PLUS', fullText: 'Google AI Plus', isUltra: false, unknown: false, visualTier: 'pro', specKey: 'plus', isPaid: true };
    }
    if (code === 'PRO' || /\bpro\b/.test(low)) {
      return { text: 'PRO', fullText: 'Google AI Pro', isUltra: false, unknown: false, visualTier: 'pro', specKey: 'pro', isPaid: true };
    }
    if (code === 'FREE' || low.includes('free') || /\bstarter[\s_-]*quota\b/.test(low)) {
      return { text: 'FREE', fullText: 'Free', isUltra: false, unknown: false, visualTier: 'free', specKey: 'free', isPaid: false };
    }
    if (!raw || raw === '未知' || /^unknown$/i.test(raw)) {
      const unk = t('sidebarAccount.planUnknown');
      return { text: unk, fullText: unk, isUltra: false, unknown: true, visualTier: 'unknown', specKey: 'unknown', isPaid: false };
    }
    return { text: raw, fullText: raw, isUltra: false, unknown: false, visualTier: 'unknown', specKey: 'unknown', isPaid: false };
  }

  function applySidebarPlanBadge(node, planInfo, matPrefs) {
    if (!node) return;
    setTextIfChanged(node, planInfo.text || '');
    setTitleIfChanged(node, planInfo.fullText || planInfo.text || '');
    const hasTier = Boolean(planInfo && !planInfo.unknown && planInfo.visualTier && planInfo.visualTier !== 'unknown');
    if (hasTier) {
      const nextCls = `sa-plan ag-pt-tier-badge ag-plan-tier-badge${planInfo.isUltra ? ' is-ultra' : ''}`;
      if (node.className !== nextCls) node.className = nextCls;
      setAttrIfChanged(node, 'data-tier', planInfo.visualTier);
      setAttrIfChanged(node, 'data-tier-badge', planInfo.visualTier);
      setAttrIfChanged(node, 'data-plan-spec', planInfo.specKey || planInfo.visualTier);
      setAttrIfChanged(node, 'data-platinum-preset', matPrefs.platinumPreset || 'warm18k');
      setAttrIfChanged(node, 'data-gold-preset', matPrefs.goldPreset || 'rose');
    } else {
      const nextCls = `sa-plan${planInfo.isUltra ? ' is-ultra' : ''}`;
      if (node.className !== nextCls) node.className = nextCls;
      removeAttrIfPresent(node, 'data-tier');
      removeAttrIfPresent(node, 'data-tier-badge');
      removeAttrIfPresent(node, 'data-plan-spec');
      removeAttrIfPresent(node, 'data-platinum-preset');
      removeAttrIfPresent(node, 'data-gold-preset');
    }
  }

  function normalizeQuotaIdentity(val) {
    return typeof val === 'string' ? val.trim().toLowerCase() : '';
  }

  function saFiniteNumOrNull(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val !== 'number' && typeof val !== 'string') return null;
    if (typeof val === 'string' && !val.trim()) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function saParseBucketRemainingPct(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    const frac = saFiniteNumOrNull(bucket.remainingFraction);
    if (frac !== null) {
      return Math.max(0, Math.min(100, Math.round(Math.max(0, Math.min(1, frac)) * 1000) / 10));
    }
    const remPct = saFiniteNumOrNull(bucket.remainingPct);
    if (remPct !== null) {
      return Math.max(0, Math.min(100, Math.round(Math.max(0, Math.min(100, remPct)) * 10) / 10));
    }
    const usedPct = saFiniteNumOrNull(bucket.usedPct);
    if (usedPct !== null) {
      return Math.max(0, Math.min(100, Math.round(Math.max(0, Math.min(100, 100 - usedPct)) * 10) / 10));
    }
    return null;
  }

  function saResolveAccountCacheKey(acc) {
    if (!acc || typeof acc !== 'object') return '';
    return normalizeQuotaIdentity(acc.accountScopeKey)
      || normalizeQuotaIdentity(acc.email)
      || normalizeQuotaIdentity(acc.accountId);
  }

  function saSetBoundedCacheEntry(map, key, value) {
    if (!map || !key) return;
    if (map.has(key)) map.delete(key);
    else if (map.size >= SA_MAX_ACCOUNT_CACHE) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
    map.set(key, value);
  }

  function resolveDualWindowQuota(acc, quotaView) {
    const hasQuotaView = Boolean(quotaView && typeof quotaView === 'object');
    const flaggedMismatch = Boolean(hasQuotaView && quotaView.accountIdentityMismatch === true);
    const flaggedStaleDiscarded = Boolean(hasQuotaView && quotaView.staleDiscarded === true);
    const flaggedUnverified = Boolean(hasQuotaView && quotaView.identityVerified === false);
    const liveSyncState = hasQuotaView ? String(quotaView.syncState || '').trim().toLowerCase() : '';
    const liveIsTransientFailure = Boolean(
      hasQuotaView
      && (SA_TRANSIENT_SYNC_STATES.has(liveSyncState) || quotaView.ok === false || Boolean(quotaView.error))
    );

    const accScope = normalizeQuotaIdentity(acc?.accountScopeKey);
    const accEmail = normalizeQuotaIdentity(acc?.email);
    const qvScope = normalizeQuotaIdentity(quotaView?.accountScopeKey);
    const qvEmail = normalizeQuotaIdentity(quotaView?.email);

    const scopeMismatch = Boolean(qvScope && accScope && qvScope !== accScope);
    const emailMismatch = Boolean(qvEmail && accEmail && qvEmail !== accEmail);
    const scopeMatch = Boolean(qvScope && accScope && qvScope === accScope);
    const emailMatch = Boolean(qvEmail && accEmail && qvEmail === accEmail);
    const hasQvIdentity = Boolean(qvScope || qvEmail);

    const isMismatch = Boolean(flaggedMismatch || scopeMismatch || emailMismatch);
    const identityMatched = Boolean(!isMismatch && (scopeMatch || emailMatch));
    const rejectedLive = Boolean(!hasQuotaView || isMismatch || flaggedStaleDiscarded || flaggedUnverified);

    const livePools = Array.isArray(quotaView?.pools) ? quotaView.pools.filter(Boolean) : [];
    const accPools = Array.isArray(acc?.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];

    const isPermittedPool = (p) => Boolean(p && !p.noPermission && p.status !== 'no_permission');
    const match5h = (b) => {
      const wk = String(b?.windowKey || '').toLowerCase();
      const ws = String(b?.windowShort || '').toLowerCase();
      const bid = String(b?.bucketId || '').toLowerCase();
      return wk === '5h' || ws === '5h' || bid.includes('5h');
    };
    const matchWeekly = (b) => {
      const wk = String(b?.windowKey || '').toLowerCase();
      const ws = String(b?.windowShort || '').toLowerCase();
      const bid = String(b?.bucketId || '').toLowerCase();
      return wk === 'weekly' || ws === '7d' || bid.includes('weekly') || bid.includes('7d');
    };
    const parsePct = (bucket) => saParseBucketRemainingPct(bucket);
    const inspectPoolBuckets = (targetPool) => {
      if (!targetPool) {
        return { permitted: false, b5h: null, bWeekly: null, pct5h: null, pctWeekly: null, hasAny: false };
      }
      const permitted = isPermittedPool(targetPool);
      const buckets = Array.isArray(targetPool.buckets) ? targetPool.buckets.filter(Boolean) : [];
      const b5h = buckets.find(match5h) || null;
      const bWeekly = buckets.find(matchWeekly) || null;
      const pct5h = permitted ? parsePct(b5h) : null;
      const pctWeekly = permitted ? parsePct(bWeekly) : null;
      return {
        permitted,
        b5h,
        bWeekly,
        pct5h,
        pctWeekly,
        hasAny: pct5h !== null || pctWeekly !== null
      };
    };
    const poolsHaveAnyValidQuota = (poolList) => poolList.some((p) => {
      const info = inspectPoolBuckets(p);
      return info.permitted && info.hasAny;
    });

    const liveHasValid = poolsHaveAnyValidQuota(livePools);
    const accHasValid = poolsHaveAnyValidQuota(accPools);

    let quotaSource = 'none';
    let pools = [];
    let isStale = false;
    let canUseLiveView = false;

    if (acc) {
      if (!rejectedLive && identityMatched && livePools.length > 0) {
        if (!liveHasValid && accHasValid) {
          quotaSource = 'snapshot';
          pools = accPools;
          canUseLiveView = false;
          isStale = true;
        } else {
          quotaSource = 'live';
          pools = livePools;
          canUseLiveView = true;
          isStale = Boolean(liveIsTransientFailure || liveSyncState === 'stale' || quotaView.isStale === true);
        }
      } else if (accPools.length > 0) {
        quotaSource = 'snapshot';
        pools = accPools;
        isStale = true;
      } else if (!rejectedLive && !hasQvIdentity && livePools.length > 0) {
        quotaSource = 'unverified';
        pools = livePools;
        canUseLiveView = true;
        isStale = true;
      } else {
        quotaSource = 'none';
        pools = [];
        isStale = Boolean(isMismatch || flaggedStaleDiscarded || flaggedUnverified || liveIsTransientFailure);
      }
    }

    const resolveValidEpoch = (v) => {
      const n = saFiniteNumOrNull(v);
      return (n !== null && n > 0) ? n : null;
    };
    const resolvedFetchedAtMs = (canUseLiveView ? resolveValidEpoch(quotaView?.fetchedAtMs) : null)
      ?? resolveValidEpoch(acc?.quotaSnapshot?.fetchedAtMs)
      ?? resolveValidEpoch(acc?.lastQuotaUpdatedAtMs)
      ?? null;

    const empty = {
      hasAny: false,
      pct5h: null,
      pctWeekly: null,
      poolKey: '',
      poolTitle: '',
      currentModelLabel: canUseLiveView ? String(quotaView?.currentModel?.productLabel || '') : '',
      currentModelPoolKey: canUseLiveView ? String(quotaView?.currentModel?.poolKey || '') : '',
      isFallbackPool: false,
      reset5h: '',
      resetWeekly: '',
      reset5hTime: '',
      resetWeeklyTime: '',
      fetchedAtMs: resolvedFetchedAtMs,
      credits: null,
      quotaSource,
      isStale,
      isMismatch: Boolean(acc && isMismatch),
      noPermissionOnly: false
    };
    if (!acc || pools.length === 0) return empty;

    const curPoolKey = canUseLiveView ? String(quotaView?.currentModel?.poolKey || '').trim() : '';
    const matchedCurPool = curPoolKey
      ? (pools.find((p) => String(p?.poolKey || '').trim() === curPoolKey) || null)
      : null;
    const matchedCurInfo = inspectPoolBuckets(matchedCurPool);

    const usableMainPool = pools.find((p) => {
      if (String(p?.poolKey || '').trim() !== 'shared_gemini_main') return false;
      const info = inspectPoolBuckets(p);
      return info.permitted && info.hasAny;
    }) || null;
    const usableAnyPool = usableMainPool || pools.find((p) => {
      const info = inspectPoolBuckets(p);
      return info.permitted && info.hasAny;
    }) || null;
    const permittedFallbackPool = pools.find((p) => String(p?.poolKey || '').trim() === 'shared_gemini_main' && isPermittedPool(p))
      || pools.find(isPermittedPool)
      || null;

    let pool = null;
    if (matchedCurPool && matchedCurInfo.permitted && matchedCurInfo.hasAny) {
      pool = matchedCurPool;
    } else if (usableAnyPool) {
      pool = usableAnyPool;
    } else if (matchedCurPool && matchedCurInfo.permitted) {
      pool = matchedCurPool;
    } else {
      pool = permittedFallbackPool || matchedCurPool || pools[0] || null;
    }

    const resolvedPoolKey = String(pool?.poolKey || '').trim();
    const isFallbackPool = Boolean(curPoolKey && resolvedPoolKey && resolvedPoolKey !== curPoolKey);
    const resolvedInfo = inspectPoolBuckets(pool);
    if (!pool || !resolvedInfo.permitted) {
      return {
        ...empty,
        poolKey: resolvedPoolKey,
        poolTitle: String(pool?.title || pool?.poolName || ''),
        isFallbackPool,
        noPermissionOnly: Boolean(pool && !resolvedInfo.permitted)
      };
    }

    let { b5h, bWeekly, pct5h, pctWeekly, hasAny } = resolvedInfo;
    if (canUseLiveView && liveIsTransientFailure && accHasValid && (pct5h === null || pctWeekly === null)) {
      const snapPool = accPools.find((p) => String(p?.poolKey || '').trim() === resolvedPoolKey && isPermittedPool(p))
        || accPools.find((p) => isPermittedPool(p) && inspectPoolBuckets(p).hasAny)
        || null;
      const snapInfo = inspectPoolBuckets(snapPool);
      if (snapInfo.permitted) {
        if (pct5h === null && snapInfo.pct5h !== null) {
          pct5h = snapInfo.pct5h;
          b5h = b5h || snapInfo.b5h;
          isStale = true;
        }
        if (pctWeekly === null && snapInfo.pctWeekly !== null) {
          pctWeekly = snapInfo.pctWeekly;
          bWeekly = bWeekly || snapInfo.bWeekly;
          isStale = true;
        }
        hasAny = pct5h !== null || pctWeekly !== null;
      }
    }

    let credits = null;
    const rawCredits = canUseLiveView
      ? (quotaView?.credits || acc?.quotaSnapshot?.credits || null)
      : (acc?.quotaSnapshot?.credits || null);
    if (rawCredits && typeof rawCredits === 'object' && rawCredits.isEstimate !== true) {
      const avail = saFiniteNumOrNull(rawCredits.remaining ?? rawCredits.available);
      if (avail !== null && avail >= 0) {
        credits = {
          remaining: avail,
          unit: String(rawCredits.unit || 'credits')
        };
      }
    }

    return {
      hasAny,
      pct5h,
      pctWeekly,
      poolKey: resolvedPoolKey,
      poolTitle: String(pool.title || pool.poolName || ''),
      currentModelLabel: canUseLiveView ? String(quotaView?.currentModel?.productLabel || '') : '',
      currentModelPoolKey: String(curPoolKey || ''),
      isFallbackPool,
      reset5h: String(b5h?.countdownText || b5h?.resetTimeText || ''),
      resetWeekly: String(bWeekly?.countdownText || bWeekly?.resetTimeText || ''),
      reset5hTime: String(b5h?.resetTimeText || ''),
      resetWeeklyTime: String(bWeekly?.resetTimeText || ''),
      fetchedAtMs: resolvedFetchedAtMs,
      credits,
      quotaSource,
      isStale,
      isMismatch,
      noPermissionOnly: false
    };
  }

  const SIDEBAR_QUOTA_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      ringAria: '模型额度',
      arc5hLabel: '5 小时',
      arcWeeklyLabel: '每周',
      row5hTitle: '5 小时额度',
      rowWeeklyTitle: '每周额度',
      creditsTitle: '可用点数',
      manageUsage: '管理用量',
      unknown: '未知',
      sourcePrefix: '额度来源：',
      fallbackPoolPrefix: '当前显示额度池：',
      resetPrefix: '重置 ',
      leftTpl: '剩余 {n}%',
      mismatchBadge: '账号不匹配',
      cachedBadge: '缓存快照',
      staleBadge: '已过期'
    }),
    'zh-TW': Object.freeze({
      ringAria: '模型額度',
      arc5hLabel: '5 小時',
      arcWeeklyLabel: '每週',
      row5hTitle: '5 小時額度',
      rowWeeklyTitle: '每週額度',
      creditsTitle: '點數餘額',
      manageUsage: '管理用量',
      unknown: '未知',
      sourcePrefix: '額度來源：',
      fallbackPoolPrefix: '目前顯示額度池：',
      resetPrefix: '重置 ',
      leftTpl: '剩餘 {n}%',
      mismatchBadge: '帳號不符',
      cachedBadge: '快取快照',
      staleBadge: '已過期'
    }),
    en: Object.freeze({
      ringAria: 'Model quota',
      arc5hLabel: '5-hour',
      arcWeeklyLabel: 'Weekly',
      row5hTitle: '5-hour limit',
      rowWeeklyTitle: 'Weekly limit',
      creditsTitle: 'Credits',
      manageUsage: 'Manage usage',
      unknown: 'Unknown',
      sourcePrefix: 'Usage source: ',
      fallbackPoolPrefix: 'Showing pool: ',
      resetPrefix: 'Resets ',
      leftTpl: '{n}% left',
      mismatchBadge: 'Account mismatch',
      cachedBadge: 'Cached',
      staleBadge: 'Stale'
    })
  });

  function getQuotaUiStrings(lang) {
    const l = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || lastLang || 'zh-CN')
      : String(lang || lastLang || 'zh-CN');
    const base = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function')
      ? globalThis.__AG_LOCALIZE_DICT__(l, SIDEBAR_QUOTA_I18N, 'sidebarQuota')
      : (SIDEBAR_QUOTA_I18N[l] || SIDEBAR_QUOTA_I18N['zh-CN']);
    return {
      ...base,
      leftFmt: (n) => String(base.leftTpl || '{n}% left').replace('{n}', String(n)),
      tipFmt: (label, pct) => {
        const safePct = saFiniteNumOrNull(pct);
        return safePct === null
          ? `${label} · ${SA_NEUTRAL_PLACEHOLDER}`
          : `${label} · ${String(base.leftTpl || '{n}% left').replace('{n}', String(Math.round(safePct)))}`;
      }
    };
  }

  function resolveCompactQuotaHint(acc) {
    if (!acc) return { text: '', pct: null, tone: 'muted' };
    if (acc.suspended) return { text: t('accountsPage.statusSuspended'), pct: null, tone: 'danger' };
    if (acc.authInvalid) return { text: t('accounts.reauthRequired'), pct: null, tone: 'warn' };
    const pools = Array.isArray(acc.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    const isPermitted = (p) => Boolean(p && !p.noPermission && p.status !== 'no_permission');
    if (pools.length > 0 && !pools.some(isPermitted)) {
      return { text: t('quota.short.no_permission'), pct: null, tone: 'muted', isNoPermission: true };
    }
    const main = pools.find((p) => p.poolKey === 'shared_gemini_main' && isPermitted(p))
      || pools.find(isPermitted)
      || null;
    if (!main) return { text: SA_NEUTRAL_PLACEHOLDER, pct: null, tone: 'muted' };
    const buckets = Array.isArray(main.buckets) ? main.buckets.filter(Boolean) : [];
    const isCompleteBucket = (b) => {
      const wk = String(b.windowKey || '').trim().toLowerCase();
      const src = String(b.fractionSource || '').trim().toLowerCase();
      return wk !== 'quota' && src !== 'client_config' && !b.isIncompleteSource;
    };
    const is5hBucket = (b) => {
      const wk = String(b?.windowKey || '').toLowerCase();
      const ws = String(b?.windowShort || '').toLowerCase();
      const bid = String(b?.bucketId || '').toLowerCase();
      return wk === '5h' || ws === '5h' || bid.includes('5h');
    };
    const is7dBucket = (b) => {
      const wk = String(b?.windowKey || '').toLowerCase();
      const ws = String(b?.windowShort || '').toLowerCase();
      const bid = String(b?.bucketId || '').toLowerCase();
      return wk === 'weekly' || ws === '7d' || bid.includes('weekly') || bid.includes('7d');
    };
    const completeBuckets = buckets.filter(isCompleteBucket);
    const b5h = completeBuckets.find(is5hBucket) || null;
    const b7d = completeBuckets.find(is7dBucket) || null;
    const pct5h = saParseBucketRemainingPct(b5h);
    const pct7d = saParseBucketRemainingPct(b7d);
    let picked = null;
    let rawPct = null;
    if (pct5h !== null) {
      picked = b5h;
      rawPct = pct5h;
    } else if (pct7d !== null) {
      picked = b7d;
      rawPct = pct7d;
    } else {
      for (const b of completeBuckets) {
        const bp = saParseBucketRemainingPct(b);
        if (bp !== null) {
          picked = b;
          rawPct = bp;
          break;
        }
      }
    }
    if (!picked) {
      picked = b5h || b7d || completeBuckets[0] || buckets[0] || null;
      if (picked && isCompleteBucket(picked)) {
        rawPct = saParseBucketRemainingPct(picked);
      }
      if (rawPct === null && buckets.length === 0) {
        rawPct = saParseBucketRemainingPct(main);
      }
    }
    if (rawPct === null) {
      if (picked?.isEnterpriseShared || main.isEnterpriseShared) {
        const isPaygMode = (picked?.quotaModel || main.quotaModel) === 'payg_usage';
        return { text: isPaygMode ? 'PAYG' : t('quota.short.shared_pool'), pct: null, tone: 'ok', isEnterpriseShared: true };
      }
      return { text: SA_NEUTRAL_PLACEHOLDER, pct: null, tone: 'muted' };
    }
    const winTag = is7dBucket(picked) ? '7D' : '5H';
    const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
    const tone = pct <= 15 ? 'danger' : (pct <= 40 ? 'warn' : 'ok');
    return { text: `${winTag} ${pct}%`, pct, tone };
  }

  function resolveCompactQuotaHintWithCache(acc) {
    const hint = resolveCompactQuotaHint(acc);
    const accKey = saResolveAccountCacheKey(acc);
    if (!accKey) return hint;
    if (saFiniteNumOrNull(hint.pct) !== null) {
      saSetBoundedCacheEntry(lastValidCompactHintByAccount, accKey, {
        text: hint.text,
        pct: hint.pct,
        tone: hint.tone
      });
      return hint;
    }
    if (!acc?.suspended && !acc?.authInvalid && !hint.isNoPermission && !hint.isEnterpriseShared) {
      const cached = lastValidCompactHintByAccount.get(accKey);
      if (cached && saFiniteNumOrNull(cached.pct) !== null) {
        return { ...cached, isStale: true };
      }
    }
    return hint;
  }

  function createTickSVG(doc, animate) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (animate) svg.setAttribute('class', 'sa-anim-check-glow');
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 14.5C5 14.5 6.5 14.5 8.5 18C8.5 18 14.0588 8.83333 19 7');
    path.setAttribute('pathLength', '1');
    if (animate) path.setAttribute('class', 'sa-anim-check-draw');
    svg.appendChild(path);
    return svg;
  }

  const SA_LANG_FLAG_MAP = Object.freeze({
    'zh-CN': 'CN',
    'zh-TW': 'HK',
    en: 'US',
    ja: 'JP',
    ko: 'KR',
    es: 'ES',
    fr: 'FR',
    de: 'DE',
    'pt-BR': 'BR',
    it: 'IT',
    ru: 'RU',
    uk: 'UA',
    ar: 'SA',
    hi: 'IN',
    id: 'ID',
    vi: 'VN',
    th: 'TH',
    tr: 'TR',
    nl: 'NL',
    pl: 'PL',
    'nb-NO': 'NO',
    'es-419': 'MX',
    bn: 'BD',
    cs: 'CZ',
    fi: 'FI',
    fil: 'PH',
    kk: 'KZ',
    ms: 'MY',
    ro: 'RO',
    si: 'LK',
    sv: 'SE',
    uz: 'UZ'
  });

  const SA_LANG_WHEEL_META = Object.freeze([
    { code: 'zh-CN', flag: 'CN', nativeLabel: '\u7b80\u4f53\u4e2d\u6587', enLabel: 'Chinese (Simplified)', group: 'asia', hot: true },
    { code: 'zh-TW', flag: 'HK', nativeLabel: '\u7e41\u9ad4\u4e2d\u6587', enLabel: 'Chinese (Traditional)', group: 'asia', hot: true },
    { code: 'en', flag: 'US', nativeLabel: 'English', enLabel: 'United States · en-US', group: 'americas_mea', hot: true },
    { code: 'ja', flag: 'JP', nativeLabel: '\u65e5\u672c\u8a9e', enLabel: 'Japanese', group: 'asia', hot: true },
    { code: 'ko', flag: 'KR', nativeLabel: '\ud55c\uad6d\uc5b4', enLabel: 'Korean', group: 'asia', hot: true },
    { code: 'es', flag: 'ES', nativeLabel: 'Espa\u00f1ol', enLabel: 'Spanish', group: 'europe', hot: true },
    { code: 'fr', flag: 'FR', nativeLabel: 'Fran\u00e7ais', enLabel: 'French', group: 'europe', hot: true },
    { code: 'de', flag: 'DE', nativeLabel: 'Deutsch', enLabel: 'German', group: 'europe', hot: true },
    { code: 'pt-BR', flag: 'BR', nativeLabel: 'Portugu\u00eas (Brasil)', enLabel: 'Portuguese (Brazil)', group: 'americas_mea', hot: true },
    { code: 'it', flag: 'IT', nativeLabel: 'Italiano', enLabel: 'Italian', group: 'europe', hot: false },
    { code: 'ru', flag: 'RU', nativeLabel: '\u0420\u0443\u0441\u0441\u043a\u0438\u0439', enLabel: 'Russian', group: 'europe', hot: true },
    { code: 'uk', flag: 'UA', nativeLabel: '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430', enLabel: 'Ukrainian', group: 'europe', hot: false },
    { code: 'ar', flag: 'SA', nativeLabel: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', enLabel: 'Arabic', group: 'americas_mea', hot: true },
    { code: 'hi', flag: 'IN', nativeLabel: '\u0939\u093f\u0928\u094d\u0926\u0940', enLabel: 'Hindi', group: 'asia', hot: false },
    { code: 'id', flag: 'ID', nativeLabel: 'Bahasa Indonesia', enLabel: 'Indonesian', group: 'asia', hot: false },
    { code: 'vi', flag: 'VN', nativeLabel: 'Ti\u1ebfng Vi\u1ec7t', enLabel: 'Vietnamese', group: 'asia', hot: false },
    { code: 'th', flag: 'TH', nativeLabel: '\u0e44\u0e17\u0e22', enLabel: 'Thai', group: 'asia', hot: false },
    { code: 'tr', flag: 'TR', nativeLabel: 'T\u00fcrk\u00e7e', enLabel: 'Turkish', group: 'europe', hot: false },
    { code: 'nl', flag: 'NL', nativeLabel: 'Nederlands', enLabel: 'Dutch', group: 'europe', hot: false },
    { code: 'pl', flag: 'PL', nativeLabel: 'Polski', enLabel: 'Polish', group: 'europe', hot: false },
    { code: 'nb-NO', flag: 'NO', nativeLabel: 'Norsk bokm\u00e5l', enLabel: 'Norwegian Bokm\u00e5l', group: 'europe', hot: false },
    { code: 'es-419', flag: 'MX', nativeLabel: 'Espa\u00f1ol latinoamericano', enLabel: 'Spanish (Latin America)', group: 'americas_mea', hot: false },
    { code: 'bn', flag: 'BD', nativeLabel: '\u09ac\u09be\u0982\u09b2\u09be', enLabel: 'Bengali', group: 'asia', hot: false },
    { code: 'cs', flag: 'CZ', nativeLabel: '\u010ce\u0161tina', enLabel: 'Czech', group: 'europe', hot: false },
    { code: 'fi', flag: 'FI', nativeLabel: 'Suomi', enLabel: 'Finnish', group: 'europe', hot: false },
    { code: 'fil', flag: 'PH', nativeLabel: 'Filipino', enLabel: 'Filipino', group: 'asia', hot: false },
    { code: 'kk', flag: 'KZ', nativeLabel: '\u049a\u0430\u0437\u0430\u049b \u0442\u0456\u043b\u0456', enLabel: 'Kazakh', group: 'asia', hot: false },
    { code: 'ms', flag: 'MY', nativeLabel: 'Melayu', enLabel: 'Malay', group: 'asia', hot: false },
    { code: 'ro', flag: 'RO', nativeLabel: 'Rom\u00e2n\u0103', enLabel: 'Romanian', group: 'europe', hot: false },
    { code: 'si', flag: 'LK', nativeLabel: '\u0dc3\u0dd2\u0d82\u0dc4\u0dbd', enLabel: 'Sinhala', group: 'asia', hot: false },
    { code: 'sv', flag: 'SE', nativeLabel: 'Svenska', enLabel: 'Swedish', group: 'europe', hot: false },
    { code: 'uz', flag: 'UZ', nativeLabel: 'O\u2018zbek', enLabel: 'Uzbek', group: 'asia', hot: false }
  ]);
  const SA_FALLBACK_FLAG_CACHE = new Map();

  function saEscapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function saNormalizeLangCode(langCode) {
    const raw = String(langCode || '').trim();
    if (!raw) return 'zh-CN';
    if (Object.prototype.hasOwnProperty.call(SA_LANG_FLAG_MAP, raw)) return raw;
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG_EXACT__ === 'function') {
      const exact = globalThis.__AG_NORMALIZE_PANEL_LANG_EXACT__(raw);
      if (exact && Object.prototype.hasOwnProperty.call(SA_LANG_FLAG_MAP, exact)) return exact;
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      const n = globalThis.__AG_NORMALIZE_PANEL_LANG__(raw);
      if (n && Object.prototype.hasOwnProperty.call(SA_LANG_FLAG_MAP, n)) return n;
    }
    const low = raw.toLowerCase().replace(/_/g, '-');
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low.startsWith('zh-hant') || low === 'tw') return 'zh-TW';
    if (low === 'zh' || low.startsWith('zh-')) return 'zh-CN';
    if (low === 'en' || low.startsWith('en-')) return 'en';
    if (low === 'ja' || low.startsWith('ja-')) return 'ja';
    if (low === 'ko' || low.startsWith('ko-')) return 'ko';
    if (low === 'es-419' || /^es-(?:419|ar|bo|br|bz|cl|co|cr|cu|do|ec|gt|hn|jp|mx|ni|pa|pe|pr|py|sv|us|uy|ve)(?:-|$)/.test(low)) return 'es-419';
    if (low === 'es' || low.startsWith('es-')) return 'es';
    if (low === 'fr' || low.startsWith('fr-')) return 'fr';
    if (low === 'de' || low.startsWith('de-')) return 'de';
    if (low === 'pt' || low.startsWith('pt-')) return 'pt-BR';
    if (low === 'it' || low.startsWith('it-')) return 'it';
    if (low === 'ru' || low.startsWith('ru-')) return 'ru';
    if (low === 'uk' || low.startsWith('uk-')) return 'uk';
    if (low === 'ar' || low.startsWith('ar-')) return 'ar';
    if (low === 'hi' || low.startsWith('hi-')) return 'hi';
    if (low === 'id' || low === 'in' || low.startsWith('id-') || low.startsWith('in-')) return 'id';
    if (low === 'vi' || low.startsWith('vi-')) return 'vi';
    if (low === 'th' || low.startsWith('th-')) return 'th';
    if (low === 'tr' || low.startsWith('tr-')) return 'tr';
    if (low === 'nl' || low.startsWith('nl-')) return 'nl';
    if (low === 'pl' || low.startsWith('pl-')) return 'pl';
    if (low === 'nb' || low.startsWith('nb-') || low === 'no' || low.startsWith('no-')) return 'nb-NO';
    if (low === 'bn' || low.startsWith('bn-')) return 'bn';
    if (low === 'cs' || low.startsWith('cs-') || low === 'cz' || low.startsWith('cz-')) return 'cs';
    if (low === 'fi' || low.startsWith('fi-')) return 'fi';
    if (low === 'fil' || low.startsWith('fil-') || low === 'tl' || low.startsWith('tl-')) return 'fil';
    if (low === 'kk' || low.startsWith('kk-')) return 'kk';
    if (low === 'ms' || low.startsWith('ms-')) return 'ms';
    if (low === 'ro' || low.startsWith('ro-')) return 'ro';
    if (low === 'si' || low.startsWith('si-')) return 'si';
    if (low === 'sv' || low.startsWith('sv-')) return 'sv';
    if (low === 'uz' || low.startsWith('uz-')) return 'uz';
    return 'zh-CN';
  }

  function renderLanguageFlagSvgFallback(langCode, size) {
    const norm = saNormalizeLangCode(langCode);
    const fc = SA_LANG_FLAG_MAP[norm] || 'AUTO';
    const s = Number(size) || 20;
    const key = `${norm}_${fc}_${s}`;
    if (SA_FALLBACK_FLAG_CACHE.has(key)) return SA_FALLBACK_FLAG_CACHE.get(key);
    let body = '';
    if (fc === 'CN') body = '<rect width="24" height="24" fill="#de2910"/><polygon points="7,4.7 7.75,7 10.1,7 8.2,8.4 8.95,10.7 7,9.3 5.05,10.7 5.8,8.4 3.9,7 6.25,7" fill="#ffde00"/><circle cx="12.4" cy="5.2" r="0.95" fill="#ffde00"/><circle cx="14.1" cy="7.4" r="0.95" fill="#ffde00"/><circle cx="13.8" cy="10.2" r="0.95" fill="#ffde00"/><circle cx="11.9" cy="12.1" r="0.95" fill="#ffde00"/>';
    else if (fc === 'HK') {
      const hkPetal = '<path d="M0 -0.55 C-2.25 -1.95 -2.65 -5.35 0.45 -7.4 C2.3 -5.65 2.05 -2.35 0 -0.55 Z" fill="#ffffff"/>'
        + '<path d="M0 -1.35 Q-0.6 -3.15 -0.12 -4.5" fill="none" stroke="#de2910" stroke-width="0.46" stroke-linecap="round"/>'
        + '<circle cx="-0.06" cy="-4.95" r="0.55" fill="#de2910"/>';
      body = '<rect width="24" height="24" fill="#de2910"/>'
        + '<g transform="translate(12 12)">'
        + `<g>${hkPetal}</g>`
        + `<g transform="rotate(72)">${hkPetal}</g>`
        + `<g transform="rotate(144)">${hkPetal}</g>`
        + `<g transform="rotate(216)">${hkPetal}</g>`
        + `<g transform="rotate(288)">${hkPetal}</g>`
        + '</g>';
    }
    else if (fc === 'HKTWMO') body = '<path d="M12 12 L1.61 18 A12 12 0 0 1 12 0 Z" fill="#de2910"/>'
      + '<g transform="translate(6.7 8.6)" fill="#ffffff">'
      + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z"/>'
      + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(72)"/>'
      + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(144)"/>'
      + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(216)"/>'
      + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(288)"/>'
      + '</g>'
      + '<path d="M12 12 L12 0 A12 12 0 0 1 22.39 18 Z" fill="#fe0000"/>'
      + '<path d="M12 12 L12 0 A12 12 0 0 1 23.97 11.2 L12 11.2 Z" fill="#000095"/>'
      + '<polygon points="16.2,3.5 16.73,4.82 17.85,3.94 17.65,5.35 19.06,5.15 18.18,6.27 19.5,6.8 18.18,7.33 19.06,8.45 17.65,8.25 17.85,9.66 16.73,8.78 16.2,10.1 15.67,8.78 14.55,9.66 14.75,8.25 13.34,8.45 14.22,7.33 12.9,6.8 14.22,6.27 13.34,5.15 14.75,5.35 14.55,3.94 15.67,4.82" fill="#ffffff"/>'
      + '<circle cx="16.2" cy="6.8" r="2.08" fill="#000095"/>'
      + '<circle cx="16.2" cy="6.8" r="1.75" fill="#ffffff"/>'
      + '<path d="M12 12 L22.39 18 A12 12 0 0 1 1.61 18 Z" fill="#00785e"/>'
      + '<polygon points="12,13.65 12.24,14.26 12.9,14.3 12.4,14.7 12.56,15.34 12,14.97 11.44,15.34 11.6,14.7 11.1,14.3 11.76,14.26" fill="#ffde00"/>'
      + '<circle cx="10.1" cy="15.05" r="0.52" fill="#ffde00"/>'
      + '<circle cx="13.9" cy="15.05" r="0.52" fill="#ffde00"/>'
      + '<circle cx="8.55" cy="16.0" r="0.48" fill="#ffde00"/>'
      + '<circle cx="15.45" cy="16.0" r="0.48" fill="#ffde00"/>'
      + '<path d="M12 15.85 C13.25 16.8 13.15 18.3 12 18.95 C10.85 18.3 10.75 16.8 12 15.85 Z" fill="#ffffff"/>'
      + '<path d="M11.55 18.9 C9.95 18.8 8.85 17.9 8.65 16.8 C9.85 17 10.95 17.7 11.55 18.9 Z" fill="#ffffff"/>'
      + '<path d="M12.45 18.9 C14.05 18.8 15.15 17.9 15.35 16.8 C14.15 17 13.05 17.7 12.45 18.9 Z" fill="#ffffff"/>'
      + '<path d="M8.4 19.95 Q12 19.25 15.6 19.95" fill="none" stroke="#ffffff" stroke-width="0.72" stroke-linecap="round"/>'
      + '<path d="M9.4 21h5.2M10.4 22h3.2" stroke="#ffffff" stroke-width="0.65" stroke-linecap="round"/>'
      + '<path d="M12 12 L12 0 M12 12 L22.39 18 M12 12 L1.61 18" stroke="rgba(255,255,255,0.78)" stroke-width="0.65" stroke-linecap="round"/>';
    else if (fc === 'TW') body = '<rect width="24" height="24" fill="#fe0000"/><rect width="12.5" height="12.5" fill="#000095"/><circle cx="6.4" cy="6.4" r="3" fill="#ffffff"/>';
    else if (fc === 'US') body = '<rect width="24" height="24" fill="#b22234"/><path d="M0 4h24M0 8h24M0 12h24M0 16h24M0 20h24" stroke="#ffffff" stroke-width="2"/><rect width="12" height="12" fill="#3c3b6e"/><circle cx="3.5" cy="3.5" r="1" fill="#ffffff"/><circle cx="8.5" cy="3.5" r="1" fill="#ffffff"/><circle cx="6" cy="6.5" r="1" fill="#ffffff"/><circle cx="3.5" cy="9" r="1" fill="#ffffff"/><circle cx="8.5" cy="9" r="1" fill="#ffffff"/>';
    else if (fc === 'JP') body = '<rect width="24" height="24" fill="#ffffff"/><circle cx="12" cy="12" r="5.5" fill="#bc002d"/>';
    else if (fc === 'KR') body = '<rect width="24" height="24" fill="#ffffff"/><path d="M12 6.5a5.5 5.5 0 0 1 0 11 2.75 2.75 0 0 1 0-5.5 2.75 2.75 0 0 0 0-5.5z" fill="#cd2e3a"/><path d="M12 17.5a5.5 5.5 0 0 1 0-11 2.75 2.75 0 0 0 0 5.5 2.75 2.75 0 0 1 0 5.5z" fill="#0047a0"/><path d="M4.2 6.4l2.4-2.4M5.3 7.5l2.4-2.4M17.4 4l2.4 2.4M16.3 5.1l2.4 2.4M4.2 17.6l2.4 2.4M5.3 16.5l2.4 2.4M17.4 20l2.4-2.4M16.3 18.9l2.4-2.4" stroke="#111111" stroke-width="1" stroke-linecap="round"/>';
    else if (fc === 'ES') body = '<rect width="24" height="6" fill="#aa151b"/><rect y="6" width="24" height="12" fill="#f1bf00"/><rect y="18" width="24" height="6" fill="#aa151b"/><rect x="5.4" y="9.3" width="3.2" height="5.2" rx="1" fill="#aa151b"/><rect x="6.2" y="10.2" width="1.6" height="3.2" rx="0.4" fill="#f1bf00"/>';
    else if (fc === 'FR') body = '<rect width="8" height="24" fill="#002395"/><rect x="8" width="8" height="24" fill="#ffffff"/><rect x="16" width="8" height="24" fill="#ed2939"/>';
    else if (fc === 'DE') body = '<rect width="24" height="8" fill="#111111"/><rect y="8" width="24" height="8" fill="#dd0000"/><rect y="16" width="24" height="8" fill="#ffce00"/>';
    else if (fc === 'BR') body = '<rect width="24" height="24" fill="#009c3b"/><polygon points="12,3.5 21,12 12,20.5 3,12" fill="#ffdf00"/><circle cx="12" cy="12" r="4.3" fill="#002776"/><path d="M8.2 11.1c2.4-0.9 5.3-0.5 7.6 1.1" fill="none" stroke="#ffffff" stroke-width="1.15" stroke-linecap="round"/>';
    else if (fc === 'IT') body = '<rect width="8" height="24" fill="#009246"/><rect x="8" width="8" height="24" fill="#ffffff"/><rect x="16" width="8" height="24" fill="#ce2b37"/>';
    else if (fc === 'RU') body = '<rect width="24" height="8" fill="#ffffff"/><rect y="8" width="24" height="8" fill="#0039a6"/><rect y="16" width="24" height="8" fill="#d52b1e"/>';
    else if (fc === 'UA') body = '<rect width="24" height="12" fill="#0057b7"/><rect y="12" width="24" height="12" fill="#ffd700"/>';
    else if (fc === 'SA') body = '<rect width="24" height="24" fill="#006c35"/><path d="M6 10.5h12M7 14.5h10" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>';
    else if (fc === 'IN') body = '<rect width="24" height="8" fill="#ff9933"/><rect y="8" width="24" height="8" fill="#ffffff"/><rect y="16" width="24" height="8" fill="#138808"/><circle cx="12" cy="12" r="2.75" fill="none" stroke="#000080" stroke-width="1.15"/><circle cx="12" cy="12" r="0.7" fill="#000080"/><path d="M12 9.4v5.2M9.4 12h5.2M10.2 10.2l3.6 3.6M13.8 10.2l-3.6 3.6" stroke="#000080" stroke-width="0.55"/>';
    else if (fc === 'ID') body = '<rect width="24" height="12" fill="#ce1126"/><rect y="12" width="24" height="12" fill="#ffffff"/>';
    else if (fc === 'VN') body = '<rect width="24" height="24" fill="#da251d"/><polygon points="12,6 13.6,10.6 18.4,10.6 14.5,13.4 16,18 12,15.2 8,18 9.5,13.4 5.6,10.6 10.4,10.6" fill="#ffff00"/>';
    else if (fc === 'TH') body = '<rect width="24" height="4" fill="#a51931"/><rect y="4" width="24" height="4" fill="#ffffff"/><rect y="8" width="24" height="8" fill="#2d2a4a"/><rect y="16" width="24" height="4" fill="#ffffff"/><rect y="20" width="24" height="4" fill="#a51931"/>';
    else if (fc === 'TR') body = '<rect width="24" height="24" fill="#e30a17"/><circle cx="10.4" cy="12" r="5" fill="#ffffff"/><circle cx="12" cy="12" r="4" fill="#e30a17"/><circle cx="15.8" cy="12" r="1.4" fill="#ffffff"/>';
    else if (fc === 'NL') body = '<rect width="24" height="8" fill="#ae1c28"/><rect y="8" width="24" height="8" fill="#ffffff"/><rect y="16" width="24" height="8" fill="#21468b"/>';
    else if (fc === 'PL') body = '<rect width="24" height="12" fill="#ffffff"/><rect y="12" width="24" height="12" fill="#dc143c"/>';
    else if (fc === 'NO') body = '<rect width="24" height="24" fill="#ba0c2f"/><path d="M8.5 0v24M0 12h24" stroke="#ffffff" stroke-width="5.6"/><path d="M8.5 0v24M0 12h24" stroke="#00205b" stroke-width="2.8"/>';
    else if (fc === 'MX') body = '<rect width="8" height="24" fill="#006847"/><rect x="8" width="8" height="24" fill="#ffffff"/><rect x="16" width="8" height="24" fill="#ce1126"/><path d="M9.7 13.3a2.4 2.4 0 0 0 4.6 0" fill="none" stroke="#006847" stroke-width="0.95" stroke-linecap="round"/><circle cx="12" cy="11.5" r="1.65" fill="#8c5a2b"/><path d="M9.9 10.9l2.1 1.2 2.1-1.2" fill="none" stroke="#d97706" stroke-width="0.95" stroke-linecap="round" stroke-linejoin="round"/>';
    else if (fc === 'BD') body = '<rect width="24" height="24" fill="#006a4e"/><circle cx="10.6" cy="12" r="5.4" fill="#f42a41"/>';
    else if (fc === 'CZ') body = '<rect width="24" height="12" fill="#ffffff"/><rect y="12" width="24" height="12" fill="#d7141a"/><polygon points="0,0 12.2,12 0,24" fill="#11457e"/>';
    else if (fc === 'FI') body = '<rect width="24" height="24" fill="#ffffff"/><path d="M8.5 0v24M0 12h24" stroke="#003580" stroke-width="4.6"/>';
    else if (fc === 'PH') body = '<rect width="24" height="12" fill="#0038a8"/><rect y="12" width="24" height="12" fill="#ce1126"/><polygon points="0,0 12.6,12 0,24" fill="#ffffff"/><circle cx="4.6" cy="12" r="2.1" fill="#fcd116"/><path d="M4.6 8.7v6.6M1.3 12h6.6M2.3 9.7l4.6 4.6M6.9 9.7l-4.6 4.6" stroke="#fcd116" stroke-width="0.75" stroke-linecap="round"/><circle cx="1.9" cy="4.2" r="0.82" fill="#fcd116"/><circle cx="1.9" cy="19.8" r="0.82" fill="#fcd116"/><circle cx="9.8" cy="12" r="0.82" fill="#fcd116"/>';
    else if (fc === 'KZ') body = '<rect width="24" height="24" fill="#00afca"/><rect x="2.5" y="3" width="1.4" height="18" rx="0.6" fill="#fec50c"/><circle cx="13" cy="10.4" r="3.2" fill="#fec50c"/><path d="M8.3 13.8c1.5 2.1 3.1 2.7 4.7 2.7s3.2-0.6 4.7-2.7c-1.6 0.9-3.1 1.3-4.7 1.3s-3.1-0.4-4.7-1.3z" fill="#fec50c"/>';
    else if (fc === 'MY') body = '<rect width="24" height="24" fill="#cc0001"/><path d="M0 2.57h24M0 6h24M0 9.43h24M0 12.86h24M0 16.29h24M0 19.71h24M0 23.14h24" stroke="#ffffff" stroke-width="1.7"/><rect width="12.6" height="12.2" fill="#010066"/><circle cx="5.2" cy="6.1" r="3.1" fill="#ffcc00"/><circle cx="6.3" cy="6.1" r="2.5" fill="#010066"/><polygon points="9.3,3.5 9.85,5.1 11.5,5.1 10.15,6.1 10.65,7.7 9.3,6.7 7.95,7.7 8.45,6.1 7.1,5.1 8.75,5.1" fill="#ffcc00"/>';
    else if (fc === 'RO') body = '<rect width="8" height="24" fill="#002b7f"/><rect x="8" width="8" height="24" fill="#fcd116"/><rect x="16" width="8" height="24" fill="#ce1126"/>';
    else if (fc === 'LK') body = '<rect width="24" height="24" fill="#ffbe29"/><rect x="2.2" y="3.2" width="3.1" height="17.6" fill="#00534e"/><rect x="5.3" y="3.2" width="3.1" height="17.6" fill="#eb7400"/><rect x="9.8" y="3.2" width="12" height="17.6" fill="#8d153a"/><circle cx="11.2" cy="4.8" r="0.65" fill="#ffbe29"/><circle cx="20.4" cy="4.8" r="0.65" fill="#ffbe29"/><circle cx="11.2" cy="19.2" r="0.65" fill="#ffbe29"/><circle cx="20.4" cy="19.2" r="0.65" fill="#ffbe29"/><path d="M13.2 14.8h5.2l-0.6-3.4-1.8 0.6-1.1-2.1-1.7 1.3 0.7 2.1z" fill="#ffbe29"/><path d="M12.6 8.8v5.2" stroke="#ffbe29" stroke-width="0.95" stroke-linecap="round"/>';
    else if (fc === 'SE') body = '<rect width="24" height="24" fill="#006aa7"/><path d="M8.5 0v24M0 12h24" stroke="#fecc00" stroke-width="4.4"/>';
    else if (fc === 'UZ') body = '<rect width="24" height="7.5" fill="#0099b5"/><rect y="7.5" width="24" height="1" fill="#ce1126"/><rect y="8.5" width="24" height="7" fill="#ffffff"/><rect y="15.5" width="24" height="1" fill="#ce1126"/><rect y="16.5" width="24" height="7.5" fill="#1eb53a"/><circle cx="5.6" cy="4.1" r="2.1" fill="#ffffff"/><circle cx="6.4" cy="4.1" r="1.75" fill="#0099b5"/><circle cx="9.2" cy="2.9" r="0.55" fill="#ffffff"/><circle cx="11.1" cy="2.9" r="0.55" fill="#ffffff"/><circle cx="9.2" cy="5.1" r="0.55" fill="#ffffff"/><circle cx="11.1" cy="5.1" r="0.55" fill="#ffffff"/><circle cx="13" cy="4" r="0.55" fill="#ffffff"/>';
    else body = '<rect width="24" height="24" fill="#1e293b"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="#60a5fa" stroke-width="1.35"/>';

    const rim = '<circle class="ag-flag-rim" cx="12" cy="12" r="11.4" fill="none" stroke="var(--ag-flag-rim, rgba(15, 23, 42, 0.22))" stroke-width="1.2"/>';
    const svg = `<svg class="ag-plan-flag-svg" data-lang-code="${saEscapeHtml(norm)}" data-flag-code="${fc}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true" style="display:block;flex-shrink:0;border-radius:50%;overflow:hidden">${body}${rim}</svg>`;
    SA_FALLBACK_FLAG_CACHE.set(key, svg);
    return svg;
  }

  function renderSaLanguageFlagSvg(langCode, size) {
    const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    if (redesign && typeof redesign.renderLanguageFlagSvg === 'function') {
      return redesign.renderLanguageFlagSvg(langCode, size);
    }
    return renderLanguageFlagSvgFallback(langCode, size);
  }

  function resolveSaLanguageCatalog(currentLang) {
    const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    const panelLangs = typeof globalThis !== 'undefined' && Array.isArray(globalThis.__AG_PANEL_LANGUAGES__) && globalThis.__AG_PANEL_LANGUAGES__.length
      ? globalThis.__AG_PANEL_LANGUAGES__
      : SA_LANG_WHEEL_META.map((m) => ({ code: m.code, label: m.nativeLabel }));
    if (redesign && typeof redesign.getLanguageWheelCatalog === 'function') {
      return redesign.getLanguageWheelCatalog(panelLangs, currentLang);
    }
    const metaByCode = new Map(SA_LANG_WHEEL_META.map((m) => [m.code, m]));
    let englishDn = null;
    let localDn = null;
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      try { englishDn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch { englishDn = null; }
      try { localDn = new Intl.DisplayNames([currentLang || 'en'], { type: 'language' }); } catch { localDn = null; }
    }
    const normSearch = (val) => String(val || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    return panelLangs.map((entry) => {
      const code = String(entry?.code || '').trim();
      const meta = metaByCode.get(code) || { flag: SA_LANG_FLAG_MAP[code] || 'AUTO', nativeLabel: entry?.label || code, enLabel: entry?.label || code, group: 'europe', hot: false };
      const nativeLabel = String(entry?.label || meta.nativeLabel || code);
      const displayCode = code === 'zh-CN' ? 'zh-Hans' : (code === 'zh-TW' ? 'zh-Hant' : code);
      let englishName = meta.enLabel || nativeLabel;
      if (englishDn) { try { const v = englishDn.of(displayCode); if (v) englishName = v; } catch { } }
      if (code === 'en') englishName = 'United States · en-US';
      let localName = '';
      if (localDn) { try { localName = localDn.of(displayCode) || ''; } catch { } }
      return {
        code,
        flagCode: meta.flag || SA_LANG_FLAG_MAP[code] || 'AUTO',
        nativeLabel,
        enLabel: englishName,
        localName,
        group: meta.group || 'europe',
        hot: Boolean(meta.hot),
        searchIndex: normSearch([code, displayCode, nativeLabel, englishName, meta.enLabel, code === 'en' ? 'English (US) en-US United States' : '', localName].filter(Boolean).join(' '))
      };
    });
  }

  function resolveSaLangNativeLabel(langCode) {
    const norm = saNormalizeLangCode(langCode);
    const panelLangs = typeof globalThis !== 'undefined' && Array.isArray(globalThis.__AG_PANEL_LANGUAGES__) ? globalThis.__AG_PANEL_LANGUAGES__ : null;
    if (panelLangs) {
      const hit = panelLangs.find((x) => x && x.code === norm);
      if (hit && hit.label) return hit.label;
    }
    const meta = SA_LANG_WHEEL_META.find((m) => m.code === norm);
    return meta ? meta.nativeLabel : norm;
  }

  function isPluginOwned(node) {
    if (!node) return false;
    if (node.id === HOST_ID || node.id === POPOVER_HOST_ID || node.id === QUOTA_PORTAL_HOST_ID || node.id === 'ag-context-meter' || node.id === 'ag-context-meter-radial-host' || node.id === 'ag-context-meter-csb-float-host' || node.id === 'ag-context-meter-modal-host') return true;
    return Boolean(typeof node.closest === 'function' && node.closest(`#${HOST_ID}, #${POPOVER_HOST_ID}, #${QUOTA_PORTAL_HOST_ID}, #ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host, #ag-context-meter-modal-host`));
  }

  function getPopEl(id) {
    return popoverShadowRoot?.getElementById?.(id) || quotaPortalShadowRoot?.getElementById?.(id) || shadowRoot?.getElementById?.(id) || null;
  }

  function getQuotaEl(id) {
    return quotaPortalShadowRoot?.getElementById?.(id) || shadowRoot?.getElementById?.(id) || null;
  }

  function popQuery(sel) {
    return popoverShadowRoot?.querySelector?.(sel) || shadowRoot?.querySelector?.(sel) || null;
  }

  function popQueryAll(sel) {
    const root = popoverShadowRoot || shadowRoot;
    return root?.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  }

  function triggerProfileHomeOpen(source = 'sidebar-avatar') {
    if (quotaCardOpen) closeQuotaCard(false, true);
    closeMenu(false, true);
    if (typeof onOpenProfileHome === 'function') {
      try {
        onOpenProfileHome({ source });
        return true;
      } catch { }
    }
    try {
      const viewsApi = typeof window !== 'undefined' ? window.__agContextMeterViews : null;
      if (viewsApi && typeof viewsApi.openProfileHome === 'function') {
        viewsApi.openProfileHome({ source });
        return true;
      }
    } catch { }
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        const EvCtor = typeof CustomEvent === 'function' ? CustomEvent : null;
        const ev = EvCtor
          ? new EvCtor('ag-open-profile-home', { detail: { source } })
          : { type: 'ag-open-profile-home', detail: { source } };
        window.dispatchEvent(ev);
        return true;
      }
    } catch { }
    return false;
  }

  function isNativeSettingsElementVisible(el) {
    if (!el || typeof el !== 'object') return false;
    if (el.isConnected === false) return false;
    let cur = el;
    let steps = 0;
    while (cur && cur !== document && steps < 48) {
      if (cur.hidden === true) return false;
      if (cur.getAttribute?.('aria-hidden') === 'true') return false;
      if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return false;
      cur = cur.parentElement || cur.parentNode || null;
      steps += 1;
    }
    const winRef = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (winRef && typeof winRef.getComputedStyle === 'function') {
      try {
        const cs = winRef.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
      } catch { }
    }
    if (typeof el.getBoundingClientRect === 'function') {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && !(Number(rect.width) > 0 && Number(rect.height) > 0)) return false;
      } catch { }
    }
    return true;
  }

  function findNativeSettingsButton() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const byTestId = Array.from(document.querySelectorAll('[data-testid="settings-button"]') || [])
      .filter((el) => el && !isPluginOwned(el));
    if (!byTestId.length) return null;
    for (const el of byTestId) {
      if (el.getAttribute?.(ORIG_HIDDEN_ATTR) === 'true' || (el === origSettingsBtn && origHiddenByUs)) continue;
      if (isNativeSettingsElementVisible(el)) return el;
    }
    for (const el of byTestId) {
      const ownedHidden = (el === origSettingsBtn && origHiddenByUs) || el.getAttribute?.(ORIG_HIDDEN_ATTR) === 'true';
      if (!ownedHidden || el.isConnected === false) continue;
      const parent = el.parentElement;
      if (parent && parent !== document.body && !isNativeSettingsElementVisible(parent)) continue;
      return el;
    }
    return null;
  }

  function restoreNativeSettingsButton(restoreFocus = false) {
    if (!origSettingsBtn) return;
    try {
      if (origHiddenByUs || origSettingsBtn.getAttribute?.(ORIG_HIDDEN_ATTR) === 'true') {
        const prevDisp = origSettingsBtn.getAttribute?.(ORIG_DISPLAY_ATTR) || '';
        origSettingsBtn.removeAttribute?.(ORIG_HIDDEN_ATTR);
        origSettingsBtn.removeAttribute?.(ORIG_DISPLAY_ATTR);
        origSettingsBtn.hidden = false;
        if (origSettingsBtn.style) {
          if (typeof origSettingsBtn.style.removeProperty === 'function') {
            origSettingsBtn.style.removeProperty('display');
            if (prevDisp) origSettingsBtn.style.display = prevDisp;
          } else {
            origSettingsBtn.style.display = prevDisp || '';
          }
        }
        origSettingsBtn.removeAttribute?.('aria-hidden');
        if (restoreFocus && typeof origSettingsBtn.focus === 'function') {
          try { origSettingsBtn.focus({ preventScroll: true }); } catch { origSettingsBtn.focus(); }
        }
      }
    } catch { }
    origHiddenByUs = false;
  }

  function hideNativeSettingsButtonSafely(btn) {
    if (!btn || !hostEl || !hostEl.isConnected || !shadowRoot) return false;
    const menuSettingsBtn = getPopEl('ag-sa-act-settings');
    if (!menuSettingsBtn || typeof btn.click !== 'function') return false;
    try {
      if (btn.getAttribute?.(ORIG_HIDDEN_ATTR) !== 'true') {
        const curDisp = btn.style?.getPropertyValue?.('display') || btn.style?.display || '';
        if (btn.getAttribute?.(ORIG_DISPLAY_ATTR) !== curDisp) btn.setAttribute?.(ORIG_DISPLAY_ATTR, curDisp);
        btn.setAttribute?.(ORIG_HIDDEN_ATTR, 'true');
      }
      if (!btn.hidden) btn.hidden = true;
      if (btn.style) {
        if (typeof btn.style.setProperty === 'function') {
          const curVal = typeof btn.style.getPropertyValue === 'function' ? (btn.style.getPropertyValue('display') || '') : (btn.style.display || '');
          const curPrio = typeof btn.style.getPropertyPriority === 'function' ? (btn.style.getPropertyPriority('display') || '') : '';
          if (curVal !== 'none' || (typeof btn.style.getPropertyPriority === 'function' && curPrio !== 'important')) {
            btn.style.setProperty('display', 'none', 'important');
          }
        } else if (btn.style.display !== 'none') {
          btn.style.display = 'none';
        }
      }
      if (btn.getAttribute?.('aria-hidden') !== 'true') btn.setAttribute?.('aria-hidden', 'true');
      origHiddenByUs = true;
      return true;
    } catch {
      restoreNativeSettingsButton(false);
      return false;
    }
  }

  function triggerNativeSettingsOpen() {
    closeMenu(false, true);
    if (typeof onOpenNativeSettings === 'function') {
      const handled = onOpenNativeSettings(origSettingsBtn);
      if (handled === true) return true;
    }
    const btn = (origSettingsBtn && origSettingsBtn.isConnected !== false)
      ? origSettingsBtn
      : findNativeSettingsButton();
    if (!btn || typeof btn.click !== 'function') return false;
    const wasHidden = btn.hidden;
    try {
      btn.hidden = false;
      btn.click();
    } finally {
      if (origHiddenByUs && wasHidden) btn.hidden = true;
    }
    return true;
  }

  function buildFallbackTierBadgeCss() {
    return `
.ag-plan-tier-badge[data-tier="free"] {
  --t-glow: rgba(148, 163, 184, 0.16);
  --t-badge-bg: linear-gradient(135deg, #3b404c 0%, #525866 100%);
  --t-badge-fg: #ffffff;
  --t-badge-bd: rgba(148, 163, 184, 0.30);
  --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.16);
}
:host([data-theme="light"]) .ag-plan-tier-badge[data-tier="free"],
:host([data-panel-tone="light"]) .ag-plan-tier-badge[data-tier="free"] {
  --t-glow: rgba(100, 107, 122, 0.10);
  --t-badge-bg: linear-gradient(135deg, #e5e9f2 0%, #cbd3e2 100%);
  --t-badge-fg: #141418;
  --t-badge-bd: rgba(100, 107, 122, 0.30);
  --t-badge-shadow: none;
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);
}
.ag-plan-tier-badge[data-tier="pro"] {
  --t-glow: rgba(99, 102, 241, 0.30);
  --t-badge-bg: linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%);
  --t-badge-fg: #ffffff;
  --t-badge-bd: rgba(196, 181, 253, 0.32);
  --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  --t-inset: inset 0 1px 0 rgba(196, 181, 253, 0.42);
}
:host([data-theme="light"]) .ag-plan-tier-badge[data-tier="pro"],
:host([data-panel-tone="light"]) .ag-plan-tier-badge[data-tier="pro"] {
  --t-glow: rgba(79, 70, 229, 0.16);
  --t-badge-bg: linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%);
  --t-badge-fg: #141418;
  --t-badge-bd: rgba(79, 70, 229, 0.34);
  --t-badge-shadow: none;
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.ag-plan-tier-badge[data-tier="ultra5"],
.ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="warm18k"] {
  --t-glow: rgba(236, 224, 200, 0.24);
  --t-badge-bg: linear-gradient(125deg, #8b7d68 0%, #6d6150 38%, #544a3c 72%, #7d705d 100%);
  --t-badge-fg: #ffffff;
  --t-badge-bd: rgba(255, 252, 244, 0.30);
  --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.34);
  --t-inset: inset 0 1px 0 rgba(255, 252, 244, 0.42), inset 0 -1px 0 rgba(30, 25, 18, 0.36);
}
:host([data-theme="light"]) .ag-plan-tier-badge[data-tier="ultra5"],
:host([data-panel-tone="light"]) .ag-plan-tier-badge[data-tier="ultra5"] {
  --t-glow: rgba(182, 168, 146, 0.22);
  --t-badge-bg: linear-gradient(125deg, #ede4d3 0%, #fffdf7 34%, #cfc2ab 68%, #f3ede2 100%);
  --t-badge-fg: #141418;
  --t-badge-bd: rgba(154, 138, 112, 0.48);
  --t-badge-shadow: none;
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(154, 138, 112, 0.24);
}
.ag-plan-tier-badge[data-tier="ultra20"],
.ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="rose"] {
  --t-glow: rgba(196, 181, 253, 0.30);
  --t-badge-bg: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
  --t-badge-fg: #ffffff;
  --t-badge-bd: rgba(253, 230, 138, 0.38);
  --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.40);
}
:host([data-theme="light"]) .ag-plan-tier-badge[data-tier="ultra20"],
:host([data-panel-tone="light"]) .ag-plan-tier-badge[data-tier="ultra20"] {
  --t-glow: rgba(190, 62, 108, 0.16);
  --t-badge-bg: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
  --t-badge-fg: #141418;
  --t-badge-bd: rgba(190, 62, 108, 0.34);
  --t-badge-shadow: none;
  --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.72);
}
.ag-plan-tier-badge {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  border: 1px solid var(--t-badge-bd, transparent);
  font-weight: 500;
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--t-badge-bg);
  color: var(--t-badge-fg);
  text-shadow: var(--t-badge-shadow, none);
  box-shadow: var(--t-inset), 0 2px 10px var(--t-glow);
}
.ag-plan-tier-badge[data-tier="ultra5"]::before,
.ag-plan-tier-badge[data-tier="ultra20"]::before {
  content: "";
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(118deg, rgba(255, 250, 240, 0.24) 0 1px, transparent 1px 3px);
  pointer-events: none;
}
`;
  }

  function buildStyles() {
    const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    const sharedTierBadgeCss = redesign && typeof redesign.buildMetallicTierBadgeCss === 'function'
      ? redesign.buildMetallicTierBadgeCss({
        scope: '',
        lightScope: ':host([data-theme="light"]), :host([data-panel-tone="light"])'
      })
      : buildFallbackTierBadgeCss();
    return `
:host {
  display: block;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
  --sa-bg: transparent;
  --sa-hover: rgba(255, 255, 255, 0.08);
  --sa-active: rgba(255, 255, 255, 0.12);
  --sa-pop-glass: rgba(24, 24, 27, 0.78);
  --sa-pop-ring: rgba(255, 255, 255, 0.13);
  --sa-pop-inner-ring: rgba(255, 255, 255, 0.09);
  --sa-pop-shadow: 0 14px 36px -8px rgba(0, 0, 0, 0.44), 0 4px 12px -2px rgba(0, 0, 0, 0.24);
  --sa-pill-bg: rgba(255, 255, 255, 0.10);
  --sa-border: rgba(255, 255, 255, 0.10);
  --sa-text: #f4f4f6;
  --sa-text-sec: #b4b6be;
  --sa-text-muted: #848794;
  --sa-surface: rgba(255, 255, 255, 0.05);
  --sa-track: rgba(255, 255, 255, 0.12);
  --sa-badge-bg: rgba(255, 255, 255, 0.10);
  --sa-badge-text: #d4d4d8;
  --sa-ultra-bg: #f4f4f6;
  --sa-ultra-text: #141416;
  --sa-accent: var(--ag-host-accent, var(--primary, #3274f6));
  --sa-accent-fg: var(--ag-host-accent-fg, #ffffff);
  --sa-accent-border: var(--ag-host-accent-border, var(--sa-accent));
  --sa-accent-text: var(--ag-host-accent-text, var(--sa-accent));
  --sa-ring-alpha: color-mix(in srgb, var(--sa-accent-border) 24%, transparent);
  --sa-ok: #22c55e;
  --sa-warn: #f59e0b;
  --sa-danger: #ef4444;
  --sa-quota-remain: #e4e4e7;
  --sa-quota-remain-active: #ffffff;
  --sa-quota-used: rgba(255, 255, 255, 0.22);
  --sa-quota-diamond: rgba(255, 255, 255, 0.36);
  --sa-quota-diamond-active: rgba(255, 255, 255, 0.68);
  --sa-quota-ring-hover-bg: rgba(255, 255, 255, 0.10);
  --sa-quota-ring-open-bg: rgba(255, 255, 255, 0.14);
  --sa-quota-card-bg: rgba(28, 28, 31, 0.96);
  --sa-quota-card-border: rgba(255, 255, 255, 0.12);
  --sa-quota-card-hover: rgba(255, 255, 255, 0.085);
  --sa-quota-tip-bg: rgba(34, 34, 38, 0.96);
  --sa-lw-bg: #16181e;
  --sa-lw-fade: #16181e;
  --sa-lw-pill-bg: #1e212b;
  --sa-lw-focus-band: rgba(255, 255, 255, 0.065);
  --sa-lw-input-bg: #1e212b;
  --ag-flag-rim: rgba(255, 255, 255, 0.22);
  --sa-ring-border: #18181b;
  --sa-motion-open: 280ms;
  --sa-motion-close: 195ms;
  --sa-motion-pill: 210ms;
  --sa-motion-item: 220ms;
  --sa-motion-check: 340ms;
  --sa-ease-spring: cubic-bezier(0.22, 1.12, 0.36, 1);
  --sa-ease-close: cubic-bezier(0.32, 0.72, 0, 1);
}
:host([data-theme="light"]),
:host([data-panel-tone="light"]) {
  --sa-hover: rgba(0, 0, 0, 0.05);
  --sa-active: rgba(0, 0, 0, 0.08);
  --sa-pop-glass: rgba(255, 255, 255, 0.78);
  --sa-pop-ring: rgba(9, 9, 11, 0.11);
  --sa-pop-inner-ring: rgba(255, 255, 255, 0.62);
  --sa-pop-shadow: 0 14px 36px -8px rgba(15, 23, 42, 0.16), 0 4px 12px -2px rgba(15, 23, 42, 0.08);
  --sa-pill-bg: rgba(9, 9, 11, 0.075);
  --sa-border: rgba(0, 0, 0, 0.09);
  --sa-text: #18181b;
  --sa-text-sec: #52525b;
  --sa-text-muted: #71717a;
  --sa-surface: rgba(0, 0, 0, 0.035);
  --sa-track: rgba(0, 0, 0, 0.10);
  --sa-badge-bg: rgba(0, 0, 0, 0.07);
  --sa-badge-text: #3f3f46;
  --sa-ultra-bg: #18181b;
  --sa-ultra-text: #ffffff;
  --sa-ok: #16a34a;
  --sa-warn: #d97706;
  --sa-danger: #dc2626;
  --sa-quota-remain: #27272a;
  --sa-quota-remain-active: #09090b;
  --sa-quota-used: rgba(24, 24, 27, 0.16);
  --sa-quota-diamond: rgba(24, 24, 27, 0.28);
  --sa-quota-diamond-active: rgba(24, 24, 27, 0.58);
  --sa-quota-ring-hover-bg: rgba(0, 0, 0, 0.065);
  --sa-quota-ring-open-bg: rgba(0, 0, 0, 0.10);
  --sa-quota-card-bg: rgba(255, 255, 255, 0.97);
  --sa-quota-card-border: rgba(9, 9, 11, 0.11);
  --sa-quota-card-hover: rgba(9, 9, 11, 0.06);
  --sa-quota-tip-bg: rgba(255, 255, 255, 0.98);
  --sa-lw-bg: #ffffff;
  --sa-lw-fade: #ffffff;
  --sa-lw-pill-bg: #f8fafc;
  --sa-lw-focus-band: rgba(15, 23, 42, 0.055);
  --sa-lw-input-bg: #f1f5f9;
  --ag-flag-rim: rgba(15, 23, 42, 0.22);
  --sa-ring-border: #ffffff;
}
:host([data-thinking-active="true"]) {
  --sa-pop-glass: rgba(24, 24, 28, 0.94);
  --sa-pop-ring: rgba(255, 255, 255, 0.17);
  --sa-pop-inner-ring: rgba(255, 255, 255, 0.11);
  --sa-quota-card-bg: rgba(26, 26, 30, 0.98);
  --sa-quota-card-border: rgba(255, 255, 255, 0.16);
  --sa-quota-tip-bg: rgba(30, 30, 35, 0.98);
}
:host([data-thinking-active="true"][data-theme="light"]),
:host([data-thinking-active="true"][data-panel-tone="light"]) {
  --sa-pop-glass: rgba(255, 255, 255, 0.95);
  --sa-pop-ring: rgba(9, 9, 11, 0.15);
  --sa-pop-inner-ring: rgba(255, 255, 255, 0.78);
  --sa-quota-card-bg: rgba(255, 255, 255, 0.99);
  --sa-quota-card-border: rgba(9, 9, 11, 0.15);
  --sa-quota-tip-bg: rgba(255, 255, 255, 0.99);
}
*, *::before, *::after { box-sizing: border-box; }
:host([hidden]) { display: none !important; }
.sa-anchor { position: relative; width: 100%; -webkit-app-region: no-drag; app-region: no-drag; }

.sa-row {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: var(--sa-bg);
  color: var(--sa-text);
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    box-shadow 180ms ease;
}
.sa-anchor.is-open .sa-row {
  background: var(--sa-hover);
  border-color: color-mix(in srgb, var(--sa-accent) 55%, var(--sa-border));
  box-shadow: 0 0 0 3px var(--sa-ring-alpha);
}
.sa-avatar-btn {
  appearance: none;
  flex: 0 0 auto;
  margin: 0;
  padding: 3px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  outline: none;
  transition: transform 180ms ease-out, background-color 160ms ease, border-color 160ms ease, box-shadow 180ms ease;
}
.sa-avatar-btn:hover { background: var(--sa-hover); }
.sa-avatar-btn:active { transform: scale(0.94); }
.sa-avatar-btn:focus-visible {
  border-color: var(--sa-accent);
  box-shadow: 0 0 0 3px var(--sa-ring-alpha);
}
.sa-trigger {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 3px 3px 4px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--sa-text);
  cursor: pointer;
  text-align: left;
  outline: none;
  user-select: none;
  transition:
    transform 180ms ease-out,
    background-color 160ms ease,
    border-color 160ms ease,
    box-shadow 180ms ease;
}
.sa-trigger:hover { background: var(--sa-hover); }
.sa-trigger:active { transform: scale(0.97); }
.sa-trigger:focus-visible {
  border-color: var(--sa-accent);
  box-shadow: 0 0 0 3px var(--sa-ring-alpha);
}
:host([data-compact="true"]) .sa-row {
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 2px;
  gap: 5px;
}
:host([data-compact="true"]) .sa-avatar-btn {
  order: 2;
}
:host([data-compact="true"]) .sa-trigger {
  order: 1;
  flex: 0 0 auto;
  padding: 0;
  gap: 0;
  border: none !important;
  background: transparent !important;
  box-shadow: none !important;
  transform: none !important;
  pointer-events: none;
}
:host([data-compact="true"]) .sa-meta {
  overflow: visible;
  align-items: center;
  justify-content: center;
}
:host([data-compact="true"]) .sa-name-row {
  gap: 0;
  justify-content: center;
}
:host([data-compact="true"]) .sa-name,
:host([data-compact="true"]) .sa-plan,
:host([data-compact="true"]) .sa-sub,
:host([data-compact="true"]) .sa-chevron {
  display: none !important;
}
:host([data-compact="true"]) .sa-quota-ring-btn {
  pointer-events: auto;
  width: 28px;
  height: 28px;
}
:host([data-compact="true"]) .sa-quota-ring-svg {
  width: 22px;
  height: 22px;
}

.sa-avatar-ring {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0;
  flex-shrink: 0;
  transition: box-shadow 180ms ease, transform 160ms ease;
}
.sa-avatar-ring.is-paid-ring {
  padding: 2px;
  background: conic-gradient(
    from 0deg,
    #6995ff 0deg,
    #a4a6ff 16deg,
    #a9a8ff 34deg,
    #a9a8ff 48deg,
    #9aa4ff 62deg,
    #5f92ff 76deg,
    #3186ff 90deg,
    #3186ff 344deg,
    #6995ff 360deg
  );
  box-shadow: none;
}
:host([data-theme="light"]) .sa-avatar-ring.is-paid-ring,
:host([data-panel-tone="light"]) .sa-avatar-ring.is-paid-ring {
  background: conic-gradient(
    from 0deg,
    #6995ff 0deg,
    #a4a6ff 16deg,
    #a9a8ff 34deg,
    #a9a8ff 48deg,
    #9aa4ff 62deg,
    #5f92ff 76deg,
    #3186ff 90deg,
    #3186ff 344deg,
    #6995ff 360deg
  );
  box-shadow: none;
}
.sa-avatar-ring-gap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0;
}
.sa-avatar-ring.is-paid-ring .sa-avatar-ring-gap {
  padding: 1.5px;
  background: var(--sa-ring-border);
}
:host([data-compact="true"]) .sa-avatar-ring.is-paid-ring {
  padding: 1.5px;
}
:host([data-compact="true"]) .sa-avatar-ring.is-paid-ring .sa-avatar-ring-gap {
  padding: 1px;
}
.sa-avatar {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  flex: 0 0 28px;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11.5px;
  font-weight: 500;
  color: #ffffff;
  user-select: none;
  transition: box-shadow 160ms ease, transform 160ms ease;
}
.sa-avatar-ring.is-paid-ring .sa-avatar.is-profile-link:hover {
  box-shadow: none;
}
.sa-avatar-btn:hover .sa-avatar-ring.is-paid-ring {
  transform: scale(1.04);
  box-shadow: none;
}
:host([data-theme="light"]) .sa-avatar-btn:hover .sa-avatar-ring.is-paid-ring,
:host([data-panel-tone="light"]) .sa-avatar-btn:hover .sa-avatar-ring.is-paid-ring {
  box-shadow: none;
}
.sa-avatar.is-profile-link {
  cursor: pointer;
}
.sa-avatar.is-profile-link:hover {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--sa-accent) 68%, transparent), 0 0 10px color-mix(in srgb, var(--sa-accent) 34%, transparent);
  transform: scale(1.05);
}
.sa-avatar.is-profile-link:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: 2px;
}
.sa-avatar-img {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  object-fit: cover;
  display: block;
}
.sa-status-dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: var(--sa-ok);
  border: 2px solid var(--sa-ring-border);
  z-index: 2;
}
.sa-status-dot[data-tone="danger"] { background: var(--sa-danger); }
.sa-status-dot[data-tone="warn"] { background: var(--sa-warn); }
.sa-status-dot[data-tone="muted"] { background: var(--sa-text-muted); }
.sa-anchor,
.sa-row,
.sa-avatar-btn,
.sa-avatar-ring {
  overflow: visible;
}
.sa-xmas-hat {
  position: absolute;
  width: 148.5714%;
  height: 148.5714%;
  left: -24.2857%;
  top: -24.2857%;
  pointer-events: none;
  user-select: none;
  z-index: 3;
  display: block;
  filter: drop-shadow(0 0.8px 1.2px rgba(0, 0, 0, 0.28));
}
:host([data-theme="light"]) .sa-xmas-hat,
:host([data-panel-tone="light"]) .sa-xmas-hat {
  filter: drop-shadow(0 0.8px 1.1px rgba(15, 23, 42, 0.16));
}
.sa-xmas-hat-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
}
.sa-xmas-hat[hidden] { display: none !important; }
.ag-active-avatar-hat-svg { width: 100%; height: 100%; display: block; overflow: visible; }

.sa-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow: hidden;
}
.sa-name-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.sa-name {
  display: block;
  font-size: 12.5px;
  font-weight: 450;
  color: var(--sa-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-plan {
  font-size: 9.5px;
  font-weight: 450;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--sa-badge-bg);
  color: var(--sa-badge-text);
  line-height: 1.35;
  flex-shrink: 0;
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-plan.is-ultra {
  background: var(--sa-ultra-bg);
  color: var(--sa-ultra-text);
}
${sharedTierBadgeCss}
.sa-plan.ag-plan-tier-badge {
  font-size: 9.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  padding: 1.5px 5px;
  line-height: 1.25;
  max-width: 112px;
  background: var(--t-badge-bg);
  color: var(--t-badge-fg);
  border: 1px solid var(--t-badge-bd, transparent);
  box-shadow: var(--t-inset), 0 1px 6px var(--t-glow);
}
.sa-plan.ag-plan-tier-badge.is-ultra {
  font-size: 10px;
  letter-spacing: 0.035em;
  text-shadow: 0 1px 2px color-mix(in srgb, var(--sa-bg, #181818) 50%, transparent);
}
.sa-plan.ag-plan-tier-badge.is-ultra::before { opacity: 0.48; }
.sa-name-row .sa-quota-ring-btn { margin-inline-start: 3px; }
.sa-quota-ring-btn {
  appearance: none;
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  padding: 0;
  margin: 0;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--sa-quota-remain);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  outline: none;
  position: relative;
  vertical-align: middle;
  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
}
.sa-quota-ring-btn[hidden] {
  display: none !important;
}
.sa-quota-ring-btn:hover {
  background: var(--sa-quota-ring-hover-bg);
}
.sa-quota-ring-btn:active {
  transform: scale(0.93);
}
.sa-quota-ring-btn[aria-expanded="true"] {
  background: var(--sa-quota-ring-open-bg);
  border-color: var(--sa-border);
}
.sa-quota-ring-btn:focus-visible {
  border-color: var(--sa-accent);
  box-shadow: 0 0 0 2.5px var(--sa-ring-alpha);
}
.sa-quota-ring-svg {
  width: 19px;
  height: 19px;
  display: block;
  overflow: visible;
  shape-rendering: geometricPrecision;
}
.sa-quota-arc-hit {
  stroke: transparent;
  stroke-width: 6.5;
  stroke-linecap: round;
  fill: none;
  pointer-events: stroke;
  cursor: pointer;
}
.sa-quota-arc-track {
  stroke: var(--sa-quota-used);
  stroke-width: 2.05;
  stroke-linecap: round;
  fill: none;
  pointer-events: none;
  transition: stroke-dasharray 320ms cubic-bezier(0.22, 1, 0.36, 1), stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}
.sa-quota-arc-fill {
  stroke: var(--sa-quota-remain);
  stroke-width: 2.05;
  stroke-linecap: round;
  fill: none;
  pointer-events: none;
  transition: stroke-dasharray 320ms cubic-bezier(0.22, 1, 0.36, 1), stroke 160ms ease, opacity 180ms ease;
}
.sa-quota-ring-btn[data-hover-arc="5h"] #ag-sa-quota-5h-fill {
  stroke: var(--sa-quota-remain-active);
}
.sa-quota-ring-btn[data-hover-arc="5h"] #ag-sa-quota-week-fill,
.sa-quota-ring-btn[data-hover-arc="5h"] #ag-sa-quota-week-track {
  opacity: 0.55;
}
.sa-quota-ring-btn[data-hover-arc="weekly"] #ag-sa-quota-week-fill {
  stroke: var(--sa-quota-remain-active);
}
.sa-quota-ring-btn[data-hover-arc="weekly"] #ag-sa-quota-5h-fill,
.sa-quota-ring-btn[data-hover-arc="weekly"] #ag-sa-quota-5h-track {
  opacity: 0.55;
}
.sa-quota-ring-btn[data-state="unknown"] .sa-quota-arc-track {
  opacity: 0.48;
}
.sa-quota-ring-btn[data-exhausted="true"] .sa-quota-arc-track {
  stroke: color-mix(in srgb, var(--sa-danger) 55%, transparent);
}
.sa-quota-center-diamond {
  fill: var(--sa-quota-diamond);
  pointer-events: none;
  transition: fill 160ms ease, opacity 160ms ease;
}
.sa-quota-ring-btn:hover .sa-quota-center-diamond,
.sa-quota-ring-btn[aria-expanded="true"] .sa-quota-center-diamond {
  fill: var(--sa-quota-diamond-active);
}

@keyframes sa-quota-tip-in {
  from {
    opacity: 0;
    transform: translate3d(-4px, 0, 0) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
  }
}
.sa-quota-tip {
  position: fixed;
  z-index: ${POPOVER_Z_INDEX};
  padding: 5px 10px;
  max-width: calc(100vw - 16px);
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: 8px;
  background: var(--sa-quota-tip-bg);
  border: 1px solid var(--sa-quota-card-border);
  box-shadow: 0 8px 24px -6px rgba(0, 0, 0, 0.36), 0 2px 6px rgba(0, 0, 0, 0.18);
  color: var(--sa-text);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.35;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  user-select: none;
  backdrop-filter: blur(16px) saturate(1.3);
  -webkit-backdrop-filter: blur(16px) saturate(1.3);
  will-change: auto;
}
.sa-quota-tip.is-visible {
  will-change: transform, opacity;
  animation: sa-quota-tip-in 160ms var(--sa-ease-spring) both;
}
.sa-quota-tip[hidden] {
  display: none !important;
  will-change: auto;
}

.sa-quota-card {
  position: fixed;
  z-index: ${POPOVER_Z_INDEX};
  -webkit-app-region: no-drag;
  app-region: no-drag;
  width: 248px;
  max-width: calc(100vw - 16px);
  padding: 6px;
  border-radius: 12px;
  background: var(--sa-quota-card-bg);
  border: 1px solid var(--sa-quota-card-border);
  box-shadow: 0 16px 40px -10px rgba(0, 0, 0, 0.45), 0 4px 12px -2px rgba(0, 0, 0, 0.22);
  color: var(--sa-text);
  pointer-events: none;
  user-select: none;
  backdrop-filter: blur(22px) saturate(1.4);
  -webkit-backdrop-filter: blur(22px) saturate(1.4);
  transform-origin: bottom left;
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.94);
  will-change: auto;
}
.sa-quota-card[hidden] {
  display: none !important;
  will-change: auto;
}
.sa-quota-card.is-open {
  opacity: 1;
  pointer-events: auto;
  transform: translate3d(0, 0, 0) scale(1);
  will-change: transform, opacity;
  transition:
    transform var(--sa-motion-open) var(--sa-ease-spring),
    opacity calc(var(--sa-motion-open) * 0.68) ease-out;
}
.sa-quota-card.is-closing {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 8px, 0) scale(0.94);
  will-change: transform, opacity;
  transition:
    transform var(--sa-motion-close) var(--sa-ease-close),
    opacity var(--sa-motion-close) ease-in;
}
.sa-quota-card-head {
  padding: 6px 10px 7px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sa-quota-card-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.sa-quota-card-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--sa-text-muted);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-quota-card-status {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 500;
  line-height: 1.25;
  padding: 1px 6px;
  border-radius: 999px;
  white-space: nowrap;
  color: var(--sa-text-muted);
  background: color-mix(in srgb, var(--sa-text-muted) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--sa-text-muted) 26%, transparent);
}
.sa-quota-card-status[data-tone="warn"] {
  color: var(--sa-warn);
  background: color-mix(in srgb, var(--sa-warn) 14%, transparent);
  border-color: color-mix(in srgb, var(--sa-warn) 34%, transparent);
}
.sa-quota-card-status[data-tone="danger"] {
  color: var(--sa-danger);
  background: color-mix(in srgb, var(--sa-danger) 14%, transparent);
  border-color: color-mix(in srgb, var(--sa-danger) 42%, transparent);
}
.sa-quota-card-status[hidden] { display: none !important; }
.sa-quota-card-sub {
  font-size: 10.5px;
  color: var(--sa-text-muted);
  opacity: 0.88;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-quota-card-sub[hidden] { display: none !important; }
.sa-quota-card-sep {
  height: 1px;
  background: var(--sa-border);
  margin: 4px 4px;
}
.sa-quota-card-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sa-quota-card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  transition: background-color 120ms ease;
}
.sa-quota-card-row:hover {
  background: var(--sa-quota-card-hover);
}
.sa-quota-card-row[hidden] { display: none !important; }
.sa-quota-card-row-left {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.sa-quota-card-label {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--sa-text);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-quota-card-reset {
  font-size: 10.5px;
  color: var(--sa-text-muted);
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-quota-card-reset[hidden] { display: none !important; }
.sa-quota-card-val {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--sa-text-sec);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}
.sa-quota-card-val[data-tone="warn"] { color: var(--sa-warn); }
.sa-quota-card-val[data-tone="danger"] { color: var(--sa-danger); }
.sa-quota-card-action {
  appearance: none;
  width: 100%;
  margin: 0;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--sa-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 400;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  outline: none;
  transition: background-color 120ms ease, transform 120ms ease;
}
.sa-quota-card-action:hover {
  background: var(--sa-quota-card-hover);
}
.sa-quota-card-action:active {
  transform: scale(0.985);
}
.sa-quota-card-action:focus-visible {
  outline: 2px solid var(--sa-accent-border);
  outline-offset: -2px;
  background: var(--sa-quota-card-hover);
}
.sa-sub {
  font-size: 11px;
  color: var(--sa-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sa-chevron {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--sa-text-muted);
  transition: color 140ms ease;
}
.sa-anchor.is-open .sa-chevron {
  color: var(--sa-text);
}
.sa-unfold-path {
  transition: transform var(--sa-motion-open) var(--sa-ease-spring);
}
.sa-trigger[aria-expanded="true"] .sa-unfold-path:first-child {
  transform: translateY(-1.5px);
}
.sa-trigger[aria-expanded="true"] .sa-unfold-path:last-child {
  transform: translateY(1.5px);
}

.sa-popover {
  position: fixed;
  width: 274px;
  max-width: calc(100vw - 16px);
  -webkit-app-region: no-drag;
  app-region: no-drag;
  border-radius: 12px;
  background: var(--sa-pop-glass);
  box-shadow: 0 0 0 1px var(--sa-pop-ring), var(--sa-pop-shadow);
  backdrop-filter: blur(28px) saturate(1.5);
  -webkit-backdrop-filter: blur(28px) saturate(1.5);
  z-index: ${POPOVER_Z_INDEX};
  color: var(--sa-text);
  overflow: hidden;
  isolation: isolate;
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 9px, 0) scale(0.92);
  transform-origin: bottom left;
  will-change: auto;
}
.sa-accounts-view[hidden],
.sa-language-wheel[hidden] {
  display: none !important;
}
.sa-popover[hidden] {
  display: none !important;
  will-change: auto;
}
.sa-popover.is-open {
  opacity: 1;
  pointer-events: auto;
  transform: translate3d(0, 0, 0) scale(1);
  will-change: transform, opacity;
  transition:
    transform var(--sa-motion-open) var(--sa-ease-spring),
    opacity calc(var(--sa-motion-open) * 0.65) ease-out;
}
.sa-popover.is-closing {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 9px, 0) scale(0.92);
  will-change: transform, opacity;
  transition:
    transform var(--sa-motion-close) var(--sa-ease-close),
    opacity var(--sa-motion-close) ease-in;
}
:host([data-thinking-active="true"]) .sa-popover,
:host-context(html[data-ag-thinking-active="true"]) .sa-popover,
:host([data-thinking-active="true"]) .sa-quota-card,
:host-context(html[data-ag-thinking-active="true"]) .sa-quota-card,
:host([data-thinking-active="true"]) .sa-quota-tip,
:host-context(html[data-ag-thinking-active="true"]) .sa-quota-tip {
  backdrop-filter: blur(10px) saturate(1.18);
  -webkit-backdrop-filter: blur(10px) saturate(1.18);
}
.sa-pop-ring {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: inset 0 0 0 1px var(--sa-pop-inner-ring);
  z-index: 35;
}

.sa-pop-header {
  position: relative;
  z-index: 10;
  padding: 10px 12px 7px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.sa-pop-title {
  font-size: 11.5px;
  font-weight: 450;
  color: var(--sa-text-sec);
}
.sa-pop-head-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.sa-pop-count {
  font-size: 10.5px;
  color: var(--sa-text-muted);
  background: var(--sa-surface);
  border: 1px solid var(--sa-border);
  padding: 1px 7px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}
.sa-pop-count.is-partial-history {
  border-color: color-mix(in srgb, var(--sa-warn) 55%, var(--sa-border));
  color: var(--sa-text);
}
.sa-pop-partial-warn {
  margin: 0 10px 6px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--sa-warn) 45%, var(--sa-border));
  background: color-mix(in srgb, var(--sa-warn) 12%, var(--sa-surface));
  color: var(--sa-text);
  font-size: 10.5px;
  line-height: 1.35;
}

.sa-menu-surface {
  position: relative;
  z-index: 10;
  display: flex;
  flex-direction: column;
}
.sa-list {
  position: relative;
  z-index: 10;
  padding: 2px 6px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 244px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  isolation: isolate;
}
.sa-list::-webkit-scrollbar { width: 5px; height: 5px; }
.sa-list::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
.sa-list::-webkit-scrollbar-track,
.sa-list::-webkit-scrollbar-corner { background: transparent; }
.sa-list::-webkit-scrollbar-thumb { background: var(--sa-border); border-radius: 999px; }
.sa-list::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--sa-fg, #e4e4e7) 36%, transparent); }

.sa-hover-pill {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  border-radius: 8px;
  background: var(--sa-pill-bg);
  pointer-events: none;
  opacity: 0;
  box-sizing: border-box;
  will-change: auto;
}
.sa-popover.is-open .sa-hover-pill {
  will-change: transform, opacity;
}

.sa-opt-row {
  position: relative;
  z-index: 2;
  width: 100%;
  display: flex;
  align-items: center;
  border-radius: 8px;
  box-sizing: border-box;
}
.sa-opt {
  position: relative;
  z-index: 2;
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--sa-text);
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  text-align: left;
  outline: none;
  transition: color 140ms ease, transform 140ms ease, border-color 140ms ease, background-color 140ms ease;
}
.sa-opt-row.has-reauth .sa-opt {
  padding-right: 4px;
}
.sa-opt-row.has-reauth:not(.is-switching) .sa-opt-check {
  display: none;
}
.sa-opt:hover { color: var(--sa-text); }
.sa-opt:active { transform: scale(0.98); }
.sa-opt:focus-visible { outline: 2px solid var(--sa-accent-border); outline-offset: -2px; }
.sa-opt.is-active {
  border-color: color-mix(in srgb, var(--sa-accent-border) 34%, var(--sa-border));
}
.sa-opt.is-switching {
  border-color: var(--sa-accent-border);
  background: color-mix(in srgb, var(--sa-accent) 14%, transparent);
  animation: sa-switch-breathe 1.05s ease-in-out infinite;
}
@keyframes sa-switch-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.72; }
}
.sa-opt.is-suspended {
  opacity: 0.72;
}
.sa-opt-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sa-opt-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.sa-opt-name {
  font-size: 12.5px;
  font-weight: 450;
  color: var(--sa-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-opt-email {
  font-size: 11px;
  color: var(--sa-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-opt-quota {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 1px;
}
.sa-opt-bar {
  width: 44px;
  height: 4px;
  border-radius: 999px;
  background: var(--sa-track);
  overflow: hidden;
  flex-shrink: 0;
}
.sa-opt-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--sa-ok);
  transition: width 280ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease;
}
.sa-opt-fill[data-tone="warn"] { background: var(--sa-warn); }
.sa-opt-fill[data-tone="danger"] { background: var(--sa-danger); }
.sa-opt-qtext {
  font-size: 10.5px;
  color: var(--sa-text-sec);
  font-variant-numeric: tabular-nums;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-opt-qtext[data-tone="danger"] { color: var(--sa-danger); }
.sa-opt-qtext[data-tone="warn"] { color: var(--sa-warn); }
.sa-opt-auth-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 450;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: var(--sa-warn);
  background: color-mix(in srgb, var(--sa-warn) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--sa-warn) 34%, transparent);
  white-space: nowrap;
  flex-shrink: 0;
}
.sa-opt-reauth-inline {
  position: relative;
  z-index: 3;
  appearance: none;
  margin: 0 6px 0 2px;
  padding: 3px 7px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--sa-accent-text) 38%, transparent);
  background: color-mix(in srgb, var(--sa-accent-text) 12%, transparent);
  color: var(--sa-accent-text);
  font: inherit;
  font-size: 10px;
  font-weight: 450;
  line-height: 1.25;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  outline: none;
  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
}
.sa-opt-reauth-inline:hover {
  background: color-mix(in srgb, var(--sa-accent-text) 22%, transparent);
  border-color: color-mix(in srgb, var(--sa-accent-text) 56%, transparent);
}
.sa-opt-reauth-inline:active {
  transform: scale(0.96);
}
.sa-opt-reauth-inline:focus-visible {
  outline: 2px solid var(--sa-accent-border);
  outline-offset: 1px;
}
.sa-feedback-actions-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.sa-opt-check {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--sa-accent-text);
  opacity: 0;
}
.sa-opt.is-active .sa-opt-check { opacity: 1; }
.sa-opt.is-switching .sa-opt-check { opacity: 1; }
.sa-opt.is-switching .sa-opt-check svg { animation: sa-spin 760ms linear infinite; }

.sa-empty {
  padding: 12px 10px;
  font-size: 11.5px;
  color: var(--sa-text-muted);
  text-align: center;
}
.sa-feedback {
  position: relative;
  z-index: 15;
  margin: 4px 6px 6px;
  padding: 6px 9px;
  border-radius: 7px;
  background: var(--sa-surface);
  border: 1px solid var(--sa-border);
  font-size: 11px;
  line-height: 1.4;
  color: var(--sa-text-sec);
  word-break: break-word;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.sa-feedback[hidden] { display: none !important; }
.sa-feedback[data-tone="error"] {
  color: var(--sa-danger);
  border-color: color-mix(in srgb, var(--sa-danger) 42%, transparent);
}
.sa-feedback[data-tone="ok"] {
  color: var(--sa-ok);
  border-color: color-mix(in srgb, var(--sa-ok) 42%, transparent);
}
.sa-feedback-action {
  appearance: none;
  border: 1px solid color-mix(in srgb, currentColor 45%, transparent);
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: inherit;
  border-radius: 5px;
  padding: 3px 8px;
  font-size: 11px;
  font-weight: 450;
  line-height: 1.35;
  cursor: pointer;
}
.sa-feedback-action:hover {
  background: color-mix(in srgb, currentColor 20%, transparent);
}
.sa-feedback-action[hidden] { display: none !important; }
.sa-divider { position: relative; z-index: 10; height: 1px; background: var(--sa-border); margin: 2px 0; }
.sa-footer {
  position: relative;
  z-index: 10;
  padding: 4px 6px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sa-action-lang-preview,
#ag-sa-lang-preview,
.sa-lang-flag-slot,
#ag-sa-lang-flag,
.sa-lang-current-name,
#ag-sa-lang-current {
  display: none !important;
}

.sa-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.sa-language-wheel,
.sa-language-wheel-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--sa-lw-bg);
  color: var(--sa-text);
  user-select: none;
  -webkit-user-select: none;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  opacity: 0;
  transform: translate3d(0, 10px, 0);
  pointer-events: none;
  will-change: auto;
  transition:
    opacity 160ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sa-language-wheel.is-visible {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  pointer-events: auto;
  will-change: transform, opacity;
}
.sa-language-wheel.is-leaving {
  opacity: 0;
  transform: translate3d(0, 8px, 0);
  pointer-events: none;
  will-change: transform, opacity;
}
.sa-language-wheel * {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.sa-lw-top {
  flex: 0 0 auto;
  height: 40px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--sa-border);
  background: var(--sa-lw-bg);
  display: flex;
  align-items: center;
  gap: 5px;
}
.sa-lw-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--sa-text-sec);
  font: inherit;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.sa-lw-back:hover {
  background: var(--sa-hover);
  border-color: var(--sa-border);
  color: var(--sa-text);
}
.sa-lw-back:active { transform: scale(0.94); }
.sa-lw-back:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: -2px;
}
.sa-language-wheel[dir="rtl"] .sa-lw-back svg {
  transform: scaleX(-1);
}
.sa-lw-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--sa-text-sec);
  font: inherit;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.sa-lw-close:hover {
  background: var(--sa-hover);
  border-color: var(--sa-border);
  color: var(--sa-text);
}
.sa-lw-close:active { transform: scale(0.94); }
.sa-lw-close:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: -2px;
}
.sa-lw-search-wrap {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
}
.sa-lw-search-icon {
  position: absolute;
  inset-inline-start: 8px;
  width: 12px;
  height: 12px;
  color: var(--sa-text-muted);
  pointer-events: none;
}
.sa-lw-search {
  width: 100%;
  height: 28px;
  padding: 0 28px 0 26px;
  padding-inline-start: 26px;
  padding-inline-end: 28px;
  border-radius: 8px;
  border: 1px solid var(--sa-border);
  background: var(--sa-lw-input-bg);
  color: var(--sa-text);
  font: inherit;
  font-size: 11.5px;
  outline: none;
  user-select: text;
  -webkit-user-select: text;
  transition: border-color 140ms ease;
}
.sa-lw-search::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
}
.sa-lw-search::placeholder { color: var(--sa-text-muted); }
.sa-lw-search:focus {
  border-color: var(--sa-text-muted);
}
.sa-lw-count {
  position: absolute;
  inset-inline-end: 6px;
  font-size: 10px;
  color: var(--sa-text-muted);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  line-height: 1;
}
.sa-lw-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  background: var(--sa-lw-bg);
  cursor: grab;
  touch-action: none;
  outline: none;
  perspective: 680px;
}
.sa-lw-viewport.is-dragging,
.sa-lw-viewport.is-dragging * {
  cursor: grabbing !important;
}
.sa-lw-viewport::before,
.sa-lw-viewport::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  height: 46px;
  pointer-events: none;
  z-index: 5;
}
.sa-lw-viewport::before {
  top: 0;
  background: linear-gradient(to bottom, var(--sa-lw-fade) 18%, transparent 100%);
}
.sa-lw-viewport::after {
  bottom: 0;
  background: linear-gradient(to top, var(--sa-lw-fade) 22%, transparent 100%);
}
.sa-lw-focus-band {
  position: absolute;
  left: 8px;
  right: 8px;
  top: 50%;
  height: 44px;
  transform: translateY(-50%);
  border-radius: 10px;
  background: var(--sa-lw-focus-band);
  border: 1px solid var(--sa-border);
  pointer-events: none;
  z-index: 1;
}
.sa-lw-arrow-wrap {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 8;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.sa-language-wheel[dir="rtl"] .sa-lw-arrow-wrap {
  left: auto;
  right: 12px;
}
.sa-lw-arrow-svg {
  width: 15px;
  height: 15px;
  color: var(--sa-accent-text);
  will-change: transform;
}
.sa-lw-items-layer {
  position: absolute;
  inset: 0;
  z-index: 3;
}
.sa-lw-item {
  position: absolute;
  left: 34px;
  right: 12px;
  top: 50%;
  height: 42px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px 0 2px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--sa-text);
  font: inherit;
  text-align: start;
  transform-origin: left center;
  will-change: transform, opacity, filter;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
}
.sa-language-wheel[dir="rtl"] .sa-lw-item {
  left: 12px;
  right: 34px;
  padding: 0 2px 0 6px;
  transform-origin: right center;
}
.sa-lw-item:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: -2px;
}
.sa-lw-item-text {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
}
.sa-lw-native {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.22;
  letter-spacing: -0.01em;
  color: var(--sa-text);
  overflow: hidden;
  text-overflow: ellipsis;
}
.sa-lw-sub {
  font-size: 10.5px;
  font-weight: 400;
  line-height: 1.18;
  color: var(--sa-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}
.sa-lw-active-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--sa-accent);
  flex-shrink: 0;
  margin-inline-start: auto;
}
.sa-lw-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
  color: var(--sa-text-muted);
  font-size: 12px;
  z-index: 6;
}
.sa-lw-empty[hidden],
.sa-lw-float-pill[hidden] {
  display: none !important;
}
.sa-lw-touch-dot {
  position: absolute;
  left: 0;
  top: 0;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(148, 163, 184, 0.14);
  border: 1px solid var(--sa-border);
  transform: translate3d(-999px, -999px, 0) translate(-50%, -50%) scale(0.6);
  opacity: 0;
  pointer-events: none;
  z-index: 12;
  will-change: auto;
  transition: opacity 140ms ease;
}
.sa-lw-touch-dot.is-visible {
  opacity: 1;
  will-change: transform, opacity;
}
.sa-lw-footer {
  flex: 0 0 auto;
  padding: 6px 8px;
  border-top: 1px solid var(--sa-border);
  background: var(--sa-lw-bg);
  display: flex;
  align-items: center;
}
.sa-lw-float-pill {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--sa-lw-pill-bg);
  border: 1px solid var(--sa-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--sa-text);
  font: inherit;
  cursor: pointer;
  transition: opacity 140ms ease, border-color 140ms ease, background-color 140ms ease, transform 120ms ease;
}
.sa-lw-float-pill:hover {
  border-color: var(--sa-text-muted);
  background: var(--sa-hover);
}
.sa-lw-float-pill:active {
  transform: scale(0.98);
}
.sa-lw-float-pill:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: 1px;
}
.sa-lw-float-pill.is-scrolling {
  opacity: 0.56;
}
.sa-lw-pill-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1 1 auto;
}
.sa-lw-pill-native {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--sa-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sa-lw-pill-right {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.sa-lw-pill-iso {
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.03em;
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--sa-surface);
  border: 1px solid var(--sa-border);
  color: var(--sa-text-sec);
  font-variant-numeric: tabular-nums;
}
.sa-lw-pill-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--sa-accent-text);
}
.sa-action {
  position: relative;
  z-index: 10;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: none;
  background: transparent;
  color: var(--sa-text);
  font-size: 12px;
  font-weight: 400;
  border-radius: 7px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  outline: none;
  transition: color 140ms ease, background-color 140ms ease, transform 140ms ease;
}
.sa-action:hover:not(:disabled) { background: var(--sa-pill-bg); }
.sa-action:active:not(:disabled) { transform: scale(0.98); }
.sa-action:focus-visible { outline: 2px solid var(--sa-accent-border); outline-offset: -2px; background: var(--sa-pill-bg); }
.sa-action:disabled { opacity: 0.55; cursor: wait; }
.sa-action-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.sa-action-left svg { color: var(--sa-text-sec); flex-shrink: 0; }
.sa-action-left .sa-ico-done { display: none; color: var(--sa-ok, #34d399); }
.sa-action.is-refreshing .sa-ico-refresh,
.sa-action.is-spinning .sa-ico-refresh,
.sa-action.is-spin-once .sa-ico-refresh,
.sa-action.is-spinning svg.sa-ico-refresh,
.sa-action.is-spin-once svg.sa-ico-refresh {
  transform-origin: 50% 50%;
  animation: sa-spin 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
}
.sa-action.is-refreshing.is-spin-alt .sa-ico-refresh,
.sa-action.is-spinning.is-spin-alt .sa-ico-refresh {
  transform-origin: 50% 50%;
  animation: sa-spin-alt 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
}
.sa-action.is-refresh-done .sa-ico-refresh { display: none; }
.sa-action.is-refresh-done .sa-ico-done { display: inline-block; }
.sa-list.is-syncing-subtle,
.sa-quota-ring-btn.is-syncing-subtle,
.sa-quota-card.is-syncing-subtle {
  animation: sa-subtle-breathe 960ms cubic-bezier(0.22, 1, 0.36, 1) 2;
}

@keyframes sa-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes sa-spin-alt {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes sa-subtle-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.8; }
}
@keyframes sa-item-reveal {
  0% {
    opacity: 0;
    transform: translate3d(0, 4px, 0);
    filter: blur(2px);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0);
    filter: blur(0px);
  }
}
@keyframes sa-value-dock-up {
  0% {
    opacity: 0;
    transform: translate3d(0, 7px, 0) scale(0.96);
    filter: blur(3px);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
    filter: blur(0px);
  }
}
@keyframes sa-trigger-settle {
  0% { transform: scale(0.975); }
  55% { transform: scale(1.018); }
  100% { transform: scale(1); }
}
@keyframes sa-check-draw {
  0% {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    opacity: 0.3;
  }
  100% {
    stroke-dasharray: 1;
    stroke-dashoffset: 0;
    opacity: 1;
  }
}
@keyframes sa-check-glow {
  0% { transform: scale(0.86); }
  65% { transform: scale(1.08); }
  100% { transform: scale(1); }
}

.sa-anim-item-reveal {
  animation: sa-item-reveal var(--sa-motion-item) var(--sa-ease-spring) both;
}
.sa-anim-dock-up {
  animation: sa-value-dock-up var(--sa-motion-open) var(--sa-ease-spring) both;
}
.sa-anim-trigger-settle {
  animation: sa-trigger-settle var(--sa-motion-open) var(--sa-ease-spring) both;
}
.sa-anim-check-draw {
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
  animation: sa-check-draw var(--sa-motion-check) cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sa-anim-check-glow {
  animation: sa-check-glow var(--sa-motion-check) var(--sa-ease-spring) both;
}

@media (prefers-reduced-motion: reduce) {
  .sa-trigger, .sa-avatar-btn, .sa-chevron, .sa-unfold-path, .sa-popover, .sa-hover-pill,
  .sa-opt-row, .sa-opt, .sa-opt-reauth-inline, .sa-opt.is-switching, .sa-opt.is-switching .sa-opt-check svg,
  .sa-action, .sa-anim-item-reveal, .sa-anim-dock-up,
  .sa-anim-trigger-settle, .sa-anim-check-draw, .sa-anim-check-glow,
  .sa-action.is-spinning svg, .sa-action.is-spin-once svg,
  .sa-action.is-refreshing .sa-ico-refresh, .sa-action.is-refreshing.is-spin-alt .sa-ico-refresh,
  .sa-list.is-syncing-subtle, .sa-quota-ring-btn.is-syncing-subtle, .sa-quota-card.is-syncing-subtle,
  .sa-opt-fill,
  .sa-quota-ring-btn, .sa-quota-arc-fill, .sa-quota-arc-track,
  .sa-quota-card, .sa-quota-tip,
  .sa-language-wheel, .sa-language-wheel-overlay, .sa-lw-float-pill, .sa-lw-touch-dot, .sa-lw-close, .sa-lw-back {
    transition: none !important;
    animation: none !important;
    filter: none !important;
    will-change: auto !important;
  }
}
:host([data-ag-lite-mode="true"]),
:host-context(html[data-ag-lite-mode="true"]),
:host-context(body[data-ag-lite-mode="true"]) {
  --sa-pop-glass: #1b1c22;
  --sa-pop-ring: rgba(255, 255, 255, 0.22);
  --sa-pop-inner-ring: transparent;
  --sa-pop-shadow: none;
  --sa-quota-card-bg: #1b1c22;
  --sa-quota-card-border: rgba(255, 255, 255, 0.22);
  --sa-quota-tip-bg: #20222a;
  --sa-lw-bg: #1b1c22;
  --sa-lw-fade: #1b1c22;
  --sa-lw-pill-bg: #252833;
  --sa-lw-input-bg: #252833;
  --sa-text: #f4f4f7;
  --sa-text-sec: #c8cbd4;
  --sa-text-muted: #9a9fab;
  --sa-border: rgba(255, 255, 255, 0.16);
}
:host([data-ag-lite-mode="true"][data-theme="light"]),
:host([data-ag-lite-mode="true"][data-panel-tone="light"]),
:host([data-theme="light"]):host-context(html[data-ag-lite-mode="true"]),
:host([data-panel-tone="light"]):host-context(html[data-ag-lite-mode="true"]),
:host([data-theme="light"]):host-context(body[data-ag-lite-mode="true"]),
:host([data-panel-tone="light"]):host-context(body[data-ag-lite-mode="true"]) {
  --sa-pop-glass: #ffffff;
  --sa-pop-ring: rgba(15, 23, 42, 0.22);
  --sa-pop-inner-ring: transparent;
  --sa-pop-shadow: none;
  --sa-quota-card-bg: #ffffff;
  --sa-quota-card-border: rgba(15, 23, 42, 0.22);
  --sa-quota-tip-bg: #ffffff;
  --sa-lw-bg: #ffffff;
  --sa-lw-fade: #ffffff;
  --sa-lw-pill-bg: #f1f5f9;
  --sa-lw-input-bg: #f1f5f9;
  --sa-text: #111827;
  --sa-text-sec: #374151;
  --sa-text-muted: #4b5563;
  --sa-border: rgba(15, 23, 42, 0.16);
}
:host([data-ag-lite-mode="true"]) .sa-popover,
:host([data-ag-lite-mode="true"]) .sa-quota-card,
:host([data-ag-lite-mode="true"]) .sa-quota-tip,
:host-context(html[data-ag-lite-mode="true"]) .sa-popover,
:host-context(html[data-ag-lite-mode="true"]) .sa-quota-card,
:host-context(html[data-ag-lite-mode="true"]) .sa-quota-tip,
:host-context(body[data-ag-lite-mode="true"]) .sa-popover,
:host-context(body[data-ag-lite-mode="true"]) .sa-quota-card,
:host-context(body[data-ag-lite-mode="true"]) .sa-quota-tip {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-shadow: 0 0 0 1px var(--sa-pop-ring) !important;
}
:host([data-ag-lite-mode="true"]) *,
:host([data-ag-lite-mode="true"]) *::before,
:host([data-ag-lite-mode="true"]) *::after,
:host-context(html[data-ag-lite-mode="true"]) *,
:host-context(html[data-ag-lite-mode="true"]) *::before,
:host-context(html[data-ag-lite-mode="true"]) *::after,
:host-context(body[data-ag-lite-mode="true"]) *,
:host-context(body[data-ag-lite-mode="true"]) *::before,
:host-context(body[data-ag-lite-mode="true"]) *::after {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  animation: none !important;
  animation-play-state: paused !important;
  transition: none !important;
  transition-duration: 0s !important;
  will-change: auto !important;
}
:host([data-ag-lite-mode="true"]) .sa-xmas-hat,
:host([data-ag-lite-mode="true"]) .sa-lw-item,
:host-context(html[data-ag-lite-mode="true"]) .sa-xmas-hat,
:host-context(html[data-ag-lite-mode="true"]) .sa-lw-item,
:host-context(body[data-ag-lite-mode="true"]) .sa-xmas-hat,
:host-context(body[data-ag-lite-mode="true"]) .sa-lw-item {
  filter: none !important;
}
:host([data-ag-lite-mode="true"]) .sa-plan.ag-plan-tier-badge,
:host-context(html[data-ag-lite-mode="true"]) .sa-plan.ag-plan-tier-badge,
:host-context(body[data-ag-lite-mode="true"]) .sa-plan.ag-plan-tier-badge,
:host([data-ag-lite-mode="true"]) .sa-avatar.is-profile-link:hover,
:host-context(html[data-ag-lite-mode="true"]) .sa-avatar.is-profile-link:hover,
:host-context(body[data-ag-lite-mode="true"]) .sa-avatar.is-profile-link:hover {
  box-shadow: none !important;
  text-shadow: none !important;
}
:host([data-ag-lite-mode="true"]) .sa-avatar-btn:active,
:host([data-ag-lite-mode="true"]) .sa-trigger:active,
:host([data-ag-lite-mode="true"]) .sa-opt:active,
:host([data-ag-lite-mode="true"]) .sa-action:active,
:host([data-ag-lite-mode="true"]) .sa-quota-ring-btn:active,
:host-context(html[data-ag-lite-mode="true"]) .sa-avatar-btn:active,
:host-context(html[data-ag-lite-mode="true"]) .sa-trigger:active,
:host-context(html[data-ag-lite-mode="true"]) .sa-opt:active,
:host-context(html[data-ag-lite-mode="true"]) .sa-action:active,
:host-context(html[data-ag-lite-mode="true"]) .sa-quota-ring-btn:active,
:host-context(body[data-ag-lite-mode="true"]) .sa-avatar-btn:active,
:host-context(body[data-ag-lite-mode="true"]) .sa-trigger:active,
:host-context(body[data-ag-lite-mode="true"]) .sa-opt:active,
:host-context(body[data-ag-lite-mode="true"]) .sa-action:active,
:host-context(body[data-ag-lite-mode="true"]) .sa-quota-ring-btn:active {
  transform: none !important;
}
`.trim();
  }

  function buildTriggerMarkup() {
    return `
<div id="ag-sa-anchor" class="sa-anchor">
  <div class="sa-row">
  <button id="ag-sa-avatar-btn" class="sa-avatar-btn is-profile-link" type="button" data-om-profile-entry="sidebar-avatar">
    <span id="ag-sa-avatar-ring" class="sa-avatar-ring" data-paid-ring="false" aria-hidden="true">
      <span class="sa-avatar-ring-gap">
        <span id="ag-sa-avatar" class="sa-avatar is-profile-link" aria-hidden="true">
          <span id="ag-sa-avatar-text">?</span>
        </span>
      </span>
      <span id="ag-sa-status-dot" class="sa-status-dot" data-tone="muted"></span>
      <span id="ag-sa-xmas-hat" class="sa-xmas-hat ag-active-avatar-hat" data-ag-active-avatar-hat="true" aria-hidden="true"><svg class="sa-xmas-hat-svg" viewBox="-26 -26 52 52" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><linearGradient id="ag-sa-xhat-red" x1="-2" y1="-24" x2="21" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FF5464"/><stop offset="48%" stop-color="#E52234"/><stop offset="100%" stop-color="#B91C1C"/></linearGradient><linearGradient id="ag-sa-xhat-brim" x1="-4" y1="-20" x2="18" y2="-6" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="68%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#E2E8F0"/></linearGradient><radialGradient id="ag-sa-xhat-pom" cx="36%" cy="34%" r="68%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="65%" stop-color="#F1F5F9"/><stop offset="100%" stop-color="#CBD5E1"/></radialGradient></defs><path class="sa-xmas-hat-body" d="M -3.14 -17.83 C 0.5 -24.6, 11.4 -26.2, 18.2 -20.8 C 22.8 -17.1, 23.4 -9.2, 21.85 -1.15 L 19.55 -1.45 C 19.85 -4.4, 18.6 -6.4, 16.54 -7.36 A 18.1 18.1 0 0 0 -3.14 -17.83 Z" fill="url(#ag-sa-xhat-red)" stroke="#991B1B" stroke-width="0.38" stroke-linejoin="round"/><path d="M 1.2 -21.4 C 6.8 -24.0, 13.4 -22.9, 17.2 -18.8" stroke="rgba(255,255,255,0.36)" stroke-width="1.15" stroke-linecap="round"/><path d="M 14.8 -13.6 C 18.0 -11.4, 19.8 -8.2, 20.2 -4.5" stroke="rgba(127,29,29,0.34)" stroke-width="0.9" stroke-linecap="round"/><path class="sa-xmas-hat-brim" d="M -4.48 -19.39 A 19.9 19.9 0 0 1 18.58 -7.13 A 1.85 1.85 0 0 1 15.12 -5.81 A 16.2 16.2 0 0 0 -3.64 -15.78 A 1.85 1.85 0 0 1 -4.48 -19.39 Z" fill="url(#ag-sa-xhat-brim)" stroke="rgba(148,163,184,0.44)" stroke-width="0.45" stroke-linejoin="round"/><circle class="sa-xmas-hat-pom" cx="20.85" cy="-0.45" r="2.45" fill="url(#ag-sa-xhat-pom)" stroke="rgba(148,163,184,0.48)" stroke-width="0.45"/></svg></span>
    </span>
  </button>
  <div id="ag-sa-trigger" class="sa-trigger" role="button" tabindex="0" aria-haspopup="menu" aria-expanded="false" aria-controls="ag-sa-popover">
    <span class="sa-meta">
      <span class="sa-name-row">
        <span id="ag-sa-name" class="sa-name">--</span>
        <span id="ag-sa-plan" class="sa-plan">--</span>
        <button id="ag-sa-quota-ring" class="sa-quota-ring-btn" type="button" aria-label="模型额度" aria-haspopup="dialog" aria-expanded="false" data-state="unknown" hidden>
          <svg class="sa-quota-ring-svg" viewBox="0 0 20 20" width="20" height="20" fill="none" shape-rendering="geometricPrecision" aria-hidden="true">
            <path id="ag-sa-quota-5h-hit" class="sa-quota-arc-hit" data-quota-arc="5h" d="M 5.53 3.85 A 7.6 7.6 0 0 1 14.47 3.85"/>
            <path id="ag-sa-quota-5h-track" class="sa-quota-arc-track" data-quota-arc="5h" d="M 5.53 3.85 A 7.6 7.6 0 0 1 14.47 3.85" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0"/>
            <path id="ag-sa-quota-5h-fill" class="sa-quota-arc-fill" data-quota-arc="5h" d="M 5.53 3.85 A 7.6 7.6 0 0 1 14.47 3.85" pathLength="100" stroke-dasharray="0 100" stroke-dashoffset="0"/>
            <path id="ag-sa-quota-week-hit" class="sa-quota-arc-hit" data-quota-arc="weekly" d="M 16.45 5.97 A 7.6 7.6 0 1 1 3.55 5.97"/>
            <path id="ag-sa-quota-week-track" class="sa-quota-arc-track" data-quota-arc="weekly" d="M 16.45 5.97 A 7.6 7.6 0 1 1 3.55 5.97" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0"/>
            <path id="ag-sa-quota-week-fill" class="sa-quota-arc-fill" data-quota-arc="weekly" d="M 16.45 5.97 A 7.6 7.6 0 1 1 3.55 5.97" pathLength="100" stroke-dasharray="0 100" stroke-dashoffset="0"/>
            <rect id="ag-sa-quota-center" class="sa-quota-center-diamond" x="8.35" y="8.35" width="3.3" height="3.3" rx="0.65" transform="rotate(45 10 10)"/>
          </svg>
        </button>
      </span>
      <span id="ag-sa-sub" class="sa-sub">--</span>
    </span>
    <span id="ag-sa-chevron" class="sa-chevron" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path class="sa-unfold-path" d="M7 10l5-5 5 5"/>
        <path class="sa-unfold-path" d="M7 14l5 5 5-5"/>
      </svg>
    </span>
  </div>
  </div>
</div>`.trim();
  }

  function buildQuotaPortalMarkup() {
    return `
<div id="ag-sa-quota-tooltip" class="sa-quota-tip" role="tooltip" hidden></div>
<div id="ag-sa-quota-card" class="sa-quota-card" role="dialog" aria-label="模型额度详情" hidden>
  <div class="sa-quota-card-head">
    <div class="sa-quota-card-head-row">
      <div id="ag-sa-quota-card-title" class="sa-quota-card-title">--</div>
      <span id="ag-sa-quota-card-status" class="sa-quota-card-status" hidden></span>
    </div>
    <div id="ag-sa-quota-card-sub" class="sa-quota-card-sub" hidden></div>
  </div>
  <div class="sa-quota-card-sep" aria-hidden="true"></div>
  <div class="sa-quota-card-rows">
    <div id="ag-sa-quota-row-5h" class="sa-quota-card-row" data-window="5h">
      <div class="sa-quota-card-row-left">
        <span id="ag-sa-quota-lbl-5h" class="sa-quota-card-label">${t('sidebarAccount.quota5h')}</span>
        <span id="ag-sa-quota-reset-5h" class="sa-quota-card-reset" hidden></span>
      </div>
      <span id="ag-sa-quota-val-5h" class="sa-quota-card-val">--</span>
    </div>
    <div id="ag-sa-quota-row-week" class="sa-quota-card-row" data-window="weekly">
      <div class="sa-quota-card-row-left">
        <span id="ag-sa-quota-lbl-week" class="sa-quota-card-label">${t('sidebarAccount.quotaWeekly')}</span>
        <span id="ag-sa-quota-reset-week" class="sa-quota-card-reset" hidden></span>
      </div>
      <span id="ag-sa-quota-val-week" class="sa-quota-card-val">--</span>
    </div>
    <div id="ag-sa-quota-row-credits" class="sa-quota-card-row" data-window="credits" hidden>
      <div class="sa-quota-card-row-left">
        <span id="ag-sa-quota-lbl-credits" class="sa-quota-card-label">${t('sidebarAccount.quotaCredits')}</span>
      </div>
      <span id="ag-sa-quota-val-credits" class="sa-quota-card-val">--</span>
    </div>
  </div>
  <div class="sa-quota-card-sep" aria-hidden="true"></div>
  <button id="ag-sa-quota-manage-btn" class="sa-quota-card-action" type="button">
    <span id="ag-sa-quota-manage-lbl">${t('sidebarAccount.manageUsage')}</span>
  </button>
</div>`.trim();
  }

  function buildPopoverMarkup() {
    return `
<div id="ag-sa-popover" class="sa-popover" role="menu" hidden>
  <div class="sa-pop-ring" aria-hidden="true"></div>
  <div id="ag-sa-accounts-view" class="sa-accounts-view">
  <div class="sa-pop-header">
    <span id="ag-sa-pop-title" class="sa-pop-title"></span>
    <span class="sa-pop-head-right">
      <span id="ag-sa-pop-api-val" class="sa-pop-count" hidden style="font-variant-numeric:tabular-nums;"></span>
      <span id="ag-sa-pop-count" class="sa-pop-count">0</span>
    </span>
  </div>
  <div id="ag-sa-pop-partial-warn" class="sa-pop-partial-warn" data-partial-history="false" role="status" hidden></div>
  <div id="ag-sa-surface" class="sa-menu-surface">
    <div id="ag-sa-top-actions" class="sa-top-actions" style="padding:4px 6px 2px;">
      <button id="ag-sa-act-profile" class="sa-action" type="button" role="menuitem" data-om-profile-entry="sidebar-menu">
        <span class="sa-action-left">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.2c.6-2.4 2.4-3.7 5-3.7s4.4 1.3 5 3.7"/></svg>
          <span id="ag-sa-lbl-profile"></span>
        </span>
      </button>
    </div>
    <div id="ag-sa-top-divider" class="sa-divider"></div>
    <div id="ag-sa-list" class="sa-list" role="group">
      <div id="ag-sa-hover-pill" class="sa-hover-pill" aria-hidden="true"></div>
    </div>
    <div id="ag-sa-feedback" class="sa-feedback" role="status" aria-live="polite" hidden>
      <span id="ag-sa-feedback-text" class="sa-feedback-text"></span>
      <div class="sa-feedback-actions-row">
        <button id="ag-sa-feedback-action" class="sa-feedback-action" type="button" hidden></button>
        <button id="ag-sa-feedback-action-secondary" class="sa-feedback-action" type="button" hidden></button>
      </div>
    </div>
    <div class="sa-divider"></div>
    <div id="ag-sa-footer" class="sa-footer">
      <button id="ag-sa-act-refresh" class="sa-action" type="button" role="menuitem" data-refresh-state="idle">
        <span class="sa-action-left">
          <svg class="sa-ico-refresh" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg>
          <svg class="sa-ico-done" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.4L6.5 11.7L12.8 4.8"/></svg>
          <span id="ag-sa-lbl-refresh"></span>
        </span>
      </button>
      <button id="ag-sa-act-add" class="sa-action" type="button" role="menuitem">
        <span class="sa-action-left">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>
          <span id="ag-sa-lbl-add"></span>
        </span>
      </button>
      <button id="ag-sa-act-accounts" class="sa-action" type="button" role="menuitem">
        <span class="sa-action-left">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.2" cy="5.2" r="2.3"/><path d="M2.2 12.8c.4-2.1 2-3.3 4-3.3s3.6 1.2 4 3.3"/><path d="M11 4.5h3M11 7.5h3M11 10.5h2.2"/></svg>
          <span id="ag-sa-lbl-accounts"></span>
        </span>
      </button>
      <button id="ag-sa-act-language" class="sa-action" type="button" role="menuitem" aria-haspopup="listbox" aria-expanded="false">
        <span class="sa-action-left">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
          <span id="ag-sa-lbl-language"></span>
        </span>
        <span id="ag-sa-lang-preview" class="sa-action-lang-preview" hidden aria-hidden="true">
          <span id="ag-sa-lang-flag" class="sa-lang-flag-slot" aria-hidden="true"></span>
          <span id="ag-sa-lang-current" class="sa-lang-current-name"></span>
        </span>
      </button>
      <button id="ag-sa-act-settings" class="sa-action" type="button" role="menuitem">
        <span class="sa-action-left">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M13.2 8a5.2 5.2 0 0 0-.08-.9l1.38-1.08-1.3-2.25-1.66.52a5.2 5.2 0 0 0-1.56-.9L9.65 1.7h-2.6l-.33 1.69a5.2 5.2 0 0 0-1.56.9l-1.66-.52-1.3 2.25L3.58 7.1a5.2 5.2 0 0 0 0 1.8l-1.38 1.08 1.3 2.25 1.66-.52c.47.38 1 .68 1.56.9l.33 1.69h2.6l.33-1.69c.56-.22 1.09-.52 1.56-.9l1.66.52 1.3-2.25-1.38-1.08c.05-.3.08-.6.08-.9Z"/></svg>
          <span id="ag-sa-lbl-settings"></span>
        </span>
      </button>
    </div>
  </div>
  </div>
  <div id="ag-sa-language-view" class="sa-language-wheel sa-language-wheel-overlay" role="region" aria-labelledby="ag-sa-language-title" hidden></div>
</div>`.trim();
  }

  function computeRelativeBoxInList(listEl, targetEl) {
    if (!listEl || !targetEl || !listEl.contains(targetEl)) return null;
    const x = Number(targetEl.offsetLeft || 0);
    const y = Number(targetEl.offsetTop || 0);
    const w = Number(targetEl.offsetWidth || 0);
    const h = Number(targetEl.offsetHeight || 0);
    if (w > 0 && h > 0) {
      return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    }
    const lRect = listEl.getBoundingClientRect?.();
    const tRect = targetEl.getBoundingClientRect?.();
    if (!lRect || !tRect || tRect.width <= 0 || tRect.height <= 0) return null;
    return {
      x: Math.round(tRect.left - lRect.left + Number(listEl.scrollLeft || 0)),
      y: Math.round(tRect.top - lRect.top + Number(listEl.scrollTop || 0)),
      w: Math.round(tRect.width),
      h: Math.round(tRect.height)
    };
  }

  function updateMagneticPill(targetEl, animate = true) {
    if (!shadowRoot) return;
    const listEl = getPopEl('ag-sa-list');
    const pill = getPopEl('ag-sa-hover-pill');
    if (!listEl || !pill) return;
    const pillTarget = targetEl?.closest?.('.sa-opt-row') || targetEl;
    const isValidTarget = Boolean(
      pillTarget
      && listEl.contains(pillTarget)
      && (pillTarget.classList?.contains?.('sa-opt-row') || pillTarget.classList?.contains?.('sa-opt'))
    );
    if (!targetEl || !menuOpen || !isValidTarget) {
      pill.style.opacity = '0';
      activeHoverEl = null;
      return;
    }
    try {
      const box = computeRelativeBoxInList(listEl, pillTarget);
      if (!box) {
        pill.style.opacity = '0';
        return;
      }
      const reduced = shouldSkipMotion();
      pill.style.transition = (!reduced && animate && pillReady)
        ? 'transform var(--sa-motion-pill) var(--sa-ease-spring), width var(--sa-motion-pill) var(--sa-ease-spring), height var(--sa-motion-pill) var(--sa-ease-spring), opacity 140ms ease'
        : (reduced ? 'none' : 'opacity 120ms ease');
      pill.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
      pill.style.width = `${box.w}px`;
      pill.style.height = `${box.h}px`;
      pill.style.opacity = '1';
      activeHoverEl = pillTarget;
      pillReady = true;
    } catch { }
  }

  function playSwitchDockAnimation() {
    if (!shadowRoot || shouldSkipMotion()) return;
    const nameEl = shadowRoot.getElementById('ag-sa-name');
    const trig = shadowRoot.getElementById('ag-sa-trigger');
    if (nameEl) {
      nameEl.classList.remove('sa-anim-dock-up');
      void nameEl.offsetWidth;
      nameEl.classList.add('sa-anim-dock-up');
    }
    if (trig) {
      trig.classList.remove('sa-anim-trigger-settle');
      void trig.offsetWidth;
      trig.classList.add('sa-anim-trigger-settle');
    }
  }

  function applyStaggerRevealToMenuItems() {
    if (!shadowRoot || shouldSkipMotion()) return;
    const items = popQueryAll('#ag-sa-list .sa-opt-row, #ag-sa-footer .sa-action');
    for (let i = 0; i < items.length; i++) {
      const node = items[i];
      node.classList.remove('sa-anim-item-reveal');
      node.style.animationDelay = `${Math.min(i, 7) * 18}ms`;
      void node.offsetWidth;
      node.classList.add('sa-anim-item-reveal');
    }
  }

  function resolveFloatingViewportBounds(anchorEl = null) {
    const winRef = (typeof document !== 'undefined' && document.defaultView)
      || (typeof window !== 'undefined' ? window : null);
    const rawVw = Number(winRef?.innerWidth) || Number(typeof document !== 'undefined' && document.documentElement?.clientWidth) || 1280;
    const rawVh = Number(winRef?.innerHeight) || Number(typeof document !== 'undefined' && document.documentElement?.clientHeight) || 800;
    const vw = Math.max(160, rawVw);
    const vh = Math.max(140, rawVh);
    let minX = 8;
    let maxX = Math.max(minX + 120, vw - 8);
    let minY = 8;
    let maxY = Math.max(minY + 100, vh - 8);
    try {
      const sheetCandidate = (anchorEl && typeof anchorEl.closest === 'function' ? anchorEl.closest('.agy-sheet') : null)
        || ((!anchorEl || anchorEl === hostEl || shadowRoot?.contains?.(anchorEl)) && hostEl && typeof hostEl.closest === 'function'
          ? hostEl.closest('.agy-sheet')
          : null);
      if (sheetCandidate && typeof sheetCandidate.getBoundingClientRect === 'function') {
        const sr = sheetCandidate.getBoundingClientRect();
        if (sr && sr.width > 0 && sr.height > 0 && (sr.left > 40 || sr.width >= 290)) {
          const candLeft = Math.max(minX, Math.round(sr.left) + 8);
          const candRight = Math.min(maxX, Math.round(sr.right) - 8);
          const candTop = Math.max(minY, Math.round(sr.top) + 8);
          const candBottom = Math.min(maxY, Math.round(sr.bottom) - 8);
          if (candRight - candLeft >= 180) {
            minX = candLeft;
            maxX = candRight;
          }
          if (candBottom - candTop >= 140) {
            minY = candTop;
            maxY = candBottom;
          }
        }
      }
    } catch { }
    return { vw, vh, minX, maxX, minY, maxY };
  }

  function positionPopover(explicitAnchor = null) {
    if (!shadowRoot) return;
    const pop = getPopEl('ag-sa-popover');
    const activeAnchor = (explicitAnchor && typeof explicitAnchor.getBoundingClientRect === 'function')
      ? explicitAnchor
      : ((menuAnchorOverride && menuAnchorOverride.isConnected !== false && typeof menuAnchorOverride.getBoundingClientRect === 'function')
        ? menuAnchorOverride
        : (shadowRoot.getElementById('ag-sa-anchor') || shadowRoot.getElementById('ag-sa-trigger')));
    if (!pop || !activeAnchor || !menuOpen) return;
    try {
      const rect = activeAnchor.getBoundingClientRect?.();
      const bounds = resolveFloatingViewportBounds(activeAnchor);
      const availW = Math.max(120, bounds.maxX - bounds.minX);
      const availH = Math.max(120, bounds.maxY - bounds.minY);
      const baseW = 274;
      const targetW = Math.min(baseW, availW);
      pop.style.width = `${targetW}px`;
      pop.style.maxHeight = `${availH}px`;
      const preRect = pop.getBoundingClientRect?.();
      const rawW = Number(pop.offsetWidth) > 0
        ? Number(pop.offsetWidth)
        : (Number(preRect?.width) > 0 ? Number(preRect.width) : targetW);
      const popW = Math.max(120, Math.min(availW, Math.round(rawW)));
      if (popW !== targetW && !(Number(pop.offsetWidth) > 0)) {
        pop.style.width = `${popW}px`;
      }
      const rawH = Number(pop.offsetHeight) > 0
        ? Number(pop.offsetHeight)
        : (Number(preRect?.height) > 0 ? Number(preRect.height) : 340);
      const measuredH = Math.max(100, Math.min(availH, Math.round(rawH)));
      const hasAnchorRect = Boolean(rect && (rect.width > 0 || rect.height > 0 || rect.left !== 0 || rect.top !== 0));
      let left = hasAnchorRect ? Math.round(rect.left) : bounds.minX;
      if (left + popW > bounds.maxX) left = Math.max(bounds.minX, bounds.maxX - popW);
      if (left < bounds.minX) left = bounds.minX;

      const gap = explicitAnchor || menuAnchorOverride ? 8 : 6;
      let bottom;
      if (hasAnchorRect) {
        const spaceAbove = Math.round(rect.top) - bounds.minY - gap;
        const spaceBelow = bounds.maxY - Math.round(rect.bottom) - gap;
        if (spaceAbove < measuredH && spaceBelow > spaceAbove && spaceAbove < 140) {
          const downTop = Math.max(bounds.minY, Math.min(bounds.maxY - measuredH, Math.round(rect.bottom + gap)));
          bottom = bounds.vh - downTop - measuredH;
        } else {
          bottom = Math.round(bounds.vh - rect.top + gap);
        }
      } else {
        bottom = Math.max(8, bounds.vh - bounds.maxY + 48);
      }
      const minBottom = Math.max(8, bounds.vh - bounds.maxY);
      const maxBottom = Math.max(minBottom, bounds.vh - bounds.minY - measuredH);
      bottom = Math.max(minBottom, Math.min(maxBottom, bottom));
      const finalTop = Math.max(bounds.minY, Math.min(bounds.maxY - measuredH, bounds.vh - bottom - measuredH));

      pop.style.left = `${left}px`;
      pop.style.bottom = `${bottom}px`;
      pop.style.top = 'auto';
      if (popoverHostEl) {
        popoverHostEl.hidden = false;
        popoverHostEl.style.left = `${left}px`;
        popoverHostEl.style.top = `${finalTop}px`;
        popoverHostEl.style.bottom = 'auto';
        popoverHostEl.style.right = 'auto';
        popoverHostEl.style.width = `${popW}px`;
        popoverHostEl.style.height = `${measuredH}px`;
        popoverHostEl.style.pointerEvents = 'auto';
        popoverHostEl.style.webkitAppRegion = 'no-drag';
        popoverHostEl.style.appRegion = 'no-drag';
      }
    } catch { }
  }

  function clearCloseTransitionListener() {
    if (closeTransitionCleanup) {
      try { closeTransitionCleanup(); } catch { }
      closeTransitionCleanup = null;
    }
  }

  function clearQuotaCloseTransitionListener() {
    if (quotaCloseTransitionCleanup) {
      try { quotaCloseTransitionCleanup(); } catch { }
      quotaCloseTransitionCleanup = null;
    }
  }

  function readDocThinkingActive() {
    try {
      const doc = hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      return doc?.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === 'true';
    } catch {
      return false;
    }
  }

  function syncThinkingActive() {
    const active = readDocThinkingActive();
    thinkingActive = active;
    const targets = [hostEl, popoverHostEl, quotaPortalHostEl];
    for (let i = 0; i < targets.length; i += 1) {
      const node = targets[i];
      if (!node) continue;
      if (active) {
        setAttrIfChanged(node, HOST_THINKING_ATTR, 'true');
      } else {
        removeAttrIfPresent(node, HOST_THINKING_ATTR);
      }
    }
    return active;
  }

  function syncLiteModeActive(ev = null) {
    if (disposed) return false;
    if (ev) {
      const domFlag = readDocLiteModeFlag();
      const evFlag = extractLiteModeEventFlag(ev);
      if (domFlag !== null) {
        liteModeEventState = null;
      } else if (evFlag !== null) {
        liteModeEventState = evFlag;
      } else {
        liteModeEventState = null;
      }
    }
    const active = isLiteModeActive();
    liteModeActive = active;
    const targets = [hostEl, popoverHostEl, quotaPortalHostEl];
    for (let i = 0; i < targets.length; i += 1) {
      const node = targets[i];
      if (!node) continue;
      if (active) {
        setAttrIfChanged(node, LITE_MODE_ATTR, 'true');
      } else {
        removeAttrIfPresent(node, LITE_MODE_ATTR);
      }
    }
    if (languageWheelCtrl && typeof languageWheelCtrl.syncLiteMode === 'function') {
      try { languageWheelCtrl.syncLiteMode(); } catch { }
    }
    return active;
  }

  function syncThinkingObserverState() {
    const hasOpenOverlay = Boolean(menuOpen || quotaCardOpen || hoveredQuotaArc);
    if (disposed || !hasOpenOverlay || isDocHidden()) {
      if (thinkingAttrObserver && thinkingObserverActive) {
        try { thinkingAttrObserver.disconnect(); } catch { }
        thinkingObserverActive = false;
      }
      return false;
    }
    const doc = hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const rootEl = doc?.documentElement || null;
    const MoCtor = doc?.defaultView?.MutationObserver
      || (typeof window !== 'undefined' ? window.MutationObserver : null)
      || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (!rootEl || typeof MoCtor !== 'function') return false;
    if (!thinkingAttrObserver) {
      try {
        thinkingAttrObserver = new MoCtor(() => {
          if (disposed || isDocHidden()) return;
          syncThinkingActive();
        });
      } catch {
        thinkingAttrObserver = null;
      }
    }
    if (thinkingAttrObserver && !thinkingObserverActive) {
      try {
        thinkingAttrObserver.observe(rootEl, {
          attributes: true,
          attributeFilter: [THINKING_ACTIVE_ATTR]
        });
        thinkingObserverActive = true;
      } catch {
        thinkingObserverActive = false;
      }
    }
    return thinkingObserverActive;
  }

  function openMenu(anchorOverride = null, openerOverride = null) {
    if (disposed) return false;
    if (!shadowRoot) {
      ensureHostCreated();
    }
    if (!shadowRoot) return false;
    closeQuotaCard(false, true);
    hideQuotaTooltip();
    clearCloseTransitionListener();
    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = null;
    }
    const avatarOpensMenu = shouldAvatarOpenMenu();
    menuAnchorOverride = (anchorOverride && typeof anchorOverride.getBoundingClientRect === 'function')
      ? anchorOverride
      : null;
    menuOpener = openerOverride
      || anchorOverride
      || shadowRoot.activeElement
      || shadowRoot.getElementById(avatarOpensMenu ? 'ag-sa-avatar-btn' : 'ag-sa-trigger');
    menuOpen = true;
    isClosing = false;
    pillReady = false;
    activeHoverEl = null;
    try { onMenuOpen?.(); } catch { }
    const anchor = shadowRoot.getElementById('ag-sa-anchor');
    const trig = shadowRoot.getElementById('ag-sa-trigger');
    const avatarBtn = shadowRoot.getElementById('ag-sa-avatar-btn');
    const pop = getPopEl('ag-sa-popover');
    if (anchor) anchor.classList.add('is-open');
    if (trig) trig.setAttribute('aria-expanded', 'true');
    if (avatarBtn) {
      if (avatarOpensMenu) avatarBtn.setAttribute('aria-expanded', 'true');
      else avatarBtn.removeAttribute?.('aria-expanded');
    }
    if (popoverHostEl && document.body && popoverHostEl.parentElement !== document.body) {
      try { document.body.appendChild(popoverHostEl); } catch { }
    }
    if (popoverHostEl) {
      popoverHostEl.hidden = false;
      popoverHostEl.style.webkitAppRegion = 'no-drag';
      popoverHostEl.style.appRegion = 'no-drag';
    }
    syncTheme();

    render(true, { animateOpen: true });

    if (pop) {
      pop.classList.remove('is-closing');
      pop.hidden = false;
      positionPopover(menuAnchorOverride);
      void pop.offsetWidth;
      pop.classList.add('is-open');
    }
    applyStaggerRevealToMenuItems();
    const initialActiveOpt = popQuery('#ag-sa-list .sa-opt-row.is-active')
      || popQuery('#ag-sa-list .sa-opt-row')
      || popQuery('#ag-sa-list .sa-opt.is-active')
      || popQuery('#ag-sa-list .sa-opt');
    if (initialActiveOpt) {
      updateMagneticPill(initialActiveOpt, false);
    }
    syncThinkingObserverState();
    return true;
  }

  function closeMenu(restoreFocus = false, immediate = false) {
    if (!shadowRoot) return;
    clearCloseTransitionListener();
    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = null;
    }
    menuOpen = false;
    menuAnchorOverride = null;
    pillReady = false;
    activeHoverEl = null;
    const anchor = shadowRoot.getElementById('ag-sa-anchor');
    const trig = shadowRoot.getElementById('ag-sa-trigger');
    const avatarBtn = shadowRoot.getElementById('ag-sa-avatar-btn');
    const pop = getPopEl('ag-sa-popover');
    const pill = getPopEl('ag-sa-hover-pill');
    const avatarOpensMenu = shouldAvatarOpenMenu();
    if (anchor) anchor.classList.remove('is-open');
    if (trig) trig.setAttribute('aria-expanded', 'false');
    if (avatarBtn) {
      if (avatarOpensMenu) avatarBtn.setAttribute('aria-expanded', 'false');
      else avatarBtn.removeAttribute?.('aria-expanded');
    }
    if (pill) pill.style.opacity = '0';

    const finishHide = () => {
      clearCloseTransitionListener();
      if (closeAnimTimer) {
        clearTimeout(closeAnimTimer);
        closeAnimTimer = null;
      }
      isClosing = false;
      if (!menuOpen) {
        teardownLanguageWheelView(false);
      }
      if (!menuOpen && pop) {
        pop.classList.remove('is-open', 'is-closing', 'is-language-mode');
        pop.hidden = true;
      }
      if (!menuOpen && popoverHostEl) {
        popoverHostEl.hidden = true;
        popoverHostEl.style.left = '0px';
        popoverHostEl.style.top = '0px';
        popoverHostEl.style.right = 'auto';
        popoverHostEl.style.bottom = 'auto';
        popoverHostEl.style.width = '0px';
        popoverHostEl.style.height = '0px';
        popoverHostEl.style.pointerEvents = 'none';
        popoverHostEl.style.webkitAppRegion = '';
        popoverHostEl.style.appRegion = '';
      }
      syncThinkingObserverState();
      if (restoreFocus && menuOpener && typeof menuOpener.focus === 'function') {
        try {
          menuOpener.focus({ preventScroll: true });
        } catch {
          menuOpener.focus();
        }
      }
    };

    if (immediate || shouldSkipMotion() || isDocHidden() || !pop || pop.hidden) {
      finishHide();
    } else {
      isClosing = true;
      pop.classList.remove('is-open');
      pop.classList.add('is-closing');
      if (typeof pop.addEventListener === 'function') {
        const onTransitionEnd = (ev) => {
          if (ev && ev.target && ev.target !== pop) return;
          if (ev && ev.propertyName && ev.propertyName !== 'opacity' && ev.propertyName !== 'transform') return;
          finishHide();
        };
        pop.addEventListener('transitionend', onTransitionEnd);
        closeTransitionCleanup = () => {
          try { pop.removeEventListener?.('transitionend', onTransitionEnd); } catch { }
        };
      }
      closeAnimTimer = setTimeout(() => {
        closeAnimTimer = null;
        finishHide();
      }, 205);
    }
  }

  function setFeedback(text, tone = 'idle', action = null, secondaryAction = null) {
    lastActionFeedback = String(text || '');
    lastActionTone = tone || 'idle';
    lastActionFeedbackAction = (action && typeof action.onClick === 'function' && action.label)
      ? { label: String(action.label), onClick: action.onClick }
      : null;
    lastActionFeedbackSecondary = (secondaryAction && typeof secondaryAction.onClick === 'function' && secondaryAction.label)
      ? { label: String(secondaryAction.label), onClick: secondaryAction.onClick }
      : null;
    render(true);
  }

  function detectCompactMode() {
    if (!hostEl) return false;
    try {
      const parent = hostEl.parentElement;
      const rect = (parent && typeof parent.getBoundingClientRect === 'function')
        ? parent.getBoundingClientRect()
        : hostEl.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.width < 126) return true;
      const narrowAncestor = hostEl.closest?.('[data-sidebar-narrow="true"], .is-narrow-rail');
      if (narrowAncestor) return true;
    } catch { }
    return false;
  }

  function detectSidebarCollapsed() {
    if (!hostEl) return false;
    try {
      if (hostEl.closest?.('[data-peek-surface="open"]')) return true;
      if (hostEl.closest?.('[data-collapsed="true"], .is-collapsed, [aria-expanded="false"][data-sidebar]')) return true;
      const doc = hostEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (doc) {
        const toggleBtn = findPrimaryLeftSidebarToggle(doc);
        if (toggleBtn) {
          const expandedAttr = toggleBtn.getAttribute?.('aria-expanded');
          if (expandedAttr === 'false') return true;
          if (expandedAttr === 'true') return detectCompactMode();
        }
        const ownSheet = hostEl.closest?.('.agy-sheet') || null;
        if (ownSheet && ownSheet.getAttribute?.('data-sidebar-closed') === 'true') return true;
        const closedSheet = doc.querySelector?.('.agy-sheet[data-sidebar-closed="true"], [data-sidebar-closed="true"]');
        if (closedSheet && !isToggleInRightOrAuxPanel(closedSheet)) return true;
      }
      const splitRoot = hostEl.closest?.('[data-testid="sidebar-split"]');
      const splitFirst = splitRoot?.children?.[0] || null;
      if (splitFirst && splitFirst.contains?.(hostEl)) {
        const sr = splitFirst.getBoundingClientRect?.();
        if ((sr && sr.width < 126) || splitFirst.style?.width === '0px') return true;
      }
    } catch { }
    return detectCompactMode();
  }

  function shouldAvatarOpenMenu() {
    return Boolean(sidebarCollapsed || compactMode);
  }

  function syncAvatarButtonSemantics(avatarBtnEl, avatarEl) {
    const useMenu = shouldAvatarOpenMenu();
    if (avatarEl) {
      avatarEl.classList?.toggle?.('is-profile-link', !useMenu);
      avatarEl.setAttribute('aria-hidden', 'true');
    }
    if (!avatarBtnEl) return;
    avatarBtnEl.classList?.toggle?.('is-profile-link', !useMenu);
    if (useMenu) {
      const dispName = shadowRoot?.getElementById?.('ag-sa-name')?.textContent || t('sidebarAccount.unsigned');
      avatarBtnEl.setAttribute('aria-label', `${t('sidebarAccount.triggerAria')} ${dispName}`);
      avatarBtnEl.setAttribute('aria-haspopup', 'menu');
      avatarBtnEl.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
      avatarBtnEl.title = `${dispName}${lastPlanInfo?.fullText ? ` · ${lastPlanInfo.fullText}` : ''}`;
      avatarBtnEl.removeAttribute?.('data-om-profile-entry');
    } else {
      const profileHint = t('sidebarAccount.openProfileHome');
      avatarBtnEl.setAttribute('aria-label', profileHint);
      avatarBtnEl.removeAttribute?.('aria-haspopup');
      avatarBtnEl.removeAttribute?.('aria-expanded');
      avatarBtnEl.title = profileHint;
      avatarBtnEl.setAttribute('data-om-profile-entry', 'sidebar-avatar');
    }
  }

  function updateCompactAttr() {
    if (!hostEl) return;
    const nextCompact = detectCompactMode();
    const nextCollapsed = detectSidebarCollapsed();
    const compactChanged = nextCompact !== compactMode;
    const collapsedChanged = nextCollapsed !== sidebarCollapsed;
    if (compactChanged) {
      compactMode = nextCompact;
      hostEl.setAttribute('data-compact', compactMode ? 'true' : 'false');
    } else if (!hostEl.hasAttribute?.('data-compact')) {
      hostEl.setAttribute('data-compact', compactMode ? 'true' : 'false');
    }
    if (collapsedChanged) {
      sidebarCollapsed = nextCollapsed;
      hostEl.setAttribute('data-sidebar-collapsed', sidebarCollapsed ? 'true' : 'false');
    } else if (!hostEl.hasAttribute?.('data-sidebar-collapsed')) {
      hostEl.setAttribute('data-sidebar-collapsed', sidebarCollapsed ? 'true' : 'false');
    }
    if ((compactChanged || collapsedChanged) && shadowRoot) {
      syncAvatarButtonSemantics(
        shadowRoot.getElementById('ag-sa-avatar-btn'),
        shadowRoot.getElementById('ag-sa-avatar')
      );
    }
  }

  function syncTheme() {
    if (!hostEl) return;
    if (typeof syncThemeTarget === 'function') {
      try { syncThemeTarget(hostEl); } catch { }
      if (popoverHostEl) {
        try { syncThemeTarget(popoverHostEl); } catch { }
      }
      if (quotaPortalHostEl) {
        try { syncThemeTarget(quotaPortalHostEl); } catch { }
      }
    }
    syncThinkingActive();
    syncLiteModeActive();
  }

  function detectQuotaArcFromEvent(ev, ringBtn) {
    const directArc = ev?.target?.getAttribute?.('data-quota-arc')
      || ev?.target?.closest?.('[data-quota-arc]')?.getAttribute?.('data-quota-arc');
    if (directArc === '5h' || directArc === 'weekly') return directArc;
    try {
      const rect = ringBtn?.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.height > 0 && Number.isFinite(Number(ev?.clientX)) && Number.isFinite(Number(ev?.clientY))) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = Number(ev.clientX) - cx;
        const dy = Number(ev.clientY) - cy;
        const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
        return Math.abs(deg) <= 52 ? '5h' : 'weekly';
      }
    } catch { }
    return '5h';
  }

  function formatQuotaTipText(arcKey) {
    const s = getQuotaUiStrings(lastLang);
    const dq = lastDualQuota || { pct5h: null, pctWeekly: null };
    if (arcKey === 'weekly') {
      const pctNum = saFiniteNumOrNull(dq.pctWeekly);
      return s.tipFmt(s.arcWeeklyLabel, pctNum === null ? null : Math.round(pctNum));
    }
    const pctNum = saFiniteNumOrNull(dq.pct5h);
    return s.tipFmt(s.arc5hLabel, pctNum === null ? null : Math.round(pctNum));
  }

  function positionQuotaTooltip() {
    const tip = getQuotaEl('ag-sa-quota-tooltip');
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!tip || tip.hidden || !ringBtn) return;
    try {
      const r = ringBtn.getBoundingClientRect?.();
      if (!r || (r.width <= 0 && r.height <= 0)) return;
      const bounds = resolveFloatingViewportBounds(ringBtn);
      const tipW = Math.min(bounds.maxX - bounds.minX, tip.offsetWidth || 136);
      const tipH = Math.min(bounds.maxY - bounds.minY, tip.offsetHeight || 28);
      let left = Math.round(r.right + 10);
      let top = Math.round(r.top + r.height / 2 - tipH / 2);
      if (left + tipW > bounds.maxX) {
        left = Math.max(bounds.minX, Math.round(r.left - tipW - 10));
      }
      if (left + tipW > bounds.maxX) {
        left = Math.max(bounds.minX, bounds.maxX - tipW);
      }
      if (left < bounds.minX) left = bounds.minX;
      if (top < bounds.minY) top = bounds.minY;
      if (top + tipH > bounds.maxY) top = Math.max(bounds.minY, bounds.maxY - tipH);
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    } catch { }
  }

  function showQuotaTooltip(arcKey) {
    if (disposed || quotaCardOpen || menuOpen) return;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!ringBtn || ringBtn.hidden) return;
    const tip = getQuotaEl('ag-sa-quota-tooltip');
    if (!tip) return;
    const nextArc = arcKey === 'weekly' ? 'weekly' : '5h';
    hoveredQuotaArc = nextArc;
    ringBtn.setAttribute('data-hover-arc', nextArc);
    if (quotaPortalHostEl && document.body && quotaPortalHostEl.parentElement !== document.body) {
      try { document.body.appendChild(quotaPortalHostEl); } catch { }
    }
    if (quotaPortalHostEl) {
      quotaPortalHostEl.hidden = false;
      quotaPortalHostEl.style.webkitAppRegion = 'no-drag';
      quotaPortalHostEl.style.appRegion = 'no-drag';
    }
    syncTheme();
    tip.textContent = formatQuotaTipText(nextArc);
    tip.setAttribute('data-arc', nextArc);
    const wasHidden = tip.hidden;
    tip.hidden = false;
    if (wasHidden) {
      tip.classList.remove('is-visible');
      void tip.offsetWidth;
    }
    tip.classList.add('is-visible');
    positionQuotaTooltip();
    syncThinkingObserverState();
  }

  function hideQuotaTooltip() {
    hoveredQuotaArc = null;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    ringBtn?.removeAttribute?.('data-hover-arc');
    const tip = getQuotaEl('ag-sa-quota-tooltip');
    if (tip) {
      tip.classList.remove('is-visible');
      tip.hidden = true;
      tip.removeAttribute?.('data-arc');
    }
    if (!quotaCardOpen && !quotaCardCloseTimer && quotaPortalHostEl) {
      quotaPortalHostEl.hidden = true;
      quotaPortalHostEl.style.webkitAppRegion = '';
      quotaPortalHostEl.style.appRegion = '';
    }
    syncThinkingObserverState();
  }

  function syncQuotaCardContent() {
    const s = getQuotaUiStrings(lastLang);
    const dq = lastDualQuota || {
      pct5h: null,
      pctWeekly: null,
      poolTitle: '',
      isFallbackPool: false,
      reset5h: '',
      resetWeekly: '',
      credits: null,
      quotaSource: 'none',
      isStale: false,
      isMismatch: false
    };
    const cardEl = getQuotaEl('ag-sa-quota-card');
    const titleEl = getQuotaEl('ag-sa-quota-card-title');
    const statusEl = getQuotaEl('ag-sa-quota-card-status');
    const subEl = getQuotaEl('ag-sa-quota-card-sub');
    const lbl5h = getQuotaEl('ag-sa-quota-lbl-5h');
    const reset5h = getQuotaEl('ag-sa-quota-reset-5h');
    const val5h = getQuotaEl('ag-sa-quota-val-5h');
    const lblWk = getQuotaEl('ag-sa-quota-lbl-week');
    const resetWk = getQuotaEl('ag-sa-quota-reset-week');
    const valWk = getQuotaEl('ag-sa-quota-val-week');
    const rowCredits = getQuotaEl('ag-sa-quota-row-credits');
    const lblCredits = getQuotaEl('ag-sa-quota-lbl-credits');
    const valCredits = getQuotaEl('ag-sa-quota-val-credits');
    const manageLbl = getQuotaEl('ag-sa-quota-manage-lbl');

    const planTitle = lastPlanInfo?.fullText || lastPlanInfo?.text || s.unknown;
    if (cardEl) {
      setAttrIfChanged(cardEl, 'data-quota-source', String(dq.quotaSource || 'none'));
      setAttrIfChanged(cardEl, 'data-stale', dq.isStale ? 'true' : 'false');
      setAttrIfChanged(cardEl, 'data-mismatch', dq.isMismatch ? 'true' : 'false');
    }
    if (titleEl) {
      const nextTitle = `${s.sourcePrefix}${planTitle}`;
      setTextIfChanged(titleEl, nextTitle);
      setTitleIfChanged(titleEl, nextTitle);
    }
    if (statusEl) {
      let badgeText = '';
      let badgeTone = '';
      let badgeStatus = '';
      if (dq.isMismatch) {
        badgeText = s.mismatchBadge;
        badgeTone = 'danger';
        badgeStatus = 'mismatch';
      } else if (dq.isStale || (dq.quotaSource && dq.quotaSource !== 'live' && dq.quotaSource !== 'none')) {
        if (dq.quotaSource === 'snapshot') {
          badgeText = s.cachedBadge;
          badgeTone = 'warn';
          badgeStatus = 'cached';
        } else {
          badgeText = s.staleBadge;
          badgeTone = 'warn';
          badgeStatus = 'stale';
        }
      }
      if (badgeText) {
        setTextIfChanged(statusEl, badgeText);
        setTitleIfChanged(statusEl, badgeText);
        setAttrIfChanged(statusEl, 'data-tone', badgeTone);
        setAttrIfChanged(statusEl, 'data-status', badgeStatus);
        if (statusEl.hidden) statusEl.hidden = false;
      } else {
        setTextIfChanged(statusEl, '');
        setTitleIfChanged(statusEl, '');
        removeAttrIfPresent(statusEl, 'data-tone');
        removeAttrIfPresent(statusEl, 'data-status');
        if (!statusEl.hidden) statusEl.hidden = true;
      }
    }
    if (subEl) {
      if (dq.isFallbackPool && dq.poolTitle) {
        const nextSub = `${s.fallbackPoolPrefix}${dq.poolTitle}`;
        setTextIfChanged(subEl, nextSub);
        setTitleIfChanged(subEl, nextSub);
        if (subEl.hidden) subEl.hidden = false;
      } else if (dq.poolTitle) {
        const nextSub = dq.currentModelLabel && dq.currentModelLabel !== dq.poolTitle
          ? `${dq.currentModelLabel} · ${dq.poolTitle}`
          : dq.poolTitle;
        setTextIfChanged(subEl, nextSub);
        setTitleIfChanged(subEl, nextSub);
        if (subEl.hidden) subEl.hidden = false;
      } else {
        setTextIfChanged(subEl, '');
        setTitleIfChanged(subEl, '');
        if (!subEl.hidden) subEl.hidden = true;
      }
    }
    if (lbl5h) {
      setTextIfChanged(lbl5h, s.row5hTitle);
      setTitleIfChanged(lbl5h, s.row5hTitle);
    }
    if (reset5h) {
      const raw5h = dq.reset5h || dq.reset5hTime || '';
      const rTxt = raw5h && typeof translateBackendText === 'function' ? translateBackendText(raw5h) : raw5h;
      const nextReset5h = rTxt ? `${s.resetPrefix}${rTxt}` : '';
      setTextIfChanged(reset5h, nextReset5h);
      setTitleIfChanged(reset5h, nextReset5h);
      const nextHidden = !rTxt;
      if (reset5h.hidden !== nextHidden) reset5h.hidden = nextHidden;
    }
    if (val5h) {
      const pct5hNum = saFiniteNumOrNull(dq.pct5h);
      if (pct5hNum === null) {
        setTextIfChanged(val5h, SA_NEUTRAL_PLACEHOLDER);
        removeAttrIfPresent(val5h, 'data-tone');
      } else {
        const n = Math.max(0, Math.min(100, Math.round(pct5hNum)));
        setTextIfChanged(val5h, s.leftFmt(n));
        if (n <= 15) setAttrIfChanged(val5h, 'data-tone', 'danger');
        else if (n <= 30) setAttrIfChanged(val5h, 'data-tone', 'warn');
        else removeAttrIfPresent(val5h, 'data-tone');
      }
    }
    if (lblWk) {
      setTextIfChanged(lblWk, s.rowWeeklyTitle);
      setTitleIfChanged(lblWk, s.rowWeeklyTitle);
    }
    if (resetWk) {
      const rawWk = dq.resetWeekly || dq.resetWeeklyTime || '';
      const rTxt = rawWk && typeof translateBackendText === 'function' ? translateBackendText(rawWk) : rawWk;
      const nextResetWk = rTxt ? `${s.resetPrefix}${rTxt}` : '';
      setTextIfChanged(resetWk, nextResetWk);
      setTitleIfChanged(resetWk, nextResetWk);
      const nextHidden = !rTxt;
      if (resetWk.hidden !== nextHidden) resetWk.hidden = nextHidden;
    }
    if (valWk) {
      const pctWkNum = saFiniteNumOrNull(dq.pctWeekly);
      if (pctWkNum === null) {
        setTextIfChanged(valWk, SA_NEUTRAL_PLACEHOLDER);
        removeAttrIfPresent(valWk, 'data-tone');
      } else {
        const n = Math.max(0, Math.min(100, Math.round(pctWkNum)));
        setTextIfChanged(valWk, s.leftFmt(n));
        if (n <= 15) setAttrIfChanged(valWk, 'data-tone', 'danger');
        else if (n <= 30) setAttrIfChanged(valWk, 'data-tone', 'warn');
        else removeAttrIfPresent(valWk, 'data-tone');
      }
    }
    if (rowCredits) {
      const creditsRem = dq.credits ? saFiniteNumOrNull(dq.credits.remaining) : null;
      if (creditsRem !== null && creditsRem >= 0) {
        if (rowCredits.hidden) rowCredits.hidden = false;
        if (lblCredits) setTextIfChanged(lblCredits, s.creditsTitle);
        if (valCredits) setTextIfChanged(valCredits, `${creditsRem} ${dq.credits.unit || 'credits'}`);
      } else {
        if (!rowCredits.hidden) rowCredits.hidden = true;
      }
    }
    if (manageLbl) setTextIfChanged(manageLbl, s.manageUsage);
  }

  function positionQuotaCard() {
    const card = getQuotaEl('ag-sa-quota-card');
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!card || card.hidden || !ringBtn) return;
    try {
      const r = ringBtn.getBoundingClientRect?.();
      const hostR = hostEl?.getBoundingClientRect?.();
      const bounds = resolveFloatingViewportBounds(ringBtn);
      const availW = Math.max(120, bounds.maxX - bounds.minX);
      const availH = Math.max(100, bounds.maxY - bounds.minY);
      const cardW = Math.min(248, availW);
      card.style.width = `${cardW}px`;
      card.style.maxHeight = `${availH}px`;
      const rawCardH = card.offsetHeight > 0 ? card.offsetHeight : (Number(card.getBoundingClientRect?.()?.height) || 186);
      const cardH = Math.min(availH, rawCardH);

      let left;
      let bottom;
      if (compactMode) {
        left = r && r.width > 0 ? Math.round(r.right + 10) : 56;
        bottom = r && r.height > 0 ? Math.round(bounds.vh - r.bottom) : 12;
      } else {
        const anchorLeft = hostR && hostR.width > 0 ? Math.round(hostR.left) : (r ? Math.round(r.left) : bounds.minX);
        left = anchorLeft;
        bottom = r && r.height > 0 ? Math.round(bounds.vh - r.top + 8) : 56;
      }
      if (left + cardW > bounds.maxX) left = Math.max(bounds.minX, bounds.maxX - cardW);
      if (left < bounds.minX) left = bounds.minX;
      const minBottom = Math.max(8, bounds.vh - bounds.maxY);
      const maxBottom = Math.max(minBottom, bounds.vh - bounds.minY - cardH);
      bottom = Math.max(minBottom, Math.min(maxBottom, bottom));
      card.style.left = `${left}px`;
      card.style.bottom = `${bottom}px`;
      card.style.top = 'auto';
    } catch { }
  }

  function getQuotaCardFocusables(card) {
    if (!card || typeof card.querySelectorAll !== 'function') return [];
    return Array.from(
      card.querySelectorAll('button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter((el) => el && el.isConnected !== false && !el.hidden);
  }

  function handleQuotaCardTabKey(ev) {
    if (!quotaCardOpen) return false;
    const card = getQuotaEl('ag-sa-quota-card');
    if (!card || card.hidden) return false;
    const focusables = getQuotaCardFocusables(card);
    const activeEl = quotaPortalShadowRoot?.activeElement
      || shadowRoot?.activeElement
      || (typeof document !== 'undefined' ? document.activeElement : null)
      || null;
    const focusNode = (node) => {
      if (!node || typeof node.focus !== 'function') return;
      try { node.focus({ preventScroll: true }); } catch { try { node.focus(); } catch { } }
    };
    if (!focusables.length) {
      ev?.preventDefault?.();
      ev?.stopPropagation?.();
      card.setAttribute?.('tabindex', '-1');
      focusNode(card);
      return true;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const inside = Boolean(activeEl && (activeEl === card || card.contains?.(activeEl)));
    if (ev?.shiftKey) {
      if (!inside || activeEl === first || activeEl === card) {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        focusNode(last);
      }
    } else if (!inside || activeEl === last || activeEl === card) {
      ev?.preventDefault?.();
      ev?.stopPropagation?.();
      focusNode(first);
    }
    return true;
  }

  function openQuotaCard(opts = {}) {
    if (disposed) return false;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!ringBtn || ringBtn.hidden) return false;
    const card = getQuotaEl('ag-sa-quota-card');
    if (!card) return false;
    clearQuotaCloseTransitionListener();
    if (quotaCardCloseTimer) {
      clearTimeout(quotaCardCloseTimer);
      quotaCardCloseTimer = null;
    }
    if (menuOpen) closeMenu(false, true);
    hideQuotaTooltip();
    quotaCardOpener = opts?.opener || shadowRoot?.activeElement || ringBtn;
    quotaCardOpen = true;
    setAttrIfChanged(ringBtn, 'aria-expanded', 'true');
    if (quotaPortalHostEl && document.body && quotaPortalHostEl.parentElement !== document.body) {
      try { document.body.appendChild(quotaPortalHostEl); } catch { }
    }
    if (quotaPortalHostEl) {
      quotaPortalHostEl.hidden = false;
      quotaPortalHostEl.style.webkitAppRegion = 'no-drag';
      quotaPortalHostEl.style.appRegion = 'no-drag';
    }
    syncTheme();
    syncQuotaCardContent();
    card.setAttribute?.('tabindex', '-1');
    card.classList.remove('is-closing');
    card.hidden = false;
    positionQuotaCard();
    void card.offsetWidth;
    card.classList.add('is-open');
    if (opts?.focusCard || opts?.fromKeyboard || opts?.keyboard) {
      const focusables = getQuotaCardFocusables(card);
      const firstFocusable = focusables[0] || getQuotaEl('ag-sa-quota-manage-btn') || card;
      if (firstFocusable && typeof firstFocusable.focus === 'function') {
        try { firstFocusable.focus({ preventScroll: true }); } catch { try { firstFocusable.focus(); } catch { } }
      }
    }
    syncThinkingObserverState();
    return true;
  }

  function closeQuotaCard(restoreFocus = false, immediate = false) {
    clearQuotaCloseTransitionListener();
    if (quotaCardCloseTimer) {
      clearTimeout(quotaCardCloseTimer);
      quotaCardCloseTimer = null;
    }
    quotaCardOpen = false;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    const focusTarget = (quotaCardOpener && quotaCardOpener.isConnected !== false ? quotaCardOpener : null) || ringBtn;
    quotaCardOpener = null;
    if (ringBtn) setAttrIfChanged(ringBtn, 'aria-expanded', 'false');
    if (restoreFocus && focusTarget && typeof focusTarget.focus === 'function') {
      try { focusTarget.focus({ preventScroll: true }); } catch { try { focusTarget.focus(); } catch { } }
    }
    const card = getQuotaEl('ag-sa-quota-card');
    const finishQuotaHide = () => {
      clearQuotaCloseTransitionListener();
      if (quotaCardCloseTimer) {
        clearTimeout(quotaCardCloseTimer);
        quotaCardCloseTimer = null;
      }
      if (!quotaCardOpen && card) {
        card.classList.remove('is-open', 'is-closing');
        card.hidden = true;
      }
      if (!quotaCardOpen && !hoveredQuotaArc && quotaPortalHostEl) {
        quotaPortalHostEl.hidden = true;
        quotaPortalHostEl.style.webkitAppRegion = '';
        quotaPortalHostEl.style.appRegion = '';
      }
      syncThinkingObserverState();
    };
    if (immediate || shouldSkipMotion() || isDocHidden() || !card || card.hidden) {
      finishQuotaHide();
    } else {
      card.classList.remove('is-open');
      card.classList.add('is-closing');
      if (typeof card.addEventListener === 'function') {
        const onQuotaTransitionEnd = (ev) => {
          if (ev && ev.target && ev.target !== card) return;
          if (ev && ev.propertyName && ev.propertyName !== 'opacity' && ev.propertyName !== 'transform') return;
          finishQuotaHide();
        };
        card.addEventListener('transitionend', onQuotaTransitionEnd);
        quotaCloseTransitionCleanup = () => {
          try { card.removeEventListener?.('transitionend', onQuotaTransitionEnd); } catch { }
        };
      }
      quotaCardCloseTimer = setTimeout(() => {
        quotaCardCloseTimer = null;
        finishQuotaHide();
      }, 195);
    }
  }

  function renderAvatarNode(node, textNode, acc) {
    if (!node) return;
    const seed = acc?.email || acc?.name || 'guest';
    const existingImg = node.querySelector?.('.sa-avatar-img');
    const url = isValidAvatarSrc(acc?.profilePictureUrl)
      ? String(acc.profilePictureUrl).trim()
      : '';
    if (url) {
      let img = existingImg;
      if (!img) {
        img = document.createElement('img');
        img.className = 'sa-avatar-img';
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
          try { img.remove(); } catch { }
          if (textNode) {
            textNode.hidden = false;
            textNode.textContent = extractInitial(acc?.name, acc?.email);
          }
          node.style.background = AVATAR_GRADIENTS[hashColorIdx(seed)];
        });
        node.insertBefore(img, node.firstChild);
      }
      if (img.src !== url) img.src = url;
      if (textNode) textNode.hidden = true;
      node.style.background = 'transparent';
    } else {
      if (existingImg) try { existingImg.remove(); } catch { }
      if (textNode) {
        textNode.hidden = false;
        textNode.textContent = extractInitial(acc?.name, acc?.email);
      }
      node.style.background = AVATAR_GRADIENTS[hashColorIdx(seed)];
    }
  }

  function createSpinnerSvg(doc) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p = doc.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M13.5 8a5.5 5.5 0 1 1-1.6-3.9');
    svg.appendChild(p);
    return svg;
  }

  async function runAddOrReauthAction() {
    if (typeof onAddAccount !== 'function') return null;
    setFeedback(t('sidebarAccount.loginWaiting'), 'idle');
    try {
      const res = await onAddAccount();
      if (res?.cancelled) {
        setFeedback(t('sidebarAccount.loginCancelled'), 'idle');
      } else if (res?.nativeLoginGuided) {
        setFeedback(res.message || t('sidebarAccount.loginWaiting'), 'idle');
      } else if (res?.ok && res?.quotaOk === false) {
        setFeedback(res.message || res.quotaError || t('accounts.actionDone'), 'idle');
      } else if (res?.ok) {
        setFeedback(res.message || t('accounts.actionDone'), 'ok');
      } else {
        setFeedback(res?.error || res?.message || t('accounts.actionFail'), 'error');
      }
      return res;
    } catch (err) {
      setFeedback(err?.message || t('accounts.actionFail'), 'error');
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function executeDirectSwitch(acc, switchOpts = {}) {
    if (!acc || !acc.email || typeof onSwitchAccount !== 'function') return;
    const targetEmail = String(acc.email).trim();
    if (!targetEmail) return;
    if (switchingEmail) {
      setFeedback(t('sidebarAccount.busyBlocked'), 'idle');
      return;
    }
    switchingEmail = targetEmail.toLowerCase();
    setFeedback(t('sidebarAccount.switchingWait'), 'idle');
    try {
      const res = await onSwitchAccount(targetEmail, switchOpts);
      if (res?.cancelled) {
        setFeedback('', 'idle');
      } else if (res?.requiresConfirm && res?.reason === 'active_account_missing_credential') {
        const reauthAction = typeof onAddAccount === 'function'
          ? {
              label: t('accounts.reauthOAuthBtn'),
              onClick: () => {
                void runAddOrReauthAction();
              }
            }
          : null;
        const confirmSwitchAction = {
          label: t('sidebarAccount.confirmSwitchWithoutBackup') || t('sidebarAccount.switchConfirmBtn'),
          onClick: () => {
            void executeDirectSwitch(acc, { confirmSwitchWithoutBackup: true });
          }
        };
        setFeedback(
          res.error || t('accounts.missingCredential'),
          'error',
          reauthAction || confirmSwitchAction,
          reauthAction ? confirmSwitchAction : null
        );
      } else if (res?.pendingRestart || res?.restartPending) {
        setFeedback(res.message || res.error || t('accountsPage.switchOverlayManual'), 'idle');
        const tid = setTimeout(() => {
          switchAutoCloseTimers.delete(tid);
          if (!disposed && menuOpen) closeMenu(false);
        }, 650);
        switchAutoCloseTimers.add(tid);
      } else if (res?.officialManualSwitchRequired || res?.overlayMode === 'native_host_guide') {
        setFeedback(t('accountsPage.switchOverlayManual'), 'idle');
      } else if (res?.ok && res?.verifiedEffective !== false) {
        setFeedback(res.message || t('accounts.actionDone'), 'ok');
        const tid = setTimeout(() => {
          switchAutoCloseTimers.delete(tid);
          if (!disposed && menuOpen) closeMenu(false);
        }, 420);
        switchAutoCloseTimers.add(tid);
      } else {
        const needsReauth = Boolean(
          res?.needsReauth
          || res?.authInvalid
          || res?.needsNativeReauth
          || res?.isClientMismatch
          || res?.httpStatus === 401
        );
        const reauthAction = (needsReauth && typeof onAddAccount === 'function')
          ? {
              label: t('accounts.reauthOAuthBtn'),
              onClick: () => {
                void runAddOrReauthAction();
              }
            }
          : null;
        setFeedback(res?.error || res?.message || t('accounts.actionFail'), 'error', reauthAction);
      }
    } catch (err) {
      setFeedback(err?.message || t('accounts.actionFail'), 'error');
    } finally {
      switchingEmail = null;
      render(true);
    }
  }

  function clearRefreshVisualTimers() {
    if (refreshTurnTimer) {
      clearTimeout(refreshTurnTimer);
      refreshTurnTimer = null;
    }
    if (refreshDoneTimer) {
      clearTimeout(refreshDoneTimer);
      refreshDoneTimer = null;
    }
    refreshVisualPhase = 'idle';
  }

  function syncRefreshSubtleNodes() {
    const active = Boolean(refreshingActive || refreshVisualPhase === 'spinning');
    const listNode = getPopEl('ag-sa-list');
    if (listNode) listNode.classList.toggle('is-syncing-subtle', active);
    const ringNode = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (ringNode) ringNode.classList.toggle('is-syncing-subtle', active);
    const cardNode = getQuotaEl('ag-sa-quota-card');
    if (cardNode) cardNode.classList.toggle('is-syncing-subtle', active);
  }

  function settleRefreshVisualToDoneOrIdle() {
    if (disposed) return;
    const btn = getPopEl('ag-sa-act-refresh');
    if (btn) {
      btn.classList.remove('is-refreshing', 'is-spinning', 'is-spin-once', 'is-spin-alt');
    }
    syncRefreshSubtleNodes();
    if (!refreshLastSucceeded) {
      refreshVisualPhase = 'idle';
      if (btn) {
        btn.classList.remove('is-refresh-done');
        setAttrIfChanged(btn, 'data-refresh-state', 'idle');
      }
      return;
    }
    refreshVisualPhase = 'done';
    if (btn) {
      btn.classList.add('is-refresh-done');
      setAttrIfChanged(btn, 'data-refresh-state', 'done');
    }
    if (refreshDoneTimer) clearTimeout(refreshDoneTimer);
    refreshDoneTimer = setTimeout(() => {
      refreshDoneTimer = null;
      if (disposed || refreshVisualPhase !== 'done') return;
      refreshVisualPhase = 'idle';
      const curBtn = getPopEl('ag-sa-act-refresh');
      if (curBtn) {
        curBtn.classList.remove('is-refresh-done');
        setAttrIfChanged(curBtn, 'data-refresh-state', 'idle');
      }
    }, SA_REFRESH_DONE_MS);
  }

  function beginRefreshVisualCycle() {
    if (disposed) return;
    if (refreshTurnTimer) {
      clearTimeout(refreshTurnTimer);
      refreshTurnTimer = null;
    }
    if (refreshDoneTimer) {
      clearTimeout(refreshDoneTimer);
      refreshDoneTimer = null;
    }
    refreshVisualPhase = 'spinning';
    refreshLastSucceeded = true;
    const reduced = shouldSkipMotion();
    const btn = getPopEl('ag-sa-act-refresh');
    if (btn) {
      btn.classList.remove('is-refresh-done', 'is-spin-alt');
      if (!reduced) btn.classList.add('is-refreshing', 'is-spinning');
      setAttrIfChanged(btn, 'data-refresh-state', 'spinning');
    }
    syncRefreshSubtleNodes();
    if (reduced) return;

    const scheduleNextTurn = () => {
      refreshTurnTimer = setTimeout(() => {
        refreshTurnTimer = null;
        if (disposed || refreshVisualPhase !== 'spinning') return;
        const curBtn = getPopEl('ag-sa-act-refresh');
        if (refreshingActive) {
          if (curBtn) curBtn.classList.toggle('is-spin-alt');
          scheduleNextTurn();
          return;
        }
        settleRefreshVisualToDoneOrIdle();
      }, SA_REFRESH_TURN_MS);
    };
    scheduleNextTurn();
  }

  function render(force = false, opts = {}) {
    if (disposed || !shadowRoot) return;
    updateCompactAttr();
    const st = getState() || {};
    const accounts = Array.isArray(st.accounts) ? st.accounts : [];
    const activeAcc = accounts.find((a) => a && a.isActive) || st.activeAccount || null;
    const hideEmail = Boolean(st.hideEmail);
    const busy = Boolean(st.busy);
    const activeIdNow = activeAcc ? String(activeAcc.accountId || activeAcc.email || '') : null;
    const switchedAccount = Boolean(lastActiveAccountId && activeIdNow && lastActiveAccountId !== activeIdNow);
    lastActiveAccountId = activeIdNow;

    const quotaView = st.quotaView || null;
    const planStatus = st.planStatus || null;
    const matPrefs = resolvePlanMaterialPrefs(st);
    if (st.lang) lastLang = String(st.lang);
    let dualQuota = resolveDualWindowQuota(activeAcc, quotaView);
    const activeAccCacheKey = saResolveAccountCacheKey(activeAcc);
    if (activeAccCacheKey && dualQuota.hasAny && !dualQuota.isMismatch) {
      if (!dualQuota.isStale || !lastValidDualQuotaByAccount.has(activeAccCacheKey)) {
        saSetBoundedCacheEntry(lastValidDualQuotaByAccount, activeAccCacheKey, { ...dualQuota });
      }
    } else if (
      activeAccCacheKey
      && !dualQuota.hasAny
      && !dualQuota.isMismatch
      && !dualQuota.noPermissionOnly
      && !activeAcc?.suspended
      && !activeAcc?.authInvalid
    ) {
      const cachedDual = lastValidDualQuotaByAccount.get(activeAccCacheKey);
      if (cachedDual && cachedDual.hasAny) {
        dualQuota = {
          ...cachedDual,
          quotaSource: 'snapshot',
          isStale: true,
          isMismatch: false
        };
      }
    }
    lastDualQuota = dualQuota;
    const planInfo = activeAcc ? normalizePlanBadge(activeAcc, quotaView, planStatus) : { text: '', fullText: '', isUltra: false, unknown: true, visualTier: 'unknown', specKey: 'unknown', isPaid: false };

    const usageMap = (st.accountUsageByScope && typeof st.accountUsageByScope === 'object') ? st.accountUsageByScope : null;
    const activeUsage = activeAcc && usageMap
      ? (usageMap[String(activeAcc.accountScopeKey || '').toLowerCase()] || usageMap[String(activeAcc.email || '').toLowerCase()] || null)
      : null;
    const sig = JSON.stringify({
      menuOpen,
      quotaCardOpen,
      switchingEmail,
      hideEmail,
      busy,
      refreshingActive,
      compactMode,
      sidebarCollapsed,
      lastActionFeedback,
      lastActionTone,
      hasFeedbackAction: Boolean(lastActionFeedbackAction),
      lang: t('sidebarAccount.quickSwitch'),
      uiLang: lastLang,
      activeUsageUsd: activeUsage ? [Number(activeUsage.rolling7dApiCostUsd || 0).toFixed(2), Number(activeUsage.totalApiCostUsd || 0).toFixed(2), Boolean(activeUsage.partialHistory), String(activeUsage.coldArchiveError || '')] : null,
      planBadge: [planInfo.text, planInfo.visualTier, planInfo.specKey, Boolean(planInfo.isPaid), matPrefs.platinumPreset, matPrefs.goldPreset],
      dualQuota: [
        dualQuota.hasAny,
        dualQuota.pct5h,
        dualQuota.pctWeekly,
        dualQuota.poolKey,
        dualQuota.poolTitle,
        dualQuota.isFallbackPool,
        dualQuota.reset5h,
        dualQuota.resetWeekly,
        dualQuota.credits ? `${dualQuota.credits.remaining}:${dualQuota.credits.unit}` : '',
        dualQuota.quotaSource || 'none',
        Boolean(dualQuota.isStale),
        Boolean(dualQuota.isMismatch)
      ],
      active: activeAcc ? [activeAcc.accountId || activeAcc.email, activeAcc.name, activeAcc.email, activeAcc.maskedEmail, activeAcc.planLabel || activeAcc.tierName, activeAcc.profilePictureUrl ? activeAcc.profilePictureUrl.slice(0, 48) : '', activeAcc.suspended, activeAcc.authInvalid] : null,
      list: accounts.map((a) => {
        const h = resolveCompactQuotaHintWithCache(a);
        return [a.accountId || a.email, a.isActive, Boolean(a.pendingRestartTarget), a.name, a.email, a.maskedEmail, a.planLabel || a.tierName, a.profilePictureUrl ? a.profilePictureUrl.slice(0, 48) : '', a.suspended, a.authInvalid, a.lastQuotaUpdatedAtMs, h.text, h.pct, h.tone, Boolean(h.isStale)];
      })
    });
    if (!force && sig === lastRenderSig) return;
    lastRenderSig = sig;

    const trig = shadowRoot.getElementById('ag-sa-trigger');
    const avatarRingEl = shadowRoot.getElementById('ag-sa-avatar-ring');
    const avatarEl = shadowRoot.getElementById('ag-sa-avatar');
    const avatarTxt = shadowRoot.getElementById('ag-sa-avatar-text');
    const statusDot = shadowRoot.getElementById('ag-sa-status-dot');
    const nameEl = shadowRoot.getElementById('ag-sa-name');
    const planEl = shadowRoot.getElementById('ag-sa-plan');
    const quotaRingEl = shadowRoot.getElementById('ag-sa-quota-ring');
    const arc5hFill = shadowRoot.getElementById('ag-sa-quota-5h-fill');
    const arc5hTrack = shadowRoot.getElementById('ag-sa-quota-5h-track');
    const arcWeekFill = shadowRoot.getElementById('ag-sa-quota-week-fill');
    const arcWeekTrack = shadowRoot.getElementById('ag-sa-quota-week-track');
    const subEl = shadowRoot.getElementById('ag-sa-sub');

    const activeDisplayEmail = formatAccountEmailForDisplay(activeAcc, hideEmail);
    const dispName = activeAcc?.name || activeDisplayEmail || t('sidebarAccount.unsigned');
    const dispSub = activeAcc ? activeDisplayEmail : t('sidebarAccount.clickToSignIn');
    lastPlanInfo = planInfo;

    renderAvatarNode(avatarEl, avatarTxt, activeAcc);
    const showPaidAvatarRing = Boolean(activeAcc && planInfo && planInfo.isPaid);
    if (avatarRingEl) {
      if (avatarRingEl.classList?.contains?.('is-paid-ring') !== showPaidAvatarRing) {
        avatarRingEl.classList?.toggle?.('is-paid-ring', showPaidAvatarRing);
      }
      setAttrIfChanged(avatarRingEl, 'data-paid-ring', showPaidAvatarRing ? 'true' : 'false');
    }
    const mainHatEl = shadowRoot.getElementById('ag-sa-xmas-hat');
    if (mainHatEl && mainHatEl.hidden !== !activeAcc) {
      mainHatEl.hidden = !activeAcc;
    }
    const avatarBtnEl = shadowRoot.getElementById('ag-sa-avatar-btn');
    if (avatarBtnEl) {
      setAttrIfChanged(avatarBtnEl, 'data-paid-ring', showPaidAvatarRing ? 'true' : 'false');
    }
    if (nameEl) {
      setTextIfChanged(nameEl, dispName);
      setTitleIfChanged(nameEl, dispName);
    }
    syncAvatarButtonSemantics(avatarBtnEl, avatarEl);
    if (statusDot) {
      const dotTone = !activeAcc ? 'muted' : (activeAcc.suspended ? 'danger' : (activeAcc.authInvalid ? 'warn' : 'ok'));
      setAttrIfChanged(statusDot, 'data-tone', dotTone);
    }
    if (planEl) {
      const nextPlanHidden = !planInfo.text;
      if (planEl.hidden !== nextPlanHidden) planEl.hidden = nextPlanHidden;
      applySidebarPlanBadge(planEl, planInfo, matPrefs);
    }
    if (quotaRingEl) {
      const qStrings = getQuotaUiStrings(lastLang);
      const nextRingHidden = !activeAcc;
      if (quotaRingEl.hidden !== nextRingHidden) quotaRingEl.hidden = nextRingHidden;
      if (!activeAcc) {
        if (quotaCardOpen) closeQuotaCard(false, true);
        if (hoveredQuotaArc) hideQuotaTooltip();
      }
      const safePct5h = saFiniteNumOrNull(dualQuota.pct5h);
      const safePctWk = saFiniteNumOrNull(dualQuota.pctWeekly);
      const hasAnySafe = safePct5h !== null || safePctWk !== null;
      const isExhaustedSafe = Boolean(
        (safePct5h !== null && safePct5h <= 0)
        || (safePctWk !== null && safePctWk <= 0)
      );
      setAttrIfChanged(quotaRingEl, 'data-state', hasAnySafe ? 'ready' : 'unknown');
      if (isExhaustedSafe) setAttrIfChanged(quotaRingEl, 'data-exhausted', 'true');
      else removeAttrIfPresent(quotaRingEl, 'data-exhausted');
      setAttrIfChanged(quotaRingEl, 'data-5h-pct', safePct5h === null ? '' : String(Math.round(safePct5h)));
      setAttrIfChanged(quotaRingEl, 'data-week-pct', safePctWk === null ? '' : String(Math.round(safePctWk)));
      setAttrIfChanged(quotaRingEl, 'data-pool-key', dualQuota.poolKey || '');
      setAttrIfChanged(quotaRingEl, 'data-pool-title', dualQuota.poolTitle || '');
      setAttrIfChanged(quotaRingEl, 'aria-label', qStrings.ringAria);
      removeAttrIfPresent(quotaRingEl, 'title');
      const applyArc = (fillNode, trackNode, pctVal) => {
        const safePct = saFiniteNumOrNull(pctVal);
        if (safePct === null) {
          if (trackNode) {
            setAttrIfChanged(trackNode, 'stroke-dasharray', '100 100');
            setAttrIfChanged(trackNode, 'stroke-dashoffset', '0');
            setStyleIfChanged(trackNode, 'opacity', '0.45');
          }
          if (fillNode) {
            setAttrIfChanged(fillNode, 'stroke-dasharray', '0 100');
            setStyleIfChanged(fillNode, 'opacity', '0');
          }
          return;
        }
        const remain = Math.max(0, Math.min(100, safePct));
        const used = Math.max(0, 100 - remain);
        if (trackNode) {
          if (used <= 0.1) {
            setAttrIfChanged(trackNode, 'stroke-dasharray', '0 100');
            setAttrIfChanged(trackNode, 'stroke-dashoffset', '0');
            setStyleIfChanged(trackNode, 'opacity', '0');
          } else {
            setAttrIfChanged(trackNode, 'stroke-dasharray', `${used.toFixed(1)} 100`);
            setAttrIfChanged(trackNode, 'stroke-dashoffset', `${(-remain).toFixed(1)}`);
            setStyleIfChanged(trackNode, 'opacity', '1');
          }
        }
        if (fillNode) {
          if (remain <= 0.1) {
            setAttrIfChanged(fillNode, 'stroke-dasharray', '0 100');
            setStyleIfChanged(fillNode, 'opacity', '0');
          } else {
            setAttrIfChanged(fillNode, 'stroke-dasharray', `${remain.toFixed(1)} 100`);
            setStyleIfChanged(fillNode, 'opacity', '1');
          }
        }
      };
      applyArc(arc5hFill, arc5hTrack, safePct5h);
      applyArc(arcWeekFill, arcWeekTrack, safePctWk);
      if (hoveredQuotaArc && !quotaCardOpen && activeAcc) {
        const tip = getQuotaEl('ag-sa-quota-tooltip');
        if (tip && !tip.hidden) {
          if (setTextIfChanged(tip, formatQuotaTipText(hoveredQuotaArc))) {
            positionQuotaTooltip();
          }
        }
      }
      if (quotaCardOpen && activeAcc) {
        syncQuotaCardContent();
        positionQuotaCard();
      }
    }
    if (subEl) {
      setTextIfChanged(subEl, dispSub);
      setTitleIfChanged(subEl, dispSub);
    }
    if (trig) {
      removeAttrIfPresent(trig, 'title');
      setAttrIfChanged(trig, 'aria-label', `${t('sidebarAccount.triggerAria')} ${dispName}${planInfo.fullText ? ` · ${planInfo.fullText}` : ''}`);
    }
    if (switchedAccount) {
      playSwitchDockAnimation();
    }

    const popTitle = getPopEl('ag-sa-pop-title');
    const popCount = getPopEl('ag-sa-pop-count');
    if (popTitle) setTextIfChanged(popTitle, t('sidebarAccount.quickSwitch'));
    if (popCount) setTextIfChanged(popCount, String(accounts.length));

    const lblProfile = getPopEl('ag-sa-lbl-profile');
    const lblRefresh = getPopEl('ag-sa-lbl-refresh');
    const lblAdd = getPopEl('ag-sa-lbl-add');
    const lblAccounts = getPopEl('ag-sa-lbl-accounts');
    const lblSettings = getPopEl('ag-sa-lbl-settings');
    if (lblProfile) setTextIfChanged(lblProfile, t('sidebarAccount.profileHomeMenu') || '个人用量主页');
    const phEnabled = typeof window !== 'undefined' && typeof window.__AGContextMeter?.getProfileHomeEnabled === 'function'
      ? Boolean(window.__AGContextMeter.getProfileHomeEnabled())
      : true;
    const topActWrap = getPopEl('ag-sa-top-actions');
    const topDivEl = getPopEl('ag-sa-top-divider');
    const actProfileBtn = getPopEl('ag-sa-act-profile');
    if (topActWrap && topActWrap.hidden !== !phEnabled) topActWrap.hidden = !phEnabled;
    if (topDivEl && topDivEl.hidden !== !phEnabled) topDivEl.hidden = !phEnabled;
    if (actProfileBtn && actProfileBtn.hidden !== !phEnabled) actProfileBtn.hidden = !phEnabled;
    if (lblRefresh) setTextIfChanged(lblRefresh, refreshingActive ? t('sidebarAccount.refreshing') : t('sidebarAccount.refreshActive'));
    if (lblAdd) setTextIfChanged(lblAdd, busy ? t('accounts.actionBusy') : t('sidebarAccount.addAccount'));
    if (lblAccounts) setTextIfChanged(lblAccounts, t('accountsPage.navLabel'));
    const languageLabel = getPopEl('ag-sa-lbl-language');
    const langRowTitle = t('sidebarAccount.language');
    if (languageLabel) setTextIfChanged(languageLabel, langRowTitle);
    const langNativeLabel = resolveSaLangNativeLabel(lastLang);
    const langFlagSlot = getPopEl('ag-sa-lang-flag');
    if (langFlagSlot) {
      const nextFlagHtml = renderSaLanguageFlagSvg(lastLang, 18);
      if (langFlagSlot.dataset?.langCode !== lastLang || !langFlagSlot.firstChild) {
        langFlagSlot.innerHTML = nextFlagHtml;
        if (langFlagSlot.dataset) langFlagSlot.dataset.langCode = lastLang;
      }
    }
    const langPreviewEl = getPopEl('ag-sa-lang-preview');
    if (langPreviewEl) {
      setTitleIfChanged(langPreviewEl, langNativeLabel);
      setAttrIfChanged(langPreviewEl, 'data-lang-label', langNativeLabel);
      setAttrIfChanged(langPreviewEl, 'aria-label', langNativeLabel);
    }
    const actLangBtn = getPopEl('ag-sa-act-language');
    if (actLangBtn) {
      const fullLangDesc = langRowTitle && langNativeLabel ? `${langRowTitle}: ${langNativeLabel}` : (langNativeLabel || langRowTitle || '');
      setTitleIfChanged(actLangBtn, fullLangDesc);
      setAttrIfChanged(actLangBtn, 'data-lang-label', langNativeLabel);
      setAttrIfChanged(actLangBtn, 'aria-label', fullLangDesc);
    }
    const langCurEl = getPopEl('ag-sa-lang-current');
    if (langCurEl) {
      setTextIfChanged(langCurEl, langNativeLabel);
      setAttrIfChanged(langCurEl, 'lang', lastLang);
    }
    if (lblSettings) setTextIfChanged(lblSettings, t('sidebarAccount.settings'));
    const popNode = getPopEl('ag-sa-popover');
    if (popNode) {
      const isRtlMenu = typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
        ? globalThis.__AG_IS_RTL_PANEL_LANG__(lastLang)
        : lastLang === 'ar';
      const nextDir = isRtlMenu ? 'rtl' : 'ltr';
      if (popNode.dir !== nextDir) popNode.dir = nextDir;
    }

    const actRefresh = getPopEl('ag-sa-act-refresh');
    if (actRefresh) {
      const nextDisabled = busy || refreshingActive || !activeAcc;
      if (actRefresh.disabled !== nextDisabled) actRefresh.disabled = nextDisabled;
      const shouldKeepSpinCls = !shouldSkipMotion() && (refreshingActive || refreshVisualPhase === 'spinning');
      if (actRefresh.classList.contains('is-spinning') !== shouldKeepSpinCls) {
        actRefresh.classList.toggle('is-spinning', shouldKeepSpinCls);
      }
      if (actRefresh.classList.contains('is-refreshing') !== shouldKeepSpinCls) {
        actRefresh.classList.toggle('is-refreshing', shouldKeepSpinCls);
      }
    }
    syncRefreshSubtleNodes();
    const actAdd = getPopEl('ag-sa-act-add');
    if (actAdd && actAdd.disabled !== busy) actAdd.disabled = busy;
    const popApiValEl = getPopEl('ag-sa-pop-api-val');
    const popPartialWarnEl = getPopEl('ag-sa-pop-partial-warn');
    const activePartialHistory = Boolean(activeAcc && activeUsage?.partialHistory);
    const activeColdErr = activePartialHistory ? String(activeUsage?.coldArchiveError || '') : '';
    const popPartialWarnText = activePartialHistory
      ? t('accountsPage.partialHistoryWarning', { file: 'pricing_ledger_v1.cold-archive.sqlite' })
      : '';
    const popPartialWarnTip = (activePartialHistory && activeColdErr)
      ? t('accountsPage.partialHistoryTooltip', { file: 'pricing_ledger_v1.cold-archive.sqlite', error: activeColdErr })
      : popPartialWarnText;
    if (popApiValEl) {
      const d7 = Number(activeUsage?.rolling7dApiCostUsd || 0);
      const tot = Number(activeUsage?.totalApiCostUsd || 0);
      const cyc = Number(activeUsage?.currentCycleApiCostUsd ?? d7);
      const saveUsd = Number(activeUsage?.cacheSavingsUsd || 0);
      if (activeAcc && (d7 > 0 || tot > 0)) {
        const fmtUsd = (v) => (v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(1).replace(/\.0$/, '')}`);
        const partialBadgeTxt = activePartialHistory ? ` · ${t('accountsPage.partialHistoryBadge')}` : '';
        popApiValEl.textContent = `7D ≈${fmtUsd(d7)} · ${fmtUsd(tot)}${partialBadgeTxt}`;
        popApiValEl.title = `Cycle ≈${fmtUsd(cyc)} · 7D ≈${fmtUsd(d7)} · Total ≈${fmtUsd(tot)}${saveUsd > 0.01 ? ` · Cache saved ≈${fmtUsd(saveUsd)}` : ''}${popPartialWarnTip ? ` · ${popPartialWarnTip}` : ''}`;
        popApiValEl.classList?.toggle?.('is-partial-history', activePartialHistory);
        popApiValEl.setAttribute?.('data-partial-history', activePartialHistory ? 'true' : 'false');
        popApiValEl.hidden = false;
      } else {
        popApiValEl.title = '';
        popApiValEl.classList?.toggle?.('is-partial-history', false);
        popApiValEl.setAttribute?.('data-partial-history', 'false');
        popApiValEl.hidden = true;
      }
    }
    if (popPartialWarnEl) {
      popPartialWarnEl.hidden = !activePartialHistory;
      popPartialWarnEl.textContent = popPartialWarnText;
      popPartialWarnEl.title = popPartialWarnTip;
      popPartialWarnEl.setAttribute?.('data-partial-history', activePartialHistory ? 'true' : 'false');
    }

    const listEl = getPopEl('ag-sa-list');
    const pillEl = getPopEl('ag-sa-hover-pill');
    const doc = hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (listEl && doc) {
      const listSig = JSON.stringify({
        hideEmail,
        switchingEmail: switchingEmail || '',
        busy,
        matPrefs: [matPrefs.platinumPreset, matPrefs.goldPreset],
        emptyTxt: t('sidebarAccount.emptyAccounts'),
        items: accounts.map((acc) => {
          const qInfo = resolveCompactQuotaHintWithCache(acc);
          const pInfo = normalizePlanBadge(acc, acc.isActive ? quotaView : null, acc.isActive ? planStatus : null);
          return [
            acc.accountId || acc.email || '',
            acc.email || '',
            acc.maskedEmail || '',
            acc.name || '',
            pInfo.text || '',
            pInfo.visualTier || '',
            Boolean(acc.isActive),
            Boolean(acc.suspended),
            Boolean(acc.hasRefreshToken),
            Boolean(acc.authInvalid),
            acc.profilePictureUrl ? String(acc.profilePictureUrl).slice(0, 48) : '',
            qInfo.pct,
            qInfo.tone,
            qInfo.text,
            Boolean(qInfo.isStale)
          ];
        })
      });
      const existingRows = listEl.querySelectorAll ? Array.from(listEl.querySelectorAll('.sa-opt-row') || []) : [];
      const existingOptsCount = listEl.querySelectorAll ? listEl.querySelectorAll('.sa-opt, .sa-empty').length : 0;
      const shouldRebuildList = listSig !== lastListSig || existingOptsCount === 0 || Boolean(opts.animateOpen);
      if (shouldRebuildList) {
        lastListSig = listSig;
        const prevScrollTop = Number(listEl.scrollTop || 0);
        const canPatchRowsInPlace = Boolean(
          !opts.animateOpen
          && accounts.length > 0
          && existingRows.length === accounts.length
          && existingRows.every((r, idx) => r.getAttribute('data-account-key') === String(accounts[idx]?.accountId || accounts[idx]?.email || ''))
        );

        const patchSingleAccountRowInPlace = (row, acc, shouldAnimateCheck) => {
          row._agSaAcc = acc;
          const accKey = String(acc.accountId || acc.email || '');
          setAttrIfChanged(row, 'data-account-key', accKey);
          const normAccEmail = String(acc.email || '').trim().toLowerCase();
          const isPendingRestartThis = Boolean(acc.pendingRestartTarget);
          const isEffectiveActive = Boolean(acc.isActive && !isPendingRestartThis);
          const isSwitchingThis = Boolean(switchingEmail && normAccEmail && switchingEmail === normAccEmail);
          const missingCred = !acc.hasRefreshToken;
          const needsReauthBadge = Boolean(!acc.suspended && (acc.authInvalid || missingCred));
          const showInlineReauthBtn = Boolean(needsReauthBadge && !acc.isActive && typeof onAddAccount === 'function');

          const nextRowCls = `sa-opt-row${isEffectiveActive ? ' is-active' : ''}${isPendingRestartThis ? ' is-pending-restart' : ''}${acc.suspended ? ' is-suspended' : ''}${isSwitchingThis ? ' is-switching' : ''}${showInlineReauthBtn ? ' has-reauth' : ''}`;
          if (row.className !== nextRowCls) row.className = nextRowCls;

          const btn = row.querySelector?.('.sa-opt');
          if (!btn) return;
          const nextBtnCls = `sa-opt${isEffectiveActive ? ' is-active' : ''}${isPendingRestartThis ? ' is-pending-restart' : ''}${acc.suspended ? ' is-suspended' : ''}${isSwitchingThis ? ' is-switching' : ''}`;
          if (btn.className !== nextBtnCls) btn.className = nextBtnCls;
          setAttrIfChanged(btn, 'aria-checked', isEffectiveActive ? 'true' : 'false');
          setAttrIfChanged(btn, 'data-account-id', accKey);
          setAttrIfChanged(btn, 'data-account-email', acc.email || '');

          const avRing = btn.querySelector?.('.sa-avatar-ring');
          const av = btn.querySelector?.('.sa-avatar');
          const avT = av?.querySelector?.('span');
          if (av && avT) renderAvatarNode(av, avT, acc);

          const pInfo = normalizePlanBadge(acc, acc.isActive ? quotaView : null, acc.isActive ? planStatus : null);
          const itemShowPaidRing = Boolean(pInfo && pInfo.isPaid);
          if (avRing) {
            const nextRingCls = `sa-avatar-ring${itemShowPaidRing ? ' is-paid-ring' : ''}`;
            if (avRing.className !== nextRingCls) avRing.className = nextRingCls;
            setAttrIfChanged(avRing, 'data-paid-ring', itemShowPaidRing ? 'true' : 'false');
            syncActiveAvatarHatNode(doc, avRing, isEffectiveActive, 'saopt');
          }

          const accDispEmail = formatAccountEmailForDisplay(acc, hideEmail);
          const accDispName = acc.name || accDispEmail || '--';
          const top = btn.querySelector?.('.sa-opt-top');
          if (top) {
            let nm = top.querySelector?.('.sa-opt-name');
            if (!nm) {
              nm = doc.createElement('span');
              nm.className = 'sa-opt-name';
              top.insertBefore(nm, top.firstChild || null);
            }
            setTextIfChanged(nm, accDispName);
            setTitleIfChanged(nm, accDispName);

            let pb = top.querySelector?.('.sa-plan');
            if (pInfo.text) {
              if (!pb) {
                pb = doc.createElement('span');
                top.insertBefore(pb, nm.nextSibling || null);
              }
              applySidebarPlanBadge(pb, pInfo, matPrefs);
            } else if (pb) {
              try { pb.remove(); } catch { top.removeChild(pb); }
            }

            let pendTag = top.querySelector?.('[data-sa-pending-restart="true"]');
            if (isPendingRestartThis) {
              if (!pendTag) {
                pendTag = doc.createElement('span');
                pendTag.className = 'sa-opt-auth-tag';
                pendTag.setAttribute('data-sa-pending-restart', 'true');
                top.appendChild(pendTag);
              }
              setTextIfChanged(pendTag, t('accounts.pendingRestartTag') || '待重启生效');
            } else if (pendTag) {
              try { pendTag.remove(); } catch { top.removeChild(pendTag); }
            }

            let authTag = top.querySelector?.('[data-sa-auth-state]');
            if (needsReauthBadge) {
              if (!authTag) {
                authTag = doc.createElement('span');
                authTag.className = 'sa-opt-auth-tag';
                top.appendChild(authTag);
              }
              setAttrIfChanged(authTag, 'data-sa-auth-state', acc.authInvalid ? 'auth_invalid' : (acc.isActive ? 'active_no_backup' : 'missing_auth'));
              setTextIfChanged(authTag, acc.authInvalid
                ? t('accounts.reauthRequired')
                : (acc.isActive
                  ? (t('sidebarAccount.activeNoBackupBadge') || '未备份凭据')
                  : (t('sidebarAccount.missingAuthBadge') || '缺少授权')));
            } else if (authTag) {
              try { authTag.remove(); } catch { top.removeChild(authTag); }
            }
          }

          const em = btn.querySelector?.('.sa-opt-email');
          if (em) {
            setTextIfChanged(em, accDispEmail);
            setTitleIfChanged(em, accDispEmail || '');
          }

          const qInfo = resolveCompactQuotaHintWithCache(acc);
          setAttrIfChanged(row, 'data-quota-stale', qInfo.isStale ? 'true' : 'false');
          const qRow = btn.querySelector?.('.sa-opt-quota');
          if (qRow) {
            let bar = qRow.querySelector?.('.sa-opt-bar');
            let fill = bar?.querySelector?.('.sa-opt-fill');
            let qTxt = qRow.querySelector?.('.sa-opt-qtext');
            const qPctNum = saFiniteNumOrNull(qInfo.pct);
            const holdBarWhileRefreshing = Boolean((refreshingActive || refreshVisualPhase === 'spinning') && qPctNum === null && bar && fill);
            if (qPctNum !== null) {
              if (!bar || !fill) {
                bar = doc.createElement('span');
                bar.className = 'sa-opt-bar';
                fill = doc.createElement('span');
                fill.className = 'sa-opt-fill';
                bar.appendChild(fill);
                qRow.insertBefore(bar, qTxt || qRow.firstChild || null);
              }
              setAttrIfChanged(fill, 'data-tone', qInfo.tone);
              setStyleIfChanged(fill, 'width', `${qPctNum}%`);
            } else if (bar && !holdBarWhileRefreshing) {
              try { bar.remove(); } catch { qRow.removeChild(bar); }
            }
            if (!qTxt) {
              qTxt = doc.createElement('span');
              qTxt.className = 'sa-opt-qtext';
              qRow.appendChild(qTxt);
            }
            if (!holdBarWhileRefreshing) {
              setAttrIfChanged(qTxt, 'data-tone', qInfo.tone);
              setTextIfChanged(qTxt, qInfo.text);
              setTitleIfChanged(qTxt, qInfo.text || '');
            }
          }

          const chk = btn.querySelector?.('.sa-opt-check');
          if (chk) {
            const wantState = isSwitchingThis ? 'spinner' : (isEffectiveActive ? 'tick' : 'none');
            if (chk.getAttribute('data-chk-kind') !== wantState) {
              setAttrIfChanged(chk, 'data-chk-kind', wantState);
              while (chk.firstChild) chk.removeChild(chk.firstChild);
              if (wantState === 'spinner') {
                chk.appendChild(createSpinnerSvg(doc));
              } else if (wantState === 'tick') {
                chk.appendChild(createTickSVG(doc, shouldAnimateCheck && !shouldSkipMotion()));
              }
            }
          }

          let reauthInline = row.querySelector?.('[data-sa-reauth-btn="true"]');
          if (showInlineReauthBtn) {
            const reauthLabel = t('accounts.reauthOAuthBtn');
            if (!reauthInline) {
              reauthInline = doc.createElement('button');
              reauthInline.type = 'button';
              reauthInline.className = 'sa-opt-reauth-inline';
              reauthInline.setAttribute('data-sa-reauth-btn', 'true');
              reauthInline.addEventListener('click', (ev) => {
                ev?.stopPropagation?.();
                void runAddOrReauthAction();
              });
              row.appendChild(reauthInline);
            }
            setAttrIfChanged(reauthInline, 'data-account-id', accKey);
            setAttrIfChanged(reauthInline, 'data-account-email', acc.email || '');
            setTextIfChanged(reauthInline, reauthLabel);
            setAttrIfChanged(reauthInline, 'aria-label', `${reauthLabel} ${accDispName}`);
          } else if (reauthInline) {
            try { reauthInline.remove(); } catch { row.removeChild(reauthInline); }
          }
        };

        if (canPatchRowsInPlace) {
          const shouldAnimateCheck = Boolean(switchedAccount);
          for (let i = 0; i < accounts.length; i += 1) {
            patchSingleAccountRowInPlace(existingRows[i], accounts[i], shouldAnimateCheck);
          }
        } else {
          for (const ch of Array.from(listEl.children || [])) {
            if (ch && ch !== pillEl && ch.id !== 'ag-sa-hover-pill') {
              try { ch.remove(); } catch { listEl.removeChild(ch); }
            }
          }
          if (accounts.length === 0) {
            const empty = doc.createElement('div');
            empty.className = 'sa-empty';
            empty.textContent = t('sidebarAccount.emptyAccounts');
            listEl.appendChild(empty);
          } else {
            const shouldAnimateCheck = Boolean(opts.animateOpen || switchedAccount);
            for (const initAcc of accounts) {
              const accKey = String(initAcc.accountId || initAcc.email || '');
              const row = doc.createElement('div');
              row.setAttribute('role', 'presentation');
              row.setAttribute('data-sa-magnetic', 'true');
              row.setAttribute('data-account-key', accKey);
              row._agSaAcc = initAcc;

              const btn = doc.createElement('button');
              btn.type = 'button';
              btn.className = 'sa-opt';
              btn.setAttribute('role', 'menuitemradio');
              btn.setAttribute('data-sa-magnetic', 'true');

              const avRing = doc.createElement('span');
              avRing.className = 'sa-avatar-ring';
              const avGap = doc.createElement('span');
              avGap.className = 'sa-avatar-ring-gap';
              const av = doc.createElement('span');
              av.className = 'sa-avatar';
              const avT = doc.createElement('span');
              av.appendChild(avT);
              avGap.appendChild(av);
              avRing.appendChild(avGap);

              const info = doc.createElement('span');
              info.className = 'sa-opt-info';
              const top = doc.createElement('span');
              top.className = 'sa-opt-top';
              const nm = doc.createElement('span');
              nm.className = 'sa-opt-name';
              top.appendChild(nm);
              const em = doc.createElement('span');
              em.className = 'sa-opt-email';
              const qRow = doc.createElement('span');
              qRow.className = 'sa-opt-quota';
              const qTxt = doc.createElement('span');
              qTxt.className = 'sa-opt-qtext';
              qRow.appendChild(qTxt);
              info.appendChild(top);
              info.appendChild(em);
              info.appendChild(qRow);

              const chk = doc.createElement('span');
              chk.className = 'sa-opt-check';
              chk.setAttribute('aria-hidden', 'true');

              btn.appendChild(avRing);
              btn.appendChild(info);
              btn.appendChild(chk);

              btn.addEventListener('click', (ev) => {
                ev?.stopPropagation?.();
                const acc = row._agSaAcc || initAcc;
                if (busy || switchingEmail) {
                  setFeedback(t('sidebarAccount.busyBlocked'), 'idle');
                  return;
                }
                if (acc.isActive) {
                  setFeedback(t('sidebarAccount.alreadyActive'), 'idle');
                  return;
                }
                if (acc.suspended) {
                  setFeedback(t('sidebarAccount.suspendedSwitchBlocked'), 'error');
                  return;
                }
                void executeDirectSwitch(acc);
              });

              row.appendChild(btn);
              patchSingleAccountRowInPlace(row, initAcc, shouldAnimateCheck);
              listEl.appendChild(row);
            }
          }
          if (prevScrollTop > 0) listEl.scrollTop = prevScrollTop;
        }
      }
    }

    const fbEl = getPopEl('ag-sa-feedback');
    if (fbEl) {
      const text = lastActionFeedback || st.feedback || '';
      const tone = lastActionFeedback ? lastActionTone : (st.feedbackTone === 'error' ? 'error' : (st.feedbackTone === 'success' ? 'ok' : 'idle'));
      const act = lastActionFeedback ? lastActionFeedbackAction : null;
      const actSec = lastActionFeedback ? lastActionFeedbackSecondary : null;
      fbEl.hidden = !text;
      const fbTextEl = getPopEl('ag-sa-feedback-text');
      const fbActEl = getPopEl('ag-sa-feedback-action');
      const fbActSecEl = getPopEl('ag-sa-feedback-action-secondary');
      if (fbTextEl) {
        fbTextEl.textContent = text;
      } else {
        fbEl.textContent = text;
      }
      if (fbActEl) {
        fbActEl.hidden = !(text && act);
        fbActEl.textContent = (text && act) ? act.label : '';
        fbActEl.onclick = (text && act)
          ? (ev) => {
              ev?.stopPropagation?.();
              act.onClick();
            }
          : null;
      }
      if (fbActSecEl) {
        fbActSecEl.hidden = !(text && actSec);
        fbActSecEl.textContent = (text && actSec) ? actSec.label : '';
        fbActSecEl.onclick = (text && actSec)
          ? (ev) => {
              ev?.stopPropagation?.();
              actSec.onClick();
            }
          : null;
      }
      fbEl.setAttribute('data-tone', tone);
    }
  }

  function teardownLanguageWheelView(restoreFocus = false) {
    if (languageCloseTimer) {
      clearTimeout(languageCloseTimer);
      languageCloseTimer = null;
    }
    if (languageWheelCtrl) {
      try { languageWheelCtrl.destroy(); } catch { }
      languageWheelCtrl = null;
    }
    languageViewOpen = false;
    const popEl = getPopEl('ag-sa-popover');
    const accView = getPopEl('ag-sa-accounts-view');
    const langView = getPopEl('ag-sa-language-view');
    const actLang = getPopEl('ag-sa-act-language');
    if (langView) {
      langView.classList.remove('is-visible', 'is-leaving');
      langView.hidden = true;
      langView.innerHTML = '';
    }
    if (accView) {
      accView.hidden = false;
      accView.inert = false;
      accView.removeAttribute('aria-hidden');
    }
    if (popEl) popEl.classList.remove('is-language-mode');
    if (actLang) actLang.setAttribute('aria-expanded', 'false');
    if (restoreFocus && menuOpen) {
      try { actLang?.focus?.({ preventScroll: true }); } catch { try { actLang?.focus?.(); } catch { } }
    }
  }

  function closeLanguageWheelView(opts = {}) {
    const restoreFocus = Boolean(opts.restoreFocus);
    const immediate = Boolean(opts.immediate) || shouldSkipMotion();
    if (languageCloseTimer) {
      clearTimeout(languageCloseTimer);
      languageCloseTimer = null;
    }
    if (languageWheelCtrl) {
      try { languageWheelCtrl.destroy(); } catch { }
      languageWheelCtrl = null;
    }
    languageViewOpen = false;
    const popEl = getPopEl('ag-sa-popover');
    const accView = getPopEl('ag-sa-accounts-view');
    const langView = getPopEl('ag-sa-language-view');
    const actLang = getPopEl('ag-sa-act-language');
    if (accView) {
      accView.hidden = false;
      accView.inert = false;
      accView.removeAttribute('aria-hidden');
    }
    if (popEl) popEl.classList.remove('is-language-mode');
    if (actLang) actLang.setAttribute('aria-expanded', 'false');

    if (immediate || !langView || langView.hidden) {
      if (langView) {
        langView.classList.remove('is-visible', 'is-leaving');
        langView.hidden = true;
      }
      if (restoreFocus && menuOpen) {
        try { actLang?.focus?.({ preventScroll: true }); } catch { try { actLang?.focus?.(); } catch { } }
      }
      return;
    }

    langView.classList.remove('is-visible');
    langView.classList.add('is-leaving');
    languageCloseTimer = setTimeout(() => {
      languageCloseTimer = null;
      if (!languageViewOpen && langView) {
        langView.classList.remove('is-visible', 'is-leaving');
        langView.hidden = true;
      }
    }, 165);
    if (restoreFocus && menuOpen) {
      try { actLang?.focus?.({ preventScroll: true }); } catch { try { actLang?.focus?.(); } catch { } }
    }
  }

  function createEmbeddedLanguageWheelController(mount, opts) {
    const doc = mount.ownerDocument || document;
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const current = saNormalizeLangCode(opts.currentLang || 'zh-CN');
    const isRtl = typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
      ? globalThis.__AG_IS_RTL_PANEL_LANG__(current)
      : current === 'ar';
    const allItems = resolveSaLanguageCatalog(current);
    const rowH = 44;
    const blurFactor = 1.45;
    const damp = 0.91;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    let query = '';
    let items = [];
    let nodes = [];
    let nodeStates = [];
    let pos = 0;
    let vel = 0;
    let targetPos = null;
    let dragging = false;
    let dragMoved = false;
    let activePointerId = null;
    let hasPointerCapture = false;
    let downItemIdx = null;
    let startY = 0;
    let lastY = 0;
    let lastMoveTime = 0;
    let velSamples = [];
    let suppressItemClickUntil = 0;
    let lastHandledMoveEv = null;
    let lastHandledEndEv = null;
    let winMoveHandler = null;
    let winUpHandler = null;
    let winCancelHandler = null;
    let winBlurHandler = null;
    let arrowAngle = 0;
    let lastIdx = -1;
    let destroyed = false;
    let raf = 0;
    let renderRaf = 0;
    let vpRect = null;

    mount.dir = isRtl ? 'rtl' : 'ltr';
    mount.lang = current;

    const backText = t('fsp.fs.backShort') || 'Back';
    const titleText = t('sidebarAccount.chooseLanguage');
    const searchPh = t('sidebarAccount.searchLanguages');
    const closeText = t('common.close');
    const emptyText = t('sidebarAccount.noLanguages');

    mount.innerHTML = `
      <span id="ag-sa-language-title" class="sa-sr-only">${saEscapeHtml(titleText)}</span>
      <div class="sa-lw-top">
        <button id="ag-sa-lw-back" class="sa-lw-back" type="button" aria-label="${saEscapeHtml(backText)}" title="${saEscapeHtml(backText)}">
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5L6 8l4.5 4.5"/></svg>
        </button>
        <div class="sa-lw-search-wrap">
          <svg class="sa-lw-search-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.8" stroke="currentColor" stroke-width="1.5"/><path d="M10.8 10.8L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          <input id="ag-sa-lw-search" class="sa-lw-search" type="search" placeholder="${saEscapeHtml(searchPh)}" aria-label="${saEscapeHtml(searchPh)}" />
          <span id="ag-sa-lw-count" class="sa-lw-count" aria-hidden="true">${allItems.length}</span>
        </div>
        <button id="ag-sa-lw-close" class="sa-lw-close" type="button" aria-label="${saEscapeHtml(closeText)}" title="${saEscapeHtml(closeText)}">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
        </button>
      </div>
      <div id="ag-sa-lw-viewport" class="sa-lw-viewport" tabindex="0" role="listbox" aria-label="${saEscapeHtml(titleText)}">
        <div class="sa-lw-focus-band" aria-hidden="true"></div>
        <div class="sa-lw-arrow-wrap" aria-hidden="true">
          <svg id="ag-sa-lw-arrow" class="sa-lw-arrow-svg" viewBox="0 0 24 24" fill="none"><path d="M4 12h15M13 6l6 6-6 6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div id="ag-sa-lw-items" class="sa-lw-items-layer"></div>
        <div id="ag-sa-lw-empty" class="sa-lw-empty" role="status" hidden>${saEscapeHtml(emptyText)}</div>
        <div id="ag-sa-lw-dot" class="sa-lw-touch-dot" aria-hidden="true"></div>
      </div>
      <div class="sa-lw-footer">
        <button id="ag-sa-lw-pill" class="sa-lw-float-pill" type="button"></button>
      </div>
    `;

    const backBtn = mount.querySelector('#ag-sa-lw-back');
    const closeBtn = mount.querySelector('#ag-sa-lw-close');
    const countEl = mount.querySelector('#ag-sa-lw-count');
    const searchEl = mount.querySelector('#ag-sa-lw-search');
    const vpEl = mount.querySelector('#ag-sa-lw-viewport');
    const arrowEl = mount.querySelector('#ag-sa-lw-arrow');
    const layerEl = mount.querySelector('#ag-sa-lw-items');
    const emptyEl = mount.querySelector('#ag-sa-lw-empty');
    const pillEl = mount.querySelector('#ag-sa-lw-pill');
    const dotEl = mount.querySelector('#ag-sa-lw-dot');

    const getCenterIndex = () => (items.length ? clamp(Math.round(targetPos !== null ? targetPos : pos), 0, items.length - 1) : -1);
    const getCurrentItem = () => {
      const idx = getCenterIndex();
      return idx >= 0 ? (items[idx] || null) : null;
    };

    const updatePill = (item) => {
      if (!item || !pillEl) return;
      pillEl.setAttribute('data-focused-lang', item.code);
      pillEl.innerHTML = `
        <span class="sa-lw-pill-left">
          ${renderSaLanguageFlagSvg(item.code, 18)}
          <span class="sa-lw-pill-native" lang="${saEscapeHtml(item.code)}">${saEscapeHtml(item.nativeLabel)}</span>
        </span>
        <span class="sa-lw-pill-right">
          <span class="sa-lw-pill-iso">${saEscapeHtml(item.code.toUpperCase())}</span>
          <span class="sa-lw-pill-check" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5L6.5 11.5L12.5 5"/></svg>
          </span>
        </span>
      `;
    };

    const renderFrame = () => {
      const maxIdx = Math.max(0, items.length - 1);
      const centerIdx = items.length ? clamp(Math.round(pos), 0, maxIdx) : -1;
      if (centerIdx >= 0 && centerIdx !== lastIdx && items[centerIdx]) {
        lastIdx = centerIdx;
        updatePill(items[centerIdx]);
      }
      if (vpEl) {
        const activeNode = centerIdx >= 0 ? nodes[centerIdx] : null;
        if (activeNode && activeNode.id) {
          if (vpEl.getAttribute?.('aria-activedescendant') !== activeNode.id) {
            vpEl.setAttribute('aria-activedescendant', activeNode.id);
          }
        } else {
          vpEl.removeAttribute?.('aria-activedescendant');
        }
      }
      const targetAngle = clamp(vel * 38, -28, 28);
      arrowAngle += (targetAngle - arrowAngle) * 0.24;
      if (Math.abs(arrowAngle) < 0.05) arrowAngle = 0;
      if (arrowEl) {
        const flip = isRtl ? 'scaleX(-1) ' : '';
        arrowEl.style.transform = `${flip}rotate(${arrowAngle.toFixed(2)}deg)`;
      }
      if (pillEl) pillEl.classList.toggle('is-scrolling', Math.abs(vel) > 0.07 || dragging);

      for (let i = 0; i < nodes.length; i++) {
        const dist = i - pos;
        const absD = Math.abs(dist);
        const n = nodes[i];
        const st = nodeStates[i] || (nodeStates[i] = { visible: null, selected: null, transform: '', opacity: '', filter: '' });
        const isSel = i === centerIdx;
        if (st.selected !== isSel) {
          st.selected = isSel;
          n.setAttribute('aria-selected', isSel ? 'true' : 'false');
          n.classList.toggle('is-focused', isSel);
        }
        if (absD > 4.2) {
          if (st.visible !== false) { st.visible = false; n.style.display = 'none'; }
          continue;
        }
        if (st.visible !== true) { st.visible = true; n.style.display = 'flex'; }
        const y = dist * rowH;
        const scale = Math.max(0.70, 1 - absD * 0.08);
        const op = Math.max(0.10, 1 - absD * 0.27);
        const rawBlur = absD < 0.14 ? 0 : Math.min(4.6, Math.pow(absD, 1.15) * blurFactor);
        const blurTier = rawBlur < 0.45 ? 0 : (rawBlur < 1.35 ? 1 : (rawBlur < 2.45 ? 2 : 3));
        const rotX = clamp(-dist * 10, -34, 34);
        const nextTransform = `translate3d(0, calc(-50% + ${y.toFixed(1)}px), 0) rotateX(${rotX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        const nextOpacity = op.toFixed(3);
        const nextFilter = (!isLiteModeActive() && blurTier > 0) ? `blur(${blurTier}px)` : 'none';
        if (st.transform !== nextTransform) { st.transform = nextTransform; n.style.transform = nextTransform; }
        if (st.opacity !== nextOpacity) { st.opacity = nextOpacity; n.style.opacity = nextOpacity; }
        if (st.filter !== nextFilter) { st.filter = nextFilter; n.style.filter = nextFilter; }
      }
    };

    const isWheelDocHidden = () => {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        const winRef = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
        if (winRef && (Number(winRef.screenX) <= -30000 || Number(winRef.screenY) <= -30000)) return true;
      } catch { }
      return false;
    };

    const cancelWheelFrames = () => {
      const cafFn = win?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (raf && cafFn) { try { cafFn(raf); } catch { } }
      if (renderRaf && cafFn) { try { cafFn(renderRaf); } catch { } }
      raf = 0;
      renderRaf = 0;
    };

    const snapAndStopForHidden = () => {
      if (destroyed) return;
      cancelWheelFrames();
      if (dragging) {
        const pid = activePointerId;
        const hadCap = hasPointerCapture;
        dragging = false;
        dragMoved = false;
        activePointerId = null;
        hasPointerCapture = false;
        downItemIdx = null;
        vpRect = null;
        velSamples = [];
        detachWinListeners();
        if (hadCap && pid !== null && vpEl?.releasePointerCapture) {
          try { vpEl.releasePointerCapture(pid); } catch { }
        }
        vpEl?.classList?.remove?.('is-dragging');
        dotEl?.classList?.remove?.('is-visible');
        opts.onPointerActivity?.('end');
      }
      if (items.length > 0) {
        const maxIdx = Math.max(0, items.length - 1);
        const snapBase = targetPos !== null ? targetPos : pos;
        pos = clamp(Math.round(snapBase), 0, maxIdx);
      } else {
        pos = 0;
      }
      targetPos = null;
      vel = 0;
      arrowAngle = 0;
      renderFrame();
    };

    const needsAnimation = () => {
      if (destroyed || dragging || !items.length || isWheelDocHidden()) return false;
      if (targetPos !== null) return true;
      const maxIdx = Math.max(0, items.length - 1);
      if (pos < -0.004 || pos > maxIdx + 0.004) return true;
      if (Math.abs(vel) >= 0.006) return true;
      if (Math.abs(Math.round(pos) - pos) >= 0.004) return true;
      if (Math.abs(arrowAngle) >= 0.05) return true;
      return false;
    };

    const scheduleTick = () => {
      if (destroyed || raf) return;
      if (isWheelDocHidden()) {
        snapAndStopForHidden();
        return;
      }
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) {
        if (targetPos !== null) { pos = targetPos; targetPos = null; vel = 0; }
        renderFrame();
        return;
      }
      raf = rafFn(() => {
        raf = 0;
        if (destroyed) return;
        if (isWheelDocHidden()) {
          snapAndStopForHidden();
          return;
        }
        const maxIdx = Math.max(0, items.length - 1);
        if (!dragging) {
          if (targetPos !== null) {
            const diff = targetPos - pos;
            vel = diff * 0.22;
            pos += vel;
            if (Math.abs(diff) < 0.006) { pos = targetPos; vel = 0; targetPos = null; }
          } else {
            pos += vel;
            vel *= damp;
            if (pos < 0) { pos += (0 - pos) * 0.25; vel *= 0.6; }
            else if (pos > maxIdx) { pos += (maxIdx - pos) * 0.25; vel *= 0.6; }
            else if (Math.abs(vel) < 0.045) {
              const snap = Math.round(pos);
              pos += (snap - pos) * 0.22;
              if (Math.abs(snap - pos) < 0.004 && Math.abs(vel) < 0.006) { pos = snap; vel = 0; }
            }
          }
        }
        renderFrame();
        if (needsAnimation()) scheduleTick();
      });
    };

    const ensureTick = () => {
      if (!destroyed && !raf && needsAnimation()) scheduleTick();
    };

    const requestFrameRender = () => {
      if (destroyed || renderRaf) return;
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) { renderFrame(); return; }
      renderRaf = rafFn(() => { renderRaf = 0; if (!destroyed) renderFrame(); });
    };

    const confirmIndex = (idx) => {
      if (destroyed || !items.length) return;
      const safeIdx = clamp(Number(idx) || 0, 0, items.length - 1);
      const item = items[safeIdx];
      if (!item) return;
      pos = safeIdx;
      targetPos = null;
      vel = 0;
      lastIdx = safeIdx;
      updatePill(item);
      renderFrame();
      opts.onSelect?.(item.code, item);
    };

    const handleItemClick = (idx) => {
      if (!items.length) return;
      const safeIdx = clamp(Number(idx) || 0, 0, items.length - 1);
      confirmIndex(safeIdx);
    };

    const stepBy = (delta) => {
      if (!items.length) return;
      const base = targetPos !== null ? targetPos : Math.round(pos);
      const next = clamp(base + delta, 0, items.length - 1);
      targetPos = next;
      pos = next;
      vel = 0;
      lastIdx = next;
      updatePill(items[next]);
      renderFrame();
    };

    const moveDot = (cx, cy, show) => {
      if (!dotEl || !vpEl) return;
      let r = vpRect;
      if (!r && vpEl.getBoundingClientRect) { r = vpEl.getBoundingClientRect(); vpRect = r; }
      if (!r) return;
      const dx = Math.round(cx - r.left);
      const dy = Math.round(cy - r.top);
      dotEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) translate(-50%, -50%) scale(${show ? 1 : 0.6})`;
      dotEl.classList.toggle('is-visible', Boolean(show));
    };

    const detachWinListeners = () => {
      const targetWin = win || doc;
      if (targetWin && typeof targetWin.removeEventListener === 'function') {
        if (winMoveHandler) { try { targetWin.removeEventListener('pointermove', winMoveHandler); } catch { } }
        if (winUpHandler) { try { targetWin.removeEventListener('pointerup', winUpHandler); } catch { } }
        if (winCancelHandler) { try { targetWin.removeEventListener('pointercancel', winCancelHandler); } catch { } }
        if (winBlurHandler) { try { targetWin.removeEventListener('blur', winBlurHandler); } catch { } }
      }
      winMoveHandler = null;
      winUpHandler = null;
      winCancelHandler = null;
      winBlurHandler = null;
    };

    const handlePointerMove = (e) => {
      if (!dragging || !e || lastHandledMoveEv === e) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      if (typeof e.buttons === 'number' && e.buttons === 0) {
        handlePointerEnd(e, true);
        return;
      }
      lastHandledMoveEv = e;
      const cy = Number(e.clientY) || 0;
      const cx = Number(e.clientX) || 0;
      const dy = cy - lastY;
      if (Math.abs(cy - startY) > 4 && !dragMoved) {
        dragMoved = true;
        if (!hasPointerCapture && activePointerId !== null && vpEl?.setPointerCapture) {
          try { vpEl.setPointerCapture(activePointerId); hasPointerCapture = true; } catch { }
        }
      }
      lastY = cy;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const dt = Math.max(4, now - (lastMoveTime || now));
      lastMoveTime = now;
      const maxIdx = Math.max(0, items.length - 1);
      const rawStep = -dy / Math.max(24, rowH);
      const overEdge = (pos < 0 && rawStep < 0) || (pos > maxIdx && rawStep > 0);
      const step = overEdge ? rawStep * 0.35 : rawStep;
      pos += step;
      const frameVel = clamp((step / dt) * 16.67, -2.4, 2.4);
      vel = frameVel * 0.85;
      velSamples.push({ v: frameVel, t: now });
      if (velSamples.length > 5) velSamples.shift();
      moveDot(cx, cy, true);
      requestFrameRender();
    };

    const handlePointerEnd = (e, abortDrag = false) => {
      if (!dragging) return;
      if (e && lastHandledEndEv === e) return;
      if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      lastHandledEndEv = e || null;
      const isAborted = Boolean(
        abortDrag
        || e?.type === 'pointercancel'
        || e?.type === 'lostpointercapture'
        || e?.type === 'blur'
      );
      const pid = activePointerId;
      const hadCap = hasPointerCapture;
      const hitIdx = downItemIdx;
      const wasDragMoved = dragMoved;
      dragging = false;
      dragMoved = false;
      activePointerId = null;
      hasPointerCapture = false;
      downItemIdx = null;
      vpRect = null;
      detachWinListeners();
      if (hadCap && pid !== null && vpEl?.releasePointerCapture) {
        try { vpEl.releasePointerCapture(pid); } catch { }
      }
      vpEl?.classList?.remove?.('is-dragging');
      dotEl?.classList?.remove?.('is-visible');
      opts.onPointerActivity?.('end');
      if (isAborted || wasDragMoved) {
        suppressItemClickUntil = Date.now() + 260;
      } else if (hitIdx !== null && hitIdx >= 0 && hitIdx < items.length) {
        suppressItemClickUntil = Date.now() + 260;
        handleItemClick(hitIdx);
        return;
      }
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const recent = velSamples.filter((s) => (now - s.t) <= 95);
      velSamples = [];
      const maxIdx = Math.max(0, items.length - 1);
      if (recent.length > 0) {
        let weighted = 0;
        let wSum = 0;
        for (let i = 0; i < recent.length; i++) { weighted += recent[i].v * (i + 1); wSum += (i + 1); }
        const relVel = clamp((weighted / Math.max(1, wSum)) * 0.92, -2.2, 2.2);
        if (Math.abs(relVel) >= 0.055 && pos >= 0 && pos <= maxIdx) {
          vel = relVel;
          targetPos = null;
        } else {
          vel = 0;
          targetPos = clamp(Math.round(pos), 0, maxIdx);
        }
      } else {
        vel = 0;
        targetPos = clamp(Math.round(pos), 0, maxIdx);
      }
      renderFrame();
      ensureTick();
    };

    const filterItems = () => {
      const q = String(query || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
      if (!q) return allItems.slice();
      return allItems.filter((item) => item.searchIndex.includes(q));
    };

    const refreshList = (keepCode) => {
      items = filterItems();
      if (countEl) countEl.textContent = String(items.length);
      if (!layerEl) return;
      layerEl.innerHTML = '';
      nodes = [];
      nodeStates = [];
      if (!items.length) {
        if (emptyEl) emptyEl.hidden = false;
        if (pillEl) pillEl.hidden = true;
        vpEl?.removeAttribute?.('aria-activedescendant');
        return;
      }
      if (emptyEl) emptyEl.hidden = true;
      if (pillEl) pillEl.hidden = false;

      items.forEach((item, idx) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'sa-lw-item';
        const safeCodeId = String(item.code || idx).replace(/[^a-zA-Z0-9_-]/g, '_');
        btn.id = `ag-sa-lw-opt-${idx}-${safeCodeId}`;
        btn.tabIndex = -1;
        btn.setAttribute('tabindex', '-1');
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-lang-code', item.code);
        btn.setAttribute('data-flag-code', item.flagCode);
        btn.setAttribute('data-wheel-index', String(idx));
        btn.setAttribute('aria-pressed', String(item.code === current));
        const activeMark = item.code === current ? '<span class="sa-lw-active-dot" aria-hidden="true"></span>' : '';
        btn.innerHTML = `${renderSaLanguageFlagSvg(item.code, 24)}<span class="sa-lw-item-text"><span class="sa-lw-native" lang="${saEscapeHtml(item.code)}">${saEscapeHtml(item.nativeLabel)}</span><small class="sa-lw-sub" lang="en">${saEscapeHtml(item.enLabel)}</small></span>${activeMark}`;
        btn.addEventListener('click', (e) => {
          if (dragMoved || Date.now() < suppressItemClickUntil) {
            e?.stopPropagation?.();
            return;
          }
          e?.stopPropagation?.();
          handleItemClick(idx);
        });
        layerEl.appendChild(btn);
        nodes.push(btn);
        nodeStates.push({ visible: null, selected: null, transform: '', opacity: '', filter: '' });
      });

      let initIdx = 0;
      if (keepCode) {
        const found = items.findIndex((x) => x.code === keepCode);
        if (found >= 0) initIdx = found;
      }
      pos = initIdx;
      targetPos = null;
      vel = 0;
      lastIdx = -1;
      updatePill(items[initIdx]);
      renderFrame();
    };

    let isSearchComposing = false;
    const isImeComposingEvent = (e) => Boolean(
      isSearchComposing || e?.isComposing || e?.keyCode === 229 || e?.which === 229
    );

    const handleKeydown = (e) => {
      if (!e || isImeComposingEvent(e)) return;
      if (e.key === 'ArrowDown') { e.preventDefault?.(); e.stopPropagation?.(); stepBy(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault?.(); e.stopPropagation?.(); stepBy(-1); }
      else if (e.key === 'Home') { e.preventDefault?.(); e.stopPropagation?.(); if (items.length) stepBy(-items.length); }
      else if (e.key === 'End') { e.preventDefault?.(); e.stopPropagation?.(); if (items.length) stepBy(items.length); }
      else if (e.key === 'Enter') { e.preventDefault?.(); e.stopPropagation?.(); const ci = getCenterIndex(); if (ci >= 0) confirmIndex(ci); }
      else if (e.key === 'Escape') { e.preventDefault?.(); e.stopPropagation?.(); opts.onClose?.(); }
    };

    backBtn?.addEventListener('click', (e) => { e?.stopPropagation?.(); opts.onBack?.(); });
    closeBtn?.addEventListener('click', (e) => { e?.stopPropagation?.(); opts.onBack?.(); });
    pillEl?.addEventListener('pointerdown', (e) => e?.stopPropagation?.());
    pillEl?.addEventListener('click', (e) => { e?.stopPropagation?.(); const ci = getCenterIndex(); if (ci >= 0) confirmIndex(ci); });

    searchEl?.addEventListener('click', (e) => e?.stopPropagation?.());
    searchEl?.addEventListener('compositionstart', () => { isSearchComposing = true; });
    searchEl?.addEventListener('compositionend', () => { isSearchComposing = false; });
    searchEl?.addEventListener('blur', () => { isSearchComposing = false; });
    searchEl?.addEventListener('input', (e) => {
      query = e.target?.value || '';
      refreshList();
    });
    searchEl?.addEventListener('keydown', (e) => {
      if (!e || isImeComposingEvent(e)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape') {
        handleKeydown(e);
      }
    });

    const wheelWinRef = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const onWheelVisibilityChange = () => {
      if (destroyed) return;
      if (isWheelDocHidden()) {
        snapAndStopForHidden();
      }
    };
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onWheelVisibilityChange);
    }
    if (wheelWinRef && typeof wheelWinRef.addEventListener === 'function') {
      wheelWinRef.addEventListener('blur', onWheelVisibilityChange);
      wheelWinRef.addEventListener('resize', onWheelVisibilityChange);
    }

    vpEl?.addEventListener('wheel', (e) => {
      e.preventDefault?.();
      e.stopPropagation?.();
      let deltaPx = Number(e?.deltaY) || 0;
      if (e?.deltaMode === 1) {
        deltaPx *= rowH;
      } else if (e?.deltaMode === 2) {
        const vpHeight = Math.max(rowH * 3, Number(vpEl?.clientHeight) || Number(vpRect?.height) || 220);
        deltaPx *= vpHeight;
      }
      if (deltaPx === 0) return;
      targetPos = null;
      vel = clamp(vel + (deltaPx / Math.max(24, rowH)) * 0.24, -2.6, 2.6);
      if (isWheelDocHidden()) {
        snapAndStopForHidden();
        return;
      }
      ensureTick();
    }, { passive: false });

    vpEl?.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault?.();
      opts.onPointerActivity?.('start');
      dragging = true;
      dragMoved = false;
      hasPointerCapture = false;
      if (vpEl.getBoundingClientRect) vpRect = vpEl.getBoundingClientRect();
      const hitItem = e.target?.closest?.('.sa-lw-item');
      const rawIdx = hitItem?.getAttribute?.('data-wheel-index');
      downItemIdx = (rawIdx !== null && rawIdx !== undefined && rawIdx !== '') ? Number(rawIdx) : null;
      activePointerId = e.pointerId !== undefined ? e.pointerId : null;
      if (activePointerId !== null && typeof vpEl.setPointerCapture === 'function') {
        try {
          vpEl.setPointerCapture(activePointerId);
          hasPointerCapture = true;
        } catch { }
      }
      targetPos = null;
      vel = 0;
      velSamples = [];
      startY = Number(e.clientY) || 0;
      lastY = Number(e.clientY) || 0;
      lastMoveTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      vpEl.classList.add('is-dragging');
      detachWinListeners();
      const targetWin = win || doc;
      if (targetWin && typeof targetWin.addEventListener === 'function') {
        winMoveHandler = (ev) => handlePointerMove(ev);
        winUpHandler = (ev) => handlePointerEnd(ev, false);
        winCancelHandler = (ev) => handlePointerEnd(ev, true);
        winBlurHandler = (ev) => {
          if (dragging) handlePointerEnd(ev, true);
        };
        targetWin.addEventListener('pointermove', winMoveHandler);
        targetWin.addEventListener('pointerup', winUpHandler);
        targetWin.addEventListener('pointercancel', winCancelHandler);
        targetWin.addEventListener('blur', winBlurHandler);
      }
      moveDot(Number(e.clientX) || 0, Number(e.clientY) || 0, true);
    });
    vpEl?.addEventListener('pointermove', handlePointerMove);
    vpEl?.addEventListener('pointerup', (e) => handlePointerEnd(e, false));
    vpEl?.addEventListener('pointercancel', (e) => handlePointerEnd(e, true));
    vpEl?.addEventListener('lostpointercapture', (e) => {
      if (dragging) handlePointerEnd(e, true);
    });
    vpEl?.addEventListener('keydown', handleKeydown);

    refreshList(current);
    try { searchEl?.focus?.({ preventScroll: true }); } catch { try { searchEl?.focus?.(); } catch { } }

    return {
      isDragging: () => dragging,
      getFocusedCode: () => getCurrentItem()?.code || null,
      syncLiteMode: () => {
        if (!destroyed) renderFrame();
      },
      destroy: () => {
        destroyed = true;
        dragging = false;
        vpRect = null;
        detachWinListeners();
        if (doc && typeof doc.removeEventListener === 'function') {
          try { doc.removeEventListener('visibilitychange', onWheelVisibilityChange); } catch { }
        }
        if (wheelWinRef && typeof wheelWinRef.removeEventListener === 'function') {
          try { wheelWinRef.removeEventListener('blur', onWheelVisibilityChange); } catch { }
          try { wheelWinRef.removeEventListener('resize', onWheelVisibilityChange); } catch { }
        }
        cancelWheelFrames();
      }
    };
  }

  function openLanguagePicker(ev) {
    ev?.stopPropagation?.();
    if (typeof onSelectLanguage !== 'function') return;
    const popEl = getPopEl('ag-sa-popover');
    const accView = getPopEl('ag-sa-accounts-view');
    const langView = getPopEl('ag-sa-language-view');
    const actLang = getPopEl('ag-sa-act-language');
    if (!popEl || !langView) return;

    syncTheme();
    if (languageCloseTimer) {
      clearTimeout(languageCloseTimer);
      languageCloseTimer = null;
    }
    if (languageWheelCtrl) {
      try { languageWheelCtrl.destroy(); } catch { }
      languageWheelCtrl = null;
    }
    languageViewOpen = true;
    if (accView) {
      accView.hidden = false;
      accView.setAttribute('aria-hidden', 'true');
      accView.inert = true;
    }
    langView.classList.remove('is-leaving', 'is-visible');
    langView.hidden = false;
    popEl.classList.add('is-language-mode');
    if (actLang) actLang.setAttribute('aria-expanded', 'true');

    const current = getState().lang || lastLang || 'zh-CN';
    languageWheelCtrl = createEmbeddedLanguageWheelController(langView, {
      currentLang: current,
      onPointerActivity: (phase) => {
        if (phase === 'start') {
          pointerDownInsidePopover = true;
        } else if (phase === 'end') {
          pointerDownInsidePopover = false;
          suppressOutsideClickUntil = Date.now() + 260;
        }
      },
      onBack: () => {
        closeLanguageWheelView({ restoreFocus: false });
      },
      onClose: () => {
        closeLanguageWheelView({ restoreFocus: true });
      },
      onSelect: (code) => {
        closeLanguageWheelView({ restoreFocus: false, immediate: false });
        onSelectLanguage(code);
      }
    });
    if (shouldSkipMotion()) {
      langView.classList.add('is-visible');
    } else {
      void langView.offsetWidth;
      langView.classList.add('is-visible');
    }
  }

  function bindShadowEvents() {
    if (!shadowRoot || shadowRoot.__agSaBound) return;
    shadowRoot.__agSaBound = true;

    const isQuotaRingTarget = (ev) => {
      const ringEl = shadowRoot?.getElementById?.('ag-sa-quota-ring');
      if (!ringEl) return false;
      const tNode = ev?.target;
      if (!tNode) return false;
      if (tNode === ringEl || ringEl.contains?.(tNode) || tNode.closest?.('#ag-sa-quota-ring')) return true;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      return path.includes(ringEl);
    };

    hostEl?.addEventListener?.('click', (ev) => {
      if (quotaCardOpen && !isQuotaRingTarget(ev)) {
        closeQuotaCard(false);
      }
    });

    const anchorEl = shadowRoot.getElementById('ag-sa-anchor');
    anchorEl?.addEventListener('click', (ev) => {
      if (isQuotaRingTarget(ev)) return;
      if (quotaCardOpen) closeQuotaCard(false);
    });

    const avatarBtn = shadowRoot.getElementById('ag-sa-avatar-btn');
    avatarBtn?.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      if (quotaCardOpen) closeQuotaCard(false, true);
      updateCompactAttr();
      if (shouldAvatarOpenMenu()) {
        if (menuOpen) closeMenu(false);
        else openMenu(null, avatarBtn);
        return;
      }
      triggerProfileHomeOpen('sidebar-avatar');
    });

    const trig = shadowRoot.getElementById('ag-sa-trigger');
    trig?.addEventListener('click', (ev) => {
      if (isQuotaRingTarget(ev)) return;
      ev?.stopPropagation?.();
      if (quotaCardOpen) closeQuotaCard(false, true);
      if (menuOpen) closeMenu(false);
      else openMenu(null, trig);
    });
    trig?.addEventListener('keydown', (ev) => {
      if (isQuotaRingTarget(ev)) return;
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowUp') {
        ev.preventDefault?.();
        if (quotaCardOpen) closeQuotaCard(false, true);
        if (menuOpen && ev.key === ' ') closeMenu(false);
        else {
          openMenu();
          const firstItem = popQuery('#ag-sa-list .sa-opt, #ag-sa-footer .sa-action');
          firstItem?.focus?.();
          if (firstItem && firstItem.classList?.contains?.('sa-opt')) updateMagneticPill(firstItem, false);
        }
      } else if (ev.key === 'Escape' && menuOpen) {
        ev.preventDefault?.();
        closeMenu(true);
      }
    });

    const quotaRingBtn = shadowRoot.getElementById('ag-sa-quota-ring');
    if (quotaRingBtn) {
      const onRingPointerMove = (ev) => {
        if (quotaCardOpen || menuOpen) return;
        const arc = detectQuotaArcFromEvent(ev, quotaRingBtn);
        if (arc !== hoveredQuotaArc) {
          showQuotaTooltip(arc);
        } else {
          positionQuotaTooltip();
        }
      };
      const hasPointerEvent = (typeof window !== 'undefined' && typeof window.PointerEvent === 'function')
        || typeof PointerEvent === 'function';
      if (hasPointerEvent) {
        quotaRingBtn.addEventListener('pointerenter', onRingPointerMove);
        quotaRingBtn.addEventListener('pointermove', onRingPointerMove);
        quotaRingBtn.addEventListener('pointerleave', () => { hideQuotaTooltip(); });
      } else {
        quotaRingBtn.addEventListener('mouseenter', onRingPointerMove);
        quotaRingBtn.addEventListener('mousemove', onRingPointerMove);
        quotaRingBtn.addEventListener('mouseleave', () => { hideQuotaTooltip(); });
      }
      quotaRingBtn.addEventListener('focus', () => {
        if (!quotaCardOpen && !menuOpen) showQuotaTooltip('5h');
      });
      quotaRingBtn.addEventListener('blur', () => { hideQuotaTooltip(); });
      quotaRingBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
      quotaRingBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
      quotaRingBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        if (quotaCardOpen) closeQuotaCard(false);
        else openQuotaCard();
      });
      quotaRingBtn.addEventListener('keydown', (ev) => {
        ev?.stopPropagation?.();
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault?.();
          if (quotaCardOpen) closeQuotaCard(true);
          else openQuotaCard({ focusCard: true, opener: quotaRingBtn });
        } else if (ev.key === 'Escape' && quotaCardOpen) {
          ev.preventDefault?.();
          closeQuotaCard(true);
        }
      });
    }

    const quotaCardEl = getQuotaEl('ag-sa-quota-card');
    quotaCardEl?.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
    quotaCardEl?.addEventListener('click', (ev) => { ev?.stopPropagation?.(); });
    quotaCardEl?.addEventListener('keydown', (ev) => {
      if (!quotaCardOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeQuotaCard(true);
        return;
      }
      if (ev.key === 'Tab') {
        handleQuotaCardTabKey(ev);
      }
    });

    const manageBtn = getQuotaEl('ag-sa-quota-manage-btn');
    manageBtn?.addEventListener('click', (ev) => {
      ev?.preventDefault?.();
      ev?.stopPropagation?.();
      closeQuotaCard(false, true);
      if (typeof onOpenQuotaBoard === 'function') {
        try { onOpenQuotaBoard(); } catch { }
      } else if (typeof onOpenAccountsPage === 'function') {
        try { onOpenAccountsPage(); } catch { }
      }
    });

    const listEl = getPopEl('ag-sa-list');
    const handleMagneticHit = (ev) => {
      if (!menuOpen) return;
      const hit = ev.target && ev.target.closest
        ? ev.target.closest('.sa-opt-row[data-sa-magnetic="true"], .sa-opt[data-sa-magnetic="true"]')
        : null;
      const targetRow = hit?.closest?.('.sa-opt-row') || hit;
      if (targetRow && listEl?.contains(targetRow) && targetRow !== activeHoverEl && !hit?.disabled) {
        updateMagneticPill(targetRow, true);
      }
    };
    listEl?.addEventListener('mousemove', handleMagneticHit);
    listEl?.addEventListener('mouseover', handleMagneticHit);
    listEl?.addEventListener('focusin', handleMagneticHit);
    listEl?.addEventListener('mouseleave', () => {
      if (!menuOpen) return;
      updateMagneticPill(null, false);
    });
    listEl?.addEventListener('scroll', () => {
      if (!menuOpen) return;
      if (activeHoverEl && listEl.contains(activeHoverEl)) {
        const top = Number(activeHoverEl.offsetTop || 0);
        const h = Number(activeHoverEl.offsetHeight || 0);
        const st = Number(listEl.scrollTop || 0);
        const ch = Number(listEl.clientHeight || 0);
        if (ch > 0 && (top + h < st || top > st + ch)) {
          updateMagneticPill(null, false);
        } else {
          updateMagneticPill(activeHoverEl, false);
        }
      }
    }, { passive: true });

    const pop = getPopEl('ag-sa-popover');
    pop?.addEventListener('keydown', (ev) => {
      if (!menuOpen || languageViewOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault?.();
        closeMenu(true);
        return;
      }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Home' || ev.key === 'End') {
        ev.preventDefault?.();
        const items = Array.from(pop.querySelectorAll('button:not([disabled]):not([hidden])') || []).filter((b) => !b.closest('[hidden]'));
        if (!items.length) return;
        const activeRoot = popoverShadowRoot || shadowRoot;
        const curIdx = items.indexOf(activeRoot?.activeElement);
        let nextIdx;
        if (ev.key === 'Home') nextIdx = 0;
        else if (ev.key === 'End') nextIdx = items.length - 1;
        else if (ev.key === 'ArrowDown') nextIdx = curIdx < 0 ? 0 : (curIdx + 1) % items.length;
        else nextIdx = curIdx <= 0 ? items.length - 1 : curIdx - 1;
        const nextBtn = items[nextIdx];
        nextBtn?.focus?.();
        const nextRow = nextBtn?.closest?.('.sa-opt-row');
        if (nextRow) {
          updateMagneticPill(nextRow, true);
        } else if (nextBtn && nextBtn.classList?.contains?.('sa-opt')) {
          updateMagneticPill(nextBtn, true);
        } else {
          updateMagneticPill(null, false);
        }
      }
    });

    getPopEl('ag-sa-act-profile')?.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      triggerProfileHomeOpen('sidebar-menu');
    });

    getPopEl('ag-sa-act-refresh')?.addEventListener('click', async (ev) => {
      ev?.stopPropagation?.();
      if (refreshingActive || typeof onRefreshActive !== 'function') return;
      refreshingActive = true;
      beginRefreshVisualCycle();
      setFeedback(t('sidebarAccount.refreshing'), 'idle');
      try {
        const res = await onRefreshActive();
        if (res && res.ok === false) {
          refreshLastSucceeded = false;
          setFeedback(res.error || res.message || t('accounts.actionFail'), 'error');
        } else {
          refreshLastSucceeded = true;
          setFeedback(res?.message || t('sidebarAccount.refreshDone'), 'ok');
        }
      } catch (err) {
        refreshLastSucceeded = false;
        setFeedback(err?.message || t('accounts.actionFail'), 'error');
      } finally {
        refreshingActive = false;
        if (refreshVisualPhase === 'spinning' && shouldSkipMotion()) {
          settleRefreshVisualToDoneOrIdle();
        }
        render(true);
      }
    });

    getPopEl('ag-sa-act-add')?.addEventListener('click', async (ev) => {
      ev?.stopPropagation?.();
      await runAddOrReauthAction();
    });

    getPopEl('ag-sa-act-accounts')?.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      closeMenu(false, true);
      if (typeof onOpenAccountsPage === 'function') onOpenAccountsPage();
    });

    getPopEl('ag-sa-act-language')?.addEventListener('click', openLanguagePicker);
    getPopEl('ag-sa-act-settings')?.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      triggerNativeSettingsOpen();
    });
  }

  function installPortalQueryDelegation(baseSr, extraRoots) {
    const roots = (Array.isArray(extraRoots) ? extraRoots : [extraRoots]).filter(Boolean);
    if (!baseSr || !roots.length || baseSr.__agSaPortalDelegated) return;
    baseSr.__agSaPortalDelegated = true;
    try {
      const origGetById = typeof baseSr.getElementById === 'function' ? baseSr.getElementById.bind(baseSr) : null;
      const origQs = typeof baseSr.querySelector === 'function' ? baseSr.querySelector.bind(baseSr) : null;
      const origQsa = typeof baseSr.querySelectorAll === 'function' ? baseSr.querySelectorAll.bind(baseSr) : null;
      if (origGetById) {
        Object.defineProperty(baseSr, 'getElementById', {
          configurable: true,
          value: (id) => {
            const local = origGetById(id);
            if (local) return local;
            for (const pr of roots) {
              const found = pr.getElementById?.(id);
              if (found) return found;
            }
            return null;
          }
        });
      }
      if (origQs) {
        Object.defineProperty(baseSr, 'querySelector', {
          configurable: true,
          value: (sel) => {
            const local = origQs(sel);
            if (local) return local;
            for (const pr of roots) {
              const found = pr.querySelector?.(sel);
              if (found) return found;
            }
            return null;
          }
        });
      }
      if (origQsa) {
        Object.defineProperty(baseSr, 'querySelectorAll', {
          configurable: true,
          value: (sel) => {
            let out = Array.from(origQsa(sel) || []);
            for (const pr of roots) {
              const extra = Array.from(pr.querySelectorAll?.(sel) || []);
              if (extra.length) out = out.concat(extra);
            }
            return out;
          }
        });
      }
    } catch { }
  }

  function ensureHostCreated() {
    if (hostEl && shadowRoot) {
      if (popoverHostEl && document.body && popoverHostEl.parentElement !== document.body) {
        try { document.body.appendChild(popoverHostEl); } catch { }
      }
      if (quotaPortalHostEl && document.body && quotaPortalHostEl.parentElement !== document.body) {
        try { document.body.appendChild(quotaPortalHostEl); } catch { }
      }
      return true;
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
    const node = document.createElement('div');
    node.id = HOST_ID;
    node.setAttribute('data-ag-sidebar-account', 'true');
    if (typeof node.attachShadow !== 'function') return false;
    const sr = node.attachShadow({ mode: 'open' });
    if (!sr) return false;
    const sharedCss = buildStyles();
    const stEl = document.createElement('style');
    stEl.textContent = sharedCss;
    const wrap = document.createElement('div');
    wrap.innerHTML = buildTriggerMarkup();
    sr.appendChild(stEl);
    while (wrap.firstChild) sr.appendChild(wrap.firstChild);

    const existingPortal = document.getElementById?.(POPOVER_HOST_ID);
    if (existingPortal) {
      try { existingPortal.remove(); } catch { }
    }
    const existingQuotaPortal = document.getElementById?.(QUOTA_PORTAL_HOST_ID);
    if (existingQuotaPortal) {
      try { existingQuotaPortal.remove(); } catch { }
    }
    const popHost = document.createElement('div');
    popHost.id = POPOVER_HOST_ID;
    popHost.setAttribute('data-ag-sidebar-account-popover', 'true');
    if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(popHost);
    popHost.setAttribute('data-om-account-popover', 'true');
    popHost.hidden = true;
    popHost.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;background:transparent;box-shadow:none;overflow:visible;pointer-events:none;z-index:${POPOVER_Z_INDEX};`;
    const popSr = typeof popHost.attachShadow === 'function' ? popHost.attachShadow({ mode: 'open' }) : null;
    const delegatedRoots = [];
    if (popSr) {
      const popSt = document.createElement('style');
      popSt.textContent = sharedCss;
      const popWrap = document.createElement('div');
      popWrap.innerHTML = buildPopoverMarkup();
      popSr.appendChild(popSt);
      while (popWrap.firstChild) popSr.appendChild(popWrap.firstChild);
      if (document.body) {
        try { document.body.appendChild(popHost); } catch { }
      }
      popoverHostEl = popHost;
      popoverShadowRoot = popSr;
      delegatedRoots.push(popSr);
    } else {
      const fallbackWrap = document.createElement('div');
      fallbackWrap.innerHTML = buildPopoverMarkup();
      while (fallbackWrap.firstChild) sr.appendChild(fallbackWrap.firstChild);
      popoverHostEl = null;
      popoverShadowRoot = null;
    }

    const qPortalHost = document.createElement('div');
    qPortalHost.id = QUOTA_PORTAL_HOST_ID;
    qPortalHost.setAttribute('data-ag-sidebar-quota-portal', 'true');
    qPortalHost.hidden = true;
    qPortalHost.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;background:transparent;box-shadow:none;overflow:visible;pointer-events:none;z-index:${POPOVER_Z_INDEX};`;
    const qPortalSr = typeof qPortalHost.attachShadow === 'function' ? qPortalHost.attachShadow({ mode: 'open' }) : null;
    if (qPortalSr) {
      const qSt = document.createElement('style');
      qSt.textContent = sharedCss;
      const qWrap = document.createElement('div');
      qWrap.innerHTML = buildQuotaPortalMarkup();
      qPortalSr.appendChild(qSt);
      while (qWrap.firstChild) qPortalSr.appendChild(qWrap.firstChild);
      if (document.body) {
        try { document.body.appendChild(qPortalHost); } catch { }
      }
      quotaPortalHostEl = qPortalHost;
      quotaPortalShadowRoot = qPortalSr;
      delegatedRoots.push(qPortalSr);
    } else {
      const qFallbackWrap = document.createElement('div');
      qFallbackWrap.innerHTML = buildQuotaPortalMarkup();
      while (qFallbackWrap.firstChild) sr.appendChild(qFallbackWrap.firstChild);
      quotaPortalHostEl = null;
      quotaPortalShadowRoot = null;
    }
    if (delegatedRoots.length) {
      installPortalQueryDelegation(sr, delegatedRoots);
    }

    hostEl = node;
    shadowRoot = sr;
    syncThinkingActive();
    syncLiteModeActive();
    bindShadowEvents();
    return true;
  }

  function syncMount(syncOpts = {}) {
    if (disposed) return false;
    const wasHostConnected = Boolean(hostEl && hostEl.isConnected);
    const fastPathHealthy = !syncOpts.forceScan && isMountAnchorHealthy();
    const nativeBtn = fastPathHealthy ? origSettingsBtn : findNativeSettingsButton();
    if (!nativeBtn || !nativeBtn.parentElement) {
      if (origSettingsBtn && origSettingsBtn.isConnected === false) {
        origSettingsBtn = null;
        origHiddenByUs = false;
      }
      mountedOk = false;
      return false;
    }

    if (origSettingsBtn && origSettingsBtn !== nativeBtn) {
      restoreNativeSettingsButton(false);
    }
    origSettingsBtn = nativeBtn;

    if (!ensureHostCreated()) {
      restoreNativeSettingsButton(false);
      mountedOk = false;
      return false;
    }

    try {
      if (hostEl.parentElement !== nativeBtn.parentElement || hostEl.nextElementSibling !== nativeBtn) {
        nativeBtn.parentElement.insertBefore(hostEl, nativeBtn);
      }
    } catch {
      restoreNativeSettingsButton(false);
      mountedOk = false;
      return false;
    }

    syncTheme();
    updateCompactAttr();

    const forceRender = !mountedOk || !hostEl || !wasHostConnected;
    render(forceRender);

    const hiddenOk = hideNativeSettingsButtonSafely(nativeBtn);
    mountedOk = Boolean(hiddenOk && hostEl.isConnected);
    if (!mountedOk) {
      restoreNativeSettingsButton(false);
    }

    if (mountedOk && typeof ResizeObserver === 'function' && hostEl.parentElement) {
      if (!resizeObserver) {
        try {
          resizeObserver = new ResizeObserver(() => {
            if (disposed) return;
            if (isDocHidden()) {
              pendingCompactSync = true;
              return;
            }
            const flushResize = () => {
              resizeRaf = null;
              if (disposed || isDocHidden()) return;
              updateCompactAttr();
              if (menuOpen) positionPopover();
              if (quotaCardOpen) positionQuotaCard();
              if (hoveredQuotaArc) positionQuotaTooltip();
            };
            if (typeof requestAnimationFrame === 'function') {
              if (resizeRaf !== null) return;
              resizeRaf = requestAnimationFrame(flushResize);
            } else {
              flushResize();
            }
          });
        } catch { }
      }
      if (resizeObserver && observedParentEl !== hostEl.parentElement) {
        try {
          resizeObserver.disconnect();
          resizeObserver.observe(hostEl.parentElement);
          observedParentEl = hostEl.parentElement;
        } catch { }
      }
    }
    if (mountedOk && typeof MutationObserver === 'function' && typeof document !== 'undefined') {
      const existingTargetsConnected = Boolean(
        (!observedSidebarToggleEl || observedSidebarToggleEl.isConnected)
        && (!observedSidebarSheetEl || observedSidebarSheetEl.isConnected)
        && (!observedPeekSurfaceEl || observedPeekSurfaceEl.isConnected)
        && (observedSidebarToggleEl || observedSidebarSheetEl || observedPeekSurfaceEl)
      );
      if (!fastPathHealthy || !existingTargetsConnected) {
        const nextToggle = findPrimaryLeftSidebarToggle(document) || null;
        const nextSheet = hostEl.closest?.('.agy-sheet') || document.querySelector?.('.agy-sheet') || null;
        const nextPeek = hostEl.closest?.('[data-peek-surface]') || document.querySelector?.('[data-peek-surface]') || null;
        const targetsChanged = nextToggle !== observedSidebarToggleEl
          || nextSheet !== observedSidebarSheetEl
          || nextPeek !== observedPeekSurfaceEl;
        if (targetsChanged) {
          try { sidebarStateObserver?.disconnect?.(); } catch { }
          observedSidebarToggleEl = nextToggle;
          observedSidebarSheetEl = nextSheet;
          observedPeekSurfaceEl = nextPeek;
          if (nextToggle || nextSheet || nextPeek) {
            if (!sidebarStateObserver) {
              sidebarStateObserver = new MutationObserver(() => {
                if (disposed) return;
                if (isDocHidden()) {
                  pendingCompactSync = true;
                  return;
                }
                const flushSidebarState = () => {
                  sidebarStateRaf = null;
                  if (disposed || isDocHidden()) return;
                  updateCompactAttr();
                };
                if (typeof requestAnimationFrame === 'function') {
                  if (sidebarStateRaf !== null) return;
                  sidebarStateRaf = requestAnimationFrame(flushSidebarState);
                } else {
                  flushSidebarState();
                }
              });
            }
            try {
              if (nextToggle) sidebarStateObserver.observe(nextToggle, { attributes: true, attributeFilter: ['aria-expanded'] });
              if (nextSheet) sidebarStateObserver.observe(nextSheet, { attributes: true, attributeFilter: ['data-sidebar-closed'] });
              if (nextPeek) sidebarStateObserver.observe(nextPeek, { attributes: true, attributeFilter: ['data-peek-surface'] });
            } catch { }
          }
        }
      }
    }
    return mountedOk;
  }

  function scheduleSync(syncOpts = {}) {
    if (disposed || syncTimer) return;
    if (isDocHidden()) {
      pendingVisibilitySync = true;
      return;
    }
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (disposed) return;
      if (isDocHidden()) {
        pendingVisibilitySync = true;
        return;
      }
      syncMount(syncOpts);
    }, 80);
  }

  function onWindowResize() {
    if (isDocHidden()) {
      pendingCompactSync = true;
      return;
    }
    if ((pendingVisibilitySync || pendingCompactSync) && typeof visibilityChangeHandler === 'function') {
      visibilityChangeHandler();
    }
    if (menuOpen) positionPopover();
    if (quotaCardOpen) positionQuotaCard();
    if (hoveredQuotaArc) positionQuotaTooltip();
  }

  function start(opts = {}) {
    if (disposed) return false;
    const ok = syncMount({ forceScan: true });
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !outsideClickHandler) {
      const isPointOutsidePopover = (ev) => {
        const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
        if (hostEl && (path.includes(hostEl) || ev?.target === hostEl)) return false;
        if (popoverHostEl && (path.includes(popoverHostEl) || ev?.target === popoverHostEl)) return false;
        const popEl = getPopEl('ag-sa-popover');
        if (popEl && !popEl.hidden && Number.isFinite(Number(ev?.clientX)) && Number.isFinite(Number(ev?.clientY))) {
          const r = popEl.getBoundingClientRect?.();
          if (r && r.width > 0 && r.height > 0) {
            if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
              return false;
            }
          }
        }
        return true;
      };
      outsidePointerDownHandler = (ev) => {
        if (disposed || !menuOpen) {
          pointerDownInsidePopover = false;
          return;
        }
        pointerDownInsidePopover = !isPointOutsidePopover(ev);
      };
      outsidePointerUpHandler = () => {
        if (pointerDownInsidePopover) {
          suppressOutsideClickUntil = Date.now() + 260;
        }
        pointerDownInsidePopover = false;
      };
      outsideClickHandler = (ev) => {
        if (disposed) return;
        const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
        if (quotaCardOpen) {
          const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
          const inRing = Boolean(ringBtn && (path.includes(ringBtn) || ev?.target === ringBtn || ringBtn.contains?.(ev?.target)));
          const inCard = Boolean(quotaPortalHostEl && (path.includes(quotaPortalHostEl) || ev?.target === quotaPortalHostEl || quotaPortalHostEl.contains?.(ev?.target)));
          if (!inRing && !inCard) closeQuotaCard(false);
        }
        const inOwnNodes = Boolean(
          (hostEl && (path.includes(hostEl) || ev?.target === hostEl || hostEl.contains?.(ev?.target)))
          || (popoverHostEl && (path.includes(popoverHostEl) || ev?.target === popoverHostEl || popoverHostEl.contains?.(ev?.target)))
          || (quotaPortalHostEl && (path.includes(quotaPortalHostEl) || ev?.target === quotaPortalHostEl || quotaPortalHostEl.contains?.(ev?.target)))
        );
        const hostAcctBtn = !inOwnNodes
          ? ev?.target?.closest?.('#host-account-pill, [data-testid="sidebar-account-button"]')
          : null;
        if (hostAcctBtn) {
          ev.stopPropagation?.();
          if (menuOpen) closeMenu(false);
          else openMenu(hostAcctBtn);
          return;
        }
        if (!menuOpen) return;
        if (pointerDownInsidePopover || Date.now() < suppressOutsideClickUntil || languageWheelCtrl?.isDragging?.()) return;
        if (!isPointOutsidePopover(ev)) return;
        closeMenu(false);
      };
      document.addEventListener('pointerdown', outsidePointerDownHandler, true);
      document.addEventListener('pointerup', outsidePointerUpHandler, true);
      document.addEventListener('pointercancel', outsidePointerUpHandler, true);
      document.addEventListener('click', outsideClickHandler, true);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !visibilityChangeHandler) {
      visibilityChangeHandler = () => {
        if (disposed) return;
        if (isDocHidden()) {
          if (isClosing) closeMenu(false, true);
          if (quotaCardCloseTimer) closeQuotaCard(false, true);
          syncThinkingObserverState();
          return;
        }
        syncThinkingActive();
        syncLiteModeActive();
        syncThinkingObserverState();
        const needSync = pendingVisibilitySync || !mountedOk || !isMountAnchorHealthy();
        const needCompact = pendingCompactSync;
        pendingVisibilitySync = false;
        pendingCompactSync = false;
        if (needSync) {
          syncMount({ forceScan: !isMountAnchorHealthy() });
        } else if (needCompact) {
          updateCompactAttr();
          if (menuOpen) positionPopover();
          if (quotaCardOpen) positionQuotaCard();
          if (hoveredQuotaArc) positionQuotaTooltip();
        }
      };
      document.addEventListener('visibilitychange', visibilityChangeHandler);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('focus', visibilityChangeHandler);
      }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !keydownHandler) {
      keydownHandler = (ev) => {
        if (ev?.isComposing || ev?.keyCode === 229 || ev?.which === 229) return;
        if (quotaCardOpen && ev.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeQuotaCard(true);
          return;
        }
        if (quotaCardOpen && ev.key === 'Tab') {
          handleQuotaCardTabKey(ev);
          return;
        }
        if (menuOpen && ev.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (languageViewOpen) {
            closeLanguageWheelView({ restoreFocus: true });
          } else {
            closeMenu(true);
          }
        }
      };
      window.addEventListener('keydown', keydownHandler, true);
      window.addEventListener('resize', onWindowResize);
      if (!planMaterialChangeHandler) {
        planMaterialChangeHandler = () => {
          if (!disposed) render(true);
        };
        window.addEventListener('ag-plan-material-change', planMaterialChangeHandler);
      }
    }
    if (!liteModeHandler) {
      liteModeHandler = (ev) => {
        syncLiteModeActive(ev);
      };
      for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener(LITE_MODE_EVENT_NAMES[i], liteModeHandler);
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener(LITE_MODE_EVENT_NAMES[i], liteModeHandler);
        }
      }
    }
    if (!liteModeAttrObserver && typeof document !== 'undefined') {
      const LiteMoCtor = document.defaultView?.MutationObserver
        || (typeof window !== 'undefined' ? window.MutationObserver : null)
        || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof LiteMoCtor === 'function' && (document.documentElement || document.body)) {
        try {
          liteModeAttrObserver = new LiteMoCtor(() => {
            if (!disposed) syncLiteModeActive();
          });
          if (document.documentElement) {
            liteModeAttrObserver.observe(document.documentElement, {
              attributes: true,
              attributeFilter: [LITE_MODE_ATTR]
            });
          }
          if (document.body && document.body !== document.documentElement) {
            liteModeAttrObserver.observe(document.body, {
              attributes: true,
              attributeFilter: [LITE_MODE_ATTR]
            });
          }
        } catch {
          liteModeAttrObserver = null;
        }
      }
    }
    syncLiteModeActive();
    if (opts.watchDom !== false && typeof MutationObserver === 'function' && typeof document !== 'undefined' && !observer) {
      const target = document.body || document.documentElement;
      if (target) {
        const CHAT_VIEW_TESTIDS = new Set([
          'conversation-view',
          'message-list',
          'agent-response',
          'user-message',
          'user-input-step',
          'cascade-message',
          'assistant-message',
          'autoscroll-viewport'
        ]);
        const pruneCachedConvViews = () => {
          for (const view of cachedConvViews) {
            if (!view || view.isConnected === false) cachedConvViews.delete(view);
          }
        };
        const refreshCachedConvViews = () => {
          pruneCachedConvViews();
          if (cachedConvViews.size > 0) return cachedConvViews;
          const allViews = document.querySelectorAll?.('[data-testid="conversation-view"]');
          if (allViews && allViews.length > 0) {
            for (let i = 0; i < allViews.length; i += 1) {
              const v = allViews[i];
              if (v && v.isConnected !== false) cachedConvViews.add(v);
            }
          }
          return cachedConvViews;
        };
        const isInConversationViewFast = (node) => {
          if (!node) return false;
          const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
          if (!el || el.nodeType !== 1) return false;
          for (const view of cachedConvViews) {
            if (!view || view.isConnected === false) {
              cachedConvViews.delete(view);
              continue;
            }
            if (el === view || view.contains?.(el)) return true;
          }
          if (typeof el.closest === 'function') {
            const matchedView = el.closest('[data-testid="conversation-view"]');
            if (matchedView) {
              if (matchedView.isConnected !== false) cachedConvViews.add(matchedView);
              return true;
            }
            return false;
          }
          let cur = el;
          while (cur && cur.nodeType === 1) {
            const tid = cur.getAttribute?.('data-testid');
            if (tid === 'conversation-view') {
              if (cur.isConnected !== false) cachedConvViews.add(cur);
              return true;
            }
            if (tid === 'left-sidebar' || tid === 'settings-button' || cur === document.body) return false;
            cur = cur.parentElement;
          }
          return false;
        };
        const isChatContainerNodeFast = (n) => {
          if (!n || n.nodeType !== 1) return false;
          const tid = n.getAttribute?.('data-testid');
          if (tid && CHAT_VIEW_TESTIDS.has(tid)) {
            if (tid === 'conversation-view' && n.isConnected !== false) cachedConvViews.add(n);
            return true;
          }
          return false;
        };
        const isPluginOwnedFast = (node) => {
          if (!node) return false;
          if (node === hostEl || node === popoverHostEl || node === quotaPortalHostEl) return true;
          if (hostEl?.contains?.(node) || popoverHostEl?.contains?.(node) || quotaPortalHostEl?.contains?.(node)) return true;
          return isPluginOwned(node);
        };
        const nodeCouldContainSettingsBtn = (n) => {
          if (!n || n.nodeType !== 1 || isPluginOwnedFast(n)) return false;
          if (isChatContainerNodeFast(n) || isInConversationViewFast(n)) return false;
          if (n.getAttribute?.('data-testid') === 'settings-button') return true;
          if (!n.childElementCount) return false;
          if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) return false;
          return Boolean(typeof n.querySelector === 'function' && n.querySelector('[data-testid="settings-button"]'));
        };
        const queueObserverSync = (forceScan) => {
          const runCheck = () => {
            observerRaf = null;
            if (disposed) return;
            if (isDocHidden()) {
              pendingVisibilitySync = true;
              return;
            }
            if (!forceScan && isMountAnchorHealthy()) return;
            scheduleSync({ forceScan });
          };
          if (typeof requestAnimationFrame === 'function') {
            if (observerRaf !== null) return;
            observerRaf = requestAnimationFrame(runCheck);
          } else {
            runCheck();
          }
        };
        refreshCachedConvViews();
        observer = new MutationObserver((mutations) => {
          if (disposed) return;
          if (!mutations || mutations.length === 0) return;
          pruneCachedConvViews();
          if (isDocHidden()) {
            let hasNonChat = false;
            for (let i = 0; i < mutations.length; i += 1) {
              const tgt = mutations[i]?.target;
              if (tgt && !isInConversationViewFast(tgt)) {
                hasNonChat = true;
                break;
              }
            }
            if (hasNonChat) pendingVisibilitySync = true;
            return;
          }
          const healthyNow = isMountAnchorHealthy();
          const activeEl = document.activeElement;
          const activeEditable = activeEl && activeEl.nodeType === 1 && (activeEl.isContentEditable === true || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') ? activeEl : null;
          let shouldSchedule = false;
          let needForceScan = !healthyNow;
          for (let k = 0; k < mutations.length; k += 1) {
            const m = mutations[k];
            const tgt = m?.target;
            if (!tgt) continue;
            if (isInConversationViewFast(tgt)) continue;
            if (activeEditable && (tgt === activeEditable || activeEditable.contains?.(tgt))) continue;
            if (isPluginOwnedFast(tgt)) continue;
            const added = m?.addedNodes;
            const removed = m?.removedNodes;
            if (healthyNow) {
              if (added && added.length > 0) {
                for (let i = 0; i < added.length; i += 1) {
                  if (nodeCouldContainSettingsBtn(added[i])) {
                    shouldSchedule = true;
                    needForceScan = true;
                    break;
                  }
                }
              }
              if (shouldSchedule) break;
              continue;
            }
            let onlyChatContainers = false;
            const addedLen = added ? added.length : 0;
            const removedLen = removed ? removed.length : 0;
            if (addedLen > 0 || removedLen > 0) {
              onlyChatContainers = true;
              for (let i = 0; i < addedLen; i += 1) {
                if (!isChatContainerNodeFast(added[i])) { onlyChatContainers = false; break; }
              }
              if (onlyChatContainers) {
                for (let i = 0; i < removedLen; i += 1) {
                  if (!isChatContainerNodeFast(removed[i])) { onlyChatContainers = false; break; }
                }
              }
            }
            if (onlyChatContainers) continue;
            shouldSchedule = true;
            break;
          }
          if (shouldSchedule) {
            queueObserverSync(needForceScan);
          }
        });
        try { observer.observe(target, { childList: true, subtree: true }); } catch { }
      }
    }
    return ok;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      const ae = typeof document !== 'undefined' ? document.activeElement : null;
      lastFocusBeforeDispose = Boolean(hostEl && (ae === hostEl || hostEl.contains?.(ae)));
    } catch { lastFocusBeforeDispose = false; }
    closeMenu(false, true);
    closeQuotaCard(false, true);
    hideQuotaTooltip();
    clearCloseTransitionListener();
    clearQuotaCloseTransitionListener();
    try { thinkingAttrObserver?.disconnect?.(); } catch { }
    thinkingAttrObserver = null;
    thinkingObserverActive = false;
    thinkingActive = false;
    try { liteModeAttrObserver?.disconnect?.(); } catch { }
    liteModeAttrObserver = null;
    liteModeActive = false;
    liteModeEventState = null;
    try { hostEl?.removeAttribute?.(LITE_MODE_ATTR); } catch { }
    try { popoverHostEl?.removeAttribute?.(LITE_MODE_ATTR); } catch { }
    try { quotaPortalHostEl?.removeAttribute?.(LITE_MODE_ATTR); } catch { }
    clearRefreshVisualTimers();
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    if (closeAnimTimer) { clearTimeout(closeAnimTimer); closeAnimTimer = null; }
    if (languageCloseTimer) { clearTimeout(languageCloseTimer); languageCloseTimer = null; }
    if (quotaCardCloseTimer) { clearTimeout(quotaCardCloseTimer); quotaCardCloseTimer = null; }
    for (const tid of Array.from(switchAutoCloseTimers)) {
      try { clearTimeout(tid); } catch { }
    }
    switchAutoCloseTimers.clear();
    if (observerRaf !== null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(observerRaf); } catch { }
    }
    observerRaf = null;
    if (sidebarStateRaf !== null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(sidebarStateRaf); } catch { }
    }
    sidebarStateRaf = null;
    if (resizeRaf !== null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(resizeRaf); } catch { }
    }
    resizeRaf = null;
    pendingVisibilitySync = false;
    pendingCompactSync = false;
    try { observer?.disconnect?.(); } catch { }
    observer = null;
    cachedConvViews.clear();
    try { resizeObserver?.disconnect?.(); } catch { }
    resizeObserver = null;
    observedParentEl = null;
    try { sidebarStateObserver?.disconnect?.(); } catch { }
    sidebarStateObserver = null;
    observedSidebarToggleEl = null;
    observedSidebarSheetEl = null;
    observedPeekSurfaceEl = null;
    if (outsidePointerDownHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('pointerdown', outsidePointerDownHandler, true); } catch { }
      outsidePointerDownHandler = null;
    }
    if (outsidePointerUpHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('pointerup', outsidePointerUpHandler, true); } catch { }
      try { document.removeEventListener('pointercancel', outsidePointerUpHandler, true); } catch { }
      outsidePointerUpHandler = null;
    }
    pointerDownInsidePopover = false;
    suppressOutsideClickUntil = 0;
    if (outsideClickHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('click', outsideClickHandler, true); } catch { }
      outsideClickHandler = null;
    }
    if (visibilityChangeHandler) {
      if (typeof document !== 'undefined') {
        try { document.removeEventListener('visibilitychange', visibilityChangeHandler); } catch { }
      }
      if (typeof window !== 'undefined') {
        try { window.removeEventListener('focus', visibilityChangeHandler); } catch { }
      }
      visibilityChangeHandler = null;
    }
    if (keydownHandler && typeof window !== 'undefined') {
      try { window.removeEventListener('keydown', keydownHandler, true); } catch { }
      try { window.removeEventListener('resize', onWindowResize); } catch { }
      keydownHandler = null;
    }
    if (planMaterialChangeHandler && typeof window !== 'undefined') {
      try { window.removeEventListener('ag-plan-material-change', planMaterialChangeHandler); } catch { }
      planMaterialChangeHandler = null;
    }
    if (liteModeHandler) {
      for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          try { window.removeEventListener(LITE_MODE_EVENT_NAMES[i], liteModeHandler); } catch { }
        }
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          try { document.removeEventListener(LITE_MODE_EVENT_NAMES[i], liteModeHandler); } catch { }
        }
      }
      liteModeHandler = null;
    }
    restoreNativeSettingsButton(lastFocusBeforeDispose);
    try { hostEl?.remove?.(); } catch { }
    try { popoverHostEl?.remove?.(); } catch { }
    try { quotaPortalHostEl?.remove?.(); } catch { }
    hostEl = null;
    shadowRoot = null;
    popoverHostEl = null;
    popoverShadowRoot = null;
    quotaPortalHostEl = null;
    quotaPortalShadowRoot = null;
    origSettingsBtn = null;
    menuAnchorOverride = null;
    mountedOk = false;
    lastValidDualQuotaByAccount.clear();
    lastValidCompactHintByAccount.clear();
  }

  return {
    start,
    dispose,
    syncMount,
    scheduleSync,
    syncTheme,
    syncThinkingActive,
    syncLiteModeActive,
    render: (force = true) => render(force),
    openMenu,
    closeMenu,
    openQuotaCard,
    closeQuotaCard,
    showQuotaTooltip,
    hideQuotaTooltip,
    triggerNativeSettingsOpen,
    triggerProfileHomeOpen,
    resolveDualWindowQuota,
    resolveCompactQuotaHint,
    getHostElement: () => hostEl,
    getShadowRoot: () => shadowRoot,
    getPopoverHostElement: () => popoverHostEl,
    getPopoverShadowRoot: () => popoverShadowRoot,
    getQuotaPortalHostElement: () => quotaPortalHostEl,
    getQuotaPortalShadowRoot: () => quotaPortalShadowRoot,
    getStateForTest: () => ({
      disposed,
      mounted: mountedOk,
      menuOpen,
      languageViewOpen,
      isClosing,
      quotaCardOpen,
      hoveredQuotaArc,
      dualQuota: lastDualQuota,
      compactMode,
      sidebarCollapsed,
      avatarUsesMenu: shouldAvatarOpenMenu(),
      popoverInBodyPortal: Boolean(popoverHostEl && typeof document !== 'undefined' && popoverHostEl.parentElement === document.body),
      quotaPortalInBody: Boolean(quotaPortalHostEl && typeof document !== 'undefined' && quotaPortalHostEl.parentElement === document.body),
      popoverZIndex: POPOVER_Z_INDEX,
      origSettingsHidden: Boolean(origSettingsBtn && (origSettingsBtn.hidden || origSettingsBtn.getAttribute?.(ORIG_HIDDEN_ATTR) === 'true')),
      hasOrigSettingsBtn: Boolean(origSettingsBtn),
      switchingEmail,
      refreshingActive,
      feedback: lastActionFeedback,
      observerActive: Boolean(observer),
      sidebarStateObserverActive: Boolean(sidebarStateObserver),
      resizeObserverActive: Boolean(resizeObserver),
      thinkingActive,
      thinkingObserverActive,
      liteModeActive,
      hasLiteModeListener: Boolean(liteModeHandler),
      hasVisibilityListener: Boolean(visibilityChangeHandler),
      hasSyncTimer: Boolean(syncTimer),
      pendingTimerCount: (syncTimer ? 1 : 0)
        + (closeAnimTimer ? 1 : 0)
        + (languageCloseTimer ? 1 : 0)
        + (quotaCardCloseTimer ? 1 : 0)
        + switchAutoCloseTimers.size
        + (observerRaf !== null ? 1 : 0)
        + (sidebarStateRaf !== null ? 1 : 0)
        + (resizeRaf !== null ? 1 : 0)
    })
  };
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createSidebarAccountController, findPrimaryLeftSidebarToggle };
}
