(function (root) {
  'use strict';

  const AUTHORITATIVE_QUOTA_SOURCE = 'host_quota_summary';
  const DEFAULT_SYNC_WINDOW_MS = 90000;
  const DEFAULT_STALE_SNAPSHOT_MS = 180000;
  const RESET_TIME_SHIFT_TOLERANCE_MS = 60000;
  const MAX_TRACKER_ACCOUNTS = 64;
  const FRACTION_EPSILON = 1e-7;

  function toPositiveMsOrNull(val) {
    if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return null;
    return (n > 1e9 && n < 1e11) ? Math.trunc(n * 1000) : Math.trunc(n);
  }

  function normalizeAccountScopeKey(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    return clean || null;
  }

  function isSameAccountScope(a, b) {
    const na = normalizeAccountScopeKey(a);
    const nb = normalizeAccountScopeKey(b);
    return Boolean(na && nb && na === nb);
  }

  const WINDOW_DISPLAY_MAP = Object.freeze({
    '5h': '5H',
    'weekly': '7D',
    '7d': '7D',
    'daily': '24H',
    '24h': '24H'
  });

  function formatQuotaWindowDisplayTag(raw) {
    if (raw && typeof raw === 'object') {
      const candidate = raw.windowDisplay || raw.windowShort || raw.windowKey || raw.window || '';
      return formatQuotaWindowDisplayTag(candidate);
    }
    const clean = String(raw || '').trim();
    if (!clean) return '';
    const low = clean.toLowerCase();
    if (WINDOW_DISPLAY_MAP[low]) return WINDOW_DISPLAY_MAP[low];
    if (/^\d+[hdw]$/i.test(clean)) return clean.toUpperCase();
    return clean;
  }

  function normalizeWindowKey(raw) {
    const low = String(raw || '').trim().toLowerCase();
    if (low === '5h' || low.includes('5h') || low.includes('five')) return '5h';
    if (low === 'weekly' || low === '7d' || low.includes('week') || low.includes('7d')) return 'weekly';
    return null;
  }

  function maskAccountIdentity(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return clean.length <= 4 ? '***' : `${clean.slice(0, 2)}***${clean.slice(-2)}`;
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx + 1);
    const maskedLocal = local.length <= 4
      ? `${local.slice(0, 1)}***`
      : `${local.slice(0, 2)}***${local.slice(-2)}`;
    return `${maskedLocal}@${domain}`;
  }

  function inferPrecisionDecimals(fraction) {
    if (fraction === null || fraction === undefined || !Number.isFinite(Number(fraction))) return 0;
    const pct = Number(fraction) * 100;
    const s = String(pct);
    const dot = s.indexOf('.');
    if (dot < 0) return 0;
    const fracPart = s.slice(dot + 1).replace(/0+$/, '');
    return Math.min(5, fracPart.length);
  }

  function roundDeltaPp(rawDelta, beforeFrac, afterFrac) {
    if (!Number.isFinite(rawDelta)) return null;
    const dec = Math.max(inferPrecisionDecimals(beforeFrac), inferPrecisionDecimals(afterFrac), 1);
    const clampedDec = Math.min(5, Math.max(1, dec));
    const factor = Math.pow(10, clampedDec);
    const rounded = Math.round(rawDelta * factor) / factor;
    return Object.is(rounded, -0) ? 0 : rounded;
  }

  function formatPpNumber(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '';
    const n = Number(val);
    if (Math.abs(n) < 1e-6) return '0';
    if (Math.abs(n - Math.round(n)) < 1e-4) return String(Math.round(n));
    if (Math.abs(n) >= 1) return Number(n.toFixed(1)).toString();
    if (Math.abs(n) >= 0.05) return Number(n.toFixed(2)).toString();
    return Number(n.toFixed(4)).toString();
  }

  function normalizePoolKey(rawPoolKey) {
    const clean = String(rawPoolKey || '').trim().toLowerCase();
    if (!clean) return null;
    if (
      clean === 'shared_gemini_main'
      || clean === 'shared_3p_pool'
      || clean === 'shared_gemini_argon'
      || clean === 'shared_gemini_carbon'
    ) {
      return clean;
    }
    const dashed = clean.replace(/[\s_]+/g, '-');
    if (dashed.includes('gemini-4-carbon') || dashed.includes('carbon') || /(?:^|-)m670(?:-|$)/.test(dashed)) {
      return 'shared_gemini_carbon';
    }
    if (dashed.includes('gemini-4-argon') || dashed.includes('argon') || /(?:^|-)(?:m417|m668)(?:-|$)/.test(dashed) || dashed.includes('orchestrator')) {
      return 'shared_gemini_argon';
    }
    if (
      dashed.includes('gemini-4-neon')
      || dashed.includes('gemini-4-hydrogen')
      || dashed.includes('gemini-4-flash')
      || dashed.includes('gemini-3.8-flash')
      || dashed.includes('gemini-3.5-pro')
      || dashed.includes('gemini-3-pro')
      || dashed.includes('gemini-3-flash')
    ) {
      return 'shared_gemini_main';
    }
    if (
      dashed.includes('claude')
      || dashed.includes('sonnet')
      || dashed.includes('opus')
      || dashed.includes('haiku')
      || dashed.includes('gpt')
      || dashed.includes('3p')
    ) {
      return 'shared_3p_pool';
    }
    return clean;
  }

  function resolvePoolFromSnapshot(snap, poolKey) {
    const pools = snap?.pools;
    if (!pools || !poolKey) return null;
    if (pools[poolKey]) return pools[poolKey];
    if ((poolKey === 'shared_gemini_argon' || poolKey === 'shared_gemini_carbon') && pools.shared_gemini_main) {
      return pools.shared_gemini_main;
    }
    return null;
  }

  /**
   * 规范化宿主额度快照为共享契约 QuotaSnapshotSample
   * 严格区分 host_quota_summary (RetrieveUserQuotaSummary) 与 host_user_status (GetUserStatus)，防止跨源相减产生偏差
   */
  function normalizeHostQuotaSnapshot(hostQuotaResult, opts = {}) {
    if (!hostQuotaResult || typeof hostQuotaResult !== 'object') return null;
    const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
    const staleThresholdMs = Number.isFinite(Number(opts.staleThresholdMs))
      ? Number(opts.staleThresholdMs)
      : DEFAULT_STALE_SNAPSHOT_MS;

    const fetchedAtMs = toPositiveMsOrNull(hostQuotaResult.fetchedAtMs)
      ?? toPositiveMsOrNull(hostQuotaResult.snapshot?.fetchedAtMs)
      ?? nowMs;

    const accountScopeKey = String(
      opts.accountScopeKey
      || hostQuotaResult.accountScopeKey
      || ''
    ).trim() || null;

    const accountMasked = opts.accountMasked
      || hostQuotaResult.accountMasked
      || maskAccountIdentity(hostQuotaResult.email)
      || null;

    const isRejected = Boolean(
      hostQuotaResult.staleDiscarded === true
      || hostQuotaResult.accountIdentityMismatch === true
      || hostQuotaResult.identityVerified === false
      || hostQuotaResult.forceRefreshFallback === true
      || hostQuotaResult.dataFreshness === 'host_cache_fallback'
      || hostQuotaResult.dataFreshness === 'error_fallback'
      || hostQuotaResult.dataFreshness === 'stale_discarded'
      || hostQuotaResult.dataFreshness === 'account_mismatch'
      || hostQuotaResult.dataFreshness === 'unverified_identity'
      || hostQuotaResult.ok === false
    );

    const ageMs = Math.max(0, nowMs - fetchedAtMs);
    const isFresh = !isRejected && ageMs <= staleThresholdMs;

    const snap = hostQuotaResult.snapshot && typeof hostQuotaResult.snapshot === 'object'
      ? hostQuotaResult.snapshot
      : hostQuotaResult;

    const rawPools = Array.isArray(snap?.pools) ? snap.pools : [];
    const pools = {};
    let hasAuthoritativeSummary = false;

    for (const p of rawPools) {
      if (!p || typeof p !== 'object') continue;
      const poolKey = normalizePoolKey(p.poolKey) || String(p.poolKey || '').trim();
      if (!poolKey) continue;
      const sourceType = p.sourceType || opts.source || null;
      const poolSource = (sourceType === 'quota_summary_and_configs' || sourceType === AUTHORITATIVE_QUOTA_SOURCE)
        ? AUTHORITATIVE_QUOTA_SOURCE
        : (sourceType === 'model_configs_only' || sourceType === 'host_user_status'
          ? 'host_user_status'
          : (opts.source || AUTHORITATIVE_QUOTA_SOURCE));

      if (poolSource === AUTHORITATIVE_QUOTA_SOURCE) hasAuthoritativeSummary = true;

      const buckets = {};
      const bucketList = Array.isArray(p.buckets) ? p.buckets : [];
      for (const b of bucketList) {
        if (!b || typeof b !== 'object') continue;
        const wk = normalizeWindowKey(b.windowKey || b.windowShort || b.window || b.bucketId);
        if (!wk) continue;
        const hasFrac = b.remainingFraction !== null && b.remainingFraction !== undefined && Number.isFinite(Number(b.remainingFraction));
        const frac = hasFrac ? Math.max(0, Math.min(1, Number(b.remainingFraction))) : null;
        const pct = frac !== null ? Number((frac * 100).toFixed(6)) : null;
        const resetTimeIso = typeof (b.resetTimeIso || b.resetTime || b.reset_time) === 'string' && (b.resetTimeIso || b.resetTime || b.reset_time).trim()
          ? String(b.resetTimeIso || b.resetTime || b.reset_time).trim()
          : null;
        const parsedResetMs = toPositiveMsOrNull(b.resetAtMs)
          ?? (resetTimeIso ? toPositiveMsOrNull(Date.parse(resetTimeIso)) : null);
        const resetAtMs = parsedResetMs;
        const bucketSource = b.fractionSource === 'client_config'
          ? 'host_user_status'
          : poolSource;

        buckets[wk] = {
          bucketId: b.bucketId || `${poolKey}:${wk}`,
          windowKey: wk,
          windowDisplay: formatQuotaWindowDisplayTag(wk),
          remainingFraction: frac,
          remainingPct: pct,
          precisionDecimals: inferPrecisionDecimals(frac),
          resetTimeIso,
          resetAtMs,
          source: bucketSource
        };
      }

      pools[poolKey] = {
        poolKey,
        title: p.title || poolKey,
        noPermission: Boolean(p.noPermission),
        source: poolSource,
        buckets
      };
    }

    const effectiveSource = opts.source
      || (isRejected && hostQuotaResult.dataFreshness === 'host_cache_fallback'
        ? 'host_cache_fallback'
        : (hasAuthoritativeSummary ? AUTHORITATIVE_QUOTA_SOURCE : 'host_user_status'));

    return {
      schemaVersion: 1,
      accountScopeKey,
      accountMasked,
      source: effectiveSource,
      dataFreshness: hostQuotaResult.dataFreshness || (isFresh ? 'host_default' : 'stale'),
      fetchedAtMs,
      isFresh,
      pools
    };
  }

  function makeBucketSnapRef(bucket, fetchedAtMs) {
    if (!bucket) return null;
    return {
      bucketId: bucket.bucketId || null,
      remainingFraction: bucket.remainingFraction,
      remainingPct: bucket.remainingPct,
      sampledAtMs: fetchedAtMs,
      resetTimeIso: bucket.resetTimeIso || null,
      resetAtMs: bucket.resetAtMs ?? null,
      source: bucket.source || null
    };
  }

  function evaluateSingleWindowDelta({
    windowKey,
    startSnap,
    endSnap,
    poolKey,
    taskStatus = 'completed',
    concurrentTaskIds = [],
    syncWindowDeadlineMs = null,
    nowMs = Date.now(),
    accountSwitched = false
  }) {
    const windowDisplay = formatQuotaWindowDisplayTag(windowKey);
    const base = {
      windowKey,
      windowDisplay,
      status: 'unavailable',
      attributionKind: 'unavailable',
      isApportionable: false,
      deltaPp: null,
      before: null,
      after: null,
      reasonCode: null,
      concurrentTaskIds: Array.isArray(concurrentTaskIds) ? concurrentTaskIds.slice() : [],
      syncWindowDeadlineMs: syncWindowDeadlineMs ?? null,
      settled: false
    };

    if (accountSwitched) {
      return {
        ...base,
        status: 'account_switched',
        reasonCode: 'account_changed_mid_task',
        settled: true
      };
    }

    if (!startSnap || !startSnap.pools || !poolKey) {
      return {
        ...base,
        status: 'missing_start',
        reasonCode: 'missing_pre_task_snapshot',
        settled: taskStatus !== 'running'
      };
    }

    const startPool = resolvePoolFromSnapshot(startSnap, poolKey);
    const startBucket = startPool?.buckets?.[windowKey] || null;
    if (startPool?.noPermission) {
      return {
        ...base,
        status: 'unavailable',
        reasonCode: 'pool_no_permission',
        settled: true
      };
    }
    if (!startBucket || startBucket.remainingFraction === null) {
      return {
        ...base,
        status: 'missing_start',
        reasonCode: 'missing_start_bucket',
        before: makeBucketSnapRef(startBucket, startSnap.fetchedAtMs),
        settled: taskStatus !== 'running'
      };
    }
    if (!startSnap.isFresh) {
      return {
        ...base,
        status: 'stale_snapshot',
        reasonCode: 'stale_start_snapshot',
        before: makeBucketSnapRef(startBucket, startSnap.fetchedAtMs),
        settled: taskStatus !== 'running'
      };
    }

    const beforeRef = makeBucketSnapRef(startBucket, startSnap.fetchedAtMs);

    if (!endSnap) {
      const withinSyncWindow = syncWindowDeadlineMs !== null && nowMs < syncWindowDeadlineMs;
      if (taskStatus === 'running' || withinSyncWindow) {
        return {
          ...base,
          status: 'pending_sync',
          reasonCode: 'awaiting_host_refresh',
          before: beforeRef,
          settled: false
        };
      }
      return {
        ...base,
        status: 'missing_end',
        reasonCode: 'window_expired_no_sample',
        before: beforeRef,
        settled: true
      };
    }

    if (startSnap.accountScopeKey && endSnap.accountScopeKey && !isSameAccountScope(startSnap.accountScopeKey, endSnap.accountScopeKey)) {
      return {
        ...base,
        status: 'account_switched',
        reasonCode: 'account_scope_mismatch',
        before: beforeRef,
        settled: true
      };
    }

    const endPool = resolvePoolFromSnapshot(endSnap, poolKey);
    const endBucket = endPool?.buckets?.[windowKey] || null;
    const afterRef = makeBucketSnapRef(endBucket, endSnap.fetchedAtMs);

    if (endPool?.noPermission) {
      return {
        ...base,
        status: 'unavailable',
        reasonCode: 'pool_no_permission',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }
    if (!endBucket || endBucket.remainingFraction === null) {
      return {
        ...base,
        status: 'missing_end',
        reasonCode: 'missing_end_bucket',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }
    if (!endSnap.isFresh) {
      return {
        ...base,
        status: 'stale_snapshot',
        reasonCode: 'stale_end_snapshot',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }
    if (endSnap.fetchedAtMs < startSnap.fetchedAtMs) {
      return {
        ...base,
        status: 'stale_snapshot',
        reasonCode: 'out_of_order_end_snapshot',
        before: beforeRef,
        after: afterRef,
        settled: false
      };
    }

    // 不要跨源相减 (实证 GetUserStatus 与 RetrieveUserQuotaSummary 可偏差 >1.9pp)
    const startSrc = startBucket.source || startSnap.source;
    const endSrc = endBucket.source || endSnap.source;
    if (startSrc !== AUTHORITATIVE_QUOTA_SOURCE || endSrc !== AUTHORITATIVE_QUOTA_SOURCE) {
      return {
        ...base,
        status: 'source_mismatch',
        reasonCode: 'non_authoritative_or_mixed_source',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }

    // 周期重置判定：resetAtMs 向未来推进超过容差，或开始时间后原 resetAtMs 已过（排除服务端 5 分钟内旧 resetAtMs 滞后）
    const sameKnownReset = Boolean(
      beforeRef.resetAtMs !== null
      && afterRef.resetAtMs !== null
      && Math.abs(afterRef.resetAtMs - beforeRef.resetAtMs) <= RESET_TIME_SHIFT_TOLERANCE_MS
    );
    const rolloverLag = Boolean(
      sameKnownReset
      && beforeRef.resetAtMs <= endSnap.fetchedAtMs
      && endSnap.fetchedAtMs <= beforeRef.resetAtMs + 300 * 1000
    );
    const resetAdvanced = Boolean(
      beforeRef.resetAtMs !== null
      && afterRef.resetAtMs !== null
      && (afterRef.resetAtMs - beforeRef.resetAtMs) > RESET_TIME_SHIFT_TOLERANCE_MS
    );
    const sameResetLargeJump = (afterRef.remainingFraction - beforeRef.remainingFraction) > 0.05
      || (afterRef.remainingFraction >= 1 - FRACTION_EPSILON && beforeRef.remainingFraction < 1 - FRACTION_EPSILON);
    const resetPassedBetween = Boolean(
      beforeRef.resetAtMs !== null
      && !rolloverLag
      && beforeRef.resetAtMs > startSnap.fetchedAtMs
      && beforeRef.resetAtMs <= endSnap.fetchedAtMs
      && (!sameKnownReset || sameResetLargeJump)
    );
    if (resetAdvanced || resetPassedBetween) {
      return {
        ...base,
        status: 'reset_crossed',
        reasonCode: resetAdvanced ? 'reset_time_advanced' : 'reset_boundary_crossed',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }

    const rawFracDiff = beforeRef.remainingFraction - afterRef.remainingFraction;
    if (rawFracDiff < -FRACTION_EPSILON) {
      return {
        ...base,
        status: 'rebounded',
        reasonCode: 'remaining_increased',
        before: beforeRef,
        after: afterRef,
        settled: true
      };
    }

    const rawPp = Math.max(0, rawFracDiff * 100);
    const deltaPp = roundDeltaPp(rawPp, beforeRef.remainingFraction, afterRef.remainingFraction);
    const hasConcurrent = Array.isArray(concurrentTaskIds) && concurrentTaskIds.length > 0;
    const isTerminalAbnormal = taskStatus === 'cancelled' || taskStatus === 'failed' || taskStatus === 'interrupted';

    if (hasConcurrent) {
      return {
        ...base,
        status: 'concurrent_ambiguous',
        attributionKind: 'observed',
        isApportionable: false,
        deltaPp,
        before: beforeRef,
        after: afterRef,
        reasonCode: 'concurrent_task_overlap',
        settled: true
      };
    }

    if (deltaPp === 0) {
      return {
        ...base,
        status: 'observed_zero',
        attributionKind: 'observed',
        isApportionable: false,
        deltaPp: 0,
        before: beforeRef,
        after: afterRef,
        reasonCode: isTerminalAbnormal ? `task_${taskStatus}_observed_zero` : 'valid_sample_no_change',
        settled: true
      };
    }

    return {
      ...base,
      status: 'observed',
      attributionKind: 'observed',
      isApportionable: false,
      deltaPp,
      before: beforeRef,
      after: afterRef,
      reasonCode: isTerminalAbnormal ? `task_${taskStatus}_with_observation` : 'shared_window_delta_observed',
      settled: true
    };
  }

  /**
   * 纯函数求值单次H / 7D 额度观测结果
   */
  function evaluateTaskQuotaDelta({
    startSnapshot = null,
    endSnapshot = null,
    taskMeta = {},
    concurrentTaskIds = [],
    accountSegments = null,
    nowMs = Date.now()
  } = {}) {
    const taskId = String(taskMeta.taskId || '').trim() || 'unknown_task';
    const sessionId = String(taskMeta.sessionId || taskMeta.cascadeId || '').trim() || null;
    const poolKey = normalizePoolKey(taskMeta.poolKey) || null;
    const modelIds = Array.isArray(taskMeta.modelIds)
      ? Array.from(new Set(taskMeta.modelIds.map(x => String(x || '').trim()).filter(Boolean)))
      : [];
    const taskStatus = String(taskMeta.taskStatus || 'completed').trim().toLowerCase();
    const syncWindowDeadlineMs = toPositiveMsOrNull(taskMeta.syncWindowDeadlineMs);

    // 切号分段：每个账号仅用自身配对的前后快照，不将旧账号前值与新账号后值相减
    if (Array.isArray(accountSegments) && accountSegments.length > 1) {
      const evaluatedSegments = accountSegments.map((seg, idx) => {
        const segPool = normalizePoolKey(seg.poolKey || poolKey) || poolKey;
        const segConcurrent = Array.isArray(seg.concurrentTaskIds) ? seg.concurrentTaskIds : concurrentTaskIds;
        return {
          segmentIndex: idx,
          accountScopeKey: seg.accountScopeKey || seg.startSnapshot?.accountScopeKey || seg.endSnapshot?.accountScopeKey || null,
          accountMasked: seg.accountMasked || seg.startSnapshot?.accountMasked || seg.endSnapshot?.accountMasked || null,
          startedAtMs: seg.startedAtMs ?? null,
          endedAtMs: seg.endedAtMs ?? null,
          poolKey: segPool,
          windows: {
            '5h': evaluateSingleWindowDelta({
              windowKey: '5h',
              startSnap: seg.startSnapshot || null,
              endSnap: seg.endSnapshot || null,
              poolKey: segPool,
              taskStatus,
              concurrentTaskIds: segConcurrent,
              syncWindowDeadlineMs,
              nowMs
            }),
            'weekly': evaluateSingleWindowDelta({
              windowKey: 'weekly',
              startSnap: seg.startSnapshot || null,
              endSnap: seg.endSnapshot || null,
              poolKey: segPool,
              taskStatus,
              concurrentTaskIds: segConcurrent,
              syncWindowDeadlineMs,
              nowMs
            })
          }
        };
      });

      return {
        schemaVersion: 1,
        taskId,
        sessionId,
        accountScopeKey: evaluatedSegments[evaluatedSegments.length - 1]?.accountScopeKey || null,
        accountMasked: evaluatedSegments[evaluatedSegments.length - 1]?.accountMasked || null,
        poolKey,
        modelIds,
        taskStatus,
        accountSwitched: true,
        accountSegments: evaluatedSegments,
        windows: {
          '5h': evaluateSingleWindowDelta({ windowKey: '5h', poolKey, taskStatus, accountSwitched: true, nowMs }),
          'weekly': evaluateSingleWindowDelta({ windowKey: 'weekly', poolKey, taskStatus, accountSwitched: true, nowMs })
        }
      };
    }

    const switchedBetweenSnaps = Boolean(
      startSnapshot?.accountScopeKey
      && endSnapshot?.accountScopeKey
      && !isSameAccountScope(startSnapshot.accountScopeKey, endSnapshot.accountScopeKey)
    );
    const accountScopeKey = taskMeta.accountScopeKey || startSnapshot?.accountScopeKey || endSnapshot?.accountScopeKey || null;
    const accountMasked = taskMeta.accountMasked || startSnapshot?.accountMasked || endSnapshot?.accountMasked || null;

    const w5h = evaluateSingleWindowDelta({
      windowKey: '5h',
      startSnap: startSnapshot,
      endSnap: endSnapshot,
      poolKey,
      taskStatus,
      concurrentTaskIds,
      syncWindowDeadlineMs,
      nowMs,
      accountSwitched: switchedBetweenSnaps
    });
    const w7d = evaluateSingleWindowDelta({
      windowKey: 'weekly',
      startSnap: startSnapshot,
      endSnap: endSnapshot,
      poolKey,
      taskStatus,
      concurrentTaskIds,
      syncWindowDeadlineMs,
      nowMs,
      accountSwitched: switchedBetweenSnaps
    });

    return {
      schemaVersion: 1,
      taskId,
      sessionId,
      accountScopeKey,
      accountMasked,
      poolKey,
      modelIds,
      taskStatus,
      accountSwitched: switchedBetweenSnaps,
      accountSegments: [
        {
          segmentIndex: 0,
          accountScopeKey,
          accountMasked,
          startedAtMs: taskMeta.startedAtMs ?? startSnapshot?.fetchedAtMs ?? null,
          endedAtMs: taskMeta.endedAtMs ?? endSnapshot?.fetchedAtMs ?? null,
          poolKey,
          windows: { '5h': w5h, 'weekly': w7d }
        }
      ],
      windows: {
        '5h': w5h,
        'weekly': w7d
      }
    };
  }

  /**
   * 同一任务渲染多条助手消息时，仅在任务终结回复挂载一次任务级额度摘要，避免重复计入每条回复
   */
  function attachTaskQuotaToReplies(taskObservation, replyIds = []) {
    const cleanIds = Array.isArray(replyIds)
      ? replyIds.map(id => String(id || '').trim()).filter(Boolean)
      : [];
    if (!cleanIds.length) return [];
    const terminalIdx = cleanIds.length - 1;
    return cleanIds.map((replyId, idx) => ({
      replyId,
      taskId: taskObservation?.taskId || null,
      isTaskTerminalReply: idx === terminalIdx,
      taskQuotaSummary: idx === terminalIdx ? taskObservation : null
    }));
  }

  /**
   * 有状态单任务额度观测跟踪器
   * - 零主动远端轮询：只读提交前最新有效快照，终结后被动等待宿主自然更新或手动点击返回
   * - 稳定幂等键 taskId::accountScopeKey::poolKey::windowKey，晚到补记最多写入一次
   */
  function createTaskQuotaTracker(options = {}) {
    const syncWindowMs = Number.isFinite(Number(options.syncWindowMs))
      ? Math.max(1000, Number(options.syncWindowMs))
      : DEFAULT_SYNC_WINDOW_MS;
    const staleThresholdMs = Number.isFinite(Number(options.staleThresholdMs))
      ? Math.max(5000, Number(options.staleThresholdMs))
      : DEFAULT_STALE_SNAPSHOT_MS;
    const maxRetainedTasks = Number.isFinite(Number(options.maxRetainedTasks))
      ? Math.max(16, Math.trunc(Number(options.maxRetainedTasks)))
      : 200;

    const latestSnapByAccount = new Map();
    const tasksById = new Map();
    const settledWriteKeys = new Set();

    function pruneSettledTasksIfNeeded(nowMs = Date.now()) {
      if (tasksById.size <= maxRetainedTasks) return;
      for (const [tid, t] of tasksById.entries()) {
        if (tasksById.size <= maxRetainedTasks) break;
        if (t.taskStatus === 'running') continue;
        const w5 = t.observation?.windows?.['5h'];
        const w7 = t.observation?.windows?.weekly;
        const bothSettled = Boolean((!w5 || w5.settled) && (!w7 || w7.settled));
        const syncExpired = t.syncWindowDeadlineMs !== null && nowMs >= t.syncWindowDeadlineMs;
        if (bothSettled || syncExpired) {
          tasksById.delete(tid);
          const prefix = `${tid}::`;
          for (const wk of settledWriteKeys) {
            if (wk.startsWith(prefix)) settledWriteKeys.delete(wk);
          }
        }
      }
    }

    function buildWriteKey(taskId, accountScopeKey, poolKey, windowKey) {
      return `${taskId}::${normalizeAccountScopeKey(accountScopeKey) || 'none'}::${poolKey || 'none'}::${windowKey}`;
    }

    function setBoundedLatestSnap(scopeKey, snap) {
      const normKey = normalizeAccountScopeKey(scopeKey);
      if (!normKey) return;
      if (latestSnapByAccount.has(normKey)) latestSnapByAccount.delete(normKey);
      latestSnapByAccount.set(normKey, snap);
      while (latestSnapByAccount.size > MAX_TRACKER_ACCOUNTS) {
        const oldest = latestSnapByAccount.keys().next().value;
        if (oldest === undefined) break;
        latestSnapByAccount.delete(oldest);
      }
    }

    function getBoundedLatestSnap(scopeKey) {
      const normKey = normalizeAccountScopeKey(scopeKey);
      if (!normKey) return null;
      return latestSnapByAccount.get(normKey) || null;
    }

    function areNormalizedSnapshotsEquivalent(a, b) {
      if (a === b) return true;
      if (!a || !b) return false;
      if (
        !isSameAccountScope(a.accountScopeKey, b.accountScopeKey)
        || a.source !== b.source
        || Boolean(a.isFresh) !== Boolean(b.isFresh)
        || a.fetchedAtMs !== b.fetchedAtMs
      ) {
        return false;
      }
      const poolsA = a.pools || {};
      const poolsB = b.pools || {};
      const keysA = Object.keys(poolsA);
      const keysB = Object.keys(poolsB);
      if (keysA.length !== keysB.length) return false;
      for (let i = 0; i < keysA.length; i++) {
        const pk = keysA[i];
        const pA = poolsA[pk];
        const pB = poolsB[pk];
        if (!pB || Boolean(pA?.noPermission) !== Boolean(pB.noPermission) || pA?.source !== pB.source) {
          return false;
        }
        const bA = pA?.buckets || {};
        const bB = pB?.buckets || {};
        const bkA = Object.keys(bA);
        const bkB = Object.keys(bB);
        if (bkA.length !== bkB.length) return false;
        for (let j = 0; j < bkA.length; j++) {
          const wk = bkA[j];
          const x = bA[wk];
          const y = bB[wk];
          if (
            !y
            || x?.remainingFraction !== y.remainingFraction
            || x?.resetAtMs !== y.resetAtMs
            || x?.source !== y.source
            || x?.bucketId !== y.bucketId
          ) {
            return false;
          }
        }
      }
      return true;
    }

    function hasPendingUnsettledTasksForAccount(scopeKey) {
      for (const task of tasksById.values()) {
        if (task.taskStatus === 'running') continue;
        const targetSeg = task.segments[task.segments.length - 1];
        if (!targetSeg || !isSameAccountScope(targetSeg.accountScopeKey, scopeKey)) continue;
        const key5h = buildWriteKey(task.taskId, targetSeg.accountScopeKey, targetSeg.poolKey || task.poolKey, '5h');
        const key7d = buildWriteKey(task.taskId, targetSeg.accountScopeKey, targetSeg.poolKey || task.poolKey, 'weekly');
        if (!settledWriteKeys.has(key5h) || !settledWriteKeys.has(key7d)) return true;
      }
      return false;
    }

    function recordSnapshot(rawHostResult, opts = {}) {
      const snap = normalizeHostQuotaSnapshot(rawHostResult, { ...opts, staleThresholdMs });
      if (!snap || !snap.accountScopeKey) return snap;
      const prev = getBoundedLatestSnap(snap.accountScopeKey);
      const isEquivalentToPrev = Boolean(prev && areNormalizedSnapshotsEquivalent(prev, snap));
      if (!isEquivalentToPrev && snap.isFresh && (!prev || snap.fetchedAtMs >= prev.fetchedAtMs)) {
        setBoundedLatestSnap(snap.accountScopeKey, snap);
      }
      if (snap.isFresh && (!isEquivalentToPrev || hasPendingUnsettledTasksForAccount(snap.accountScopeKey))) {
        reconcilePendingTasksWithSnapshot(snap, opts.nowMs ?? snap.fetchedAtMs);
      }
      return snap;
    }

    function findOverlappingTasks(task) {
      const overlapped = [];
      for (const other of tasksById.values()) {
        if (other.taskId === task.taskId) continue;
        if (!isSameAccountScope(other.accountScopeKey, task.accountScopeKey)) continue;
        if (other.poolKey && task.poolKey && other.poolKey !== task.poolKey) continue;
        const aStart = task.startedAtMs;
        const aEnd = task.endedAtMs ?? Infinity;
        const bStart = other.startedAtMs;
        const bEnd = other.endedAtMs ?? Infinity;
        if (aStart <= bEnd && bStart <= aEnd) {
          overlapped.push(other.taskId);
        }
      }
      return overlapped;
    }

    function recomputeTask(task, nowMs) {
      const overlapped = Array.from(new Set([...task.concurrentTaskIds, ...findOverlappingTasks(task)]));
      task.concurrentTaskIds = overlapped;
      const obs = evaluateTaskQuotaDelta({
        startSnapshot: task.startSnapshot,
        endSnapshot: task.endSnapshot,
        taskMeta: {
          taskId: task.taskId,
          sessionId: task.sessionId,
          accountScopeKey: task.accountScopeKey,
          accountMasked: task.accountMasked,
          poolKey: task.poolKey,
          modelIds: Array.from(task.modelIds),
          taskStatus: task.taskStatus,
          startedAtMs: task.startedAtMs,
          endedAtMs: task.endedAtMs,
          syncWindowDeadlineMs: task.syncWindowDeadlineMs
        },
        concurrentTaskIds: overlapped,
        accountSegments: task.segments.length > 1 ? task.segments : null,
        nowMs
      });
      task.observation = obs;
      return obs;
    }

    function beginTask({ taskId, sessionId = null, accountScopeKey = null, accountMasked = null, poolKey = null, modelId = null, startSnapshot = null, nowMs = Date.now() } = {}) {
      const cleanId = String(taskId || '').trim();
      if (!cleanId) throw new Error('taskId is required');
      if (tasksById.has(cleanId)) return tasksById.get(cleanId).observation;

      const resolvedStart = startSnapshot
        ? (startSnapshot.schemaVersion === 1 ? startSnapshot : normalizeHostQuotaSnapshot(startSnapshot, { nowMs, staleThresholdMs }))
        : (accountScopeKey ? getBoundedLatestSnap(accountScopeKey) : null);

      // 起点只能取提交前同一账号有效快照，不要事后回填基线
      const validStart = (resolvedStart && (!accountScopeKey || isSameAccountScope(resolvedStart.accountScopeKey, accountScopeKey)) && resolvedStart.fetchedAtMs <= nowMs)
        ? resolvedStart
        : null;

      const effAccount = accountScopeKey || validStart?.accountScopeKey || null;
      const effMasked = accountMasked || validStart?.accountMasked || null;
      const effPool = normalizePoolKey(poolKey || modelId) || null;
      const modelIds = new Set();
      if (modelId) modelIds.add(String(modelId).trim());

      const task = {
        taskId: cleanId,
        sessionId: sessionId ? String(sessionId).trim() : null,
        accountScopeKey: effAccount,
        accountMasked: effMasked,
        poolKey: effPool,
        modelIds,
        taskStatus: 'running',
        startedAtMs: nowMs,
        endedAtMs: null,
        syncWindowDeadlineMs: null,
        startSnapshot: validStart,
        endSnapshot: null,
        concurrentTaskIds: [],
        segments: [
          {
            accountScopeKey: effAccount,
            accountMasked: effMasked,
            poolKey: effPool,
            startedAtMs: nowMs,
            endedAtMs: null,
            startSnapshot: validStart,
            endSnapshot: null,
            concurrentTaskIds: []
          }
        ],
        observation: null
      };

      // 登记同账号同池的在途并发任务互相标记
      for (const existing of tasksById.values()) {
        if (existing.taskStatus === 'running' && isSameAccountScope(existing.accountScopeKey, effAccount)) {
          if (!effPool || !existing.poolKey || existing.poolKey === effPool) {
            existing.concurrentTaskIds.push(cleanId);
            task.concurrentTaskIds.push(existing.taskId);
          }
        }
      }

      tasksById.set(cleanId, task);
      pruneSettledTasksIfNeeded(nowMs);
      return recomputeTask(task, nowMs);
    }

    function recordModelCall(taskId, { modelId = null, poolKey = null } = {}) {
      const task = tasksById.get(String(taskId || '').trim());
      if (!task) return null;
      if (modelId) task.modelIds.add(String(modelId).trim());
      const resolvedPool = normalizePoolKey(poolKey || modelId);
      if (!task.poolKey && resolvedPool) {
        task.poolKey = resolvedPool;
        if (task.segments.length > 0 && !task.segments[task.segments.length - 1].poolKey) {
          task.segments[task.segments.length - 1].poolKey = resolvedPool;
        }
      }
      return recomputeTask(task, Date.now());
    }

    function recordAccountSwitch(taskId, { nextAccountScopeKey, nextAccountMasked = null, prevAccountEndSnapshot = null, nextAccountStartSnapshot = null, nowMs = Date.now() } = {}) {
      const task = tasksById.get(String(taskId || '').trim());
      if (!task || !nextAccountScopeKey) return null;
      const curSeg = task.segments[task.segments.length - 1];
      if (curSeg && isSameAccountScope(curSeg.accountScopeKey, nextAccountScopeKey)) return task.observation;

      if (curSeg) {
        curSeg.endedAtMs = nowMs;
        if (prevAccountEndSnapshot) {
          const normPrevEnd = prevAccountEndSnapshot.schemaVersion === 1
            ? prevAccountEndSnapshot
            : normalizeHostQuotaSnapshot(prevAccountEndSnapshot, { nowMs, staleThresholdMs });
          if (normPrevEnd && isSameAccountScope(normPrevEnd.accountScopeKey, curSeg.accountScopeKey)) {
            curSeg.endSnapshot = normPrevEnd;
          }
        }
      }

      const normNextStart = nextAccountStartSnapshot
        ? (nextAccountStartSnapshot.schemaVersion === 1
          ? nextAccountStartSnapshot
          : normalizeHostQuotaSnapshot(nextAccountStartSnapshot, { nowMs, staleThresholdMs }))
        : getBoundedLatestSnap(nextAccountScopeKey);
      const validNextStart = (normNextStart && isSameAccountScope(normNextStart.accountScopeKey, nextAccountScopeKey)) ? normNextStart : null;

      task.segments.push({
        accountScopeKey: nextAccountScopeKey,
        accountMasked: nextAccountMasked || validNextStart?.accountMasked || null,
        poolKey: task.poolKey,
        startedAtMs: nowMs,
        endedAtMs: null,
        startSnapshot: validNextStart,
        endSnapshot: null,
        concurrentTaskIds: []
      });
      task.accountScopeKey = nextAccountScopeKey;
      task.accountMasked = nextAccountMasked || validNextStart?.accountMasked || task.accountMasked;
      return recomputeTask(task, nowMs);
    }

    function finishTask(taskId, { taskStatus = 'completed', endSnapshot = null, nowMs = Date.now() } = {}) {
      const task = tasksById.get(String(taskId || '').trim());
      if (!task) return null;
      task.taskStatus = String(taskStatus || 'completed').trim().toLowerCase();
      task.endedAtMs = nowMs;
      task.syncWindowDeadlineMs = nowMs + syncWindowMs;

      const curSeg = task.segments[task.segments.length - 1];
      if (curSeg) curSeg.endedAtMs = nowMs;

      if (endSnapshot) {
        const normEnd = endSnapshot.schemaVersion === 1
          ? endSnapshot
          : normalizeHostQuotaSnapshot(endSnapshot, { nowMs, staleThresholdMs });
        applyEndSnapshotToTask(task, normEnd, nowMs);
      } else {
        const segAcct = curSeg?.accountScopeKey || task.accountScopeKey || null;
        const latestAccSnap = segAcct ? getBoundedLatestSnap(segAcct) : null;
        if (
          latestAccSnap
          && latestAccSnap.isFresh
          && latestAccSnap.fetchedAtMs >= task.endedAtMs
          && latestAccSnap.fetchedAtMs <= task.syncWindowDeadlineMs
        ) {
          applyEndSnapshotToTask(task, latestAccSnap, nowMs);
        } else {
          recomputeTask(task, nowMs);
        }
      }
      return task.observation;
    }

    function applyEndSnapshotToTask(task, snap, nowMs) {
      if (!task || !snap || !snap.isFresh) return false;
      if (task.endedAtMs !== null && snap.fetchedAtMs < task.endedAtMs) return false;
      if (task.syncWindowDeadlineMs !== null && snap.fetchedAtMs > task.syncWindowDeadlineMs) {
        recomputeTask(task, nowMs);
        return false;
      }

      const targetSeg = task.segments[task.segments.length - 1];
      if (!targetSeg || !isSameAccountScope(targetSeg.accountScopeKey, snap.accountScopeKey)) return false;

      // 幂等补记校验：已落定的稳定键不重复覆写
      const key5h = buildWriteKey(task.taskId, targetSeg.accountScopeKey, targetSeg.poolKey || task.poolKey, '5h');
      const key7d = buildWriteKey(task.taskId, targetSeg.accountScopeKey, targetSeg.poolKey || task.poolKey, 'weekly');
      if (settledWriteKeys.has(key5h) && settledWriteKeys.has(key7d)) {
        return false;
      }

      if (task.segments.length === 1) {
        task.endSnapshot = snap;
      }
      targetSeg.endSnapshot = snap;
      const obs = recomputeTask(task, nowMs);

      const finalSeg = obs.accountSegments[obs.accountSegments.length - 1];
      if (finalSeg?.windows?.['5h']?.settled) settledWriteKeys.add(key5h);
      if (finalSeg?.windows?.['weekly']?.settled) settledWriteKeys.add(key7d);
      return true;
    }

    function reconcilePendingTasksWithSnapshot(snap, nowMs = Date.now()) {
      let updated = 0;
      for (const task of tasksById.values()) {
        if (task.taskStatus === 'running') continue;
        if (applyEndSnapshotToTask(task, snap, nowMs)) updated += 1;
      }
      return updated;
    }

    function getTaskObservation(taskId, nowMs = Date.now()) {
      const task = tasksById.get(String(taskId || '').trim());
      if (!task) return null;
      return recomputeTask(task, nowMs);
    }

    function evaluateApiKeyIsolation(meta = {}) {
      const src = String(meta?.billingSource || meta?.requestSource || '').trim().toLowerCase();
      if (meta?.usingPersonalApiKey === true || meta?.personalApiKeyUsed === true || src === 'personal_api_key' || src === 'api_key') {
        return {
          billingSource: 'personal_api_key',
          countsAgainstAccountQuota: false,
          reasonCode: 'personal_api_key_excluded'
        };
      }
      if (src === 'account_quota' || src === 'oauth' || src === 'cloudcode') {
        return {
          billingSource: 'account_quota',
          countsAgainstAccountQuota: true,
          reasonCode: 'account_quota_verified'
        };
      }
      return {
        billingSource: 'unknown',
        countsAgainstAccountQuota: null,
        reasonCode: 'billing_source_unknown'
      };
    }

    return {
      evaluateApiKeyIsolation,
      recordSnapshot,
      beginTask,
      recordModelCall,
      recordAccountSwitch,
      finishTask,
      getTaskObservation,
      getLatestSnapshot: (accountScopeKey) => getBoundedLatestSnap(accountScopeKey),
      getSettledWriteCount: () => settledWriteKeys.size
    };
  }

  /**
   * 紧凑尾标单周期文案（不带括号，统一 5H/7D 大写）
   */
  function formatTaskQuotaWindowCompact(winObj, lang = 'zh-CN') {
    if (!winObj || typeof winObj !== 'object') return '';
    const tag = formatQuotaWindowDisplayTag(winObj.windowDisplay || winObj.windowKey);
    const isEn = lang === 'en';
    const isTw = lang === 'zh-TW';

    const labels = {
      observed: isEn ? 'Obs' : (isTw ? '觀測' : '观测'),
      pending_sync: isEn ? 'Pending' : (isTw ? '待同步' : '待同步'),
      concurrent_ambiguous: isEn ? 'Concurrent' : (isTw ? '併發' : '并发'),
      reset_crossed: isEn ? 'Reset' : (isTw ? '已重設' : '已重置'),
      rebounded: isEn ? 'Rebounded' : (isTw ? '已回升' : '已回升'),
      account_switched: isEn ? 'Switched' : (isTw ? '已切號' : '已切号'),
      missing: isEn ? 'N/A' : (isTw ? '缺樣本' : '缺样本'),
      unavailable: isEn ? 'Unavailable' : (isTw ? '不可用' : '不可用')
    };

    switch (winObj.status) {
      case 'observed':
      case 'reconciled_real':
        return `${tag} −${formatPpNumber(winObj.deltaPp)}% ${labels.observed}`;
      case 'observed_zero':
        return `${tag} 0% ${labels.observed}`;
      case 'estimated':
        return winObj.deltaPp !== null && winObj.deltaPp !== undefined
          ? `≈${tag} −${formatPpNumber(winObj.deltaPp)}%`
          : `≈${tag} ${labels.pending_sync}`;
      case 'concurrent_ambiguous':
        return winObj.deltaPp !== null
          ? `${tag} −${formatPpNumber(winObj.deltaPp)}% ${labels.concurrent_ambiguous}`
          : `${tag} ${labels.concurrent_ambiguous}`;
      case 'pending_sync':
        return `${tag} ${labels.pending_sync}`;
      case 'reset_crossed':
        return `${tag} ${labels.reset_crossed}`;
      case 'rebounded':
        return `${tag} ${labels.rebounded}`;
      case 'account_switched':
        return `${tag} ${labels.account_switched}`;
      case 'missing_start':
      case 'missing_end':
      case 'stale_snapshot':
        return `${tag} ${labels.missing}`;
      default:
        return `${tag} ${labels.unavailable}`;
    }
  }

  function formatTaskQuotaCompact(taskObservation, lang = 'zh-CN') {
    if (!taskObservation || !taskObservation.windows) return '';
    const p5 = formatTaskQuotaWindowCompact(taskObservation.windows['5h'], lang);
    const p7 = formatTaskQuotaWindowCompact(taskObservation.windows['weekly'], lang);
    return [p5, p7].filter(Boolean).join(' · ');
  }

  function formatTaskQuotaDetail(taskObservation, lang = 'zh-CN') {
    if (!taskObservation) return null;
    const isEn = lang === 'en';
    const isTw = lang === 'zh-TW';
    const unitLabel = isEn ? 'percentage points' : (isTw ? '百分點' : '百分点');
    const sourceLabel = isEn ? 'Host local quota snapshot' : (isTw ? '宿主本地額度快照' : '宿主本地额度快照');

    const summarizeWin = (w) => {
      if (!w) return null;
      const tag = formatQuotaWindowDisplayTag(w.windowDisplay || w.windowKey);
      const beforePct = w.before?.remainingPct != null ? `${formatPpNumber(w.before.remainingPct)}%` : '—';
      const afterPct = w.after?.remainingPct != null ? `${formatPpNumber(w.after.remainingPct)}%` : '—';
      const deltaText = w.deltaPp != null
        ? `${formatPpNumber(w.deltaPp)} ${unitLabel}`
        : formatTaskQuotaWindowCompact(w, lang);
      return {
        windowKey: w.windowKey,
        windowDisplay: tag,
        status: w.status,
        attributionKind: w.attributionKind,
        deltaPp: w.deltaPp,
        deltaText,
        rangeText: `${beforePct} -> ${afterPct}`,
        sourceLabel,
        reasonCode: w.reasonCode || null,
        beforeSampledAtMs: w.before?.sampledAtMs ?? null,
        afterSampledAtMs: w.after?.sampledAtMs ?? null
      };
    };

    return {
      taskId: taskObservation.taskId,
      sessionId: taskObservation.sessionId,
      accountMasked: taskObservation.accountMasked || null,
      poolKey: taskObservation.poolKey || null,
      modelIds: taskObservation.modelIds || [],
      taskStatus: taskObservation.taskStatus,
      accountSwitched: Boolean(taskObservation.accountSwitched),
      compactText: formatTaskQuotaCompact(taskObservation, lang),
      windows: {
        '5h': summarizeWin(taskObservation.windows?.['5h']),
        'weekly': summarizeWin(taskObservation.windows?.['weekly'])
      },
      accountSegments: (taskObservation.accountSegments || []).map(seg => ({
        segmentIndex: seg.segmentIndex,
        accountMasked: seg.accountMasked || null,
        poolKey: seg.poolKey || null,
        windows: {
          '5h': summarizeWin(seg.windows?.['5h']),
          'weekly': summarizeWin(seg.windows?.['weekly'])
        }
      }))
    };
  }

  // ==========================================================================
  // 逐轮额度快照本地持久化（重启后历史轮次仍显示 5H / 7D 消耗）
  // - 只落盘已脱敏的观测对象：账号仅保留 accountScopeKey（哈希）与 accountMasked（掩码邮箱）
  // - 白名单键 + 敏感键拒绝 + 邮箱正则兜底脱敏，不写明文邮箱 / Token / 凭据
  // - 纯函数负责序列化 / 解析 / 去重合并，磁盘读写由调用方（collector）用既有原子写实现
  // ==========================================================================
  const TASK_QUOTA_HISTORY_SCHEMA_VERSION = 1;
  const TASK_QUOTA_HISTORY_FILE = 'task_quota_history_v1.json';
  const TASK_QUOTA_HISTORY_MAX_SESSIONS = 12;
  const TASK_QUOTA_HISTORY_MAX_ENTRIES_PER_SESSION = 20;
  const TASK_QUOTA_HISTORY_MAX_TOTAL_ENTRIES = 120;
  const TASK_QUOTA_HISTORY_MAX_DEPTH = 7;
  const TASK_QUOTA_HISTORY_ENTRY_KEYS = Object.freeze([
    'schemaVersion', 'taskId', 'sessionId', 'accountScopeKey', 'accountMasked', 'poolKey',
    'modelIds', 'taskStatus', 'accountSwitched', 'accountSegments', 'windows',
    'turnStepIndex', 'lastCallId', 'callIds', 'startedAtMs', 'endedAtMs', 'updatedAtMs'
  ]);
  const TASK_QUOTA_HISTORY_SENSITIVE_KEY = /^(e?_?mail|mail|account_?email|user_?email|access_?token|refresh_?token|id_?token|token|tokens?_?secret|authorization|auth_?header|cookie|set_?cookie|password|passwd|secret|client_?secret|api_?key|apikey|credential|credentials|private_?key|session_?cookie)$/i;
  const TASK_QUOTA_HISTORY_EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

  function redactQuotaHistoryString(value) {
    const text = String(value == null ? '' : value);
    if (!text || !TASK_QUOTA_HISTORY_EMAIL_LIKE.test(text)) return text;
    return text.replace(new RegExp(TASK_QUOTA_HISTORY_EMAIL_LIKE.source, 'g'), (hit) => maskAccountIdentity(hit) || '***');
  }

  function sanitizeQuotaHistoryValue(value, key, depth) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
      // 已脱敏账号字段原样保留（accountMasked 自身就带 @ 域名），其余字符串统一执行邮箱脱敏
      if (key === 'accountMasked' || key === 'accountScopeKey') return value;
      return redactQuotaHistoryString(value);
    }
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean') return value;
    if (depth >= TASK_QUOTA_HISTORY_MAX_DEPTH) return null;
    if (Array.isArray(value)) {
      const out = [];
      for (const item of value) {
        const clean = sanitizeQuotaHistoryValue(item, key, depth + 1);
        if (clean !== null && clean !== undefined) out.push(clean);
        if (out.length >= 400) break;
      }
      return out;
    }
    if (typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (!k || TASK_QUOTA_HISTORY_SENSITIVE_KEY.test(k)) continue;
        const clean = sanitizeQuotaHistoryValue(v, k, depth + 1);
        if (clean !== null && clean !== undefined) out[k] = clean;
      }
      return out;
    }
    return null;
  }

  /** 单条历史观测 → 可落盘的脱敏记录（白名单键） */
  function serializeTaskQuotaHistoryEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const out = sanitizeQuotaHistoryValue(entry, null, 0);
    if (!out || typeof out !== 'object') return null;
    const clean = {};
    for (const key of TASK_QUOTA_HISTORY_ENTRY_KEYS) {
      if (out[key] === undefined || out[key] === null) {
        if (key === 'windows' || key === 'taskId') return null;
        continue;
      }
      clean[key] = out[key];
    }
    if (!clean.taskId || !clean.windows || typeof clean.windows !== 'object') return null;
    return clean;
  }

  function resolveTaskQuotaHistoryEntryRecencyMs(entry) {
    const candidates = [];
    const push = (v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) candidates.push(n); };
    push(entry?.windows?.['5h']?.after?.sampledAtMs);
    push(entry?.windows?.weekly?.after?.sampledAtMs);
    push(entry?.windows?.['5h']?.before?.sampledAtMs);
    push(entry?.windows?.weekly?.before?.sampledAtMs);
    for (const seg of (Array.isArray(entry?.accountSegments) ? entry.accountSegments : [])) {
      push(seg?.endedAtMs);
      push(seg?.startedAtMs);
      push(seg?.windows?.['5h']?.after?.sampledAtMs);
      push(seg?.windows?.weekly?.after?.sampledAtMs);
    }
    return candidates.length ? Math.max(...candidates) : 0;
  }

  function resolveTaskQuotaHistorySessionRecencyMs(entries) {
    let best = 0;
    for (const e of (Array.isArray(entries) ? entries : [])) {
      const r = resolveTaskQuotaHistoryEntryRecencyMs(e);
      if (r > best) best = r;
    }
    return best;
  }

  /**
   * Map<sessionId, Map<taskId, entry>> → 有界、可落盘的载荷（按会话最近活跃度与总条数滚动保留）
   */
  function buildTaskQuotaHistoryPayload(sessionHistory, opts = {}) {
    const maxSessions = Number.isFinite(Number(opts.maxSessions)) && Number(opts.maxSessions) > 0
      ? Math.floor(Number(opts.maxSessions)) : TASK_QUOTA_HISTORY_MAX_SESSIONS;
    const maxPerSession = Number.isFinite(Number(opts.maxEntriesPerSession)) && Number(opts.maxEntriesPerSession) > 0
      ? Math.floor(Number(opts.maxEntriesPerSession)) : TASK_QUOTA_HISTORY_MAX_ENTRIES_PER_SESSION;
    const maxTotal = Number.isFinite(Number(opts.maxTotalEntries)) && Number(opts.maxTotalEntries) > 0
      ? Math.floor(Number(opts.maxTotalEntries)) : TASK_QUOTA_HISTORY_MAX_TOTAL_ENTRIES;

    const sessions = [];
    let iterator = null;
    if (sessionHistory instanceof Map) iterator = sessionHistory.entries();
    else if (sessionHistory && typeof sessionHistory === 'object') iterator = Object.entries(sessionHistory);

    if (iterator) {
      for (const [rawSessionId, rawEntries] of iterator) {
        const sessionId = String(rawSessionId || '').trim();
        if (!sessionId) continue;
        const seen = new Set();
        const cleaned = [];
        const list = rawEntries instanceof Map ? Array.from(rawEntries.values()) : (Array.isArray(rawEntries) ? rawEntries : []);
        for (const entry of list) {
          const record = serializeTaskQuotaHistoryEntry(entry);
          if (!record || seen.has(record.taskId)) continue;
          seen.add(record.taskId);
          cleaned.push(record);
        }
        if (!cleaned.length) continue;
        const kept = cleaned.length > maxPerSession ? cleaned.slice(cleaned.length - maxPerSession) : cleaned;
        sessions.push({
          sessionId,
          recencyMs: resolveTaskQuotaHistorySessionRecencyMs(kept),
          entries: kept
        });
      }
    }

    sessions.sort((a, b) => a.recencyMs - b.recencyMs);
    let trimmed = sessions.length > maxSessions ? sessions.slice(sessions.length - maxSessions) : sessions;
    // 总条数上限：从最久远的会话开始丢整轮
    let total = trimmed.reduce((sum, s) => sum + s.entries.length, 0);
    while (total > maxTotal && trimmed.length > 1) {
      const dropped = trimmed.shift();
      total -= dropped.entries.length;
    }
    if (total > maxTotal && trimmed.length === 1) {
      const only = trimmed[0];
      const keep = Math.max(1, maxTotal);
      const entries = only.entries.slice(only.entries.length - keep);
      trimmed = [{ sessionId: only.sessionId, recencyMs: only.recencyMs, entries }];
      total = entries.length;
    }

    return {
      schemaVersion: TASK_QUOTA_HISTORY_SCHEMA_VERSION,
      savedAtMs: Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now(),
      totalEntries: total,
      sessions: trimmed.map(s => ({ sessionId: s.sessionId, recencyMs: s.recencyMs, entries: s.entries }))
    };
  }

  /**
   * 磁盘载荷 → { ok, sessions: [{ sessionId, entries }], dropped }；解析异常降级为空，不抛出
   */
  function parseTaskQuotaHistoryPayload(raw) {
    const empty = { ok: false, sessions: [], dropped: 0, reason: null };
    let payload = raw;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch { return { ...empty, reason: 'invalid_json' }; }
    }
    if (!payload || typeof payload !== 'object') return { ...empty, reason: 'invalid_root' };
    const version = Number(payload.schemaVersion);
    if (Number.isFinite(version) && version > TASK_QUOTA_HISTORY_SCHEMA_VERSION) {
      return { ...empty, reason: 'unsupported_schema' };
    }
    const rawSessions = Array.isArray(payload.sessions)
      ? payload.sessions
      : (payload.sessions && typeof payload.sessions === 'object'
        ? Object.entries(payload.sessions).map(([sessionId, entries]) => ({ sessionId, entries }))
        : []);
    if (!rawSessions.length) return { ...empty, reason: 'empty' };

    const sessions = [];
    let dropped = 0;
    for (const rawSession of rawSessions) {
      if (!rawSession || typeof rawSession !== 'object') { dropped += 1; continue; }
      const sessionId = String(rawSession.sessionId || '').trim();
      const list = Array.isArray(rawSession.entries)
        ? rawSession.entries
        : (rawSession.entries && typeof rawSession.entries === 'object' ? Object.values(rawSession.entries) : []);
      if (!sessionId || !list.length) { dropped += 1; continue; }
      const seen = new Set();
      const entries = [];
      for (const rawEntry of list) {
        const record = serializeTaskQuotaHistoryEntry(rawEntry);
        if (!record) { dropped += 1; continue; }
        if (seen.has(record.taskId)) { dropped += 1; continue; }
        seen.add(record.taskId);
        if (!record.sessionId) record.sessionId = sessionId;
        entries.push(record);
      }
      if (!entries.length) { dropped += 1; continue; }
      sessions.push({ sessionId, entries });
    }
    if (!sessions.length) return { ...empty, reason: 'no_valid_sessions' };
    return { ok: true, sessions, dropped, reason: null };
  }

  /**
   * 历史轮次去重合并：同一 taskId 只留一份，磁盘（旧）在前、内存（新）在后，后者覆盖前者
   */
  function mergeTaskQuotaHistoryEntries(primaryEntries = [], incomingEntries = []) {
    const primaryById = new Map();
    for (const entry of (Array.isArray(primaryEntries) ? primaryEntries : [])) {
      const record = serializeTaskQuotaHistoryEntry(entry);
      if (record && !primaryById.has(record.taskId)) primaryById.set(record.taskId, record);
    }
    const incoming = [];
    const incomingIds = new Set();
    for (const entry of (Array.isArray(incomingEntries) ? incomingEntries : [])) {
      const record = serializeTaskQuotaHistoryEntry(entry);
      if (!record) continue;
      incoming.push(record);
      incomingIds.add(record.taskId);
    }
    // 先放只在磁盘里的旧轮（保持落盘顺序），再放内存中的当前轮（保持内存顺序）；
    // 同一 taskId 内存版本覆盖磁盘版本，且只保留一份，保证尾部渲染仍是最近优先
    const ordered = [];
    for (const [taskId, record] of primaryById) {
      if (!incomingIds.has(taskId)) ordered.push(record);
    }
    for (const record of incoming) ordered.push(record);
    return ordered;
  }

  // ==========================================================================
  // 暂时拿不到真实额度时的临时估算、校准更新与拿到真实读数后的分摊重算
  // - 校准有效期对齐 meter-core.js 的 QUOTA_CAL_TTL_MS（5h: 7d / weekly: 21d / daily: 14d）
  // - 拿到真实读数后，按中间各轮 token 消耗比例精确分摊前后两次真实读数差值，并严格配平总和
  // - 跨过额度重置时间时按重置前 / 重置后分段处理：重置后可按满额 100% 起点重算，重置前与跨边界保留 ≈ 并附原因
  // ==========================================================================
  const TASK_QUOTA_CAL_TTL_MS = Object.freeze({
    '5h': 7 * 86400000,
    weekly: 21 * 86400000,
    daily: 14 * 86400000,
    default: 14 * 86400000
  });

  function buildQuotaCalibrationKey(accountScopeKey, poolKey, windowKey) {
    const acct = normalizeAccountScopeKey(accountScopeKey) || 'anonymous';
    const pk = normalizePoolKey(poolKey) || String(poolKey || 'shared_gemini_main').trim() || 'shared_gemini_main';
    const wk = normalizeWindowKey(windowKey) || String(windowKey || '5h').trim().toLowerCase();
    return `${acct}::${pk}::${wk}`;
  }

  /**
   * 读取未过期的「每 1% 额度对应 token 数」校准值（支持直接存 tokensPerPp 或兼容 meter-core 的 calibratedTotalTokens / 100）
   */
  function getEffectiveTokensPerPp(calibrationStore, accountScopeKey, poolKey, windowKey, nowMs = Date.now()) {
    if (!calibrationStore || typeof calibrationStore !== 'object') return null;
    const key = buildQuotaCalibrationKey(accountScopeKey, poolKey, windowKey);
    const entry = calibrationStore instanceof Map ? calibrationStore.get(key) : calibrationStore[key];
    if (!entry || typeof entry !== 'object') return null;
    const wk = normalizeWindowKey(windowKey) || 'default';
    const maxAgeMs = TASK_QUOTA_CAL_TTL_MS[wk] || TASK_QUOTA_CAL_TTL_MS.default;
    const calAt = Number(entry.calibratedAtMs ?? entry.calibratedAt ?? entry.updatedAt ?? 0);
    if (Number.isFinite(calAt) && calAt > 0 && Number.isFinite(Number(nowMs)) && (Number(nowMs) - calAt) > maxAgeMs) {
      return null;
    }
    const direct = Number(entry.tokensPerPp);
    if (Number.isFinite(direct) && direct >= 100 && direct <= 1e10) return direct;
    const totalTok = Number(entry.calibratedTotalTokens);
    if (Number.isFinite(totalTok) && totalTok >= 15000 && totalTok <= 1e11) {
      return totalTok / 100;
    }
    return null;
  }

  /**
   * 用真实消耗差值更新「每 1% 额度对应多少 token」的校准值（加权平滑，防止单次极小抖动破坏稳定性）
   */
  function updateTokensPerPpCalibration(calibrationStore, {
    accountScopeKey,
    poolKey,
    windowKey,
    deltaTokens,
    deltaPp,
    nowMs = Date.now(),
    source = 'real_reconcile'
  } = {}) {
    if (!calibrationStore || typeof calibrationStore !== 'object') return null;
    const tok = Number(deltaTokens);
    const pp = Number(deltaPp);
    if (!Number.isFinite(tok) || tok <= 0 || !Number.isFinite(pp) || pp <= 0.01) return null;
    const observedRate = tok / pp;
    if (!Number.isFinite(observedRate) || observedRate < 100 || observedRate > 1e10) return null;

    const key = buildQuotaCalibrationKey(accountScopeKey, poolKey, windowKey);
    const prev = calibrationStore instanceof Map ? calibrationStore.get(key) : calibrationStore[key];
    const prevRate = getEffectiveTokensPerPp(calibrationStore, accountScopeKey, poolKey, windowKey, nowMs);
    const prevSamples = prevRate ? Math.max(0, Number(prev?.sampleCount) || 0) : 0;
    let alpha = prevRate ? Math.max(0.25, 1 / (prevSamples + 1)) : 1;
    let effectiveObserved = observedRate;
    let outlierClamped = false;
    // 已有稳定基线（>=2 次观测）时，对 >5x 极端离群读数（如跨设备并发消耗或取整尖峰）做 Winsorized 夹紧并降权，
    // 既杜绝单次毛刺把后续逐轮估算拉偏数十倍，又保留套餐切换后的平滑收敛能力。
    if (prevRate && prevSamples >= 2) {
      const ratio = observedRate / prevRate;
      if (ratio > 5 || ratio < 0.2) {
        effectiveObserved = ratio > 5 ? prevRate * 5 : prevRate * 0.2;
        alpha = Math.min(alpha, 0.12);
        outlierClamped = true;
      }
    }
    const nextRate = prevRate
      ? Number((prevRate * (1 - alpha) + effectiveObserved * alpha).toFixed(2))
      : Number(effectiveObserved.toFixed(2));
    const nextEntry = {
      tokensPerPp: nextRate,
      calibratedTotalTokens: Math.round(nextRate * 100),
      lastObservedTokensPerPp: Number(observedRate.toFixed(2)),
      ...(outlierClamped ? { outlierClamped: true } : {}),
      calibratedAtMs: Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now(),
      sampleCount: prevSamples + 1,
      source
    };
    if (calibrationStore instanceof Map) calibrationStore.set(key, nextEntry);
    else calibrationStore[key] = nextEntry;
    return nextEntry;
  }

  /**
   * 暂时拿不到真实额度时，用本轮 token 消耗 × 已校准的「每 1% 额度对应 token」生成带 ≈ 的临时估算观测
   */
  function createEstimatedTurnQuotaObservation({
    taskId,
    sessionId = null,
    accountScopeKey = null,
    accountMasked = null,
    poolKey = 'shared_gemini_main',
    modelIds = [],
    turnTokens = 0,
    startedAtMs = null,
    endedAtMs = null,
    calibrationStore = null,
    anchorSnapshot = null,
    nowMs = Date.now(),
    reasonCode = 'awaiting_real_quota_sample'
  } = {}) {
    const normPool = normalizePoolKey(poolKey) || 'shared_gemini_main';
    const tok = Math.max(0, Number(turnTokens) || 0);
    const windows = {};
    for (const wk of ['5h', 'weekly']) {
      const rate = getEffectiveTokensPerPp(calibrationStore, accountScopeKey, normPool, wk, nowMs);
      const estPp = (tok > 0 && rate && rate > 0)
        ? Number(Math.max(0.01, Math.min(100, tok / rate)).toFixed(2))
        : null;
      const anchorBucket = resolvePoolFromSnapshot(anchorSnapshot, normPool)?.buckets?.[wk] || null;
      windows[wk] = {
        windowKey: wk,
        windowDisplay: formatQuotaWindowDisplayTag(wk),
        status: 'estimated',
        isEstimated: true,
        pendingRealReconcile: true,
        attributionKind: 'estimated_from_tokens',
        isApportionable: true,
        deltaPp: estPp,
        estimatedDeltaPp: estPp,
        estimatedFromTokens: tok,
        estimatedTokensPerPp: rate,
        before: makeBucketSnapRef(anchorBucket, anchorSnapshot?.fetchedAtMs ?? null),
        after: null,
        reasonCode,
        reconcileBlockedReason: null,
        reconcileBlockedHint: null,
        settled: false
      };
    }
    return {
      schemaVersion: 1,
      taskId: String(taskId || `est_${nowMs}`),
      sessionId: sessionId ? String(sessionId) : null,
      accountScopeKey: accountScopeKey ? String(accountScopeKey) : null,
      accountMasked: accountMasked || null,
      poolKey: normPool,
      modelIds: Array.isArray(modelIds) ? modelIds.slice() : [],
      taskStatus: 'completed',
      isEstimated: true,
      pendingRealReconcile: true,
      turnTokens: tok,
      startedAtMs: toPositiveMsOrNull(startedAtMs) ?? nowMs,
      endedAtMs: toPositiveMsOrNull(endedAtMs) ?? nowMs,
      accountSwitched: false,
      windows
    };
  }

  /**
   * 按 token 权重精确分摊 totalPp 到多轮，保留 2 位小数并用最大余数配平末项，保证分摊之和严格等于 totalPp
   */
  function apportionRealDeltaPpByTokens(totalPp, tokenWeights, decimals = 2) {
    const weights = Array.isArray(tokenWeights) ? tokenWeights.map(v => Math.max(0, Number(v) || 0)) : [];
    const n = weights.length;
    if (n === 0) return [];
    const factor = Math.pow(10, decimals);
    const totalUnits = Math.max(0, Math.round((Number(totalPp) || 0) * factor));
    const sumW = weights.reduce((a, b) => a + b, 0);
    if (totalUnits === 0) return weights.map(() => 0);
    const effectiveWeights = sumW > 0 ? weights : weights.map(() => 1);
    const denom = sumW > 0 ? sumW : n;

    const rawShares = effectiveWeights.map((w, idx) => {
      const exact = (totalUnits * w) / denom;
      const floor = Math.floor(exact);
      return { idx, floor, rem: exact - floor };
    });
    let remaining = totalUnits - rawShares.reduce((s, r) => s + r.floor, 0);
    const sorted = rawShares.slice().sort((a, b) => (b.rem - a.rem) || (a.idx - b.idx));
    for (let i = 0; i < remaining && i < sorted.length; i++) {
      sorted[i].floor += 1;
    }
    const result = new Array(n);
    for (const r of sorted) {
      result[r.idx] = Number((r.floor / factor).toFixed(decimals));
    }
    return result;
  }

  /**
   * 拿到新真实额度快照后，将区间内带 ≈ 的估算轮次重算为真实值：
   * 1) 同周期未跨重置：用 (prevReal - nextReal) 按各轮 token 消耗比例精确分摊，总和严格等于真实差值；
   * 2) 跨过额度重置时间：按 resetBoundaryMs 分开算——重置后各轮按满额 100% 起点重算，重置前与跨边界轮次保留 ≈ 并标注悬停说明；
   * 3) 用本次真实差值更新「每 1% 额度对应多少 token」校准表；
   * 4) 返回可供 daily-usage-compare 同步重算今日用量的窗口真实差值摘要。
   */
  function reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap,
    nextRealSnap,
    estimatedTurns = [],
    calibrationStore = null,
    nowMs = Date.now(),
    lang = 'zh-CN'
  } = {}) {
    const prevNorm = prevRealSnap && prevRealSnap.schemaVersion === 1
      ? prevRealSnap
      : normalizeHostQuotaSnapshot(prevRealSnap, { nowMs });
    const nextNorm = nextRealSnap && nextRealSnap.schemaVersion === 1
      ? nextRealSnap
      : normalizeHostQuotaSnapshot(nextRealSnap, { nowMs });
    const list = Array.isArray(estimatedTurns) ? estimatedTurns : [];
    const updatedTurns = list.map(t => (t && typeof t === 'object' ? { ...t, windows: { ...(t.windows || {}) } } : t));
    const windowReports = {};
    const calibrationUpdates = [];
    const dailyAdjustments = [];

    if (!nextNorm || !nextNorm.pools || !updatedTurns.length) {
      return { ok: false, reason: 'missing_snapshot_or_turns', turns: updatedTurns, windowReports, calibrationUpdates, dailyAdjustments };
    }
    if (prevNorm?.accountScopeKey && nextNorm.accountScopeKey && !isSameAccountScope(prevNorm.accountScopeKey, nextNorm.accountScopeKey)) {
      return { ok: false, reason: 'account_scope_mismatch', turns: updatedTurns, windowReports, calibrationUpdates, dailyAdjustments };
    }
    const targetSnapScope = normalizeAccountScopeKey(nextNorm.accountScopeKey || prevNorm?.accountScopeKey);

    const isEn = lang === 'en';
    const isTw = lang === 'zh-TW';
    const resetBlockedHint = isEn
      ? 'This turn occurred before or across a quota reset boundary, so exact consumption cannot be derived from the post-reset reading; estimate kept.'
      : (isTw
        ? '該輪次位於額度重設前或跨過重設邊界，無法以重設後的讀數反推精確差值，保留估算值'
        : '该轮次位于额度重置前或跨过重置边界，无法用重置后的读数反推精确差值，保留估算值');

    // 按 poolKey 分组处理，避免不同额度池或不同账号混算
    const turnsByPool = new Map();
    for (const turn of updatedTurns) {
      if (!turn || typeof turn !== 'object') continue;
      if (targetSnapScope && turn.accountScopeKey && !isSameAccountScope(turn.accountScopeKey, targetSnapScope)) {
        continue;
      }
      const pk = normalizePoolKey(turn.poolKey) || 'shared_gemini_main';
      if (!turnsByPool.has(pk)) turnsByPool.set(pk, []);
      turnsByPool.get(pk).push(turn);
    }

    for (const [poolKey, poolTurns] of turnsByPool.entries()) {
      const prevPool = prevNorm ? resolvePoolFromSnapshot(prevNorm, poolKey) : null;
      const nextPool = resolvePoolFromSnapshot(nextNorm, poolKey);
      if (!nextPool || nextPool.noPermission) continue;

      for (const wk of ['5h', 'weekly']) {
        const prevBucket = prevPool?.buckets?.[wk] || null;
        const nextBucket = nextPool?.buckets?.[wk] || null;
        if (!nextBucket || nextBucket.remainingFraction === null || nextBucket.remainingFraction === undefined) continue;

        const targetTurns = poolTurns.filter(t => t.windows?.[wk]?.status === 'estimated' || t.windows?.[wk]?.pendingRealReconcile);
        if (!targetTurns.length) continue;

        const prevTs = toPositiveMsOrNull(prevNorm?.fetchedAtMs) || 0;
        const nextTs = toPositiveMsOrNull(nextNorm.fetchedAtMs) || nowMs;
        const prevFrac = prevBucket && prevBucket.remainingFraction !== null ? Number(prevBucket.remainingFraction) : null;
        const nextFrac = Number(nextBucket.remainingFraction);
        const prevResetMs = toPositiveMsOrNull(prevBucket?.resetAtMs);
        const nextResetMs = toPositiveMsOrNull(nextBucket?.resetAtMs);

        const sameKnownReset = Boolean(
          prevResetMs !== null
          && nextResetMs !== null
          && Math.abs(nextResetMs - prevResetMs) <= RESET_TIME_SHIFT_TOLERANCE_MS
        );
        const rolloverLag = Boolean(
          sameKnownReset
          && prevResetMs <= nextTs
          && nextTs <= prevResetMs + 300 * 1000
        );
        const resetAdvanced = Boolean(
          prevResetMs !== null
          && nextResetMs !== null
          && (nextResetMs - prevResetMs) > RESET_TIME_SHIFT_TOLERANCE_MS
        );
        const sameResetLargeJump = Boolean(
          prevFrac !== null
          && ((nextFrac - prevFrac) > 0.05 || (nextFrac >= 1 - FRACTION_EPSILON && prevFrac < 1 - FRACTION_EPSILON))
        );
        const resetPassedBetween = Boolean(
          prevResetMs !== null
          && !rolloverLag
          && prevTs > 0
          && prevResetMs > prevTs
          && prevResetMs <= nextTs
          && (!sameKnownReset || sameResetLargeJump)
        );
        const rebounded = prevFrac !== null && (nextFrac - prevFrac) > FRACTION_EPSILON;
        const crossedReset = Boolean(resetAdvanced || resetPassedBetween || rebounded);

        const reportKey = `${poolKey}:${wk}`;

        if (!crossedReset && prevFrac !== null) {
          const realTotalDeltaPp = Number(Math.max(0, (prevFrac - nextFrac) * 100).toFixed(2));
          const tokenWeights = targetTurns.map(t => Math.max(0, Number(t.turnTokens ?? t.windows?.[wk]?.estimatedFromTokens ?? 0)));
          const sumTokens = tokenWeights.reduce((a, b) => a + b, 0);
          const shares = apportionRealDeltaPpByTokens(realTotalDeltaPp, tokenWeights, 2);

          for (let i = 0; i < targetTurns.length; i++) {
            const turn = targetTurns[i];
            const prevWin = turn.windows[wk] || {};
            turn.windows[wk] = {
              ...prevWin,
              windowKey: wk,
              windowDisplay: formatQuotaWindowDisplayTag(wk),
              status: 'reconciled_real',
              isEstimated: false,
              pendingRealReconcile: false,
              reconciledFromReal: true,
              attributionKind: 'reconciled_from_real_diff',
              deltaPp: shares[i],
              before: makeBucketSnapRef(prevBucket, prevTs),
              after: makeBucketSnapRef(nextBucket, nextTs),
              reasonCode: 'reconciled_real_diff',
              reconcileBlockedReason: null,
              reconcileBlockedHint: null,
              settled: true
            };
          }

          let calEntry = null;
          if (calibrationStore && sumTokens > 0 && realTotalDeltaPp > 0.01) {
            calEntry = updateTokensPerPpCalibration(calibrationStore, {
              accountScopeKey: nextNorm.accountScopeKey || prevNorm?.accountScopeKey,
              poolKey,
              windowKey: wk,
              deltaTokens: sumTokens,
              deltaPp: realTotalDeltaPp,
              nowMs: nextTs,
              source: 'real_reconcile'
            });
            if (calEntry) {
              calibrationUpdates.push({ poolKey, windowKey: wk, ...calEntry });
            }
          }

          dailyAdjustments.push({
            accountScopeKey: nextNorm.accountScopeKey || prevNorm?.accountScopeKey || null,
            poolKey,
            windowKey: wk,
            ts: nextTs,
            realDeltaPp: realTotalDeltaPp,
            crossedReset: false,
            reconciledCount: targetTurns.length
          });
          windowReports[reportKey] = {
            poolKey,
            windowKey: wk,
            crossedReset: false,
            realTotalDeltaPp,
            sumTokens,
            reconciledCount: targetTurns.length,
            keptEstimatedCount: 0,
            calibrationUpdated: Boolean(calEntry)
          };
        } else {
          // 跨过额度重置时间：按 resetBoundaryMs 分开计算重置前与重置后（排除 rolloverLag 假边界）
          const resetBoundaryMs = resetPassedBetween ? prevResetMs : null;
          const preResetTurns = [];
          const postResetTurns = [];
          const ambiguousTurns = [];

          for (const turn of targetTurns) {
            const sMs = Number(turn.startedAtMs ?? turn.endedAtMs ?? 0);
            const eMs = Number(turn.endedAtMs ?? turn.startedAtMs ?? 0);
            if (resetBoundaryMs !== null && eMs > 0 && eMs <= resetBoundaryMs) {
              preResetTurns.push(turn);
            } else if (resetBoundaryMs !== null && sMs >= resetBoundaryMs) {
              postResetTurns.push(turn);
            } else {
              ambiguousTurns.push(turn);
            }
          }

          // 1) 重置前与跨边界轮次：无法从重置后读数反推精确差值，保留 ≈ 并注明原因
          for (const turn of [...preResetTurns, ...ambiguousTurns]) {
            const prevWin = turn.windows[wk] || {};
            turn.windows[wk] = {
              ...prevWin,
              windowKey: wk,
              windowDisplay: formatQuotaWindowDisplayTag(wk),
              status: 'estimated',
              isEstimated: true,
              pendingRealReconcile: false,
              reconcileBlockedReason: 'reset_boundary_crossed',
              reconcileBlockedHint: resetBlockedHint,
              reasonCode: 'reset_boundary_crossed',
              settled: true
            };
          }

          // 2) 重置后轮次：若无跨边界模糊轮次，以新周期满额 100% (1.0) 为起点按比例精确分摊
          let postRealDeltaPp = 0;
          let postReconciledCount = 0;
          let postCalUpdated = false;
          if (postResetTurns.length > 0 && ambiguousTurns.length === 0) {
            postRealDeltaPp = Number(Math.max(0, (1 - nextFrac) * 100).toFixed(2));
            const postWeights = postResetTurns.map(t => Math.max(0, Number(t.turnTokens ?? t.windows?.[wk]?.estimatedFromTokens ?? 0)));
            const postSumTokens = postWeights.reduce((a, b) => a + b, 0);
            const postShares = apportionRealDeltaPpByTokens(postRealDeltaPp, postWeights, 2);
            const postResetAnchor = {
              bucketId: nextBucket.bucketId,
              remainingFraction: 1,
              remainingPct: 100,
              sampledAtMs: resetBoundaryMs,
              resetTimeIso: nextBucket.resetTimeIso || null,
              resetAtMs: nextBucket.resetAtMs ?? null,
              source: AUTHORITATIVE_QUOTA_SOURCE
            };
            for (let i = 0; i < postResetTurns.length; i++) {
              const turn = postResetTurns[i];
              const prevWin = turn.windows[wk] || {};
              turn.windows[wk] = {
                ...prevWin,
                windowKey: wk,
                windowDisplay: formatQuotaWindowDisplayTag(wk),
                status: 'reconciled_real',
                isEstimated: false,
                pendingRealReconcile: false,
                reconciledFromReal: true,
                reconciledSegment: 'post_reset',
                attributionKind: 'reconciled_post_reset_real',
                deltaPp: postShares[i],
                before: postResetAnchor,
                after: makeBucketSnapRef(nextBucket, nextTs),
                reasonCode: 'reconciled_post_reset_real',
                reconcileBlockedReason: null,
                reconcileBlockedHint: null,
                settled: true
              };
            }
            postReconciledCount = postResetTurns.length;
            if (calibrationStore && postSumTokens > 0 && postRealDeltaPp > 0.01) {
              const calEntry = updateTokensPerPpCalibration(calibrationStore, {
                accountScopeKey: nextNorm.accountScopeKey || prevNorm?.accountScopeKey,
                poolKey,
                windowKey: wk,
                deltaTokens: postSumTokens,
                deltaPp: postRealDeltaPp,
                nowMs: nextTs,
                source: 'real_reconcile_post_reset'
              });
              if (calEntry) {
                postCalUpdated = true;
                calibrationUpdates.push({ poolKey, windowKey: wk, ...calEntry });
              }
            }
            dailyAdjustments.push({
              accountScopeKey: nextNorm.accountScopeKey || prevNorm?.accountScopeKey || null,
              poolKey,
              windowKey: wk,
              ts: nextTs,
              realDeltaPp: postRealDeltaPp,
              crossedReset: true,
              segment: 'post_reset',
              reconciledCount: postReconciledCount
            });
          } else {
            // 有跨边界模糊轮次时，重置后轮次也无法准确拆分，保守保留 ≈ 并给出原因
            for (const turn of postResetTurns) {
              const prevWin = turn.windows[wk] || {};
              turn.windows[wk] = {
                ...prevWin,
                windowKey: wk,
                windowDisplay: formatQuotaWindowDisplayTag(wk),
                status: 'estimated',
                isEstimated: true,
                pendingRealReconcile: false,
                reconcileBlockedReason: 'reset_boundary_ambiguous',
                reconcileBlockedHint: resetBlockedHint,
                reasonCode: 'reset_boundary_ambiguous',
                settled: true
              };
            }
          }

          windowReports[reportKey] = {
            poolKey,
            windowKey: wk,
            crossedReset: true,
            resetBoundaryMs,
            preResetKeptEstimatedCount: preResetTurns.length,
            ambiguousKeptEstimatedCount: ambiguousTurns.length,
            postResetReconciledCount: postReconciledCount,
            postResetRealDeltaPp: postRealDeltaPp,
            reconciledCount: postReconciledCount,
            keptEstimatedCount: targetTurns.length - postReconciledCount,
            calibrationUpdated: postCalUpdated
          };
        }
      }
    }

    for (const turn of updatedTurns) {
      if (!turn || !turn.windows) continue;
      const ws = Object.values(turn.windows).filter(Boolean);
      turn.isEstimated = ws.some(w => w.status === 'estimated' || w.isEstimated === true);
      turn.pendingRealReconcile = ws.some(w => w.pendingRealReconcile === true);
    }

    return {
      ok: true,
      turns: updatedTurns,
      windowReports,
      calibrationUpdates,
      dailyAdjustments
    };
  }

  /**
   * 仅保留影响任务配额状态实质内容的有效字段并做稳定键序规范化（显式忽略 savedAtMs / updatedAtMs 等易变元数据），
   * 用于落盘前脏写抑制，避免空闲/高频轮询产生冗余磁盘 I/O。
   */
  const TASK_QUOTA_VOLATILE_DIFF_KEYS = new Set(['savedAtMs', 'updatedAtMs']);

  function canonicalizeEffectiveQuotaValue(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      return Object.is(value, -0) ? 0 : value;
    }
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
      return value.map(item => canonicalizeEffectiveQuotaValue(item));
    }
    if (typeof value === 'object') {
      const keys = Object.keys(value).sort();
      const out = {};
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (TASK_QUOTA_VOLATILE_DIFF_KEYS.has(k)) continue;
        const v = value[k];
        if (v === undefined) continue;
        out[k] = canonicalizeEffectiveQuotaValue(v);
      }
      return out;
    }
    return null;
  }

  function normalizeHistorySessionsForSignature(payloadOrSessions) {
    if (!payloadOrSessions) return [];
    let sessions = [];
    if (Array.isArray(payloadOrSessions)) {
      sessions = payloadOrSessions;
    } else if (payloadOrSessions instanceof Map) {
      const built = buildTaskQuotaHistoryPayload(payloadOrSessions, { nowMs: 0 });
      sessions = built.sessions || [];
    } else if (typeof payloadOrSessions === 'object') {
      if (Array.isArray(payloadOrSessions.sessions)) {
        sessions = payloadOrSessions.sessions;
      } else {
        const built = buildTaskQuotaHistoryPayload(payloadOrSessions, { nowMs: 0 });
        sessions = built.sessions || [];
      }
    }
    return sessions
      .filter(s => s && typeof s === 'object' && String(s.sessionId || '').trim())
      .map(s => ({
        sessionId: String(s.sessionId).trim(),
        entries: (Array.isArray(s.entries) ? s.entries : [])
          .map(e => serializeTaskQuotaHistoryEntry(e))
          .filter(Boolean)
          .map(e => canonicalizeEffectiveQuotaValue(e))
      }))
      .filter(s => s.entries.length > 0)
      .sort((a, b) => (a.sessionId < b.sessionId ? -1 : (a.sessionId > b.sessionId ? 1 : 0)));
  }

  function buildTaskQuotaHistorySignature(payloadOrSessions) {
    try {
      const normalized = normalizeHistorySessionsForSignature(payloadOrSessions);
      return JSON.stringify(normalized);
    } catch {
      return '';
    }
  }

  function hasTaskQuotaHistoryChanged(prevPayloadOrSessions, nextPayloadOrSessions) {
    const prevSig = buildTaskQuotaHistorySignature(prevPayloadOrSessions);
    const nextSig = buildTaskQuotaHistorySignature(nextPayloadOrSessions);
    if (!prevSig && !nextSig) return false;
    return prevSig !== nextSig;
  }

  let cachedSafeWriteJsonIfChangedSync = undefined;
  function resolveSafeWriteJsonIfChangedSync() {
    if (cachedSafeWriteJsonIfChangedSync !== undefined) return cachedSafeWriteJsonIfChangedSync;
    try {
      if (typeof require === 'function') {
        const storageMod = require('./meter-storage');
        if (storageMod && typeof storageMod.safeWriteJsonIfChangedSync === 'function') {
          cachedSafeWriteJsonIfChangedSync = storageMod.safeWriteJsonIfChangedSync;
          return cachedSafeWriteJsonIfChangedSync;
        }
      }
    } catch { }
    cachedSafeWriteJsonIfChangedSync = null;
    return null;
  }

  function buildTaskIndexMap(sessions) {
    const index = new Map();
    for (const s of (Array.isArray(sessions) ? sessions : [])) {
      const sid = String(s?.sessionId || '').trim();
      if (!sid) continue;
      const taskIds = new Set();
      for (const e of (Array.isArray(s.entries) ? s.entries : [])) {
        const tid = String(e?.taskId || '').trim();
        if (tid) taskIds.add(tid);
      }
      if (taskIds.size > 0) index.set(sid, taskIds);
    }
    return index;
  }

  function snapshotTaskIndexSummary(indexMap, meta = {}) {
    const sessions = {};
    let taskCount = 0;
    for (const [sid, set] of indexMap.entries()) {
      const ids = Array.from(set);
      sessions[sid] = ids;
      taskCount += ids.length;
    }
    return {
      sessionCount: indexMap.size,
      taskCount,
      lastSignature: meta.lastSignature || '',
      lastPersistedPath: meta.lastPersistedPath || null,
      lastPersistedBytes: meta.lastPersistedBytes || 0,
      sessions
    };
  }

  /**
   * 任务配额状态落盘脏写抑制守卫：
   * - 落盘前比对有效字段规范化指纹，忽略 savedAtMs / updatedAtMs 等非实质变化；
   * - 真实磁盘写入优先复用 safeWriteJsonIfChangedSync（或字节比对）跳过与磁盘现有文件完全一致的 .tmp 重写；
   * - 有新增或更新时执行完整原子写盘，并即时刷新内存索引；写入失败不污染基线指纹以保证后续自动重试。
   */
  function createTaskQuotaHistoryPersistenceGuard(options = {}) {
    let lastSignature = '';
    let lastPersistedPath = null;
    let lastPersistedBytes = 0;
    let indexedSessions = new Map();
    let writesPerformed = 0;
    let writesSkipped = 0;

    function refreshMemoryIndex(sessions, sig, filePath, bytesLen) {
      lastSignature = sig || '';
      if (filePath) lastPersistedPath = filePath;
      if (Number.isFinite(Number(bytesLen)) && Number(bytesLen) >= 0) {
        lastPersistedBytes = Number(bytesLen);
      }
      indexedSessions = buildTaskIndexMap(sessions);
    }

    function seedFromPayload(raw, filePath = null) {
      const parsed = parseTaskQuotaHistoryPayload(raw);
      if (!parsed.ok) return false;
      const sig = buildTaskQuotaHistorySignature(parsed.sessions);
      if (!sig) return false;
      const bytesLen = typeof raw === 'string'
        ? (typeof Buffer !== 'undefined' ? Buffer.byteLength(raw, 'utf8') : raw.length)
        : 0;
      refreshMemoryIndex(parsed.sessions, sig, filePath, bytesLen);
      return true;
    }

    function seedFromFile(filePath, fsImpl) {
      try {
        const fsMod = fsImpl || (typeof require === 'function' ? require('node:fs') : null);
        if (!fsMod || !filePath || !fsMod.existsSync(filePath)) return false;
        const text = fsMod.readFileSync(filePath, 'utf8');
        return seedFromPayload(text, filePath);
      } catch {
        return false;
      }
    }

    function persistIfChanged(filePath, sessionHistory, opts = {}) {
      const payload = (
        sessionHistory
        && typeof sessionHistory === 'object'
        && !(sessionHistory instanceof Map)
        && Array.isArray(sessionHistory.sessions)
        && Number.isFinite(Number(sessionHistory.schemaVersion))
      )
        ? sessionHistory
        : buildTaskQuotaHistoryPayload(sessionHistory, opts);

      if (!payload || !Array.isArray(payload.sessions) || !payload.sessions.length) {
        writesSkipped += 1;
        return { ok: true, skipped: true, reason: 'empty', writesPerformed, writesSkipped };
      }

      const nextSig = buildTaskQuotaHistorySignature(payload);
      if (nextSig && nextSig === lastSignature && opts.force !== true) {
        writesSkipped += 1;
        return {
          ok: true,
          skipped: true,
          reason: 'unchanged',
          signature: nextSig,
          writesPerformed,
          writesSkipped
        };
      }

      const writeFn = typeof opts.writeFn === 'function'
        ? opts.writeFn
        : (typeof options.writeFn === 'function' ? options.writeFn : null);

      if (writeFn) {
        const writeRes = writeFn(filePath, payload);
        if (writeRes && writeRes.ok === false) {
          return { ok: false, skipped: false, reason: writeRes.reason || 'write_failed', writesPerformed, writesSkipped };
        }
        refreshMemoryIndex(payload.sessions, nextSig, filePath, writeRes?.bytes ?? 0);
        writesPerformed += 1;
        return {
          ok: true,
          skipped: false,
          reason: 'written',
          path: filePath,
          entries: payload.totalEntries,
          sessions: payload.sessions.length,
          signature: nextSig,
          writesPerformed,
          writesSkipped
        };
      }

      try {
        const fsMod = opts.fs || options.fs || (typeof require === 'function' ? require('node:fs') : null);
        const pathMod = typeof require === 'function' ? require('node:path') : null;
        if (!fsMod || !pathMod || !filePath) {
          return { ok: false, skipped: false, reason: 'fs_unavailable', writesPerformed, writesSkipped };
        }

        const indent = opts.indent !== undefined
          ? opts.indent
          : (options.indent !== undefined ? options.indent : 0);

        // 冷启动首次未 seed 时，先比对磁盘现有文件内容，若有效数据或字节完全一致则免去 .tmp 写盘并即时同步内存索引
        if (!lastSignature && opts.force !== true && fsMod.existsSync(filePath)) {
          try {
            const diskText = fsMod.readFileSync(filePath, 'utf8');
            const parsedDisk = parseTaskQuotaHistoryPayload(diskText);
            if (parsedDisk.ok && buildTaskQuotaHistorySignature(parsedDisk.sessions) === nextSig) {
              const diskBytes = typeof Buffer !== 'undefined' ? Buffer.byteLength(diskText, 'utf8') : diskText.length;
              refreshMemoryIndex(payload.sessions, nextSig, filePath, diskBytes);
              writesSkipped += 1;
              return {
                ok: true,
                skipped: true,
                reason: 'unchanged',
                skippedByDiskCompare: true,
                path: filePath,
                bytes: diskBytes,
                entries: payload.totalEntries,
                sessions: payload.sessions.length,
                signature: nextSig,
                writesPerformed,
                writesSkipped
              };
            }
          } catch { }
        }

        const safeWriteIfChanged = opts.useSafeStorage === false ? null : resolveSafeWriteJsonIfChangedSync();
        if (safeWriteIfChanged) {
          const writeRes = safeWriteIfChanged(filePath, payload, {
            fs: fsMod,
            indent,
            validate: (data) => Boolean(data && Array.isArray(data.sessions))
          });
          if (!writeRes || writeRes.ok !== true) {
            return {
              ok: false,
              skipped: false,
              reason: writeRes?.error || writeRes?.phase || 'write_failed',
              writesPerformed,
              writesSkipped
            };
          }
          if (writeRes.skippedUnchanged === true) {
            refreshMemoryIndex(payload.sessions, nextSig, filePath, writeRes.bytes ?? 0);
            writesSkipped += 1;
            return {
              ok: true,
              skipped: true,
              reason: 'unchanged',
              skippedByDiskCompare: true,
              path: filePath,
              bytes: writeRes.bytes ?? 0,
              entries: payload.totalEntries,
              sessions: payload.sessions.length,
              signature: nextSig,
              writesPerformed,
              writesSkipped
            };
          }
          refreshMemoryIndex(payload.sessions, nextSig, filePath, writeRes.bytesWritten ?? 0);
          writesPerformed += 1;
          return {
            ok: true,
            skipped: false,
            reason: 'written',
            path: filePath,
            bytes: writeRes.bytesWritten ?? 0,
            entries: payload.totalEntries,
            sessions: payload.sessions.length,
            signature: nextSig,
            writesPerformed,
            writesSkipped
          };
        }

        // 兜底原子写盘路径（同样内置磁盘字节比对免无变重写）
        const dir = pathMod.dirname(filePath);
        if (!fsMod.existsSync(dir)) fsMod.mkdirSync(dir, { recursive: true });
        const serialized = JSON.stringify(payload, null, indent) + '\n';
        const expectedBuf = Buffer.from(serialized, 'utf8');
        if (fsMod.existsSync(filePath)) {
          try {
            const diskRaw = fsMod.readFileSync(filePath);
            const diskBuf = Buffer.isBuffer(diskRaw) ? diskRaw : Buffer.from(String(diskRaw), 'utf8');
            if (diskBuf.length === expectedBuf.length && diskBuf.equals(expectedBuf)) {
              refreshMemoryIndex(payload.sessions, nextSig, filePath, expectedBuf.length);
              writesSkipped += 1;
              return {
                ok: true,
                skipped: true,
                reason: 'unchanged',
                skippedByDiskCompare: true,
                path: filePath,
                bytes: expectedBuf.length,
                entries: payload.totalEntries,
                sessions: payload.sessions.length,
                signature: nextSig,
                writesPerformed,
                writesSkipped
              };
            }
          } catch { }
        }
        const tmpFile = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
        try {
          fsMod.writeFileSync(tmpFile, serialized, 'utf8');
          fsMod.renameSync(tmpFile, filePath);
        } catch (writeErr) {
          try { if (fsMod.existsSync(tmpFile)) fsMod.unlinkSync(tmpFile); } catch { }
          throw writeErr;
        }
        refreshMemoryIndex(payload.sessions, nextSig, filePath, expectedBuf.length);
        writesPerformed += 1;
        return {
          ok: true,
          skipped: false,
          reason: 'written',
          path: filePath,
          bytes: expectedBuf.length,
          entries: payload.totalEntries,
          sessions: payload.sessions.length,
          signature: nextSig,
          writesPerformed,
          writesSkipped
        };
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          reason: err?.message || 'write_failed',
          writesPerformed,
          writesSkipped
        };
      }
    }

    return {
      seedFromPayload,
      seedFromFile,
      persistIfChanged,
      getLastSignature: () => lastSignature,
      getMemoryIndexSummary: () => snapshotTaskIndexSummary(indexedSessions, {
        lastSignature,
        lastPersistedPath,
        lastPersistedBytes
      }),
      getStats: () => ({ writesPerformed, writesSkipped }),
      reset() {
        lastSignature = '';
        lastPersistedPath = null;
        lastPersistedBytes = 0;
        indexedSessions = new Map();
        writesPerformed = 0;
        writesSkipped = 0;
      }
    };
  }

  /**
   * 单次便捷落盘接口：委托持久守卫走 safeWriteJsonIfChangedSync，避免无变 .tmp 重写。
   */
  function persistTaskQuotaHistoryIfChanged(filePath, sessionHistory, opts = {}) {
    const guard = createTaskQuotaHistoryPersistenceGuard(opts);
    return guard.persistIfChanged(filePath, sessionHistory, opts);
  }

  const exportsObj = {
    AUTHORITATIVE_QUOTA_SOURCE,
    DEFAULT_SYNC_WINDOW_MS,
    DEFAULT_STALE_SNAPSHOT_MS,
    TASK_QUOTA_CAL_TTL_MS,
    TASK_QUOTA_HISTORY_SCHEMA_VERSION,
    TASK_QUOTA_HISTORY_FILE,
    TASK_QUOTA_HISTORY_MAX_SESSIONS,
    TASK_QUOTA_HISTORY_MAX_ENTRIES_PER_SESSION,
    TASK_QUOTA_HISTORY_MAX_TOTAL_ENTRIES,
    buildQuotaCalibrationKey,
    getEffectiveTokensPerPp,
    updateTokensPerPpCalibration,
    createEstimatedTurnQuotaObservation,
    apportionRealDeltaPpByTokens,
    reconcileEstimatedTurnsWithRealSnapshot,
    serializeTaskQuotaHistoryEntry,
    buildTaskQuotaHistoryPayload,
    parseTaskQuotaHistoryPayload,
    mergeTaskQuotaHistoryEntries,
    buildTaskQuotaHistorySignature,
    hasTaskQuotaHistoryChanged,
    createTaskQuotaHistoryPersistenceGuard,
    persistTaskQuotaHistoryIfChanged,
    resolveTaskQuotaHistoryEntryRecencyMs,
    resolveTaskQuotaHistorySessionRecencyMs,
    redactQuotaHistoryString,
    formatQuotaWindowDisplayTag,
    normalizeWindowKey,
    normalizePoolKey,
    maskAccountIdentity,
    normalizeHostQuotaSnapshot,
    evaluateTaskQuotaDelta,
    attachTaskQuotaToReplies,
    createTaskQuotaTracker,
    formatTaskQuotaWindowCompact,
    formatTaskQuotaCompact,
    formatTaskQuotaDetail
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  if (root && typeof root === 'object') {
    root.__AGTaskQuota = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
