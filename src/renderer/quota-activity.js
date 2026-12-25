const OM_QUOTA_THRESHOLD_STORAGE_KEY = 'ag_quota_heat_threshold_config_v1';
let omQuotaDomUidSeq = 0;
let omQuotaEditedThresholds = null;
let omQuotaEditedAccountKey = '';
let omQuotaPendingThresholdSave = null;
let omQuotaSavingThresholds = false;
let omQuotaThresholdSaveFailed = false;
let omQuotaLastCommittedThresholds = null;
let omQuotaInFlightRollback = null;
let omQuotaDraftEpoch = 0;

function omQuotaNormalizeAccountKey(raw) {
  return String(raw || '').trim().toLowerCase();
}

function omQuotaResolveAccountKey(dataObj, optsObj) {
  const raw = dataObj?.quotaLedger?.accountScopeKey
    || dataObj?.accountScopeKey
    || optsObj?.accountScopeKey
    || dataObj?.email
    || optsObj?.accountEmail
    || '';
  return omQuotaNormalizeAccountKey(raw);
}

function omQuotaCloneThresholds(cfg) {
  const clean = omQuotaScale(cfg);
  return { mode: clean.mode, thresholdsPct: clean.thresholdsPct.slice() };
}

function omQuotaWriteLocalThresholds(snapshot) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OM_QUOTA_THRESHOLD_STORAGE_KEY, JSON.stringify(snapshot));
    }
  } catch { }
  omQuotaUpdateBootThresholds(snapshot);
}

function omQuotaDispatchThresholdChange(snapshot) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ag-quota-heatmap-threshold-change', {
        detail: { mode: snapshot.mode, thresholdsPct: snapshot.thresholdsPct.slice() }
      }));
    }
  } catch { }
}

function omQuotaResetThresholdDraft(nextAccountKey = '') {
  omQuotaDraftEpoch += 1;
  omQuotaEditedThresholds = null;
  omQuotaEditedAccountKey = omQuotaNormalizeAccountKey(nextAccountKey);
  omQuotaPendingThresholdSave = null;
  omQuotaThresholdSaveFailed = false;
  omQuotaInFlightRollback = null;
}

function omQuotaIsolateMath(text, lang) {
  const isRtl = (typeof isRtlPanelLanguage === 'function')
    ? isRtlPanelLanguage(lang)
    : String(lang || '').toLowerCase().startsWith('ar');
  return isRtl && text ? '\u2066' + text + '\u2069' : text;
}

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

async function omQuotaPersistThresholds(config, meta = {}) {
  if (typeof saveSettingsPayloadBridge !== 'function') return;
  const epoch = omQuotaDraftEpoch;
  const nextSnapshot = omQuotaCloneThresholds(config);
  const rollbackBase = omQuotaValidScale(meta?.rollbackConfig)
    || omQuotaValidScale(omQuotaInFlightRollback)
    || omQuotaValidScale(omQuotaLastCommittedThresholds)
    || omQuotaScale(null);
  if (!omQuotaInFlightRollback) {
    omQuotaInFlightRollback = omQuotaCloneThresholds(rollbackBase);
  }
  omQuotaPendingThresholdSave = {
    config: nextSnapshot,
    accountKey: omQuotaNormalizeAccountKey(meta?.accountKey),
    onRollback: typeof meta?.onRollback === 'function' ? meta.onRollback : null,
    epoch
  };
  if (omQuotaSavingThresholds) return;
  omQuotaSavingThresholds = true;
  try {
    while (omQuotaPendingThresholdSave) {
      const job = omQuotaPendingThresholdSave;
      omQuotaPendingThresholdSave = null;
      if (job.epoch !== omQuotaDraftEpoch) continue;
      const quotaHeatThresholdConfig = job.config;
      omQuotaThresholdSaveFailed = false;
      let succeeded = false;
      try {
        const write = saveSettingsPayloadBridge({ uiPreferences: { quotaHeatThresholdConfig } });
        const result = write?.then ? await write : write;
        succeeded = Boolean(result && result.ok !== false);
        omQuotaThresholdSaveFailed = !succeeded;
      } catch {
        omQuotaThresholdSaveFailed = true;
      }
      if (job.epoch !== omQuotaDraftEpoch) continue;
      if (succeeded) {
        omQuotaLastCommittedThresholds = omQuotaCloneThresholds(quotaHeatThresholdConfig);
        omQuotaInFlightRollback = omQuotaCloneThresholds(quotaHeatThresholdConfig);
        if (!omQuotaPendingThresholdSave) {
          omQuotaWriteLocalThresholds(quotaHeatThresholdConfig);
          if (typeof userActionSeq === 'number') userActionSeq++;
          omQuotaEditedThresholds = null;
          omQuotaEditedAccountKey = '';
          omQuotaInFlightRollback = null;
        }
      } else if (!omQuotaPendingThresholdSave) {
        const fallback = omQuotaCloneThresholds(omQuotaInFlightRollback || rollbackBase);
        omQuotaEditedThresholds = null;
        omQuotaEditedAccountKey = '';
        omQuotaInFlightRollback = null;
        omQuotaLastCommittedThresholds = omQuotaCloneThresholds(fallback);
        omQuotaWriteLocalThresholds(fallback);
        omQuotaDispatchThresholdChange(fallback);
        if (typeof job.onRollback === 'function') {
          try { job.onRollback(omQuotaCloneThresholds(fallback)); } catch { }
        }
      }
    }
  } finally {
    omQuotaSavingThresholds = false;
  }
}

function omQuotaPublishThresholds(cfg, opts = {}) {
  const snapshot = omQuotaCloneThresholds(cfg);
  const accountKey = omQuotaNormalizeAccountKey(opts?.accountKey);
  const prevCommitted = omQuotaValidScale(opts?.previousConfig)
    || omQuotaValidScale(omQuotaLastCommittedThresholds)
    || omQuotaLoadThresholdConfig(null, accountKey, { skipEdited: true });
  omQuotaWriteLocalThresholds(snapshot);
  if (opts?.persistHost !== false) {
    if (typeof userActionSeq === 'number') userActionSeq++;
    if (typeof saveSettingsPayloadBridge === 'function') {
      omQuotaEditedThresholds = omQuotaCloneThresholds(snapshot);
      omQuotaEditedAccountKey = accountKey;
      void omQuotaPersistThresholds(snapshot, {
        rollbackConfig: prevCommitted,
        accountKey,
        onRollback: opts?.onRollback
      });
    } else {
      omQuotaLastCommittedThresholds = omQuotaCloneThresholds(snapshot);
      omQuotaEditedThresholds = null;
      omQuotaEditedAccountKey = '';
    }
  } else {
    omQuotaLastCommittedThresholds = omQuotaCloneThresholds(snapshot);
  }
  if (opts?.dispatchEvent !== false) {
    omQuotaDispatchThresholdChange(snapshot);
  }
  return snapshot;
}

function omQuotaRestoreThresholdConfig(raw, opts = {}) {
  const accountKey = omQuotaNormalizeAccountKey(opts?.accountKey);
  if (omQuotaEditedThresholds) {
    const crossAccount = Boolean(accountKey && omQuotaEditedAccountKey && accountKey !== omQuotaEditedAccountKey);
    if (!crossAccount && !opts?.force) return false;
    omQuotaResetThresholdDraft(accountKey);
  }
  const config = omQuotaValidScale(raw);
  if (!config) return false;
  omQuotaPublishThresholds(config, { persistHost: false, dispatchEvent: true, accountKey });
  return true;
}

function omQuotaLoadThresholdConfig(explicitCfg = null, accountKey = '', opts = {}) {
  const cleanAccount = omQuotaNormalizeAccountKey(accountKey);
  if (cleanAccount && omQuotaEditedAccountKey && cleanAccount !== omQuotaEditedAccountKey) {
    omQuotaResetThresholdDraft(cleanAccount);
  }
  const fromExplicit = omQuotaValidScale(explicitCfg);
  if (fromExplicit) return fromExplicit;
  if (!opts?.skipEdited && omQuotaEditedThresholds) {
    return omQuotaCloneThresholds(omQuotaEditedThresholds);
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

const OM_QUOTA_MAX_DAILY_PP = 1000;
const OM_QUOTA_MAX_CUM_PP = 100000;
const OM_QUOTA_SCALE_CACHE_MAX = 32;
const omQuotaScaleMemoCache = new Map();
const omQuotaScaleMemoStats = {
  hits: 0,
  misses: 0,
  computations: 0,
  sorts: 0,
  evictions: 0
};

function omQuotaClampDailyPp(raw, maxPp = OM_QUOTA_MAX_DAILY_PP) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') {
    return null;
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isNaN(n)) return null;
  const ceiling = Number.isFinite(maxPp) && maxPp > 0 ? maxPp : OM_QUOTA_MAX_DAILY_PP;
  if (n === Infinity) return ceiling;
  if (n === -Infinity || n <= 0) return 0;
  return n > ceiling ? ceiling : n;
}

function omQuotaGetScaleCacheStats() {
  return {
    size: omQuotaScaleMemoCache.size,
    maxEntries: OM_QUOTA_SCALE_CACHE_MAX,
    hits: omQuotaScaleMemoStats.hits,
    misses: omQuotaScaleMemoStats.misses,
    computations: omQuotaScaleMemoStats.computations,
    sorts: omQuotaScaleMemoStats.sorts,
    evictions: omQuotaScaleMemoStats.evictions
  };
}

function omQuotaClearScaleCache() {
  omQuotaScaleMemoCache.clear();
  omQuotaScaleMemoStats.hits = 0;
  omQuotaScaleMemoStats.misses = 0;
  omQuotaScaleMemoStats.computations = 0;
  omQuotaScaleMemoStats.sorts = 0;
  omQuotaScaleMemoStats.evictions = 0;
  return omQuotaGetScaleCacheStats();
}

function omQuotaSaveThresholdConfig(cfg, opts = {}) {
  return omQuotaPublishThresholds(cfg, opts);
}

function omQuotaScaleForDays(map, cfg, lang = 'en') {
  const clean = omQuotaScale(cfg);
  const langKey = String(lang || 'en');
  let keyCount = 0;
  let posCount = 0;
  let firstKey = '';
  let lastKey = '';
  let sumPp = 0;
  let maxPp = 0;
  let sumSqPp = 0;
  if (map && typeof map === 'object') {
    for (const dk of Object.keys(map)) {
      keyCount += 1;
      if (!firstKey || dk < firstKey) firstKey = dk;
      if (!lastKey || dk > lastKey) lastKey = dk;
      const clamped = omQuotaClampDailyPp(map[dk]?.totalPp);
      if (clamped !== null && clamped > 0) {
        posCount += 1;
        sumPp += clamped;
        if (clamped > maxPp) maxPp = clamped;
        sumSqPp += clamped * clamped;
      }
    }
  }

  const cutsKey = `${clean.thresholdsPct[0]},${clean.thresholdsPct[1]},${clean.thresholdsPct[2]}`;
  const memoSig = `${keyCount}|${posCount}|${firstKey}|${lastKey}|${Math.round(sumPp * 1e6)}|${Math.round(maxPp * 1e6)}|${Math.round(sumSqPp * 1e6)}|${clean.mode}|${cutsKey}|${langKey}`;
  if (omQuotaScaleMemoCache.has(memoSig)) {
    const hitSpec = omQuotaScaleMemoCache.get(memoSig);
    omQuotaScaleMemoCache.delete(memoSig);
    omQuotaScaleMemoCache.set(memoSig, hitSpec);
    omQuotaScaleMemoStats.hits += 1;
    return hitSpec;
  }

  omQuotaScaleMemoStats.misses += 1;
  omQuotaScaleMemoStats.computations += 1;

  const relative = clean.mode === 'quantile' && posCount >= 4;
  let cuts;
  if (relative) {
    const positive = [];
    for (const dk of Object.keys(map)) {
      const clamped = omQuotaClampDailyPp(map[dk]?.totalPp);
      if (clamped !== null && clamped > 0) positive.push(clamped);
    }
    positive.sort((a, b) => a - b);
    omQuotaScaleMemoStats.sorts += 1;
    cuts = [1, 2, 3].map(n => positive[Math.ceil(n * positive.length / 4) - 1]);
  } else {
    cuts = clean.thresholdsPct.slice();
  }

  const resolveLevel = (value) => {
    const clamped = omQuotaClampDailyPp(value);
    if (clamped === null || !(clamped > 0)) return 0;
    let lvl = 1;
    for (let i = 0; i < cuts.length; i++) {
      if (relative ? clamped > cuts[i] : clamped >= cuts[i]) lvl += 1;
    }
    return lvl;
  };
  const [a, b, c] = relative ? cuts.map(n => Number(n.toFixed(6))) : cuts;
  const band = (x, y) => x === y ? '∅ %' : (relative ? '(' : '[') + x + '%, ' + y + '%' + (relative ? ']' : ')');
  const rawRangeLabels = [
    '0%',
    (relative ? '≤ ' : '< ') + a + '%',
    band(a, b),
    band(b, c),
    (relative ? '> ' : '≥ ') + c + '%'
  ];
  const rangeLabels = rawRangeLabels.map(lbl => omQuotaIsolateMath(lbl, langKey));
  const tierRangeLabels = rawRangeLabels.map((lbl, i) => omQuotaIsolateMath('L' + i + ': ' + lbl, langKey));
  const spec = {
    mode: clean.mode,
    effectiveMode: relative ? 'quantile' : (clean.mode === 'quantile' ? 'quantile_fallback' : clean.mode),
    fallbackToAbsolute: clean.mode === 'quantile' && !relative,
    thresholdsPct: clean.thresholdsPct.slice(),
    cuts: cuts.slice(),
    relative,
    sampleCount: posCount,
    signature: memoSig,
    rawRangeLabels,
    rangeLabels,
    tierRangeLabels,
    resolveLevel,
    level: resolveLevel,
    labels: rangeLabels
  };

  if (omQuotaScaleMemoCache.size >= OM_QUOTA_SCALE_CACHE_MAX) {
    const oldestKey = omQuotaScaleMemoCache.keys().next().value;
    if (oldestKey !== undefined) {
      omQuotaScaleMemoCache.delete(oldestKey);
      omQuotaScaleMemoStats.evictions += 1;
    }
  }
  omQuotaScaleMemoCache.set(memoSig, spec);
  return spec;
}

function omQuotaSafeIsolateRtl(text, lang = 'en') {
  return typeof omHmIsolateRtl === 'function' ? omHmIsolateRtl(text, lang) : omQuotaIsolateMath(text, lang);
}

function omQuotaSafeMonthT(lang, key, vars) {
  if (typeof omHmMonthT === 'function') return omHmMonthT(lang, key, vars);
  return vars && vars.val != null ? String(vars.val) : key;
}

function omQuotaFormatCompactPct(v, lang = 'en') {
  if (v === null || v === undefined || typeof v === 'boolean' || Number.isNaN(Number(v))) return '—';
  if (!Number.isFinite(v)) return '—';
  if (v <= 0) return omQuotaSafeIsolateRtl('0%', lang);
  const clamped = Math.min(OM_QUOTA_MAX_CUM_PP, v);
  const num = clamped >= 100 ? Number(clamped.toFixed(0)) : (clamped >= 10 ? Number(clamped.toFixed(1)) : Number(clamped.toFixed(2)));
  return omQuotaSafeIsolateRtl(num + '%', lang);
}

function omQuotaBuildMonthScaleContext(days, scaleMode, lang) {
  let maxVal = 0;
  for (const d of (days || [])) {
    if (!d || d.isFuture || !d.observed) continue;
    const clamped = omQuotaClampDailyPp(d.tokens);
    if (clamped !== null && clamped > maxVal) maxVal = clamped;
  }

  if (scaleMode === 'linear') {
    const ceiling = maxVal > 0 ? maxVal : 10;
    const mid = ceiling / 2;
    return {
      mode: 'linear',
      ceiling,
      isLightEnvelope: false,
      envelopeLabel: omQuotaSafeMonthT(lang, 'profile.month.envelopeLinearFmt', { val: omQuotaFormatCompactPct(ceiling, lang) }),
      ticks: maxVal > 0 ? [
        { value: ceiling, label: omQuotaFormatCompactPct(ceiling, lang), norm: 1.0 },
        { value: mid, label: omQuotaFormatCompactPct(mid, lang), norm: 0.5 }
      ] : [
        { value: 10, label: omQuotaFormatCompactPct(10, lang), norm: 1.0 },
        { value: 5, label: omQuotaFormatCompactPct(5, lang), norm: 0.5 }
      ],
      map: (v) => {
        const val = omQuotaClampDailyPp(v);
        if (val === null || val <= 0) return 0;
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
    const val = omQuotaClampDailyPp(v);
    if (val === null || val <= 0) return 0;
    const logComp = Math.max(0, Math.min(1, Math.log10(1 + val) / logDenom));
    const powComp = Math.max(0, Math.min(1, Math.pow(val / Vref, 0.52)));
    return Math.min(1, 0.35 * logComp + 0.65 * powComp);
  };

  return {
    mode: 'hybrid',
    ceiling: Vref,
    isLightEnvelope,
    envelopeLabel: omQuotaSafeMonthT(lang, 'profile.month.envelopeHeavyFmt', { val: omQuotaFormatCompactPct(Vref, lang) }),
    ticks: tickValues.map(tv => ({
      value: tv,
      label: omQuotaFormatCompactPct(tv, lang),
      norm: mapHybrid(tv)
    })),
    map: mapHybrid
  };
}

function omQuotaBuildCumRuler(totalPp, lang = 'en') {
  const clamped = omQuotaClampDailyPp(totalPp, OM_QUOTA_MAX_CUM_PP);
  const v = clamped !== null ? clamped : 0;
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
  const clamped = omQuotaClampDailyPp(totalPp, OM_QUOTA_MAX_CUM_PP);
  const T = clamped !== null ? clamped : 0;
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
  let activeAccountKey = omQuotaResolveAccountKey(st.data, st.opts);
  const state = {
    metric: st.opts.navState?.activityMetric === 'quota' ? 'quota' : 'tokens',
    pool: st.opts.navState?.activityPool || '',
    config: omQuotaLoadThresholdConfig(st.opts.quotaHeatThresholdConfig, activeAccountKey),
    lineMode,
    dayCount: [7, 14, 30].includes(prior.dayCount) ? prior.dayCount : 7,
    comparisons,
    hidden: new Set(ids.filter(id => Array.isArray(prior.hidden) && prior.hidden.includes(id))),
    capacityOpen: prior.capacityOpen === true,
    cumSliceDim: ['slot', 'pool', 'month', 'week'].includes(prior.cumSliceDim) ? prior.cumSliceDim : 'slot',
    cumBucketFilter: ['all', 'l4', 'l3', 'l2', 'l1', 'zero'].includes(prior.cumBucketFilter) ? prior.cumBucketFilter : 'all',
    draftCompareDate: '',
    draftCompareCleared: false
  };

  let activePopoverCleanup = null;
  let activeChartCleanup = null;
  let activeDraftReset = null;
  let dirtyWhileHidden = false;
  let hiddenResumeCleanup = null;
  const handledEscapeEvents = typeof WeakSet === 'function' ? new WeakSet() : null;

  function syncAccountContext() {
    const nextKey = omQuotaResolveAccountKey(st.data, st.opts);
    if (!nextKey || nextKey === activeAccountKey) {
      if (nextKey && !activeAccountKey) activeAccountKey = nextKey;
      return false;
    }
    activeAccountKey = nextKey;
    omQuotaResetThresholdDraft(nextKey);
    state.draftCompareDate = '';
    state.draftCompareCleared = false;
    state.config = omQuotaLoadThresholdConfig(st.opts.quotaHeatThresholdConfig, nextKey, { skipEdited: true });
    if (typeof activeDraftReset === 'function') {
      try { activeDraftReset(state.config); } catch { }
    }
    return true;
  }

  function isQuotaSurfaceHidden() {
    if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
    const winRef = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
    if (winRef) {
      const sx = Number(winRef.screenX);
      const sy = Number(winRef.screenY);
      if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
      const sl = Number(winRef.screenLeft);
      const stTop = Number(winRef.screenTop);
      if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(stTop) && stTop <= -30000)) return true;
    }
    if (!wrap || wrap.isConnected === false) return true;
    let cur = wrap;
    let guard = 0;
    while (cur && guard < 64) {
      if (cur.hidden === true) return true;
      if (typeof cur.getAttribute === 'function') {
        const hiddenAttr = cur.getAttribute('hidden');
        if (hiddenAttr !== null && hiddenAttr !== undefined && hiddenAttr !== false) return true;
        if (cur.getAttribute('aria-hidden') === 'true') return true;
      }
      if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return true;
      cur = cur.parentElement || cur.parentNode || cur.host || null;
      guard += 1;
    }
    return false;
  }

  function clearDeferredVisibilityWatch() {
    if (typeof hiddenResumeCleanup === 'function') {
      const fn = hiddenResumeCleanup;
      hiddenResumeCleanup = null;
      try { fn(); } catch { }
    }
  }

  function flushDeferredRender() {
    if (st.disposed || !dirtyWhileHidden) return false;
    if (isQuotaSurfaceHidden()) return false;
    dirtyWhileHidden = false;
    clearDeferredVisibilityWatch();
    renderAll();
    return true;
  }

  function armDeferredVisibilityFlush() {
    if (st.disposed || hiddenResumeCleanup) return;
    const cleanups = [];
    const onResumeCheck = () => {
      flushDeferredRender();
    };
    if (doc && typeof doc.addEventListener === 'function') {
      try {
        doc.addEventListener('visibilitychange', onResumeCheck, { passive: true });
      } catch {
        doc.addEventListener('visibilitychange', onResumeCheck);
      }
      cleanups.push(() => {
        try { doc.removeEventListener('visibilitychange', onResumeCheck); } catch { }
      });
    }
    const winRef = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
    if (winRef && typeof winRef.addEventListener === 'function') {
      for (const evName of ['focus', 'resize']) {
        try {
          winRef.addEventListener(evName, onResumeCheck, { passive: true });
        } catch {
          winRef.addEventListener(evName, onResumeCheck);
        }
        cleanups.push(() => {
          try { winRef.removeEventListener(evName, onResumeCheck); } catch { }
        });
      }
    }
    if (typeof MutationObserver === 'function' && wrap) {
      try {
        const attrObserver = new MutationObserver(onResumeCheck);
        let cur = wrap;
        let guard = 0;
        while (cur && guard < 64) {
          if (cur.nodeType === 1 || typeof cur.getAttribute === 'function') {
            try {
              attrObserver.observe(cur, {
                attributes: true,
                attributeFilter: ['hidden', 'aria-hidden', 'style']
              });
            } catch { }
          }
          cur = cur.parentElement || cur.parentNode || cur.host || null;
          guard += 1;
        }
        cleanups.push(() => {
          try { attrObserver.disconnect(); } catch { }
        });
      } catch { }
    }
    if (typeof ResizeObserver === 'function' && wrap) {
      try {
        const ro = new ResizeObserver(onResumeCheck);
        ro.observe(wrap);
        cleanups.push(() => {
          try { ro.disconnect(); } catch { }
        });
      } catch { }
    }
    hiddenResumeCleanup = () => {
      for (const fn of cleanups) {
        try { fn(); } catch { }
      }
    };
  }

  function closeActivePopover() {
    if (typeof activePopoverCleanup === 'function') {
      const fn = activePopoverCleanup;
      activePopoverCleanup = null;
      try { fn(); } catch { }
    }
  }
  function clearChartDismiss() {
    if (typeof activeChartCleanup === 'function') {
      const fn = activeChartCleanup;
      activeChartCleanup = null;
      try { fn(); } catch { }
    }
  }
  function isNodeInside(container, target) {
    if (!container || !target) return false;
    if (container === target) return true;
    if (typeof container.contains === 'function') {
      try { if (container.contains(target)) return true; } catch { }
    }
    let cur = target;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentNode || cur.host || null;
    }
    return false;
  }
  function registerPopoverDismiss(container, onClose, triggerEl) {
    closeActivePopover();
    const root = typeof wrap.getRootNode === 'function' ? wrap.getRootNode() : doc;
    const primaryTarget = (doc && typeof doc.addEventListener === 'function')
      ? doc
      : ((root && typeof root.addEventListener === 'function')
        ? root
        : ((typeof window !== 'undefined' && typeof window.addEventListener === 'function') ? window : null));
    const seenEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
    let closed = false;
    const markEventSeen = (ev) => {
      if (!seenEvents || !ev || typeof ev !== 'object') return false;
      if (seenEvents.has(ev)) return true;
      seenEvents.add(ev);
      return false;
    };
    const onPointerDown = (ev) => {
      if (closed || markEventSeen(ev)) return;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : null;
      if (Array.isArray(path) && path.includes(container)) return;
      if (isNodeInside(container, ev?.target)) return;
      closeActivePopover();
    };
    const onKeyDown = (ev) => {
      if (closed || markEventSeen(ev)) return;
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        if (handledEscapeEvents && typeof ev === 'object') handledEscapeEvents.add(ev);
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        closeActivePopover();
        triggerEl?.focus?.({ preventScroll: true });
      }
    };
    const supportsPointer = typeof PointerEvent === 'function'
      || (typeof window !== 'undefined' && (typeof window.PointerEvent === 'function' || 'onpointerdown' in window));
    if (primaryTarget) {
      primaryTarget.addEventListener('pointerdown', onPointerDown, true);
      if (!supportsPointer) primaryTarget.addEventListener('mousedown', onPointerDown, true);
      primaryTarget.addEventListener('keydown', onKeyDown, true);
    }
    activePopoverCleanup = () => {
      if (closed) return;
      closed = true;
      if (primaryTarget) {
        try { primaryTarget.removeEventListener('pointerdown', onPointerDown, true); } catch { }
        if (!supportsPointer) {
          try { primaryTarget.removeEventListener('mousedown', onPointerDown, true); } catch { }
        }
        try { primaryTarget.removeEventListener('keydown', onKeyDown, true); } catch { }
      }
      onClose();
    };
  }
  const tAny = (fullKey, fallback, vars) => {
    const res = globalThis.__AG_T_FOR_LANG__?.(st.lang, fullKey, vars);
    return (res && res !== fullKey) ? res : fallback;
  };
  const resolveDateLocale = () => {
    if (typeof getPanelDateLocale === 'function') {
      try { return getPanelDateLocale(st.lang); } catch { }
    }
    const raw = String(st.lang || '').trim();
    return raw || 'en-US';
  };
  const formatCalendarMonthTitle = (year, monthIndex) => {
    const loc = resolveDateLocale();
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        const formatted = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'long' }).format(new Date(year, monthIndex, 1));
        if (formatted) return formatted;
      }
    } catch { }
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  };
  const getCalendarWeekdayLabels = () => {
    const raw = tAny('datePicker.weekdays', '');
    if (raw) {
      const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length === 7) return parts;
    }
    const loc = resolveDateLocale();
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        const fmt = new Intl.DateTimeFormat(loc, { weekday: /^zh|^ja|^ko/i.test(loc) ? 'narrow' : 'short' });
        return Array.from({ length: 7 }, (_, i) => {
          const text = fmt.format(new Date(2026, 0, 4 + i)).replace(/\.$/, '');
          return /^zh|^ja|^ko/i.test(loc) ? text : text.slice(0, 2);
        });
      }
    } catch { }
    return ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  };

  const t = (key, vars) => {
    const full = 'quotaActivity.' + key;
    return globalThis.__AG_T_FOR_LANG__?.(st.lang, full, vars) || key;
  };
  const isolate = s => st.lang === 'ar' ? '\u2066' + s + '\u2069' : s;
  const exactPct = n => Number.isFinite(n) ? isolate(Number(n.toFixed(6)) + '%') : '—';
  const pct = n => {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs < 1e-9) return isolate('0%');
    if (abs < 0.0001) return isolate((n < 0 ? '>-' : '<') + '0.01%');
    if (abs < 0.01) return isolate(n.toFixed(4).replace(/\.?0+$/, '') + '%');
    if (abs >= 1000) return isolate(Number(n.toFixed(1)) + '%');
    return isolate(Number(n.toFixed(2)) + '%');
  };
  const compactPct = n => {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs < 1e-9) return isolate('0%');
    if (abs < 0.01) return pct(n);
    return isolate((abs >= 100 ? Number(n.toFixed(1)) : Number(n.toFixed(2))) + '%');
  };
  const exactToken = n => Number.isFinite(n) ? isolate(n.toLocaleString(st.lang, { maximumFractionDigits: 1 })) : '—';
  const compactToken = n => {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 999_995_000_000) return isolate(Number((n / 1e12).toFixed(2)) + 'T');
    if (abs >= 999_995_000) return isolate(Number((n / 1e9).toFixed(2)) + 'B');
    if (abs >= 999_950) return isolate(Number((n / 1e6).toFixed(2)) + 'M');
    if (abs >= 1e3) return isolate(Number((n / 1e3).toFixed(1)) + 'K');
    return isolate(n.toLocaleString(st.lang, { maximumFractionDigits: 1 }));
  };
  const period = i => [t('night'), t('morning'), t('afternoon'), t('evening')][i];
  const times = () => ['00–06', '06–12', '12–18', '18–24'].map(isolate);
  const dayKey = (dt, i) => omHmFormatYmd(omHmAddDays(dt, i));
  const data = () => st.data?.quotaLedger || {};
  const isQuota = () => state.metric === 'quota';
  const availablePools = () => Array.isArray(data().pools) ? data().pools.filter(k => !!data().byPool?.[k]) : [];
  const poolDisplayName = k => ({
    shared_gemini_main: t('main'),
    shared_3p_pool: t('third'),
    shared_gemini_helium: 'Gemini Helium',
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
      if (!rec || typeof rec !== 'object') continue;
      const clampedPp = omQuotaClampDailyPp(rec.totalPp);
      if (clampedPp === null) continue;
      out[dk] = clampedPp === rec.totalPp ? rec : { ...rec, totalPp: clampedPp };
    }
    return out;
  };
  const isLine = () => st.range === 'day' && st.subviews.day === 'daily_slots_line';
  const value = n => isQuota() ? pct(n) : compactToken(n);
  const readoutValue = n => isQuota() ? compactPct(n) : compactToken(n);
  const exactReadout = n => isQuota() ? exactPct(n) : exactToken(n);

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
    syncAccountContext();
    const next = omQuotaScale(nextCfg);
    const prevConfig = getThresholdConfig();
    const handleRollback = (restored) => {
      if (st.disposed) return;
      state.config = omQuotaScale(restored);
      if (typeof activeDraftReset === 'function') {
        try { activeDraftReset(state.config); } catch { }
      }
      notifyNavState();
      renderAll();
    };
    if (omQuotaSameThresholds(state.config, next) && opts?.persistHost !== false) {
      if (omQuotaThresholdSaveFailed && !omQuotaSavingThresholds && omQuotaEditedThresholds) {
        void omQuotaPersistThresholds(next, {
          rollbackConfig: prevConfig,
          accountKey: activeAccountKey,
          onRollback: handleRollback
        });
      }
      return getThresholdConfig();
    }
    state.config = next;
    omQuotaSaveThresholdConfig(state.config, {
      ...opts,
      previousConfig: prevConfig,
      accountKey: activeAccountKey,
      onRollback: handleRollback
    });
    if (opts?.rerender !== false) {
      notifyNavState();
      renderAll();
    }
    return getThresholdConfig();
  }
  function syncExternalThresholdConfig(raw) {
    syncAccountContext();
    const valid = omQuotaValidScale(raw);
    if (!valid) return false;
    const same = valid.mode === state.config.mode
      && valid.thresholdsPct.every((v, i) => v === state.config.thresholdsPct[i]);
    if (same) return false;
    state.config = valid;
    if (typeof activeDraftReset === 'function') {
      try { activeDraftReset(state.config); } catch { }
    }
    if (isQuota()) renderAll();
    return true;
  }

  function bounds(norm) {
    syncAccountContext();
    if (!isQuota()) return norm;
    choosePool();
    const first = Object.keys(daily())
      .filter(k => k <= norm.todayStr && omQuotaClampDailyPp(daily()[k]?.totalPp) !== null)
      .sort()[0];
    return {
      ...norm,
      tokenEarliestDate: norm.hasFirstUse ? norm.earliestDate : '',
      earliestDate: first || norm.todayStr,
      hasFirstUse: Boolean(first)
    };
  }

  function quotaWindow(todayDt, first, firstDate) {
    if (!isQuota() || (st.range !== 'week' && (st.range !== 'day' || isLine() || st.subviews.day === 'daily_classic'))) return null;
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
    syncAccountContext();
    closeActivePopover();
    clearChartDismiss();
    if (dirtyWhileHidden && !isQuotaSurfaceHidden()) {
      dirtyWhileHidden = false;
      clearDeferredVisibilityWatch();
    }
    if (isQuota()) {
      title.textContent = t('quota');
      firstBadge.hidden = true;
    }
    wrap.setAttribute('data-activity-metric', state.metric);
    const controls = node(hdr, 'div', 'om-qa-tools');
    for (const id of ['tokens', 'quota']) {
      button(controls, t(id), 'data-om-metric', id, state.metric === id, () => {
        if (state.metric === id) return;
        state.metric = id;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-metric="' + id + '"]');
      });
    }
    if (isQuota()) {
      const pools = availablePools();
      let currentPoolVal = choosePool();
      const ddWrap = node(controls, 'div', 'om-qa-dropdown');
      ddWrap.setAttribute('data-om-quota-pool-wrap', 'true');

      const poolMenuId = 'om-qa-pool-listbox-' + (++omQuotaDomUidSeq);
      const trigger = node(ddWrap, 'button', 'om-qa-btn om-qa-pool-trigger');
      trigger.type = 'button';
      trigger.setAttribute('data-om-quota-pool', 'true');
      trigger.setAttribute('role', 'combobox');
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-controls', poolMenuId);
      trigger.setAttribute('aria-label', t('pool'));
      trigger.setAttribute('data-value', currentPoolVal);

      const labelEl = node(trigger, 'span', 'om-qa-pool-label', currentPoolVal ? poolDisplayName(currentPoolVal) : t('empty'));
      const arrowWrap = node(trigger, 'span', 'om-qa-pool-arrow');
      arrowWrap.setAttribute('aria-hidden', 'true');
      const arrowSvg = createSvgNode('svg');
      arrowSvg.setAttribute('viewBox', '0 0 12 12');
      arrowSvg.setAttribute('width', '12');
      arrowSvg.setAttribute('height', '12');
      arrowSvg.setAttribute('fill', 'none');
      const arrowPath = createSvgNode('path');
      arrowPath.setAttribute('d', 'M3 4.5L6 7.5L9 4.5');
      arrowPath.setAttribute('stroke', 'currentColor');
      arrowPath.setAttribute('stroke-width', '1.4');
      arrowPath.setAttribute('stroke-linecap', 'round');
      arrowPath.setAttribute('stroke-linejoin', 'round');
      arrowSvg.appendChild(arrowPath);
      arrowWrap.appendChild(arrowSvg);

      if (!currentPoolVal) {
        trigger.disabled = true;
      }

      const menu = node(ddWrap, 'div', 'om-qa-pool-menu');
      menu.id = poolMenuId;
      menu.setAttribute('id', poolMenuId);
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('data-om-quota-pool-menu', 'true');
      menu.setAttribute('aria-label', t('pool'));
      menu.hidden = true;

      const optionEls = [];
      let isOpen = false;
      let focusIdx = Math.max(0, pools.indexOf(currentPoolVal));

      const syncPoolTrigger = (val) => {
        currentPoolVal = String(val ?? '');
        trigger.setAttribute('data-value', currentPoolVal);
        labelEl.textContent = currentPoolVal ? poolDisplayName(currentPoolVal) : t('empty');
        optionEls.forEach((optBtn) => {
          const isSel = optBtn.getAttribute('data-om-quota-pool-option') === currentPoolVal;
          optBtn.setAttribute('aria-selected', String(isSel));
          if (isSel) optBtn.classList.add('is-selected');
          else optBtn.classList.remove('is-selected');
        });
      };

      Object.defineProperty(trigger, 'value', {
        configurable: true,
        enumerable: true,
        get() { return currentPoolVal; },
        set(next) { syncPoolTrigger(next); }
      });

      const closeMenu = () => {
        if (!isOpen) return;
        isOpen = false;
        ddWrap.classList.remove('is-open', 'open-up', 'align-left');
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-activedescendant');
      };

      const commitPool = (nextPool) => {
        if (!nextPool || !pools.includes(nextPool)) return;
        syncPoolTrigger(nextPool);
        closeActivePopover();
        if (state.pool === nextPool) return;
        state.pool = nextPool;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-quota-pool]');
      };

      const highlightOption = (nextIdx) => {
        if (!optionEls.length) return;
        focusIdx = (nextIdx + optionEls.length) % optionEls.length;
        optionEls.forEach((elItem, i) => {
          if (i === focusIdx) elItem.classList.add('is-kb-focus');
          else elItem.classList.remove('is-kb-focus');
        });
        const activeOpt = optionEls[focusIdx];
        const activeId = activeOpt ? (activeOpt.id || activeOpt.getAttribute('id') || '') : '';
        if (isOpen && activeId) {
          trigger.setAttribute('aria-activedescendant', activeId);
        }
      };

      pools.forEach((k, idx) => {
        const isSel = k === currentPoolVal;
        const optId = poolMenuId + '-opt-' + idx;
        const optBtn = node(menu, 'button', 'om-qa-pool-option' + (isSel ? ' is-selected' : ''));
        optBtn.type = 'button';
        optBtn.id = optId;
        optBtn.setAttribute('id', optId);
        optBtn.setAttribute('role', 'option');
        optBtn.setAttribute('data-om-quota-pool-option', k);
        optBtn.setAttribute('aria-selected', String(isSel));
        node(optBtn, 'span', 'om-qa-pool-opt-text', poolDisplayName(k));
        const check = node(optBtn, 'span', 'om-qa-pool-check', '✓');
        check.setAttribute('aria-hidden', 'true');
        optBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          commitPool(k);
        });
        optBtn.addEventListener('mouseenter', () => highlightOption(idx));
        optionEls.push(optBtn);
      });

      const openMenu = () => {
        if (trigger.disabled || !pools.length) return;
        registerPopoverDismiss(ddWrap, closeMenu, trigger);
        isOpen = true;
        ddWrap.classList.add('is-open');
        try {
          const rect = trigger.getBoundingClientRect?.();
          const winH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
          if (rect && rect.bottom + 180 > winH && rect.top > 180) {
            ddWrap.classList.add('open-up');
          }
          if (rect && rect.right < 180) {
            ddWrap.classList.add('align-left');
          }
        } catch { }
        menu.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        highlightOption(Math.max(0, pools.indexOf(currentPoolVal)));
      };

      trigger.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (isOpen) closeActivePopover();
        else openMenu();
      });

      trigger.addEventListener('keydown', (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          if (isOpen && optionEls[focusIdx]) {
            commitPool(optionEls[focusIdx].getAttribute('data-om-quota-pool-option'));
          } else {
            openMenu();
          }
        } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (!isOpen) openMenu();
          else highlightOption(focusIdx + (ev.key === 'ArrowDown' ? 1 : -1));
        } else if (ev.key === 'Home' && isOpen) {
          ev.preventDefault();
          highlightOption(0);
        } else if (ev.key === 'End' && isOpen) {
          ev.preventDefault();
          highlightOption(optionEls.length - 1);
        } else if (ev.key === 'Escape' && isOpen) {
          if (handledEscapeEvents && typeof ev === 'object') handledEscapeEvents.add(ev);
          ev.preventDefault();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeActivePopover();
        }
      });

      trigger.addEventListener('change', () => {
        if (!currentPoolVal || !pools.includes(currentPoolVal)) return;
        state.pool = currentPoolVal;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-quota-pool]');
      });
    }
    if (isLine()) winNav.hidden = true;
  }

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
      const needsLineRender = isLine() && !isQuota() && state.lineMode === 'compare' && state.comparisons.includes(date);
      const needsDetailRender = st.selectedDate === date;
      if (needsLineRender || needsDetailRender) {
        if (isQuotaSurfaceHidden()) {
          dirtyWhileHidden = true;
          armDeferredVisibilityFlush();
          return;
        }
        if (needsLineRender) {
          renderAll();
        } else {
          const card = wrap.querySelector('[data-quota-detail="' + date + '"]');
          if (card) fillDetail(card, date);
        }
      }
    }).catch(() => { requested.delete(date); });
  }

  function resolveAnchorTodayStr(ledgerData) {
    const raw = ledgerData?.todayStr || st.data?.todayStr || st.opts?.todayStr || '';
    const parsed = omHmParseYmd(raw);
    return parsed ? omHmFormatYmd(parsed) : omHmFormatYmd(new Date());
  }

  function slots(date) {
    const d = data();
    const anchorTodayStr = resolveAnchorTodayStr(d);
    if (!isQuota()) {
      const idle = date >= d.tokenStartDayYmd && date <= d.tokenEndDayYmd && date <= anchorTodayStr ? 0 : null;
      const now = new Date();
      const current = date > anchorTodayStr
        ? -1
        : (date === anchorTodayStr ? Math.floor(now.getHours() / 6) : 3);
      return Array.from({ length: 4 }, (_, i) => {
        const rawSlot = d.tokenSlots?.[date]?.[i];
        let n = rawSlot ?? idle;
        if (n !== null && n !== undefined) {
          const num = typeof n === 'number' ? n : Number(n);
          if (Number.isNaN(num)) n = idle;
          else if (num === -Infinity || num <= 0) n = 0;
          else if (num === Infinity || num > 1e15) n = 1e15;
          else n = num;
        }
        return i > current && !(n > 0) ? null : n;
      });
    }
    if (anchorTodayStr && date > anchorTodayStr) {
      return [null, null, null, null];
    }
    const day = daily()[date];
    return Array.from({ length: 4 }, (_, i) => {
      const slot = day?.slots?.find(s => s.slotIdx === i);
      if (!slot) return null;
      const clampedPp = omQuotaClampDailyPp(slot.pp);
      if (clampedPp === null) return null;
      return (slot.samples > 0 || slot.estimated || clampedPp > 0) ? clampedPp : null;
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
      ? (day ? omQuotaClampDailyPp(day.totalPp) : null)
      : (vals.some(Number.isFinite) ? vals.reduce((sum, v) => sum + (v || 0), 0) : null);
    const totalEl = node(head, 'strong', '', value(amount));
    if (Number.isFinite(amount)) {
      const exactTotal = exactReadout(amount);
      if (exactTotal !== totalEl.textContent) totalEl.title = exactTotal;
    }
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
      const slotValEl = node(slot, 'strong', '', (meta?.estimated ? '≈ ' : '') + value(v) + (meta?.resetCrossed ? ' · ' + t('reset') : ''));
      if (Number.isFinite(v)) {
        const exactSlot = exactReadout(v);
        if (exactSlot !== value(v)) slotValEl.title = exactSlot;
      }
      const track = node(slot, 'div', 'om-qa-track');
      node(track, 'i').style.width = (peak && Number.isFinite(v) && v > 0 ? Math.min(100, v * 100 / peak) : 0) + '%';
    });
    if (!vals.some(Number.isFinite)) node(card, 'span', 'om-qa-note', t('missing'));
    if (Number.isFinite(day?.subagentTokenSharePct)) {
      const sub = Math.max(0, Math.min(100, day.subagentTokenSharePct));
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
    syncAccountContext();
    const obsMap = observedDaily(todayKey);
    const getCurrentScale = () => omQuotaScaleForDays(obsMap, state.config, st.lang);
    const bar = node(editor, 'div', 'om-hm-threshold-bar');
    bar.setAttribute('data-om-hm-threshold-bar', 'true');
    bar.setAttribute('data-om-hm-quota-threshold-bar', 'true');
    bar.setAttribute('data-threshold-mode', state.config.mode);

    const topRow = node(bar, 'div', 'om-hm-threshold-row');
    const lbl = node(topRow, 'span', 'om-hm-preset-lbl', copy.thresholdBaseLabel);
    const modeGroup = node(topRow, 'div', 'om-hm-preset-group');
    modeGroup.setAttribute('data-om-hm-threshold-mode-group', 'true');

    let resetInputsToConfig = null;
    const commit = (mode, cuts, focusSel) => {
      const prevConfig = getThresholdConfig();
      state.config = omQuotaScale({ mode, thresholdsPct: cuts });
      omQuotaSaveThresholdConfig(state.config, {
        previousConfig: prevConfig,
        accountKey: activeAccountKey,
        onRollback: (restored) => {
          if (st.disposed) return;
          state.config = omQuotaScale(restored);
          resetInputsToConfig?.(state.config);
          notifyNavState();
          onCommit?.();
        }
      });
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

    if (state.config.mode !== 'custom') {
      activeDraftReset = null;
      return;
    }

    const customRow = node(bar, 'div', 'om-hm-threshold-row');
    customRow.setAttribute('data-om-hm-threshold-custom', 'true');
    const inputsGroup = node(customRow, 'div', 'om-hm-threshold-inputs');
    const quotaCutsLabel = String(copy.thresholdCutsLabel || '').replace(/([（(])\s*M\s*([）)])/g, (_, l, r) => l + '%' + r);
    node(inputsGroup, 'span', 'om-hm-preset-lbl', quotaCutsLabel);

    const boundaryNames = ['L1/L2', 'L2/L3', 'L3/L4'];
    const inputs = [];
    const composingByInput = [false, false, false];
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
        onPreview?.(getCurrentScale());
      }
    };
    const applyDraft = () => {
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
    const revertDraft = (cfgOverride = null) => {
      const targetCfg = omQuotaScale(cfgOverride || state.config);
      composingByInput.fill(false);
      inputs.forEach((inp, i) => {
        inp.value = String(targetCfg.thresholdsPct[i]);
        inp.setAttribute('aria-invalid', 'false');
      });
      message.hidden = true;
      message.textContent = '';
      onPreview?.(omQuotaScaleForDays(obsMap, targetCfg, st.lang));
    };
    resetInputsToConfig = revertDraft;
    activeDraftReset = (nextCfg) => {
      if (bar.isConnected === false) return;
      revertDraft(nextCfg);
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
      inp.addEventListener('compositionstart', () => {
        composingByInput[i] = true;
      });
      inp.addEventListener('compositionend', () => {
        composingByInput[i] = false;
        previewDraft();
      });
      inp.addEventListener('blur', () => {
        const wasComposing = composingByInput[i];
        composingByInput[i] = false;
        if (wasComposing) previewDraft();
      });
      inp.addEventListener('input', (ev) => {
        if (ev?.isComposing || composingByInput[i]) return;
        previewDraft();
      });
      inp.addEventListener('keydown', (ev) => {
        if (ev?.isComposing || ev?.keyCode === 229 || composingByInput[i]) return;
        if (ev.key === 'Enter') {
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
      composingByInput.fill(false);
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
        ...state.comparisons.map(k => ({ id: k, label: isolate(k), points: slots(k) }))
      ]
    };
  }

  function drawLines(parent, win, isLight) {
    closeActivePopover();
    clearChartDismiss();
    const shell = node(parent, 'div', 'om-qa');
    const trend = state.lineMode === 'trend';
    const controls = node(shell, 'div', 'om-qa-toolbar');
    const modes = node(controls, 'div', 'om-qa-tools');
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
    const ink = ['fresh', 'cacheWrite', 'cache', 'thinking'].map(k =>
      globalThis.__AGChartPalette?.getVizToken(k, 'strong', isLight) || 'currentColor');
    const lineColorMap = new Map();
    lines.forEach((line, i) => {
      const activeIdx = active.indexOf(line);
      lineColorMap.set(line.id, ink[trend ? i : (activeIdx >= 0 ? activeIdx : i % ink.length)] || 'currentColor');
    });

    const todayKey = win.todayKey || omHmFormatYmd(win.today);
    const yesterdayKey = dayKey(win.today, -1);
    const maxCompareDate = dayKey(win.today, -2);
    const explicitFirst = st.data?.firstUseDate || st.opts?.firstUseDate || '';
    const hasReliableFirst = Boolean(
      win.firstStr
      && /^\d{4}-\d{2}-\d{2}$/.test(win.firstStr)
      && win.firstStr <= todayKey
      && (explicitFirst || win.firstStr < todayKey)
    );
    const minDate = hasReliableFirst ? win.firstStr : '';

    const actions = node(controls, 'div', 'om-qa-tools');
    if (trend) {
      for (const n of [7, 14, 30]) button(actions, isolate(String(n) + 'D'), 'data-qa-span', n, n === state.dayCount, () => {
        state.dayCount = n;
        repaint('[data-qa-span="' + n + '"]');
      });
    } else {
      let currentDateVal = state.draftCompareCleared
        ? ''
        : ((/^\d{4}-\d{2}-\d{2}$/.test(state.draftCompareDate) && state.draftCompareDate <= todayKey)
          ? state.draftCompareDate
          : maxCompareDate);
      const placeholderText = tAny('datePicker.placeholder', 'YYYY-MM-DD');

      const dpWrap = node(actions, 'div', 'om-qa-date-wrap');
      dpWrap.setAttribute('data-qa-date-wrap', 'true');

      const dateTrigger = node(dpWrap, 'button', 'om-qa-btn om-qa-date-trigger');
      dateTrigger.type = 'button';
      dateTrigger.setAttribute('data-qa-compare-date', 'true');
      dateTrigger.setAttribute('aria-haspopup', 'dialog');
      dateTrigger.setAttribute('aria-expanded', 'false');
      dateTrigger.setAttribute('aria-label', t('addDate'));
      dateTrigger.setAttribute('data-value', currentDateVal);

      const dateTextEl = node(dateTrigger, 'span', 'om-qa-date-text' + (currentDateVal ? '' : ' is-placeholder'), currentDateVal ? isolate(currentDateVal) : placeholderText);
      const calIconWrap = node(dateTrigger, 'span', 'om-qa-date-icon');
      calIconWrap.setAttribute('aria-hidden', 'true');
      const calSvg = createSvgNode('svg');
      calSvg.setAttribute('viewBox', '0 0 16 16');
      calSvg.setAttribute('width', '13');
      calSvg.setAttribute('height', '13');
      calSvg.setAttribute('fill', 'none');
      const calRect = createSvgNode('rect');
      calRect.setAttribute('x', '2');
      calRect.setAttribute('y', '3');
      calRect.setAttribute('width', '12');
      calRect.setAttribute('height', '11');
      calRect.setAttribute('rx', '2');
      calRect.setAttribute('stroke', 'currentColor');
      calRect.setAttribute('stroke-width', '1.3');
      const calLine = createSvgNode('path');
      calLine.setAttribute('d', 'M5 1.8V4.2M11 1.8V4.2M2.4 6.5H13.6');
      calLine.setAttribute('stroke', 'currentColor');
      calLine.setAttribute('stroke-width', '1.3');
      calLine.setAttribute('stroke-linecap', 'round');
      calSvg.appendChild(calRect);
      calSvg.appendChild(calLine);
      calIconWrap.appendChild(calSvg);

      const popover = node(dpWrap, 'div', 'om-qa-cal-popover');
      popover.setAttribute('role', 'dialog');
      popover.setAttribute('data-qa-date-popover', 'true');
      popover.setAttribute('aria-label', t('addDate'));
      popover.hidden = true;

      const atLimit = active.length >= 4 || state.comparisons.length >= 4;
      let addBtn = null;
      const syncAddButton = () => {
        if (!addBtn) return;
        const canAddCurrent = Boolean(
          currentDateVal
          && /^\d{4}-\d{2}-\d{2}$/.test(currentDateVal)
          && !atLimit
          && (
            (currentDateVal <= maxCompareDate && !state.comparisons.includes(currentDateVal))
            || (currentDateVal === todayKey && state.hidden.has('today'))
            || (currentDateVal === yesterdayKey && state.hidden.has('yesterday'))
          )
        );
        addBtn.disabled = atLimit || !currentDateVal || !canAddCurrent;
      };

      const syncDateDisplay = (nextVal, opts = {}) => {
        const clean = String(nextVal ?? '').trim();
        currentDateVal = clean;
        if (opts.persistDraft !== false) {
          state.draftCompareDate = clean;
          state.draftCompareCleared = clean === '';
        }
        dateTrigger.setAttribute('data-value', currentDateVal);
        if (currentDateVal) {
          dateTextEl.textContent = isolate(currentDateVal);
          dateTextEl.classList.remove('is-placeholder');
        } else {
          dateTextEl.textContent = placeholderText;
          dateTextEl.classList.add('is-placeholder');
        }
        syncAddButton();
      };

      Object.defineProperty(dateTrigger, 'value', {
        configurable: true,
        enumerable: true,
        get() { return currentDateVal; },
        set(next) { syncDateDisplay(next); }
      });
      dateTrigger.max = maxCompareDate;
      dateTrigger.min = minDate;

      const comparedDateColors = new Map();
      if (!state.hidden.has('today')) comparedDateColors.set(todayKey, lineColorMap.get('today'));
      if (!state.hidden.has('yesterday')) comparedDateColors.set(yesterdayKey, lineColorMap.get('yesterday'));
      for (const dk of state.comparisons) {
        comparedDateColors.set(dk, lineColorMap.get(dk));
      }

      let calOpen = false;
      const seedDt = omHmParseYmd(currentDateVal || maxCompareDate) || win.today;
      let viewYear = seedDt.getFullYear();
      let viewMonth = seedDt.getMonth();

      const closeCal = () => {
        if (!calOpen) return;
        calOpen = false;
        dpWrap.classList.remove('is-open', 'open-up', 'align-left');
        popover.hidden = true;
        dateTrigger.setAttribute('aria-expanded', 'false');
      };

      const renderCalendarGrid = (preferredFocusYmd = '') => {
        popover.replaceChildren();
        const calHdr = node(popover, 'div', 'om-qa-cal-header');
        const prevBtn = node(calHdr, 'button', 'om-qa-cal-nav', '‹');
        prevBtn.type = 'button';
        prevBtn.setAttribute('data-qa-cal-nav', 'prev');
        prevBtn.setAttribute('aria-label', tAny('datePicker.prevMonth', 'Previous month'));
        const minDt = minDate ? omHmParseYmd(minDate) : null;
        const canGoPrev = !minDt || (viewYear * 12 + viewMonth > minDt.getFullYear() * 12 + minDt.getMonth());
        prevBtn.disabled = !canGoPrev;
        prevBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (!canGoPrev) return;
          if (viewMonth === 0) { viewMonth = 11; viewYear -= 1; }
          else { viewMonth -= 1; }
          renderCalendarGrid();
        });

        const titleSpan = node(calHdr, 'span', 'om-qa-cal-title', formatCalendarMonthTitle(viewYear, viewMonth));
        titleSpan.setAttribute('data-qa-cal-title', 'true');

        const nextBtn = node(calHdr, 'button', 'om-qa-cal-nav', '›');
        nextBtn.type = 'button';
        nextBtn.setAttribute('data-qa-cal-nav', 'next');
        nextBtn.setAttribute('aria-label', tAny('datePicker.nextMonth', 'Next month'));
        const canGoNext = (viewYear * 12 + viewMonth) < (win.today.getFullYear() * 12 + win.today.getMonth());
        nextBtn.disabled = !canGoNext;
        nextBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (!canGoNext) return;
          if (viewMonth === 11) { viewMonth = 0; viewYear += 1; }
          else { viewMonth += 1; }
          renderCalendarGrid();
        });

        const wkRow = node(popover, 'div', 'om-qa-cal-weekdays');
        for (const wk of getCalendarWeekdayLabels()) {
          node(wkRow, 'div', 'om-qa-cal-weekday', wk);
        }

        const grid = node(popover, 'div', 'om-qa-cal-grid');
        grid.setAttribute('role', 'grid');
        grid.setAttribute('data-qa-cal-grid', 'true');
        const firstDow = new Date(viewYear, viewMonth, 1).getDay();
        const dayButtonMap = new Map();
        const enabledButtons = [];
        const selectCalendarDay = (ymd) => {
          syncDateDisplay(ymd);
          closeActivePopover();
          dateTrigger.focus?.({ preventScroll: true });
        };
        const moveCalendarFocus = (fromDt, deltaDays) => {
          let targetDt = omHmAddDays(fromDt, deltaDays);
          let targetYmd = omHmFormatYmd(targetDt);
          if (targetYmd > todayKey) {
            targetYmd = todayKey;
            targetDt = omHmParseYmd(todayKey) || win.today;
          }
          if (minDate && targetYmd < minDate) {
            targetYmd = minDate;
            targetDt = omHmParseYmd(minDate) || targetDt;
          }
          if (targetYmd > todayKey || (minDate && targetYmd < minDate)) return;
          if (targetDt.getFullYear() !== viewYear || targetDt.getMonth() !== viewMonth) {
            viewYear = targetDt.getFullYear();
            viewMonth = targetDt.getMonth();
            const movedTarget = renderCalendarGrid(targetYmd);
            movedTarget?.focus?.({ preventScroll: true });
            return;
          }
          const nextEl = dayButtonMap.get(targetYmd);
          if (!nextEl || nextEl.disabled) return;
          for (const btn of enabledButtons) btn.tabIndex = btn === nextEl ? 0 : -1;
          nextEl.focus?.({ preventScroll: true });
        };
        for (let i = 0; i < 42; i++) {
          const cellDt = new Date(viewYear, viewMonth, 1 - firstDow + i);
          const ymd = omHmFormatYmd(cellDt);
          const inCurMonth = cellDt.getMonth() === viewMonth && cellDt.getFullYear() === viewYear;
          const isBeforeFirst = Boolean(minDate && ymd < minDate);
          const isFuture = ymd > todayKey;
          const isDisabled = isBeforeFirst || isFuture;
          const isTodayCell = ymd === todayKey;
          const isSelected = ymd === currentDateVal;
          const comparedColor = comparedDateColors.get(ymd);

          let cls = 'om-qa-cal-day';
          if (!inCurMonth) cls += ' is-outside';
          if (isDisabled) cls += ' is-disabled';
          if (isTodayCell) cls += ' is-today';
          if (isSelected) cls += ' is-selected';
          if (comparedColor) cls += ' is-compared';

          const dayBtn = node(grid, 'button', cls);
          dayBtn.type = 'button';
          dayBtn.disabled = isDisabled;
          dayBtn.tabIndex = -1;
          dayBtn.setAttribute('data-qa-cal-day', ymd);
          dayBtn.setAttribute('aria-label', ymd);
          dayBtn.setAttribute('aria-selected', String(isSelected));
          if (isSelected) dayBtn.setAttribute('data-selected', 'true');
          if (isTodayCell) dayBtn.setAttribute('data-today', 'true');
          if (isDisabled) {
            dayBtn.setAttribute('aria-disabled', 'true');
            dayBtn.setAttribute('data-disabled-reason', isFuture ? 'future' : 'before-first');
          }
          if (comparedColor) dayBtn.setAttribute('data-compared', 'true');

          node(dayBtn, 'span', 'om-qa-cal-day-num', String(cellDt.getDate()));
          if (comparedColor) {
            const dot = node(dayBtn, 'span', 'om-qa-cal-dot');
            dot.setAttribute('aria-hidden', 'true');
            dot.style.background = comparedColor;
          }

          dayBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            if (isDisabled) return;
            selectCalendarDay(ymd);
          });
          dayBtn.addEventListener('keydown', (ev) => {
            if (isDisabled) return;
            const delta = ev.key === 'ArrowLeft' ? -1
              : ev.key === 'ArrowRight' ? 1
              : ev.key === 'ArrowUp' ? -7
              : ev.key === 'ArrowDown' ? 7
              : 0;
            if (delta !== 0) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              moveCalendarFocus(cellDt, delta);
            } else if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              selectCalendarDay(ymd);
            }
          });
          dayButtonMap.set(ymd, dayBtn);
          if (!isDisabled) enabledButtons.push(dayBtn);
        }

        const focusTarget = (preferredFocusYmd && !dayButtonMap.get(preferredFocusYmd)?.disabled && dayButtonMap.get(preferredFocusYmd))
          || (currentDateVal && !dayButtonMap.get(currentDateVal)?.disabled && dayButtonMap.get(currentDateVal))
          || (maxCompareDate && !dayButtonMap.get(maxCompareDate)?.disabled && dayButtonMap.get(maxCompareDate))
          || (!dayButtonMap.get(todayKey)?.disabled && dayButtonMap.get(todayKey))
          || enabledButtons[enabledButtons.length - 1]
          || null;
        if (focusTarget) focusTarget.tabIndex = 0;

        const footer = node(popover, 'div', 'om-qa-cal-footer');
        const clearBtn = node(footer, 'button', 'om-qa-cal-action', tAny('datePicker.clear', 'Clear'));
        clearBtn.type = 'button';
        clearBtn.setAttribute('data-qa-cal-action', 'clear');
        clearBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          syncDateDisplay('');
          closeActivePopover();
          dateTrigger.focus?.({ preventScroll: true });
        });

        const todayBtn = node(footer, 'button', 'om-qa-cal-action is-today-action', tAny('datePicker.today', 'Today'));
        todayBtn.type = 'button';
        todayBtn.setAttribute('data-qa-cal-action', 'today');
        todayBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          viewYear = win.today.getFullYear();
          viewMonth = win.today.getMonth();
          syncDateDisplay(todayKey);
          closeActivePopover();
          dateTrigger.focus?.({ preventScroll: true });
        });

        return focusTarget;
      };

      const openCal = () => {
        const preferredYmd = (currentDateVal && (!minDate || currentDateVal >= minDate) && currentDateVal <= todayKey)
          ? currentDateVal
          : (maxCompareDate && (!minDate || maxCompareDate >= minDate) && maxCompareDate <= todayKey ? maxCompareDate : todayKey);
        const focusDt = omHmParseYmd(preferredYmd) || win.today;
        viewYear = focusDt.getFullYear();
        viewMonth = focusDt.getMonth();
        const focusTarget = renderCalendarGrid(preferredYmd);
        registerPopoverDismiss(dpWrap, closeCal, dateTrigger);
        calOpen = true;
        dpWrap.classList.add('is-open');
        try {
          const rect = dateTrigger.getBoundingClientRect?.();
          const winH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
          if (rect && rect.bottom + 290 > winH && rect.top > 290) {
            dpWrap.classList.add('open-up');
          }
          if (rect && rect.right < 260) {
            dpWrap.classList.add('align-left');
          }
        } catch { }
        popover.hidden = false;
        dateTrigger.setAttribute('aria-expanded', 'true');
        focusTarget?.focus?.({ preventScroll: true });
      };

      dateTrigger.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (calOpen) closeActivePopover();
        else openCal();
      });

      dateTrigger.addEventListener('keydown', (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          if (calOpen) closeActivePopover();
          else openCal();
        } else if (ev.key === 'Escape' && calOpen) {
          if (handledEscapeEvents && typeof ev === 'object') handledEscapeEvents.add(ev);
          ev.preventDefault();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeActivePopover();
        }
      });

      popover.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
      });

      addBtn = button(actions, t('addDate'), 'data-qa-add-date', 'true', null, () => {
        const picked = dateTrigger.value;
        if (!/^\d{4}-\d\d-\d\d$/.test(picked)) return;
        if (picked === todayKey && state.hidden.has('today') && active.length < 4) {
          state.hidden.delete('today');
          repaint('[data-qa-compare-date]');
          return;
        }
        if (picked === yesterdayKey && state.hidden.has('yesterday') && active.length < 4) {
          state.hidden.delete('yesterday');
          repaint('[data-qa-compare-date]');
          return;
        }
        if (picked > maxCompareDate) return;
        if (state.comparisons.includes(picked)) return;
        state.comparisons.push(picked);
        state.draftCompareDate = picked;
        state.draftCompareCleared = false;
        repaint('[data-qa-compare-date]');
      });
      syncAddButton();
      if (atLimit) node(actions, 'span', 'om-qa-note', t('limit'));
    }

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
    const all = active.flatMap(line => line.points).filter(v => Number.isFinite(v) && v >= 0);
    if (!all.length) {
      const message = node(shell, 'p', 'om-qa-note', !active.length ? t('select') : isQuota() ? t('empty') : t('missing'));
      message.setAttribute('data-qa-empty', 'true');
      return;
    }
    const rawMax = Math.max(...all, isQuota() ? 1 : 10);
    const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : (isQuota() ? 1 : 10);
    const unit = 10 ** Math.floor(Math.log10(max));
    const tick = Math.max(1e-6, Math.ceil(2.5 * max / unit) * unit / 10);
    const top = Math.max(4 * tick, max);
    const width = Math.max(360, Math.min(1320, Math.round(wrap.getBoundingClientRect?.().width || 800)));
    const left = 68;
    const right = width - 32;
    const step = (right - left) / Math.max(1, labels.length - 1);
    const x = idx => {
      const safeIdx = Math.max(0, Math.min(Math.max(0, labels.length - 1), Number(idx) || 0));
      const pos = left + safeIdx * step;
      return Number.isFinite(pos) ? pos : left;
    };
    const y = v => {
      const safeV = Number.isFinite(v) ? Math.max(0, v) : 0;
      const ratio = top > 0 ? Math.min(1, safeV / top) : 0;
      const py = 199 - 178 * ratio;
      return Number.isFinite(py) ? Math.max(12, Math.min(199, py)) : 199;
    };
    const svgNode = (p, tag, attrs, text) => {
      const n = createSvgNode(tag);
      for (const [name, val] of Object.entries(attrs)) n.setAttribute(name, val);
      if (text != null) n.textContent = text;
      p.appendChild(n);
      return n;
    };

    const chartStage = node(shell, 'div', 'om-qa-chart-stage');
    chartStage.setAttribute('data-qa-chart-stage', 'true');
    const svg = svgNode(chartStage, 'svg', {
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

    const cross = svgNode(svg, 'line', {
      class: 'om-qa-crosshair',
      'data-qa-crosshair': 'true',
      y1: 12,
      y2: 207,
      'stroke-width': '1.25',
      'stroke-dasharray': '3 3',
      'pointer-events': 'none'
    });

    const haloLayer = svgNode(svg, 'g', {
      class: 'om-qa-halo-layer',
      'data-qa-halo-layer': 'true',
      'pointer-events': 'none'
    });

    const pointsBySlot = Array.from({ length: labels.length }, () => []);
    const strokeById = new Map();
    active.forEach((line, idx) => {
      const stroke = ink[trend ? Number(line.id) : idx];
      strokeById.set(line.id, stroke);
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
        const baseR = line.id === 'today' ? 4 : 3;
        const ptEl = svgNode(svg, 'circle', {
          class: 'om-qa-point',
          cx: point.x,
          cy: point.y,
          r: baseR,
          fill: stroke,
          'data-qa-point': line.id,
          'data-qa-slot-idx': i
        });
        pointsBySlot[i].push({ el: ptEl, x: point.x, y: point.y, baseR, stroke, lineId: line.id });
      }
      flush();
      if (parts.length) svgNode(svg, 'path', {
        d: parts.join(' '), stroke, fill: 'none', 'data-qa-line': line.id,
        'stroke-width': line.id === 'today' ? 3 : 2, 'stroke-linecap': 'round',
        'stroke-dasharray': line.id === 'yesterday' ? '7 5' : line.id === 'mean' ? '2 4' : 'none',
        opacity: line.id === 'mean' ? .7 : 1
      });
    });

    const tooltip = node(chartStage, 'div', 'om-qa-tooltip');
    tooltip.setAttribute('data-qa-tooltip', 'true');
    tooltip.setAttribute('role', 'status');
    tooltip.setAttribute('aria-atomic', 'true');
    tooltip.setAttribute('data-pinned', 'false');

    const last = labels.length - 1;
    const targets = [];
    let activeIdx = trend ? last : 0;
    let keyboardFocusIdx = null;
    let pinnedIdx = null;

    const winRef = typeof window !== 'undefined' ? window : null;
    let cachedStageRect = null;
    let geomDirty = true;
    let rafMoveId = 0;
    let pendingMoveIdx = null;
    let lastTipX = 12;
    let lastTipY = 12;
    let stageResizeObserver = null;

    const invalidateGeomCache = () => {
      geomDirty = true;
      cachedStageRect = null;
    };

    const readStageRect = () => {
      if (!geomDirty && cachedStageRect) return cachedStageRect;
      const raw = chartStage.getBoundingClientRect?.();
      const hasLiveBox = Boolean(
        chartStage.isConnected !== false
        && raw && Number.isFinite(raw.width) && raw.width > 0
        && Number.isFinite(raw.height) && raw.height > 0
      );
      const stageW = hasLiveBox ? raw.width : width;
      const stageH = hasLiveBox ? raw.height : 235;
      const stageL = (hasLiveBox && Number.isFinite(raw.left)) ? raw.left : 0;
      const stageT = (hasLiveBox && Number.isFinite(raw.top)) ? raw.top : 0;
      const measured = { width: stageW, height: stageH, left: stageL, top: stageT };
      if (hasLiveBox) {
        cachedStageRect = measured;
        geomDirty = false;
      }
      return measured;
    };

    const readTipSize = (rowCount) => {
      const raw = tooltip.getBoundingClientRect?.();
      const fallbackH = 50 + Math.max(1, rowCount) * 22;
      const hasLiveTip = Boolean(
        chartStage.isConnected !== false
        && raw && Number.isFinite(raw.width) && raw.width > 40
        && Number.isFinite(raw.height) && raw.height > 40
      );
      const tipW = hasLiveTip ? Math.min(280, Math.ceil(raw.width)) : 226;
      const tipH = hasLiveTip ? Math.ceil(raw.height) : fallbackH;
      return { width: tipW, height: tipH, rowCount };
    };

    const formatRelDelta = (val, refVal) => {
      if (!Number.isFinite(val) || !Number.isFinite(refVal) || refVal <= 0) return null;
      const diffPct = ((val - refVal) / refVal) * 100;
      const rounded = Math.abs(diffPct) >= 100 ? Math.round(diffPct) : Number(diffPct.toFixed(1));
      if (Object.is(rounded, -0) || rounded === 0) return { text: isolate('0%'), dir: 'flat' };
      return {
        text: isolate((rounded > 0 ? '+' : '') + rounded + '%'),
        dir: rounded > 0 ? 'up' : 'down'
      };
    };

    const syncPinVisual = () => {
      const isPinned = pinnedIdx !== null && activeIdx === pinnedIdx && tooltip.classList.contains('is-visible');
      tooltip.setAttribute('data-pinned', isPinned ? 'true' : 'false');
      cross.classList[isPinned ? 'add' : 'remove']('is-pinned');
      tooltip.classList[isPinned ? 'add' : 'remove']('is-pinned');
      const badge = tooltip.querySelector?.('[data-qa-pinned-badge="true"]');
      if (badge) badge.hidden = !isPinned;
      for (let idx = 0; idx < targets.length; idx++) {
        targets[idx].setAttribute('aria-pressed', pinnedIdx === idx ? 'true' : 'false');
      }
    };

    const positionTooltip = (i, rowCount, posOpts = {}) => {
      const stageRect = readStageRect();
      const stageW = stageRect.width > 0 ? stageRect.width : width;
      const stageH = stageRect.height > 0 ? stageRect.height : 235;
      const safeIdx = Math.max(0, Math.min(last, Number(i) || 0));
      const rawPxX = (x(safeIdx) / Math.max(1, width)) * stageW;
      const pxX = Number.isFinite(rawPxX) ? rawPxX : 8;
      const tipSize = readTipSize(rowCount);
      const pad = 8;
      const tipW = Math.min(Math.max(40, tipSize.width), Math.max(40, stageW - pad * 2));
      const tipH = Math.max(40, tipSize.height);
      const gap = 14;
      const fitsRight = (pxX + gap + tipW) <= (stageW - pad);
      const maxLeft = Math.max(0, stageW - tipW - pad);
      const minLeft = Math.min(pad, maxLeft);
      const rawLeft = fitsRight ? (pxX + gap) : (pxX - gap - tipW);
      const leftPx = Math.round(Math.max(minLeft, Math.min(maxLeft, Number.isFinite(rawLeft) ? rawLeft : minLeft)));
      const slotPts = pointsBySlot[safeIdx] || [];
      const avgY = slotPts.length
        ? (slotPts.reduce((sum, p) => sum + (Number.isFinite(p.y) ? p.y : 98), 0) / slotPts.length)
        : 98;
      const avgPy = (avgY / 235) * stageH;
      const maxTop = Math.max(0, stageH - tipH - pad);
      const minTop = Math.min(pad, maxTop);
      const rawTop = Number.isFinite(avgPy) ? (avgPy - tipH / 2) : minTop;
      const topPx = Math.round(Math.max(minTop, Math.min(maxTop, rawTop)));
      lastTipX = leftPx;
      lastTipY = topPx;
      if (posOpts.instant) {
        tooltip.style.transition = 'none';
      }
      tooltip.style.setProperty('--qa-tip-x', leftPx + 'px');
      tooltip.style.setProperty('--qa-tip-y', topPx + 'px');
      tooltip.style.transform = `translate3d(${leftPx}px, ${topPx}px, 0)`;
      tooltip.setAttribute('data-placement', fitsRight ? 'right' : 'left');
      if (posOpts.instant) {
        void tooltip.offsetWidth;
        tooltip.style.transition = '';
      }
    };

    const highlightPoints = (activeSlotIdx) => {
      haloLayer.replaceChildren();
      pointsBySlot.forEach((pts, slotIdx) => {
        const isCur = slotIdx === activeSlotIdx;
        for (const p of pts) {
          p.el.setAttribute('r', String(isCur ? p.baseR + 2 : p.baseR));
          if (isCur) {
            p.el.classList.add('is-active');
            svgNode(haloLayer, 'circle', {
              class: 'om-qa-point-halo',
              'data-qa-halo': p.lineId,
              cx: p.x,
              cy: p.y,
              r: p.baseR + 5.5,
              fill: p.stroke
            });
          } else {
            p.el.classList.remove('is-active');
          }
        }
      });
    };

    const hideInspect = () => {
      pendingMoveIdx = null;
      tooltip.classList.remove('is-visible');
      tooltip.style.transform = `translate3d(${lastTipX}px, ${lastTipY + 3}px, 0)`;
      cross.classList.remove('is-active');
      cross.removeAttribute('data-kb-focus');
      cross.setAttribute('stroke-width', '1');
      highlightPoints(-1);
      syncPinVisual();
    };

    const inspect = (i, opts = {}) => {
      const showVisual = opts.visible !== false;
      activeIdx = i;
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      if (showVisual) {
        cross.classList.add('is-active');
        highlightPoints(i);
      } else {
        cross.classList.remove('is-active');
        highlightPoints(-1);
      }

      tooltip.replaceChildren();
      tooltip.setAttribute('data-active-idx', String(i));
      const tipHead = node(tooltip, 'div', 'om-qa-tip-head');
      const titleEl = node(tipHead, 'strong', 'om-qa-tip-title', trend ? isolate(labels[i]) : labels[i]);
      titleEl.setAttribute('data-qa-tip-title', 'true');

      const pinBadge = node(tipHead, 'span', 'om-qa-tip-pin');
      pinBadge.setAttribute('data-qa-pinned-badge', 'true');
      pinBadge.setAttribute('aria-hidden', 'true');
      pinBadge.hidden = true;

      const tipList = node(tooltip, 'div', 'om-qa-tip-list');
      const displayLines = trend ? lines : active;

      let total = null;
      for (const line of displayLines) {
        const n = line.points[i];
        if (Number.isFinite(n)) total = (total || 0) + n;
      }

      let refLineId = null;
      let refVal = null;
      if (!trend) {
        const todayLine = displayLines.find(l => l.id === 'today' && Number.isFinite(l.points[i]) && l.points[i] > 0);
        const firstPositive = todayLine || displayLines.find(l => Number.isFinite(l.points[i]) && l.points[i] > 0);
        if (firstPositive) {
          refLineId = firstPositive.id;
          refVal = firstPositive.points[i];
        }
      }

      for (let li = 0; li < displayLines.length; li++) {
        const line = displayLines[li];
        const n = line.points[i];
        const row = node(tipList, 'div', 'om-qa-tip-row');
        const dot = node(row, 'span', 'om-qa-tip-dot');
        dot.setAttribute('aria-hidden', 'true');
        const dotColor = strokeById.get(line.id) || ink[trend ? Number(line.id) : li] || 'currentColor';
        dot.style.background = dotColor;

        const dispVal = readoutValue(n);
        const main = node(row, 'span', 'om-qa-tip-main', line.label + ' · ' + dispVal);
        main.setAttribute('data-qa-reading', line.id);
        if (Number.isFinite(n)) {
          const exactVal = exactReadout(n);
          if (exactVal !== dispVal) main.title = line.label + ' · ' + exactVal;
        }

        if (!trend && refLineId && line.id !== refLineId && Number.isFinite(n)) {
          const delta = formatRelDelta(n, refVal);
          if (delta) {
            const dEl = node(row, 'span', 'om-qa-tip-delta is-' + delta.dir, delta.text);
            dEl.setAttribute('data-qa-delta', line.id);
          }
        } else if (trend && Number.isFinite(n) && Number.isFinite(total) && total > 0) {
          const share = Math.round((n / total) * 100);
          const dEl = node(row, 'span', 'om-qa-tip-delta is-flat', isolate(share + '%'));
          dEl.setAttribute('data-qa-delta', line.id);
        }
      }

      if (trend) {
        const tipFoot = node(tooltip, 'div', 'om-qa-tip-foot');
        const totalDisp = readoutValue(total);
        const totalEl = node(tipFoot, 'strong', '', t('total') + ' · ' + totalDisp);
        totalEl.setAttribute('data-qa-total', i);
        if (Number.isFinite(total)) {
          const exactTotal = exactReadout(total);
          if (exactTotal !== totalDisp) totalEl.title = t('total') + ' · ' + exactTotal;
        }
        const day = isQuota() ? daily()[labels[i]] : null;
        if (day?.estimated) node(tipFoot, 'span', 'om-qa-note', t('estimated'));
        if (day?.resetCrossed) node(tipFoot, 'span', 'om-qa-note', t('reset'));
      }

      const wasVisible = tooltip.classList.contains('is-visible');
      if (showVisual) {
        tooltip.classList.add('is-visible');
      } else {
        tooltip.classList.remove('is-visible');
      }
      syncPinVisual();
      positionTooltip(i, displayLines.length + (trend ? 1 : 0), { instant: !wasVisible || !showVisual });
    };

    const start = trend ? last : 0;
    const togglePin = (i, opts = {}) => {
      if (pinnedIdx === i) {
        pinnedIdx = null;
        if (opts.viaKeyboard) keyboardFocusIdx = null;
        hideInspect();
        return;
      }
      pinnedIdx = i;
      if (opts.viaKeyboard) {
        keyboardFocusIdx = i;
        cross.setAttribute('data-kb-focus', 'true');
        cross.setAttribute('stroke-width', '1.8');
      }
      inspect(i);
    };
    labels.forEach((label, i) => {
      const half = Math.min(step / 2, 18);
      const target = svgNode(svg, 'rect', {
        class: 'om-qa-hit-rect',
        x: x(i) - (i ? step / 2 : half),
        y: 10,
        height: 197,
        width: i === 0 || i === last ? half + step / 2 : step,
        fill: 'transparent',
        stroke: 'none',
        role: 'button',
        tabindex: i === start ? 0 : -1,
        'aria-label': label,
        'aria-pressed': 'false',
        'data-qa-inspect': i
      });
      targets.push(target);
      target.addEventListener('mousedown', (ev) => {
        ev?.preventDefault?.();
      });
      target.addEventListener('mouseenter', () => {
        if (pinnedIdx !== null) return;
        inspect(i);
      });
      target.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        togglePin(i);
      });
      target.addEventListener('focus', () => {
        keyboardFocusIdx = i;
        cross.setAttribute('data-kb-focus', 'true');
        cross.setAttribute('stroke-width', '1.8');
        if (pinnedIdx === null) inspect(i);
      });
      target.addEventListener('blur', (ev) => {
        if (ev?.relatedTarget && targets.includes(ev.relatedTarget)) return;
        keyboardFocusIdx = null;
        if (pinnedIdx !== null) {
          inspect(pinnedIdx);
          return;
        }
        hideInspect();
      });
      target.addEventListener('keydown', event => {
        if (!event || event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          if (typeof activePopoverCleanup === 'function') return;
          event.preventDefault();
          event.stopPropagation?.();
          pinnedIdx = null;
          keyboardFocusIdx = null;
          hideInspect();
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          togglePin(i, { viaKeyboard: true });
          return;
        }
        const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }[event.key];
        if (!targets[next]) return;
        event.preventDefault();
        for (const tgt of targets) tgt.setAttribute('tabindex', tgt === targets[next] ? 0 : -1);
        targets[next].focus();
      });
    });

    const scheduleHoverInspect = (idx) => {
      const clamped = Math.max(0, Math.min(last, Number(idx) || 0));
      pendingMoveIdx = clamped;
      const raf = (winRef && typeof winRef.requestAnimationFrame === 'function')
        ? winRef.requestAnimationFrame.bind(winRef)
        : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
      if (!raf) {
        const targetIdx = pendingMoveIdx;
        pendingMoveIdx = null;
        if (targetIdx !== null && (targetIdx !== activeIdx || !tooltip.classList.contains('is-visible'))) {
          inspect(targetIdx);
        }
        return;
      }
      if (rafMoveId) return;
      rafMoveId = raf(() => {
        rafMoveId = 0;
        const targetIdx = pendingMoveIdx;
        pendingMoveIdx = null;
        if (targetIdx === null) return;
        if (targetIdx !== activeIdx || !tooltip.classList.contains('is-visible')) {
          inspect(targetIdx);
        }
      });
    };

    const rootNode = typeof wrap.getRootNode === 'function' ? wrap.getRootNode() : doc;
    const scrollTargets = [];
    if (doc && typeof doc.addEventListener === 'function') scrollTargets.push(doc);
    if (rootNode && rootNode !== doc && typeof rootNode.addEventListener === 'function') scrollTargets.push(rootNode);
    if (!scrollTargets.length && winRef && typeof winRef.addEventListener === 'function') scrollTargets.push(winRef);

    let viewportListenersBound = false;
    const detachChartViewportListeners = () => {
      if (!viewportListenersBound) return;
      viewportListenersBound = false;
      for (const dt of scrollTargets) {
        try { dt.removeEventListener('scroll', onChartScroll, true); } catch { }
      }
      if (winRef && typeof winRef.removeEventListener === 'function') {
        try { winRef.removeEventListener('resize', onChartResize); } catch { }
      }
    };
    const onChartScroll = (ev) => {
      if (st.disposed || isQuotaSurfaceHidden()) {
        detachChartViewportListeners();
        return;
      }
      const evTarget = ev?.target;
      if (evTarget && evTarget !== doc && evTarget !== winRef && evTarget !== rootNode && !isNodeInside(evTarget, chartStage)) {
        return;
      }
      invalidateGeomCache();
    };
    const onChartResize = () => {
      if (st.disposed || isQuotaSurfaceHidden()) {
        detachChartViewportListeners();
        return;
      }
      invalidateGeomCache();
    };
    const attachChartViewportListeners = () => {
      if (viewportListenersBound || st.disposed || isQuotaSurfaceHidden()) return;
      viewportListenersBound = true;
      for (const dt of scrollTargets) {
        dt.addEventListener('scroll', onChartScroll, { passive: true, capture: true });
      }
      if (winRef && typeof winRef.addEventListener === 'function') {
        winRef.addEventListener('resize', onChartResize, { passive: true });
      }
    };
    const onChartVisibilityChange = () => {
      if (st.disposed) return;
      if (isQuotaSurfaceHidden()) {
        detachChartViewportListeners();
        return;
      }
      if (flushDeferredRender()) return;
      invalidateGeomCache();
      attachChartViewportListeners();
    };

    const onStagePointerEnter = () => {
      if (!viewportListenersBound && !isQuotaSurfaceHidden()) {
        attachChartViewportListeners();
      }
      invalidateGeomCache();
      readStageRect();
    };

    const onStagePointerMove = (ev) => {
      if (pinnedIdx !== null) return;
      const stageRect = readStageRect();
      if (!stageRect || !(stageRect.width > 0)) return;
      const clientX = Number(ev?.clientX);
      if (!Number.isFinite(clientX)) return;
      const svgX = ((clientX - stageRect.left) / stageRect.width) * width;
      const rawIdx = step > 0 ? Math.round((svgX - left) / step) : 0;
      scheduleHoverInspect(Math.max(0, Math.min(last, rawIdx)));
    };

    const onStageLeave = () => {
      if (pinnedIdx !== null) {
        inspect(pinnedIdx);
        return;
      }
      const activeEl = (rootNode && rootNode.activeElement) || doc.activeElement;
      if (keyboardFocusIdx !== null && targets.includes(activeEl)) {
        inspect(keyboardFocusIdx);
        return;
      }
      hideInspect();
    };

    const onChartGlobalKeyDown = (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key !== 'Escape') return;
      if (ev.defaultPrevented || (handledEscapeEvents && handledEscapeEvents.has(ev))) return;
      if (typeof activePopoverCleanup === 'function') return;
      if (pinnedIdx === null) return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      pinnedIdx = null;
      keyboardFocusIdx = null;
      hideInspect();
    };

    const onChartOutsidePointerDown = (ev) => {
      if (pinnedIdx === null) return;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : null;
      if (Array.isArray(path) && path.includes(chartStage)) return;
      if (isNodeInside(chartStage, ev?.target)) return;
      pinnedIdx = null;
      keyboardFocusIdx = null;
      hideInspect();
    };

    chartStage.addEventListener('pointerenter', onStagePointerEnter);
    chartStage.addEventListener('pointermove', onStagePointerMove);
    chartStage.addEventListener('mouseleave', onStageLeave);
    svg.addEventListener('mouseleave', onStageLeave);
    for (const dt of scrollTargets) {
      dt.addEventListener('keydown', onChartGlobalKeyDown, true);
      dt.addEventListener('pointerdown', onChartOutsidePointerDown, true);
    }

    if (typeof ResizeObserver === 'function') {
      try {
        stageResizeObserver = new ResizeObserver(() => {
          if (st.disposed || isQuotaSurfaceHidden()) return;
          invalidateGeomCache();
        });
        stageResizeObserver.observe(chartStage);
      } catch { }
    }

    if (doc && typeof doc.addEventListener === 'function') {
      try {
        doc.addEventListener('visibilitychange', onChartVisibilityChange, { passive: true });
      } catch {
        doc.addEventListener('visibilitychange', onChartVisibilityChange);
      }
    }
    attachChartViewportListeners();
    activeChartCleanup = () => {
      if (rafMoveId) {
        const caf = (winRef && typeof winRef.cancelAnimationFrame === 'function')
          ? winRef.cancelAnimationFrame.bind(winRef)
          : (typeof globalThis.cancelAnimationFrame === 'function' ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
        try { caf?.(rafMoveId); } catch { }
        rafMoveId = 0;
      }
      pendingMoveIdx = null;
      if (stageResizeObserver) {
        try { stageResizeObserver.disconnect(); } catch { }
        stageResizeObserver = null;
      }
      try { chartStage.removeEventListener('pointerenter', onStagePointerEnter); } catch { }
      try { chartStage.removeEventListener('pointermove', onStagePointerMove); } catch { }
      try { chartStage.removeEventListener('mouseleave', onStageLeave); } catch { }
      try { svg.removeEventListener('mouseleave', onStageLeave); } catch { }
      for (const dt of scrollTargets) {
        try { dt.removeEventListener('keydown', onChartGlobalKeyDown, true); } catch { }
        try { dt.removeEventListener('pointerdown', onChartOutsidePointerDown, true); } catch { }
      }
      detachChartViewportListeners();
      if (doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', onChartVisibilityChange); } catch { }
      }
    };

    inspect(start, { visible: false });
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
      const approxM = millions(c.approxTotalTokens).replace(/[\u2066\u2069]/g, '');
      const exactTok = format(c.approxTotalTokens).replace(/[\u2066\u2069]/g, '');
      const total = node(title, 'strong', '', ' ' + isolate('≈ ' + approxM) + unit);
      total.setAttribute('data-qa-capacity-total', 'true');
      total.title = isolate('≈ ' + exactTok) + unit;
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
      'gemini-4-neon': 'Gemini 4 Neon', 'gemini-4-helium': 'Gemini 4 Helium', 'gemini-helium': 'Gemini Helium',
      'gemini-4-argon': 'Gemini 4 Argon', 'gemini-4-carbon': 'Gemini 4 Carbon',
      'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5',
      'claude-opus-4-7': 'Claude Opus 4.7'
    };
    if (c.models?.length) {
      const observed = c.matchedPp + (c.unmatchedPp || 0);
      const coverage = Number.isFinite(observed) && observed > 0 && Number.isFinite(c.pricedPp)
        && c.pricedPp >= 0 && c.pricedPp <= observed + 1e-9 ? Math.round(1000 * c.pricedPp / observed) / 10 : null;
      node(body, 'div', 'om-qa-note', t('equivalent', { pp: pct(coverage), date: isolate(c.priceDate) }))
        .setAttribute('data-qa-coverage', coverage ?? '');
      const grid = node(body, 'div', 'om-qa-models');
      for (const row of c.models) {
        const cell = node(grid, 'div', 'om-qa-model');
        node(cell, 'bdi', '', names[row.modelKey] || row.modelKey);
        const eqM = millions(row.equivalentTokens).replace(/[\u2066\u2069]/g, '');
        const eqExact = format(row.equivalentTokens).replace(/[\u2066\u2069]/g, '');
        const valEl = node(cell, 'strong', '', isolate('≈ ' + eqM) + unit);
        valEl.title = isolate('≈ ' + eqExact) + unit;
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
        const obsDates = new Set();
        for (const [dk, rec] of Object.entries(pMap)) {
          if (dk < startD || dk > endD || dk > todayKey) continue;
          const clampedPp = rec ? omQuotaClampDailyPp(rec.totalPp) : null;
          if (clampedPp === null) continue;
          obsDates.add(dk);
          sumPp += clampedPp;
        }
        return { pKey, name: poolDisplayName(pKey), tokens: sumPp, obsCnt: obsDates.size, obsDates };
      }).sort((a, b) => b.tokens - a.tokens);
      const nonZeroRows = rows.filter(r => r.tokens > 0);
      const poolSum = nonZeroRows.reduce((s, r) => s + r.tokens, 0) || safeRef;
      const lvMap = [5, 4, 3, 2];
      if (nonZeroRows.length > 4) {
        const topRows = nonZeroRows.slice(0, 3);
        const restRows = nonZeroRows.slice(3);
        let topPctTotal = 0;
        topRows.forEach((r, idx) => {
          const shareVal = Number(((r.tokens / Math.max(0.0001, poolSum)) * 100).toFixed(1));
          topPctTotal += shareVal;
          slices.push({
            name: r.name,
            tokens: r.tokens,
            pct: `${shareVal.toFixed(1)}%`,
            lv: lvMap[idx] || 2,
            sub: t('observedDays', { observed: r.obsCnt })
          });
        });
        const restTok = restRows.reduce((s, r) => s + r.tokens, 0);
        const restObsDates = new Set();
        for (const r of restRows) {
          for (const dk of r.obsDates) restObsDates.add(dk);
        }
        const restPctVal = Math.max(0, Number((100 - topPctTotal).toFixed(1)));
        const otherBase = tAny('common.other', 'Other');
        slices.push({
          name: `${otherBase} (${restRows.length})`,
          tokens: restTok,
          pct: `${restPctVal.toFixed(1)}%`,
          lv: 2,
          sub: t('observedDays', { observed: restObsDates.size })
        });
      } else {
        rows.slice(0, 4).forEach((r, idx) => {
          slices.push({
            name: r.name,
            tokens: r.tokens,
            pct: pctShare(r.tokens, poolSum),
            lv: lvMap[idx] || 2,
            sub: t('observedDays', { observed: r.obsCnt })
          });
        });
      }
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
    const stripIso = s => String(s || '').replace(/[\u2066\u2069]/g, '');
    const signedPct = (val) => {
      if (!Number.isFinite(val)) return '—';
      const barePct = stripIso(pct(val));
      const signed = barePct.startsWith('<')
        ? ('<+' + barePct.slice(1))
        : (barePct.startsWith('>') || barePct.startsWith('-') ? barePct : ('+' + barePct));
      return isolate(signed);
    };
    const formatAnnotated = (val, metaOrFlags) => {
      if (!Number.isFinite(val)) return '—';
      const est = metaOrFlags?.estimated || metaOrFlags?.hasEstimated;
      const rst = metaOrFlags?.resetCrossed || metaOrFlags?.hasReset;
      const valText = est ? isolate('≈ ' + stripIso(pct(val))) : pct(val);
      return valText + (rst ? ' · ' + t('reset') : '');
    };
    const formatSignedAnnotated = (val, metaOrFlags) => {
      if (!Number.isFinite(val)) return '—';
      const est = metaOrFlags?.estimated || metaOrFlags?.hasEstimated;
      const rst = metaOrFlags?.resetCrossed || metaOrFlags?.hasReset;
      const valText = est ? isolate('≈ ' + stripIso(signedPct(val))) : signedPct(val);
      return valText + (rst ? ' · ' + t('reset') : '');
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
      return hasEstimated ? isolate('≈ ' + stripIso(pct(val))) : pct(val);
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
      const mainValEl = node(mainRow, 'span', 'om-hm-m-tip-val', formatAnnotated(val, dayObj));
      const exactMain = exactPct(val);
      if (exactMain !== pct(val)) mainValEl.title = exactMain;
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
        const sv = slotVals[si];
        const kvValEl = node(kv, 'span', 'om-hm-m-tip-v', Number.isFinite(sv) ? pct(sv) : '—');
        if (Number.isFinite(sv) && exactPct(sv) !== pct(sv)) kvValEl.title = exactPct(sv);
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
      formatSignedDelta: signedPct,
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

  function destroy() {
    dirtyWhileHidden = false;
    activeDraftReset = null;
    clearDeferredVisibilityWatch();
    closeActivePopover();
    clearChartDismiss();
  }

  return {
    header,
    bounds,
    nav,
    isQuota,
    isLine,
    isQuotaSurfaceHidden,
    isDirtyWhileHidden: () => dirtyWhileHidden,
    flushDeferredRender,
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
    destroy,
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
      display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px 12px; overflow:visible
    }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-hm-title-group { min-width:0 }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-qa-tools { justify-self:end; overflow:visible }
    .om-hm-wrap[data-activity-metric] .om-hm-header > .om-hm-ranges { grid-column:1 / -1; justify-self:start }
    @container om-hm-wrap (max-width: 560px) {
      .om-hm-wrap[data-activity-metric] .om-hm-header { grid-template-columns:minmax(0,1fr) }
      .om-hm-wrap[data-activity-metric] .om-hm-header > .om-qa-tools { justify-self:start }
    }
    .om-qa { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; color:var(--om-hm-text); font-size:12px; font-variant-numeric:tabular-nums; overflow:visible }
    .om-qa-banners, .om-qa-extras { display:flex; flex-direction:column; gap:6px }
    .om-qa-banners { margin-bottom:2px }
    .om-qa-extras { margin-top:2px }
    .om-qa-sampling-hint {
      display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;
      padding:7px 10px; border-radius:8px; background:var(--om-hm-surface); border:1px dashed var(--om-hm-border)
    }
    .om-qa-settings-link { font-size:11px; min-height:24px; padding:2px 8px }
    .om-qa-tools, .om-qa-toolbar {
      display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0; overflow:visible
    }
    .om-qa-toolbar { justify-content:space-between; gap:8px }
    .om-qa-btn {
      appearance:none; box-sizing:border-box; font:inherit; font-size:12px; font-weight:400; color:var(--om-hm-text); line-height:1.35;
      font-variant-numeric:tabular-nums;
      display:inline-flex; align-items:center; gap:6px;
      border:1px solid var(--om-hm-border); border-radius:8px; background:var(--om-hm-surface); min-height:28px;
      max-width:100%; padding:4px 9px; cursor:pointer;
      transition:border-color 140ms ease, background-color 140ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease, opacity 140ms ease
    }
    .om-qa-btn[aria-pressed=true] {
      font-weight:500;
      border-color:var(--om-hm-ctrl-active-border);
      background:var(--om-hm-ctrl-active-bg)
    }
    .om-qa-btn:not(:disabled):hover {
      border-color:var(--om-hm-ctrl-hover-border);
      background:var(--om-hm-ctrl-hover-bg)
    }
    .om-qa-btn:active:not(:disabled) { transform:scale(0.97) }
    .om-qa-btn:disabled { opacity:.55; cursor:default }
    .om-qa-btn[data-qa-toggle]::before {
      display:inline-block; content:''; width:9px; height:9px; border-radius:50%;
      background:var(--qa-key); box-shadow:0 0 0 1px var(--om-hm-border); flex-shrink:0
    }
    .om-qa-btn[data-qa-toggle][aria-pressed=false]::before { background:transparent; box-shadow:0 0 0 1px currentColor }
    .om-qa strong, .om-qa-detail strong, .om-qa-capacity strong, .om-qa-tooltip strong, .om-qa-extras strong, .om-hm-day-detail strong {
      font-weight:500; font-variant-numeric:tabular-nums
    }
    .om-qa button:focus-visible,
    .om-qa-tools button:focus-visible,
    .om-qa-banners button:focus-visible,
    .om-qa-extras button:focus-visible,
    [data-om-hm-quota-threshold-bar="true"] button:focus-visible,
    [data-om-hm-quota-threshold-bar="true"] .om-hm-preset-btn:focus-visible,
    .om-hm-palette-drawer .om-hm-preset-btn:focus-visible,
    .om-hm-palette-drawer .om-hm-reset-btn:focus-visible,
    .om-hm-palette-drawer .om-hm-swatch-btn:focus-visible {
      outline:1.5px solid var(--om-hm-ctrl-focus-ring); outline-offset:2px; position:relative; z-index:1
    }

    /* 定制周额度池下拉触发器与主题浮层菜单 */
    .om-qa-dropdown, .om-qa-date-wrap {
      position:relative; display:inline-flex; align-items:center; max-width:100%
    }
    .om-qa-dropdown.is-open, .om-qa-date-wrap.is-open { z-index:80 }
    .om-qa-pool-trigger, .om-qa-date-trigger {
      justify-content:space-between; gap:8px; padding:4px 10px; border-radius:8px; min-height:28px
    }
    .om-qa-dropdown.is-open .om-qa-pool-trigger,
    .om-qa-date-wrap.is-open .om-qa-date-trigger {
      border-color:var(--om-hm-ctrl-active-border);
      background:var(--om-hm-ctrl-active-bg)
    }
    .om-qa-pool-label, .om-qa-date-text {
      white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums
    }
    .om-qa-date-text.is-placeholder { color:var(--om-hm-muted) }
    .om-qa-pool-arrow, .om-qa-date-icon {
      display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;
      color:var(--om-hm-muted); transition:transform 180ms cubic-bezier(0.16,1,0.3,1), color 150ms ease
    }
    .om-qa-dropdown.is-open .om-qa-pool-arrow { transform:rotate(180deg); color:var(--om-hm-text) }
    .om-qa-date-wrap.is-open .om-qa-date-icon { color:var(--om-hm-text) }
    .om-qa-pool-menu {
      position:absolute; top:calc(100% + 6px); right:0; min-width:max(100%, 160px); max-width:240px;
      padding:4px; border-radius:10px;
      background:var(--om-hm-popover-bg); border:1px solid var(--om-hm-popover-border);
      box-shadow:var(--om-hm-popover-shadow);
      display:flex; flex-direction:column; gap:2px; z-index:100; box-sizing:border-box;
      transform-origin:top right; will-change:transform, opacity;
      animation:omQaPopIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both
    }
    .om-qa-pool-menu[hidden], .om-qa-cal-popover[hidden] { display:none !important }
    .om-qa-dropdown.open-up .om-qa-pool-menu,
    .om-qa-date-wrap.open-up .om-qa-cal-popover {
      top:auto; bottom:calc(100% + 6px); transform-origin:bottom right;
      animation:omQaPopInUp 150ms cubic-bezier(0.22, 1, 0.36, 1) both
    }
    .om-qa-dropdown.align-left .om-qa-pool-menu,
    .om-qa-date-wrap.align-left .om-qa-cal-popover { right:auto; left:0; transform-origin:top left }
    .om-qa-dropdown.open-up.align-left .om-qa-pool-menu,
    .om-qa-date-wrap.open-up.align-left .om-qa-cal-popover { transform-origin:bottom left }
    .om-qa-pool-option {
      appearance:none; width:100%; border:1px solid transparent; border-radius:7px;
      background:transparent; color:var(--om-hm-text); font:inherit; font-size:12px;
      display:flex; align-items:center; justify-content:space-between; gap:10px;
      padding:6px 8px; text-align:left; cursor:pointer; box-sizing:border-box;
      transition:background-color 120ms ease, border-color 120ms ease, transform 100ms ease
    }
    .om-qa-pool-option:hover, .om-qa-pool-option.is-kb-focus {
      background:var(--om-hm-popover-item-hover)
    }
    .om-qa-pool-option:active { transform:scale(0.98) }
    .om-qa-pool-option.is-selected {
      background:var(--om-hm-popover-item-active-bg);
      border-color:var(--om-hm-popover-item-active-border);
      font-weight:500
    }
    .om-qa-pool-opt-text { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0 }
    .om-qa-pool-check { font-size:11px; opacity:0; color:var(--om-hm-text); flex-shrink:0 }
    .om-qa-pool-option.is-selected .om-qa-pool-check { opacity:1 }

    /* 定制分时段折线日历浮层 Popover (248px) */
    .om-qa-cal-popover {
      position:absolute; top:calc(100% + 6px); right:0; width:248px; padding:10px;
      border-radius:10px; background:var(--om-hm-popover-bg);
      border:1px solid var(--om-hm-popover-border); box-shadow:var(--om-hm-popover-shadow);
      color:var(--om-hm-text); box-sizing:border-box; z-index:100;
      display:flex; flex-direction:column; gap:8px;
      transform-origin:top right; will-change:transform, opacity;
      animation:omQaPopIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both
    }
    .om-qa-cal-header {
      display:flex; align-items:center; justify-content:space-between; gap:6px
    }
    .om-qa-cal-title {
      font-size:12px; font-weight:500; color:var(--om-hm-text); text-align:center;
      font-variant-numeric:tabular-nums; flex:1; min-width:0
    }
    .om-qa-cal-nav {
      appearance:none; width:24px; height:24px; padding:0; border-radius:6px;
      border:1px solid var(--om-hm-border); background:var(--om-hm-surface);
      color:var(--om-hm-text); font-size:14px; line-height:1; cursor:pointer;
      display:inline-flex; align-items:center; justify-content:center;
      transition:border-color 120ms ease, background-color 120ms ease, transform 100ms ease
    }
    .om-qa-cal-nav:hover:not(:disabled) {
      border-color:var(--om-hm-ctrl-hover-border); background:var(--om-hm-popover-item-hover)
    }
    .om-qa-cal-nav:active:not(:disabled) { transform:scale(0.95) }
    .om-qa-cal-nav:disabled { opacity:.35; cursor:default }
    .om-qa-cal-weekdays {
      display:grid; grid-template-columns:repeat(7, minmax(0,1fr)); gap:2px; text-align:center
    }
    .om-qa-cal-weekday {
      font-size:10.5px; color:var(--om-hm-muted); font-weight:450; line-height:1.6
    }
    .om-qa-cal-grid {
      display:grid; grid-template-columns:repeat(7, minmax(0,1fr)); gap:2px
    }
    .om-qa-cal-day {
      appearance:none; position:relative; height:30px; padding:0; border-radius:7px;
      border:1px solid transparent; background:transparent; color:var(--om-hm-text);
      font:inherit; font-size:11.5px; font-variant-numeric:tabular-nums; cursor:pointer;
      display:flex; flex-direction:column; align-items:center; justify-content:center;
      transition:background-color 110ms ease, border-color 110ms ease, transform 100ms ease, color 110ms ease
    }
    .om-qa-cal-day.is-outside { color:var(--om-hm-muted); opacity:.52 }
    .om-qa-cal-day:not(:disabled):hover {
      background:var(--om-hm-popover-item-hover); border-color:var(--om-hm-popover-border)
    }
    .om-qa-cal-day:active:not(:disabled) { transform:scale(0.95) }
    .om-qa-cal-day.is-today:not(.is-selected) {
      border-color:var(--om-hm-ctrl-active-border); font-weight:500
    }
    .om-qa-cal-day.is-selected {
      background:#f4f4f5; color:#141519; border-color:transparent; font-weight:500; opacity:1
    }
    .om-hm-wrap[data-theme="light"] .om-qa-cal-day.is-selected,
    [data-ag-page-theme="light"] .om-hm-wrap .om-qa-cal-day.is-selected {
      background:#18191D; color:#ffffff
    }
    .om-qa-cal-day.is-disabled, .om-qa-cal-day:disabled {
      color:var(--om-hm-muted); opacity:.28; cursor:default; pointer-events:none
    }
    .om-qa-cal-day-num { line-height:1 }
    .om-qa-cal-day.is-compared .om-qa-cal-day-num { transform:translateY(-2px) }
    .om-qa-cal-dot {
      width:3.5px; height:3.5px; border-radius:999px; position:absolute; bottom:3px; left:50%; transform:translateX(-50%)
    }
    .om-qa-cal-footer {
      display:flex; align-items:center; justify-content:space-between; gap:8px;
      padding-top:6px; border-top:1px solid var(--om-hm-border)
    }
    .om-qa-cal-action {
      appearance:none; border:1px solid var(--om-hm-border); border-radius:6px;
      background:var(--om-hm-surface); color:var(--om-hm-text); font:inherit; font-size:11px;
      padding:3px 9px; cursor:pointer;
      transition:border-color 120ms ease, background-color 120ms ease, transform 100ms ease
    }
    .om-qa-cal-action:hover {
      border-color:var(--om-hm-ctrl-hover-border); background:var(--om-hm-popover-item-hover)
    }
    .om-qa-cal-action:active { transform:scale(0.97) }
    .om-qa-cal-action.is-today-action {
      background:var(--om-hm-ctrl-active-bg); border-color:var(--om-hm-ctrl-active-border); font-weight:500
    }
    @keyframes omQaPopIn {
      from { opacity:0; transform:translate3d(0, -4px, 0) scale(0.98) }
      to { opacity:1; transform:translate3d(0, 0, 0) scale(1) }
    }
    @keyframes omQaPopInUp {
      from { opacity:0; transform:translate3d(0, 4px, 0) scale(0.98) }
      to { opacity:1; transform:translate3d(0, 0, 0) scale(1) }
    }

    /* 分时段折线：干净竖线准星 + 节点高亮 + 悬浮详情小卡 */
    .om-qa-chart-stage {
      position:relative; width:100%; min-width:0; overflow:visible
    }
    .om-qa-chart { display:block; width:100%; height:auto; max-height:360px; overflow:visible; direction:ltr }
    .om-qa-chart text { font:inherit; font-size:11px; fill:var(--om-hm-text); font-variant-numeric:tabular-nums }
    .om-qa-chart,
    .om-qa-chart:focus,
    .om-qa-chart:focus-visible,
    .om-qa-chart rect,
    .om-qa-chart rect:focus,
    .om-qa-chart rect:focus-visible,
    .om-qa-chart [data-qa-inspect],
    .om-qa-chart [data-qa-inspect]:focus,
    .om-qa-chart [data-qa-inspect]:focus-visible {
      outline:0 none !important; outline-style:none !important; outline-width:0 !important; box-shadow:none !important
    }
    .om-qa-hit-rect { cursor:pointer; touch-action:pan-y; fill:transparent; stroke:none }
    .om-qa-crosshair {
      stroke:color-mix(in srgb, var(--om-hm-text, #ececef) 36%, transparent); opacity:0; transition:opacity 120ms ease, stroke 120ms ease
    }
    .om-qa-crosshair.is-active { opacity:1 }
    .om-qa-crosshair.is-pinned { stroke:color-mix(in srgb, var(--om-hm-text, #ececef) 60%, transparent) }
    .om-hm-wrap[data-theme="light"] .om-qa-crosshair,
    [data-ag-page-theme="light"] .om-hm-wrap .om-qa-crosshair {
      stroke:color-mix(in srgb, var(--om-hm-text, #18181b) 30%, transparent)
    }
    .om-hm-wrap[data-theme="light"] .om-qa-crosshair.is-pinned,
    [data-ag-page-theme="light"] .om-hm-wrap .om-qa-crosshair.is-pinned {
      stroke:color-mix(in srgb, var(--om-hm-text, #18181b) 54%, transparent)
    }
    .om-qa-point { transition:r 140ms ease, stroke-width 140ms ease }
    .om-qa-point.is-active { stroke:var(--om-hm-m-card, #141418); stroke-width:1.6 }
    .om-qa-point-halo { opacity:.22; transition:opacity 140ms ease }
    .om-qa-crosshair[data-kb-focus="true"] { stroke:color-mix(in srgb, var(--om-hm-text, #ececef) 78%, transparent) }

    .om-qa-tooltip {
      position:absolute; top:0; left:0; z-index:20; pointer-events:none;
      min-width:min(196px, calc(100% - 16px)); max-width:min(276px, calc(100% - 16px)); padding:9px 11px; border-radius:10px;
      background:var(--om-hm-popover-bg, #18191D); border:1px solid var(--om-hm-popover-border, rgba(255, 255, 255, 0.14));
      box-shadow:var(--om-hm-popover-shadow, 0 12px 30px -6px rgba(0, 0, 0, 0.62), 0 4px 10px rgba(0, 0, 0, 0.32));
      color:var(--om-hm-text); font-size:11.5px; line-height:1.4; font-variant-numeric:tabular-nums;
      opacity:0; will-change:transform, opacity;
      transform:translate3d(var(--qa-tip-x, 12px), calc(var(--qa-tip-y, 12px) + 3px), 0);
      transition:transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease, border-color 140ms ease;
      box-sizing:border-box
    }
    .om-hm-wrap[data-theme="light"] .om-qa-tooltip,
    [data-ag-page-theme="light"] .om-hm-wrap .om-qa-tooltip {
      background:var(--om-hm-popover-bg, #ffffff); border-color:var(--om-hm-popover-border, rgba(17, 19, 28, 0.14));
      box-shadow:var(--om-hm-popover-shadow, 0 10px 26px -6px rgba(15, 23, 42, 0.16), 0 3px 10px rgba(15, 23, 42, 0.08))
    }
    .om-qa-tooltip.is-visible {
      opacity:1; transform:translate3d(var(--qa-tip-x, 12px), var(--qa-tip-y, 12px), 0)
    }
    .om-qa-tooltip.is-pinned { border-color:var(--om-hm-ctrl-active-border) }
    .om-qa-tip-head {
      display:flex; align-items:center; justify-content:space-between; gap:8px;
      padding-bottom:6px; margin-bottom:6px; border-bottom:1px solid var(--om-hm-border)
    }
    .om-qa-tip-title { font-size:12px; font-weight:500; color:var(--om-hm-text) }
    .om-qa-tip-pin {
      display:inline-flex; align-items:center; justify-content:center; color:var(--om-hm-text); opacity:.78
    }
    .om-qa-tip-pin[hidden] { display:none !important }
    .om-qa-tip-list { display:flex; flex-direction:column; gap:5px }
    .om-qa-tip-row {
      display:flex; align-items:center; gap:7px; min-width:0; justify-content:space-between
    }
    .om-qa-tip-dot {
      width:8px; height:8px; border-radius:999px; flex-shrink:0;
      box-shadow:0 0 0 1px rgba(255,255,255,0.14)
    }
    .om-qa-tip-main {
      flex:1; min-width:0; color:var(--om-hm-text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis
    }
    .om-qa-tip-delta {
      font-size:10.5px; color:var(--om-hm-muted); white-space:nowrap; flex-shrink:0;
      padding:1px 5px; border-radius:5px; background:var(--om-hm-surface)
    }
    .om-qa-tip-delta.is-up { color:#fcd34d }
    .om-qa-tip-delta.is-down { color:#6ee7b7 }
    html[data-ag-popover-tone="light"] .om-hm-wrap .om-qa-tip-delta.is-up,
    html:not([data-ag-popover-tone="dark"]) .om-hm-wrap[data-theme="light"] .om-qa-tip-delta.is-up,
    html:not([data-ag-popover-tone="dark"]) [data-ag-page-theme="light"] .om-hm-wrap .om-qa-tip-delta.is-up { color:#92400e }
    html[data-ag-popover-tone="light"] .om-hm-wrap .om-qa-tip-delta.is-down,
    html:not([data-ag-popover-tone="dark"]) .om-hm-wrap[data-theme="light"] .om-qa-tip-delta.is-down,
    html:not([data-ag-popover-tone="dark"]) [data-ag-page-theme="light"] .om-hm-wrap .om-qa-tip-delta.is-down { color:#065f46 }
    html[data-ag-popover-tone="dark"] .om-hm-wrap .om-qa-tip-delta.is-up { color:#fcd34d }
    html[data-ag-popover-tone="dark"] .om-hm-wrap .om-qa-tip-delta.is-down { color:#6ee7b7 }
    .om-qa-tip-foot {
      display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px;
      margin-top:6px; padding-top:6px; border-top:1px solid var(--om-hm-border)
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
    .om-qa-detail {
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
    .om-qa-track { width:100%; height:5px; border-radius:4px; background:var(--om-hm-border); overflow:hidden }
    .om-qa-track i { display:block; height:100%; border-radius:inherit; background:var(--om-hm-text); opacity:.72 }
    .om-qa-capacity { padding:10px 0 2px; border-top:1px solid var(--om-hm-border); overflow-wrap:anywhere; line-height:1.5; font-size:12px; color:var(--om-hm-text); font-variant-numeric:tabular-nums }
    .om-qa-capacity > summary { cursor:pointer; font-weight:500; color:var(--om-hm-text); width:fit-content; max-width:100% }
    .om-qa-capacity > summary:focus-visible { outline:1.5px solid var(--om-hm-ctrl-focus-ring); outline-offset:2px }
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
    .om-qa-threshold-inp[aria-invalid=true] { outline:1.5px solid #ef4444; border-radius:3px }
    @media (prefers-reduced-motion: reduce) {
      .om-qa-pool-menu,
      .om-qa-cal-popover,
      .om-qa-pool-arrow,
      .om-qa-tooltip,
      .om-qa-crosshair,
      .om-qa-point,
      .om-qa-point-halo,
      .om-qa-btn,
      .om-qa-pool-option,
      .om-qa-cal-nav,
      .om-qa-cal-day,
      .om-qa-cal-action,
      [data-om-hm-quota-threshold-bar="true"] .om-hm-preset-btn,
      .om-hm-palette-drawer .om-hm-preset-btn,
      .om-hm-palette-drawer .om-hm-reset-btn,
      .om-hm-palette-drawer .om-hm-swatch-btn {
        animation:none !important;
        transition:none !important
      }
      .om-qa-btn:active:not(:disabled),
      .om-qa-pool-option:active,
      .om-qa-cal-nav:active:not(:disabled),
      .om-qa-cal-day:active:not(:disabled),
      .om-qa-cal-action:active,
      [data-om-hm-quota-threshold-bar="true"] .om-hm-preset-btn:active:not(:disabled),
      .om-hm-palette-drawer .om-hm-preset-btn:active:not(:disabled) {
        transform:none !important
      }
    }
    @media (forced-colors:active) {
      .om-hm-cell[data-observed=true], .om-v-d1-cell[data-observed=true], .om-v-d2-day[data-observed=true], .om-qa-btn[aria-pressed=true] { border:2px solid Highlight }
      .om-qa-chart path, .om-qa-chart circle { stroke:CanvasText }
    }
  `;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    OM_QUOTA_THRESHOLD_STORAGE_KEY,
    OM_QUOTA_MAX_DAILY_PP,
    OM_QUOTA_MAX_CUM_PP,
    OM_QUOTA_SCALE_CACHE_MAX,
    omQuotaIsolateMath,
    omQuotaFormatTokenMillions,
    omQuotaDefaultThresholdsPct,
    omQuotaSameThresholds,
    omQuotaParsePctInput,
    omQuotaValidScale,
    omQuotaScale,
    omQuotaClampDailyPp,
    omQuotaGetScaleCacheStats,
    omQuotaClearScaleCache,
    omQuotaLoadThresholdConfig,
    omQuotaSaveThresholdConfig,
    omQuotaRestoreThresholdConfig,
    omQuotaResetThresholdDraft,
    omQuotaScaleForDays,
    omQuotaFormatCompactPct,
    omQuotaBuildMonthScaleContext,
    omQuotaBuildCumRuler,
    omQuotaComputeAdaptiveMilestones,
    omCreateQuotaActivity,
    omQuotaCellText,
    omQuotaActivityStyles
  };
}
