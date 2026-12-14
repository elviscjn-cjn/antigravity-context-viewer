'use strict';
/**
 * 输入框底部「今日用量 / 昨日同时刻」对比
 *
 * 数据口径：
 * - 自然日按用户本地时区 00:00 至次日 00:00（不含）；每个账号独立记账，多账号切换不混算。
 * - Token：今日累计取用量账本当日数（输入 / 输出 / 缓存分别记录，总量为三者之和，不重复计）。
 * - 额度：逐次比对同一账号、同一额度池、同一窗口（5H / 7D）的相邻两次快照，剩余比例下降才计为消耗（百分点）；
 *   剩余上升或重置时间变化视为恢复 / 重置，只重设基线，不记为负消耗，也不虚构重置期间的用量；
 *   两次快照跨越零点时，下降量记到后一次快照所在的自然日并标「估算」。5H 与 7D 分开记，不相加。
 * - 昨日同时刻：用昨日的盘中检查点按「当天经过的毫秒数」线性插值；昨日没有早于该时刻的检查点时不可比较（显示未知）。
 *   昨日全天：Token 取账本昨日数；额度取昨日记账合计（未记录时为未知）。
 * - 额度效率：每消耗 1 个百分点对应的 Token 数，5H / 7D 分别算；额度无消耗或缺样本时为未知。
 * 纯函数部分可在 Node 中单测；持久化只用调用方传入的存储（localStorage 风格的 getItem / setItem）。
 */
(function (rootScope) {
  const STORE_KEY = 'ag_daily_usage_compare_v1';
  const KEEP_DAYS = 14;
  const CHECKPOINT_MIN_GAP_MS = 5 * 60 * 1000;
  const MAX_CHECKPOINTS_PER_DAY = 320;
  const WINDOWS = ['5h', 'weekly'];

  function isFiniteNum(v) {
    return v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  }
  function normalizeMsOrNull(v) {
    if (!isFiniteNum(v)) return null;
    const n = Number(v);
    if (n <= 0) return null;
    return (n > 1e9 && n < 1e11) ? Math.trunc(n * 1000) : Math.trunc(n);
  }
  function pad2(n) { return n < 10 ? `0${n}` : String(n); }
  function localDayKey(ts, tzOffsetMinutes = null) {
    if (isFiniteNum(tzOffsetMinutes)) {
      const shifted = new Date(Number(ts) + Number(tzOffsetMinutes) * 60000);
      return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
    }
    const d = new Date(Number(ts));
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function localDayStartMs(ts, tzOffsetMinutes = null) {
    if (isFiniteNum(tzOffsetMinutes)) {
      const tzMin = Number(tzOffsetMinutes);
      const shifted = new Date(Number(ts) + tzMin * 60000);
      return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - tzMin * 60000;
    }
    const d = new Date(Number(ts));
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function previousDayKey(ts, tzOffsetMinutes = null) {
    const start = localDayStartMs(ts, tzOffsetMinutes);
    return localDayKey(start - 12 * 3600 * 1000, tzOffsetMinutes);
  }

  function createEmptyState() {
    return { schemaVersion: 1, accounts: {} };
  }

  function resolveExistingAccountKey(state, accountKey) {
    if (!state?.accounts || !accountKey) return accountKey;
    if (Object.prototype.hasOwnProperty.call(state.accounts, accountKey)) return accountKey;
    const targetLower = String(accountKey).trim().toLowerCase();
    for (const k of Object.keys(state.accounts)) {
      if (k.trim().toLowerCase() === targetLower) return k;
    }
    return accountKey;
  }

  function ensureAccount(state, accountKey) {
    const resolvedKey = resolveExistingAccountKey(state, accountKey);
    if (!state.accounts[resolvedKey]) state.accounts[resolvedKey] = { last: {}, days: {} };
    return state.accounts[resolvedKey];
  }
  function ensureDay(acct, dayKey) {
    if (!acct.days[dayKey]) acct.days[dayKey] = { quota: {}, estimated: false, samples: 0, checkpoints: [] };
    return acct.days[dayKey];
  }

  /**
   * 喂入一次额度快照（meter-task-quota normalizeHostQuotaSnapshot 的结构）。
   * 只接受新鲜、带账号的快照；返回本次新增的消耗记录（便于对账）。
   */
  function applyQuotaSnapshot(state, snap) {
    const applied = [];
    if (!state || !snap || !snap.accountScopeKey || snap.isFresh === false) return applied;
    const ts = Number(snap.fetchedAtMs);
    if (!Number.isFinite(ts) || ts <= 0) return applied;
    const acct = ensureAccount(state, snap.accountScopeKey);
    const dayKey = localDayKey(ts);
    const day = ensureDay(acct, dayKey);
    day.samples += 1;
    if (!Number.isFinite(day.firstTs) || ts < day.firstTs) day.firstTs = ts;
    for (const [poolKey, pool] of Object.entries(snap.pools || {})) {
      if (!pool || pool.noPermission) continue;
      for (const wk of WINDOWS) {
        const b = pool.buckets?.[wk];
        if (!b || !isFiniteNum(b.remainingFraction)) continue;
        const key = `${poolKey}|${wk}`;
        const prev = acct.last[key];
        const curResetMs = normalizeMsOrNull(b.resetAtMs)
          ?? (typeof (b.resetTimeIso || b.resetTime || b.reset_time) === 'string'
            ? normalizeMsOrNull(Date.parse(String(b.resetTimeIso || b.resetTime || b.reset_time)))
            : null);
        const cur = { ts, frac: Number(b.remainingFraction), resetAtMs: curResetMs };
        if (prev && ts > prev.ts) {
          const prevResetMs = normalizeMsOrNull(prev.resetAtMs);
          const resetPassedBetween = prevResetMs !== null && prevResetMs > prev.ts && prevResetMs <= cur.ts;
          const sameWindow = !resetPassedBetween && (prevResetMs === null || curResetMs === null || Math.abs(prevResetMs - curResetMs) < 60 * 1000);
          const drop = prev.frac - cur.frac;
          if (sameWindow && drop > 1e-9) {
            const pp = drop * 100;
            const crossesMidnight = localDayKey(prev.ts) !== dayKey;
            if (!day.quota[poolKey]) day.quota[poolKey] = {};
            const slot = day.quota[poolKey][wk] || { pp: 0, events: 0, estimated: false };
            // 若此前本窗口写入过临时估算，拿到真实读数后先扣除临时估算再写入真实差值
            const pendingEst = Number(slot.pendingEstimatedPp) || 0;
            const baseRealPp = Math.max(0, (Number(slot.pp) || 0) - pendingEst);
            slot.pp = Number((baseRealPp + pp).toFixed(6));
            slot.pendingEstimatedPp = 0;
            slot.events += 1;
            slot.estimated = Boolean(crossesMidnight);
            if (crossesMidnight) { day.estimated = true; }
            day.quota[poolKey][wk] = slot;
            applied.push({ dayKey, poolKey, window: wk, pp, crossesMidnight, replacedEstimatedPp: pendingEst });
          }
          // 剩余上升或窗口重置：若新周期已有清晰消耗且存在临时估算，清除旧临时估算并重设基线
          else if (!sameWindow && day.quota[poolKey]?.[wk]?.pendingEstimatedPp) {
            day.quota[poolKey][wk].pendingEstimatedPp = 0;
          }
        }
        if (!prev || ts >= prev.ts) acct.last[key] = cur;
      }
    }
    // 重新汇总当天是否仍存在任何估算槽位
    let anyEst = false;
    for (const wins of Object.values(day.quota || {})) {
      for (const s of Object.values(wins || {})) {
        if (s && s.estimated) { anyEst = true; break; }
      }
      if (anyEst) break;
    }
    day.estimated = anyEst;
    return applied;
  }

  /**
   * 暂时拿不到真实读数时，把本轮临时估算消耗记入今日用量（标 estimated: true），等待真实读数替换
   */
  function applyEstimatedTurnQuota(state, { accountKey, poolKey, windowKey, pp, ts = Date.now() } = {}) {
    if (!state || !accountKey || !poolKey || !windowKey) return false;
    const val = Number(pp);
    const at = Number(ts);
    if (!Number.isFinite(val) || val <= 0 || !Number.isFinite(at) || at <= 0) return false;
    const acct = ensureAccount(state, accountKey);
    const dayKey = localDayKey(at);
    const day = ensureDay(acct, dayKey);
    if (!Number.isFinite(day.firstTs) || at < day.firstTs) day.firstTs = at;
    if (!day.quota[poolKey]) day.quota[poolKey] = {};
    const slot = day.quota[poolKey][windowKey] || { pp: 0, events: 0, estimated: false, pendingEstimatedPp: 0 };
    slot.pp = Number(((Number(slot.pp) || 0) + val).toFixed(6));
    slot.pendingEstimatedPp = Number(((Number(slot.pendingEstimatedPp) || 0) + val).toFixed(6));
    slot.estimated = true;
    day.estimated = true;
    day.quota[poolKey][windowKey] = slot;
    return true;
  }

  /**
   * 拿到真实快照并完成分摊重算后，同步重算今日用量与检查点（含跨重置时间后新周期真实增量）
   */
  function reconcileDailyUsageFromRealSnapshot(state, realSnap, { adjustments = [], tokensNow = null } = {}) {
    if (!state || !realSnap || !realSnap.accountScopeKey) return { applied: [], checkpoint: null };
    const applied = applyQuotaSnapshot(state, realSnap);
    const ts = Number(realSnap.fetchedAtMs) || Date.now();
    const acct = ensureAccount(state, realSnap.accountScopeKey);
    const dayKey = localDayKey(ts);
    const day = ensureDay(acct, dayKey);
    for (const adj of (Array.isArray(adjustments) ? adjustments : [])) {
      if (!adj || !adj.crossedReset || adj.segment !== 'post_reset') continue;
      const pk = adj.poolKey;
      const wk = adj.windowKey;
      const delta = Number(adj.realDeltaPp);
      if (!pk || !wk || !Number.isFinite(delta) || delta <= 0) continue;
      if (!day.quota[pk]) day.quota[pk] = {};
      const slot = day.quota[pk][wk] || { pp: 0, events: 0, estimated: false, pendingEstimatedPp: 0 };
      const pendingEst = Number(slot.pendingEstimatedPp) || 0;
      const baseRealPp = Math.max(0, (Number(slot.pp) || 0) - pendingEst);
      slot.pp = Number((baseRealPp + delta).toFixed(6));
      slot.pendingEstimatedPp = 0;
      slot.events += 1;
      slot.estimated = false;
      day.quota[pk][wk] = slot;
    }
    let anyEst = false;
    for (const wins of Object.values(day.quota || {})) {
      for (const s of Object.values(wins || {})) {
        if (s && s.estimated) { anyEst = true; break; }
      }
      if (anyEst) break;
    }
    day.estimated = anyEst;
    const checkpoint = recordCheckpoint(state, realSnap.accountScopeKey, ts, tokensNow || {});
    return { applied, checkpoint };
  }

  function sumQuota(dayRec, windowKey, poolKey = null) {
    if (!dayRec) return { pp: null, estimated: false };
    let total = 0; let any = false; let estimated = false;
    for (const [pk, wins] of Object.entries(dayRec.quota || {})) {
      if (poolKey && pk !== poolKey) continue;
      const s = wins?.[windowKey];
      if (!s) continue;
      any = true; total += Number(s.pp) || 0; estimated = estimated || Boolean(s.estimated);
    }
    // 当天有过有效快照但没有下降：消耗为 0（真 0，与缺样本区分）
    if (!any) return { pp: dayRec.samples > 0 ? 0 : null, estimated };
    return { pp: Number(total.toFixed(4)), estimated };
  }

  /** 记录盘中检查点：今日 Token 累计与各窗口累计消耗；同一天两点间至少隔 5 分钟（最后一点总会被覆盖成最新值） */
  function recordCheckpoint(state, accountKey, ts, tokens) {
    if (!state || !accountKey || !Number.isFinite(Number(ts))) return null;
    const acct = ensureAccount(state, accountKey);
    const dayKey = localDayKey(ts);
    const day = ensureDay(acct, dayKey);
    const point = {
      t: Number(ts) - localDayStartMs(ts),
      tokens: isFiniteNum(tokens?.total) ? Number(tokens.total) : null,
      q5: sumQuota(day, '5h').pp,
      q7: sumQuota(day, 'weekly').pp
    };
    const list = day.checkpoints;
    const last = list[list.length - 1];
    if (last && point.t - last.t < CHECKPOINT_MIN_GAP_MS) list[list.length - 1] = { ...point, t: Math.max(last.t, point.t) };
    else list.push(point);
    if (list.length > MAX_CHECKPOINTS_PER_DAY) list.splice(1, list.length - MAX_CHECKPOINTS_PER_DAY);
    return point;
  }

  /** 按当天经过毫秒数线性插值；早于首个检查点（或无检查点）返回 null */
  function valueAtTimeOfDay(checkpoints, field, tod) {
    const pts = (checkpoints || []).filter(p => p && isFiniteNum(p[field]));
    if (!pts.length || tod < pts[0].t) return null;
    for (let i = pts.length - 1; i >= 0; i--) {
      if (pts[i].t <= tod) {
        const a = pts[i]; const b = pts[i + 1];
        if (!b) return { value: a[field], estimated: tod - a.t > 30 * 60 * 1000 };
        const k = (tod - a.t) / Math.max(1, b.t - a.t);
        return { value: a[field] + (b[field] - a[field]) * k, estimated: true };
      }
    }
    return null;
  }

  function pruneOldDays(state, nowMs) {
    const cutoff = localDayStartMs(nowMs) - KEEP_DAYS * 24 * 3600 * 1000;
    for (const acct of Object.values(state?.accounts || {})) {
      for (const dk of Object.keys(acct.days || {})) {
        const parts = dk.split('-').map(Number);
        const t = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
        if (t < cutoff) delete acct.days[dk];
      }
    }
  }

  const ratio = (tokens, pp) => (Number.isFinite(tokens) && Number.isFinite(pp) && pp > 0.05 ? tokens / pp : null);
  const diff = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a - b : null);

  /**
   * 生成今日 / 昨日同时刻 / 昨日全天对比。
   * tokensByDay：账本 dailyMap（{ 'YYYY-MM-DD': { input, cache, output, total } }）
   */
  function buildDailyComparison(state, accountKey, nowMs, tokensByDay = {}, options = {}) {
    const tzOffsetMinutes = isFiniteNum(options?.tzOffsetMinutes) ? Number(options.tzOffsetMinutes) : null;
    const resolvedAcctKey = resolveExistingAccountKey(state, accountKey);
    const acct = state?.accounts?.[resolvedAcctKey] || null;
    const todayKey = localDayKey(nowMs, tzOffsetMinutes);
    const yKey = previousDayKey(nowMs, tzOffsetMinutes);
    const dayStartMs = localDayStartMs(nowMs, tzOffsetMinutes);
    const tod = nowMs - dayStartMs;
    const todayRec = acct?.days?.[todayKey] || null;
    const yRec = acct?.days?.[yKey] || null;
    const tokToday = tokensByDay?.[todayKey] || null;
    const tokYFull = tokensByDay?.[yKey] || null;
    const todayCacheWrite = tokToday ? Math.max(0, Number(tokToday.cacheWrite ?? tokToday.cacheCreation ?? tokToday.cacheCreationTokens ?? 0) || 0) : 0;
    const yCacheWrite = tokYFull ? Math.max(0, Number(tokYFull.cacheWrite ?? tokYFull.cacheCreation ?? tokYFull.cacheCreationTokens ?? 0) || 0) : 0;
    const todayTokens = tokToday && isFiniteNum(tokToday.total)
      ? Number(tokToday.total)
      : (tokToday ? (Number(tokToday.input || 0) + todayCacheWrite + Number(tokToday.cache || 0) + Number(tokToday.output || 0)) : 0);
    const q5 = sumQuota(todayRec, '5h');
    const q7 = sumQuota(todayRec, 'weekly');
    const ySameTok = valueAtTimeOfDay(yRec?.checkpoints, 'tokens', tod);
    const ySame5 = valueAtTimeOfDay(yRec?.checkpoints, 'q5', tod);
    const ySame7 = valueAtTimeOfDay(yRec?.checkpoints, 'q7', tod);
    const yFull5 = sumQuota(yRec, '5h');
    const yFull7 = sumQuota(yRec, 'weekly');
    const yFullTokens = tokYFull
      ? (isFiniteNum(tokYFull.total) ? Number(tokYFull.total) : (Number(tokYFull.input || 0) + yCacheWrite + Number(tokYFull.cache || 0) + Number(tokYFull.output || 0)))
      : null;
    // 额度效率只用与额度记账同一时段的 Token：今日累计减去当天首个有效 Token 检查点时的累计（严防 null 被 Number(null) 误判为 0）
    const firstCp = (todayRec?.checkpoints || []).find(p => p && isFiniteNum(p.tokens));
    const tokensSinceTracked = firstCp ? Math.max(0, todayTokens - Number(firstCp.tokens)) : todayTokens;
    const yFirstCp = (yRec?.checkpoints || []).find(p => p && isFiniteNum(p.tokens));
    const yTokensTracked = Number.isFinite(yFullTokens) ? (yFirstCp ? Math.max(0, yFullTokens - Number(yFirstCp.tokens)) : yFullTokens) : null;
    const pools = {};
    for (const pk of new Set([...Object.keys(todayRec?.quota || {}), ...Object.keys(yRec?.quota || {})])) {
      pools[pk] = {
        today5: sumQuota(todayRec, '5h', pk).pp,
        today7: sumQuota(todayRec, 'weekly', pk).pp,
        yFull5: sumQuota(yRec, '5h', pk).pp,
        yFull7: sumQuota(yRec, 'weekly', pk).pp
      };
    }
    return {
      accountKey,
      todayKey,
      yesterdayKey: yKey,
      timeOfDayMs: tod,
      today: {
        tokens: todayTokens,
        input: tokToday ? Number(tokToday.input || 0) : 0,
        cacheWrite: todayCacheWrite,
        output: tokToday ? Number(tokToday.output || 0) : 0,
        cache: tokToday ? Number(tokToday.cache || 0) : 0,
        q5: q5.pp,
        q7: q7.pp,
        estimated: Boolean(q5.estimated || q7.estimated),
        samples: todayRec?.samples || 0,
        // 当天首次记账时刻（距零点毫秒）；晚于零点说明此前的额度消耗未被观察到，界面需明示
        trackedSinceMs: isFiniteNum(todayRec?.firstTs) ? Number(todayRec.firstTs) - dayStartMs : null
      },
      yesterdaySameTime: {
        tokens: ySameTok ? ySameTok.value : null,
        q5: ySame5 ? ySame5.value : null,
        q7: ySame7 ? ySame7.value : null,
        estimated: Boolean(ySameTok?.estimated || ySame5?.estimated || ySame7?.estimated)
      },
      yesterdayFull: {
        tokens: Number.isFinite(yFullTokens) ? yFullTokens : null,
        q5: yFull5.pp,
        q7: yFull7.pp,
        estimated: Boolean(yFull5.estimated || yFull7.estimated)
      },
      delta: {
        tokens: diff(todayTokens, ySameTok ? ySameTok.value : null),
        q5: diff(q5.pp, ySame5 ? ySame5.value : null),
        q7: diff(q7.pp, ySame7 ? ySame7.value : null)
      },
      efficiency: {
        today5: ratio(tokensSinceTracked, q5.pp),
        today7: ratio(tokensSinceTracked, q7.pp),
        yesterday5: ratio(yTokensTracked, yFull5.pp),
        yesterday7: ratio(yTokensTracked, yFull7.pp)
      },
      pools
    };
  }

  function loadState(storage) {
    try {
      const raw = storage?.getItem?.(STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.schemaVersion === 1 && parsed.accounts) return parsed;
    } catch { }
    return createEmptyState();
  }
  function saveState(storage, state) {
    try { storage?.setItem?.(STORE_KEY, JSON.stringify(state)); return true; } catch { return false; }
  }

  const exported = {
    STORE_KEY,
    KEEP_DAYS,
    CHECKPOINT_MIN_GAP_MS,
    localDayKey,
    localDayStartMs,
    previousDayKey,
    createEmptyState,
    applyQuotaSnapshot,
    applyEstimatedTurnQuota,
    reconcileDailyUsageFromRealSnapshot,
    sumQuota,
    recordCheckpoint,
    valueAtTimeOfDay,
    pruneOldDays,
    buildDailyComparison,
    loadState,
    saveState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (rootScope && typeof rootScope === 'object') rootScope.AGDailyUsageCompare = exported;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
