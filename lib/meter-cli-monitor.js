'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const core = require('./meter-core');
const collector = require('./meter-collector');
const storage = require('./meter-storage');
const { getStateDir } = require('./asar-engine');
const { extractWorkspaceFromTranscriptFile } = require('./meter-cli-launcher');

function parseCliWindowString(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([km])?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'm') return Math.round(num * 1024 * 1024);
  if (unit === 'k') return Math.round(num * 1000);
  return Math.round(num);
}

function formatCompactTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return '0';
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
}

function parseCliMonitorNum(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function getLocalDateKeys(now = new Date(), daysCount = 7, tzOpts = null) {
  const keys = [];
  const tzOffsetMinutes = tzOpts ? parseCliMonitorNum(tzOpts.tzOffsetMinutes) : null;
  const baseDate = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(baseDate.getTime())) return new Set();
  if (tzOffsetMinutes !== null) {
    const shifted = new Date(baseDate.getTime() + tzOffsetMinutes * 60000);
    const y = shifted.getUTCFullYear();
    const m = shifted.getUTCMonth();
    const day = shifted.getUTCDate();
    for (let i = 0; i < daysCount; i++) {
      const cal = new Date(Date.UTC(y, m, day - i));
      keys.push(
        `${cal.getUTCFullYear()}-${String(cal.getUTCMonth() + 1).padStart(2, '0')}-${String(cal.getUTCDate()).padStart(2, '0')}`
      );
    }
    return new Set(keys);
  }
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();
  const day = baseDate.getDate();
  for (let i = 0; i < daysCount; i++) {
    const d = new Date(y, m, day - i);
    keys.push(collector.formatLocalDateKey(d, null));
  }
  return new Set(keys);
}

function resolveAccountEmailMap(stateDir = null) {
  const map = new Map();
  try {
    const dir = stateDir || getStateDir();
    const acctPath = path.join(dir, 'accounts_v1.json');
    if (!fs.existsSync(acctPath)) return map;
    const raw = JSON.parse(fs.readFileSync(acctPath, 'utf8'));
    const accounts = raw?.accounts && typeof raw.accounts === 'object' ? Object.values(raw.accounts) : [];
    for (const a of accounts) {
      if (a?.accountScopeKey && a?.email) {
        const cleanKey = String(a.accountScopeKey).trim();
        map.set(cleanKey, String(a.email));
        map.set(cleanKey.toLowerCase(), String(a.email));
      }
    }
    const sessions = Array.isArray(raw?.accountSessions) ? raw.accountSessions : [];
    for (const s of sessions) {
      if (s?.accountScopeKey && s?.email) {
        const cleanKey = String(s.accountScopeKey).trim();
        if (!map.has(cleanKey)) map.set(cleanKey, String(s.email));
        if (!map.has(cleanKey.toLowerCase())) map.set(cleanKey.toLowerCase(), String(s.email));
      }
    }
  } catch {}
  return map;
}

function parseStrictDateKey(raw) {
  if (raw === null || raw === undefined || raw === '') return { valid: true, value: null };
  const s = String(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { valid: false, value: null, raw: s };
  }
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return { valid: false, value: null, raw: s };
  }
  return { valid: true, value: s };
}

function resolvePeriodMatch(period, dateKey, now = new Date(), weekKeys = null, tzOpts = null, dateRange = null) {
  if (dateRange && (dateRange.since || dateRange.until)) {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
    if (dateRange.since && dateKey < dateRange.since) return false;
    if (dateRange.until && dateKey > dateRange.until) return false;
  }
  const todayKey = collector.formatLocalDateKey(now, tzOpts);
  if (period === 'today') return dateKey === todayKey;
  if (period === 'month') return dateKey.startsWith(todayKey.slice(0, 7));
  if (period === 'week') {
    const set = weekKeys || getLocalDateKeys(now, 7, tzOpts);
    return set.has(dateKey);
  }
  return true;
}

function matchesModelFilterKey(mKey, modelQueryLower, modelMetaByKey = {}) {
  if (!modelQueryLower) return true;
  const meta = modelMetaByKey?.[mKey] || {};
  const candidates = [
    mKey,
    meta.label,
    meta.variantLabel,
    meta.modelLabel,
    meta.family,
    ...(Array.isArray(meta.rawKeys) ? meta.rawKeys : []),
    ...(Array.isArray(meta.modelIds) ? meta.modelIds : [])
  ].filter(Boolean).map(v => String(v).toLowerCase());
  return candidates.some(c => c === modelQueryLower || c.includes(modelQueryLower));
}

function resolveDisplayModelLabel(mKey, modelMetaByKey = {}) {
  if (mKey === '__unattributed__' || mKey === 'unattributed') return '未标明模型';
  const meta = modelMetaByKey?.[mKey] || {};
  return meta.label || meta.variantLabel || meta.modelLabel || mKey;
}

function extractCacheCreationTokens(src) {
  if (!src || typeof src !== 'object') return 0;
  const direct = src.cacheCreationInputTokens
    ?? src.cache_creation_input_tokens
    ?? src.cache_creation_tokens
    ?? src.cacheWriteTokens
    ?? src.cache_write_tokens
    ?? src.cacheCreationTokens
    ?? src.cacheWrite
    ?? src.cache_write;
  if (direct !== undefined && direct !== null) {
    return Math.max(0, Number(direct) || 0);
  }
  const rawCc = src.cacheCreation ?? src.cache_creation;
  if (rawCc && typeof rawCc === 'object') {
    let sum = 0;
    for (const v of Object.values(rawCc)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return sum;
  }
  return Math.max(0, Number(rawCc ?? 0) || 0);
}

function extractCacheReadTokens(src) {
  if (!src || typeof src !== 'object') return 0;
  const direct = src.cacheReadInputTokens
    ?? src.cache_read_input_tokens
    ?? src.cacheReadTokens
    ?? src.cache_read_tokens
    ?? src.cacheRead
    ?? src.cache_read
    ?? src.cachedTokens
    ?? src.cached_tokens
    ?? src.cachedContentTokenCount
    ?? src.cached_content_token_count
    ?? src.cacheTokens
    ?? src.cache_tokens
    ?? src.prompt_tokens_details?.cached_tokens
    ?? src.input_tokens_details?.cached_tokens;
  return Math.max(0, Number(direct ?? 0) || 0);
}

function hasTopLevelUsageFields(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return (
    obj.input_tokens !== undefined
    || obj.inputTokens !== undefined
    || obj.prompt_tokens !== undefined
    || obj.promptTokens !== undefined
    || obj.cache_creation_tokens !== undefined
    || obj.cacheCreationInputTokens !== undefined
    || obj.cache_creation_input_tokens !== undefined
    || obj.cache_creation !== undefined
    || obj.cacheCreation !== undefined
    || obj.cacheWriteTokens !== undefined
    || obj.cache_write_tokens !== undefined
    || obj.cache_read_tokens !== undefined
    || obj.cacheReadTokens !== undefined
    || obj.cache_read_input_tokens !== undefined
    || obj.cacheReadInputTokens !== undefined
    || obj.cache_read !== undefined
    || obj.cacheRead !== undefined
    || obj.cached_tokens !== undefined
    || obj.cachedTokens !== undefined
    || obj.cache_tokens !== undefined
    || obj.cacheTokens !== undefined
    || obj.output_tokens !== undefined
    || obj.outputTokens !== undefined
    || obj.completion_tokens !== undefined
    || obj.completionTokens !== undefined
    || obj.total_tokens !== undefined
    || obj.totalTokens !== undefined
  );
}

function isPathInsideOrSame(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const normParent = path.resolve(String(parentDir));
  const normTarget = path.resolve(String(targetPath));
  const pCmp = process.platform === 'win32' ? normParent.toLowerCase() : normParent;
  const tCmp = process.platform === 'win32' ? normTarget.toLowerCase() : normTarget;
  if (pCmp === tCmp) return true;
  const rel = path.relative(pCmp, tCmp);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function discoverCliProfileSubdirs(baseDir, fsImpl = fs) {
  const out = [];
  if (!baseDir || typeof baseDir !== 'string') return out;
  const profilesRoot = path.join(path.resolve(baseDir), 'profiles');
  try {
    const rootStat = fsImpl.lstatSync(profilesRoot);
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return out;
    const entries = fsImpl.readdirSync(profilesRoot, { withFileTypes: true });
    const names = [];
    for (const entry of entries) {
      if (!entry || !entry.name || entry.name === '.' || entry.name === '..') continue;
      if (typeof entry.isSymbolicLink === 'function' && entry.isSymbolicLink()) continue;
      names.push(entry.name);
    }
    names.sort((a, b) => a.localeCompare(b));
    for (const name of names) {
      const sub = path.join(profilesRoot, name);
      try {
        const st = fsImpl.lstatSync(sub);
        if (st && !st.isSymbolicLink() && st.isDirectory()) {
          out.push(sub);
        }
      } catch {}
    }
  } catch {}
  return out;
}

function resolveCliAppDataDirs(options = {}) {
  const fsImpl = options.fs || fs;
  const envObj = options.env || process.env;
  const hasExplicitCliDir = Boolean(options.agCliDir) || (Array.isArray(options.agCliDirs) && options.agCliDirs.length > 0);
  const hasExplicitHomeDir = Boolean(options.homeDir);
  const isIsolatedCall = hasExplicitCliDir || hasExplicitHomeDir;
  const home = options.homeDir ? path.resolve(String(options.homeDir)) : os.homedir();
  const defaultCliDir = path.join(home, '.gemini', 'antigravity-cli');

  const primaryCliDir = options.agCliDir
    ? path.resolve(String(options.agCliDir))
    : (Array.isArray(options.agCliDirs) && options.agCliDirs.length > 0
      ? path.resolve(String(options.agCliDirs[0]))
      : (hasExplicitHomeDir
        ? defaultCliDir
        : path.resolve(String(envObj.AG_CLI_DIR || defaultCliDir))));

  const dirs = [];
  const seenNorm = new Set();
  const pushUnique = (rawDir) => {
    if (!rawDir || typeof rawDir !== 'string' || !rawDir.trim()) return;
    const resolved = path.resolve(rawDir.trim());
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (!seenNorm.has(key)) {
      seenNorm.add(key);
      dirs.push(resolved);
    }
  };

  pushUnique(primaryCliDir);
  if (Array.isArray(options.agCliDirs)) {
    for (const d of options.agCliDirs) pushUnique(d);
  }
  if (Array.isArray(options.extraCliDirs)) {
    for (const d of options.extraCliDirs) pushUnique(d);
  }
  if (options.jetskiAppDataDir) {
    pushUnique(options.jetskiAppDataDir);
  }

  const envJetskiDir = envObj.JETSKI_APP_DATA_DIR && typeof envObj.JETSKI_APP_DATA_DIR === 'string'
    ? envObj.JETSKI_APP_DATA_DIR.trim()
    : '';
  if (envJetskiDir) {
    if (!isIsolatedCall) {
      pushUnique(envJetskiDir);
    } else {
      const sandboxRoots = [];
      if (options.homeDir) sandboxRoots.push(home);
      if (options.agCliDir) sandboxRoots.push(path.resolve(String(options.agCliDir)));
      if (Array.isArray(options.agCliDirs)) {
        for (const d of options.agCliDirs) {
          if (d && typeof d === 'string' && d.trim()) sandboxRoots.push(path.resolve(d.trim()));
        }
      }
      if (sandboxRoots.some((root) => isPathInsideOrSame(root, envJetskiDir))) {
        pushUnique(envJetskiDir);
      }
    }
  }

  if (!isIsolatedCall) {
    pushUnique(defaultCliDir);
  }

  const baseSnapshot = dirs.slice();
  for (const baseDir of baseSnapshot) {
    const profileSubs = discoverCliProfileSubdirs(baseDir, fsImpl);
    for (const sub of profileSubs) {
      pushUnique(sub);
    }
  }

  return { primaryCliDir, cliDirs: dirs };
}

function computeCacheHitRate(usage = {}) {
  const inp = Math.max(0, Number(usage?.inputTokens ?? usage?.input_tokens ?? usage?.promptTokens ?? usage?.prompt_tokens ?? 0) || 0);
  const rawCc = usage?.cacheCreation ?? usage?.cache_creation;
  let objCc = 0;
  if (rawCc && typeof rawCc === 'object') {
    for (const v of Object.values(rawCc)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) objCc += n;
    }
  }
  const cw = Math.max(0, Number(
    usage?.cacheCreationTokens
    ?? usage?.cacheWriteTokens
    ?? usage?.cache_write_tokens
    ?? usage?.cacheCreationInputTokens
    ?? usage?.cache_creation_input_tokens
    ?? usage?.cache_creation_tokens
    ?? usage?.cacheWrite
    ?? usage?.cache_write
    ?? (rawCc && typeof rawCc === 'object' ? objCc : rawCc)
    ?? 0
  ) || 0);
  const cap = Math.max(0, Number(
    usage?.cacheTokens
    ?? usage?.cacheReadTokens
    ?? usage?.cache_read_tokens
    ?? usage?.cacheReadInputTokens
    ?? usage?.cache_read_input_tokens
    ?? usage?.cacheRead
    ?? usage?.cache_read
    ?? usage?.cachedTokens
    ?? usage?.cached_tokens
    ?? usage?.cachedContentTokenCount
    ?? usage?.cached_content_token_count
    ?? usage?.cache_tokens
    ?? usage?.prompt_tokens_details?.cached_tokens
    ?? usage?.input_tokens_details?.cached_tokens
    ?? 0
  ) || 0);
  const denom = inp + cw + cap;
  return denom > 0 ? Number(((cap / denom) * 100).toFixed(1)) : 0;
}

function aggregateDailyMapForPeriod(dailyMap = {}, period = 'all', now = new Date(), tzOpts = null, dateRange = null) {
  const weekKeys = period === 'week' ? getLocalDateKeys(now, 7, tzOpts) : null;
  let totalTokens = 0;
  let inputTokens = 0;
  let cacheCreationTokens = 0;
  let cacheTokens = 0;
  let outputTokens = 0;
  let steps = 0;
  let activeDays = 0;
  for (const [dayKey, rec] of Object.entries(dailyMap || {})) {
    if (!rec || typeof rec !== 'object') continue;
    if (!resolvePeriodMatch(period, dayKey, now, weekKeys, tzOpts, dateRange)) continue;
    const tot = Number(rec.total || 0);
    const inp = Number(rec.input || 0);
    const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? rec.cacheCreationTokens ?? 0) || 0);
    const cap = Number(rec.cache || 0);
    const out = Number(rec.output || 0);
    const st = Number(rec.steps || 0);
    if (tot > 0 || st > 0) activeDays += 1;
    totalTokens += tot;
    inputTokens += inp;
    cacheCreationTokens += cw;
    cacheTokens += cap;
    outputTokens += out;
    steps += st;
  }
  return { totalTokens, inputTokens, cacheCreationTokens, cacheTokens, outputTokens, steps, activeDays };
}

function aggregateCostMapForPeriod(dailyModelCostMap = null, modelMetaByKey = {}, period = 'all', modelQuery = null, now = new Date(), tzOpts = null, dateRange = null) {
  const hasCostMap = Boolean(dailyModelCostMap && typeof dailyModelCostMap === 'object' && Object.keys(dailyModelCostMap).length > 0);
  const weekKeys = period === 'week' ? getLocalDateKeys(now, 7, tzOpts) : null;
  const q = modelQuery ? String(modelQuery).trim().toLowerCase() : null;
  const byDay = new Map();
  const byModel = new Map();
  const byDayModel = new Map();
  let totalCostUSD = 0;
  let totalCacheSavingsUSD = 0;
  let pricedRequests = 0;

  if (hasCostMap) {
    for (const [dayKey, dayModels] of Object.entries(dailyModelCostMap)) {
      if (!dayModels || typeof dayModels !== 'object') continue;
      if (!resolvePeriodMatch(period, dayKey, now, weekKeys, tzOpts, dateRange)) continue;
      for (const [mKey, rec] of Object.entries(dayModels)) {
        if (!rec || typeof rec !== 'object') continue;
        if (!matchesModelFilterKey(mKey, q, modelMetaByKey)) continue;
        const pReq = Number(rec.pricedRequests || 0);
        if (pReq <= 0) continue;
        const cost = Number(rec.costUSD || 0);
        const savings = Number(rec.cacheSavingsUSD || 0);
        totalCostUSD += cost;
        totalCacheSavingsUSD += savings;
        pricedRequests += pReq;

        const dCur = byDay.get(dayKey) || { costUSD: 0, cacheSavingsUSD: 0, pricedRequests: 0 };
        dCur.costUSD += cost;
        dCur.cacheSavingsUSD += savings;
        dCur.pricedRequests += pReq;
        byDay.set(dayKey, dCur);

        const mCur = byModel.get(mKey) || { costUSD: 0, cacheSavingsUSD: 0, pricedRequests: 0 };
        mCur.costUSD += cost;
        mCur.cacheSavingsUSD += savings;
        mCur.pricedRequests += pReq;
        byModel.set(mKey, mCur);

        let dmMap = byDayModel.get(dayKey);
        if (!dmMap) {
          dmMap = new Map();
          byDayModel.set(dayKey, dmMap);
        }
        const dmCur = dmMap.get(mKey) || { costUSD: 0, cacheSavingsUSD: 0, pricedRequests: 0 };
        dmCur.costUSD += cost;
        dmCur.cacheSavingsUSD += savings;
        dmCur.pricedRequests += pReq;
        dmMap.set(mKey, dmCur);
      }
    }
  }

  return {
    hasCostMap,
    totalCostUSD: Number(totalCostUSD.toFixed(6)),
    totalCacheSavingsUSD: Number(totalCacheSavingsUSD.toFixed(6)),
    pricedRequests,
    byDay,
    byModel,
    byDayModel
  };
}

function aggregateModelMapForPeriod(dailyModelMap = {}, modelMetaByKey = {}, period = 'all', modelQuery = null, now = new Date(), tzOpts = null, dateRange = null, costAgg = null) {
  const weekKeys = period === 'week' ? getLocalDateKeys(now, 7, tzOpts) : null;
  const q = modelQuery ? String(modelQuery).trim().toLowerCase() : null;
  const byModel = new Map();
  let totalTokens = 0;
  let inputTokens = 0;
  let cacheCreationTokens = 0;
  let cacheTokens = 0;
  let outputTokens = 0;
  let steps = 0;
  const activeDaySet = new Set();

  for (const [dayKey, dayModels] of Object.entries(dailyModelMap || {})) {
    if (!resolvePeriodMatch(period, dayKey, now, weekKeys, tzOpts, dateRange)) continue;
    if (!dayModels || typeof dayModels !== 'object') continue;
    for (const [mKey, rec] of Object.entries(dayModels)) {
      if (!rec || typeof rec !== 'object' || !matchesModelFilterKey(mKey, q, modelMetaByKey)) continue;
      const tot = Number(rec.total || 0);
      const inp = Number(rec.input || 0);
      const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? rec.cacheCreationTokens ?? 0) || 0);
      const cap = Number(rec.cache || 0);
      const out = Number(rec.output || 0);
      const st = Number(rec.steps || 0);
      if (tot <= 0 && st <= 0) continue;
      activeDaySet.add(dayKey);
      totalTokens += tot;
      inputTokens += inp;
      cacheCreationTokens += cw;
      cacheTokens += cap;
      outputTokens += out;
      steps += st;

      const cur = byModel.get(mKey) || {
        modelKey: mKey,
        label: resolveDisplayModelLabel(mKey, modelMetaByKey),
        totalTokens: 0,
        inputTokens: 0,
        cacheCreationTokens: 0,
        cacheTokens: 0,
        outputTokens: 0,
        steps: 0,
        costUSD: null,
        cacheSavingsUSD: null
      };
      cur.totalTokens += tot;
      cur.inputTokens += inp;
      cur.cacheCreationTokens += cw;
      cur.cacheTokens += cap;
      cur.outputTokens += out;
      cur.steps += st;
      byModel.set(mKey, cur);
    }
  }

  for (const [mKey, cur] of byModel.entries()) {
    const mc = costAgg?.byModel?.get(mKey);
    if (mc && mc.pricedRequests > 0) {
      cur.costUSD = Number(mc.costUSD.toFixed(6));
      cur.cacheSavingsUSD = Number(mc.cacheSavingsUSD.toFixed(6));
    }
  }

  const models = Array.from(byModel.values()).sort((a, b) => b.totalTokens - a.totalTokens);
  return {
    totals: {
      totalTokens,
      inputTokens,
      cacheCreationTokens,
      cacheTokens,
      outputTokens,
      steps,
      activeDays: activeDaySet.size
    },
    models
  };
}

function buildUsageBreakdownRows(mode, activeDailyMap = {}, activeDailyModelMap = {}, activeModelMeta = {}, costAgg = null, period = 'all', modelQuery = null, now = new Date(), tzOpts = null, dateRange = null) {
  if (mode !== 'daily' && mode !== 'monthly') return [];
  const weekKeys = period === 'week' ? getLocalDateKeys(now, 7, tzOpts) : null;
  const q = modelQuery ? String(modelQuery).trim().toLowerCase() : null;

  const dayKeySet = new Set();
  if (!q) {
    for (const [dayKey, rec] of Object.entries(activeDailyMap || {})) {
      if (!rec || typeof rec !== 'object') continue;
      if (!resolvePeriodMatch(period, dayKey, now, weekKeys, tzOpts, dateRange)) continue;
      if (Number(rec.total || 0) > 0 || Number(rec.steps || 0) > 0) dayKeySet.add(dayKey);
    }
  }
  for (const [dayKey, dayModels] of Object.entries(activeDailyModelMap || {})) {
    if (!dayModels || typeof dayModels !== 'object') continue;
    if (!resolvePeriodMatch(period, dayKey, now, weekKeys, tzOpts, dateRange)) continue;
    for (const [mKey, rec] of Object.entries(dayModels)) {
      if (!rec || typeof rec !== 'object' || !matchesModelFilterKey(mKey, q, activeModelMeta)) continue;
      if (Number(rec.total || 0) > 0 || Number(rec.steps || 0) > 0) {
        dayKeySet.add(dayKey);
        break;
      }
    }
  }

  const sortedDays = Array.from(dayKeySet).sort((a, b) => a.localeCompare(b));
  const dailyRows = [];
  for (const dayKey of sortedDays) {
    const dayModelsObj = activeDailyModelMap?.[dayKey] || {};
    const dayModelCostMap = costAgg?.byDayModel?.get(dayKey) || null;
    const models = [];
    let mTotal = 0;
    let mInput = 0;
    let mCw = 0;
    let mCache = 0;
    let mOutput = 0;
    let mSteps = 0;
    for (const [mKey, rec] of Object.entries(dayModelsObj)) {
      if (!rec || typeof rec !== 'object' || !matchesModelFilterKey(mKey, q, activeModelMeta)) continue;
      const tot = Number(rec.total || 0);
      const inp = Number(rec.input || 0);
      const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? rec.cacheCreationTokens ?? 0) || 0);
      const cap = Number(rec.cache || 0);
      const out = Number(rec.output || 0);
      const st = Number(rec.steps || 0);
      if (tot <= 0 && st <= 0) continue;
      const mc = dayModelCostMap?.get(mKey);
      models.push({
        modelKey: mKey,
        label: resolveDisplayModelLabel(mKey, activeModelMeta),
        inputTokens: inp,
        cacheCreationTokens: cw,
        cacheTokens: cap,
        outputTokens: out,
        totalTokens: tot,
        steps: st,
        costUSD: mc && mc.pricedRequests > 0 ? Number(mc.costUSD.toFixed(6)) : null,
        cacheSavingsUSD: mc && mc.pricedRequests > 0 ? Number(mc.cacheSavingsUSD.toFixed(6)) : null
      });
      mTotal += tot;
      mInput += inp;
      mCw += cw;
      mCache += cap;
      mOutput += out;
      mSteps += st;
    }
    models.sort((a, b) => b.totalTokens - a.totalTokens);

    const dayRec = !q ? activeDailyMap?.[dayKey] : null;
    const inputTokens = dayRec ? Number(dayRec.input || 0) : mInput;
    const cacheCreationTokens = dayRec
      ? Math.max(0, Number(dayRec.cacheWrite ?? dayRec.cacheCreation ?? dayRec.cacheCreationTokens ?? 0) || 0)
      : mCw;
    const cacheTokens = dayRec ? Number(dayRec.cache || 0) : mCache;
    const outputTokens = dayRec ? Number(dayRec.output || 0) : mOutput;
    const totalTokens = dayRec ? Number(dayRec.total || 0) : mTotal;
    const steps = dayRec ? Number(dayRec.steps || 0) : mSteps;

    const dCost = costAgg?.byDay?.get(dayKey);
    const hasDayCost = Boolean(dCost && dCost.pricedRequests > 0);
    dailyRows.push({
      date: dayKey,
      inputTokens,
      cacheCreationTokens,
      cacheTokens,
      outputTokens,
      totalTokens,
      steps,
      costUSD: hasDayCost ? Number(dCost.costUSD.toFixed(6)) : null,
      cacheSavingsUSD: hasDayCost ? Number(dCost.cacheSavingsUSD.toFixed(6)) : null,
      pricedRequests: hasDayCost ? dCost.pricedRequests : 0,
      models
    });
  }

  if (mode === 'daily') return dailyRows;

  const monthMap = new Map();
  for (const row of dailyRows) {
    const monthKey = row.date.slice(0, 7);
    let mRow = monthMap.get(monthKey);
    if (!mRow) {
      mRow = {
        month: monthKey,
        activeDays: 0,
        inputTokens: 0,
        cacheCreationTokens: 0,
        cacheTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        steps: 0,
        _costSum: 0,
        _savingsSum: 0,
        pricedRequests: 0,
        _modelsByKey: new Map()
      };
      monthMap.set(monthKey, mRow);
    }
    mRow.activeDays += 1;
    mRow.inputTokens += row.inputTokens;
    mRow.cacheCreationTokens += row.cacheCreationTokens;
    mRow.cacheTokens += row.cacheTokens;
    mRow.outputTokens += row.outputTokens;
    mRow.totalTokens += row.totalTokens;
    mRow.steps += row.steps;
    if (row.pricedRequests > 0) {
      mRow._costSum += Number(row.costUSD || 0);
      mRow._savingsSum += Number(row.cacheSavingsUSD || 0);
      mRow.pricedRequests += row.pricedRequests;
    }
    for (const m of row.models) {
      let cur = mRow._modelsByKey.get(m.modelKey);
      if (!cur) {
        cur = {
          modelKey: m.modelKey,
          label: m.label,
          inputTokens: 0,
          cacheCreationTokens: 0,
          cacheTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          steps: 0,
          _costSum: 0,
          _savingsSum: 0,
          _hasCost: false
        };
        mRow._modelsByKey.set(m.modelKey, cur);
      }
      cur.inputTokens += m.inputTokens;
      cur.cacheCreationTokens += m.cacheCreationTokens;
      cur.cacheTokens += m.cacheTokens;
      cur.outputTokens += m.outputTokens;
      cur.totalTokens += m.totalTokens;
      cur.steps += m.steps;
      if (Number.isFinite(m.costUSD)) {
        cur._costSum += m.costUSD;
        cur._savingsSum += Number(m.cacheSavingsUSD || 0);
        cur._hasCost = true;
      }
    }
  }

  return Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((mRow) => ({
      month: mRow.month,
      activeDays: mRow.activeDays,
      inputTokens: mRow.inputTokens,
      cacheCreationTokens: mRow.cacheCreationTokens,
      cacheTokens: mRow.cacheTokens,
      outputTokens: mRow.outputTokens,
      totalTokens: mRow.totalTokens,
      steps: mRow.steps,
      costUSD: mRow.pricedRequests > 0 ? Number(mRow._costSum.toFixed(6)) : null,
      cacheSavingsUSD: mRow.pricedRequests > 0 ? Number(mRow._savingsSum.toFixed(6)) : null,
      pricedRequests: mRow.pricedRequests,
      models: Array.from(mRow._modelsByKey.values())
        .sort((a, b) => b.totalTokens - a.totalTokens)
        .map((m) => ({
          modelKey: m.modelKey,
          label: m.label,
          inputTokens: m.inputTokens,
          cacheCreationTokens: m.cacheCreationTokens,
          cacheTokens: m.cacheTokens,
          outputTokens: m.outputTokens,
          totalTokens: m.totalTokens,
          steps: m.steps,
          costUSD: m._hasCost ? Number(m._costSum.toFixed(6)) : null,
          cacheSavingsUSD: m._hasCost ? Number(m._savingsSum.toFixed(6)) : null
        }))
    }));
}

async function queryCliUsage(options = {}) {
  const mode = ['summary', 'daily', 'monthly'].includes(options.mode) ? options.mode : 'summary';
  const period = ['today', 'week', 'month', 'all'].includes(options.period) ? options.period : 'all';
  const accountQuery = options.account ? String(options.account).trim() : null;
  const modelQuery = options.model ? String(options.model).trim() : null;
  const now = options.now instanceof Date ? options.now : new Date();
  const parsedTzOffset = parseCliMonitorNum(options.tzOffsetMinutes);
  const tzOpts = parsedTzOffset !== null
    ? { tzOffsetMinutes: parsedTzOffset }
    : null;

  const sinceParsed = parseStrictDateKey(options.since);
  if (!sinceParsed.valid) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: `无效的 --since 日期格式: ${sinceParsed.raw} (期望 YYYY-MM-DD)`
    };
  }
  const untilParsed = parseStrictDateKey(options.until);
  if (!untilParsed.valid) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: `无效的 --until 日期格式: ${untilParsed.raw} (期望 YYYY-MM-DD)`
    };
  }
  if (sinceParsed.value && untilParsed.value && sinceParsed.value > untilParsed.value) {
    return {
      ok: false,
      code: 'INVALID_DATE_RANGE',
      error: `日期范围无效: --since (${sinceParsed.value}) 不能晚于 --until (${untilParsed.value})`
    };
  }
  const hasDateRange = Boolean(sinceParsed.value || untilParsed.value);
  const dateRange = hasDateRange
    ? { since: sinceParsed.value || null, until: untilParsed.value || null }
    : null;

  const history = options._history || await collector.collectTokenHistoryAsync({
    ...options,
    force: options.force !== false,
    readOnly: true
  });

  const emailMap = resolveAccountEmailMap(options.stateDir);
  if (history?.accountScopeKey && history?.currentAccountEmail) {
    emailMap.set(history.accountScopeKey, history.currentAccountEmail);
  }

  let selectedScope = null;
  let selectedAccountEmail = null;
  let selectedAccountLabel = '全部账号 (含未归属)';
  let activeDailyMap = history.dailyMap || {};
  let activeDailyModelMap = history.dailyModelMapBySource?.all || {};
  let activeDailyModelCostMap = history.dailyModelCostMap || null;
  let activeModelMeta = history.modelMetaByKey || {};
  let activeSourceBreakdown = {
    desktop: aggregateDailyMapForPeriod(history.dailyMapBySource?.desktop || {}, period, now, tzOpts, dateRange).totalTokens,
    cli: aggregateDailyMapForPeriod(history.dailyMapBySource?.cli || {}, period, now, tzOpts, dateRange).totalTokens,
    legacyUnallocated: aggregateDailyMapForPeriod(history.dailyMapBySource?.legacyUnallocated || {}, period, now, tzOpts, dateRange).totalTokens
  };

  if (accountQuery) {
    const qLower = accountQuery.toLowerCase();
    if (qLower === 'unattributed' || qLower === '未归属') {
      const unattr = history.unattributedUsage || {};
      selectedScope = 'unattributed';
      selectedAccountLabel = '未归属 (unattributed)';
      activeDailyMap = unattr.dailyMap || {};
      activeDailyModelMap = unattr.dailyModelMapBySource?.all || {};
      activeDailyModelCostMap = unattr.dailyModelCostMap || null;
      activeModelMeta = unattr.modelMetaByKey || history.modelMetaByKey || {};
      activeSourceBreakdown = {
        desktop: aggregateDailyMapForPeriod(unattr.dailyMapBySource?.desktop || {}, period, now, tzOpts, dateRange).totalTokens,
        cli: aggregateDailyMapForPeriod(unattr.dailyMapBySource?.cli || {}, period, now, tzOpts, dateRange).totalTokens,
        legacyUnallocated: aggregateDailyMapForPeriod(unattr.dailyMapBySource?.legacyUnallocated || {}, period, now, tzOpts, dateRange).totalTokens
      };
    } else {
      const accounts = history.usageByAccount || {};
      let matchedKey = null;
      for (const scopeKey of Object.keys(accounts)) {
        const email = (emailMap.get(scopeKey) || '').toLowerCase();
        if (scopeKey.toLowerCase() === qLower || (email && (email === qLower || email.includes(qLower)))) {
          matchedKey = scopeKey;
          break;
        }
      }
      if (!matchedKey) {
        return {
          ok: false,
          code: 'ACCOUNT_NOT_FOUND',
          error: `未找到匹配账号: ${accountQuery}`,
          availableAccounts: Object.keys(accounts).map(k => ({
            accountScopeKey: k,
            email: emailMap.get(k) || null,
            totalTokens: accounts[k]?.totalTokens || 0
          }))
        };
      }
      const acctObj = accounts[matchedKey];
      selectedScope = matchedKey;
      selectedAccountEmail = emailMap.get(matchedKey) || emailMap.get(matchedKey.toLowerCase()) || null;
      selectedAccountLabel = selectedAccountEmail ? `${selectedAccountEmail} (${matchedKey})` : matchedKey;
      activeDailyMap = acctObj.dailyMap || {};
      activeDailyModelMap = acctObj.dailyModelMapBySource?.all || {};
      activeDailyModelCostMap = acctObj.dailyModelCostMap || null;
      activeModelMeta = acctObj.modelMetaByKey || history.modelMetaByKey || {};
      activeSourceBreakdown = {
        desktop: aggregateDailyMapForPeriod(acctObj.dailyMapBySource?.desktop || {}, period, now, tzOpts, dateRange).totalTokens,
        cli: aggregateDailyMapForPeriod(acctObj.dailyMapBySource?.cli || {}, period, now, tzOpts, dateRange).totalTokens,
        legacyUnallocated: aggregateDailyMapForPeriod(acctObj.dailyMapBySource?.legacyUnallocated || {}, period, now, tzOpts, dateRange).totalTokens
      };
    }
  }

  const costAgg = aggregateCostMapForPeriod(
    activeDailyModelCostMap,
    activeModelMeta,
    period,
    modelQuery,
    now,
    tzOpts,
    dateRange
  );
  const modelAgg = aggregateModelMapForPeriod(
    activeDailyModelMap,
    activeModelMeta,
    period,
    modelQuery,
    now,
    tzOpts,
    dateRange,
    costAgg
  );
  let totals;
  const hasExplicitNow = options.now instanceof Date || tzOpts !== null;
  if (modelQuery) {
    totals = modelAgg.totals;
    if (modelAgg.models.length === 0) {
      return {
        ok: false,
        code: 'MODEL_NOT_FOUND',
        error: `在当前统计范围内未找到匹配模型: ${modelQuery}`,
        period,
        mode,
        dateRange,
        account: selectedScope || 'all'
      };
    }
  } else if (!accountQuery && !hasDateRange && period === 'all') {
    const allAgg = aggregateDailyMapForPeriod(activeDailyMap, 'all', now, tzOpts, dateRange);
    totals = {
      totalTokens: history.summary?.grandTotalTokens || 0,
      inputTokens: history.summary?.totalInputTokens || 0,
      cacheCreationTokens: history.summary?.totalCacheCreationTokens ?? allAgg.cacheCreationTokens,
      cacheTokens: history.summary?.totalCacheTokens || 0,
      outputTokens: history.summary?.totalOutputTokens || 0,
      steps: history.summary?.totalSteps || 0,
      activeDays: history.summary?.activeDaysCount || Object.keys(activeDailyMap).length
    };
  } else if (!accountQuery && !hasDateRange && period === 'today') {
    const todayKey = collector.formatLocalDateKey(now, tzOpts);
    const todayRec = activeDailyMap[todayKey] || null;
    const todayTotal = todayRec
      ? Number(todayRec.total || 0)
      : (hasExplicitNow ? 0 : (history.summary?.todayTokens || 0));
    totals = {
      totalTokens: todayTotal,
      inputTokens: Number(todayRec?.input || 0),
      cacheCreationTokens: Math.max(0, Number(todayRec?.cacheWrite ?? todayRec?.cacheCreation ?? todayRec?.cacheCreationTokens ?? 0) || 0),
      cacheTokens: Number(todayRec?.cache || 0),
      outputTokens: Number(todayRec?.output || 0),
      steps: Number(todayRec?.steps || 0),
      activeDays: todayTotal > 0 ? 1 : 0
    };
  } else if (!accountQuery && !hasDateRange && period === 'month') {
    const mAgg = aggregateDailyMapForPeriod(activeDailyMap, 'month', now, tzOpts, dateRange);
    const useSummaryMonth = !hasExplicitNow;
    totals = {
      totalTokens: useSummaryMonth ? (history.summary?.monthTokens ?? mAgg.totalTokens) : mAgg.totalTokens,
      inputTokens: useSummaryMonth ? (history.summary?.currentMonthInput ?? mAgg.inputTokens) : mAgg.inputTokens,
      cacheCreationTokens: useSummaryMonth ? (history.summary?.currentMonthCacheCreation ?? mAgg.cacheCreationTokens) : mAgg.cacheCreationTokens,
      cacheTokens: useSummaryMonth ? (history.summary?.currentMonthCache ?? mAgg.cacheTokens) : mAgg.cacheTokens,
      outputTokens: useSummaryMonth ? (history.summary?.currentMonthOutput ?? mAgg.outputTokens) : mAgg.outputTokens,
      steps: mAgg.steps,
      activeDays: mAgg.activeDays
    };
  } else {
    totals = aggregateDailyMapForPeriod(activeDailyMap, period, now, tzOpts, dateRange);
  }

  let referenceCostUSD = null;
  let referenceCostNote = null;
  let cacheSavingsUSD = null;
  if (costAgg.hasCostMap && costAgg.pricedRequests > 0) {
    referenceCostUSD = costAgg.totalCostUSD;
    cacheSavingsUSD = costAgg.totalCacheSavingsUSD;
    referenceCostNote = (!hasDateRange && !modelQuery && period === 'month')
      ? `本月已计价 ${costAgg.pricedRequests} 次调用参考值`
      : `已计价 ${costAgg.pricedRequests} 次调用参考值 (按模型官方 API 单价)`;
  } else if (!costAgg.hasCostMap && !modelQuery && !hasDateRange) {
    const costTarget = !accountQuery
      ? history
      : (selectedScope === 'unattributed'
        ? (history.unattributedUsage || null)
        : (selectedScope ? (history.usageByAccount?.[selectedScope] || null) : null));
    const pickPricedCount = (ce) => Number(ce?.pricedRequestsCount ?? ce?.pricedRequests ?? 0) || 0;
    const pickCacheSavings = (ce) => {
      const raw = ce?.cacheSavingsUSD ?? ce?.pricedCacheSavingsUSD;
      return (raw !== null && raw !== undefined && typeof raw !== 'boolean' && raw !== '' && Number.isFinite(Number(raw)))
        ? Number(raw)
        : null;
    };
    if (period === 'all' && costTarget?.costEstimate && Number.isFinite(costTarget.costEstimate.pricedCostUSD) && pickPricedCount(costTarget.costEstimate) > 0) {
      const cnt = pickPricedCount(costTarget.costEstimate);
      referenceCostUSD = costTarget.costEstimate.pricedCostUSD;
      cacheSavingsUSD = pickCacheSavings(costTarget.costEstimate);
      referenceCostNote = `已计价 ${cnt} 次调用参考值 (按模型官方 API 单价)`;
    } else if (period === 'month' && costTarget?.costEstimateCurrentMonth && Number.isFinite(costTarget.costEstimateCurrentMonth.pricedCostUSD) && pickPricedCount(costTarget.costEstimateCurrentMonth) > 0) {
      const cnt = pickPricedCount(costTarget.costEstimateCurrentMonth);
      referenceCostUSD = costTarget.costEstimateCurrentMonth.pricedCostUSD;
      cacheSavingsUSD = pickCacheSavings(costTarget.costEstimateCurrentMonth);
      referenceCostNote = `本月已计价 ${cnt} 次调用参考值`;
    }
  }

  const rows = buildUsageBreakdownRows(
    mode,
    activeDailyMap,
    activeDailyModelMap,
    activeModelMeta,
    costAgg,
    period,
    modelQuery,
    now,
    tzOpts,
    dateRange
  );

  const accountsSummary = Object.entries(history.usageByAccount || {}).map(([k, v]) => ({
    accountScopeKey: k,
    email: emailMap.get(k) || emailMap.get(k.toLowerCase()) || null,
    totalTokens: v.totalTokens || 0,
    todayTokens: v.todayTokens || 0,
    monthTokens: v.monthTokens || 0
  }));

  const resolvedLedgerPath = path.resolve(collector.getPricingLedgerPath(options.ledgerPath || options.agDir || null));

  const partialHistory = Boolean(history?.partialHistory || history?.summary?.partialHistory);
  const coldArchiveError = partialHistory
    ? String(history?.coldArchiveError || history?.summary?.coldArchiveError || 'sqlite_cold_archive_read_failed')
    : '';
  const coldArchiveFile = partialHistory
    ? String(history?.coldArchiveFile || history?.summary?.coldArchiveFile || 'pricing_ledger_v1.cold-archive.sqlite')
    : '';

  return {
    ok: true,
    readOnly: options.readOnly !== false,
    mode,
    period,
    dateRange,
    account: selectedScope || 'all',
    accountEmail: selectedAccountEmail,
    accountLabel: selectedAccountLabel,
    modelFilter: modelQuery || null,
    ledgerPath: resolvedLedgerPath,
    firstUseDate: history.firstUseDate || null,
    updatedAt: history.updatedAt || null,
    totals,
    rows,
    sourceBreakdown: modelQuery ? null : activeSourceBreakdown,
    models: modelAgg.models,
    topModels: modelAgg.models.slice(0, 10),
    referenceCostUSD,
    cacheSavingsUSD,
    referenceCostNote,
    accounts: accountsSummary,
    unattributedTokens: history.unattributedUsage?.totalTokens || 0,
    sources: history.sources || null,
    partialHistory,
    ...(partialHistory ? { coldArchiveError, coldArchiveFile } : {})
  };
}

function formatUsdCell(val) {
  return Number.isFinite(val) ? `$${Number(val).toFixed(4)}` : '-';
}

function formatUsageBreakdownTable(res) {
  const isDaily = res.mode === 'daily';
  const periodLabels = {
    today: '今日 (Today)',
    week: '近 7 天 (7d)',
    month: '本月 (Month)',
    all: '累计全部 (All)'
  };
  const rangePart = res.dateRange
    ? ` | 范围: ${res.dateRange.since || '...'} ~ ${res.dateRange.until || '...'}`
    : '';
  const modelPart = res.modelFilter ? ` | 模型筛选: ${res.modelFilter}` : '';
  const lines = [
    `[Antigravity 用量统计 · ${isDaily ? '按日明细 (Daily)' : '按月明细 (Monthly)'}] 周期: ${periodLabels[res.period] || res.period}${rangePart} | 账号: ${res.accountLabel}${modelPart}`
  ];

  if (res.partialHistory) {
    lines.push('  [部分历史 / Partial history] 归档历史不可用，明细仅包含当前账本。');
  }
  const rows = Array.isArray(res.rows) ? res.rows : [];
  if (rows.length === 0) {
    lines.push('  (当前筛选范围内无用量记录)');
    lines.push(`  账本路径: ${res.ledgerPath} (只读模式: ${res.readOnly ? '是' : '否'})`);
    return lines.join('\n');
  }

  const headers = [
    isDaily ? 'Date' : 'Month',
    'Input',
    'Cache W',
    'Cache R',
    'Output',
    'Total',
    'Steps',
    'Cost (USD)'
  ];
  const rightAlign = [false, true, true, true, true, true, true, true];
  const tableRows = rows.map((r) => [
    isDaily ? String(r.date || '') : String(r.month || ''),
    formatCompactTokens(r.inputTokens),
    formatCompactTokens(r.cacheCreationTokens),
    formatCompactTokens(r.cacheTokens),
    formatCompactTokens(r.outputTokens),
    formatCompactTokens(r.totalTokens),
    String(Number(r.steps || 0)),
    formatUsdCell(r.costUSD)
  ]);
  const totalRow = [
    'Total',
    formatCompactTokens(res.totals?.inputTokens),
    formatCompactTokens(res.totals?.cacheCreationTokens),
    formatCompactTokens(res.totals?.cacheTokens),
    formatCompactTokens(res.totals?.outputTokens),
    formatCompactTokens(res.totals?.totalTokens),
    String(Number(res.totals?.steps || 0)),
    formatUsdCell(res.referenceCostUSD)
  ];

  const widths = headers.map((h, col) => {
    let w = h.length;
    for (const row of tableRows) {
      if (row[col].length > w) w = row[col].length;
    }
    if (totalRow[col].length > w) w = totalRow[col].length;
    return w;
  });

  const renderRow = (cells) => '  ' + cells.map((c, idx) => (rightAlign[idx] ? c.padStart(widths[idx]) : c.padEnd(widths[idx]))).join('  ');
  const sep = '  ' + widths.map((w) => '-'.repeat(w)).join('  ');

  lines.push(renderRow(headers));
  lines.push(sep);
  for (const row of tableRows) {
    lines.push(renderRow(row));
  }
  lines.push(sep);
  lines.push(renderRow(totalRow));

  if (Number.isFinite(res.cacheSavingsUSD) && res.cacheSavingsUSD > 0) {
    lines.push(`  缓存节省: $${res.cacheSavingsUSD.toFixed(4)}${res.referenceCostNote ? ` (${res.referenceCostNote})` : ''}`);
  }
  lines.push(`  账本路径: ${res.ledgerPath} (只读模式: ${res.readOnly ? '是' : '否'})`);
  return lines.join('\n');
}

function formatCliUsageText(res) {
  if (!res || !res.ok) {
    return `查询失败. ${res?.error || '未知错误'}`;
  }
  if (res.mode === 'daily' || res.mode === 'monthly') {
    return formatUsageBreakdownTable(res);
  }
  const periodLabels = {
    today: '今日 (Today)',
    week: '近 7 天 (7d)',
    month: '本月 (Month)',
    all: '累计全部 (All)'
  };
  const rangePart = res.dateRange
    ? ` | 范围: ${res.dateRange.since || '...'} ~ ${res.dateRange.until || '...'}`
    : '';
  const cwPart = (Number(res.totals?.cacheCreationTokens) || 0) > 0
    ? ` | 写缓存: ${formatCompactTokens(res.totals.cacheCreationTokens)}`
    : '';
  const lines = [
    `[Antigravity 用量统计] 周期: ${periodLabels[res.period] || res.period}${rangePart} | 账号: ${res.accountLabel}${res.modelFilter ? ` | 模型筛选: ${res.modelFilter}` : ''}`,
    `  总 Token: ${res.totals.totalTokens.toLocaleString('en-US')} (${formatCompactTokens(res.totals.totalTokens)}) | 输入: ${formatCompactTokens(res.totals.inputTokens)}${cwPart} | 缓存读取: ${formatCompactTokens(res.totals.cacheTokens)} | 输出: ${formatCompactTokens(res.totals.outputTokens)} | 步数: ${res.totals.steps} | 活跃天数: ${res.totals.activeDays}`
  ];
  if (res.partialHistory) {
    const fileLabel = res.coldArchiveFile || 'pricing_ledger_v1.cold-archive.sqlite';
    const errDetail = res.coldArchiveError ? ` (${res.coldArchiveError})` : '';
    lines.push(`  [警告: 部分历史 / Partial History] 归档历史账本 ${fileLabel} 读取失败，当前合计仅包含热库数据，已省略归档历史${errDetail}`);
  }
  if (res.sourceBreakdown) {
    lines.push(
      `  来源拆解: 桌面端 ${formatCompactTokens(res.sourceBreakdown.desktop)} | CLI ${formatCompactTokens(res.sourceBreakdown.cli)} | 历史未分来源 ${formatCompactTokens(res.sourceBreakdown.legacyUnallocated)}`
    );
  }
  if (res.referenceCostUSD !== null) {
    const savingsPart = Number.isFinite(res.cacheSavingsUSD) && res.cacheSavingsUSD > 0
      ? ` | 缓存节省: $${res.cacheSavingsUSD.toFixed(4)}`
      : '';
    lines.push(`  参考费用: $${res.referenceCostUSD.toFixed(4)}${savingsPart} (${res.referenceCostNote}. 仅作计价参考)`);
  }
  const displayModels = Array.isArray(res.topModels) && res.topModels.length > 0
    ? res.topModels
    : (Array.isArray(res.models) ? res.models : []);
  if (displayModels.length > 0) {
    lines.push('  模型分布 (Top):');
    for (const m of displayModels.slice(0, 6)) {
      const mCw = (Number(m.cacheCreationTokens) || 0) > 0 ? `, 写缓存 ${formatCompactTokens(m.cacheCreationTokens)}` : '';
      const mCost = Number.isFinite(m.costUSD) ? ` ($${m.costUSD.toFixed(4)})` : '';
      lines.push(`    - ${m.label}: ${formatCompactTokens(m.totalTokens)}${mCost} (输入 ${formatCompactTokens(m.inputTokens)}${mCw}, 缓存 ${formatCompactTokens(m.cacheTokens)}, 输出 ${formatCompactTokens(m.outputTokens)}, ${m.steps} 步)`);
    }
  }
  lines.push(`  账本路径: ${res.ledgerPath} (只读模式: ${res.readOnly ? '是' : '否'})`);
  return lines.join('\n');
}

function escapeCsvField(value, index) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (index < 3 && /^[\s\u0000-\u001f]*[=+\-@]/.test(str)) str = "'" + str;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatCsvRow(fields) {
  return fields.map(escapeCsvField).join(',');
}

function formatCliUsageCsv(res) {
  if (!res || !res.ok) return '';
  const mode = res.mode === 'daily' || res.mode === 'monthly' ? res.mode : 'summary';
  const firstCol = mode === 'daily' ? 'date' : (mode === 'monthly' ? 'month' : 'period');
  const headers = [
    firstCol,
    'account',
    'model',
    'input_tokens',
    'cache_write_tokens',
    'cache_read_tokens',
    'output_tokens',
    'total_tokens',
    'steps',
    'cost_usd',
    'cache_savings_usd'
  ];
  const lines = [formatCsvRow(headers)];
  const accountVal = res.accountEmail || res.account || 'all';
  const fmtCost = (v) => (Number.isFinite(v) ? Number(v).toFixed(6) : '');

  if (mode === 'daily' || mode === 'monthly') {
    for (const row of (Array.isArray(res.rows) ? res.rows : [])) {
      const timeKey = mode === 'daily' ? (row.date || '') : (row.month || '');
      const models = Array.isArray(row.models) && row.models.length > 0 ? row.models : null;
      if (models) {
        for (const m of models) {
          lines.push(formatCsvRow([
            timeKey,
            accountVal,
            m.label || m.modelKey || 'all',
            Number(m.inputTokens || 0),
            Number(m.cacheCreationTokens || 0),
            Number(m.cacheTokens || 0),
            Number(m.outputTokens || 0),
            Number(m.totalTokens || 0),
            Number(m.steps || 0),
            fmtCost(m.costUSD),
            fmtCost(m.cacheSavingsUSD)
          ]));
        }
      } else {
        lines.push(formatCsvRow([
          timeKey,
          accountVal,
          res.modelFilter || 'all',
          Number(row.inputTokens || 0),
          Number(row.cacheCreationTokens || 0),
          Number(row.cacheTokens || 0),
          Number(row.outputTokens || 0),
          Number(row.totalTokens || 0),
          Number(row.steps || 0),
          fmtCost(row.costUSD),
          fmtCost(row.cacheSavingsUSD)
        ]));
      }
    }
    return lines.join('\n');
  }

  const periodVal = res.dateRange
    ? `${res.dateRange.since || ''}..${res.dateRange.until || ''}`
    : (res.period || 'all');
  const models = Array.isArray(res.models) && res.models.length > 0
    ? res.models
    : (Array.isArray(res.topModels) && res.topModels.length > 0 ? res.topModels : null);
  if (models) {
    for (const m of models) {
      lines.push(formatCsvRow([
        periodVal,
        accountVal,
        m.label || m.modelKey || 'all',
        Number(m.inputTokens || 0),
        Number(m.cacheCreationTokens || 0),
        Number(m.cacheTokens || 0),
        Number(m.outputTokens || 0),
        Number(m.totalTokens || 0),
        Number(m.steps || 0),
        fmtCost(m.costUSD),
        fmtCost(m.cacheSavingsUSD)
      ]));
    }
  } else {
    lines.push(formatCsvRow([
      periodVal,
      accountVal,
      res.modelFilter || 'all',
      Number(res.totals?.inputTokens || 0),
      Number(res.totals?.cacheCreationTokens || 0),
      Number(res.totals?.cacheTokens || 0),
      Number(res.totals?.outputTokens || 0),
      Number(res.totals?.totalTokens || 0),
      Number(res.totals?.steps || 0),
      fmtCost(res.referenceCostUSD),
      fmtCost(res.cacheSavingsUSD)
    ]));
  }
  return lines.join('\n');
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const CLI_MONITOR_SCAN_CACHE_MAX = 512;
const _cliMonitorScanCache = new Map();
const _cliMonitorScanCacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
  evictions: 0
};

function normalizeCliMonitorScanCacheKey(filePath) {
  const resolved = path.resolve(String(filePath || ''));
  return process.platform === 'win32'
    ? resolved.replace(/\\/g, '/').toLowerCase()
    : resolved;
}

function cloneTranscriptTailSummary(summary) {
  if (!summary || typeof summary !== 'object') return summary;
  return {
    cwd: summary.cwd ?? null,
    lastStepAtMs: Number(summary.lastStepAtMs) || 0,
    lastModel: summary.lastModel ?? null,
    lastUsage: summary.lastUsage ? { ...summary.lastUsage } : null,
    sessionUsage: summary.sessionUsage ? { ...summary.sessionUsage } : null,
    lastModelStep: summary.lastModelStep ? { ...summary.lastModelStep } : null,
    subagentHits: Number(summary.subagentHits) || 0,
    stepsCount: Number(summary.stepsCount) || 0,
    userTurns: Number(summary.userTurns) || 0,
    truncated: Boolean(summary.truncated)
  };
}

function putCliMonitorScanCacheEntry(cacheKey, mtimeMs, size, summary) {
  if (_cliMonitorScanCache.has(cacheKey)) {
    _cliMonitorScanCache.delete(cacheKey);
  } else if (_cliMonitorScanCache.size >= CLI_MONITOR_SCAN_CACHE_MAX) {
    const oldestKey = _cliMonitorScanCache.keys().next().value;
    if (oldestKey !== undefined) {
      _cliMonitorScanCache.delete(oldestKey);
      _cliMonitorScanCacheStats.evictions += 1;
    }
  }
  _cliMonitorScanCache.set(cacheKey, {
    mtimeMs,
    size,
    summary: cloneTranscriptTailSummary(summary)
  });
}

function getCliMonitorScanCacheStats() {
  return {
    size: _cliMonitorScanCache.size,
    maxEntries: CLI_MONITOR_SCAN_CACHE_MAX,
    hits: _cliMonitorScanCacheStats.hits,
    misses: _cliMonitorScanCacheStats.misses,
    invalidations: _cliMonitorScanCacheStats.invalidations,
    evictions: _cliMonitorScanCacheStats.evictions
  };
}

function clearCliMonitorScanCacheForTest() {
  _cliMonitorScanCache.clear();
  _cliMonitorScanCacheStats.hits = 0;
  _cliMonitorScanCacheStats.misses = 0;
  _cliMonitorScanCacheStats.invalidations = 0;
  _cliMonitorScanCacheStats.evictions = 0;
}

const TRANSCRIPT_TAIL_MIN_WINDOW_BYTES = 65536;
const TRANSCRIPT_TAIL_MAX_WINDOW_BYTES = 262144;

function readTranscriptTailLines(transcriptPath, size) {
  let windowBytes = Math.min(size, TRANSCRIPT_TAIL_MIN_WINDOW_BYTES);
  const fd = fs.openSync(transcriptPath, 'r');
  try {
    while (true) {
      const startOffset = Math.max(0, size - windowBytes);
      const isTruncated = startOffset > 0;
      const readOffset = isTruncated ? startOffset - 1 : 0;
      const bytesToRead = size - readOffset;
      const buf = Buffer.allocUnsafe(bytesToRead);
      let totalRead = 0;
      while (totalRead < bytesToRead) {
        const n = fs.readSync(fd, buf, totalRead, bytesToRead - totalRead, readOffset + totalRead);
        if (n <= 0) break;
        totalRead += n;
      }
      const actualBuf = totalRead === bytesToRead ? buf : buf.subarray(0, totalRead);
      let startsOnBoundary = true;
      let text = '';
      if (isTruncated && actualBuf.length > 0) {
        startsOnBoundary = actualBuf[0] === 0x0a;
        text = actualBuf.subarray(1).toString('utf8');
      } else {
        text = actualBuf.toString('utf8');
      }
      const rawLines = text.split(/\r?\n/);
      if (isTruncated && !startsOnBoundary && rawLines.length > 0) {
        rawLines.shift();
      }
      const lines = rawLines.filter((line) => line.length > 0);
      let parsedAnyValidJson = false;
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const parsed = JSON.parse(lines[i]);
          if (parsed && typeof parsed === 'object') {
            parsedAnyValidJson = true;
            break;
          }
        } catch { }
      }
      if (parsedAnyValidJson || !isTruncated || windowBytes >= TRANSCRIPT_TAIL_MAX_WINDOW_BYTES) {
        return { lines, truncated: isTruncated };
      }
      windowBytes = Math.min(size, Math.min(TRANSCRIPT_TAIL_MAX_WINDOW_BYTES, windowBytes * 2));
    }
  } finally {
    fs.closeSync(fd);
  }
}

function parseTranscriptTailSummary(transcriptPath, options = {}) {
  const out = {
    cwd: null,
    lastStepAtMs: 0,
    lastModel: null,
    lastUsage: null,
    sessionUsage: null,
    lastModelStep: null,
    subagentHits: 0,
    stepsCount: 0,
    userTurns: 0,
    truncated: false
  };
  if (!transcriptPath) return out;
  const full = options.full === true;
  const cacheKey = (full ? 'full:' : 'tail:') + normalizeCliMonitorScanCacheKey(transcriptPath);
  const bypassCache = options?.bypassCache === true || options?.forceRefresh === true;

  let st = options?.stat || null;
  if (!st) {
    try {
      st = fs.statSync(transcriptPath);
    } catch {
      if (_cliMonitorScanCache.delete(cacheKey)) {
        _cliMonitorScanCacheStats.invalidations += 1;
      }
      return out;
    }
  }
  if (!st || (typeof st.isFile === 'function' && !st.isFile())) {
    if (_cliMonitorScanCache.delete(cacheKey)) {
      _cliMonitorScanCacheStats.invalidations += 1;
    }
    return out;
  }

  const mtimeMs = Number(st.mtimeMs) || 0;
  const size = Number(st.size) || 0;
  const cached = _cliMonitorScanCache.get(cacheKey);
  if (!bypassCache && cached && cached.mtimeMs === mtimeMs && cached.size === size) {
    _cliMonitorScanCache.delete(cacheKey);
    _cliMonitorScanCache.set(cacheKey, cached);
    _cliMonitorScanCacheStats.hits += 1;
    return cloneTranscriptTailSummary(cached.summary);
  }
  if (cached && (bypassCache || cached.mtimeMs !== mtimeMs || cached.size !== size)) {
    _cliMonitorScanCacheStats.invalidations += 1;
  }
  _cliMonitorScanCacheStats.misses += 1;

  let parsedOk = false;
  try {
    out.lastStepAtMs = mtimeMs;
    if (size > 0) {
      out.cwd = extractWorkspaceFromTranscriptFile(transcriptPath);
      const processLine = (rawLine) => {
        const line = rawLine.charCodeAt(0) === 0xFEFF ? rawLine.slice(1) : rawLine;
        if (!line) return;
        let obj = null;
        try { obj = JSON.parse(line); } catch { return; }
        if (!obj || typeof obj !== 'object') return;
        out.stepsCount += 1;
        if (obj.type === 'USER_INPUT' || obj.type === 'user_input' || obj.source === 'USER_EXPLICIT' || obj.role === 'user') {
          out.userTurns += 1;
        }
        if (obj.created_at) {
          const ts = Date.parse(obj.created_at);
          if (Number.isFinite(ts) && ts > out.lastStepAtMs) out.lastStepAtMs = ts;
        }
        if (Array.isArray(obj.tool_calls)) {
          for (const tc of obj.tool_calls) {
            if (tc?.name === 'invoke_subagent') out.subagentHits += 1;
          }
        }
        const m = obj.model || obj.chatModel?.model || obj.metadata?.model;
        const mLabel = obj.chatModel?.modelDisplayName || obj.modelLabel || obj.metadata?.modelLabel || null;
        const reqModelRaw = obj.requestedModel || obj.requested_model || obj.metadata?.requestedModel?.model || obj.metadata?.requestedModel || obj.chatModel?.requestedModel?.model || obj.chatModel?.requestedModel || obj.chatModel?.modelOrAlias?.model || ((obj.chatModel?.model && obj.chatModel?.responseModel && obj.chatModel.model !== obj.chatModel.responseModel) ? obj.chatModel.model : null);
        const reqModelStr = typeof reqModelRaw === 'string' ? reqModelRaw.trim() : (reqModelRaw && typeof reqModelRaw === 'object' ? String(reqModelRaw.model || reqModelRaw.alias || '').trim() : '');
        if (typeof m === 'string' && m.trim()) out.lastModel = m.trim();

        let inp = 0, cacheWrite = 0, cap = 0, outp = 0, tot = 0, hasUsage = false;
        const usage = obj.usage || obj.chatModel?.usage;
        if (usage && typeof usage === 'object') {
          inp = Math.max(0, Number(usage.inputTokens ?? usage.input_tokens ?? usage.promptTokens ?? usage.prompt_tokens ?? 0) || 0);
          cacheWrite = extractCacheCreationTokens(usage);
          cap = extractCacheReadTokens(usage);
          outp = Math.max(0, Number(usage.outputTokens ?? usage.output_tokens ?? usage.completionTokens ?? usage.completion_tokens ?? 0) || 0);
          const explicitTot = Number(usage.totalTokens ?? usage.total_tokens);
          tot = Number.isFinite(explicitTot) && explicitTot >= (inp + cacheWrite + cap + outp)
            ? explicitTot
            : (inp + cacheWrite + cap + outp);
          hasUsage = true;
        } else if (hasTopLevelUsageFields(obj)) {
          inp = Math.max(0, Number(obj.input_tokens ?? obj.inputTokens ?? obj.prompt_tokens ?? obj.promptTokens ?? 0) || 0);
          cacheWrite = extractCacheCreationTokens(obj);
          cap = extractCacheReadTokens(obj);
          outp = Math.max(0, Number(obj.output_tokens ?? obj.outputTokens ?? obj.completion_tokens ?? obj.completionTokens ?? 0) || 0);
          const explicitTot = Number(obj.total_tokens ?? obj.totalTokens);
          tot = Number.isFinite(explicitTot) && explicitTot >= (inp + cacheWrite + cap + outp)
            ? explicitTot
            : (inp + cacheWrite + cap + outp);
          hasUsage = true;
        }
        if (hasUsage && Number.isFinite(tot) && tot > 0) {
          out.lastUsage = {
            inputTokens: inp,
            cacheCreationTokens: cacheWrite,
            cacheTokens: cap,
            outputTokens: outp,
            totalTokens: tot
          };
          if (!out.sessionUsage) {
            out.sessionUsage = {
              inputTokens: 0,
              cacheCreationTokens: 0,
              cacheTokens: 0,
              outputTokens: 0,
              totalTokens: 0
            };
          }
          out.sessionUsage.inputTokens += inp;
          out.sessionUsage.cacheCreationTokens += cacheWrite;
          out.sessionUsage.cacheTokens += cap;
          out.sessionUsage.outputTokens += outp;
          out.sessionUsage.totalTokens += tot;
          const rawStatus = String(obj.status || '').toUpperCase();
          const isStreaming = rawStatus === 'RUNNING' || rawStatus === 'STREAMING' || rawStatus === 'IN_PROGRESS';
          const ttftRaw = obj.ttftSec ?? obj.ttft_sec ?? obj.chatModel?.ttftSec;
          const streamRaw = obj.streamingSec ?? obj.streaming_sec ?? obj.chatModel?.streamingSec;
          const durRaw = obj.durationSec ?? obj.duration_sec ?? obj.chatModel?.durationSec;
          const stepIdx = Number.isInteger(obj.step_index) ? obj.step_index : (Number.isInteger(obj.stepIndex) ? obj.stepIndex : null);
          out.lastModelStep = {
            stepIndex: stepIdx,
            responseId: obj.responseId || obj.response_id || null,
            ...(reqModelStr ? { requestedModel: reqModelStr } : {}),
            model: (typeof m === 'string' && m.trim()) ? m.trim() : out.lastModel,
            modelLabel: mLabel,
            inputTokens: inp,
            cacheCreationTokens: cacheWrite,
            cacheTokens: cap,
            outputTokens: outp,
            totalTokens: tot,
            status: isStreaming ? 'streaming' : 'final',
            outcomeStatus: isStreaming ? 'streaming' : (obj.error ? 'failed' : 'success'),
            error: obj.error ? String(obj.error) : null,
            created_at: obj.created_at || null,
            timestamp: obj.created_at ? Date.parse(obj.created_at) : out.lastStepAtMs,
            ttftSec: (() => { const n = parseCliMonitorNum(ttftRaw); return n !== null && n >= 0 ? n : null; })(),
            streamingSec: (() => { const n = parseCliMonitorNum(streamRaw); return n !== null && n >= 0 ? n : null; })(),
            durationSec: (() => { const n = parseCliMonitorNum(durRaw); return n !== null && n > 0 ? n : null; })()
          };
        }
      };

      if (!full) {
        const tail = readTranscriptTailLines(transcriptPath, size);
        for (const line of tail.lines) processLine(line);
        out.truncated = Boolean(tail.truncated);
        if (out.truncated) out.stepsCount = 0;
      } else {
        const CHUNK_SIZE = 65536;
        const fd = fs.openSync(transcriptPath, 'r');
        const buf = Buffer.allocUnsafe(CHUNK_SIZE);
        const decoder = new StringDecoder('utf8');
        let remainder = '';
        let bytesRead = 0;
        try {
          while ((bytesRead = fs.readSync(fd, buf, 0, CHUNK_SIZE, null)) > 0) {
            const chunkText = decoder.write(buf.subarray(0, bytesRead));
            const combined = remainder + chunkText;
            const parts = combined.split(/\r?\n/);
            remainder = parts.pop();
            for (const line of parts) {
              if (line) processLine(line);
            }
          }
          const trailing = remainder + decoder.end();
          if (trailing) {
            for (const line of trailing.split(/\r?\n/)) {
              if (line) processLine(line);
            }
          }
        } finally {
          fs.closeSync(fd);
        }
      }
    }
    parsedOk = true;
  } catch {
    if (_cliMonitorScanCache.delete(cacheKey)) {
      _cliMonitorScanCacheStats.invalidations += 1;
    }
  }
  if (parsedOk) {
    putCliMonitorScanCacheEntry(cacheKey, mtimeMs, size, out);
  }
  return cloneTranscriptTailSummary(out);
}

const CLI_PLACEHOLDER_MODEL_ALIASES = {
  model_placeholder_m35: 'claude-sonnet-5-5',
  model_placeholder_m37: 'gemini-3.8-flash',
  model_placeholder_m318: 'gemini-3.8-flash',
  model_placeholder_m516: 'gemini-4-neon',
  model_placeholder_m517: 'gemini-4-neon',
  model_placeholder_m518: 'gemini-4-neon',
  model_placeholder_m519: 'gemini-4-neon',
  model_placeholder_m525: 'gemini-4-hydrogen',
  model_placeholder_m532: 'gemini-4-neon',
  model_placeholder_m533: 'gemini-4-neon',
  model_placeholder_m534: 'gemini-4-neon',
  model_placeholder_m535: 'gemini-4-neon',
  model_placeholder_m537: 'gemini-4-neon',
  model_placeholder_m556: 'gemini-helium',
  model_placeholder_m557: 'gemini-helium',
  model_placeholder_m558: 'gemini-helium',
  model_placeholder_m559: 'gemini-helium',
  model_placeholder_m668: 'gemini-4-argon',
  model_placeholder_m670: 'gemini-4-carbon',
  model_placeholder_m104: 'gemini-4-carbon',
  model_placeholder_m105: 'gemini-4-argon',
  model_placeholder_m106: 'gemini-4-hydrogen'
};

function stripCliModelPrefixAndEffort(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^product:[a-z0-9_-]+:/i, '').trim();
  s = s.replace(/\s*\((?:low|medium|high|xhigh|minimal|thinking|extended|preview)\)\s*$/i, '').trim();
  s = s.replace(/[-_ ](?:low|medium|high|xhigh|minimal)$/i, '').trim();
  return s;
}

function normalizeCliModelMatchKey(raw) {
  const stripped = stripCliModelPrefixAndEffort(raw);
  const base = core.normalizeModelLookupName?.(stripped) || stripped.toLowerCase();
  return base.replace(/[.\s_-]+/g, ' ').trim();
}

function expandCliModelCandidates(modelInput) {
  const rawList = Array.isArray(modelInput) ? modelInput : [modelInput];
  const rawItems = rawList.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
  const exactLowers = [];
  const normKeys = [];
  const pushExact = (v) => {
    const s = String(v || '').trim().toLowerCase();
    if (s && !exactLowers.includes(s)) exactLowers.push(s);
  };
  const pushNorm = (v) => {
    const s = normalizeCliModelMatchKey(v);
    if (s && !normKeys.includes(s)) normKeys.push(s);
  };

  for (const item of rawItems) {
    pushExact(item);
    const alias = CLI_PLACEHOLDER_MODEL_ALIASES[item.toLowerCase()];
    if (alias) {
      pushExact(alias);
      pushNorm(alias);
    }
    const normId = core.normalizeModelId?.(item);
    if (normId) {
      pushExact(normId);
      pushNorm(normId);
    }
    pushNorm(item);
  }

  if (rawItems.length > 0 && typeof core.groupModelProduct === 'function') {
    const labelCand = rawItems.find(v => !/^model_placeholder_/i.test(v)) || rawItems[0];
    const idCand = rawItems.find(v => /^model_/i.test(v)) || rawItems[0];
    try {
      const g = core.groupModelProduct({ modelId: idCand, label: labelCand });
      if (g?.productKey) {
        pushExact(g.productKey);
        pushNorm(g.productKey);
      }
      if (g?.productLabel) {
        pushNorm(g.productLabel);
      }
    } catch {}
  }

  return {
    primaryRaw: rawItems[0] || '',
    exactLowers,
    normKeys
  };
}

function resolveCliModelContextBudget(modelInput, options = {}) {
  const hasCustomPlan = (dir) => Boolean(dir && fs.existsSync(path.join(dir, 'custom_plan_v1.json')));
  const homeAgDir = options.homeDir ? path.join(options.homeDir, '.gemini', 'antigravity') : '';
  const prefDir = hasCustomPlan(options.agDir)
    ? options.agDir
    : (hasCustomPlan(options.stateDir)
      ? options.stateDir
      : (hasCustomPlan(homeAgDir) ? homeAgDir : (options.agDir || options.stateDir || '')));
  const settingsSnap = collector.getPluginSettings(prefDir ? { targetDir: prefDir } : {});
  const prefs = settingsSnap?.contextPreferences || {};
  const unified = settingsSnap?.contextUnifiedPreference || null;
  const { primaryRaw: modelStr, exactLowers, normKeys } = expandCliModelCandidates(modelInput);

  let matchedPref = null;
  let matchedKey = null;
  for (const [k, pref] of Object.entries(prefs)) {
    if (!pref || typeof pref !== 'object') continue;
    const kLower = String(k).trim().toLowerCase();
    if (exactLowers.includes(kLower)) {
      matchedPref = pref;
      matchedKey = k;
      break;
    }
  }
  if (!matchedPref) {
    for (const [k, pref] of Object.entries(prefs)) {
      if (!pref || typeof pref !== 'object') continue;
      const kNorm = normalizeCliModelMatchKey(k);
      if (kNorm && normKeys.includes(kNorm)) {
        matchedPref = pref;
        matchedKey = k;
        break;
      }
    }
  }

  const scopeMode = settingsSnap?.contextScopeMode || 'per_model';
  if (!matchedPref && scopeMode === 'unified' && unified && unified.mode && unified.mode !== 'default') {
    matchedPref = unified;
    matchedKey = 'unified';
  }

  const cliSettingsPath = options.cliSettingsPath || path.join(
    options.agCliDir || path.join(options.homeDir || os.homedir(), '.gemini', 'antigravity-cli'),
    'settings.json'
  );
  const cliSettings = options.includeCliSettings === false ? null : readJsonSafe(cliSettingsPath);
  const cliSettingsLimit = options.includeCliSettings === false ? null : parseCliWindowString(cliSettings?.contextWindow);

  let budgetTokens = null;
  let budgetSource = null;

  if (matchedPref) {
    if (matchedPref.mode === 'fixed' && Number.isFinite(Number(matchedPref.limitTokens)) && Number(matchedPref.limitTokens) > 0) {
      budgetTokens = Number(matchedPref.limitTokens);
      budgetSource = `per_model_pref:${matchedKey}`;
    } else if (matchedPref.mode === 'default') {
      budgetTokens = 128000;
      budgetSource = `per_model_pref:${matchedKey}`;
    } else if (matchedPref.mode === 'dynamic') {
      budgetTokens = cliSettingsLimit || null;
      budgetSource = `per_model_pref:${matchedKey}:dynamic`;
    }
  }

  if (!budgetTokens && cliSettingsLimit) {
    budgetTokens = cliSettingsLimit;
    budgetSource = 'cli_settings_contextWindow';
  }

  if (!budgetTokens && modelStr) {
    try {
      const b = core.getModelContextBudget?.(modelStr, options.cascadeModelConfigs || null);
      if (b && Number.isFinite(Number(b.maxTokens)) && Number(b.maxTokens) > 0 && !b.isFallback) {
        budgetTokens = Number(b.maxTokens);
        budgetSource = 'model_catalog';
      }
      if (!budgetTokens && typeof core.resolveModelMaxContextTokens === 'function') {
        const resolvedCap = core.resolveModelMaxContextTokens(
          [...(Array.isArray(modelInput) ? modelInput : [modelStr]), ...exactLowers],
          options.cascadeModelConfigs || [],
          options.availableModels || null
        );
        if (Number.isFinite(Number(resolvedCap)) && Number(resolvedCap) > 0) {
          budgetTokens = Number(resolvedCap);
          budgetSource = 'model_catalog';
        }
      }
    } catch {}
  }

  return {
    model: modelStr || null,
    preference: matchedPref,
    preferenceKey: matchedKey,
    cliSettingsLimit,
    limitTokens: budgetTokens || null,
    budgetSource: budgetSource || 'unknown'
  };
}

function saveCliModelContextPreference({
  model,
  mode = 'fixed',
  limitTokens = null,
  clear = false,
  syncCliSettings = false,
  stateDir = null,
  agCliDir = null,
  homeDir = null
} = {}) {
  if (!model || !String(model).trim()) {
    return { ok: false, error: '必须指定 --model 模型名称或标识' };
  }
  const cleanModel = String(model).trim();
  const parsedLimit = limitTokens !== null && limitTokens !== undefined ? parseCliWindowString(limitTokens) : null;
  if (!clear && mode === 'fixed' && (!parsedLimit || parsedLimit <= 0)) {
    return { ok: false, error: 'mode=fixed 时必须提供有效的 --limit 正整数或 K/M 窗口值' };
  }
  const payload = clear
    ? { clearContextPreferences: [cleanModel] }
    : {
        contextPreference: {
          modelId: cleanModel,
          mode,
          limitTokens: mode === 'fixed' ? parsedLimit : null
        }
      };

  const saveRes = collector.savePluginSettings(payload, { stateDir });
  if (!saveRes || !saveRes.ok) {
    return { ok: false, error: saveRes?.error || '保存按模型上下文偏好失败' };
  }

  let cliSettingsSynced = false;
  let cliSettingsPath = null;
  if (syncCliSettings) {
    const cliDir = agCliDir || path.join(homeDir || os.homedir(), '.gemini', 'antigravity-cli');
    cliSettingsPath = path.join(cliDir, 'settings.json');
    try {
      fs.mkdirSync(cliDir, { recursive: true });
      const cur = readJsonSafe(cliSettingsPath) || {};
      if (clear || mode === 'default' || mode === 'dynamic') {
        delete cur.contextWindow;
      } else if (mode === 'fixed' && Number.isFinite(Number(parsedLimit))) {
        const n = Math.round(Number(parsedLimit));
        cur.contextWindow = n % 1000 === 0 ? `${n / 1000}K` : String(n);
      }
      const tmp = `${cliSettingsPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(cur, null, 2) + '\n', 'utf8');
        storage.renameFileWithTransientRetrySync(fs, tmp, cliSettingsPath);
        cliSettingsSynced = true;
      } finally {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { }
      }
    } catch {}
  }

  return {
    ok: true,
    savedImmediately: true,
    model: cleanModel,
    mode: clear ? 'cleared' : mode,
    limitTokens: clear ? null : (mode === 'fixed' ? parsedLimit : null),
    contextPreferences: saveRes.contextPreferences || {},
    cliSettingsSynced,
    cliSettingsPath,
    effectiveTiming: {
      cliProcess: 'after_restart',
      desktopRenderer: 'next_request',
      explanation: '配置已立即保存至磁盘. 状态栏与看板已立即按新上限重算分母与百分比; 独立 agy CLI 宿主压缩阈值需重启或新开会话后生效 (若受原生二进制上限限制需先执行 unlock --cli).'
    }
  };
}

function computeCliSessionSpeedMetrics(latestCall, dbMeta = null, nowMs = Date.now()) {
  if (!latestCall || typeof latestCall !== 'object') {
    return { speedTokPerSec: null, speedSource: 'idle', latestCallMetrics: null };
  }
  const stepIdx = Number.isInteger(latestCall.stepIndex) ? latestCall.stepIndex : null;
  const dbStep = (dbMeta && dbMeta.stepMetaMap && stepIdx !== null) ? dbMeta.stepMetaMap.get(stepIdx) : null;

  const outp = Math.max(0, Number(latestCall.outputTokens ?? 0));
  const rawStatus = String(latestCall.outcomeStatus || latestCall.status || '').toLowerCase();
  const ttftCall = parseCliMonitorNum(latestCall.ttftSec);
  const ttftDb = parseCliMonitorNum(dbStep?.ttftSec);
  const ttftSec = (ttftCall !== null && ttftCall >= 0)
    ? ttftCall
    : ((ttftDb !== null && ttftDb >= 0) ? ttftDb : null);

  const streamCall = parseCliMonitorNum(latestCall.streamingSec);
  const streamDb = parseCliMonitorNum(dbStep?.streamingSec);
  let streamingSec = (streamCall !== null && streamCall >= 0)
    ? streamCall
    : ((streamDb !== null && streamDb >= 0) ? streamDb : null);

  const durCall = parseCliMonitorNum(latestCall.durationSec);
  let durationSec = (durCall !== null && durCall > 0)
    ? durCall
    : null;
  if (durationSec === null) {
    const durMs = Number(latestCall.durationMs || latestCall.elapsedMs || 0);
    if (Number.isFinite(durMs) && durMs > 0) {
      durationSec = Number((durMs / 1000).toFixed(4));
    } else if (ttftSec !== null && streamingSec !== null) {
      durationSec = Number((ttftSec + streamingSec).toFixed(4));
    } else if (streamingSec !== null && streamingSec > 0) {
      durationSec = streamingSec;
    }
  }

  if (rawStatus === 'streaming' && streamingSec === null && outp > 0) {
    const ts = Number(latestCall.timestamp || (latestCall.created_at ? Date.parse(latestCall.created_at) : 0)) || 0;
    if (ts > 0 && nowMs > ts) {
      const elapsedSec = (nowMs - ts) / 1000;
      const estStream = ttftSec !== null ? Math.max(0, elapsedSec - ttftSec) : elapsedSec;
      if (estStream > 0 && estStream < 3600) {
        streamingSec = Number(estStream.toFixed(4));
        if (durationSec === null) durationSec = Number(elapsedSec.toFixed(4));
      }
    }
  }

  const streamSpNum = parseCliMonitorNum(latestCall.streamingTps);
  const streamSpeedIn = (streamSpNum !== null && streamSpNum > 0) ? streamSpNum : null;
  const overallSpNum = parseCliMonitorNum(latestCall.tps);
  const overallSpeedIn = (overallSpNum !== null && overallSpNum > 0) ? overallSpNum : null;

  const evalRes = typeof core.evaluateGenerationExperience === 'function'
    ? core.evaluateGenerationExperience({
        status: rawStatus || 'final',
        outcomeStatus: rawStatus || 'final',
        ttftSec,
        streamingSec,
        totalDurationSec: durationSec,
        streamSpeed: streamSpeedIn,
        overallTps: overallSpeedIn,
        outputTokens: outp,
        error: latestCall.error || null
      })
    : null;

  const rowSpeedInfo = typeof core.resolveRequestRowSpeed === 'function'
    ? core.resolveRequestRowSpeed({
        outputTokens: outp,
        ttftSec,
        streamingSec,
        durationSec,
        streamingTps: streamSpeedIn,
        tps: overallSpeedIn,
        status: rawStatus || 'final',
        outcomeStatus: rawStatus || 'final'
      })
    : null;

  const reqModelMeta = typeof core.resolveRequestedModelDisplay === 'function'
    ? core.resolveRequestedModelDisplay(latestCall.requestedModel || latestCall.requestedModelRaw || dbStep?.requestedModel || null)
    : { text: latestCall.requestedModel || null };

  let speedTokPerSec = null;
  let speedSource = evalRes?.phase || 'unavailable';
  if (evalRes && evalRes.phase !== 'waiting' && evalRes.phase !== 'idle' && evalRes.phase !== 'canceled' && evalRes.phase !== 'failed') {
    if (!evalRes.isSampleSparse && evalRes.streamSpeed != null && Number.isFinite(Number(evalRes.streamSpeed))) {
      speedTokPerSec = Number(Number(evalRes.streamSpeed).toFixed(1));
      speedSource = 'streaming';
    } else if (!evalRes.isSampleSparse && evalRes.overallTps != null && Number.isFinite(Number(evalRes.overallTps))) {
      speedTokPerSec = Number(Number(evalRes.overallTps).toFixed(1));
      speedSource = 'overall';
    } else if (evalRes.isSampleSparse) {
      speedSource = 'sparse_sample';
    }
  }

  return {
    speedTokPerSec,
    speedSource,
    requestedModel: reqModelMeta?.text || null,
    latestCallMetrics: {
      callId: latestCall.callId || latestCall.responseId || null,
      stepIndex: stepIdx,
      created_at: latestCall.created_at || (latestCall.timestamp ? new Date(latestCall.timestamp).toISOString() : null),
      status: rawStatus || 'final',
      requestedModel: reqModelMeta?.text || null,
      outputTokens: outp,
      ttftSec,
      streamingSec,
      durationSec,
      streamSpeed: evalRes?.streamSpeed ?? streamSpeedIn,
      overallTps: evalRes?.overallTps ?? overallSpeedIn,
      rowSpeedTokPerSec: rowSpeedInfo?.speed ?? null,
      rowSpeedSource: rowSpeedInfo?.source ?? null,
      speedReason: rowSpeedInfo?.reasonCode ?? null,
      excludesTtft: speedSource === 'streaming',
      isSampleSparse: Boolean(evalRes?.isSampleSparse)
    }
  };
}

function scanCliSessions(options = {}) {
  const home = options.homeDir || os.homedir();
  const { primaryCliDir: agCliDir, cliDirs } = resolveCliAppDataDirs(options);
  const agDir = options.agDir || process.env.AG_DIR || path.join(home, '.gemini', 'antigravity');
  const nowMs = Number(options.nowMs) || Date.now();
  const activeThresholdMs = Number(options.activeThresholdMs) || 120000;
  const idleThresholdMs = Number(options.idleThresholdMs) || 3600000;

  const sessionMap = new Map();
  const transcriptTailBySession = new Map();
  const sessionCliDirMap = new Map();
  const sessionTranscriptMtimeMap = new Map();
  const ensureSession = (id) => {
    const cleanId = String(id || '').trim();
    if (!cleanId) return null;
    if (!sessionMap.has(cleanId)) {
      sessionMap.set(cleanId, {
        sessionId: cleanId,
        shortId: cleanId.slice(0, 8),
        cwd: null,
        model: null,
        modelLabel: null,
        contextUsedTokens: null,
        contextLimitTokens: null,
        contextLimitSource: 'unknown',
        contextRemainingTokens: null,
        contextPercent: null,
        sessionTotalTokens: 0,
        sessionInputTokens: 0,
        sessionCacheCreationTokens: 0,
        sessionCacheTokens: 0,
        sessionOutputTokens: 0,
        cacheHitRate: null,
        turnCount: 0,
        stepCount: 0,
        speedTokPerSec: null,
        speedSource: 'idle',
        latestCallMetrics: null,
        requestCount: 0,
        lastActiveMs: 0,
        lastActiveAt: null,
        status: 'unknown',
        hasPresenceLock: false,
        isSubagent: false,
        parentSessionId: null,
        sources: []
      });
    }
    return sessionMap.get(cleanId);
  };

  for (const cliRoot of cliDirs) {
    const presenceDir = path.join(cliRoot, 'presence');
    if (fs.existsSync(presenceDir)) {
      try {
        for (const entry of fs.readdirSync(presenceDir, { withFileTypes: true })) {
          if (!entry.isFile() || !entry.name.endsWith('.lock')) continue;
          const sid = entry.name.slice(0, -5);
          const s = ensureSession(sid);
          if (!s) continue;
          s.hasPresenceLock = true;
          if (!s.sources.includes('presence')) s.sources.push('presence');
          if (!sessionCliDirMap.has(sid)) sessionCliDirMap.set(sid, cliRoot);
          try {
            const st = fs.statSync(path.join(presenceDir, entry.name));
            if (st.mtimeMs > s.lastActiveMs) s.lastActiveMs = st.mtimeMs;
          } catch {}
        }
      } catch {}
    }
  }

  const bypassScanCache = options.bypassCache === true || options.forceRefresh === true;
  for (const cliRoot of cliDirs) {
    const brainDir = path.join(cliRoot, 'brain');
    if (fs.existsSync(brainDir)) {
      try {
        for (const entry of fs.readdirSync(brainDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const tPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
          let tStat = null;
          try {
            tStat = fs.statSync(tPath);
          } catch {
            continue;
          }
          if (!tStat || (typeof tStat.isFile === 'function' && !tStat.isFile())) continue;
          const s = ensureSession(entry.name);
          if (!s) continue;
          if (!s.sources.includes('transcript')) s.sources.push('transcript');
          const tail = parseTranscriptTailSummary(tPath, {
            full: true,
            stat: tStat,
            bypassCache: bypassScanCache
          });
          const prevTailMs = sessionTranscriptMtimeMap.get(entry.name) || -1;
          const curTailMs = Number(tail.lastStepAtMs || tStat.mtimeMs || 0);
          const isNewerTranscript = !transcriptTailBySession.has(entry.name) || curTailMs >= prevTailMs;
          if (isNewerTranscript) {
            transcriptTailBySession.set(entry.name, tail);
            sessionCliDirMap.set(entry.name, cliRoot);
            sessionTranscriptMtimeMap.set(entry.name, curTailMs);
          }
          if (tail.cwd && (!s.cwd || isNewerTranscript)) s.cwd = tail.cwd;
          if (tail.lastModel && (!s.model || isNewerTranscript)) s.model = tail.lastModel;
          if (tail.lastModelStep?.modelLabel && (!s.modelLabel || isNewerTranscript)) s.modelLabel = tail.lastModelStep.modelLabel;
          if (tail.lastStepAtMs > s.lastActiveMs) s.lastActiveMs = tail.lastStepAtMs;
          if (tail.lastUsage && (s.contextUsedTokens === null || isNewerTranscript)) {
            s.contextUsedTokens = tail.lastUsage.totalTokens;
          }
          if (tail.userTurns > 0) s.turnCount = Math.max(s.turnCount || 0, tail.userTurns);
          if (tail.stepsCount > 0) s.stepCount = Math.max(s.stepCount || 0, tail.stepsCount);
          const transcriptSessionUsage = tail.sessionUsage || tail.lastUsage;
          if (transcriptSessionUsage && (s.sessionTotalTokens === 0 || isNewerTranscript)) {
            s.sessionTotalTokens = transcriptSessionUsage.totalTokens;
            s.sessionInputTokens = transcriptSessionUsage.inputTokens;
            s.sessionCacheCreationTokens = transcriptSessionUsage.cacheCreationTokens || 0;
            s.sessionCacheTokens = transcriptSessionUsage.cacheTokens;
            s.sessionOutputTokens = transcriptSessionUsage.outputTokens;
            s.cacheHitRate = computeCacheHitRate(transcriptSessionUsage);
          }
        }
      } catch {}
    }
  }

  const ledgerTarget = options.ledgerPath || agDir;
  const resolvedLedgerPath = path.resolve(collector.getPricingLedgerPath(ledgerTarget));
  const cliCallsBySession = new Map();
  const pushCliCall = (c) => {
    if (!c || typeof c !== 'object') return;
    if (String(c.source || '').toLowerCase() !== 'cli') return;
    if (!c.cascadeId) return;
    const sid = String(c.cascadeId).trim();
    if (!sid) return;
    if (!cliCallsBySession.has(sid)) cliCallsBySession.set(sid, []);
    cliCallsBySession.get(sid).push(c);
  };

  let usedSqliteCliStream = false;
  if (!options.disableSqlite && typeof storage.forEachSqliteLedgerCallsBySourceSync === 'function') {
    const sqlCliRes = storage.forEachSqliteLedgerCallsBySourceSync(
      resolvedLedgerPath,
      'cli',
      (c) => pushCliCall(c),
      { includeColdArchive: false, requireHot: true }
    );
    if (sqlCliRes && sqlCliRes.ok && sqlCliRes.hotOk) {
      usedSqliteCliStream = true;
    }
  }
  if (!usedSqliteCliStream) {
    const ledger = collector.loadPricingLedger(ledgerTarget, { readOnly: true });
    const callsMap = ledger && !ledger.__corrupted && !ledger.__unreadable && ledger.calls && typeof ledger.calls === 'object'
      ? ledger.calls
      : null;
    if (callsMap) {
      for (const k in callsMap) {
        if (!Object.prototype.hasOwnProperty.call(callsMap, k)) continue;
        pushCliCall(callsMap[k]);
      }
    }
  }

  const resolveCliCallTs = (c) => {
    const num = Number(c?.timestampMs ?? c?.tsMs ?? c?.recordedAtMs ?? c?.timestamp ?? c?.updatedAt);
    if (Number.isFinite(num) && num > 0) return num > 1e11 ? num : num * 1000;
    const rawStr = c?.created_at || c?.createdAt || c?.recordedAt;
    if (rawStr) {
      const p = Date.parse(rawStr);
      if (Number.isFinite(p) && p > 0) return p;
    }
    return 0;
  };
  const extractCliCacheWrite = (c) => Math.max(
    0,
    Number(
      c?.cacheCreationInputTokens
      ?? c?.cache_creation_input_tokens
      ?? c?.cache_creation_tokens
      ?? c?.cacheWriteTokens
      ?? c?.cacheCreationTokens
      ?? 0
    ) || 0
  );

  for (const [sid, list] of cliCallsBySession.entries()) {
    const s = ensureSession(sid);
    if (!s) continue;
    if (!s.sources.includes('ledger')) s.sources.push('ledger');
    list.sort((a, b) => {
      const ta = resolveCliCallTs(a);
      const tb = resolveCliCallTs(b);
      if (ta !== tb) return ta - tb;
      return Number(a.stepIndex || 0) - Number(b.stepIndex || 0);
    });
    let sumTokens = 0;
    let sumInput = 0;
    let sumCacheWrite = 0;
    let sumCache = 0;
    let sumOutput = 0;
    const userTurnIndices = new Set();
    for (const c of list) {
      const inp = Math.max(0, Number(c.inputTokens ?? c.input_tokens ?? 0) || 0);
      const cw = extractCliCacheWrite(c);
      const cap = Math.max(0, Number(c.cacheReadTokens ?? c.cache_read_tokens ?? c.cacheTokens ?? 0) || 0);
      const outp = Math.max(0, Number(c.outputTokens ?? c.output_tokens ?? 0) || 0);
      const explicitTot = Number(c.totalTokens);
      const tot = Number.isFinite(explicitTot) && explicitTot >= (inp + cw + cap + outp)
        ? explicitTot
        : (inp + cw + cap + outp);
      sumTokens += tot;
      sumInput += inp;
      sumCacheWrite += cw;
      sumCache += cap;
      sumOutput += outp;
      const ts = resolveCliCallTs(c);
      if (ts > s.lastActiveMs) s.lastActiveMs = ts;
      if (c.parentCascadeId && !s.parentSessionId) {
        s.isSubagent = true;
        s.parentSessionId = String(c.parentCascadeId);
      }
      if (c.agentRole === 'subagent') s.isSubagent = true;
      if (c.stepIndex !== undefined && c.stepIndex !== null) userTurnIndices.add(c.stepIndex);
    }
    const latest = list[list.length - 1];
    s.requestCount = list.length;
    s.sessionTotalTokens = sumTokens;
    s.sessionInputTokens = sumInput;
    s.sessionCacheCreationTokens = sumCacheWrite;
    s.sessionCacheTokens = sumCache;
    s.sessionOutputTokens = sumOutput;
    s.cacheHitRate = computeCacheHitRate({
      inputTokens: sumInput,
      cacheCreationTokens: sumCacheWrite,
      cacheTokens: sumCache
    });
    s.turnCount = s.turnCount || userTurnIndices.size || Math.max(1, Math.round(list.length / 2));
    s.stepCount = Math.max(s.stepCount || 0, list.length);
    if (latest) {
      s.model = latest.modelExactId || latest.model || s.model;
      s.modelLabel = latest.modelLabel || latest.model || s.modelLabel;
      const inp = Math.max(0, Number(latest.inputTokens ?? latest.input_tokens ?? 0) || 0);
      const cw = extractCliCacheWrite(latest);
      const cap = Math.max(0, Number(latest.cacheReadTokens ?? latest.cache_read_tokens ?? latest.cacheTokens ?? 0) || 0);
      const outp = Math.max(0, Number(latest.outputTokens ?? latest.output_tokens ?? 0) || 0);
      const latestCtx = inp + cw + cap + outp;
      if (latestCtx > 0) s.contextUsedTokens = latestCtx;
    }
  }

  for (const s of sessionMap.values()) {
    const list = cliCallsBySession.get(s.sessionId) || [];
    const latestLedgerCall = list.length ? list[list.length - 1] : null;
    const tailStep = transcriptTailBySession.get(s.sessionId)?.lastModelStep || null;

    let activeCall = latestLedgerCall;
    if (tailStep) {
      const ledgerStep = latestLedgerCall && Number.isInteger(latestLedgerCall.stepIndex) ? latestLedgerCall.stepIndex : -1;
      const tailStepIdx = Number.isInteger(tailStep.stepIndex) ? tailStep.stepIndex : -1;
      const tailTs = Number(tailStep.timestamp || 0) || 0;
      const ledgerTs = latestLedgerCall ? resolveCliCallTs(latestLedgerCall) : 0;
      const sameStep = (tailStepIdx >= 0 && ledgerStep >= 0 && tailStepIdx === ledgerStep);
      const tailIsNewer = !latestLedgerCall
        || (sameStep && tailStep.status === 'streaming' && String(latestLedgerCall.status || '').toLowerCase() === 'streaming')
        || (!sameStep && tailStep.status === 'streaming')
        || (tailStepIdx > ledgerStep && tailStepIdx >= 0)
        || (!sameStep && tailTs > ledgerTs + 1000);
      if (tailIsNewer) {
        activeCall = sameStep && latestLedgerCall
          ? {
              ...latestLedgerCall,
              cacheCreationInputTokens: Math.max(extractCliCacheWrite(latestLedgerCall), Number(tailStep.cacheCreationTokens || 0)),
              outputTokens: Math.max(Number(latestLedgerCall.outputTokens || 0), Number(tailStep.outputTokens || 0)),
              totalTokens: Math.max(Number(latestLedgerCall.totalTokens || 0), Number(tailStep.totalTokens || 0)),
              status: tailStep.status || latestLedgerCall.status
            }
          : tailStep;
        if (tailStep.totalTokens > 0) s.contextUsedTokens = tailStep.totalTokens;
        if (tailStep.model) s.model = tailStep.model;
        if (tailStep.modelLabel) s.modelLabel = tailStep.modelLabel;
      }
    }

    if (activeCall) {
      let dbMeta = null;
      const needsDbSpeed = (activeCall.streamingSec == null && activeCall.streamingTps == null && activeCall.durationSec == null && activeCall.durationMs == null);
      if (needsDbSpeed && typeof collector.loadConversationDbMeta === 'function') {
        const preferredCliDir = sessionCliDirMap.get(s.sessionId) || agCliDir;
        const dbCandidates = [preferredCliDir, ...cliDirs.filter((d) => d !== preferredCliDir)];
        for (const candidateDir of dbCandidates) {
          const dbPath = path.join(candidateDir, 'conversations', `${s.sessionId}.db`);
          if (fs.existsSync(dbPath)) {
            dbMeta = collector.loadConversationDbMeta(dbPath, s.sessionId);
            break;
          }
        }
      }
      const speedInfo = computeCliSessionSpeedMetrics(activeCall, dbMeta, nowMs);
      s.speedTokPerSec = speedInfo.speedTokPerSec;
      s.speedSource = speedInfo.speedSource;
      s.requestedModel = speedInfo.requestedModel || s.requestedModel || null;
      s.latestCallMetrics = speedInfo.latestCallMetrics;
    }
  }

  const sessions = [];
  const budgetByModelSig = new Map();
  for (const s of sessionMap.values()) {
    if (options.sessionFilter) {
      const sf = String(options.sessionFilter).trim().toLowerCase();
      if (!s.sessionId.toLowerCase().startsWith(sf) && s.sessionId.toLowerCase() !== sf) continue;
    }
    if (options.cwdFilter) {
      const cf = path.resolve(String(options.cwdFilter)).toLowerCase();
      if (!s.cwd || path.resolve(s.cwd).toLowerCase() !== cf) continue;
    }
    const preferredCliDir = sessionCliDirMap.get(s.sessionId) || agCliDir;
    const effectiveSettingsCliDir = fs.existsSync(path.join(preferredCliDir, 'settings.json'))
      ? preferredCliDir
      : agCliDir;
    const modelBudgetSig = `${effectiveSettingsCliDir}\0${s.model || ''}\0${s.modelLabel || ''}`;
    let budget = budgetByModelSig.get(modelBudgetSig);
    if (!budget) {
      budget = resolveCliModelContextBudget([s.model, s.modelLabel], {
        stateDir: options.stateDir,
        agDir,
        agCliDir: effectiveSettingsCliDir,
        homeDir: home
      });
      budgetByModelSig.set(modelBudgetSig, budget);
    }
    s.contextLimitTokens = budget.limitTokens;
    s.contextLimitSource = budget.budgetSource;
    if (s.contextUsedTokens !== null && s.contextLimitTokens) {
      s.contextPercent = Math.min(999, Math.round((s.contextUsedTokens / s.contextLimitTokens) * 1000) / 10);
      s.contextRemainingTokens = Math.max(0, s.contextLimitTokens - s.contextUsedTokens);
    } else {
      s.contextPercent = null;
      s.contextRemainingTokens = null;
    }
    if (s.lastActiveMs > 0) {
      s.lastActiveAt = new Date(s.lastActiveMs).toISOString();
      const age = Math.max(0, nowMs - s.lastActiveMs);
      if (age <= activeThresholdMs) s.status = 'active';
      else if (age <= idleThresholdMs) s.status = 'idle';
      else s.status = 'stale';
    } else if (s.hasPresenceLock && s.requestCount === 0) {
      s.status = 'started';
      s.contextUsedTokens = 0;
      if (s.contextLimitTokens) {
        s.contextPercent = 0;
        s.contextRemainingTokens = s.contextLimitTokens;
      }
    }
    sessions.push(s);
  }

  sessions.sort((a, b) => b.lastActiveMs - a.lastActiveMs);
  const activeSessionCount = sessions.filter(s => s.status === 'active' || s.status === 'started').length;
  const staleSessionCount = sessions.filter(s => s.status === 'stale').length;
  return {
    ok: true,
    agCliDir,
    agCliDirs: cliDirs,
    sessionCount: sessions.length,
    activeSessionCount,
    staleSessionCount,
    sessions,
    scannedAt: new Date(nowMs).toISOString()
  };
}

function maskSessionId(sessionId) {
  const s = String(sessionId || '').trim();
  if (!s) return '—';
  if (s.length <= 12) return s;
  return `${s.slice(0, 8)}…${s.slice(-4)}`;
}

function getSessionDetail({ sessionId, source = null, agCliDir = null, agCliDirs = null, extraCliDirs = null, jetskiAppDataDir = null, agDir = null, stateDir = null, homeDir = null, env = null, nowMs = Date.now(), bypassCache = false } = {}) {
  const cleanSid = String(sessionId || '').trim();
  if (!cleanSid || /[/\\]|\.\./.test(cleanSid) || cleanSid.length > 128) {
    return { ok: false, code: 'INVALID_SESSION_ID', error: '会话 ID 为空或格式非法', sessionId: cleanSid };
  }
  const reqSourceRaw = source ? String(source).trim().toLowerCase() : '';
  const reqSource = (reqSourceRaw === 'desktop' || reqSourceRaw === 'cli') ? reqSourceRaw : null;

  const home = homeDir || os.homedir();
  const { primaryCliDir: resolvedCliDir, cliDirs } = resolveCliAppDataDirs({
    agCliDir,
    agCliDirs,
    extraCliDirs,
    jetskiAppDataDir,
    homeDir,
    env
  });
  const resolvedAgDir = agDir || process.env.AG_DIR || path.join(home, '.gemini', 'antigravity');

  const resolveMatchedCliDirForSession = () => {
    let bestTranscriptDir = null;
    let bestTranscriptMtime = -1;
    let firstDbDir = null;
    let firstLockDir = null;
    for (const dir of cliDirs) {
      const tp = path.join(dir, 'brain', cleanSid, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const st = fs.statSync(tp);
        if (st && st.isFile() && st.mtimeMs >= bestTranscriptMtime) {
          bestTranscriptMtime = st.mtimeMs;
          bestTranscriptDir = dir;
        }
      } catch {}
      if (!firstDbDir && fs.existsSync(path.join(dir, 'conversations', `${cleanSid}.db`))) {
        firstDbDir = dir;
      }
      if (!firstLockDir && fs.existsSync(path.join(dir, 'presence', `${cleanSid}.lock`))) {
        firstLockDir = dir;
      }
    }
    return bestTranscriptDir || firstDbDir || firstLockDir || resolvedCliDir;
  };

  const buildDetailForSource = (srcName) => {
    const matchedCliDir = srcName === 'cli' ? resolveMatchedCliDirForSession() : resolvedCliDir;
    const baseDir = srcName === 'cli' ? matchedCliDir : resolvedAgDir;
    const transcriptPath = path.join(baseDir, 'brain', cleanSid, '.system_generated', 'logs', 'transcript.jsonl');
    const hasTranscript = fs.existsSync(transcriptPath);
    const convDir = path.join(baseDir, 'conversations');
    const dbPath = path.join(convDir, `${cleanSid}.db`);
    const hasDb = fs.existsSync(dbPath);
    const hasPresenceLock = srcName === 'cli' && cliDirs.some((d) => fs.existsSync(path.join(d, 'presence', `${cleanSid}.lock`)));

    const tail = hasTranscript ? parseTranscriptTailSummary(transcriptPath, { full: true, bypassCache: bypassCache === true }) : null;
    const parsed = hasTranscript && typeof collector.parseTranscriptForSessionTimeline === 'function'
      ? collector.parseTranscriptForSessionTimeline(transcriptPath, cleanSid, convDir, srcName)
      : { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };

    const targetCascadeIds = [cleanSid];
    for (const lnk of (parsed.subagentLinks || [])) {
      const subCid = String(lnk?.childCascadeId || lnk?.cascadeId || lnk?.conversationId || '').trim();
      if (subCid && !targetCascadeIds.includes(subCid)) targetCascadeIds.push(subCid);
    }
    const queriedCalls = typeof collector.loadLedgerCallsForCascadeSync === 'function'
      ? collector.loadLedgerCallsForCascadeSync(resolvedAgDir, targetCascadeIds)
      : (() => {
          const ledger = collector.loadPricingLedger(resolvedAgDir, { readOnly: true });
          const all = (ledger && !ledger.__corrupted && !ledger.__unreadable && ledger.calls)
            ? Object.values(ledger.calls).filter(c => c && typeof c === 'object')
            : [];
          const idSet = new Set(targetCascadeIds.map(v => v.toLowerCase()));
          return all.filter(c => idSet.has(String(c.cascadeId || '').trim().toLowerCase()));
        })();
    const allLedgerCalls = Array.isArray(queriedCalls) ? queriedCalls.filter(c => c && typeof c === 'object') : [];
    const ledgerCalls = allLedgerCalls.filter(c => String(c.cascadeId || '').trim().toLowerCase() === cleanSid.toLowerCase());
    const matchingSourceCalls = reqSource
      ? ledgerCalls.filter(c => !c.source || String(c.source).toLowerCase() === srcName)
      : ledgerCalls;

    if (!hasTranscript && matchingSourceCalls.length === 0 && !hasPresenceLock) {
      return null;
    }

    const orderedCliEntries = [matchedCliDir, ...cliDirs.filter((d) => d !== matchedCliDir)].map((dir) => ({ dir, source: 'cli' }));
    const subagentInfo = typeof collector.collectVerifiedSubagentCallsForSessionSync === 'function'
      ? collector.collectVerifiedSubagentCallsForSessionSync({
          cascadeId: cleanSid,
          rootEntries: srcName === 'cli'
            ? [...orderedCliEntries, { dir: resolvedAgDir, source: 'desktop' }]
            : [{ dir: resolvedAgDir, source: 'desktop' }, ...orderedCliEntries],
          initialLinks: parsed.subagentLinks || [],
          ledgerCalls: allLedgerCalls
        })
      : { subagentCalls: [] };

    const rawMergedCalls = [...(parsed.calls || []), ...matchingSourceCalls, ...(subagentInfo.subagentCalls || [])];

    const prelimTurns = [...(parsed.turns || [])]
      .sort((a, b) => ((a.stepIndex ?? 0) - (b.stepIndex ?? 0)) || ((a.timestamp || 0) - (b.timestamp || 0)))
      .map((t, idx) => ({ ...t, turnIndex: idx + 1 }));
    const toolInsights = typeof collector.extractSessionToolInsights === 'function'
      ? collector.extractSessionToolInsights(parsed.toolEntries || [], prelimTurns)
      : { fileActivities: [], fileActivitySummary: null, commandExecutions: [], commandSummary: null, taskEvents: [], toolExecEvents: [] };

    const grouped = typeof core.groupSessionCallsByTurns === 'function'
      ? core.groupSessionCallsByTurns(parsed.turns || [], rawMergedCalls, {
          cascadeId: cleanSid,
          sessionSource: srcName,
          toolExecEvents: toolInsights.toolExecEvents,
          taskEvents: toolInsights.taskEvents
        })
      : { turns: [], calls: rawMergedCalls, totalCalls: rawMergedCalls.length };
    const resolveDetailTs = (c) => {
      const num = Number(c?.timestampMs ?? c?.tsMs ?? c?.recordedAtMs ?? c?.timestamp ?? c?.updatedAt);
      if (Number.isFinite(num) && num > 0) return num > 1e11 ? num : num * 1000;
      const rawStr = c?.created_at || c?.createdAt || c?.recordedAt;
      if (rawStr) {
        const p = Date.parse(rawStr);
        if (Number.isFinite(p) && p > 0) return p;
      }
      return 0;
    };
    const extractDetailCacheWrite = (c) => Math.max(
      0,
      Number(
        c?.cacheCreationInputTokens
        ?? c?.cache_creation_input_tokens
        ?? c?.cache_creation_tokens
        ?? c?.cacheWriteTokens
        ?? c?.cacheCreationTokens
        ?? c?.cacheCreationTokensIncluded
        ?? 0
      ) || 0
    );

    const flatCalls = [
      ...(grouped.turns || []).flatMap(t => t.calls || []),
      ...(grouped.unlinkedSubagentCalls || [])
    ].sort((a, b) => {
      const ta = resolveDetailTs(a);
      const tb = resolveDetailTs(b);
      if (ta !== tb) return ta - tb;
      return Number(a.stepIndex || 0) - Number(b.stepIndex || 0);
    });
    const contextChangeEvents = typeof core.detectContextChangeEvents === 'function'
      ? core.detectContextChangeEvents(parsed.rawSteps || [], flatCalls, { cascadeId: cleanSid })
      : [];

    const gTotals = grouped.sessionTokenTotals || null;
    let sumInput = gTotals ? Number(gTotals.inputTokens || 0) : 0;
    let sumCacheWrite = gTotals ? Number(gTotals.cacheCreationTokens || gTotals.cacheWriteTokens || 0) : 0;
    let sumCache = gTotals ? Number(gTotals.cacheReadTokens || 0) : 0;
    let sumOutput = gTotals ? Number(gTotals.outputTokens || 0) : 0;
    let sumTokens = gTotals ? Number(gTotals.totalTokens || 0) : 0;
    let lastActiveMs = Number(tail?.lastStepAtMs || 0) || 0;
    let model = tail?.lastModel || null;
    let modelLabel = tail?.lastModelStep?.modelLabel || null;
    let flatCacheWriteAcc = 0;
    let includedCacheWriteAcc = 0;
    for (const c of flatCalls) {
      const cw = extractDetailCacheWrite(c);
      flatCacheWriteAcc += cw;
      const incCw = Math.max(0, Number(c?.cacheCreationTokensIncluded || 0) || 0);
      includedCacheWriteAcc += incCw;
      if (!gTotals) {
        const inp = Math.max(0, Number(c.inputTokens ?? c.input_tokens ?? 0) || 0);
        const cap = Math.max(0, Number(c.cacheReadTokens ?? c.cache_read_tokens ?? c.cacheTokens ?? 0) || 0);
        const outp = Math.max(0, Number(c.outputTokens ?? c.output_tokens ?? 0) || 0);
        const explicitTot = Number(c.totalTokens);
        const tot = Number.isFinite(explicitTot) && explicitTot >= (inp + cw + cap + outp)
          ? explicitTot
          : (inp + cw + cap + outp);
        sumInput += inp;
        sumCacheWrite += cw;
        sumCache += cap;
        sumOutput += outp;
        sumTokens += tot;
      }
      const ts = resolveDetailTs(c);
      if (ts > lastActiveMs) lastActiveMs = ts;
      if (c.modelExactId || c.model) model = c.modelExactId || c.model;
      if (c.attributedModelLabel || c.modelLabel || c.model) modelLabel = c.attributedModelLabel || c.modelLabel || c.model;
    }
    if (gTotals && sumCacheWrite === 0 && flatCacheWriteAcc > 0) {
      sumCacheWrite = flatCacheWriteAcc;
    }
    if (flatCalls.length === 0 && sumTokens === 0) {
      const fallbackUsage = tail?.sessionUsage || tail?.lastUsage || null;
      if (fallbackUsage) {
        sumInput = Number(fallbackUsage.inputTokens || 0);
        sumCacheWrite = Number(fallbackUsage.cacheCreationTokens || 0);
        sumCache = Number(fallbackUsage.cacheTokens || 0);
        sumOutput = Number(fallbackUsage.outputTokens || 0);
        sumTokens = Number(fallbackUsage.totalTokens || 0);
      }
    }
    if (lastActiveMs === 0 && hasTranscript) {
      try { lastActiveMs = fs.statSync(transcriptPath).mtimeMs; } catch {}
    }

    const mainFlatCalls = flatCalls.filter(c => c.agentRole !== 'subagent');
    const latestCall = mainFlatCalls.length
      ? mainFlatCalls[mainFlatCalls.length - 1]
      : (flatCalls.length ? flatCalls[flatCalls.length - 1] : (tail?.lastModelStep || null));
    let contextUsedTokens = null;
    if (latestCall) {
      const latestIncludedCw = Math.max(0, Number(latestCall.cacheCreationTokensIncluded || 0) || 0);
      const latestCw = Math.max(0, extractDetailCacheWrite(latestCall) - latestIncludedCw);
      const latestCtx = Math.max(0, Number(latestCall.inputTokens ?? latestCall.input_tokens ?? 0) || 0)
        + latestCw
        + Math.max(0, Number(latestCall.cacheReadTokens ?? latestCall.cache_read_tokens ?? latestCall.cacheTokens ?? 0) || 0)
        + Math.max(0, Number(latestCall.outputTokens ?? latestCall.output_tokens ?? 0) || 0);
      if (latestCtx > 0) contextUsedTokens = latestCtx;
      else if (Number(latestCall.totalTokens || 0) > 0) contextUsedTokens = Number(latestCall.totalTokens);
    }
    if (contextUsedTokens === null && tail?.lastUsage?.totalTokens > 0) {
      contextUsedTokens = tail.lastUsage.totalTokens;
    }

    let dbMeta = parsed.dbMeta || null;
    if (!dbMeta && hasDb && typeof collector.loadConversationDbMeta === 'function') {
      try { dbMeta = collector.loadConversationDbMeta(dbPath, cleanSid); } catch {}
    }
    const speedInfo = latestCall
      ? computeCliSessionSpeedMetrics(latestCall, dbMeta, nowMs)
      : { speedTokPerSec: null, speedSource: 'idle', latestCallMetrics: null };

    const effectiveBudgetCliDir = (srcName === 'cli' && fs.existsSync(path.join(matchedCliDir, 'settings.json')))
      ? matchedCliDir
      : resolvedCliDir;
    const budget = resolveCliModelContextBudget([model, modelLabel], {
      stateDir,
      agDir: resolvedAgDir,
      agCliDir: effectiveBudgetCliDir,
      homeDir: home,
      includeCliSettings: srcName === 'cli'
    });
    const limitTokens = budget.limitTokens || null;
    const contextPercent = (contextUsedTokens !== null && limitTokens)
      ? Math.min(999, Math.round((contextUsedTokens / limitTokens) * 1000) / 10)
      : null;
    const contextRemainingTokens = (contextUsedTokens !== null && limitTokens)
      ? Math.max(0, limitTokens - contextUsedTokens)
      : null;

    const unincludedCacheWrite = Math.max(0, sumCacheWrite - (gTotals ? includedCacheWriteAcc : 0));
    const cacheHitDenom = sumInput + unincludedCacheWrite + sumCache;
    const cacheHitRate = cacheHitDenom > 0
      ? Number(((sumCache / cacheHitDenom) * 100).toFixed(1))
      : ((flatCalls.length > 0 || sumTokens > 0) ? 0 : null);

    let status = 'unknown';
    if (lastActiveMs > 0) {
      const age = Math.max(0, nowMs - lastActiveMs);
      if (age <= 120000) status = 'active';
      else if (age <= 3600000) status = 'idle';
      else status = 'stale';
    } else if (hasPresenceLock) {
      status = 'started';
    }

    const firstUserTurn = prelimTurns.find(t => t && t.preview) || null;
    const cwd = (tail ? tail.cwd : (hasTranscript ? extractWorkspaceFromTranscriptFile(transcriptPath) : null)) || null;

    return {
      ok: true,
      sessionId: cleanSid,
      shortId: cleanSid.slice(0, 8),
      maskedId: maskSessionId(cleanSid),
      source: srcName,
      titlePreview: firstUserTurn?.preview || '',
      cwd,
      model,
      modelLabel: modelLabel || model || null,
      contextUsedTokens,
      contextLimitTokens: limitTokens,
      contextLimitSource: budget.budgetSource,
      contextRemainingTokens,
      contextPercent,
      sessionTotalTokens: sumTokens,
      sessionInputTokens: sumInput,
      sessionCacheCreationTokens: sumCacheWrite,
      sessionCacheTokens: sumCache,
      sessionOutputTokens: sumOutput,
      cacheHitRate,
      turnCount: Math.max(prelimTurns.length, tail?.userTurns || 0),
      stepCount: Math.max(tail?.stepsCount || 0, grouped.turns?.reduce((a, t) => Math.max(a, t.endStepIdx || 0), 0) + (tail?.stepsCount ? 0 : 1) || flatCalls.length),
      requestCount: gTotals ? gTotals.callCount : flatCalls.length,
      modelBreakdown: grouped.modelBreakdown || [],
      sessionTokenTotals: gTotals,
      ...(grouped.cliReportedUsage ? { cliReportedUsage: grouped.cliReportedUsage } : {}),
      speedTokPerSec: speedInfo.speedTokPerSec,
      speedSource: speedInfo.speedSource,
      latestCallMetrics: speedInfo.latestCallMetrics,
      lastActiveMs,
      lastActiveAt: lastActiveMs > 0 ? new Date(lastActiveMs).toISOString() : null,
      status,
      hasTranscript,
      timeline: {
        ok: true,
        sessionId: cleanSid,
        source: srcName,
        totalCalls: grouped.totalCalls ?? flatCalls.length,
        mainCallsCount: grouped.mainCallsCount ?? mainFlatCalls.length,
        subagentCallsCount: grouped.subagentCallsCount ?? (flatCalls.length - mainFlatCalls.length),
        turns: grouped.turns || [],
        calls: flatCalls,
        modelBreakdown: grouped.modelBreakdown || [],
        sessionTokenTotals: gTotals,
        ...(grouped.cliReportedUsage ? { cliReportedUsage: grouped.cliReportedUsage } : {}),
        contextChangeEvents,
        contextDeltaSummary: grouped.contextDeltaSummary || null,
        timingSummary: grouped.timingSummary || null,
        agentFleetSummary: grouped.agentFleetSummary || null,
        fileActivities: toolInsights.fileActivities || [],
        fileActivitySummary: toolInsights.fileActivitySummary || null,
        commandExecutions: toolInsights.commandExecutions || [],
        commandSummary: toolInsights.commandSummary || null,
        taskEvents: toolInsights.taskEvents || []
      }
    };
  };

  if (reqSource === 'desktop') {
    const desk = buildDetailForSource('desktop');
    if (desk) return desk;
    return {
      ok: false,
      code: 'SESSION_NOT_FOUND',
      sessionId: cleanSid,
      source: 'desktop',
      error: `未找到桌面会话 (${maskSessionId(cleanSid)}) 的本地记录`
    };
  }
  if (reqSource === 'cli') {
    const cli = buildDetailForSource('cli');
    if (cli) return cli;
    return {
      ok: false,
      code: 'SESSION_NOT_FOUND',
      sessionId: cleanSid,
      source: 'cli',
      error: `未找到 CLI 会话 (${maskSessionId(cleanSid)}) 的本地记录`
    };
  }

  const hitCli = buildDetailForSource('cli');
  if (hitCli) return hitCli;
  const hitDesk = buildDetailForSource('desktop');
  if (hitDesk) return hitDesk;
  return {
    ok: false,
    code: 'SESSION_NOT_FOUND',
    sessionId: cleanSid,
    source: null,
    error: `未找到会话 (${maskSessionId(cleanSid)}) 的本地记录`
  };
}

function renderCliMonitorFrame(scanResult, options = {}) {
  const sessions = Array.isArray(scanResult?.sessions) ? scanResult.sessions : [];
  if (sessions.length === 0) {
    return options.compact
      ? '[AG CLI] 未发现活跃 CLI 会话 | 上下文: --% (未知)'
      : '=== Antigravity CLI 终端监视器 ===\n当前未发现 CLI 会话. 请启动 agy 后自动刷新.';
  }

  const primary = sessions[0];
  const pctStr = primary.contextPercent !== null ? `${primary.contextPercent}%` : '--%';
  const usedStr = primary.contextUsedTokens !== null ? formatCompactTokens(primary.contextUsedTokens) : '未知';
  const limitStr = primary.contextLimitTokens !== null ? formatCompactTokens(primary.contextLimitTokens) : '未知';

  if (options.compact) {
    const multiHint = sessions.length > 1 ? ` | 共 ${sessions.length} 会话` : '';
    const line = `[AG CLI ${primary.shortId}] ${primary.modelLabel || primary.model || '未知模型'} | 上下文 ${usedStr}/${limitStr} (${pctStr}) | 本会话累计 ${formatCompactTokens(primary.sessionTotalTokens)}${multiHint}`;
    return line;
  }

  const lines = [
    `=== Antigravity CLI 终端监视器 (独立运行. 共 ${sessions.length} 个会话) ===`,
    `扫描时间: ${scanResult.scannedAt} | 目录: ${scanResult.agCliDir}`
  ];
  for (const s of sessions.slice(0, 8)) {
    const sPct = s.contextPercent !== null ? `${s.contextPercent}%` : '--%';
    const sUsed = s.contextUsedTokens !== null ? formatCompactTokens(s.contextUsedTokens) : '未知';
    const sLimit = s.contextLimitTokens !== null ? formatCompactTokens(s.contextLimitTokens) : '未知';
    const roleTag = s.isSubagent ? ` [子代理<-${(s.parentSessionId || '').slice(0, 8)}]` : '';
    const cwdTag = s.cwd ? ` | 目录: ${s.cwd}` : '';
    lines.push(
      `  [${s.status.toUpperCase()}] ${s.shortId}${roleTag} | 模型: ${s.modelLabel || s.model || '未知'} | 上下文: ${sUsed} / ${sLimit} (${sPct}) | 累计: ${formatCompactTokens(s.sessionTotalTokens)} (${s.requestCount} 次)${cwdTag}`
    );
  }
  lines.push('提示: 按 Ctrl+C 退出监视器. 使用 --compact 可切换单行常驻状态栏.');
  return lines.join('\n');
}

function resolveCliMonitorColumns(options, stdout) {
  const optCols = typeof options?.getColumns === 'function'
    ? Number(options.getColumns())
    : parseCliMonitorNum(options?.columns);
  if (Number.isFinite(optCols) && optCols > 0) return Math.floor(optCols);
  const streamCols = parseCliMonitorNum(stdout?.columns);
  if (Number.isFinite(streamCols) && streamCols > 0) return Math.floor(streamCols);
  return 0;
}

function sanitizeOscTitle(raw) {
  return String(raw ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCliMonitorOutputPayload(frame, options, stdout) {
  if (options.compact && stdout && stdout.isTTY) {
    const title = sanitizeOscTitle(frame).slice(0, 80);
    return `\x1b]0;${title}\x07\r\x1b[2K${frame}`;
  }
  if (!options.once && stdout && stdout.isTTY) {
    return `\x1b[2J\x1b[H${frame}\n`;
  }
  return frame + '\n';
}

async function runCliMonitor(options = {}) {
  const intervalMs = Math.max(250, Number(options.intervalMs) || 2000);
  const stdout = options.stdout || process.stdout;
  const maxIterations = options.once ? 1 : (Number(options.maxIterations) || Infinity);
  const scanFn = typeof options.scanSessions === 'function' ? options.scanSessions : scanCliSessions;
  let stopped = false;
  let iter = 0;
  let writtenFrames = 0;
  let skippedWrites = 0;
  let lastRenderedPayload = null;
  let lastRenderedColumns = null;

  const stop = () => { stopped = true; };
  if (options.handleSignals !== false) {
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
  if (options.signal) {
    if (options.signal.aborted) stop();
    else options.signal.addEventListener('abort', stop, { once: true });
  }

  let lastScan = null;
  try {
    while (!stopped && iter < maxIterations) {
      iter++;
      lastScan = scanFn(options);
      if (options.json) {
        stdout.write(JSON.stringify(lastScan, null, 2) + '\n');
        writtenFrames++;
      } else {
        const frame = renderCliMonitorFrame(lastScan, options);
        const currentColumns = resolveCliMonitorColumns(options, stdout);
        const payload = buildCliMonitorOutputPayload(frame, options, stdout);
        if (payload === lastRenderedPayload && currentColumns === lastRenderedColumns) {
          skippedWrites++;
        } else {
          stdout.write(payload);
          lastRenderedPayload = payload;
          lastRenderedColumns = currentColumns;
          writtenFrames++;
        }
      }
      if (stopped || iter >= maxIterations) break;
      await new Promise(resolve => {
        let onAbort = null;
        const done = () => {
          if (onAbort && options.signal) {
            try { options.signal.removeEventListener('abort', onAbort); } catch {}
          }
          resolve();
        };
        const t = setTimeout(done, intervalMs);
        if (options.signal) {
          onAbort = () => {
            clearTimeout(t);
            done();
          };
          options.signal.addEventListener('abort', onAbort, { once: true });
        }
      });
    }
  } finally {
    if (options.handleSignals !== false) {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
    if (options.signal) {
      try { options.signal.removeEventListener('abort', stop); } catch {}
    }
    if (writtenFrames > 0 && options.compact && stdout.isTTY) {
      try { stdout.write('\n'); } catch {}
    }
  }
  return { ok: true, iterations: iter, writtenFrames, skippedWrites, lastScan };
}

function formatCliStatusLine(session, options = {}) {
  if (!session) {
    return '◔ 上下文: 未知 · 启动 agy 后自动实时显示';
  }
  const pctStr = session.contextPercent !== null && session.contextPercent !== undefined ? `${session.contextPercent}%` : '--%';
  
  let usedStr = '未知';
  if (session.contextUsedTokens !== null && session.contextUsedTokens !== undefined) {
    usedStr = formatCompactTokens(session.contextUsedTokens);
  } else if ((session.turnCount || 0) > 0 || (session.stepCount || 0) > 0) {
    usedStr = '暂无数据';
  }

  let limitStr = '未知';
  if (session.contextLimitTokens !== null && session.contextLimitTokens !== undefined) {
    const compactLim = formatCompactTokens(session.contextLimitTokens);
    const src = session.contextLimitSource || 'unknown';
    let tag = '';
    if (src === 'cli_settings_contextWindow') tag = '(设置)';
    else if (src === 'model_catalog') tag = '(官方)';
    else if (src.startsWith('per_model_pref')) tag = '(偏好)';
    else tag = '(回退)';
    limitStr = `${compactLim}${tag}`;
  }

  const cacheHitStr = session.cacheHitRate !== null && session.cacheHitRate !== undefined ? `${session.cacheHitRate}%` : '--%';
  
  let totalStr = '0 tok';
  if (session.sessionTotalTokens > 0) {
    totalStr = `${formatCompactTokens(session.sessionTotalTokens)} tok`;
  } else if ((session.turnCount || 0) > 0 || (session.stepCount || 0) > 0) {
    totalStr = session.contextUsedTokens ? `${formatCompactTokens(session.contextUsedTokens)} tok` : '暂无数据';
  }

  const turns = session.turnCount || 0;
  const steps = session.stepCount || (session.turnCount ? session.turnCount * 2 : 0);
  const speedNum = parseCliMonitorNum(session.speedTokPerSec);
  const speedStr = (speedNum !== null && speedNum >= 0)
    ? `${speedNum} tok/s`
    : '— tok/s';

  const maxCols = options.columns || process.stdout.columns || 120;
  const full = `◔ 上下文 ${pctStr} (${usedStr}/${limitStr}) · ${speedStr} · 缓存命中 ${cacheHitStr} · 累计 ${totalStr} · ${turns} 轮 ${steps} 步`;
  if (full.length <= maxCols) return full;

  const mid = `◔ 上下文 ${pctStr} (${usedStr}/${limitStr}) · ${speedStr} · 累计 ${totalStr}`;
  if (mid.length <= maxCols) return mid;

  const compact = `◔ 上下文 ${pctStr} (${usedStr}/${limitStr}) · ${speedStr}`;
  if (compact.length <= maxCols) return compact;

  return `◔ 上下文 ${pctStr} (${usedStr}/${limitStr})`;
}

module.exports = {
  queryCliUsage,
  formatCliUsageText,
  formatCliUsageCsv,
  parseStrictDateKey,
  resolveCliAppDataDirs,
  scanCliSessions,
  getCliMonitorScanCacheStats,
  clearCliMonitorScanCacheForTest,
  getSessionDetail,
  maskSessionId,
  renderCliMonitorFrame,
  runCliMonitor,
  resolveCliModelContextBudget,
  saveCliModelContextPreference,
  parseCliWindowString,
  formatCliStatusLine,
  computeCacheHitRate,
  CLI_PLACEHOLDER_MODEL_ALIASES,
  getLocalDateKeys,
  parseTranscriptTailSummary,
  sanitizeOscTitle,
  buildCliMonitorOutputPayload
};
