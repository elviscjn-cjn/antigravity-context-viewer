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
  function shouldMarkNewDayV2(state, acct, dayKey) {
    if (Number(state?.accountingVersion) >= 2) return true;
    const existingKeys = Object.keys(acct?.days || {});
    if (!existingKeys.length) return false;
    let maxKey = '';
    for (const k of existingKeys) {
      if (k > maxKey) maxKey = k;
    }
    return Boolean(maxKey && dayKey > maxKey);
  }
  function ensureDay(acct, dayKey, state = null) {
    if (!acct.days[dayKey]) {
      const markV2 = shouldMarkNewDayV2(state, acct, dayKey);
      acct.days[dayKey] = {
        quota: {},
        estimated: false,
        samples: 0,
        checkpoints: [],
        ...(markV2 ? { accountingVersion: 2 } : {})
      };
    }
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
    const day = ensureDay(acct, dayKey, state);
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
        const curFrac = Number(b.remainingFraction);
        const cur = { ts, frac: curFrac, resetAtMs: curResetMs, minFrac: curFrac, minTs: ts };
        if (prev && ts > prev.ts) {
          const prevResetMs = normalizeMsOrNull(prev.resetAtMs);
          const prevFloor = isFiniteNum(prev.minFrac)
            ? Math.min(Number(prev.frac), Number(prev.minFrac))
            : Number(prev.frac);
          const prevFloorTs = normalizeMsOrNull(prev.minTs) && Number(prev.minTs) <= prev.ts
            ? Number(prev.minTs)
            : prev.ts;
          const sameResetLargeJump = (curFrac - prevFloor > 0.05) || (curFrac >= 1 - 1e-9 && prevFloor < 1 - 1e-9);
          const regressedReset = prevResetMs !== null && curResetMs !== null
            && curResetMs < prevResetMs - 60 * 1000
            && (curResetMs <= cur.ts + 300 * 1000 || !sameResetLargeJump);
          if (regressedReset) {
            // 滞后旧副本的 resetAtMs 倒退：直接忽略，绝不倒退游标或计入假消耗
            continue;
          }
          const sameKnownReset = prevResetMs !== null && curResetMs !== null && Math.abs(prevResetMs - curResetMs) <= 60 * 1000;
          const advancedReset = prevResetMs !== null && curResetMs !== null && curResetMs > prevResetMs + 60 * 1000;
          const rolloverLag = sameKnownReset && prevResetMs <= cur.ts && cur.ts <= prevResetMs + 300 * 1000;
          const resetPassedBetween = prevResetMs !== null && !rolloverLag && prevResetMs <= cur.ts
            && (!sameKnownReset || sameResetLargeJump);
          const sameWindow = !resetPassedBetween
            && (prevResetMs === null || curResetMs === null || sameKnownReset);
          if (!sameWindow) {
            const resetElapsedMs = resetPassedBetween && prevResetMs !== null
              ? Math.max(0, cur.ts - prevResetMs)
              : Math.max(0, cur.ts - prev.ts);
            const transientResetZero = curFrac <= 1e-9
              && prevFloor > 0.05
              && resetElapsedMs <= 30 * 60 * 1000;
            const stalePreResetBalance = advancedReset
              && (cur.ts - prev.ts) <= 5 * 60 * 1000
              && prevFloor < 1 - 1e-9
              && curFrac <= prevFloor + 1e-9;
            if (transientResetZero || stalePreResetBalance) {
              // 跨重置过渡态清零帧或短间隔滞后旧余额帧：暂缓不污染游标低水位，等待新周期真实余额落地
              continue;
            }
          }
          if (sameWindow) {
            if (cur.resetAtMs === null && prevResetMs !== null && prevResetMs > cur.ts) {
              cur.resetAtMs = prevResetMs;
            }
            const drop = prevFloor - curFrac;
            if (drop > 1e-9) {
              cur.minFrac = curFrac;
              cur.minTs = ts;
              const pp = drop * 100;
              const crossesMidnight = localDayKey(prevFloorTs) !== dayKey;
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
            } else if (curFrac - prevFloor > 0.05) {
              // 大幅回升（>5pp，例如跨周期未更新 resetAtMs 或额度回补）：不记负消耗，但重设新基线以免吞掉后续真实消耗
              cur.minFrac = curFrac;
              cur.minTs = ts;
            } else if (curFrac - prevFloor > 1e-9) {
              // 同周期小幅反弹（<=5pp，如宿主副本抖动 / 预扣释放）：保持本周期低水位与低水位时刻，防止下次回落重复计费
              cur.minFrac = prevFloor;
              cur.minTs = prevFloorTs;
            } else {
              // 持平于当前低水位：推进低水位确认时刻
              cur.minFrac = prevFloor;
              cur.minTs = ts;
            }
          }
          // 窗口重置：清零/滞后过渡帧绝不把旧余额或清空的 100% 记为用户消耗，清除旧临时估算并重设新周期基线
          else if (day.quota[poolKey]?.[wk]?.pendingEstimatedPp) {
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
    const day = ensureDay(acct, dayKey, state);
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
    const day = ensureDay(acct, dayKey, state);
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
    const day = ensureDay(acct, dayKey, state);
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

  /**
   * 无损合并两份对比状态（例如本地 localStorage 与后端 daily_usage_compare_v1.json）：
   * - 按大小写归一化账号 key 合并；
   * - 保留更多/更新的采样与检查点，绝不用空状态覆盖已有历史；
   * - 自动清理超过 KEEP_DAYS 天的过期自然日。
   */
  function mergeStates(stateA, stateB, nowMs = Date.now()) {
    const merged = createEmptyState();
    const normAccounts = (st) => {
      const out = {};
      if (!st || !st.accounts || typeof st.accounts !== 'object') return out;
      for (const [k, v] of Object.entries(st.accounts)) {
        const cleanKey = String(k || '').trim().toLowerCase();
        if (!cleanKey || !v || typeof v !== 'object') continue;
        out[cleanKey] = v;
      }
      return out;
    };
    const mapA = normAccounts(stateA);
    const mapB = normAccounts(stateB);

    const mergeSlot = (a, b) => {
      if (!a) return b ? { ...b } : null;
      if (!b) return { ...a };
      const aReal = !a.estimated && !(Number(a.pendingEstimatedPp) > 0);
      const bReal = !b.estimated && !(Number(b.pendingEstimatedPp) > 0);
      if (aReal && !bReal && Number(a.pp || 0) >= Number(b.pp || 0) * 0.5) return { ...a };
      if (bReal && !aReal && Number(b.pp || 0) >= Number(a.pp || 0) * 0.5) return { ...b };
      const pickB = (Number(b.events || 0) > Number(a.events || 0))
        || (Number(b.events || 0) === Number(a.events || 0) && Number(b.pp || 0) > Number(a.pp || 0));
      const chosen = pickB ? b : a;
      return {
        pp: Number(Math.max(Number(a.pp) || 0, Number(b.pp) || 0).toFixed(6)),
        events: Math.max(Number(a.events) || 0, Number(b.events) || 0),
        estimated: Boolean(a.estimated && b.estimated),
        ...(Number(chosen.pendingEstimatedPp) > 0 && a.estimated && b.estimated
          ? { pendingEstimatedPp: Number(chosen.pendingEstimatedPp) }
          : {})
      };
    };

    const mergeCheckpoints = (listA, listB) => {
      const combined = [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])]
        .filter(p => p && isFiniteNum(p.t))
        .map(p => ({
          t: Math.round(Number(p.t)),
          tokens: isFiniteNum(p.tokens) ? Number(p.tokens) : null,
          q5: isFiniteNum(p.q5) ? Number(p.q5) : null,
          q7: isFiniteNum(p.q7) ? Number(p.q7) : null
        }))
        .sort((x, y) => x.t - y.t);
      const out = [];
      for (const cp of combined) {
        const last = out[out.length - 1];
        if (last && Math.abs(cp.t - last.t) < 60000) {
          out[out.length - 1] = {
            t: Math.max(last.t, cp.t),
            tokens: cp.tokens !== null ? (last.tokens !== null ? Math.max(last.tokens, cp.tokens) : cp.tokens) : last.tokens,
            q5: cp.q5 !== null ? (last.q5 !== null ? Math.max(last.q5, cp.q5) : cp.q5) : last.q5,
            q7: cp.q7 !== null ? (last.q7 !== null ? Math.max(last.q7, cp.q7) : cp.q7) : last.q7
          };
        } else {
          out.push(cp);
        }
      }
      if (out.length > MAX_CHECKPOINTS_PER_DAY) {
        return [out[0], ...out.slice(out.length - (MAX_CHECKPOINTS_PER_DAY - 1))];
      }
      return out;
    };

    const aRootVer = Number(stateA?.accountingVersion) || 0;
    const bRootVer = Number(stateB?.accountingVersion) || 0;
    const aRootV2 = aRootVer >= 2;
    const bRootV2 = bRootVer >= 2;
    const maxAcctVer = Math.max(aRootVer, bRootVer);

    const floorOfLast = (rec) => {
      if (!rec) return null;
      const f = Number(rec.frac);
      const m = isFiniteNum(rec.minFrac) ? Number(rec.minFrac) : f;
      return Number.isFinite(f) ? Math.min(f, Number.isFinite(m) ? m : f) : null;
    };

    const mergeCheckpointsWithQuotaPref = (prefList, otherList) => {
      const basePts = mergeCheckpoints(prefList, []);
      const otherPts = mergeCheckpoints(otherList, []);
      const out = basePts.map(p => ({ ...p }));
      for (const op of otherPts) {
        let hit = null;
        for (const p of out) {
          if (Math.abs(p.t - op.t) < 60000) { hit = p; break; }
        }
        if (hit) {
          if (op.tokens !== null) hit.tokens = hit.tokens !== null ? Math.max(hit.tokens, op.tokens) : op.tokens;
        } else if (op.tokens !== null) {
          out.push({ t: op.t, tokens: op.tokens, q5: null, q7: null });
        }
      }
      out.sort((x, y) => x.t - y.t);
      if (out.length > MAX_CHECKPOINTS_PER_DAY) {
        return [out[0], ...out.slice(out.length - (MAX_CHECKPOINTS_PER_DAY - 1))];
      }
      return out;
    };

    for (const acctKey of new Set([...Object.keys(mapA), ...Object.keys(mapB)])) {
      const a = mapA[acctKey] || { last: {}, days: {} };
      const b = mapB[acctKey] || { last: {}, days: {} };
      const nextAcct = { last: {}, days: {} };
      for (const slotKey of new Set([...Object.keys(a.last || {}), ...Object.keys(b.last || {})])) {
        const la = a.last?.[slotKey];
        const lb = b.last?.[slotKey];
        if (!la) nextAcct.last[slotKey] = { ...lb };
        else if (!lb) nextAcct.last[slotKey] = { ...la };
        else {
          const bNewer = Number(lb.ts || 0) >= Number(la.ts || 0);
          const newer = bNewer ? { ...lb } : { ...la };
          const older = bNewer ? la : lb;
          const rNew = normalizeMsOrNull(newer.resetAtMs);
          const rOld = normalizeMsOrNull(older.resetAtMs);
          if (rNew === null && rOld !== null && rOld > Number(newer.ts || 0)) {
            newer.resetAtMs = rOld;
          }
          const effRNew = normalizeMsOrNull(newer.resetAtMs);
          const sameReset = effRNew !== null && rOld !== null && Math.abs(effRNew - rOld) <= 60000;
          if (sameReset) {
            const fNew = floorOfLast(newer);
            const fOld = floorOfLast(older);
            const gap = (fNew !== null && fOld !== null) ? (fNew - fOld) : 0;
            // 仅在 <=5pp 同周期副本振荡窗口内继承较旧记录的低水位与低水位时刻；
            // 若较新记录已发生 >5pp 的合法大幅恢复，绝不可被旧低水位拉回。
            if (gap > 1e-9 && gap <= 0.05) {
              newer.minFrac = fOld;
              const oldMinTs = normalizeMsOrNull(older.minTs) && Number(older.minTs) <= Number(older.ts || 0)
                ? Number(older.minTs)
                : normalizeMsOrNull(older.ts);
              if (oldMinTs !== null && oldMinTs <= Number(newer.ts || 0)) {
                newer.minTs = oldMinTs;
              }
            }
          }
          nextAcct.last[slotKey] = newer;
        }
      }
      for (const dk of new Set([...Object.keys(a.days || {}), ...Object.keys(b.days || {})])) {
        const da = a.days?.[dk];
        const db = b.days?.[dk];
        if (!da) {
          const copy = JSON.parse(JSON.stringify(db));
          if (bRootV2 && !(Number(copy.accountingVersion) >= 2)) copy.accountingVersion = Math.floor(bRootVer);
          nextAcct.days[dk] = copy;
          continue;
        }
        if (!db) {
          const copy = JSON.parse(JSON.stringify(da));
          if (aRootV2 && !(Number(copy.accountingVersion) >= 2)) copy.accountingVersion = Math.floor(aRootVer);
          nextAcct.days[dk] = copy;
          continue;
        }
        const aDayVer = Math.max(aRootV2 ? Math.floor(aRootVer) : 0, Number(da.accountingVersion) || 0);
        const bDayVer = Math.max(bRootV2 ? Math.floor(bRootVer) : 0, Number(db.accountingVersion) || 0);
        const aV2 = aDayVer >= 2;
        const bV2 = bDayVer >= 2;
        if (aV2 !== bV2) {
          // 经由权威原始快照重放校准或 v2 引擎记录的日数据直接取代旧版 v1 振荡虚高记录，仅保留更丰富的 Token 检查点
          const pref = aV2 ? da : db;
          const legacy = aV2 ? db : da;
          const prefVer = aV2 ? aDayVer : bDayVer;
          const firstTsVals = [pref.firstTs, legacy.firstTs].filter(isFiniteNum).map(Number).filter(v => v > 0);
          nextAcct.days[dk] = {
            quota: JSON.parse(JSON.stringify(pref.quota || {})),
            estimated: Boolean(pref.estimated),
            samples: Math.max(Number(pref.samples) || 0, Number(legacy.samples) || 0),
            ...(firstTsVals.length ? { firstTs: Math.min(...firstTsVals) } : {}),
            checkpoints: mergeCheckpointsWithQuotaPref(pref.checkpoints, legacy.checkpoints),
            accountingVersion: Math.floor(prefVer)
          };
          continue;
        }
        const quota = {};
        for (const pk of new Set([...Object.keys(da.quota || {}), ...Object.keys(db.quota || {})])) {
          quota[pk] = {};
          for (const wk of WINDOWS) {
            const slot = mergeSlot(da.quota?.[pk]?.[wk], db.quota?.[pk]?.[wk]);
            if (slot) quota[pk][wk] = slot;
          }
          if (!Object.keys(quota[pk]).length) delete quota[pk];
        }
        let anyEst = false;
        for (const wins of Object.values(quota)) {
          for (const s of Object.values(wins)) {
            if (s && s.estimated) { anyEst = true; break; }
          }
          if (anyEst) break;
        }
        const firstTsVals = [da.firstTs, db.firstTs].filter(isFiniteNum).map(Number).filter(v => v > 0);
        nextAcct.days[dk] = {
          quota,
          estimated: anyEst,
          samples: Math.max(Number(da.samples) || 0, Number(db.samples) || 0),
          ...(firstTsVals.length ? { firstTs: Math.min(...firstTsVals) } : {}),
          checkpoints: mergeCheckpoints(da.checkpoints, db.checkpoints),
          ...(aV2 && bV2 ? { accountingVersion: Math.floor(Math.max(aDayVer, bDayVer)) } : {})
        };
      }
      merged.accounts[acctKey] = nextAcct;
    }
    pruneOldDays(merged, nowMs);
    if (maxAcctVer >= 2) {
      let hasUnverifiedSurvivingDay = false;
      for (const acct of Object.values(merged.accounts || {})) {
        for (const day of Object.values(acct?.days || {})) {
          if (day && typeof day === 'object' && !(Number(day.accountingVersion) >= 2)) {
            hasUnverifiedSurvivingDay = true;
            break;
          }
        }
        if (hasUnverifiedSurvivingDay) break;
      }
      if (!hasUnverifiedSurvivingDay) merged.accountingVersion = Math.floor(maxAcctVer);
    }
    return merged;
  }

  function hasNonEmptySparseBuckets(buckets) {
    if (!buckets || typeof buckets !== 'object') return false;
    for (const v of Object.values(buckets)) {
      if (isFiniteNum(v) && Number(v) > 0) return true;
    }
    return false;
  }

  /**
   * 累加稀疏分时桶（支持 1 分钟或 5 分钟粒度）在当天经过毫秒数 todMs 之前的累计值；
   * 完整经过的桶全量计入，当前所在桶按已过比例平滑插值，严格单调且绝不透支未来时刻。
   */
  function sumSparseBucketsUpTo(buckets, todMs, bucketMinutes = 1) {
    if (!buckets || typeof buckets !== 'object') return 0;
    const stepMs = Math.max(1, Number(bucketMinutes) || 1) * 60000;
    const clampedTod = Math.max(0, Math.min(86400000, Number(todMs) || 0));
    const exactIdx = clampedTod / stepMs;
    const curIdx = Math.floor(exactIdx);
    const partial = clampedTod >= 86400000 - 1000 ? 1 : (exactIdx - curIdx);
    let sum = 0;
    for (const [k, rawVal] of Object.entries(buckets)) {
      const idx = Number(k);
      const val = Number(rawVal);
      if (!Number.isInteger(idx) || idx < 0 || !Number.isFinite(val) || val <= 0) continue;
      if (idx < curIdx) sum += val;
      else if (idx === curIdx && partial > 0) sum += val * partial;
    }
    return sum;
  }

  function sumAllSparseBuckets(buckets) {
    if (!buckets || typeof buckets !== 'object') return 0;
    let sum = 0;
    for (const rawVal of Object.values(buckets)) {
      const val = Number(rawVal);
      if (Number.isFinite(val) && val > 0) sum += val;
    }
    return sum;
  }

  const ratio = (tokens, pp) => (isFiniteNum(tokens) && Number(tokens) > 0 && isFiniteNum(pp) && Number(pp) > 0.05 ? Number(tokens) / Number(pp) : null);
  const diff = (a, b) => (isFiniteNum(a) && isFiniteNum(b) ? Number(a) - Number(b) : null);

  function safeDivide(numerator, denominator, minDenom = 1e-9) {
    if (!isFiniteNum(numerator) || !isFiniteNum(denominator)) return null;
    const denom = Number(denominator);
    if (Math.abs(denom) <= minDenom) return null;
    const res = Number(numerator) / denom;
    return Number.isFinite(res) ? res : null;
  }

  const VERTICAL_BAR_DEFAULTS = Object.freeze({
    maxPx: 54,
    minNonZeroPx: 6,
    zeroPx: 3,
    missingPx: 14,
    minScaleY: 0.06,
    initialRiseScaleY: 0.72,
    extremeRatioThreshold: 20,
    durationMs: 180,
    easing: 'cubic-bezier(0.23, 1, 0.32, 1)'
  });

  function clampFinite(val, min, max, fallback) {
    if (!isFiniteNum(val)) return fallback;
    const n = Number(val);
    return Math.max(min, Math.min(max, n));
  }

  /**
   * 检测系统/环境是否偏好减弱动态效果 (prefers-reduced-motion: reduce)
   */
  function isReducedMotionPreferred(winObj) {
    try {
      const w = winObj || (typeof window !== 'undefined' ? window : null);
      if (w && typeof w.matchMedia === 'function') {
        return Boolean(w.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

  /**
   * 纵向对比柱状图自适应几何计算（带极值比例保护与 0 除保护）：
   * - 较高有效柱顶格撑满 maxPx，较低有效柱按比例缩放；
   * - 差距悬殊（例如今日 50M vs 昨日 0，或 100 vs 50M）时：
   *   - 真 0 保持最小可见基准高度 zeroPx（绝不塌缩为 0px 或触发 0 除 NaN）；
   *   - 极小非零值保持 minNonZeroPx（明显高于真 0 基准线），并标记 extremeClipped；
   * - 缺失样本（null / undefined / NaN / Infinity）标记 missing=true 并返回虚线空槽高度 missingPx，绝不伪造 0。
   */
  function computeVerticalBarMetrics(todayRaw, yesterdayRaw, opts = {}) {
    const maxPx = clampFinite(opts.maxPx, 12, 400, VERTICAL_BAR_DEFAULTS.maxPx);
    const zeroPx = clampFinite(opts.zeroPx, 1, Math.floor(maxPx / 2), VERTICAL_BAR_DEFAULTS.zeroPx);
    const minNonZeroPx = clampFinite(opts.minNonZeroPx, zeroPx + 1, maxPx, VERTICAL_BAR_DEFAULTS.minNonZeroPx);
    const missingPx = clampFinite(opts.missingPx, 4, maxPx, VERTICAL_BAR_DEFAULTS.missingPx);
    const minScaleY = clampFinite(opts.minScaleY, 0.01, 0.5, VERTICAL_BAR_DEFAULTS.minScaleY);
    const extremeThreshold = clampFinite(opts.extremeRatioThreshold, 2, 1e9, VERTICAL_BAR_DEFAULTS.extremeRatioThreshold);

    const tValid = isFiniteNum(todayRaw);
    const yValid = isFiniteNum(yesterdayRaw);
    const tVal = tValid ? Math.max(0, Number(todayRaw)) : null;
    const yVal = yValid ? Math.max(0, Number(yesterdayRaw)) : null;
    const maxVal = Math.max(tVal || 0, yVal || 0);

    const buildBar = (valid, val) => {
      if (!valid || val === null) {
        const sc = clampFinite(missingPx / maxPx, minScaleY, 1, minScaleY);
        return {
          missing: true,
          isZero: false,
          isMax: false,
          extremeClipped: false,
          value: null,
          px: missingPx,
          ratio: 0,
          scaleY: Number(sc.toFixed(4))
        };
      }
      if (maxVal <= 0 || val <= 0) {
        const sc = clampFinite(zeroPx / maxPx, minScaleY, 1, minScaleY);
        return {
          missing: false,
          isZero: true,
          isMax: false,
          extremeClipped: false,
          value: 0,
          px: zeroPx,
          ratio: 0,
          scaleY: Number(sc.toFixed(4))
        };
      }
      const rawRatio = safeDivide(val, maxVal, 0);
      const boundedRatio = clampFinite(rawRatio, 0, 1, 0);
      const linearPx = Math.round(boundedRatio * maxPx);
      const extremeClipped = linearPx < minNonZeroPx;
      const px = extremeClipped ? minNonZeroPx : Math.min(maxPx, Math.max(minNonZeroPx, linearPx));
      const sc = clampFinite(px / maxPx, minScaleY, 1, 1);
      return {
        missing: false,
        isZero: false,
        isMax: val >= maxVal,
        extremeClipped,
        value: val,
        px,
        ratio: Number(boundedRatio.toFixed(6)),
        scaleY: Number(sc.toFixed(4))
      };
    };

    const today = buildBar(tValid, tVal);
    const yesterday = buildBar(yValid, yVal);

    let isExtremeGap = false;
    if (tValid && yValid) {
      if ((tVal > 0 && yVal === 0) || (yVal > 0 && tVal === 0)) {
        isExtremeGap = true;
      } else if (tVal > 0 && yVal > 0) {
        const hi = Math.max(tVal, yVal);
        const lo = Math.min(tVal, yVal);
        const gapRatio = safeDivide(hi, lo, 0);
        isExtremeGap = gapRatio !== null && gapRatio >= extremeThreshold;
      }
    }

    const safeRatio = (tValid && yValid) ? safeDivide(tVal, yVal, 0) : null;
    const safeDeltaPct = (tValid && yValid && yVal > 0)
      ? safeDivide((tVal - yVal) * 100, yVal, 0)
      : null;

    return {
      today,
      yesterday,
      maxVal,
      isExtremeGap,
      safeRatio: safeRatio !== null ? Number(safeRatio.toFixed(4)) : null,
      safeDeltaPct: safeDeltaPct !== null ? Number(safeDeltaPct.toFixed(2)) : null
    };
  }

  /**
   * 计算柱体 GPU transform: scaleY(...) 过渡样式配置（自动响应 prefers-reduced-motion 直切）
   */
  function buildVerticalBarStyleProps(barMetric, opts = {}) {
    const reducedMotion = typeof opts.reducedMotion === 'boolean'
      ? opts.reducedMotion
      : isReducedMotionPreferred(opts.window);
    const durationMs = clampFinite(opts.durationMs, 0, 2000, VERTICAL_BAR_DEFAULTS.durationMs);
    const easing = typeof opts.easing === 'string' && opts.easing.trim()
      ? opts.easing.trim()
      : VERTICAL_BAR_DEFAULTS.easing;
    const px = clampFinite(barMetric?.px, 1, 400, VERTICAL_BAR_DEFAULTS.zeroPx);
    const staticBar = Boolean(reducedMotion || !barMetric || barMetric.missing || barMetric.isZero || durationMs <= 0);
    const fromScale = staticBar
      ? 1
      : clampFinite(opts.fromScaleY, 0.05, 0.99, VERTICAL_BAR_DEFAULTS.initialRiseScaleY);

    return {
      height: `${px}px`,
      transformOrigin: 'bottom center',
      fromTransform: `scaleY(${fromScale})`,
      toTransform: 'scaleY(1)',
      transition: staticBar ? 'none' : `transform ${durationMs}ms ${easing}`,
      willChange: staticBar ? 'auto' : 'transform',
      reducedMotion: Boolean(reducedMotion),
      animate: !staticBar
    };
  }

  /**
   * 将 GPU transform: scaleY(...) 顺滑生长微动效应用到纵向柱体 DOM 节点（支持 prefers-reduced-motion 直切与卸载清理）
   */
  function applyVerticalBarTransition(barEl, barMetric, opts = {}) {
    if (!barEl || !barEl.style) return () => {};
    const props = buildVerticalBarStyleProps(barMetric, opts);
    barEl.style.height = props.height;
    barEl.style.transformOrigin = props.transformOrigin;
    barEl.setAttribute?.('data-bar-px', String(clampFinite(barMetric?.px, 1, 400, VERTICAL_BAR_DEFAULTS.zeroPx)));
    barEl.setAttribute?.('data-bar-scale-y', String(barMetric?.scaleY ?? 1));
    if (barMetric?.extremeClipped) barEl.setAttribute?.('data-extreme-clipped', 'true');
    else barEl.removeAttribute?.('data-extreme-clipped');

    if (!props.animate) {
      barEl.style.transition = 'none';
      barEl.style.willChange = 'auto';
      barEl.style.transform = props.toTransform;
      return () => {};
    }

    const winObj = opts.window || (typeof window !== 'undefined' ? window : null);
    const rafFn = typeof winObj?.requestAnimationFrame === 'function'
      ? winObj.requestAnimationFrame.bind(winObj)
      : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    const cancelRafFn = typeof winObj?.cancelAnimationFrame === 'function'
      ? winObj.cancelAnimationFrame.bind(winObj)
      : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);

    let rafId = null;
    let cleanupTimer = null;
    let cancelled = false;

    barEl.style.willChange = props.willChange;
    barEl.style.transition = 'none';
    barEl.style.transform = props.fromTransform;

    const commitFinal = () => {
      if (cancelled) return;
      barEl.style.transition = props.transition;
      barEl.style.transform = props.toTransform;
      const durMs = clampFinite(opts.durationMs, 0, 2000, VERTICAL_BAR_DEFAULTS.durationMs);
      cleanupTimer = setTimeout(() => {
        cleanupTimer = null;
        if (!cancelled && barEl.style) {
          barEl.style.willChange = 'auto';
        }
      }, durMs + 40);
    };

    if (rafFn) {
      rafId = rafFn(() => {
        rafId = null;
        commitFinal();
      });
    } else {
      commitFinal();
    }

    return () => {
      cancelled = true;
      if (rafId !== null && cancelRafFn) {
        try { cancelRafFn(rafId); } catch { }
        rafId = null;
      }
      if (cleanupTimer !== null) {
        clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
    };
  }

  /**
   * 基于 buildDailyComparison 结果一次性构建三组纵向对比柱图模型（tokens / 5h / 7d）
   */
  function buildComparisonChartModel(cmp, opts = {}) {
    return {
      tokens: computeVerticalBarMetrics(cmp?.today?.tokens, cmp?.yesterdaySameTime?.tokens, opts),
      q5: computeVerticalBarMetrics(cmp?.today?.q5, cmp?.yesterdaySameTime?.q5, opts),
      q7: computeVerticalBarMetrics(cmp?.today?.q7, cmp?.yesterdaySameTime?.q7, opts)
    };
  }

  /**
   * 生成今日 / 昨日同时刻 / 昨日全天对比。
   * tokensByDay：账本 dailyMap（{ 'YYYY-MM-DD': { input, cache, output, total } }）
   * options.intradayBackfill：后端权威账本与任务历史的 1 分钟 / 5 分钟稀疏分时回填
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

    const rawBf = options?.intradayBackfill && typeof options.intradayBackfill === 'object'
      ? options.intradayBackfill
      : null;
    const bf = rawBf && (!rawBf.yesterdayKey || rawBf.yesterdayKey === yKey) ? rawBf : null;
    const bfBucketMinutes = bf
      ? (isFiniteNum(bf.bucketMinutes) ? Number(bf.bucketMinutes) : (bf.yesterdayTokenBuckets1m ? 1 : 5))
      : 1;
    const yTokBuckets = bf ? (bf.yesterdayTokenBuckets1m || bf.yesterdayTokenBuckets5m || null) : null;
    const tQ5Buckets = bf ? (bf.todayQuota5hBuckets1m || bf.todayQuota5hBuckets5m || null) : null;
    const tQ7Buckets = bf ? (bf.todayQuota7dBuckets1m || bf.todayQuota7dBuckets5m || null) : null;
    const yQ5Buckets = bf ? (bf.yesterdayQuota5hBuckets1m || bf.yesterdayQuota5hBuckets5m || null) : null;
    const yQ7Buckets = bf ? (bf.yesterdayQuota7dBuckets1m || bf.yesterdayQuota7dBuckets5m || null) : null;
    const hasYTokBuckets = hasNonEmptySparseBuckets(yTokBuckets);
    const hasYQ5Buckets = hasNonEmptySparseBuckets(yQ5Buckets);
    const hasYQ7Buckets = hasNonEmptySparseBuckets(yQ7Buckets);

    const q5Live = sumQuota(todayRec, '5h');
    const q7Live = sumQuota(todayRec, 'weekly');
    const tQ5BackfillTotal = bf ? (isFiniteNum(bf.todayQuota5hTotal) ? Number(bf.todayQuota5hTotal) : sumAllSparseBuckets(tQ5Buckets)) : 0;
    const tQ7BackfillTotal = bf ? (isFiniteNum(bf.todayQuota7dTotal) ? Number(bf.todayQuota7dTotal) : sumAllSparseBuckets(tQ7Buckets)) : 0;
    const q5 = q5Live.pp !== null
      ? q5Live
      : (tQ5BackfillTotal > 0 ? { pp: Number(tQ5BackfillTotal.toFixed(4)), estimated: true } : q5Live);
    const q7 = q7Live.pp !== null
      ? q7Live
      : (tQ7BackfillTotal > 0 ? { pp: Number(tQ7BackfillTotal.toFixed(4)), estimated: true } : q7Live);

    const yFullTokens = tokYFull
      ? (isFiniteNum(tokYFull.total) ? Number(tokYFull.total) : (Number(tokYFull.input || 0) + yCacheWrite + Number(tokYFull.cache || 0) + Number(tokYFull.output || 0)))
      : (hasYTokBuckets ? Math.round(sumAllSparseBuckets(yTokBuckets)) : (bf?.hasHistoryBeforeToday ? 0 : null));

    const yFull5Live = sumQuota(yRec, '5h');
    const yFull7Live = sumQuota(yRec, 'weekly');
    const yQ5BackfillTotal = bf ? (isFiniteNum(bf.yesterdayQuota5hTotal) ? Number(bf.yesterdayQuota5hTotal) : sumAllSparseBuckets(yQ5Buckets)) : 0;
    const yQ7BackfillTotal = bf ? (isFiniteNum(bf.yesterdayQuota7dTotal) ? Number(bf.yesterdayQuota7dTotal) : sumAllSparseBuckets(yQ7Buckets)) : 0;
    const yFull5 = yFull5Live.pp !== null
      ? yFull5Live
      : (yQ5BackfillTotal > 0
        ? { pp: Number(yQ5BackfillTotal.toFixed(4)), estimated: true }
        : (bf?.hasHistoryBeforeToday && yFullTokens === 0 ? { pp: 0, estimated: false } : yFull5Live));
    const yFull7 = yFull7Live.pp !== null
      ? yFull7Live
      : (yQ7BackfillTotal > 0
        ? { pp: Number(yQ7BackfillTotal.toFixed(4)), estimated: true }
        : (bf?.hasHistoryBeforeToday && yFullTokens === 0 ? { pp: 0, estimated: false } : yFull7Live));

    let ySameTok = valueAtTimeOfDay(yRec?.checkpoints, 'tokens', tod);
    if (bf) {
      if (hasYTokBuckets) {
        const val = sumSparseBucketsUpTo(yTokBuckets, tod, bfBucketMinutes);
        ySameTok = { value: val, estimated: false };
      } else if (bf.hasHistoryBeforeToday && (yFullTokens === 0 || yFullTokens === null)) {
        ySameTok = { value: 0, estimated: false };
      }
    }

    const resolveYesterdaySameQuota = (field, yBuckets, hasBuckets, yFullSlot) => {
      const fromCp = valueAtTimeOfDay(yRec?.checkpoints, field, tod);
      if (fromCp) return fromCp;
      if (!bf) return null;
      if (hasBuckets) {
        return { value: Number(sumSparseBucketsUpTo(yBuckets, tod, bfBucketMinutes).toFixed(4)), estimated: true };
      }
      // 权威账本确认昨日在 tod 之前无任何消耗（且该账号已有历史或昨日已有后续检查点）→ 昨日同刻确凿为 0
      if (ySameTok && ySameTok.value === 0 && (bf.hasHistoryBeforeToday || (yRec?.checkpoints?.length > 0) || yFullSlot.pp === 0)) {
        return { value: 0, estimated: false };
      }
      return null;
    };
    const ySame5 = resolveYesterdaySameQuota('q5', yQ5Buckets, hasYQ5Buckets, yFull5);
    const ySame7 = resolveYesterdaySameQuota('q7', yQ7Buckets, hasYQ7Buckets, yFull7);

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
    const comparison = {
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
    comparison.chartMetrics = buildComparisonChartModel(comparison, options?.chartOptions || {});
    return comparison;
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
    VERTICAL_BAR_DEFAULTS,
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
    mergeStates,
    sumSparseBucketsUpTo,
    safeDivide,
    isReducedMotionPreferred,
    computeVerticalBarMetrics,
    buildVerticalBarStyleProps,
    applyVerticalBarTransition,
    buildComparisonChartModel,
    buildDailyComparison,
    loadState,
    saveState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (rootScope && typeof rootScope === 'object') rootScope.AGDailyUsageCompare = exported;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
