const CSI_MOTION_CSS = [
  '.csi-archive-card {',
  '  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;',
  '  will-change: transform, opacity;',
  '}',
  '.csi-archive-card:active {',
  '  transform: translate3d(0, 0, 0) scale(0.985);',
  '}',
  '.csi-archive-detail {',
  '  opacity: 0;',
  '  transform: translate3d(0, -4px, 0);',
  '  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;',
  '  will-change: transform, opacity;',
  '}',
  '.csi-archive-card.is-expanded .csi-archive-detail {',
  '  opacity: 1;',
  '  transform: translate3d(0, 0, 0);',
  '}',
  '#cross-session-insights-section .tl-filter-chip,',
  '#cross-session-insights-section [data-csi-sort],',
  '#cross-session-insights-section #btn-csi-clear-date,',
  '#cross-session-insights-section .csi-pool-switch-btn,',
  '#cross-session-insights-section .csi-refresh-btn {',
  '  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease;',
  '  will-change: transform, opacity;',
  '}',
  '#cross-session-insights-section .tl-filter-chip:active,',
  '#cross-session-insights-section [data-csi-sort]:active,',
  '#cross-session-insights-section #btn-csi-clear-date:active,',
  '#cross-session-insights-section .csi-pool-switch-btn:active,',
  '#cross-session-insights-section .csi-refresh-btn:active {',
  '  transform: translate3d(0, 0, 0) scale(0.96);',
  '}',
  '@media (prefers-reduced-motion: reduce) {',
  '  .csi-archive-card,',
  '  .csi-archive-detail,',
  '  #cross-session-insights-section .tl-filter-chip,',
  '  #cross-session-insights-section [data-csi-sort],',
  '  #cross-session-insights-section #btn-csi-clear-date,',
  '  #cross-session-insights-section .csi-pool-switch-btn,',
  '  #cross-session-insights-section .csi-refresh-btn {',
  '    transition: none !important;',
  '    animation: none !important;',
  '    transform: none !important;',
  '  }',
  '}'
].join('\n');

function csiSafeNonNeg(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const CSI_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let _csiMemoSourceSig = '';
let _csiMemoData = null;
let _csiPendingHiddenRender = false;
let _csiLastRenderSig = '';
const _csiStats = {
  memoHits: 0,
  memoMisses: 0,
  renderApplies: 0,
  renderSkips: 0,
  hiddenSkips: 0,
  wakeFlushes: 0
};

const CSI_OFFSCREEN_MINIMIZED_COORD = -30000;

function resolveCsiHostWindow(targetDoc, explicitWin) {
  if (explicitWin && typeof explicitWin === 'object') return explicitWin;
  if (targetDoc && targetDoc.defaultView && typeof targetDoc.defaultView === 'object') {
    return targetDoc.defaultView;
  }
  return typeof window !== 'undefined' ? window : null;
}

function isCsiWindowOffscreenMinimized(winRef) {
  if (!winRef || typeof winRef !== 'object') return false;
  const sx = Number(winRef.screenX);
  const sy = Number(winRef.screenY);
  if ((Number.isFinite(sx) && sx <= CSI_OFFSCREEN_MINIMIZED_COORD) || (Number.isFinite(sy) && sy <= CSI_OFFSCREEN_MINIMIZED_COORD)) {
    return true;
  }
  const sl = Number(winRef.screenLeft);
  const st = Number(winRef.screenTop);
  if ((Number.isFinite(sl) && sl <= CSI_OFFSCREEN_MINIMIZED_COORD) || (Number.isFinite(st) && st <= CSI_OFFSCREEN_MINIMIZED_COORD)) {
    return true;
  }
  return false;
}

function isCsiDocumentHidden(doc, win) {
  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  const targetWin = resolveCsiHostWindow(targetDoc, win);
  try {
    if (targetDoc) {
      if (targetDoc.hidden === true) return true;
      if (typeof targetDoc.visibilityState === 'string' && targetDoc.visibilityState === 'hidden') {
        return true;
      }
    }
    if (isCsiWindowOffscreenMinimized(targetWin)) return true;
    return false;
  } catch {
    return false;
  }
}

function flushPendingCsiWakeRender(targetDoc, targetWin) {
  if (!isCsiDocumentHidden(targetDoc, targetWin) && _csiPendingHiddenRender) {
    _csiPendingHiddenRender = false;
    _csiStats.wakeFlushes += 1;
    renderCrossSessionInsightsSection();
  }
}

function ensureCsiVisibilityWakeListener(doc, win) {
  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  const targetWin = resolveCsiHostWindow(targetDoc, win);
  if (targetDoc && !targetDoc.__agCsiVisWakeBound && typeof targetDoc.addEventListener === 'function') {
    targetDoc.__agCsiVisWakeBound = true;
    targetDoc.addEventListener('visibilitychange', () => {
      flushPendingCsiWakeRender(targetDoc, resolveCsiHostWindow(targetDoc, win));
    });
  }
  if (targetWin && !targetWin.__agCsiFocusWakeBound && typeof targetWin.addEventListener === 'function') {
    targetWin.__agCsiFocusWakeBound = true;
    targetWin.addEventListener('focus', () => {
      flushPendingCsiWakeRender(targetDoc, targetWin);
    });
  }
}

function aggregateCsiArchivedSessionsByDate(sessionArchives) {
  const counts = Object.create(null);
  if (!Array.isArray(sessionArchives) || sessionArchives.length === 0) return counts;
  const seenIdsByDate = Object.create(null);
  for (let i = 0; i < sessionArchives.length; i += 1) {
    const sa = sessionArchives[i];
    if (!sa || typeof sa !== 'object') continue;
    const dk = typeof sa.date === 'string' ? sa.date.trim() : '';
    if (!CSI_ISO_DATE_RE.test(dk)) continue;
    const cid = typeof sa.cascadeId === 'string' ? sa.cascadeId.trim() : '';
    if (cid) {
      let seen = seenIdsByDate[dk];
      if (!seen) {
        seen = new Set();
        seenIdsByDate[dk] = seen;
      }
      if (seen.has(cid)) continue;
      seen.add(cid);
    }
    counts[dk] = (counts[dk] || 0) + 1;
  }
  return counts;
}

function summarizeCsiRankSourceSig(list, kind, selectedDate = '') {
  if (!Array.isArray(list) || list.length === 0) return '0';
  let totalCount = 0;
  let topName = '';
  let topCount = -1;
  const headParts = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const name = kind === 'cmd'
      ? String(item?.program || item?.command || item?.name || 'cmd')
      : String(item?.name || 'item');
    const cnt = selectedDate
      ? csiSafeNonNeg(item?.byDate?.[selectedDate] || 0)
      : csiSafeNonNeg(item?.count || 0);
    totalCount += cnt;
    if (cnt > topCount) {
      topCount = cnt;
      topName = name;
    }
    if (i < 10) {
      headParts.push(`${name}:${cnt}`);
    }
  }
  return `${list.length},${topName}:${Math.max(0, topCount)},${totalCount},${headParts.join(',')}`;
}

function buildCsiSourceSignature(explicitTokenData) {
  const td = explicitTokenData !== undefined
    ? explicitTokenData
    : (typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' ? ANTIGRAVITY_TOKEN_DATA : null);
  if (!td || typeof td !== 'object') return 'empty';
  const rawCsi = td.crossSessionInsights || null;
  const rawDaily = (rawCsi && rawCsi.dailyInsights && typeof rawCsi.dailyInsights === 'object')
    ? rawCsi.dailyInsights
    : {};
  const fallbackDaily = (td.dailyMap && typeof td.dailyMap === 'object') ? td.dailyMap : {};

  let dailyCount = 0;
  let dailyTokens = 0;
  let dailyCost = 0;
  let dailyCalls = 0;
  let dailySessions = 0;
  let minDate = '';
  let maxDate = '';
  let maxDateTokens = 0;

  const dailyKeys = Object.keys(rawDaily);
  for (let i = 0; i < dailyKeys.length; i += 1) {
    const dk = dailyKeys[i];
    if (!CSI_ISO_DATE_RE.test(dk)) continue;
    const rec = rawDaily[dk];
    if (!rec) continue;
    dailyCount += 1;
    const tok = csiSafeNonNeg(rec.tokens || 0);
    dailyTokens += tok;
    dailyCost += csiSafeNonNeg(rec.costUSD || 0);
    dailyCalls += csiSafeNonNeg(rec.calls || 0);
    dailySessions += csiSafeNonNeg(rec.sessions || 0);
    if (!minDate || dk < minDate) minDate = dk;
    if (!maxDate || dk >= maxDate) {
      maxDate = dk;
      maxDateTokens = tok;
    }
  }

  let fbCount = 0;
  let fbTokens = 0;
  let fbCalls = 0;
  const fbKeys = Object.keys(fallbackDaily);
  for (let i = 0; i < fbKeys.length; i += 1) {
    const dk = fbKeys[i];
    if (!CSI_ISO_DATE_RE.test(dk) || rawDaily[dk]) continue;
    const rec = fallbackDaily[dk];
    if (!rec) continue;
    fbCount += 1;
    const tok = csiSafeNonNeg(rec.total || 0);
    fbTokens += tok;
    fbCalls += csiSafeNonNeg(rec.steps || 0);
    if (!minDate || dk < minDate) minDate = dk;
    if (!maxDate || dk >= maxDate) {
      maxDate = dk;
      maxDateTokens = tok;
    }
  }

  const toolsSig = summarizeCsiRankSourceSig(rawCsi?.topTools, 'tool');
  const cmdsSig = summarizeCsiRankSourceSig(rawCsi?.topCommands, 'cmd');
  const skillsSig = summarizeCsiRankSourceSig(rawCsi?.topSkills, 'skill');

  const archives = Array.isArray(rawCsi?.sessionArchives) ? rawCsi.sessionArchives : [];
  let archTokSum = 0;
  let archCostSum = 0;
  let archCallsSum = 0;
  let archMaxUpd = 0;
  let topArchId = '';
  let topArchTok = -1;
  let archDateHash = 2166136261 >>> 0;
  for (let i = 0; i < archives.length; i += 1) {
    const sa = archives[i];
    if (!sa) continue;
    const tok = csiSafeNonNeg(sa.totalTokens || 0);
    const cost = csiSafeNonNeg(sa.costUSD || 0);
    const calls = csiSafeNonNeg(sa.callCount || 0);
    const upd = csiSafeNonNeg(sa.updatedAt || 0);
    archTokSum += tok;
    archCostSum += cost;
    archCallsSum += calls;
    if (upd > archMaxUpd) archMaxUpd = upd;
    if (tok > topArchTok) {
      topArchTok = tok;
      topArchId = String(sa.cascadeId || sa.title || '');
    }
    const ds = `${sa.date || ''}:${sa.cascadeId || i}`;
    for (let j = 0; j < ds.length; j += 1) {
      archDateHash ^= ds.charCodeAt(j);
      archDateHash = Math.imul(archDateHash, 16777619) >>> 0;
    }
  }
  const firstArch = archives[0];
  const lastArch = archives.length > 1 ? archives[archives.length - 1] : firstArch;
  const firstArchSig = firstArch
    ? `${firstArch.cascadeId || ''}:${firstArch.date || ''}:${firstArch.totalTokens || 0}:${firstArch.cacheReadPct ?? 0}:${firstArch.workspaceTag || ''}`
    : '';
  const lastArchSig = lastArch
    ? `${lastArch.cascadeId || ''}:${lastArch.date || ''}:${lastArch.totalTokens || 0}:${lastArch.updatedAt || 0}`
    : '';

  const totalDates = dailyCount + fbCount;
  const totalTokens = dailyTokens + fbTokens;
  return [
    `d:${totalDates},${dailyCount},${fbCount},${minDate},${maxDate}:${maxDateTokens}`,
    `tok:${totalTokens},${dailyCost.toFixed(4)},${dailyCalls + fbCalls},${dailySessions}`,
    `t:${toolsSig}`,
    `c:${cmdsSig}`,
    `s:${skillsSig}`,
    `a:${archives.length},${topArchId}:${Math.max(0, topArchTok)},${archTokSum},${archCostSum.toFixed(4)},${archCallsSum},${archMaxUpd},${archDateHash.toString(36)},${firstArchSig},${lastArchSig}`
  ].join('|');
}

function resolveCsiCurrentLang(doc) {
  const panelLang = typeof currentPanelLanguage !== 'undefined' ? String(currentPanelLanguage || '') : '';
  const stateLang = (typeof state !== 'undefined' && state && state.lang) ? String(state.lang) : '';
  const docLang = doc?.documentElement?.getAttribute?.('lang') || doc?.documentElement?.lang || '';
  const copyProbe = typeof t === 'function'
    ? `${t('tokens.insights.empty')}|${t('tokens.insights.allWorkspaces')}|${t('common.callsUnit')}`
    : '';
  return `${panelLang}|${stateLang}|${docLang}|${copyProbe}`;
}

function resolveCsiCurrentTheme(sec, doc) {
  let resolved = '';
  if (typeof resolveTheme === 'function') {
    try { resolved = String(resolveTheme() || ''); } catch { }
  }
  const stateTheme = (typeof state !== 'undefined' && state)
    ? String(state.theme || state.resolvedTheme || '')
    : '';
  const secTheme = sec?.getAttribute?.('data-theme') || sec?.getAttribute?.('data-surface-tone') || '';
  const docTheme = doc?.documentElement?.getAttribute?.('data-theme')
    || doc?.body?.getAttribute?.('data-theme')
    || '';
  return `${resolved}|${stateTheme}|${secTheme}|${docTheme || 'dark'}`;
}

function buildCsiRenderSignature(opts = {}) {
  const sec = opts.sec || (typeof el === 'function' ? el('cross-session-insights-section') : null);
  const doc = opts.doc || sec?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const td = opts.tokenData !== undefined
    ? opts.tokenData
    : (typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' ? ANTIGRAVITY_TOKEN_DATA : null);
  const sourceSig = opts.sourceSig || buildCsiSourceSignature(td);
  const selDate = (typeof state !== 'undefined' && state?.csiSelectedDate) ? String(state.csiSelectedDate) : '';
  const sortBy = (typeof state !== 'undefined' && state?.csiSortBy) ? String(state.csiSortBy) : 'recent';
  const wsFilter = (typeof state !== 'undefined' && state?.csiWorkspaceFilter) ? String(state.csiWorkspaceFilter) : 'all';
  const query = String((typeof state !== 'undefined' && state?.csiSearchQuery) || '').trim().toLowerCase();
  const rawCsi = td?.crossSessionInsights || null;
  const dateSliceSig = selDate
    ? `${summarizeCsiRankSourceSig(rawCsi?.topTools, 'tool', selDate)};${summarizeCsiRankSourceSig(rawCsi?.topCommands, 'cmd', selDate)};${summarizeCsiRankSourceSig(rawCsi?.topSkills, 'skill', selDate)}`
    : '';
  const langSig = resolveCsiCurrentLang(doc);
  const themeSig = resolveCsiCurrentTheme(sec, doc);
  return `${sourceSig}||sel:${selDate}||ds:${dateSliceSig}||sort:${sortBy}||ws:${wsFilter}||q:${query}||lang:${langSig}||theme:${themeSig}`;
}

function getCsiPerfStats() {
  return {
    memoHits: _csiStats.memoHits,
    memoMisses: _csiStats.memoMisses,
    renderApplies: _csiStats.renderApplies,
    renderSkips: _csiStats.renderSkips,
    hiddenSkips: _csiStats.hiddenSkips,
    wakeFlushes: _csiStats.wakeFlushes,
    pendingHiddenRender: _csiPendingHiddenRender,
    lastSourceSig: _csiMemoSourceSig,
    lastRenderSig: _csiLastRenderSig
  };
}

function clearCsiPerfCache() {
  _csiMemoSourceSig = '';
  _csiMemoData = null;
  _csiPendingHiddenRender = false;
  _csiLastRenderSig = '';
  _csiStats.memoHits = 0;
  _csiStats.memoMisses = 0;
  _csiStats.renderApplies = 0;
  _csiStats.renderSkips = 0;
  _csiStats.hiddenSkips = 0;
  _csiStats.wakeFlushes = 0;
  if (typeof el === 'function') {
    const sec = el('cross-session-insights-section');
    if (sec) delete sec.__agCsiSectionSig;
  }
}

function ensureCsiMotionStyles(containerEl) {
  const doc = containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const rootNode = typeof containerEl?.getRootNode === 'function' ? containerEl.getRootNode() : null;
  const target = (rootNode && rootNode !== doc && typeof rootNode.appendChild === 'function')
    ? rootNode
    : (doc?.head || null);
  if (!target || typeof doc?.createElement !== 'function') return false;
  if (typeof target.querySelector === 'function' && target.querySelector('#ag-csi-motion-styles')) {
    return true;
  }
  if (target.__agCsiMotionStyleInjected) return true;
  const styleEl = doc.createElement('style');
  styleEl.id = 'ag-csi-motion-styles';
  styleEl.setAttribute?.('data-ag-csi-motion', 'true');
  styleEl.textContent = CSI_MOTION_CSS;
  target.appendChild(styleEl);
  target.__agCsiMotionStyleInjected = true;
  return true;
}

function handleHeatmapDaySelected(dateStr) {
  const clean = typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
    ? dateStr.trim()
    : null;
  if (!clean) return false;
  state.csiSelectedDate = state.csiSelectedDate === clean ? null : clean;
  if (typeof renderActiveHeatView === 'function') renderActiveHeatView(true);
  renderCrossSessionInsightsSection();
  return true;
}

function buildEffectiveCrossSessionInsights() {
  const rawTokenData = typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' ? ANTIGRAVITY_TOKEN_DATA : null;
  const sourceSig = buildCsiSourceSignature(rawTokenData);
  if (_csiMemoData && _csiMemoSourceSig === sourceSig) {
    _csiStats.memoHits += 1;
    return _csiMemoData;
  }
  _csiStats.memoMisses += 1;

  const rawCsi = rawTokenData?.crossSessionInsights || null;
  const rawDailyInsights = (rawCsi && rawCsi.dailyInsights && typeof rawCsi.dailyInsights === 'object')
    ? rawCsi.dailyInsights
    : {};
  const fallbackDailyMap = rawTokenData?.dailyMap || {};
  const sessionArchives = Array.isArray(rawCsi?.sessionArchives) ? rawCsi.sessionArchives : [];
  const archivedCountByDate = aggregateCsiArchivedSessionsByDate(sessionArchives);
  const mergedDaily = {};
  for (const [dk, dr] of Object.entries(rawDailyInsights)) {
    if (!dr || typeof dr !== 'object') continue;
    const archivedCountForDate = archivedCountByDate[dk] || 0;
    mergedDaily[dk] = {
      ...dr,
      sessions: Math.max(Number(dr.sessions) || 0, archivedCountForDate)
    };
  }
  for (const [dk, rec] of Object.entries(fallbackDailyMap)) {
    if (!CSI_ISO_DATE_RE.test(dk) || !rec) continue;
    const archivedCountForDate = archivedCountByDate[dk] || 0;
    if (!mergedDaily[dk]) {
      const rawIn = Number(rec.input || 0);
      const rawCw = Math.max(0, Number(rec.cacheWrite || rec.cacheCreation || rec.cacheCreationTokens || 0) || 0);
      const rawCache = Number(rec.cache || 0);
      const inp = rawIn + rawCw + rawCache;
      mergedDaily[dk] = {
        tokens: Number(rec.total || 0),
        input: rawIn,
        cacheWrite: rawCw,
        cache: rawCache,
        output: Number(rec.output || 0),
        costUSD: 0,
        calls: Number(rec.steps || 0),
        sessions: Math.max(Number(rec.sessions) || 0, archivedCountForDate),
        cacheReadPct: inp > 0 ? Math.round((rawCache / inp) * 1000) / 10 : 0
      };
    } else if ((Number(mergedDaily[dk].sessions) || 0) < archivedCountForDate) {
      mergedDaily[dk] = {
        ...mergedDaily[dk],
        sessions: archivedCountForDate
      };
    }
  }
  const normalized = {
    dailyInsights: mergedDaily,
    archivedSessionsByDate: archivedCountByDate,
    topTools: Array.isArray(rawCsi?.topTools) ? rawCsi.topTools : [],
    topCommands: Array.isArray(rawCsi?.topCommands) ? rawCsi.topCommands : [],
    topSkills: Array.isArray(rawCsi?.topSkills) ? rawCsi.topSkills : [],
    sessionArchives
  };
  _csiMemoSourceSig = sourceSig;
  _csiMemoData = normalized;
  return normalized;
}

function renderCsiRankBoard(containerEl, list, selectedDate, kind) {
  if (!containerEl) return;
  const rows = (Array.isArray(list) ? list : [])
    .map(item => {
      const count = selectedDate
        ? csiSafeNonNeg(item?.byDate?.[selectedDate] || 0)
        : csiSafeNonNeg(item?.count || 0);
      const name = kind === 'cmd' ? (item?.program || item?.command || item?.name || 'cmd') : (item?.name || 'item');
      return { name, count, raw: item };
    })
    .filter(r => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const emptyTxt = t('tokens.insights.empty');
  const boardSig = rows.length
    ? rows.map(r => `${r.name}:${r.count}`).join('|')
    : `__empty__:${emptyTxt}`;
  if (containerEl.__agCsiRankSig === boardSig) return;
  containerEl.__agCsiRankSig = boardSig;

  containerEl.replaceChildren();
  if (!rows.length) {
    const em = document.createElement('div');
    em.className = 'timeline-turn-meta';
    em.textContent = emptyTxt;
    containerEl.appendChild(em);
    return;
  }

  const maxCnt = Math.max(1, ...rows.map(r => r.count));
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'csi-board-row';
    const left = document.createElement('span');
    left.className = 'csi-board-name';
    left.style.cssText = 'min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    left.textContent = r.name;
    left.title = r.name;
    const barWrap = document.createElement('span');
    barWrap.className = 'ctx-cmd-prog-bar';
    barWrap.style.maxWidth = '64px';
    const barFill = document.createElement('span');
    barFill.className = 'ctx-cmd-prog-fill';
    barFill.style.display = 'block';
    barFill.style.width = `${Math.max(8, (r.count / maxCnt) * 100).toFixed(1)}%`;
    barWrap.appendChild(barFill);
    const valEl = document.createElement('strong');
    valEl.style.fontVariantNumeric = 'tabular-nums';
    valEl.textContent = String(r.count);
    row.appendChild(left);
    row.appendChild(barWrap);
    row.appendChild(valEl);
    containerEl.appendChild(row);
  }
}

function renderCsi7dChart(svg, dailyInsights, selectedDate) {
  if (!svg) return;
  const allDates = Object.keys(dailyInsights).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  let windowDates = [];
  if (allDates.length > 0) {
    if (selectedDate && allDates.includes(selectedDate)) {
      const idx = allDates.indexOf(selectedDate);
      const start = Math.max(0, Math.min(allDates.length - 7, idx - 3));
      windowDates = allDates.slice(start, start + 7);
    } else {
      windowDates = allDates.slice(-7);
    }
  }

  const width = 640;
  const height = 110;
  const padL = 36;
  const padR = 38;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  svg.setAttribute?.('viewBox', `0 0 ${width} ${height}`);

  const nodes = [];
  if (!windowDates.length) {
    const em = createSvgEl('text', {
      x: String(width / 2), y: String(height / 2),
      'text-anchor': 'middle', fill: 'var(--ag-text-muted, #8a8a94)', 'font-size': '11'
    });
    if (em) {
      em.textContent = t('tokens.insights.empty');
      nodes.push(em);
    }
    if (typeof svg.replaceChildren === 'function') svg.replaceChildren(...nodes);
    return;
  }

  const items = windowDates.map(dk => ({
    date: dk,
    tokens: csiSafeNonNeg(dailyInsights[dk]?.tokens || 0),
    costUSD: csiSafeNonNeg(dailyInsights[dk]?.costUSD || 0)
  }));
  const chartSig = `${selectedDate || ''}|${items.map(i => `${i.date}:${i.tokens}:${i.costUSD.toFixed(4)}`).join('|')}`;
  if (svg.__agCsi7dSig === chartSig) return;
  svg.__agCsi7dSig = chartSig;

  const maxTok = Math.max(1000, ...items.map(i => i.tokens));
  const maxCost = Math.max(0.01, ...items.map(i => i.costUSD));
  const slotW = plotW / Math.max(1, items.length);
  const subBarW = Math.max(6, Math.min(18, slotW * 0.28));

  [0, 1].forEach(r => {
    const y = padT + plotH * (1 - r);
    const gl = createSvgEl('line', {
      x1: padL, y1: y.toFixed(1), x2: width - padR, y2: y.toFixed(1),
      stroke: 'rgba(148,163,184,0.18)', 'stroke-width': '1'
    });
    if (gl) nodes.push(gl);
    if (r === 1) {
      const lt = createSvgEl('text', {
        x: padL - 4, y: (y + 3).toFixed(1), 'text-anchor': 'end',
        fill: '#10B981', 'font-size': '8.5'
      });
      if (lt) { lt.textContent = short(maxTok); nodes.push(lt); }
      const rt = createSvgEl('text', {
        x: width - padR + 4, y: (y + 3).toFixed(1), 'text-anchor': 'start',
        fill: 'var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #3274f6)))', 'font-size': '8.5'
      });
      if (rt) { rt.textContent = `$${maxCost.toFixed(2)}`; nodes.push(rt); }
    }
  });

  items.forEach((it, idx) => {
    const cx = padL + (idx + 0.5) * slotW;
    const isSel = selectedDate === it.date;
    const tokH = Math.max(2, (it.tokens / maxTok) * plotH);
    const costH = it.costUSD > 0 ? Math.max(2, (it.costUSD / maxCost) * plotH) : 0;

    const tokRect = createSvgEl('rect', {
      x: (cx - subBarW - 1.5).toFixed(1),
      y: (padT + plotH - tokH).toFixed(1),
      width: subBarW.toFixed(1),
      height: tokH.toFixed(1),
      rx: '2',
      fill: '#10B981',
      stroke: isSel ? '#FFFFFF' : 'none',
      'stroke-width': isSel ? '1.2' : '0',
      style: 'cursor:pointer',
      'data-csi-day': it.date
    });
    const dayGroup = createSvgEl('g', {
      'data-ag-csi-day-group': it.date,
      tabindex: '0',
      role: 'button',
      'aria-label': `${it.date} · ${short(it.tokens)} tok · $${it.costUSD.toFixed(2)}`
    });
    if (!dayGroup) return;
    const dayTitle = createSvgEl('title');
    if (dayTitle) {
      dayTitle.textContent = dayGroup.getAttribute('aria-label');
      dayGroup.appendChild(dayTitle);
    }
    const selectDay = () => handleHeatmapDaySelected(it.date);
    dayGroup.addEventListener?.('click', selectDay);
    dayGroup.addEventListener?.('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectDay();
      }
    });
    if (tokRect) dayGroup.appendChild(tokRect);

    if (costH > 0) {
      const costRect = createSvgEl('rect', {
        x: (cx + 1.5).toFixed(1),
        y: (padT + plotH - costH).toFixed(1),
        width: subBarW.toFixed(1),
        height: costH.toFixed(1),
        rx: '2',
        fill: 'var(--ag-host-accent, var(--primary, #3274f6))',
        stroke: isSel ? '#FFFFFF' : 'none',
        'stroke-width': isSel ? '1.2' : '0',
        style: 'cursor:pointer',
        'data-csi-day': it.date
      });
      if (costRect) dayGroup.appendChild(costRect);
    }
    nodes.push(dayGroup);

    const dLbl = createSvgEl('text', {
      x: cx.toFixed(1),
      y: String(height - 6),
      'text-anchor': 'middle',
      fill: isSel ? 'var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #3274f6)))' : 'var(--ag-text-muted, #8a8a94)',
      'font-size': '9',
      'font-weight': isSel ? '500' : '400'
    });
    if (dLbl) {
      dLbl.textContent = it.date.slice(5);
      nodes.push(dLbl);
    }
  });

  if (typeof svg.replaceChildren === 'function') svg.replaceChildren(...nodes);
  else {
    svg.innerHTML = '';
    nodes.forEach(n => svg.appendChild?.(n));
  }
}

function renderCrossSessionInsightsSection() {
  const sec = el('cross-session-insights-section');
  if (!sec) return false;
  const doc = sec.ownerDocument || (typeof document !== 'undefined' ? document : null);
  ensureCsiVisibilityWakeListener(doc);
  if (isCsiDocumentHidden(doc)) {
    _csiPendingHiddenRender = true;
    _csiStats.hiddenSkips += 1;
    return false;
  }
  _csiPendingHiddenRender = false;
  ensureCsiMotionStyles(sec);

  const rawTokenData = typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' ? ANTIGRAVITY_TOKEN_DATA : null;
  const sourceSig = buildCsiSourceSignature(rawTokenData);
  const renderSig = buildCsiRenderSignature({ sec, doc, tokenData: rawTokenData, sourceSig });
  if (sec.__agCsiSectionSig === renderSig) {
    _csiStats.renderSkips += 1;
    return false;
  }
  sec.__agCsiSectionSig = renderSig;
  _csiLastRenderSig = renderSig;
  _csiStats.renderApplies += 1;

  const datePill = el('csi-date-filter-pill');
  const clearBtn = el('btn-csi-clear-date');
  const summaryPills = el('csi-summary-pills');
  const chartSvg = el('csi-7d-chart-svg');
  const topToolsEl = el('csi-top-tools');
  const topCmdsEl = el('csi-top-commands');
  const topSkillsEl = el('csi-top-skills');
  const wsFiltersEl = el('csi-workspace-filters');
  const sortsEl = el('csi-archive-sorts');
  const archiveListEl = el('csi-archive-list');

  const data = buildEffectiveCrossSessionInsights();
  const selDate = state.csiSelectedDate || null;
  const wsFilter = state.csiWorkspaceFilter || 'all';
  const sortBy = state.csiSortBy || 'recent';
  const query = String(state.csiSearchQuery || '').trim().toLowerCase();

  if (datePill) {
    if (selDate) {
      datePill.hidden = false;
      const nextDateTxt = t('tokens.insights.filteredDate', { date: selDate });
      if (datePill.textContent !== nextDateTxt) datePill.textContent = nextDateTxt;
    } else {
      datePill.hidden = true;
      if (datePill.textContent !== '') datePill.textContent = '';
    }
  }
  if (clearBtn) clearBtn.hidden = !selDate;

  if (summaryPills) {
    let totalTok = 0;
    let totalCost = 0;
    let totalCalls = 0;
    let sessionsCount = 0;
    const archivedCountByDate = data.archivedSessionsByDate || aggregateCsiArchivedSessionsByDate(data.sessionArchives);
    if (selDate && data.dailyInsights[selDate]) {
      const dr = data.dailyInsights[selDate];
      const archivedCountForDate = archivedCountByDate[selDate] || 0;
      totalTok = Number(dr.tokens || 0);
      totalCost = Number(dr.costUSD || 0);
      totalCalls = Number(dr.calls || 0);
      sessionsCount = Math.max(Number(dr.sessions) || 0, archivedCountForDate);
    } else if (selDate) {
      const archivedCountForDate = archivedCountByDate[selDate] || 0;
      sessionsCount = archivedCountForDate;
      for (const sa of data.sessionArchives) {
        if (!sa || sa.date !== selDate) continue;
        totalTok += Number(sa.totalTokens || 0);
        totalCost += Number(sa.costUSD || 0);
        totalCalls += Number(sa.callCount || 0);
      }
    } else {
      const vals = Object.values(data.dailyInsights);
      for (const dr of vals) {
        totalTok += Number(dr?.tokens || 0);
        totalCost += Number(dr?.costUSD || 0);
        totalCalls += Number(dr?.calls || 0);
      }
      sessionsCount = data.sessionArchives.length;
    }
    const items = [
      t('csi.sessionsCount', { count: sessionsCount }),
      t('csi.requestsCount', { count: totalCalls }),
      `${short(totalTok)} tok`,
      ...(totalCost > 0 ? [`$${totalCost.toFixed(2)}`] : [])
    ];
    const summarySig = items.join('|');
    if (summaryPills.__agCsiSummarySig !== summarySig) {
      summaryPills.__agCsiSummarySig = summarySig;
      summaryPills.replaceChildren();
      for (const txt of items) {
        const sp = document.createElement('span');
        sp.className = 'ctx-ov-meta-pill';
        sp.textContent = txt;
        summaryPills.appendChild(sp);
      }
    }
  }

  renderCsi7dChart(chartSvg, data.dailyInsights, selDate);
  renderCsiRankBoard(topToolsEl, data.topTools, selDate, 'tool');
  renderCsiRankBoard(topCmdsEl, data.topCommands, selDate, 'cmd');
  renderCsiRankBoard(topSkillsEl, data.topSkills, selDate, 'skill');

  if (wsFiltersEl) {
    const workspaces = Array.from(new Set(data.sessionArchives.map(a => a.workspaceTag).filter(Boolean))).slice(0, 8);
    const tags = ['all', ...workspaces];
    const allWsLabel = t('tokens.insights.allWorkspaces');
    const wsSig = `${wsFilter}|${allWsLabel}|${tags.join(',')}`;
    if (wsFiltersEl.__agCsiWsSig !== wsSig) {
      wsFiltersEl.__agCsiWsSig = wsSig;
      wsFiltersEl.replaceChildren();
      for (const tag of tags) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isActive = wsFilter === tag;
        btn.className = `tl-filter-chip${isActive ? ' active' : ''}`;
        btn.setAttribute('data-csi-ws', tag);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        btn.textContent = tag === 'all' ? allWsLabel : tag;
        btn.addEventListener('click', () => {
          state.csiWorkspaceFilter = (tag !== 'all' && state.csiWorkspaceFilter === tag) ? 'all' : tag;
          renderCrossSessionInsightsSection();
        });
        wsFiltersEl.appendChild(btn);
      }
    }
  }

  if (sortsEl) {
    for (const b of Array.from(sortsEl.querySelectorAll?.('[data-csi-sort]') || [])) {
      const act = b.getAttribute('data-csi-sort') === sortBy;
      b.classList?.toggle?.('active', act);
      b.setAttribute?.('aria-pressed', act ? 'true' : 'false');
    }
  }

  if (archiveListEl) {
    if (!state.csiExpandedArchiveIds || !(state.csiExpandedArchiveIds instanceof Set)) {
      state.csiExpandedArchiveIds = new Set();
    }
    if (Array.isArray(archiveListEl.children)) {
      for (const child of archiveListEl.children) {
        const existingCid = child?.getAttribute?.('data-archive-cid');
        if (existingCid && child?.classList?.contains?.('is-expanded')) {
          state.csiExpandedArchiveIds.add(existingCid);
        }
      }
    }
    let archives = data.sessionArchives.filter(sa => {
      if (!sa) return false;
      if (selDate && sa.date !== selDate) return false;
      if (wsFilter !== 'all' && sa.workspaceTag !== wsFilter) return false;
      if (!query) return true;
      return `${sa.title || ''} ${sa.workspaceTag || ''} ${sa.modelLabel || ''} ${sa.cascadeId || ''}`.toLowerCase().includes(query);
    });

    if (sortBy === 'tokens') archives = archives.slice().sort((a, b) => (b.totalTokens || 0) - (a.totalTokens || 0));
    else if (sortBy === 'cost') archives = archives.slice().sort((a, b) => (b.costUSD || 0) - (a.costUSD || 0));
    else archives = archives.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const visibleArchives = archives.slice(0, 36);
    const cacheLbl = typeof t === 'function' ? t('common.cacheShort') : 'Cache';
    const callsLbl = typeof t === 'function' ? t('common.callsUnit') : 'calls';
    const emptyArchiveTxt = t('tokens.insights.empty');
    const buildArchiveListSig = () => (visibleArchives.length
      ? `${cacheLbl}|${callsLbl}|${visibleArchives.map(sa => `${sa.cascadeId || ''}:${sa.date || ''}:${sa.totalTokens || 0}:${sa.costUSD || 0}:${sa.callCount || 0}:${sa.cacheReadPct ?? 0}:${state.csiExpandedArchiveIds.has(sa.cascadeId || '') ? 1 : 0}`).join('|')}`
      : `__empty__:${emptyArchiveTxt}`);
    const archiveSig = buildArchiveListSig();
    if (archiveListEl.__agCsiArchiveSig === archiveSig) return true;
    archiveListEl.__agCsiArchiveSig = archiveSig;

    archiveListEl.replaceChildren();
    if (!visibleArchives.length) {
      const em = document.createElement('div');
      em.className = 'timeline-turn-meta';
      em.textContent = emptyArchiveTxt;
      archiveListEl.appendChild(em);
      return true;
    }

    for (const sa of visibleArchives) {
      const cid = sa.cascadeId || '';
      const isExpanded = Boolean(cid && state.csiExpandedArchiveIds.has(cid));
      const card = document.createElement('div');
      card.className = isExpanded ? 'csi-archive-card is-expanded' : 'csi-archive-card';
      card.setAttribute('data-archive-cid', cid);
      card.setAttribute('tabindex', '0');
      card.setAttribute('role', 'button');
      card.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      card.setAttribute('data-csi-expanded', isExpanded ? 'true' : 'false');

      const top = document.createElement('div');
      top.className = 'csi-archive-top ctx-radar-top';
      const fullTitle = sa.title || (cid ? cid.slice(0, 12) : 'session');
      const titleEl = document.createElement('span');
      titleEl.className = 'csi-archive-title';
      titleEl.style.cssText = 'display:block;flex:1 1 0;font-size:11.5px;font-weight:500;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      titleEl.textContent = fullTitle;
      titleEl.title = fullTitle;
      const dateSp = document.createElement('span');
      dateSp.className = 'csi-archive-date';
      dateSp.style.cssText = 'font-size:10px;color:var(--ag-text-muted);flex-shrink:0;';
      dateSp.textContent = sa.date || '—';
      top.appendChild(titleEl);
      top.appendChild(dateSp);

      const meta = document.createElement('div');
      meta.className = 'csi-archive-meta';
      meta.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;font-size:10px;color:var(--ag-text-secondary);min-width:0;max-width:100%;overflow:hidden;';
      if (sa.workspaceTag) {
        const wsPill = document.createElement('span');
        wsPill.className = 'ctx-ov-meta-pill';
        wsPill.textContent = sa.workspaceTag;
        meta.appendChild(wsPill);
      }
      if (sa.modelLabel) {
        const mSp = document.createElement('span');
        mSp.textContent = sa.modelLabel;
        meta.appendChild(mSp);
      }

      const bar = document.createElement('div');
      bar.className = 'csi-archive-bar';
      const ratios = sa.compositionRatios || { inputPct: 0, cacheWritePct: 0, cachePct: 0, outputPct: 0 };
      for (const [col, pct] of [['var(--ag-viz-cache-mid, #389A8B)', ratios.inputPct], ['var(--ag-viz-cache-write-mid, #5B8DEF)', ratios.cacheWritePct], ['var(--ag-viz-tool-mid, #BF8128)', ratios.cachePct], ['var(--ag-host-accent, var(--primary, #3274f6))', ratios.outputPct]]) {
        if (!(pct > 0)) continue;
        const seg = document.createElement('div');
        seg.style.cssText = `width:${Math.max(2, Math.min(100, csiSafeNonNeg(pct)))}%;background:${col};height:100%;`;
        bar.appendChild(seg);
      }

      const foot = document.createElement('div');
      foot.className = 'csi-archive-foot';
      foot.style.cssText = 'display:flex;justify-content:space-between;gap:6px;font-size:10.5px;color:var(--ag-text-secondary);font-variant-numeric:tabular-nums;min-width:0;max-width:100%;overflow:hidden;';
      const leftF = document.createElement('span');
      leftF.textContent = `${short(sa.totalTokens || 0)} · ${cacheLbl} ${sa.cacheReadPct ?? 0}%`;
      const rightF = document.createElement('span');
      rightF.textContent = sa.costUSD > 0 ? `$${Number(sa.costUSD).toFixed(3)}` : `${sa.callCount || 0} ${callsLbl}`;
      foot.appendChild(leftF);
      foot.appendChild(rightF);

      const detail = document.createElement('div');
      detail.className = 'csi-archive-detail';
      detail.hidden = !isExpanded;
      detail.style.cssText = 'font-size:10px;color:var(--ag-text-muted);font-variant-numeric:tabular-nums;margin-top:4px;';
      detail.textContent = `${sa.callCount || 0} ${callsLbl} · ${short(sa.totalTokens || 0)} tok`;

      const toggleArchiveCard = () => {
        if (!cid) return;
        const nextOpen = !state.csiExpandedArchiveIds.has(cid);
        if (nextOpen) state.csiExpandedArchiveIds.add(cid);
        else state.csiExpandedArchiveIds.delete(cid);
        card.classList?.toggle?.('is-expanded', nextOpen);
        card.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        card.setAttribute('data-csi-expanded', nextOpen ? 'true' : 'false');
        detail.hidden = !nextOpen;
        archiveListEl.__agCsiArchiveSig = buildArchiveListSig();
      };
      card.addEventListener?.('click', toggleArchiveCard);
      card.addEventListener?.('keydown', (ev) => {
        if (ev?.key === 'Enter' || ev?.key === ' ') {
          ev.preventDefault?.();
          toggleArchiveCard();
        }
      });

      card.appendChild(top);
      card.appendChild(meta);
      card.appendChild(bar);
      card.appendChild(foot);
      card.appendChild(detail);
      archiveListEl.appendChild(card);
    }
  }
  return true;
}

function initCrossSessionInsightsControls() {
  const clearBtn = el('btn-csi-clear-date');
  if (clearBtn && !clearBtn._csiBound) {
    clearBtn._csiBound = true;
    clearBtn.addEventListener('click', () => {
      state.csiSelectedDate = null;
      if (typeof renderActiveHeatView === 'function') renderActiveHeatView(true);
      renderCrossSessionInsightsSection();
    });
  }

  const searchInp = el('csi-archive-search');
  if (searchInp && !searchInp._csiBound) {
    searchInp._csiBound = true;
    searchInp.addEventListener('input', () => {
      state.csiSearchQuery = searchInp.value || '';
      renderCrossSessionInsightsSection();
    });
  }

  const sortsEl = el('csi-archive-sorts');
  if (sortsEl && !sortsEl._csiBound) {
    sortsEl._csiBound = true;
    sortsEl.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-csi-sort]');
      if (!btn) return;
      state.csiSortBy = btn.getAttribute('data-csi-sort') || 'recent';
      renderCrossSessionInsightsSection();
    });
  }
}

if (typeof globalThis !== 'undefined' && globalThis && typeof globalThis === 'object') {
  globalThis.__AGCrossSessionInsights = {
    CSI_MOTION_CSS,
    isCsiDocumentHidden,
    ensureCsiVisibilityWakeListener,
    aggregateCsiArchivedSessionsByDate,
    ensureCsiMotionStyles,
    handleHeatmapDaySelected,
    buildCsiSourceSignature,
    buildCsiRenderSignature,
    buildEffectiveCrossSessionInsights,
    renderCsiRankBoard,
    renderCsi7dChart,
    renderCrossSessionInsightsSection,
    initCrossSessionInsightsControls,
    getCsiPerfStats,
    clearCsiPerfCache
  };
}
