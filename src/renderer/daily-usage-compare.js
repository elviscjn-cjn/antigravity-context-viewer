'use strict';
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
  function localDayDurationMs(ts, tzOffsetMinutes = null) {
    if (isFiniteNum(tzOffsetMinutes)) return 86400000;
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return 86400000;
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const nextStart = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const span = nextStart - start;
    return Number.isFinite(span) && span > 0 ? span : 86400000;
  }
  function dayKeyDurationMs(dayKey, tzOffsetMinutes = null) {
    if (isFiniteNum(tzOffsetMinutes)) return 86400000;
    const parts = String(dayKey || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return 86400000;
    const start = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
    const nextStart = new Date(parts[0], parts[1] - 1, parts[2] + 1).getTime();
    const span = nextStart - start;
    return Number.isFinite(span) && span > 0 ? span : 86400000;
  }
  function resolveDayDurationMs(dayDurationOrRef) {
    if (isFiniteNum(dayDurationOrRef)) {
      const n = Number(dayDurationOrRef);
      if (n > 0 && n <= 48 * 3600000) return n;
      if (n > 48 * 3600000) return localDayDurationMs(n);
    }
    if (typeof dayDurationOrRef === 'string' && dayDurationOrRef.trim()) {
      return dayKeyDurationMs(dayDurationOrRef.trim());
    }
    if (dayDurationOrRef && typeof dayDurationOrRef === 'object') {
      if (isFiniteNum(dayDurationOrRef.dayDurationMs) && Number(dayDurationOrRef.dayDurationMs) > 0) {
        return Number(dayDurationOrRef.dayDurationMs);
      }
      const tz = isFiniteNum(dayDurationOrRef.tzOffsetMinutes) ? Number(dayDurationOrRef.tzOffsetMinutes) : null;
      if (isFiniteNum(dayDurationOrRef.dayStartMs)) return localDayDurationMs(Number(dayDurationOrRef.dayStartMs), tz);
      if (isFiniteNum(dayDurationOrRef.ts)) return localDayDurationMs(Number(dayDurationOrRef.ts), tz);
      if (typeof dayDurationOrRef.dayKey === 'string' && dayDurationOrRef.dayKey.trim()) {
        return dayKeyDurationMs(dayDurationOrRef.dayKey.trim(), tz);
      }
    }
    return localDayDurationMs(Date.now());
  }
  function previousDayKey(ts, tzOffsetMinutes = null) {
    const start = localDayStartMs(ts, tzOffsetMinutes);
    return localDayKey(start - 12 * 3600 * 1000, tzOffsetMinutes);
  }

  function createEmptyState() {
    return { schemaVersion: 1, accounts: {} };
  }

  function resolveExistingAccountKey(state, accountKey) {
    if (!accountKey) return accountKey;
    const trimmed = String(accountKey).trim();
    if (!trimmed) return '';
    if (!state?.accounts) return trimmed;
    if (Object.prototype.hasOwnProperty.call(state.accounts, trimmed)) return trimmed;
    const targetLower = trimmed.toLowerCase();
    for (const k of Object.keys(state.accounts)) {
      if (k.trim().toLowerCase() === targetLower) return k;
    }
    return trimmed;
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

  function applyQuotaSnapshot(state, snap) {
    const applied = [];
    if (!state || !snap || !snap.accountScopeKey || snap.isFresh === false) return applied;
    const resolvedAcctKey = resolveExistingAccountKey(state, snap.accountScopeKey);
    if (!resolvedAcctKey) return applied;
    const ts = Number(snap.fetchedAtMs);
    if (!Number.isFinite(ts) || ts <= 0) return applied;
    let acct = state.accounts?.[resolvedAcctKey] || null;
    const dayKey = localDayKey(ts);
    let day = acct?.days?.[dayKey] || null;
    const getOrCreateAcct = () => (acct || (acct = ensureAccount(state, resolvedAcctKey)));
    const getOrCreateDay = () => (day || (day = ensureDay(getOrCreateAcct(), dayKey, state)));
    let recordedBuckets = 0;
    for (const [poolKey, pool] of Object.entries(snap.pools || {})) {
      if (!pool || pool.noPermission) continue;
      for (const wk of WINDOWS) {
        const b = pool.buckets?.[wk];
        if (!b || !isFiniteNum(b.remainingFraction)) continue;
        const key = `${poolKey}|${wk}`;
        const prev = acct?.last?.[key];
        if (prev && ts <= prev.ts) continue;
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
              && resetElapsedMs <= 5 * 60 * 1000
              && prevFloor < 1 - 1e-9
              && curFrac <= prevFloor + 1e-9;
            if (transientResetZero || stalePreResetBalance) {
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
              const activeDay = getOrCreateDay();
              if (!activeDay.quota[poolKey]) activeDay.quota[poolKey] = {};
              const slot = activeDay.quota[poolKey][wk] || { pp: 0, events: 0, estimated: false };
              const pendingEst = Number(slot.pendingEstimatedPp) || 0;
              const baseRealPp = Math.max(0, (Number(slot.pp) || 0) - pendingEst);
              slot.pp = Number((baseRealPp + pp).toFixed(6));
              slot.pendingEstimatedPp = 0;
              slot.events += 1;
              slot.estimated = Boolean(crossesMidnight);
              if (crossesMidnight) { activeDay.estimated = true; }
              activeDay.quota[poolKey][wk] = slot;
              applied.push({ dayKey, poolKey, window: wk, pp, crossesMidnight, replacedEstimatedPp: pendingEst });
            } else if (curFrac - prevFloor > 0.05) {
              cur.minFrac = curFrac;
              cur.minTs = ts;
            } else if (curFrac - prevFloor > 1e-9) {
              cur.minFrac = prevFloor;
              cur.minTs = prevFloorTs;
            } else {
              cur.minFrac = prevFloor;
              cur.minTs = ts;
            }
          }
          else if (day?.quota?.[poolKey]?.[wk]?.pendingEstimatedPp) {
            day.quota[poolKey][wk].pendingEstimatedPp = 0;
          }
        }
        getOrCreateAcct().last[key] = cur;
        recordedBuckets += 1;
      }
    }
    if (recordedBuckets > 0) {
      const activeDay = getOrCreateDay();
      activeDay.samples += 1;
      if (!Number.isFinite(activeDay.firstTs) || ts < activeDay.firstTs) activeDay.firstTs = ts;
      let anyEst = false;
      for (const wins of Object.values(activeDay.quota || {})) {
        for (const s of Object.values(wins || {})) {
          if (s && s.estimated) { anyEst = true; break; }
        }
        if (anyEst) break;
      }
      activeDay.estimated = anyEst;
    }
    return applied;
  }

  function applyEstimatedTurnQuota(state, { accountKey, poolKey, windowKey, pp, ts = Date.now() } = {}) {
    if (!state || !accountKey || !poolKey || !windowKey) return false;
    const resolvedKey = resolveExistingAccountKey(state, accountKey);
    if (!resolvedKey) return false;
    const val = Number(pp);
    const at = Number(ts);
    if (!Number.isFinite(val) || val <= 0 || !Number.isFinite(at) || at <= 0) return false;
    const acct = ensureAccount(state, resolvedKey);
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

  function reconcileDailyUsageFromRealSnapshot(state, realSnap, { adjustments = [], tokensNow = null } = {}) {
    if (!state || !realSnap || !realSnap.accountScopeKey) return { applied: [], checkpoint: null };
    const resolvedKey = resolveExistingAccountKey(state, realSnap.accountScopeKey);
    if (!resolvedKey) return { applied: [], checkpoint: null };
    const applied = applyQuotaSnapshot(state, realSnap);
    const ts = Number(realSnap.fetchedAtMs) || Date.now();
    const acct = ensureAccount(state, resolvedKey);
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
    if (!any) return { pp: dayRec.samples > 0 ? 0 : null, estimated };
    return { pp: Number(total.toFixed(4)), estimated };
  }

  function recordCheckpoint(state, accountKey, ts, tokens) {
    if (!state || !accountKey || !Number.isFinite(Number(ts))) return null;
    const resolvedKey = resolveExistingAccountKey(state, accountKey);
    if (!resolvedKey) return null;
    const acct = ensureAccount(state, resolvedKey);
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
    const nowDate = new Date(Number(nowMs));
    if (Number.isNaN(nowDate.getTime())) return;
    const cutoff = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - KEEP_DAYS).getTime();
    for (const acct of Object.values(state?.accounts || {})) {
      for (const dk of Object.keys(acct.days || {})) {
        const parts = dk.split('-').map(Number);
        const t = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
        if (t < cutoff) delete acct.days[dk];
      }
    }
  }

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

  function sumSparseBucketsUpTo(buckets, todMs, bucketMinutes = 1, dayDurationOrRef = null) {
    if (!buckets || typeof buckets !== 'object') return 0;
    const stepMs = Math.max(1, Number(bucketMinutes) || 1) * 60000;
    const daySpanMs = resolveDayDurationMs(dayDurationOrRef);
    const clampedTod = Math.max(0, Math.min(daySpanMs, Number(todMs) || 0));
    const exactIdx = clampedTod / stepMs;
    const curIdx = Math.floor(exactIdx);
    const partial = clampedTod >= daySpanMs - 1000 ? 1 : (exactIdx - curIdx);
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

  function hasRecordedQuotaWindow(dayRec, windowKey) {
    if (!dayRec || !dayRec.quota || typeof dayRec.quota !== 'object') return false;
    for (const wins of Object.values(dayRec.quota)) {
      if (wins && wins[windowKey]) return true;
    }
    return false;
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

  function isReducedMotionPreferred(winObj) {
    try {
      const w = winObj || (typeof window !== 'undefined' ? window : null);
      if (w && typeof w.matchMedia === 'function') {
        return Boolean(w.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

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

  function buildComparisonChartModel(cmp, opts = {}) {
    return {
      tokens: computeVerticalBarMetrics(cmp?.today?.tokens, cmp?.yesterdaySameTime?.tokens, opts),
      q5: computeVerticalBarMetrics(cmp?.today?.q5, cmp?.yesterdaySameTime?.q5, opts),
      q7: computeVerticalBarMetrics(cmp?.today?.q7, cmp?.yesterdaySameTime?.q7, opts)
    };
  }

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
      ? (isFiniteNum(bf.bucketMinutes)
        ? Number(bf.bucketMinutes)
        : ((bf.yesterdayTokenBuckets1m || bf.todayQuota5hBuckets1m || bf.todayQuota7dBuckets1m || bf.yesterdayQuota5hBuckets1m || bf.yesterdayQuota7dBuckets1m) ? 1 : 5))
      : 1;
    const yTokBuckets = bf ? (bf.yesterdayTokenBuckets1m || bf.yesterdayTokenBuckets5m || null) : null;
    const tQ5Buckets = bf ? (bf.todayQuota5hBuckets1m || bf.todayQuota5hBuckets5m || null) : null;
    const tQ7Buckets = bf ? (bf.todayQuota7dBuckets1m || bf.todayQuota7dBuckets5m || null) : null;
    const yQ5Buckets = bf ? (bf.yesterdayQuota5hBuckets1m || bf.yesterdayQuota5hBuckets5m || null) : null;
    const yQ7Buckets = bf ? (bf.yesterdayQuota7dBuckets1m || bf.yesterdayQuota7dBuckets5m || null) : null;
    const hasYTokBuckets = hasNonEmptySparseBuckets(yTokBuckets);
    const hasYQ5Buckets = hasNonEmptySparseBuckets(yQ5Buckets);
    const hasYQ7Buckets = hasNonEmptySparseBuckets(yQ7Buckets);

    const yDayDurationMs = dayKeyDurationMs(yKey, tzOffsetMinutes);
    const hasToday5 = hasRecordedQuotaWindow(todayRec, '5h');
    const hasToday7 = hasRecordedQuotaWindow(todayRec, 'weekly');
    const q5Live = sumQuota(todayRec, '5h');
    const q7Live = sumQuota(todayRec, 'weekly');
    const tQ5BackfillTotal = bf ? (isFiniteNum(bf.todayQuota5hTotal) ? Number(bf.todayQuota5hTotal) : sumAllSparseBuckets(tQ5Buckets)) : 0;
    const tQ7BackfillTotal = bf ? (isFiniteNum(bf.todayQuota7dTotal) ? Number(bf.todayQuota7dTotal) : sumAllSparseBuckets(tQ7Buckets)) : 0;
    const q5 = hasToday5
      ? q5Live
      : (tQ5BackfillTotal > 0 ? { pp: Number(tQ5BackfillTotal.toFixed(4)), estimated: true } : q5Live);
    const q7 = hasToday7
      ? q7Live
      : (tQ7BackfillTotal > 0 ? { pp: Number(tQ7BackfillTotal.toFixed(4)), estimated: true } : q7Live);

    const yFullTokens = tokYFull
      ? (isFiniteNum(tokYFull.total) ? Number(tokYFull.total) : (Number(tokYFull.input || 0) + yCacheWrite + Number(tokYFull.cache || 0) + Number(tokYFull.output || 0)))
      : (hasYTokBuckets ? Math.round(sumAllSparseBuckets(yTokBuckets)) : (bf?.hasHistoryBeforeToday ? 0 : null));

    const hasY5 = hasRecordedQuotaWindow(yRec, '5h');
    const hasY7 = hasRecordedQuotaWindow(yRec, 'weekly');
    const yFull5Live = sumQuota(yRec, '5h');
    const yFull7Live = sumQuota(yRec, 'weekly');
    const yQ5BackfillTotal = bf ? (isFiniteNum(bf.yesterdayQuota5hTotal) ? Number(bf.yesterdayQuota5hTotal) : sumAllSparseBuckets(yQ5Buckets)) : 0;
    const yQ7BackfillTotal = bf ? (isFiniteNum(bf.yesterdayQuota7dTotal) ? Number(bf.yesterdayQuota7dTotal) : sumAllSparseBuckets(yQ7Buckets)) : 0;
    const yFull5 = hasY5
      ? yFull5Live
      : (yQ5BackfillTotal > 0
        ? { pp: Number(yQ5BackfillTotal.toFixed(4)), estimated: true }
        : (yFull5Live.pp !== null
          ? yFull5Live
          : (bf?.hasHistoryBeforeToday && yFullTokens === 0 ? { pp: 0, estimated: false } : yFull5Live)));
    const yFull7 = hasY7
      ? yFull7Live
      : (yQ7BackfillTotal > 0
        ? { pp: Number(yQ7BackfillTotal.toFixed(4)), estimated: true }
        : (yFull7Live.pp !== null
          ? yFull7Live
          : (bf?.hasHistoryBeforeToday && yFullTokens === 0 ? { pp: 0, estimated: false } : yFull7Live)));

    let ySameTok = valueAtTimeOfDay(yRec?.checkpoints, 'tokens', tod);
    if (bf) {
      if (hasYTokBuckets) {
        const val = sumSparseBucketsUpTo(yTokBuckets, tod, bfBucketMinutes, yDayDurationMs);
        ySameTok = { value: val, estimated: false };
      } else if (bf.hasHistoryBeforeToday && (yFullTokens === 0 || yFullTokens === null)) {
        ySameTok = { value: 0, estimated: false };
      }
    }

    const resolveYesterdaySameQuota = (field, yBuckets, hasBuckets, yFullSlot, hasRecordedWindow) => {
      const fromCp = valueAtTimeOfDay(yRec?.checkpoints, field, tod);
      if (fromCp && (hasRecordedWindow || Number(fromCp.value) > 0)) return fromCp;
      if (bf && hasBuckets) {
        const bfVal = Number(sumSparseBucketsUpTo(yBuckets, tod, bfBucketMinutes, yDayDurationMs).toFixed(4));
        if (bfVal > 0 || !fromCp) {
          return { value: bfVal, estimated: true };
        }
      }
      if (fromCp) return fromCp;
      if (!bf) return null;
      if (ySameTok && ySameTok.value === 0 && (bf.hasHistoryBeforeToday || (yRec?.checkpoints?.length > 0) || yFullSlot.pp === 0)) {
        return { value: 0, estimated: false };
      }
      return null;
    };
    const ySame5 = resolveYesterdaySameQuota('q5', yQ5Buckets, hasYQ5Buckets, yFull5, hasY5);
    const ySame7 = resolveYesterdaySameQuota('q7', yQ7Buckets, hasYQ7Buckets, yFull7, hasY7);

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
      accountKey: resolvedAcctKey,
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
    localDayDurationMs,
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
