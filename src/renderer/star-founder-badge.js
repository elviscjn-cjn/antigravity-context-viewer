(function (rootScope) {
  'use strict';

  const STAR_BADGE_REPO_URL = 'https://github.com/elvisc06/antigravity-context-viewer';
  const STAR_BADGE_FOUNDER_LIMIT = 5000;
  const STAR_BADGE_LOCAL_KEY = 'ag_star_founder_badge_v1';
  const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
  const GITHUB_OCTOCAT_PATH = 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z';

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

  const FOUNDER_GOLD_THEME_TOKENS = Object.freeze({
    dark: Object.freeze({
      bgCanvas: '#12100C',
      bgChrome: '#16140F',
      bgCard: '#1B1812',
      bgElevated: '#211D15',
      textPrimary: '#F5EFE2',
      textSecondary: '#D6CCB8',
      textMuted: '#A69B86',
      textFaint: '#9A8E78',
      goldText: '#FFE4A1',
      goldTextStrong: '#FFF0C2',
      goldAccent: '#F5C451',
      goldGraphic: '#D89B2B',
      border: 'rgba(245, 196, 81, 0.40)',
      borderSoft: 'rgba(245, 196, 81, 0.24)',
      glow: 'rgba(245, 196, 81, 0.16)',
      sweepSheen: 'rgba(255, 232, 168, 0.16)'
    }),
    light: Object.freeze({
      bgCanvas: '#FAF7F0',
      bgChrome: '#F5EFE2',
      bgCard: '#FDFBF7',
      bgElevated: '#FFFFFF',
      bgPillStart: '#FBF3DC',
      bgPillEnd: '#F5E4B8',
      bgNameplateMid: '#F4E6C3',
      textPrimary: '#181510',
      textSecondary: '#574C3A',
      textMuted: '#665842',
      textFaint: '#6E614C',
      goldText: '#7C4F00',
      goldTextStrong: '#6B4300',
      goldSerialText: '#5C3900',
      goldAccent: '#8A5A00',
      goldGraphic: '#B7790F',
      statusOk: '#166534',
      statusWarn: '#8A4B08',
      statusBad: '#B91C1C',
      border: 'rgba(154, 100, 12, 0.42)',
      borderSoft: 'rgba(154, 100, 12, 0.24)',
      divider: 'rgba(154, 100, 12, 0.16)',
      glow: 'rgba(183, 121, 15, 0.10)',
      sweepSheen: 'rgba(183, 121, 15, 0.08)',
      badgeSheen: 'rgba(183, 121, 15, 0.14)'
    })
  });

  const FALLBACK_EN_MAP = Object.freeze({
    'composerGlow.preset.foundersGold': '✦ Founders Gold',
    'composerGlow.preset.foundersGoldLocked': '✦ Founders Gold · Locked · First 5,000 Stars',
    'starBadge.corner.progress': '★ {stars} / {limit} · Please drop a Star',
    'starBadge.corner.remaining': 'Used it for a while? Please drop a Star · {rem} left',
    'starBadge.corner.remainingCompact': '★ {stars} · Please drop a Star',
    'starBadge.corner.distance': 'I really need your Star · {rem} away from {limit}',
    'starBadge.corner.overLimit': '★ {stars} · Drop a Star for Cyber Nameplate',
    'starBadge.corner.offline': '★ Please drop a Star',
    'starBadge.corner.claimBtn': 'Mint',
    'starBadge.corner.dismiss': 'Dismiss star prompt',
    'starBadge.badge.founder': '✦ GENESIS NO.{num}',
    'starBadge.badge.early': '◈ KEEPSAKE NO.{num}',
    'starBadge.card.title': 'Please Drop a Star · 5K Cyber Nameplate',
    'starBadge.card.subtitle': 'Used it for a while and found it helpful? Please drop a Star, I really need your Star · First 5,000 receive a unique numbered cyber nameplate and the Founders Gold look as a keepsake',
    'starBadge.card.usernamePlaceholder': 'Enter your GitHub username',
    'starBadge.card.usernameLabel': 'GitHub Username',
    'starBadge.card.openRepo': 'Drop a Star on GitHub',
    'starBadge.card.oneClickStar': '★ One-Click Star & Mint in App @{user}',
    'starBadge.card.verifyClaim': 'Starred · Mint Permanent Nameplate',
    'starBadge.card.verifying': 'Verifying Star status…',
    'starBadge.card.backToPrev': '← Back to previous setting',
    'starBadge.card.themeSwitchTitle': 'Enable Founders Gold Theme',
    'starBadge.card.themeSwitchDesc': 'Applies 24K gilded accents with GPU-composited gold shimmer and unlocks the Founders Gold input glow preset',
    'starBadge.card.showHeaderPromptTitle': 'Show GitHub star prompt in header',
    'starBadge.card.showHeaderPromptDesc': 'Display the star progress pill in Full and Compact views',
    'starBadge.card.unlockedStatus': 'Cyber nameplate NO.{num} permanently sealed · Founders Gold unlocked',
    'starBadge.card.boundAccount': 'Sealed to @{user}',
    'starBadge.card.sealedNote': 'Sealed once on this device · Permanent',
    'starBadge.card.visitRepoShort': 'Visit Repo',
    'starBadge.theme.optionLocked': '✦ Founders Gold · Locked · First 5,000 Stars',
    'starBadge.theme.optionUnlocked': '✦ Founders Gold',
    'starBadge.theme.rowTitle': 'Founders Gold Exclusive Look',
    'starBadge.theme.rowDescLocked': '5K Star keepsake gilded black-gold look, drop a Star to unlock as a memento',
    'starBadge.theme.rowDescUnlocked': 'Unlocked 24K gilded shimmer accents and high-contrast gold finish, toggle anytime',
    'starBadge.status.notStarred': 'No Star detected yet — please click ★ Star at the top right of the repository first, then come back to mint',
    'starBadge.status.reservedAuthor': 'This handle is reserved for the repository author, please bind your own GitHub username once',
    'starBadge.status.alreadyBoundOnce': 'Cyber nameplate is permanently sealed to @{user} and can only be bound once',
    'starBadge.status.ghUnavailable': 'No signed-in GitHub CLI detected locally, please star on GitHub and enter your username to mint',
    'starBadge.status.ghStarFailed': 'One-click Star did not finish, please open GitHub above to Star and mint',
    'starBadge.status.userNotFound': 'GitHub username not found, please check the spelling and try again',
    'starBadge.status.invalidUsername': 'Enter a valid GitHub username using letters, numbers, or single hyphens',
    'starBadge.status.rateLimited': 'GitHub public API rate limit reached, please try again shortly',
    'starBadge.status.networkError': 'Unable to reach GitHub right now, please check your connection and try again',
    'starBadge.status.claimedSuccess': 'Minted successfully, your permanent cyber nameplate is NO.{num}',
    'starBadge.status.alreadyClaimed': 'Synced your permanently sealed cyber nameplate NO.{num}',
    'starBadge.inline.close': 'Close',
    'starBadge.inline.dismiss': 'Hide prompt',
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

  function formatBadgeNumber(num) {
    const n = Math.floor(Number(num));
    if (!Number.isInteger(n) || n < 1) return '';
    return n < 10000 ? String(n).padStart(4, '0') : String(n);
  }

  function buildGithubOctocatSvgHtml(size = 14) {
    const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 14;
    return `<svg class="ag-star-gh-logo" data-testid="ag-star-gh-logo" viewBox="0 0 16 16" width="${px}" height="${px}" fill="currentColor" aria-hidden="true"><path d="${GITHUB_OCTOCAT_PATH}"></path></svg>`;
  }

  function createGithubOctocatSvgEl(doc, size = 14) {
    if (!doc) return null;
    const px = String(Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 14);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = typeof doc.createElementNS === 'function'
      ? doc.createElementNS(ns, 'svg')
      : doc.createElement('svg');
    const pathEl = typeof doc.createElementNS === 'function'
      ? doc.createElementNS(ns, 'path')
      : doc.createElement('path');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-testid', 'ag-star-gh-logo');
    svg.setAttribute('class', 'ag-star-gh-logo');
    if (svg.classList && typeof svg.classList.add === 'function') {
      try { svg.classList.add('ag-star-gh-logo'); } catch { }
    }
    pathEl.setAttribute('d', GITHUB_OCTOCAT_PATH);
    svg.appendChild(pathEl);
    return svg;
  }

  function sanitizeGithubUsernameInput(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    const ghUrlMatch = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i);
    if (ghUrlMatch) {
      s = ghUrlMatch[1];
    } else if (/^(?:https?:\/\/)?(?:www\.)?github\.com\/?$/i.test(s)) {
      return '';
    }
    return s.replace(/^@+/, '').trim();
  }

  function isValidGithubUsername(raw) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    return Boolean(s && s.length <= 39 && GITHUB_USERNAME_RE.test(s));
  }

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

  function buildStarBadgeViewModel(rawBadge, opts = {}) {
    const badge = normalizeStarBadgeState(rawBadge);
    const tFn = opts.t;
    const locale = opts.locale || 'en-US';
    const limitStr = formatInt(STAR_BADGE_FOUNDER_LIMIT, locale);
    const oneClickUser = (opts.oneClickStarAvailable === true && isValidGithubUsername(opts.detectedGithubUser))
      ? String(opts.detectedGithubUser).trim()
      : null;
    const oneClickStarAvailable = Boolean(!badge.claimed && oneClickUser);
    const oneClickBtnText = oneClickStarAvailable
      ? tr(tFn, 'starBadge.card.oneClickStar', { user: oneClickUser })
      : '';

    if (badge.claimed) {
      const isFounder = badge.tier === 'founder';
      const formattedNum = formatBadgeNumber(badge.badgeNumber);
      const badgeLabel = isFounder
        ? tr(tFn, 'starBadge.badge.founder', { num: formattedNum })
        : tr(tFn, 'starBadge.badge.early', { num: formattedNum });
      const nameplateSerial = isFounder
        ? `NO. ${formattedNum} / ${STAR_BADGE_FOUNDER_LIMIT}`
        : `NO. ${formattedNum}`;
      return {
        mode: 'claimed',
        tier: badge.tier,
        isFounder,
        badgeNumber: badge.badgeNumber,
        formattedBadgeNumber: formattedNum,
        nameplateSerial,
        username: badge.username,
        founderThemeActive: badge.founderThemeActive,
        hideCornerProgress: badge.hideCornerProgress,
        badgeLabel,
        unlockedText: tr(tFn, 'starBadge.card.unlockedStatus', { num: formattedNum }),
        boundAccountText: tr(tFn, 'starBadge.card.boundAccount', { user: badge.username }),
        sealedNoteText: tr(tFn, 'starBadge.card.sealedNote'),
        visitRepoShortText: tr(tFn, 'starBadge.card.visitRepoShort'),
        oneClickStarAvailable: false,
        detectedGithubUser: null,
        oneClickBtnText: '',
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
        formattedBadgeNumber: '',
        nameplateSerial: '',
        username: badge.username,
        founderThemeActive: false,
        hideCornerProgress: badge.hideCornerProgress,
        oneClickStarAvailable,
        detectedGithubUser: oneClickUser,
        oneClickBtnText,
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
        formattedBadgeNumber: '',
        nameplateSerial: '',
        username: badge.username,
        founderThemeActive: false,
        hideCornerProgress: badge.hideCornerProgress,
        oneClickStarAvailable,
        detectedGithubUser: oneClickUser,
        oneClickBtnText,
        hasNumericCount: true,
        showProgress: true,
        totalStars: badge.cachedStars,
        remainingSlots: rem,
        progressPct: pct,
        starsLabel: tr(tFn, 'starBadge.corner.progress', { stars: starsStr, limit: limitStr }),
        remainingText: tr(tFn, 'starBadge.corner.remaining', { rem: remStr }),
        compactText: tr(tFn, 'starBadge.corner.remainingCompact', { stars: starsStr }),
        distanceText: tr(tFn, 'starBadge.corner.distance', { limit: limitStr, rem: remStr }),
        claimBtnText: tr(tFn, 'starBadge.corner.claimBtn')
      };
    }

    return {
      mode: 'unclaimed-over-limit',
      tier: null,
      isFounder: false,
      badgeNumber: null,
      formattedBadgeNumber: '',
      nameplateSerial: '',
      username: badge.username,
      founderThemeActive: false,
      hideCornerProgress: badge.hideCornerProgress,
      oneClickStarAvailable,
      detectedGithubUser: oneClickUser,
      oneClickBtnText,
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
      const rawNum = result.badgeNumber || result.starBadge?.badgeNumber || '';
      const formattedNum = formatBadgeNumber(rawNum) || String(rawNum);
      return result.alreadyClaimed
        ? tr(tFn, 'starBadge.status.alreadyClaimed', { num: formattedNum })
        : tr(tFn, 'starBadge.status.claimedSuccess', { num: formattedNum });
    }
    switch (result.reason) {
      case 'not_starred': return tr(tFn, 'starBadge.status.notStarred');
      case 'reserved_author': return tr(tFn, 'starBadge.status.reservedAuthor');
      case 'already_bound_once': return tr(tFn, 'starBadge.status.alreadyBoundOnce', { user: result.username || '' });
      case 'gh_unavailable': return tr(tFn, 'starBadge.status.ghUnavailable');
      case 'gh_star_failed': return tr(tFn, 'starBadge.status.ghStarFailed');
      case 'user_not_found': return tr(tFn, 'starBadge.status.userNotFound');
      case 'invalid_username': return tr(tFn, 'starBadge.status.invalidUsername');
      case 'rate_limited': return tr(tFn, 'starBadge.status.rateLimited');
      default: return tr(tFn, 'starBadge.status.networkError');
    }
  }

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

  function buildStarBadgeCss() {
    return `
/* === 5K 纪念赛博铭牌与 24K 流光黑金外观 === */
@keyframes agFounderGoldSweep {
  0%   { transform: translate3d(-120%, 0, 0) skewX(-22deg); opacity: 0; }
  22%  { opacity: 0.42; }
  68%  { opacity: 0.56; }
  100% { transform: translate3d(240%, 0, 0) skewX(-22deg); opacity: 0; }
}

@keyframes agFounderBadgeSheen {
  0%   { transform: translate3d(-135%, 0, 0) skewX(-20deg); opacity: 0; }
  28%  { opacity: 0.54; }
  74%  { opacity: 0.36; }
  100% { transform: translate3d(210%, 0, 0) skewX(-20deg); opacity: 0; }
}

.ag-star-gh-logo {
  display: inline-block;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  vertical-align: middle;
}

/* 顶栏紧凑显眼胶囊 */
.ag-star-corner-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  min-height: 24px;
  max-height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid rgba(245, 196, 81, 0.46);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.14), rgba(168, 107, 20, 0.08));
  color: #f8da8c;
  font-size: 11px;
  font-weight: 500;
  line-height: 22px;
  white-space: nowrap;
  flex-shrink: 0;
  overflow: hidden;
  max-width: 340px;
  box-sizing: border-box;
  box-shadow: 0 0 0 1px rgba(245, 196, 81, 0.10) inset;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.ag-star-corner-pill:hover {
  border-color: rgba(245, 196, 81, 0.78);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.24), rgba(180, 120, 24, 0.14));
}

.ag-star-corner-pill.is-early {
  border-color: rgba(125, 211, 252, 0.42);
  background: linear-gradient(135deg, rgba(125, 211, 252, 0.14), rgba(148, 163, 184, 0.08));
  color: #bfe9ff;
}

.ag-star-corner-pill.is-founder {
  border-color: rgba(245, 196, 81, 0.62);
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.22), rgba(168, 107, 20, 0.14));
  color: #ffe39e;
  font-weight: 500;
}

/* 常态静止零扫光空转，仅在鼠标悬停或键盘聚焦时单次扫光 (#515) */
.ag-star-corner-pill.is-founder::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 44%;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(-135%, 0, 0) skewX(-20deg);
  background: linear-gradient(90deg, transparent, rgba(255, 244, 210, 0.45), transparent);
  will-change: auto;
  animation: none;
}

.ag-star-corner-pill.is-founder:hover::after,
.ag-star-corner-pill.is-founder:focus-visible::after,
.ag-star-corner-pill.is-founder:has(:focus-visible)::after {
  will-change: transform, opacity;
  animation: agFounderBadgeSheen 1.15s cubic-bezier(0.4, 0, 0.2, 1) 1 forwards;
}

.ag-star-corner-seg-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 2px 4px;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 6px;
  min-width: 0;
}

.ag-star-corner-seg-btn:hover {
  background: rgba(255, 255, 255, 0.08);
}

.ag-star-corner-stars-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.ag-star-corner-bar-wrap {
  display: inline-flex;
  align-items: center;
  width: 30px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
  flex-shrink: 0;
}

.ag-star-corner-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #c98a1c, #f5c451, #ffe59e);
  transition: width 0.25s ease;
}

.ag-star-corner-claim-chip {
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(245, 196, 81, 0.2);
  border: 1px solid rgba(245, 196, 81, 0.42);
  color: #ffe8ad;
  font-size: 10.5px;
  font-weight: 500;
  flex-shrink: 0;
}

.ag-star-corner-claim-chip:hover {
  background: rgba(245, 196, 81, 0.34);
}

.ag-star-corner-dismiss-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  justify-content: center;
  border-radius: 999px;
  color: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1;
  flex-shrink: 0;
}

.ag-star-corner-dismiss-btn:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
}

.ag-star-corner-rem-short {
  display: none;
}

@media (max-width: 620px) {
  .ag-star-corner-rem-full,
  .ag-star-corner-bar-wrap {
    display: none;
  }
  .ag-star-corner-rem-short {
    display: inline;
  }
}

/* 右侧 aux 单排顶栏三档宽度自适应精简（绝不换行） */
#dock-aux-context-bar[data-aux-bar-density="compact"] .ag-star-corner-pill {
  padding: 0 6px;
  gap: 3px;
}
#dock-aux-context-bar[data-aux-bar-density="compact"] .ag-star-corner-rem-short,
#dock-aux-context-bar[data-aux-bar-density="compact"] .ag-star-corner-bar-wrap,
#dock-aux-context-bar[data-aux-bar-density="compact"] .ag-star-corner-claim-chip {
  display: none !important;
}
#dock-aux-context-bar[data-aux-bar-density="compact"] .ag-star-corner-rem-full {
  display: inline !important;
}

#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-pill {
  padding: 0 5px;
  gap: 2px;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-pill .ag-star-gh-logo {
  width: 12px;
  height: 12px;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-seg-btn {
  padding: 0 2px;
  gap: 3px;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-rem-short,
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-bar-wrap,
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-claim-chip {
  display: none !important;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .ag-star-corner-rem-full {
  display: inline !important;
}

/* 面板顶部极克制内联铸造条 / 赛博铭牌卡（绝无全屏弹窗） */
.ag-star-inline-bar {
  position: relative;
  margin: 6px 10px 4px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(245, 196, 81, 0.38);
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
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
  color: #ffe39e;
  font-size: 12.5px;
}

.ag-star-inline-subtitle {
  font-size: 11.5px;
  line-height: 1.48;
  opacity: 0.9;
}

.ag-star-inline-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ag-star-inline-close {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 450;
  padding: 2px 8px;
  cursor: pointer;
}

.ag-star-inline-close:hover {
  background: rgba(255, 255, 255, 0.1);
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
  border: 1px solid rgba(245, 196, 81, 0.34);
  background: rgba(0, 0, 0, 0.28);
  color: inherit;
  font-size: 12px;
  outline: none;
}

.ag-star-input:focus {
  outline: none;
  box-shadow: none;
  border-color: rgba(255, 255, 255, 0.28);
}

.ag-star-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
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
  border-color: rgba(245, 196, 81, 0.5);
  background: rgba(245, 196, 81, 0.14);
}

.ag-star-btn.is-gold {
  border-color: rgba(245, 196, 81, 0.72);
  background: linear-gradient(135deg, #d89b2b, #f5c451);
  color: #1c1507;
  font-weight: 500;
}

.ag-star-btn.is-gold:hover:not(:disabled) {
  filter: brightness(1.06);
}

.ag-star-btn.is-oneclick {
  width: 100%;
  height: 32px;
  font-size: 12px;
  letter-spacing: 0.01em;
  box-shadow: 0 2px 12px rgba(245, 196, 81, 0.22);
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
  opacity: 0.88;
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

/* 横版黑金拉丝赛博金属铭牌（已绑定永久封存态） */
.ag-star-cyber-nameplate {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid rgba(245, 196, 81, 0.56);
  background:
    linear-gradient(115deg, rgba(255, 232, 168, 0.04) 0%, transparent 28%, rgba(255, 232, 168, 0.03) 56%, transparent 82%),
    linear-gradient(135deg, rgba(22, 19, 13, 0.96) 0%, rgba(34, 27, 15, 0.94) 52%, rgba(18, 17, 16, 0.98) 100%);
  box-shadow: 0 0 0 1px rgba(245, 196, 81, 0.16) inset, 0 6px 18px rgba(0, 0, 0, 0.32);
  color: #ffe8ad;
  overflow: hidden;
}

.ag-star-cyber-nameplate.is-early {
  border-color: rgba(125, 211, 252, 0.46);
  background:
    linear-gradient(115deg, rgba(191, 233, 255, 0.045) 0%, transparent 28%, rgba(191, 233, 255, 0.035) 56%, transparent 82%),
    linear-gradient(135deg, rgba(16, 22, 29, 0.96) 0%, rgba(22, 33, 44, 0.94) 52%, rgba(15, 18, 23, 0.98) 100%);
  color: #d6f1ff;
}

/* 铭牌常态无循环扫光，仅在悬停或键盘聚焦时单次流光掠过 (#515) */
.ag-star-cyber-nameplate.is-founder::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 38%;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(-135%, 0, 0) skewX(-20deg);
  background: linear-gradient(90deg, transparent, rgba(255, 248, 220, 0.24), transparent);
  will-change: auto;
  animation: none;
}

.ag-star-cyber-nameplate.is-founder:hover::after,
.ag-star-cyber-nameplate.is-founder:focus-visible::after,
.ag-star-cyber-nameplate.is-founder:has(:focus-visible)::after {
  will-change: transform, opacity;
  animation: agFounderBadgeSheen 1.15s cubic-bezier(0.4, 0, 0.2, 1) 1 forwards;
}

.ag-star-nameplate-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ag-star-nameplate-stamp {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.05em;
}

.ag-star-nameplate-serial {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.09em;
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid rgba(245, 196, 81, 0.42);
  background: rgba(245, 196, 81, 0.12);
  color: #fff0c2;
}

.ag-star-cyber-nameplate.is-early .ag-star-nameplate-serial {
  border-color: rgba(125, 211, 252, 0.4);
  background: rgba(125, 211, 252, 0.12);
  color: #e0f5ff;
}

.ag-star-nameplate-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 6px;
  border-top: 1px solid rgba(245, 196, 81, 0.18);
  font-size: 11px;
}

.ag-star-nameplate-handle {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: #f8da8c;
}

.ag-star-cyber-nameplate.is-early .ag-star-nameplate-handle {
  color: #bfe9ff;
}

.ag-star-nameplate-seal {
  font-size: 10.5px;
  opacity: 0.8;
}

/* 设置页内联卡片与可见锁定主题行 */
.ag-star-settings-card {
  position: relative;
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid rgba(245, 196, 81, 0.36);
  background: linear-gradient(155deg, rgba(245, 196, 81, 0.09), rgba(20, 20, 24, 0.42));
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
  font-weight: 500;
  cursor: pointer;
}

.ag-star-back-btn[hidden] {
  display: none !important;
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

/* 精简右栏显眼胶囊 */
.ag-cp-star-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  margin-left: auto;
  max-width: 100%;
}

.ag-cp-star-pill {
  height: 22px;
  padding: 0 7px;
  font-size: 10.5px;
  max-width: 245px;
}

/* === 24K 流光黑金 (Founders Gold) 专属外观主题 === */
:host([data-founder-gold-theme="true"]),
[data-founder-gold-theme="true"] {
  --ag-founder-gold-border: rgba(245, 196, 81, 0.40);
  --ag-founder-gold-border-soft: rgba(245, 196, 81, 0.24);
  --ag-founder-gold-accent: #f5c451;
  --ag-founder-gold-graphic: #d89b2b;
  --ag-founder-gold-text: #ffe4a1;
  --ag-founder-gold-text-strong: #fff0c2;
  --ag-founder-gold-glow: rgba(245, 196, 81, 0.16);
}

:host([data-founder-gold-theme="true"]) #panel,
#panel[data-founder-gold-theme="true"] {
  border-color: var(--ag-founder-gold-border) !important;
  box-shadow: 0 0 0 1px rgba(245, 196, 81, 0.22), 0 12px 34px rgba(0, 0, 0, 0.45), 0 0 26px rgba(212, 155, 42, 0.12) !important;
}

:host([data-founder-gold-theme="true"]) .panel-header-bar,
[data-founder-gold-theme="true"] .panel-header-bar,
:host([data-founder-gold-theme="true"]) #dock-aux-context-bar,
#dock-aux-context-bar[data-founder-gold-theme="true"] {
  border-bottom-color: var(--ag-founder-gold-border-soft) !important;
  background-image: linear-gradient(135deg, rgba(245, 196, 81, 0.10) 0%, rgba(24, 21, 15, 0.04) 55%, rgba(212, 155, 42, 0.08) 100%) !important;
}

:host([data-founder-gold-theme="true"]) .panel-header-bar,
[data-founder-gold-theme="true"] .panel-header-bar {
  overflow: hidden;
}

/* 24K 流光黑金顶栏与卡片常态静谧无扫光空转，仅在悬停或聚焦时单次流光掠过 (#515) */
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
  opacity: 0;
  transform: translate3d(-120%, 0, 0) skewX(-22deg);
  background: linear-gradient(90deg, transparent, rgba(255, 232, 168, 0.16), transparent);
  will-change: auto;
  animation: none;
}

:host([data-founder-gold-theme="true"]) .panel-header-bar:hover::after,
[data-founder-gold-theme="true"] .panel-header-bar:hover::after,
:host([data-founder-gold-theme="true"]) .panel-header-bar:focus-visible::after,
[data-founder-gold-theme="true"] .panel-header-bar:focus-visible::after,
:host([data-founder-gold-theme="true"]) .ag-ns-card:hover::after,
[data-founder-gold-theme="true"] .ag-ns-card:hover::after,
:host([data-founder-gold-theme="true"]) .ag-ns-card:focus-visible::after,
[data-founder-gold-theme="true"] .ag-ns-card:focus-visible::after,
:host([data-founder-gold-theme="true"]) .ag-ns-card:has(:focus-visible)::after,
[data-founder-gold-theme="true"] .ag-ns-card:has(:focus-visible)::after {
  will-change: transform, opacity;
  animation: agFounderGoldSweep 1.25s cubic-bezier(0.4, 0, 0.2, 1) 1 forwards;
}

:host([data-founder-gold-theme="true"]) .ag-ns-card,
[data-founder-gold-theme="true"] .ag-ns-card {
  position: relative;
  overflow: hidden;
  border-color: var(--ag-founder-gold-border-soft) !important;
}

[data-founder-gold-theme="true"] .ag-cp-part-top,
[data-founder-gold-theme="true"] .ag-cp-part-bottom {
  position: relative;
  border-color: var(--ag-founder-gold-border-soft) !important;
}

:host([data-founder-gold-theme="true"]) .ag-ns-seg-btn.is-active,
[data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active {
  border-color: rgba(245, 196, 81, 0.45);
  color: #ffe4a1;
}

.ag-star-card-theme-row {
  padding: 10px 0 6px;
  border-top: 1px solid rgba(245, 196, 81, 0.16);
  margin-top: 8px;
}

/* === 浅色模式：赛博铭牌、顶栏胶囊与内联铸造条高对比暖金体系 === */
:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-pill,
:host([data-panel-tone="light"]) .ag-star-corner-pill,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-pill,
[data-panel-tone="light"] .ag-star-corner-pill,
[data-ag-theme="light"] .ag-star-corner-pill,
[data-ag-page-theme="light"] .ag-star-corner-pill {
  border-color: rgba(154, 100, 12, 0.48);
  background: linear-gradient(135deg, #FBF3DC 0%, #FDFBF7 100%);
  color: #6B4300;
  box-shadow: 0 0 0 1px rgba(183, 121, 15, 0.12) inset;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-pill:hover,
:host([data-panel-tone="light"]) .ag-star-corner-pill:hover,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-pill:hover,
[data-panel-tone="light"] .ag-star-corner-pill:hover,
[data-ag-theme="light"] .ag-star-corner-pill:hover,
[data-ag-page-theme="light"] .ag-star-corner-pill:hover {
  border-color: rgba(138, 90, 0, 0.72);
  background: linear-gradient(135deg, #F8ECC8 0%, #FAF3E0 100%);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-pill.is-founder,
:host([data-panel-tone="light"]) .ag-star-corner-pill.is-founder,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-pill.is-founder,
[data-panel-tone="light"] .ag-star-corner-pill.is-founder,
[data-ag-theme="light"] .ag-star-corner-pill.is-founder,
[data-ag-page-theme="light"] .ag-star-corner-pill.is-founder {
  border-color: rgba(154, 100, 12, 0.56);
  background: linear-gradient(135deg, #FBF3DC 0%, #F5E4B8 100%);
  color: #6B4300;
  box-shadow: 0 0 0 1px rgba(183, 121, 15, 0.16) inset;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-pill.is-founder::after,
:host([data-panel-tone="light"]) .ag-star-corner-pill.is-founder::after,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-pill.is-founder::after,
[data-panel-tone="light"] .ag-star-corner-pill.is-founder::after,
[data-ag-theme="light"] .ag-star-corner-pill.is-founder::after,
[data-ag-page-theme="light"] .ag-star-corner-pill.is-founder::after {
  background: linear-gradient(90deg, transparent, rgba(183, 121, 15, 0.14), transparent);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-seg-btn:hover,
:host([data-panel-tone="light"]) .ag-star-corner-seg-btn:hover,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-seg-btn:hover,
[data-panel-tone="light"] .ag-star-corner-seg-btn:hover,
[data-ag-theme="light"] .ag-star-corner-seg-btn:hover,
[data-ag-page-theme="light"] .ag-star-corner-seg-btn:hover {
  background: rgba(138, 90, 0, 0.09);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-bar-wrap,
:host([data-panel-tone="light"]) .ag-star-corner-bar-wrap,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-bar-wrap,
[data-panel-tone="light"] .ag-star-corner-bar-wrap,
[data-ag-theme="light"] .ag-star-corner-bar-wrap,
[data-ag-page-theme="light"] .ag-star-corner-bar-wrap {
  background: rgba(138, 90, 0, 0.16);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-bar-fill,
:host([data-panel-tone="light"]) .ag-star-corner-bar-fill,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-bar-fill,
[data-panel-tone="light"] .ag-star-corner-bar-fill,
[data-ag-theme="light"] .ag-star-corner-bar-fill,
[data-ag-page-theme="light"] .ag-star-corner-bar-fill {
  background: linear-gradient(90deg, #8A5A00, #B7790F, #D4921E);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-claim-chip,
:host([data-panel-tone="light"]) .ag-star-corner-claim-chip,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-claim-chip,
[data-panel-tone="light"] .ag-star-corner-claim-chip,
[data-ag-theme="light"] .ag-star-corner-claim-chip,
[data-ag-page-theme="light"] .ag-star-corner-claim-chip {
  background: rgba(183, 121, 15, 0.16);
  border-color: rgba(154, 100, 12, 0.48);
  color: #5C3900;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-claim-chip:hover,
:host([data-panel-tone="light"]) .ag-star-corner-claim-chip:hover,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-claim-chip:hover,
[data-panel-tone="light"] .ag-star-corner-claim-chip:hover,
[data-ag-theme="light"] .ag-star-corner-claim-chip:hover,
[data-ag-page-theme="light"] .ag-star-corner-claim-chip:hover {
  background: rgba(183, 121, 15, 0.26);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-dismiss-btn,
:host([data-panel-tone="light"]) .ag-star-corner-dismiss-btn,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-dismiss-btn,
[data-panel-tone="light"] .ag-star-corner-dismiss-btn,
[data-ag-theme="light"] .ag-star-corner-dismiss-btn,
[data-ag-page-theme="light"] .ag-star-corner-dismiss-btn {
  color: rgba(107, 67, 0, 0.72);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-dismiss-btn:hover,
:host([data-panel-tone="light"]) .ag-star-corner-dismiss-btn:hover,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-dismiss-btn:hover,
[data-panel-tone="light"] .ag-star-corner-dismiss-btn:hover,
[data-ag-theme="light"] .ag-star-corner-dismiss-btn:hover,
[data-ag-page-theme="light"] .ag-star-corner-dismiss-btn:hover {
  color: #4a2e00;
  background: rgba(138, 90, 0, 0.14);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-corner-pill.is-early,
:host([data-panel-tone="light"]) .ag-star-corner-pill.is-early,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-corner-pill.is-early,
[data-panel-tone="light"] .ag-star-corner-pill.is-early,
[data-ag-theme="light"] .ag-star-corner-pill.is-early,
[data-ag-page-theme="light"] .ag-star-corner-pill.is-early {
  border-color: rgba(14, 116, 144, 0.36);
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.14), rgba(240, 249, 255, 0.94));
  color: #0c4a6e;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-inline-bar,
:host([data-panel-tone="light"]) .ag-star-inline-bar,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-inline-bar,
[data-panel-tone="light"] .ag-star-inline-bar,
[data-ag-theme="light"] .ag-star-inline-bar,
[data-ag-page-theme="light"] .ag-star-inline-bar {
  border-color: rgba(154, 100, 12, 0.38);
  background: linear-gradient(145deg, #FDFBF7, #F5EFE2);
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-inline-title,
:host([data-panel-tone="light"]) .ag-star-inline-title,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-inline-title,
[data-panel-tone="light"] .ag-star-inline-title,
[data-ag-theme="light"] .ag-star-inline-title,
[data-ag-page-theme="light"] .ag-star-inline-title {
  color: #6B4300;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-inline-subtitle,
:host([data-panel-tone="light"]) .ag-star-inline-subtitle,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-inline-subtitle,
[data-panel-tone="light"] .ag-star-inline-subtitle,
[data-ag-theme="light"] .ag-star-inline-subtitle,
[data-ag-page-theme="light"] .ag-star-inline-subtitle {
  color: #574C3A;
  opacity: 1;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-inline-meta,
:host([data-panel-tone="light"]) .ag-star-inline-meta,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-inline-meta,
[data-panel-tone="light"] .ag-star-inline-meta,
[data-ag-theme="light"] .ag-star-inline-meta,
[data-ag-page-theme="light"] .ag-star-inline-meta {
  color: #665842;
  opacity: 1;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-inline-close,
:host([data-panel-tone="light"]) .ag-star-inline-close,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-inline-close,
[data-panel-tone="light"] .ag-star-inline-close,
[data-ag-theme="light"] .ag-star-inline-close,
[data-ag-page-theme="light"] .ag-star-inline-close {
  border-color: rgba(154, 100, 12, 0.30);
  background: #FFFFFF;
  color: #574C3A;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-input,
:host([data-panel-tone="light"]) .ag-star-input,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-input,
[data-panel-tone="light"] .ag-star-input,
[data-ag-theme="light"] .ag-star-input,
[data-ag-page-theme="light"] .ag-star-input {
  background: #FFFFFF;
  border-color: rgba(154, 100, 12, 0.36);
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-btn,
:host([data-panel-tone="light"]) .ag-star-btn,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-btn,
[data-panel-tone="light"] .ag-star-btn,
[data-ag-theme="light"] .ag-star-btn,
[data-ag-page-theme="light"] .ag-star-btn {
  border-color: rgba(154, 100, 12, 0.30);
  background: #FFFFFF;
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-btn:hover:not(:disabled),
:host([data-panel-tone="light"]) .ag-star-btn:hover:not(:disabled),
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-btn:hover:not(:disabled),
[data-panel-tone="light"] .ag-star-btn:hover:not(:disabled),
[data-ag-theme="light"] .ag-star-btn:hover:not(:disabled),
[data-ag-page-theme="light"] .ag-star-btn:hover:not(:disabled) {
  border-color: rgba(154, 100, 12, 0.52);
  background: #F5EFE2;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-btn.is-gold,
:host([data-panel-tone="light"]) .ag-star-btn.is-gold,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-btn.is-gold,
[data-panel-tone="light"] .ag-star-btn.is-gold,
[data-ag-theme="light"] .ag-star-btn.is-gold,
[data-ag-page-theme="light"] .ag-star-btn.is-gold {
  border-color: rgba(138, 90, 0, 0.62);
  background: linear-gradient(135deg, #DFA338, #F2C15A);
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-progress-track,
:host([data-panel-tone="light"]) .ag-star-progress-track,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-progress-track,
[data-panel-tone="light"] .ag-star-progress-track,
[data-ag-theme="light"] .ag-star-progress-track,
[data-ag-page-theme="light"] .ag-star-progress-track {
  background: rgba(138, 90, 0, 0.14);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-progress-fill,
:host([data-panel-tone="light"]) .ag-star-progress-fill,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-progress-fill,
[data-panel-tone="light"] .ag-star-progress-fill,
[data-ag-theme="light"] .ag-star-progress-fill,
[data-ag-page-theme="light"] .ag-star-progress-fill {
  background: linear-gradient(90deg, #8A5A00, #B7790F, #D4921E);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-settings-card,
:host([data-panel-tone="light"]) .ag-star-settings-card,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-settings-card,
[data-panel-tone="light"] .ag-star-settings-card,
[data-ag-theme="light"] .ag-star-settings-card,
[data-ag-page-theme="light"] .ag-star-settings-card {
  border-color: rgba(154, 100, 12, 0.34);
  background: linear-gradient(155deg, #FAF4E4, #FDFBF7);
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-card-theme-row,
:host([data-panel-tone="light"]) .ag-star-card-theme-row,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-card-theme-row,
[data-panel-tone="light"] .ag-star-card-theme-row,
[data-ag-theme="light"] .ag-star-card-theme-row,
[data-ag-page-theme="light"] .ag-star-card-theme-row {
  border-top-color: rgba(154, 100, 12, 0.18);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-cyber-nameplate,
:host([data-panel-tone="light"]) .ag-star-cyber-nameplate,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-cyber-nameplate,
[data-panel-tone="light"] .ag-star-cyber-nameplate,
[data-ag-theme="light"] .ag-star-cyber-nameplate,
[data-ag-page-theme="light"] .ag-star-cyber-nameplate {
  border-color: rgba(154, 100, 12, 0.52);
  background:
    linear-gradient(115deg, rgba(154, 100, 12, 0.04) 0%, transparent 30%, rgba(154, 100, 12, 0.035) 60%, transparent 88%),
    linear-gradient(135deg, #FBF5E6 0%, #F4E6C3 54%, #FDF9EE 100%);
  color: #181510;
  box-shadow: 0 0 0 1px rgba(154, 100, 12, 0.14) inset, 0 4px 12px rgba(133, 86, 8, 0.10);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-cyber-nameplate.is-founder::after,
:host([data-panel-tone="light"]) .ag-star-cyber-nameplate.is-founder::after,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-cyber-nameplate.is-founder::after,
[data-panel-tone="light"] .ag-star-cyber-nameplate.is-founder::after,
[data-ag-theme="light"] .ag-star-cyber-nameplate.is-founder::after,
[data-ag-page-theme="light"] .ag-star-cyber-nameplate.is-founder::after {
  background: linear-gradient(90deg, transparent, rgba(183, 121, 15, 0.14), transparent);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-nameplate-stamp,
:host([data-panel-tone="light"]) .ag-star-nameplate-stamp,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-nameplate-stamp,
[data-panel-tone="light"] .ag-star-nameplate-stamp,
[data-ag-theme="light"] .ag-star-nameplate-stamp,
[data-ag-page-theme="light"] .ag-star-nameplate-stamp {
  color: #6B4300;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-nameplate-serial,
:host([data-panel-tone="light"]) .ag-star-nameplate-serial,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-nameplate-serial,
[data-panel-tone="light"] .ag-star-nameplate-serial,
[data-ag-theme="light"] .ag-star-nameplate-serial,
[data-ag-page-theme="light"] .ag-star-nameplate-serial {
  border-color: rgba(138, 90, 0, 0.42);
  background: rgba(255, 255, 255, 0.72);
  color: #5C3900;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-nameplate-bottom,
:host([data-panel-tone="light"]) .ag-star-nameplate-bottom,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-nameplate-bottom,
[data-panel-tone="light"] .ag-star-nameplate-bottom,
[data-ag-theme="light"] .ag-star-nameplate-bottom,
[data-ag-page-theme="light"] .ag-star-nameplate-bottom {
  border-top-color: rgba(154, 100, 12, 0.22);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-nameplate-handle,
:host([data-panel-tone="light"]) .ag-star-nameplate-handle,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-nameplate-handle,
[data-panel-tone="light"] .ag-star-nameplate-handle,
[data-ag-theme="light"] .ag-star-nameplate-handle,
[data-ag-page-theme="light"] .ag-star-nameplate-handle {
  color: #6B4300;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-nameplate-seal,
:host([data-panel-tone="light"]) .ag-star-nameplate-seal,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-nameplate-seal,
[data-panel-tone="light"] .ag-star-nameplate-seal,
[data-ag-theme="light"] .ag-star-nameplate-seal,
[data-ag-page-theme="light"] .ag-star-nameplate-seal {
  color: #574C3A;
  opacity: 1;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-locked-chip,
:host([data-panel-tone="light"]) .ag-star-locked-chip,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-locked-chip,
[data-panel-tone="light"] .ag-star-locked-chip,
[data-ag-theme="light"] .ag-star-locked-chip,
:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-back-btn,
:host([data-panel-tone="light"]) .ag-star-back-btn,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-back-btn,
[data-panel-tone="light"] .ag-star-back-btn,
:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cg-preset-founders-locked,
:host([data-panel-tone="light"]) .ag-cg-preset-founders-locked,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-cg-preset-founders-locked,
[data-panel-tone="light"] .ag-cg-preset-founders-locked {
  color: #6B4300 !important;
  border-color: rgba(154, 100, 12, 0.48) !important;
  background: rgba(245, 196, 81, 0.18);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-status-msg.is-ok,
:host([data-panel-tone="light"]) .ag-star-status-msg.is-ok,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-status-msg.is-ok,
[data-panel-tone="light"] .ag-star-status-msg.is-ok,
[data-ag-theme="light"] .ag-star-status-msg.is-ok {
  color: #6B4300;
  border-color: rgba(154, 100, 12, 0.36);
  background: rgba(245, 196, 81, 0.18);
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-star-status-msg.is-warn,
:host([data-panel-tone="light"]) .ag-star-status-msg.is-warn,
[data-theme="light"]:not([data-panel-tone="dark"]) .ag-star-status-msg.is-warn,
[data-panel-tone="light"] .ag-star-status-msg.is-warn,
[data-ag-theme="light"] .ag-star-status-msg.is-warn {
  color: #8A4B08;
  border-color: rgba(183, 121, 15, 0.36);
  background: rgba(245, 196, 81, 0.15);
}

/* === 浅色模式 + 创始流光金专属外观：暖金羊皮纸与深琥珀古铜高可读体系 === */
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]),
:host([data-panel-tone="light"][data-founder-gold-theme="true"]),
[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"],
[data-panel-tone="light"][data-founder-gold-theme="true"],
[data-ag-theme="light"][data-founder-gold-theme="true"],
[data-ag-page-theme="light"][data-founder-gold-theme="true"] {
  --ag-founder-gold-border: rgba(154, 100, 12, 0.42);
  --ag-founder-gold-border-soft: rgba(154, 100, 12, 0.24);
  --ag-founder-gold-divider: rgba(154, 100, 12, 0.16);
  --ag-founder-gold-accent: #8A5A00;
  --ag-founder-gold-graphic: #B7790F;
  --ag-founder-gold-text: #7C4F00;
  --ag-founder-gold-text-strong: #6B4300;
  --ag-founder-gold-glow: rgba(183, 121, 15, 0.10);
  --ag-founder-gold-canvas: #FAF7F0;
  --ag-founder-gold-chrome: #F5EFE2;
  --ag-founder-gold-card: #FDFBF7;
  --ag-founder-gold-elevated: #FFFFFF;
  --ag-founder-gold-ink-primary: #181510;
  --ag-founder-gold-ink-secondary: #574C3A;
  --ag-founder-gold-ink-muted: #665842;
  --ag-founder-gold-ink-faint: #6E614C;
}

/* 1. 浅色流光扫光降为柔和低透香槟微光，零泛白零糊字 */
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .panel-header-bar::after,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .panel-header-bar::after,
[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .panel-header-bar::after,
[data-panel-tone="light"][data-founder-gold-theme="true"] .panel-header-bar::after,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .ag-ns-card::after,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .ag-ns-card::after,
[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .ag-ns-card::after,
[data-panel-tone="light"][data-founder-gold-theme="true"] .ag-ns-card::after {
  background: linear-gradient(90deg, transparent, rgba(183, 121, 15, 0.08), transparent);
}

/* 2. 完整面板外壳、顶栏与内置请求表继承变量 (Light + Founder Gold) */
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]),
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) {
  --ag-unified-bg: #FAF7F0;
  --ag-bg-panel: #FAF7F0;
  --ag-bg-card: #FDFBF7;
  --ag-bg-card-hover: #F5EFE2;
  --ag-bg-subcard: #F5EFE2;
  --ag-bg-status: #F5EFE2;
  --ag-float-bg: #FDFBF7;
  --ag-float-border: rgba(154, 100, 12, 0.28);
  --ag-border-panel: rgba(154, 100, 12, 0.34);
  --ag-border-card: rgba(154, 100, 12, 0.22);
  --ag-border-subcard: rgba(154, 100, 12, 0.18);
  --ag-border-subtle: rgba(154, 100, 12, 0.18);
  --ag-divider: rgba(154, 100, 12, 0.16);
  --ag-text-primary: #181510;
  --ag-text-secondary: #574C3A;
  --ag-text-muted: #665842;
  --ag-text-status: #181510;
  --ag-toolbar-fg: #574C3A;
  --ag-toolbar-fg-hover: #181510;
  --ag-toolbar-bg-hover: rgba(138, 90, 0, 0.07);
  --ag-toolbar-bg-active: rgba(138, 90, 0, 0.12);
  --ag-context-text-default: #181510;
  --ag-speed-default: #574C3A;
  --ag-token-total-default: #574C3A;
  --ag-token-accent-default: #7C4F00;
  --ag-ring-used-default: #8A5A00;
  --ag-ring-track-default: rgba(138, 90, 0, 0.18);
  --ag-btn-bg: #FDFBF7;
  --ag-btn-hover: rgba(183, 121, 15, 0.10);
  --ag-btn-border: rgba(154, 100, 12, 0.26);
  --ag-btn-border-hover: rgba(154, 100, 12, 0.44);
  --ag-btn-text: #181510;
  --ag-pill-muted-bg: #F5EFE2;
  --ag-pill-muted-border: rgba(154, 100, 12, 0.24);
  --ag-pill-muted-text: #574C3A;
  --ag-track-bg: rgba(138, 90, 0, 0.11);
  --ag-bg-input: #FFFFFF;
  --ag-select-option-bg: #FFFFFF;
  --ag-select-option-fg: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #panel,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #panel,
[data-theme="light"]:not([data-panel-tone="dark"]) #panel[data-founder-gold-theme="true"] {
  --ag-host-fg: #181510;
  --ag-host-fg-secondary: #574C3A;
  --ag-host-fg-muted: #665842;
  --ag-panel-card: #FDFBF7;
  --ag-panel-surface: #F5EFE2;
  --ag-panel-inset: #F5EFE2;
  --ag-panel-elevated: #FFFFFF;
  --ag-host-border: rgba(154, 100, 12, 0.22);
  background-color: #FAF7F0;
  color: #181510;
  border-color: var(--ag-founder-gold-border) !important;
  box-shadow: 0 0 0 1px rgba(154, 100, 12, 0.20), 0 14px 34px rgba(68, 46, 8, 0.12), 0 2px 8px rgba(68, 46, 8, 0.06) !important;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .panel-header-bar,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .panel-header-bar,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #dock-aux-context-bar,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #dock-aux-context-bar,
[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .panel-header-bar {
  background-color: #F5EFE2;
  background-image: linear-gradient(135deg, rgba(183, 121, 15, 0.08) 0%, rgba(250, 247, 240, 0.72) 55%, rgba(183, 121, 15, 0.06) 100%) !important;
  border-bottom-color: rgba(154, 100, 12, 0.24) !important;
  color: #181510;
}

/* 3. 完整面板 12 卡工作台与弹出层 (Light + Founder Gold) */
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-root,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #fsp-root,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .fsp-root,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .fsp-root,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-pbar,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #fsp-pbar,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .fsp-pbar,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .fsp-pbar,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-custpop,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #fsp-custpop,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-cpop,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #fsp-cpop,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .fsp-custpop,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .fsp-custpop,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .panel-header-bar[data-fsp-header-merged="true"],
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .panel-header-bar[data-fsp-header-merged="true"] {
  --fsp-canvas: #FAF7F0;
  --fsp-chrome: #F5EFE2;
  --fsp-card: #FDFBF7;
  --fsp-raise: #FFFFFF;
  --fsp-line: rgba(154, 100, 12, 0.16);
  --fsp-line-2: rgba(154, 100, 12, 0.26);
  --fsp-t1: #181510;
  --fsp-t2: #574C3A;
  --fsp-t3: #6E614C;
  --fsp-ink: #181510;
  --fsp-ui-accent: #7C4F00;
  --fsp-track: rgba(138, 90, 0, 0.08);
  --fsp-hover: rgba(138, 90, 0, 0.055);
  --fsp-sel: rgba(183, 121, 15, 0.11);
  --fsp-sbar-bg: rgba(138, 90, 0, 0.08);
  --fsp-ok: #166534;
  --fsp-warn: #8A4B08;
  --fsp-bad: #B91C1C;
  --fsp-c-sys: #8A5A00;
  --fsp-lv3: #8A5A00;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-pbar .fsp-pbtn.fsp-on,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #fsp-pbar .fsp-pbtn.fsp-on,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .fsp-pbar .fsp-pbtn.fsp-on,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .fsp-pbar .fsp-pbtn.fsp-on {
  background: #FFFFFF;
  border-color: rgba(154, 100, 12, 0.42);
  color: #6B4300;
}

/* 4. 精简模式右栏与原生概览融合区 (Light + Founder Gold) */
[data-ag-compact-overview="true"][data-ag-theme="light"][data-founder-gold-theme="true"] {
  background-color: #FAF7F0;
  color: #181510;
}

[data-ag-compact-overview="true"][data-ag-theme="light"][data-founder-gold-theme="true"] > [data-ag-ov-slot="actions"] {
  border-bottom-color: rgba(154, 100, 12, 0.22);
}

[data-ag-compact-overview="true"][data-ag-theme="light"][data-founder-gold-theme="true"] > [data-ag-ov-fused="true"] > button {
  color: #574C3A !important;
}

[data-ag-compact-overview="true"][data-ag-theme="light"][data-founder-gold-theme="true"] > [data-ag-ov-fused="true"] > button:hover {
  background: rgba(138, 90, 0, 0.075) !important;
  color: #181510 !important;
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"],
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"],
[data-ag-native-popover-compact="true"][data-theme="light"][data-founder-gold-theme="true"] {
  --ag-cp-bg: #FAF7F0;
  --ag-cp-card-bg: #FDFBF7;
  --ag-cp-hover: rgba(138, 90, 0, 0.065);
  --ag-cp-line: rgba(154, 100, 12, 0.22);
  --ag-cp-border: rgba(154, 100, 12, 0.28);
  --ag-cp-track: rgba(138, 90, 0, 0.11);
  --ag-cp-text: #181510;
  --ag-cp-sub: #574C3A;
  --ag-cp-muted: #665842;
  --ag-cp-faint: #6E614C;
  --ag-cp-accent: #7C4F00;
  --ag-cp-ac-check: #7C4F00;
  --ag-cp-ok: #166534;
  --ag-cp-warn: #8A4B08;
  --ag-cp-bad: #B91C1C;
  --ag-cp-menu-bg: #FFFFFF;
  --ag-cp-menu-border: rgba(154, 100, 12, 0.26);
  --ag-cp-menu-active: rgba(183, 121, 15, 0.11);
  --ag-cp-menu-shadow: 0 10px 26px rgba(68, 46, 8, 0.14);
  --ag-cp-ac-pill-bg: rgba(183, 121, 15, 0.09);
  --ag-cp-ac-pill-hover: rgba(183, 121, 15, 0.15);
  --ag-cp-warn-bg: rgba(183, 121, 15, 0.10);
  --ag-cp-warn-border: rgba(154, 100, 12, 0.32);
  --ag-cp-bad-bg: rgba(185, 28, 28, 0.08);
  --ag-cp-bad-border: rgba(185, 28, 28, 0.28);
  color: #181510;
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .ag-cp-kx-wrap,
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"] .ag-cp-kx-wrap {
  background: #F5EFE2;
  border-color: rgba(154, 100, 12, 0.24);
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .ag-cp-kx-badge,
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"] .ag-cp-kx-badge {
  background: rgba(183, 121, 15, 0.15);
  color: #6B4300;
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .ag-cp-chip:not(.is-reported):not(.is-warm),
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"] .ag-cp-chip:not(.is-reported):not(.is-warm) {
  border-color: rgba(154, 100, 12, 0.28);
  background: #FDFBF7;
  color: #574C3A;
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .acv-qp-pill,
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"] .acv-qp-pill,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .acv-qp-pill,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .acv-qp-pill {
  border-color: rgba(154, 100, 12, 0.28);
  background: #FDFBF7;
  color: #574C3A;
}

#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .acv-qp-pill:hover,
#ag-compact-right-pane-root[data-panel-tone="light"][data-founder-gold-theme="true"] .acv-qp-pill:hover,
:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .acv-qp-pill:hover,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .acv-qp-pill:hover {
  border-color: rgba(154, 100, 12, 0.48);
  background: #F5EFE2;
  color: #181510;
}

/* 5. 宿主设置页与分段滑块激活态高对比古铜金文字 (Light + Founder Gold) */
:is(
  #ag-cm-host-settings-page,
  #ag-cm-host-compact-page,
  #ag-cm-host-accounts-page,
  #ag-cm-host-models-page,
  #ag-cm-host-usage-billing-page,
  #ag-cm-host-composer-glow-page
):is([data-theme="light"]:not([data-panel-tone="dark"]), [data-panel-tone="light"])[data-founder-gold-theme="true"] {
  --ag-hs-surface: #FAF7F0;
  --ag-host-fg: #181510;
  --ag-host-fg-secondary: #574C3A;
  --ag-host-fg-muted: #665842;
  --ag-panel-card: #FDFBF7;
  --ag-panel-surface: #F5EFE2;
  --ag-host-border: rgba(154, 100, 12, 0.22);
  background-color: #FAF7F0;
  color: #181510;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]),
:host([data-panel-tone="light"][data-founder-gold-theme="true"]),
:host(:not([data-panel-tone="dark"])) .ag-ns-page[data-theme="light"][data-founder-gold-theme="true"],
.ag-ns-page[data-panel-tone="light"][data-founder-gold-theme="true"] {
  --ag-ns-bg-content: #FAF7F0;
  --ag-ns-surface: #FAF7F0;
  --ag-ns-bg: #FAF7F0;
  --ag-ns-card-bg: #FDFBF7;
  --ag-ns-inset-bg: #F5EFE2;
  --ag-ns-border: rgba(154, 100, 12, 0.24);
  --ag-ns-text: #181510;
  --ag-ns-muted: #574C3A;
  --ag-ns-bg-card: #FDFBF7;
  --ag-ns-bg-card-subtle: rgba(183, 121, 15, 0.04);
  --ag-ns-bg-inset: #F5EFE2;
  --ag-ns-bg-modal: #FFFFFF;
  --ag-ns-bg-seg-active: #FFFFFF;
  --ag-ns-bg-btn: #FDFBF7;
  --ag-ns-bg-input: #FFFFFF;
  --ag-ns-border-card: rgba(154, 100, 12, 0.24);
  --ag-ns-border-divider: rgba(154, 100, 12, 0.16);
  --ag-ns-border-control: rgba(154, 100, 12, 0.30);
  --ag-ns-text-primary: #181510;
  --ag-ns-text-secondary: #574C3A;
  --ag-ns-text-muted: #665842;
  --ag-ns-glass-tab-text: #574C3A;
  --ag-ns-glass-tab-text-hover: #181510;
  --ag-ns-glass-tab-text-active: #6B4300;
  --ag-ns-switch-on: #8A5A00;
  --ag-ns-switch-on-border: rgba(138, 90, 0, 0.34);
  --ag-ns-accent: #8A5A00;
  --ag-ns-accent-border: #8A5A00;
  --ag-ns-accent-text: #7C4F00;
  --ag-ns-accent-soft: #7C4F00;
  --ag-ns-dd-menu-bg: #FFFFFF;
  --ag-ns-dd-menu-border: rgba(154, 100, 12, 0.24);
  --ag-ns-dd-item-hover: rgba(183, 121, 15, 0.08);
  --ag-ns-warn: #8A4B08;
  --ag-ns-ok: #166534;
  --ag-ns-danger: #B91C1C;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .ag-ns-seg-btn.is-active,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) .ag-ns-seg-btn.is-active,
[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active,
[data-panel-tone="light"][data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active,
[data-ag-theme="light"][data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active,
[data-ag-page-theme="light"][data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active,
[data-theme="light"]:not([data-panel-tone="dark"]) [data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active,
[data-panel-tone="light"] [data-founder-gold-theme="true"] .ag-ns-seg-btn.is-active {
  border-color: rgba(154, 100, 12, 0.42);
  color: #6B4300;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #ag-ac-root,
:host([data-panel-tone="light"][data-founder-gold-theme="true"]) #ag-ac-root {
  --ag-ns-accent: #8A5A00;
  --ag-ns-accent-border: #8A5A00;
  --ag-ns-accent-text: #7C4F00;
  --ag-ns-accent-soft: #7C4F00;
  --ag-ns-switch-on: #8A5A00;
  --ag-ns-switch-on-border: rgba(138, 90, 0, 0.34);
}

/* 6. 个人主页与跨会话统计页 (Light + Founder Gold) */
#ag-profile-home-page[data-ag-page-theme="light"][data-founder-gold-theme="true"],
#ag-context-insights-page[data-ag-page-theme="light"][data-founder-gold-theme="true"] {
  --ag-si-page-bg: #FAF7F0;
  --background: #FAF7F0;
  --foreground: #181510;
  --card: #FDFBF7;
  --card-foreground: #181510;
  --popover: #FFFFFF;
  --popover-foreground: #181510;
  --secondary: rgba(138, 90, 0, 0.065);
  --muted: rgba(138, 90, 0, 0.065);
  --muted-foreground: #574C3A;
  --border: rgba(154, 100, 12, 0.22);
  --input: rgba(154, 100, 12, 0.26);
  --ag-host-fg: #181510;
  --ag-host-fg-secondary: #574C3A;
  --ag-host-fg-muted: #665842;
  --ag-panel-card: #FDFBF7;
  --ag-panel-surface: #F5EFE2;
  --ag-panel-inset: #F5EFE2;
  --ag-panel-elevated: #FFFFFF;
  --ag-host-border: rgba(154, 100, 12, 0.22);
  background-color: #FAF7F0 !important;
  color: #181510 !important;
}

#ag-profile-home-page[data-ag-page-theme="light"][data-founder-gold-theme="true"] .ag-ph-card,
#ag-profile-home-page[data-ag-page-theme="light"][data-founder-gold-theme="true"] .ag-ph-ctrl-bar,
#ag-context-insights-page[data-ag-page-theme="light"][data-founder-gold-theme="true"] .ag-ci-session-card {
  background: #FDFBF7;
  border-color: rgba(154, 100, 12, 0.22);
}

#ag-profile-home-page[data-ag-page-theme="light"][data-founder-gold-theme="true"] .ag-ph-capsule-strip {
  background: #F5EFE2;
  border-color: rgba(154, 100, 12, 0.22);
}

/* 后台不可见与减弱动效时零 CPU 消耗暂停并解除动画合成层 */
[data-founder-gold-paused="true"] .panel-header-bar::after,
[data-founder-gold-paused="true"] .ag-ns-card::after,
[data-founder-gold-paused="true"] .ag-star-corner-pill.is-founder::after,
[data-founder-gold-paused="true"] .ag-star-cyber-nameplate.is-founder::after,
:host([data-founder-gold-paused="true"]) .panel-header-bar::after,
:host([data-founder-gold-paused="true"]) .ag-ns-card::after,
:host([data-founder-gold-paused="true"]) .ag-star-corner-pill.is-founder::after,
:host([data-founder-gold-paused="true"]) .ag-star-cyber-nameplate.is-founder::after {
  animation: none !important;
  animation-play-state: paused !important;
  will-change: auto !important;
}

@media (prefers-reduced-motion: reduce) {
  .panel-header-bar::after,
  .ag-ns-card::after,
  .ag-star-corner-pill.is-founder::after,
  .ag-star-cyber-nameplate.is-founder::after {
    animation: none !important;
    opacity: 0 !important;
  }
}
`;
  }

  function buildFounderThemeRowHtml() {
    return `
      <div id="ag-ns-row-founder-gold-theme" class="ag-ns-row" data-star-badge-theme-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-founderGoldTheme" class="ag-ns-row-title" data-i18n="starBadge.theme.rowTitle">Founders Gold Exclusive Look</div>
          <div id="ag-ns-desc-founderGoldTheme" class="ag-ns-row-desc" data-i18n="starBadge.theme.rowDescLocked">5K Star keepsake gilded black-gold look, drop a Star to unlock as a memento</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-founder-theme-locked" class="ag-star-locked-chip" data-star-action="jumpToClaim" data-i18n="starBadge.theme.optionLocked">✦ Founders Gold · Locked · First 5,000 Stars</button>
          <button type="button" id="ag-ns-sw-founderGoldTheme" class="ag-ns-switch" role="switch" aria-checked="false" aria-labelledby="ag-ns-title-founderGoldTheme" aria-describedby="ag-ns-desc-founderGoldTheme" data-star-action="toggleTheme" hidden></button>
        </div>
      </div>`;
  }

  function buildStarBadgeUnclaimedInnerHtml() {
    const ghSvg14 = buildGithubOctocatSvgHtml(14);
    return `
        <div id="ag-star-progress-block" hidden>
          <div class="ag-star-inline-meta">
            <span id="ag-star-progress-stars"></span>
            <span id="ag-star-progress-rem"></span>
          </div>
          <div class="ag-star-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-i18n-aria="starBadge.card.title" aria-label="Please Drop a Star · 5K Cyber Nameplate" id="ag-star-progress-track">
            <div id="ag-star-progress-fill" class="ag-star-progress-fill" style="width:0%"></div>
          </div>
          <div id="ag-star-progress-dist" class="ag-ns-row-desc" style="margin-top:4px"></div>
        </div>

        <div id="ag-star-oneclick-wrap" style="margin-top:8px" hidden>
          <button type="button" id="ag-star-btn-oneclick" class="ag-star-btn is-gold is-oneclick" data-star-action="oneClickStar" data-testid="ag-star-settings-oneclick-btn">${ghSvg14}<span id="ag-star-btn-oneclick-text">★ One-Click Star &amp; Mint in App</span></button>
        </div>

        <div class="ag-star-inline-form" style="margin-top:8px">
          <input type="text" id="ag-star-username-input" class="ag-star-input" autocomplete="off" spellcheck="false"
            data-i18n-placeholder="starBadge.card.usernamePlaceholder"
            data-i18n-aria="starBadge.card.usernameLabel"
            placeholder="Enter your GitHub username" aria-label="GitHub Username" />
          <button type="button" id="ag-star-btn-open-repo" class="ag-star-btn" data-star-action="openRepo">${ghSvg14}<span data-i18n="starBadge.card.openRepo">Drop a Star on GitHub</span></button>
          <button type="button" id="ag-star-btn-verify" class="ag-star-btn is-gold" data-star-action="verify" data-i18n="starBadge.card.verifyClaim">Starred · Mint Permanent Nameplate</button>
        </div>
        <div id="ag-star-privacy-note" class="ag-ns-row-desc" style="margin-top:6px" data-i18n="starBadge.inline.privacyNote">No OAuth needed, username stays local and uses public read-only API</div>`;
  }

  function buildStarBadgeSettingsCardHtml() {
    const ghSvg14 = buildGithubOctocatSvgHtml(14);
    return `
    <div id="ag-ns-star-badge-card" class="ag-star-settings-card" data-star-badge-card="true">
      <button type="button" id="ag-star-btn-back-prev" class="ag-star-back-btn" data-star-action="backPrev" data-i18n="starBadge.card.backToPrev" hidden>← Back to previous setting</button>
      <div class="ag-star-inline-head">
        <div class="ag-ns-row-text">
          <div id="ag-star-card-title" class="ag-ns-row-title" style="display:inline-flex;align-items:center;gap:6px">${ghSvg14}<span data-i18n="starBadge.card.title">Please Drop a Star · 5K Cyber Nameplate</span></div>
          <div id="ag-star-card-subtitle" class="ag-ns-row-desc" data-i18n="starBadge.card.subtitle">Used it for a while and found it helpful? Please drop a Star, I really need your Star · First 5,000 receive a unique numbered cyber nameplate and the Founders Gold look as a keepsake</div>
        </div>
      </div>

      <div id="ag-star-unclaimed-box" data-dynamic-clearable="true">${buildStarBadgeUnclaimedInnerHtml()}
      </div>

      <div id="ag-star-claimed-box" hidden>
        <div id="ag-star-nameplate" class="ag-star-cyber-nameplate is-founder" data-testid="ag-star-cyber-nameplate">
          <div class="ag-star-nameplate-top">
            <div class="ag-star-nameplate-stamp">${ghSvg14}<span id="ag-star-plaque">✦ GENESIS NO.0001</span></div>
            <span id="ag-star-nameplate-serial" class="ag-star-nameplate-serial">NO. 0001 / 5000</span>
          </div>
          <div class="ag-star-nameplate-bottom">
            <span id="ag-star-bound-user" class="ag-star-nameplate-handle">@github</span>
            <span id="ag-star-sealed-note" class="ag-star-nameplate-seal" data-i18n="starBadge.card.sealedNote">Sealed once on this device · Permanent</span>
          </div>
        </div>
        <div id="ag-star-unlocked-summary" class="ag-ns-row-desc" style="margin-top:6px"></div>

        <div class="ag-ns-row ag-star-card-theme-row">
          <div class="ag-ns-row-text">
            <div id="ag-star-theme-title" class="ag-ns-row-title" data-i18n="starBadge.card.themeSwitchTitle">Enable Founders Gold Theme</div>
            <div id="ag-star-theme-desc" class="ag-ns-row-desc" data-i18n="starBadge.card.themeSwitchDesc">Applies 24K gilded accents with GPU-composited gold shimmer and unlocks the Founders Gold input glow preset</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-star-card-sw-theme" class="ag-ns-switch" role="switch" aria-checked="false" aria-labelledby="ag-star-theme-title" aria-describedby="ag-star-theme-desc" data-star-action="toggleTheme"></button>
          </div>
        </div>

        <div class="ag-star-inline-form" style="margin-top:6px">
          <button type="button" id="ag-star-btn-claimed-repo" class="ag-star-btn" data-star-action="openRepo">${ghSvg14}<span data-i18n="starBadge.card.visitRepoShort">Visit Repo</span></button>
        </div>
      </div>

      <div id="ag-star-row-header-prompt" class="ag-ns-row ag-star-card-theme-row" data-testid="ag-star-row-header-prompt">
        <div class="ag-ns-row-text">
          <div id="ag-star-header-prompt-title" class="ag-ns-row-title" data-i18n="starBadge.card.showHeaderPromptTitle">Show GitHub star prompt in header</div>
          <div id="ag-star-header-prompt-desc" class="ag-ns-row-desc" data-i18n="starBadge.card.showHeaderPromptDesc">Display the star progress pill in Full and Compact views</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-star-card-sw-header-prompt" class="ag-ns-switch" role="switch" aria-checked="true" aria-labelledby="ag-star-header-prompt-title" aria-describedby="ag-star-header-prompt-desc" data-star-action="toggleHeaderPrompt" data-testid="ag-star-card-sw-header-prompt"></button>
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

  function isImeComposingKeyEvent(ev) {
    return Boolean(ev && (ev.isComposing || ev.keyCode === 229));
  }

  function bindStarBadgeUnclaimedControls(root, callbacks = {}) {
    if (!root) return;
    const openRepoBtn = byId(root, 'ag-star-btn-open-repo');
    const oneClickBtn = byId(root, 'ag-star-btn-oneclick');
    const verifyBtn = byId(root, 'ag-star-btn-verify');
    const usernameInput = byId(root, 'ag-star-username-input');

    const triggerVerify = () => {
      const currentInput = byId(root, 'ag-star-username-input');
      const uname = sanitizeGithubUsernameInput(currentInput?.value);
      if (currentInput && uname && currentInput.value !== uname) {
        currentInput.value = uname;
      }
      if (typeof callbacks.onVerify === 'function') {
        callbacks.onVerify({ username: uname });
      }
    };

    const triggerOneClick = () => {
      if (typeof callbacks.onOneClickStar === 'function') {
        callbacks.onOneClickStar();
      } else if (typeof callbacks.onVerify === 'function') {
        callbacks.onVerify({ oneClick: true });
      }
    };

    if (openRepoBtn && !openRepoBtn.__agStarControlBound) {
      openRepoBtn.__agStarControlBound = true;
      openRepoBtn.addEventListener?.('click', () => callbacks.onOpenRepo?.());
    }
    if (oneClickBtn && !oneClickBtn.__agStarControlBound) {
      oneClickBtn.__agStarControlBound = true;
      oneClickBtn.addEventListener?.('click', triggerOneClick);
    }
    if (verifyBtn && !verifyBtn.__agStarControlBound) {
      verifyBtn.__agStarControlBound = true;
      verifyBtn.addEventListener?.('click', triggerVerify);
    }
    if (usernameInput && !usernameInput.__agStarControlBound) {
      usernameInput.__agStarControlBound = true;
      usernameInput.addEventListener?.('keydown', (e) => {
        if (isImeComposingKeyEvent(e)) return;
        if (e && e.key === 'Enter') {
          e.preventDefault?.();
          triggerVerify();
        }
      });
    }
  }

  function initStarBadgeSettings(root, callbacks = {}) {
    if (!root) return;
    const card = byId(root, 'ag-ns-star-badge-card');
    if (!card) return;
    card.__agStarBadgeCallbacks = callbacks;
    if (card.__agStarBadgeBound) {
      bindStarBadgeUnclaimedControls(root, callbacks);
      return;
    }
    card.__agStarBadgeBound = true;

    const lockedBtn = byId(root, 'ag-ns-btn-founder-theme-locked');
    const rowThemeSw = byId(root, 'ag-ns-sw-founderGoldTheme');
    const cardThemeSw = byId(root, 'ag-star-card-sw-theme');
    const headerPromptSw = byId(root, 'ag-star-card-sw-header-prompt');
    const backBtn = byId(root, 'ag-star-btn-back-prev');
    const claimedRepoBtn = byId(root, 'ag-star-btn-claimed-repo');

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
    headerPromptSw?.addEventListener?.('click', () => {
      if (typeof callbacks.onToggleHeaderPrompt === 'function') {
        callbacks.onToggleHeaderPrompt();
      }
    });
    backBtn?.addEventListener?.('click', () => {
      if (typeof callbacks.onBackToPrevious === 'function') {
        callbacks.onBackToPrevious();
      }
    });
    claimedRepoBtn?.addEventListener?.('click', () => callbacks.onOpenRepo?.());
    bindStarBadgeUnclaimedControls(root, callbacks);
  }

  function renderStarBadgeSettings(root, rawBadge, opts = {}) {
    if (!root) return;
    const badge = normalizeStarBadgeState(rawBadge);
    const tFn = opts.t;
    const locale = opts.locale || 'en-US';
    const vm = buildStarBadgeViewModel(badge, {
      t: tFn,
      locale,
      oneClickStarAvailable: opts.oneClickStarAvailable === true,
      detectedGithubUser: opts.detectedGithubUser || null
    });
    const busy = Boolean(opts.busy);
    const statusMessage = typeof opts.statusMessage === 'string' ? opts.statusMessage : '';
    const statusTone = opts.statusTone === 'ok' ? 'ok' : (opts.statusTone === 'warn' ? 'warn' : '');
    const returnSource = opts.returnSource || null;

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

    const backBtn = byId(root, 'ag-star-btn-back-prev');
    if (backBtn) {
      backBtn.hidden = !returnSource;
      backBtn.textContent = tr(tFn, 'starBadge.card.backToPrev');
    }

    const card = byId(root, 'ag-ns-star-badge-card');
    const unclaimedBox = byId(root, 'ag-star-unclaimed-box');
    const claimedBox = byId(root, 'ag-star-claimed-box');
    if (unclaimedBox) {
      unclaimedBox.hidden = badge.claimed;
      if (badge.claimed && unclaimedBox.getAttribute?.('data-dynamic-clearable') === 'true') {
        const currentNodes = unclaimedBox.childNodes && unclaimedBox.childNodes.length
          ? Array.from(unclaimedBox.childNodes)
          : (unclaimedBox.children && unclaimedBox.children.length ? Array.from(unclaimedBox.children) : []);
        if (currentNodes.length > 0) {
          unclaimedBox.__agStarCachedNodes = currentNodes;
        }
        if (typeof unclaimedBox.removeChild === 'function' && unclaimedBox.firstChild) {
          while (unclaimedBox.firstChild) {
            unclaimedBox.removeChild(unclaimedBox.firstChild);
          }
        } else {
          unclaimedBox.innerHTML = '';
        }
      } else if (!badge.claimed) {
        const hasChildren = Boolean(
          (unclaimedBox.children && unclaimedBox.children.length > 0)
          || (unclaimedBox.childNodes && unclaimedBox.childNodes.length > 0)
        );
        if (!hasChildren) {
          if (Array.isArray(unclaimedBox.__agStarCachedNodes) && unclaimedBox.__agStarCachedNodes.length > 0) {
            for (const cachedNode of unclaimedBox.__agStarCachedNodes) {
              unclaimedBox.appendChild?.(cachedNode);
            }
          } else {
            unclaimedBox.innerHTML = buildStarBadgeUnclaimedInnerHtml();
          }
          if (card && card.__agStarBadgeCallbacks) {
            bindStarBadgeUnclaimedControls(root, card.__agStarBadgeCallbacks);
          }
        }
      }
    }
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
        if (progTrack) {
          progTrack.setAttribute('role', 'progressbar');
          progTrack.setAttribute('aria-valuemin', '0');
          progTrack.setAttribute('aria-valuemax', '100');
          progTrack.setAttribute('aria-valuenow', String(Math.round(vm.progressPct)));
          progTrack.setAttribute('aria-label', vm.starsLabel || tr(tFn, 'starBadge.card.title'));
        }
        if (progFill && progFill.style) progFill.style.width = `${vm.progressPct}%`;
        if (progDist) progDist.textContent = vm.distanceText;
      }

      const oneClickWrap = byId(root, 'ag-star-oneclick-wrap');
      const oneClickBtn = byId(root, 'ag-star-btn-oneclick');
      const oneClickText = byId(root, 'ag-star-btn-oneclick-text');
      if (oneClickWrap) oneClickWrap.hidden = !vm.oneClickStarAvailable;
      if (oneClickBtn) oneClickBtn.disabled = busy;
      if (oneClickText && vm.oneClickStarAvailable) {
        oneClickText.textContent = busy ? tr(tFn, 'starBadge.card.verifying') : vm.oneClickBtnText;
      }

      const usernameInput = byId(root, 'ag-star-username-input');
      if (usernameInput) {
        usernameInput.setAttribute('aria-label', tr(tFn, 'starBadge.card.usernameLabel'));
        usernameInput.placeholder = tr(tFn, 'starBadge.card.usernamePlaceholder');
        if (root.activeElement !== usernameInput && badge.username && !usernameInput.value) {
          usernameInput.value = badge.username;
        }
      }
      const openRepoBtn = byId(root, 'ag-star-btn-open-repo');
      const openRepoSpan = openRepoBtn?.querySelector?.('[data-i18n="starBadge.card.openRepo"]');
      if (openRepoSpan) {
        openRepoSpan.textContent = tr(tFn, 'starBadge.card.openRepo');
      }
      const privacyNote = byId(root, 'ag-star-privacy-note');
      if (privacyNote) {
        privacyNote.textContent = tr(tFn, 'starBadge.inline.privacyNote');
      }
      const verifyBtn = byId(root, 'ag-star-btn-verify');
      if (verifyBtn) {
        verifyBtn.disabled = busy;
        verifyBtn.textContent = busy
          ? tr(tFn, 'starBadge.card.verifying')
          : tr(tFn, 'starBadge.card.verifyClaim');
      }
    } else {
      const nameplate = byId(root, 'ag-star-nameplate');
      if (nameplate) {
        nameplate.classList?.toggle?.('is-founder', vm.isFounder);
        nameplate.classList?.toggle?.('is-early', !vm.isFounder);
      }
      const plaque = byId(root, 'ag-star-plaque');
      if (plaque) plaque.textContent = vm.badgeLabel;
      const serialEl = byId(root, 'ag-star-nameplate-serial');
      if (serialEl) serialEl.textContent = vm.nameplateSerial;
      const boundEl = byId(root, 'ag-star-bound-user');
      if (boundEl) boundEl.textContent = vm.boundAccountText;
      const sealedEl = byId(root, 'ag-star-sealed-note');
      if (sealedEl) sealedEl.textContent = vm.sealedNoteText;
      const unlockedEl = byId(root, 'ag-star-unlocked-summary');
      if (unlockedEl) unlockedEl.textContent = vm.unlockedText;
      const cardSw = byId(root, 'ag-star-card-sw-theme');
      if (cardSw) {
        cardSw.setAttribute('aria-checked', badge.founderThemeActive ? 'true' : 'false');
        cardSw.classList?.toggle?.('is-on', badge.founderThemeActive);
      }
    }

    const headerPromptTitle = byId(root, 'ag-star-header-prompt-title');
    const headerPromptDesc = byId(root, 'ag-star-header-prompt-desc');
    const headerPromptSw = byId(root, 'ag-star-card-sw-header-prompt');
    if (headerPromptTitle) {
      headerPromptTitle.textContent = tr(tFn, 'starBadge.card.showHeaderPromptTitle');
    }
    if (headerPromptDesc) {
      headerPromptDesc.textContent = tr(tFn, 'starBadge.card.showHeaderPromptDesc');
    }
    if (headerPromptSw) {
      const showHeaderPrompt = !badge.hideCornerProgress;
      headerPromptSw.setAttribute('aria-checked', showHeaderPrompt ? 'true' : 'false');
      headerPromptSw.classList?.toggle?.('is-on', showHeaderPrompt);
    }

    const msgEl = byId(root, 'ag-star-status-msg');
    if (msgEl) {
      msgEl.hidden = !statusMessage;
      msgEl.textContent = statusMessage;
      msgEl.classList?.toggle?.('is-ok', statusTone === 'ok');
      msgEl.classList?.toggle?.('is-warn', statusTone === 'warn');
    }
  }

  function focusStarBadgeClaimCard(root) {
    if (!root) return false;
    const card = byId(root, 'ag-ns-star-badge-card');
    const inp = byId(root, 'ag-star-username-input');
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

  function buildInlineCyberNameplateEl(doc, vm) {
    const plate = doc.createElement('div');
    plate.className = `ag-star-cyber-nameplate${vm.isFounder ? ' is-founder' : ' is-early'}`;
    plate.setAttribute('data-testid', 'ag-star-inline-nameplate');

    const top = doc.createElement('div');
    top.className = 'ag-star-nameplate-top';

    const stamp = doc.createElement('span');
    stamp.className = 'ag-star-nameplate-stamp';
    const logo = createGithubOctocatSvgEl(doc, 14);
    if (logo) stamp.appendChild(logo);
    const labelSpan = doc.createElement('span');
    labelSpan.textContent = vm.badgeLabel;
    stamp.appendChild(labelSpan);

    const serial = doc.createElement('span');
    serial.className = 'ag-star-nameplate-serial';
    serial.textContent = vm.nameplateSerial;

    top.appendChild(stamp);
    top.appendChild(serial);
    plate.appendChild(top);

    const bottom = doc.createElement('div');
    bottom.className = 'ag-star-nameplate-bottom';
    const handle = doc.createElement('span');
    handle.className = 'ag-star-nameplate-handle';
    handle.textContent = vm.boundAccountText;
    const seal = doc.createElement('span');
    seal.className = 'ag-star-nameplate-seal';
    seal.textContent = vm.sealedNoteText;
    bottom.appendChild(handle);
    bottom.appendChild(seal);
    plate.appendChild(bottom);

    return plate;
  }

  function createStarBadgePanelController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const shadow = opts.shadow || null;
    const getT = () => (typeof opts.t === 'function' ? opts.t : null);
    const getLocale = () => (typeof opts.getLocale === 'function' ? opts.getLocale() : 'en-US');

    let currentBadge = normalizeStarBadgeState(opts.initialBadge);
    let oneClickStarAvailable = Boolean(opts.oneClickStarAvailable === true);
    let detectedGithubUser = isValidGithubUsername(opts.detectedGithubUser) ? String(opts.detectedGithubUser).trim() : null;
    let inlineOpen = false;
    let busy = false;
    let statusMessage = '';
    let statusTone = '';
    let disposed = false;

    const resolveHeaderActions = () => {
      if (!shadow) return null;
      return shadow.querySelector?.('#panel .panel-header-actions')
        || shadow.querySelector?.('.panel-header-actions.ctx-header-actions')
        || shadow.querySelector?.('#dock-aux-context-bar .panel-header-actions')
        || null;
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
    let expandTriggerBtn = null;
    let lastTriggerBtn = null;

    function syncTriggerAriaExpanded() {
      if (expandTriggerBtn && typeof expandTriggerBtn.setAttribute === 'function') {
        expandTriggerBtn.setAttribute('aria-expanded', inlineOpen ? 'true' : 'false');
        expandTriggerBtn.setAttribute('aria-controls', 'ag-star-inline-bar');
      }
    }

    function closeInlineBar(closeOpts = {}) {
      if (!inlineOpen) return;
      inlineOpen = false;
      renderInlineBar();
      if (closeOpts.restoreFocus) {
        const target = (lastTriggerBtn && lastTriggerBtn.isConnected !== false)
          ? lastTriggerBtn
          : expandTriggerBtn;
        if (target && typeof target.focus === 'function' && target.isConnected !== false) {
          try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { } }
        }
      }
    }

    function onInlineKeyDown(e) {
      if (!inlineOpen || disposed) return;
      if (isImeComposingKeyEvent(e)) return;
      const k = e?.key || e?.code || '';
      if (k === 'Escape' || k === 'Esc') {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        closeInlineBar({ restoreFocus: true });
      }
    }

    function unmountPill() {
      inlineOpen = false;
      if (inlineBarEl) {
        inlineBarEl.hidden = true;
      }
      if (pillEl) {
        try {
          if (typeof pillEl.remove === 'function') pillEl.remove();
          else if (pillEl.parentElement && typeof pillEl.parentElement.removeChild === 'function') {
            pillEl.parentElement.removeChild(pillEl);
          }
        } catch { }
        pillEl = null;
      }
      expandTriggerBtn = null;
      lastTriggerBtn = null;
    }

    function triggerDismiss() {
      currentBadge = { ...currentBadge, hideCornerProgress: true };
      unmountPill();
      opts.onDismiss?.();
    }

    function ensureDom() {
      if (!doc || !shadow) return false;
      if (currentBadge.hideCornerProgress) {
        unmountPill();
        return false;
      }
      const actions = resolveHeaderActions();
      const panelEl = resolvePanelEl();
      if (!actions || !panelEl) return false;

      if (!pillEl) {
        pillEl = doc.createElement('div');
        pillEl.id = 'ag-star-corner-pill';
        pillEl.className = 'ag-star-corner-pill';
        pillEl.setAttribute('data-testid', 'ag-star-corner-pill');
      }

      if (pillEl.parentElement !== actions || (pillEl.isConnected === false && actions.isConnected !== false)) {
        const quickPortalEl = actions.querySelector?.('#acv-quick-portal-topbar') || null;
        const ghBtn = actions.querySelector?.('#btn-github-repo') || resolveGithubBtn();
        if (quickPortalEl && quickPortalEl.parentElement === actions && quickPortalEl !== pillEl) {
          actions.insertBefore(pillEl, quickPortalEl);
        } else if (ghBtn && ghBtn.parentElement === actions && ghBtn !== pillEl) {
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
        inlineBarEl.setAttribute('role', 'region');
        inlineBarEl.hidden = true;
        inlineBarEl.addEventListener('keydown', onInlineKeyDown);
      }

      if (inlineBarEl.parentElement !== panelEl || (inlineBarEl.isConnected === false && panelEl.isConnected !== false)) {
        const headerBar = panelEl.querySelector?.('.panel-header-bar');
        if (headerBar && headerBar.parentElement === panelEl && headerBar.nextSibling && headerBar.nextSibling !== inlineBarEl) {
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
      const vm = buildStarBadgeViewModel(currentBadge, {
        t: tFn,
        locale: getLocale(),
        oneClickStarAvailable,
        detectedGithubUser
      });
      if (vm.hideCornerProgress) {
        unmountPill();
        return;
      }
      const setPillFlag = (cls, on) => {
        if (pillEl.classList && typeof pillEl.classList.toggle === 'function') {
          pillEl.classList.toggle(cls, Boolean(on));
          return;
        }
        const parts = String(pillEl.className || '').split(/\s+/).filter(Boolean);
        const set = new Set(parts);
        if (on) set.add(cls);
        else set.delete(cls);
        pillEl.className = Array.from(set).join(' ');
      };
      setPillFlag('is-founder', vm.mode === 'claimed' && vm.isFounder);
      setPillFlag('is-early', vm.mode === 'claimed' && !vm.isFounder);
      setPillFlag('is-unclaimed', vm.mode !== 'claimed');
      if (typeof pillEl.replaceChildren === 'function') {
        pillEl.replaceChildren();
      } else if (Array.isArray(pillEl.children)) {
        pillEl.children.length = 0;
      }
      pillEl.innerHTML = '';

      if (vm.mode === 'claimed') {
        const badgeBtn = doc.createElement('button');
        badgeBtn.type = 'button';
        badgeBtn.className = 'ag-star-corner-seg-btn';
        badgeBtn.setAttribute('data-testid', 'ag-star-corner-badge-btn');
        const ghIcon = createGithubOctocatSvgEl(doc, 14);
        if (ghIcon) badgeBtn.appendChild(ghIcon);
        const sym = vm.isFounder ? '✦' : '◈';
        const compactLabel = `${sym} NO.${vm.formattedBadgeNumber}`;
        const tightLabel = `${sym}#${vm.formattedBadgeNumber}`;
        badgeBtn.setAttribute('data-full-label', vm.badgeLabel);
        badgeBtn.setAttribute('data-compact-label', compactLabel);
        badgeBtn.setAttribute('data-tight-label', tightLabel);
        const auxBarEl = shadow?.getElementById?.('dock-aux-context-bar') || shadow?.querySelector?.('#dock-aux-context-bar') || null;
        const densityNow = auxBarEl?.getAttribute?.('data-aux-bar-density') || '';
        const textSpan = doc.createElement('span');
        textSpan.className = 'ag-star-badge-text';
        textSpan.textContent = densityNow === 'tight'
          ? tightLabel
          : (densityNow === 'compact' ? compactLabel : vm.badgeLabel);
        badgeBtn.appendChild(textSpan);
        badgeBtn.title = vm.unlockedText;
        expandTriggerBtn = badgeBtn;
        syncTriggerAriaExpanded();
        badgeBtn.addEventListener('click', (e) => {
          e.stopPropagation?.();
          lastTriggerBtn = badgeBtn;
          if (inlineOpen) {
            closeInlineBar({ restoreFocus: false });
          } else {
            inlineOpen = true;
            renderInlineBar();
          }
        });
        pillEl.appendChild(badgeBtn);
        return;
      }

      const starsBtn = doc.createElement('button');
      starsBtn.type = 'button';
      starsBtn.className = 'ag-star-corner-seg-btn';
      starsBtn.setAttribute('data-testid', 'ag-star-corner-stars-btn');
      const ghIcon = createGithubOctocatSvgEl(doc, 14);
      if (ghIcon) starsBtn.appendChild(ghIcon);

      const compactStarsK = vm.hasNumericCount && Number.isFinite(Number(vm.totalStars))
        ? (Number(vm.totalStars) >= 1000
          ? `${(Math.floor(Number(vm.totalStars) / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`
          : String(Math.round(Number(vm.totalStars))))
        : '';
      const compactStarLabel = compactStarsK ? `★ ${compactStarsK}` : '★ Star';
      const tightStarLabel = compactStarsK ? `★${compactStarsK}` : '★';
      starsBtn.setAttribute('data-full-label', vm.starsLabel);
      starsBtn.setAttribute('data-compact-label', compactStarLabel);
      starsBtn.setAttribute('data-tight-label', tightStarLabel);
      const auxBarEl = shadow?.getElementById?.('dock-aux-context-bar') || shadow?.querySelector?.('#dock-aux-context-bar') || null;
      const densityNow = auxBarEl?.getAttribute?.('data-aux-bar-density') || '';
      const activeStarText = densityNow === 'tight'
        ? tightStarLabel
        : (densityNow === 'compact' ? compactStarLabel : vm.starsLabel);

      if (vm.showProgress) {
        const fullSpan = doc.createElement('span');
        fullSpan.className = 'ag-star-corner-stars-text ag-star-corner-rem-full';
        fullSpan.textContent = activeStarText;
        const shortSpan = doc.createElement('span');
        shortSpan.className = 'ag-star-corner-stars-text ag-star-corner-rem-short';
        shortSpan.textContent = vm.compactText;
        starsBtn.appendChild(fullSpan);
        starsBtn.appendChild(shortSpan);
      } else {
        const labelSpan = doc.createElement('span');
        labelSpan.className = 'ag-star-corner-stars-text ag-star-corner-rem-full';
        labelSpan.textContent = activeStarText;
        starsBtn.appendChild(labelSpan);
      }
      starsBtn.title = vm.remainingText || vm.distanceText || tr(tFn, 'starBadge.card.openRepo');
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
      claimBtn.className = 'ag-star-corner-seg-btn ag-star-corner-claim-chip';
      claimBtn.setAttribute('data-testid', 'ag-star-corner-claim-btn');
      claimBtn.textContent = vm.claimBtnText;
      claimBtn.title = vm.oneClickStarAvailable ? vm.oneClickBtnText : (vm.distanceText || tr(tFn, 'starBadge.card.title'));
      expandTriggerBtn = claimBtn;
      syncTriggerAriaExpanded();
      claimBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        lastTriggerBtn = claimBtn;
        if (inlineOpen) {
          closeInlineBar({ restoreFocus: false });
        } else {
          inlineOpen = true;
          renderInlineBar();
        }
      });
      pillEl.appendChild(claimBtn);

      const dismissLabel = tr(tFn, 'starBadge.corner.dismiss');
      const dismissBtn = doc.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'ag-star-corner-seg-btn ag-star-corner-dismiss-btn';
      dismissBtn.setAttribute('data-testid', 'ag-star-corner-dismiss-btn');
      dismissBtn.setAttribute('aria-label', dismissLabel);
      dismissBtn.title = dismissLabel;
      const dismissGlyph = doc.createElement('span');
      dismissGlyph.setAttribute('aria-hidden', 'true');
      dismissGlyph.textContent = '×';
      dismissBtn.appendChild(dismissGlyph);
      dismissBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        triggerDismiss();
      });
      pillEl.appendChild(dismissBtn);
    }

    function renderInlineBar() {
      if (!inlineBarEl || !doc) return;
      syncTriggerAriaExpanded();
      inlineBarEl.hidden = !inlineOpen;
      if (!inlineOpen) return;

      const tFn = getT();
      const vm = buildStarBadgeViewModel(currentBadge, {
        t: tFn,
        locale: getLocale(),
        oneClickStarAvailable,
        detectedGithubUser
      });
      inlineBarEl.setAttribute('aria-label', vm.mode === 'claimed' ? vm.badgeLabel : tr(tFn, 'starBadge.card.title'));
      const prevInput = inlineBarEl.querySelector?.('input.ag-star-input');
      const preservedValue = prevInput ? String(prevInput.value || '') : (currentBadge.username || '');

      inlineBarEl.innerHTML = '';

      const head = doc.createElement('div');
      head.className = 'ag-star-inline-head';
      const title = doc.createElement('span');
      title.className = 'ag-star-inline-title';
      const headLogo = createGithubOctocatSvgEl(doc, 14);
      if (headLogo) title.appendChild(headLogo);
      const titleTxt = doc.createElement('span');
      titleTxt.textContent = vm.mode === 'claimed' ? vm.badgeLabel : tr(tFn, 'starBadge.card.title');
      title.appendChild(titleTxt);
      const headActions = doc.createElement('div');
      headActions.className = 'ag-star-inline-head-actions';
      if (vm.mode !== 'claimed') {
        const dismissLabel = tr(tFn, 'starBadge.corner.dismiss');
        const inlineDismissBtn = doc.createElement('button');
        inlineDismissBtn.type = 'button';
        inlineDismissBtn.className = 'ag-star-inline-close ag-star-inline-dismiss';
        inlineDismissBtn.setAttribute('data-testid', 'ag-star-inline-dismiss-btn');
        inlineDismissBtn.setAttribute('aria-label', dismissLabel);
        inlineDismissBtn.title = dismissLabel;
        inlineDismissBtn.textContent = tr(tFn, 'starBadge.inline.dismiss');
        inlineDismissBtn.addEventListener('click', () => {
          triggerDismiss();
        });
        headActions.appendChild(inlineDismissBtn);
      }
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-star-inline-close';
      closeBtn.textContent = tr(tFn, 'starBadge.inline.close');
      closeBtn.addEventListener('click', () => {
        closeInlineBar({ restoreFocus: true });
      });
      headActions.appendChild(closeBtn);
      head.appendChild(title);
      head.appendChild(headActions);
      inlineBarEl.appendChild(head);

      if (vm.mode === 'claimed') {
        inlineBarEl.appendChild(buildInlineCyberNameplateEl(doc, vm));

        const unlockedNote = doc.createElement('div');
        unlockedNote.className = 'ag-star-inline-meta';
        unlockedNote.textContent = vm.unlockedText;
        inlineBarEl.appendChild(unlockedNote);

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
        const repoLogo = createGithubOctocatSvgEl(doc, 14);
        if (repoLogo) repoBtn.appendChild(repoLogo);
        const repoTxt = doc.createElement('span');
        repoTxt.textContent = vm.visitRepoShortText;
        repoBtn.appendChild(repoTxt);
        repoBtn.addEventListener('click', () => opts.onOpenRepo?.());
        actions.appendChild(repoBtn);

        inlineBarEl.appendChild(actions);
      } else {
        const sub = doc.createElement('div');
        sub.className = 'ag-star-inline-subtitle';
        sub.textContent = tr(tFn, 'starBadge.card.subtitle');
        inlineBarEl.appendChild(sub);

        if (vm.showProgress) {
          const meta = doc.createElement('div');
          meta.className = 'ag-star-inline-meta';
          const left = doc.createElement('span');
          left.textContent = vm.remainingText;
          const right = doc.createElement('span');
          right.textContent = vm.distanceText;
          meta.appendChild(left);
          meta.appendChild(right);
          inlineBarEl.appendChild(meta);

          const track = doc.createElement('div');
          track.className = 'ag-star-progress-track';
          track.setAttribute('role', 'progressbar');
          track.setAttribute('aria-valuemin', '0');
          track.setAttribute('aria-valuemax', '100');
          track.setAttribute('aria-valuenow', String(Math.round(vm.progressPct)));
          track.setAttribute('aria-label', vm.starsLabel || tr(tFn, 'starBadge.card.title'));
          const fill = doc.createElement('div');
          fill.className = 'ag-star-progress-fill';
          fill.style.width = `${vm.progressPct}%`;
          track.appendChild(fill);
          inlineBarEl.appendChild(track);
        }

        if (vm.oneClickStarAvailable) {
          const oneClickBtn = doc.createElement('button');
          oneClickBtn.type = 'button';
          oneClickBtn.className = 'ag-star-btn is-gold is-oneclick';
          oneClickBtn.setAttribute('data-testid', 'ag-star-inline-oneclick');
          oneClickBtn.disabled = busy;
          const ocLogo = createGithubOctocatSvgEl(doc, 14);
          if (ocLogo) oneClickBtn.appendChild(ocLogo);
          const ocText = doc.createElement('span');
          ocText.textContent = busy ? tr(tFn, 'starBadge.card.verifying') : vm.oneClickBtnText;
          oneClickBtn.appendChild(ocText);
          oneClickBtn.addEventListener('click', () => {
            if (typeof opts.onOneClickStar === 'function') opts.onOneClickStar();
            else opts.onVerify?.({ oneClick: true });
          });
          inlineBarEl.appendChild(oneClickBtn);
        }

        const form = doc.createElement('div');
        form.className = 'ag-star-inline-form';
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'ag-star-input';
        input.setAttribute('data-testid', 'ag-star-inline-username');
        input.setAttribute('aria-label', tr(tFn, 'starBadge.card.usernameLabel'));
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('spellcheck', 'false');
        input.value = preservedValue;
        input.placeholder = tr(tFn, 'starBadge.card.usernamePlaceholder');

        const repoBtn = doc.createElement('button');
        repoBtn.type = 'button';
        repoBtn.className = 'ag-star-btn';
        const ghLogo = createGithubOctocatSvgEl(doc, 14);
        if (ghLogo) repoBtn.appendChild(ghLogo);
        const repoTxt = doc.createElement('span');
        repoTxt.textContent = tr(tFn, 'starBadge.card.openRepo');
        repoBtn.appendChild(repoTxt);
        repoBtn.addEventListener('click', () => opts.onOpenRepo?.());

        const verifyBtn = doc.createElement('button');
        verifyBtn.type = 'button';
        verifyBtn.className = 'ag-star-btn is-gold';
        verifyBtn.setAttribute('data-testid', 'ag-star-inline-verify');
        verifyBtn.disabled = busy;
        verifyBtn.textContent = busy
          ? tr(tFn, 'starBadge.card.verifying')
          : tr(tFn, 'starBadge.card.verifyClaim');
        const submitInlineVerify = () => {
          const uname = sanitizeGithubUsernameInput(input.value);
          if (uname && input.value !== uname) input.value = uname;
          opts.onVerify?.({ username: uname });
        };
        verifyBtn.addEventListener('click', submitInlineVerify);
        input.addEventListener('keydown', (e) => {
          if (!e) return;
          if (isImeComposingKeyEvent(e)) return;
          if (e.key === 'Enter') {
            e.preventDefault?.();
            submitInlineVerify();
          } else if (e.key === 'Escape' || e.code === 'Escape' || e.key === 'Esc') {
            e.preventDefault?.();
            e.stopPropagation?.();
            closeInlineBar({ restoreFocus: true });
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
      if (extra.oneClickStarAvailable !== undefined) oneClickStarAvailable = Boolean(extra.oneClickStarAvailable);
      if (extra.detectedGithubUser !== undefined) {
        detectedGithubUser = isValidGithubUsername(extra.detectedGithubUser)
          ? String(extra.detectedGithubUser).trim()
          : null;
      }
      if (currentBadge.hideCornerProgress) {
        unmountPill();
        return;
      }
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
      expandTriggerBtn = null;
      lastTriggerBtn = null;
    }

    return {
      render,
      setInlineOpen: (open) => {
        inlineOpen = Boolean(open);
        if (inlineOpen && expandTriggerBtn) lastTriggerBtn = expandTriggerBtn;
        render();
      },
      getState: () => ({
        badge: currentBadge,
        inlineOpen,
        busy,
        statusMessage,
        statusTone,
        oneClickStarAvailable,
        detectedGithubUser
      }),
      dispose
    };
  }

  function buildCompactCornerBadgeEl(doc, rawBadge, opts = {}) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    const badge = normalizeStarBadgeState(rawBadge);
    if (badge.hideCornerProgress) return null;
    const tFn = opts.t;
    const vm = buildStarBadgeViewModel(badge, {
      t: tFn,
      locale: opts.locale || 'en-US',
      oneClickStarAvailable: opts.oneClickStarAvailable === true,
      detectedGithubUser: opts.detectedGithubUser || null
    });

    const wrap = doc.createElement('span');
    wrap.className = 'ag-cp-star-wrap';
    wrap.setAttribute('data-testid', 'ag-compact-star-badge');

    const pill = doc.createElement('span');
    pill.className = `ag-star-corner-pill ag-cp-star-pill${vm.mode === 'claimed' ? (vm.isFounder ? ' is-founder' : ' is-early') : ' is-unclaimed'}`;

    if (vm.mode === 'claimed') {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-star-corner-seg-btn';
      btn.setAttribute('data-testid', 'ag-compact-star-badge-btn');
      const ghIcon = createGithubOctocatSvgEl(doc, 14);
      if (ghIcon) btn.appendChild(ghIcon);
      const textSpan = doc.createElement('span');
      textSpan.textContent = vm.badgeLabel;
      btn.appendChild(textSpan);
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
      starsBtn.setAttribute('data-testid', 'ag-compact-star-stars-btn');
      const ghIcon = createGithubOctocatSvgEl(doc, 14);
      if (ghIcon) starsBtn.appendChild(ghIcon);
      const textSpan = doc.createElement('span');
      textSpan.className = 'ag-star-corner-stars-text';
      textSpan.textContent = vm.showProgress ? vm.compactText : vm.starsLabel;
      starsBtn.appendChild(textSpan);
      starsBtn.title = vm.remainingText || vm.distanceText || tr(tFn, 'starBadge.card.openRepo');
      starsBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        if (vm.oneClickStarAvailable && typeof opts.onOneClickStar === 'function') {
          opts.onOneClickStar();
        } else {
          opts.onOpenRepo?.();
        }
      });
      pill.appendChild(starsBtn);

      const claimBtn = doc.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'ag-star-corner-seg-btn ag-star-corner-claim-chip';
      claimBtn.setAttribute('data-testid', 'ag-compact-star-claim-btn');
      claimBtn.textContent = vm.claimBtnText;
      claimBtn.title = vm.oneClickStarAvailable ? vm.oneClickBtnText : tr(tFn, 'starBadge.card.title');
      claimBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        if (vm.oneClickStarAvailable && typeof opts.onOneClickStar === 'function') {
          opts.onOneClickStar();
        } else {
          opts.onOpenStarSettings?.();
        }
      });
      pill.appendChild(claimBtn);

      const dismissLabel = tr(tFn, 'starBadge.corner.dismiss');
      const dismissBtn = doc.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'ag-star-corner-seg-btn ag-star-corner-dismiss-btn';
      dismissBtn.setAttribute('data-testid', 'ag-compact-star-dismiss-btn');
      dismissBtn.setAttribute('aria-label', dismissLabel);
      dismissBtn.title = dismissLabel;
      const dismissGlyph = doc.createElement('span');
      dismissGlyph.setAttribute('aria-hidden', 'true');
      dismissGlyph.textContent = '×';
      dismissBtn.appendChild(dismissGlyph);
      dismissBtn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        opts.onDismiss?.();
      });
      pill.appendChild(dismissBtn);
    }

    wrap.appendChild(pill);
    return wrap;
  }

  const exportedApi = {
    STAR_BADGE_REPO_URL,
    STAR_BADGE_FOUNDER_LIMIT,
    STAR_BADGE_LOCAL_KEY,
    STAR_BADGE_DEFAULTS,
    FOUNDER_GOLD_THEME_TOKENS,
    GITHUB_OCTOCAT_PATH,
    formatBadgeNumber,
    buildGithubOctocatSvgHtml,
    createGithubOctocatSvgEl,
    sanitizeGithubUsernameInput,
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
