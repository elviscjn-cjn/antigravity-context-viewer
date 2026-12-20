// Quota activity adapter & host-persisted percentage scale helpers.
// Keeps percentage thresholds cleanly isolated from Token M-unit thresholds
// while integrating natively with renderProfileHeatmapInto() and its palette drawer.
const OM_QUOTA_THRESHOLD_STORAGE_KEY = 'ag_quota_heat_threshold_config_v1';
let omQuotaEditedThresholds = null;
let omQuotaPendingThresholdSave = null;
let omQuotaSavingThresholds = false;
let omQuotaThresholdSaveFailed = false;

function omQuotaIsolateMath(text, lang) {
  const isRtl = (typeof isRtlPanelLanguage === 'function')
    ? isRtlPanelLanguage(lang)
    : String(lang || '').toLowerCase().startsWith('ar');
  return isRtl && text ? '\u2066' + text + '\u2069' : text;
}

// Keep the same unit for the observed sample, rate, and all model scenarios.
// Use enough decimals for small samples and never turn a positive count into 0M.
function omQuotaFormatTokenMillions(tokens, lang) {
  if (!Number.isFinite(tokens) || tokens < 0) return '—';
  if (tokens > 0 && tokens < 1) return omQuotaIsolateMath('<0.000001M', lang);
  const amount = (tokens / 1e6).toLocaleString(lang, {
    useGrouping: false, maximumFractionDigits: tokens < 1e6 ? 6 : 2
  });
  return omQuotaIsolateMath(amount + 'M', lang);
}

function omQuotaDefaultThresholdsPct() {
  return [5, 15, 25];
}

function omQuotaSameThresholds(a, b) {
  return Boolean(a && b && a.mode === b.mode
    && Array.isArray(a.thresholdsPct) && Array.isArray(b.thresholdsPct)
    && a.thresholdsPct.length === 3 && b.thresholdsPct.length === 3
    && a.thresholdsPct.every((v, i) => v === b.thresholdsPct[i]));
}

function omQuotaParsePctInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= 100 ? raw : NaN;
  }
  if (typeof raw !== 'string') return NaN;
  const trimmed = raw.trim().replace(/%$/, '').trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return NaN;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : NaN;
}

function omQuotaValidScale(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const mode = raw.mode;
  const cuts = raw.thresholdsPct;
  if (!['absolute', 'quantile', 'custom'].includes(mode) || !Array.isArray(cuts) || cuts.length !== 3) {
    return null;
  }
  const parsed = cuts.map(omQuotaParsePctInput);
  if (!parsed.every(n => Number.isFinite(n) && n > 0 && n <= 100)) return null;
  if (!(parsed[0] < parsed[1] && parsed[1] < parsed[2])) return null;
  return { mode, thresholdsPct: parsed };
}

function omQuotaScale(raw) {
  return omQuotaValidScale(raw) || { mode: 'absolute', thresholdsPct: omQuotaDefaultThresholdsPct() };
}

function omQuotaUpdateBootThresholds(snapshot) {
  try {
    const winRef = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
    if (winRef) {
      if (!winRef.__AGContextMeterSettings || typeof winRef.__AGContextMeterSettings !== 'object') {
        winRef.__AGContextMeterSettings = { uiPreferences: {} };
      }
      if (!winRef.__AGContextMeterSettings.uiPreferences || typeof winRef.__AGContextMeterSettings.uiPreferences !== 'object') {
        winRef.__AGContextMeterSettings.uiPreferences = {};
      }
      winRef.__AGContextMeterSettings.uiPreferences.quotaHeatThresholdConfig = {
        mode: snapshot.mode,
        thresholdsPct: snapshot.thresholdsPct.slice()
      };
    }
  } catch { }
}

// Keep at most one host write in flight so slower responses cannot overwrite newer edits.
async function omQuotaPersistThresholds(config) {
  if (typeof saveSettingsPayloadBridge !== 'function') return;
  omQuotaPendingThresholdSave = { mode: config.mode, thresholdsPct: config.thresholdsPct.slice() };
  if (omQuotaSavingThresholds) return;
  omQuotaSavingThresholds = true;
  try {
    while (omQuotaPendingThresholdSave) {
      const quotaHeatThresholdConfig = omQuotaPendingThresholdSave;
      omQuotaPendingThresholdSave = null;
      omQuotaThresholdSaveFailed = false;
      try {
        const write = saveSettingsPayloadBridge({ uiPreferences: { quotaHeatThresholdConfig } });
        const result = write?.then ? await write : write;
        omQuotaThresholdSaveFailed = result?.ok === false;
        if (result?.ok && !omQuotaPendingThresholdSave) {
          omQuotaUpdateBootThresholds(quotaHeatThresholdConfig);
          if (typeof userActionSeq === 'number') userActionSeq++;
          omQuotaEditedThresholds = null;
        }
      } catch {
        omQuotaThresholdSaveFailed = true;
      }
    }
  } finally {
    omQuotaSavingThresholds = false;
  }
}

function omQuotaPublishThresholds(cfg, opts = {}) {
  const clean = omQuotaScale(cfg);
  const snapshot = { mode: clean.mode, thresholdsPct: clean.thresholdsPct.slice() };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OM_QUOTA_THRESHOLD_STORAGE_KEY, JSON.stringify(snapshot));
    }
  } catch { }
  omQuotaUpdateBootThresholds(snapshot);
  if (opts?.persistHost !== false) {
    if (typeof userActionSeq === 'number') userActionSeq++;
    omQuotaEditedThresholds = { mode: snapshot.mode, thresholdsPct: snapshot.thresholdsPct.slice() };
    void omQuotaPersistThresholds(snapshot);
  }
  if (opts?.dispatchEvent !== false) {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('ag-quota-heatmap-threshold-change', {
          detail: { mode: snapshot.mode, thresholdsPct: snapshot.thresholdsPct.slice() }
        }));
      }
    } catch { }
  }
  return snapshot;
}

// Late async boot settings may seed a fresh instance, never overwrite a local user edit.
function omQuotaRestoreThresholdConfig(raw) {
  if (omQuotaEditedThresholds) return false;
  const config = omQuotaValidScale(raw);
  if (!config) return false;
  omQuotaPublishThresholds(config, { persistHost: false, dispatchEvent: true });
  return true;
}

function omQuotaLoadThresholdConfig(explicitCfg = null) {
  const fromExplicit = omQuotaValidScale(explicitCfg);
  if (fromExplicit) return fromExplicit;
  if (omQuotaEditedThresholds) {
    return { mode: omQuotaEditedThresholds.mode, thresholdsPct: omQuotaEditedThresholds.thresholdsPct.slice() };
  }
  try {
    const bootCfg = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences?.quotaHeatThresholdConfig)
      || (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterSettings?.uiPreferences?.quotaHeatThresholdConfig)
      || null;
    const fromBoot = omQuotaValidScale(bootCfg);
    if (fromBoot) return fromBoot;
  } catch { }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(OM_QUOTA_THRESHOLD_STORAGE_KEY);
      if (raw) {
        const fromLs = omQuotaValidScale(JSON.parse(raw));
        if (fromLs) return fromLs;
      }
    }
  } catch { }
  return { mode: 'absolute', thresholdsPct: omQuotaDefaultThresholdsPct() };
}

function omQuotaSaveThresholdConfig(cfg, opts = {}) {
  return omQuotaPublishThresholds(cfg, opts);
}

function omQuotaScaleForDays(map, cfg, lang = 'en') {
  const clean = omQuotaScale(cfg);
  const positive = Object.values(map || {})
    .map(day => day?.totalPp)
    .filter(n => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const relative = clean.mode === 'quantile' && positive.length >= 4;
  const cuts = relative
    ? [1, 2, 3].map(n => positive[Math.ceil(n * positive.length / 4) - 1])
    : clean.thresholdsPct.slice();
  const resolveLevel = value => (Number.isFinite(value) && value > 0)
    ? 1 + cuts.filter(c => relative ? value > c : value >= c).length
    : 0;
  const [a, b, c] = relative ? cuts.map(n => Number(n.toFixed(6))) : cuts;
  const band = (x, y) => x === y ? '∅ %' : (relative ? '(' : '[') + x + '%, ' + y + '%' + (relative ? ']' : ')');
  const rawRangeLabels = [
    '0%',
    (relative ? '≤ ' : '< ') + a + '%',
    band(a, b),
    band(b, c),
    (relative ? '> ' : '≥ ') + c + '%'
  ];
  const rangeLabels = rawRangeLabels.map(lbl => omQuotaIsolateMath(lbl, lang));
  const tierRangeLabels = rawRangeLabels.map((lbl, i) => omQuotaIsolateMath('L' + i + ': ' + lbl, lang));
  return {
    mode: clean.mode,
    effectiveMode: relative ? 'quantile' : (clean.mode === 'quantile' ? 'quantile_fallback' : clean.mode),
    fallbackToAbsolute: clean.mode === 'quantile' && !relative,
    thresholdsPct: clean.thresholdsPct.slice(),
    cuts: cuts.slice(),
    relative,
    sampleCount: positive.length,
    rawRangeLabels,
    rangeLabels,
    tierRangeLabels,
    resolveLevel,
    level: resolveLevel,
    labels: rangeLabels
  };
}

function omQuotaFormatCompactPct(v, lang = 'en') {
  if (!Number.isFinite(v)) return '—';
  if (v <= 0) return omHmIsolateRtl('0%', lang);
  const num = v >= 100 ? Number(v.toFixed(0)) : (v >= 10 ? Number(v.toFixed(1)) : Number(v.toFixed(2)));
  return omHmIsolateRtl(num + '%', lang);
}

function omQuotaBuildMonthScaleContext(days, scaleMode, lang) {
  const observed = (days || []).filter(d => !d.isFuture && d.observed && Number.isFinite(d.tokens));
  const maxVal = Math.max(0, ...observed.map(d => d.tokens));

  if (scaleMode === 'linear') {
    const ceiling = maxVal > 0 ? maxVal : 10;
    const mid = ceiling / 2;
    return {
      mode: 'linear',
      ceiling,
      isLightEnvelope: false,
      envelopeLabel: omHmMonthT(lang, 'profile.month.envelopeLinearFmt', { val: omQuotaFormatCompactPct(ceiling, lang) }),
      ticks: maxVal > 0 ? [
        { value: ceiling, label: omQuotaFormatCompactPct(ceiling, lang), norm: 1.0 },
        { value: mid, label: omQuotaFormatCompactPct(mid, lang), norm: 0.5 }
      ] : [
        { value: 10, label: omQuotaFormatCompactPct(10, lang), norm: 1.0 },
        { value: 5, label: omQuotaFormatCompactPct(5, lang), norm: 0.5 }
      ],
      map: (v) => {
        const val = Number(v);
        if (!Number.isFinite(val) || val <= 0) return 0;
        return Math.min(1, val / ceiling);
      }
    };
  }

  let isLightEnvelope = false;
  let Vref;
  let tickValues;
  if (maxVal <= 40) {
    isLightEnvelope = true;
    Vref = 40;
    tickValues = [2, 5, 15, 40];
  } else if (maxVal <= 100) {
    Vref = 100;
    tickValues = [5, 15, 40, 100];
  } else {
    Vref = Math.ceil((maxVal * 1.08) / 10) * 10;
    tickValues = [5, 25, 100, Vref];
  }

  const logDenom = Math.log10(1 + Vref);
  const mapHybrid = (v) => {
    const val = Number(v);
    if (!Number.isFinite(val) || val <= 0) return 0;
    const logComp = Math.max(0, Math.min(1, Math.log10(1 + val) / logDenom));
    const powComp = Math.max(0, Math.min(1, Math.pow(val / Vref, 0.52)));
    return Math.min(1, 0.35 * logComp + 0.65 * powComp);
  };

  return {
    mode: 'hybrid',
    ceiling: Vref,
    isLightEnvelope,
    envelopeLabel: omHmMonthT(lang, 'profile.month.envelopeHeavyFmt', { val: omQuotaFormatCompactPct(Vref, lang) }),
    ticks: tickValues.map(tv => ({
      value: tv,
      label: omQuotaFormatCompactPct(tv, lang),
      norm: mapHybrid(tv)
    })),
    map: mapHybrid
  };
}

function omQuotaBuildCumRuler(totalPp, lang = 'en') {
  const v = Math.max(0, Number(totalPp) || 0);
  const stops = [
    { value: 10, label: omQuotaIsolateMath('10%', lang), pct: 0 },
    { value: 100, label: omQuotaIsolateMath('100% (1w)', lang), pct: 25 },
    { value: 500, label: omQuotaIsolateMath('500%', lang), pct: 50 },
    { value: 2000, label: omQuotaIsolateMath('2000%', lang), pct: 75 },
    { value: 10000, label: omQuotaIsolateMath('10000%', lang), pct: 100 }
  ];
  if (v <= 0) return { status: 'zero', pct: 0, value: 0, ticks: stops };
  if (v < stops[0].value) return { status: 'below_min', pct: 0, value: v, ticks: stops };
  if (v > stops[stops.length - 1].value) return { status: 'above_max', pct: 100, value: v, ticks: stops };
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (v <= b.value) {
      const frac = (Math.log10(v) - Math.log10(a.value)) / (Math.log10(b.value) - Math.log10(a.value));
      const pct = Math.max(0, Math.min(100, a.pct + frac * (b.pct - a.pct)));
      return { status: 'in_range', pct, value: v, ticks: stops };
    }
  }
  return { status: 'in_range', pct: 100, value: v, ticks: stops };
}

function omQuotaComputeAdaptiveMilestones(totalPp) {
  const T = Math.max(0, Number(totalPp) || 0);
  if (T <= 0) return { cuts: [], nextTarget: 100 };
  const presets = [
    { min: 5000, cuts: [500, 1500, 3000, 5000], step: 2500 },
    { min: 2000, cuts: [200, 600, 1200, 2000], step: 1000 },
    { min: 1000, cuts: [100, 300, 600, 1000], step: 500 },
    { min: 500, cuts: [100, 200, 350, 500], step: 250 },
    { min: 200, cuts: [50, 100, 150, 200], step: 100 },
    { min: 100, cuts: [25, 50, 75, 100], step: 50 },
    { min: 40, cuts: [10, 20, 30, 40], step: 20 }
  ];
  const chosen = presets.find(p => T > p.min * 1.05);
  if (chosen) {
    let nextTarget = Math.ceil((T + 0.01) / chosen.step) * chosen.step;
    if (nextTarget <= T * 1.05) nextTarget += chosen.step;
    return { cuts: [...chosen.cuts, T], nextTarget };
  }
  const step = T >= 20 ? 10 : (T >= 5 ? 5 : 1);
  const cuts = [0.1, 0.28, 0.52, 0.8].map(f => Number((T * f).toFixed(1))).concat([T]);
  let nextTarget = Math.ceil((T * 1.25) / step) * step;
  if (nextTarget <= T) nextTarget += step;
  return { cuts, nextTarget };
}

function omCreateQuotaActivity({ doc, wrap, st, renderAll, notifyNavState, createSvgNode }) {
  const prior = st.opts.navState?.activityChart || {};
  const today = omHmParseYmd(st.opts.todayStr || st.data?.todayStr) || new Date();
  const lastDate = omHmFormatYmd(omHmAddDays(today, -2));
  const comparisons = [...new Set(Array.isArray(prior.comparisons) ? prior.comparisons : [])].filter(k => {
    const date = omHmParseYmd(k);
    return date && omHmFormatYmd(date) === k && k <= lastDate;
  }).slice(0, 4);
  const lineMode = prior.lineMode === 'trend' ? 'trend' : 'compare';
  const ids = lineMode === 'trend' ? ['0', '1', '2', '3'] : ['today', 'yesterday', 'mean', ...comparisons];
  const state = {
    metric: st.opts.navState?.activityMetric === 'quota' ? 'quota' : 'tokens',
    pool: st.opts.navState?.activityPool || '',
    config: omQuotaLoadThresholdConfig(st.opts.quotaHeatThresholdConfig),
    lineMode,
    dayCount: [7, 14, 30].includes(prior.dayCount) ? prior.dayCount : 7,
    comparisons,
    hidden: new Set(ids.filter(id => Array.isArray(prior.hidden) && prior.hidden.includes(id))),
    capacityOpen: prior.capacityOpen === true,
    cumSliceDim: ['slot', 'pool', 'month', 'week'].includes(prior.cumSliceDim) ? prior.cumSliceDim : 'slot',
    cumBucketFilter: ['all', 'l4', 'l3', 'l2', 'l1', 'zero'].includes(prior.cumBucketFilter) ? prior.cumBucketFilter : 'all'
  };

  const t = (key, vars) => {
    const full = 'quotaActivity.' + key;
    return globalThis.__AG_T_FOR_LANG__?.(st.lang, full, vars) || key;
  };
  const isolate = s => st.lang === 'ar' ? '\u2066' + s + '\u2069' : s;
  const pct = n => Number.isFinite(n) ? isolate(Number(n.toFixed(6)) + '%') : '—';
  const compactPct = n => Number.isFinite(n)
    ? isolate((n >= 100 ? Number(n.toFixed(1)) : Number(n.toFixed(2))) + '%')
    : '—';
  const period = i => [t('night'), t('morning'), t('afternoon'), t('evening')][i];
  const times = () => ['00–06', '06–12', '12–18', '18–24'].map(isolate);
  const dayKey = (dt, i) => omHmFormatYmd(omHmAddDays(dt, i));
  const data = () => st.data?.quotaLedger || {};
  const isQuota = () => state.metric === 'quota';
  const availablePools = () => Array.isArray(data().pools) ? data().pools.filter(k => !!data().byPool?.[k]) : [];
  const poolDisplayName = k => ({
    shared_gemini_main: t('main'),
    shared_3p_pool: t('third'),
    shared_gemini_carbon: 'Gemini Carbon',
    shared_gemini_argon: 'Gemini Argon'
  })[k] || k;
  const choosePool = () => {
    const pools = availablePools();
    if (!pools.length) return '';
    if (!pools.includes(state.pool)) {
      state.pool = pools.includes('shared_gemini_main') ? 'shared_gemini_main' : pools[0] || '';
    }
    return state.pool;
  };
  const daily = () => data().byPool?.[state.pool]?.dailyMap || {};
  const observedDaily = (todayKey) => {
    const raw = daily();
    const out = {};
    for (const [dk, rec] of Object.entries(raw)) {
      if (todayKey && dk > todayKey) continue;
      if (rec && Number.isFinite(rec.totalPp)) out[dk] = rec;
    }
    return out;
  };
  const isLine = () => st.range === 'day' && st.subviews.day === 'daily_slots_line';
  const value = n => isQuota() ? pct(n) : Number.isFinite(n) ? n.toLocaleString(st.lang) : '—';
  const readoutValue = n => isQuota()
    ? compactPct(n)
    : (Number.isFinite(n) ? isolate(n.toLocaleString(st.lang, { maximumFractionDigits: 1 })) : '—');

  const isSamplingExplicitlyOff = () => {
    if (typeof st.opts.scheduledQuotaSnapshotEnabled === 'boolean') {
      return st.opts.scheduledQuotaSnapshotEnabled === false;
    }
    if (typeof data().scheduledQuotaSnapshotEnabled === 'boolean') {
      return data().scheduledQuotaSnapshotEnabled === false;
    }
    try {
      const boot = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences?.scheduledQuotaSnapshotEnabled)
        ?? (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterSettings?.uiPreferences?.scheduledQuotaSnapshotEnabled);
      if (typeof boot === 'boolean') return boot === false;
    } catch { }
    return false;
  };

  function node(parent, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function button(parent, label, attr, id, pressed, fn) {
    const n = node(parent, 'button', 'om-qa-btn', label);
    n.type = 'button';
    n.setAttribute(attr, id);
    if (pressed != null) n.setAttribute('aria-pressed', String(pressed));
    n.addEventListener('click', fn);
    return n;
  }
  function repaint(selector) {
    notifyNavState();
    renderAll();
    if (selector) wrap.querySelector(selector)?.focus?.({ preventScroll: true });
  }
  function nav() {
    const { lineMode, dayCount, capacityOpen, comparisons, hidden, cumSliceDim, cumBucketFilter } = state;
    return {
      activityMetric: state.metric,
      activityPool: state.pool,
      quotaHeatThresholdConfig: getThresholdConfig(),
      activityChart: {
        lineMode, dayCount, capacityOpen,
        cumSliceDim, cumBucketFilter,
        comparisons: comparisons.slice(),
        hidden: [...hidden]
      }
    };
  }
  function getThresholdConfig() {
    return { mode: state.config.mode, thresholdsPct: state.config.thresholdsPct.slice() };
  }
  function setThresholdConfig(nextCfg, opts = {}) {
    const next = omQuotaScale(nextCfg);
    if (omQuotaSameThresholds(state.config, next) && opts?.persistHost !== false) {
      if (omQuotaThresholdSaveFailed && !omQuotaSavingThresholds && omQuotaEditedThresholds) {
        void omQuotaPersistThresholds(next);
      }
      return getThresholdConfig();
    }
    state.config = next;
    omQuotaSaveThresholdConfig(state.config, opts);
    if (opts?.rerender !== false) {
      notifyNavState();
      renderAll();
    }
    return getThresholdConfig();
  }
  function syncExternalThresholdConfig(raw) {
    const valid = omQuotaValidScale(raw);
    if (!valid) return false;
    const same = valid.mode === state.config.mode
      && valid.thresholdsPct.every((v, i) => v === state.config.thresholdsPct[i]);
    if (same) return false;
    state.config = valid;
    if (isQuota()) renderAll();
    return true;
  }

  function bounds(norm) {
    if (!isQuota()) return norm;
    choosePool();
    const first = Object.keys(daily())
      .filter(k => k <= norm.todayStr && Number.isFinite(daily()[k]?.totalPp))
      .sort()[0];
    return { ...norm, earliestDate: first || norm.todayStr, hasFirstUse: Boolean(first) };
  }

  // The native grids span complete calendar weeks or months. Use the same
  // bounds for the arrows, visible cells and totals, including a partial last week.
  function quotaWindow(todayDt, first, firstDate) {
    if (!isQuota() || (st.range !== 'week' && (st.range !== 'day' || isLine()))) return null;
    const weekly = st.range === 'week';
    const calendar = !weekly && st.subviews.day === 'daily_2';
    const weeks = weekly ? (st.subviews.week === 'weekly_2' ? 16 : 10)
      : (st.subviews.day === 'daily_1' ? 19 : 0);
    const days = weeks ? weeks * 7 : 364;
    const month = todayDt.getMonth();
    const year = todayDt.getFullYear();
    const dateIndex = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
    const lastDay = weeks ? omHmAddDays(omHmGetMondayOfWeek(todayDt), 6) : todayDt;
    const periods = calendar
      ? ((year - firstDate.getFullYear()) * 12 + month - firstDate.getMonth()) / 4
      : (dateIndex(lastDay) - dateIndex(firstDate)) / days;
    // A remount may have navigation state before it has the asynchronous ledger.
    const offset = Math.min(0, Math.max(st.pageOffset, -Math.floor(periods)));
    if (st.data?.quotaLedger) st.pageOffset = offset;
    const winEnd = !offset ? todayDt : calendar
      ? new Date(year, month + offset * 4 + 1, 0)
      : omHmAddDays(lastDay, days * offset);
    const winStart = calendar
      ? new Date(year, month + offset * 4 - 3, 1)
      : omHmAddDays(lastDay, days * offset + 1 - days);
    return {
      today: todayDt,
      todayKey: omHmFormatYmd(todayDt),
      firstDate,
      firstStr: first,
      winStart,
      winEnd,
      activeEnd: winEnd,
      totalDays: dateIndex(winEnd) - dateIndex(winStart) + 1,
      weeks,
      targetYear: winEnd.getFullYear(),
      targetMonth: winEnd.getMonth(),
      canPrev: winStart > firstDate,
      canNext: offset < 0,
      rangeText: omHmIsolateRtl(omHmFormatDotYmd(winStart) + ' – ' + omHmFormatDotYmd(winEnd), st.lang)
    };
  }

  function header(hdr, winNav, title, firstBadge) {
    if (isQuota()) {
      title.textContent = t('quota');
      firstBadge.hidden = true;
    }
    wrap.setAttribute('data-activity-metric', state.metric);
    const controls = node(hdr, 'div', 'om-qa-tools');
    const metricSeg = node(controls, 'div', 'om-qa-seg');
    metricSeg.setAttribute('role', 'group');
    for (const id of ['tokens', 'quota']) {
      button(metricSeg, t(id), 'data-om-metric', id, state.metric === id, () => {
        if (state.metric === id) return;
        state.metric = id;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-metric="' + id + '"]');
      });
    }
    if (isQuota()) {
      const pools = availablePools();
      const chosen = choosePool();
      const empty = !chosen;
      const items = empty
        ? [{ value: '', label: t('empty') }]
        : pools.map(k => ({ value: k, label: poolDisplayName(k) }));
      const onPoolChange = (nextVal) => {
        state.pool = nextVal;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-quota-pool]');
      };
      if (typeof st.opts?.createSelect === 'function') {
        const trigger = st.opts.createSelect({
          items,
          value: chosen,
          disabled: empty,
          ariaLabel: t('pool'),
          dataAttr: 'data-om-quota-pool',
          extraClass: 'om-qa-pool-trigger',
          onChange: onPoolChange
        });
        if (trigger) controls.appendChild(trigger);
      } else {
        const select = node(controls, 'select', 'om-qa-pool');
        select.setAttribute('data-om-quota-pool', 'true');
        select.setAttribute('aria-label', t('pool'));
        for (const item of items) node(select, 'option', '', item.label).value = item.value;
        select.value = chosen;
        if (empty) select.disabled = true;
        select.addEventListener('change', () => onPoolChange(select.value));
      }
    }
    if (isLine()) winNav.hidden = true;
  }

  // The profile only fetches the latest 30 days of raw calls upfront.
  // Keep requests scoped to this account/filter, including across teardown.
  const pendingDays = new WeakMap();
  function requestDay(date) {
    const d = data();
    if (typeof d.loadDay !== 'function' || !(date < d.tokenStartDayYmd)) return;
    if (!pendingDays.has(d)) pendingDays.set(d, new Set());
    const requested = pendingDays.get(d);
    if (requested.has(date)) return;
    requested.add(date);
    Promise.resolve().then(() => d.loadDay(date)).then(row => {
      if (st.disposed || data() !== d) return;
      if (!row || row.accountScopeKey !== d.accountScopeKey
          || row.tokenStartDayYmd !== date || row.tokenEndDayYmd !== date) {
        requested.delete(date);
        return;
      }
      d.tokenSlots ||= {};
      d.tokenSlots[date] = row.tokenSlots?.[date] || [0, 0, 0, 0];
      for (const p of availablePools()) {
        const day = d.byPool[p].dailyMap?.[date];
        const split = row.byPool?.[p]?.dailyMap?.[date]?.subagentTokenSharePct;
        if (day && Number.isFinite(split)) day.subagentTokenSharePct = split;
      }
      if (isLine() && !isQuota() && state.lineMode === 'compare' && state.comparisons.includes(date)) {
        renderAll();
      } else if (st.selectedDate === date) {
        // Keep the calendar, the keyboard focus and any newer preview in place.
        const card = wrap.querySelector('[data-quota-detail="' + date + '"]');
        if (card) fillDetail(card, date);
      }
    }).catch(() => { requested.delete(date); });
  }

  function slots(date) {
    const d = data();
    if (!isQuota()) {
      const idle = date >= d.tokenStartDayYmd && date <= d.tokenEndDayYmd ? 0 : null;
      const now = new Date();
      const current = date === omHmFormatYmd(now) ? Math.floor(now.getHours() / 6) : 3;
      return Array.from({ length: 4 }, (_, i) => {
        const n = d.tokenSlots?.[date]?.[i] ?? idle;
        return i > current && !(n > 0) ? null : n;
      });
    }
    const day = daily()[date];
    return Array.from({ length: 4 }, (_, i) => {
      const slot = day?.slots?.find(s => s.slotIdx === i);
      return slot && (slot.samples > 0 || slot.estimated || slot.pp > 0) && Number.isFinite(slot.pp) ? slot.pp : null;
    });
  }

  function detail(parent, date, selected = true) {
    if (selected && (!isQuota() || daily()[date])) requestDay(date);
    const card = node(parent, 'section', 'om-qa-detail');
    card.setAttribute('data-quota-detail', date);
    fillDetail(card, date);
  }

  function fillDetail(card, date) {
    card.replaceChildren();
    const week = isQuota();
    const day = week ? daily()[date] : null;
    const vals = slots(date);
    const ranges = times();
    if (!week && data().activeOnly) node(card, 'div', 'om-qa-note', t('activeOnly'));
    const head = node(card, 'div', 'om-qa-tools om-qa-detail-head');
    node(head, 'strong', '', date);
    const amount = week
      ? (Number.isFinite(day?.totalPp) ? day.totalPp : null)
      : (vals.some(Number.isFinite) ? vals.reduce((sum, v) => sum + (v || 0), 0) : null);
    node(head, 'strong', '', value(amount));
    if (day?.estimated || day?.resetCrossed) head.setAttribute('data-qa-has-badges', 'true');
    if (day?.estimated) node(head, 'span', 'om-qa-note', t('estimated')).setAttribute('data-quota-estimated', 'true');
    if (day?.resetCrossed) node(head, 'span', 'om-qa-note', t('reset')).setAttribute('data-quota-reset', 'true');
    const peak = Math.max(0, ...vals.filter(Number.isFinite));
    const list = node(card, 'div', 'om-qa-slots');
    vals.forEach((v, i) => {
      const slot = node(list, 'div', 'om-qa-slot');
      slot.setAttribute('data-quota-slot', String(i));
      node(slot, 'span', '', period(i) + ' ' + ranges[i]);
      const meta = day?.slots?.find(s => s.slotIdx === i);
      node(slot, 'strong', '', (meta?.estimated ? '≈ ' : '') + value(v) + (meta?.resetCrossed ? ' · ' + t('reset') : ''));
      const track = node(slot, 'div', 'om-qa-track');
      node(track, 'i').style.width = (peak && Number.isFinite(v) && v > 0 ? v * 100 / peak : 0) + '%';
    });
    if (!vals.some(Number.isFinite)) node(card, 'span', 'om-qa-note', t('missing'));
    if (Number.isFinite(day?.subagentTokenSharePct)) {
      const sub = day.subagentTokenSharePct;
      const label = t('split') + ' · ' + t('primary') + ' ' + pct(100 - sub) + ' · ' + t('child') + ' ' + pct(sub);
      node(card, 'div', 'om-qa-note', label).setAttribute('data-quota-share', 'true');
    }
  }

  function renderBanners(parent, todayKey) {
    const showActiveOnly = Boolean(data().activeOnly && (isQuota() || isLine()));
    const showAllSources = Boolean(isQuota() && data().tokenSource && data().tokenSource !== 'all');
    const obsMap = isQuota() ? observedDaily(todayKey) : null;
    const hasObserved = obsMap ? Object.keys(obsMap).length > 0 : true;
    const samplingOff = isQuota() && isSamplingExplicitlyOff();
    const showEmptyHint = isQuota() && (!hasObserved || samplingOff);
    if (!showActiveOnly && !showAllSources && !showEmptyHint) return;

    const box = node(parent, 'div', 'om-qa-banners');
    if (showActiveOnly) {
      node(box, 'div', 'om-qa-note', t('activeOnly')).setAttribute('data-qa-active-only', 'true');
    }
    if (showAllSources) {
      node(box, 'div', 'om-qa-note', t('allSources')).setAttribute('data-qa-all-sources', 'true');
    }
    if (showEmptyHint) {
      const row = node(box, 'div', 'om-qa-sampling-hint');
      row.setAttribute('data-qa-sampling-hint', 'true');
      const msgText = !hasObserved
        ? (samplingOff ? t('samplingOff') + ' ' + t('empty') : t('empty'))
        : t('samplingOff');
      node(row, 'span', 'om-qa-note', msgText);
      const openSettings = typeof st.opts.onOpenQuotaSettings === 'function'
        ? st.opts.onOpenQuotaSettings
        : (typeof st.opts.onOpenSettings === 'function' ? st.opts.onOpenSettings : null);
      if (openSettings) {
        const settingsBtn = node(row, 'button', 'om-qa-btn om-qa-settings-link', t('openSettings'));
        settingsBtn.type = 'button';
        settingsBtn.setAttribute('data-qa-open-settings', 'true');
        settingsBtn.addEventListener('click', () => { openSettings(); });
      }
    }
  }

  function renderFooterExtras(parent, range, activeSubviewId, todayKey) {
    if (!isQuota()) return;
    const hasObserved = Object.keys(observedDaily(todayKey)).length > 0;
    const showAccrual = hasObserved && (range !== 'day' || activeSubviewId === 'daily_2');
    const capData = data().byPool?.[state.pool]?.weeklyCapacity;
    if (!showAccrual && !capData) return;

    const box = node(parent, 'div', 'om-qa-extras');
    if (showAccrual) {
      node(box, 'p', 'om-qa-note', t('accrual')).setAttribute('data-qa-accrual', 'true');
    }
    if (capData) capacity(box);
  }

  function renderPaletteThresholdBar(editor, todayKey, { copy, onPreview, onCommit }) {
    const obsMap = observedDaily(todayKey);
    const scale = omQuotaScaleForDays(obsMap, state.config, st.lang);
    const bar = node(editor, 'div', 'om-hm-threshold-bar');
    bar.setAttribute('data-om-hm-threshold-bar', 'true');
    bar.setAttribute('data-om-hm-quota-threshold-bar', 'true');
    bar.setAttribute('data-threshold-mode', state.config.mode);

    const topRow = node(bar, 'div', 'om-hm-threshold-row');
    const lbl = node(topRow, 'span', 'om-hm-preset-lbl', copy.thresholdBaseLabel);
    const modeGroup = node(topRow, 'div', 'om-hm-preset-group');
    modeGroup.setAttribute('data-om-hm-threshold-mode-group', 'true');

    const commit = (mode, cuts, focusSel) => {
      state.config = omQuotaScale({ mode, thresholdsPct: cuts });
      omQuotaSaveThresholdConfig(state.config);
      notifyNavState();
      onCommit?.(focusSel);
    };

    for (const mode of ['absolute', 'quantile', 'custom']) {
      const active = state.config.mode === mode;
      const btn = node(modeGroup, 'button', 'om-hm-preset-btn', t(mode));
      btn.type = 'button';
      btn.setAttribute('data-quota-scale', mode);
      btn.setAttribute('data-om-hm-threshold-mode', mode);
      btn.setAttribute('data-active', String(active));
      btn.setAttribute('aria-pressed', String(active));
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (state.config.mode === mode) return;
        const cuts = mode === 'absolute' ? omQuotaDefaultThresholdsPct() : state.config.thresholdsPct.slice();
        commit(mode, cuts, '[data-quota-scale="' + mode + '"]');
      });
    }

    if (state.config.mode !== 'custom') return;

    const customRow = node(bar, 'div', 'om-hm-threshold-row');
    customRow.setAttribute('data-om-hm-threshold-custom', 'true');
    const inputsGroup = node(customRow, 'div', 'om-hm-threshold-inputs');
    const quotaCutsLabel = String(copy.thresholdCutsLabel || '').replace(/([（(])\s*M\s*([）)])/g, (_, l, r) => l + '%' + r);
    node(inputsGroup, 'span', 'om-hm-preset-lbl', quotaCutsLabel);

    const boundaryNames = ['L1/L2', 'L2/L3', 'L3/L4'];
    const inputs = [];
    let isComposing = false;
    const message = node(bar, 'div', 'om-qa-error');
    message.setAttribute('role', 'alert');
    message.setAttribute('data-quota-error', 'true');
    message.hidden = true;

    const readDraft = () => inputs.map(inp => omQuotaParsePctInput(inp.value));
    const validateDraft = (nums) => {
      const bad = [false, false, false];
      nums.forEach((n, i) => { if (!Number.isFinite(n) || n <= 0 || n > 100) bad[i] = true; });
      if (!bad[0] && !bad[1] && !(nums[0] < nums[1])) { bad[0] = true; bad[1] = true; }
      if (!bad[1] && !bad[2] && !(nums[1] < nums[2])) { bad[1] = true; bad[2] = true; }
      return { valid: !bad.some(Boolean), bad };
    };
    const previewDraft = () => {
      if (isComposing) return;
      const nums = readDraft();
      const { valid, bad } = validateDraft(nums);
      inputs.forEach((inp, i) => inp.setAttribute('aria-invalid', String(bad[i])));
      if (valid) {
        message.hidden = true;
        message.textContent = '';
        onPreview?.(omQuotaScaleForDays(obsMap, { mode: 'custom', thresholdsPct: nums }, st.lang));
      } else {
        message.hidden = false;
        message.textContent = t('invalid');
        onPreview?.(scale);
      }
    };
    const applyDraft = () => {
      if (isComposing) return;
      const nums = readDraft();
      const { valid, bad } = validateDraft(nums);
      inputs.forEach((inp, i) => inp.setAttribute('aria-invalid', String(bad[i])));
      if (valid) {
        message.hidden = true;
        message.textContent = '';
        commit('custom', nums, '[data-quota-apply="true"]');
      } else {
        message.hidden = false;
        message.textContent = t('invalid');
      }
    };
    const revertDraft = () => {
      inputs.forEach((inp, i) => {
        inp.value = String(state.config.thresholdsPct[i]);
        inp.setAttribute('aria-invalid', 'false');
      });
      message.hidden = true;
      message.textContent = '';
      onPreview?.(scale);
    };

    for (let i = 0; i < 3; i++) {
      const field = node(inputsGroup, 'label', 'om-hm-threshold-inp-wrap');
      node(field, 'span', '', boundaryNames[i]);
      const inp = node(field, 'input', 'om-hm-threshold-inp om-qa-threshold-inp');
      inp.type = 'text';
      inp.inputMode = 'decimal';
      inp.value = String(state.config.thresholdsPct[i]);
      inp.setAttribute('data-quota-cut', String(i));
      inp.setAttribute('data-om-hm-threshold-input', String(i));
      inp.setAttribute('aria-label', boundaryNames[i] + ' (%)');
      inp.setAttribute('aria-invalid', 'false');
      node(field, 'span', '', '%');
      inp.addEventListener('compositionstart', () => { isComposing = true; });
      inp.addEventListener('compositionend', () => { isComposing = false; previewDraft(); });
      inp.addEventListener('input', previewDraft);
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !isComposing) {
          ev.preventDefault();
          applyDraft();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          revertDraft();
        }
      });
      inputs.push(inp);
    }

    const applyBtn = node(customRow, 'button', 'om-hm-preset-btn', t('apply'));
    applyBtn.type = 'button';
    applyBtn.setAttribute('data-quota-apply', 'true');
    applyBtn.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      applyDraft();
    });
  }

  function seriesFor(todayDt) {
    const ranges = times();
    if (state.lineMode === 'trend') {
      const dates = Array.from({ length: state.dayCount }, (_, i) => dayKey(todayDt, i + 1 - state.dayCount));
      const records = dates.map(slots);
      return {
        labels: dates,
        lines: ranges.map((time, i) => ({ id: String(i), label: period(i) + ' ' + time, points: records.map(r => r[i]) }))
      };
    }
    if (!isQuota()) state.comparisons.forEach(requestDay);
    const days = Array.from({ length: 7 }, (_, i) => slots(dayKey(todayDt, -i)));
    const means = ranges.map((_, i) => {
      const values = days.map(d => d[i]).filter(Number.isFinite);
      return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null;
    });
    return {
      labels: ranges,
      lines: [
        { id: 'today', label: t('today'), points: days[0] },
        { id: 'yesterday', label: t('yesterday'), points: days[1] },
        { id: 'mean', label: t('average'), points: means },
        ...state.comparisons.map(k => ({ id: k, label: k, points: slots(k) }))
      ]
    };
  }

  function drawLines(parent, win, isLight) {
    const shell = node(parent, 'div', 'om-qa');
    const trend = state.lineMode === 'trend';
    const controls = node(shell, 'div', 'om-qa-toolbar');
    const modes = node(controls, 'div', 'om-qa-seg');
    modes.setAttribute('role', 'group');
    const changeMode = mode => {
      state.lineMode = mode;
      state.hidden = new Set(mode === 'compare' ? state.comparisons.slice(1) : []);
      repaint('[data-qa-mode="' + mode + '"]');
    };
    for (const mode of ['compare', 'trend']) {
      button(modes, t(mode), 'data-qa-mode', mode, state.lineMode === mode, () => changeMode(mode));
    }
    const { labels, lines } = seriesFor(win.today);
    const active = lines.filter(line => !state.hidden.has(line.id)).slice(0, 4);
    const actions = node(controls, 'div', 'om-qa-tools');
    if (trend) {
      const spanSeg = node(actions, 'div', 'om-qa-seg');
      spanSeg.setAttribute('role', 'group');
      for (const n of [7, 14, 30]) button(spanSeg, String(n) + 'D', 'data-qa-span', n, n === state.dayCount, () => {
        state.dayCount = n;
        repaint('[data-qa-span="' + n + '"]');
      });
    } else {
      const date = node(actions, 'input', 'om-qa-date');
      date.type = 'date';
      date.max = dayKey(win.today, -2);
      date.value = date.max;
      date.setAttribute('data-qa-compare-date', 'true');
      date.setAttribute('aria-label', t('addDate'));
      const add = button(actions, t('addDate'), 'data-qa-add-date', 'true', null, () => {
        if (!/^\d{4}-\d\d-\d\d$/.test(date.value) || date.value > date.max) return;
        if (state.comparisons.includes(date.value)) return;
        state.comparisons.push(date.value);
        repaint('[data-qa-compare-date]');
      });
      add.disabled = active.length >= 4 || state.comparisons.length >= 4;
      if (add.disabled) node(actions, 'span', 'om-qa-note', t('limit'));
    }

    const ink = ['fresh', 'cacheWrite', 'cache', 'thinking'].map(k =>
      globalThis.__AGChartPalette?.getVizToken(k, 'strong', isLight) || 'currentColor');
    const legend = node(shell, 'div', 'om-qa-tools');
    lines.forEach((line, i) => {
      const enabled = active.includes(line);
      const toggle = button(legend, line.label, 'data-qa-toggle', line.id, enabled, () => {
        if (enabled) state.hidden.add(line.id);
        else state.hidden.delete(line.id);
        repaint('[data-qa-toggle="' + line.id + '"]');
      });
      toggle.disabled = !enabled && active.length >= 4;
      toggle.style.setProperty('--qa-key', ink[trend ? i : active.indexOf(line)] || 'currentColor');
      if (state.comparisons.includes(line.id)) {
        button(legend, '×', 'data-qa-remove', line.id, null, () => {
          state.comparisons = state.comparisons.filter(date => date !== line.id);
          state.hidden.delete(line.id);
          repaint('[data-qa-compare-date]');
        }).setAttribute('aria-label', t('remove') + ' ' + line.id);
      }
    });
    const all = active.flatMap(line => line.points).filter(Number.isFinite);
    if (!all.length) {
      const message = node(shell, 'p', 'om-qa-note', !active.length ? t('select') : isQuota() ? t('empty') : t('missing'));
      message.setAttribute('data-qa-empty', 'true');
      return;
    }
    const max = Math.max(...all, isQuota() ? 1 : 10);
    const unit = 10 ** Math.floor(Math.log10(max));
    const tick = Math.ceil(2.5 * max / unit) * unit / 10;
    const top = 4 * tick;
    const width = Math.max(360, Math.min(1320, Math.round(wrap.getBoundingClientRect?.().width || 800)));
    const left = 68;
    const right = width - 32;
    const step = (right - left) / Math.max(1, labels.length - 1);
    const x = idx => left + idx * step;
    const y = v => 199 - 178 * v / top;
    const svgNode = (p, tag, attrs, text) => {
      const n = createSvgNode(tag);
      for (const [name, val] of Object.entries(attrs)) n.setAttribute(name, val);
      if (text != null) n.textContent = text;
      p.appendChild(n);
      return n;
    };
    const svg = svgNode(shell, 'svg', {
      viewBox: '0 0 ' + width + ' 235', class: 'om-qa-chart', role: 'group',
      'aria-label': t(state.lineMode) + ' · ' + t(state.metric), 'data-qa-chart': state.lineMode
    });
    for (let i = 0; i <= 4; i++) {
      const v = i * top / 4;
      svgNode(svg, 'line', { x1: left, x2: right, y1: y(v), y2: y(v), stroke: 'var(--om-hm-border)' });
      svgNode(svg, 'text', { x: left - 10, y: y(v) + 4, 'text-anchor': 'end' }, isQuota() ? compactPct(v) : omHmShortTok(v));
    }
    const every = Math.max(1, Math.ceil(49 / step));
    labels.forEach((k, i) => {
      if (trend && i !== labels.length - 1 && (i % every || labels.length - 1 - i < every)) return;
      svgNode(svg, 'text', { x: x(i), y: 223, 'text-anchor': 'middle' }, trend ? k.slice(5) : k);
    });

    // Separate subpaths preserve gaps. A measured zero still has a point.
    active.forEach((line, idx) => {
      const stroke = ink[trend ? Number(line.id) : idx];
      const parts = [];
      let run = [];
      const flush = () => {
        if (run.length) parts.push(omHmMonotoneSplinePath(run));
        run = [];
      };
      for (let i = 0; i < line.points.length; i++) {
        const n = line.points[i];
        if (!Number.isFinite(n)) { flush(); continue; }
        const point = { x: x(i), y: y(n) };
        run.push(point);
        svgNode(svg, 'circle', {
          cx: point.x, cy: point.y, r: line.id === 'today' ? 4 : 3, fill: stroke, 'data-qa-point': line.id
        });
      }
      flush();
      if (parts.length) svgNode(svg, 'path', {
        d: parts.join(' '), stroke, fill: 'none', 'data-qa-line': line.id,
        'stroke-width': line.id === 'today' ? 3 : 2, 'stroke-linecap': 'round',
        'stroke-dasharray': line.id === 'yesterday' ? '7 5' : line.id === 'mean' ? '2 4' : 'none',
        opacity: line.id === 'mean' ? .7 : 1
      });
    });

    const cross = svgNode(svg, 'line', {
      y1: 12, y2: 207, stroke: 'currentColor', 'stroke-dasharray': '3 3', 'pointer-events': 'none'
    });
    const readout = node(shell, 'div', 'om-qa-readout');
    readout.setAttribute('role', 'status');
    readout.setAttribute('aria-atomic', 'true');
    const last = labels.length - 1;
    const targets = [];
    const inspect = i => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      readout.replaceChildren();
      node(readout, 'strong', '', labels[i]);
      let total = null;
      for (const line of trend ? lines : active) {
        const n = line.points[i];
        if (Number.isFinite(n)) total = (total || 0) + n;
        const text = line.label + ' · ' + readoutValue(n);
        node(readout, 'span', '', text).setAttribute('data-qa-reading', line.id);
      }
      if (trend) {
        node(readout, 'strong', '', t('total') + ' · ' + readoutValue(total)).setAttribute('data-qa-total', i);
        const day = isQuota() ? daily()[labels[i]] : null;
        if (day?.estimated) node(readout, 'span', 'om-qa-note', t('estimated'));
        if (day?.resetCrossed) node(readout, 'span', 'om-qa-note', t('reset'));
      }
    };
    const start = trend ? last : 0;
    labels.forEach((label, i) => {
      const half = Math.min(step / 2, 18);
      const target = svgNode(svg, 'rect', {
        x: x(i) - (i ? step / 2 : half), y: 10, height: 197,
        width: i === 0 || i === last ? half + step / 2 : step,
        fill: 'transparent', tabindex: i === start ? 0 : -1,
        'aria-label': label, 'data-qa-inspect': i
      });
      targets.push(target);
      for (const event of ['mouseenter', 'click', 'focus']) target.addEventListener(event, () => inspect(i));
      target.addEventListener('keydown', event => {
        const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }[event.key];
        if (!targets[next]) return;
        event.preventDefault();
        for (const tgt of targets) tgt.setAttribute('tabindex', tgt === targets[next] ? 0 : -1);
        targets[next].focus();
      });
    });
    inspect(start);
  }

  function capacity(parent) {
    const c = data().byPool?.[state.pool]?.weeklyCapacity;
    if (!c) return;
    const format = n => Number.isFinite(n) ? isolate(n.toLocaleString(st.lang)) : '—';
    const millions = n => omQuotaFormatTokenMillions(n, st.lang);
    const points = n => Number.isFinite(n) ? isolate(n.toLocaleString(st.lang, { maximumFractionDigits: 6 })) : '—';
    const box = node(parent, 'details', 'om-qa-capacity');
    box.setAttribute('data-qa-capacity', state.pool);
    box.open = !!state.capacityOpen;
    box.addEventListener('toggle', () => {
      if (state.capacityOpen === box.open || wrap.querySelector('[data-qa-capacity]') !== box) return;
      state.capacityOpen = box.open;
      notifyNavState();
    });
    const unit = ' ' + (globalThis.__AG_T_FOR_LANG__?.(st.lang, 'composer.daily.rowTokens') || 'Token');
    const title = node(box, 'summary', '', t('capacity'));
    const available = Number.isFinite(c.approxTotalTokens) && c.approxTotalTokens > 0;
    if (available) {
      const total = node(title, 'strong', '', ' ≈ ' + millions(c.approxTotalTokens) + unit);
      total.setAttribute('data-qa-capacity-total', 'true');
      total.title = '≈ ' + format(c.approxTotalTokens) + unit;
    } else {
      node(title, 'span', 'om-qa-note', t('insufficient')).setAttribute('data-qa-insufficient', 'true');
    }
    if (c.unmatchedPp > 0) {
      node(title, 'span', 'om-qa-note', t('unmatched', { pp: points(c.unmatchedPp) })).setAttribute('data-qa-excluded', 'true');
    }
    const end = c.endDayYmd || c.priceDate;
    if (c.startDayYmd && end) {
      const sample = node(title, 'span', 'om-qa-note', isolate(c.startDayYmd + ' – ' + end) + ' · ' + t('sample', {
        count: format(c.intervals), pp: points(c.matchedPp), tokens: millions(c.matchedTokens)
      }));
      sample.setAttribute('data-qa-sample', 'true');
      sample.title = format(c.matchedTokens) + unit;
    }
    if (c.priorIntervals > 0) {
      node(title, 'span', 'om-qa-note', t('prior', { count: format(c.priorIntervals) }))
        .setAttribute('data-qa-prior', c.priorIntervals);
    }
    const body = node(box, 'div', 'om-qa-capacity-body');
    if (!available) {
      node(body, 'p', 'om-qa-note', t('capacityCaveat')).setAttribute('data-qa-caveat', 'true');
      return;
    }
    const rate = node(body, 'div', 'om-qa-rate', t('perPoint', { tokens: millions(c.tokensPerPp) }));
    rate.title = t('perPoint', { tokens: format(c.tokensPerPp) });
    const names = {
      'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
      'gemini-4-neon': 'Gemini 4 Neon', 'gemini-4-argon': 'Gemini 4 Argon', 'gemini-4-carbon': 'Gemini 4 Carbon',
      'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5'
    };
    if (c.models?.length) {
      // Coverage is a ratio. The sum of the declines can span multiple weeks.
      const observed = c.matchedPp + (c.unmatchedPp || 0);
      const coverage = Number.isFinite(observed) && observed > 0 && Number.isFinite(c.pricedPp)
        && c.pricedPp >= 0 && c.pricedPp <= observed + 1e-9 ? Math.round(1000 * c.pricedPp / observed) / 10 : null;
      node(body, 'div', 'om-qa-note', t('equivalent', { pp: pct(coverage), date: isolate(c.priceDate) }))
        .setAttribute('data-qa-coverage', coverage ?? '');
      const grid = node(body, 'div', 'om-qa-models');
      for (const row of c.models) {
        const cell = node(grid, 'div', 'om-qa-model');
        node(cell, 'bdi', '', names[row.modelKey] || row.modelKey);
        const valEl = node(cell, 'strong', '', '≈ ' + millions(row.equivalentTokens) + unit);
        valEl.title = '≈ ' + format(row.equivalentTokens) + unit;
        valEl.setAttribute('data-qa-equiv', row.modelKey);
      }
    } else {
      node(body, 'div', 'om-qa-note', t('unpriced'));
    }
    node(body, 'p', 'om-qa-note', t('capacityCaveat')).setAttribute('data-qa-caveat', 'true');
  }

  function buildCumSummary(startYmd, endYmd, todayKey) {
    const obsMap = observedDaily(todayKey);
    const sDt = omHmParseYmd(startYmd);
    const eDt = omHmParseYmd(endYmd);
    if (!sDt || !eDt || eDt.getTime() < sDt.getTime()) {
      return {
        startDate: startYmd || '', endDate: endYmd || '', totalDays: 0, activeDays: 0,
        observedDays: 0, zeroDays: 0, unobservedDays: 0, intervalTotal: 0,
        hasEstimated: false, hasReset: false,
        grouping: 'daily', dailyEntries: [], segments: [], topPeaks: [],
        mergedPeakSpans: [], peakDay: null, peakWeek: null, concentration: null,
        concentrationOmittedReason: 'empty', ruler: omQuotaBuildCumRuler(0, st.lang)
      };
    }
    const sMs = Date.UTC(sDt.getFullYear(), sDt.getMonth(), sDt.getDate());
    const eMs = Date.UTC(eDt.getFullYear(), eDt.getMonth(), eDt.getDate());
    const totalDays = Math.floor((eMs - sMs) / 86400000) + 1;
    const dailyEntries = [];
    let intervalTotal = 0;
    let activeDays = 0;
    let observedDays = 0;
    let zeroObservedDays = 0;
    let unobservedDays = 0;
    let hasEstimated = false;
    let hasReset = false;

    for (let i = 0; i < totalDays; i++) {
      const dObj = new Date(sMs + i * 86400000);
      const dk = `${dObj.getUTCFullYear()}-${String(dObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dObj.getUTCDate()).padStart(2, '0')}`;
      const rec = obsMap[dk] || null;
      const observed = Boolean(rec && Number.isFinite(rec.totalPp));
      const val = observed ? Math.max(0, Number(rec.totalPp)) : 0;
      if (observed) {
        observedDays += 1;
        intervalTotal += val;
        if (val > 0) activeDays += 1;
        else zeroObservedDays += 1;
        if (rec.estimated) hasEstimated = true;
        if (rec.resetCrossed) hasReset = true;
      } else {
        unobservedDays += 1;
      }
      dailyEntries.push({
        idx: i, key: dk, date: dk, dayNumber: i + 1,
        tokens: val, input: 0, cache: 0, output: 0,
        observed,
        estimated: Boolean(rec?.estimated),
        resetCrossed: Boolean(rec?.resetCrossed),
        isZero: !observed || val === 0,
        isUnobserved: !observed,
        cumulativeTokens: intervalTotal,
        sharePct: 0
      });
    }

    let peakDay = null;
    dailyEntries.forEach(d => {
      d.sharePct = intervalTotal > 0 ? (d.tokens / intervalTotal) * 100 : 0;
      if (d.observed && d.tokens > 0 && (!peakDay || d.tokens > peakDay.tokens)) {
        peakDay = { date: d.date, tokens: d.tokens, sharePct: d.sharePct, dayNumber: d.dayNumber };
      }
    });

    const grouping = totalDays > 90 ? 'weekly' : 'daily';
    const rawItems = [];
    if (grouping === 'daily') {
      dailyEntries.forEach((d, idx) => {
        rawItems.push({
          idx, key: d.date, startDate: d.date, endDate: d.date, daysCount: 1,
          dayNumber: d.dayNumber, tokens: d.tokens, cumulativeTokens: d.cumulativeTokens,
          sharePct: d.sharePct, isZero: d.isZero, isUnobserved: d.isUnobserved,
          observedDays: d.observed ? 1 : 0, estimated: d.estimated, resetCrossed: d.resetCrossed,
          weekIdx: Math.floor(idx / 7), days: [d]
        });
      });
    } else {
      const weekCount = Math.ceil(totalDays / 7);
      for (let w = 0; w < weekCount; w++) {
        const slice = dailyEntries.slice(w * 7, Math.min((w + 1) * 7, totalDays));
        const weekVal = slice.reduce((s, x) => s + (x.observed ? x.tokens : 0), 0);
        const obsCnt = slice.filter(x => x.observed).length;
        const lastDay = slice[slice.length - 1];
        rawItems.push({
          idx: w, key: slice[0].date, startDate: slice[0].date, endDate: lastDay.date,
          daysCount: slice.length, dayNumber: w + 1, tokens: weekVal,
          cumulativeTokens: lastDay.cumulativeTokens,
          sharePct: intervalTotal > 0 ? (weekVal / intervalTotal) * 100 : 0,
          isZero: obsCnt === 0 || weekVal === 0,
          isUnobserved: obsCnt === 0,
          observedDays: obsCnt,
          estimated: slice.some(x => x.estimated),
          resetCrossed: slice.some(x => x.resetCrossed),
          weekIdx: w, days: slice
        });
      }
    }

    let peakWeek = null;
    if (grouping === 'weekly') {
      rawItems.forEach(wItem => {
        if (wItem.tokens > 0 && (!peakWeek || wItem.tokens > peakWeek.tokens)) {
          peakWeek = { startDate: wItem.startDate, endDate: wItem.endDate, tokens: wItem.tokens, sharePct: wItem.sharePct };
        }
      });
    }

    const itemCount = rawItems.length;
    let accPct = 0;
    const segments = rawItems.map((item, idx) => {
      const equidistantPct = itemCount <= 1 ? 50 : ((idx + 0.5) / itemCount) * 100;
      const widthPct = intervalTotal > 0 && item.tokens > 0 ? (item.tokens / intervalTotal) * 100 : 0;
      const startPct = accPct;
      accPct += widthPct;
      const centerPct = widthPct > 0 ? startPct + widthPct / 2 : equidistantPct;
      return {
        ...item, equidistantPct, stripWidthPct: widthPct, stripStartPct: startPct,
        stripEndPct: accPct, stripCenterPct: centerPct, isPeak: false, peakRank: 0
      };
    });

    const topPeaks = segments.filter(s => s.tokens > 0).slice().sort((a, b) => (b.tokens - a.tokens) || (a.idx - b.idx)).slice(0, 3);
    topPeaks.forEach((p, rankIdx) => { segments[p.idx].isPeak = true; segments[p.idx].peakRank = rankIdx + 1; });
    const mergedPeakSpans = [];
    for (const seg of topPeaks.slice().sort((a, b) => a.idx - b.idx)) {
      const last = mergedPeakSpans[mergedPeakSpans.length - 1];
      if (last && seg.idx === last._lastIdx + 1) {
        last.endDate = seg.endDate;
        last.tokens += seg.tokens;
        last.sharePct = intervalTotal > 0 ? (last.tokens / intervalTotal) * 100 : 0;
        last.count += 1;
        last.isMerged = true;
        last.itemKeys.push(seg.key);
        last._lastIdx = seg.idx;
      } else {
        mergedPeakSpans.push({
          startDate: seg.startDate, endDate: seg.endDate, tokens: seg.tokens, sharePct: seg.sharePct,
          count: 1, isMerged: false, itemKeys: [seg.key], _lastIdx: seg.idx
        });
      }
    }

    return {
      startDate: startYmd, endDate: endYmd, totalDays,
      observedDays, activeDays, zeroDays: zeroObservedDays, unobservedDays,
      intervalTotal, hasEstimated, hasReset,
      grouping, dailyEntries, segments, topPeaks,
      mergedPeakSpans: mergedPeakSpans.map(({ _lastIdx, ...rest }) => rest),
      peakDay, peakWeek, concentration: null, concentrationOmittedReason: null,
      ruler: omQuotaBuildCumRuler(intervalTotal, st.lang)
    };
  }

  function buildCumSlices(dim, spanEntries, totalRef, todayKey, helpers) {
    const slices = [];
    const safeRef = Math.max(0.0001, totalRef);
    const pctShare = (v, denom = safeRef) => `${((v / Math.max(0.0001, denom)) * 100).toFixed(1)}%`;

    if (dim === 'slot') {
      const ranges = times();
      const sums = [0, 0, 0, 0];
      const activeCounts = [0, 0, 0, 0];
      for (const e of spanEntries) {
        if (!e.observed) continue;
        const vals = slots(e.date);
        vals.forEach((v, idx) => {
          if (Number.isFinite(v) && v > 0) {
            sums[idx] += v;
            activeCounts[idx] += 1;
          }
        });
      }
      const slotTotal = sums.reduce((a, b) => a + b, 0);
      const order = [0, 1, 2, 3].sort((a, b) => sums[b] - sums[a]);
      const lvOrder = [5, 4, 3, 2];
      const rankMap = new Map(order.map((slotIdx, rank) => [slotIdx, lvOrder[rank] || 2]));
      for (let i = 0; i < 4; i++) {
        slices.push({
          name: `${period(i)} ${ranges[i]}`,
          tokens: sums[i],
          pct: slotTotal > 0 ? pctShare(sums[i], slotTotal) : '0.0%',
          lv: rankMap.get(i) || 2,
          sub: t('observedDays', { observed: activeCounts[i] })
        });
      }
      return slices;
    }

    if (dim === 'pool') {
      const startD = spanEntries[0]?.date || '';
      const endD = spanEntries[spanEntries.length - 1]?.date || todayKey;
      const pools = availablePools();
      const rows = pools.map(pKey => {
        const pMap = data().byPool?.[pKey]?.dailyMap || {};
        let sumPp = 0;
        let obsCnt = 0;
        for (const [dk, rec] of Object.entries(pMap)) {
          if (dk < startD || dk > endD || dk > todayKey) continue;
          if (!rec || !Number.isFinite(rec.totalPp)) continue;
          obsCnt += 1;
          sumPp += Math.max(0, rec.totalPp);
        }
        return { pKey, name: poolDisplayName(pKey), tokens: sumPp, obsCnt };
      }).sort((a, b) => b.tokens - a.tokens);
      const poolSum = rows.reduce((s, r) => s + r.tokens, 0) || safeRef;
      const lvMap = [5, 4, 3, 2];
      rows.slice(0, 4).forEach((r, idx) => {
        slices.push({
          name: r.name,
          tokens: r.tokens,
          pct: pctShare(r.tokens, poolSum),
          lv: lvMap[idx] || 2,
          sub: t('observedDays', { observed: r.obsCnt })
        });
      });
      return slices;
    }

    if (dim === 'month') {
      const byMonth = new Map();
      for (const e of spanEntries) {
        if (!e.observed || e.tokens <= 0) continue;
        const ym = e.date.slice(0, 7);
        const cur = byMonth.get(ym) || { ym, tokens: 0, obsDays: 0 };
        cur.tokens += e.tokens;
        cur.obsDays += 1;
        byMonth.set(ym, cur);
      }
      const sortedMo = Array.from(byMonth.values()).sort((a, b) => b.tokens - a.tokens);
      sortedMo.slice(0, 3).forEach((m, idx) => {
        const [yy, mm] = m.ym.split('-');
        slices.push({
          name: helpers.formatYearMonth(Number(yy), Number(mm)),
          tokens: m.tokens,
          pct: pctShare(m.tokens),
          lv: [5, 4, 3][idx] || 2,
          sub: t('observedDays', { observed: m.obsDays })
        });
      });
      if (sortedMo.length > 3) {
        const rest = sortedMo.slice(3);
        const rTok = rest.reduce((s, x) => s + x.tokens, 0);
        const rDays = rest.reduce((s, x) => s + x.obsDays, 0);
        slices.push({
          name: helpers.tr('hmDyn.otherMonths', { n: rest.length }, `Other ${rest.length} months`),
          tokens: rTok,
          pct: pctShare(rTok),
          lv: 2,
          sub: t('observedDays', { observed: rDays })
        });
      }
      return slices;
    }

    // week
    const byWeek = new Map();
    for (const e of spanEntries) {
      if (!e.observed || e.tokens <= 0) continue;
      const dt = omHmParseYmd(e.date);
      if (!dt) continue;
      const mon = omHmGetMondayOfWeek(dt);
      const wkKey = omHmFormatYmd(mon);
      const wn = omHmGetIsoWeekNum(mon);
      const cur = byWeek.get(wkKey) || { wkKey, wn, sun: omHmFormatYmd(omHmAddDays(mon, 6)), tokens: 0, activeDays: 0 };
      cur.tokens += e.tokens;
      cur.activeDays += 1;
      byWeek.set(wkKey, cur);
    }
    const sortedWk = Array.from(byWeek.values()).sort((a, b) => b.tokens - a.tokens);
    sortedWk.slice(0, 3).forEach((w, idx) => {
      const tag = idx === 0
        ? helpers.tr('hmDyn.peakWeek', null, 'Peak')
        : (idx === 1 ? helpers.tr('hmDyn.runnerUpWeek', null, '2nd') : helpers.tr('hmDyn.activeShort', null, 'High'));
      slices.push({
        name: `W${String(w.wn).padStart(2, '0')} ${tag}`,
        tokens: w.tokens,
        pct: pctShare(w.tokens),
        lv: [5, 4, 3][idx] || 2,
        sub: omHmIsolateRtl(`${omHmFormatShortDot(w.wkKey)}–${omHmFormatShortDot(w.sun)}`, st.lang)
      });
    });
    if (sortedWk.length > 3) {
      const rest = sortedWk.slice(3);
      const rTok = rest.reduce((s, x) => s + x.tokens, 0);
      const rDays = rest.reduce((s, x) => s + x.activeDays, 0);
      slices.push({
        name: helpers.tr('hmDyn.otherWeeks', { n: rest.length }, `Other ${rest.length} weeks`),
        tokens: rTok,
        pct: pctShare(rTok),
        lv: 2,
        sub: helpers.tr('hmDyn.activeDaysCount', { n: rDays }, `${rDays} active days`)
      });
    }
    return slices;
  }

  function buildCumBuckets(spanEntries, scaleSpec, totalRef) {
    const groups = { l4: [], l3: [], l2: [], l1: [], zero: [] };
    const classify = (entry) => {
      if (!entry || !entry.observed || !(entry.tokens > 0)) return 'zero';
      const lv = scaleSpec.resolveLevel(entry.tokens);
      return lv >= 1 && lv <= 4 ? 'l' + lv : 'zero';
    };
    for (const d of spanEntries) groups[classify(d)].push(d);
    const safeRef = Math.max(0.0001, totalRef);
    const sumVal = arr => arr.reduce((s, x) => s + (x.observed ? x.tokens : 0), 0);
    const rawRanges = scaleSpec.rawRangeLabels || scaleSpec.rangeLabels;
    const zeroTitle = `${omQuotaIsolateMath('0%', st.lang)} / ${t('unobserved')}`;
    const defs = [
      { id: 'l4', name: omQuotaIsolateMath(`L4 · ${rawRanges[4]}`, st.lang), title: omQuotaIsolateMath(`L4 · ${rawRanges[4]}`, st.lang), exactRange: rawRanges[4], arr: groups.l4, dot: 'var(--om-hm-lvl-4)' },
      { id: 'l3', name: omQuotaIsolateMath(`L3 · ${rawRanges[3]}`, st.lang), title: omQuotaIsolateMath(`L3 · ${rawRanges[3]}`, st.lang), exactRange: rawRanges[3], arr: groups.l3, dot: 'var(--om-hm-lvl-3)' },
      { id: 'l2', name: omQuotaIsolateMath(`L2 · ${rawRanges[2]}`, st.lang), title: omQuotaIsolateMath(`L2 · ${rawRanges[2]}`, st.lang), exactRange: rawRanges[2], arr: groups.l2, dot: 'var(--om-hm-lvl-2)' },
      { id: 'l1', name: omQuotaIsolateMath(`L1 · ${rawRanges[1]}`, st.lang), title: omQuotaIsolateMath(`L1 · ${rawRanges[1]}`, st.lang), exactRange: rawRanges[1], arr: groups.l1, dot: 'var(--om-hm-lvl-1)' },
      { id: 'zero', name: zeroTitle, title: zeroTitle, exactRange: rawRanges[0] || '0%', arr: groups.zero, dot: 'var(--om-hm-lvl-0)' }
    ].map(b => {
      const val = sumVal(b.arr);
      return { ...b, days: b.arr.length, tokens: val, pct: totalRef > 0 ? ((val / safeRef) * 100).toFixed(1) : '0.0' };
    });
    return { bucketDefs: defs, classify };
  }

  function bindRovingGrid(cellEntries, view) {
    const entries = Array.isArray(cellEntries) ? cellEntries : [];
    const focusable = [];
    for (const entry of entries) {
      if (!entry?.cell) continue;
      entry.cell.tabIndex = -1;
      if (!entry.cell.disabled) focusable.push(entry);
    }
    if (!focusable.length) return;
    let current = focusable.find(e => e.key === st.selectedDate) || focusable[focusable.length - 1];
    current.cell.tabIndex = 0;
    const moves = view === 'daily_2'
      ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
      : { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    focusable.forEach((entry, idx) => {
      entry.cell.addEventListener('focus', () => {
        if (current && current.cell !== entry.cell) current.cell.tabIndex = -1;
        entry.cell.tabIndex = 0;
        current = entry;
      });
      entry.cell.addEventListener('keydown', (ev) => {
        const nextIdx = ev.key === 'Home' ? 0
          : ev.key === 'End' ? focusable.length - 1
          : (moves[ev.key] !== undefined ? idx + moves[ev.key] : -1);
        if (focusable[nextIdx]) {
          ev.preventDefault();
          focusable[nextIdx].cell.focus();
        }
      });
    });
  }

  function createMetricAdapter(todayKey, effectiveScale) {
    choosePool();
    const obsMap = observedDaily(todayKey);
    const scaleSpec = omQuotaScaleForDays(obsMap, state.config, st.lang);

    const getDayRecord = (dk) => {
      if (!dk || (todayKey && dk > todayKey)) return null;
      const rec = obsMap[dk];
      return rec && Number.isFinite(rec.totalPp) ? rec : null;
    };
    const isObserved = (dk) => Boolean(getDayRecord(dk));
    const getDayValue = (dk) => {
      const rec = getDayRecord(dk);
      return rec ? rec.totalPp : null;
    };
    const getDayMeta = (dk) => {
      const rec = getDayRecord(dk);
      return {
        observed: Boolean(rec),
        estimated: Boolean(rec?.estimated),
        resetCrossed: Boolean(rec?.resetCrossed),
        subagentTokenSharePct: Number.isFinite(rec?.subagentTokenSharePct) ? rec.subagentTokenSharePct : null,
        slots: slots(dk),
        raw: rec
      };
    };
    const formatAnnotated = (val, metaOrFlags) => {
      if (!Number.isFinite(val)) return '—';
      const est = metaOrFlags?.estimated || metaOrFlags?.hasEstimated;
      const rst = metaOrFlags?.resetCrossed || metaOrFlags?.hasReset;
      return (est ? '≈ ' : '') + pct(val) + (rst ? ' · ' + t('reset') : '');
    };
    const formatSignedAnnotated = (val, metaOrFlags) => {
      if (!Number.isFinite(val)) return '—';
      const est = metaOrFlags?.estimated || metaOrFlags?.hasEstimated;
      const rst = metaOrFlags?.resetCrossed || metaOrFlags?.hasReset;
      return (est ? '≈ ' : '') + isolate('+' + Number(val.toFixed(6)) + '%') + (rst ? ' · ' + t('reset') : '');
    };
    const rulerTitle = (rawLabel) => {
      const rangeStr = omQuotaIsolateMath('10% – 10000%', st.lang);
      const replaced = String(rawLabel || '').replace(/([（(])[^（）()]*[–—-][^（）()]*([）)])/, (_, l, r) => l + rangeStr + r);
      return replaced && replaced !== rawLabel ? replaced : `${t('quota')} (${rangeStr})`;
    };
    const decorateExtraDayCell = (el, dk, observed, baseLevel, isFuture, titleText, dashUnobs = false) => {
      el.setAttribute('data-quota-day-cell', 'true');
      el.setAttribute('data-date', dk);
      el.setAttribute('data-observed', String(observed));
      el.setAttribute('data-level', String(baseLevel));
      el.setAttribute('data-heat-color', effectiveScale[baseLevel] || '');
      if (titleText != null) el.title = titleText;
      if (!isFuture && observed) {
        el.style.backgroundColor = `var(--om-hm-lvl-${baseLevel})`;
      } else if (dashUnobs && !isFuture && !observed) {
        el.style.backgroundColor = 'transparent';
        el.style.border = '1px dashed var(--om-hm-border)';
      }
    };
    const appendUnobservedDot = (parentEl, svgFactory, cxVal, cyVal, dateStr, r = 2.1, dash = '1.5 1.5') => {
      const uDot = svgFactory('circle');
      uDot.setAttribute('cx', Number(cxVal).toFixed(1));
      uDot.setAttribute('cy', Number(cyVal).toFixed(1));
      uDot.setAttribute('r', String(r));
      uDot.setAttribute('fill', 'none');
      uDot.setAttribute('stroke', 'var(--om-hm-m-future)');
      uDot.setAttribute('stroke-width', '1');
      uDot.setAttribute('stroke-dasharray', dash);
      uDot.setAttribute('data-om-hm-unobserved-dot', dateStr);
      parentEl.appendChild(uDot);
    };
    const formatTotal = (val, hasEstimated = false, hasObserved = true) => {
      if (!hasObserved || !Number.isFinite(val)) return '—';
      return (hasEstimated ? '≈ ' : '') + pct(val);
    };
    const decorateDayCell = (cell, item, copy, statusSuffix = '', styleMode = 'classic') => {
      cell.setAttribute('data-observed', String(item.observed));
      cell.setAttribute('data-quota-pp', item.observed ? String(item.val) : '');
      if (item.isFuture) cell.disabled = true;
      const lbl = item.isFuture
        ? `${item.key}${statusSuffix} · ${copy.futureTip}`
        : (item.observed
          ? `${item.key}${statusSuffix} · ${formatAnnotated(item.val, item.meta)}`
          : `${item.key}${statusSuffix} · ${t('missing')}`);
      cell.title = lbl;
      cell.setAttribute('aria-label', lbl);
      if (styleMode !== 'classic' && !item.isFuture && item.observed) {
        const lv = item.baseLevel ?? 0;
        cell.style.backgroundColor = `var(--om-hm-lvl-${lv})`;
        if (styleMode === 'd2' && typeof omQuotaCellText === 'function') {
          cell.style.color = omQuotaCellText(effectiveScale[lv] || '');
        }
      }
    };
    const buildDayBannerProps = (dk, opts = {}) => {
      const { copy, tr, peakKey, spanTotalTok, isFut, isD2, wdText, spItem, isLocked, onClear } = opts;
      const meta = getDayMeta(dk);
      const val = meta.observed ? getDayValue(dk) : null;
      const lv = meta.observed ? (st.lastQuotaScaleSpec || scaleSpec).resolveLevel(val) : 0;
      const badge = (peakKey && dk === peakKey && meta.observed)
        ? (isD2
          ? tr('hmDyn.peakSummary', { date: dk, val: pct(val) }, `Peak ${pct(val)}`)
          : tr('hmDyn.peakDay', null, 'Peak Day'))
        : (isFut ? copy.futureTip : (!meta.observed ? t('missing') : (val === 0
          ? tr(isD2 ? 'hmDyn.zeroCellShort' : 'hmDyn.zeroUsage', null, isD2 ? 'Zero usage' : 'Zero Usage')
          : (isD2
            ? (copy.activeDaysLabel || tr('hmDyn.activeShort', null, 'Active'))
            : `${tr('hmDyn.activeShort', null, 'Active')} · L${lv}`))));
      let s3 = '';
      if (isD2) {
        s3 = meta.observed && spanTotalTok > 0 && val > 0 ? `${copy.cumShareLbl} ${((val / spanTotalTok) * 100).toFixed(1)}%` : '';
      } else {
        s3 = meta.observed && spItem && spanTotalTok > 0
          ? omHmIsolateRtl(`${((val / spanTotalTok) * 100).toFixed(1)}% · ${copy.cumTotalLbl} ${compactPct(spItem.cumTokens)}`, st.lang)
          : (meta.observed ? '' : t('missing'));
      }
      return {
        title: isD2 ? `${dk} (${wdText || ''})` : dk,
        badge,
        s1: `${t('total')}: ${meta.observed ? formatAnnotated(val, meta) : '—'}`,
        s2: meta.subagentTokenSharePct != null ? `${t('child')} ${pct(meta.subagentTokenSharePct)}` : '',
        s3,
        isLocked,
        onClear
      };
    };
    const fillMonthTooltip = (tipEl, dayObj, monthStats, extraLeft, extraRight) => {
      if (!dayObj.observed) {
        node(tipEl, 'div', 'om-hm-m-tip-sub', t('missing'));
        return;
      }
      const val = dayObj.tokens || 0;
      const mainRow = node(tipEl, 'div', 'om-hm-m-tip-main');
      node(mainRow, 'span', 'om-hm-m-tip-val', formatAnnotated(val, dayObj));
      const mainSub = node(mainRow, 'span', 'om-hm-m-tip-sub');
      if (val === 0) {
        mainSub.textContent = omHmMonthT(st.lang, 'profile.month.zeroUsage');
      } else if (monthStats.dailyAvg > 0) {
        const vsAvg = ((val - monthStats.dailyAvg) / monthStats.dailyAvg) * 100;
        mainSub.textContent = omHmMonthT(st.lang, 'profile.month.vsAvgFmt', {
          sign: vsAvg >= 0 ? '+' : '',
          pct: Math.round(vsAvg)
        });
      }
      const kvGrid = node(tipEl, 'div', 'om-hm-m-tip-grid');
      const slotVals = slots(dayObj.date);
      const slotRanges = times();
      for (let si = 0; si < 4; si++) {
        const kv = node(kvGrid, 'div', 'om-hm-m-tip-kv');
        node(kv, 'span', 'om-hm-m-tip-k', slotRanges[si]);
        node(kv, 'span', 'om-hm-m-tip-v', Number.isFinite(slotVals[si]) ? pct(slotVals[si]) : '—');
      }
      const subExtraL = extraLeft || (Number.isFinite(dayObj.subagentTokenSharePct) ? t('child') : '');
      const subExtraR = extraRight || (Number.isFinite(dayObj.subagentTokenSharePct) ? pct(dayObj.subagentTokenSharePct) : '');
      if (subExtraL || subExtraR) {
        const ex = node(tipEl, 'div', 'om-hm-m-tip-extra');
        node(ex, 'span', '', subExtraL);
        node(ex, 'span', 'om-hm-m-tip-v', subExtraR);
      }
    };
    const populateSummaryBar = (sumBar, summaryDateKeys, range, activeSubviewId, copy, addSumItem) => {
      let qTotalPp = 0;
      let qObsDays = 0;
      let qActDays = 0;
      let qHasEst = false;
      for (const dk of summaryDateKeys) {
        if (todayKey && dk > todayKey) continue;
        const qRec = getDayRecord(dk);
        if (!qRec) continue;
        qObsDays += 1;
        qTotalPp += qRec.totalPp;
        if (qRec.totalPp > 0) qActDays += 1;
        if (qRec.estimated) qHasEst = true;
      }
      sumBar.setAttribute('data-summary-tokens', String(qTotalPp));
      sumBar.setAttribute('data-summary-quota-pp', String(qTotalPp));
      sumBar.setAttribute('data-summary-active-days', String(qActDays));
      sumBar.setAttribute('data-summary-observed-days', String(qObsDays));
      if (range !== 'all' || activeSubviewId !== 'cum_1') {
        addSumItem(copy.summaryTotalPrefix, formatTotal(qTotalPp, qHasEst, qObsDays > 0), 'data-om-hm-sum-tokens');
      }
      addSumItem(copy.weekActiveDays, qObsDays ? `${qActDays} / ${qObsDays} ${copy.summaryDaysSuffix}` : '—', 'data-om-hm-sum-active-days');
      addSumItem(copy.summaryDailyAvgPrefix, qObsDays > 0 ? compactPct(qTotalPp / qObsDays) : '—', 'data-om-hm-sum-daily-avg');
      addSumItem(copy.summaryActiveAvgPrefix, qActDays > 0 ? `${compactPct(qTotalPp / qActDays)} (${qActDays} ${copy.summaryDaysSuffix})` : '—', 'data-om-hm-sum-active-avg');
    };
    const syncThresholdsInPlace = (cellByDate, nextSpec, copy, hooks = [], scaleOverride = null) => {
      if (!nextSpec) return;
      const liveScale = Array.isArray(scaleOverride) && scaleOverride.length === 5 ? scaleOverride : effectiveScale;
      st.lastQuotaScaleSpec = nextSpec;
      for (const [dk, cellNode] of cellByDate.entries()) {
        if (!cellNode || cellNode.getAttribute('data-observed') !== 'true') continue;
        const nextLvl = nextSpec.resolveLevel(getDayValue(dk));
        cellNode.setAttribute('data-level', String(nextLvl));
        cellNode.setAttribute('data-heat-color', liveScale[nextLvl] || '');
        if (cellNode.classList?.contains?.('om-v-d1-cell') || cellNode.classList?.contains?.('om-v-d2-day')) {
          cellNode.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
          if (cellNode.classList?.contains?.('om-v-d2-day') && typeof omQuotaCellText === 'function') {
            cellNode.style.color = omQuotaCellText(liveScale[nextLvl] || '');
          }
        }
      }
      const extraCells = wrap.querySelectorAll?.('[data-quota-day-cell="true"]') || [];
      for (const nodeEl of extraCells) {
        if (nodeEl.getAttribute('data-observed') !== 'true') continue;
        const dk = nodeEl.getAttribute('data-date');
        const nextLvl = nextSpec.resolveLevel(getDayValue(dk));
        nodeEl.setAttribute('data-level', String(nextLvl));
        nodeEl.setAttribute('data-heat-color', liveScale[nextLvl] || '');
        nodeEl.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
      }
      for (let l = 0; l < 5; l++) {
        const swNode = wrap.querySelector?.(`[data-om-hm-legend-lvl="${l}"]`);
        if (swNode) {
          const lvlLabel = (copy.paletteLvlSwatchLabels && copy.paletteLvlSwatchLabels[l]) || `${copy.paletteLevelPrefix} ${l + 1}`;
          const tierRange = nextSpec.tierRangeLabels[l] || '';
          swNode.setAttribute('data-range-label', tierRange);
          swNode.title = `${lvlLabel} · ${tierRange} · ${copy.paletteLegendTitle}`;
        }
        const rangeNode = wrap.querySelector?.(`[data-om-hm-lvl-range="${l}"]`);
        if (rangeNode) rangeNode.textContent = nextSpec.rangeLabels[l] || '';
      }
      for (const fn of hooks) {
        try { fn(nextSpec); } catch { }
      }
    };
    const syncCum4Preview = (bGrid, tracksPanel, spanEntries, totalRef, activeBucketFilter, nextSpec) => {
      const { bucketDefs, classify } = buildCumBuckets(spanEntries, nextSpec, totalRef);
      const byDate = new Map(spanEntries.map(d => [d.date, d]));
      for (const b of bucketDefs) {
        const card = bGrid.querySelector?.(`[data-om-v-bucket="${b.id}"]`);
        if (!card) continue;
        card.setAttribute('data-bucket-tokens', String(b.tokens));
        card.setAttribute('data-bucket-days', String(b.days));
        if (b.exactRange) card.setAttribute('data-range-label', b.exactRange);
        if (b.title) card.title = b.title;
        const nameEl = card.querySelector?.('[data-om-v-bucket-name="true"]');
        const valEl = card.querySelector?.('[data-om-v-bucket-val="true"]');
        const subEl = card.querySelector?.('[data-om-v-bucket-sub="true"]');
        if (nameEl) nameEl.textContent = b.name;
        if (valEl) valEl.textContent = compactPct(b.tokens);
        if (subEl) subEl.textContent = omHmIsolateRtl(`${b.days}d · ${b.pct}%`, st.lang);
      }
      const items = tracksPanel.querySelectorAll?.('[data-quota-day-cell="true"]') || [];
      for (const el of items) {
        const d = byDate.get(el.getAttribute('data-date'));
        if (!d) continue;
        el.style.opacity = (activeBucketFilter === 'all' || classify(d) === activeBucketFilter) ? '1' : '0.15';
      }
    };

    return {
      isQuota: true,
      kind: 'quota',
      pool: state.pool,
      t,
      label: t,
      isolate,
      pct,
      compactPct,
      period,
      times,
      slots,
      scaleSpec,
      observedMap: obsMap,
      getDayRecord,
      isObserved,
      getDayValue,
      getDayMeta,
      resolveLevel: (val) => scaleSpec.resolveLevel(val),
      resolveCellColor: (lvl) => effectiveScale[lvl] || '',
      formatShort: (val) => Number.isFinite(val) ? pct(val) : '—',
      formatCompact: (val) => Number.isFinite(val) ? compactPct(val) : '—',
      formatWithUnit: (val) => Number.isFinite(val) ? pct(val) : '—',
      formatSignedDelta: (val) => Number.isFinite(val) ? '+' + pct(val) : '—',
      formatAnnotated,
      formatSignedAnnotated,
      formatTotal,
      rulerTitle,
      decorateDayCell,
      decorateExtraDayCell,
      appendUnobservedDot,
      buildDayBannerProps,
      fillMonthTooltip,
      populateSummaryBar,
      syncThresholdsInPlace,
      syncCum4Preview,
      buildMonthScaleContext: (days, scaleMode, lang) => omQuotaBuildMonthScaleContext(days, scaleMode, lang),
      buildCumRuler: (totalVal) => omQuotaBuildCumRuler(totalVal, st.lang),
      buildAdaptiveMilestones: (totalVal) => omQuotaComputeAdaptiveMilestones(totalVal),
      buildCumSummary: (startYmd, endYmd) => buildCumSummary(startYmd, endYmd, todayKey),
      getCumSliceDim: () => state.cumSliceDim,
      setCumSliceDim: (dim) => { state.cumSliceDim = dim; },
      getCumSliceDims: (tr) => [
        ['slot', t('bySlot')],
        ['pool', t('byPool')],
        ['month', tr('hmDyn.byMonth', null, 'By Month')],
        ['week', tr('hmDyn.byWeek', null, 'By Week')]
      ],
      buildCumSlices: (dim, spanEntries, totalRef, helpers) => buildCumSlices(dim, spanEntries, totalRef, todayKey, helpers),
      getCumBucketFilter: () => state.cumBucketFilter,
      setCumBucketFilter: (f) => { state.cumBucketFilter = f; },
      buildCumBuckets: (spanEntries, totalRef) => buildCumBuckets(spanEntries, scaleSpec, totalRef),
      renderDayDetailBody: (detailEl, dk, isFutureSel) => {
        if (isFutureSel) {
          node(detailEl, 'div', 'om-qa-note', t('missing'));
          return;
        }
        detail(detailEl, dk, true);
      },
      bindRovingGrid
    };
  }

  return {
    header,
    bounds,
    nav,
    isQuota,
    isLine,
    detail,
    slots,
    quotaWindow,
    drawLines,
    renderBanners,
    renderFooterExtras,
    renderPaletteThresholdBar,
    createMetricAdapter,
    getThresholdConfig,
    setThresholdConfig,
    syncExternalThresholdConfig,
    t
  };
}

function omQuotaCellText(color) {
  const match = /^#([\da-f]{6})$/i.exec(color);
  if (!match) return 'var(--om-hm-text)';
  const channels = match[1].match(/../g).map(h => {
    const s = parseInt(h, 16) / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722 > .179 ? '#000' : '#fff';
}

function omQuotaActivityStyles() {
  return `
    .om-hm-wrap [hidden].om-hm-win-nav, .om-hm-wrap [hidden].om-hm-first-badge { display:none !important }
    .om-hm-wrap[data-activity-metric] .om-hm-header {
      display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px 12px
    }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-hm-title-group { min-width:0 }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-qa-tools { justify-self:end }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-hm-ranges { grid-column:1 / -1; justify-self:start }
    @container om-hm-wrap (max-width: 560px) {
      .om-hm-wrap[data-activity-metric] .om-hm-header { grid-template-columns:minmax(0,1fr) }
      .om-hm-wrap[data-activity-metric] .om-hm-header > .om-qa-tools { justify-self:start }
    }
    .om-qa { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; color:var(--om-hm-text); font-size:12px; font-variant-numeric:tabular-nums }
    .om-qa-banners, .om-qa-extras { display:flex; flex-direction:column; gap:6px }
    .om-qa-banners { margin-bottom:2px }
    .om-qa-extras { margin-top:2px }
    .om-qa-sampling-hint {
      display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;
      padding:7px 10px; border-radius:8px; background:var(--om-hm-surface); border:1px dashed var(--om-hm-border)
    }
    .om-qa-settings-link { font-size:11px; min-height:24px; padding:2px 8px }
    .om-qa-tools, .om-qa-toolbar, .om-qa-readout {
      display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0
    }
    .om-qa-toolbar { justify-content:space-between; gap:8px }
    .om-qa-seg {
      display:inline-flex; align-items:center; flex-wrap:wrap; gap:2px; padding:2px;
      border-radius:999px; border:1px solid var(--om-hm-border); background:var(--om-hm-surface)
    }
    .om-qa-btn, .om-qa-date, .om-qa-pool {
      appearance:auto; box-sizing:border-box; font:inherit; font-size:12px; font-weight:400; color:var(--om-hm-text); line-height:1.35;
      font-variant-numeric:tabular-nums;
      border:1px solid var(--om-hm-border); border-radius:7px; background:var(--om-hm-surface); min-height:28px;
      max-width:100%; padding:4px 8px; cursor:pointer;
      transition:border-color .15s ease, background-color .15s ease, color .14s ease, transform .12s ease
    }
    .om-qa-seg > .om-qa-btn {
      border-color:transparent; border-radius:999px; background:transparent; color:var(--om-hm-muted);
      min-height:24px; padding:3px 10px; font-size:11.5px; line-height:1.25
    }
    .om-qa-seg > .om-qa-btn:not(:disabled):hover { color:var(--om-hm-text); border-color:transparent }
    .om-qa-seg > .om-qa-btn[aria-pressed=true] {
      border-color:transparent; font-weight:450; color:var(--om-hm-text);
      background:color-mix(in srgb,var(--om-hm-accent) 22%,transparent)
    }
    .om-qa-pool-trigger { min-width:112px; height:28px }
    .om-qa-date { cursor:text }
    .om-qa-pool option { background:var(--card,#1c1c21) }
    .om-hm-wrap[data-theme=light] .om-qa-pool option { background:var(--card,#fff) }
    .om-qa-btn[aria-pressed=true] {
      font-weight:500; border-color:color-mix(in srgb,var(--om-hm-accent) 48%,var(--om-hm-border));
      background:color-mix(in srgb,var(--om-hm-accent) 11%,var(--om-hm-surface))
    }
    .om-qa-btn:not(:disabled):hover, .om-qa-pool:hover { border-color:var(--om-hm-text) }
    .om-qa-btn:active:not(:disabled) { transform:scale(0.97) }
    .om-qa-btn:disabled, .om-qa-pool:disabled { opacity:.62; cursor:default }
    .om-qa-btn[data-qa-toggle]::before {
      display:inline-block; content:''; width:10px; height:10px; border-radius:50%; margin-inline-end:6px;
      background:var(--qa-key); box-shadow:0 0 0 1px var(--om-hm-border)
    }
    .om-qa-btn[data-qa-toggle][aria-pressed=false]::before { background:transparent; box-shadow:0 0 0 1px currentColor }
    .om-qa strong, .om-qa-detail strong, .om-qa-capacity strong, .om-qa-readout strong, .om-qa-extras strong, .om-hm-day-detail strong {
      font-weight:500; font-variant-numeric:tabular-nums
    }
    .om-qa :focus-visible, .om-qa-tools :focus-visible {
      outline:2px solid var(--om-hm-text); outline-offset:2px; position:relative; z-index:1
    }
    .om-hm-cell.is-unobserved,
    .om-v-d1-cell.is-unobserved,
    .om-v-d2-day.is-unobserved,
    .om-v-w1-cell.is-unobserved,
    .om-v-w2-cell.is-unobserved,
    .om-v-c3-wcell.is-unobserved,
    .om-v-c4-tcell.is-unobserved {
      background:transparent !important;
      border:1px dashed var(--om-hm-border) !important;
      box-shadow:none;
      color:var(--om-hm-muted);
    }
    .om-v-micro-bar.is-unobserved {
      height:4px !important;
      border-radius:2px;
      background:transparent !important;
      border:1px dashed var(--om-hm-border);
      opacity:.75;
    }
    .om-v-c4-buckets.is-cols-5 {
      grid-template-columns:repeat(5,minmax(0,1fr));
    }
    @container om-hm-wrap (max-width: 780px) {
      .om-v-c4-buckets.is-cols-5 { grid-template-columns:repeat(3,minmax(0,1fr)); }
    }
    @container om-hm-wrap (max-width: 480px) {
      .om-v-c4-buckets.is-cols-5 { grid-template-columns:repeat(2,minmax(0,1fr)); }
    }
    .om-qa-detail, .om-qa-readout {
      border:1px solid var(--om-hm-border); border-radius:10px; padding:12px; background:var(--om-hm-surface);
      font-variant-numeric:tabular-nums
    }
    .om-hm-day-detail > .om-qa-detail {
      border:0; border-radius:0; padding:0; background:transparent; margin-top:6px
    }
    .om-hm-day-detail > .om-qa-detail > .om-qa-detail-head > strong { display:none }
    .om-hm-day-detail > .om-qa-detail > .om-qa-detail-head:not([data-qa-has-badges="true"]) { display:none }
    .om-qa-detail, .om-qa-slot { display:grid; gap:10px }
    .om-qa-slots { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,136px),1fr)); gap:12px }
    .om-qa-slot { gap:5px; overflow-wrap:anywhere }
    .om-qa-slot > span { font-size:11.5px; color:var(--om-hm-muted); line-height:1.35 }
    .om-qa-slot > strong { font-size:13px; color:var(--om-hm-text); line-height:1.35 }
    .om-qa-readout { gap:8px 16px }
    .om-qa-track { width:100%; height:5px; border-radius:4px; background:var(--om-hm-border); overflow:hidden }
    .om-qa-track i { display:block; height:100%; border-radius:inherit; background:var(--om-hm-accent) }
    .om-qa-chart { display:block; width:100%; height:auto; max-height:360px; overflow:visible; direction:ltr }
    .om-qa-chart text { font:inherit; font-size:11px; fill:var(--om-hm-text); font-variant-numeric:tabular-nums }
    .om-qa-chart rect { cursor:pointer; touch-action:pan-y }
    .om-qa-capacity { padding:10px 0 2px; border-top:1px solid var(--om-hm-border); overflow-wrap:anywhere; line-height:1.5; font-size:12px; color:var(--om-hm-text); font-variant-numeric:tabular-nums }
    .om-qa-capacity > summary { list-style:none; cursor:pointer; font-weight:500; color:var(--om-hm-text); width:fit-content; max-width:100%; user-select:none }
    .om-qa-capacity > summary::-webkit-details-marker { display:none }
    .om-qa-capacity > summary::before {
      content:''; display:inline-block; width:6px; height:6px; margin-inline-end:8px; vertical-align:middle;
      border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; opacity:.72;
      transform:translateY(-2px) rotate(45deg); transition:transform 160ms ease, opacity 140ms ease
    }
    .om-qa-capacity[open] > summary::before { transform:translateY(1px) rotate(225deg); opacity:.95 }
    .om-qa-capacity > summary:hover::before { opacity:1 }
    .om-qa-capacity > summary:focus-visible { outline:2px solid var(--om-hm-accent); outline-offset:2px; border-radius:4px }
    @media (prefers-reduced-motion:reduce) { .om-qa-capacity > summary::before { transition:none } }
    .om-qa-capacity > summary strong { margin-inline-start:6px; font-weight:500 }
    .om-qa-capacity > summary .om-qa-note { display:block; margin-top:3px; font-weight:400 }
    .om-qa-capacity:not([open]) > summary .om-qa-note:not([data-qa-insufficient]) { display:none }
    .om-qa-capacity:not([open]) > summary [data-qa-insufficient] { display:inline; margin-inline-start:6px; margin-top:0 }
    .om-qa-capacity[open] > summary, .om-qa-rate { margin-bottom:5px }
    .om-qa-capacity-body { display:grid; gap:4px; margin-top:4px }
    .om-qa-rate { margin-top:4px }
    .om-qa-models { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr)); gap:8px; margin:8px 0 }
    .om-qa-model { display:grid; gap:3px; padding:8px 12px; border-radius:7px; background:var(--om-hm-surface); border:1px solid var(--om-hm-border) }
    .om-qa-model bdi { font-size:11.5px; color:var(--om-hm-muted); font-weight:400 }
    .om-qa-model strong { font-size:13.5px; font-weight:500; font-variant-numeric:tabular-nums; direction:ltr; unicode-bidi:isolate; text-align:match-parent }
    .om-qa-note { font-size:12px; color:var(--om-hm-muted); line-height:1.5; margin:0; font-weight:400 }
    .om-qa-error { font-size:11px; color:var(--om-hm-text); font-weight:500; margin-top:4px }
    .om-qa-threshold-inp[aria-invalid=true] { outline:1.5px solid var(--om-hm-accent); border-radius:3px }
    @media (forced-colors:active) {
      .om-hm-cell[data-observed=true], .om-v-d1-cell[data-observed=true], .om-v-d2-day[data-observed=true], .om-qa-btn[aria-pressed=true] { border:2px solid Highlight }
      .om-qa-chart path, .om-qa-chart circle { stroke:CanvasText }
    }
  `;
}
