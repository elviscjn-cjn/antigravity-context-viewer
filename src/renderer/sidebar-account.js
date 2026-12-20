/**
 * 左下角当前账号胶囊与原生 Settings 收敛模块 (sidebar-account.js)
 *
 * 设计基线：
 * - 严格保持原有左下角账号胶囊与上拉菜单的整体形状、宽度与信息排版不变，
 *   移植 select_ui 动效体系：按压缩放、双箭头展开张合、切号停靠显影与触发器微回弹、
 *   毛玻璃弹簧展开收起、列表项错峰显影、磁吸滑动高亮胶囊与当前账号勾号描边绘制。
 * - 承载高频真实操作：快捷切号与二次确认、当前账号快捷刷新、添加账号、直达账号与额度页、直达设置。
 * - 与账号与额度页严格共用同一份账号与配额数据源，遵循 prefers-reduced-motion: reduce。
 */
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

    // 优先匹配主外壳左上角浮动栏内的左侧主侧栏切换按钮
    const floatMatch = valid.find((btn) => Boolean(findLeftSidebarFloatHost(btn)));
    if (floatMatch) return floatMatch;

    // 次选位于左侧侧栏容器内部的切换按钮
    const containerMatch = valid.find((btn) => isToggleInLeftSidebarContainer(btn));
    if (containerMatch) return containerMatch;

    // 最后按几何区域筛选，排除位于右半区或窗口外的按钮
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
  let quotaCardCloseTimer = null;
  const switchAutoCloseTimers = new Set();
  let menuOpen = false;
  let menuOpener = null;
  let isClosing = false;
  let quotaCardOpen = false;
  let hoveredQuotaArc = null;
  let lastDualQuota = null;
  let lastPlanInfo = { text: '', fullText: '', isUltra: false, unknown: true };
  let lastLang = 'zh-CN';
  let switchingEmail = null;
  let refreshingActive = false;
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
  let keydownHandler = null;
  let planMaterialChangeHandler = null;
  let visibilityChangeHandler = null;
  let pendingVisibilitySync = false;
  let pendingCompactSync = false;
  let lastFocusBeforeDispose = false;
  let pillReady = false;
  let activeHoverEl = null;

  function isDocHidden() {
    if (typeof document === 'undefined') return false;
    return document.hidden === true || document.visibilityState === 'hidden';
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
    const mult = Number(acc?.multiplier ?? acc?.planMultiplier ?? planStatus?.multiplier);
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

  /**
   * 双窗口配额解析：
   * 1. 优先匹配当前聚焦会话模型所属额度池，若缺失再回退至主池并显式标注 isFallbackPool，不冒充当前模型余额；
   * 2. 单周期缺数据时独立保留另一周期有效值，缺失项以 null 表示「未知」；
   * 3. 仅当存在同义可靠实时 credits 来源（非估算）时输出 credits 字段，否则为 null 并在 UI 省略。
   */
  function resolveDualWindowQuota(acc, quotaView) {
    const empty = {
      hasAny: false,
      pct5h: null,
      pctWeekly: null,
      poolKey: '',
      poolTitle: '',
      currentModelLabel: String(quotaView?.currentModel?.productLabel || ''),
      currentModelPoolKey: String(quotaView?.currentModel?.poolKey || ''),
      isFallbackPool: false,
      reset5h: '',
      resetWeekly: '',
      reset5hTime: '',
      resetWeeklyTime: '',
      fetchedAtMs: Number(quotaView?.fetchedAtMs || acc?.lastQuotaUpdatedAtMs || 0) || null,
      credits: null
    };
    if (!acc) return empty;
    const livePools = Array.isArray(quotaView?.pools) ? quotaView.pools.filter(Boolean) : [];
    const accPools = Array.isArray(acc?.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    const pools = livePools.length > 0 ? livePools : accPools;
    if (pools.length === 0) return empty;

    const isPermittedPool = (p) => Boolean(p && !p.noPermission && p.status !== 'no_permission');
    const curPoolKey = quotaView?.currentModel?.poolKey || null;
    const matchedCurPool = curPoolKey ? (pools.find((p) => p?.poolKey === curPoolKey) || null) : null;
    const fallbackPool = pools.find((p) => p?.poolKey === 'shared_gemini_main' && isPermittedPool(p))
      || pools.find(isPermittedPool)
      || pools[0]
      || null;
    const pool = matchedCurPool || fallbackPool || null;
    const isFallbackPool = Boolean(!matchedCurPool && pool && (curPoolKey || !quotaView?.currentModel?.poolKey));
    if (!pool || !isPermittedPool(pool)) {
      return {
        ...empty,
        poolKey: String(pool?.poolKey || ''),
        poolTitle: String(pool?.title || pool?.poolName || ''),
        isFallbackPool
      };
    }

    const buckets = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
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
    const b5h = buckets.find(match5h) || null;
    const bWeekly = buckets.find(matchWeekly) || null;
    const parsePct = (bucket) => {
      const raw = bucket?.remainingFraction;
      if (raw === null || raw === undefined || typeof raw === 'boolean' || raw === '' || !Number.isFinite(Number(raw))) return null;
      return Math.max(0, Math.min(100, Math.round(Number(raw) * 1000) / 10));
    };
    const pct5h = parsePct(b5h);
    const pctWeekly = parsePct(bWeekly);

    // 仅在宿主提供真实非估算 Credits 余额时提取，否则保持 null 并在卡片中省略
    let credits = null;
    const rawCredits = quotaView?.credits || acc?.quotaSnapshot?.credits || null;
    if (rawCredits && typeof rawCredits === 'object' && rawCredits.isEstimate !== true) {
      const rawAvail = rawCredits.remaining ?? rawCredits.available;
      if (rawAvail !== null && rawAvail !== undefined && typeof rawAvail !== 'boolean' && rawAvail !== '') {
        const avail = Number(rawAvail);
        if (Number.isFinite(avail) && avail >= 0) {
          credits = {
            remaining: avail,
            unit: String(rawCredits.unit || 'credits')
          };
        }
      }
    }

    return {
      hasAny: pct5h !== null || pctWeekly !== null,
      pct5h,
      pctWeekly,
      poolKey: String(pool.poolKey || ''),
      poolTitle: String(pool.title || pool.poolName || ''),
      currentModelLabel: String(quotaView?.currentModel?.productLabel || ''),
      currentModelPoolKey: String(curPoolKey || ''),
      isFallbackPool,
      reset5h: String(b5h?.countdownText || b5h?.resetTimeText || ''),
      resetWeekly: String(bWeekly?.countdownText || bWeekly?.resetTimeText || ''),
      reset5hTime: String(b5h?.resetTimeText || ''),
      resetWeeklyTime: String(bWeekly?.resetTimeText || ''),
      fetchedAtMs: Number(quotaView?.fetchedAtMs || acc?.lastQuotaUpdatedAtMs || 0) || null,
      credits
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
      leftTpl: '剩余 {n}%'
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
      leftTpl: '剩餘 {n}%'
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
      leftTpl: '{n}% left'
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
      tipFmt: (label, pct) => pct === null ? `${label} · ${base.unknown}` : `${label} · ${String(base.leftTpl || '{n}% left').replace('{n}', String(pct))}`
    };
  }

  function resolveCompactQuotaHint(acc) {
    if (!acc) return { text: '', pct: null, tone: 'muted' };
    if (acc.suspended) return { text: t('accountsPage.statusSuspended'), pct: null, tone: 'danger' };
    if (acc.authInvalid) return { text: t('accounts.reauthRequired'), pct: null, tone: 'warn' };
    const pools = Array.isArray(acc.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    const isPermitted = (p) => Boolean(p && !p.noPermission && p.status !== 'no_permission');
    const main = pools.find((p) => p.poolKey === 'shared_gemini_main' && isPermitted(p))
      || pools.find(isPermitted)
      || null;
    if (!main) return { text: t('accountsPage.quotaUnsynced'), pct: null, tone: 'muted' };
    const buckets = Array.isArray(main.buckets) ? main.buckets.filter(Boolean) : [];
    const isCompleteBucket = (b) => {
      const wk = String(b.windowKey || '').trim().toLowerCase();
      const src = String(b.fractionSource || '').trim().toLowerCase();
      return wk !== 'quota' && src !== 'client_config' && !b.isIncompleteSource;
    };
    const b5h = buckets.find((b) => {
      if (!isCompleteBucket(b)) return false;
      const wk = String(b.windowKey || '').toLowerCase();
      const ws = String(b.windowShort || '').toLowerCase();
      const bid = String(b.bucketId || '').toLowerCase();
      return wk === '5h' || ws === '5h' || bid.includes('5h');
    }) || null;
    const b7d = buckets.find((b) => {
      if (!isCompleteBucket(b)) return false;
      const wk = String(b.windowKey || '').toLowerCase();
      const ws = String(b.windowShort || '').toLowerCase();
      const bid = String(b.bucketId || '').toLowerCase();
      return wk === 'weekly' || ws === '7d' || bid.includes('weekly') || bid.includes('7d');
    }) || null;
    const picked = b5h || b7d || buckets.find(isCompleteBucket) || buckets[0] || null;
    const winTag = b5h ? '5H' : (b7d ? '7D' : '5H');
    const rawFrac = picked?.remainingFraction ?? main.remainingFraction;
    if (rawFrac === null || rawFrac === undefined || typeof rawFrac === 'boolean' || rawFrac === '' || !Number.isFinite(Number(rawFrac))) {
      if (picked?.isEnterpriseShared || main.isEnterpriseShared) {
        const isPaygMode = (picked?.quotaModel || main.quotaModel) === 'payg_usage';
        return { text: isPaygMode ? 'PAYG' : t('quota.short.shared_pool'), pct: null, tone: 'ok' };
      }
      return { text: t('accountsPage.quotaUnknown'), pct: null, tone: 'muted' };
    }
    const pct = Math.max(0, Math.min(100, Math.round(Number(rawFrac) * 100)));
    const tone = pct <= 15 ? 'danger' : (pct <= 40 ? 'warn' : 'ok');
    return { text: `${winTag} ${pct}%`, pct, tone };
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

  function isPluginOwned(node) {
    if (!node) return false;
    if (node.id === HOST_ID || node.id === POPOVER_HOST_ID || node.id === QUOTA_PORTAL_HOST_ID || node.id === 'ag-context-meter' || node.id === 'ag-context-meter-radial-host' || node.id === 'ag-context-meter-modal-host') return true;
    return Boolean(typeof node.closest === 'function' && node.closest(`#${HOST_ID}, #${POPOVER_HOST_ID}, #${QUOTA_PORTAL_HOST_ID}, #ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host`));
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

  function findNativeSettingsButton() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const byTestId = Array.from(document.querySelectorAll('[data-testid="settings-button"]') || [])
      .filter((el) => el && !isPluginOwned(el));
    if (byTestId.length > 0) return byTestId[0];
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
  --sa-ring-border: #ffffff;
}
*, *::before, *::after { box-sizing: border-box; }
.sa-anchor { position: relative; width: 100%; -webkit-app-region: no-drag; app-region: no-drag; }

/* 1. 胶囊触发器手感（保持原尺寸形状 + 按压缩放 + 展开聚焦环 + 双箭头张开） */
/* 单行胶囊外观由 .sa-row 承担；头像按钮与"其余整块"是并列的两个独立按钮 */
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
/* 双弧模型额度圆环按钮（展开态紧贴套餐徽章右侧，折叠态位于头像上方） */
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
  transition: stroke-dasharray 220ms ease, stroke-dashoffset 220ms ease, opacity 160ms ease;
}
.sa-quota-arc-fill {
  stroke: var(--sa-quota-remain);
  stroke-width: 2.05;
  stroke-linecap: round;
  fill: none;
  pointer-events: none;
  transition: stroke-dasharray 220ms ease, stroke 140ms ease, opacity 160ms ease;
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
.sa-quota-center-diamond {
  fill: var(--sa-quota-diamond);
  pointer-events: none;
  transition: fill 160ms ease, opacity 160ms ease;
}
.sa-quota-ring-btn:hover .sa-quota-center-diamond,
.sa-quota-ring-btn[aria-expanded="true"] .sa-quota-center-diamond {
  fill: var(--sa-quota-diamond-active);
}

/* 自绘单行分弧短提示（顶层 Portal 渲染，脱离侧栏 overflow 裁切） */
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
  will-change: transform, opacity;
  animation: sa-quota-tip-in 160ms var(--sa-ease-spring) both;
}
.sa-quota-tip[hidden] { display: none !important; }

/* 双弧额度详情卡（顶层 Portal 渲染，靠近圆环、整行悬停反馈、GPU 合成层弹性展开与收起） */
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
  will-change: transform, opacity;
}
.sa-quota-card[hidden] { display: none !important; }
.sa-quota-card.is-open {
  opacity: 1;
  pointer-events: auto;
  transform: translate3d(0, 0, 0) scale(1);
  transition:
    transform var(--sa-motion-open) var(--sa-ease-spring),
    opacity calc(var(--sa-motion-open) * 0.68) ease-out;
}
.sa-quota-card.is-closing {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 8px, 0) scale(0.94);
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
.sa-quota-card-title {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--sa-text-muted);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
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

/* 2. 毛玻璃上拉菜单弹簧展开 / 收起 */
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
  filter: blur(4px);
  transform-origin: bottom left;
  will-change: transform, opacity, filter;
}
.sa-popover[hidden] { display: none !important; }
.sa-popover.is-open {
  opacity: 1;
  pointer-events: auto;
  transform: translate3d(0, 0, 0) scale(1);
  filter: blur(0px);
  transition:
    transform var(--sa-motion-open) var(--sa-ease-spring),
    opacity calc(var(--sa-motion-open) * 0.65) ease-out,
    filter calc(var(--sa-motion-open) * 0.7) ease-out;
}
.sa-popover.is-closing {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 9px, 0) scale(0.92);
  filter: blur(4px);
  transition:
    transform var(--sa-motion-close) var(--sa-ease-close),
    opacity var(--sa-motion-close) ease-in,
    filter var(--sa-motion-close) ease-in;
}
.sa-pop-ring {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: inset 0 0 0 1px var(--sa-pop-inner-ring);
  z-index: 30;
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

/* 列表独立滑动高亮胶囊：约束在可滚动列表容器内，避免遮挡顶部标题或底部操作区 */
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
  will-change: transform, width, height, opacity;
}

.sa-opt {
  position: relative;
  z-index: 2;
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
  appearance: none;
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--sa-accent-text) 38%, transparent);
  background: color-mix(in srgb, var(--sa-accent-text) 12%, transparent);
  color: var(--sa-accent-text);
  font-size: 10px;
  font-weight: 450;
  line-height: 1.25;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.sa-opt-reauth-inline:hover {
  background: color-mix(in srgb, var(--sa-accent-text) 22%, transparent);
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
.sa-language-dialog {
  box-sizing: border-box;
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100dvh - 40px);
  margin: auto;
  padding: 20px;
  border: 1px solid var(--sa-border);
  border-radius: 16px;
  background: #1c1c1f;
  box-shadow: var(--sa-pop-shadow);
  color: var(--sa-text);
  font: inherit;
  pointer-events: auto;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.sa-language-dialog * {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
:host([data-theme="light"]) .sa-language-dialog,
:host([data-panel-tone="light"]) .sa-language-dialog { background: #ffffff; }
.sa-language-dialog[open] { display: flex; flex-direction: column; gap: 14px; }
.sa-language-dialog::backdrop {
  background: rgb(0 0 0 / 40%);
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.sa-language-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sa-language-head h2 { margin: 0; font-size: 17px; }
.sa-language-dialog button { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.sa-language-head button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  font-size: 20px;
  line-height: 1;
  border-radius: 8px;
  color: var(--sa-text-sec);
  transition: background-color 140ms ease, color 140ms ease;
}
.sa-language-head button:hover {
  background: var(--sa-hover);
  color: var(--sa-text);
}
.sa-language-head button:focus-visible {
  outline: 2px solid var(--sa-accent);
  outline-offset: 1px;
  background: var(--sa-hover);
  color: var(--sa-text);
}
.sa-language-dialog input {
  box-sizing: border-box; width: 100%; padding: 9px 12px; border-radius: 8px;
  border: 1px solid var(--sa-border); background: var(--sa-hover); color: inherit; font: inherit;
}
.sa-language-dialog input::placeholder { color: var(--sa-text-muted); }
.sa-language-dialog :focus-visible { outline: 2px solid var(--sa-accent); outline-offset: -2px; }
.sa-language-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(205px, 100%), 1fr)); align-content: start; gap: 5px; overflow-y: auto; }
.sa-language-list button {
  display: flex; flex-direction: column; align-items: flex-start; width: 100%;
  position: relative; border-radius: 8px; padding: 10px 12px; padding-inline-end: 32px; text-align: start;
}
.sa-language-list button:hover { background: var(--sa-hover); }
.sa-language-list button[aria-pressed="true"] { background: var(--sa-ring-alpha); }
.sa-language-list button[aria-pressed="true"]::after { content: '✓'; position: absolute; inset-inline-end: 12px; top: 50%; transform: translateY(-50%); color: var(--sa-accent); font-weight: 450; }
.sa-language-list small { display: block; color: var(--sa-text-sec); margin-top: 2px; }
.sa-language-dialog [hidden] { display: none; }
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
.sa-action.is-spinning svg { animation: sa-spin 760ms linear infinite; }
.sa-action.is-spin-once svg { animation: sa-spin 520ms cubic-bezier(0.22, 0.8, 0.32, 1) 1; }

/* 核心微动效 @keyframes */
@keyframes sa-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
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
  .sa-opt, .sa-opt.is-switching, .sa-opt.is-switching .sa-opt-check svg,
  .sa-action, .sa-anim-item-reveal, .sa-anim-dock-up,
  .sa-anim-trigger-settle, .sa-anim-check-draw, .sa-anim-check-glow,
  .sa-action.is-spinning svg, .sa-action.is-spin-once svg,
  .sa-quota-ring-btn, .sa-quota-arc-fill, .sa-quota-arc-track,
  .sa-quota-card, .sa-quota-tip {
    transition: none !important;
    animation: none !important;
    filter: none !important;
  }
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
    <div id="ag-sa-quota-card-title" class="sa-quota-card-title">--</div>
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
  <div class="sa-pop-header">
    <span id="ag-sa-pop-title" class="sa-pop-title"></span>
    <span class="sa-pop-head-right">
      <span id="ag-sa-pop-api-val" class="sa-pop-count" hidden style="font-variant-numeric:tabular-nums;"></span>
      <span id="ag-sa-pop-count" class="sa-pop-count">0</span>
    </span>
  </div>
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
      <button id="ag-sa-act-refresh" class="sa-action" type="button" role="menuitem">
        <span class="sa-action-left">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg>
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
      <button id="ag-sa-act-language" class="sa-action" type="button" role="menuitem" aria-haspopup="dialog">
        <span class="sa-action-left">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
          <span id="ag-sa-lbl-language"></span>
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
</div>`.trim();
  }

  function computeRelativeBoxInList(listEl, targetEl) {
    if (!listEl || !targetEl || !listEl.contains(targetEl)) return null;
    // 与列表项严格同坐标系（.sa-list 为 position: relative 滚动容器），不受 popover 缩放动画 scale 扭曲，也无需手工扣减 scrollTop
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
    if (!targetEl || !menuOpen || !listEl.contains(targetEl) || !targetEl.classList?.contains?.('sa-opt')) {
      pill.style.opacity = '0';
      activeHoverEl = null;
      return;
    }
    try {
      const box = computeRelativeBoxInList(listEl, targetEl);
      if (!box) {
        pill.style.opacity = '0';
        return;
      }
      const reduced = prefersReducedMotion();
      pill.style.transition = (!reduced && animate && pillReady)
        ? 'transform var(--sa-motion-pill) var(--sa-ease-spring), width var(--sa-motion-pill) var(--sa-ease-spring), height var(--sa-motion-pill) var(--sa-ease-spring), opacity 140ms ease'
        : 'opacity 120ms ease';
      pill.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
      pill.style.width = `${box.w}px`;
      pill.style.height = `${box.h}px`;
      pill.style.opacity = '1';
      activeHoverEl = targetEl;
      pillReady = true;
    } catch { }
  }

  function playSwitchDockAnimation() {
    if (!shadowRoot || prefersReducedMotion()) return;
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
    if (!shadowRoot || prefersReducedMotion()) return;
    const items = popQueryAll('#ag-sa-list .sa-opt, #ag-sa-footer .sa-action');
    for (let i = 0; i < items.length; i++) {
      const node = items[i];
      node.classList.remove('sa-anim-item-reveal');
      node.style.animationDelay = `${Math.min(i, 7) * 18}ms`;
      void node.offsetWidth;
      node.classList.add('sa-anim-item-reveal');
    }
  }

  function positionPopover() {
    if (!shadowRoot) return;
    const pop = getPopEl('ag-sa-popover');
    const trig = shadowRoot.getElementById('ag-sa-anchor') || shadowRoot.getElementById('ag-sa-trigger');
    if (!pop || !trig || !menuOpen) return;
    try {
      const rect = trig.getBoundingClientRect?.();
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const popW = Math.min(274, Math.max(220, vw - 16));
      pop.style.width = `${popW}px`;
      const measuredH = pop.offsetHeight > 0 ? pop.offsetHeight : 340;
      let left = rect && rect.width > 0 ? Math.round(rect.left) : 12;
      if (left + popW > vw - 8) left = Math.max(8, vw - popW - 8);
      if (left < 8) left = 8;
      let bottom = rect && rect.height > 0 ? Math.max(8, Math.round(vh - rect.top + 6)) : 56;
      if (vh - bottom - measuredH < 8) {
        bottom = Math.max(8, Math.min(bottom, vh - measuredH - 8));
      }
      pop.style.left = `${left}px`;
      pop.style.bottom = `${bottom}px`;
      pop.style.top = 'auto';
      if (popoverHostEl) {
        popoverHostEl.hidden = false;
        const pRect = pop.getBoundingClientRect?.();
        if (pRect && pRect.width > 0 && pRect.height > 0) {
          popoverHostEl.style.left = `${Math.round(pRect.left)}px`;
          popoverHostEl.style.top = `${Math.round(pRect.top)}px`;
          popoverHostEl.style.bottom = 'auto';
          popoverHostEl.style.right = 'auto';
          popoverHostEl.style.width = `${Math.round(pRect.width)}px`;
          popoverHostEl.style.height = `${Math.round(pRect.height)}px`;
          popoverHostEl.style.pointerEvents = 'auto';
          popoverHostEl.style.webkitAppRegion = 'no-drag';
          popoverHostEl.style.appRegion = 'no-drag';
        }
      }
    } catch { }
  }

  function openMenu(anchorOverride = null, openerOverride = null) {
    if (disposed) return false;
    if (!shadowRoot) {
      ensureHostCreated();
    }
    if (!shadowRoot) return false;
    closeQuotaCard(false);
    hideQuotaTooltip();
    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = null;
    }
    const avatarOpensMenu = shouldAvatarOpenMenu();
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
      if (anchorOverride && typeof anchorOverride.getBoundingClientRect === 'function') {
        try {
          const r = anchorOverride.getBoundingClientRect();
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 800;
          const popW = Math.max(220, pop.offsetWidth || 244);
          const left = Math.max(8, Math.min(vw - popW - 8, Math.round(r.left)));
          const bottom = Math.max(8, Math.round(vh - r.top + 8));
          pop.style.left = `${left}px`;
          pop.style.bottom = `${bottom}px`;
          pop.style.top = 'auto';
          if (popoverHostEl) {
            const pRect = pop.getBoundingClientRect?.();
            const pw = Math.max(popW, Math.round(pRect?.width || popW));
            const ph = Math.max(120, Math.round(pRect?.height || 180));
            popoverHostEl.style.left = `${left}px`;
            popoverHostEl.style.top = `${Math.max(8, vh - bottom - ph)}px`;
            popoverHostEl.style.bottom = 'auto';
            popoverHostEl.style.right = 'auto';
            popoverHostEl.style.width = `${pw}px`;
            popoverHostEl.style.height = `${ph}px`;
            popoverHostEl.style.pointerEvents = 'auto';
            popoverHostEl.style.webkitAppRegion = 'no-drag';
            popoverHostEl.style.appRegion = 'no-drag';
          }
        } catch { positionPopover(); }
      } else {
        positionPopover();
      }
      void pop.offsetWidth;
      pop.classList.add('is-open');
    }
    applyStaggerRevealToMenuItems();
    const initialActiveOpt = popQuery('#ag-sa-list .sa-opt.is-active') || popQuery('#ag-sa-list .sa-opt');
    if (initialActiveOpt) {
      updateMagneticPill(initialActiveOpt, false);
    }
    return true;
  }

  function closeMenu(restoreFocus = false, immediate = false) {
    if (!shadowRoot) return;
    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = null;
    }
    menuOpen = false;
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
      isClosing = false;
      if (!menuOpen && pop) {
        pop.classList.remove('is-open', 'is-closing');
        pop.hidden = true;
      }
      if (!menuOpen && popoverHostEl && !popQuery('.sa-language-dialog[open]')) {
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
      if (restoreFocus && menuOpener && typeof menuOpener.focus === 'function') {
        try {
          menuOpener.focus({ preventScroll: true });
        } catch {
          // 部分测试环境不支持 preventScroll 选项
          menuOpener.focus();
        }
      }
    };

    if (immediate || prefersReducedMotion() || !pop || pop.hidden) {
      finishHide();
    } else {
      isClosing = true;
      pop.classList.remove('is-open');
      pop.classList.add('is-closing');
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
      // 悬停临时滑出的侧栏属于收起态，外观保持完整宽度但点击头像弹出账号菜单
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
        const closedSheet = doc.querySelector?.('.agy-sheet[data-sidebar-closed="true"], [data-sidebar-closed="true"]');
        if (closedSheet) return true;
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
        // 12 点钟方向为 0deg，上弧覆盖 [-52deg, +52deg]，其余区域归下弧，实现全区域零死区平滑跨弧切换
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
      const pct = dq.pctWeekly === null ? null : Math.round(dq.pctWeekly);
      return s.tipFmt(s.arcWeeklyLabel, pct);
    }
    const pct = dq.pct5h === null ? null : Math.round(dq.pct5h);
    return s.tipFmt(s.arc5hLabel, pct);
  }

  function positionQuotaTooltip() {
    const tip = getQuotaEl('ag-sa-quota-tooltip');
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!tip || tip.hidden || !ringBtn) return;
    try {
      const r = ringBtn.getBoundingClientRect?.();
      if (!r || (r.width <= 0 && r.height <= 0)) return;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const tipW = tip.offsetWidth || 136;
      const tipH = tip.offsetHeight || 28;
      let left = Math.round(r.right + 10);
      let top = Math.round(r.top + r.height / 2 - tipH / 2);
      if (left + tipW > vw - 8) {
        left = Math.max(8, Math.round(r.left - tipW - 10));
      }
      if (top < 8) top = 8;
      if (top + tipH > vh - 8) top = Math.max(8, vh - tipH - 8);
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
    tip.hidden = false;
    positionQuotaTooltip();
  }

  function hideQuotaTooltip() {
    hoveredQuotaArc = null;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    ringBtn?.removeAttribute?.('data-hover-arc');
    const tip = getQuotaEl('ag-sa-quota-tooltip');
    if (tip) {
      tip.hidden = true;
      tip.removeAttribute?.('data-arc');
    }
    if (!quotaCardOpen && quotaPortalHostEl) {
      quotaPortalHostEl.hidden = true;
      quotaPortalHostEl.style.webkitAppRegion = '';
      quotaPortalHostEl.style.appRegion = '';
    }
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
      credits: null
    };
    const titleEl = getQuotaEl('ag-sa-quota-card-title');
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
    if (titleEl) {
      const nextTitle = `${s.sourcePrefix}${planTitle}`;
      setTextIfChanged(titleEl, nextTitle);
      setTitleIfChanged(titleEl, nextTitle);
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
      if (dq.pct5h === null) {
        setTextIfChanged(val5h, s.unknown);
        removeAttrIfPresent(val5h, 'data-tone');
      } else {
        const n = Math.round(dq.pct5h);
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
      if (dq.pctWeekly === null) {
        setTextIfChanged(valWk, s.unknown);
        removeAttrIfPresent(valWk, 'data-tone');
      } else {
        const n = Math.round(dq.pctWeekly);
        setTextIfChanged(valWk, s.leftFmt(n));
        if (n <= 15) setAttrIfChanged(valWk, 'data-tone', 'danger');
        else if (n <= 30) setAttrIfChanged(valWk, 'data-tone', 'warn');
        else removeAttrIfPresent(valWk, 'data-tone');
      }
    }
    if (rowCredits) {
      if (dq.credits && Number.isFinite(Number(dq.credits.remaining))) {
        if (rowCredits.hidden) rowCredits.hidden = false;
        if (lblCredits) setTextIfChanged(lblCredits, s.creditsTitle);
        if (valCredits) setTextIfChanged(valCredits, `${dq.credits.remaining} ${dq.credits.unit || 'credits'}`);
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
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const cardW = Math.min(248, Math.max(210, vw - 16));
      card.style.width = `${cardW}px`;
      const cardH = card.offsetHeight > 0 ? card.offsetHeight : 186;

      let left;
      let bottom;
      if (compactMode) {
        // 折叠态在圆环右侧展开，底部贴齐圆环附近，避免窄侧栏 overflow 裁切
        left = r && r.width > 0 ? Math.round(r.right + 10) : 56;
        bottom = r && r.height > 0 ? Math.max(8, Math.round(vh - r.bottom)) : 12;
      } else {
        // 展开态：贴在侧栏内侧、圆环正上方附近展开
        const anchorLeft = hostR && hostR.width > 0 ? Math.round(hostR.left) : (r ? Math.round(r.left) : 8);
        left = anchorLeft;
        bottom = r && r.height > 0 ? Math.max(8, Math.round(vh - r.top + 8)) : 56;
      }
      if (left + cardW > vw - 8) left = Math.max(8, vw - cardW - 8);
      if (left < 8) left = 8;
      if (vh - bottom - cardH < 8) {
        bottom = Math.max(8, Math.min(bottom, vh - cardH - 8));
      }
      card.style.left = `${left}px`;
      card.style.bottom = `${bottom}px`;
      card.style.top = 'auto';
    } catch { }
  }

  function openQuotaCard() {
    if (disposed) return false;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (!ringBtn || ringBtn.hidden) return false;
    const card = getQuotaEl('ag-sa-quota-card');
    if (!card) return false;
    if (quotaCardCloseTimer) {
      clearTimeout(quotaCardCloseTimer);
      quotaCardCloseTimer = null;
    }
    if (menuOpen) closeMenu(false, true);
    hideQuotaTooltip();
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
    card.classList.remove('is-closing');
    card.hidden = false;
    positionQuotaCard();
    void card.offsetWidth;
    card.classList.add('is-open');
    return true;
  }

  function closeQuotaCard(restoreFocus = false, immediate = false) {
    if (quotaCardCloseTimer) {
      clearTimeout(quotaCardCloseTimer);
      quotaCardCloseTimer = null;
    }
    quotaCardOpen = false;
    const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
    if (ringBtn) setAttrIfChanged(ringBtn, 'aria-expanded', 'false');
    if (restoreFocus && ringBtn && typeof ringBtn.focus === 'function') {
      try { ringBtn.focus({ preventScroll: true }); } catch { ringBtn.focus(); }
    }
    const card = getQuotaEl('ag-sa-quota-card');
    const finishQuotaHide = () => {
      if (!quotaCardOpen && card) {
        card.classList.remove('is-open', 'is-closing');
        card.hidden = true;
      }
      if (!quotaCardOpen && !hoveredQuotaArc && quotaPortalHostEl) {
        quotaPortalHostEl.hidden = true;
        quotaPortalHostEl.style.webkitAppRegion = '';
        quotaPortalHostEl.style.appRegion = '';
      }
    };
    if (immediate || prefersReducedMotion() || !card || card.hidden) {
      finishQuotaHide();
    } else {
      card.classList.remove('is-open');
      card.classList.add('is-closing');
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
    const dualQuota = resolveDualWindowQuota(activeAcc, quotaView);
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
      activeUsageUsd: activeUsage ? [Number(activeUsage.rolling7dApiCostUsd || 0).toFixed(2), Number(activeUsage.totalApiCostUsd || 0).toFixed(2)] : null,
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
        dualQuota.credits ? `${dualQuota.credits.remaining}:${dualQuota.credits.unit}` : ''
      ],
      active: activeAcc ? [activeAcc.accountId || activeAcc.email, activeAcc.name, activeAcc.email, activeAcc.maskedEmail, activeAcc.planLabel || activeAcc.tierName, activeAcc.profilePictureUrl ? activeAcc.profilePictureUrl.slice(0, 48) : '', activeAcc.suspended, activeAcc.authInvalid] : null,
      list: accounts.map((a) => [a.accountId || a.email, a.isActive, Boolean(a.pendingRestartTarget), a.name, a.email, a.maskedEmail, a.planLabel || a.tierName, a.profilePictureUrl ? a.profilePictureUrl.slice(0, 48) : '', a.suspended, a.authInvalid, a.lastQuotaUpdatedAtMs, resolveCompactQuotaHint(a).text])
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
      // 已退出账号时隐藏双弧额度环，并同步收起短提示与详情卡
      const nextRingHidden = !activeAcc;
      if (quotaRingEl.hidden !== nextRingHidden) quotaRingEl.hidden = nextRingHidden;
      if (!activeAcc) {
        if (quotaCardOpen) closeQuotaCard(false, true);
        if (hoveredQuotaArc) hideQuotaTooltip();
      }
      setAttrIfChanged(quotaRingEl, 'data-state', dualQuota.hasAny ? 'ready' : 'unknown');
      setAttrIfChanged(quotaRingEl, 'data-5h-pct', dualQuota.pct5h === null ? '' : String(Math.round(dualQuota.pct5h)));
      setAttrIfChanged(quotaRingEl, 'data-week-pct', dualQuota.pctWeekly === null ? '' : String(Math.round(dualQuota.pctWeekly)));
      setAttrIfChanged(quotaRingEl, 'data-pool-key', dualQuota.poolKey || '');
      setAttrIfChanged(quotaRingEl, 'data-pool-title', dualQuota.poolTitle || '');
      setAttrIfChanged(quotaRingEl, 'aria-label', qStrings.ringAria);
      // 移除原生 title，确保分弧悬停只呈现自绘短提示，不与浏览器原生 title 重叠
      removeAttrIfPresent(quotaRingEl, 'title');
      const applyArc = (fillNode, trackNode, pctVal) => {
        if (pctVal === null) {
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
        const remain = Math.max(0, Math.min(100, pctVal));
        const used = Math.max(0, 100 - remain);
        // 分段绘制算法：轨道仅绘 [remain, 100]，避免低 DPI 边缘抗锯齿透底，且相同值零重复 DOM 写入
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
      applyArc(arc5hFill, arc5hTrack, dualQuota.pct5h);
      applyArc(arcWeekFill, arcWeekTrack, dualQuota.pctWeekly);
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
      // 不在触发器上挂会压住自绘短提示的原生 title，仅保留完整无障碍名称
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
    if (languageLabel) setTextIfChanged(languageLabel, t('sidebarAccount.language'));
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
      if (actRefresh.classList.contains('is-spinning') !== refreshingActive) {
        actRefresh.classList.toggle('is-spinning', refreshingActive);
      }
    }
    const actAdd = getPopEl('ag-sa-act-add');
    if (actAdd && actAdd.disabled !== busy) actAdd.disabled = busy;
    const popApiValEl = getPopEl('ag-sa-pop-api-val');
    if (popApiValEl) {
      const d7 = Number(activeUsage?.rolling7dApiCostUsd || 0);
      const tot = Number(activeUsage?.totalApiCostUsd || 0);
      const cyc = Number(activeUsage?.currentCycleApiCostUsd ?? d7);
      const saveUsd = Number(activeUsage?.cacheSavingsUsd || 0);
      if (activeAcc && (d7 > 0 || tot > 0)) {
        const fmtUsd = (v) => (v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(1).replace(/\.0$/, '')}`);
        popApiValEl.textContent = `7D ≈${fmtUsd(d7)} · ${fmtUsd(tot)}`;
        popApiValEl.title = `Cycle ≈${fmtUsd(cyc)} · 7D ≈${fmtUsd(d7)} · Total ≈${fmtUsd(tot)}${saveUsd > 0.01 ? ` · Cache saved ≈${fmtUsd(saveUsd)}` : ''}`;
        popApiValEl.hidden = false;
      } else {
        popApiValEl.title = '';
        popApiValEl.hidden = true;
      }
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
          const qInfo = resolveCompactQuotaHint(acc);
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
            qInfo.text
          ];
        })
      });
      const existingOptsCount = listEl.querySelectorAll ? listEl.querySelectorAll('.sa-opt, .sa-empty').length : 0;
      const shouldRebuildList = listSig !== lastListSig || existingOptsCount === 0 || Boolean(opts.animateOpen);
      if (shouldRebuildList) {
        lastListSig = listSig;
        const prevScrollTop = Number(listEl.scrollTop || 0);
        // 仅移除列表内容节点，保留位于 .sa-list 内部的磁吸高亮胶囊 #ag-sa-hover-pill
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
          for (const acc of accounts) {
            const normAccEmail = String(acc.email || '').trim().toLowerCase();
            const isPendingRestartThis = Boolean(acc.pendingRestartTarget);
            const isEffectiveActive = Boolean(acc.isActive && !isPendingRestartThis);
            const isSwitchingThis = Boolean(switchingEmail && normAccEmail && switchingEmail === normAccEmail);
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = `sa-opt${isEffectiveActive ? ' is-active' : ''}${isPendingRestartThis ? ' is-pending-restart' : ''}${acc.suspended ? ' is-suspended' : ''}${isSwitchingThis ? ' is-switching' : ''}`;
            btn.setAttribute('role', 'menuitemradio');
            btn.setAttribute('aria-checked', isEffectiveActive ? 'true' : 'false');
            btn.setAttribute('data-sa-magnetic', 'true');
            btn.setAttribute('data-account-id', acc.accountId || acc.email || '');
            btn.setAttribute('data-account-email', acc.email || '');

            const avRing = doc.createElement('span');
            const avGap = doc.createElement('span');
            avGap.className = 'sa-avatar-ring-gap';
            const av = doc.createElement('span');
            av.className = 'sa-avatar';
            const avT = doc.createElement('span');
            av.appendChild(avT);
            renderAvatarNode(av, avT, acc);
            avGap.appendChild(av);
            avRing.appendChild(avGap);

            const info = doc.createElement('span');
            info.className = 'sa-opt-info';

            const top = doc.createElement('span');
            top.className = 'sa-opt-top';
            const nm = doc.createElement('span');
            nm.className = 'sa-opt-name';
            const accDispEmail = formatAccountEmailForDisplay(acc, hideEmail);
            const accDispName = acc.name || accDispEmail || '--';
            nm.textContent = accDispName;
            nm.title = accDispName;
            top.appendChild(nm);
            const pInfo = normalizePlanBadge(acc, acc.isActive ? quotaView : null, acc.isActive ? planStatus : null);
            const itemShowPaidRing = Boolean(pInfo && pInfo.isPaid);
            avRing.className = `sa-avatar-ring${itemShowPaidRing ? ' is-paid-ring' : ''}`;
            avRing.setAttribute('data-paid-ring', itemShowPaidRing ? 'true' : 'false');
            if (isEffectiveActive) { syncActiveAvatarHatNode(doc, avRing, true, 'saopt'); }
            if (pInfo.text) {
              const pb = doc.createElement('span');
              applySidebarPlanBadge(pb, pInfo, matPrefs);
              top.appendChild(pb);
            }
            if (isPendingRestartThis) {
              const pendTag = doc.createElement('span');
              pendTag.className = 'sa-opt-auth-tag';
              pendTag.setAttribute('data-sa-pending-restart', 'true');
              pendTag.textContent = t('accounts.pendingRestartTag') || '待重启生效';
              top.appendChild(pendTag);
            }
            const missingCred = !acc.hasRefreshToken;
            const needsReauthBadge = Boolean(!acc.suspended && (acc.authInvalid || missingCred));
            if (needsReauthBadge) {
              const authTag = doc.createElement('span');
              authTag.className = 'sa-opt-auth-tag';
              authTag.setAttribute('data-sa-auth-state', acc.authInvalid ? 'auth_invalid' : (acc.isActive ? 'active_no_backup' : 'missing_auth'));
              authTag.textContent = acc.authInvalid
                ? t('accounts.reauthRequired')
                : (acc.isActive
                  ? (t('sidebarAccount.activeNoBackupBadge') || '未备份凭据')
                  : (t('sidebarAccount.missingAuthBadge') || '缺少授权'));
              top.appendChild(authTag);
            }

            const em = doc.createElement('span');
            em.className = 'sa-opt-email';
            em.textContent = accDispEmail;
            if (accDispEmail) em.title = accDispEmail;

            const qInfo = resolveCompactQuotaHint(acc);
            const qRow = doc.createElement('span');
            qRow.className = 'sa-opt-quota';
            if (qInfo.pct !== null) {
              const bar = doc.createElement('span');
              bar.className = 'sa-opt-bar';
              const fill = doc.createElement('span');
              fill.className = 'sa-opt-fill';
              fill.setAttribute('data-tone', qInfo.tone);
              fill.style.width = `${qInfo.pct}%`;
              bar.appendChild(fill);
              qRow.appendChild(bar);
            }
            const qTxt = doc.createElement('span');
            qTxt.className = 'sa-opt-qtext';
            qTxt.setAttribute('data-tone', qInfo.tone);
            qTxt.textContent = qInfo.text;
            if (qInfo.text) qTxt.title = qInfo.text;
            qRow.appendChild(qTxt);
            if (needsReauthBadge && !acc.isActive && typeof onAddAccount === 'function') {
              const reauthInline = doc.createElement('span');
              reauthInline.className = 'sa-opt-reauth-inline';
              reauthInline.setAttribute('role', 'button');
              reauthInline.setAttribute('tabindex', '0');
              reauthInline.setAttribute('data-sa-reauth-btn', 'true');
              reauthInline.textContent = t('accounts.reauthOAuthBtn');
              reauthInline.addEventListener('click', (ev) => {
                ev?.stopPropagation?.();
                void runAddOrReauthAction();
              });
              reauthInline.addEventListener('keydown', (ev) => {
                if (ev?.key === 'Enter' || ev?.key === ' ') {
                  ev.preventDefault?.();
                  ev.stopPropagation?.();
                  void runAddOrReauthAction();
                }
              });
              qRow.appendChild(reauthInline);
            }

            info.appendChild(top);
            info.appendChild(em);
            info.appendChild(qRow);

            const chk = doc.createElement('span');
            chk.className = 'sa-opt-check';
            chk.setAttribute('aria-hidden', 'true');
            if (isSwitchingThis) {
              chk.appendChild(createSpinnerSvg(doc));
            } else if (isEffectiveActive) {
              chk.appendChild(createTickSVG(doc, shouldAnimateCheck && !prefersReducedMotion()));
            }

            btn.appendChild(avRing);
            btn.appendChild(info);
            btn.appendChild(chk);

            btn.addEventListener('click', (ev) => {
              ev?.stopPropagation?.();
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
              // 单击直接发起真实切号流程（走插件主题一体化过渡提示，不弹原生白框）
              void executeDirectSwitch(acc);
            });

            listEl.appendChild(btn);
          }
        }
        if (prevScrollTop > 0) listEl.scrollTop = prevScrollTop;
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

  function openLanguagePicker() {
    if (typeof onSelectLanguage !== 'function') return;
    const root = popoverShadowRoot || shadowRoot;
    if (!root || root.querySelector('.sa-language-dialog[open]')) return;
    for (const stale of root.querySelectorAll('.sa-language-dialog:not([open])')) {
      stale.remove();
    }
    syncTheme();
    const current = getState().lang || lastLang || 'zh-CN';
    const isRtl = typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
      ? globalThis.__AG_IS_RTL_PANEL_LANG__(current)
      : current === 'ar';
    const dialog = document.createElement('dialog');
    dialog.className = 'sa-language-dialog';
    dialog.dir = isRtl ? 'rtl' : 'ltr';
    dialog.lang = current;
    dialog.setAttribute('aria-labelledby', 'ag-sa-language-title');
    dialog.innerHTML = '<header class="sa-language-head"><h2 id="ag-sa-language-title"></h2><button type="button">×</button></header><input type="search" autofocus/><div class="sa-language-list"></div><div role="status" hidden></div>';
    dialog.querySelector('h2').textContent = t('sidebarAccount.chooseLanguage');
    const close = dialog.querySelector('button');
    close.className = 'sa-language-close';
    close.setAttribute('aria-label', t('common.close'));
    close.onclick = () => dialog.close();
    const isPointOutsideDialog = (ev) => {
      if (!ev || !Number.isFinite(Number(ev.clientX)) || !Number.isFinite(Number(ev.clientY))) return false;
      const r = dialog.getBoundingClientRect?.();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    let pointerDownOnBackdrop = false;
    dialog.addEventListener('pointerdown', (ev) => {
      pointerDownOnBackdrop = ev.target === dialog && isPointOutsideDialog(ev);
    });
    dialog.addEventListener('click', (ev) => {
      const shouldClose = pointerDownOnBackdrop && ev.target === dialog && isPointOutsideDialog(ev);
      pointerDownOnBackdrop = false;
      if (shouldClose) dialog.close();
    });
    const search = dialog.querySelector('input');
    search.placeholder = t('sidebarAccount.searchLanguages');
    search.setAttribute('aria-label', search.placeholder);
    const list = dialog.querySelector('.sa-language-list');
    const empty = dialog.querySelector('[role="status"]');
    empty.textContent = t('sidebarAccount.noLanguages');
    let english = null;
    let local = null;
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      try {
        english = new Intl.DisplayNames(['en'], { type: 'language' });
      } catch {
        // 环境缺少英文 Intl 数据时回退到自称标签
        english = null;
      }
      try {
        local = new Intl.DisplayNames([current], { type: 'language' });
      } catch {
        // 当前语言标签不被 Intl 识别时仅按代码与英文搜索
        local = null;
      }
    }
    const normalize = (value) => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    const languages = Array.isArray(globalThis.__AG_PANEL_LANGUAGES__) ? globalThis.__AG_PANEL_LANGUAGES__ : [];
    const choices = [];
    for (const { code, label } of languages) {
      const option = document.createElement('button');
      option.type = 'button';
      option.setAttribute('aria-pressed', String(current === code));
      const native = document.createElement('span');
      native.lang = code;
      native.textContent = label;
      const subtitle = document.createElement('small');
      subtitle.lang = 'en';
      // 映射到书写变体标签，让英文副标题区分简体与繁体中文
      const displayCode = code === 'zh-CN' ? 'zh-Hans' : (code === 'zh-TW' ? 'zh-Hant' : code);
      let englishName = label;
      if (english) {
        try {
          englishName = english.of(displayCode) || label;
        } catch {
          // 个别语言标签无法解析时保留本地名称
          englishName = label;
        }
      }
      let localName = '';
      if (local) {
        try {
          localName = local.of(displayCode) || '';
        } catch {
          // 本地化显示名缺失时跳过该索引项
          localName = '';
        }
      }
      subtitle.textContent = englishName;
      option.append(native, subtitle);
      option.onclick = () => {
        onSelectLanguage(code);
        dialog.close();
      };
      list.appendChild(option);
      choices.push({ option, text: normalize([code, displayCode, label, englishName, localName].filter(Boolean).join(' ')) });
    }
    search.oninput = () => {
      const query = normalize(search.value);
      for (const { option, text } of choices) option.hidden = !text.includes(query);
      empty.hidden = choices.some(({ option }) => !option.hidden);
      list.scrollTop = 0;
    };
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        // 阻止 Escape 继续冒泡到宿主外层弹窗
        ev.stopPropagation();
      }
    });
    const popEl = getPopEl('ag-sa-popover');
    if (popEl) {
      popEl.classList.remove('is-open', 'is-closing');
      popEl.hidden = true;
    }
    if (popoverHostEl) {
      if (document.body && popoverHostEl.parentElement !== document.body) {
        try { document.body.appendChild(popoverHostEl); } catch { }
      }
      popoverHostEl.hidden = false;
      popoverHostEl.style.left = '0px';
      popoverHostEl.style.top = '0px';
      popoverHostEl.style.right = '0px';
      popoverHostEl.style.bottom = '0px';
      popoverHostEl.style.width = '100vw';
      popoverHostEl.style.height = '100vh';
      popoverHostEl.style.pointerEvents = 'auto';
      popoverHostEl.style.webkitAppRegion = 'no-drag';
      popoverHostEl.style.appRegion = 'no-drag';
    }
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (popoverHostEl) {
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
      closeMenu(true, true);
    }, { once: true });
    root.appendChild(dialog);
    dialog.showModal();
    search.focus();
  }

  function bindShadowEvents() {
    if (!shadowRoot || shadowRoot.__agSaBound) return;
    shadowRoot.__agSaBound = true;

    const avatarBtn = shadowRoot.getElementById('ag-sa-avatar-btn');
    avatarBtn?.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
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
      if (ev?.target?.closest?.('#ag-sa-quota-ring')) return;
      ev?.stopPropagation?.();
      if (menuOpen) closeMenu(false);
      else openMenu(null, trig);
    });
    trig?.addEventListener('keydown', (ev) => {
      if (ev?.target?.closest?.('#ag-sa-quota-ring')) return;
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowUp') {
        ev.preventDefault?.();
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

    // 双弧模型额度圆环：分弧悬停实时切换短提示（零网络请求）+ 单击展开/收起详情卡（阻断冒泡不触切号）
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
      quotaRingBtn.addEventListener('pointerenter', onRingPointerMove);
      quotaRingBtn.addEventListener('pointermove', onRingPointerMove);
      quotaRingBtn.addEventListener('mouseenter', onRingPointerMove);
      quotaRingBtn.addEventListener('mousemove', onRingPointerMove);
      quotaRingBtn.addEventListener('pointerleave', () => { hideQuotaTooltip(); });
      quotaRingBtn.addEventListener('mouseleave', () => { hideQuotaTooltip(); });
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
          if (quotaCardOpen) closeQuotaCard(false);
          else openQuotaCard();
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
      if (quotaCardOpen && ev.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeQuotaCard(true);
      }
    });

    const manageBtn = getQuotaEl('ag-sa-quota-manage-btn');
    manageBtn?.addEventListener('click', (ev) => {
      ev?.preventDefault?.();
      ev?.stopPropagation?.();
      closeQuotaCard(false);
      if (typeof onOpenQuotaBoard === 'function') {
        try { onOpenQuotaBoard(); } catch { }
      } else if (typeof onOpenAccountsPage === 'function') {
        try { onOpenAccountsPage(); } catch { }
      }
    });

    const listEl = getPopEl('ag-sa-list');
    const handleMagneticHit = (ev) => {
      if (!menuOpen) return;
      const hit = ev.target && ev.target.closest ? ev.target.closest('.sa-opt[data-sa-magnetic="true"]') : null;
      if (hit && listEl?.contains(hit) && hit !== activeHoverEl && !hit.disabled) {
        updateMagneticPill(hit, true);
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
      if (!menuOpen) return;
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
        if (nextBtn && nextBtn.classList?.contains?.('sa-opt')) {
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
      const btn = getPopEl('ag-sa-act-refresh');
      if (btn && !prefersReducedMotion()) {
        btn.classList.remove('is-spin-once');
        void btn.offsetWidth;
        btn.classList.add('is-spin-once');
      }
      refreshingActive = true;
      setFeedback(t('sidebarAccount.refreshing'), 'idle');
      try {
        const res = await onRefreshActive();
        if (res && res.ok === false) {
          setFeedback(res.error || res.message || t('accounts.actionFail'), 'error');
        } else {
          setFeedback(res?.message || t('sidebarAccount.refreshDone'), 'ok');
        }
      } catch (err) {
        setFeedback(err?.message || t('accounts.actionFail'), 'error');
      } finally {
        refreshingActive = false;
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

    // 顶层浮层 Portal：挂载到 document.body 最高层级，脱离侧栏层叠上下文与 overflow 裁切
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
    popHost.style.cssText = `position:fixed;inset:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:${POPOVER_Z_INDEX};`;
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

    // 独立双弧短提示与详情卡顶层 Portal：避免与切号菜单 hidden 生命周期互相干扰，且永远不受侧栏 overflow 裁切
    const qPortalHost = document.createElement('div');
    qPortalHost.id = QUOTA_PORTAL_HOST_ID;
    qPortalHost.setAttribute('data-ag-sidebar-quota-portal', 'true');
    qPortalHost.hidden = true;
    qPortalHost.style.cssText = `position:fixed;inset:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:${POPOVER_Z_INDEX};`;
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
    bindShadowEvents();
    return true;
  }

  function syncMount(syncOpts = {}) {
    if (disposed) return false;
    const wasHostConnected = Boolean(hostEl && hostEl.isConnected);
    // 挂载存活快速短路：锚点已连接、相对位置稳定且原生设置按钮仍隐藏时跳过全页 querySelectorAll 扫描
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
    // 抖动收敛：只有首次挂载或被宿主重建后才强制重绘，其余走签名脏检查，
    // 避免每次 body 变更（含流式回复）都强刷账号胶囊与快捷切号浮层。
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
        const nextSheet = document.querySelector?.('.agy-sheet') || null;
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
    if (menuOpen) positionPopover();
    if (quotaCardOpen) positionQuotaCard();
    if (hoveredQuotaArc) positionQuotaTooltip();
  }

  function start(opts = {}) {
    if (disposed) return false;
    const ok = syncMount({ forceScan: true });
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !outsideClickHandler) {
      outsideClickHandler = (ev) => {
        if (disposed) return;
        const hostAcctBtn = ev?.target?.closest?.('#host-account-pill, [data-testid="sidebar-account-button"]');
        if (hostAcctBtn) {
          ev.stopPropagation?.();
          if (menuOpen) closeMenu(false);
          else openMenu(hostAcctBtn);
          return;
        }
        const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
        if (quotaCardOpen) {
          const ringBtn = shadowRoot?.getElementById?.('ag-sa-quota-ring');
          const inRing = Boolean(ringBtn && (path.includes(ringBtn) || ev.target === ringBtn || ringBtn.contains?.(ev.target)));
          const inCard = Boolean(quotaPortalHostEl && (path.includes(quotaPortalHostEl) || ev.target === quotaPortalHostEl));
          if (!inRing && !inCard) closeQuotaCard(false);
        }
        if (!menuOpen) return;
        if (hostEl && (path.includes(hostEl) || ev.target === hostEl)) return;
        if (popoverHostEl && (path.includes(popoverHostEl) || ev.target === popoverHostEl)) return;
        closeMenu(false);
      };
      document.addEventListener('click', outsideClickHandler, true);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !visibilityChangeHandler) {
      visibilityChangeHandler = () => {
        if (disposed) return;
        if (isDocHidden()) return;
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
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !keydownHandler) {
      keydownHandler = (ev) => {
        if (quotaCardOpen && ev.key === 'Escape') {
          ev.preventDefault?.();
          closeQuotaCard(true);
          return;
        }
        if (menuOpen && ev.key === 'Escape' && !popQuery('.sa-language-dialog[open]')) {
          ev.preventDefault?.();
          closeMenu(true);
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
    if (opts.watchDom !== false && typeof MutationObserver === 'function' && typeof document !== 'undefined' && !observer) {
      const target = document.body || document.documentElement;
      if (target) {
        const nodeCouldContainSettingsBtn = (n) => {
          if (!n || n.nodeType !== 1 || isPluginOwned(n)) return false;
          if (n.getAttribute?.('data-testid') === 'settings-button') return true;
          if (!n.childElementCount) return false;
          if (n.closest?.('[data-testid="conversation-view"]')) return false;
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
        observer = new MutationObserver((mutations) => {
          if (disposed) return;
          if (isDocHidden()) {
            pendingVisibilitySync = true;
            return;
          }
          const healthyNow = isMountAnchorHealthy();
          const activeEl = document.activeElement;
          const activeEditable = activeEl && activeEl.nodeType === 1 && (activeEl.isContentEditable === true || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') ? activeEl : null;
          let shouldSchedule = false;
          let needForceScan = !healthyNow;
          for (const m of mutations || []) {
            const tgt = m?.target;
            if (activeEditable && tgt && (tgt === activeEditable || activeEditable.contains?.(tgt))) continue;
            if (isPluginOwned(tgt)) continue;
            if (healthyNow) {
              const elNode = tgt && tgt.nodeType === 1 ? tgt : tgt?.parentElement;
              if (elNode?.closest?.('[data-testid="conversation-view"]')) continue;
              // 挂载存活快速短路：锚点已连接且隐藏有效时，仅当新增节点含原生设置按钮才重新扫描
              const added = m?.addedNodes;
              if (added && added.length > 0) {
                for (let i = 0; i < added.length; i++) {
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
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    if (closeAnimTimer) { clearTimeout(closeAnimTimer); closeAnimTimer = null; }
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
    try { resizeObserver?.disconnect?.(); } catch { }
    resizeObserver = null;
    observedParentEl = null;
    try { sidebarStateObserver?.disconnect?.(); } catch { }
    sidebarStateObserver = null;
    observedSidebarToggleEl = null;
    observedSidebarSheetEl = null;
    observedPeekSurfaceEl = null;
    if (outsideClickHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('click', outsideClickHandler, true); } catch { }
      outsideClickHandler = null;
    }
    if (visibilityChangeHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('visibilitychange', visibilityChangeHandler); } catch { }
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
    mountedOk = false;
  }

  return {
    start,
    dispose,
    syncMount,
    scheduleSync,
    syncTheme,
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
      hasVisibilityListener: Boolean(visibilityChangeHandler),
      hasSyncTimer: Boolean(syncTimer),
      pendingTimerCount: (syncTimer ? 1 : 0)
        + (closeAnimTimer ? 1 : 0)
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
