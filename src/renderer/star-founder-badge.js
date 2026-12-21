/**
 * Star 早期创始成员徽章与「创始流光金」专属主题前端模块 (src/renderer/star-founder-badge.js)
 *
 * 职责：
 * 1. 状态标准化与视图模型计算（未领取进度/剩余名额/离线无缓存零假数字、已领取创始金/早期成员编号）；
 * 2. 完整面板顶栏与精简右栏角落紧凑胶囊，点击左键区分跳仓库与原地展开极克制内联领取条/身份卡（零弹窗）；
 * 3. 设置页「外观与主题」内联领取卡片、可见锁定态主题入口与「← 返回上一处设置」双向跳转；
 * 4. 24K 鎏金黑金专属主题属性与纯 GPU 合成层（transform: translate3d + opacity）常驻流光扫掠，
 *    自动适配浅色香槟白金高对比模式并在 document.hidden / prefers-reduced-motion 下暂停动画。
 */
(function (rootScope) {
  'use strict';

  const STAR_BADGE_REPO_URL = 'https://github.com/elviscjn-cjn/antigravity-context-viewer';
  const STAR_BADGE_FOUNDER_LIMIT = 5000;
  const STAR_BADGE_LOCAL_KEY = 'ag_star_founder_badge_v1';
  const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

  const STAR_BADGE_DEFAULTS = Object.freeze({
    username: '',
    claimed: false,
    badgeNumber: null,
    tier: null,
    starredAt: null,
    claimedAt: null,
    founderThemeActive: false,
    hideCornerProgress: false,
    cachedStars: null,
    cachedAt: 0
  });

  const FALLBACK_EN_MAP = Object.freeze({
    'composerGlow.preset.foundersGold': '✦ Founders Gold',
    'composerGlow.preset.foundersGoldLocked': '✦ Founders Gold · Locked · First 5,000 Stars',
    'starBadge.corner.progress': '★ {stars} / {limit}',
    'starBadge.corner.remaining': '{rem} Founder Gold badges left',
    'starBadge.corner.remainingCompact': '★ {stars} · {rem} left',
    'starBadge.corner.distance': '{rem} away from {limit}',
    'starBadge.corner.overLimit': '★ {stars} · Claim Early Badge',
    'starBadge.corner.offline': '★ GitHub · Early Badge',
    'starBadge.corner.claimBtn': 'Claim',
    'starBadge.badge.founder': '✦ Founder #{num}',
    'starBadge.badge.early': '◈ Early Member #{num}',
    'starBadge.card.title': 'Early Member Badge & Exclusive Theme',
    'starBadge.card.subtitle': 'Star on GitHub to claim a permanent numbered badge and unlock the Founders Gold theme while every existing feature stays free',
    'starBadge.card.usernamePlaceholder': 'Enter your GitHub username',
    'starBadge.card.usernameLabel': 'GitHub Username',
    'starBadge.card.openRepo': 'Star on GitHub',
    'starBadge.card.verifyClaim': 'Verify & Claim',
    'starBadge.card.reverify': 'Re-verify',
    'starBadge.card.verifying': 'Verifying Star status…',
    'starBadge.card.switchUser': 'Switch Username',
    'starBadge.card.backToPrev': '← Back to previous setting',
    'starBadge.card.themeSwitchTitle': 'Enable Founders Gold Theme',
    'starBadge.card.themeSwitchDesc': 'Applies 24K gilded accents with GPU-composited gold shimmer and unlocks the Founders Gold input glow preset',
    'starBadge.card.unlockedStatus': 'Permanently locked badge #{num} · Founders Gold theme unlocked',
    'starBadge.card.boundAccount': 'Linked @{user}',
    'starBadge.theme.optionLocked': '✦ Founders Gold · Locked · First 5,000 Stars',
    'starBadge.theme.optionUnlocked': '✦ Founders Gold',
    'starBadge.theme.rowTitle': 'Founders Gold Exclusive Look',
    'starBadge.theme.rowDescLocked': 'Exclusive gilded theme for the first 5,000 stargazers, click to claim below',
    'starBadge.theme.rowDescUnlocked': 'Unlocked 24K gilded shimmer accents and high-contrast gold finish, toggle anytime',
    'starBadge.status.notStarred': 'Star not detected yet, please click ★ Star at the top right of the repository and then re-verify',
    'starBadge.status.userNotFound': 'GitHub username not found, please check the spelling and try again',
    'starBadge.status.invalidUsername': 'Enter a valid GitHub username using letters, numbers, or single hyphens',
    'starBadge.status.rateLimited': 'GitHub public API rate limit reached, please try again shortly',
    'starBadge.status.networkError': 'Unable to reach GitHub right now, please check your connection and try again',
    'starBadge.status.claimedSuccess': 'Claimed successfully, your permanent badge number is #{num}',
    'starBadge.status.alreadyClaimed': 'Synced your permanently locked badge #{num}',
    'starBadge.inline.close': 'Close',
    'starBadge.inline.privacyNote': 'No OAuth needed, username stays local and uses public read-only API'
  });

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function tr(tFn, key, params) {
    if (typeof tFn === 'function') {
      try {
        const res = tFn(key, params);
        if (typeof res === 'string' && res && res !== key) return res;
      } catch { }
    }
    return formatParams(FALLBACK_EN_MAP[key] || key, params);
  }

  function formatInt(val, locale = 'en-US') {
    const n = Number(val);
    if (!Number.isFinite(n)) return '';
    try {
      return Math.round(n).toLocaleString(locale || 'en-US');
    } catch {
      return String(Math.round(n));
    }
  }

  function isValidGithubUsername(raw) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    return Boolean(s && s.length <= 39 && GITHUB_USERNAME_RE.test(s));
  }

  /**
   * 净化 Star 徽章前端状态。未领取态强制禁用 founderThemeActive。
   */
  function normalizeStarBadgeState(raw) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const usernameRaw = typeof src.username === 'string' ? src.username.trim() : '';
    const username = isValidGithubUsername(usernameRaw) ? usernameRaw : '';
    const numRaw = src.badgeNumber === null || src.badgeNumber === undefined || src.badgeNumber === ''
      ? null
      : Number(src.badgeNumber);
    const validNum = Number.isInteger(numRaw) && numRaw >= 1 ? numRaw : null;
    const claimed = src.claimed === true && Boolean(username) && validNum !== null;
    const badgeNumber = claimed ? validNum : null;
    const tier = claimed
      ? ((src.tier === 'founder' || src.tier === 'early')
        ? src.tier
        : (badgeNumber <= STAR_BADGE_FOUNDER_LIMIT ? 'founder' : 'early'))
      : null;
    const starsRaw = src.cachedStars === null || src.cachedStars === undefined || src.cachedStars === ''
      ? null
      : Number(src.cachedStars);
    const cachedStars = Number.isInteger(starsRaw) && starsRaw >= 0 ? starsRaw : null;
    const cachedAtRaw = Number(src.cachedAt);
    const cachedAt = (cachedStars !== null && Number.isFinite(cachedAtRaw) && cachedAtRaw > 0)
      ? Math.floor(cachedAtRaw)
      : 0;
    return {
      username,
      claimed,
      badgeNumber,
      tier,
      starredAt: claimed && typeof src.starredAt === 'string' ? src.starredAt : null,
      claimedAt: claimed && typeof src.claimedAt === 'string' ? src.claimedAt : null,
      founderThemeActive: claimed && src.founderThemeActive === true,
      hideCornerProgress: src.hideCornerProgress === true,
      cachedStars,
      cachedAt
    };
  }

  function isFounderGoldThemeActive(badge) {
    const norm = normalizeStarBadgeState(badge);
    return Boolean(norm.claimed && norm.founderThemeActive);
  }

  /**
   * 构造面板角落紧凑徽章与设置页卡片所需的完整视图模型。
   * 离线无缓存时绝不返回假数字（hasNumericCount = false）。
   */
  function buildStarBadgeViewModel(rawBadge, opts = {}) {
    const badge = normalizeStarBadgeState(rawBadge);
    const tFn = opts.t;
    const locale = opts.locale || 'en-US';
    const limitStr = formatInt(STAR_BADGE_FOUNDER_LIMIT, locale);

    if (badge.claimed) {
      const isFounder = badge.tier === 'founder';
      const badgeLabel = isFounder
        ? tr(tFn, 'starBadge.badge.founder', { num: badge.badgeNumber })
        : tr(tFn, 'starBadge.badge.early', { num: badge.badgeNumber });
      return {
        mode: 'claimed',
        tier: badge.tier,
        isFounder,
        badgeNumber: badge.badgeNumber,
        username: badge.username,
        founderThemeActive: badge.founderThemeActive,
        badgeLabel,
        unlockedText: tr(tFn, 'starBadge.card.unlockedStatus', { num: badge.badgeNumber }),
        boundAccountText: tr(tFn, 'starBadge.card.boundAccount', { user: badge.username }),
        hasNumericCount: badge.cachedStars !== null,
        totalStars: badge.cachedStars,
        remainingSlots: badge.cachedStars !== null ? Math.max(0, STAR_BADGE_FOUNDER_LIMIT - badge.cachedStars) : null,
        progressPct: badge.cachedStars !== null
          ? Math.min(100, Math.max(0, Math.round((badge.cachedStars / STAR_BADGE_FOUNDER_LIMIT) * 1000) / 10))
          : 0
      };
    }

    if (badge.cachedStars === null) {
      return {
        mode: 'unclaimed-offline',
        tier: null,
        isFounder: false,
        badgeNumber: null,
        username: badge.username,
        founderThemeActive: false,
        hasNumericCount: false,
        showProgress: false,
        totalStars: null,
        remainingSlots: null,
        progressPct: 0,
        starsLabel: tr(tFn, 'starBadge.corner.offline'),
        remainingText: '',
        compactText: tr(tFn, 'starBadge.corner.offline'),
        distanceText: '',
        claimBtnText: tr(tFn, 'starBadge.corner.claimBtn')
      };
    }

    const starsStr = formatInt(badge.cachedStars, locale);
    if (badge.cachedStars < STAR_BADGE_FOUNDER_LIMIT) {
      const rem = STAR_BADGE_FOUNDER_LIMIT - badge.cachedStars;
      const remStr = formatInt(rem, locale);
      const pct = Math.min(100, Math.max(0, Math.round((badge.cachedStars / STAR_BADGE_FOUNDER_LIMIT) * 1000) / 10));
      return {
        mode: 'unclaimed-progress',
        tier: null,
        isFounder: false,
        badgeNumber: null,
        username: badge.username,
        founderThemeActive: false,
        hasNumericCount: true,
        showProgress: true,
        totalStars: badge.cachedStars,
        remainingSlots: rem,
        progressPct: pct,
        starsLabel: tr(tFn, 'starBadge.corner.progress', { stars: starsStr, limit: limitStr }),
        remainingText: tr(tFn, 'starBadge.corner.remaining', { rem: remStr }),
        compactText: tr(tFn, 'starBadge.corner.remainingCompact', { stars: starsStr, rem: remStr }),
        distanceText: tr(tFn, 'starBadge.corner.distance', { limit: limitStr, rem: remStr }),
        claimBtnText: tr(tFn, 'starBadge.corner.claimBtn')
      };
    }

    return {
      mode: 'unclaimed-over-limit',
      tier: null,
      isFounder: false,
      badgeNumber: null,
      username: badge.username,
      founderThemeActive: false,
      hasNumericCount: true,
      showProgress: false,
      totalStars: badge.cachedStars,
      remainingSlots: 0,
      progressPct: 100,
      starsLabel: tr(tFn, 'starBadge.corner.overLimit', { stars: starsStr }),
      remainingText: '',
      compactText: tr(tFn, 'starBadge.corner.overLimit', { stars: starsStr }),
      distanceText: '',
      claimBtnText: tr(tFn, 'starBadge.corner.claimBtn')
    };
  }

  function mapVerifyReasonToMessage(result, tFn) {
    if (!result || typeof result !== 'object') {
      return tr(tFn, 'starBadge.status.networkError');
    }
    if (result.ok) {
      const num = result.badgeNumber || result.starBadge?.badgeNumber || '';
      return result.alreadyClaimed
        ? tr(tFn, 'starBadge.status.alreadyClaimed', { num })
        : tr(tFn, 'starBadge.status.claimedSuccess', { num });
    }
    switch (result.reason) {
      case 'not_starred': return tr(tFn, 'starBadge.status.notStarred');
      case 'user_not_found': return tr(tFn, 'starBadge.status.userNotFound');
      case 'invalid_username': return tr(tFn, 'starBadge.status.invalidUsername');
      case 'rate_limited': return tr(tFn, 'starBadge.status.rateLimited');
      default: return tr(tFn, 'starBadge.status.networkError');
    }
  }

  /**
   * 同步「创始流光金」专属主题属性到 Shadow Host、面板根节点、原生设置页与精简右栏。
   * 仅在 claimed && founderThemeActive 为真时挂载 `data-founder-gold-theme="true"`。
   */
  function applyFounderGoldThemeAttrs(targets, badge, opts = {}) {
    const active = isFounderGoldThemeActive(badge);
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const paused = Boolean(opts.paused !== undefined ? opts.paused : (doc && doc.hidden === true));
    const list = Array.isArray(targets) ? targets : [targets];

    for (const node of list) {
      if (!node || typeof node.setAttribute !== 'function') continue;
      try {
        if (active) {
          if (node.getAttribute('data-founder-gold-theme') !== 'true') {
            node.setAttribute('data-founder-gold-theme', 'true');
          }
          if (paused) {
            if (node.getAttribute('data-founder-gold-paused') !== 'true') {
              node.setAttribute('data-founder-gold-paused', 'true');
            }
          } else if (node.hasAttribute?.('data-founder-gold-paused')) {
            node.removeAttribute('data-founder-gold-paused');
          }
        } else {
          if (node.hasAttribute?.('data-founder-gold-theme')) {
            node.removeAttribute('data-founder-gold-theme');
          }
          if (node.hasAttribute?.('data-founder-gold-paused')) {
            node.removeAttribute('data-founder-gold-paused');
          }
        }
      } catch { }
    }
    return active;
  }

  /**
   * 返回「创始流光金」专属主题与徽章胶囊、设置页卡片的完整 CSS（支持 Shadow DOM、设置页与精简右栏）。
   * 所有动画严格限于伪元素 `transform: translate3d(...)` + `opacity` 纯 GPU 合成层，
   * 在 `data-founder-gold-paused="true"` 或 `prefers-reduced-motion: reduce` 时自动停帧。
   */
  function buildStarBadgeCss() {
    return `
/* === Star 早期创始成员徽章与创始流光金专属主题 === */
@keyframes agFounderGoldSweep {
  0%   { transform: translate3d(-120%, 0, 0) skewX(-22deg); opacity: 0; }
  12%  { opacity: 0.42; }
  42%  { opacity: 0.56; }
  58%  { transform: translate3d(240%, 0, 0) skewX(-22deg); opacity: 0; }
  100% { transform: translate3d(240%, 0, 0) skewX(-22deg); opacity: 0; }
}

@keyframes agFounderBadgeSheen {
  0%   { transform: translate3d(-135%, 0, 0) skewX(-20deg); opacity: 0; }
  20%  { opacity: 0.52; }
  45%  { transform: translate3d(210%, 0, 0) skewX(-20deg); opacity: 0; }
  100% { transform: translate3d(210%, 0, 0) skewX(-20deg); opacity: 0; }
}

/* 顶栏紧凑胶囊 */
.ag-star-corner-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid rgba(245, 196, 81, 0.28);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.11), rgba(212, 155, 42, 0.05));
  color: #f3cf7a;
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  max-width: 280px;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.ag-star-corner-pill:hover {
  border-color: rgba(245, 196, 81, 0.56);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.18), rgba(212, 155, 42, 0.1));
}

.ag-star-corner-pill.is-early {
  border-color: rgba(125, 211, 252, 0.34);
  background: linear-gradient(135deg, rgba(125, 211, 252, 0.12), rgba(148, 163, 184, 0.07));
  color: #bfe9ff;
}

.ag-star-corner-pill.is-founder {
  border-color: rgba(245, 196, 81, 0.54);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.2), rgba(168, 107, 20, 0.12));
  color: #ffe39e;
  font-weight: 540;
}

.ag-star-corner-pill.is-founder::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 44%;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 244, 210, 0.45), transparent);
  will-change: transform;
  animation: agFounderBadgeSheen 6.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.ag-star-corner-seg-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 2px 3px;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 6px;
}

.ag-star-corner-seg-btn:hover {
  background: rgba(255, 255, 255, 0.07);
}

.ag-star-corner-bar-wrap {
  display: inline-flex;
  align-items: center;
  width: 34px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
  flex-shrink: 0;
}

.ag-star-corner-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #c98a1c, #f5c451, #ffe59e);
  transition: width 0.25s ease;
}

.ag-star-corner-rem {
  font-size: 10.5px;
  opacity: 0.92;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ag-star-corner-rem-short {
  display: none;
}

@media (max-width: 560px) {
  .ag-star-corner-rem-full,
  .ag-star-corner-bar-wrap {
    display: none;
  }
  .ag-star-corner-rem-short {
    display: inline;
  }
}

/* 面板顶部极克制内联领取条 / 身份卡（绝无全屏弹窗） */
.ag-star-inline-bar {
  position: relative;
  margin: 6px 10px 4px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(245, 196, 81, 0.34);
  background: linear-gradient(145deg, rgba(24, 21, 16, 0.96), rgba(19, 19, 22, 0.98));
  color: #f4efe2;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
}

.ag-star-inline-bar[hidden] {
  display: none !important;
}

.ag-star-inline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ag-star-inline-title {
  font-weight: 540;
  color: #ffe39e;
  font-size: 12.5px;
}

.ag-star-inline-close {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  border-radius: 6px;
  font-size: 11px;
  padding: 2px 8px;
  cursor: pointer;
}

.ag-star-inline-form {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ag-star-input {
  flex: 1 1 150px;
  min-width: 120px;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid rgba(245, 196, 81, 0.3);
  background: rgba(0, 0, 0, 0.28);
  color: inherit;
  font-size: 12px;
  outline: none;
}

.ag-star-input:focus {
  border-color: #f5c451;
  box-shadow: 0 0 0 2px rgba(245, 196, 81, 0.22);
}

.ag-star-btn {
  appearance: none;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.ag-star-btn:hover:not(:disabled) {
  border-color: rgba(245, 196, 81, 0.45);
  background: rgba(245, 196, 81, 0.14);
}

.ag-star-btn.is-gold {
  border-color: rgba(245, 196, 81, 0.65);
  background: linear-gradient(135deg, #d89b2b, #f5c451);
  color: #1c1507;
  font-weight: 540;
}

.ag-star-btn.is-gold:hover:not(:disabled) {
  filter: brightness(1.06);
}

.ag-star-btn:disabled {
  opacity: 0.56;
  cursor: wait;
}

.ag-star-inline-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  opacity: 0.86;
  flex-wrap: wrap;
}

.ag-star-progress-track {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}

.ag-star-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #b87a16, #f5c451, #ffe8a8);
  transition: width 0.28s ease;
}

.ag-star-status-msg {
  font-size: 11.5px;
  line-height: 1.45;
  padding: 5px 8px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.05);
}

.ag-star-status-msg[hidden] {
  display: none !important;
}

.ag-star-status-msg.is-ok {
  color: #ffe39e;
  border: 1px solid rgba(245, 196, 81, 0.36);
  background: rgba(245, 196, 81, 0.12);
}

.ag-star-status-msg.is-warn {
  color: #fcd34d;
  border: 1px solid rgba(251, 191, 36, 0.3);
  background: rgba(251, 191, 36, 0.08);
}

/* 设置页内联卡片与可见锁定主题行 */
.ag-star-settings-card {
  position: relative;
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid rgba(245, 196, 81, 0.32);
  background: linear-gradient(155deg, rgba(245, 196, 81, 0.08), rgba(20, 20, 24, 0.4));
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.ag-star-settings-card.is-highlight-pulse {
  box-shadow: 0 0 0 2px rgba(245, 196, 81, 0.65);
}

.ag-star-back-btn {
  align-self: flex-start;
  appearance: none;
  border: 1px solid rgba(245, 196, 81, 0.45);
  background: rgba(245, 196, 81, 0.14);
  color: #ffe39e;
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 11.5px;
  font-weight: 540;
  cursor: pointer;
}

.ag-star-back-btn[hidden] {
  display: none !important;
}

.ag-star-plaque {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-radius: 10px;
  border: 1px solid rgba(245, 196, 81, 0.56);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.24), rgba(168, 107, 20, 0.14));
  color: #ffe8ad;
  font-size: 13.5px;
  font-weight: 550;
  letter-spacing: 0.02em;
  overflow: hidden;
  align-self: flex-start;
}

.ag-star-plaque.is-early {
  border-color: rgba(125, 211, 252, 0.46);
  background: linear-gradient(135deg, rgba(125, 211, 252, 0.18), rgba(148, 163, 184, 0.1));
  color: #d6f1ff;
}

.ag-star-plaque.is-founder::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 40%;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 248, 220, 0.42), transparent);
  will-change: transform;
  animation: agFounderBadgeSheen 6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.ag-star-locked-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 8px;
  border: 1px dashed rgba(245, 196, 81, 0.52);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.12), rgba(168, 107, 20, 0.06));
  color: #f3cf7a;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.ag-star-locked-chip:hover {
  border-style: solid;
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.2), rgba(168, 107, 20, 0.12));
}

.ag-cg-preset-founders-locked {
  border-style: dashed !important;
  color: #f3cf7a !important;
}

/* 精简右栏页脚微胶囊 */
.ag-cp-star-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  margin-left: auto;
}

.ag-cp-star-pill {
  height: 21px;
  padding: 0 6px;
  font-size: 10.5px;
  max-width: 195px;
}

/* === 创始流光金 (Founders Gold) 专属外观主题 === */
:host([data-founder-gold-theme="true"]),
[data-founder-gold-theme="true"] {
  --ag-founder-gold-border: rgba(245, 196, 81, 0.40);
  --ag-founder-gold-border-soft: rgba(245, 196, 81, 0.24);
  --ag-founder-gold-accent: #f5c451;
  --ag-founder-gold-text: #ffe4a1;
  --ag-founder-gold-glow: rgba(245, 196, 81, 0.16);
}

:host([data-founder-gold-theme="true"]) #panel,
#panel[data-founder-gold-theme="true"] {
  border-color: var(--ag-founder-gold-border) !important;
  box-shadow: 0 0 0 1px rgba(245, 196, 81, 0.22), 0 12px 34px rgba(0, 0, 0, 0.45), 0 0 26px rgba(212, 155, 42, 0.12) !important;
}

:host([data-founder-gold-theme="true"]) .panel-header-bar,
[data-founder-gold-theme="true"] .panel-header-bar {
  position: relative;
  overflow: hidden;
  border-bottom-color: var(--ag-founder-gold-border-soft) !important;
  background-image: linear-gradient(135deg, rgba(245, 196, 81, 0.10) 0%, rgba(24, 21, 15, 0.04) 55%, rgba(212, 155, 42, 0.08) 100%) !important;
}

:host([data-founder-gold-theme="true"]) .panel-header-bar::after,
[data-founder-gold-theme="true"] .panel-header-bar::after,
:host([data-founder-gold-theme="true"]) .ag-ns-card::after,
[data-founder-gold-theme="true"] .ag-ns-card::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 34%;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 232, 168, 0.16), transparent);
  will-change: transform;
  animation: agFounderGoldSweep 7.6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

:host([data-founder-gold-theme="true"]) .ag-ns-card,
[data-founder-gold-theme="true"] .ag-ns-card,
[data-founder-gold-theme="true"] .ag-cp-part-top,
[data-founder-gold-theme="true"] .ag-cp-part-bottom {
  position: relative;
  overflow: hidden;
  border-color: var(--ag-founder-gold-border-soft) !important;
}

:host([data-founder-gold-theme="true"]) .ag-ns-seg-btn.is-active,
[data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active {
  border-color: rgba(245, 196, 81, 0.45);
  color: #ffe4a1;
}

/* 浅色宿主高对比香槟白金适配 */
:host([data-theme="light"]) .ag-star-corner-pill,
:host([data-panel-tone="light"]) .ag-star-corner-pill,
[data-theme="light"] .ag-star-corner-pill,
[data-ag-theme="light"] .ag-star-corner-pill {
  border-color: rgba(161, 108, 12, 0.36);
  background: linear-gradient(135deg, rgba(217, 158, 36, 0.14), rgba(255, 248, 224, 0.88));
  color: #6b4706;
}

:host([data-theme="light"]) .ag-star-corner-pill.is-early,
:host([data-panel-tone="light"]) .ag-star-corner-pill.is-early,
[data-theme="light"] .ag-star-corner-pill.is-early,
[data-ag-theme="light"] .ag-star-corner-pill.is-early {
  border-color: rgba(14, 116, 144, 0.36);
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.14), rgba(240, 249, 255, 0.92));
  color: #0c4a6e;
}

:host([data-theme="light"]) .ag-star-inline-bar,
:host([data-panel-tone="light"]) .ag-star-inline-bar,
[data-theme="light"] .ag-star-inline-bar,
[data-ag-theme="light"] .ag-star-inline-bar {
  border-color: rgba(161, 108, 12, 0.38);
  background: linear-gradient(145deg, #fffdf6, #f9f3e3);
  color: #362506;
}

:host([data-theme="light"]) .ag-star-inline-title,
:host([data-panel-tone="light"]) .ag-star-inline-title,
[data-theme="light"] .ag-star-inline-title,
[data-ag-theme="light"] .ag-star-inline-title {
  color: #7c5006;
}

:host([data-theme="light"]) .ag-star-input,
:host([data-panel-tone="light"]) .ag-star-input,
[data-theme="light"] .ag-star-input,
[data-ag-theme="light"] .ag-star-input {
  background: #ffffff;
  border-color: rgba(161, 108, 12, 0.36);
  color: #261a05;
}

:host([data-theme="light"]) .ag-star-settings-card,
:host([data-panel-tone="light"]) .ag-star-settings-card,
[data-theme="light"] .ag-star-settings-card {
  border-color: rgba(161, 108, 12, 0.36);
  background: linear-gradient(155deg, rgba(245, 196, 81, 0.16), rgba(255, 250, 236, 0.92));
  color: #2f2005;
}

:host([data-theme="light"]) .ag-star-plaque,
:host([data-panel-tone="light"]) .ag-star-plaque,
[data-theme="light"] .ag-star-plaque {
  border-color: rgba(161, 108, 12, 0.5);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.34), rgba(255, 244, 210, 0.95));
  color: #5c3b04;
}

:host([data-theme="light"]) .ag-star-locked-chip,
:host([data-panel-tone="light"]) .ag-star-locked-chip,
[data-theme="light"] .ag-star-locked-chip,
:host([data-theme="light"]) .ag-star-back-btn,
[data-theme="light"] .ag-star-back-btn,
:host([data-theme="light"]) .ag-cg-preset-founders-locked,
[data-theme="light"] .ag-cg-preset-founders-locked {
  color: #754b06 !important;
  border-color: rgba(161, 108, 12, 0.48) !important;
  background: rgba(245, 196, 81, 0.18);
}

:host([data-theme="light"]) .ag-star-status-msg.is-ok,
[data-theme="light"] .ag-star-status-msg.is-ok {
  color: #6b4706;
  background: rgba(245, 196, 81, 0.2);
}

:host([data-theme="light"]) .ag-star-status-msg.is-warn,
[data-theme="light"] .ag-star-status-msg.is-warn {
  color: #854d0e;
  background: rgba(251, 191, 36, 0.16);
}

:host([data-theme="light"][data-founder-gold-theme="true"]),
:host([data-panel-tone="light"][data-founder-gold-theme="true"]),
[data-theme="light"][data-founder-gold-theme="true"],
[data-ag-theme="light"][data-founder-gold-theme="true"] {
  --ag-founder-gold-border: rgba(161, 108, 12, 0.44);
  --ag-founder-gold-border-soft: rgba(161, 108, 12, 0.28);
  --ag-founder-gold-accent: #b87a16;
  --ag-founder-gold-text: #6b4706;
}

:host([data-theme="light"][data-founder-gold-theme="true"]) .panel-header-bar::after,
[data-theme="light"][data-founder-gold-theme="true"] .panel-header-bar::after,
:host([data-theme="light"][data-founder-gold-theme="true"]) .ag-ns-card::after,
[data-theme="light"][data-founder-gold-theme="true"] .ag-ns-card::after {
  background: linear-gradient(90deg, transparent, rgba(212, 155, 42, 0.18), transparent);
}

/* 后台不可见与减弱动效时零 CPU 消耗暂停动画 */
[data-founder-gold-paused="true"] .panel-header-bar::after,
[data-founder-gold-paused="true"] .ag-ns-card::after,
[data-founder-gold-paused="true"] .ag-star-corner-pill.is-founder::after,
[data-founder-gold-paused="true"] .ag-star-plaque.is-founder::after,
:host([data-founder-gold-paused="true"]) .panel-header-bar::after,
:host([data-founder-gold-paused="true"]) .ag-ns-card::after,
:host([data-founder-gold-paused="true"]) .ag-star-corner-pill.is-founder::after,
:host([data-founder-gold-paused="true"]) .ag-star-plaque.is-founder::after {
  animation-play-state: paused !important;
}

@media (prefers-reduced-motion: reduce) {
  .panel-header-bar::after,
  .ag-ns-card::after,
  .ag-star-corner-pill.is-founder::after,
  .ag-star-plaque.is-founder::after {
    animation: none !important;
    opacity: 0 !important;
  }
}
`;
  }

  /**
   * 构造设置页主题列表中紧邻主题切换器的「创始流光金专属外观」行 HTML。
   */
  function buildFounderThemeRowHtml() {
    return `
      <div id="ag-ns-row-founder-gold-theme" class="ag-ns-row" data-star-badge-theme-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-founderGoldTheme" class="ag-ns-row-title" data-i18n="starBadge.theme.rowTitle">Founders Gold Exclusive Look</div>
          <div id="ag-ns-desc-founderGoldTheme" class="ag-ns-row-desc" data-i18n="starBadge.theme.rowDescLocked">Exclusive gilded theme for the first 5,000 stargazers, click to claim below</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-founder-theme-locked" class="ag-star-locked-chip" data-star-action="jumpToClaim" data-i18n="starBadge.theme.optionLocked">✦ Founders Gold · Locked · First 5,000 Stars</button>
          <button type="button" id="ag-ns-sw-founderGoldTheme" class="ag-ns-switch" role="switch" aria-checked="false" aria-labelledby="ag-ns-title-founderGoldTheme" aria-describedby="ag-ns-desc-founderGoldTheme" data-star-action="toggleTheme" hidden></button>
        </div>
      </div>`;
  }

  /**
   * 构造设置页「外观与主题」内联卡片 HTML。
   */
  function buildStarBadgeSettingsCardHtml() {
    return `
    <div id="ag-ns-star-badge-card" class="ag-star-settings-card" data-star-badge-card="true">
      <button type="button" id="ag-star-btn-back-prev" class="ag-star-back-btn" data-star-action="backPrev" data-i18n="starBadge.card.backToPrev" hidden>← Back to previous setting</button>
      <div class="ag-star-inline-head">
        <div class="ag-ns-row-text">
          <div id="ag-star-card-title" class="ag-ns-row-title" data-i18n="starBadge.card.title">Early Member Badge &amp; Exclusive Theme</div>
          <div id="ag-star-card-subtitle" class="ag-ns-row-desc" data-i18n="starBadge.card.subtitle">Star on GitHub to claim a permanent numbered badge and unlock the Founders Gold theme while every existing feature stays free</div>
        </div>
      </div>

      <div id="ag-star-unclaimed-box">
        <div id="ag-star-progress-block" hidden>
          <div class="ag-star-inline-meta">
            <span id="ag-star-progress-stars"></span>
            <span id="ag-star-progress-rem"></span>
          </div>
          <div class="ag-star-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="ag-star-progress-track">
            <div id="ag-star-progress-fill" class="ag-star-progress-fill" style="width:0%"></div>
          </div>
          <div id="ag-star-progress-dist" class="ag-ns-row-desc" style="margin-top:4px"></div>
        </div>

        <div class="ag-star-inline-form" style="margin-top:8px">
          <input type="text" id="ag-star-username-input" class="ag-star-input" autocomplete="off" spellcheck="false"
            data-i18n-placeholder="starBadge.card.usernamePlaceholder"
            data-i18n-aria="starBadge.card.usernameLabel"
            placeholder="Enter your GitHub username" aria-label="GitHub Username" />
          <button type="button" id="ag-star-btn-open-repo" class="ag-star-btn" data-star-action="openRepo" data-i18n="starBadge.card.openRepo">Star on GitHub</button>
          <button type="button" id="ag-star-btn-verify" class="ag-star-btn is-gold" data-star-action="verify" data-i18n="starBadge.card.verifyClaim">Verify &amp; Claim</button>
        </div>
        <div id="ag-star-privacy-note" class="ag-ns-row-desc" style="margin-top:6px" data-i18n="starBadge.inline.privacyNote">No OAuth needed, username stays local and uses public read-only API</div>
      </div>

      <div id="ag-star-claimed-box" hidden>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div id="ag-star-plaque" class="ag-star-plaque is-founder">✦ Founder #1</div>
          <span id="ag-star-bound-user" class="ag-ns-row-desc"></span>
        </div>
        <div id="ag-star-unlocked-summary" class="ag-ns-row-desc" style="margin-top:6px"></div>

        <div class="ag-ns-row" style="padding:10px 0 6px;border-top:1px solid rgba(255,255,255,0.08);margin-top:8px">
          <div class="ag-ns-row-text">
            <div id="ag-star-theme-title" class="ag-ns-row-title" data-i18n="starBadge.card.themeSwitchTitle">Enable Founders Gold Theme</div>
            <div id="ag-star-theme-desc" class="ag-ns-row-desc" data-i18n="starBadge.card.themeSwitchDesc">Applies 24K gilded accents with GPU-composited gold shimmer and unlocks the Founders Gold input glow preset</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-star-card-sw-theme" class="ag-ns-switch" role="switch" aria-checked="false" aria-labelledby="ag-star-theme-title" aria-describedby="ag-star-theme-desc" data-star-action="toggleTheme"></button>
          </div>
        </div>

        <div class="ag-star-inline-form" style="margin-top:6px">
          <button type="button" id="ag-star-btn-claimed-repo" class="ag-star-btn" data-star-action="openRepo" data-i18n="starBadge.card.openRepo">Star on GitHub</button>
          <button type="button" id="ag-star-btn-switch-user" class="ag-star-btn" data-star-action="toggleSwitchUser" data-i18n="starBadge.card.switchUser">Switch Username</button>
        </div>

        <div id="ag-star-rebind-row" class="ag-star-inline-form" style="margin-top:8px" hidden>
          <input type="text" id="ag-star-rebind-input" class="ag-star-input" autocomplete="off" spellcheck="false"
            data-i18n-placeholder="starBadge.card.usernamePlaceholder"
            data-i18n-aria="starBadge.card.usernameLabel"
            placeholder="Enter your GitHub username" aria-label="GitHub Username" />
          <button type="button" id="ag-star-btn-rebind-verify" class="ag-star-btn is-gold" data-star-action="verifyRebind" data-i18n="starBadge.card.reverify">Re-verify</button>
        </div>
      </div>

      <div id="ag-star-status-msg" class="ag-star-status-msg" role="status" aria-live="polite" hidden></div>
    </div>`;
  }

  function byId(root, id) {
    if (!root || !id) return null;
    if (typeof root.getElementById === 'function') {
      const n = root.getElementById(id);
      if (n) return n;
    }
    if (typeof root.querySelector === 'function') {
      return root.querySelector('#' + id);
    }
    return null;
  }

  /**
   * 绑定设置页「创始流光金」锁定入口与内联领取卡片事件。
   */
  function initStarBadgeSettings(root, callbacks = {}) {
    if (!root) return;
    const card = byId(root, 'ag-ns-star-badge-card');
    if (!card || card.__agStarBadgeBound) return;
    card.__agStarBadgeBound = true;

    const lockedBtn = byId(root, 'ag-ns-btn-founder-theme-locked');
    const rowThemeSw = byId(root, 'ag-ns-sw-founderGoldTheme');
    const cardThemeSw = byId(root, 'ag-star-card-sw-theme');
    const backBtn = byId(root, 'ag-star-btn-back-prev');
    const openRepoBtn = byId(root, 'ag-star-btn-open-repo');
    const claimedRepoBtn = byId(root, 'ag-star-btn-claimed-repo');
    const verifyBtn = byId(root, 'ag-star-btn-verify');
    const usernameInput = byId(root, 'ag-star-username-input');
    const switchUserBtn = byId(root, 'ag-star-btn-switch-user');
    const rebindRow = byId(root, 'ag-star-rebind-row');
    const rebindInput = byId(root, 'ag-star-rebind-input');
    const rebindVerifyBtn = byId(root, 'ag-star-btn-rebind-verify');

    const triggerVerify = (inputEl) => {
      const uname = String(inputEl?.value || '').trim();
      if (typeof callbacks.onVerify === 'function') {
        callbacks.onVerify({ username: uname });
      }
    };

    const triggerThemeToggle = () => {
      if (typeof callbacks.onToggleTheme === 'function') {
        callbacks.onToggleTheme();
      }
    };

    lockedBtn?.addEventListener?.('click', () => {
      if (typeof callbacks.onJumpToClaim === 'function') {
        callbacks.onJumpToClaim({ from: 'appearance-theme' });
      }
    });
    rowThemeSw?.addEventListener?.('click', triggerThemeToggle);
    cardThemeSw?.addEventListener?.('click', triggerThemeToggle);
    backBtn?.addEventListener?.('click', () => {
      if (typeof callbacks.onBackToPrevious === 'function') {
        callbacks.onBackToPrevious();
      }
    });
    openRepoBtn?.addEventListener?.('click', () => callbacks.onOpenRepo?.());
    claimedRepoBtn?.addEventListener?.('click', () => callbacks.onOpenRepo?.());
    verifyBtn?.addEventListener?.('click', () => triggerVerify(usernameInput));
    usernameInput?.addEventListener?.('keydown', (e) => {
      if (e && e.key === 'Enter') {
        e.preventDefault?.();
        triggerVerify(usernameInput);
      }
    });
    switchUserBtn?.addEventListener?.('click', () => {
      if (rebindRow) {
        rebindRow.hidden = !rebindRow.hidden;
        if (!rebindRow.hidden) {
          try { rebindInput?.focus?.(); } catch { }
        }
      }
    });
    rebindVerifyBtn?.addEventListener?.('click', () => triggerVerify(rebindInput));
    rebindInput?.addEventListener?.('keydown', (e) => {
      if (e && e.key === 'Enter') {
        e.preventDefault?.();
        triggerVerify(rebindInput);
      }
    });
  }

  /**
   * 增量同步设置页外观卡片与主题锁定态渲染。
   */
  function renderStarBadgeSettings(root, rawBadge, opts = {}) {
    if (!root) return;
    const badge = normalizeStarBadgeState(rawBadge);
    const tFn = opts.t;
    const locale = opts.locale || 'en-US';
    const vm = buildStarBadgeViewModel(badge, { t: tFn, locale });
    const busy = Boolean(opts.busy);
    const statusMessage = typeof opts.statusMessage === 'string' ? opts.statusMessage : '';
    const statusTone = opts.statusTone === 'ok' ? 'ok' : (opts.statusTone === 'warn' ? 'warn' : '');
    const returnSource = opts.returnSource || null;

    // 1. 主题行锁定态 vs 解锁开关
    const lockedBtn = byId(root, 'ag-ns-btn-founder-theme-locked');
    const rowThemeSw = byId(root, 'ag-ns-sw-founderGoldTheme');
    const rowThemeDesc = byId(root, 'ag-ns-desc-founderGoldTheme');
    if (lockedBtn) {
      lockedBtn.hidden = badge.claimed;
      lockedBtn.textContent = tr(tFn, 'starBadge.theme.optionLocked');
    }
    if (rowThemeSw) {
      rowThemeSw.hidden = !badge.claimed;
      rowThemeSw.setAttribute('aria-checked', badge.founderThemeActive ? 'true' : 'false');
      rowThemeSw.classList?.toggle?.('is-on', badge.founderThemeActive);
    }
    if (rowThemeDesc) {
      rowThemeDesc.textContent = badge.claimed
        ? tr(tFn, 'starBadge.theme.rowDescUnlocked')
        : tr(tFn, 'starBadge.theme.rowDescLocked');
    }

    // 2. 返回上一处设置按钮（严格满足“跳转有返回”）
    const backBtn = byId(root, 'ag-star-btn-back-prev');
    if (backBtn) {
      backBtn.hidden = !returnSource;
      backBtn.textContent = tr(tFn, 'starBadge.card.backToPrev');
    }

    // 3. 未领取区 vs 已领取铭牌区
    const unclaimedBox = byId(root, 'ag-star-unclaimed-box');
    const claimedBox = byId(root, 'ag-star-claimed-box');
    if (unclaimedBox) unclaimedBox.hidden = badge.claimed;
    if (claimedBox) claimedBox.hidden = !badge.claimed;

    if (!badge.claimed) {
      const progBlock = byId(root, 'ag-star-progress-block');
      const progStars = byId(root, 'ag-star-progress-stars');
      const progRem = byId(root, 'ag-star-progress-rem');
      const progTrack = byId(root, 'ag-star-progress-track');
      const progFill = byId(root, 'ag-star-progress-fill');
      const progDist = byId(root, 'ag-star-progress-dist');

      if (progBlock) progBlock.hidden = !vm.showProgress;
      if (vm.showProgress) {
        if (progStars) progStars.textContent = vm.starsLabel;
        if (progRem) progRem.textContent = vm.remainingText;
        if (progTrack) progTrack.setAttribute('aria-valuenow', String(Math.round(vm.progressPct)));
        if (progFill && progFill.style) progFill.style.width = `${vm.progressPct}%`;
        if (progDist) progDist.textContent = vm.distanceText;
      }

      const usernameInput = byId(root, 'ag-star-username-input');
      if (usernameInput && root.activeElement !== usernameInput && badge.username && !usernameInput.value) {
        usernameInput.value = badge.username;
      }
      const verifyBtn = byId(root, 'ag-star-btn-verify');
      if (verifyBtn) {
        verifyBtn.disabled = busy;
        verifyBtn.textContent = busy
          ? tr(tFn, 'starBadge.card.verifying')
          : (statusTone === 'warn' ? tr(tFn, 'starBadge.card.reverify') : tr(tFn, 'starBadge.card.verifyClaim'));
      }
    } else {
      const plaque = byId(root, 'ag-star-plaque');
      if (plaque) {
        plaque.textContent = vm.badgeLabel;
        plaque.classList?.toggle?.('is-founder', vm.isFounder);
        plaque.classList?.toggle?.('is-early', !vm.isFounder);
      }
      const boundEl = byId(root, 'ag-star-bound-user');
      if (boundEl) boundEl.textContent = vm.boundAccountText;
      const unlockedEl = byId(root, 'ag-star-unlocked-summary');
      if (unlockedEl) unlockedEl.textContent = vm.unlockedText;
      const cardSw = byId(root, 'ag-star-card-sw-theme');
      if (cardSw) {
        cardSw.setAttribute('aria-checked', badge.founderThemeActive ? 'true' : 'false');
        cardSw.classList?.toggle?.('is-on', badge.founderThemeActive);
      }
      const rebindVerifyBtn = byId(root, 'ag-star-btn-rebind-verify');
      if (rebindVerifyBtn) {
        rebindVerifyBtn.disabled = busy;
        rebindVerifyBtn.textContent = busy
          ? tr(tFn, 'starBadge.card.verifying')
          : tr(tFn, 'starBadge.card.reverify');
      }
    }

    const msgEl = byId(root, 'ag-star-status-msg');
    if (msgEl) {
      msgEl.hidden = !statusMessage;
      msgEl.textContent = statusMessage;
      msgEl.classList?.toggle?.('is-ok', statusTone === 'ok');
      msgEl.classList?.toggle?.('is-warn', statusTone === 'warn');
    }
  }

  /**
   * 聚焦并高亮设置页领取卡片与用户名输入框。
   */
  function focusStarBadgeClaimCard(root) {
    if (!root) return false;
    const card = byId(root, 'ag-ns-star-badge-card');
    const inp = byId(root, 'ag-star-username-input') || byId(root, 'ag-star-rebind-input');
    try { card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); } catch { }
    if (card?.classList) {
      card.classList.add('is-highlight-pulse');
      setTimeout(() => { try { card.classList.remove('is-highlight-pulse'); } catch { } }, 1600);
    }
    if (inp && typeof inp.focus === 'function') {
      try { inp.focus({ preventScroll: true }); } catch { try { inp.focus(); } catch { } }
      try { inp.select?.(); } catch { }
    }
    return Boolean(card);
  }

  /**
   * 在完整面板顶栏与顶部区域挂载紧凑徽章胶囊 + 极克制内联领取条/身份卡。
   */
  function createStarBadgePanelController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const shadow = opts.shadow || null;
    const getT = () => (typeof opts.t === 'function' ? opts.t : null);
    const getLocale = () => (typeof opts.getLocale === 'function' ? opts.getLocale() : 'en-US');

    let currentBadge = normalizeStarBadgeState(opts.initialBadge);
    let inlineOpen = false;
    let switchUserOpen = false;
    let busy = false;
    let statusMessage = '';
    let statusTone = '';
    let disposed = false;

    const resolveHeaderActions = () => {
      if (!shadow) return null;
      return shadow.querySelector?.('#panel .panel-header-actions') || null;
    };
    const resolveGithubBtn = () => {
      if (!shadow) return null;
      return shadow.getElementById?.('btn-github-repo') || shadow.querySelector?.('#btn-github-repo') || null;
    };
    const resolvePanelEl = () => {
      if (!shadow) return null;
      return shadow.getElementById?.('panel') || shadow.querySelector?.('#panel') || null;
    };

    let pillEl = null;
    let inlineBarEl = null;

    function ensureDom() {
      if (!doc || !shadow) return false;
      const actions = resolveHeaderActions();
      const panelEl = resolvePanelEl();
      if (!actions || !panelEl) return false;

      if (!pillEl) {
        pillEl = doc.createElement('div');
        pillEl.id = 'ag-star-corner-pill';
        pillEl.className = 'ag-star-corner-pill';
        pillEl.setAttribute('data-testid', 'ag-star-corner-pill');
        const ghBtn = resolveGithubBtn();
        if (ghBtn && ghBtn.parentElement === actions) {
          actions.insertBefore(pillEl, ghBtn);
        } else {
          actions.appendChild(pillEl);
        }
      }

      if (!inlineBarEl) {
        inlineBarEl = doc.createElement('div');
        inlineBarEl.id = 'ag-star-inline-bar';
        inlineBarEl.className = 'ag-star-inline-bar';
        inlineBarEl.setAttribute('data-testid', 'ag-star-inline-bar');
        inlineBarEl.hidden = true;
        const headerBar = panelEl.querySelector?.('.panel-header-bar');
        if (headerBar && headerBar.nextSibling) {
          panelEl.insertBefore(inlineBarEl, headerBar.nextSibling);
        } else {
          panelEl.appendChild(inlineBarEl);
        }
      }

      return true;
    }

    function renderPill() {
      if (!pillEl || !doc) return;
      const tFn = getT();
      const vm = buildStarBadgeViewModel(currentBadge, { t: tFn, locale: getLocale() });
      pillEl.classList.toggle('is-founder', vm.mode === 'claimed' && vm.isFounder);
      pillEl.classList.toggle('is-early', vm.mode === 'claimed' && !vm.isFounder);
      pillEl.innerHTML = '';

      if (vm.mode === 'claimed') {
        const badgeBtn = doc.createElement('button');
        badgeBtn.type = 'button';
        badgeBtn.className = 'ag-star-corner-seg-btn';
        badgeBtn.setAttribute('data-testid', 'ag-star-corner-badge-btn');
        badgeBtn.textContent = vm.badgeLabel;
        badgeBtn.title = vm.unlockedText;
        badgeBtn.addEventListener('click', (e) => {
          e.stopPropagation?.();
          inlineOpen = !inlineOpen;
          renderInlineBar();
        });
        pillEl.appendChild(badgeBtn);
        return;
      }

      // 未领取态：左半区点击直达 GitHub 仓库，右半区点击原地展开极克制内联领取条
      const starsBtn = doc.createElement('button');
      starsBtn.type = 'button';
      starsBtn.className = 'ag-star-corner-seg-btn';
      starsBtn.setAttribute('data-testid', 'ag-star-corner-stars-btn');
      starsBtn.textContent = vm.starsLabel;
      starsBtn.title = vm.distanceText || tr(tFn, 'starBadge.card.openRepo');
      starsBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        opts.onOpenRepo?.();
      });
      pillEl.appendChild(starsBtn);

      if (vm.showProgress) {
        const barWrap = doc.createElement('span');
        barWrap.className = 'ag-star-corner-bar-wrap';
        barWrap.setAttribute('aria-hidden', 'true');
        const barFill = doc.createElement('span');
        barFill.className = 'ag-star-corner-bar-fill';
        barFill.style.width = `${vm.progressPct}%`;
        barWrap.appendChild(barFill);
        pillEl.appendChild(barWrap);
      }

      const claimBtn = doc.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'ag-star-corner-seg-btn ag-star-corner-rem';
      claimBtn.setAttribute('data-testid', 'ag-star-corner-claim-btn');
      if (vm.showProgress) {
        const fullSpan = doc.createElement('span');
        fullSpan.className = 'ag-star-corner-rem-full';
        fullSpan.textContent = vm.remainingText;
        const shortSpan = doc.createElement('span');
        shortSpan.className = 'ag-star-corner-rem-short';
        shortSpan.textContent = vm.compactText;
        claimBtn.appendChild(fullSpan);
        claimBtn.appendChild(shortSpan);
        claimBtn.title = vm.distanceText;
      } else {
        claimBtn.textContent = vm.claimBtnText;
      }
      claimBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        inlineOpen = !inlineOpen;
        renderInlineBar();
      });
      pillEl.appendChild(claimBtn);
    }

    function renderInlineBar() {
      if (!inlineBarEl || !doc) return;
      inlineBarEl.hidden = !inlineOpen;
      if (!inlineOpen) return;

      const tFn = getT();
      const vm = buildStarBadgeViewModel(currentBadge, { t: tFn, locale: getLocale() });
      const prevInput = inlineBarEl.querySelector?.('input.ag-star-input');
      const preservedValue = prevInput ? String(prevInput.value || '') : (currentBadge.username || '');

      inlineBarEl.innerHTML = '';

      const head = doc.createElement('div');
      head.className = 'ag-star-inline-head';
      const title = doc.createElement('span');
      title.className = 'ag-star-inline-title';
      title.textContent = vm.mode === 'claimed' ? vm.badgeLabel : tr(tFn, 'starBadge.card.title');
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-star-inline-close';
      closeBtn.textContent = tr(tFn, 'starBadge.inline.close');
      closeBtn.addEventListener('click', () => {
        inlineOpen = false;
        renderInlineBar();
      });
      head.appendChild(title);
      head.appendChild(closeBtn);
      inlineBarEl.appendChild(head);

      if (vm.mode === 'claimed') {
        const meta = doc.createElement('div');
        meta.className = 'ag-star-inline-meta';
        const bound = doc.createElement('span');
        bound.textContent = vm.boundAccountText;
        const unlocked = doc.createElement('span');
        unlocked.textContent = vm.unlockedText;
        meta.appendChild(bound);
        meta.appendChild(unlocked);
        inlineBarEl.appendChild(meta);

        const actions = doc.createElement('div');
        actions.className = 'ag-star-inline-form';

        const themeBtn = doc.createElement('button');
        themeBtn.type = 'button';
        themeBtn.className = `ag-star-btn${currentBadge.founderThemeActive ? ' is-gold' : ''}`;
        themeBtn.setAttribute('data-testid', 'ag-star-inline-theme-toggle');
        themeBtn.setAttribute('aria-pressed', currentBadge.founderThemeActive ? 'true' : 'false');
        themeBtn.textContent = tr(tFn, 'starBadge.card.themeSwitchTitle');
        themeBtn.addEventListener('click', () => opts.onToggleTheme?.());
        actions.appendChild(themeBtn);

        const repoBtn = doc.createElement('button');
        repoBtn.type = 'button';
        repoBtn.className = 'ag-star-btn';
        repoBtn.textContent = tr(tFn, 'starBadge.card.openRepo');
        repoBtn.addEventListener('click', () => opts.onOpenRepo?.());
        actions.appendChild(repoBtn);

        const swUserBtn = doc.createElement('button');
        swUserBtn.type = 'button';
        swUserBtn.className = 'ag-star-btn';
        swUserBtn.textContent = tr(tFn, 'starBadge.card.switchUser');
        swUserBtn.addEventListener('click', () => {
          switchUserOpen = !switchUserOpen;
          renderInlineBar();
        });
        actions.appendChild(swUserBtn);
        inlineBarEl.appendChild(actions);

        if (switchUserOpen) {
          const form = doc.createElement('div');
          form.className = 'ag-star-inline-form';
          const input = doc.createElement('input');
          input.type = 'text';
          input.className = 'ag-star-input';
          input.value = preservedValue;
          input.placeholder = tr(tFn, 'starBadge.card.usernamePlaceholder');
          const vBtn = doc.createElement('button');
          vBtn.type = 'button';
          vBtn.className = 'ag-star-btn is-gold';
          vBtn.disabled = busy;
          vBtn.textContent = busy ? tr(tFn, 'starBadge.card.verifying') : tr(tFn, 'starBadge.card.reverify');
          vBtn.addEventListener('click', () => opts.onVerify?.({ username: String(input.value || '').trim() }));
          input.addEventListener('keydown', (e) => {
            if (e && e.key === 'Enter') {
              e.preventDefault?.();
              opts.onVerify?.({ username: String(input.value || '').trim() });
            }
          });
          form.appendChild(input);
          form.appendChild(vBtn);
          inlineBarEl.appendChild(form);
        }
      } else {
        if (vm.showProgress) {
          const meta = doc.createElement('div');
          meta.className = 'ag-star-inline-meta';
          const left = doc.createElement('span');
          left.textContent = vm.starsLabel;
          const right = doc.createElement('span');
          right.textContent = vm.distanceText;
          meta.appendChild(left);
          meta.appendChild(right);
          inlineBarEl.appendChild(meta);

          const track = doc.createElement('div');
          track.className = 'ag-star-progress-track';
          const fill = doc.createElement('div');
          fill.className = 'ag-star-progress-fill';
          fill.style.width = `${vm.progressPct}%`;
          track.appendChild(fill);
          inlineBarEl.appendChild(track);
        }

        const form = doc.createElement('div');
        form.className = 'ag-star-inline-form';
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'ag-star-input';
        input.setAttribute('data-testid', 'ag-star-inline-username');
        input.value = preservedValue;
        input.placeholder = tr(tFn, 'starBadge.card.usernamePlaceholder');

        const repoBtn = doc.createElement('button');
        repoBtn.type = 'button';
        repoBtn.className = 'ag-star-btn';
        repoBtn.textContent = tr(tFn, 'starBadge.card.openRepo');
        repoBtn.addEventListener('click', () => opts.onOpenRepo?.());

        const verifyBtn = doc.createElement('button');
        verifyBtn.type = 'button';
        verifyBtn.className = 'ag-star-btn is-gold';
        verifyBtn.setAttribute('data-testid', 'ag-star-inline-verify');
        verifyBtn.disabled = busy;
        verifyBtn.textContent = busy
          ? tr(tFn, 'starBadge.card.verifying')
          : (statusTone === 'warn' ? tr(tFn, 'starBadge.card.reverify') : tr(tFn, 'starBadge.card.verifyClaim'));
        verifyBtn.addEventListener('click', () => opts.onVerify?.({ username: String(input.value || '').trim() }));
        input.addEventListener('keydown', (e) => {
          if (e && e.key === 'Enter') {
            e.preventDefault?.();
            opts.onVerify?.({ username: String(input.value || '').trim() });
          }
        });

        form.appendChild(input);
        form.appendChild(repoBtn);
        form.appendChild(verifyBtn);
        inlineBarEl.appendChild(form);
      }

      if (statusMessage) {
        const st = doc.createElement('div');
        st.className = `ag-star-status-msg${statusTone ? ' is-' + statusTone : ''}`;
        st.setAttribute('data-testid', 'ag-star-inline-status');
        st.textContent = statusMessage;
        inlineBarEl.appendChild(st);
      }
    }

    function render(nextBadge, extra = {}) {
      if (disposed) return;
      if (nextBadge !== undefined) currentBadge = normalizeStarBadgeState(nextBadge);
      if (extra.busy !== undefined) busy = Boolean(extra.busy);
      if (extra.statusMessage !== undefined) statusMessage = String(extra.statusMessage || '');
      if (extra.statusTone !== undefined) statusTone = String(extra.statusTone || '');
      if (!ensureDom()) return;
      renderPill();
      renderInlineBar();
    }

    function dispose() {
      disposed = true;
      try { pillEl?.remove?.(); } catch { }
      try { inlineBarEl?.remove?.(); } catch { }
      pillEl = null;
      inlineBarEl = null;
    }

    return {
      render,
      setInlineOpen: (open) => { inlineOpen = Boolean(open); render(); },
      getState: () => ({ badge: currentBadge, inlineOpen, busy, statusMessage, statusTone }),
      dispose
    };
  }

  /**
   * 为精简右栏概览页脚构建紧凑 Star 徽章角落 DOM 节点。
   */
  function buildCompactCornerBadgeEl(doc, rawBadge, opts = {}) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    const badge = normalizeStarBadgeState(rawBadge);
    const tFn = opts.t;
    const vm = buildStarBadgeViewModel(badge, { t: tFn, locale: opts.locale || 'en-US' });

    const wrap = doc.createElement('span');
    wrap.className = 'ag-cp-star-wrap';
    wrap.setAttribute('data-testid', 'ag-compact-star-badge');

    const pill = doc.createElement('span');
    pill.className = `ag-star-corner-pill ag-cp-star-pill${vm.mode === 'claimed' ? (vm.isFounder ? ' is-founder' : ' is-early') : ''}`;

    if (vm.mode === 'claimed') {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-star-corner-seg-btn';
      btn.textContent = vm.badgeLabel;
      btn.title = vm.unlockedText;
      btn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        opts.onOpenStarSettings?.();
      });
      pill.appendChild(btn);
    } else {
      const starsBtn = doc.createElement('button');
      starsBtn.type = 'button';
      starsBtn.className = 'ag-star-corner-seg-btn';
      starsBtn.textContent = vm.showProgress ? vm.compactText : vm.starsLabel;
      starsBtn.title = vm.distanceText || tr(tFn, 'starBadge.card.openRepo');
      starsBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        opts.onOpenRepo?.();
      });
      pill.appendChild(starsBtn);

      const claimBtn = doc.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'ag-star-corner-seg-btn';
      claimBtn.textContent = vm.claimBtnText;
      claimBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        opts.onOpenStarSettings?.();
      });
      pill.appendChild(claimBtn);
    }

    wrap.appendChild(pill);
    return wrap;
  }

  const exportedApi = {
    STAR_BADGE_REPO_URL,
    STAR_BADGE_FOUNDER_LIMIT,
    STAR_BADGE_LOCAL_KEY,
    STAR_BADGE_DEFAULTS,
    isValidGithubUsername,
    normalizeStarBadgeState,
    isFounderGoldThemeActive,
    buildStarBadgeViewModel,
    mapVerifyReasonToMessage,
    applyFounderGoldThemeAttrs,
    buildStarBadgeCss,
    buildFounderThemeRowHtml,
    buildStarBadgeSettingsCardHtml,
    initStarBadgeSettings,
    renderStarBadgeSettings,
    focusStarBadgeClaimCard,
    createStarBadgePanelController,
    buildCompactCornerBadgeEl
  };

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGStarFounderBadge = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
