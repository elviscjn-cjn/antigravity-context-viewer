const EVENT_TYPE_COLORS = {
  compaction: 'var(--ag-viz-tool-mid, #BF8128)',
  prune: 'var(--ag-viz-cache-mid, #389A8B)',
  inject: 'var(--ag-viz-injection-mid, #8A9947)',
  error: 'var(--ag-viz-status-error, #C53030)',
  model: 'var(--ag-viz-output-mid, #9B82E0)',
  mode: 'var(--ag-viz-fresh-mid, #5B8DEF)',
  unknown_drop: 'var(--ag-viz-system-mid, #8693A8)'
};

const AUDIT_WIDGET_CACHE = {
  kpiSig: '',
  tokenSig: '',
  eventsSig: '',
  eventsFilterSig: '',
  eventsVisible: [],
  radarSig: '',
  radarFilterSig: '',
  radarVisible: [],
  cmdSig: '',
  cmdFilterSig: '',
  cmdVisible: [],
  stats: {
    kpiSkips: 0,
    tokenSkips: 0,
    eventsSkips: 0,
    radarSkips: 0,
    cmdSkips: 0
  }
};

function getAuditLangTag() {
  return typeof currentPanelLanguage !== 'undefined' ? String(currentPanelLanguage || '') : '';
}

function buildAuditEventsSig(events) {
  if (!Array.isArray(events) || events.length === 0) return '0';
  const parts = new Array(events.length + 1);
  parts[0] = String(events.length);
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    parts[i + 1] = ev ? `${ev.type || ''}|${ev.stepIndex ?? ''}|${ev.turnIndex ?? ''}|${ev.callId || ''}|${ev.tokensSaved ?? ''}|${ev.deltaTokens ?? ''}|${ev.summary || ev.label || ev.detail || ''}` : '-';
  }
  return parts.join('\x1e');
}

function buildAuditFilesSig(files) {
  if (!Array.isArray(files) || files.length === 0) return '0';
  const parts = new Array(files.length + 1);
  parts[0] = String(files.length);
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    parts[i + 1] = f ? `${f.path || ''}|${f.readCount || 0}|${f.writeCount || 0}|${f.searchCount || 0}|${f.imageCount || 0}|${f.addedLines || 0}|${f.removedLines || 0}|${f.totalCount || 0}|${Array.isArray(f.operations) ? f.operations.length : 0}` : '-';
  }
  return parts.join('\x1e');
}

function buildAuditCommandsSig(commands, summary) {
  const s = summary || {};
  const topProgs = Array.isArray(s.topPrograms) ? s.topPrograms.map(p => `${p?.program || ''}:${p?.count || 0}`).join(',') : '';
  const head = `${s.totalCount || 0}|${s.failedCount || 0}|${s.slowCount || 0}|${s.backgroundCount || 0}|${topProgs}`;
  if (!Array.isArray(commands) || commands.length === 0) return `${head}#0`;
  const parts = new Array(commands.length + 1);
  parts[0] = `${head}#${commands.length}`;
  for (let i = 0; i < commands.length; i++) {
    const c = commands[i];
    parts[i + 1] = c ? `${c.id || i}|${c.program || ''}|${c.status || ''}|${c.isSlow ? 1 : 0}|${c.isBackground ? 1 : 0}|${c.exitCode ?? ''}|${c.durationSec ?? ''}|${c.command || ''}|${c.outputPreview ? c.outputPreview.length : 0}` : '-';
  }
  return parts.join('\x1e');
}

function renderKpiLinkagePills(tl, breakdown) {
  const wrap = el('ctx-kpi-link-pills');
  if (!wrap) return;

  const items = Array.isArray(breakdown?.items) ? breakdown.items : [];
  const userCount = items.find(i => i.key === 'user')?.count || 0;
  const toolCount = (items.find(i => i.key === 'tools')?.count || 0) + (items.find(i => i.key === 'toolCalls')?.count || 0);
  const fileCount = tl?.fileActivitySummary?.uniqueFiles ?? (Array.isArray(tl?.fileActivities) ? tl.fileActivities.length : 0);
  const cmdCount = tl?.commandSummary?.totalCount ?? (Array.isArray(tl?.commandExecutions) ? tl.commandExecutions.length : 0);
  const evCount = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents.length : 0;
  const subCount = Array.isArray(tl?.agentFleetSummary?.subagents) ? tl.agentFleetSummary.subagents.length : 0;

  const kpiSig = `${getAuditLangTag()}|${userCount}|${toolCount}|${fileCount}|${cmdCount}|${evCount}|${subCount}`;
  if (AUDIT_WIDGET_CACHE.kpiSig === kpiSig && wrap.children?.length > 0) {
    AUDIT_WIDGET_CACHE.stats.kpiSkips += 1;
    return;
  }
  AUDIT_WIDGET_CACHE.kpiSig = kpiSig;
  wrap.replaceChildren();

  const pills = [
    { key: 'inputs', label: t('session.kpi.inputs'), count: userCount, widgetId: 'context-inspector', treeCat: 'user' },
    { key: 'files', label: t('session.kpi.files'), count: fileCount, widgetId: 'file-radar' },
    { key: 'tools', label: t('session.kpi.tools'), count: toolCount, widgetId: 'context-inspector', treeCat: 'tools' },
    { key: 'commands', label: t('session.kpi.commands'), count: cmdCount, widgetId: 'command-audit' },
    { key: 'events', label: t('session.kpi.events'), count: evCount, widgetId: 'context-events' },
    { key: 'subagents', label: t('session.kpi.subagents'), count: subCount, widgetId: 'agent-collab' }
  ];

  for (const p of pills) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ctx-kpi-link-pill';
    btn.setAttribute('data-kpi-link', p.key);
    btn.textContent = `${p.label} ${p.count}`;
    btn.addEventListener('click', () => {
      if (p.treeCat && typeof focusCompositionTreeCategory === 'function') {
        state.ctxFocusedTreeCat = p.treeCat;
      }
      if (typeof revealAndScrollToCockpitWidget === 'function') {
        revealAndScrollToCockpitWidget(p.widgetId, { flash: true });
      }
    });
    wrap.appendChild(btn);
  }
}

function extractAuditCacheWriteTokens(src) {
  if (!src || typeof src !== 'object') return 0;
  const raw = src.cacheWriteTokens
    ?? src.cacheCreationTokens
    ?? src.cacheCreationInputTokens
    ?? src.cacheWriteInputTokens
    ?? src.cache_creation_input_tokens
    ?? src.cache_creation_tokens
    ?? src.cacheWrite
    ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function renderTokenBreakdownWidget(tl, activeCall) {
  const donutSvg = el('ctx-token-donut-svg');
  const listEl = el('ctx-token-breakdown-list');
  const stripEl = el('ctx-token-cache-cost-strip');
  if (!donutSvg || !listEl || !stripEl) return;

  const totals = tl?.sessionTokenTotals || null;
  const freshIn = totals
    ? Math.max(0, Number(totals.freshInputTokens ?? totals.inputTokens ?? 0) || 0)
    : Math.max(0, Number(activeCall?.freshInputTokens ?? activeCall?.inputTokens ?? 0) || 0);
  const hasExplicitTotalsCacheWrite = Boolean(
    totals && (
      totals.cacheWriteTokens != null
      || totals.cacheCreationTokens != null
      || totals.cacheCreationInputTokens != null
      || totals.cacheWriteInputTokens != null
      || totals.cache_creation_input_tokens != null
      || totals.cache_creation_tokens != null
      || totals.cacheWrite != null
    )
  );
  let fallbackCallsCacheWrite = 0;
  if (totals && !hasExplicitTotalsCacheWrite) {
    const turnList = Array.isArray(tl?.turns) ? tl.turns : [];
    for (let ti = 0; ti < turnList.length; ti += 1) {
      const calls = Array.isArray(turnList[ti]?.calls) ? turnList[ti].calls : [];
      for (let ci = 0; ci < calls.length; ci += 1) {
        fallbackCallsCacheWrite += extractAuditCacheWriteTokens(calls[ci]);
      }
    }
    const unlinkedCalls = Array.isArray(tl?.unlinkedSubagentCalls) ? tl.unlinkedSubagentCalls : [];
    for (let ui = 0; ui < unlinkedCalls.length; ui += 1) {
      fallbackCallsCacheWrite += extractAuditCacheWriteTokens(unlinkedCalls[ui]);
    }
  }
  const cacheWrite = totals
    ? (hasExplicitTotalsCacheWrite ? extractAuditCacheWriteTokens(totals) : fallbackCallsCacheWrite)
    : extractAuditCacheWriteTokens(activeCall);
  const cacheRead = totals
    ? Math.max(0, Number(totals.cacheReadTokens || 0))
    : Math.max(0, Number(activeCall?.cacheReadTokens || 0));
  const output = totals
    ? Math.max(0, Number(totals.outputTokens || 0))
    : Math.max(0, Number(activeCall?.outputTokens || 0));
  const thinking = Math.min(
    output,
    totals
      ? Math.max(0, Number(totals.thinkingTokens || 0))
      : Math.max(0, Number(activeCall?.thinkingTokens || 0))
  );
  const regularOutput = Math.max(0, output - thinking);
  const costSum = tl?.sessionCostSummary || null;
  const costVal = costSum?.hasAnyPriced ? costSum.totalCostUSD : (activeCall?.isPriced ? activeCall.costUSD : null);
  const unpricedCnt = Number(costSum?.unpricedCount || 0);
  const tokenSig = `${getAuditLangTag()}|${freshIn}|${cacheWrite}|${cacheRead}|${output}|${thinking}|${costVal ?? ''}|${unpricedCnt}`;
  if (AUDIT_WIDGET_CACHE.tokenSig === tokenSig && listEl.children?.length > 0) {
    AUDIT_WIDGET_CACHE.stats.tokenSkips += 1;
    return;
  }
  AUDIT_WIDGET_CACHE.tokenSig = tokenSig;

  const parts = [
    { key: 'fresh', label: t('session.dual.cacheFresh'), color: 'var(--ag-viz-fresh-mid, #5B8DEF)', val: freshIn },
    ...(cacheWrite > 0 ? [{ key: 'cacheWrite', label: t('session.dual.cacheWrite'), color: 'var(--ag-viz-cache-write-mid, #C9973F)', val: cacheWrite }] : []),
    { key: 'cache', label: t('session.dual.cacheRead'), color: 'var(--ag-viz-cache-mid, #389A8B)', val: cacheRead },
    { key: 'output', label: t('heat.output'), color: 'var(--ag-viz-output-mid, #9B82E0)', val: regularOutput },
    ...(thinking > 0 ? [{ key: 'thinking', label: t('session.comp.cat.thinking'), color: 'var(--ag-viz-thinking-mid, #D56C9E)', val: thinking }] : [])
  ];
  const sum = freshIn + cacheWrite + cacheRead + output;

  const r = 31;
  const strokeW = 8.4;
  const circ = 2 * Math.PI * r;
  const svgNodes = [];
  const track = createSvgEl('circle', {
    cx: '44', cy: '44', r: String(r), fill: 'none',
    stroke: 'rgba(148,163,184,0.14)', 'stroke-width': String(strokeW)
  });
  if (track) svgNodes.push(track);
  const innerRing = createSvgEl('circle', {
    cx: '44', cy: '44', r: '23.4', fill: 'none',
    stroke: 'rgba(148,163,184,0.22)', 'stroke-width': '0.7'
  });
  if (innerRing) svgNodes.push(innerRing);

  const activeParts = parts.filter((p) => p.val > 0);
  if (sum > 0 && activeParts.length > 0) {
    const multi = activeParts.length > 1;
    const trimPx = multi ? (strokeW + 2.4) : 0;
    let offset = 0;
    for (const p of activeParts) {
      const ratio = p.val / sum;
      const segLen = ratio * circ;
      const drawLen = multi
        ? (segLen > trimPx + 0.6 ? segLen - trimPx : 0.4)
        : segLen;
      const drawOff = multi
        ? (segLen > trimPx + 0.6 ? offset + trimPx / 2 : offset + segLen / 2 - 0.2)
        : offset;
      const arc = createSvgEl('circle', {
        class: 'ctx-donut-arc',
        cx: '44', cy: '44', r: String(r), fill: 'none',
        stroke: p.color, 'stroke-width': String(strokeW),
        'stroke-linecap': 'round',
        'stroke-dasharray': `${drawLen.toFixed(2)} ${circ.toFixed(2)}`,
        'stroke-dashoffset': (-drawOff).toFixed(2),
        transform: 'rotate(-90 44 44)'
      });
      if (arc) {
        arc.style.color = p.color;
        svgNodes.push(arc);
      }
      offset += segLen;
    }
  }
  const cTxt = createSvgEl('text', {
    x: '44', y: '43.5', 'text-anchor': 'middle',
    fill: 'var(--ctx-ck-text, #ececef)', 'font-size': '11.5', 'font-weight': '500',
    'letter-spacing': '-0.02em'
  });
  if (cTxt) {
    cTxt.textContent = sum > 0 ? short(sum) : '—';
    svgNodes.push(cTxt);
  }
  const cSub = createSvgEl('text', {
    x: '44', y: '54.5', 'text-anchor': 'middle',
    fill: 'var(--ctx-ck-subtext, #94a3b8)', 'font-size': '7.5', 'font-weight': '500', opacity: '0.78'
  });
  if (cSub) {
    cSub.textContent = 'Token';
    svgNodes.push(cSub);
  }
  if (typeof donutSvg.replaceChildren === 'function') donutSvg.replaceChildren(...svgNodes);
  else {
    donutSvg.innerHTML = '';
    svgNodes.forEach(n => donutSvg.appendChild?.(n));
  }

  listEl.replaceChildren();
  const sortedParts = parts.slice().sort((a, b) => b.val - a.val);
  for (const p of sortedParts) {
    const pct = sum > 0 ? Math.round((p.val / sum) * 1000) / 10 : 0;
    const row = document.createElement('div');
    row.className = 'ctx-token-bk-row';
    const lbl = document.createElement('span');
    lbl.className = 'ctx-token-bk-lbl';
    const dot = document.createElement('i');
    dot.className = 'key-seg-swatch';
    dot.style.background = p.color;
    const txt = document.createElement('span');
    txt.textContent = p.label;
    lbl.appendChild(dot);
    lbl.appendChild(txt);
    const valEl = document.createElement('span');
    valEl.style.fontVariantNumeric = 'tabular-nums';
    valEl.textContent = `${short(p.val)} · ${pct}%`;
    row.appendChild(lbl);
    row.appendChild(valEl);
    listEl.appendChild(row);
  }

  stripEl.replaceChildren();
  const cacheInputTotal = freshIn + cacheWrite + cacheRead;
  const cacheHitPct = cacheInputTotal > 0 ? Math.round((cacheRead / cacheInputTotal) * 1000) / 10 : null;
  const stripParts = [];
  if (cacheHitPct != null) stripParts.push(`${t('session.ov.cacheHitLabel')} ${cacheHitPct}%`);
  if (costVal != null && Number.isFinite(Number(costVal))) {
    stripParts.push(`${t('session.ov.costLabel')} ${formatUsdMetricDisplay(Number(costVal), { detail: true })}`);
  } else if (unpricedCnt > 0) {
    stripParts.push(t('fsp.unpriced'));
  }
  if (unpricedCnt > 0 && costVal != null) {
    stripParts.push(t('session.requestCost.unpriced', { n: unpricedCnt }));
  }
  stripEl.textContent = stripParts.join(' · ') || '—';
}

function renderContextEventsWidget(tl) {
  const countPill = el('ctx-events-count-pill');
  const filterBar = el('ctx-events-filter-bar');
  const listEl = el('ctx-events-list');
  if (!listEl) return;

  const allEvents = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : [];
  const activeFilter = state.eventsTypeFilter || 'all';
  const eventsDataSig = buildAuditEventsSig(allEvents);
  const eventsRenderSig = `${getAuditLangTag()}|${activeFilter}|${eventsDataSig}`;
  if (AUDIT_WIDGET_CACHE.eventsSig === eventsRenderSig && listEl.children?.length > 0) {
    AUDIT_WIDGET_CACHE.stats.eventsSkips += 1;
    return;
  }
  const savedScrollTop = Number(listEl.scrollTop || 0);
  AUDIT_WIDGET_CACHE.eventsSig = eventsRenderSig;
  if (countPill) countPill.textContent = String(allEvents.length);

  if (filterBar) {
    filterBar.replaceChildren();
    const types = ['all', ...Array.from(new Set(allEvents.map(e => e?.type).filter(Boolean)))];
    for (const tp of types) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tl-filter-chip${activeFilter === tp ? ' active' : ''}`;
      btn.setAttribute('data-ev-filter', tp);
      btn.textContent = tp === 'all' ? t('session.radar.filterAll') : tp;
      btn.addEventListener('click', () => {
        state.eventsTypeFilter = tp;
        renderContextEventsWidget(tl);
      });
      filterBar.appendChild(btn);
    }
  }

  const filterKey = `${activeFilter}|${eventsDataSig}`;
  let visibleEvents = AUDIT_WIDGET_CACHE.eventsVisible;
  if (AUDIT_WIDGET_CACHE.eventsFilterSig !== filterKey) {
    visibleEvents = allEvents.filter(ev => activeFilter === 'all' || ev?.type === activeFilter);
    AUDIT_WIDGET_CACHE.eventsFilterSig = filterKey;
    AUDIT_WIDGET_CACHE.eventsVisible = visibleEvents;
  }
  listEl.replaceChildren();
  if (!visibleEvents.length) {
    const em = document.createElement('div');
    em.className = 'timeline-turn-meta';
    em.textContent = t('session.trace.empty');
    listEl.appendChild(em);
    return;
  }

  for (const ev of visibleEvents.slice(-60)) {
    const row = document.createElement('div');
    row.className = 'ctx-radar-row';
    row.setAttribute('tabindex', '0');
    row.setAttribute('role', 'button');
    const top = document.createElement('div');
    top.className = 'ctx-radar-top';
    const left = document.createElement('span');
    left.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
    const dot = document.createElement('i');
    dot.className = 'key-seg-swatch';
    dot.style.background = EVENT_TYPE_COLORS[ev.type] || 'var(--ag-viz-tool-mid, #BF8128)';
    const tpSp = document.createElement('strong');
    tpSp.textContent = ev.type || 'event';
    left.appendChild(dot);
    left.appendChild(tpSp);
    if (ev.stepIndex != null) {
      const sPill = document.createElement('span');
      sPill.className = 'ctx-ov-meta-pill';
      sPill.textContent = `S${ev.stepIndex}`;
      left.appendChild(sPill);
    }
    const deltaEl = document.createElement('span');
    deltaEl.style.fontVariantNumeric = 'tabular-nums';
    if (ev.tokensSaved > 0) deltaEl.textContent = `-${short(ev.tokensSaved)}`;
    else if (ev.deltaTokens != null) deltaEl.textContent = `${ev.deltaTokens > 0 ? '+' : ''}${short(ev.deltaTokens)}`;
    else deltaEl.textContent = '—';
    top.appendChild(left);
    top.appendChild(deltaEl);

    const desc = document.createElement('div');
    desc.style.cssText = 'font-size:10.5px;color:var(--ctx-ck-subtext);margin-top:2px;';
    desc.textContent = ev.summary || ev.label || ev.detail || '—';

    row.appendChild(top);
    row.appendChild(desc);
    const triggerEventJump = () => {
      if (typeof jumpToStepOrTurn === 'function') {
        jumpToStepOrTurn({ stepIndex: ev.stepIndex, turnIndex: ev.turnIndex, callId: ev.callId });
      }
    };
    row.addEventListener('click', triggerEventJump);
    row.addEventListener('keydown', (keyEv) => {
      if (keyEv.key !== 'Enter' && keyEv.key !== ' ') return;
      keyEv.preventDefault?.();
      triggerEventJump();
    });
    listEl.appendChild(row);
  }
  if (savedScrollTop > 0) listEl.scrollTop = savedScrollTop;
}

function renderFileRadarWidget(tl) {
  const countEl = el('ctx-file-radar-count');
  const filterWrap = el('ctx-file-radar-filters');
  const listEl = el('ctx-file-radar-list');
  if (!listEl) return;

  const opFilter = state.radarOpFilter || 'all';
  const query = String(state.radarSearchQuery || '').trim().toLowerCase();
  if (filterWrap) {
    for (const b of Array.from(filterWrap.querySelectorAll?.('[data-radar-op]') || [])) {
      const act = b.getAttribute('data-radar-op') === opFilter;
      b.classList?.toggle?.('active', act);
      b.setAttribute?.('aria-pressed', act ? 'true' : 'false');
    }
  }

  const allFiles = Array.isArray(tl?.fileActivities) ? tl.fileActivities : [];
  const filesDataSig = buildAuditFilesSig(allFiles);
  const radarFilterKey = `${opFilter}|${query}|${filesDataSig}`;
  const radarRenderSig = `${getAuditLangTag()}|${state.radarExpandedPath || ''}|${radarFilterKey}`;
  if (AUDIT_WIDGET_CACHE.radarSig === radarRenderSig && listEl.children?.length > 0) {
    AUDIT_WIDGET_CACHE.stats.radarSkips += 1;
    return;
  }
  const savedScrollTop = Number(listEl.scrollTop || 0);
  AUDIT_WIDGET_CACHE.radarSig = radarRenderSig;

  let visible = AUDIT_WIDGET_CACHE.radarVisible;
  if (AUDIT_WIDGET_CACHE.radarFilterSig !== radarFilterKey) {
    visible = allFiles.filter(f => {
      if (!f) return false;
      if (opFilter === 'read' && !(f.readCount > 0)) return false;
      if (opFilter === 'write' && !(f.writeCount > 0)) return false;
      if (opFilter === 'search' && !(f.searchCount > 0)) return false;
      if (opFilter === 'image' && !(f.imageCount > 0)) return false;
      if (!query) return true;
      return `${f.path || ''} ${f.basename || ''}`.toLowerCase().includes(query);
    });
    AUDIT_WIDGET_CACHE.radarFilterSig = radarFilterKey;
    AUDIT_WIDGET_CACHE.radarVisible = visible;
  }

  if (countEl) countEl.textContent = String(visible.length);

  listEl.replaceChildren();
  if (!visible.length) {
    const em = document.createElement('div');
    em.className = 'timeline-turn-meta';
    em.textContent = t('session.radar.empty');
    listEl.appendChild(em);
    return;
  }

  for (const f of visible.slice(0, 80)) {
    const isExp = state.radarExpandedPath === f.path;
    const row = document.createElement('div');
    row.className = 'ctx-radar-row';
    row.setAttribute('tabindex', '0');
    row.setAttribute('role', 'button');
    row.setAttribute('aria-expanded', isExp ? 'true' : 'false');
    if (f.path && typeof f.path === 'string' && f.path.trim()) {
      row.setAttribute('data-ag-file-path', f.path.trim());
    }
    const top = document.createElement('div');
    top.className = 'ctx-radar-top';

    const left = document.createElement('span');
    left.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:450;';
    left.textContent = f.basename || f.path;
    left.title = f.path || '';

    const right = document.createElement('span');
    right.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-shrink:0;';
    if (f.addedLines > 0) {
      const aSp = document.createElement('span');
      aSp.className = 'ctx-diff-add';
      aSp.textContent = `+${f.addedLines}`;
      right.appendChild(aSp);
    }
    if (f.removedLines > 0) {
      const dSp = document.createElement('span');
      dSp.className = 'ctx-diff-del';
      dSp.textContent = `-${f.removedLines}`;
      right.appendChild(dSp);
    }
    const cntPill = document.createElement('span');
    cntPill.className = 'ctx-ov-meta-pill';
    cntPill.textContent = `${f.totalCount || 1}x`;
    right.appendChild(cntPill);

    top.appendChild(left);
    top.appendChild(right);
    row.appendChild(top);

    const pathSub = document.createElement('div');
    pathSub.style.cssText = 'font-size:10px;color:var(--ctx-ck-subtext);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;';
    pathSub.textContent = f.path || '';
    row.appendChild(pathSub);

    if (isExp && Array.isArray(f.operations) && f.operations.length) {
      const opWrap = document.createElement('div');
      opWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;padding-top:5px;border-top:1px dashed var(--ctx-ck-border);';
      for (const op of f.operations) {
        const opBtn = document.createElement('button');
        opBtn.type = 'button';
        opBtn.className = 'ctx-mini-link-btn';
        opBtn.textContent = `S${op.stepIndex ?? '?'} · ${op.kind} · ${op.toolName}`;
        opBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (op.stepIndex != null && typeof jumpToStepOrTurn === 'function') {
            jumpToStepOrTurn({ stepIndex: op.stepIndex });
            if (typeof revealAndScrollToCockpitWidget === 'function') {
              revealAndScrollToCockpitWidget('context-inspector', { flash: true });
            }
          }
        });
        opWrap.appendChild(opBtn);
      }
      row.appendChild(opWrap);
    }

    const toggleRadarRow = (ev) => {
      if (ev?.target?.closest?.('button, a, .ctx-mini-link-btn, pre')) return;
      try {
        const sel = typeof window !== 'undefined' && typeof window.getSelection === 'function'
          ? String(window.getSelection()?.toString?.() || '').trim()
          : '';
        if (sel) return;
      } catch { }
      state.radarExpandedPath = isExp ? null : f.path;
      renderFileRadarWidget(tl);
    };
    row.addEventListener('click', toggleRadarRow);
    row.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev?.target?.closest?.('button, a, .ctx-mini-link-btn, pre')) return;
      ev.preventDefault?.();
      toggleRadarRow(ev);
    });
    listEl.appendChild(row);
  }
  if (savedScrollTop > 0) listEl.scrollTop = savedScrollTop;
}

function renderCommandAuditWidget(tl) {
  const countEl = el('ctx-cmd-audit-count');
  const statsEl = el('ctx-cmd-audit-stats');
  const progsEl = el('ctx-cmd-audit-programs');
  const clearBtn = el('btn-cmd-prog-clear');
  const filtersWrap = el('ctx-cmd-audit-filters');
  const listEl = el('ctx-cmd-audit-list');
  if (!listEl || !statsEl || !progsEl) return;

  const summary = tl?.commandSummary || { totalCount: 0, failedCount: 0, slowCount: 0, backgroundCount: 0, topPrograms: [] };
  const commands = Array.isArray(tl?.commandExecutions) ? tl.commandExecutions : [];
  const statusFilter = state.cmdAuditFilter || 'all';
  const query = String(state.cmdAuditQuery || '').trim().toLowerCase();
  const progFilter = state.cmdAuditProgramFilter || null;

  const cmdDataSig = buildAuditCommandsSig(commands, summary);
  const cmdFilterKey = `${statusFilter}|${query}|${progFilter || ''}|${cmdDataSig}`;
  const cmdRenderSig = `${getAuditLangTag()}|${state.cmdAuditExpandedId || ''}|${cmdFilterKey}`;
  if (AUDIT_WIDGET_CACHE.cmdSig === cmdRenderSig && listEl.children?.length > 0) {
    AUDIT_WIDGET_CACHE.stats.cmdSkips += 1;
    return;
  }
  const savedScrollTop = Number(listEl.scrollTop || 0);
  AUDIT_WIDGET_CACHE.cmdSig = cmdRenderSig;

  if (countEl) countEl.textContent = String(commands.length);
  if (clearBtn) clearBtn.hidden = !progFilter;

  if (filtersWrap) {
    for (const b of Array.from(filtersWrap.querySelectorAll?.('[data-cmd-filter]') || [])) {
      const act = b.getAttribute('data-cmd-filter') === statusFilter;
      b.classList?.toggle?.('active', act);
      b.setAttribute?.('aria-pressed', act ? 'true' : 'false');
    }
  }

  statsEl.replaceChildren();
  const statPairs = [
    [t('session.cmdAudit.totalLabel'), summary.totalCount || commands.length],
    [t('session.cmdAudit.failedLabel'), summary.failedCount || 0],
    [t('session.cmdAudit.slowLabel'), summary.slowCount || 0],
    [t('session.cmdAudit.bgLabel'), summary.backgroundCount || 0]
  ];
  for (const [lbl, val] of statPairs) {
    const box = document.createElement('div');
    box.className = 'ctx-cmd-stat-box';
    box.textContent = `${lbl} · ${val}`;
    statsEl.appendChild(box);
  }

  progsEl.replaceChildren();
  const topProgs = Array.isArray(summary.topPrograms) ? summary.topPrograms : [];
  const maxProg = Math.max(1, ...topProgs.map(p => Number(p.count || 0)));
  for (const p of topProgs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ctx-cmd-prog-row${progFilter === p.program ? ' is-active' : ''}`;
    btn.setAttribute('data-cmd-prog', p.program);
    const nameSp = document.createElement('span');
    nameSp.style.cssText = 'min-width:48px;font-weight:450;white-space:nowrap;';
    nameSp.textContent = p.program;
    const bar = document.createElement('span');
    bar.className = 'ctx-cmd-prog-bar';
    const fill = document.createElement('span');
    fill.className = 'ctx-cmd-prog-fill';
    fill.style.display = 'block';
    fill.style.width = `${Math.max(8, (Number(p.count || 0) / maxProg) * 100).toFixed(1)}%`;
    bar.appendChild(fill);
    const cntSp = document.createElement('span');
    cntSp.textContent = String(p.count || 0);
    btn.appendChild(nameSp);
    btn.appendChild(bar);
    btn.appendChild(cntSp);
    btn.addEventListener('click', () => {
      state.cmdAuditProgramFilter = progFilter === p.program ? null : p.program;
      renderCommandAuditWidget(tl);
    });
    progsEl.appendChild(btn);
  }

  let visibleCmds = AUDIT_WIDGET_CACHE.cmdVisible;
  if (AUDIT_WIDGET_CACHE.cmdFilterSig !== cmdFilterKey) {
    visibleCmds = commands.filter(c => {
      if (!c) return false;
      if (progFilter && c.program !== progFilter) return false;
      if (statusFilter === 'failed' && c.status !== 'failed') return false;
      if (statusFilter === 'slow' && !c.isSlow) return false;
      if (statusFilter === 'bg' && !c.isBackground) return false;
      if (!query) return true;
      return `${c.command || ''} ${c.program || ''} ${c.summary || ''}`.toLowerCase().includes(query);
    });
    AUDIT_WIDGET_CACHE.cmdFilterSig = cmdFilterKey;
    AUDIT_WIDGET_CACHE.cmdVisible = visibleCmds;
  }

  listEl.replaceChildren();
  if (!visibleCmds.length) {
    const em = document.createElement('div');
    em.className = 'timeline-turn-meta';
    em.textContent = t('session.cmdAudit.empty');
    listEl.appendChild(em);
    return;
  }

  for (const cmd of visibleCmds.slice(-80)) {
    const isExp = state.cmdAuditExpandedId === cmd.id;
    const row = document.createElement('div');
    row.className = 'ctx-cmd-row';
    row.setAttribute('tabindex', '0');
    row.setAttribute('role', 'button');
    row.setAttribute('aria-expanded', isExp ? 'true' : 'false');
    const top = document.createElement('div');
    top.className = 'ctx-cmd-top';

    const left = document.createElement('span');
    left.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:10.5px;';
    left.textContent = cmd.command || cmd.program || 'cmd';
    left.title = cmd.command || '';

    const right = document.createElement('span');
    right.style.cssText = 'display:inline-flex;align-items:center;gap:5px;flex-shrink:0;font-size:10px;';
    if (cmd.exitCode != null) {
      const ec = document.createElement('span');
      ec.className = 'ctx-ov-meta-pill';
      if (Number(cmd.exitCode) !== 0) ec.style.color = 'var(--ag-viz-status-error, #C53030)';
      ec.textContent = `exit ${cmd.exitCode}`;
      right.appendChild(ec);
    }
    if (cmd.durationSec != null) {
      const dur = document.createElement('span');
      dur.style.color = 'var(--ctx-ck-subtext)';
      dur.textContent = `${cmd.durationSec}s`;
      right.appendChild(dur);
    }

    top.appendChild(left);
    top.appendChild(right);
    row.appendChild(top);

    if (isExp && cmd.outputPreview) {
      const pre = document.createElement('pre');
      pre.className = 'ctx-comp-preview-code';
      pre.style.marginTop = '6px';
      pre.textContent = cmd.outputPreview;
      pre.addEventListener('click', (ev) => { ev?.stopPropagation?.(); });
      row.appendChild(pre);
    }

    const toggleCmdRow = (ev) => {
      if (ev?.target?.closest?.('button, a, .ctx-mini-link-btn, pre')) return;
      try {
        const sel = typeof window !== 'undefined' && typeof window.getSelection === 'function'
          ? String(window.getSelection()?.toString?.() || '').trim()
          : '';
        if (sel) return;
      } catch { }
      state.cmdAuditExpandedId = isExp ? null : cmd.id;
      renderCommandAuditWidget(tl);
    };
    row.addEventListener('click', toggleCmdRow);
    row.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev?.target?.closest?.('button, a, .ctx-mini-link-btn, pre')) return;
      ev.preventDefault?.();
      toggleCmdRow(ev);
    });
    listEl.appendChild(row);
  }
  if (savedScrollTop > 0) listEl.scrollTop = savedScrollTop;
}

function renderAuditWidgetsSection(tl, breakdown, activeCall) {
  renderKpiLinkagePills(tl, breakdown);
  renderTokenBreakdownWidget(tl, activeCall);
  renderContextEventsWidget(tl);
  renderFileRadarWidget(tl);
  renderCommandAuditWidget(tl);
}

function isAuditSecondClickToggleEnabled() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('ag_second_click_toggle_dismiss_enabled') === 'false') {
      return false;
    }
  } catch { }
  return true;
}

function initAuditWidgetsControls() {
  const getTl = () => (typeof resolveTrendTimelineSource === 'function' ? resolveTrendTimelineSource() : state.sessionTimeline);

  const radarFilters = el('ctx-file-radar-filters');
  if (radarFilters && !radarFilters._auditBound) {
    radarFilters._auditBound = true;
    radarFilters.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-radar-op]');
      if (!btn) return;
      const nextOp = btn.getAttribute('data-radar-op') || 'all';
      state.radarOpFilter = (isAuditSecondClickToggleEnabled() && nextOp !== 'all' && state.radarOpFilter === nextOp) ? 'all' : nextOp;
      renderFileRadarWidget(getTl());
    });
  }

  const radarInp = el('inp-file-radar-search');
  if (radarInp && !radarInp._auditBound) {
    radarInp._auditBound = true;
    let radarDebounceTimer = null;
    radarInp.addEventListener('input', () => {
      const val = radarInp.value || '';
      state.radarSearchQuery = val;
      if (radarDebounceTimer) clearTimeout(radarDebounceTimer);
      if (!val.trim()) {
        radarDebounceTimer = null;
        renderFileRadarWidget(getTl());
        return;
      }
      radarDebounceTimer = setTimeout(() => {
        radarDebounceTimer = null;
        renderFileRadarWidget(getTl());
      }, 90);
    });
  }

  const clearProgBtn = el('btn-cmd-prog-clear');
  if (clearProgBtn && !clearProgBtn._auditBound) {
    clearProgBtn._auditBound = true;
    clearProgBtn.addEventListener('click', () => {
      state.cmdAuditProgramFilter = null;
      renderCommandAuditWidget(getTl());
    });
  }

  const cmdFilters = el('ctx-cmd-audit-filters');
  if (cmdFilters && !cmdFilters._auditBound) {
    cmdFilters._auditBound = true;
    cmdFilters.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-cmd-filter]');
      if (!btn) return;
      const nextFilter = btn.getAttribute('data-cmd-filter') || 'all';
      state.cmdAuditFilter = (isAuditSecondClickToggleEnabled() && nextFilter !== 'all' && state.cmdAuditFilter === nextFilter) ? 'all' : nextFilter;
      renderCommandAuditWidget(getTl());
    });
  }

  const cmdInp = el('inp-cmd-audit-search');
  if (cmdInp && !cmdInp._auditBound) {
    cmdInp._auditBound = true;
    let cmdDebounceTimer = null;
    cmdInp.addEventListener('input', () => {
      const val = cmdInp.value || '';
      state.cmdAuditQuery = val;
      if (cmdDebounceTimer) clearTimeout(cmdDebounceTimer);
      if (!val.trim()) {
        cmdDebounceTimer = null;
        renderCommandAuditWidget(getTl());
        return;
      }
      cmdDebounceTimer = setTimeout(() => {
        cmdDebounceTimer = null;
        renderCommandAuditWidget(getTl());
      }, 90);
    });
  }
}
