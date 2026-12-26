  const QB_SVG_NS = 'http://www.w3.org/2000/svg';
  const QB_CELL_COUNT = 20;
  const QB_MINI_R = 6.8;
  const QB_MINI_C = 2 * Math.PI * QB_MINI_R;
  const QB_DIAL_SIZE = 70;
  const QB_DIAL_CX = 35;
  const QB_DIAL_CY = 35;
  const QB_DIAL_R = 25.4;
  const QB_DIAL_C = 2 * Math.PI * QB_DIAL_R;

  const QB_PROD_SPEED = 0.3;
  const QB_PROD_SPEED_SCALE = 1 / QB_PROD_SPEED;

  const QUOTA_BOARD_MOTION_CSS = [
    '.quota-row {',
    '  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;',
    '  will-change: auto;',
    '}',
    '.quota-row .row-top {',
    '  min-width: 0;',
    '}',
    '.quota-row.is-pool-switching {',
    '  opacity: 0.72;',
    '  transform: translate3d(0, 3px, 0);',
    '}',
    '.quota-row .row-token-caption {',
    '  transition: transform 170ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease;',
    '  will-change: auto;',
    '}',
    '.quota-row.is-expanded .row-token-caption {',
    '  opacity: 1;',
    '  transform: translate3d(0, 0, 0);',
    '}',
    '.qb-autostart-chip,',
    '.row-color-dot,',
    '.quota-pool-switch-btn,',
    '.quota-refresh-btn,',
    '#btn-quota-refresh,',
    '[data-quota-color-mode] {',
    '  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease;',
    '  will-change: auto;',
    '}',
    '.qb-autostart-chip:active,',
    '.row-color-dot:active,',
    '.quota-pool-switch-btn:active,',
    '.quota-refresh-btn:active,',
    '#btn-quota-refresh:active,',
    '[data-quota-color-mode]:active {',
    '  transform: translate3d(0, 0, 0) scale(0.96);',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  .quota-row,',
    '  .quota-row.is-pool-switching,',
    '  .quota-row .row-token-caption,',
    '  .qb-autostart-chip,',
    '  .row-color-dot,',
    '  .quota-pool-switch-btn,',
    '  .quota-refresh-btn,',
    '  #btn-quota-refresh,',
    '  [data-quota-color-mode],',
    '  .dial-wrapper,',
    '  .seg-cell {',
    '    transition: none !important;',
    '    animation: none !important;',
    '    transform: none !important;',
    '  }',
    '}'
  ].join('\n');

  function qbDetectReducedMotion() {
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

  function ensureQuotaBoardMotionStyles(boardEl) {
    if (!boardEl) return false;
    const ownerDoc = boardEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const rootNode = typeof boardEl.getRootNode === 'function' ? boardEl.getRootNode() : null;
    const targetParent = (rootNode && rootNode !== ownerDoc && typeof rootNode.appendChild === 'function')
      ? rootNode
      : (ownerDoc?.head || null);
    if (!targetParent || typeof ownerDoc?.createElement !== 'function') return false;
    if (typeof targetParent.querySelector === 'function' && targetParent.querySelector('#ag-qb-motion-styles')) {
      return true;
    }
    if (targetParent.__agQbMotionStylesInjected) return true;
    const styleEl = ownerDoc.createElement('style');
    styleEl.id = 'ag-qb-motion-styles';
    styleEl.setAttribute?.('data-ag-qb-motion', 'true');
    styleEl.textContent = QUOTA_BOARD_MOTION_CSS;
    targetParent.appendChild(styleEl);
    targetParent.__agQbMotionStylesInjected = true;
    return true;
  }

  const RED_ALERT_HEX = '#EF4444';
  const RED_ALERT_SPEC = Object.freeze({
    step: 1,
    pctLabel: '10%',
    hex: RED_ALERT_HEX,
    isRedAlert: true,
    isUnknown: false,
    isNoPermission: false,
    dialStart: '#F87171',
    dialEnd: '#DC2626',
    tipDot: '#FECACA',
    digitColor: '#FCA5A5',
    orbitalStroke: 'rgba(239, 68, 68, 0.62)',
    baseRail: 'rgba(239, 68, 68, 0.36)',
    pillBg: 'rgba(239, 68, 68, 0.14)',
    pillBorder: 'rgba(239, 68, 68, 0.44)',
    pillText: '#FCA5A5'
  });

  const QB_UNKNOWN_SPEC = Object.freeze({
    step: 0,
    pctLabel: '',
    hex: '#6E6E77',
    isRedAlert: false,
    isZero: false,
    isUnknown: true,
    isNoPermission: false,
    dialStart: '#6E6E77',
    dialEnd: '#4A4A52',
    tipDot: '#8A8A94',
    digitColor: '#8A8A94',
    orbitalStroke: 'rgba(138, 138, 148, 0.45)',
    baseRail: 'rgba(138, 138, 148, 0.22)',
    pillBg: 'rgba(138, 138, 148, 0.12)',
    pillBorder: 'rgba(138, 138, 148, 0.30)',
    pillText: '#A1A1AA'
  });

  const QB_NO_PERMISSION_SPEC = Object.freeze({
    step: 0,
    pctLabel: '',
    hex: '#3B82F6',
    isRedAlert: false,
    isZero: false,
    isUnknown: false,
    isNoPermission: true,
    dialStart: '#60A5FA',
    dialEnd: '#2563EB',
    tipDot: '#BFDBFE',
    digitColor: '#93C5FD',
    orbitalStroke: 'rgba(59, 130, 246, 0.50)',
    baseRail: 'rgba(59, 130, 246, 0.24)',
    pillBg: 'rgba(59, 130, 246, 0.14)',
    pillBorder: 'rgba(59, 130, 246, 0.36)',
    pillText: '#93C5FD'
  });

  const POOL_PALETTES = Object.freeze({
    'gemini-7d': Object.freeze({
      id: 'gemini-7d',
      shortName: 'Gemini 7D',
      segment0Hex: '#F2FDF9',
      steps: Object.freeze([
        RED_ALERT_HEX,
        '#E6FAF3',
        '#CCF4E6',
        '#B0EDD8',
        '#92E5C9',
        '#74DDB9',
        '#56D4A9',
        '#3CC999',
        '#27BA89',
        '#18A878'
      ])
    }),
    'gemini-5h': Object.freeze({
      id: 'gemini-5h',
      shortName: 'Gemini 5H',
      segment0Hex: '#DAF5EC',
      steps: Object.freeze([
        RED_ALERT_HEX,
        '#C2EEDF',
        '#A3E4CE',
        '#82D9BC',
        '#62CEA9',
        '#44C196',
        '#2DB284',
        '#1D9F72',
        '#148B62',
        '#0F7853'
      ])
    }),
    'shared-7d': Object.freeze({
      id: 'shared-7d',
      shortName: 'Claude / GPT 7D',
      segment0Hex: '#FFF8F5',
      steps: Object.freeze([
        RED_ALERT_HEX,
        '#FDF1EB',
        '#FBE4D8',
        '#F9D6C4',
        '#F6C7B0',
        '#F3B79B',
        '#EFA685',
        '#EB9570',
        '#E6845B',
        '#DF7348'
      ])
    }),
    'shared-5h': Object.freeze({
      id: 'shared-5h',
      shortName: 'Claude / GPT 5H',
      segment0Hex: '#FAE0D5',
      steps: Object.freeze([
        RED_ALERT_HEX,
        '#F5CEBE',
        '#EFBCA7',
        '#E9AA90',
        '#E39778',
        '#DC8461',
        '#D4714C',
        '#C95F39',
        '#BC4F29',
        '#AD411E'
      ])
    })
  });

  const POOL_COLOR_STORAGE_KEY = 'ag-quota-pool-colors';
  const POOL_SLOT_BY_PALETTE = {
    'gemini-7d': 'poolGem7d',
    'gemini-5h': 'poolGem5h',
    'shared-7d': 'poolShared7d',
    'shared-5h': 'poolShared5h'
  };
  const poolPaletteCache = Object.create(null);

  function normalizePoolColorSlotToken(raw, fallback) {
    const clean = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return clean || fallback;
  }

  function resolveExtraPoolPaletteId(poolKey, winShort, fallbackIndex = 0) {
    const poolToken = normalizePoolColorSlotToken(poolKey, `extra_${fallbackIndex}`);
    const winNorm = qbNormalizeWindowTag(winShort) || normalizePoolColorSlotToken(winShort, '5h');
    return `pool:${poolToken}:${winNorm}`;
  }

  function resolveFallbackPaletteId(paletteId) {
    const id = String(paletteId || '').trim().toLowerCase();
    if (POOL_PALETTES[id]) return id;
    const isShared = id.includes('3p') || id.includes('claude') || id.includes('gpt');
    const isWeekly = id.endsWith(':7d') || id.endsWith(':weekly') || id.includes('-7d');
    if (isShared) return isWeekly ? 'shared-7d' : 'shared-5h';
    return isWeekly ? 'gemini-7d' : 'gemini-5h';
  }

  function readPoolColorOverrides() {
    try {
      const raw = localStorage.getItem(POOL_COLOR_STORAGE_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch { return {}; }
  }

  function savePoolColorOverride(paletteId, hex) {
    if (!paletteId) return;
    const overrides = { ...readPoolColorOverrides() };
    if (hex && /^#[0-9a-f]{6}$/i.test(hex)) overrides[paletteId] = hex.toUpperCase();
    else delete overrides[paletteId];
    try { localStorage.setItem(POOL_COLOR_STORAGE_KEY, JSON.stringify(overrides)); } catch { }
    delete poolPaletteCache[paletteId];
  }

  function buildPaletteFromHex(paletteId, hex) {
    const rgb = qbHexToRgb(hex);
    const hsl = qbRgbToHsl(rgb.r, rgb.g, rgb.b);
    const saturation = qbClamp(Number.isFinite(hsl.s) ? hsl.s : 60, 35, 88);
    const steps = [RED_ALERT_HEX];
    for (let i = 0; i < 9; i += 1) {
      const lightness = 88 - (i * (88 - 38)) / 8;
      const tone = qbHslToRgb(hsl.h, saturation, lightness);
      steps.push(qbRgbToHex(tone.r, tone.g, tone.b));
    }
    const soft = qbHslToRgb(hsl.h, Math.min(42, saturation), 95);
    return Object.freeze({
      id: paletteId,
      shortName: paletteId,
      segment0Hex: qbRgbToHex(soft.r, soft.g, soft.b),
      steps: Object.freeze(steps)
    });
  }

  function getPoolPalette(paletteId) {
    const overrides = readPoolColorOverrides();
    const customHex = overrides[paletteId];
    if (customHex) {
      const key = String(customHex).toUpperCase();
      const cached = poolPaletteCache[paletteId];
      if (cached && cached.hex === key) return cached.palette;
      const palette = buildPaletteFromHex(paletteId, customHex);
      poolPaletteCache[paletteId] = { hex: key, palette };
      return palette;
    }
    delete poolPaletteCache[paletteId];
    const fallbackId = resolveFallbackPaletteId(paletteId);
    return POOL_PALETTES[paletteId] || POOL_PALETTES[fallbackId] || POOL_PALETTES['gemini-7d'];
  }

  let activePoolColorPicker = null;

  function disposeActivePoolColorPicker(ownerKey = null) {
    const cur = activePoolColorPicker;
    if (!cur) return false;
    if (ownerKey !== null && cur.ownerKey !== ownerKey) return false;
    activePoolColorPicker = null;
    try { cur.cleanup(); } catch { }
    return true;
  }

  function pickPoolColor(paletteId, anchorEl, afterChange, pickerOpts = {}) {
    const ownerDoc = anchorEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!ownerDoc || !ownerDoc.body) return null;
    disposeActivePoolColorPicker();
    const ownerWin = ownerDoc.defaultView || (typeof window !== 'undefined' ? window : null);
    const input = ownerDoc.createElement('input');
    input.type = 'color';
    input.setAttribute('data-ag-pool-color-picker', 'true');
    input.setAttribute('aria-label', typeof t === 'function' ? t('quota.board.pickColorAria') : 'Select progress bar color');
    if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(input);
    input.style.position = 'fixed';
    input.style.width = '1px';
    input.style.height = '1px';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    const rect = anchorEl?.getBoundingClientRect?.();
    if (rect) { input.style.left = `${Math.round(rect.left)}px`; input.style.top = `${Math.round(rect.bottom)}px`; }
    ownerDoc.body.appendChild(input);
    const overrides = readPoolColorOverrides();
    input.value = overrides[paletteId] || getPoolPalette(paletteId).steps[8] || '#3CC999';

    let disposed = false;
    let rafId = null;
    let rafUsesTimer = false;
    let pendingHex = null;
    let lastCommittedHex = null;
    let expireTimer = null;
    let focusCleanupTimer = null;
    const focusCleanupDelayMs = Number.isFinite(Number(pickerOpts?.focusCleanupDelayMs))
      ? Math.max(0, Number(pickerOpts.focusCleanupDelayMs))
      : 300;

    const clearFocusCleanupTimer = () => {
      if (focusCleanupTimer !== null) {
        clearTimeout(focusCleanupTimer);
        focusCleanupTimer = null;
      }
    };

    const cancelScheduledCommit = () => {
      if (rafId === null) return;
      const id = rafId;
      rafId = null;
      if (rafUsesTimer) {
        clearTimeout(id);
      } else {
        const caf = ownerWin?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
        try { caf?.(id); } catch { }
      }
    };

    const flushCommit = (hexVal) => {
      const nextHex = String(hexVal || input.value || '').trim();
      if (!nextHex) return;
      if (nextHex.toUpperCase() === lastCommittedHex) return;
      lastCommittedHex = nextHex.toUpperCase();
      savePoolColorOverride(paletteId, nextHex);
      if (typeof afterChange === 'function') afterChange();
    };

    const scheduleFrameCommit = () => {
      pendingHex = input.value;
      if (rafId !== null || disposed) return;
      const raf = ownerWin?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (typeof raf === 'function') {
        rafUsesTimer = false;
        rafId = raf(() => {
          rafId = null;
          if (disposed) return;
          const val = pendingHex;
          pendingHex = null;
          flushCommit(val);
        });
      } else {
        rafUsesTimer = true;
        rafId = setTimeout(() => {
          rafId = null;
          if (disposed) return;
          const val = pendingHex;
          pendingHex = null;
          flushCommit(val);
        }, 16);
      }
    };

    const onInput = () => {
      if (disposed) return;
      clearFocusCleanupTimer();
      scheduleFrameCommit();
    };

    const onWindowFocus = () => {
      if (disposed) return;
      clearFocusCleanupTimer();
      focusCleanupTimer = setTimeout(() => {
        focusCleanupTimer = null;
        cleanup();
      }, focusCleanupDelayMs);
    };

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      cancelScheduledCommit();
      clearFocusCleanupTimer();
      if (expireTimer !== null) {
        clearTimeout(expireTimer);
        expireTimer = null;
      }
      try { input.removeEventListener('input', onInput); } catch { }
      try { input.removeEventListener('change', onChange); } catch { }
      try { input.removeEventListener('cancel', onCancel); } catch { }
      if (typeof ownerWin?.removeEventListener === 'function') {
        try { ownerWin.removeEventListener('focus', onWindowFocus); } catch { }
      }
      try { qbRemoveNode(input); } catch { }
      if (activePoolColorPicker && activePoolColorPicker.input === input) {
        activePoolColorPicker = null;
      }
    };

    const onChange = () => {
      if (disposed) return;
      clearFocusCleanupTimer();
      cancelScheduledCommit();
      pendingHex = null;
      flushCommit(input.value);
      cleanup();
    };

    const onCancel = () => {
      cleanup();
    };

    input.addEventListener('input', onInput);
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    expireTimer = setTimeout(cleanup, 60000);

    activePoolColorPicker = {
      input,
      ownerKey: pickerOpts?.ownerKey ?? null,
      cleanup
    };
    if (typeof pickerOpts?.onRegisterCleanup === 'function') {
      try { pickerOpts.onRegisterCleanup(cleanup); } catch { }
    }

    input.click();
    if (!disposed && typeof ownerWin?.addEventListener === 'function') {
      try { ownerWin.addEventListener('focus', onWindowFocus); } catch { }
    }
    return cleanup;
  }

  const QB_NEUTRAL_PLACEHOLDER = '--';
  const QB_TRANSIENT_SYNC_STATES = new Set([
    'error',
    'loading',
    'offline',
    'unhydrated',
    'pending',
    'stale',
    'fallback',
    'timeout',
    'failed',
    's0'
  ]);
  const QB_MAX_SCOPE_CACHE = 32;

  function qbFiniteNumOrNull(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val !== 'number' && typeof val !== 'string') return null;
    if (typeof val === 'string' && !val.trim()) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function qbNormalizeScopeKey(val) {
    return typeof val === 'string' ? val.trim().toLowerCase() : '';
  }

  function qbIsZeroPercentString(val) {
    return typeof val === 'string' && /^0(?:\.0+)?%$/.test(val.trim());
  }

  function qbResolveBucketRemainingFraction(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    const frac = qbFiniteNumOrNull(bucket.remainingFraction);
    if (frac !== null) return qbClamp(frac, 0, 1);
    const remPct = qbFiniteNumOrNull(bucket.remainingPct);
    if (remPct !== null) return qbClamp(remPct, 0, 100) / 100;
    const usedPct = qbFiniteNumOrNull(bucket.usedPct);
    if (usedPct !== null) return qbClamp(100 - usedPct, 0, 100) / 100;
    return null;
  }

  function qbIsTransientViewState(view, pools) {
    if (!view || typeof view !== 'object') return true;
    const st = String(view.syncState || '').trim().toLowerCase();
    if (QB_TRANSIENT_SYNC_STATES.has(st)) return true;
    if (view.ok === false || Boolean(view.error) || view.isStale === true || view.staleDiscarded === true || view.isTransientError === true) {
      return true;
    }
    return !Array.isArray(pools) || pools.length === 0;
  }

  function qbNormalizeEpochMsOrNull(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val === 'number') {
      if (!Number.isFinite(val) || val <= 0) return null;
      return val < 1e11 ? Math.round(val * 1000) : Math.round(val);
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return null;
      const num = Number(s);
      if (Number.isFinite(num) && num > 0) {
        return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
      }
      const parsed = Date.parse(s);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    return null;
  }

  function qbNormalizeWindowTag(raw) {
    const low = String(raw || '').trim().toLowerCase();
    if (!low) return '';
    if (low === '5h' || low === 'five_hour' || low === 'five-hour' || low === '5hour' || low === '5_hour' || low === 'fivehour') return '5h';
    if (low === '7d' || low === 'weekly' || low === '7day' || low === '7_day' || low === 'week') return '7d';
    if (low === '24h' || low === 'daily' || low === '1d') return '24h';
    return low;
  }

  function qbFormatWindowDisplayTag(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    const norm = qbNormalizeWindowTag(clean);
    if (norm === '5h') return '5H';
    if (norm === '7d') return '7D';
    if (norm === '24h') return '24H';
    if (/^\d+[hdw]$/i.test(clean)) return clean.toUpperCase();
    return clean;
  }

  function inferPoolDefaultWindowKey(pool) {
    if (!pool || typeof pool !== 'object') return '5h';
    const explicitCandidates = [
      pool.primaryBucket?.windowKey,
      pool.primaryBucket?.windowShort,
      pool.windowKey,
      pool.windowShort,
      pool.defaultWindowKey,
      pool.defaultWindow
    ];
    for (let i = 0; i < explicitCandidates.length; i += 1) {
      const tag = qbNormalizeWindowTag(explicitCandidates[i]);
      if (tag === '7d') return 'weekly';
      if (tag === '5h') return '5h';
    }
    const modelSignals = Array.isArray(pool.models)
      ? pool.models.map((m) => (typeof m === 'string' ? m : `${m?.modelId || ''} ${m?.productKey || ''} ${m?.label || ''}`)).join(' ')
      : '';
    const sig = `${pool.poolKey || ''} ${pool.title || ''} ${pool.primaryBucket?.bucketId || ''} ${pool.unavailabilityReason || ''} ${modelSignals}`.toLowerCase();
    if (/(?:weekly|7d|7day|7_day|argon|m417|m668|m681|\u5468\u9650|\u9031\u9650|\u6bcf\u5468|\u6bcf\u9031)/.test(sig)) return 'weekly';
    if (/(?:5h|five_hour|five-hour|5hour|5\u5c0f\u65f6|5\u5c0f\u6642)/.test(sig)) return '5h';
    return '5h';
  }

  function qbFormatQuotaWindowTitleSafe(bucketLike, fallbackWinTag = '5h') {
    if (typeof formatQuotaWindowTitle === 'function') {
      return formatQuotaWindowTitle(bucketLike);
    }
    const norm = qbNormalizeWindowTag(bucketLike?.windowKey || bucketLike?.windowShort || fallbackWinTag);
    if (norm === '7d') return typeof t === 'function' ? t('quota.win.weekly') : '7D';
    if (norm === '5h') return typeof t === 'function' ? t('quota.win.5h') : '5H';
    if (norm === '24h') return typeof t === 'function' ? t('quota.win.daily') : '24H';
    return qbFormatWindowDisplayTag(bucketLike?.windowShort || bucketLike?.windowKey || fallbackWinTag) || '5H';
  }

  function qbClamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function qbEaseOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function qbPad2(n) {
    return String(Math.max(0, Math.floor(n))).padStart(2, '0');
  }

  function qbHexToRgb(hex) {
    const clean = String(hex || '#3CC999').replace('#', '');
    const full = clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
    const num = parseInt(full, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function qbRgbToHex(r, g, b) {
    const toHex = (c) => qbClamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  }

  function qbMixHex(hexA, hexB, weightB) {
    const a = qbHexToRgb(hexA);
    const b = qbHexToRgb(hexB);
    const w = qbClamp(weightB, 0, 1);
    return qbRgbToHex(
      a.r + (b.r - a.r) * w,
      a.g + (b.g - a.g) * w,
      a.b + (b.b - a.b) * w
    );
  }

  function qbRgbaStr(hex, alpha) {
    const { r, g, b } = qbHexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function qbRelativeLuminance(hex) {
    const { r, g, b } = qbHexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function qbRgbToHsl(r, g, b) {
    const rn = qbClamp(r, 0, 255) / 255;
    const gn = qbClamp(g, 0, 255) / 255;
    const bn = qbClamp(b, 0, 255) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h *= 60;
    }
    return { h, s: s * 100, l: l * 100 };
  }

  function qbHslToRgb(h, s, l) {
    const hn = ((Number(h) % 360) + 360) % 360;
    const sn = qbClamp(Number(s), 0, 100) / 100;
    const ln = qbClamp(Number(l), 0, 100) / 100;
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = ln - c / 2;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; }
    else if (hn < 120) { r1 = x; g1 = c; }
    else if (hn < 180) { g1 = c; b1 = x; }
    else if (hn < 240) { g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    return {
      r: (r1 + m) * 255,
      g: (g1 + m) * 255,
      b: (b1 + m) * 255
    };
  }

  function deriveLightSurfaceFillHex(hex) {
    const { r, g, b } = qbHexToRgb(hex);
    const { h, s, l } = qbRgbToHsl(r, g, b);
    const drop = 5 + 0.30 * Math.max(0, l - 22);
    const nextL = qbClamp(l - drop, 18, 92);
    const nextS = qbClamp(s * 1.02, 0, 90);
    const rgb = qbHslToRgb(h, nextS, nextL);
    return qbRgbToHex(rgb.r, rgb.g, rgb.b);
  }

  function deriveLightReadableTextHex(hex) {
    const { r, g, b } = qbHexToRgb(hex);
    const { h, s, l } = qbRgbToHsl(r, g, b);
    const targetL = qbClamp(Math.min(l - 14, 32), 18, 32);
    const targetS = qbClamp(Math.max(s, 52), 45, 84);
    const rgb = qbHslToRgb(h, targetS, targetL);
    return qbRgbToHex(rgb.r, rgb.g, rgb.b);
  }

  function qbToggleClass(node, className, active) {
    if (!node || !node.classList) return;
    const want = Boolean(active);
    if (typeof node.classList.contains === 'function' && node.classList.contains(className) === want) {
      return;
    }
    if (want) node.classList.add(className);
    else node.classList.remove(className);
  }

  function qbSetAttrIfChanged(node, attr, val) {
    if (!node || typeof node.setAttribute !== 'function') return false;
    const next = String(val);
    if (typeof node.getAttribute === 'function' && node.getAttribute(attr) === next) {
      return false;
    }
    node.setAttribute(attr, next);
    return true;
  }

  function qbSetTextIfChanged(node, text) {
    if (!node) return false;
    const next = String(text ?? '');
    if (node.textContent === next) return false;
    node.textContent = next;
    return true;
  }

  const QB_HIDDEN_ANCESTOR_SELECTOR = '[hidden], [aria-hidden="true"], [data-collapsed="true"]';
  const QB_VIS_CACHE_TTL_MS = 250;
  const qbLayoutVisCache = new WeakMap();

  function qbNowMs() {
    return (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now()
      : Date.now();
  }

  function qbHasHiddenAttrOrInlineStyle(node) {
    if (!node || typeof node !== 'object') return false;
    if (node.hidden === true) return true;
    if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) return true;
    if (typeof node.getAttribute === 'function') {
      if (node.getAttribute('aria-hidden') === 'true' || node.getAttribute('data-collapsed') === 'true') {
        return true;
      }
    }
    return false;
  }

  function qbIsQuickHidden(boardNode) {
    const ownerDoc = boardNode?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (ownerDoc && (ownerDoc.hidden === true || ownerDoc.visibilityState === 'hidden')) {
      return true;
    }
    const ownerWin = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (ownerWin && (Number(ownerWin.screenX) <= -30000 || Number(ownerWin.screenY) <= -30000)) {
      return true;
    }
    if (!boardNode || typeof boardNode !== 'object') return false;
    if (boardNode.isConnected === false) return true;
    if (qbHasHiddenAttrOrInlineStyle(boardNode)) return true;
    if (typeof boardNode.closest === 'function') {
      try {
        if (boardNode.closest(QB_HIDDEN_ANCESTOR_SELECTOR)) return true;
      } catch { }
    }
    let cur = boardNode.parentElement || boardNode.parentNode || boardNode.host || null;
    let steps = 0;
    while (cur && cur !== ownerDoc && steps < 64) {
      if (qbHasHiddenAttrOrInlineStyle(cur)) return true;
      if (cur.host && cur.nodeType === 11) {
        const shadowHost = cur.host;
        if (shadowHost.isConnected === false) return true;
        if (qbHasHiddenAttrOrInlineStyle(shadowHost)) return true;
        if (typeof shadowHost.closest === 'function') {
          try {
            if (shadowHost.closest(QB_HIDDEN_ANCESTOR_SELECTOR)) return true;
          } catch { }
        }
        cur = shadowHost.parentElement || shadowHost.parentNode || shadowHost.host || null;
      } else {
        cur = cur.parentElement || cur.parentNode || cur.host || null;
      }
      steps += 1;
    }
    return false;
  }

  function qbMeasureLayoutHidden(boardNode) {
    if (!boardNode || typeof boardNode !== 'object') return false;
    const ownerDoc = boardNode.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const ownerWin = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    let hidden = false;
    if (ownerWin && typeof ownerWin.getComputedStyle === 'function') {
      try {
        const cs = ownerWin.getComputedStyle(boardNode);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) hidden = true;
      } catch { }
    }
    if (!hidden && typeof boardNode.getBoundingClientRect === 'function') {
      try {
        const rect = boardNode.getBoundingClientRect();
        if (rect && rect.width === 0 && rect.height === 0) hidden = true;
      } catch { }
    }
    qbLayoutVisCache.set(boardNode, { hidden, measuredAt: qbNowMs() });
    return hidden;
  }

  function qbUpdateLayoutVisCache(boardNode, hidden) {
    if (!boardNode || typeof boardNode !== 'object') return;
    qbLayoutVisCache.set(boardNode, { hidden: Boolean(hidden), measuredAt: qbNowMs() });
  }

  function qbIsDocumentHidden(boardNode, opts = null) {
    if (qbIsQuickHidden(boardNode)) return true;
    if (!boardNode || typeof boardNode !== 'object') return false;
    if (opts && opts.skipLayout === true) {
      const cached = qbLayoutVisCache.get(boardNode);
      return cached ? Boolean(cached.hidden) : false;
    }
    if (opts && opts.useCache === true && opts.forceLayout !== true) {
      const cached = qbLayoutVisCache.get(boardNode);
      const ttl = Number.isFinite(Number(opts.cacheTtlMs)) ? Number(opts.cacheTtlMs) : QB_VIS_CACHE_TTL_MS;
      if (cached && (qbNowMs() - cached.measuredAt) < ttl) {
        return Boolean(cached.hidden);
      }
    }
    return qbMeasureLayoutHidden(boardNode);
  }

  function qbResolveOwnerDoc(docOrNode) {
    if (docOrNode && typeof docOrNode.createElement === 'function') return docOrNode;
    if (docOrNode && docOrNode.ownerDocument && typeof docOrNode.ownerDocument.createElement === 'function') {
      return docOrNode.ownerDocument;
    }
    return typeof document !== 'undefined' ? document : null;
  }

  function qbCreateEl(tag, className, text, ownerDoc) {
    const docRef = qbResolveOwnerDoc(ownerDoc);
    const node = docRef.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function qbCreateSvgEl(tag, attrs, ownerDoc) {
    const docRef = qbResolveOwnerDoc(ownerDoc);
    const node = typeof docRef.createElementNS === 'function'
      ? docRef.createElementNS(QB_SVG_NS, tag)
      : docRef.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        node.setAttribute(key, String(attrs[key]));
      }
    }
    return node;
  }

  function qbClearChildren(node) {
    if (!node) return;
    if (typeof node.replaceChildren === 'function') {
      node.replaceChildren();
      return;
    }
    while (node.children && node.children.length > 0) {
      node.removeChild(node.children[node.children.length - 1]);
    }
  }

  function qbRemoveNode(node) {
    if (!node) return;
    if (typeof node.remove === 'function') {
      node.remove();
      return;
    }
    const parent = node.parentNode || node.parentElement;
    if (parent && typeof parent.removeChild === 'function') {
      parent.removeChild(node);
    }
  }

  const QB_AUTOSTART_PALETTES = Object.freeze({
    dark: Object.freeze({
      armed: Object.freeze({ bg: 'rgba(52, 211, 153, 0.14)', border: 'rgba(52, 211, 153, 0.42)', text: '#6EE7B7' }),
      in_flight: Object.freeze({ bg: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.45)', text: '#7DD3FC' }),
      cooldown: Object.freeze({ bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.46)', text: '#FCD34D' }),
      paused: Object.freeze({ bg: 'rgba(239, 68, 68, 0.16)', border: 'rgba(239, 68, 68, 0.48)', text: '#FCA5A5' })
    }),
    light: Object.freeze({
      armed: Object.freeze({ bg: '#ECFDF5', border: '#6EE7B7', text: '#065F46' }),
      in_flight: Object.freeze({ bg: '#E0F2FE', border: '#7DD3FC', text: '#075985' }),
      cooldown: Object.freeze({ bg: '#FEF3C7', border: '#FCD34D', text: '#92400E' }),
      paused: Object.freeze({ bg: '#FEE2E2', border: '#FCA5A5', text: '#991B1B' })
    })
  });

  function qbFormatAutoStartDuration(ms) {
    const safeMs = Number(ms);
    if (!Number.isFinite(safeMs) || safeMs <= 0) return '';
    if (typeof formatCountdownMsCompact === 'function') {
      return formatCountdownMsCompact(safeMs);
    }
    if (safeMs >= 60000) {
      const totalMins = Math.floor(safeMs / 60000);
      const d = Math.floor(totalMins / 1440);
      const h = Math.floor((totalMins % 1440) / 60);
      const m = totalMins % 60;
      if (d > 0) return t('duration.dayHr', { d, h });
      if (h > 0) return t('duration.hrMin', { h, m });
      return t('duration.min', { m });
    }
    return t('duration.sec', { s: Math.max(1, Math.ceil(safeMs / 1000)) });
  }

  function qbReadAutoStartSummary(accountScopeKey, nowMs, opts = {}) {
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'quotaAutoStartSummary')) {
      const explicit = opts.quotaAutoStartSummary;
      return (explicit && typeof explicit === 'object') ? explicit : null;
    }
    const getter = typeof opts?.getQuotaAutoStartSummary === 'function'
      ? opts.getQuotaAutoStartSummary
      : (typeof getQuotaAutoStartSummary === 'function'
        ? getQuotaAutoStartSummary
        : (typeof globalThis !== 'undefined' && typeof globalThis.__AGContextMeter?.getQuotaAutoStartSummary === 'function'
          ? globalThis.__AGContextMeter.getQuotaAutoStartSummary
          : null));
    if (!getter) return null;
    try {
      const res = getter(accountScopeKey || null, nowMs);
      return (res && typeof res === 'object') ? res : null;
    } catch {
      return null;
    }
  }

  function qbFormatAutoStartBadgeCopy(badge, nowMs, clickable) {
    if (!badge || !badge.state) return null;
    const untilMsNum = qbNormalizeEpochMsOrNull(badge.untilMs);
    const remMs = untilMsNum !== null ? Math.max(0, untilMsNum - nowMs) : 0;
    const timeStr = remMs > 0 ? qbFormatAutoStartDuration(remMs) : '';
    let label = '';
    let baseTip = '';
    if (badge.state === 'armed') {
      label = t('quota.board.autoStartArmed');
      baseTip = t('quota.board.autoStartArmedTip');
    } else if (badge.state === 'in_flight') {
      label = t('quota.board.autoStartChecking');
      baseTip = t('quota.board.autoStartCheckingTip');
    } else if (badge.state === 'cooldown') {
      label = timeStr ? t('quota.board.autoStartCooldown', { time: timeStr }) : t('ns.qProbe.inCooldown');
      baseTip = timeStr ? t('quota.board.autoStartCooldownTip', { time: timeStr }) : t('ns.qProbe.inCooldown');
    } else if (badge.state === 'paused') {
      label = t('quota.board.autoStartPaused');
      const tipCore = t('quota.board.autoStartPausedTip');
      baseTip = timeStr ? `${tipCore} · ${timeStr}` : tipCore;
    } else {
      return null;
    }
    const cleanLabel = qbStripParensForDisplay(label);
    const cleanBase = qbStripParensForDisplay(baseTip);
    const actionHint = clickable ? qbStripParensForDisplay(t('quota.board.autoStartOpenSettings')) : '';
    const title = actionHint ? `${cleanBase} · ${actionHint}` : cleanBase;
    const ariaLabel = title && title !== cleanLabel ? `${cleanLabel} · ${title}` : cleanLabel;
    return { label: cleanLabel, title, ariaLabel };
  }

  function qbResolveRowAutoStartBadge(rowInfo, summary, nowMs) {
    if (!summary || typeof summary !== 'object' || summary.weeklyEnabled !== true) return null;
    if (!rowInfo || rowInfo.noPermission) return null;
    const rawPoolKey = typeof rowInfo.poolKey === 'string' && rowInfo.poolKey.trim()
      ? rowInfo.poolKey.trim()
      : (typeof rowInfo.sharedKey === 'string' && rowInfo.sharedKey.trim() ? rowInfo.sharedKey.trim() : null);
    const poolKey = rawPoolKey || null;
    const windowKey = rowInfo.windowKey || null;
    if (!poolKey || (windowKey !== 'weekly' && windowKey !== '5h')) return null;
    if (windowKey === '5h' && summary.fiveHourEnabled !== true) return null;

    let poolSummary = summary.pools && typeof summary.pools === 'object' ? summary.pools[poolKey] : null;
    if (!poolSummary && summary.enabled !== false && (!summary.channel || summary.channel === 'conversation_ls')
        && Array.isArray(summary.enabledPools) && summary.enabledPools.includes(poolKey)) {
      const fallbackState = summary.accountBlocked === true ? 'paused' : 'armed';
      const fallbackReason = summary.accountBlocked === true ? String(summary.accountBlockedReason || 'account_blocked') : '';
      const fallbackUntil = summary.accountBlocked === true ? qbNormalizeEpochMsOrNull(summary.accountBlockedUntilMs) : null;
      poolSummary = {
        poolKey,
        selected: true,
        windows: {
          weekly: { enabled: true, state: fallbackState, reason: fallbackReason, untilMs: fallbackUntil },
          '5h': { enabled: summary.fiveHourEnabled === true, state: summary.fiveHourEnabled === true ? fallbackState : 'off', reason: fallbackReason, untilMs: fallbackUntil }
        }
      };
    }
    if (!poolSummary || poolSummary.selected !== true) return null;
    const winSummary = poolSummary.windows && typeof poolSummary.windows === 'object' ? poolSummary.windows[windowKey] : null;
    if (!winSummary || winSummary.enabled !== true) return null;

    let state = String(winSummary.state || 'off');
    let reason = String(winSummary.reason || '');
    let untilMs = qbNormalizeEpochMsOrNull(winSummary.untilMs);
    const accountBlocked = summary.accountBlocked === true;
    if (accountBlocked && state !== 'off') {
      state = 'paused';
      reason = String(summary.accountBlockedReason || reason || 'account_blocked');
      untilMs = qbNormalizeEpochMsOrNull(summary.accountBlockedUntilMs) ?? untilMs;
    }
    if (state === 'off') return null;

    const isFullUnstarted = rowInfo.isFullUnstarted === true;

    if ((state === 'cooldown' || state === 'paused') && untilMs !== null && untilMs <= nowMs) {
      state = 'armed';
      reason = '';
      untilMs = null;
    }

    if (state === 'armed') {
      if (!isFullUnstarted) return null;
    } else if (state !== 'in_flight' && state !== 'cooldown' && state !== 'paused') {
      return null;
    }

    const badge = {
      state,
      reason,
      untilMs,
      poolKey,
      windowKey,
      isFullUnstarted,
      accountBlocked,
      resolvedAtMs: nowMs
    };
    const copy = qbFormatAutoStartBadgeCopy(badge, nowMs, false);
    if (!copy) return null;
    badge.label = copy.label;
    badge.title = copy.title;
    return badge;
  }

  function qbParseCssColorLuminance(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s || s === 'transparent' || s === 'rgba(0, 0, 0, 0)') return null;
    if (typeof parseRgbLuminance === 'function') {
      const lum = parseRgbLuminance(s);
      if (lum !== null && Number.isFinite(lum)) return lum;
    }
    const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) return qbRelativeLuminance(s);
    const rgbMatch = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*[,/]\s*([\d.]+%?))?/i);
    if (rgbMatch) {
      if (rgbMatch[4] !== undefined) {
        const a = rgbMatch[4].endsWith('%') ? Number(rgbMatch[4].slice(0, -1)) / 100 : Number(rgbMatch[4]);
        if (Number.isFinite(a) && a <= 0.01) return null;
      }
      return (0.299 * Number(rgbMatch[1]) + 0.587 * Number(rgbMatch[2]) + 0.114 * Number(rgbMatch[3])) / 255;
    }
    return null;
  }

  function resolveBoardSurfaceTone(targetEl = null, opts = {}) {
    if (opts && (opts.surface === 'light' || opts.surface === 'dark')) return opts.surface;
    if (opts && typeof opts.isLight === 'boolean') return opts.isLight ? 'light' : 'dark';
    try {
      const candidates = [];
      if (targetEl) {
        candidates.push(targetEl);
        if (typeof targetEl.closest === 'function') {
          const panelNode = targetEl.closest('#panel-quota, .quota-panel');
          if (panelNode && panelNode !== targetEl) candidates.push(panelNode);
        }
        const rootHost = targetEl.getRootNode?.()?.host;
        if (rootHost) candidates.push(rootHost);
      }
      if (typeof host !== 'undefined' && host && !candidates.includes(host)) {
        candidates.push(host);
      }

      for (const node of candidates) {
        const explicitTone = node?.getAttribute?.('data-panel-tone');
        if (explicitTone === 'light' || explicitTone === 'dark') return explicitTone;
      }
      for (const node of candidates) {
        const explicitTheme = node?.getAttribute?.('data-theme');
        if (explicitTheme === 'light' || explicitTheme === 'dark') return explicitTheme;
      }

      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const probeNodes = [targetEl, targetEl?.closest?.('#panel-quota')].filter(Boolean);
        for (const pNode of probeNodes) {
          const cs = window.getComputedStyle(pNode);
          const bgCandidates = [
            cs?.getPropertyValue?.('--qb-bg-canvas'),
            cs?.backgroundColor
          ];
          for (const rawBg of bgCandidates) {
            const lum = qbParseCssColorLuminance(rawBg);
            if (lum !== null) return lum > 0.55 ? 'light' : 'dark';
          }
        }
      }
    } catch { }
    return 'dark';
  }

  function qbIsLightSurface(targetEl = null, opts = {}) {
    return resolveBoardSurfaceTone(targetEl, opts) === 'light';
  }

  function getDecileStep(pct) {
    const pctNum = qbFiniteNumOrNull(pct);
    if (pctNum === null) return 0;
    const clamped = qbClamp(pctNum, 0, 100);
    if (clamped <= 10) return 1;
    return Math.min(10, Math.ceil(clamped / 10));
  }

  function qbFormatBoundaryAwarePercent(pct, upstreamPercentText) {
    const pctNum = qbFiniteNumOrNull(pct);
    if (pctNum === null) {
      return t('quota.time.unknown');
    }
    const clamped = qbClamp(pctNum, 0, 100);
    if (clamped <= 0) return '0%';
    if (clamped < 0.1) return '<0.1%';
    if (clamped < 1) return `${clamped.toFixed(1)}%`;
    if (clamped > 10 && clamped < 10.5) {
      const oneDec = clamped.toFixed(1);
      if (oneDec !== '10.0') return `${oneDec}%`;
      return `${Number(clamped.toFixed(2))}%`;
    }
    const cleanUpstream = typeof upstreamPercentText === 'string' ? upstreamPercentText.trim() : '';
    if (
      cleanUpstream
      && cleanUpstream !== '未知'
      && cleanUpstream !== 'Unknown'
      && cleanUpstream !== '—'
      && cleanUpstream !== '--'
      && cleanUpstream !== '--%'
      && !qbIsZeroPercentString(cleanUpstream)
    ) {
      return cleanUpstream;
    }
    return `${Math.round(clamped)}%`;
  }

  function qbNormalizeResetTimeText(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const low = trimmed.toLowerCase();
    if (trimmed === '未知' || trimmed === '—' || trimmed === '-' || low === 'unknown' || low === 'null' || low === 'undefined') {
      return '';
    }
    return trimmed;
  }

  function resolveDecileSpec(paletteId, pct, opts = {}) {
    const isLight = qbIsLightSurface(opts.boardEl || null, opts);
    if (opts.noPermission) {
      if (isLight) {
        return { ...QB_NO_PERMISSION_SPEC, surfaceTone: 'light', digitColor: '#1D4ED8', pillText: '#1D4ED8', pillBg: 'rgba(37, 99, 235, 0.10)', pillBorder: 'rgba(37, 99, 235, 0.30)' };
      }
      return { ...QB_NO_PERMISSION_SPEC, surfaceTone: 'dark' };
    }
    const pctNum = qbFiniteNumOrNull(pct);
    if (opts.unknown || pctNum === null) {
      if (isLight) {
        return { ...QB_UNKNOWN_SPEC, surfaceTone: 'light', digitColor: '#52525B', pillText: '#52525B', pillBg: 'rgba(82, 82, 91, 0.08)', pillBorder: 'rgba(82, 82, 91, 0.22)' };
      }
      return { ...QB_UNKNOWN_SPEC, surfaceTone: 'dark' };
    }
    const clamped = qbClamp(pctNum, 0, 100);
    const step = getDecileStep(clamped);

    if (step === 1) {
      return {
        ...RED_ALERT_SPEC,
        surfaceTone: isLight ? 'light' : 'dark',
        isZero: clamped <= 0,
        ...(isLight ? {
          dialStart: '#EF4444',
          dialEnd: '#B91C1C',
          tipDot: '#DC2626',
          digitColor: '#DC2626',
          orbitalStroke: 'rgba(220, 38, 38, 0.56)',
          baseRail: 'rgba(220, 38, 38, 0.30)',
          pillText: '#B91C1C',
          pillBg: 'rgba(239, 68, 68, 0.10)',
          pillBorder: 'rgba(220, 38, 38, 0.36)'
        } : {})
      };
    }

    const palette = getPoolPalette(paletteId);
    const rawHex = palette.steps[step - 1];
    const hex = isLight ? deriveLightSurfaceFillHex(rawHex) : rawHex;
    const lum = qbRelativeLuminance(hex);

    const dialStart = isLight ? qbMixHex(hex, '#18181B', 0.08) : qbMixHex(hex, '#FFFFFF', 0.18);
    const dialEnd = isLight ? qbMixHex(hex, '#18181B', 0.24) : qbMixHex(hex, '#181818', 0.14);
    const tipDot = isLight ? deriveLightReadableTextHex(rawHex) : qbMixHex(hex, '#FFFFFF', 0.55);
    const darkDigitColor = lum < 0.56 ? qbMixHex(hex, '#FFFFFF', 0.34) : hex;
    const darkPillText = lum < 0.52 ? qbMixHex(hex, '#FFFFFF', 0.30) : hex;
    const lightTextHex = isLight ? deriveLightReadableTextHex(rawHex) : '';

    return {
      step,
      pctLabel: `${step * 10}%`,
      hex,
      rawHex,
      surfaceTone: isLight ? 'light' : 'dark',
      isRedAlert: false,
      isZero: false,
      isUnknown: false,
      isNoPermission: false,
      dialStart,
      dialEnd,
      tipDot,
      digitColor: isLight ? lightTextHex : darkDigitColor,
      orbitalStroke: qbRgbaStr(isLight ? lightTextHex : hex, isLight ? 0.56 : 0.60),
      baseRail: qbRgbaStr(isLight ? hex : hex, isLight ? 0.42 : 0.34),
      pillBg: qbRgbaStr(isLight ? lightTextHex : hex, isLight ? 0.10 : 0.13),
      pillBorder: qbRgbaStr(isLight ? lightTextHex : hex, isLight ? 0.32 : 0.40),
      pillText: isLight ? lightTextHex : darkPillText
    };
  }

  function resolveCellColor(paletteId, cellIndex, targetPct, colorMode, opts = {}) {
    const isLight = qbIsLightSurface(opts.boardEl || null, opts);
    const spec = resolveDecileSpec(paletteId, targetPct, { ...opts, isLight });
    if (spec.isUnknown || spec.isNoPermission) return 'transparent';
    if (spec.isRedAlert || colorMode !== 'progressive') {
      return spec.hex;
    }
    const palette = getPoolPalette(paletteId);
    const segIdx = Math.floor(cellIndex / 2);
    const baseHex = segIdx === 0
      ? palette.segment0Hex
      : palette.steps[qbClamp(segIdx, 1, 9)];
    return isLight ? deriveLightSurfaceFillHex(baseHex) : baseHex;
  }

  function computeCellSpec(pct) {
    const pctNum = qbFiniteNumOrNull(pct);
    if (pctNum === null) {
      return { activeCells: 0, fullCells: 0, tailRatio: 0 };
    }
    const clamped = qbClamp(pctNum, 0, 100);
    if (clamped <= 0) {
      return { activeCells: 0, fullCells: 0, tailRatio: 0 };
    }
    const exact = (clamped / 100) * QB_CELL_COUNT;
    const fullCells = Math.floor(exact);
    const remainder = Number((exact - fullCells).toFixed(4));
    const activeCells = remainder > 0.001
      ? Math.min(QB_CELL_COUNT, fullCells + 1)
      : Math.min(QB_CELL_COUNT, fullCells);
    const tailRatio = remainder > 0.001 ? qbClamp(remainder, 0.06, 0.99) : 1;
    return { activeCells, fullCells, tailRatio };
  }

  function splitDialTotalHours(remainSec) {
    const safe = Math.max(0, Math.floor(Number(remainSec) || 0));
    const totalHours = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const left = totalHours >= 100 ? String(totalHours) : qbPad2(totalHours);
    return { left, right: qbPad2(mins), totalHours };
  }

  function formatExactTotalHoursTooltip(remainSec, remainPct, resetAt) {
    const safe = Math.max(0, Math.floor(Number(remainSec) || 0));
    const totalHours = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    const elapsedPct = 100 - Math.round(qbClamp(remainPct, 0, 100));
    const remPctInt = Math.round(qbClamp(remainPct, 0, 100));
    const hoursStr = totalHours >= 100 ? String(totalHours) : qbPad2(totalHours);
    const resetLabel = qbNormalizeResetTimeText(resetAt);
    const tr = (zhCn, zhTw, en, vars) => (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function'
      ? globalThis.__AG_TR__(currentPanelLanguage, zhCn, zhTw, en, vars)
      : (currentPanelLanguage === 'en' ? en : (currentPanelLanguage === 'zh-TW' ? zhTw : zhCn)));
    const resetTail = resetLabel
      ? tr(' · 重置 {reset}', ' · 重設 {reset}', ' · Reset {reset}', { reset: resetLabel })
      : '';

    if (totalHours >= 24) {
      const days = Math.floor(totalHours / 24);
      const remHours = totalHours % 24;
      return tr(
        '剩余 {h}小时{m}分{s}秒 · {d}天{rh}小时 · 已过 {elapsed}% · 剩余 {rem}%{tail}',
        '剩餘 {h}小時{m}分{s}秒 · {d}天{rh}小時 · 已過 {elapsed}% · 剩餘 {rem}%{tail}',
        'Left {h}h {m}m {s}s · {d}d {rh}h · Elapsed {elapsed}% · Left {rem}%{tail}',
        { h: hoursStr, m: qbPad2(mins), s: qbPad2(secs), d: days, rh: remHours, elapsed: elapsedPct, rem: remPctInt, tail: resetTail }
      );
    }
    return tr(
      '剩余 {h}小时{m}分{s}秒 · 已过 {elapsed}% · 剩余 {rem}%{tail}',
      '剩餘 {h}小時{m}分{s}秒 · 已過 {elapsed}% · 剩餘 {rem}%{tail}',
      'Left {h}h {m}m {s}s · Elapsed {elapsed}% · Left {rem}%{tail}',
      { h: hoursStr, m: qbPad2(mins), s: qbPad2(secs), elapsed: elapsedPct, rem: remPctInt, tail: resetTail }
    );
  }

  function qbStripParensForDisplay(raw) {
    if (!raw) return '';
    return String(raw)
      .replace(/[（(]\s*/g, ' · ')
      .replace(/\s*[）)]/g, '')
      .replace(/(?:\s*·\s*){2,}/g, ' · ')
      .replace(/^\s*·\s*|\s*·\s*$/g, '')
      .trim();
  }

  function qbComputePaceLabel(pct, benchmarkPct, opts = {}) {
    if (opts.noPermission) return t('quota.state.no_permission');
    const pctNum = qbFiniteNumOrNull(pct);
    if (opts.unknown || pctNum === null) {
      return t('quota.state.unknown');
    }
    const rawPct = qbClamp(pctNum, 0, 100);
    if (rawPct <= 0) return t('quota.board.paceExhausted');
    if (rawPct <= 10) return t('quota.board.paceRedAlert');
    const benchNum = qbFiniteNumOrNull(benchmarkPct);
    if (benchNum === null) {
      return t('quota.board.paceNoBaseline');
    }
    const p = Math.round(rawPct);
    const b = Math.round(qbClamp(benchNum, 0, 100));
    const diff = p - b;
    if (diff >= 10) return `${t('quota.pace.surplus')} +${diff}%`;
    if (diff >= -4) return diff === 0 ? t('quota.pace.balanced') : `${t('quota.pace.balanced')} ${diff > 0 ? '+' : ''}${diff}%`;
    if (diff >= -20) return `${t('quota.pace.fast')} ${diff}%`;
    return `${t('quota.pace.overburn')} ${diff}%`;
  }

  function buildMiniRingSvg(ownerDoc) {
    const svg = qbCreateSvgEl('svg', {
      class: 'mini-ring',
      viewBox: '0 0 18 18',
      'aria-hidden': 'true'
    }, ownerDoc);
    const track = qbCreateSvgEl('circle', {
      class: 'mini-ring-track',
      cx: '9',
      cy: '9',
      r: String(QB_MINI_R)
    }, ownerDoc);
    const arc = qbCreateSvgEl('circle', {
      class: 'mini-ring-arc',
      cx: '9',
      cy: '9',
      r: String(QB_MINI_R),
      transform: 'rotate(-90 9 9)',
      'stroke-dasharray': QB_MINI_C.toFixed(3),
      'stroke-dashoffset': QB_MINI_C.toFixed(3)
    }, ownerDoc);
    const topDot = qbCreateSvgEl('circle', {
      class: 'mini-ring-dot',
      cx: '9',
      cy: '2.2',
      r: '1.1',
      fill: '#ffffff'
    }, ownerDoc);
    svg.appendChild(track);
    svg.appendChild(arc);
    svg.appendChild(topDot);
    return { svg, arc, topDot };
  }

  function buildCircularDial(uidPrefix, rowId, title, ownerDoc) {
    const safeId = String(rowId || 'row').replace(/[^a-zA-Z0-9_-]/g, '_');
    const gradId = `agQbDialGrad_${uidPrefix}_${safeId}`;

    const zone = qbCreateEl('div', 'row-dial-zone', undefined, ownerDoc);
    const wrapper = qbCreateEl('div', 'dial-wrapper', undefined, ownerDoc);
    wrapper.setAttribute('tabindex', '0');
    wrapper.setAttribute('aria-label', `${title} ${t('quota.dial.aria', { time: '--:--' })}`);

    const tooltip = qbCreateEl('div', 'dial-tooltip', t('quota.dial.pending'), ownerDoc);
    tooltip.setAttribute('role', 'tooltip');

    const svg = qbCreateSvgEl('svg', {
      class: 'dial-svg',
      viewBox: `0 0 ${QB_DIAL_SIZE} ${QB_DIAL_SIZE}`,
      'aria-hidden': 'true'
    }, ownerDoc);

    const defs = qbCreateSvgEl('defs', undefined, ownerDoc);
    const grad = qbCreateSvgEl('linearGradient', {
      id: gradId,
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '100%'
    }, ownerDoc);
    const stopStart = qbCreateSvgEl('stop', { offset: '0%', 'stop-color': '#3CC999' }, ownerDoc);
    const stopEnd = qbCreateSvgEl('stop', { offset: '100%', 'stop-color': '#18A878' }, ownerDoc);
    grad.appendChild(stopStart);
    grad.appendChild(stopEnd);
    defs.appendChild(grad);
    svg.appendChild(defs);

    const ticksGroup = qbCreateSvgEl('g', undefined, ownerDoc);
    for (let i = 0; i < 24; i += 1) {
      const isMajor = i % 6 === 0;
      const rad = ((i * 15 - 90) * Math.PI) / 180;
      const r1 = isMajor ? 30.2 : 31.2;
      const r2 = 33.6;
      const line = qbCreateSvgEl('line', {
        class: isMajor ? 'dial-tick dial-tick--major' : 'dial-tick',
        x1: (QB_DIAL_CX + r1 * Math.cos(rad)).toFixed(2),
        y1: (QB_DIAL_CY + r1 * Math.sin(rad)).toFixed(2),
        x2: (QB_DIAL_CX + r2 * Math.cos(rad)).toFixed(2),
        y2: (QB_DIAL_CY + r2 * Math.sin(rad)).toFixed(2),
        'stroke-width': isMajor ? '1.15' : '0.85',
        'stroke-linecap': 'round'
      }, ownerDoc);
      ticksGroup.appendChild(line);
    }
    svg.appendChild(ticksGroup);

    const orbital = qbCreateSvgEl('circle', {
      class: 'dial-orbital',
      cx: String(QB_DIAL_CX),
      cy: String(QB_DIAL_CY),
      r: '31.5',
      stroke: 'rgba(60, 201, 153, 0.58)'
    }, ownerDoc);

    const track = qbCreateSvgEl('circle', {
      class: 'dial-track',
      cx: String(QB_DIAL_CX),
      cy: String(QB_DIAL_CY),
      r: String(QB_DIAL_R)
    }, ownerDoc);

    const arc = qbCreateSvgEl('circle', {
      class: 'dial-arc',
      cx: String(QB_DIAL_CX),
      cy: String(QB_DIAL_CY),
      r: String(QB_DIAL_R),
      transform: `rotate(-90 ${QB_DIAL_CX} ${QB_DIAL_CY})`,
      stroke: `url(#${gradId})`,
      'stroke-dasharray': QB_DIAL_C.toFixed(3),
      'stroke-dashoffset': QB_DIAL_C.toFixed(3)
    }, ownerDoc);

    const tipDot = qbCreateSvgEl('circle', {
      class: 'dial-tip-dot',
      cx: String(QB_DIAL_CX),
      cy: String(QB_DIAL_CY - QB_DIAL_R),
      r: '2.25',
      fill: '#ffffff'
    }, ownerDoc);

    svg.appendChild(orbital);
    svg.appendChild(track);
    svg.appendChild(arc);
    svg.appendChild(tipDot);

    const digits = qbCreateEl('div', 'dial-digits', undefined, ownerDoc);
    const leftSpan = qbCreateEl('span', 'dial-left', '--', ownerDoc);
    const colonSpan = qbCreateEl('span', 'dial-colon', ':', ownerDoc);
    const rightSpan = qbCreateEl('span', 'dial-right', '--', ownerDoc);
    digits.appendChild(leftSpan);
    digits.appendChild(colonSpan);
    digits.appendChild(rightSpan);

    wrapper.appendChild(tooltip);
    wrapper.appendChild(svg);
    wrapper.appendChild(digits);
    zone.appendChild(wrapper);

    return {
      zone,
      wrapper,
      tooltip,
      stopStart,
      stopEnd,
      orbital,
      arc,
      tipDot,
      digits,
      leftSpan,
      colonSpan,
      rightSpan,
      gradId
    };
  }

  function buildQuotaBoardItemsFromView(view, nowMs, opts = {}) {
    const safeNowMs = qbNormalizeEpochMsOrNull(nowMs) ?? Date.now();
    const paceSuppressed = Boolean(opts.paceSuppressed);
    const coreRef = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : (globalThis.__AGContextMeterCore || null);
    const normalizedView = (coreRef?.normalizeEnterpriseQuotaSnapshot && view)
      ? coreRef.normalizeEnterpriseQuotaSnapshot(view, null, safeNowMs)
      : view;
    const pools = Array.isArray(normalizedView?.pools) ? normalizedView.pools.filter(Boolean) : [];
    const accountScopeKey = opts.accountScopeKey || normalizedView?.accountScopeKey || (typeof quotaState !== 'undefined' ? quotaState?.accountScopeKey : null) || null;
    const scopeKeyNorm = qbNormalizeScopeKey(accountScopeKey);
    const viewSyncState = String(normalizedView?.syncState || '').trim().toLowerCase();
    const viewTransient = qbIsTransientViewState(normalizedView, pools);
    const viewIsStale = Boolean(
      viewSyncState === 'stale'
      || viewSyncState === 'fallback'
      || viewSyncState === 'error'
      || viewSyncState === 'offline'
      || normalizedView?.isStale === true
    );
    const autoStartSummary = qbReadAutoStartSummary(accountScopeKey, safeNowMs, opts);

    const isStandaloneGeminiVariant = (p) => {
      const pk = String(p?.poolKey || p?.sharedKey || '').toLowerCase();
      if (pk === 'shared_gemini_main') return false;
      if (pk.includes('carbon') || pk.includes('argon') || pk.includes('helium') || pk.includes('m670') || pk.includes('m667') || pk.includes('m417') || pk.includes('m668') || pk.includes('m681') || pk.includes('m556') || pk.includes('m557') || pk.includes('m558') || pk.includes('m559')) return true;
      return (p?.buckets || []).some(b => {
        const bid = String(b?.bucketId || '').toLowerCase();
        return bid.includes('carbon') || bid.includes('argon') || bid.includes('helium') || bid.includes('m670') || bid.includes('m667') || bid.includes('m417') || bid.includes('m668') || bid.includes('m681') || bid.includes('m556') || bid.includes('m557') || bid.includes('m558') || bid.includes('m559');
      });
    };
    const isGeminiMainPool = (p) => {
      if (isStandaloneGeminiVariant(p)) return false;
      const pk = String(p?.poolKey || '').toLowerCase();
      if (pk === 'shared_gemini_main' || pk.includes('gemini')) return true;
      return (p?.buckets || []).some(b => String(b?.bucketId || '').toLowerCase().includes('gemini'));
    };
    const isShared3pPool = (p) => {
      const pk = String(p?.poolKey || '').toLowerCase();
      if (pk === 'shared_3p_pool' || pk.includes('3p') || pk.includes('claude') || pk.includes('gpt')) return true;
      return (p?.buckets || []).some(b => {
        const bid = String(b?.bucketId || '').toLowerCase();
        return bid.includes('3p') || bid.includes('claude') || bid.includes('gpt');
      });
    };

    const geminiPool = pools.find(p => String(p?.poolKey || '').toLowerCase() === 'shared_gemini_main')
      || pools.find(isGeminiMainPool)
      || null;
    const sharedPool = pools.find(p => p !== geminiPool && String(p?.poolKey || '').toLowerCase() === 'shared_3p_pool')
      || pools.find(p => p !== geminiPool && isShared3pPool(p))
      || null;
    const extraPools = pools.filter(p => p !== geminiPool && p !== sharedPool);

    const findBucketByWindow = (pool, targetWin) => {
      if (!pool || !Array.isArray(pool.buckets)) return null;
      const wantedTag = qbNormalizeWindowTag(targetWin);
      return pool.buckets.find(b => {
        const wk = qbNormalizeWindowTag(b?.windowKey);
        const ws = qbNormalizeWindowTag(b?.windowShort);
        const bid = String(b?.bucketId || '').toLowerCase();
        if (wantedTag === '7d') {
          return wk === '7d' || ws === '7d' || bid.includes('weekly') || bid.includes('7d') || bid.includes('7day');
        }
        if (wantedTag === '5h') {
          return wk === '5h' || ws === '5h' || bid.includes('5h') || bid.includes('five_hour') || bid.includes('five-hour') || bid.includes('5hour');
        }
        return false;
      }) || null;
    };

    const buildRowItem = ({
      rowId,
      paletteId,
      groupId,
      groupTitle,
      groupSubtitle,
      title,
      windowTag,
      isShared,
      pool,
      bucket,
      defaultTotalSec,
      isCurrentPool
    }) => {
      const normWindowTag = qbNormalizeWindowTag(windowTag) || String(windowTag || '').toLowerCase();
      const noPermission = Boolean(pool?.noPermission || String(pool?.status || '').trim().toLowerCase() === 'no_permission');
      const rawFrac = !noPermission ? qbResolveBucketRemainingFraction(bucket) : null;
      const isEnterpriseSharedRow = Boolean(
        !noPermission
        && rawFrac === null
        && (bucket?.isEnterpriseShared || pool?.isEnterpriseShared)
      );
      const isPaygRow = Boolean(
        isEnterpriseSharedRow
        && ((bucket?.quotaModel || pool?.quotaModel) === 'payg_usage')
      );
      const unknown = !noPermission && !isEnterpriseSharedRow && rawFrac === null;
      const pct = isEnterpriseSharedRow ? 100 : (rawFrac === null ? null : rawFrac * 100);
      const percentText = noPermission
        ? t('quota.short.no_permission')
        : (isEnterpriseSharedRow
          ? (isPaygRow ? 'PAYG' : t('quota.short.shared_pool'))
          : (unknown ? QB_NEUTRAL_PLACEHOLDER : qbFormatBoundaryAwarePercent(pct, bucket?.percentText)));

      const inferredDurationMs = bucket
        ? (coreRef?.inferQuotaWindowDurationMs
          ? coreRef.inferQuotaWindowDurationMs(bucket.windowKey, bucket.bucketId)
          : defaultTotalSec * 1000)
        : defaultTotalSec * 1000;
      const totalSec = Math.max(1, Math.round((qbFiniteNumOrNull(inferredDurationMs) || defaultTotalSec * 1000) / 1000));

      const parsedResetAtMs = !noPermission && bucket && bucket.hasResetTime !== false
        ? (qbNormalizeEpochMsOrNull(bucket.resetAtMs)
          ?? qbNormalizeEpochMsOrNull(bucket.resetTimeIso ?? bucket.resetTime ?? bucket.reset_time))
        : null;
      const hasResetTime = Boolean(parsedResetAtMs !== null);
      const resetAtMs = hasResetTime ? parsedResetAtMs : null;
      const remainMs = hasResetTime ? Math.max(0, resetAtMs - safeNowMs) : null;
      const remainSec = remainMs === null ? null : Math.floor(remainMs / 1000);
      const cleanResetAt = hasResetTime ? qbNormalizeResetTimeText(bucket?.resetTimeText) : '';
      const resetAt = cleanResetAt || null;

      let benchmarkPct = null;
      if (!noPermission && !unknown && !paceSuppressed && hasResetTime && totalSec > 0) {
        const paceTimeRem = bucket?.pace && bucket.pace.available
          ? qbFiniteNumOrNull(bucket.pace.timeRemaining)
          : null;
        if (paceTimeRem !== null) {
          benchmarkPct = qbClamp(paceTimeRem * 100, 0, 100);
        } else {
          benchmarkPct = qbClamp((remainSec / totalSec) * 100, 0, 100);
        }
      }

      const compactCountdown = hasResetTime
        ? (remainMs <= 0 ? t('quota.resetPassReason') : formatCountdownMsCompact(remainMs))
        : '';
      const totalHoursFloor = remainSec === null ? 0 : Math.floor(remainSec / 3600);

      let timeSummary = '';
      let resetSubtext = '';
      if (noPermission) {
        timeSummary = t('quota.state.no_permission');
        resetSubtext = qbStripParensForDisplay(pool?.unavailabilityReason || t('quota.board.noPermSubtext'));
      } else if (isEnterpriseSharedRow) {
        timeSummary = isPaygRow ? t('quota.est.enterprisePayg') : t('quota.est.enterpriseShared');
        resetSubtext = isPaygRow ? 'PAYG' : t('quota.short.shared_pool');
      } else if (hasResetTime) {
        const summaryParts = [];
        if (cleanResetAt) summaryParts.push(cleanResetAt);
        if (compactCountdown) summaryParts.push(compactCountdown);
        timeSummary = summaryParts.join(' · ') || t('quota.dial.pending');
        const remainPctInt = Math.round(qbClamp((remainSec / totalSec) * 100, 0, 100));
        if (remainMs <= 0) {
          resetSubtext = `${t('quota.resetPassReason')} · ${t('quota.pace.timeLeft', { pct: remainPctInt })}`;
        } else if (normWindowTag === '7d' && totalHoursFloor >= 1) {
          resetSubtext = t('quota.board.resetSubtextWeekly', {
            countdown: compactCountdown,
            hours: totalHoursFloor,
            pct: remainPctInt
          });
        } else {
          resetSubtext = t('quota.pace.resetIn', {
            countdown: compactCountdown,
            pct: remainPctInt
          });
        }
      } else if (unknown) {
        timeSummary = t('quota.dial.pending');
        resetSubtext = t('quota.board.unknownSubtext');
      } else {
        timeSummary = t('quota.dial.pending');
        resetSubtext = t('quota.dial.pending');
      }

      const rawTokenCaption = (!noPermission && bucket?.tokenEstimate && typeof formatBucketTokenEstimateLine === 'function')
        ? formatBucketTokenEstimateLine(bucket.tokenEstimate, { poolKey: pool?.poolKey || null, pool })
        : '';
      const tokenCaption = qbStripParensForDisplay(rawTokenCaption);

      const displayWindowTag = isEnterpriseSharedRow
        ? (isPaygRow ? 'PAYG' : 'TEAM')
        : qbFormatWindowDisplayTag(normWindowTag || windowTag);
      const badges = [{ label: displayWindowTag, shared: false }];
      if (isCurrentPool) {
        badges.push({ label: t('quota.current.tag'), shared: false, isCurrent: true });
      }

      let weeklyPacingWarnText = '';
      if (normWindowTag === '7d' && !noPermission && !unknown && !paceSuppressed && hasResetTime && resetAtMs > safeNowMs && pct !== null && pct > 0) {
        const coreApi = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
        const pacing = coreApi && typeof coreApi.computeWeeklyQuotaPacing === 'function'
          ? coreApi.computeWeeklyQuotaPacing({ remainingPct: pct, resetAtMs, nowMs: safeNowMs })
          : null;
        if (pacing && pacing.warnEarlyExhaust) {
          weeklyPacingWarnText = t('quota.weeklyPacingWarn', {
            pace: pacing.paceLabel || pacing.paceMultiplier.toFixed(1),
            hours: pacing.shortfallHoursRounded
          });
        }
      }

      const normalizedWindowKey = isEnterpriseSharedRow
        ? (isPaygRow ? 'payg' : 'shared')
        : (normWindowTag === '7d' ? 'weekly' : (normWindowTag === '5h' ? '5h' : (normWindowTag === '24h' ? 'daily' : (bucket?.windowKey || '5h'))));
      const resolvedPoolKey = pool?.poolKey || pool?.sharedKey || null;
      const autoStartBadge = isEnterpriseSharedRow ? null : qbResolveRowAutoStartBadge({
        poolKey: resolvedPoolKey,
        windowKey: normalizedWindowKey,
        noPermission,
        isFullUnstarted: autoStartSummary?.weeklyEnabled && coreRef?.isQuotaAutoStartDisplayTarget?.(pool, bucket, safeNowMs)
      }, autoStartSummary, safeNowMs);

      return {
        id: rowId,
        paletteId,
        groupId,
        groupTitle,
        groupSubtitle,
        accountScopeKey: scopeKeyNorm,
        syncState: viewSyncState,
        isTransientError: viewTransient,
        isStale: viewIsStale,
        isStaleFallback: false,
        poolKey: resolvedPoolKey,
        bucketId: bucket?.bucketId || null,
        windowKey: normalizedWindowKey,
        title,
        badges,
        autoStartBadge,
        pct,
        percentText,
        unknown,
        noPermission,
        isEnterpriseShared: isEnterpriseSharedRow,
        hasResetTime: isEnterpriseSharedRow ? false : hasResetTime,
        resetAtMs: isEnterpriseSharedRow ? null : resetAtMs,
        remainSec: isEnterpriseSharedRow ? null : remainSec,
        totalSec,
        resetAt: isEnterpriseSharedRow ? null : resetAt,
        benchmarkPct: isEnterpriseSharedRow ? null : benchmarkPct,
        timeSummary,
        resetSubtext,
        tokenCaption,
        weeklyPacingWarnText,
        paceSuppressed
      };
    };

    const currentPoolKey = normalizedView?.currentModel?.poolKey || null;
    const geminiIsShared = Boolean((geminiPool?.models || []).length > 1);
    const sharedIsShared = sharedPool ? Boolean((sharedPool.models || []).length !== 1) : true;
    const isPoolEnterpriseSharedOnly = (p) => {
      if (!p || p.noPermission || !p.isEnterpriseShared) return false;
      const b7 = findBucketByWindow(p, 'weekly');
      const b5 = findBucketByWindow(p, '5h');
      return qbResolveBucketRemainingFraction(b7) === null && qbResolveBucketRemainingFraction(b5) === null;
    };

    const items = [];
    if (isPoolEnterpriseSharedOnly(geminiPool)) {
      const isGemPayg = geminiPool.quotaModel === 'payg_usage';
      items.push(buildRowItem({
        rowId: 'gemini-shared',
        paletteId: 'gemini-7d',
        groupId: 'gemini',
        groupTitle: 'GEMINI',
        groupSubtitle: t('quota.board.geminiSub'),
        title: `Gemini · ${isGemPayg ? 'PAYG' : t('quota.short.shared_pool')}`,
        windowTag: isGemPayg ? 'PAYG' : 'TEAM',
        isShared: geminiIsShared,
        pool: geminiPool,
        bucket: geminiPool.primaryBucket || geminiPool.buckets?.[0] || null,
        defaultTotalSec: 7 * 86400,
        isCurrentPool: Boolean(geminiPool && currentPoolKey && geminiPool.poolKey === currentPoolKey)
      }));
    } else {
      items.push(
        buildRowItem({
          rowId: 'gemini-7d',
          paletteId: 'gemini-7d',
          groupId: 'gemini',
          groupTitle: 'GEMINI',
          groupSubtitle: t('quota.board.geminiSub'),
          title: t('quota.board.gemini7dTitle'),
          windowTag: '7d',
          isShared: geminiIsShared,
          pool: geminiPool,
          bucket: findBucketByWindow(geminiPool, 'weekly'),
          defaultTotalSec: 7 * 86400,
          isCurrentPool: Boolean(geminiPool && currentPoolKey && geminiPool.poolKey === currentPoolKey)
        }),
        buildRowItem({
          rowId: 'gemini-5h',
          paletteId: 'gemini-5h',
          groupId: 'gemini',
          groupTitle: 'GEMINI',
          groupSubtitle: t('quota.board.geminiSub'),
          title: t('quota.board.gemini5hTitle'),
          windowTag: '5h',
          isShared: geminiIsShared,
          pool: geminiPool,
          bucket: findBucketByWindow(geminiPool, '5h'),
          defaultTotalSec: 5 * 3600,
          isCurrentPool: Boolean(geminiPool && currentPoolKey && geminiPool.poolKey === currentPoolKey)
        })
      );
    }

    if (isPoolEnterpriseSharedOnly(sharedPool)) {
      const is3pPayg = sharedPool.quotaModel === 'payg_usage';
      items.push(buildRowItem({
        rowId: 'shared-enterprise',
        paletteId: 'shared-7d',
        groupId: 'shared',
        groupTitle: t('quota.board.sharedGroupTitle'),
        groupSubtitle: t('quota.board.sharedSub'),
        title: `${t('quota.board.sharedGroupTitle')} · ${is3pPayg ? 'PAYG' : t('quota.short.shared_pool')}`,
        windowTag: is3pPayg ? 'PAYG' : 'TEAM',
        isShared: sharedIsShared,
        pool: sharedPool,
        bucket: sharedPool.primaryBucket || sharedPool.buckets?.[0] || null,
        defaultTotalSec: 7 * 86400,
        isCurrentPool: Boolean(sharedPool && currentPoolKey && sharedPool.poolKey === currentPoolKey)
      }));
    } else {
      items.push(
        buildRowItem({
          rowId: 'shared-7d',
          paletteId: 'shared-7d',
          groupId: 'shared',
          groupTitle: t('quota.board.sharedGroupTitle'),
          groupSubtitle: t('quota.board.sharedSub'),
          title: t('quota.board.shared7dTitle'),
          windowTag: '7d',
          isShared: sharedIsShared,
          pool: sharedPool,
          bucket: findBucketByWindow(sharedPool, 'weekly'),
          defaultTotalSec: 7 * 86400,
          isCurrentPool: Boolean(sharedPool && currentPoolKey && sharedPool.poolKey === currentPoolKey)
        }),
        buildRowItem({
          rowId: 'shared-5h',
          paletteId: 'shared-5h',
          groupId: 'shared',
          groupTitle: t('quota.board.sharedGroupTitle'),
          groupSubtitle: t('quota.board.sharedSub'),
          title: t('quota.board.shared5hTitle'),
          windowTag: '5h',
          isShared: sharedIsShared,
          pool: sharedPool,
          bucket: findBucketByWindow(sharedPool, '5h'),
          defaultTotalSec: 5 * 3600,
          isCurrentPool: Boolean(sharedPool && currentPoolKey && sharedPool.poolKey === currentPoolKey)
        })
      );
    }

    for (let epIdx = 0; epIdx < extraPools.length; epIdx++) {
      const ep = extraPools[epIdx];
      const epBuckets = Array.isArray(ep.buckets) && ep.buckets.length ? ep.buckets : [null];
      const epGroupId = `extra-${ep.poolKey || epIdx}`;
      const epTitle = qbStripParensForDisplay(ep.title || ep.poolKey || t('quota.board.extraGroupTitle'));
      const epIsShared = Boolean((ep.models || []).length > 1);
      const fallbackWinKey = inferPoolDefaultWindowKey(ep);
      const fallbackWinTag = fallbackWinKey === 'weekly' ? '7d' : '5h';
      const sortedBuckets = [...epBuckets].sort((a, b) => {
        const order = bk => {
          const tag = qbNormalizeWindowTag(bk?.windowKey || bk?.windowShort);
          return tag === '7d' ? 0 : (tag === '5h' ? 1 : 2);
        };
        return order(a) - order(b);
      });
      for (let bIdx = 0; bIdx < sortedBuckets.length; bIdx++) {
        const b = sortedBuckets[bIdx];
        const bTag = qbNormalizeWindowTag(b?.windowKey || b?.windowShort);
        const bidLow = String(b?.bucketId || '').toLowerCase();
        const hasBucketWin = Boolean(
          bTag
          || bidLow.includes('weekly') || bidLow.includes('7d') || bidLow.includes('7day')
          || bidLow.includes('5h') || bidLow.includes('five_hour') || bidLow.includes('five-hour') || bidLow.includes('5hour')
        );
        const isWeekly = hasBucketWin
          ? (bTag === '7d' || bidLow.includes('weekly') || bidLow.includes('7d') || bidLow.includes('7day'))
          : (fallbackWinKey === 'weekly');
        const is5h = hasBucketWin
          ? (bTag === '5h' || bidLow.includes('5h') || bidLow.includes('five_hour') || bidLow.includes('five-hour') || bidLow.includes('5hour'))
          : (fallbackWinKey === '5h');
        const winTag = isWeekly ? '7d' : (is5h ? '5h' : (b?.windowShort || fallbackWinTag));
        const resolvedWinKey = isWeekly ? 'weekly' : (is5h ? '5h' : (b?.windowKey || fallbackWinKey));
        const rowId = `${epGroupId}-${b?.bucketId || b?.windowKey || bIdx}`;
        const extraPaletteId = resolveExtraPoolPaletteId(ep.poolKey || epGroupId, winTag, epIdx);
        const winTarget = b || { windowKey: resolvedWinKey, windowShort: winTag };
        const defaultSec = isWeekly
          ? 7 * 86400
          : (is5h ? 5 * 3600 : (bTag === '24h' ? 86400 : (fallbackWinKey === 'weekly' ? 7 * 86400 : 5 * 3600)));
        items.push(buildRowItem({
          rowId,
          paletteId: extraPaletteId,
          groupId: epGroupId,
          groupTitle: epTitle.toUpperCase(),
          groupSubtitle: t('quota.board.extraSub'),
          title: `${epTitle} · ${qbFormatQuotaWindowTitleSafe(winTarget, winTag)}`,
          windowTag: winTag,
          isShared: epIsShared,
          pool: ep,
          bucket: b,
          defaultTotalSec: defaultSec,
          isCurrentPool: Boolean(currentPoolKey && ep.poolKey === currentPoolKey)
        }));
      }
    }

    return { items, extraPools };
  }

  let qbInstanceCounter = 0;

  function createQuotaBoardController(boardEl, options = {}) {
    const uidPrefix = String(++qbInstanceCounter);
    const boardDoc = qbResolveOwnerDoc(boardEl);
    const onRefreshIconSpin = typeof options.onRefreshIconSpin === 'function' ? options.onRefreshIconSpin : () => {};
    const onHeaderSoftened = typeof options.onHeaderSoftened === 'function' ? options.onHeaderSoftened : () => {};
    const isReducedMotionFn = typeof options.isReducedMotion === 'function'
      ? options.isReducedMotion
      : () => qbDetectReducedMotion();
    const onOpenAutoStartSettings = typeof options.onOpenAutoStartSettings === 'function' ? options.onOpenAutoStartSettings : null;

    ensureQuotaBoardMotionStyles(boardEl);

    const ctrlState = {
      colorMode: 'uniform',
      surfaceTone: resolveBoardSurfaceTone(boardEl),
      runId: 0,
      phase: 'idle',
      activeRafs: new Set(),
      activeTimers: new Set(),
      activePickerCleanup: null,
      rows: [],
      rowMap: new Map(),
      expandedRowIds: new Set(),
      structureSig: '',
      lastBoardSig: '',
      hasRenderedOnce: false,
      timingVarsApplied: false,
      pendingHiddenItems: null,
      pendingHiddenOpts: null,
      renderCount: 0,
      skippedBySigCount: 0,
      skippedByHiddenCount: 0,
      timeline: [],
      pendingResolveSignal: null,
      refreshCycleActive: false,
      refreshCycleRunId: 0,
      refreshCycleGeneration: 0,
      preRefreshItems: null,
      drainDonePromise: null,
      scanWaiter: null,
      activeScanControl: null,
      lastValidRowsByScope: new Map()
    };

    function getScopeSnapshotMap(scopeKey, createIfMissing) {
      const key = scopeKey || '__default__';
      let bucketMap = ctrlState.lastValidRowsByScope.get(key);
      if (!bucketMap && createIfMissing) {
        if (ctrlState.lastValidRowsByScope.size >= QB_MAX_SCOPE_CACHE) {
          const oldestKey = ctrlState.lastValidRowsByScope.keys().next().value;
          if (oldestKey !== undefined) ctrlState.lastValidRowsByScope.delete(oldestKey);
        }
        bucketMap = new Map();
        ctrlState.lastValidRowsByScope.set(key, bucketMap);
      }
      return bucketMap || null;
    }

    function normalizeIncomingItem(rawItem) {
      const it = rawItem && typeof rawItem === 'object' ? { ...rawItem } : {};
      const noPermission = Boolean(it.noPermission);
      const isEnterpriseShared = Boolean(it.isEnterpriseShared);
      if (noPermission || isEnterpriseShared) {
        return it;
      }
      const pctNum = it.unknown ? null : qbFiniteNumOrNull(it.pct);
      if (pctNum === null) {
        const rawText = typeof it.percentText === 'string' ? it.percentText.trim() : '';
        const safeText = (rawText && !qbIsZeroPercentString(rawText)) ? rawText : QB_NEUTRAL_PLACEHOLDER;
        return {
          ...it,
          pct: null,
          unknown: true,
          percentText: safeText,
          benchmarkPct: null
        };
      }
      const clampedPct = qbClamp(pctNum, 0, 100);
      return {
        ...it,
        pct: clampedPct,
        unknown: false,
        percentText: it.percentText || qbFormatBoundaryAwarePercent(clampedPct, null)
      };
    }

    function reconcileItemsWithLastValidSnapshot(rawItems, reconcileOpts = {}) {
      if (!Array.isArray(rawItems)) return rawItems;
      const normalized = rawItems.map(normalizeIncomingItem);
      const hasAnyValidPct = normalized.some((it) => (
        !it.noPermission
        && !it.isEnterpriseShared
        && !it.unknown
        && qbFiniteNumOrNull(it.pct) !== null
      ));
      const batchIsTransient = Boolean(
        reconcileOpts.kind === 'error'
        || reconcileOpts.kind === 'fallback'
        || reconcileOpts.isTransient === true
        || !hasAnyValidPct
      );
      const mismatchBlocked = Boolean(reconcileOpts.accountIdentityMismatch === true);
      let scopeKey = qbNormalizeScopeKey(reconcileOpts.accountScopeKey);
      if (!scopeKey) {
        for (let i = 0; i < normalized.length; i += 1) {
          const cand = qbNormalizeScopeKey(normalized[i]?.accountScopeKey);
          if (cand) {
            scopeKey = cand;
            break;
          }
        }
      }
      const existingCache = mismatchBlocked ? null : getScopeSnapshotMap(scopeKey, false);
      let writeCache = null;

      return normalized.map((it) => {
        if (it.noPermission || it.isEnterpriseShared) return it;
        const pctNum = it.unknown ? null : qbFiniteNumOrNull(it.pct);
        const idKey = it.id ? `id:${it.id}` : '';
        const pwKey = (it.poolKey && it.windowKey) ? `pw:${it.poolKey}::${it.windowKey}` : '';
        if (pctNum !== null) {
          if (!mismatchBlocked) {
            if (!writeCache) writeCache = getScopeSnapshotMap(scopeKey, true);
            const snap = {
              pct: pctNum,
              percentText: it.percentText,
              hasResetTime: Boolean(it.hasResetTime),
              resetAtMs: qbNormalizeEpochMsOrNull(it.resetAtMs),
              remainSec: qbFiniteNumOrNull(it.remainSec),
              totalSec: it.totalSec,
              resetAt: it.resetAt || null,
              benchmarkPct: qbFiniteNumOrNull(it.benchmarkPct),
              timeSummary: it.timeSummary || '',
              resetSubtext: it.resetSubtext || '',
              tokenCaption: it.tokenCaption || ''
            };
            if (idKey) writeCache.set(idKey, snap);
            if (pwKey) writeCache.set(pwKey, snap);
          }
          return it;
        }
        if ((batchIsTransient || it.isTransientError) && existingCache) {
          const cached = (idKey && existingCache.get(idKey))
            || (pwKey && existingCache.get(pwKey))
            || null;
          if (cached && qbFiniteNumOrNull(cached.pct) !== null) {
            return {
              ...it,
              pct: cached.pct,
              percentText: cached.percentText,
              unknown: false,
              hasResetTime: cached.hasResetTime,
              resetAtMs: cached.resetAtMs,
              remainSec: cached.remainSec,
              totalSec: cached.totalSec || it.totalSec,
              resetAt: cached.resetAt,
              benchmarkPct: cached.benchmarkPct,
              timeSummary: cached.timeSummary,
              resetSubtext: cached.resetSubtext,
              tokenCaption: cached.tokenCaption,
              weeklyPacingWarnText: '',
              paceSuppressed: true,
              isStale: true,
              isStaleFallback: true
            };
          }
        }
        return it;
      });
    }

    function resolveCurrentLangTag(explicitLang = null) {
      if (typeof explicitLang === 'string' && explicitLang.trim()) return explicitLang.trim();
      if (typeof currentPanelLanguage !== 'undefined' && currentPanelLanguage) return String(currentPanelLanguage);
      return '';
    }

    function computeBoardRenderSignature(items, opts = {}) {
      const langTag = resolveCurrentLangTag(opts?.lang || null);
      const pendingLabelProbe = typeof t === 'function' ? String(t('quota.dial.pending') || '') : '';
      const rowParts = [];
      for (let i = 0; i < items.length; i += 1) {
        const it = items[i] || {};
        const rowRef = it.id ? ctrlState.rowMap.get(it.id) : null;
        const isExpanded = rowRef
          ? Boolean(rowRef.el?.classList?.contains?.('is-expanded'))
          : Boolean(it.id && ctrlState.expandedRowIds.has(it.id));
        const badgeSig = Array.isArray(it.badges)
          ? it.badges.map(b => `${b?.label || ''}:${b?.isCurrent ? 1 : 0}`).join(',')
          : '';
        const autoSig = it.autoStartBadge
          ? `${it.autoStartBadge.state || ''}:${it.autoStartBadge.untilMs ?? ''}:${it.autoStartBadge.label || ''}:${it.autoStartBadge.title || ''}`
          : '';
        const resetBucket = it.resetAtMs != null
          ? `${it.resetAtMs}:${it.remainSec != null ? Math.floor(Number(it.remainSec) / 60) : ''}`
          : `sec:${it.remainSec ?? ''}`;
        const pctSigVal = qbFiniteNumOrNull(it.pct);
        const benchSigVal = qbFiniteNumOrNull(it.benchmarkPct);
        const paletteLeadHex = getPoolPalette(it.paletteId).steps[8] || '';
        rowParts.push([
          it.groupId || '',
          it.groupTitle || '',
          it.groupSubtitle || '',
          it.id || '',
          it.accountScopeKey || '',
          it.poolKey || '',
          it.bucketId || '',
          it.windowKey || '',
          it.paletteId || '',
          paletteLeadHex,
          pctSigVal === null ? 'null' : pctSigVal.toFixed(4),
          it.percentText || '',
          it.unknown ? 1 : 0,
          it.noPermission ? 1 : 0,
          it.isEnterpriseShared ? 1 : 0,
          it.isStale || it.isStaleFallback ? 1 : 0,
          it.hasResetTime ? 1 : 0,
          resetBucket,
          it.resetAt || '',
          it.totalSec ?? '',
          benchSigVal === null ? '' : Math.round(benchSigVal),
          it.title || '',
          it.timeSummary || '',
          it.resetSubtext || '',
          it.tokenCaption || '',
          it.weeklyPacingWarnText || '',
          badgeSig,
          autoSig,
          isExpanded ? 1 : 0
        ].join('~'));
      }
      return [
        ctrlState.colorMode,
        ctrlState.surfaceTone,
        langTag,
        pendingLabelProbe,
        rowParts.join('@@')
      ].join('###');
    }

    function recordContainerSignature(sig) {
      ctrlState.lastBoardSig = sig;
      if (boardEl) {
        boardEl.__agQbLastRenderSig = sig;
        if (sig) qbSetAttrIfChanged(boardEl, 'data-qb-render-sig', sig);
        else boardEl.removeAttribute?.('data-qb-render-sig');
      }
    }

    function resolveCurrentSurfaceTone(forceTone = null) {
      const nextTone = (forceTone === 'light' || forceTone === 'dark')
        ? forceTone
        : resolveBoardSurfaceTone(boardEl);
      ctrlState.surfaceTone = nextTone;
      qbSetAttrIfChanged(boardEl, 'data-surface-tone', nextTone);
      return nextTone;
    }

    function getSurfaceOpts() {
      return { boardEl, surface: ctrlState.surfaceTone, isLight: ctrlState.surfaceTone === 'light' };
    }

    const nowPerf = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

    function recordEvent(stage, extra = null) {
      const ev = { stage, ts: Date.now(), perfMs: Math.round(nowPerf()), ...(extra && typeof extra === 'object' ? extra : {}) };
      ctrlState.timeline.push(ev);
      if (ctrlState.timeline.length > 60) ctrlState.timeline.shift();
      return ev;
    }

    function applyTimingVars() {
      if (ctrlState.timingVarsApplied || !boardEl?.style?.setProperty) return;
      const popMs = qbClamp(Math.round(160 / Math.sqrt(QB_PROD_SPEED)), 140, 320);
      const drainPopMs = qbClamp(Math.round(115 / Math.sqrt(QB_PROD_SPEED)), 95, 220);
      boardEl.style.setProperty('--pop-duration', `${popMs}ms`);
      boardEl.style.setProperty('--drain-pop-duration', `${drainPopMs}ms`);
      ctrlState.timingVarsApplied = true;
    }

    function scheduleRaf(fn) {
      if (typeof requestAnimationFrame === 'function') {
        const id = requestAnimationFrame((now) => {
          ctrlState.activeRafs.delete(id);
          fn(Number.isFinite(now) ? now : nowPerf());
        });
        ctrlState.activeRafs.add(id);
        return id;
      }
      const tid = setTimeout(() => {
        ctrlState.activeTimers.delete(tid);
        fn(nowPerf());
      }, 16);
      ctrlState.activeTimers.add(tid);
      return tid;
    }

    function scheduleTimer(fn, ms) {
      const id = setTimeout(() => {
        ctrlState.activeTimers.delete(id);
        fn();
      }, Math.max(0, Math.round(ms)));
      ctrlState.activeTimers.add(id);
      return id;
    }

    function cancelAllAnimations() {
      if (typeof cancelAnimationFrame === 'function') {
        ctrlState.activeRafs.forEach((id) => cancelAnimationFrame(id));
      }
      ctrlState.activeRafs.clear();
      ctrlState.activeTimers.forEach((id) => clearTimeout(id));
      ctrlState.activeTimers.clear();
      ctrlState.scanWaiter = null;
      ctrlState.activeScanControl = null;
    }

    function pauseActiveScanForHidden() {
      if (ctrlState.activeScanControl && !ctrlState.activeScanControl.isStopped()) {
        return ctrlState.activeScanControl.pause();
      }
      return false;
    }

    function isBoardHidden(checkOpts = null) {
      return qbIsDocumentHidden(boardEl, checkOpts || { useCache: true });
    }

    function resumeActiveScanIfVisible() {
      if (
        ctrlState.refreshCycleActive &&
        ctrlState.activeScanControl &&
        ctrlState.activeScanControl.isPaused() &&
        !ctrlState.activeScanControl.isStopped() &&
        !isBoardHidden({ useCache: true })
      ) {
        return ctrlState.activeScanControl.resume();
      }
      return false;
    }

    function setDialsFetching(active) {
      const show = active && !isReducedMotionFn();
      for (const row of ctrlState.rows) {
        qbToggleClass(row.dial.wrapper, 'is-fetching', show);
      }
    }

    function clearCellClasses(cellObj) {
      if (!cellObj?.el?.classList) return;
      cellObj.el.classList.remove('anim-drain');
      cellObj.el.classList.remove('anim-ignite');
      cellObj.el.classList.remove('scan-peak');
      cellObj.el.classList.remove('scan-mid');
    }

    function setCellEmpty(cellObj, withDrainAnim) {
      clearCellClasses(cellObj);
      if (cellObj.fillEl?.style) {
        cellObj.fillEl.style.width = '0%';
        cellObj.fillEl.style.opacity = '0';
        cellObj.fillEl.style.backgroundColor = 'transparent';
      }
      cellObj.fillEl?.removeAttribute?.('data-cell-active');
      if (withDrainAnim && !isReducedMotionFn()) {
        try { void cellObj.el.offsetWidth; } catch { }
        cellObj.el.classList?.add?.('anim-drain');
      }
    }

    function setCellLit(cellObj, colorHex, ratio, withIgniteAnim) {
      clearCellClasses(cellObj);
      if (cellObj.fillEl?.style) {
        cellObj.fillEl.style.backgroundColor = colorHex;
        cellObj.fillEl.style.width = `${(qbClamp(ratio, 0, 1) * 100).toFixed(2)}%`;
        cellObj.fillEl.style.opacity = '1';
      }
      cellObj.fillEl?.setAttribute?.('data-cell-active', 'true');
      if (withIgniteAnim && !isReducedMotionFn()) {
        try { void cellObj.el.offsetWidth; } catch { }
        cellObj.el.classList?.add?.('anim-ignite');
      }
    }

    function clearRowScan(row) {
      for (let i = 0; i < QB_CELL_COUNT; i += 1) {
        row.cells[i].el.classList?.remove?.('scan-peak');
        row.cells[i].el.classList?.remove?.('scan-mid');
      }
    }

    function setRingAndPct(row, pctValue, colorSpec, opts = {}) {
      const isPending = Boolean(opts.isPending);
      const isUnknown = Boolean(colorSpec?.isUnknown);
      const isNoPerm = Boolean(colorSpec?.isNoPermission);
      const pctNum = qbFiniteNumOrNull(pctValue);

      if (isPending) {
        qbSetAttrIfChanged(row.ringArc, 'stroke-dashoffset', QB_MINI_C.toFixed(3));
        if (row.ringArc.style && row.ringArc.style.stroke !== 'transparent') row.ringArc.style.stroke = 'transparent';
        qbSetTextIfChanged(row.pctEl, '--%');
        qbToggleClass(row.pctEl, 'is-pending', true);
        qbToggleClass(row.pctEl, 'is-red-alert', false);
        return;
      }

      if (isUnknown || isNoPerm || pctNum === null) {
        qbSetAttrIfChanged(row.ringArc, 'stroke-dashoffset', QB_MINI_C.toFixed(3));
        const nextStroke = isNoPerm ? colorSpec.hex : 'transparent';
        if (row.ringArc.style && row.ringArc.style.stroke !== nextStroke) row.ringArc.style.stroke = nextStroke;
        const candidateText = typeof opts.percentText === 'string' ? opts.percentText.trim() : '';
        const neutralText = isNoPerm
          ? (candidateText || t('quota.short.no_permission'))
          : ((candidateText && !qbIsZeroPercentString(candidateText)) ? candidateText : QB_NEUTRAL_PLACEHOLDER);
        qbSetTextIfChanged(row.pctEl, neutralText);
        qbToggleClass(row.pctEl, 'is-pending', true);
        qbToggleClass(row.pctEl, 'is-red-alert', false);
        return;
      }

      const clamped = qbClamp(pctNum, 0, 100);
      const arcStroke = clamped <= 0.01 ? (colorSpec.isZero ? RED_ALERT_HEX : 'transparent') : colorSpec.hex;
      const offset = clamped <= 0.01 && colorSpec.isZero ? QB_MINI_C * 0.96 : QB_MINI_C * (1 - clamped / 100);

      qbSetAttrIfChanged(row.ringArc, 'stroke-dashoffset', offset.toFixed(3));
      if (row.ringArc.style && row.ringArc.style.stroke !== arcStroke) row.ringArc.style.stroke = arcStroke;

      qbSetTextIfChanged(row.pctEl, opts.percentText || `${Math.round(clamped)}%`);
      qbToggleClass(row.pctEl, 'is-pending', false);
      qbToggleClass(row.pctEl, 'is-red-alert', Boolean(colorSpec.isRedAlert));
    }

    function renderPacingRailFrame(row, pct, bench, markerOpacity, colorSpec) {
      const spec = colorSpec || row.visualSpec;
      const pctNum = qbFiniteNumOrNull(pct);
      const benchNum = qbFiniteNumOrNull(bench);
      if (spec.isUnknown || spec.isNoPermission || pctNum === null || benchNum === null) {
        setPacingRailEmpty(row);
        row.pacingRailWrap.setAttribute('data-rail-empty', 'true');
        return;
      }
      row.pacingRailWrap.removeAttribute('data-rail-empty');
      const safePct = qbClamp(pctNum, 0, 100);
      const safeBench = qbClamp(benchNum, 0, 100);
      const baseEnd = Math.min(safePct, safeBench);
      const deltaWidth = Math.abs(safeBench - safePct);

      if (row.pacingBaseFill.style) {
        row.pacingBaseFill.style.width = `${baseEnd.toFixed(2)}%`;
        row.pacingBaseFill.style.backgroundColor = spec.baseRail;
        row.pacingBaseFill.style.opacity = baseEnd > 0.05 ? '1' : '0';
      }
      if (row.pacingDeltaFill.style) {
        row.pacingDeltaFill.style.left = `${baseEnd.toFixed(2)}%`;
        row.pacingDeltaFill.style.width = `${deltaWidth.toFixed(2)}%`;
        row.pacingDeltaFill.style.backgroundColor = spec.hex;
        row.pacingDeltaFill.style.opacity = deltaWidth > 0.05 ? '1' : '0';
      }
      if (row.pacingMarker.style) {
        row.pacingMarker.style.left = `${qbClamp(safeBench, 0.8, 99.6).toFixed(2)}%`;
        row.pacingMarker.style.opacity = String(qbClamp(markerOpacity, 0, 1));
      }
      row.visualBenchPct = safeBench;
    }

    function setPacingRailEmpty(row) {
      if (row.pacingBaseFill.style) {
        row.pacingBaseFill.style.width = '0%';
        row.pacingBaseFill.style.opacity = '0';
      }
      if (row.pacingDeltaFill.style) {
        row.pacingDeltaFill.style.left = '0%';
        row.pacingDeltaFill.style.width = '0%';
        row.pacingDeltaFill.style.opacity = '0';
      }
      if (row.pacingMarker.style) {
        row.pacingMarker.style.opacity = '0';
      }
      row.visualBenchPct = null;
    }

    function setMetaSoftened(row, softened) {
      qbToggleClass(row.pacePillEl, 'is-softened', softened);
      qbToggleClass(row.subtextEl, 'is-softened', softened);
      qbToggleClass(row.timeSummaryEl, 'is-softened', softened);
      qbToggleClass(row.tokenCaptionEl, 'is-softened', softened);
    }

    function renderCircularDial(row, dialPct, remainSec, resetAt, colorSpec, opts = {}) {
      const spec = colorSpec || row.visualSpec || resolveDecileSpec(row.paletteId, row.committed?.pct, getSurfaceOpts());
      const d = row.dial;
      const safeRemainSec = qbFiniteNumOrNull(remainSec);
      const isPendingDial = Boolean(opts.pending || safeRemainSec === null);

      qbSetAttrIfChanged(d.stopStart, 'stop-color', spec.dialStart);
      qbSetAttrIfChanged(d.stopEnd, 'stop-color', spec.dialEnd);
      qbSetAttrIfChanged(d.orbital, 'stroke', spec.orbitalStroke);
      qbSetAttrIfChanged(d.arc, 'stroke', `url(#${d.gradId})`);

      if (isPendingDial) {
        qbSetAttrIfChanged(d.wrapper, 'data-dial-pending', 'true');
        qbSetAttrIfChanged(d.arc, 'stroke-dashoffset', QB_DIAL_C.toFixed(3));
        if (d.tipDot.style && d.tipDot.style.opacity !== '0') d.tipDot.style.opacity = '0';
        qbSetTextIfChanged(d.leftSpan, '--');
        qbSetTextIfChanged(d.rightSpan, '--');
        if (d.digits.style && d.digits.style.color !== spec.digitColor) d.digits.style.color = spec.digitColor;
        qbToggleClass(d.digits, 'is-three-digits', false);
        const pendingTip = spec.isNoPermission ? t('quota.state.no_permission') : t('quota.dial.pending');
        qbSetTextIfChanged(d.tooltip, pendingTip);
        if (d.wrapper.title !== pendingTip) d.wrapper.title = pendingTip;
        qbSetAttrIfChanged(d.wrapper, 'aria-label', `${row.committed?.title || ''} ${pendingTip}`);
        row.dialVisualPct = 0;
        return;
      }

      if (d.wrapper.getAttribute?.('data-dial-pending') !== null) {
        d.wrapper.removeAttribute('data-dial-pending');
      }
      const clamped = qbClamp(qbFiniteNumOrNull(dialPct) ?? 0, 0, 100);
      qbSetAttrIfChanged(d.arc, 'stroke-dashoffset', (QB_DIAL_C * (1 - clamped / 100)).toFixed(3));

      if (clamped <= 0.5) {
        if (d.tipDot.style && d.tipDot.style.opacity !== '0') d.tipDot.style.opacity = '0';
      } else {
        const rad = (clamped / 100) * 2 * Math.PI - Math.PI / 2;
        qbSetAttrIfChanged(d.tipDot, 'cx', (QB_DIAL_CX + QB_DIAL_R * Math.cos(rad)).toFixed(2));
        qbSetAttrIfChanged(d.tipDot, 'cy', (QB_DIAL_CY + QB_DIAL_R * Math.sin(rad)).toFixed(2));
        qbSetAttrIfChanged(d.tipDot, 'fill', spec.tipDot);
        if (d.tipDot.style && d.tipDot.style.opacity !== '1') d.tipDot.style.opacity = '1';
      }

      const { left, right, totalHours } = splitDialTotalHours(safeRemainSec);
      qbSetTextIfChanged(d.leftSpan, left);
      qbSetTextIfChanged(d.rightSpan, right);
      if (d.digits.style && d.digits.style.color !== spec.digitColor) d.digits.style.color = spec.digitColor;
      qbToggleClass(d.digits, 'is-three-digits', totalHours >= 100);

      const remPct = Math.round(clamped);
      const baseTipStr = formatExactTotalHoursTooltip(safeRemainSec, remPct, resetAt);
      const tipStr = row.committed?.weeklyPacingWarnText
        ? `${baseTipStr} · ${row.committed.weeklyPacingWarnText}`
        : baseTipStr;
      qbSetTextIfChanged(d.tooltip, tipStr);
      if (d.wrapper.title !== tipStr) d.wrapper.title = tipStr;
      qbSetAttrIfChanged(d.wrapper, 'aria-label', `${row.committed?.title || ''} ${t('quota.dial.aria', { time: `${left}:${right}` })} · ${tipStr}`);
      row.dialVisualPct = clamped;
    }

    function syncRowAutoStartChip(row, badge, colorSpec, nowMs) {
      row.autoStartBadgeCurrent = badge || null;
      if (!badge || !badge.state) {
        if (row.autoStartChip) {
          qbRemoveNode(row.autoStartChip);
          row.autoStartChip = null;
          row.lastAutoStartSig = '';
        }
        return;
      }
      const clickable = Boolean(onOpenAutoStartSettings);
      const tag = clickable ? 'button' : 'span';
      const refNowMs = qbNormalizeEpochMsOrNull(nowMs) ?? qbNormalizeEpochMsOrNull(badge.resolvedAtMs) ?? Date.now();
      const copy = qbFormatAutoStartBadgeCopy(badge, refNowMs, clickable);
      if (!copy) {
        if (row.autoStartChip) {
          qbRemoveNode(row.autoStartChip);
          row.autoStartChip = null;
          row.lastAutoStartSig = '';
        }
        row.autoStartBadgeCurrent = null;
        return;
      }
      if (!row.autoStartChip || String(row.autoStartChip.tagName || '').toLowerCase() !== tag) {
        if (row.autoStartChip) qbRemoveNode(row.autoStartChip);
        const chip = qbCreateEl(tag, 'micro-badge qb-autostart-chip', undefined, boardDoc);
        if (clickable) {
          chip.type = 'button';
          chip.addEventListener('pointerdown', (ev) => {
            ev?.stopPropagation?.();
          });
          chip.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            ev?.preventDefault?.();
            const cur = row.autoStartBadgeCurrent || row.committed?.autoStartBadge;
            if (!cur || !onOpenAutoStartSettings) return;
            try {
              onOpenAutoStartSettings({
                poolKey: cur.poolKey || row.committed?.poolKey || null,
                windowKey: cur.windowKey || row.committed?.windowKey || null,
                state: cur.state,
                targetId: cur.windowKey === '5h' ? 'ag-ns-row-quotaAutoStartFive' : 'ag-ns-row-quotaAutoStartWeekly'
              });
            } catch { }
          });
        }
        row.titleWrap.appendChild(chip);
        row.autoStartChip = chip;
        row.lastAutoStartSig = '';
      }
      const tone = colorSpec?.surfaceTone === 'light' ? 'light' : 'dark';
      const tonePal = QB_AUTOSTART_PALETTES[tone] || QB_AUTOSTART_PALETTES.dark;
      const pal = tonePal[badge.state] || tonePal.armed;
      const sig = [badge.state, tone, clickable ? 1 : 0, copy.label, copy.title].join('|');
      if (row.lastAutoStartSig === sig) return;
      row.lastAutoStartSig = sig;
      const chip = row.autoStartChip;
      chip.textContent = copy.label;
      chip.title = copy.title;
      chip.setAttribute('aria-label', copy.ariaLabel);
      chip.setAttribute('data-autostart-state', badge.state);
      chip.setAttribute('data-surface-tone', tone);
      if (badge.poolKey) chip.setAttribute('data-pool-key', badge.poolKey);
      if (badge.windowKey) chip.setAttribute('data-window-key', badge.windowKey);
      if (chip.style) {
        chip.style.fontFamily = 'var(--ag-host-font-family, inherit)';
        chip.style.fontWeight = '450';
        chip.style.fontVariantNumeric = 'tabular-nums';
        chip.style.whiteSpace = 'nowrap';
        chip.style.flexShrink = '0';
        chip.style.margin = '0';
        chip.style.backgroundImage = 'none';
        chip.style.appearance = 'none';
        chip.style.backgroundColor = pal.bg;
        chip.style.borderColor = pal.border;
        chip.style.color = pal.text;
        chip.style.outlineColor = 'var(--ag-host-accent, currentColor)';
        chip.style.cursor = clickable ? 'pointer' : 'default';
      }
    }

    function applyRowMetaAndBadges(row, data, colorSpec) {
      const spec = colorSpec || resolveDecileSpec(row.paletteId, data.pct, { unknown: data.unknown, noPermission: data.noPermission, ...getSurfaceOpts() });

      row.titleEl.textContent = data.title || '';
      if (row.colorDot) {
        const dotTitle = typeof t === 'function' ? t('quota.board.customColorTitle') : 'Customize bar color';
        const dotAria = typeof t === 'function' ? t('quota.board.customColorAria') : 'Customize this bar color';
        if (row.colorDot.title !== dotTitle) row.colorDot.title = dotTitle;
        qbSetAttrIfChanged(row.colorDot, 'aria-label', dotAria);
      }
      const badgeSig = (data.badges || []).map(b => `${b.label}:${b.isCurrent ? 1 : 0}`).join('|');
      if (row.badgeList.getAttribute('data-badge-sig') !== badgeSig) {
        row.badgeList.setAttribute('data-badge-sig', badgeSig);
        qbClearChildren(row.badgeList);
        for (const b of (data.badges || [])) {
          const cls = b.isCurrent ? 'micro-badge is-current' : 'micro-badge';
          row.badgeList.appendChild(qbCreateEl('span', cls, b.label, boardDoc));
        }
      }
      syncRowAutoStartChip(row, data.autoStartBadge || null, spec);

      row.timeSummaryEl.textContent = data.timeSummary || '';
      row.subtextEl.textContent = data.resetSubtext || '';

      const paceLabel = qbComputePaceLabel(data.pct, data.benchmarkPct, {
        unknown: data.unknown,
        noPermission: data.noPermission
      });
      row.pacePillEl.textContent = paceLabel;
      if (row.pacePillEl.style) {
        row.pacePillEl.style.backgroundColor = spec.pillBg;
        row.pacePillEl.style.borderColor = spec.pillBorder;
        row.pacePillEl.style.color = spec.pillText;
      }

      if (data.tokenCaption) {
        row.tokenCaptionEl.textContent = data.tokenCaption;
        if (row.tokenCaptionEl.style) row.tokenCaptionEl.style.display = '';
        row.tokenCaptionEl.hidden = false;
      } else {
        row.tokenCaptionEl.textContent = '';
        if (row.tokenCaptionEl.style) row.tokenCaptionEl.style.display = 'none';
        row.tokenCaptionEl.hidden = true;
      }

      const pctNum = (data.unknown || data.noPermission) ? null : qbFiniteNumOrNull(data.pct);
      if (pctNum === null) {
        row.segGrid.removeAttribute?.('aria-valuenow');
        qbSetAttrIfChanged(row.segGrid, 'aria-valuetext', data.percentText || QB_NEUTRAL_PLACEHOLDER);
      } else {
        const roundedPct = Math.round(qbClamp(pctNum, 0, 100));
        qbSetAttrIfChanged(row.segGrid, 'aria-valuenow', String(roundedPct));
        qbSetAttrIfChanged(row.segGrid, 'aria-valuetext', data.percentText || `${roundedPct}%`);
      }
      row.segGrid.setAttribute('aria-label', data.title || '');
      if (data.weeklyPacingWarnText) {
        row.segGrid.title = data.weeklyPacingWarnText;
        if (row.pacingRailWrap) row.pacingRailWrap.title = data.weeklyPacingWarnText;
      } else {
        row.segGrid.title = '';
        if (row.pacingRailWrap) row.pacingRailWrap.title = '';
      }
      row.el.setAttribute('data-quota-state', data.noPermission ? 'no_permission' : (pctNum === null ? 'unknown' : (spec.isRedAlert ? 'alert' : 'normal')));
      row.el.setAttribute('data-quota-stale', (data.isStale || data.isStaleFallback) ? 'true' : 'false');
      row.el.setAttribute('data-decile-step', String(spec.step));
      row.el.setAttribute('data-red-alert', spec.isRedAlert ? 'true' : 'false');
    }

    function renderRowStatic(row, data, rowOpts = {}) {
      const safeData = normalizeIncomingItem(data);
      const pctNum = (safeData.unknown || safeData.noPermission) ? null : qbFiniteNumOrNull(safeData.pct);
      const forceRow = rowOpts?.forceRefresh === true;
      const surfaceOpts = getSurfaceOpts();
      const colorSpec = resolveDecileSpec(row.paletteId, pctNum, { unknown: safeData.unknown || pctNum === null, noPermission: safeData.noPermission, ...surfaceOpts });
      const cellSpec = (safeData.unknown || safeData.noPermission || pctNum === null) ? { activeCells: 0, fullCells: 0, tailRatio: 0 } : computeCellSpec(pctNum);

      row.pacingRailWrap.classList?.remove?.('is-animating-rail');

      const cellSig = [
        cellSpec.activeCells,
        cellSpec.fullCells,
        Number(cellSpec.tailRatio || 0).toFixed(4),
        row.paletteId,
        getPoolPalette(row.paletteId).steps[8],
        ctrlState.colorMode,
        pctNum === null ? 'null' : pctNum.toFixed(2),
        String(surfaceOpts?.surface || ''),
        surfaceOpts?.isLight ? 'light' : 'dark'
      ].join('|');
      const badgeSig = (safeData.badges || []).map(b => `${b.label}:${b.isCurrent ? 1 : 0}`).join('|');
      const autoSig = safeData.autoStartBadge
        ? `${safeData.autoStartBadge.state}:${safeData.autoStartBadge.untilMs ?? ''}:${safeData.autoStartBadge.label || ''}:${safeData.autoStartBadge.title || ''}`
        : '';
      const resetSigPart = safeData.resetAtMs != null
        ? `${safeData.resetAtMs}:${safeData.remainSec != null ? Math.floor(Number(safeData.remainSec) / 60) : ''}`
        : String(safeData.remainSec ?? '');
      const langProbe = `${resolveCurrentLangTag()}:${typeof t === 'function' ? String(t('quota.dial.pending') || '') : ''}`;
      const benchNum = qbFiniteNumOrNull(safeData.benchmarkPct);
      const staticMetaSig = [
        cellSig,
        langProbe,
        safeData.title || '',
        badgeSig,
        autoSig,
        safeData.percentText || '',
        safeData.timeSummary || '',
        safeData.resetSubtext || '',
        safeData.tokenCaption || '',
        safeData.weeklyPacingWarnText || '',
        benchNum === null ? '' : Math.round(benchNum),
        safeData.hasResetTime ? 1 : 0,
        resetSigPart,
        safeData.resetAt || '',
        safeData.noPermission ? 1 : 0,
        safeData.unknown || pctNum === null ? 1 : 0,
        safeData.isStale || safeData.isStaleFallback ? 1 : 0
      ].join('||');
      if (!forceRow && row.lastStaticMetaSig === staticMetaSig && row.committed) {
        row.liveRemainSec = safeData.remainSec;
        row.committed = { ...safeData };
        return;
      }
      row.lastStaticMetaSig = staticMetaSig;

      if (row.colorDot) {
        row.colorDot.style.backgroundColor = colorSpec.hex || 'transparent';
        row.colorDot.style.borderColor = colorSpec.surfaceTone === 'light' ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.34)';
      }

      if (forceRow || row.lastCellSig !== cellSig) {
        row.lastCellSig = cellSig;
        for (let i = 0; i < QB_CELL_COUNT; i += 1) {
          if (i < cellSpec.activeCells) {
            const isTail = i === cellSpec.activeCells - 1 && cellSpec.fullCells < cellSpec.activeCells;
            const cellHex = resolveCellColor(row.paletteId, i, pctNum, ctrlState.colorMode, surfaceOpts);
            setCellLit(row.cells[i], cellHex, isTail ? cellSpec.tailRatio : 1, false);
          } else {
            setCellEmpty(row.cells[i], false);
          }
        }
      }

      setRingAndPct(row, pctNum, colorSpec, { isPending: false, percentText: safeData.percentText });
      renderPacingRailFrame(row, pctNum, benchNum, 1, colorSpec);
      applyRowMetaAndBadges(row, safeData, colorSpec);
      setMetaSoftened(row, false);

      row.liveRemainSec = safeData.remainSec;
      row.committed = { ...safeData };
      const remainSecNum = qbFiniteNumOrNull(safeData.remainSec);
      const dialPct = (safeData.hasResetTime && remainSecNum !== null && safeData.totalSec > 0)
        ? qbClamp((remainSecNum / safeData.totalSec) * 100, 0, 100)
        : 0;
      renderCircularDial(row, dialPct, remainSecNum, safeData.resetAt, colorSpec, { pending: !safeData.hasResetTime || safeData.noPermission });

      row.visualPct = pctNum;
      row.visualLitCount = cellSpec.activeCells;
      row.visualSpec = colorSpec;
    }

    function buildRowController(item) {
      const rowEl = qbCreateEl('article', 'quota-row', undefined, boardDoc);
      rowEl.setAttribute('data-row-id', item.id);
      if (item.poolKey) rowEl.setAttribute('data-pool-key', item.poolKey);
      if (item.windowKey) rowEl.setAttribute('data-window-key', item.windowKey);

      const main = qbCreateEl('div', 'row-main', undefined, boardDoc);

      const top = qbCreateEl('div', 'row-top', undefined, boardDoc);
      if (top.style) top.style.minWidth = '0';
      const titleWrap = qbCreateEl('div', 'row-title-wrap', undefined, boardDoc);
      const miniRing = buildMiniRingSvg(boardDoc);
      const titleEl = qbCreateEl('h2', 'row-title', item.title, boardDoc);
      const badgeList = qbCreateEl('span', 'badge-list', undefined, boardDoc);
      titleWrap.appendChild(miniRing.svg);
      titleWrap.appendChild(titleEl);
      titleWrap.appendChild(badgeList);

      const summary = qbCreateEl('div', 'row-summary', undefined, boardDoc);
      const pctEl = qbCreateEl('span', 'row-pct', QB_NEUTRAL_PLACEHOLDER, boardDoc);
      const sepEl = qbCreateEl('span', 'row-sep', '·', boardDoc);
      const timeSummaryEl = qbCreateEl('span', 'row-time-summary', '', boardDoc);

      summary.appendChild(pctEl);
      summary.appendChild(sepEl);
      summary.appendChild(timeSummaryEl);

      top.appendChild(titleWrap);
      top.appendChild(summary);

      const colorDot = qbCreateEl('button', 'row-color-dot', undefined, boardDoc);
      colorDot.type = 'button';
      colorDot.title = typeof t === 'function' ? t('quota.board.customColorTitle') : 'Customize bar color';
      colorDot.setAttribute('aria-label', typeof t === 'function' ? t('quota.board.customColorAria') : 'Customize this bar color');
      const openPick = () => {
        const slotKey = Object.prototype.hasOwnProperty.call(POOL_SLOT_BY_PALETTE, item.paletteId)
          ? POOL_SLOT_BY_PALETTE[item.paletteId]
          : null;
        if (slotKey && typeof openColorPicker === 'function') {
          try { openColorPicker(slotKey, colorDot, item.title || item.paletteId); return; } catch { }
        }
        pickPoolColor(item.paletteId, colorDot, () => { try { syncStatic(); } catch { } }, {
          ownerKey: uidPrefix,
          onRegisterCleanup: (fn) => { ctrlState.activePickerCleanup = fn; }
        });
      };
      colorDot.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openPick();
      });
      colorDot.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        savePoolColorOverride(item.paletteId, '');
        try { syncStatic(); } catch { }
      });
      top.appendChild(colorDot);

      const segBarWrap = qbCreateEl('div', 'seg-bar-wrap', undefined, boardDoc);
      const segGrid = qbCreateEl('div', 'seg-grid', undefined, boardDoc);
      segGrid.setAttribute('role', 'progressbar');
      segGrid.setAttribute('aria-valuemin', '0');
      segGrid.setAttribute('aria-valuemax', '100');
      segGrid.setAttribute('aria-label', item.title || '');

      const cells = [];
      for (let i = 0; i < QB_CELL_COUNT; i += 1) {
        const cellEl = qbCreateEl('div', 'seg-cell', undefined, boardDoc);
        const fillEl = qbCreateEl('span', 'seg-fill', undefined, boardDoc);
        cellEl.appendChild(fillEl);
        segGrid.appendChild(cellEl);
        cells.push({ el: cellEl, fillEl });
      }
      segBarWrap.appendChild(segGrid);

      const pacingRailWrap = qbCreateEl('div', 'pacing-rail-wrap', undefined, boardDoc);
      const pacingTrack = qbCreateEl('div', 'pacing-track', undefined, boardDoc);
      const pacingBaseFill = qbCreateEl('div', 'pacing-base-fill', undefined, boardDoc);
      const pacingDeltaFill = qbCreateEl('div', 'pacing-delta-fill', undefined, boardDoc);
      pacingTrack.appendChild(pacingBaseFill);
      pacingTrack.appendChild(pacingDeltaFill);
      const pacingMarker = qbCreateEl('div', 'pacing-marker', undefined, boardDoc);
      pacingRailWrap.appendChild(pacingTrack);
      pacingRailWrap.appendChild(pacingMarker);

      const metaLine = qbCreateEl('div', 'row-meta-line', undefined, boardDoc);
      const subtextEl = qbCreateEl('span', 'row-subtext', '', boardDoc);
      const pacePillEl = qbCreateEl('span', 'pace-pill', '', boardDoc);
      metaLine.appendChild(subtextEl);
      metaLine.appendChild(pacePillEl);

      const tokenCaptionEl = qbCreateEl('div', 'row-token-caption', '', boardDoc);
      if (tokenCaptionEl.style) tokenCaptionEl.style.display = 'none';
      tokenCaptionEl.hidden = true;

      main.appendChild(top);
      main.appendChild(segBarWrap);
      main.appendChild(pacingRailWrap);
      main.appendChild(metaLine);
      main.appendChild(tokenCaptionEl);

      const dial = buildCircularDial(uidPrefix, item.id, item.title, boardDoc);
      rowEl.appendChild(main);
      rowEl.appendChild(dial.zone);

      return {
        id: item.id,
        paletteId: item.paletteId,
        el: rowEl,
        titleWrap,
        titleEl,
        badgeList,
        autoStartChip: null,
        autoStartBadgeCurrent: null,
        lastAutoStartSig: '',
        colorDot,
        ringArc: miniRing.arc,
        pctEl,
        timeSummaryEl,
        segGrid,
        pacingRailWrap,
        pacingBaseFill,
        pacingDeltaFill,
        pacingMarker,
        subtextEl,
        pacePillEl,
        tokenCaptionEl,
        cells,
        dial,
        committed: { ...item },
        visualPct: qbFiniteNumOrNull(item.pct),
        visualBenchPct: qbFiniteNumOrNull(item.benchmarkPct),
        visualLitCount: 0,
        visualSpec: resolveDecileSpec(item.paletteId, item.pct, { unknown: item.unknown, noPermission: item.noPermission, ...getSurfaceOpts() }),
        dialVisualPct: 0,
        liveRemainSec: qbFiniteNumOrNull(item.remainSec)
      };
    }

    function ensureBoardStructure(items) {
      if (!boardEl) return;
      applyTimingVars();
      const sig = items.map(it => `${it.groupId}:${it.id}`).join('|');
      if (ctrlState.structureSig === sig && ctrlState.rows.length === items.length) {
        let lastG = null;
        let gIdx = 0;
        const headers = [];
        for (const ch of Array.from(boardEl.children || [])) {
          if (String(ch.className || '').includes('group-header')) headers.push(ch);
        }
        for (const it of items) {
          if (it.groupId !== lastG) {
            const h = headers[gIdx++];
            if (h && h.children && h.children.length >= 2) {
              const titleSpan = h.children[0]?.children?.[1];
              if (titleSpan) qbSetTextIfChanged(titleSpan, it.groupTitle);
              qbSetTextIfChanged(h.children[1], it.groupSubtitle);
            }
            lastG = it.groupId;
          }
        }
        return;
      }

      qbClearChildren(boardEl);
      ctrlState.rows = [];
      ctrlState.rowMap.clear();
      ctrlState.structureSig = sig;

      let lastGroupId = null;
      for (const item of items) {
        if (item.groupId !== lastGroupId) {
          const header = qbCreateEl('div', 'group-header', undefined, boardDoc);
          header.setAttribute('data-group-id', item.groupId);
          const left = qbCreateEl('span', 'group-header-left', undefined, boardDoc);
          const dotCls = item.groupId === 'shared' ? 'group-dot is-shared' : 'group-dot is-gemini';
          const dot = qbCreateEl('span', dotCls, undefined, boardDoc);
          const titleText = qbCreateEl('span', '', item.groupTitle, boardDoc);
          left.appendChild(dot);
          left.appendChild(titleText);

          const sub = qbCreateEl('span', 'group-subtitle', item.groupSubtitle, boardDoc);
          header.appendChild(left);
          header.appendChild(sub);
          boardEl.appendChild(header);
          lastGroupId = item.groupId;
        }
        const rowCtrl = buildRowController(item);
        if (ctrlState.expandedRowIds.has(rowCtrl.id)) {
          qbToggleClass(rowCtrl.el, 'is-expanded', true);
          qbSetAttrIfChanged(rowCtrl.el, 'aria-expanded', 'true');
        }
        boardEl.appendChild(rowCtrl.el);
        ctrlState.rows.push(rowCtrl);
        ctrlState.rowMap.set(rowCtrl.id, rowCtrl);
      }
    }

    function animateDialsToTarget(runId, targetItems) {
      resolveCurrentSurfaceTone();
      const surfaceOpts = getSurfaceOpts();
      const snaps = ctrlState.rows.map((row, idx) => {
        const target = targetItems[idx] || row.committed;
        const targetSpec = resolveDecileSpec(row.paletteId, target.pct, { unknown: target.unknown, noPermission: target.noPermission, ...surfaceOpts });
        const targetRemainSec = qbFiniteNumOrNull(target.remainSec);
        const hasReset = Boolean(target.hasResetTime && targetRemainSec !== null && !target.noPermission);
        const toPct = hasReset ? qbClamp((targetRemainSec / Math.max(1, target.totalSec)) * 100, 0, 100) : 0;
        const fromSecNum = qbFiniteNumOrNull(row.liveRemainSec);
        return {
          row,
          target,
          hasReset,
          fromPct: row.dialVisualPct,
          toPct,
          fromSec: fromSecNum !== null ? fromSecNum : (hasReset ? targetRemainSec : 0),
          toSec: hasReset ? targetRemainSec : 0,
          resetAt: target.resetAt,
          targetSpec
        };
      });

      if (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true })) {
        ctrlState.skippedByHiddenCount += 1;
        return;
      }

      if (isReducedMotionFn()) {
        for (const s of snaps) {
          s.row.liveRemainSec = s.hasReset ? s.toSec : null;
          renderCircularDial(s.row, s.toPct, s.row.liveRemainSec, s.resetAt, s.targetSpec, { pending: !s.hasReset });
        }
        return;
      }

      const duration = 380 * Math.min(QB_PROD_SPEED_SCALE, 2.2);
      const startTime = nowPerf();

      function tick(now) {
        if (ctrlState.runId !== runId) return;
        const p = qbClamp((now - startTime) / duration, 0, 1);
        const eased = qbEaseOutCubic(p);

        for (const s of snaps) {
          if (!s.hasReset) {
            renderCircularDial(s.row, 0, null, null, s.targetSpec, { pending: true });
            continue;
          }
          const curPct = s.fromPct + (s.toPct - s.fromPct) * eased;
          const curSec = s.fromSec + (s.toSec - s.fromSec) * eased;
          renderCircularDial(s.row, curPct, curSec, s.resetAt, s.targetSpec, { pending: false });
        }

        if (p < 1) {
          scheduleRaf(tick);
        } else {
          for (const s of snaps) {
            s.row.liveRemainSec = s.hasReset ? s.toSec : null;
            renderCircularDial(s.row, s.toPct, s.row.liveRemainSec, s.resetAt, s.targetSpec, { pending: !s.hasReset });
            s.row.dial.wrapper.classList?.remove?.('dial-settle-pulse');
            try { void s.row.dial.wrapper.offsetWidth; } catch { }
            s.row.dial.wrapper.classList?.add?.('dial-settle-pulse');
          }
        }
      }

      scheduleRaf(tick);
    }

    function runStage1Drain(runId) {
      return new Promise((resolve) => {
        ctrlState.phase = 'drain';
        boardEl?.setAttribute?.('data-board-phase', 'drain');
        onHeaderSoftened(true);
        recordEvent('drain_start', { rowCount: ctrlState.rows.length });

        const k = QB_PROD_SPEED_SCALE;
        const configs = ctrlState.rows.map((row) => {
          setMetaSoftened(row, true);
          clearRowScan(row);
          row.pacingRailWrap.classList?.add?.('is-animating-rail');

          const startLit = qbFiniteNumOrNull(row.visualLitCount) ?? 0;
          const startPct = qbFiniteNumOrNull(row.visualPct);
          const startBench = qbFiniteNumOrNull(row.visualBenchPct) ?? 0;
          const startSpec = row.visualSpec;

          let duration = 0;
          if (startLit > 0 || startBench > 0) {
            const effCells = Math.max(startLit, 8);
            const basePerCell = qbClamp(Math.round(180 / effCells), 8, 14);
            const baseTotal = qbClamp(effCells * basePerCell, 150, 210);
            duration = baseTotal * k;
          }
          return { row, startLit, startPct, startBench, startSpec, duration };
        });

        const maxDuration = Math.max(...configs.map(c => c.duration), 0);
        if (maxDuration <= 0) {
          recordEvent('drain_complete', { durationMs: 0 });
          return resolve(true);
        }

        const startTime = nowPerf();
        function tick(now) {
          if (ctrlState.runId !== runId) return resolve(false);
          const elapsed = now - startTime;
          let allDone = true;

          for (const cfg of configs) {
            const { duration } = cfg;
            if (duration <= 0) continue;
            const progress = qbClamp(elapsed / duration, 0, 1);
            if (progress < 1) allDone = false;
          }

          if (!allDone) {
            scheduleRaf(tick);
          } else {
            recordEvent('drain_complete', { durationMs: Math.round(now - startTime) });
            resolve(true);
          }
        }

        scheduleRaf(tick);
      });
    }

    function startPendingNetworkScan(runId) {
      ctrlState.phase = 'scan';
      boardEl?.setAttribute?.('data-board-phase', 'scan');
      recordEvent('scan_start');

      const sweepCycle = 740 * Math.min(QB_PROD_SPEED_SCALE, 1.8);
      const startTime = nowPerf();

      let stopped = false;
      let paused = false;
      let scanFrameId = null;
      let scanUsesRaf = false;

      function clearScanFrame() {
        if (scanFrameId === null) return;
        const id = scanFrameId;
        scanFrameId = null;
        if (scanUsesRaf) {
          ctrlState.activeRafs.delete(id);
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
        } else {
          ctrlState.activeTimers.delete(id);
          clearTimeout(id);
        }
      }

      function pauseForHidden() {
        if (stopped || paused) return false;
        paused = true;
        clearScanFrame();
        setDialsFetching(false);
        for (const row of ctrlState.rows) clearRowScan(row);
        ctrlState.skippedByHiddenCount += 1;
        recordEvent('scan_pause_hidden');
        return true;
      }

      function scheduleNextScanFrame() {
        if (stopped || paused || ctrlState.runId !== runId) return;
        if (isBoardHidden({ skipLayout: true })) {
          pauseForHidden();
          return;
        }
        clearScanFrame();
        if (typeof requestAnimationFrame === 'function') {
          scanUsesRaf = true;
          const id = requestAnimationFrame((now) => {
            if (scanFrameId === id) scanFrameId = null;
            ctrlState.activeRafs.delete(id);
            tick(Number.isFinite(now) ? now : nowPerf());
          });
          scanFrameId = id;
          ctrlState.activeRafs.add(id);
        } else {
          scanUsesRaf = false;
          const id = setTimeout(() => {
            if (scanFrameId === id) scanFrameId = null;
            ctrlState.activeTimers.delete(id);
            tick(nowPerf());
          }, 16);
          scanFrameId = id;
          ctrlState.activeTimers.add(id);
        }
      }

      function resumeFromHidden() {
        if (stopped || !paused || ctrlState.runId !== runId) return false;
        if (isBoardHidden({ useCache: true })) return false;
        paused = false;
        setDialsFetching(true);
        recordEvent('scan_resume_visible');
        scheduleNextScanFrame();
        return true;
      }

      function tick(now) {
        if (stopped || ctrlState.runId !== runId) {
          clearScanFrame();
          setDialsFetching(false);
          return;
        }
        if (isBoardHidden({ skipLayout: true })) {
          pauseForHidden();
          return;
        }
        const elapsed = Math.max(0, now - startTime);
        const cyclePos = (elapsed % sweepCycle) / sweepCycle;
        const headIdx = Math.floor(cyclePos * (QB_CELL_COUNT + 4)) - 2;

        for (const row of ctrlState.rows) {
          for (let i = 0; i < QB_CELL_COUNT; i += 1) {
            const cellEl = row.cells[i].el;
            cellEl.classList?.remove?.('scan-peak');
            cellEl.classList?.remove?.('scan-mid');
            if (i === headIdx) cellEl.classList?.add?.('scan-peak');
            else if (i === headIdx - 1 || i === headIdx + 1) cellEl.classList?.add?.('scan-mid');
          }
        }
        scheduleNextScanFrame();
      }

      const scanControl = {
        runId,
        pause: pauseForHidden,
        resume: resumeFromHidden,
        isPaused: () => paused,
        isStopped: () => stopped
      };
      ctrlState.activeScanControl = scanControl;

      if (isBoardHidden({ useCache: true })) {
        pauseForHidden();
      } else {
        setDialsFetching(true);
        scheduleNextScanFrame();
      }

      return () => {
        if (stopped) return;
        stopped = true;
        paused = false;
        clearScanFrame();
        if (ctrlState.activeScanControl === scanControl) {
          ctrlState.activeScanControl = null;
        }
        setDialsFetching(false);
        for (const row of ctrlState.rows) {
          clearRowScan(row);
        }
        recordEvent('scan_stop', { durationMs: Math.round(nowPerf() - startTime) });
      };
    }

    function runEmptyBreathPause(runId) {
      return new Promise((resolve) => {
        ctrlState.phase = 'pause';
        boardEl?.setAttribute?.('data-board-phase', 'pause');
        const pauseMs = Math.round(60 * QB_PROD_SPEED_SCALE);
        recordEvent('pause_start', { pauseMs });
        scheduleTimer(() => {
          if (ctrlState.runId !== runId) return resolve(false);
          recordEvent('pause_complete');
          resolve(true);
        }, pauseMs);
      });
    }

    function runStage2Refill(runId, targetItems, opts = {}) {
      return new Promise((resolve) => {
        ctrlState.phase = 'refill';
        boardEl?.setAttribute?.('data-board-phase', 'refill');
        recordEvent('refill_start', { reason: opts.reason || 'success', rowCount: targetItems.length });

        ensureBoardStructure(targetItems);
        resolveCurrentSurfaceTone();
        const surfaceOpts = getSurfaceOpts();
        animateDialsToTarget(runId, targetItems);

        const k = QB_PROD_SPEED_SCALE;
        const configs = ctrlState.rows.map((row, idx) => {
          const target = normalizeIncomingItem(targetItems[idx] || row.committed);
          const targetPctNum = (target.unknown || target.noPermission) ? null : qbFiniteNumOrNull(target.pct);
          const colorSpec = resolveDecileSpec(row.paletteId, targetPctNum, { unknown: target.unknown || targetPctNum === null, noPermission: target.noPermission, ...surfaceOpts });
          const cellSpec = (target.unknown || target.noPermission || targetPctNum === null) ? { activeCells: 0, fullCells: 0, tailRatio: 0 } : computeCellSpec(targetPctNum);

          row.pacingRailWrap.classList?.add?.('is-animating-rail');

          const startPctNum = qbFiniteNumOrNull(row.visualPct);
          const startPct = startPctNum !== null ? startPctNum : 0;
          const startLit = qbFiniteNumOrNull(row.visualLitCount) ?? 0;
          const startBench = qbFiniteNumOrNull(row.visualBenchPct);
          const targetBenchNum = qbFiniteNumOrNull(target.benchmarkPct);
          const deltaCells = Math.abs(cellSpec.activeCells - startLit);
          const syncDuration = qbClamp(deltaCells > 0 ? Math.max(260, deltaCells * 24) : 240, 220, 420) * Math.min(k, 2.2);
          return { row, target, colorSpec, cellSpec, startPct, startLit, startBench, targetPctNum, targetBenchNum, syncDuration, metaRevealed: false };
        });

        const startTime = nowPerf();

        function tick(now) {
          if (ctrlState.runId !== runId) return resolve(false);
          const elapsed = Math.max(0, now - startTime);
          let allDone = true;

          for (const cfg of configs) {
            const { row, target, colorSpec, cellSpec, startPct, startLit, startBench, targetPctNum, targetBenchNum, syncDuration } = cfg;
            const progress = syncDuration > 0 ? qbClamp(elapsed / syncDuration, 0, 1) : 1;
            if (progress < 1) allDone = false;

            const eased = qbEaseOutCubic(progress);
            const curPct = targetPctNum === null
              ? null
              : (progress >= 1 ? targetPctNum : (startPct + (targetPctNum - startPct) * eased));
            const curBench = targetBenchNum === null
              ? null
              : (progress >= 1
                ? targetBenchNum
                : ((startBench ?? targetBenchNum) + (targetBenchNum - (startBench ?? targetBenchNum)) * eased));

            const expectedLit = progress >= 1
              ? cellSpec.activeCells
              : qbClamp(Math.round(startLit + (cellSpec.activeCells - startLit) * eased), 0, QB_CELL_COUNT);

            while (row.visualLitCount < expectedLit) {
              const idx = row.visualLitCount;
              const isTail = idx === cellSpec.activeCells - 1 && cellSpec.fullCells < cellSpec.activeCells;
              const cellHex = resolveCellColor(row.paletteId, idx, targetPctNum, ctrlState.colorMode, surfaceOpts);
              setCellLit(row.cells[idx], cellHex, isTail ? cellSpec.tailRatio : 1, true);
              row.visualLitCount += 1;
            }
            while (row.visualLitCount > expectedLit) {
              row.visualLitCount -= 1;
              setCellEmpty(row.cells[row.visualLitCount], true);
            }

            row.visualPct = curPct;
            row.visualSpec = colorSpec;
            setRingAndPct(row, curPct, colorSpec, {
              isPending: false,
              percentText: curPct === null ? target.percentText : (progress >= 1 ? target.percentText : `${Math.round(curPct)}%`)
            });
            renderPacingRailFrame(row, curPct, curBench, 1, colorSpec);

            if (!cfg.metaRevealed && progress >= 0.82) {
              applyRowMetaAndBadges(row, target, colorSpec);
              setMetaSoftened(row, false);
              cfg.metaRevealed = true;
            }
          }

          if (!allDone) {
            scheduleRaf(tick);
          } else {
            for (const cfg of configs) {
              const { row, target, colorSpec, cellSpec, targetPctNum, targetBenchNum } = cfg;
              row.pacingRailWrap.classList?.remove?.('is-animating-rail');
              for (let i = 0; i < QB_CELL_COUNT; i += 1) {
                if (i < cellSpec.activeCells) {
                  const isTail = i === cellSpec.activeCells - 1 && cellSpec.fullCells < cellSpec.activeCells;
                  const cellHex = resolveCellColor(row.paletteId, i, targetPctNum, ctrlState.colorMode, surfaceOpts);
                  setCellLit(row.cells[i], cellHex, isTail ? cellSpec.tailRatio : 1, false);
                } else {
                  setCellEmpty(row.cells[i], false);
                }
              }
              renderPacingRailFrame(row, targetPctNum, targetBenchNum, 1, colorSpec);
              applyRowMetaAndBadges(row, target, colorSpec);
              setMetaSoftened(row, false);
              setRingAndPct(row, targetPctNum, colorSpec, { isPending: false, percentText: target.percentText });
              row.visualPct = targetPctNum;
              row.visualLitCount = cellSpec.activeCells;
              row.visualSpec = colorSpec;
              row.committed = { ...target };
            }
            onHeaderSoftened(false);
            ctrlState.phase = 'idle';
            ctrlState.hasRenderedOnce = ctrlState.rows.length > 0;
            ctrlState.renderCount += 1;
            recordContainerSignature(computeBoardRenderSignature(targetItems));
            boardEl?.removeAttribute?.('data-board-phase');
            recordEvent('refill_complete', { durationMs: Math.round(now - startTime) });
            resolve(true);
          }
        }

        scheduleRaf(tick);
      });
    }

    function syncStatic(items, opts = {}) {
      const rawEffItems = items === undefined && ctrlState.rows.length
        ? ctrlState.rows.map(r => ({ ...r.committed, remainSec: r.liveRemainSec }))
        : items;
      if (!boardEl || !Array.isArray(rawEffItems)) return false;
      const effItems = items === undefined
        ? rawEffItems
        : reconcileItemsWithLastValidSnapshot(rawEffItems, opts);

      if (
        ctrlState.hasRenderedOnce &&
        ctrlState.rows.length > 0 &&
        opts.forceWhenHidden !== true &&
        isBoardHidden({ useCache: true })
      ) {
        ctrlState.pendingHiddenItems = effItems.map(it => ({ ...it }));
        ctrlState.pendingHiddenOpts = { ...opts };
        ctrlState.skippedByHiddenCount += 1;
        return false;
      }

      ctrlState.pendingHiddenItems = null;
      ctrlState.pendingHiddenOpts = null;

      if (ctrlState.refreshCycleActive && opts.forceStatic !== true) {
        return false;
      }

      resolveCurrentSurfaceTone(opts.surfaceTone || null);
      const isForceRefresh = opts.force === true || opts.forceRefresh === true;
      const nextBoardSig = computeBoardRenderSignature(effItems, opts);
      const hasExistingDom = Boolean(
        ctrlState.hasRenderedOnce &&
        ctrlState.rows.length === effItems.length &&
        boardEl.children &&
        boardEl.children.length > 0
      );
      const prevContainerSig = boardEl.__agQbLastRenderSig || boardEl.getAttribute?.('data-qb-render-sig') || '';
      if (!isForceRefresh && hasExistingDom && prevContainerSig === nextBoardSig && ctrlState.lastBoardSig === nextBoardSig) {
        for (let i = 0; i < ctrlState.rows.length; i += 1) {
          if (effItems[i] && effItems[i].remainSec !== undefined) {
            ctrlState.rows[i].liveRemainSec = effItems[i].remainSec;
          }
        }
        ctrlState.skippedBySigCount += 1;
        return false;
      }

      ensureBoardStructure(effItems);
      for (let i = 0; i < ctrlState.rows.length; i += 1) {
        renderRowStatic(ctrlState.rows[i], effItems[i], { forceRefresh: isForceRefresh });
      }
      ctrlState.hasRenderedOnce = ctrlState.rows.length > 0;
      ctrlState.renderCount += 1;
      recordContainerSignature(nextBoardSig);
      return true;
    }

    function tickLiveCountdowns(nowMs = Date.now()) {
      if (isBoardHidden({ useCache: true })) {
        pauseActiveScanForHidden();
        if (ctrlState.hasRenderedOnce) {
          ctrlState.skippedByHiddenCount += 1;
        }
        return false;
      }
      resumeActiveScanIfVisible();
      if (!ctrlState.rows.length) return false;
      for (const row of ctrlState.rows) {
        const c = row.committed;
        if (!c) continue;
        const autoBadge = c.autoStartBadge;
        if (Number.isFinite(autoBadge?.untilMs)) {
          if (nowMs >= autoBadge.untilMs) {
            if (autoBadge.isFullUnstarted) {
              const nextBadge = { ...autoBadge, state: 'armed', reason: '', untilMs: null, accountBlocked: false, resolvedAtMs: nowMs };
              c.autoStartBadge = nextBadge;
              syncRowAutoStartChip(row, nextBadge, row.visualSpec, nowMs);
            } else {
              c.autoStartBadge = null;
              syncRowAutoStartChip(row, null, row.visualSpec, nowMs);
            }
          } else {
            syncRowAutoStartChip(row, autoBadge, row.visualSpec, nowMs);
          }
        }
        const resetAtMsNum = qbNormalizeEpochMsOrNull(c.resetAtMs);
        if (!c.hasResetTime || resetAtMsNum === null || c.noPermission) continue;
        const remainSec = Math.max(0, Math.floor((resetAtMsNum - nowMs) / 1000));
        row.liveRemainSec = remainSec;
        const dialPct = qbClamp((remainSec / Math.max(1, c.totalSec)) * 100, 0, 100);
        if (ctrlState.activeRafs.size === 0 && !ctrlState.refreshCycleActive) {
          renderCircularDial(row, dialPct, remainSec, c.resetAt, row.visualSpec, { pending: false });
        } else {
          const { left, right, totalHours } = splitDialTotalHours(remainSec);
          qbSetTextIfChanged(row.dial.leftSpan, left);
          qbSetTextIfChanged(row.dial.rightSpan, right);
          qbToggleClass(row.dial.digits, 'is-three-digits', totalHours >= 100);
        }
      }
      return true;
    }

    function beginManualRefreshCycle(generation, fallbackItems) {
      ctrlState.runId += 1;
      const myRunId = ctrlState.runId;
      cancelAllAnimations();
      setDialsFetching(false);
      ctrlState.timeline = [];
      ctrlState.refreshCycleActive = true;
      ctrlState.refreshCycleRunId = myRunId;
      ctrlState.refreshCycleGeneration = generation;
      ctrlState.preRefreshItems = ctrlState.rows.length
        ? ctrlState.rows.map(r => ({ ...r.committed }))
        : (Array.isArray(fallbackItems) ? fallbackItems.map(it => ({ ...it })) : null);

      if (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true })) {
        ctrlState.skippedByHiddenCount += 1;
        ctrlState.drainDonePromise = Promise.resolve(true);
        return myRunId;
      }

      if (isReducedMotionFn() || !ctrlState.rows.length) {
        onRefreshIconSpin(true);
        ctrlState.drainDonePromise = Promise.resolve(true);
        return myRunId;
      }

      onRefreshIconSpin(true);
      let stopScanFn = null;
      let resolvedEarly = false;

      ctrlState.scanWaiter = {
        runId: myRunId,
        markRpcArrived() {
          resolvedEarly = true;
          if (typeof stopScanFn === 'function') {
            stopScanFn();
            stopScanFn = null;
          }
        }
      };

      ctrlState.drainDonePromise = runStage1Drain(myRunId).then((drained) => {
        if (!drained || ctrlState.runId !== myRunId) return false;
        if (!resolvedEarly && ctrlState.refreshCycleActive && ctrlState.refreshCycleRunId === myRunId) {
          stopScanFn = startPendingNetworkScan(myRunId);
        }
        return true;
      });

      return myRunId;
    }

    async function completeManualRefreshCycle(runId, targetItems, opts = {}) {
      const { kind = 'success', onSettled = null, skipPause = false } = opts;
      if (ctrlState.runId !== runId) return false;

      if (ctrlState.scanWaiter && ctrlState.scanWaiter.runId === runId) {
        ctrlState.scanWaiter.markRpcArrived();
      }

      const rawItemsToApply = (Array.isArray(targetItems) && targetItems.length)
        ? targetItems
        : ctrlState.preRefreshItems;
      const itemsToApply = Array.isArray(rawItemsToApply)
        ? reconcileItemsWithLastValidSnapshot(rawItemsToApply, { ...opts, kind })
        : rawItemsToApply;

      if (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true })) {
        cancelAllAnimations();
        setDialsFetching(false);
        ctrlState.refreshCycleActive = false;
        onRefreshIconSpin(false);
        onHeaderSoftened(false);
        if (itemsToApply) {
          ctrlState.pendingHiddenItems = itemsToApply.map(it => ({ ...it }));
          ctrlState.pendingHiddenOpts = { forceStatic: true };
        }
        ctrlState.skippedByHiddenCount += 1;
        ctrlState.phase = 'idle';
        boardEl?.removeAttribute?.('data-board-phase');
        recordEvent('settled', { kind, hiddenDeferred: true });
        if (typeof onSettled === 'function') onSettled();
        return true;
      }

      if (isReducedMotionFn()) {
        ctrlState.refreshCycleActive = false;
        onRefreshIconSpin(false);
        onHeaderSoftened(false);
        if (itemsToApply) syncStatic(itemsToApply, { forceStatic: true });
        ctrlState.phase = 'idle';
        boardEl?.removeAttribute?.('data-board-phase');
        recordEvent('settled', { kind, reducedMotion: true });
        if (typeof onSettled === 'function') onSettled();
        return true;
      }

      if (ctrlState.drainDonePromise) {
        const drained = await ctrlState.drainDonePromise;
        if (!drained || ctrlState.runId !== runId) return false;
      }

      if (ctrlState.scanWaiter && ctrlState.scanWaiter.runId === runId) {
        ctrlState.scanWaiter.markRpcArrived();
      }

      if (!skipPause) {
        const paused = await runEmptyBreathPause(runId);
        if (!paused || ctrlState.runId !== runId) return false;
      }

      if (itemsToApply && itemsToApply.length) {
        const refilled = await runStage2Refill(runId, itemsToApply, { reason: kind });
        if (!refilled || ctrlState.runId !== runId) return false;
      }

      ctrlState.refreshCycleActive = false;
      onRefreshIconSpin(false);
      onHeaderSoftened(false);
      ctrlState.phase = 'idle';
      boardEl?.removeAttribute?.('data-board-phase');
      recordEvent('settled', { kind });
      if (typeof onSettled === 'function') onSettled();
      return true;
    }

    function abortManualRefreshCycle(restoreItems = null) {
      ctrlState.runId += 1;
      cancelAllAnimations();
      setDialsFetching(false);
      ctrlState.refreshCycleActive = false;
      ctrlState.phase = 'idle';
      boardEl?.removeAttribute?.('data-board-phase');
      onRefreshIconSpin(false);
      onHeaderSoftened(false);
      const toRestore = (Array.isArray(restoreItems) && restoreItems.length)
        ? restoreItems
        : ctrlState.preRefreshItems;
      if (toRestore && toRestore.length) {
        syncStatic(toRestore, { forceStatic: true });
      }
    }

    function setColorMode(mode) {
      const next = mode === 'progressive' ? 'progressive' : 'uniform';
      const prev = ctrlState.colorMode;
      ctrlState.colorMode = next;
      qbSetAttrIfChanged(boardEl, 'data-color-mode', next);
      resolveCurrentSurfaceTone();
      if (!ctrlState.refreshCycleActive && ctrlState.rows.length) {
        const snapshotItems = ctrlState.rows.map(r => ({ ...r.committed, remainSec: r.liveRemainSec }));
        if (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true })) {
          if (prev !== next) recordContainerSignature('');
          if (!ctrlState.pendingHiddenItems) {
            ctrlState.pendingHiddenItems = snapshotItems;
            ctrlState.pendingHiddenOpts = { forceStatic: true };
          }
          ctrlState.skippedByHiddenCount += 1;
          return next;
        }
        const nextSig = computeBoardRenderSignature(snapshotItems);
        const prevContainerSig = boardEl?.__agQbLastRenderSig || '';
        if (prev === next && prevContainerSig === nextSig && ctrlState.lastBoardSig === nextSig) {
          return next;
        }
        for (let i = 0; i < ctrlState.rows.length; i += 1) {
          renderRowStatic(ctrlState.rows[i], snapshotItems[i]);
        }
        recordContainerSignature(nextSig);
      }
      return next;
    }

    function syncSurfaceTone(forceTone = null) {
      const prevTone = ctrlState.surfaceTone;
      const nextTone = resolveCurrentSurfaceTone(forceTone);
      if (!ctrlState.refreshCycleActive && ctrlState.rows.length) {
        const snapshotItems = ctrlState.rows.map(r => ({ ...r.committed, remainSec: r.liveRemainSec }));
        if (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true })) {
          if (prevTone !== nextTone) recordContainerSignature('');
          if (!ctrlState.pendingHiddenItems) {
            ctrlState.pendingHiddenItems = snapshotItems;
            ctrlState.pendingHiddenOpts = { forceStatic: true };
          }
          ctrlState.skippedByHiddenCount += 1;
          return nextTone;
        }
        const nextSig = computeBoardRenderSignature(snapshotItems);
        const prevContainerSig = boardEl?.__agQbLastRenderSig || '';
        if (prevTone === nextTone && prevContainerSig === nextSig && ctrlState.lastBoardSig === nextSig) {
          return nextTone;
        }
        for (let i = 0; i < ctrlState.rows.length; i += 1) {
          renderRowStatic(ctrlState.rows[i], snapshotItems[i]);
        }
        recordContainerSignature(nextSig);
      }
      return nextTone;
    }

    function setRowExpanded(rowId, expanded) {
      const row = ctrlState.rowMap.get(rowId);
      if (!row) return false;
      const next = typeof expanded === 'boolean' ? expanded : !row.el.classList?.contains?.('is-expanded');
      if (next) ctrlState.expandedRowIds.add(rowId);
      else ctrlState.expandedRowIds.delete(rowId);
      qbToggleClass(row.el, 'is-expanded', next);
      qbSetAttrIfChanged(row.el, 'aria-expanded', next ? 'true' : 'false');
      if (ctrlState.rows.length) {
        const snapshotItems = ctrlState.rows.map(r => ({ ...r.committed, remainSec: r.liveRemainSec }));
        recordContainerSignature(computeBoardRenderSignature(snapshotItems));
      }
      return next;
    }

    function triggerPoolSwitchTransition() {
      if (isReducedMotionFn() || (ctrlState.hasRenderedOnce && isBoardHidden({ useCache: true }))) {
        for (const row of ctrlState.rows) {
          qbToggleClass(row.el, 'is-pool-switching', false);
        }
        return false;
      }
      for (const row of ctrlState.rows) {
        qbToggleClass(row.el, 'is-pool-switching', true);
      }
      scheduleRaf(() => {
        for (const row of ctrlState.rows) {
          qbToggleClass(row.el, 'is-pool-switching', false);
        }
      });
      return true;
    }

    const ownerDocForVis = boardEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    let lastVisHiddenState = null;
    function handleVisibilityChange(visOpts = null) {
      const checkOpts = visOpts && visOpts.fromResize
        ? { skipLayout: true }
        : { useCache: true, forceLayout: true };
      const hiddenNow = isBoardHidden(checkOpts);
      if (visOpts && visOpts.fromResize && lastVisHiddenState === hiddenNow) {
        return;
      }
      lastVisHiddenState = hiddenNow;
      if (hiddenNow) {
        pauseActiveScanForHidden();
        return;
      }
      if (ctrlState.refreshCycleActive) {
        resumeActiveScanIfVisible();
        return;
      }
      if (ctrlState.pendingHiddenItems) {
        const itemsToFlush = ctrlState.pendingHiddenItems;
        const optsToFlush = ctrlState.pendingHiddenOpts || {};
        ctrlState.pendingHiddenItems = null;
        ctrlState.pendingHiddenOpts = null;
        syncStatic(itemsToFlush, optsToFlush);
        return;
      }
      if (ctrlState.hasRenderedOnce && ctrlState.rows.length > 0 && !ctrlState.refreshCycleActive) {
        tickLiveCountdowns(Date.now());
      }
    }
    const onDocVisibilityChange = () => handleVisibilityChange({ fromResize: false });
    if (ownerDocForVis && typeof ownerDocForVis.addEventListener === 'function') {
      ownerDocForVis.addEventListener('visibilitychange', onDocVisibilityChange);
    }

    const ownerWinForObs = ownerDocForVis?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (ownerWinForObs && typeof ownerWinForObs.addEventListener === 'function') {
      for (const evtName of ['focus', 'resize']) {
        try { ownerWinForObs.addEventListener(evtName, onDocVisibilityChange, { passive: true }); } catch { ownerWinForObs.addEventListener(evtName, onDocVisibilityChange); }
      }
    }
    const BoardRO = ownerWinForObs?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
    let boardResizeObs = null;
    if (boardEl && typeof BoardRO === 'function') {
      try {
        boardResizeObs = new BoardRO((entries) => {
          const list = Array.isArray(entries) ? entries : [];
          let matchedEntry = null;
          for (const entry of list) {
            if (!entry) continue;
            if (!entry.target || entry.target === boardEl) {
              matchedEntry = entry;
              break;
            }
          }
          const rect = matchedEntry?.contentRect || null;
          if (rect && Number.isFinite(Number(rect.width)) && Number.isFinite(Number(rect.height))) {
            qbUpdateLayoutVisCache(boardEl, Number(rect.width) === 0 && Number(rect.height) === 0);
            handleVisibilityChange({ fromResize: true });
          } else {
            handleVisibilityChange({ fromResize: false });
          }
        });
        boardResizeObs.observe(boardEl);
      } catch {
        boardResizeObs = null;
      }
    }

    function destroy() {
      ctrlState.runId += 1;
      if (typeof ctrlState.activePickerCleanup === 'function') {
        const fn = ctrlState.activePickerCleanup;
        ctrlState.activePickerCleanup = null;
        try { fn(); } catch { }
      }
      disposeActivePoolColorPicker(uidPrefix);
      if (ownerDocForVis && typeof ownerDocForVis.removeEventListener === 'function') {
        ownerDocForVis.removeEventListener('visibilitychange', onDocVisibilityChange);
      }
      if (ownerWinForObs && typeof ownerWinForObs.removeEventListener === 'function') {
        for (const evtName of ['focus', 'resize']) {
          try { ownerWinForObs.removeEventListener(evtName, onDocVisibilityChange); } catch { }
        }
      }
      try { boardResizeObs?.disconnect?.(); } catch { }
      boardResizeObs = null;
      qbLayoutVisCache.delete(boardEl);
      cancelAllAnimations();
      setDialsFetching(false);
      ctrlState.refreshCycleActive = false;
      ctrlState.phase = 'idle';
      ctrlState.rows = [];
      ctrlState.rowMap.clear();
      ctrlState.expandedRowIds.clear();
      ctrlState.structureSig = '';
      ctrlState.hasRenderedOnce = false;
      ctrlState.pendingHiddenItems = null;
      ctrlState.pendingHiddenOpts = null;
      ctrlState.lastValidRowsByScope.clear();
      recordContainerSignature('');
    }

    function getDebugState() {
      return {
        colorMode: ctrlState.colorMode,
        surfaceTone: ctrlState.surfaceTone,
        phase: ctrlState.phase,
        runId: ctrlState.runId,
        refreshCycleActive: ctrlState.refreshCycleActive,
        activeRafCount: ctrlState.activeRafs.size,
        activeTimerCount: ctrlState.activeTimers.size,
        scanPausedByHidden: Boolean(ctrlState.activeScanControl?.isPaused?.()),
        hasRenderedOnce: ctrlState.hasRenderedOnce,
        lastBoardSig: ctrlState.lastBoardSig,
        renderCount: ctrlState.renderCount,
        skippedBySigCount: ctrlState.skippedBySigCount,
        skippedByHiddenCount: ctrlState.skippedByHiddenCount,
        hasPendingHiddenSync: Boolean(ctrlState.pendingHiddenItems),
        timeline: [...ctrlState.timeline],
        rows: ctrlState.rows.map(r => ({
          id: r.id,
          paletteId: r.paletteId,
          poolKey: r.committed?.poolKey || null,
          windowKey: r.committed?.windowKey || null,
          pct: r.committed?.pct ?? null,
          visualPct: r.visualPct,
          visualLitCount: r.visualLitCount,
          visualBenchPct: r.visualBenchPct,
          decileStep: r.visualSpec?.step ?? 0,
          isRedAlert: Boolean(r.visualSpec?.isRedAlert),
          isZero: Boolean(r.visualSpec?.isZero),
          isUnknown: Boolean(r.visualSpec?.isUnknown),
          isNoPermission: Boolean(r.visualSpec?.isNoPermission),
          isStale: Boolean(r.committed?.isStale || r.committed?.isStaleFallback),
          colorHex: r.visualSpec?.hex || null,
          rawColorHex: r.visualSpec?.rawHex || r.visualSpec?.hex || null,
          cellColors: r.cells.slice(0, r.visualLitCount).map(c => c.fillEl?.style?.backgroundColor || null),
          dialText: `${r.dial.leftSpan.textContent}:${r.dial.rightSpan.textContent}`,
          dialThreeDigits: Boolean(r.dial.digits.classList?.contains?.('is-three-digits')),
          dialPending: r.dial.wrapper.getAttribute('data-dial-pending') === 'true',
          pctText: r.pctEl.textContent,
          timeSummary: r.timeSummaryEl.textContent,
          subtext: r.subtextEl.textContent,
          tokenCaption: r.tokenCaptionEl.textContent,
          badges: Array.from(r.badgeList?.children || []).map(b => b.textContent),
          autoStartState: r.autoStartBadgeCurrent?.state || null,
          autoStartText: r.autoStartChip?.textContent || '',
          pacePillText: r.pacePillEl.textContent
        }))
      };
    }

    return {
      syncStatic,
      syncSurfaceTone,
      refreshTheme: () => syncSurfaceTone(),
      tickLiveCountdowns,
      beginManualRefreshCycle,
      completeManualRefreshCycle,
      abortManualRefreshCycle,
      setColorMode,
      setRowExpanded,
      triggerPoolSwitchTransition,
      getMotionStylesCss: () => QUOTA_BOARD_MOTION_CSS,
      getRenderSignature: () => ctrlState.lastBoardSig,
      getColorMode: () => ctrlState.colorMode,
      getSurfaceTone: () => ctrlState.surfaceTone,
      isAnimating: () => ctrlState.refreshCycleActive,
      destroy,
      cleanup: destroy,
      getDebugState
    };
  }
