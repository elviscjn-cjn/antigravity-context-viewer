'use strict';

// Use local wall-clock boundaries. Adding six elapsed hours would move the
// boundaries on spring-forward and fall-back days. Offsets are east of UTC.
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
  return { dayYmd, slotIdx, slotStartMs: start(slotIdx), slotEndMs: start(slotIdx + 1) };
}

module.exports = {
  claimBoundary,
  scheduleNextBoundaryTimer,
  exportQuotaLedgerJson,
  getCallTokenBreakdown,
  isSubagentCall,
  classifyLedgerCallQuotaPoolKey,
  ingestHostQuotaSnapshotToLedger,
  queryQuotaPeriodSummary,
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

/**
 * 按时间窗口裁剪样本：在已排序或经单调性校验命中的样本数组上走 O(log N) 二分查找下界/上界，
 * 跳过远早于查询起点的陈旧记录；乱序样本安全回退线性扫描，保证与全表扫描结果精确等价。
 */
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

/**
 * 大时间窗（5H / 7D / 30D / 自定义区间）账本样本二分索引查询与分账号/分池聚合
 */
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
  // Kahan 补偿求和：在万级样本累加中消除二进制浮点漂移且无每步 toFixed 字符串开销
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
const roundPp = value => Number(value.toFixed(10));
const validFraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
const validTime = n => Number.isSafeInteger(n) && n > 0 && n < 8640000000000000;

// Some hosts serialize whole percentages as float32. Normalize only those
// exact representations for comparisons. Preserve all raw samples on disk.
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
  // 大列表在单调排序时走二分下界跳过远早于起点的槽位，避免线性全表扫描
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

function computeSnapshotTransition({ prevCursor: prev = null, nextSample: sample, callWeightsBySlot = [], tzOffsetMinutes = null }) {
  const ts = sample?.sampledAtMs ?? sample?.ts;
  const raw = sample?.remainingFraction ?? sample?.frac;
  const dimensions = ['accountScopeKey', 'poolKey', 'windowKey'];
  if (sample?.source !== SOURCE || sample.isFresh === false || !validTime(ts) || !validFraction(raw)
      || (prev && (ts <= prev.ts || !validTime(prev.ts) || !validFraction(prev.frac)
        || dimensions.some(k => prev[k] && prev[k] !== sample[k])))) {
    return { nextCursor: prev, slotDeltas: [], boundaryRecord: null };
  }
  const frac = comparableFraction(raw);
  if (prev) prev = { ...prev, frac: comparableFraction(prev.frac) };
  const { dayYmd, slotIdx } = resolveLocalDayAndSlot(ts, tzOffsetMinutes);
  const { accountScopeKey, poolKey, windowKey } = sample;
  const nextCursor = {
    accountScopeKey, poolKey, windowKey, ts, frac: raw,
    // Missing optional timestamps must not erase a known future reset.
    // Never carry an old boundary into a new cycle.
    resetAtMs: validTime(sample.resetAtMs) ? sample.resetAtMs
      : prev?.resetAtMs > ts && frac <= prev.frac + EPSILON ? prev.resetAtMs : null,
    precisionDecimals: Number.isInteger(sample.precisionDecimals) ? Math.min(10, Math.max(0, sample.precisionDecimals)) : 0
  };
  const boundaryRecord = { ...nextCursor, dayYmd, slotIdx, source: SOURCE };
  const slotDeltas = [];
  if (prev) {
    const expired = prev.resetAtMs > prev.ts && prev.resetAtMs <= ts;
    const advanced = prev.resetAtMs && nextCursor.resetAtMs > prev.resetAtMs + 60000;
    if (expired || advanced || frac > prev.frac + EPSILON) {
      // Keep a zero-valued reset marker even when the very first sample is full.
      // Attribute the new-cycle balance to the current slot only. Mark a
      // non-zero amount uncertain if the gap before the reset was long or
      // if the new cycle itself could have consumed in more than one slot.
      const gap = (expired ? prev.resetAtMs : ts) - prev.ts;
      const start = resolveLocalDayAndSlot(expired ? prev.resetAtMs : prev.ts, tzOffsetMinutes);
      const deltaPp = roundPp((1 - frac) * 100);
      const estimated = deltaPp > 0 && (gap > 1800000 || start.dayYmd !== dayYmd || start.slotIdx !== slotIdx);
      slotDeltas.push({ dayYmd, slotIdx, deltaPp, estimated, resetCrossed: true });
    } else if (prev.frac - frac > EPSILON) {
      const total = roundPp((prev.frac - frac) * 100);
      const from = resolveLocalDayAndSlot(prev.ts, tzOffsetMinutes);
      const cross = from.dayYmd !== dayYmd || from.slotIdx !== slotIdx;
      const weights = cross ? filterCallWeightsBySlotRange(callWeightsBySlot, from.dayYmd, from.slotIdx, dayYmd, slotIdx) : [];
      if (!weights.length) {
        slotDeltas.push({ dayYmd, slotIdx, deltaPp: total, estimated: cross, resetCrossed: false });
      } else {
        apportion(weights, total, slotDeltas);
      }
    }
  }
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
  // Allocate cumulatively, rounding the running total rather than every
  // share. The last slot receives the exact remainder.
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

// The previous cache contains daily amounts, not trustworthy host observations.
// Never use its cursor or invent raw samples. Retain the original cache and
// flag all inferred slots, even if a date only has one local call.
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

// Explicit, local, read-only export. No call payloads, credentials or foreign accounts.
function exportQuotaLedgerJson(opts = {}) {
  if (!validAccount(opts.accountScopeKey)) throw new RangeError('invalid_scope');
  const scope = opts.accountScopeKey.toLowerCase();
  const empty = { schemaVersion: 1, accountScopeKey: scope, slots: [], snapshots: [] };
  const result = storage.withPricingDatabaseSync(ledgerPath(opts), true, db => {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_slot_ledger'").get()) return empty;
    return {
      ...empty,
      slots: db.prepare(`SELECT * FROM quota_slot_ledger WHERE account_scope_key=?
        ORDER BY day_ymd,slot_idx,pool_key,window_key`).all(scope),
      snapshots: db.prepare(`SELECT * FROM quota_boundary_snapshots WHERE account_scope_key=?
        ORDER BY sampled_at_ms,pool_key,window_key`).all(scope)
    };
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
  getSharedQuotaGroupKey, GEMINI_PRICING_TABLE, normalizeModelId, extractModelString, ledgerBillingSource
} = coreMod;

function isSubagentCall(c) {
  return Boolean(c.agentRole === 'subagent' || c.subagentType || c.isSubagent || c.subagentId
    || c.parentCascadeId || c.parent_cascade_id || /subagent|extension|ide/i.test(c.source));
}

function getCallTokenBreakdown(c, strict = false) {
  if (!c || typeof c !== 'object') return { inp: 0, cacheWrite: 0, cap: 0, out: 0, think: 0, tot: 0 };
  const explicit = c.inputTokens ?? c.input_tokens ?? c.input;
  // The collector also uses this helper on partially parsed live records.
  // Accounting requires integral counts and must reject a malformed row as a
  // unit instead of dividing some of its tokens by the entire quota drop.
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
  // The older uncachedInput aggregate already includes cache writes.
  const inp = explicit == null ? Math.max(0, count(c.uncachedInput ?? 0) - cacheWrite) : count(explicit);
  const cap = count(c.cacheTokens ?? c.cacheReadTokens ?? c.cache_read_tokens ?? c.cached ?? 0);
  const out = count(c.outputTokens ?? c.output_tokens ?? c.output ?? 0);
  const think = count(c.thinkingTokens ?? c.thinking_output_tokens ?? c.thinking ?? 0);
  const computedTot = inp + cacheWrite + cap + out;
  const rawTot = count(c.totalTokens ?? 0);
  if (strict && (!Number.isSafeInteger(computedTot) || !Number.isFinite(rawTot) || !Number.isFinite(think))) return null;
  return { inp, cacheWrite, cap, out, think, tot: computedTot > 0 ? computedTot : rawTot };
}

function classifyLedgerCallQuotaPoolKey(call) {
  if (!call || typeof call !== 'object') return null;
  const extraHint = String(call.rawPlaceholderId || call.modelLabel || '').trim();
  if (typeof getSharedQuotaGroupKey === 'function') {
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
  if (/(carbon|\bm670\b)/i.test(raw)) {
    return 'shared_gemini_carbon';
  }
  if (/(argon|\bm417\b|\bm668\b)/i.test(raw)) {
    return 'shared_gemini_argon';
  }
  if (/(gemini|neon|hydrogen|flash|google)/i.test(raw)) {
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
  // Archiving copies a row before removing it from the hot DB. A read that
  // spans the handoff (or a corrected call) must prefer the hot version.
  const { DatabaseSync } = require('node:sqlite');
  let archive;
  try {
    archive = new DatabaseSync(coldPath, { readOnly: true });
    archive.exec('PRAGMA busy_timeout = 1000');
    for (const row of archive.prepare(sql).iterate(key, after, through)) {
      if (!seen.has(row.call_key)) yield row;
    }
  } catch {
    // Preserve host samples and hot rows, but do not extrapolate incomplete history.
    opts.incompleteHistory = true;
  } finally { archive?.close(); }
}

// Resolve the local provider index lazily, once per read or ingest. In
// particular a failed configuration read must not misattribute external
// usage. Host quota samples can still be recorded without call weights.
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
    // The existing importer indexes a date-only record at UTC midnight.
    // Leave such calls in daily totals, never assign them a made-up hour.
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
    // Native calls billed separately still belong in the raw Token chart.
    const poolKey = !isQuotaCall(c) ? null : validPool(explicit) ? explicit : classifyLedgerCallQuotaPoolKey(c);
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
    // Small ledgers remain JSON until the existing migration threshold.
    // Reuse the SQLite importer's timestamp and account semantics in place.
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
  const read = { ...opts, incompleteHistory: false };
  forEachCall(db, read, sample.accountScopeKey, after, through, (dayYmd, slotIdx, poolKey, tokens) => {
    if (poolKey !== sample.poolKey) return;
    if (tokens == null) { read.incompleteHistory = true; return; }
    if (!tokens) return;
    const key = dayYmd + ':' + slotIdx;
    if (!weights.has(key)) weights.set(key, { dayYmd, slotIdx, weight: 0 });
    weights.get(key).weight += tokens;
  });
  // An incomplete denominator would assign too much to the readable calls.
  return read.incompleteHistory ? [] : [...weights.values()];
}

function startOfDay(day, offset, plusDays = 0) {
  const [y, m, d] = day.split('-').map(Number);
  return Number.isFinite(offset)
    ? Date.UTC(y, m - 1, d + plusDays) - offset * 60000
    : new Date(y, m - 1, d + plusDays).getTime();
}

// Reference rates are a comparison tool. Antigravity does not publish a
// fixed weekly token budget or guarantee that quota tracks API list prices.
// Only project within a shared pool. Never use a custom or fallback price.
const WEEKLY_MODELS = {
  shared_gemini_main: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon'],
  shared_3p_pool: ['claude-sonnet-5-5', 'claude-opus-5-5'],
  shared_gemini_carbon: ['gemini-4-carbon'],
  shared_gemini_argon: ['gemini-4-argon']
};
const MAX_SAMPLE_GAP = 25 * 3600000; // allow a daily sample across a DST change
// A rounded 1 pp change can be almost entirely quantization noise. Avoid
// extrapolating a single coarse step or a minority of the observed declines.
function sufficient(pp, intervals, coarse, excludedPp) {
  return pp >= excludedPp && (coarse ? pp >= 5 && intervals >= 2 : pp >= 1);
}

function isQuotaCall(call) {
  return ['account_quota', 'unknown'].includes(ledgerBillingSource(call));
}

// Host precision is inferred from fraction * 100. Values like .58 can
// report five decimals solely because of binary floating-point noise.
function coarseReading(row) {
  if (!row.decimals) return true;
  const nearest = Math.round(row.frac * 100);
  return row.decimals === 5 && (Math.abs(row.frac * 100 - nearest) < EPSILON
    || row.frac === Math.fround(nearest / 100));
}

// Prices per million can be used directly since the same factor cancels in
// actual / replay. Thinking is already included in output. For Claude, use
// the standard five-minute write rate unless a longer cache TTL is recorded.
function referenceWeight(model, date, usage, hourWrites) {
  const { inp, cap, out, cacheWrite } = usage;
  const prompt = inp + cap + cacheWrite;
  const rate = GEMINI_PRICING_TABLE[model]?.find(r =>
    (!r.minPromptTokens || prompt >= r.minPromptTokens) && (!r.maxPromptTokens || prompt <= r.maxPromptTokens)
    && (!r.effectiveFrom || date >= r.effectiveFrom) && (!r.effectiveTo || date <= r.effectiveTo));
  if (!rate || (cacheWrite && !rate.cacheWritePerMillion) || hourWrites > cacheWrite) return NaN;
  return inp * rate.inputPerMillion + cap * rate.cacheReadPerMillion + out * rate.outputPerMillion
    + (cacheWrite - hourWrites) * (rate.cacheWritePerMillion || 0) + hourWrites * 2 * rate.inputPerMillion;
}

// Some older task records retain *both* original host observations. Treat
// these as read-only evidence before the first ledger snapshot. In particular,
// deltaPp may be a turn's apportioned share, not the observed account drop.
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
        // Prior task attribution could fall back to Gemini main for Carbon
        // and Argon, so do not infer a separate pool from those old tasks.
        if (accountScopeKey !== scope || entry.accountSwitched !== false
            || !['shared_gemini_main', 'shared_3p_pool'].includes(poolKey)) continue;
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
        // Weekly is explicit. Hosts can generate bucket-0 or use opaque ids.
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
  } catch { /* Missing or unreadable history must not hide current observations. */ }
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
        // An omitted deadline between two conflicting readings must not
        // erase the known one and hide the conflict.
        ends.set(b.ts, conflict ? null : old?.resetAtMs ? old : b);
      }
    }
    let through = 0;
    for (const [a, b] of eligible.sort(([a, b], [c, d]) => a.ts - c.ts || b.ts - d.ts)) {
      if (!ends.get(a.ts) || !ends.get(b.ts) || a.ts < through) continue;
      through = b.ts;
      // Never infer a drop between disconnected tasks. A stable balance
      // and reset deadline can legitimately span time spent between turns.
      const restart = !samePlateau(last, a);
      if (restart || a.ts > last.ts) yield { ...a, restart };
      yield b;
      last = b;
    }
  }
  if (first) yield { ...first, restart: !samePlateau(last, first) };
  yield* rows;
}

function weeklyIntervals(db, scope, pool, start, end, pairs) {
  const rows = db ? db.prepare(`SELECT sampled_at_ms AS ts, remaining_fraction AS frac, reset_at_ms AS resetAtMs,
    precision_decimals AS decimals
    FROM quota_boundary_snapshots WHERE account_scope_key=? AND pool_key=? AND window_key='weekly'
    AND source=? AND sampled_at_ms BETWEEN ? AND ? ORDER BY sampled_at_ms`)
    .iterate(scope, pool, SOURCE, start, end) : [].values();
  const intervals = [];
  let prev;
  let anchor;
  let firstDrop;
  for (const next of weeklyReadings(rows, pairs)) {
    if (!validTime(next.ts) || !validFraction(next.frac)) {
      prev = null;
      continue;
    }
    next.frac = comparableFraction(next.frac);
    const reset = next.restart || !prev || next.ts - prev.ts > MAX_SAMPLE_GAP || next.frac > prev.frac + EPSILON
      || (prev.resetAtMs > prev.ts && prev.resetAtMs <= next.ts)
      || (prev.resetAtMs && next.resetAtMs > prev.resetAtMs + 60000);
    if (reset) {
      anchor = next;
      firstDrop = null;
    } else {
      // Older raw samples may predate the cursor's reset-time carry.
      if (!next.resetAtMs && prev.resetAtMs > next.ts) next.resetAtMs = prev.resetAtMs;
      // Rounded balances may stay flat across several polls. Count calls
      // since the start of the plateau, but never bridge a long absence.
      if (anchor.frac - next.frac > EPSILON) {
        const pp = roundPp((anchor.frac - next.frac) * 100);
        const coarse = coarseReading(anchor) || coarseReading(next);
        // A small initial drop partway through a historical cycle may
        // contain only the tail of a longer plateau. A flat reading after
        // that drop proves nothing. Require another drop in the same run.
        const slice = {
          after: anchor.ts, through: next.ts, pp, prior: anchor.prior || next.prior, coarse,
          uncertain: !firstDrop && anchor.prior && anchor.frac < 1 && coarse && pp < 5,
          tokens: 0, actual: 0, replay: new Map()
        };
        if (firstDrop) firstDrop.uncertain = false;
        else firstDrop = slice;
        intervals.push(slice);
        anchor = next;
      } else if (anchor.ts === next.ts && !next.prior) {
        // A shared endpoint belongs to the new series unless an earlier
        // flat balance contributes calls to the following interval.
        anchor = next;
      }
    }
    prev = next;
  }
  return intervals;
}

function addWeeklyCall(intervals, pool, stamp, call, usage, priceDate) {
  // Hot and cold archives are individually sorted, not globally sorted.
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
  const model = normalizeModelId(extractModelString(call)) || normalizeModelId(call.modelExactId || call.rawPlaceholderId);
  if (!model || getSharedQuotaGroupKey({ model }) !== pool
      || !(usage.inp || usage.cap || usage.out || usage.cacheWrite)) {
    // Keep the measured token/pp ratio but drop the *whole* interval from
    // pricing. A partial numerator against the full decline would bias it.
    slice.actual = NaN;
    return;
  }
  const hourWrites = Number(call.cacheWriteOneHourTokens ?? call.cache_creation?.ephemeral_1h_input_tokens
    ?? (call.cacheWriteTtl === '1h' ? usage.cacheWrite : 0));
  if (!Number.isSafeInteger(hourWrites) || hourWrites < 0) {
    slice.actual = NaN;
    return;
  }
  // Reprice both the observed mix and each target with the same rate card.
  slice.actual += referenceWeight(model, priceDate, usage, hourWrites);
  for (const target of models) {
    const weight = referenceWeight(target, priceDate, usage, hourWrites);
    slice.replay.set(target, (slice.replay.get(target) ?? 0) + weight);
  }
}

function weeklyCapacity(intervals, startDayYmd, priceDate) {
  const result = {
    startDayYmd, endDayYmd: priceDate, priceDate, matchedPp: 0, unmatchedPp: 0, matchedTokens: 0, intervals: 0, priorIntervals: 0,
    pricedPp: 0, pricedTokens: 0, tokensPerPp: null, approxTotalTokens: null, models: []
  };
  const replay = new Map();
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
  // The profile needs all small, pre-aggregated quota rows, but only 30
  // days of call payloads for trends. Comparisons fetch older days on demand.
  const start = startOfDay(startDayYmd, zone);
  const after = (opts.profileOverview ? Math.max(start, startOfDay(endDayYmd, zone, -29)) : start) - 1;
  const through = startOfDay(endDayYmd, zone, 1) - 1;
  const split = new Map();
  let invalidUsage = false;
  const windows = new Map();
  const first = Math.max(after + 1, startOfDay(endDayYmd, zone, -27));
  if (out.windowKey === 'weekly') {
    const prior = priorWeeklyPairs(opts, out.accountScopeKey, first, through);
    // These observations can inform capacity before recording is enabled.
    // Do not fabricate daily/slot totals, migrate the ledger or write history.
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
  forEachCall(db, opts, out.accountScopeKey, after, through, (ymd, idx, pool, tokens, sub, source, call, ts, usage) => {
    // Quota is account-wide, even if the user filtered the token chart to CLI.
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
    // A partial scan cannot distinguish missing rows from quiet periods.
    // Keep independent host observations and discard call-derived results.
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
  // Bad counts invalidate their matched interval, not unrelated samples.
  // Do not present the rest of the call scan as complete totals or shares.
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

function statements(db) {
  return {
    previous: db.prepare(`SELECT last_ts_ms AS ts, last_fraction AS frac, last_reset_at_ms AS resetAtMs,
      last_precision_decimals AS precisionDecimals FROM quota_ledger_cursors
      WHERE account_scope_key = ? AND pool_key = ? AND window_key = ?`),
    cursor: db.prepare(`INSERT OR REPLACE INTO quota_ledger_cursors
      (account_scope_key,pool_key,window_key,last_ts_ms,last_fraction,last_reset_at_ms,last_precision_decimals)
      VALUES (?,?,?,?,?,?,?)`),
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

function recordTransition(db, sql, sample, opts) {
  const key = [sample.accountScopeKey, sample.poolKey, sample.windowKey];
  const prev = sql.previous.get(...key);
  const tzOffsetMinutes = opts.tzOffsetMinutes;
  const transition = { prevCursor: prev, nextSample: sample, tzOffsetMinutes };
  let change = computeSnapshotTransition(transition);
  const delta = change.slotDeltas[0];
  if (delta?.estimated && !delta.resetCrossed) {
    const weights = readWeights(db, sample, prev.ts, sample.sampledAtMs, opts);
    if (weights.length) change = computeSnapshotTransition({ ...transition, callWeightsBySlot: weights });
  }
  const b = change.boundaryRecord;
  if (!b) return false;
  const trigger = ['boundary', 'turn', 'manual', 'cli'].includes(opts.triggerKind) ? opts.triggerKind : 'poll';
  if (trigger !== 'boundary' && prev && prev.frac === b.frac && prev.resetAtMs === b.resetAtMs && !delta) {
    const raw = sql.lastRaw.get(...key);
    if (raw && raw.day_ymd === b.dayYmd && raw.slot_idx === b.slotIdx && b.ts - raw.sampled_at_ms < 300000) {
      sql.cursor.run(...key, b.ts, b.frac, b.resetAtMs, b.precisionDecimals);
      sql.touch.run(b.ts, b.ts, ...key, b.dayYmd, b.slotIdx);
      return true;
    }
  }
  sql.snapshot.run(...key, b.dayYmd, b.slotIdx, trigger, b.ts, b.frac, b.precisionDecimals, b.resetAtMs, SOURCE);
  const isCurrent = d => d.dayYmd === b.dayYmd && d.slotIdx === b.slotIdx;
  const deltas = change.slotDeltas;
  if (!deltas.some(isCurrent)) deltas.push({ dayYmd: b.dayYmd, slotIdx: b.slotIdx, deltaPp: 0 });
  for (const d of deltas) {
    // An estimated share in a previous slot is not an observation there.
    const current = isCurrent(d);
    const ts = current ? b.ts : null;
    const fraction = current ? b.frac : null;
    const precision = prev && d.deltaPp > 0 && !d.resetCrossed
      ? Math.min(prev.precisionDecimals, b.precisionDecimals) : b.precisionDecimals;
    sql.slot.run(...key, d.dayYmd, d.slotIdx, d.deltaPp, Number(current), fraction, fraction,
      precision, d.estimated ? 1 : 0, d.resetCrossed ? 1 : 0, ts, ts, b.ts);
  }
  sql.cursor.run(...key, b.ts, b.frac, b.resetAtMs, b.precisionDecimals);
  return true;
}

function ingestHostQuotaSnapshotToLedger(normalizedSnap, opts = {}) {
  const samples = samplesFrom(normalizedSnap);
  opts = withModelFilter(opts);
  if (!samples.length) return { ok: false, accepted: 0, reason: 'no_authoritative_samples' };
  try {
    return storage.withPricingDatabaseSync(ledgerPath(opts), false, db => {
      const sql = statements(db);
      backfillDailyUsage(db, sql, opts);
      let accepted = 0;
      for (const sample of samples) {
        if (recordTransition(db, sql, sample, opts)) accepted++;
      }
      return { ok: true, accepted };
    });
  } catch {
    return { ok: false, accepted: 0, reason: 'ledger_write_failed' };
  }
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

function queryQuotaPeriodSummary(opts = {}) {
  opts = withModelFilter(opts);
  const { accountScopeKey, poolKey, windowKey = 'weekly', startDayYmd, endDayYmd } = opts;
  if (!validAccount(accountScopeKey) || !WINDOWS.includes(windowKey) || (poolKey != null && !validPool(poolKey))
      || !validDay(startDayYmd) || !validDay(endDayYmd) || startDayYmd > endDayYmd) {
    return { ok: false, reason: 'invalid_query' };
  }
  const scope = accountScopeKey.toLowerCase();
  const tokenSource = ['cli', 'desktop'].includes(opts.tokenSource) ? opts.tokenSource : 'all';
  const out = { ok: true, accountScopeKey: scope, windowKey, pools: [], byPool: {}, tokenSlots: {}, tokenSource };
  try {
    const result = storage.withPricingDatabaseSync(ledgerPath(opts), true, db => {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_slot_ledger'").get()) {
        if (opts.includeTokenSlots !== false && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='calls'").get()) {
          addCallBreakdown(db, opts, out);
        }
        return out;
      }
      // 指定 poolKey 时直接命中 PRIMARY KEY(account_scope_key, pool_key, window_key, day_ymd, slot_idx) 精确范围索引
      const rows = poolKey != null
        ? db.prepare(`SELECT * FROM quota_slot_ledger
            WHERE account_scope_key=? AND pool_key=? AND window_key=? AND day_ymd BETWEEN ? AND ?
            ORDER BY day_ymd,slot_idx`).iterate(scope, poolKey, windowKey, startDayYmd, endDayYmd)
        : db.prepare(`SELECT * FROM quota_slot_ledger
            WHERE account_scope_key=? AND window_key=? AND day_ymd BETWEEN ? AND ?
            ORDER BY day_ymd,slot_idx`).iterate(scope, windowKey, startDayYmd, endDayYmd);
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
  let timer = null;
  let disposed = false;
  let expected = null;
  // A live preference may change in a different process. Wake at each
  // local six-hour boundary, then filter by the actual slot. A fixed daily
  // schedule can sleep until midnight without relabelling a late wake-up.
  function boundary(now) {
    return resolveLocalDayAndSlot(now - 5000, tzOffsetMinutes);
  }
  function reschedule() {
    if (disposed) return;
    if (timer !== null) clearTimer(timer);
    const now = nowFn();
    const slot = boundary(now);
    expected = (granularity === 'daily' ? startOfDay(slot.dayYmd, tzOffsetMinutes, 1) : slot.slotEndMs) + 5000;
    timer = setTimer(check, Math.max(1, expected - now));
    timer?.unref?.();
  }
  function check() {
    if (disposed) return;
    const now = nowFn();
    const due = now >= expected;
    // Advance the schedule first. A queued timer and a simultaneous resume
    // must not both request a refresh. Never replay a backlog on wake.
    reschedule();
    if (due) {
      try {
        const slot = boundary(now);
        const daily = (typeof granularity === 'function' ? granularity() : granularity) === 'daily';
        if (!daily || slot.slotIdx === 0) Promise.resolve(onBoundaryDue(slot)).catch(onError);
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
