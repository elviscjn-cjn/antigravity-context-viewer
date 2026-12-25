'use strict';

function resolveLocalDayAndSlot(tsMs, tzOffsetMinutes = null) {
  if (!Number.isFinite(tsMs)) throw new RangeError('invalid timestamp');
  const fixed = Number.isFinite(tzOffsetMinutes);
  const offset = fixed ? tzOffsetMinutes * 60000 : 0;
  const d = new Date(tsMs + offset);
  const y = fixed ? d.getUTCFullYear() : d.getFullYear();
  const m = fixed ? d.getUTCMonth() : d.getMonth();
  const day = fixed ? d.getUTCDate() : d.getDate();
  const slotIdx = Math.floor((fixed ? d.getUTCHours() : d.getHours()) / 6);
  const start = n => fixed ? Date.UTC(y, m, day, 6 * n) - offset : new Date(y, m, day, 6 * n).getTime();
  const dayYmd = [y, String(m + 1).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
  let slotStartMs = start(slotIdx);
  let slotEndMs = start(slotIdx + 1);
  if (!fixed) {
    const isSameSlot = (t) => {
      const dt = new Date(t);
      return dt.getFullYear() === y
        && dt.getMonth() === m
        && dt.getDate() === day
        && Math.floor(dt.getHours() / 6) === slotIdx;
    };
    const anchorMs = Math.floor(tsMs);
    const stepMs = 15 * 60000;
    if (!(slotStartMs <= tsMs && isSameSlot(slotStartMs) && !isSameSlot(slotStartMs - 1))) {
      let hi = anchorMs;
      let lo = anchorMs - stepMs;
      for (let i = 0; i < 120 && isSameSlot(lo); i += 1) {
        hi = lo;
        lo -= stepMs;
      }
      if (!isSameSlot(lo)) {
        while (lo + 1 < hi) {
          const mid = lo + Math.floor((hi - lo) / 2);
          if (isSameSlot(mid)) hi = mid;
          else lo = mid;
        }
      }
      slotStartMs = hi;
    }
    if (!(tsMs < slotEndMs && isSameSlot(slotEndMs - 1) && !isSameSlot(slotEndMs))) {
      let lo = anchorMs;
      let hi = anchorMs + stepMs;
      for (let i = 0; i < 120 && isSameSlot(hi); i += 1) {
        lo = hi;
        hi += stepMs;
      }
      if (!isSameSlot(hi)) {
        while (lo + 1 < hi) {
          const mid = lo + Math.floor((hi - lo) / 2);
          if (isSameSlot(mid)) lo = mid;
          else hi = mid;
        }
      }
      slotEndMs = hi;
    }
  }
  return { dayYmd, slotIdx, slotStartMs, slotEndMs };
}

module.exports = {
  claimBoundary,
  scheduleNextBoundaryTimer,
  exportQuotaLedgerJson,
  shouldAuditPersistedRows,
  getCallTokenBreakdown,
  isSubagentCall,
  classifyLedgerCallQuotaPoolKey,
  ingestHostQuotaSnapshotToLedger,
  queryQuotaPeriodSummary,
  reconcileDailyUsageStateFromRawSnapshots,
  computeSnapshotTransition,
  resolveLocalDayAndSlot,
  lowerBoundByTimestamp,
  upperBoundByTimestamp,
  sliceSamplesByTimeWindow,
  queryQuotaWindowSamples
};

const WINDOW_RANGE_DURATION_MS = Object.freeze({
  '5h': 5 * 3600000,
  '24h': 24 * 3600000,
  '7d': 7 * 86400000,
  weekly: 7 * 86400000,
  '30d': 30 * 86400000
});

const defaultSampleTimestamp = item => {
  if (!item || typeof item !== 'object') return NaN;
  const ts = item.sampledAtMs ?? item.ts ?? item.timestampMs ?? item.timestamp ?? item.tsMs;
  const n = Number(ts);
  return Number.isFinite(n) ? n : NaN;
};

const monotonicArrayMetaCache = new WeakMap();

function lowerBoundByTimestamp(items, targetMs, getTs = defaultSampleTimestamp) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const ts = getTs(items[mid]);
    if (ts < targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBoundByTimestamp(items, targetMs, getTs = defaultSampleTimestamp) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const ts = getTs(items[mid]);
    if (ts <= targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function isMonotonicTimestampArray(items, getTs = defaultSampleTimestamp) {
  if (!Array.isArray(items)) return false;
  const len = items.length;
  if (len <= 1) return true;
  const firstTs = getTs(items[0]);
  const midIdx = len >>> 1;
  const midTs = getTs(items[midIdx]);
  const lastTs = getTs(items[len - 1]);
  if (!Number.isFinite(firstTs) || !Number.isFinite(midTs) || !Number.isFinite(lastTs)) return false;
  if (firstTs > midTs || midTs > lastTs) return false;
  const cached = monotonicArrayMetaCache.get(items);
  if (
    cached
    && cached.getTs === getTs
    && cached.len === len
    && cached.firstTs === firstTs
    && cached.midTs === midTs
    && cached.lastTs === lastTs
  ) {
    return cached.monotonic;
  }
  let prev = firstTs;
  let monotonic = true;
  for (let i = 1; i < len; i++) {
    const cur = getTs(items[i]);
    if (!Number.isFinite(cur) || cur < prev) {
      monotonic = false;
      break;
    }
    prev = cur;
  }
  monotonicArrayMetaCache.set(items, { getTs, len, firstTs, midTs, lastTs, monotonic });
  return monotonic;
}

function sliceSamplesByTimeWindow(samples, startMs, endMs = Infinity, opts = {}) {
  const list = Array.isArray(samples) ? samples : [];
  const getTs = typeof opts.getTimestamp === 'function' ? opts.getTimestamp : defaultSampleTimestamp;
  const inclusiveStart = opts.inclusiveStart !== false;
  const inclusiveEnd = opts.inclusiveEnd !== false;
  const loBound = Number.isFinite(startMs) ? startMs : -Infinity;
  const hiBound = Number.isFinite(endMs) ? endMs : Infinity;
  const stats = opts.stats && typeof opts.stats === 'object' ? opts.stats : null;

  if (!list.length || loBound > hiBound) {
    if (stats) {
      stats.strategy = 'empty';
      stats.totalCount = list.length;
      stats.skippedHeadCount = list.length;
      stats.scannedCount = 0;
    }
    return [];
  }

  const canBinary = opts.presorted === true || isMonotonicTimestampArray(list, getTs);
  if (canBinary) {
    const startIdx = loBound === -Infinity
      ? 0
      : (inclusiveStart ? lowerBoundByTimestamp(list, loBound, getTs) : upperBoundByTimestamp(list, loBound, getTs));
    const endIdx = hiBound === Infinity
      ? list.length
      : (inclusiveEnd ? upperBoundByTimestamp(list, hiBound, getTs) : lowerBoundByTimestamp(list, hiBound, getTs));
    const safeEnd = Math.max(startIdx, endIdx);
    if (stats) {
      stats.strategy = 'binary_search';
      stats.totalCount = list.length;
      stats.skippedHeadCount = startIdx;
      stats.scannedCount = safeEnd - startIdx;
    }
    return list.slice(startIdx, safeEnd);
  }

  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const ts = getTs(item);
    if (!Number.isFinite(ts)) continue;
    const afterStart = inclusiveStart ? ts >= loBound : ts > loBound;
    const beforeEnd = inclusiveEnd ? ts <= hiBound : ts < hiBound;
    if (afterStart && beforeEnd) out.push(item);
  }
  if (stats) {
    stats.strategy = 'linear_scan';
    stats.totalCount = list.length;
    stats.skippedHeadCount = 0;
    stats.scannedCount = list.length;
  }
  return out;
}

function queryQuotaWindowSamples(samples, opts = {}) {
  const list = Array.isArray(samples) ? samples : [];
  const getTs = typeof opts.getTimestamp === 'function' ? opts.getTimestamp : defaultSampleTimestamp;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const rangeKey = typeof opts.windowRange === 'string' ? opts.windowRange.trim().toLowerCase() : '';
  const durationMs = WINDOW_RANGE_DURATION_MS[rangeKey] || null;
  const endMs = Number.isFinite(Number(opts.endMs)) ? Number(opts.endMs) : nowMs;
  const startMs = Number.isFinite(Number(opts.startMs))
    ? Number(opts.startMs)
    : (durationMs ? endMs - durationMs : -Infinity);
  const scopeFilter = typeof opts.accountScopeKey === 'string' && opts.accountScopeKey.trim()
    ? opts.accountScopeKey.trim().toLowerCase()
    : null;
  const poolFilter = typeof opts.poolKey === 'string' && opts.poolKey.trim()
    ? opts.poolKey.trim()
    : null;
  const windowFilter = typeof opts.windowKey === 'string' && opts.windowKey.trim()
    ? opts.windowKey.trim().toLowerCase()
    : null;

  const stats = { strategy: 'empty', totalCount: list.length, skippedHeadCount: 0, scannedCount: 0 };
  const canBinary = opts.presorted === true || isMonotonicTimestampArray(list, getTs);
  const inclusiveStart = opts.inclusiveStart !== false;
  const inclusiveEnd = opts.inclusiveEnd !== false;

  let startIdx = 0;
  let endIdx = list.length;
  if (list.length > 0 && startMs <= endMs) {
    if (canBinary) {
      startIdx = startMs === -Infinity
        ? 0
        : (inclusiveStart ? lowerBoundByTimestamp(list, startMs, getTs) : upperBoundByTimestamp(list, startMs, getTs));
      endIdx = endMs === Infinity
        ? list.length
        : (inclusiveEnd ? upperBoundByTimestamp(list, endMs, getTs) : lowerBoundByTimestamp(list, endMs, getTs));
      if (endIdx < startIdx) endIdx = startIdx;
      stats.strategy = 'binary_search';
      stats.skippedHeadCount = startIdx;
      stats.scannedCount = endIdx - startIdx;
    } else {
      stats.strategy = 'linear_scan';
      stats.skippedHeadCount = 0;
      stats.scannedCount = list.length;
    }
  } else {
    startIdx = list.length;
    endIdx = list.length;
    stats.skippedHeadCount = list.length;
  }

  const matchedSamples = opts.includeSamples === false ? null : [];
  const byAccount = {};
  const byPool = {};
  let matchedCount = 0;
  let totalConsumedPp = 0;
  let totalComp = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    if (!canBinary) {
      const ts = getTs(item);
      if (!Number.isFinite(ts)) continue;
      if (inclusiveStart ? ts < startMs : ts <= startMs) continue;
      if (inclusiveEnd ? ts > endMs : ts >= endMs) continue;
    }
    const acct = String(item.accountScopeKey || '').trim().toLowerCase();
    if (scopeFilter && acct !== scopeFilter) continue;
    const pool = String(item.poolKey || '').trim();
    if (poolFilter && pool !== poolFilter) continue;
    const win = String(item.windowKey || '').trim().toLowerCase();
    if (windowFilter && win !== windowFilter) continue;

    matchedCount += 1;
    const delta = Number(item.deltaPp ?? item.consumedPp ?? item.consumed_pp ?? 0);
    const safeDelta = Number.isFinite(delta) ? delta : 0;
    const y = safeDelta - totalComp;
    const t = totalConsumedPp + y;
    totalComp = (t - totalConsumedPp) - y;
    totalConsumedPp = t;

    if (acct) {
      const aRec = byAccount[acct] || (byAccount[acct] = { count: 0, totalConsumedPp: 0, _c: 0 });
      aRec.count += 1;
      const ay = safeDelta - aRec._c;
      const at = aRec.totalConsumedPp + ay;
      aRec._c = (at - aRec.totalConsumedPp) - ay;
      aRec.totalConsumedPp = at;
    }
    if (pool) {
      const pRec = byPool[pool] || (byPool[pool] = { count: 0, totalConsumedPp: 0, _c: 0 });
      pRec.count += 1;
      const py = safeDelta - pRec._c;
      const pt = pRec.totalConsumedPp + py;
      pRec._c = (pt - pRec.totalConsumedPp) - py;
      pRec.totalConsumedPp = pt;
    }
    if (matchedSamples) matchedSamples.push(item);
  }

  for (const aRec of Object.values(byAccount)) {
    aRec.totalConsumedPp = roundPp(aRec.totalConsumedPp);
    delete aRec._c;
  }
  for (const pRec of Object.values(byPool)) {
    pRec.totalConsumedPp = roundPp(pRec.totalConsumedPp);
    delete pRec._c;
  }

  return {
    ok: true,
    startMs,
    endMs,
    matchedCount,
    totalConsumedPp: roundPp(totalConsumedPp),
    byAccount,
    byPool,
    ...(matchedSamples ? { samples: matchedSamples } : {}),
    stats
  };
}

const SOURCE = 'host_quota_summary';
const WINDOWS = ['weekly', '5h'];
const EPSILON = 1e-9;
const RESET_JITTER_TOLERANCE_MS = 60000;
const ROLLOVER_LAG_GRACE_MS = 300000;
const RESET_TRANSIENT_ZERO_WINDOW_MS = 30 * 60000;
const RESET_STALE_BALANCE_WINDOW_MS = 5 * 60000;
const UNANNOUNCED_REBOUND_BREAK = 0.05;
const ACCOUNTING_V2_META_KEY = 'quota_ledger_accounting_v2';
const ACCOUNTING_V3_META_KEY = 'quota_ledger_accounting_v3';
const ACCOUNTING_V3_WATERMARK_KEY = 'quota_ledger_v3_write_watermark_ms';
const DRIFT_REPLAY_TOLERANCE_PP = 0.5;
const roundPp = value => Number(value.toFixed(10));
const validFraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
const validTime = n => Number.isSafeInteger(n) && n > 0 && n < 8640000000000000;

function classifyCycleReset(prev, nextTs, nextFrac, rawNextReset) {
  const prevReset = validTime(prev?.resetAtMs) ? prev.resetAtMs : null;
  const nextReset = validTime(rawNextReset) ? rawNextReset : null;
  const sameKnownReset = Boolean(prevReset && nextReset && Math.abs(nextReset - prevReset) <= RESET_JITTER_TOLERANCE_MS);
  const advanced = Boolean(prevReset && nextReset && nextReset > prevReset + RESET_JITTER_TOLERANCE_MS);
  const rolloverLag = Boolean(sameKnownReset && prevReset <= nextTs && nextTs <= prevReset + ROLLOVER_LAG_GRACE_MS);
  const prevFloor = validFraction(prev?.cycleMinFrac) ? comparableFraction(prev.cycleMinFrac) : prev?.frac;
  const sameResetLargeJump = Boolean(
    validFraction(prevFloor)
    && (nextFrac > prevFloor + UNANNOUNCED_REBOUND_BREAK || (nextFrac >= 1 - EPSILON && prevFloor < 1 - EPSILON))
  );
  const regressed = Boolean(
    prevReset && nextReset && nextReset < prevReset - RESET_JITTER_TOLERANCE_MS
    && (nextReset <= nextTs + ROLLOVER_LAG_GRACE_MS || !sameResetLargeJump)
  );
  const expired = Boolean(
    !regressed && prevReset && !rolloverLag && prevReset <= nextTs
    && (!sameKnownReset || sameResetLargeJump)
  );
  return { prevReset, nextReset, sameKnownReset, advanced, regressed, expired, isReset: !regressed && (expired || advanced) };
}

function comparableFraction(value) {
  const whole = Math.round(value * 100) / 100;
  return value === Math.fround(whole) ? whole : value;
}

function compareSlotKey(dayA, slotA, dayB, slotB) {
  if (dayA < dayB) return -1;
  if (dayA > dayB) return 1;
  return slotA - slotB;
}

function filterCallWeightsBySlotRange(callWeightsBySlot, fromDay, fromSlot, toDay, toSlot) {
  if (!Array.isArray(callWeightsBySlot) || callWeightsBySlot.length === 0) return [];
  const isValidWeight = w => Boolean(
    w && Number.isFinite(w.weight) && w.weight > 0
    && Number.isInteger(w.slotIdx) && w.slotIdx >= 0 && w.slotIdx < 4
    && typeof w.dayYmd === 'string'
  );
  if (callWeightsBySlot.length > 16) {
    let monotonic = true;
    for (let i = 1; i < callWeightsBySlot.length; i++) {
      const prev = callWeightsBySlot[i - 1];
      const cur = callWeightsBySlot[i];
      if (
        !prev || !cur || typeof prev.dayYmd !== 'string' || typeof cur.dayYmd !== 'string'
        || !Number.isInteger(prev.slotIdx) || !Number.isInteger(cur.slotIdx)
        || compareSlotKey(prev.dayYmd, prev.slotIdx, cur.dayYmd, cur.slotIdx) > 0
      ) {
        monotonic = false;
        break;
      }
    }
    if (monotonic) {
      let lo = 0;
      let hi = callWeightsBySlot.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const w = callWeightsBySlot[mid];
        if (compareSlotKey(w.dayYmd, w.slotIdx, fromDay, fromSlot) < 0) lo = mid + 1;
        else hi = mid;
      }
      const out = [];
      for (let i = lo; i < callWeightsBySlot.length; i++) {
        const w = callWeightsBySlot[i];
        if (compareSlotKey(w.dayYmd, w.slotIdx, toDay, toSlot) > 0) break;
        if (isValidWeight(w)) out.push(w);
      }
      return out;
    }
  }
  return callWeightsBySlot.filter(w => isValidWeight(w)
    && compareSlotKey(w.dayYmd, w.slotIdx, fromDay, fromSlot) >= 0
    && compareSlotKey(w.dayYmd, w.slotIdx, toDay, toSlot) <= 0);
}

function resolveResetBoundaryMs(prevComp, sample, cycle, ts) {
  if (cycle?.expired && validTime(prevComp?.resetAtMs) && prevComp.resetAtMs >= prevComp.cycleMinTs && prevComp.resetAtMs <= ts) {
    return prevComp.resetAtMs;
  }
  const winSpanMs = WINDOW_RANGE_DURATION_MS[sample?.windowKey] || null;
  if (winSpanMs && validTime(sample?.resetAtMs)) {
    const inferredStart = sample.resetAtMs - winSpanMs;
    if (inferredStart >= prevComp.cycleMinTs && inferredStart <= ts) {
      return inferredStart;
    }
  }
  if (validTime(cycle?.prevReset) && cycle.prevReset >= prevComp.cycleMinTs && cycle.prevReset <= ts) {
    return cycle.prevReset;
  }
  if (validTime(cycle?.prevReset) && cycle.prevReset <= ts) {
    return cycle.prevReset;
  }
  return prevComp.ts;
}

function mergeSlotDeltasBySlot(rawDeltas) {
  if (!Array.isArray(rawDeltas) || rawDeltas.length <= 1) return rawDeltas || [];
  const mergedMap = new Map();
  for (const d of rawDeltas) {
    const key = `${d.dayYmd}/${d.slotIdx}`;
    const existing = mergedMap.get(key);
    if (!existing) {
      mergedMap.set(key, { ...d });
    } else {
      existing.deltaPp = roundPp(existing.deltaPp + d.deltaPp);
      existing.estimated = Boolean(existing.estimated || d.estimated);
      existing.resetCrossed = Boolean(existing.resetCrossed || d.resetCrossed);
    }
  }
  return Array.from(mergedMap.values()).sort((a, b) => compareSlotKey(a.dayYmd, a.slotIdx, b.dayYmd, b.slotIdx));
}

function splitResetCallWeights(callWeightsBySlot, preResetCallWeights, postResetCallWeights, fromSlot, resetSlot, toSlot, resetBoundaryTs) {
  const preList = Array.isArray(preResetCallWeights)
    ? filterCallWeightsBySlotRange(preResetCallWeights, fromSlot.dayYmd, fromSlot.slotIdx, resetSlot.dayYmd, resetSlot.slotIdx)
    : [];
  const postList = Array.isArray(postResetCallWeights)
    ? filterCallWeightsBySlotRange(postResetCallWeights, resetSlot.dayYmd, resetSlot.slotIdx, toSlot.dayYmd, toSlot.slotIdx)
    : [];
  if (Array.isArray(preResetCallWeights) || Array.isArray(postResetCallWeights)) {
    return { preWeights: preList, postWeights: postList };
  }
  const allValid = filterCallWeightsBySlotRange(callWeightsBySlot, fromSlot.dayYmd, fromSlot.slotIdx, toSlot.dayYmd, toSlot.slotIdx);
  for (const w of allValid) {
    if (w.phase === 'pre' || (Number.isFinite(w.ts) && w.ts <= resetBoundaryTs)) {
      preList.push(w);
    } else if (w.phase === 'post' || (Number.isFinite(w.ts) && w.ts > resetBoundaryTs)) {
      postList.push(w);
    } else if (compareSlotKey(w.dayYmd, w.slotIdx, resetSlot.dayYmd, resetSlot.slotIdx) < 0) {
      preList.push(w);
    } else {
      postList.push(w);
    }
  }
  return { preWeights: preList, postWeights: postList };
}

function computeSnapshotTransition({
  prevCursor: prev = null,
  nextSample: sample,
  callWeightsBySlot = [],
  preResetCallWeights = null,
  postResetCallWeights = null,
  preResetDeltaPp = null,
  tzOffsetMinutes = null
}) {
  const ts = sample?.sampledAtMs ?? sample?.ts;
  const raw = sample?.remainingFraction ?? sample?.frac;
  const dimensions = ['accountScopeKey', 'poolKey', 'windowKey'];
  if (sample?.source !== SOURCE || sample.isFresh === false || !validTime(ts) || !validFraction(raw)
      || (prev && (ts <= prev.ts || !validTime(prev.ts) || !validFraction(prev.frac)
        || dimensions.some(k => prev[k] && prev[k] !== sample[k])))) {
    return { nextCursor: prev, slotDeltas: [], boundaryRecord: null };
  }
  const frac = comparableFraction(raw);
  const precisionDecimals = Number.isInteger(sample.precisionDecimals)
    ? Math.min(10, Math.max(0, sample.precisionDecimals))
    : 0;
  const prevComp = prev ? {
    ...prev,
    frac: comparableFraction(prev.frac),
    cycleMinFracRaw: validFraction(prev.cycleMinFrac) ? Math.min(prev.frac, prev.cycleMinFrac) : prev.frac,
    cycleMinFrac: validFraction(prev.cycleMinFrac)
      ? Math.min(comparableFraction(prev.frac), comparableFraction(prev.cycleMinFrac))
      : comparableFraction(prev.frac),
    cycleMinTs: validTime(prev.cycleMinTs) && prev.cycleMinTs <= prev.ts ? prev.cycleMinTs : prev.ts,
    cycleMinPrecisionDecimals: Number.isInteger(prev.cycleMinPrecisionDecimals)
      ? prev.cycleMinPrecisionDecimals
      : (Number.isInteger(prev.precisionDecimals) ? prev.precisionDecimals : 0)
  } : null;
  const { dayYmd, slotIdx } = resolveLocalDayAndSlot(ts, tzOffsetMinutes);
  const { accountScopeKey, poolKey, windowKey } = sample;
  const cycle = prevComp ? classifyCycleReset(prevComp, ts, frac, sample.resetAtMs) : null;
  if (cycle?.regressed) {

    return { nextCursor: prev, slotDeltas: [], boundaryRecord: null };
  }

  const unannouncedNoResetJump = Boolean(
    prevComp && !cycle.prevReset && frac > prevComp.cycleMinFrac + UNANNOUNCED_REBOUND_BREAK
  );
  const isReset = Boolean(prevComp && (cycle.isReset || unannouncedNoResetJump));

  const nextResetAtMs = validTime(sample.resetAtMs)
    ? sample.resetAtMs
    : (prevComp && !isReset && prevComp.resetAtMs > ts ? prevComp.resetAtMs : null);
  let nextCycleMinFrac = raw;
  let nextCycleMinTs = ts;
  let nextCycleMinPrecision = precisionDecimals;
  const slotDeltas = [];
  if (prevComp) {
    if (isReset) {
      const fullIdleSlide = prevComp.cycleMinFrac >= 1 - EPSILON && frac >= 1 - EPSILON;
      if (!fullIdleSlide) {

        const expired = cycle.expired;
        const resetElapsedMs = expired && cycle.prevReset
          ? Math.max(0, ts - cycle.prevReset)
          : Math.max(0, ts - prevComp.ts);
        const transientResetZero = frac <= EPSILON
          && prevComp.cycleMinFrac > UNANNOUNCED_REBOUND_BREAK
          && resetElapsedMs <= RESET_TRANSIENT_ZERO_WINDOW_MS;
        const stalePreResetBalance = cycle.advanced
          && resetElapsedMs <= RESET_STALE_BALANCE_WINDOW_MS
          && prevComp.cycleMinFrac < 1 - EPSILON
          && frac <= prevComp.cycleMinFrac + EPSILON;
        if (transientResetZero || stalePreResetBalance) {

          return { nextCursor: prev, slotDeltas: [], boundaryRecord: null };
        }
        const resetBoundaryTs = resolveResetBoundaryMs(prevComp, sample, cycle, ts);
        const gap = (expired ? prevComp.resetAtMs : ts) - prevComp.ts;
        const start = resolveLocalDayAndSlot(expired ? prevComp.resetAtMs : prevComp.ts, tzOffsetMinutes);
        const fromSlot = resolveLocalDayAndSlot(prevComp.cycleMinTs, tzOffsetMinutes);
        const resetSlot = resolveLocalDayAndSlot(resetBoundaryTs, tzOffsetMinutes);
        const toSlot = { dayYmd, slotIdx };
        const postDeltaPp = roundPp((1 - frac) * 100);
        const estimated = postDeltaPp > 0 && (gap > 1800000 || start.dayYmd !== dayYmd || start.slotIdx !== slotIdx);
        const { preWeights, postWeights } = splitResetCallWeights(
          callWeightsBySlot,
          preResetCallWeights,
          postResetCallWeights,
          fromSlot,
          resetSlot,
          toSlot,
          resetBoundaryTs
        );
        const preWeightSum = preWeights.reduce((acc, w) => acc + w.weight, 0);
        const postWeightSum = postWeights.reduce((acc, w) => acc + w.weight, 0);
        const maxPreAvailablePp = roundPp(Math.max(0, prevComp.cycleMinFrac * 100));
        let resolvedPreDeltaPp = 0;
        if (Number.isFinite(Number(preResetDeltaPp)) && Number(preResetDeltaPp) > 0 && maxPreAvailablePp > 0) {
          resolvedPreDeltaPp = roundPp(Math.min(maxPreAvailablePp, Number(preResetDeltaPp)));
        } else if (preWeightSum > 0 && postWeightSum > 0 && postDeltaPp > 0 && maxPreAvailablePp > 0) {
          resolvedPreDeltaPp = roundPp(Math.min(maxPreAvailablePp, preWeightSum * (postDeltaPp / postWeightSum)));
        }
        const rawResetDeltas = [];
        if (resolvedPreDeltaPp > 0) {
          if (preWeights.length > 0) {
            apportion(preWeights, resolvedPreDeltaPp, rawResetDeltas);
          } else {
            rawResetDeltas.push({
              dayYmd: resetSlot.dayYmd,
              slotIdx: resetSlot.slotIdx,
              deltaPp: resolvedPreDeltaPp,
              estimated: true,
              resetCrossed: false
            });
          }
        }
        if (postDeltaPp > 0 && postWeights.length > 0) {
          const postParts = [];
          apportion(postWeights, postDeltaPp, postParts);
          for (let i = 0; i < postParts.length; i++) {
            postParts[i].resetCrossed = i === 0;
            rawResetDeltas.push(postParts[i]);
          }
        } else {
          rawResetDeltas.push({ dayYmd, slotIdx, deltaPp: postDeltaPp, estimated, resetCrossed: true });
        }
        for (const mergedItem of mergeSlotDeltasBySlot(rawResetDeltas)) {
          slotDeltas.push(mergedItem);
        }
      }
    } else if (prevComp.cycleMinFrac - frac > EPSILON) {
      const total = roundPp((prevComp.cycleMinFrac - frac) * 100);
      const from = resolveLocalDayAndSlot(prevComp.cycleMinTs, tzOffsetMinutes);
      const cross = from.dayYmd !== dayYmd || from.slotIdx !== slotIdx;
      const weights = cross ? filterCallWeightsBySlotRange(callWeightsBySlot, from.dayYmd, from.slotIdx, dayYmd, slotIdx) : [];
      if (!weights.length) {
        slotDeltas.push({ dayYmd, slotIdx, deltaPp: total, estimated: cross, resetCrossed: false });
      } else {
        apportion(weights, total, slotDeltas);
      }
    } else if (frac - prevComp.cycleMinFrac > EPSILON) {
      if (frac - prevComp.cycleMinFrac > UNANNOUNCED_REBOUND_BREAK) {

        nextCycleMinFrac = raw;
        nextCycleMinTs = ts;
        nextCycleMinPrecision = precisionDecimals;
      } else {

        nextCycleMinFrac = prevComp.cycleMinFracRaw;
        nextCycleMinTs = prevComp.cycleMinTs;
        nextCycleMinPrecision = prevComp.cycleMinPrecisionDecimals;
      }
    } else {
      nextCycleMinFrac = prevComp.cycleMinFracRaw;
      nextCycleMinTs = ts;
      nextCycleMinPrecision = precisionDecimals;
    }
  }
  const nextCursor = {
    accountScopeKey, poolKey, windowKey, ts, frac: raw,
    resetAtMs: nextResetAtMs,
    precisionDecimals,
    cycleMinFrac: nextCycleMinFrac,
    cycleMinTs: nextCycleMinTs,
    cycleMinPrecisionDecimals: nextCycleMinPrecision
  };
  const boundaryRecord = {
    accountScopeKey, poolKey, windowKey, ts, frac: raw,
    resetAtMs: nextResetAtMs, precisionDecimals, dayYmd, slotIdx, source: SOURCE
  };
  return { nextCursor, slotDeltas, boundaryRecord };
}

const path = require('node:path');
const storage = require('./meter-storage');
let quotaAutoStartProbeApi = null;
try { quotaAutoStartProbeApi = require('./meter-quota-autostart'); } catch { }

function claimBoundary(opts) {
  return storage.withPricingDatabaseSync(ledgerPath(opts), false, db => {
    const key = 'quota_ledger_boundary:' + opts.accountScopeKey;
    const stamp = opts.dayYmd + '/' + opts.slotIdx;
    const claimed = db.prepare(`INSERT INTO ledger_meta(key,value) VALUES(?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value < excluded.value`).run(key, stamp);
    return claimed.changes ? { ok: true } : { ok: false, reason: 'already_checked' };
  });
}

function ledgerPath(opts) {
  return opts.ledgerJsonPath || path.join(opts.stateDir || require('./asar-engine').getStateDir(), 'pricing_ledger_v1.json');
}

const validAccount = value => typeof value === 'string' && /^acct_[a-z0-9_-]{1,64}$/i.test(value);
const validPool = value => typeof value === 'string' && /^shared_[a-z0-9_]{1,80}$/.test(value);

function apportion(weights, total, slotDeltas) {

  const sum = weights.reduce((n, w) => n + w.weight, 0);
  let weight = 0;
  let assigned = 0;
  for (const w of weights) {
    weight += w.weight;
    const through = roundPp(total * (weight / sum));
    slotDeltas.push({
      dayYmd: w.dayYmd, slotIdx: w.slotIdx, deltaPp: roundPp(through - assigned), estimated: true, resetCrossed: false
    });
    assigned = through;
  }
}

function backfillDailyUsage(db, sql, opts) {
  const key = 'quota_ledger_backfill_v1';
  if (db.prepare('SELECT 1 FROM ledger_meta WHERE key=?').get(key)) return;
  const file = path.join(opts.stateDir || path.dirname(ledgerPath(opts)), 'daily_usage_compare_v1.json');
  const fs = require('node:fs');
  let data;
  try {
    if (fs.statSync(file).size > 16 * 1024 * 1024) return;
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') return;
  }
  const exists = db.prepare(`SELECT 1 FROM quota_slot_ledger
    WHERE account_scope_key=? AND pool_key=? AND window_key=? AND day_ymd=? LIMIT 1`);
  for (const [id, account] of Object.entries(data?.accounts || {})) {
    if (!validAccount(id)) continue;
    const accountScopeKey = id.toLowerCase();
    for (const [dayYmd, day] of Object.entries(account?.days || {})) {
      if (!validDay(dayYmd)) continue;
      const after = startOfDay(dayYmd, opts.tzOffsetMinutes) - 1;
      const through = startOfDay(dayYmd, opts.tzOffsetMinutes, 1) - 1;
      for (const [poolKey, windows] of Object.entries(day?.quota || {})) {
        if (!validPool(poolKey)) continue;
        for (const windowKey of WINDOWS) {
          const amount = windows?.[windowKey]?.pp;
          const dims = [accountScopeKey, poolKey, windowKey, dayYmd];
          if (!Number.isFinite(amount) || amount <= 0 || exists.get(...dims)) continue;
          const weights = readWeights(db, { accountScopeKey, poolKey }, after, through, opts);
          const parts = [];
          if (weights.length) apportion(weights, amount, parts);
          else {
            const last = account.last?.[poolKey + '|' + windowKey]?.ts;
            const stamp = validTime(last) && last > after && last <= through ? last : through;
            parts.push({ slotIdx: resolveLocalDayAndSlot(stamp, opts.tzOffsetMinutes).slotIdx, deltaPp: amount });
          }
          for (const d of parts) {
            sql.slot.run(...dims, d.slotIdx, d.deltaPp, 0, null, null, 0, 1, 0, null, null, Date.now());
          }
        }
      }
    }
  }
  db.prepare('INSERT OR IGNORE INTO ledger_meta (key,value) VALUES (?,?)').run(key, '1');
}

function exportQuotaLedgerJson(opts = {}) {
  if (!validAccount(opts.accountScopeKey)) throw new RangeError('invalid_scope');
  const scope = opts.accountScopeKey.toLowerCase();
  const empty = { schemaVersion: 1, accountScopeKey: scope, slots: [], snapshots: [] };
  const result = storage.withPricingDatabaseSync(ledgerPath(opts), true, db => {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_slot_ledger'").get()) return empty;
    const snapshots = db.prepare(`SELECT * FROM quota_boundary_snapshots WHERE account_scope_key=?
      ORDER BY sampled_at_ms,pool_key,window_key`).all(scope);
    const isV3 = hasAccountingV3(db);
    const v3WatermarkMs = isV3 ? readAccountingV3WatermarkMs(db) : null;
    const rawDbSlots = db.prepare(`SELECT * FROM quota_slot_ledger WHERE account_scope_key=?
      ORDER BY day_ymd,slot_idx,pool_key,window_key`).all(scope);
    let slots = rawDbSlots;
    if (snapshots.length) {
      const keys = new Map();
      for (const s of snapshots) {
        if (s.source !== SOURCE || !validPool(s.pool_key) || !WINDOWS.includes(s.window_key)) continue;
        keys.set(`${s.pool_key}|${s.window_key}`, [s.pool_key, s.window_key]);
      }
      const rowsByKey = new Map();
      for (const row of rawDbSlots) {
        const keyId = `${row.pool_key}|${row.window_key}`;
        if (!rowsByKey.has(keyId)) rowsByKey.set(keyId, []);
        rowsByKey.get(keyId).push(row);
      }
      const replayed = [];
      const firstDayByKey = new Map();
      const replayOpts = withModelFilter(opts);
      for (const [keyId, [poolKey, windowKey]] of keys) {
        const persisted = rowsByKey.get(keyId) || [];
        if (isV3 && persisted.length > 0 && !shouldAuditPersistedRows(persisted, v3WatermarkMs, windowKey)) continue;
        const out = replayRawSnapshotsForKey(db, scope, poolKey, windowKey, replayOpts);
        if (!out.firstDayYmd) continue;
        if (isV3 && !hasSlotLedgerDrift(persisted, out.slots, out.firstDayYmd)) continue;
        firstDayByKey.set(keyId, out.firstDayYmd);
        replayed.push(...out.slots);
      }
      if (firstDayByKey.size) {
        const legacySlots = rawDbSlots.filter(row => {
          const firstDay = firstDayByKey.get(`${row.pool_key}|${row.window_key}`);
          if (!firstDay) return true;
          return row.sample_count === 0 && row.day_ymd < firstDay;
        });
        slots = [...legacySlots, ...replayed].sort((a, b) =>
          compareSlotKey(a.day_ymd, a.slot_idx, b.day_ymd, b.slot_idx)
          || a.pool_key.localeCompare(b.pool_key)
          || a.window_key.localeCompare(b.window_key)
        );
      }
    }
    return { ...empty, slots, snapshots };
  });
  return JSON.stringify(result.reason === 'no_ledger' ? empty : result);
}

function samplesFrom(snap) {
  const samples = [];
  if (snap?.source !== SOURCE || !validAccount(snap.accountScopeKey) || !validTime(snap.fetchedAtMs)
      || snap.isFresh !== true || snap.identityVerified === false || snap.accountIdentityMismatch || snap.staleDiscarded) return samples;
  for (const [poolKey, pool] of Object.entries(snap.pools || {})) {
    if (!validPool(poolKey) || !pool || pool.noPermission || (pool.source && pool.source !== SOURCE)) continue;
    for (const windowKey of WINDOWS) {
      const b = pool.buckets?.[windowKey];
      if (b?.source !== SOURCE || !validFraction(b.remainingFraction)) continue;
      samples.push({
        source: SOURCE, accountScopeKey: snap.accountScopeKey.toLowerCase(), poolKey, windowKey,
        sampledAtMs: snap.fetchedAtMs, remainingFraction: b.remainingFraction,
        precisionDecimals: b.precisionDecimals, resetAtMs: b.resetAtMs
      });
    }
  }
  return samples;
}

const coreMod = require('./meter-core');
const {
  getSharedQuotaGroupKey,
  resolveEffectiveSharedQuotaGroupKey,
  hasDedicatedHeliumQuotaGroup,
  isDedicatedHeliumQuotaGroup,
  GEMINI_PRICING_TABLE,
  normalizeModelId,
  extractModelString,
  ledgerBillingSource
} = coreMod;

function isSubagentCall(c) {
  return Boolean(c.agentRole === 'subagent' || c.subagentType || c.isSubagent || c.subagentId
    || c.parentCascadeId || c.parent_cascade_id || /subagent|extension|ide/i.test(c.source));
}

function getCallTokenBreakdown(c, strict = false) {
  if (!c || typeof c !== 'object') return { inp: 0, cacheWrite: 0, cap: 0, out: 0, think: 0, tot: 0 };
  const explicit = c.inputTokens ?? c.input_tokens ?? c.input;

  const count = value => {
    if (!strict) return Number(value) || 0;
    if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return NaN;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : NaN;
  };
  const cacheWrite = count(
    c.cacheCreationInputTokens
    ?? c.cache_creation_input_tokens
    ?? c.cache_creation_tokens
    ?? c.cacheWriteTokens
    ?? c.cacheWriteInputTokens
    ?? c.cacheCreationTokens
    ?? c.cacheWrite
    ?? 0
  );
  const inp = explicit == null ? Math.max(0, count(c.uncachedInput ?? 0) - cacheWrite) : count(explicit);
  const cap = count(c.cacheTokens ?? c.cacheReadTokens ?? c.cache_read_tokens ?? c.cached ?? 0);
  const out = count(c.outputTokens ?? c.output_tokens ?? c.output ?? 0);
  const think = count(c.thinkingTokens ?? c.thinking_output_tokens ?? c.thinking ?? 0);
  const computedTot = inp + cacheWrite + cap + out;
  const rawTot = count(c.totalTokens ?? 0);
  if (strict && (!Number.isSafeInteger(computedTot) || !Number.isFinite(rawTot) || !Number.isFinite(think))) return null;
  return { inp, cacheWrite, cap, out, think, tot: computedTot > 0 ? computedTot : rawTot };
}

function isDedicatedHeliumPoolKeyName(key) {
  return typeof key === 'string' && (
    key === 'shared_gemini_helium'
    || key.startsWith('shared_gemini_helium::')
    || key.startsWith('shared_gemini_helium|')
  );
}

function hasDedicatedHeliumPoolInContext(ctx, visited = new Set()) {
  if (ctx === true) return true;
  if (!ctx || typeof ctx !== 'object') return false;
  if (typeof ctx.hasDedicatedHeliumPool === 'boolean') return ctx.hasDedicatedHeliumPool;
  if (typeof ctx.hasDedicatedHeliumGroup === 'boolean') return ctx.hasDedicatedHeliumGroup;
  if (visited.has(ctx)) return false;
  visited.add(ctx);
  if (
    ctx.poolKey === 'shared_gemini_helium'
    || ctx.sharedKey === 'shared_gemini_helium'
    || ctx.pool_key === 'shared_gemini_helium'
  ) {
    return true;
  }
  if (typeof isDedicatedHeliumQuotaGroup === 'function' && isDedicatedHeliumQuotaGroup(ctx)) return true;
  if (typeof hasDedicatedHeliumQuotaGroup === 'function' && hasDedicatedHeliumQuotaGroup(ctx)) return true;
  if (ctx instanceof Set) {
    for (const item of ctx) {
      if (isDedicatedHeliumPoolKeyName(item) || hasDedicatedHeliumPoolInContext(item, visited)) return true;
    }
    return false;
  }
  if (ctx instanceof Map) {
    for (const [k, v] of ctx.entries()) {
      if (isDedicatedHeliumPoolKeyName(k) || hasDedicatedHeliumPoolInContext(v, visited)) return true;
    }
    return false;
  }
  if (Array.isArray(ctx)) {
    for (const item of ctx) {
      if (isDedicatedHeliumPoolKeyName(item) || hasDedicatedHeliumPoolInContext(item, visited)) return true;
    }
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(ctx, 'shared_gemini_helium') && ctx.shared_gemini_helium) {
    return true;
  }
  const nestedKeys = [
    'quotaSnapshot',
    'snapshot',
    'quotaSummaryRes',
    'groups',
    'quotaGroups',
    'quota_groups',
    'pools',
    'windows',
    'poolWindows',
    'accountWindows',
    'byPool',
    'knownPools',
    'response'
  ];
  for (const nk of nestedKeys) {
    if (ctx[nk] && hasDedicatedHeliumPoolInContext(ctx[nk], visited)) return true;
  }
  for (const k of Object.keys(ctx)) {
    if (isDedicatedHeliumPoolKeyName(k) && ctx[k]) return true;
  }
  return false;
}

function classifyLedgerCallQuotaPoolKey(call, opts = {}) {
  if (!call || typeof call !== 'object') return null;
  const hasDedicatedHelium = hasDedicatedHeliumPoolInContext(opts);
  const extraHint = [call.rawPlaceholderId, call.modelLabel]
    .filter(v => typeof v === 'string' && v.trim())
    .map(v => v.trim())
    .join(' ');
  if (typeof resolveEffectiveSharedQuotaGroupKey === 'function') {
    const sharedKey = resolveEffectiveSharedQuotaGroupKey(call, {
      extraHint,
      hasDedicatedHeliumPool: hasDedicatedHelium
    });
    if (
      sharedKey === 'shared_gemini_main'
      || sharedKey === 'shared_gemini_helium'
      || sharedKey === 'shared_3p_pool'
      || sharedKey === 'shared_gemini_carbon'
      || sharedKey === 'shared_gemini_argon'
    ) {
      return sharedKey;
    }
  } else if (typeof getSharedQuotaGroupKey === 'function') {
    const sharedKey = getSharedQuotaGroupKey(call, extraHint);
    if (
      sharedKey === 'shared_gemini_main'
      || sharedKey === 'shared_3p_pool'
      || sharedKey === 'shared_gemini_carbon'
      || sharedKey === 'shared_gemini_argon'
    ) {
      return sharedKey;
    }
  }
  const raw = String(
    call.model
    || call.modelExactId
    || call.modelLabel
    || call.rawPlaceholderId
    || ''
  ).trim().toLowerCase();
  if (!raw) return null;
  if (/(claude|anthropic|opus|sonnet|haiku|gpt|openai|codex|\bo1\b|\bo3\b|\bo4\b|chatgpt)/i.test(raw)) {
    return 'shared_3p_pool';
  }
  if (/(carbon|(?:model_)?placeholder[_-]?m(?:427|437|438|667|670)|\bm(?:427|437|438|667|670)\b)/i.test(raw)) {
    return 'shared_gemini_carbon';
  }
  if (/(argon|(?:model_)?placeholder[_-]?m(?:417|418|419|668|681)|\bm(?:417|418|419|668|681)\b)/i.test(raw)) {
    return 'shared_gemini_argon';
  }
  if (/(helium|(?:model_)?placeholder[_-]?m(?:556|557|558|559)|\bm(?:556|557|558|559)\b)/i.test(raw)) {
    return hasDedicatedHelium ? 'shared_gemini_helium' : 'shared_gemini_main';
  }
  if (/(gemini|neon|hydrogen|flash|google|(?:model_)?placeholder[_-]?m(?:532|533|534|535|537|525|526|527|528|530|531|578|669|318|319|320|322))/i.test(raw)) {
    return 'shared_gemini_main';
  }
  return null;
}

function *callRows(db, opts, key, after, through) {
  const sql = `SELECT call_key,payload,timestamp,model_exact_id,source FROM calls
    WHERE account_scope_key=? AND timestamp>? AND timestamp<=? ORDER BY timestamp`;
  const coldPath = storage.getPricingLedgerColdArchivePath(ledgerPath(opts));
  const hasArchive = require('node:fs').existsSync(coldPath);
  const seen = hasArchive ? new Set() : null;
  for (const row of db.prepare(sql).iterate(key, after, through)) {
    seen?.add(row.call_key);
    yield row;
  }
  if (!hasArchive) return;

  const { DatabaseSync } = require('node:sqlite');
  let archive;
  try {
    archive = new DatabaseSync(coldPath, { readOnly: true });
    archive.exec('PRAGMA busy_timeout = 1000');
    for (const row of archive.prepare(sql).iterate(key, after, through)) {
      if (!seen.has(row.call_key)) yield row;
    }
  } catch {
    opts.incompleteHistory = true;
  } finally { archive?.close(); }
}

function withModelFilter(options) {
  let isExternal;
  return { ...options, isExternal(call) {
    if (!isExternal) {
      try { isExternal = require('./model-pricing').externalModelMatcher(options.customModelsFile); }
      catch { this.incompleteHistory = true; isExternal = () => true; }
    }
    return isExternal(call);
  } };
}

function resolveAccountHasDedicatedHeliumInDb(db, opts, key) {
  if (opts && typeof opts === 'object') {
    if (typeof opts.hasDedicatedHeliumPool === 'boolean') return opts.hasDedicatedHeliumPool;
    if (typeof opts.hasDedicatedHeliumGroup === 'boolean') return opts.hasDedicatedHeliumGroup;
    if (hasDedicatedHeliumPoolInContext(opts)) return true;
  }
  if (!db || !key) return false;
  try {
    const hasTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_boundary_snapshots'").get();
    if (hasTable) {
      const hit = db.prepare(`SELECT 1 FROM quota_boundary_snapshots
        WHERE account_scope_key=? AND pool_key='shared_gemini_helium' LIMIT 1`).get(key);
      if (hit) return true;
    }
    const hasCursor = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_pool_cursors'").get();
    if (hasCursor) {
      const hitCursor = db.prepare(`SELECT 1 FROM quota_pool_cursors
        WHERE account_scope_key=? AND pool_key='shared_gemini_helium' LIMIT 1`).get(key);
      if (hitCursor) return true;
    }
  } catch { }
  return false;
}

function forEachCall(db, opts, key, after, through, visit) {
  const isProbeCallFn = quotaAutoStartProbeApi?.isQuotaAutoStartProbeCall || coreMod?.isQuotaAutoStartProbeCall || null;
  const readProbeIdsFn = quotaAutoStartProbeApi?.readKnownProbeConversationIds || coreMod?.readKnownProbeConversationIds || null;
  let knownProbeIds = null;
  if (isProbeCallFn && readProbeIdsFn) {
    knownProbeIds = new Set();
    const dirs = new Set();
    if (typeof opts?.stateDir === 'string' && opts.stateDir.trim()) dirs.add(opts.stateDir.trim());
    const lp = ledgerPath(opts);
    if (lp) dirs.add(path.dirname(lp));
    for (const dir of dirs) {
      try {
        for (const id of readProbeIdsFn(dir)) knownProbeIds.add(id);
      } catch { }
    }
  }
  const hasDedicatedHeliumPool = resolveAccountHasDedicatedHeliumInDb(db, opts, key);
  const poolClassifyOpts = { hasDedicatedHeliumPool };
  let cachedSlot = null;
  function resolveCachedDayAndSlot(ts) {
    if (cachedSlot && ts >= cachedSlot.slotStartMs && ts < cachedSlot.slotEndMs) {
      return cachedSlot;
    }
    cachedSlot = resolveLocalDayAndSlot(ts, opts.tzOffsetMinutes);
    return cachedSlot;
  }
  function consume(row, c) {
    if (!c || c.accountAttributionConfidence === 'unattributed' || (c.accountScopeKey && c.accountScopeKey !== key)) return;
    if (isProbeCallFn && isProbeCallFn(c, knownProbeIds)) return;

    if (row.timestamp % 86400000 === 0) {
      const date = String(c.created_at || c.createdAt || c.date || '').trim();
      if (validDay(date) && Date.parse(date) === row.timestamp
          && ![c.timestamp, c.timestampMs, c.tsMs, c.recordedAtMs].some(t => Number(t) > 0 && typeof t !== 'boolean')) return;
    }
    const usage = getCallTokenBreakdown(c, true);
    if (usage?.tot === 0) return;
    const explicit = c.quotaPoolKey || c.poolKey;
    if (!c.modelExactId && row.model_exact_id) c.modelExactId = row.model_exact_id;
    if (opts.isExternal(c)) return;
    const poolKey = !isQuotaCall(c) ? null : validPool(explicit) ? explicit : classifyLedgerCallQuotaPoolKey(c, poolClassifyOpts);
    const { dayYmd, slotIdx } = resolveCachedDayAndSlot(row.timestamp);
    visit(dayYmd, slotIdx, poolKey, usage?.tot ?? null, isSubagentCall(c),
      (c.source || row.source) === 'cli' ? 'cli' : 'desktop', c, row.timestamp, usage);
  }
  if (db) {
    for (const row of callRows(db, opts, key, after, through)) {
      let c;
      try { c = JSON.parse(row.payload); } catch { opts.incompleteHistory = true; continue; }
      consume(row, c);
    }
  } else if (require('node:fs').existsSync(ledgerPath(opts))) {

    storage.streamLedgerCallsSync(ledgerPath(opts), (id, call) => {
      const [, , , , source, scope, , timestamp, model] = storage.extractSqliteCallRowColumns(id, call);
      if (scope === key && timestamp > after && timestamp <= through) {
        consume({ source, timestamp, model_exact_id: model }, call);
      }
    });
  }
}

function readWeights(db, sample, after, through, opts) {
  const weights = new Map();
  const read = {
    ...opts,
    ...(sample?.poolKey === 'shared_gemini_helium' && opts?.hasDedicatedHeliumPool === undefined ? { hasDedicatedHeliumPool: true } : {}),
    incompleteHistory: false
  };
  forEachCall(db, read, sample.accountScopeKey, after, through, (dayYmd, slotIdx, poolKey, tokens) => {
    if (poolKey !== sample.poolKey) return;
    if (tokens == null) { read.incompleteHistory = true; return; }
    if (!tokens) return;
    const key = dayYmd + ':' + slotIdx;
    if (!weights.has(key)) weights.set(key, { dayYmd, slotIdx, weight: 0 });
    weights.get(key).weight += tokens;
  });
  return read.incompleteHistory ? [] : [...weights.values()];
}

function startOfDay(day, offset, plusDays = 0) {
  const [y, m, d] = day.split('-').map(Number);
  return Number.isFinite(offset)
    ? Date.UTC(y, m - 1, d + plusDays) - offset * 60000
    : new Date(y, m - 1, d + plusDays).getTime();
}

const WEEKLY_MODELS = {
  shared_gemini_main: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon'],
  shared_3p_pool: ['claude-sonnet-5-5', 'claude-opus-5-5'],
  shared_gemini_carbon: ['gemini-4-carbon'],
  shared_gemini_argon: ['gemini-4-argon'],
  shared_gemini_helium: ['gemini-helium']
};
const EXTRA_POOL_WEEKLY_MODELS = {
  shared_gemini_main: ['gemini-helium'],
  shared_3p_pool: ['claude-opus-4-7']
};
const MAX_SAMPLE_GAP = 25 * 3600000;

function resolveClaudeOpus47ModelKey(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const str = raw.trim().toLowerCase();
  if (!str) return null;
  if (/(?:opus[-_ ]4[._-]7(?![0-9]|\.[0-9])|4[._-]7(?![0-9]|\.[0-9])[-_ ]opus)/.test(str)) {
    return 'claude-opus-4-7';
  }
  return null;
}

function resolveWeeklyCallModelId(call) {
  const primary = extractModelString(call);
  const normalized = normalizeModelId(primary) || normalizeModelId(call?.modelExactId || call?.rawPlaceholderId);
  if (normalized) return normalized;
  for (const candidate of [primary, call?.modelExactId, call?.rawPlaceholderId, call?.model, call?.modelLabel]) {
    const matched = resolveClaudeOpus47ModelKey(candidate);
    if (matched) return matched;
  }
  return null;
}

function lookupBuiltInModelPricingRules(model) {
  if (!model || typeof model !== 'string') return null;
  try {
    const rate = require('./model-pricing').lookupBuiltInRate?.(model);
    if (!rate || !Number.isFinite(rate.input) || !Number.isFinite(rate.output)) return null;
    return [{
      inputPerMillion: rate.input,
      cacheReadPerMillion: Number.isFinite(rate.cache) ? rate.cache : 0,
      outputPerMillion: rate.output,
      cacheWritePerMillion: Number.isFinite(rate.write) ? rate.write : 0
    }];
  } catch {
    return null;
  }
}

function sufficient(pp, intervals, coarse, excludedPp) {
  return pp >= excludedPp && (coarse ? pp >= 5 && intervals >= 2 : pp >= 1);
}

function isQuotaCall(call) {
  return ['account_quota', 'unknown'].includes(ledgerBillingSource(call));
}

function coarseReading(row) {
  if (!row.decimals) return true;
  const nearest = Math.round(row.frac * 100);
  return row.decimals === 5 && (Math.abs(row.frac * 100 - nearest) < EPSILON
    || row.frac === Math.fround(nearest / 100));
}

function referenceWeight(model, date, usage, hourWrites) {
  const { inp, cap, out, cacheWrite } = usage;
  const prompt = inp + cap + cacheWrite;
  const rules = GEMINI_PRICING_TABLE[model]
    || coreMod.getEffectivePricingRules?.(model)
    || lookupBuiltInModelPricingRules(model);
  const rate = Array.isArray(rules) ? rules.find(r =>
    (!r.minPromptTokens || prompt >= r.minPromptTokens) && (!r.maxPromptTokens || prompt <= r.maxPromptTokens)
    && (!r.effectiveFrom || date >= r.effectiveFrom) && (!r.effectiveTo || date <= r.effectiveTo)) : null;
  if (!rate || (cacheWrite && !rate.cacheWritePerMillion) || hourWrites > cacheWrite) return NaN;
  const weight = inp * rate.inputPerMillion + cap * rate.cacheReadPerMillion + out * rate.outputPerMillion
    + (cacheWrite - hourWrites) * (rate.cacheWritePerMillion || 0) + hourWrites * 2 * rate.inputPerMillion;
  return Number.isFinite(weight) && weight >= 0 ? weight : NaN;
}

function priorWeeklyPairs(opts, scope, start, end) {
  const pairs = new Map();
  try {
    const { TASK_QUOTA_HISTORY_FILE, parseTaskQuotaHistoryPayload } = require('./meter-task-quota');
    const file = path.join(opts.stateDir || path.dirname(ledgerPath(opts)), TASK_QUOTA_HISTORY_FILE);
    const fs = require('node:fs');
    if (fs.statSync(file).size > 4 * 1024 * 1024) return pairs;
    const history = parseTaskQuotaHistoryPayload(fs.readFileSync(file, 'utf8'));
    if (!history.ok) return pairs;
    for (const { entries } of history.sessions) {
      for (const entry of entries) {
        const { accountScopeKey, poolKey, windows } = entry;

        if (accountScopeKey !== scope || entry.accountSwitched !== false
            || !Object.prototype.hasOwnProperty.call(WEEKLY_MODELS, poolKey)) continue;
        const w = windows?.weekly;
        if (w?.windowKey !== 'weekly' || w.settled !== true || w.isEstimated || w.reconciledSegment) continue;
        const measured = ['observed', 'observed_zero'].includes(w.status) && w.attributionKind === 'observed';
        const reconciled = w.status === 'reconciled_real' && w.reconciledFromReal === true
          && w.attributionKind === 'reconciled_from_real_diff' && w.reasonCode === 'reconciled_real_diff';
        if (!measured && !reconciled) continue;
        const { before, after } = w;
        if (![before, after].every(b => b?.source === SOURCE && validFraction(b.remainingFraction)
          && validTime(b.sampledAtMs) && (b.resetAtMs == null
            || (validTime(b.resetAtMs) && b.resetAtMs > after?.sampledAtMs)))) continue;
        if (typeof before.bucketId !== 'string' || !before.bucketId.trim() || before.bucketId !== after.bucketId
            || /(?:^|[-_:])(?:5-?h(?:ours?)?|daily|24-?h|monthly)(?:$|[-_:])/i.test(before.bucketId)
            || before.sampledAtMs < start || after.sampledAtMs > end || after.sampledAtMs <= before.sampledAtMs
            || after.sampledAtMs - before.sampledAtMs > MAX_SAMPLE_GAP
            || comparableFraction(after.remainingFraction) > comparableFraction(before.remainingFraction)
            || (before.resetAtMs && after.resetAtMs && Math.abs(after.resetAtMs - before.resetAtMs) > 60000)) continue;
        if (!pairs.has(poolKey)) pairs.set(poolKey, []);
        pairs.get(poolKey).push([before, after].map(b => ({
          ts: b.sampledAtMs, frac: comparableFraction(b.remainingFraction), resetAtMs: b.resetAtMs,
          bucketId: b.bucketId, decimals: 5, prior: true
        })));
      }
    }
  } catch {  }
  return pairs;
}

function samePlateau(a, b) {
  if (!a || !b || a.frac !== b.frac || a.ts > b.ts || b.ts - a.ts > MAX_SAMPLE_GAP
      || (b.bucketId && a.bucketId !== b.bucketId)) return false;
  if (a.ts === b.ts && (!a.resetAtMs || !b.resetAtMs)) return true;
  return a.resetAtMs > b.ts && b.resetAtMs > b.ts && Math.abs(a.resetAtMs - b.resetAtMs) <= 60000;
}

function *weeklyReadings(rows, pairs) {
  const first = rows.next().value;
  if (first) first.frac = comparableFraction(first.frac);
  let last;
  if (pairs?.length) {
    const ends = new Map();
    const eligible = pairs.filter(([, b]) => !first || b.ts <= first.ts);
    for (const pair of eligible) {
      for (const b of pair) {
        const old = ends.get(b.ts);
        const conflict = old === null || (old && !samePlateau(old, b))
          || (b.ts === first?.ts && !samePlateau(b, first));

        ends.set(b.ts, conflict ? null : old?.resetAtMs ? old : b);
      }
    }
    let through = 0;
    for (const [a, b] of eligible.sort(([a, b], [c, d]) => a.ts - c.ts || b.ts - d.ts)) {
      if (!ends.get(a.ts) || !ends.get(b.ts) || a.ts < through) continue;
      through = b.ts;

      const restart = !samePlateau(last, a);
      if (restart || a.ts > last.ts) yield { ...a, restart };
      yield b;
      last = b;
    }
  }
  if (first) yield { ...first, restart: !samePlateau(last, first) };
  yield* rows;
}

function flushWeeklyRun(run, intervals) {
  if (run.length < 2) return;
  const env = new Array(run.length);
  env[run.length - 1] = run[run.length - 1].frac;
  for (let i = run.length - 2; i >= 0; i--) {
    env[i] = Math.max(run[i].frac, env[i + 1]);
  }
  let anchorIdx = -1;
  let firstDrop = null;
  for (let i = 0; i < run.length; i++) {
    const node = run[i];

    if (node.frac < env[i] - EPSILON) continue;
    if (anchorIdx < 0) {
      anchorIdx = i;
      continue;
    }
    const anchor = run[anchorIdx];
    const anchorFrac = env[anchorIdx];
    const nextFrac = env[i];

    if (anchorFrac - nextFrac > EPSILON) {
      const pp = roundPp((anchorFrac - nextFrac) * 100);
      const coarse = coarseReading(anchor) || coarseReading(node);

      const slice = {
        after: anchor.ts, through: node.ts, pp, prior: anchor.prior || node.prior, coarse,
        uncertain: !firstDrop && anchor.prior && anchorFrac < 1 && coarse && pp < 5,
        tokens: 0, actual: 0, replay: new Map()
      };
      if (firstDrop) firstDrop.uncertain = false;
      else firstDrop = slice;
      intervals.push(slice);
      anchorIdx = i;
    } else if (anchor.ts === node.ts && !node.prior) {

      anchorIdx = i;
    }
  }
}

function weeklyIntervals(db, scope, pool, start, end, pairs) {
  const rows = db ? db.prepare(`SELECT sampled_at_ms AS ts, remaining_fraction AS frac, reset_at_ms AS resetAtMs,
    precision_decimals AS decimals
    FROM quota_boundary_snapshots WHERE account_scope_key=? AND pool_key=? AND window_key='weekly'
    AND source=? AND sampled_at_ms BETWEEN ? AND ? ORDER BY sampled_at_ms, snapshot_id`)
    .iterate(scope, pool, SOURCE, start, end) : [].values();
  const intervals = [];
  let prev = null;
  let runMinFrac = null;
  let run = [];
  for (const next of weeklyReadings(rows, pairs)) {
    if (!validTime(next.ts) || !validFraction(next.frac)) {
      flushWeeklyRun(run, intervals);
      run = [];
      prev = null;
      runMinFrac = null;
      continue;
    }
    next.frac = comparableFraction(next.frac);
    const prevWithFloor = prev ? { ...prev, cycleMinFrac: runMinFrac } : null;
    const cycle = prevWithFloor ? classifyCycleReset(prevWithFloor, next.ts, next.frac, next.resetAtMs) : null;
    const largeRebound = Boolean(prevWithFloor && runMinFrac !== null && next.frac - runMinFrac > UNANNOUNCED_REBOUND_BREAK);
    const breakRun = next.restart || !prev || next.ts - prev.ts > MAX_SAMPLE_GAP
      || cycle.isReset || largeRebound;
    if (breakRun) {
      flushWeeklyRun(run, intervals);
      run = [next];
      runMinFrac = next.frac;
    } else {
      if (!next.resetAtMs && prev.resetAtMs > next.ts) next.resetAtMs = prev.resetAtMs;
      run.push(next);
      if (runMinFrac === null || next.frac < runMinFrac) runMinFrac = next.frac;
    }
    prev = next;
  }
  flushWeeklyRun(run, intervals);
  return intervals;
}

function addWeeklyCall(intervals, pool, stamp, call, usage, priceDate) {
  let lo = 0;
  let hi = intervals.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (intervals[mid].through < stamp) lo = mid + 1;
    else hi = mid;
  }
  const slice = intervals[lo];
  if (!slice || stamp <= slice.after) return;
  if (!usage || !Number.isSafeInteger(slice.tokens + usage.tot)) {
    slice.tokens = NaN;
    return;
  }
  slice.tokens += usage.tot;
  const models = WEEKLY_MODELS[pool] || [];
  const extraModels = EXTRA_POOL_WEEKLY_MODELS[pool] || [];
  const model = resolveWeeklyCallModelId(call);
  const modelSharedPool = model ? getSharedQuotaGroupKey({ model }) : null;
  const poolMatches = modelSharedPool === pool || (pool === 'shared_gemini_helium' && model === 'gemini-helium');
  if (!model || !poolMatches
      || !(usage.inp || usage.cap || usage.out || usage.cacheWrite)) {

    slice.actual = NaN;
    return;
  }
  const hourWrites = Number(call.cacheWriteOneHourTokens ?? call.cache_creation?.ephemeral_1h_input_tokens
    ?? (call.cacheWriteTtl === '1h' ? usage.cacheWrite : 0));
  if (!Number.isSafeInteger(hourWrites) || hourWrites < 0) {
    slice.actual = NaN;
    return;
  }
  slice.actual += referenceWeight(model, priceDate, usage, hourWrites);
  if (!slice.observedExtraModels) slice.observedExtraModels = new Set();
  if (extraModels.includes(model)) slice.observedExtraModels.add(model);
  for (const target of models) {
    const weight = referenceWeight(target, priceDate, usage, hourWrites);
    slice.replay.set(target, (slice.replay.get(target) ?? 0) + weight);
  }
  for (const extraTarget of extraModels) {
    const weight = referenceWeight(extraTarget, priceDate, usage, hourWrites);
    if (!slice.extraReplay) slice.extraReplay = new Map();
    slice.extraReplay.set(extraTarget, (slice.extraReplay.get(extraTarget) ?? 0) + weight);
  }
}

function weeklyCapacity(intervals, startDayYmd, priceDate) {
  const result = {
    startDayYmd, endDayYmd: priceDate, priceDate, matchedPp: 0, unmatchedPp: 0, matchedTokens: 0, intervals: 0, priorIntervals: 0,
    pricedPp: 0, pricedTokens: 0, tokensPerPp: null, approxTotalTokens: null, models: []
  };
  const replay = new Map();
  const extraReplay = new Map();
  const observedExtras = new Set();
  let actual = 0;
  let coarse = false;
  let pricedCoarse = false;
  let pricedIntervals = 0;
  for (const slice of intervals) {
    if (slice.uncertain || !slice.tokens) {
      result.unmatchedPp += slice.pp;
      continue;
    }
    result.intervals++;
    if (slice.prior) result.priorIntervals++;
    coarse ||= slice.coarse;
    result.matchedTokens += slice.tokens;
    result.matchedPp += slice.pp;
    if (!(slice.actual > 0) || !Number.isFinite(slice.actual)) continue;
    pricedIntervals++;
    pricedCoarse ||= slice.coarse;
    result.pricedPp += slice.pp;
    result.pricedTokens += slice.tokens;
    actual += slice.actual;
    for (const [model, weight] of slice.replay) replay.set(model, (replay.get(model) ?? 0) + weight);
    if (slice.observedExtraModels) {
      for (const m of slice.observedExtraModels) observedExtras.add(m);
    }
    if (slice.extraReplay) {
      for (const [model, weight] of slice.extraReplay) extraReplay.set(model, (extraReplay.get(model) ?? 0) + weight);
    }
  }
  for (const extraModel of observedExtras) {
    if (!replay.has(extraModel) && extraReplay.has(extraModel)) {
      replay.set(extraModel, extraReplay.get(extraModel));
    }
  }
  for (const key of ['matchedPp', 'unmatchedPp', 'pricedPp']) result[key] = roundPp(result[key]);
  if (Number.isSafeInteger(result.matchedTokens)
      && sufficient(result.matchedPp, result.intervals, coarse, result.unmatchedPp)) {
    const total = Math.round(result.matchedTokens * 100 / result.matchedPp);
    if (!Number.isSafeInteger(total)) return result;
    result.tokensPerPp = Math.round(result.matchedTokens / result.matchedPp);
    result.approxTotalTokens = total;
  }
  if (result.approxTotalTokens && sufficient(result.pricedPp, pricedIntervals, pricedCoarse,
    roundPp(result.unmatchedPp + result.matchedPp - result.pricedPp))) {
    for (const [modelKey, weight] of replay) {
      const equivalentTokens = Math.round(result.pricedTokens * 100 / result.pricedPp * (actual / weight));
      if (Number.isSafeInteger(equivalentTokens) && equivalentTokens > 0) result.models.push({ modelKey, equivalentTokens });
    }
  }
  return result;
}

function addCallBreakdown(db, opts, out) {
  const { startDayYmd, endDayYmd, tzOffsetMinutes: zone } = opts;

  const start = startOfDay(startDayYmd, zone);
  const after = (opts.profileOverview ? Math.max(start, startOfDay(endDayYmd, zone, -29)) : start) - 1;
  const through = startOfDay(endDayYmd, zone, 1) - 1;
  const split = new Map();
  let invalidUsage = false;
  const windows = new Map();
  const first = Math.max(after + 1, startOfDay(endDayYmd, zone, -27));
  if (out.windowKey === 'weekly') {
    const prior = priorWeeklyPairs(opts, out.accountScopeKey, first, through);

    for (const pool of prior.keys()) {
      if (out.byPool[pool] || (opts.poolKey && opts.poolKey !== pool)) continue;
      out.byPool[pool] = { dailyMap: {} };
      out.pools.push(pool);
    }
    const snapshots = db?.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_boundary_snapshots'").get();
    for (const pool of out.pools) {
      windows.set(pool, weeklyIntervals(snapshots ? db : null, out.accountScopeKey, pool, first, through, prior.get(pool)));
    }
  }
  const callBreakdownOpts = (
    opts?.hasDedicatedHeliumPool === undefined
    && Array.isArray(out.pools)
    && out.pools.includes('shared_gemini_helium')
  )
    ? { ...opts, hasDedicatedHeliumPool: true }
    : opts;
  forEachCall(db, callBreakdownOpts, out.accountScopeKey, after, through, (ymd, idx, pool, tokens, sub, source, call, ts, usage) => {
    const intervals = windows.get(pool);
    if (ts >= first && intervals?.length) addWeeklyCall(intervals, pool, ts, call, usage, endDayYmd);
    if (tokens == null) invalidUsage = true;
    if (!tokens) return;
    if (opts.includeTokenSlots !== false && (out.tokenSource === 'all' || out.tokenSource === source)) {
      const slots = out.tokenSlots[ymd] ||= [0, 0, 0, 0];
      slots[idx] += tokens;
    }
    const day = out.byPool[pool]?.dailyMap[ymd];
    if (opts.includeSubagentSplit === false || !day) return;
    if (!split.has(day)) split.set(day, { total: 0, sub: 0 });
    const tally = split.get(day);
    tally.total += tokens;
    if (sub) tally.sub += tokens;
  });
  if (opts.incompleteHistory) {

    out.tokenSlots = {};
    out.pools = out.pools.filter(pool => {
      if (Object.keys(out.byPool[pool].dailyMap).length) return true;
      delete out.byPool[pool];
      return false;
    });
    return;
  }
  for (const [pool, intervals] of windows) {
    out.byPool[pool].weeklyCapacity = weeklyCapacity(intervals, resolveLocalDayAndSlot(first, zone).dayYmd, endDayYmd);
  }

  if (invalidUsage) {
    out.tokenSlots = {};
    return;
  }
  if (opts.includeTokenSlots !== false && (db || require('node:fs').existsSync(ledgerPath(opts)))) {
    out.tokenStartDayYmd = resolveLocalDayAndSlot(after + 1, zone).dayYmd;
    out.tokenEndDayYmd = endDayYmd;
  }
  for (const [day, tally] of split) day.subagentTokenSharePct = Number((100 * tally.sub / tally.total).toFixed(2));
}

function hasAccountingV2(db) {
  try {
    return Boolean(db.prepare('SELECT 1 FROM ledger_meta WHERE key=?').get(ACCOUNTING_V2_META_KEY));
  } catch {
    return false;
  }
}

function hasAccountingV3(db) {
  try {
    return Boolean(db.prepare('SELECT 1 FROM ledger_meta WHERE key=?').get(ACCOUNTING_V3_META_KEY));
  } catch {
    return false;
  }
}

function readAccountingV3WatermarkMs(db) {
  try {
    const row = db.prepare('SELECT value FROM ledger_meta WHERE key=?').get(ACCOUNTING_V3_WATERMARK_KEY);
    if (!row) return null;
    const n = Number(row.value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

function stampAccountingV3Watermark(db) {
  try {
    const maxRow = db.prepare('SELECT MAX(updated_at_ms) AS m FROM quota_slot_ledger').get();
    const maxTs = Number(maxRow?.m);
    const val = Number.isFinite(maxTs) && maxTs > 0 ? String(maxTs) : '0';
    db.prepare('INSERT OR REPLACE INTO ledger_meta (key,value) VALUES (?,?)').run(ACCOUNTING_V3_WATERMARK_KEY, val);
  } catch {
  }
}

function shouldAuditPersistedRows(rows, watermarkMs = null, windowKey = 'weekly') {
  if (!Array.isArray(rows) || !rows.length) return false;
  const is5hWindow = String(windowKey || '').trim().toLowerCase() === '5h';
  const maxDayConsumedPp = is5hWindow ? 500 : 100;
  const maxDayResets = is5hWindow ? 6 : 1;
  const dayTotals = new Map();
  const dayResetCounts = new Map();
  const ordered = rows.length > 1
    ? [...rows].sort((a, b) => compareSlotKey(a?.day_ymd || '', Number(a?.slot_idx) || 0, b?.day_ymd || '', Number(b?.slot_idx) || 0))
    : rows;
  let prevObserved = null;
  for (const r of ordered) {
    if (!r) continue;
    if (watermarkMs !== null && Number.isFinite(Number(r.updated_at_ms)) && Number(r.updated_at_ms) > watermarkMs) {
      return true;
    }
    if (!(Number(r.sample_count) > 0)) continue;
    const pp = Number(r.consumed_pp) || 0;
    const isResetRow = Number(r.reset_crossed) > 0;
    if (prevObserved && prevObserved.isResetRow && prevObserved.pp > 0
      && validFraction(prevObserved.endFrac) && prevObserved.endFrac < 0.95
      && validFraction(r.start_fraction) && r.start_fraction >= 0.98) {
      const gapMs = (validTime(r.first_ts_ms) && validTime(prevObserved.lastTs))
        ? (r.first_ts_ms - prevObserved.lastTs)
        : 0;
      if (gapMs >= 0 && gapMs <= RESET_TRANSIENT_ZERO_WINDOW_MS) {
        return true;
      }
    }
    if (pp > 100) return true;
    const prevSum = (dayTotals.get(r.day_ymd) || 0) + pp;
    if (prevSum > maxDayConsumedPp) return true;
    dayTotals.set(r.day_ymd, prevSum);
    if (isResetRow) {
      const resetCount = (dayResetCounts.get(r.day_ymd) || 0) + 1;
      if (resetCount > maxDayResets) return true;
      dayResetCounts.set(r.day_ymd, resetCount);
      if (pp > 0) {
        if (validFraction(r.end_fraction) && (r.end_fraction <= 0.01 || pp > (1 - r.end_fraction) * 100 + 5)) {
          return true;
        }
      }
    } else if (validFraction(r.start_fraction) && validFraction(r.end_fraction)) {
      const observedDrop = Math.max(0, (r.start_fraction - r.end_fraction) * 100);
      if (pp > observedDrop + 5) return true;
    }
    prevObserved = {
      isResetRow,
      pp,
      endFrac: r.end_fraction,
      lastTs: r.last_ts_ms
    };
  }
  return false;
}

function hasSlotLedgerDrift(persistedRows, replayedSlots, firstDayYmd) {
  if (!firstDayYmd) return false;
  const relevantPersisted = (persistedRows || []).filter(r => Number(r.sample_count) > 0 || r.day_ymd >= firstDayYmd);
  const pMap = new Map();
  for (const r of relevantPersisted) {
    pMap.set(`${r.day_ymd}/${r.slot_idx}`, r);
  }
  const rMap = new Map();
  for (const s of (replayedSlots || [])) {
    rMap.set(`${s.day_ymd}/${s.slot_idx}`, s);
  }
  const allKeys = new Set([...pMap.keys(), ...rMap.keys()]);
  let pTotal = 0;
  let rTotal = 0;
  for (const k of allKeys) {
    const p = pMap.get(k);
    const r = rMap.get(k);
    const pPp = Number(p?.consumed_pp) || 0;
    const rPp = Number(r?.consumed_pp) || 0;
    pTotal += pPp;
    rTotal += rPp;
    if (Math.abs(pPp - rPp) > DRIFT_REPLAY_TOLERANCE_PP) return true;
    if (Number(p?.reset_crossed || 0) !== Number(r?.reset_crossed || 0)) return true;
  }
  return Math.abs(pTotal - rTotal) > DRIFT_REPLAY_TOLERANCE_PP;
}

function statements(db) {
  return {
    previous: db.prepare(`SELECT last_ts_ms AS ts, last_fraction AS frac, last_reset_at_ms AS resetAtMs,
      last_precision_decimals AS precisionDecimals,
      cycle_min_fraction AS cycleMinFrac, cycle_min_ts_ms AS cycleMinTs,
      cycle_min_precision_decimals AS cycleMinPrecisionDecimals
      FROM quota_ledger_cursors
      WHERE account_scope_key = ? AND pool_key = ? AND window_key = ?`),
    cursor: db.prepare(`INSERT OR REPLACE INTO quota_ledger_cursors
      (account_scope_key,pool_key,window_key,last_ts_ms,last_fraction,last_reset_at_ms,last_precision_decimals,
       cycle_min_fraction,cycle_min_ts_ms,cycle_min_precision_decimals)
      VALUES (?,?,?,?,?,?,?,?,?,?)`),
    lastRaw: db.prepare(`SELECT day_ymd,slot_idx,sampled_at_ms FROM quota_boundary_snapshots
      WHERE account_scope_key=? AND pool_key=? AND window_key=? ORDER BY sampled_at_ms DESC LIMIT 1`),
    touch: db.prepare(`UPDATE quota_slot_ledger SET last_ts_ms=?,updated_at_ms=?
      WHERE account_scope_key=? AND pool_key=? AND window_key=? AND day_ymd=? AND slot_idx=?`),
    snapshot: db.prepare(`INSERT INTO quota_boundary_snapshots (account_scope_key,pool_key,window_key,
      day_ymd,slot_idx,trigger_kind,sampled_at_ms,remaining_fraction,precision_decimals,reset_at_ms,source)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`),
    slot: db.prepare(`INSERT INTO quota_slot_ledger (account_scope_key,pool_key,window_key,day_ymd,slot_idx,
      consumed_pp,sample_count,start_fraction,end_fraction,min_precision_decimals,estimated,reset_crossed,
      first_ts_ms,last_ts_ms,updated_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT (account_scope_key,pool_key,window_key,day_ymd,slot_idx) DO UPDATE SET
        consumed_pp=ROUND(consumed_pp+excluded.consumed_pp,10),
        sample_count=sample_count+excluded.sample_count,
        start_fraction=COALESCE(start_fraction,excluded.start_fraction),
        end_fraction=COALESCE(excluded.end_fraction,end_fraction),
        min_precision_decimals=MIN(min_precision_decimals,excluded.min_precision_decimals),
        estimated=MAX(estimated,excluded.estimated), reset_crossed=MAX(reset_crossed,excluded.reset_crossed),
        first_ts_ms=COALESCE(first_ts_ms,excluded.first_ts_ms),
        last_ts_ms=COALESCE(excluded.last_ts_ms,last_ts_ms), updated_at_ms=excluded.updated_at_ms`)
  };
}

function replayRawSnapshotsForKey(db, scope, poolKey, windowKey, opts = {}) {
  const rows = db.prepare(`SELECT sampled_at_ms, remaining_fraction, precision_decimals, reset_at_ms, day_ymd, slot_idx
    FROM quota_boundary_snapshots
    WHERE account_scope_key=? AND pool_key=? AND window_key=? AND source=?
    ORDER BY sampled_at_ms ASC, snapshot_id ASC`).all(scope, poolKey, windowKey, SOURCE);
  let cursor = null;
  let firstDayYmd = null;
  const slotsMap = new Map();
  const tzOffsetMinutes = opts.tzOffsetMinutes;
  const hasCalls = Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='calls'").get());
  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const sample = {
      source: SOURCE,
      accountScopeKey: scope,
      poolKey,
      windowKey,
      sampledAtMs: r.sampled_at_ms,
      remainingFraction: r.remaining_fraction,
      precisionDecimals: r.precision_decimals,
      resetAtMs: r.reset_at_ms
    };

    if (cursor && validFraction(r.remaining_fraction)) {
      const fComp = comparableFraction(r.remaining_fraction);
      const prevFloor = validFraction(cursor.cycleMinFrac)
        ? Math.min(comparableFraction(cursor.frac), comparableFraction(cursor.cycleMinFrac))
        : comparableFraction(cursor.frac);
      const preCycle = classifyCycleReset(cursor, r.sampled_at_ms, fComp, r.reset_at_ms);
      if (preCycle.isReset && fComp < 1 - EPSILON && (fComp <= EPSILON || fComp <= prevFloor + EPSILON)) {
        let followedByFullLanding = false;
        for (let j = idx + 1; j < rows.length; j++) {
          const nxt = rows[j];
          if (nxt.sampled_at_ms - r.sampled_at_ms > RESET_TRANSIENT_ZERO_WINDOW_MS) break;
          const sameNewReset = !validTime(r.reset_at_ms) || !validTime(nxt.reset_at_ms)
            || Math.abs(nxt.reset_at_ms - r.reset_at_ms) <= RESET_JITTER_TOLERANCE_MS;
          if (sameNewReset && validFraction(nxt.remaining_fraction) && comparableFraction(nxt.remaining_fraction) >= 0.98) {
            followedByFullLanding = true;
            break;
          }
        }
        if (followedByFullLanding) {
          continue;
        }
      }
    }
    const transition = { prevCursor: cursor, nextSample: sample, tzOffsetMinutes };
    let change = computeSnapshotTransition(transition);
    const delta = change.slotDeltas[0];
    if (hasCalls && delta?.estimated && cursor) {
      const fromTs = validTime(cursor.cycleMinTs) && cursor.cycleMinTs <= cursor.ts ? cursor.cycleMinTs : cursor.ts;
      if (delta.resetCrossed) {
        const prevCompForSplit = {
          ...cursor,
          frac: comparableFraction(cursor.frac),
          cycleMinFrac: validFraction(cursor.cycleMinFrac)
            ? Math.min(comparableFraction(cursor.frac), comparableFraction(cursor.cycleMinFrac))
            : comparableFraction(cursor.frac),
          cycleMinTs: fromTs
        };
        const cycleInfo = classifyCycleReset(prevCompForSplit, sample.sampledAtMs, comparableFraction(sample.remainingFraction), sample.resetAtMs);
        const resetBoundaryTs = resolveResetBoundaryMs(prevCompForSplit, sample, cycleInfo, sample.sampledAtMs);
        const preWeights = resetBoundaryTs > fromTs ? readWeights(db, sample, fromTs, resetBoundaryTs, opts) : [];
        const postWeights = sample.sampledAtMs > resetBoundaryTs ? readWeights(db, sample, resetBoundaryTs, sample.sampledAtMs, opts) : [];
        if (preWeights.length || postWeights.length) {
          change = computeSnapshotTransition({ ...transition, preResetCallWeights: preWeights, postResetCallWeights: postWeights });
        }
      } else {
        const weights = readWeights(db, sample, fromTs, sample.sampledAtMs, opts);
        if (weights.length) change = computeSnapshotTransition({ ...transition, callWeightsBySlot: weights });
      }
    }
    const b = change.boundaryRecord;
    if (!b) continue;
    if (!firstDayYmd || b.dayYmd < firstDayYmd) firstDayYmd = b.dayYmd;
    const isCurrent = d => d.dayYmd === b.dayYmd && d.slotIdx === b.slotIdx;
    const deltas = change.slotDeltas.slice();
    if (!deltas.some(isCurrent)) deltas.push({ dayYmd: b.dayYmd, slotIdx: b.slotIdx, deltaPp: 0 });
    const prevPrecision = Number.isInteger(cursor?.cycleMinPrecisionDecimals)
      ? cursor.cycleMinPrecisionDecimals
      : cursor?.precisionDecimals;
    for (const d of deltas) {
      const current = isCurrent(d);
      const ts = current ? b.ts : null;
      const fraction = current ? b.frac : null;
      const precision = cursor && d.deltaPp > 0 && !d.resetCrossed && Number.isInteger(prevPrecision)
        ? Math.min(prevPrecision, b.precisionDecimals) : b.precisionDecimals;
      const slotId = `${d.dayYmd}/${d.slotIdx}`;
      const existing = slotsMap.get(slotId);
      if (!existing) {
        slotsMap.set(slotId, {
          account_scope_key: scope,
          pool_key: poolKey,
          window_key: windowKey,
          day_ymd: d.dayYmd,
          slot_idx: d.slotIdx,
          consumed_pp: roundPp(d.deltaPp),
          sample_count: Number(current),
          start_fraction: fraction,
          end_fraction: fraction,
          min_precision_decimals: precision,
          estimated: d.estimated ? 1 : 0,
          reset_crossed: d.resetCrossed ? 1 : 0,
          first_ts_ms: ts,
          last_ts_ms: ts,
          updated_at_ms: b.ts
        });
      } else {
        existing.consumed_pp = roundPp(existing.consumed_pp + d.deltaPp);
        existing.sample_count += Number(current);
        if (existing.start_fraction == null && fraction != null) existing.start_fraction = fraction;
        if (fraction != null) existing.end_fraction = fraction;
        existing.min_precision_decimals = Math.min(existing.min_precision_decimals, precision);
        existing.estimated = Math.max(existing.estimated, d.estimated ? 1 : 0);
        existing.reset_crossed = Math.max(existing.reset_crossed, d.resetCrossed ? 1 : 0);
        if (existing.first_ts_ms == null && ts != null) existing.first_ts_ms = ts;
        if (ts != null) existing.last_ts_ms = ts;
        existing.updated_at_ms = b.ts;
      }
    }
    cursor = change.nextCursor;
  }
  const slots = Array.from(slotsMap.values()).sort((a, b) => compareSlotKey(a.day_ymd, a.slot_idx, b.day_ymd, b.slot_idx));
  return { cursor, slots, firstDayYmd };
}

function rewriteReplayedKey(db, sql, scope, poolKey, windowKey, replayed) {
  if (!replayed?.firstDayYmd) return;
  db.prepare(`DELETE FROM quota_slot_ledger
    WHERE account_scope_key=? AND pool_key=? AND window_key=? AND (sample_count > 0 OR day_ymd >= ?)`)
    .run(scope, poolKey, windowKey, replayed.firstDayYmd);
  db.prepare(`DELETE FROM quota_ledger_cursors
    WHERE account_scope_key=? AND pool_key=? AND window_key=?`)
    .run(scope, poolKey, windowKey);
  for (const s of replayed.slots) {
    sql.slot.run(
      s.account_scope_key, s.pool_key, s.window_key, s.day_ymd, s.slot_idx,
      s.consumed_pp, s.sample_count, s.start_fraction, s.end_fraction,
      s.min_precision_decimals, s.estimated, s.reset_crossed,
      s.first_ts_ms, s.last_ts_ms, s.updated_at_ms
    );
  }
  if (replayed.cursor) {
    const c = replayed.cursor;
    sql.cursor.run(
      scope, poolKey, windowKey, c.ts, c.frac, c.resetAtMs, c.precisionDecimals,
      c.cycleMinFrac, c.cycleMinTs, c.cycleMinPrecisionDecimals
    );
  }
}

function ensureQuotaLedgerAccountingV3(db, sql, opts, targetSamples = []) {
  if (!hasAccountingV3(db)) {
    const pairs = db.prepare(`SELECT DISTINCT account_scope_key, pool_key, window_key
      FROM quota_boundary_snapshots WHERE source=?`).all(SOURCE);
    for (const row of pairs) {
      const scope = String(row.account_scope_key || '').trim().toLowerCase();
      const poolKey = row.pool_key;
      const windowKey = row.window_key;
      if (!validAccount(scope) || !validPool(poolKey) || !WINDOWS.includes(windowKey)) continue;
      const replayed = replayRawSnapshotsForKey(db, scope, poolKey, windowKey, opts);
      rewriteReplayedKey(db, sql, scope, poolKey, windowKey, replayed);
    }
    const stampMeta = db.prepare('INSERT OR REPLACE INTO ledger_meta (key,value) VALUES (?,?)');
    stampMeta.run(ACCOUNTING_V2_META_KEY, '1');
    stampMeta.run(ACCOUNTING_V3_META_KEY, '1');
    stampAccountingV3Watermark(db);
    return;
  }

  const watermarkMs = readAccountingV3WatermarkMs(db);
  const candidates = [];
  for (const s of (Array.isArray(targetSamples) ? targetSamples : [])) {
    if (s) candidates.push({ scope: s.accountScopeKey, poolKey: s.poolKey, windowKey: s.windowKey });
  }
  if (watermarkMs !== null) {
    const dirtyKeys = db.prepare(`SELECT DISTINCT account_scope_key, pool_key, window_key
      FROM quota_slot_ledger WHERE updated_at_ms > ?`).all(watermarkMs);
    for (const row of dirtyKeys) {
      candidates.push({
        scope: String(row.account_scope_key || '').trim().toLowerCase(),
        poolKey: row.pool_key,
        windowKey: row.window_key
      });
    }
  }
  const seen = new Set();
  for (const c of candidates) {
    if (!validAccount(c.scope) || !validPool(c.poolKey) || !WINDOWS.includes(c.windowKey)) continue;
    const keyId = `${c.scope}|${c.poolKey}|${c.windowKey}`;
    if (seen.has(keyId)) continue;
    seen.add(keyId);
    const persisted = db.prepare(`SELECT * FROM quota_slot_ledger
      WHERE account_scope_key=? AND pool_key=? AND window_key=?`).all(c.scope, c.poolKey, c.windowKey);
    if (persisted.length > 0 && !shouldAuditPersistedRows(persisted, watermarkMs, c.windowKey)) continue;
    const replayed = replayRawSnapshotsForKey(db, c.scope, c.poolKey, c.windowKey, opts);
    if (hasSlotLedgerDrift(persisted, replayed.slots, replayed.firstDayYmd)) {
      rewriteReplayedKey(db, sql, c.scope, c.poolKey, c.windowKey, replayed);
    }
  }
}

function recordTransition(db, sql, sample, opts) {
  const key = [sample.accountScopeKey, sample.poolKey, sample.windowKey];
  const prev = sql.previous.get(...key);
  const tzOffsetMinutes = opts.tzOffsetMinutes;
  const transition = { prevCursor: prev, nextSample: sample, tzOffsetMinutes };
  let change = computeSnapshotTransition(transition);
  const delta = change.slotDeltas[0];
  if (delta?.estimated && prev) {
    const fromTs = validTime(prev.cycleMinTs) && prev.cycleMinTs <= prev.ts ? prev.cycleMinTs : prev.ts;
    if (delta.resetCrossed) {
      const prevCompForSplit = {
        ...prev,
        frac: comparableFraction(prev.frac),
        cycleMinFrac: validFraction(prev.cycleMinFrac)
          ? Math.min(comparableFraction(prev.frac), comparableFraction(prev.cycleMinFrac))
          : comparableFraction(prev.frac),
        cycleMinTs: fromTs
      };
      const cycleInfo = classifyCycleReset(prevCompForSplit, sample.sampledAtMs, comparableFraction(sample.remainingFraction), sample.resetAtMs);
      const resetBoundaryTs = resolveResetBoundaryMs(prevCompForSplit, sample, cycleInfo, sample.sampledAtMs);
      const preWeights = resetBoundaryTs > fromTs ? readWeights(db, sample, fromTs, resetBoundaryTs, opts) : [];
      const postWeights = sample.sampledAtMs > resetBoundaryTs ? readWeights(db, sample, resetBoundaryTs, sample.sampledAtMs, opts) : [];
      if (preWeights.length || postWeights.length) {
        change = computeSnapshotTransition({ ...transition, preResetCallWeights: preWeights, postResetCallWeights: postWeights });
      }
    } else {
      const weights = readWeights(db, sample, fromTs, sample.sampledAtMs, opts);
      if (weights.length) change = computeSnapshotTransition({ ...transition, callWeightsBySlot: weights });
    }
  }
  const b = change.boundaryRecord;
  if (!b) return false;
  const c = change.nextCursor;
  const trigger = ['boundary', 'turn', 'manual', 'cli'].includes(opts.triggerKind) ? opts.triggerKind : 'poll';
  if (trigger !== 'boundary' && prev && prev.frac === b.frac && prev.resetAtMs === b.resetAtMs && !delta) {
    const raw = sql.lastRaw.get(...key);
    if (raw && raw.day_ymd === b.dayYmd && raw.slot_idx === b.slotIdx && b.ts - raw.sampled_at_ms < 300000) {
      sql.cursor.run(...key, c.ts, c.frac, c.resetAtMs, c.precisionDecimals, c.cycleMinFrac, c.cycleMinTs, c.cycleMinPrecisionDecimals);
      sql.touch.run(b.ts, b.ts, ...key, b.dayYmd, b.slotIdx);
      return true;
    }
  }
  sql.snapshot.run(...key, b.dayYmd, b.slotIdx, trigger, b.ts, b.frac, b.precisionDecimals, b.resetAtMs, SOURCE);
  const isCurrent = d => d.dayYmd === b.dayYmd && d.slotIdx === b.slotIdx;
  const deltas = change.slotDeltas;
  if (!deltas.some(isCurrent)) deltas.push({ dayYmd: b.dayYmd, slotIdx: b.slotIdx, deltaPp: 0 });
  const prevPrecision = Number.isInteger(prev?.cycleMinPrecisionDecimals) ? prev.cycleMinPrecisionDecimals : prev?.precisionDecimals;
  for (const d of deltas) {
    const current = isCurrent(d);
    const ts = current ? b.ts : null;
    const fraction = current ? b.frac : null;
    const precision = prev && d.deltaPp > 0 && !d.resetCrossed && Number.isInteger(prevPrecision)
      ? Math.min(prevPrecision, b.precisionDecimals) : b.precisionDecimals;
    sql.slot.run(...key, d.dayYmd, d.slotIdx, d.deltaPp, Number(current), fraction, fraction,
      precision, d.estimated ? 1 : 0, d.resetCrossed ? 1 : 0, ts, ts, b.ts);
  }
  sql.cursor.run(...key, c.ts, c.frac, c.resetAtMs, c.precisionDecimals, c.cycleMinFrac, c.cycleMinTs, c.cycleMinPrecisionDecimals);
  return true;
}

function ingestHostQuotaSnapshotToLedger(normalizedSnap, opts = {}) {
  const samples = samplesFrom(normalizedSnap);
  opts = withModelFilter(opts);
  if (!samples.length) return { ok: false, accepted: 0, reason: 'no_authoritative_samples' };
  try {
    return storage.withPricingDatabaseSync(ledgerPath(opts), false, db => {
      const sql = statements(db);
      ensureQuotaLedgerAccountingV3(db, sql, opts, samples);
      backfillDailyUsage(db, sql, opts);
      let accepted = 0;
      for (const sample of samples) {
        if (recordTransition(db, sql, sample, opts)) accepted++;
      }
      stampAccountingV3Watermark(db);
      return { ok: true, accepted };
    });
  } catch {
    return { ok: false, accepted: 0, reason: 'ledger_write_failed' };
  }
}

function querySlotRowsWithV2Fallback(db, scope, poolKey, windowKey, startDayYmd, endDayYmd, opts) {
  const isV3 = hasAccountingV3(db);
  const rawTableExists = Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_boundary_snapshots'").get());
  const dbRows = poolKey != null
    ? db.prepare(`SELECT * FROM quota_slot_ledger
        WHERE account_scope_key=? AND pool_key=? AND window_key=? AND day_ymd BETWEEN ? AND ?
        ORDER BY day_ymd,slot_idx`).all(scope, poolKey, windowKey, startDayYmd, endDayYmd)
    : db.prepare(`SELECT * FROM quota_slot_ledger
        WHERE account_scope_key=? AND window_key=? AND day_ymd BETWEEN ? AND ?
        ORDER BY day_ymd,slot_idx`).all(scope, windowKey, startDayYmd, endDayYmd);
  if (!rawTableExists) return dbRows;

  const replayedPools = new Map();
  const replayedRows = [];
  if (!isV3) {
    const poolRows = poolKey != null
      ? db.prepare(`SELECT DISTINCT pool_key FROM quota_boundary_snapshots
          WHERE account_scope_key=? AND pool_key=? AND window_key=? AND source=?`).all(scope, poolKey, windowKey, SOURCE)
      : db.prepare(`SELECT DISTINCT pool_key FROM quota_boundary_snapshots
          WHERE account_scope_key=? AND window_key=? AND source=?`).all(scope, windowKey, SOURCE);
    for (const pr of poolRows) {
      if (!validPool(pr.pool_key)) continue;
      const rep = replayRawSnapshotsForKey(db, scope, pr.pool_key, windowKey, opts);
      if (!rep.firstDayYmd) continue;
      replayedPools.set(pr.pool_key, rep.firstDayYmd);
      for (const s of rep.slots) {
        if (s.day_ymd >= startDayYmd && s.day_ymd <= endDayYmd) replayedRows.push(s);
      }
    }
  } else {

    const watermarkMs = readAccountingV3WatermarkMs(db);
    const rowsByPool = new Map();
    for (const row of dbRows) {
      if (!rowsByPool.has(row.pool_key)) rowsByPool.set(row.pool_key, []);
      rowsByPool.get(row.pool_key).push(row);
    }
    const snapPools = poolKey != null
      ? db.prepare(`SELECT DISTINCT pool_key FROM quota_boundary_snapshots
          WHERE account_scope_key=? AND pool_key=? AND window_key=? AND source=? AND day_ymd BETWEEN ? AND ?`).all(scope, poolKey, windowKey, SOURCE, startDayYmd, endDayYmd)
      : db.prepare(`SELECT DISTINCT pool_key FROM quota_boundary_snapshots
          WHERE account_scope_key=? AND window_key=? AND source=? AND day_ymd BETWEEN ? AND ?`).all(scope, windowKey, SOURCE, startDayYmd, endDayYmd);
    for (const sp of snapPools) {
      if (validPool(sp.pool_key) && !rowsByPool.has(sp.pool_key)) rowsByPool.set(sp.pool_key, []);
    }
    for (const [pk, pRows] of rowsByPool.entries()) {
      if (!validPool(pk)) continue;
      if (pRows.length > 0 && !shouldAuditPersistedRows(pRows, watermarkMs, windowKey)) continue;
      const fullPersisted = db.prepare(`SELECT * FROM quota_slot_ledger
        WHERE account_scope_key=? AND pool_key=? AND window_key=?`).all(scope, pk, windowKey);
      const rep = replayRawSnapshotsForKey(db, scope, pk, windowKey, opts);
      if (!rep.firstDayYmd || !hasSlotLedgerDrift(fullPersisted, rep.slots, rep.firstDayYmd)) continue;
      replayedPools.set(pk, rep.firstDayYmd);
      for (const s of rep.slots) {
        if (s.day_ymd >= startDayYmd && s.day_ymd <= endDayYmd) replayedRows.push(s);
      }
    }
  }
  if (!replayedPools.size) return dbRows;
  const kept = dbRows.filter(row => {
    const firstDay = replayedPools.get(row.pool_key);
    if (!firstDay) return true;
    return row.sample_count === 0 && row.day_ymd < firstDay;
  });
  return [...kept, ...replayedRows].sort((a, b) =>
    compareSlotKey(a.day_ymd, a.slot_idx, b.day_ymd, b.slot_idx)
    || a.pool_key.localeCompare(b.pool_key)
  );
}

function reconcileDailyUsageStateFromRawSnapshots(state, opts = {}) {
  if (!state || typeof state !== 'object' || !state.accounts || typeof state.accounts !== 'object') {
    return { state, repaired: false };
  }
  if (Number(state.accountingVersion) >= 2) {
    return { state, repaired: false };
  }
  const acctKeys = Object.keys(state.accounts).filter(validAccount);
  if (!acctKeys.length) return { state, repaired: false };
  const tzOffsetMinutes = Number.isFinite(opts.tzOffsetMinutes) ? Number(opts.tzOffsetMinutes) : null;
  const keepDays = Number.isFinite(opts.keepDays) && Number(opts.keepDays) >= 0 ? Math.floor(Number(opts.keepDays)) : 14;
  const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : null;
  const pad2 = n => (n < 10 ? `0${n}` : String(n));
  const dayStartMsWithDelta = (ts, deltaDays = 0) => {
    if (tzOffsetMinutes !== null) {
      const shifted = new Date(ts + tzOffsetMinutes * 60000);
      return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + deltaDays) - tzOffsetMinutes * 60000;
    }
    const d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays).getTime();
  };
  const dayStartMsOf = (ts) => dayStartMsWithDelta(ts, 0);
  const dayKeyOf = (ts) => {
    if (tzOffsetMinutes !== null) {
      const shifted = new Date(ts + tzOffsetMinutes * 60000);
      return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
    }
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const dayStartMsOfKey = (dk) => {
    if (typeof dk !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dk)) return NaN;
    const [y, m, d] = dk.split('-').map(Number);
    if (tzOffsetMinutes !== null) {
      return Date.UTC(y, m - 1, d) - tzOffsetMinutes * 60000;
    }
    return new Date(y, m - 1, d).getTime();
  };
  const cutoffDayStartMs = nowMs !== null ? dayStartMsWithDelta(nowMs, -keepDays) : null;
  const isSurvivingDay = (dk) => {
    const startMs = dayStartMsOfKey(dk);
    if (!Number.isFinite(startMs)) return false;
    return cutoffDayStartMs === null || startMs >= cutoffDayStartMs;
  };
  let repaired = false;
  let nextState = state;
  try {
    const dbRes = storage.withPricingDatabaseSync(ledgerPath(opts), true, db => {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_boundary_snapshots'").get()) return false;
      const cloned = JSON.parse(JSON.stringify(state));
      let anyAccountRepaired = false;
      let anyUnrepairedSurvivingDay = false;
      let anyAlreadyV2Day = false;
      for (const rawKey of acctKeys) {
        const scope = rawKey.trim().toLowerCase();
        const acct = cloned.accounts[rawKey];
        if (!acct || typeof acct !== 'object') continue;
        acct.days = acct.days && typeof acct.days === 'object' ? acct.days : {};
        acct.last = acct.last && typeof acct.last === 'object' ? acct.last : {};

        const existingSurvivingDayKeys = Object.keys(acct.days).filter(isSurvivingDay);
        if (!existingSurvivingDayKeys.length) continue;

        const rows = db.prepare(`SELECT pool_key, window_key, sampled_at_ms, remaining_fraction, reset_at_ms
          FROM quota_boundary_snapshots
          WHERE account_scope_key=? AND source=? AND window_key IN ('5h', 'weekly')
          ORDER BY sampled_at_ms ASC, snapshot_id ASC`).all(scope, SOURCE);
        if (!rows.length) {
          for (const dk of existingSurvivingDayKeys) {
            const existingDay = acct.days[dk];
            if (!existingDay || typeof existingDay !== 'object') continue;
            if (Number(existingDay.accountingVersion) >= 2) anyAlreadyV2Day = true;
            else anyUnrepairedSurvivingDay = true;
          }
          continue;
        }

        const lastByKey = {};
        const dayQuotaByDay = new Map();
        const daySampleTs = new Map();
        const dayFirstTs = new Map();
        const dayLastTs = new Map();
        const dayCurve = new Map();
        const runningDayTot = new Map();

        for (const r of rows) {
          if (!validPool(r.pool_key) || !WINDOWS.includes(r.window_key) || !validTime(r.sampled_at_ms) || !validFraction(r.remaining_fraction)) continue;
          const ts = r.sampled_at_ms;
          const frac = comparableFraction(r.remaining_fraction);
          const dk = dayKeyOf(ts);
          let tsSet = daySampleTs.get(dk);
          if (!tsSet) { tsSet = new Set(); daySampleTs.set(dk, tsSet); }
          tsSet.add(ts);
          if (!dayFirstTs.has(dk) || ts < dayFirstTs.get(dk)) dayFirstTs.set(dk, ts);
          if (!dayLastTs.has(dk) || ts > dayLastTs.get(dk)) dayLastTs.set(dk, ts);
          if (!dayQuotaByDay.has(dk)) dayQuotaByDay.set(dk, {});
          if (!runningDayTot.has(dk)) runningDayTot.set(dk, { q5: 0, q7: 0 });
          const slotKey = `${r.pool_key}|${r.window_key}`;
          const prev = lastByKey[slotKey];
          const curReset = validTime(r.reset_at_ms) ? r.reset_at_ms : null;
          let nextReset = curReset;
          let nextMinFrac = r.remaining_fraction;
          let nextMinTs = ts;
          if (prev && ts > prev.ts) {
            const cycle = classifyCycleReset(prev, ts, frac, curReset);
            const prevFloorRaw = validFraction(prev.cycleMinFrac) ? Math.min(prev.frac, prev.cycleMinFrac) : prev.frac;
            const prevFloor = comparableFraction(prevFloorRaw);
            const prevFloorTs = validTime(prev.cycleMinTs) && prev.cycleMinTs <= prev.ts ? prev.cycleMinTs : prev.ts;
            const unannouncedJump = !cycle.prevReset && frac > prevFloor + UNANNOUNCED_REBOUND_BREAK;
            const isReset = cycle.isReset || unannouncedJump;
            const sameWindow = !isReset && (cycle.prevReset === null || cycle.nextReset === null || cycle.sameKnownReset);
            if (sameWindow) {
              if (nextReset === null && prev.resetAtMs && prev.resetAtMs > ts) nextReset = prev.resetAtMs;
              const drop = prevFloor - frac;
              if (drop > EPSILON) {
                const pp = roundPp(drop * 100);
                const crossesMidnight = dayKeyOf(prevFloorTs) !== dk;
                const dQuota = dayQuotaByDay.get(dk);
                if (!dQuota[r.pool_key]) dQuota[r.pool_key] = {};
                const slot = dQuota[r.pool_key][r.window_key] || { pp: 0, events: 0, estimated: false };
                slot.pp = Number((slot.pp + pp).toFixed(6));
                slot.events += 1;
                slot.estimated = Boolean(crossesMidnight);
                dQuota[r.pool_key][r.window_key] = slot;
                const rt = runningDayTot.get(dk);
                if (r.window_key === '5h') rt.q5 += pp;
                else rt.q7 += pp;
              } else if (frac - prevFloor > UNANNOUNCED_REBOUND_BREAK) {
                nextMinFrac = r.remaining_fraction;
                nextMinTs = ts;
              } else if (frac - prevFloor > EPSILON) {
                nextMinFrac = prevFloorRaw;
                nextMinTs = prevFloorTs;
              } else {
                nextMinFrac = prevFloorRaw;
                nextMinTs = ts;
              }
            }
          }
          lastByKey[slotKey] = {
            ts,
            frac: r.remaining_fraction,
            resetAtMs: nextReset,
            cycleMinFrac: nextMinFrac,
            cycleMinTs: nextMinTs
          };
          const tod = Math.max(0, ts - dayStartMsOf(ts));
          const rt = runningDayTot.get(dk);
          const q5Rounded = Number(rt.q5.toFixed(4));
          const q7Rounded = Number(rt.q7.toFixed(4));
          let curve = dayCurve.get(dk);
          if (!curve) { curve = []; dayCurve.set(dk, curve); }
          const lastPt = curve[curve.length - 1];
          if (lastPt && lastPt.t === tod) {
            lastPt.q5 = q5Rounded;
            lastPt.q7 = q7Rounded;
          } else {
            curve.push({ t: tod, q5: q5Rounded, q7: q7Rounded });
          }
        }

        if (!dayQuotaByDay.size) {
          for (const dk of existingSurvivingDayKeys) {
            const existingDay = acct.days[dk];
            if (!existingDay || typeof existingDay !== 'object') continue;
            if (Number(existingDay.accountingVersion) >= 2) anyAlreadyV2Day = true;
            else anyUnrepairedSurvivingDay = true;
          }
          continue;
        }

        let repairedDaysForAcct = 0;
        for (const dk of existingSurvivingDayKeys) {
          const existingDay = acct.days[dk];
          if (!existingDay || typeof existingDay !== 'object') continue;
          if (Number(existingDay.accountingVersion) >= 2) {
            anyAlreadyV2Day = true;
            continue;
          }
          const quotaObj = dayQuotaByDay.get(dk);
          if (!quotaObj) {
            anyUnrepairedSurvivingDay = true;
            continue;
          }
          const existingCps = Array.isArray(existingDay.checkpoints) ? existingDay.checkpoints : [];

          const rawFirstTs = dayFirstTs.get(dk);
          const rawLastTs = dayLastTs.get(dk);
          const dayStartMs = Number.isFinite(rawLastTs) ? dayStartMsOf(rawLastTs) : null;
          let lastObservedTsForDay = null;
          for (const cp of existingCps) {
            if (!cp || typeof cp !== 'object' || !Number.isFinite(Number(cp.t))) continue;
            if (dayStartMs !== null) {
              const cpTs = dayStartMs + Number(cp.t);
              if (lastObservedTsForDay === null || cpTs > lastObservedTsForDay) lastObservedTsForDay = cpTs;
            }
          }
          for (const lastRec of Object.values(acct.last || {})) {
            const lts = Number(lastRec?.ts);
            if (validTime(lts) && dayKeyOf(lts) === dk) {
              if (lastObservedTsForDay === null || lts > lastObservedTsForDay) lastObservedTsForDay = lts;
            }
          }
          const tailTruncated = Number.isFinite(rawLastTs)
            && lastObservedTsForDay !== null
            && (lastObservedTsForDay - rawLastTs) > 30 * 60000;
          const headTruncated = dayStartMs !== null && Number.isFinite(rawFirstTs) && existingCps.some(cp => (
            cp && typeof cp === 'object'
            && Number.isFinite(Number(cp.t))
            && (dayStartMs + Number(cp.t)) < (rawFirstTs - 30 * 60000)
            && ((Number(cp.q5) || 0) > 0 || (Number(cp.q7) || 0) > 0)
          ));
          if (tailTruncated || headTruncated) {
            anyUnrepairedSurvivingDay = true;
            continue;
          }
          let anyEst = false;
          for (const wins of Object.values(quotaObj)) {
            for (const s of Object.values(wins)) {
              if (s && s.estimated) { anyEst = true; break; }
            }
            if (anyEst) break;
          }
          const curve = dayCurve.get(dk) || [];
          const nextCps = existingCps.map(cp => {
            if (!cp || typeof cp !== 'object' || !Number.isFinite(Number(cp.t))) return cp;
            const t = Math.round(Number(cp.t));
            let lo = 0;
            let hi = curve.length;
            while (lo < hi) {
              const mid = (lo + hi) >>> 1;
              if (curve[mid].t <= t) lo = mid + 1;
              else hi = mid;
            }
            const pt = lo > 0 ? curve[lo - 1] : null;
            return {
              t,
              tokens: cp.tokens != null && Number.isFinite(Number(cp.tokens)) ? Number(cp.tokens) : null,
              q5: pt ? pt.q5 : (cp.q5 === 0 ? 0 : null),
              q7: pt ? pt.q7 : (cp.q7 === 0 ? 0 : null)
            };
          });
          const firstTs = dayFirstTs.get(dk);
          const uniqueDaySamples = daySampleTs.get(dk)?.size || 0;
          acct.days[dk] = {
            quota: quotaObj,
            estimated: anyEst,
            samples: Math.max(Number(existingDay.samples) || 0, uniqueDaySamples),
            ...(Number.isFinite(firstTs) ? { firstTs: Number.isFinite(existingDay.firstTs) ? Math.min(existingDay.firstTs, firstTs) : firstTs } : {}),
            checkpoints: nextCps,
            accountingVersion: 2
          };
          repairedDaysForAcct += 1;
        }

        if (repairedDaysForAcct > 0) {
          for (const [slotKey, rec] of Object.entries(lastByKey)) {
            const curLast = acct.last[slotKey];
            if (!curLast || rec.ts >= Number(curLast.ts || 0)) {
              acct.last[slotKey] = {
                ts: rec.ts,
                frac: rec.frac,
                resetAtMs: rec.resetAtMs,
                minFrac: rec.cycleMinFrac,
                minTs: rec.cycleMinTs
              };
            } else if (curLast && curLast.resetAtMs && rec.resetAtMs && Math.abs(curLast.resetAtMs - rec.resetAtMs) <= RESET_JITTER_TOLERANCE_MS) {
              const curMin = validFraction(curLast.minFrac) ? Math.min(curLast.frac, curLast.minFrac) : curLast.frac;
              const gap = comparableFraction(curMin) - comparableFraction(rec.cycleMinFrac);
              if (gap > EPSILON && gap <= UNANNOUNCED_REBOUND_BREAK) {
                acct.last[slotKey] = {
                  ...curLast,
                  minFrac: rec.cycleMinFrac,
                  ...(validTime(rec.cycleMinTs) && rec.cycleMinTs <= Number(curLast.ts || 0) ? { minTs: rec.cycleMinTs } : {})
                };
              }
            }
          }
          anyAccountRepaired = true;
        }
      }
      if (anyAccountRepaired) {
        if (!anyUnrepairedSurvivingDay) cloned.accountingVersion = 2;
        nextState = cloned;
        return true;
      }
      if (anyAlreadyV2Day && !anyUnrepairedSurvivingDay) {
        cloned.accountingVersion = 2;
        nextState = cloned;
        return true;
      }
      return false;
    });
    repaired = dbRes === true;
  } catch {
    return { state, repaired: false };
  }
  return { state: nextState, repaired };
}

function validDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const t = Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function emptyDay() {
  return {
    totalPp: 0, estimated: false, resetCrossed: false, precisionDecimals: null,
    slots: Array.from({ length: 4 }, (_, slotIdx) => ({ slotIdx, pp: 0, estimated: false, resetCrossed: false, samples: 0 })),
    subagentTokenSharePct: null
  };
}

const RAW_TIMELINE_MAX_POINTS = 1500;

function compactRawTimelinePoints(points, maxPoints = RAW_TIMELINE_MAX_POINTS) {
  if (points.length <= maxPoints) {
    return points.map(({ ts, pct, resetAtMs }) => ({ ts, pct, resetAtMs }));
  }
  const out = [];
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (j + 1 < points.length) {
      const cur = points[j];
      const nxt = points[j + 1];
      const sameReset = (cur.resetAtMs == null && nxt.resetAtMs == null)
        || (cur.resetAtMs != null && nxt.resetAtMs != null && Math.abs(cur.resetAtMs - nxt.resetAtMs) <= RESET_JITTER_TOLERANCE_MS);
      if (!nxt._reset && sameReset && nxt.pct === cur.pct) {
        j += 1;
      } else {
        break;
      }
    }
    out.push({ ts: points[i].ts, pct: points[i].pct, resetAtMs: points[i].resetAtMs });
    if (j > i) {
      out.push({ ts: points[j].ts, pct: points[j].pct, resetAtMs: points[j].resetAtMs });
    }
    i = j + 1;
  }
  return out;
}

function buildRawTimelineByWindow(db, scope, poolKeyFilter, startMs, endMs) {
  const result = { weekly: {}, '5h': {} };
  if (!db || !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_boundary_snapshots'").get()) {
    return result;
  }
  const rows = poolKeyFilter != null
    ? db.prepare(`SELECT pool_key, window_key, sampled_at_ms, remaining_fraction, precision_decimals, reset_at_ms
        FROM quota_boundary_snapshots
        WHERE account_scope_key=? AND pool_key=? AND sampled_at_ms >= ? AND sampled_at_ms <= ? AND source=?
        ORDER BY sampled_at_ms ASC, snapshot_id ASC`).all(scope, poolKeyFilter, startMs, endMs, SOURCE)
    : db.prepare(`SELECT pool_key, window_key, sampled_at_ms, remaining_fraction, precision_decimals, reset_at_ms
        FROM quota_boundary_snapshots
        WHERE account_scope_key=? AND sampled_at_ms >= ? AND sampled_at_ms <= ? AND source=?
        ORDER BY sampled_at_ms ASC, snapshot_id ASC`).all(scope, startMs, endMs, SOURCE);
  if (!rows.length) return result;

  const grouped = new Map();
  for (const r of rows) {
    if (!validPool(r.pool_key) || !WINDOWS.includes(r.window_key)) continue;
    if (!validTime(r.sampled_at_ms) || !validFraction(r.remaining_fraction)) continue;
    const key = `${r.window_key}|${r.pool_key}`;
    let list = grouped.get(key);
    if (!list) {
      list = [];
      grouped.set(key, list);
    }
    list.push(r);
  }

  for (const [key, list] of grouped.entries()) {
    const sep = key.indexOf('|');
    const windowKey = key.slice(0, sep);
    const poolKey = key.slice(sep + 1);
    const winSpanMs = WINDOW_RANGE_DURATION_MS[windowKey] || (7 * 86400000);
    let cursor = null;
    const points = [];
    const verifiedResets = [];

    for (let idx = 0; idx < list.length; idx++) {
      const r = list[idx];
      const ts = r.sampled_at_ms;
      const rawFrac = r.remaining_fraction;
      const fComp = comparableFraction(rawFrac);
      const pct = roundPp(rawFrac * 100);
      const curReset = validTime(r.reset_at_ms) ? r.reset_at_ms : null;

      if (cursor) {
        if (ts < cursor.ts) continue;
        if (ts === cursor.ts && Math.abs(fComp - comparableFraction(cursor.frac)) <= EPSILON) continue;
        const prevFloorRaw = validFraction(cursor.cycleMinFrac) ? Math.min(cursor.frac, cursor.cycleMinFrac) : cursor.frac;
        const prevFloor = comparableFraction(prevFloorRaw);
        const cycle = classifyCycleReset(cursor, ts, fComp, curReset);
        if (cycle.regressed) continue;

        if (cycle.isReset && fComp < 1 - EPSILON && (fComp <= EPSILON || fComp <= prevFloor + EPSILON)) {
          let followedByFullLanding = false;
          for (let j = idx + 1; j < list.length; j++) {
            const nxt = list[j];
            if (nxt.sampled_at_ms - ts > RESET_TRANSIENT_ZERO_WINDOW_MS) break;
            const sameNewReset = !curReset || !validTime(nxt.reset_at_ms)
              || Math.abs(nxt.reset_at_ms - curReset) <= RESET_JITTER_TOLERANCE_MS;
            if (sameNewReset && validFraction(nxt.remaining_fraction) && comparableFraction(nxt.remaining_fraction) >= 0.98) {
              followedByFullLanding = true;
              break;
            }
          }
          if (followedByFullLanding) continue;
        }

        const unannouncedJump = Boolean(!cycle.prevReset && fComp > prevFloor + UNANNOUNCED_REBOUND_BREAK);
        const isReset = Boolean(cycle.isReset || unannouncedJump);

        if (isReset) {
          const expired = cycle.expired;
          const resetElapsedMs = expired && cycle.prevReset
            ? Math.max(0, ts - cycle.prevReset)
            : Math.max(0, ts - cursor.ts);
          const transientResetZero = fComp <= EPSILON
            && prevFloor > UNANNOUNCED_REBOUND_BREAK
            && resetElapsedMs <= RESET_TRANSIENT_ZERO_WINDOW_MS;
          const stalePreResetBalance = cycle.advanced
            && resetElapsedMs <= RESET_STALE_BALANCE_WINDOW_MS
            && prevFloor < 1 - EPSILON
            && fComp <= prevFloor + EPSILON;
          if (transientResetZero || stalePreResetBalance) continue;

          let resetAt = ts;
          if (cycle.prevReset && cycle.prevReset >= cursor.ts && cycle.prevReset <= ts) {
            resetAt = cycle.prevReset;
          } else if (curReset && (curReset - winSpanMs) >= cursor.ts && (curReset - winSpanMs) <= ts) {
            resetAt = curReset - winSpanMs;
          } else if (cycle.prevReset && cycle.prevReset <= ts) {
            resetAt = cycle.prevReset;
          }
          verifiedResets.push({
            resetAtMs: resetAt,
            prevPct: roundPp(cursor.frac * 100),
            nextPct: pct,
            nextResetAtMs: curReset
          });
          cursor = {
            ts,
            frac: rawFrac,
            resetAtMs: curReset,
            cycleMinFrac: rawFrac,
            cycleMinTs: ts
          };
          points.push({ ts, pct, resetAtMs: cursor.resetAtMs, _reset: true });
        } else {
          const nextReset = curReset || (cursor.resetAtMs > ts ? cursor.resetAtMs : null);
          let nextMinFrac = rawFrac;
          let nextMinTs = ts;
          if (fComp > prevFloor + EPSILON) {
            if (fComp - prevFloor <= UNANNOUNCED_REBOUND_BREAK) {
              nextMinFrac = prevFloorRaw;
              nextMinTs = cursor.cycleMinTs;
            }
          } else if (Math.abs(fComp - prevFloor) <= EPSILON) {
            nextMinFrac = prevFloorRaw;
          }
          cursor = {
            ts,
            frac: rawFrac,
            resetAtMs: nextReset,
            cycleMinFrac: nextMinFrac,
            cycleMinTs: nextMinTs
          };
          points.push({ ts, pct, resetAtMs: cursor.resetAtMs, _reset: false });
        }
      } else {
        cursor = {
          ts,
          frac: rawFrac,
          resetAtMs: curReset,
          cycleMinFrac: rawFrac,
          cycleMinTs: ts
        };
        points.push({ ts, pct, resetAtMs: cursor.resetAtMs, _reset: false });
      }
    }

    if (!points.length) continue;
    const snapshots = compactRawTimelinePoints(points, RAW_TIMELINE_MAX_POINTS);
    result[windowKey][poolKey] = {
      firstObservedAtMs: snapshots[0].ts,
      lastObservedAtMs: snapshots[snapshots.length - 1].ts,
      snapshots,
      verifiedResets
    };
  }
  return result;
}

function queryQuotaPeriodSummary(opts = {}) {
  opts = withModelFilter(opts);
  const { accountScopeKey, poolKey, windowKey = 'weekly', startDayYmd, endDayYmd } = opts;
  if (!validAccount(accountScopeKey) || !WINDOWS.includes(windowKey) || (poolKey != null && !validPool(poolKey))
      || !validDay(startDayYmd) || !validDay(endDayYmd) || startDayYmd > endDayYmd) {
    return { ok: false, reason: 'invalid_query' };
  }
  const scope = accountScopeKey.toLowerCase();
  const tokenSource = ['cli', 'desktop'].includes(opts.tokenSource) ? opts.tokenSource : 'all';
  const out = {
    ok: true,
    accountScopeKey: scope,
    windowKey,
    pools: [],
    byPool: {},
    rawTimelineByWindow: { weekly: {}, '5h': {} },
    tokenSlots: {},
    tokenSource
  };
  const rangeStartMs = startOfDay(startDayYmd, opts.tzOffsetMinutes);
  const rangeEndMs = startOfDay(endDayYmd, opts.tzOffsetMinutes, 1) - 1;
  try {
    const result = storage.withPricingDatabaseSync(ledgerPath(opts), true, db => {
      out.rawTimelineByWindow = buildRawTimelineByWindow(db, scope, poolKey ?? null, rangeStartMs, rangeEndMs);
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_slot_ledger'").get()) {
        if (opts.includeTokenSlots !== false && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='calls'").get()) {
          addCallBreakdown(db, opts, out);
        }
        return out;
      }
      const rows = querySlotRowsWithV2Fallback(db, scope, poolKey, windowKey, startDayYmd, endDayYmd, opts);
      for (const row of rows) {
        const k = row.pool_key;
        if (!validPool(k) || !validDay(row.day_ymd) || ![0, 1, 2, 3].includes(row.slot_idx)) continue;
        if (!out.byPool[k]) {
          out.byPool[k] = { dailyMap: {}, recentSnapshots: [] };
          out.pools.push(k);
        }
        const day = out.byPool[k].dailyMap[row.day_ymd] ||= emptyDay();
        const slot = day.slots[row.slot_idx];
        slot.pp = row.consumed_pp;
        slot.samples = row.sample_count;
        slot.estimated = Boolean(row.estimated);
        slot.resetCrossed = Boolean(row.reset_crossed);
        if (row.sample_count > 0) {
          const snaps = out.byPool[k].recentSnapshots;
          if (Number.isFinite(row.first_ts_ms) && row.first_ts_ms > 0
              && Number.isFinite(row.start_fraction) && row.start_fraction >= 0 && row.start_fraction <= 1) {
            snaps.push({ ts: row.first_ts_ms, remainingPct: roundPp(row.start_fraction * 100) });
          }
          if (Number.isFinite(row.last_ts_ms) && row.last_ts_ms > 0 && row.last_ts_ms !== row.first_ts_ms
              && Number.isFinite(row.end_fraction) && row.end_fraction >= 0 && row.end_fraction <= 1) {
            snaps.push({ ts: row.last_ts_ms, remainingPct: roundPp(row.end_fraction * 100) });
          }
        }
        day.totalPp = roundPp(day.totalPp + slot.pp);
        day.estimated ||= slot.estimated;
        day.resetCrossed ||= slot.resetCrossed;
        day.precisionDecimals = Math.min(day.precisionDecimals ?? 10, row.min_precision_decimals);
      }
      for (const k of out.pools) {
        const snaps = out.byPool[k]?.recentSnapshots;
        if (Array.isArray(snaps) && snaps.length) {
          let needsSort = false;
          for (let i = 1; i < snaps.length; i++) {
            if (snaps[i].ts < snaps[i - 1].ts) {
              needsSort = true;
              break;
            }
          }
          if (needsSort) snaps.sort((a, b) => a.ts - b.ts);
          if (snaps.length > 240) out.byPool[k].recentSnapshots = snaps.slice(-240);
        }
      }
      if (opts.includeTokenSlots !== false || opts.includeSubagentSplit !== false) addCallBreakdown(db, opts, out);
      return out;
    });
    if (result.reason !== 'no_ledger') return result;
    if (opts.includeTokenSlots !== false) addCallBreakdown(null, opts, out);
    return out;
  } catch {
    return { ok: false, reason: 'ledger_read_failed' };
  }
}

function scheduleNextBoundaryTimer({
  granularity = '6h', onBoundaryDue, nowFn = Date.now, tzOffsetMinutes = null,
  setTimer = setTimeout, clearTimer = clearTimeout, powerMonitor, onError = () => {}
}) {
  const BOUNDARY_SETTLE_DELAY_MS = 5000;
  let timer = null;
  let disposed = false;
  let expected = null;
  let lastTriggeredDay = null;
  let lastTriggeredSlotIdx = -1;

  function boundary(now) {
    return resolveLocalDayAndSlot(now, tzOffsetMinutes);
  }
  function isNewerSlot(slot) {
    if (lastTriggeredDay === null) return true;
    return compareSlotKey(slot.dayYmd, slot.slotIdx, lastTriggeredDay, lastTriggeredSlotIdx) > 0;
  }
  function reschedule() {
    if (disposed) return;
    if (timer !== null) clearTimer(timer);
    const now = nowFn();
    const slot = boundary(now);
    const slotTargetMs = slot.slotStartMs + BOUNDARY_SETTLE_DELAY_MS;
    if (
      expected !== null
      && expected <= slotTargetMs
      && now >= slot.slotStartMs
      && now < slotTargetMs
      && isNewerSlot(slot)
    ) {
      expected = slotTargetMs;
      timer = setTimer(check, Math.max(1, expected - now));
      timer?.unref?.();
      return;
    }
    expected = (granularity === 'daily' ? startOfDay(slot.dayYmd, tzOffsetMinutes, 1) : slot.slotEndMs) + BOUNDARY_SETTLE_DELAY_MS;
    timer = setTimer(check, Math.max(1, expected - now));
    timer?.unref?.();
  }
  function check() {
    if (disposed) return;
    const now = nowFn();
    const due = expected !== null && now >= expected;
    let dueSlot = null;
    if (due) {
      const candidate = boundary(now);
      if (isNewerSlot(candidate)) {
        lastTriggeredDay = candidate.dayYmd;
        lastTriggeredSlotIdx = candidate.slotIdx;
        dueSlot = candidate;
      }
    }
    reschedule();
    if (dueSlot) {
      try {
        const daily = (typeof granularity === 'function' ? granularity() : granularity) === 'daily';
        if (!daily || dueSlot.slotIdx === 0) Promise.resolve(onBoundaryDue(dueSlot)).catch(onError);
      } catch (error) { onError(error); }
    }
  }
  powerMonitor?.on?.('resume', check);
  reschedule();
  return {
    check, reschedule,
    dispose() {
      disposed = true;
      if (timer !== null) clearTimer(timer);
      powerMonitor?.removeListener?.('resume', check);
    }
  };
}
