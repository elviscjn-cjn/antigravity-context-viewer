'use strict';
(function (rootScope) {
  const REQ_SORT_STYLE_ID = 'ag-req-sort-dropdown-style';
  const DEFAULT_REQ_SORT_KEY = 'time_desc';

  const REQ_SORT_OPTIONS = Object.freeze([
    'time_desc',
    'tokens_desc',
    'cost_desc',
    'duration_desc',
    'speed_desc'
  ]);

  const REQ_SORT_EXTENDED_OPTIONS = Object.freeze([
    'time_desc',
    'time_asc',
    'tokens_desc',
    'cost_desc',
    'duration_desc',
    'speed_desc',
    'cache_hit_asc'
  ]);

  const REQ_SORT_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      triggerAria: '实时请求排序方式',
      listboxAria: '选择排序方式',
      prefix: '排序',
      speedColumnHeader: '端到端速度',
      options: Object.freeze({
        time_desc: '时间 · 最新优先',
        time_asc: '时间 · 最早优先',
        tokens_desc: 'Token · 最多优先',
        cost_desc: '费用 · 最高优先',
        duration_desc: '耗时 · 最长优先',
        speed_desc: '速度 · 最快优先',
        cache_hit_asc: '缓存命中率 · 最低优先'
      }),
      shortLabels: Object.freeze({
        time_desc: '时间 · 最新优先',
        time_asc: '时间 · 最早优先',
        tokens_desc: 'Token · 最多优先',
        cost_desc: '费用 · 最高优先',
        duration_desc: '耗时 · 最长优先',
        speed_desc: '速度 · 最快优先',
        cache_hit_asc: '缓存命中 · 最低优先'
      })
    }),
    'zh-TW': Object.freeze({
      triggerAria: '即時請求排序方式',
      listboxAria: '選擇排序方式',
      prefix: '排序',
      speedColumnHeader: '端到端速度',
      options: Object.freeze({
        time_desc: '時間 · 最新優先',
        time_asc: '時間 · 最早優先',
        tokens_desc: 'Token · 最多優先',
        cost_desc: '費用 · 最高優先',
        duration_desc: '耗時 · 最長優先',
        speed_desc: '速度 · 最快優先',
        cache_hit_asc: '快取命中率 · 最低優先'
      }),
      shortLabels: Object.freeze({
        time_desc: '時間 · 最新優先',
        time_asc: '時間 · 最早優先',
        tokens_desc: 'Token · 最多優先',
        cost_desc: '費用 · 最高優先',
        duration_desc: '耗時 · 最長優先',
        speed_desc: '速度 · 最快優先',
        cache_hit_asc: '快取命中 · 最低優先'
      })
    }),
    en: Object.freeze({
      triggerAria: 'Sort live requests',
      listboxAria: 'Choose sort order',
      prefix: 'Sort',
      speedColumnHeader: 'End to End Speed',
      options: Object.freeze({
        time_desc: 'Time · Newest first',
        time_asc: 'Time · Oldest first',
        tokens_desc: 'Tokens · Most first',
        cost_desc: 'Cost · Highest first',
        duration_desc: 'Duration · Longest first',
        speed_desc: 'Speed · Fastest first',
        cache_hit_asc: 'Cache Hit · Lowest first'
      }),
      shortLabels: Object.freeze({
        time_desc: 'Time · Newest first',
        time_asc: 'Time · Oldest first',
        tokens_desc: 'Tokens · Most',
        cost_desc: 'Cost · Highest',
        duration_desc: 'Duration · Longest',
        speed_desc: 'Speed · Fastest',
        cache_hit_asc: 'Cache Hit · Lowest'
      })
    })
  });

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
    if (/^en/i.test(raw)) return 'en';
    return 'zh-CN';
  }

  function getReqSortCopy(lang) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, REQ_SORT_I18N, 'reqSort');
    }
    return REQ_SORT_I18N[norm] || REQ_SORT_I18N['zh-CN'];
  }

  function normalizeReqSortKey(key, allowedOptions = null) {
    const k = String(key || '').trim();
    const list = Array.isArray(allowedOptions) && allowedOptions.length
      ? allowedOptions
      : REQ_SORT_EXTENDED_OPTIONS;
    return list.includes(k) ? k : (list[0] || DEFAULT_REQ_SORT_KEY);
  }

  const REQ_SORT_CSS = `
    .ag-req-sort-dd {
      position: relative;
      display: inline-flex;
      align-items: center;
      font-family: inherit;
      max-width: 100%;
    }
    .ag-req-sort-trigger {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      max-width: 196px;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid var(--ag-border-card, rgba(255, 255, 255, 0.12));
      background: var(--ag-btn-bg, rgba(255, 255, 255, 0.05));
      color: var(--ag-text-primary, #ececef);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 400;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      outline: none;
      transform: none !important;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-req-sort-trigger:hover {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.10));
      border-color: var(--ag-border-strong, rgba(255, 255, 255, 0.22));
    }
    .ag-req-sort-trigger:active {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.16));
      transform: none !important;
    }
    .ag-req-sort-trigger:focus-visible {
      box-shadow: 0 0 0 2px var(--ag-focus-ring, rgba(120, 140, 255, 0.7));
    }
    .ag-req-sort-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @keyframes agReqSortMenuIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0) scale(0.98); }
      to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }
    @keyframes agReqSortMenuInUp {
      from { opacity: 0; transform: translate3d(0, 4px, 0) scale(0.98); }
      to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }
    .ag-req-sort-caret {
      width: 11px;
      height: 11px;
      flex: 0 0 11px;
      opacity: 0.72;
      transform: translate3d(0, 0, 0) rotate(0deg);
      transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
    }
    .ag-req-sort-trigger[aria-expanded="true"] .ag-req-sort-caret {
      transform: translate3d(0, 0, 0) rotate(180deg);
    }
    .ag-req-sort-menu {
      position: absolute;
      top: calc(100% + 5px);
      bottom: auto;
      right: 0;
      left: auto;
      min-width: 176px;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--ag-host-border, var(--ag-border-card, rgba(255, 255, 255, 0.14)));
      background: var(--ag-panel-elevated, var(--ag-host-card, var(--ag-bg-card, #1c1c20)));
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
      z-index: 80;
      display: flex;
      flex-direction: column;
      gap: 2px;
      transform-origin: top right;
      will-change: transform, opacity;
      animation: agReqSortMenuIn 120ms cubic-bezier(0.2, 0, 0, 1) both;
    }
    .ag-req-sort-menu.is-align-left,
    .ag-req-sort-menu[data-placement-x="left"] {
      left: 0;
      right: auto;
      transform-origin: top left;
    }
    .ag-req-sort-menu.is-align-right,
    .ag-req-sort-menu[data-placement-x="right"] {
      right: 0;
      left: auto;
      transform-origin: top right;
    }
    .ag-req-sort-menu.is-flip-up,
    .ag-req-sort-menu[data-placement-y="top"] {
      top: auto;
      bottom: calc(100% + 5px);
      transform-origin: bottom right;
      animation: agReqSortMenuInUp 120ms cubic-bezier(0.2, 0, 0, 1) both;
    }
    .ag-req-sort-menu.is-flip-up.is-align-left,
    .ag-req-sort-menu[data-placement-y="top"][data-placement-x="left"] {
      transform-origin: bottom left;
    }
    .ag-req-sort-menu[hidden] {
      display: none !important;
      animation: none;
    }
    .ag-req-sort-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 28px;
      padding: 4px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-text-secondary, #c8c8d0);
      font-family: inherit;
      font-size: 12px;
      font-weight: 450;
      text-align: left;
      cursor: pointer;
      outline: none;
      transform: none !important;
      transition: background-color 110ms ease, color 110ms ease;
    }
    .ag-req-sort-option:hover,
    .ag-req-sort-option.is-highlighted {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.08));
      color: var(--ag-text-primary, #ffffff);
    }
    .ag-req-sort-option:active {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.14));
      transform: none !important;
    }
    .ag-req-sort-option[aria-selected="true"] {
      color: var(--ag-text-primary, #ffffff);
      font-weight: 400;
    }
    .ag-req-sort-check {
      width: 12px;
      height: 12px;
      flex: 0 0 12px;
      opacity: 0;
    }
    .ag-req-sort-option[aria-selected="true"] .ag-req-sort-check {
      opacity: 1;
    }
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-trigger,
    [data-panel-tone="light"] .ag-req-sort-trigger {
      border-color: var(--ag-host-border, rgba(24, 24, 27, 0.14));
      background: var(--ag-panel-surface, var(--ag-host-card, #ffffff));
      color: var(--ag-host-fg, #18181b);
    }
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-menu,
    [data-panel-tone="light"] .ag-req-sort-menu {
      border-color: var(--ag-host-border, rgba(24, 24, 27, 0.14));
      background: var(--ag-panel-elevated, var(--ag-host-card, #ffffff));
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.14);
    }
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-option,
    [data-panel-tone="light"] .ag-req-sort-option {
      color: var(--ag-host-fg-secondary, #3f3f46);
    }
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-option:hover,
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-option.is-highlighted,
    [data-theme="light"]:not([data-panel-tone="dark"]) .ag-req-sort-option[aria-selected="true"],
    [data-panel-tone="light"] .ag-req-sort-option:hover,
    [data-panel-tone="light"] .ag-req-sort-option.is-highlighted,
    [data-panel-tone="light"] .ag-req-sort-option[aria-selected="true"] {
      background: color-mix(in srgb, var(--ag-host-fg, #18181b) 6%, transparent);
      color: var(--ag-host-fg, #18181b);
    }
    :host([data-ag-page-hidden="true"]) .ag-req-sort-menu,
    .ag-page-hidden .ag-req-sort-menu {
      animation-play-state: paused !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-req-sort-trigger,
      .ag-req-sort-caret,
      .ag-req-sort-menu,
      .ag-req-sort-option {
        transition: none !important;
        animation: none !important;
      }
    }
  `;

  function normalizeSortTimestampMs(raw) {
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      return raw < 1e11 ? Math.round(raw * 1000) : raw;
    }
    const s = String(raw).trim();
    if (!s) return 0;
    if (/^\d+(?:\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return n < 1e11 ? Math.round(n * 1000) : n;
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function extractInputTokens(rec) {
    return Math.max(0, Number(
      rec?.inputTokens
      ?? rec?.input_tokens
      ?? rec?.freshInputTokens
      ?? rec?.fresh_input_tokens
      ?? 0
    ) || 0);
  }

  function extractOutputTokens(rec) {
    return Math.max(0, Number(
      rec?.outputTokens
      ?? rec?.output_tokens
      ?? rec?.completionTokens
      ?? rec?.completion_tokens
      ?? 0
    ) || 0);
  }

  function extractCacheReadTokens(rec) {
    return Math.max(0, Number(
      rec?.cacheReadTokens
      ?? rec?.cache_read_tokens
      ?? rec?.cacheReadInputTokens
      ?? rec?.cache_read_input_tokens
      ?? rec?.cacheTokens
      ?? rec?.cache_tokens
      ?? 0
    ) || 0);
  }

  function extractCacheWriteTokens(rec) {
    return Math.max(0, Number(
      rec?.cacheCreationInputTokens
      ?? rec?.cache_creation_input_tokens
      ?? rec?.cacheCreationTokens
      ?? rec?.cache_creation_tokens
      ?? rec?.cacheWriteTokens
      ?? rec?.cache_write_tokens
      ?? rec?.cacheWrite
      ?? 0
    ) || 0);
  }

  function resolveEndToEndSpeedSortValue(rec, externalResolver = null) {
    if (!rec || typeof rec !== 'object') return null;
    if (typeof externalResolver === 'function') {
      const info = externalResolver(rec);
      if (info && typeof info === 'object') {
        const v = info.e2eSortValue ?? info.endToEndTps ?? (info.speedKind === 'e2e' ? info.sortValue : null);
        if (v != null && Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
        if (info.hasValidE2e === false || info.unavailable === true) return null;
      }
    }
    const direct = rec.endToEndTps ?? rec.end_to_end_tps ?? rec.e2eTps ?? rec.e2e_tps ?? rec.e2eSpeedRaw;
    if (direct != null && Number.isFinite(Number(direct)) && Number(direct) > 0) {
      return Number(direct);
    }
    const outTok = extractOutputTokens(rec);
    if (!Number.isFinite(outTok) || outTok <= 0) return null;
    const rawSec = Number(
      rec.e2eDurationSec
      ?? rec.e2e_duration_sec
      ?? rec.totalDurationSec
      ?? rec.total_duration_sec
      ?? rec.durationSec
      ?? rec.duration_sec
    );
    if (Number.isFinite(rawSec) && rawSec > 0) {
      return outTok / rawSec;
    }
    const rawMs = Number(rec.e2eDurationMs ?? rec.e2e_duration_ms ?? rec.durationMs ?? rec.duration_ms);
    if (Number.isFinite(rawMs) && rawMs > 0) {
      return outTok / (rawMs / 1000);
    }
    const startMs = normalizeSortTimestampMs(rec.dispatchedAtMs ?? rec.dispatched_at_ms ?? rec.startedAtMs ?? rec.started_at_ms);
    const endMs = normalizeSortTimestampMs(rec.completedAtMs ?? rec.completed_at_ms ?? rec.finishedAtMs ?? rec.finished_at_ms);
    if (startMs > 0 && endMs > startMs) {
      return outTok / ((endMs - startMs) / 1000);
    }
    return null;
  }

  function resolveCacheHitRatio(rec) {
    if (!rec || typeof rec !== 'object') return null;
    const inp = extractInputTokens(rec);
    const cacheRead = extractCacheReadTokens(rec);
    const cacheWrite = extractCacheWriteTokens(rec);
    const totalIn = inp + cacheRead + cacheWrite;
    const explicitPct = rec.cacheReadPct ?? rec.cache_read_pct;
    if (totalIn <= 0) {
      if (explicitPct != null && Number.isFinite(Number(explicitPct))) {
        return Math.max(0, Math.min(100, Number(explicitPct)));
      }
      return null;
    }
    if (explicitPct != null && Number.isFinite(Number(explicitPct))) {
      return Math.max(0, Math.min(100, Number(explicitPct)));
    }
    return (cacheRead / totalIn) * 100;
  }

  function sortRequestRecords(records, sortBy = DEFAULT_REQ_SORT_KEY, opts = {}) {
    const list = Array.isArray(records) ? records.slice() : [];
    const key = normalizeReqSortKey(sortBy, REQ_SORT_EXTENDED_OPTIONS);
    const isInFlight = (r) => Boolean(r?.isInFlight || r?.status === 'streaming' || r?.status === 'queued' || r?.status === 'pending');
    const getTime = (r) => normalizeSortTimestampMs(
      r?.timestampMs
      ?? r?.timestamp_ms
      ?? r?.tsMs
      ?? r?.ts_ms
      ?? r?.timestamp
      ?? r?.startedAtMs
      ?? r?.started_at_ms
      ?? r?.createdAt
      ?? r?.created_at
    );
    const getTokens = (r) => {
      if (typeof opts.resolveTotalTokens === 'function') return Number(opts.resolveTotalTokens(r)) || 0;
      const tot = Number(r?.totalTokens ?? r?.total_tokens);
      if (Number.isFinite(tot) && tot > 0) return tot;
      return extractInputTokens(r)
        + extractOutputTokens(r)
        + extractCacheReadTokens(r)
        + extractCacheWriteTokens(r);
    };
    const getCost = (r) => {
      if (typeof opts.resolveCost === 'function') return Number(opts.resolveCost(r)) || 0;
      return Number(r?.costUSD ?? r?.costUsd ?? r?.cost_usd ?? r?.estimatedCostUsd ?? r?.estimated_cost_usd ?? 0) || 0;
    };
    const getDuration = (r) => {
      const sec = Number(r?.e2eDurationSec ?? r?.e2e_duration_sec ?? r?.durationSec ?? r?.duration_sec);
      if (Number.isFinite(sec) && sec > 0) return sec;
      const ms = Number(r?.e2eDurationMs ?? r?.e2e_duration_ms ?? r?.durationMs ?? r?.duration_ms);
      return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0;
    };

    list.sort((a, b) => {
      const fa = isInFlight(a) ? 1 : 0;
      const fb = isInFlight(b) ? 1 : 0;
      if (fa !== fb) return fb - fa;

      if (key === 'time_asc') {
        const diff = getTime(a) - getTime(b);
        return diff !== 0 ? diff : String(a?.callId || '').localeCompare(String(b?.callId || ''));
      }
      if (key === 'speed_desc') {
        const sa = resolveEndToEndSpeedSortValue(a, opts.resolveSpeed);
        const sb = resolveEndToEndSpeedSortValue(b, opts.resolveSpeed);
        const va = sa != null && Number.isFinite(sa) && sa > 0;
        const vb = sb != null && Number.isFinite(sb) && sb > 0;
        if (va !== vb) return va ? -1 : 1;
        if (va && vb && sa !== sb) return sb - sa;
        return getTime(b) - getTime(a);
      }
      if (key === 'tokens_desc') {
        const diff = getTokens(b) - getTokens(a);
        return diff !== 0 ? diff : getTime(b) - getTime(a);
      }
      if (key === 'cost_desc') {
        const diff = getCost(b) - getCost(a);
        return Math.abs(diff) > 1e-12 ? (diff > 0 ? 1 : -1) : getTime(b) - getTime(a);
      }
      if (key === 'duration_desc') {
        const diff = getDuration(b) - getDuration(a);
        return Math.abs(diff) > 1e-9 ? (diff > 0 ? 1 : -1) : getTime(b) - getTime(a);
      }
      if (key === 'cache_hit_asc') {
        const ca = resolveCacheHitRatio(a);
        const cb = resolveCacheHitRatio(b);
        const va = ca != null && Number.isFinite(ca);
        const vb = cb != null && Number.isFinite(cb);
        if (va !== vb) return va ? -1 : 1;
        if (va && vb && Math.abs(ca - cb) > 1e-6) return ca - cb;
        return getTime(b) - getTime(a);
      }
      const tDiff = getTime(b) - getTime(a);
      return tDiff !== 0 ? tDiff : String(b?.callId || '').localeCompare(String(a?.callId || ''));
    });
    return list;
  }

  function computeReqSortMenuPlacement(triggerRect, menuSize, viewport, opts = {}) {
    const margin = Number.isFinite(Number(opts.margin)) ? Math.max(0, Number(opts.margin)) : 8;
    const gap = Number.isFinite(Number(opts.gap)) ? Math.max(0, Number(opts.gap)) : 5;
    const vw = Number.isFinite(Number(viewport?.width)) && Number(viewport.width) > 0 ? Number(viewport.width) : 1280;
    const vh = Number.isFinite(Number(viewport?.height)) && Number(viewport.height) > 0 ? Number(viewport.height) : 800;

    const tLeft = Number(triggerRect?.left) || 0;
    const tTop = Number(triggerRect?.top) || 0;
    const tWidth = Number(triggerRect?.width) || 0;
    const tHeight = Number(triggerRect?.height) || 0;
    const tRight = Number.isFinite(Number(triggerRect?.right)) ? Number(triggerRect.right) : (tLeft + tWidth);
    const tBottom = Number.isFinite(Number(triggerRect?.bottom)) ? Number(triggerRect.bottom) : (tTop + tHeight);

    const mWidth = Number.isFinite(Number(menuSize?.width)) && Number(menuSize.width) > 0 ? Number(menuSize.width) : 184;
    const mHeight = Number.isFinite(Number(menuSize?.height)) && Number(menuSize.height) > 0 ? Number(menuSize.height) : 176;

    const spaceBelow = vh - tBottom - margin;
    const spaceAbove = tTop - margin;
    const flipY = spaceBelow < (mHeight + gap) && spaceAbove > spaceBelow;
    const placementY = flipY ? 'top' : 'bottom';

    const leftAlignOverflowRight = (tLeft + mWidth) - (vw - margin);
    const rightAlignOverflowLeft = margin - (tRight - mWidth);
    let placementX = 'left';
    let flipX = false;
    if (leftAlignOverflowRight > 0 && rightAlignOverflowLeft <= leftAlignOverflowRight) {
      placementX = 'right';
      flipX = true;
    }

    let shiftX = 0;
    if (placementX === 'right') {
      const actualRight = tRight;
      const actualLeft = tRight - mWidth;
      if (actualRight > vw - margin) {
        shiftX = (vw - margin) - actualRight;
      } else if (actualLeft < margin) {
        shiftX = Math.min(margin - actualLeft, Math.max(0, (vw - margin) - actualRight));
      }
    } else {
      const actualLeft = tLeft;
      const actualRight = tLeft + mWidth;
      if (actualLeft < margin) {
        shiftX = margin - actualLeft;
      } else if (actualRight > vw - margin) {
        shiftX = Math.max((vw - margin) - actualRight, margin - actualLeft);
      }
    }

    return {
      placementY,
      placementX,
      flipY,
      flipX,
      shiftX: Math.round(shiftX)
    };
  }

  function createReqSortDropdownController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    const activeOptions = Array.isArray(deps.options) && deps.options.length
      ? deps.options.filter(k => REQ_SORT_EXTENDED_OPTIONS.includes(k))
      : REQ_SORT_OPTIONS;
    const effectiveOptions = activeOptions.length ? activeOptions : REQ_SORT_OPTIONS;
    let value = normalizeReqSortKey(deps.initialSort, effectiveOptions);
    let lang = resolveLang(deps.lang);
    let open = false;
    let highlightedIndex = Math.max(0, effectiveOptions.indexOf(value));
    let placement = { placementY: 'bottom', placementX: 'right', flipY: false, flipX: false, shiftX: 0 };
    let wrapEl = null;
    let triggerEl = null;
    let labelEl = null;
    let menuEl = null;
    let optionEls = [];
    let repositionListenersBound = false;
    let disposed = false;

    function isPageHidden() {
      try {
        return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
      } catch {
        return false;
      }
    }

    function ensureStyle(styleRoot) {
      if (!doc) return;
      const target = styleRoot && styleRoot.nodeType === 11 ? styleRoot : doc.head;
      if (!target) return;
      const exists = target.querySelector ? target.querySelector(`#${REQ_SORT_STYLE_ID}`) : doc.getElementById?.(REQ_SORT_STYLE_ID);
      if (exists) return;
      const st = doc.createElement('style');
      st.id = REQ_SORT_STYLE_ID;
      st.textContent = REQ_SORT_CSS;
      target.appendChild(st);
    }

    function updateMenuPosition() {
      if (!open || !triggerEl || !menuEl || disposed || isPageHidden()) return placement;
      const tRect = typeof triggerEl.getBoundingClientRect === 'function'
        ? triggerEl.getBoundingClientRect()
        : { top: 0, bottom: 26, left: 0, right: 140, width: 140, height: 26 };
      const mRect = typeof menuEl.getBoundingClientRect === 'function' ? menuEl.getBoundingClientRect() : null;
      const estHeight = effectiveOptions.length * 30 + 10;
      const menuSize = {
        width: (mRect && Number(mRect.width) > 0) ? Number(mRect.width) : (Number(menuEl.offsetWidth) || 184),
        height: (mRect && Number(mRect.height) > 0) ? Number(mRect.height) : (Number(menuEl.offsetHeight) || estHeight)
      };
      const viewport = {
        width: Number(win?.innerWidth) || Number(doc?.documentElement?.clientWidth) || 1280,
        height: Number(win?.innerHeight) || Number(doc?.documentElement?.clientHeight) || 800
      };
      const next = computeReqSortMenuPlacement(tRect, menuSize, viewport);
      const changed = (
        next.placementY !== placement.placementY
        || next.placementX !== placement.placementX
        || next.flipY !== placement.flipY
        || next.flipX !== placement.flipX
        || next.shiftX !== placement.shiftX
      );
      placement = next;
      if (changed || !menuEl.getAttribute('data-placement-y')) {
        menuEl.setAttribute('data-placement-y', placement.placementY);
        menuEl.setAttribute('data-placement-x', placement.placementX);
        menuEl.classList?.toggle?.('is-flip-up', placement.flipY);
        menuEl.classList?.toggle?.('is-flip-x', placement.flipX);
        menuEl.classList?.toggle?.('is-align-left', placement.placementX === 'left');
        menuEl.classList?.toggle?.('is-align-right', placement.placementX === 'right');
        if (menuEl.style) {
          const marginVal = placement.shiftX ? `${placement.shiftX}px` : '';
          if (menuEl.style.marginLeft !== marginVal) menuEl.style.marginLeft = marginVal;
        }
      }
      return placement;
    }

    function bindOpenRepositionListeners() {
      if (repositionListenersBound) return;
      repositionListenersBound = true;
      if (win && typeof win.addEventListener === 'function') {
        try {
          win.addEventListener('resize', updateMenuPosition, { passive: true });
          win.addEventListener('scroll', updateMenuPosition, { passive: true, capture: true });
        } catch {
          win.addEventListener('resize', updateMenuPosition);
          win.addEventListener('scroll', updateMenuPosition, true);
        }
      }
      doc?.addEventListener?.('keydown', onDocumentKeyDown, true);
      doc?.addEventListener?.('pointerdown', onDocumentPointerDown, true);
    }

    function unbindOpenRepositionListeners() {
      if (!repositionListenersBound) return;
      repositionListenersBound = false;
      if (win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('resize', updateMenuPosition); } catch { }
        try { win.removeEventListener('scroll', updateMenuPosition, true); } catch { }
      }
      doc?.removeEventListener?.('keydown', onDocumentKeyDown, true);
      doc?.removeEventListener?.('pointerdown', onDocumentPointerDown, true);
    }

    function syncDom() {
      if (!wrapEl || disposed) return;
      const copy = getReqSortCopy(lang);
      const activeOptEl = optionEls[highlightedIndex] || null;
      if (triggerEl) {
        triggerEl.setAttribute('aria-expanded', open ? 'true' : 'false');
        triggerEl.setAttribute('aria-label', `${copy.triggerAria} ${copy.options[value] || value}`);
        triggerEl.title = copy.options[value] || value;
        triggerEl.setAttribute('data-req-sort-value', value);
        if (open && activeOptEl && activeOptEl.id) {
          triggerEl.setAttribute('aria-activedescendant', activeOptEl.id);
        } else {
          triggerEl.removeAttribute('aria-activedescendant');
        }
      }
      if (labelEl) {
        labelEl.textContent = copy.shortLabels[value] || copy.options[value] || value;
      }
      if (menuEl) {
        menuEl.hidden = !open;
        menuEl.setAttribute('aria-label', copy.listboxAria);
      }
      optionEls.forEach((optBtn, idx) => {
        const optKey = effectiveOptions[idx];
        const selected = optKey === value;
        optBtn.setAttribute('aria-selected', selected ? 'true' : 'false');
        optBtn.classList?.toggle?.('is-highlighted', idx === highlightedIndex);
        const textNode = optBtn.querySelector('.ag-req-sort-opt-text');
        if (textNode) textNode.textContent = copy.options[optKey] || optKey;
      });
    }

    function setOpen(nextOpen, restoreFocus = false) {
      const next = Boolean(nextOpen);
      if (open === next) return;
      open = next;
      if (open) {
        highlightedIndex = Math.max(0, effectiveOptions.indexOf(value));
      }
      syncDom();
      if (open) {
        updateMenuPosition();
        bindOpenRepositionListeners();
      } else {
        unbindOpenRepositionListeners();
        if (restoreFocus) {
          triggerEl?.focus?.();
        }
      }
    }

    function selectValue(nextKey, { emit = true, closeAfter = true } = {}) {
      const normalized = normalizeReqSortKey(nextKey, effectiveOptions);
      const changed = normalized !== value;
      value = normalized;
      highlightedIndex = Math.max(0, effectiveOptions.indexOf(value));
      if (closeAfter && open) {
        open = false;
        unbindOpenRepositionListeners();
      }
      syncDom();
      if (emit && changed && typeof deps.onChange === 'function') {
        deps.onChange(value);
      }
      return value;
    }

    function onDocumentKeyDown(ev) {
      if (disposed || !open) return;
      if (ev && ev.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setOpen(false, true);
      }
    }

    function onTriggerKeyDown(ev) {
      if (disposed || !ev) return;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (!open) {
          setOpen(true);
        } else {
          const dir = ev.key === 'ArrowDown' ? 1 : -1;
          highlightedIndex = (highlightedIndex + dir + effectiveOptions.length) % effectiveOptions.length;
          syncDom();
        }
      } else if (ev.key === 'Home') {
        if (!open) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          setOpen(true);
        } else {
          ev.preventDefault?.();
          ev.stopPropagation?.();
        }
        highlightedIndex = 0;
        syncDom();
      } else if (ev.key === 'End') {
        if (!open) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          setOpen(true);
        } else {
          ev.preventDefault?.();
          ev.stopPropagation?.();
        }
        highlightedIndex = effectiveOptions.length - 1;
        syncDom();
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (!open) {
          setOpen(true);
        } else {
          selectValue(effectiveOptions[highlightedIndex], { emit: true, closeAfter: true });
          triggerEl?.focus?.();
        }
      } else if (ev.key === 'Escape' && open) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setOpen(false, true);
      } else if (ev.key === 'Tab' && open) {
        setOpen(false, false);
      }
    }

    function onDocumentPointerDown(ev) {
      if (!open || !wrapEl) return;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      if (path.length ? !path.includes(wrapEl) : !wrapEl.contains?.(ev?.target)) {
        setOpen(false, false);
      }
    }

    function createIconSvg(kind) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = doc.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 14 14');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const p = doc.createElementNS(NS, 'path');
      if (kind === 'caret') {
        svg.setAttribute('class', 'ag-req-sort-caret');
        p.setAttribute('d', 'M3.5 5.5L7 9L10.5 5.5');
      } else {
        svg.setAttribute('class', 'ag-req-sort-check');
        p.setAttribute('d', 'M3 7.2L5.8 10L11 4.2');
      }
      svg.appendChild(p);
      return svg;
    }

    function mount(container, styleRoot = null) {
      if (disposed || !doc || !container) return null;
      unmount();
      ensureStyle(styleRoot || (container.getRootNode ? container.getRootNode() : null));

      const copy = getReqSortCopy(lang);
      const idPrefix = typeof deps.idPrefix === 'string' && deps.idPrefix ? deps.idPrefix : '';
      const wrapId = idPrefix ? `${idPrefix}-req-sort-dropdown` : 'req-sort-dropdown';
      const triggerId = idPrefix ? `${idPrefix}-btn-req-sort-trigger` : 'btn-req-sort-trigger';
      const menuId = idPrefix ? `${idPrefix}-req-sort-menu` : 'req-sort-menu';

      wrapEl = doc.createElement('div');
      wrapEl.id = wrapId;
      wrapEl.className = 'ag-req-sort-dd';

      triggerEl = doc.createElement('button');
      triggerEl.id = triggerId;
      triggerEl.type = 'button';
      triggerEl.className = 'ag-req-sort-trigger';
      triggerEl.setAttribute('aria-haspopup', 'listbox');
      triggerEl.setAttribute('aria-controls', menuId);

      labelEl = doc.createElement('span');
      labelEl.className = 'ag-req-sort-label';
      triggerEl.appendChild(labelEl);
      triggerEl.appendChild(createIconSvg('caret'));

      menuEl = doc.createElement('div');
      menuEl.id = menuId;
      menuEl.className = 'ag-req-sort-menu';
      menuEl.setAttribute('role', 'listbox');
      menuEl.hidden = true;

      optionEls = effectiveOptions.map((optKey, idx) => {
        const btn = doc.createElement('button');
        btn.id = `${menuId}-opt-${idx}`;
        btn.type = 'button';
        btn.className = 'ag-req-sort-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('tabindex', '-1');
        btn.setAttribute('data-req-sort', optKey);
        const txt = doc.createElement('span');
        txt.className = 'ag-req-sort-opt-text';
        txt.textContent = copy.options[optKey] || optKey;
        btn.appendChild(txt);
        btn.appendChild(createIconSvg('check'));
        btn.addEventListener('pointerenter', () => {
          highlightedIndex = idx;
          syncDom();
        });
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          selectValue(optKey, { emit: true, closeAfter: true });
          triggerEl?.focus?.();
        });
        menuEl.appendChild(btn);
        return btn;
      });

      triggerEl.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        setOpen(!open, false);
      });
      triggerEl.addEventListener('keydown', onTriggerKeyDown);
      menuEl.addEventListener('keydown', onTriggerKeyDown);

      wrapEl.appendChild(triggerEl);
      wrapEl.appendChild(menuEl);
      container.appendChild(wrapEl);
      syncDom();
      return wrapEl;
    }

    function setLang(nextLang) {
      lang = resolveLang(nextLang);
      syncDom();
    }

    function unmount() {
      unbindOpenRepositionListeners();
      doc?.removeEventListener?.('pointerdown', onDocumentPointerDown, true);
      if (wrapEl) try { wrapEl.remove?.(); } catch { }
      wrapEl = null;
      triggerEl = null;
      labelEl = null;
      menuEl = null;
      optionEls = [];
      open = false;
    }

    function destroy() {
      disposed = true;
      unmount();
    }

    return {
      mount,
      selectValue,
      setOpen,
      setLang,
      updateMenuPosition,
      getState: () => ({ value, open, highlightedIndex, lang, placement: { ...placement }, options: effectiveOptions.slice() }),
      unmount,
      destroy
    };
  }

  const exported = {
    REQ_SORT_STYLE_ID,
    DEFAULT_REQ_SORT_KEY,
    REQ_SORT_OPTIONS,
    REQ_SORT_EXTENDED_OPTIONS,
    REQ_SORT_I18N,
    REQ_SORT_CSS,
    getReqSortCopy,
    normalizeReqSortKey,
    normalizeSortTimestampMs,
    resolveCacheHitRatio,
    resolveEndToEndSpeedSortValue,
    sortRequestRecords,
    computeReqSortMenuPlacement,
    createReqSortDropdownController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGReqSortDropdown = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
