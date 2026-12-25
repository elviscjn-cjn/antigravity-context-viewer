const TREND_PULSE_MAX_SAFE_TOKENS = 1e12;
const TREND_SPARKLINE_LRU_CAPACITY = 32;

const _trendSparklineProjectionLru = new Map();
const _trendSparklineCacheStats = {
  hits: 0,
  misses: 0,
  evictions: 0
};

function getTrendSparklineCacheStats() {
  return {
    hits: _trendSparklineCacheStats.hits,
    misses: _trendSparklineCacheStats.misses,
    evictions: _trendSparklineCacheStats.evictions,
    size: _trendSparklineProjectionLru.size,
    capacity: TREND_SPARKLINE_LRU_CAPACITY
  };
}

function clearTrendSparklineCache() {
  _trendSparklineProjectionLru.clear();
  _trendSparklineCacheStats.hits = 0;
  _trendSparklineCacheStats.misses = 0;
  _trendSparklineCacheStats.evictions = 0;
}

function revealTrendTargetWidget(widgetId, opts) {
  if (typeof revealAndScrollToDashboardWidget === 'function') {
    return revealAndScrollToDashboardWidget(widgetId, opts);
  }
  if (typeof revealAndScrollToCock\u0070itWidget === 'function') {
    return revealAndScrollToCock\u0070itWidget(widgetId, opts);
  }
  return null;
}

function sanitizeTrendFinite(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeTrendNonNeg(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(TREND_PULSE_MAX_SAFE_TOKENS, n);
}

function buildTrendPointsSignature(pts, layoutMeta = {}, flags = {}) {
  const list = Array.isArray(pts) ? pts : [];
  const w = Math.round(sanitizeTrendFinite(layoutMeta?.width, 0));
  const h = Math.round(sanitizeTrendFinite(layoutMeta?.height, 0));
  const pl = Math.round(sanitizeTrendFinite(layoutMeta?.padL, 0));
  const pr = Math.round(sanitizeTrendFinite(layoutMeta?.padR, 0));
  const pt = Math.round(sanitizeTrendFinite(layoutMeta?.padT, 0));
  const pw = Math.round(sanitizeTrendFinite(layoutMeta?.plotW, 0));
  const ph = Math.round(sanitizeTrendFinite(layoutMeta?.plotH, 0));
  const sw = Number(sanitizeTrendFinite(layoutMeta?.slotW, 0).toFixed(2));
  const hr = Number.isFinite(Number(layoutMeta?.headroomRatio))
    ? Math.max(1, Math.min(1.5, Number(layoutMeta.headroomRatio)))
    : 1;
  const comp = flags?.compressAll ? 1 : 0;
  const lat = flags?.latencyOverlay ? 1 : 0;
  const hrPart = hr === 1 ? '' : `|hr:${hr.toFixed(4)}`;
  const parts = [`n:${list.length}|g:${w},${h},${pl},${pr},${pt},${pw},${ph},${sw}|f:${comp},${lat}${hrPart}`];
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i] || {};
    const tok = sanitizeTrendNonNeg(p.totalContextTokens ?? p.tokens ?? p.value ?? 0);
    const delta = sanitizeTrendFinite(p.deltaTokens, 0);
    const dur = sanitizeTrendNonNeg(p.durationSec ?? 0);
    parts.push(`${p.index ?? i}:${p.stepIndex ?? ''}:${p.callId || ''}:${tok}:${delta}:${dur.toFixed(3)}`);
  }
  return parts.join('|');
}

function computeAdaptiveTrendYBounds(values, options = {}) {
  const list = Array.isArray(values) ? values : [];
  let rawMax = 0;
  let rawMin = Infinity;
  let validCount = 0;
  for (let i = 0; i < list.length; i += 1) {
    const v = sanitizeTrendNonNeg(list[i]);
    if (v > rawMax) rawMax = v;
    if (v < rawMin) rawMin = v;
    validCount += 1;
  }
  if (validCount === 0) {
    return { min: 0, max: 1, span: 1, rawMax: 0, rawMin: 0, isAllZero: true };
  }
  if (!Number.isFinite(rawMin)) rawMin = 0;
  const minFloor = sanitizeTrendNonNeg(options?.minMaxFloor ?? 0);
  const isAllZero = rawMax <= 0;
  const headroomRatio = Number.isFinite(Number(options?.headroomRatio))
    ? Math.max(1, Math.min(1.5, Number(options.headroomRatio)))
    : 1;
  const minVal = 0;
  let maxVal = isAllZero ? Math.max(1, minFloor) : Math.max(minFloor, rawMax * headroomRatio);
  if (!Number.isFinite(maxVal) || maxVal <= minVal) {
    maxVal = minVal + 1;
  }
  const span = Math.max(1e-6, maxVal - minVal);
  return {
    min: minVal,
    max: maxVal,
    span,
    rawMax,
    rawMin,
    isAllZero
  };
}

function projectTrendSparklinePoints(pts, layoutMeta = {}) {
  const list = Array.isArray(pts) ? pts : [];
  const width = Math.max(40, sanitizeTrendFinite(layoutMeta?.width, 320));
  const height = Math.max(24, sanitizeTrendFinite(layoutMeta?.height, 96));
  const padL = Math.max(0, Math.min(width * 0.4, sanitizeTrendFinite(layoutMeta?.padL, 8)));
  const padR = Math.max(0, Math.min(width * 0.4, sanitizeTrendFinite(layoutMeta?.padR, 8)));
  const padT = Math.max(0, Math.min(height * 0.4, sanitizeTrendFinite(layoutMeta?.padT, 8)));
  const padB = Math.max(0, Math.min(height * 0.4, sanitizeTrendFinite(layoutMeta?.padB, 8)));
  const plotW = Math.max(1, sanitizeTrendFinite(layoutMeta?.plotW, width - padL - padR));
  const plotH = Math.max(1, sanitizeTrendFinite(layoutMeta?.plotH, height - padT - padB));
  const baseBottomY = padT + plotH;
  const headroomRatio = Number.isFinite(Number(layoutMeta?.headroomRatio))
    ? Math.max(1, Math.min(1.5, Number(layoutMeta.headroomRatio)))
    : 1;

  const signature = buildTrendPointsSignature(
    list,
    { width, height, padL, padR, padT, plotW, plotH, slotW: layoutMeta?.slotW, headroomRatio },
    {}
  );
  const cacheKey = signature;
  if (_trendSparklineProjectionLru.has(cacheKey)) {
    const cached = _trendSparklineProjectionLru.get(cacheKey);
    _trendSparklineProjectionLru.delete(cacheKey);
    _trendSparklineProjectionLru.set(cacheKey, cached);
    _trendSparklineCacheStats.hits += 1;
    return cached;
  }
  _trendSparklineCacheStats.misses += 1;

  const rawValues = list.map(p => sanitizeTrendNonNeg(p?.totalContextTokens ?? p?.tokens ?? p?.value ?? 0));
  const bounds = Object.freeze(computeAdaptiveTrendYBounds(rawValues, { headroomRatio }));

  let result;
  if (!list.length) {
    result = Object.freeze({
      signature,
      bounds,
      coords: Object.freeze([]),
      pathD: '',
      areaD: '',
      isAllZero: true,
      isSinglePoint: false
    });
  } else {
    const n = list.length;
    const hasValidSlotW = Number.isFinite(Number(layoutMeta?.slotW)) && Number(layoutMeta.slotW) > 0;
    const slotW = hasValidSlotW ? Number(layoutMeta.slotW) : (plotW / Math.max(1, n));
    const coords = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const value = rawValues[i];
      const ratio = bounds.isAllZero ? 0 : Math.min(1, Math.max(0, (value - bounds.min) / bounds.span));
      const rawX = n === 1
        ? (padL + plotW * 0.5)
        : (hasValidSlotW ? (padL + (i + 0.5) * slotW) : (padL + (i / (n - 1)) * plotW));
      const x = Math.min(padL + plotW, Math.max(padL, sanitizeTrendFinite(rawX, padL)));
      const rawY = baseBottomY - ratio * plotH;
      const y = Math.min(baseBottomY, Math.max(padT, sanitizeTrendFinite(rawY, baseBottomY)));
      coords[i] = Object.freeze({ x, y, value, ratio, pt: list[i] });
    }
    Object.freeze(coords);

    let pathD = '';
    let areaD = '';
    if (coords.length === 1) {
      const c = coords[0];
      const halfSpan = Math.min(12, plotW * 0.2);
      const x1 = Math.max(padL, c.x - halfSpan);
      const x2 = Math.min(padL + plotW, c.x + halfSpan);
      pathD = `M ${x1.toFixed(1)} ${c.y.toFixed(1)} L ${x2.toFixed(1)} ${c.y.toFixed(1)}`;
      areaD = `${pathD} L ${x2.toFixed(1)} ${baseBottomY.toFixed(1)} L ${x1.toFixed(1)} ${baseBottomY.toFixed(1)} Z`;
    } else {
      const segs = new Array(coords.length);
      for (let i = 0; i < coords.length; i += 1) {
        const c = coords[i];
        segs[i] = `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
      }
      pathD = segs.join(' ');
      areaD = `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseBottomY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baseBottomY.toFixed(1)} Z`;
    }

    result = Object.freeze({
      signature,
      bounds,
      coords,
      pathD,
      areaD,
      isAllZero: bounds.isAllZero,
      isSinglePoint: coords.length === 1
    });
  }

  if (_trendSparklineProjectionLru.size >= TREND_SPARKLINE_LRU_CAPACITY) {
    const oldestKey = _trendSparklineProjectionLru.keys().next().value;
    if (oldestKey !== undefined) {
      _trendSparklineProjectionLru.delete(oldestKey);
      _trendSparklineCacheStats.evictions += 1;
    }
  }
  _trendSparklineProjectionLru.set(cacheKey, result);
  return result;
}

function renderTrendSparkline(svg, pts, layoutMeta = {}) {
  const projected = projectTrendSparklinePoints(pts, layoutMeta);
  if (!svg) return { skipped: true, signature: projected.signature, projected };
  if (svg.__agSparklineSig === projected.signature && !layoutMeta?.force) {
    return { skipped: true, signature: projected.signature, projected };
  }
  svg.__agSparklineSig = projected.signature;
  const width = Math.max(40, sanitizeTrendFinite(layoutMeta?.width, 320));
  const height = Math.max(24, sanitizeTrendFinite(layoutMeta?.height, 96));
  svg.setAttribute?.('viewBox', `0 0 ${width} ${height}`);

  const makeEl = (tag, attrs) => {
    if (typeof createSvgEl === 'function') return createSvgEl(tag, attrs);
    const ownerDoc = svg.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!ownerDoc) return null;
    const node = typeof ownerDoc.createElementNS === 'function'
      ? ownerDoc.createElementNS('http://www.w3.org/2000/svg', tag)
      : ownerDoc.createElement(tag);
    if (node && attrs) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute?.(k, String(v));
    }
    return node;
  };

  const nodes = [];
  if (projected.pathD) {
    const lineEl = makeEl('path', {
      d: projected.pathD,
      fill: 'none',
      stroke: 'var(--ag-viz-fresh-strong, #3B6FD8)',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-trend-sparkline': 'line'
    });
    if (lineEl) nodes.push(lineEl);
  }
  for (let i = 0; i < projected.coords.length; i += 1) {
    const c = projected.coords[i];
    const dot = makeEl('circle', {
      cx: c.x.toFixed(1),
      cy: c.y.toFixed(1),
      r: projected.isSinglePoint ? '3.0' : '2.0',
      fill: 'var(--ag-viz-fresh-strong, #3B6FD8)',
      'data-trend-sparkline-idx': String(i)
    });
    if (dot) nodes.push(dot);
  }

  if (typeof svg.replaceChildren === 'function') svg.replaceChildren(...nodes);
  else {
    while (svg.children && svg.children.length > 0) {
      if (typeof svg.removeChild === 'function') svg.removeChild(svg.children[svg.children.length - 1]);
      else { svg.children.length = 0; break; }
    }
    for (const n of nodes) svg.appendChild?.(n);
  }
  return { skipped: false, signature: projected.signature, projected };
}

function extractTrendCacheWriteTokens(src) {
  if (!src || typeof src !== 'object') return 0;
  return sanitizeTrendNonNeg(
    src.cacheWriteTokens
    ?? src.cacheCreationTokens
    ?? src.cacheCreationInputTokens
    ?? src.cacheWriteInputTokens
    ?? src.cache_creation_input_tokens
    ?? src.cache_creation_tokens
    ?? src.cacheWrite
    ?? 0
  );
}

function resolveTrendStepQuickSummary(pt, timelineSrc) {
  if (!pt) return null;
  const trace = timelineSrc?.executionTrace || null;
  const quickList = Array.isArray(trace?.stepQuickSummaries) ? trace.stepQuickSummaries : [];
  let matched = null;
  if (pt.stepIndex != null) {
    matched = quickList.find(q => Number(q.stepIndex) === Number(pt.stepIndex))
      || quickList.find(q => q.stepIndex != null && Number(q.stepIndex) <= Number(pt.stepIndex) && q.turnIndex === pt.turnIndex);
  }
  if (!matched && pt.turnIndex != null) {
    const turnItems = quickList.filter(q => Number(q.turnIndex) === Number(pt.turnIndex));
    if (turnItems.length) matched = turnItems[turnItems.length - 1];
  }
  if (matched) return matched;

  const calls = Array.isArray(timelineSrc?.turns)
    ? timelineSrc.turns.flatMap(turn => Array.isArray(turn?.calls) ? turn.calls : [])
    : [];
  const callRec = calls.find(c =>
    (pt.callId && c.callId === pt.callId)
    || (pt.stepIndex != null && Number(c.stepIndex) === Number(pt.stepIndex))
  ) || null;
  const toolsList = Array.isArray(callRec?.toolNames) && callRec.toolNames.length
    ? callRec.toolNames.slice(0, 4).join(' · ')
    : '';
  const intent = callRec?.userPromptPreview || pt.modelLabel || pt.label || '—';
  const cacheReadTok = sanitizeTrendNonNeg(pt.cacheReadTokens ?? callRec?.cacheReadTokens ?? 0);
  const cacheWriteTok = extractTrendCacheWriteTokens(pt) || extractTrendCacheWriteTokens(callRec);
  const rawFreshTok = sanitizeTrendNonNeg(pt.freshInputTokens ?? pt.inputTokens ?? callRec?.freshInputTokens ?? callRec?.inputTokens ?? 0);
  const freshInputTok = pt.freshInputIncludesCacheWrite ? Math.max(0, rawFreshTok - cacheWriteTok) : rawFreshTok;
  const loadedParts = [];
  if (cacheReadTok > 0) loadedParts.push(`${t('session.dual.cacheRead')} ${short(cacheReadTok)}`);
  if (freshInputTok > 0) loadedParts.push(`${t('session.dual.cacheFresh')} ${short(freshInputTok)}`);
  if (cacheWriteTok > 0) loadedParts.push(`${t('session.dual.cacheWrite')} ${short(cacheWriteTok)}`);
  if (toolsList) loadedParts.push(toolsList);
  const loaded = loadedParts.join(' · ') || '—';
  const actionParts = [];
  if (Number(pt.outputTokens) > 0) actionParts.push(`${t('heat.output')} ${short(pt.outputTokens)}`);
  if (pt.durationSec != null && Number(pt.durationSec) > 0) actionParts.push(`${Number(pt.durationSec).toFixed(2)}s`);
  const action = actionParts.join(' · ') || (pt.modelLabel || '—');
  return {
    stepIndex: pt.stepIndex ?? null,
    turnIndex: pt.turnIndex ?? null,
    intent,
    loaded,
    action
  };
}

function ensureTrendQuickbarPool(bar) {
  const existing = bar.__agQuickbarPool;
  if (
    existing
    && existing.emptyEl?.parentNode === bar
    && Array.isArray(existing.rowEls)
    && existing.rowEls.length === 3
    && existing.rowEls.every(item => item.rowEl?.parentNode === bar)
  ) {
    return existing;
  }
  const ownerDoc = bar.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!ownerDoc) return null;
  const emptyEl = ownerDoc.createElement('div');
  emptyEl.className = 'timeline-turn-meta';
  emptyEl.hidden = true;
  const rowEls = [];
  const children = [emptyEl];
  for (let i = 0; i < 3; i += 1) {
    const rowEl = ownerDoc.createElement('div');
    rowEl.className = 'ctx-trend-quick-row';
    rowEl.hidden = true;
    const kEl = ownerDoc.createElement('span');
    kEl.className = 'ctx-trend-quick-k';
    const vEl = ownerDoc.createElement('span');
    vEl.className = 'ctx-trend-quick-v';
    rowEl.appendChild(kEl);
    rowEl.appendChild(vEl);
    rowEls.push({ rowEl, kEl, vEl });
    children.push(rowEl);
  }
  if (typeof bar.replaceChildren === 'function') {
    bar.replaceChildren(...children);
  } else {
    while (bar.children && bar.children.length > 0) {
      if (typeof bar.removeChild === 'function') bar.removeChild(bar.children[bar.children.length - 1]);
      else { bar.children.length = 0; break; }
    }
    for (const node of children) bar.appendChild?.(node);
  }
  const pool = { emptyEl, rowEls };
  bar.__agQuickbarPool = pool;
  return pool;
}

function renderTrendStepQuickbar(pt, timelineSrc) {
  const bar = el('ctx-trend-step-quickbar');
  if (!bar) return;
  const pool = ensureTrendQuickbarPool(bar);
  if (!pool) return;
  const quick = resolveTrendStepQuickSummary(pt, timelineSrc);
  if (!quick) {
    const emptyText = t('session.trend.quickEmpty');
    const emptySig = `__empty__|${emptyText}`;
    if (bar.__agQuickbarSig === emptySig) return;
    bar.__agQuickbarSig = emptySig;
    bar.classList?.toggle?.('is-empty', true);
    pool.emptyEl.hidden = false;
    if (pool.emptyEl.textContent !== emptyText) pool.emptyEl.textContent = emptyText;
    for (let i = 0; i < pool.rowEls.length; i += 1) {
      pool.rowEls[i].rowEl.hidden = true;
    }
    if (bar.getAttribute?.('data-step-index') !== '') bar.setAttribute?.('data-step-index', '');
    return;
  }

  const loadedVal = quick.loaded
    ? (typeof translateBackendText === 'function' ? translateBackendText(quick.loaded) : quick.loaded)
    : '—';
  const rows = [
    { keyLabel: t('session.trend.quickIntent'), val: quick.intent || '—' },
    { keyLabel: t('session.trend.quickLoaded'), val: loadedVal },
    { keyLabel: t('session.trend.quickAction'), val: quick.action || '—' }
  ];
  const nextSig = `${quick.stepIndex ?? ''}|${rows.map(r => `${r.keyLabel}:${String(r.val || '—').slice(0, 120)}`).join('|')}`;
  if (bar.__agQuickbarSig === nextSig) return;
  bar.__agQuickbarSig = nextSig;

  bar.classList?.toggle?.('is-empty', false);
  pool.emptyEl.hidden = true;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const slot = pool.rowEls[i];
    if (!slot) break;
    slot.rowEl.hidden = false;
    const nextK = String(r.keyLabel || '');
    const fullVal = String(r.val || '');
    const shortVal = String(r.val || '—').slice(0, 120);
    if (slot.kEl.textContent !== nextK) slot.kEl.textContent = nextK;
    if (slot.vEl.textContent !== shortVal) slot.vEl.textContent = shortVal;
    if (slot.vEl.title !== fullVal) slot.vEl.title = fullVal;
  }
  const nextStepIdx = quick.stepIndex != null ? String(quick.stepIndex) : '';
  if (bar.getAttribute?.('data-step-index') !== nextStepIdx) {
    bar.setAttribute?.('data-step-index', nextStepIdx);
  }
}

function handleTrendPointHover(pt, timelineSrc) {
  if (!pt) return;
  const inspectEl = el('ctx-trend-inspect');
  if (inspectEl && typeof formatTrendInspectText === 'function') {
    const nextInspect = formatTrendInspectText(pt);
    if (inspectEl.textContent !== nextInspect) inspectEl.textContent = nextInspect;
  }
  const pillEl = el('ctx-trend-pill');
  if (pillEl) {
    const pillDelta = pt.deltaTokens != null ? ` · Δ${pt.deltaTokens > 0 ? '+' : ''}${short(pt.deltaTokens)}` : '';
    const durSuffix = pt.durationSec != null && Number(pt.durationSec) > 0 ? ` · ${Number(pt.durationSec).toFixed(1)}s` : '';
    const nextPill = `${pt.label || `#${(pt.index || 0) + 1}`} · ${short(pt.totalContextTokens || 0)}${pillDelta}${durSuffix}`;
    if (pillEl.hidden) pillEl.hidden = false;
    if (pillEl.textContent !== nextPill) pillEl.textContent = nextPill;
  }
  renderTrendStepQuickbar(pt, timelineSrc);
}

function syncTrendTruncNote(series, pts) {
  const truncEl = el('ctx-trend-trunc-note');
  if (!truncEl) return;
  const visibleCount = Array.isArray(pts) ? pts.length : 0;
  const totalCount = Number(series?.totalPoints);
  if (state.trendCompressAll && Number.isFinite(totalCount) && totalCount > visibleCount) {
    truncEl.hidden = false;
    const nextText = `${t('session.trend.compressAll')} · ${visibleCount} / ${totalCount}`;
    if (truncEl.textContent !== nextText) truncEl.textContent = nextText;
  } else {
    truncEl.hidden = true;
    if (truncEl.textContent) truncEl.textContent = '';
  }
}

function renderTrendPulseExtras(series, pts, svg, timelineSrc, layoutMeta) {
  const compressBtn = el('btn-trend-compress-all');
  if (compressBtn) {
    const isAct = Boolean(state.trendCompressAll);
    compressBtn.classList?.toggle?.('active', isAct);
    compressBtn.setAttribute?.('aria-pressed', isAct ? 'true' : 'false');
  }
  const latencyBtn = el('btn-trend-latency-overlay');
  if (latencyBtn) {
    const isLat = Boolean(state.trendLatencyOverlay);
    latencyBtn.classList?.toggle?.('active', isLat);
    latencyBtn.setAttribute?.('aria-pressed', isLat ? 'true' : 'false');
  }

  syncTrendTruncNote(series, pts);

  const displayPt = layoutMeta?.displayPt || (Array.isArray(pts) && pts.length ? pts[pts.length - 1] : null);
  renderTrendStepQuickbar(displayPt, timelineSrc);

  if (!svg || !Array.isArray(pts) || !pts.length || !layoutMeta) return;

  const width = Math.max(40, sanitizeTrendFinite(layoutMeta.width, 320));
  const padL = Math.max(0, sanitizeTrendFinite(layoutMeta.padL, 0));
  const padR = Math.max(0, sanitizeTrendFinite(layoutMeta.padR, 0));
  const padT = Math.max(0, sanitizeTrendFinite(layoutMeta.padT, 0));
  const plotW = Math.max(1, sanitizeTrendFinite(layoutMeta.plotW, width - padL - padR));
  const plotH = Math.max(1, sanitizeTrendFinite(layoutMeta.plotH, 80));
  const rawSlotW = sanitizeTrendFinite(layoutMeta.slotW, 0);
  const slotW = rawSlotW > 0 ? rawSlotW : (plotW / Math.max(1, pts.length));
  const baseBottomY = padT + plotH;

  const overlaySig = buildTrendPointsSignature(pts, { width, padL, padR, padT, plotW, plotH, slotW }, {
    compressAll: Boolean(state.trendCompressAll),
    latencyOverlay: Boolean(state.trendLatencyOverlay)
  });
  const existingOverlays = Array.isArray(svg.__agTrendPulseOverlays) ? svg.__agTrendPulseOverlays : [];
  const hasConnectedOverlay = existingOverlays.length > 0 && existingOverlays.every(n => !n || n.parentNode === svg);
  if (svg.__agTrendPulseExtrasSig === overlaySig && (!state.trendLatencyOverlay || hasConnectedOverlay)) {
    return;
  }
  svg.__agTrendPulseExtrasSig = overlaySig;
  for (const oldNode of existingOverlays) {
    if (!oldNode) continue;
    if (typeof oldNode.remove === 'function') oldNode.remove();
    else if (oldNode.parentNode === svg && typeof svg.removeChild === 'function') svg.removeChild(oldNode);
  }
  const mountedOverlays = [];

  if (state.trendLatencyOverlay) {
    const durValues = pts.map(p => {
      const n = Number(p?.durationSec);
      return Number.isFinite(n) && n > 0 ? Math.min(TREND_PULSE_MAX_SAFE_TOKENS, n) : null;
    });
    const validDurs = durValues.filter(v => v != null && v > 0);
    if (validDurs.length > 0) {
      const durBounds = computeAdaptiveTrendYBounds(validDurs, { minMaxFloor: 0.5 });
      const maxDur = Math.max(0.5, durBounds.max);
      const safeDrawH = Math.max(12, plotH - 8);
      const latCoords = [];
      for (let i = 0; i < pts.length; i++) {
        const dVal = durValues[i];
        if (dVal == null) continue;
        const rawCx = pts.length === 1 ? (padL + plotW * 0.5) : (padL + (i + 0.5) * slotW);
        const cx = Math.min(padL + plotW, Math.max(padL, sanitizeTrendFinite(rawCx, padL)));
        const ratio = Math.min(1, Math.max(0, dVal / maxDur));
        const cy = Math.min(baseBottomY, Math.max(padT, sanitizeTrendFinite(baseBottomY - ratio * safeDrawH, baseBottomY)));
        latCoords.push({ x: cx, y: cy, dur: dVal, pt: pts[i] });
      }
      if (latCoords.length >= 2) {
        const pathD = latCoords.map((lp, idx) => `${idx === 0 ? 'M' : 'L'} ${lp.x.toFixed(1)} ${lp.y.toFixed(1)}`).join(' ');
        const latPath = createSvgEl('path', {
          d: pathD,
          fill: 'none',
          stroke: 'var(--ag-viz-output-strong, #7A5AC8)',
          'stroke-width': '1.6',
          'stroke-dasharray': '4 2',
          'data-trend-pulse-overlay': 'true',
          style: 'pointer-events:none'
        });
        if (latPath) {
          svg.appendChild?.(latPath);
          mountedOverlays.push(latPath);
        }
      }
      for (const lp of latCoords) {
        const dot = createSvgEl('circle', {
          cx: lp.x.toFixed(1),
          cy: lp.y.toFixed(1),
          r: '2.5',
          fill: 'var(--ag-viz-output-mid, #9B82E0)',
          stroke: 'var(--ctx-ck-card, #151517)',
          'stroke-width': '1',
          'data-trend-pulse-overlay': 'true',
          'data-latency-sec': String(lp.dur)
        });
        const titleNode = createSvgEl('title', {});
        if (titleNode) {
          titleNode.textContent = `${lp.pt?.label || ''} · ${lp.dur.toFixed(2)}s`;
          dot?.appendChild?.(titleNode);
        }
        if (dot) {
          svg.appendChild?.(dot);
          mountedOverlays.push(dot);
        }
      }
      const maxLbl = createSvgEl('text', {
        x: Math.max(padL, width - padR).toFixed(1),
        y: (padT + 9).toFixed(1),
        'text-anchor': 'end',
        fill: 'var(--ag-viz-output-strong, #7A5AC8)',
        'font-size': '8.5',
        'data-trend-pulse-overlay': 'true',
        style: 'pointer-events:none'
      });
      if (maxLbl) {
        maxLbl.textContent = `${maxDur >= 10 ? Math.round(maxDur) : maxDur.toFixed(1)}s`;
        svg.appendChild?.(maxLbl);
        mountedOverlays.push(maxLbl);
      }
    }
  }
  svg.__agTrendPulseOverlays = mountedOverlays;

  const existingEvNodes = svg.querySelectorAll ? Array.from(svg.querySelectorAll('[data-event-type]')) : [];
  for (const evDot of existingEvNodes) {
    if (evDot._trendEventBound) continue;
    evDot._trendEventBound = true;
    evDot.addEventListener?.('click', () => {
      revealTrendTargetWidget('context-events', { flash: true });
    });
  }
}

function initTrendPulseControls() {
  const compressBtn = el('btn-trend-compress-all');
  if (compressBtn && !compressBtn._trendPulseBound) {
    compressBtn._trendPulseBound = true;
    compressBtn.addEventListener('click', () => {
      state.trendCompressAll = !state.trendCompressAll;
      if (typeof renderContextTrendCard === 'function') renderContextTrendCard();
    });
  }

  const latencyBtn = el('btn-trend-latency-overlay');
  if (latencyBtn && !latencyBtn._trendPulseBound) {
    latencyBtn._trendPulseBound = true;
    latencyBtn.addEventListener('click', () => {
      state.trendLatencyOverlay = !state.trendLatencyOverlay;
      if (typeof renderContextTrendCard === 'function') renderContextTrendCard();
    });
  }

  const quickbar = el('ctx-trend-step-quickbar');
  if (quickbar && !quickbar._trendPulseBound) {
    quickbar._trendPulseBound = true;
    quickbar.addEventListener('click', () => {
      const stepRaw = quickbar.getAttribute('data-step-index');
      if (stepRaw !== null && stepRaw !== '') {
        const sNum = Number(stepRaw);
        if (Number.isInteger(sNum) && typeof jumpToStepOrTurn === 'function') {
          jumpToStepOrTurn({ stepIndex: sNum });
        }
      }
      revealTrendTargetWidget('context-inspector', { flash: true });
    });
  }
}

if (typeof globalThis !== 'undefined' && globalThis && typeof globalThis === 'object') {
  globalThis.__AGTrendPulse = {
    TREND_SPARKLINE_LRU_CAPACITY,
    sanitizeTrendFinite,
    sanitizeTrendNonNeg,
    buildTrendPointsSignature,
    computeAdaptiveTrendYBounds,
    projectTrendSparklinePoints,
    getTrendSparklineCacheStats,
    clearTrendSparklineCache,
    renderTrendSparkline,
    resolveTrendStepQuickSummary,
    renderTrendStepQuickbar,
    handleTrendPointHover,
    renderTrendPulseExtras,
    initTrendPulseControls
  };
}
