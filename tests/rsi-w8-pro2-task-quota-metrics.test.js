'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const taskQuota = require(path.join(ROOT_DIR, 'lib', 'meter-task-quota'));
const metricsSpec = require(path.join(ROOT_DIR, 'lib', 'meter-metrics-spec'));

function buildHostQuotaSnap({
  accountScopeKey = 'acct_a',
  email = 'a@example.com',
  fetchedAtMs,
  sourceType = 'quota_summary_and_configs',
  dataFreshness = 'host_default',
  ok = true,
  pools = null,
  g5h = 0.8,
  g7d = 0.9,
  p3_5h = 0.7,
  p3_7d = 0.85,
  reset5hMs = null,
  reset7dMs = null
}) {
  const r5 = reset5hMs ?? (fetchedAtMs + 4 * 3600 * 1000);
  const r7 = reset7dMs ?? (fetchedAtMs + 6 * 86400 * 1000);
  const resolvedPools = pools || [
    {
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      sourceType,
      buckets: [
        {
          bucketId: 'gemini_5h',
          windowKey: '5h',
          remainingFraction: g5h,
          resetAtMs: r5,
          resetTimeIso: new Date(r5).toISOString()
        },
        {
          bucketId: 'gemini_7d',
          windowKey: 'weekly',
          remainingFraction: g7d,
          resetAtMs: r7,
          resetTimeIso: new Date(r7).toISOString()
        }
      ]
    },
    {
      poolKey: 'shared_3p_pool',
      title: '3P',
      sourceType,
      buckets: [
        {
          bucketId: '3p_5h',
          windowKey: '5h',
          remainingFraction: p3_5h,
          resetAtMs: r5,
          resetTimeIso: new Date(r5).toISOString()
        },
        {
          bucketId: '3p_7d',
          windowKey: 'weekly',
          remainingFraction: p3_7d,
          resetAtMs: r7,
          resetTimeIso: new Date(r7).toISOString()
        }
      ]
    }
  ];

  return {
    ok,
    accountScopeKey,
    email,
    identityVerified: true,
    fetchedAtMs,
    lastSuccessAtMs: fetchedAtMs,
    dataFreshness,
    snapshot: {
      fetchedAtMs,
      pools: resolvedPools
    }
  };
}

test('R8-03-1: 跨账号多段任务按各段独立起止时间窗与所属账号判定并发重叠', () => {
  const t0 = Date.UTC(2026, 11, 24, 10, 0, 0);
  const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });

  const acctAStart = buildHostQuotaSnap({ accountScopeKey: 'acct_a', email: 'a@example.com', g5h: 0.90, g7d: 0.90, fetchedAtMs: t0 });
  const acctAEnd = buildHostQuotaSnap({ accountScopeKey: 'acct_a', email: 'a@example.com', g5h: 0.87, g7d: 0.895, fetchedAtMs: t0 + 3500 });
  const acctBStart = buildHostQuotaSnap({ accountScopeKey: 'acct_b', email: 'b@example.com', g5h: 0.60, g7d: 0.70, fetchedAtMs: t0 + 3500 });
  const acctBEnd = buildHostQuotaSnap({ accountScopeKey: 'acct_b', email: 'b@example.com', g5h: 0.56, g7d: 0.692, fetchedAtMs: t0 + 8000 });

  tracker.recordSnapshot(acctAStart, { nowMs: t0 });
  tracker.recordSnapshot(acctBStart, { nowMs: t0 + 3500 });

  tracker.beginTask({ taskId: 't-sw', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 100 });
  tracker.beginTask({ taskId: 't-conc-a', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 200 });
  tracker.finishTask('t-conc-a', { taskStatus: 'completed', nowMs: t0 + 1500 });

  tracker.recordAccountSwitch('t-sw', {
    nextAccountScopeKey: 'acct_b',
    prevAccountEndSnapshot: acctAEnd,
    nextAccountStartSnapshot: acctBStart,
    nowMs: t0 + 3500
  });

  tracker.beginTask({ taskId: 't-conc-b', accountScopeKey: 'acct_b', poolKey: 'shared_gemini_main', nowMs: t0 + 4000 });
  tracker.finishTask('t-conc-b', { taskStatus: 'completed', nowMs: t0 + 6000 });

  const obs = tracker.finishTask('t-sw', { taskStatus: 'completed', endSnapshot: acctBEnd, nowMs: t0 + 8000 });
  assert.equal(obs.accountSwitched, true);
  assert.equal(obs.accountSegments.length, 2);

  const seg0 = obs.accountSegments[0];
  const seg1 = obs.accountSegments[1];

  assert.equal(seg0.windows['5h'].status, 'concurrent_ambiguous');
  assert.equal(seg0.windows['5h'].deltaPp, 3);
  assert.deepEqual(seg0.concurrentTaskIds, ['t-conc-a']);
  assert.deepEqual(seg0.windows['5h'].concurrentTaskIds, ['t-conc-a']);
  assert.equal(seg0.windows['5h'].concurrentTaskIds.includes('t-conc-b'), false);

  assert.equal(seg1.windows['5h'].status, 'concurrent_ambiguous');
  assert.equal(seg1.windows['5h'].deltaPp, 4);
  assert.deepEqual(seg1.concurrentTaskIds, ['t-conc-b']);
  assert.deepEqual(seg1.windows['5h'].concurrentTaskIds, ['t-conc-b']);
  assert.equal(seg1.windows['5h'].concurrentTaskIds.includes('t-conc-a'), false);

  const obsA = tracker.getTaskObservation('t-conc-a', t0 + 8500);
  assert.ok(obsA.accountSegments[0].concurrentTaskIds.includes('t-sw'));
  assert.equal(obsA.accountSegments[0].concurrentTaskIds.includes('t-conc-b'), false);

  const trackerAsym = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  trackerAsym.recordSnapshot(acctAStart, { nowMs: t0 });
  trackerAsym.beginTask({ taskId: 't-asym', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 100 });
  trackerAsym.beginTask({ taskId: 't-b-running', accountScopeKey: 'acct_b', poolKey: 'shared_gemini_main', nowMs: t0 + 3000 });
  trackerAsym.recordAccountSwitch('t-asym', {
    nextAccountScopeKey: 'acct_b',
    prevAccountEndSnapshot: acctAEnd,
    nextAccountStartSnapshot: acctBStart,
    nowMs: t0 + 3500
  });
  const asymObs = trackerAsym.finishTask('t-asym', { taskStatus: 'completed', endSnapshot: acctBEnd, nowMs: t0 + 8000 });
  assert.equal(asymObs.accountSegments[0].windows['5h'].status, 'observed');
  assert.deepEqual(asymObs.accountSegments[0].concurrentTaskIds, []);
  assert.equal(asymObs.accountSegments[1].windows['5h'].status, 'concurrent_ambiguous');
  assert.deepEqual(asymObs.accountSegments[1].concurrentTaskIds, ['t-b-running']);
});

test('R8-03-2: recordModelCall 跨池切模型记录分段级模型池与混合池标记', () => {
  const t0 = Date.UTC(2026, 11, 24, 11, 0, 0);
  const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });

  const snapStart = buildHostQuotaSnap({ accountScopeKey: 'acct_mix', g5h: 0.90, p3_5h: 0.80, fetchedAtMs: t0 });
  const snapEnd = buildHostQuotaSnap({ accountScopeKey: 'acct_mix', g5h: 0.88, p3_5h: 0.75, fetchedAtMs: t0 + 5000 });
  tracker.recordSnapshot(snapStart, { nowMs: t0 });

  tracker.beginTask({ taskId: 't-mix-single', accountScopeKey: 'acct_mix', modelId: 'gemini-4-neon', nowMs: t0 + 100 });
  const afterMixedCall = tracker.recordModelCall('t-mix-single', { modelId: 'claude-sonnet-4', nowMs: t0 + 1000 });
  assert.equal(afterMixedCall.mixedPool, true);
  assert.deepEqual(afterMixedCall.poolKeys, ['shared_gemini_main', 'shared_3p_pool']);
  assert.equal(afterMixedCall.accountSegments[0].mixedPool, true);
  assert.deepEqual(afterMixedCall.accountSegments[0].poolKeys, ['shared_gemini_main', 'shared_3p_pool']);

  tracker.beginTask({ taskId: 't-3p-peer', accountScopeKey: 'acct_mix', modelId: 'claude-opus-4', nowMs: t0 + 1200 });
  tracker.finishTask('t-3p-peer', { taskStatus: 'completed', nowMs: t0 + 2000 });
  const singleDone = tracker.finishTask('t-mix-single', { taskStatus: 'completed', endSnapshot: snapEnd, nowMs: t0 + 5000 });
  assert.equal(singleDone.windows['5h'].status, 'concurrent_ambiguous');
  assert.ok(singleDone.windows['5h'].concurrentTaskIds.includes('t-3p-peer'));

  const swTracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  const a0 = buildHostQuotaSnap({ accountScopeKey: 'acct_a', g5h: 0.90, p3_5h: 0.80, fetchedAtMs: t0 });
  const a1 = buildHostQuotaSnap({ accountScopeKey: 'acct_a', g5h: 0.86, p3_5h: 0.80, fetchedAtMs: t0 + 3000 });
  const b0 = buildHostQuotaSnap({ accountScopeKey: 'acct_b', g5h: 0.70, p3_5h: 0.60, fetchedAtMs: t0 + 3000 });
  const b1 = buildHostQuotaSnap({ accountScopeKey: 'acct_b', g5h: 0.70, p3_5h: 0.53, fetchedAtMs: t0 + 7000 });
  swTracker.recordSnapshot(a0, { nowMs: t0 });
  swTracker.beginTask({ taskId: 't-cross-pool-seg', accountScopeKey: 'acct_a', modelId: 'gemini-4-neon', nowMs: t0 + 100 });
  swTracker.recordAccountSwitch('t-cross-pool-seg', {
    nextAccountScopeKey: 'acct_b',
    prevAccountEndSnapshot: a1,
    nextAccountStartSnapshot: b0,
    nowMs: t0 + 3000
  });
  swTracker.recordModelCall('t-cross-pool-seg', { modelId: 'claude-sonnet-4', nowMs: t0 + 3500 });
  const segDone = swTracker.finishTask('t-cross-pool-seg', { taskStatus: 'completed', endSnapshot: b1, nowMs: t0 + 7000 });

  assert.equal(segDone.mixedPool, true);
  assert.deepEqual(segDone.poolKeys, ['shared_gemini_main', 'shared_3p_pool']);
  assert.equal(segDone.accountSegments[0].poolKey, 'shared_gemini_main');
  assert.equal(segDone.accountSegments[0].mixedPool, false);
  assert.equal(segDone.accountSegments[0].windows['5h'].deltaPp, 4);
  assert.equal(segDone.accountSegments[1].poolKey, 'shared_3p_pool');
  assert.deepEqual(segDone.accountSegments[1].poolKeys, ['shared_3p_pool']);
  assert.equal(segDone.accountSegments[1].mixedPool, false);
  assert.equal(segDone.accountSegments[1].windows['5h'].deltaPp, 7);

  const afterSeg1Mixed = swTracker.recordModelCall('t-cross-pool-seg', { modelId: 'gemini-4-neon', nowMs: t0 + 7100 });
  assert.equal(afterSeg1Mixed.accountSegments[1].mixedPool, true);
  assert.deepEqual(afterSeg1Mixed.accountSegments[1].poolKeys, ['shared_3p_pool', 'shared_gemini_main']);
});

test('R8-03-3: reconcileEstimatedTurnsWithRealSnapshot 强制校验权威源、新鲜度与单调非逆序时间戳', () => {
  const t0 = Date.UTC(2026, 11, 24, 12, 0, 0);
  const calStore = new Map();
  taskQuota.updateTokensPerPpCalibration(calStore, {
    accountScopeKey: 'acct_guard',
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    deltaTokens: 100000,
    deltaPp: 1,
    nowMs: t0 - 60000,
    source: 'seed'
  });

  const makeTurn = (id) => taskQuota.createEstimatedTurnQuotaObservation({
    taskId: id,
    sessionId: 'sess-guard',
    accountScopeKey: 'acct_guard',
    poolKey: 'shared_gemini_main',
    turnTokens: 200000,
    startedAtMs: t0 + 10000,
    endedAtMs: t0 + 20000,
    calibrationStore: calStore,
    nowMs: t0 + 20000
  });

  const prevAuth = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    fetchedAtMs: t0
  });

  const nextNonAuth = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    sourceType: 'model_configs_only',
    fetchedAtMs: t0 + 60000
  });
  const resNonAuth = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: nextNonAuth,
    estimatedTurns: [makeTurn('t-non-auth')],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });
  assert.equal(resNonAuth.ok, false);
  assert.equal(resNonAuth.reason, 'non_authoritative_snapshot');
  assert.equal(resNonAuth.turns[0].windows['5h'].status, 'estimated');
  assert.equal(resNonAuth.turns[0].windows['5h'].deltaPp, 2);
  assert.equal(resNonAuth.turns[0].windows['5h'].settled, false);
  assert.equal(resNonAuth.dailyAdjustments.length, 0);

  const prevNonAuth = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    sourceType: 'model_configs_only',
    fetchedAtMs: t0
  });
  const nextAuth = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.78,
    g7d: 0.895,
    fetchedAtMs: t0 + 60000
  });
  const resPrevNonAuth = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevNonAuth,
    nextRealSnap: nextAuth,
    estimatedTurns: [makeTurn('t-prev-non-auth')],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });
  assert.equal(resPrevNonAuth.ok, false);
  assert.equal(resPrevNonAuth.reason, 'non_authoritative_snapshot');
  assert.equal(resPrevNonAuth.turns[0].windows['5h'].status, 'estimated');

  const nextFallbackCache = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    dataFreshness: 'host_cache_fallback',
    fetchedAtMs: t0 + 60000
  });
  const resFallbackCache = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: nextFallbackCache,
    estimatedTurns: [makeTurn('t-cache-fb')],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });
  assert.equal(resFallbackCache.ok, false);
  assert.equal(resFallbackCache.turns[0].windows['5h'].status, 'estimated');
  assert.equal(resFallbackCache.turns[0].windows['5h'].deltaPp, 2);

  const nextTooOld = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    fetchedAtMs: t0 + 60000
  });
  const resStaleAge = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: nextTooOld,
    estimatedTurns: [makeTurn('t-stale-age')],
    calibrationStore: calStore,
    nowMs: t0 + 60000 + 300000
  });
  assert.equal(resStaleAge.ok, false);
  assert.equal(resStaleAge.reason, 'stale_snapshot');
  assert.equal(resStaleAge.turns[0].windows['5h'].status, 'estimated');
  assert.equal(resStaleAge.turns[0].windows['5h'].settled, false);

  const normStaleNext = taskQuota.normalizeHostQuotaSnapshot(nextAuth, { nowMs: t0 + 60000 });
  const resPreNormStale = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: normStaleNext,
    estimatedTurns: [makeTurn('t-prenorm-stale')],
    calibrationStore: calStore,
    nowMs: t0 + 60000 + 250000
  });
  assert.equal(resPreNormStale.ok, false);
  assert.equal(resPreNormStale.reason, 'stale_snapshot');
  assert.equal(resPreNormStale.turns[0].windows['5h'].status, 'estimated');

  const prevLater = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    fetchedAtMs: t0 + 90000
  });
  const nextEarlier = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    g5h: 0.80,
    g7d: 0.90,
    fetchedAtMs: t0 + 60000
  });
  const resOutOfOrder = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevLater,
    nextRealSnap: nextEarlier,
    estimatedTurns: [makeTurn('t-out-of-order')],
    calibrationStore: calStore,
    nowMs: t0 + 95000
  });
  assert.equal(resOutOfOrder.ok, false);
  assert.equal(resOutOfOrder.reason, 'out_of_order_snapshot');
  assert.equal(resOutOfOrder.turns[0].windows['5h'].status, 'estimated');
  assert.equal(resOutOfOrder.turns[0].windows['5h'].deltaPp, 2);
  assert.equal(resOutOfOrder.turns[0].windows['5h'].settled, false);

  const mixedBucketNext = buildHostQuotaSnap({
    accountScopeKey: 'acct_guard',
    fetchedAtMs: t0 + 60000,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        sourceType: 'quota_summary_and_configs',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.80, fractionSource: 'client_config', resetAtMs: t0 + 4 * 3600000 },
          { windowKey: 'weekly', remainingFraction: 0.89, resetAtMs: t0 + 6 * 86400000 }
        ]
      }
    ]
  });
  const resBucketDegraded = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: mixedBucketNext,
    estimatedTurns: [makeTurn('t-bucket-degraded')],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });
  assert.equal(resBucketDegraded.ok, true);
  assert.equal(resBucketDegraded.turns[0].windows['5h'].status, 'estimated');
  assert.equal(resBucketDegraded.turns[0].windows['5h'].deltaPp, 2);
  assert.equal(resBucketDegraded.turns[0].windows.weekly.status, 'reconciled_real');
  assert.equal(resBucketDegraded.turns[0].windows.weekly.deltaPp, 1);

  const resValid = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevAuth,
    nextRealSnap: nextAuth,
    estimatedTurns: [makeTurn('t-valid')],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });
  assert.equal(resValid.ok, true);
  assert.equal(resValid.turns[0].windows['5h'].status, 'reconciled_real');
  assert.equal(resValid.turns[0].windows['5h'].deltaPp, 2);
});

test('R8-04-1: resolveQuotaSnapshotWithFallback 自动提取 currentView 账号阻断切号首轮报错串号回填', () => {
  const nowMs = Date.UTC(2026, 11, 24, 13, 0, 0);
  const validAcctA = {
    accountScopeKey: 'ACCT_ALPHA',
    accountEmail: 'alpha@example.com',
    syncState: 'ok',
    fetchedAtMs: nowMs - 10000,
    pools: [{
      poolKey: 'shared_gemini_main',
      buckets: [
        { windowKey: '5h', remainingFraction: 0.85, resetAtMs: nowMs + 3600000 },
        { windowKey: 'weekly', remainingFraction: 0.92, resetAtMs: nowMs + 5 * 86400000 }
      ]
    }]
  };

  const errAcctB = {
    accountScopeKey: 'acct_beta',
    accountEmail: 'beta@example.com',
    syncState: 'error',
    lastError: 'timeout',
    pools: []
  };
  const crossWithoutTopLevel = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errAcctB,
    lastValidView: validAcctA
  });
  assert.equal(crossWithoutTopLevel.usedFallbackSnapshot, false);
  assert.strictEqual(crossWithoutTopLevel.view, errAcctB);
  assert.equal(crossWithoutTopLevel.reason, 'no_valid_snapshot');

  const errAcctBScopeOnly = {
    accountScopeKey: 'acct_beta',
    syncState: 'error',
    lastError: 'network_timeout',
    pools: []
  };
  const validAcctAEmailOnly = {
    email: 'alpha@example.com',
    syncState: 'ok',
    pools: validAcctA.pools
  };
  const crossMismatchedDimension = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errAcctBScopeOnly,
    lastValidView: validAcctAEmailOnly
  });
  assert.equal(crossMismatchedDimension.usedFallbackSnapshot, false);
  assert.strictEqual(crossMismatchedDimension.view, errAcctBScopeOnly);

  const validAnon = {
    syncState: 'ok',
    pools: validAcctA.pools
  };
  const crossAnonFallback = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errAcctBScopeOnly,
    lastValidView: validAnon
  });
  assert.equal(crossAnonFallback.usedFallbackSnapshot, false);
  assert.strictEqual(crossAnonFallback.view, errAcctBScopeOnly);

  const errAcctBEmailOnly = {
    email: 'beta@example.com',
    syncState: 'pending_sync',
    pools: []
  };
  const crossEmailOnly = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errAcctBEmailOnly,
    lastValidView: validAcctA
  });
  assert.equal(crossEmailOnly.usedFallbackSnapshot, false);
  assert.strictEqual(crossEmailOnly.view, errAcctBEmailOnly);

  const errSameAcctA = {
    accountScopeKey: 'acct_alpha',
    accountEmail: 'ALPHA@example.com',
    syncState: 'error',
    lastError: 'timeout',
    pools: []
  };
  const sameAccountFallback = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errSameAcctA,
    lastValidView: validAcctA
  });
  assert.equal(sameAccountFallback.usedFallbackSnapshot, true);
  assert.equal(sameAccountFallback.reason, 'fallback_last_valid');
  assert.equal(sameAccountFallback.view.syncState, 'stale');
  assert.equal(sameAccountFallback.view.accountScopeKey, 'ACCT_ALPHA');
});

test('R8-04-2: normalizeCacheTokenRecord 在 inputIncludesCache=true 时保证输入总额下界守恒', () => {
  const underReported = metricsSpec.normalizeCacheTokenRecord({
    inputIncludesCache: true,
    inputTokens: 1000,
    cacheReadTokens: 800,
    cacheWriteTokens: 500
  });
  assert.equal(underReported.hasFields, true);
  assert.equal(underReported.totalInputTokens, 1300);
  assert.equal(underReported.cacheReadTokens, 800);
  assert.equal(underReported.cacheWriteTokens, 500);
  assert.equal(underReported.uncachedInputTokens, 500);
  assert.equal(underReported.freshInputTokens, 0);
  assert.equal(underReported.freshInputTokens + underReported.cacheWriteTokens, underReported.uncachedInputTokens);
  assert.equal(underReported.uncachedInputTokens + underReported.cacheReadTokens, underReported.totalInputTokens);

  const turnHit = metricsSpec.computeTurnCacheHitRate({
    inputIncludesCache: true,
    inputTokens: 1000,
    cacheReadTokens: 800,
    cacheWriteTokens: 500
  });
  assert.equal(turnHit.hasData, true);
  assert.equal(turnHit.totalInputTokens, 1300);
  assert.equal(turnHit.hitPct, 61.5);

  const explicitTotalUnderReported = metricsSpec.normalizeCacheTokenRecord({
    inputIncludesCache: true,
    totalInputTokens: 900,
    cacheReadTokens: 700,
    cacheWriteTokens: 400
  });
  assert.equal(explicitTotalUnderReported.totalInputTokens, 1100);
  assert.equal(explicitTotalUnderReported.uncachedInputTokens, 400);
  assert.equal(explicitTotalUnderReported.freshInputTokens, 0);
  assert.equal(
    explicitTotalUnderReported.freshInputTokens
    + explicitTotalUnderReported.cacheWriteTokens
    + explicitTotalUnderReported.cacheReadTokens,
    explicitTotalUnderReported.totalInputTokens
  );

  const normalIncluded = metricsSpec.normalizeCacheTokenRecord({
    inputIncludesCache: true,
    inputTokens: 2000,
    cacheReadTokens: 800,
    cacheWriteTokens: 500
  });
  assert.equal(normalIncluded.totalInputTokens, 2000);
  assert.equal(normalIncluded.uncachedInputTokens, 1200);
  assert.equal(normalIncluded.freshInputTokens, 700);
  assert.equal(
    normalIncluded.freshInputTokens
    + normalIncluded.cacheWriteTokens
    + normalIncluded.cacheReadTokens,
    normalIncluded.totalInputTokens
  );
});
