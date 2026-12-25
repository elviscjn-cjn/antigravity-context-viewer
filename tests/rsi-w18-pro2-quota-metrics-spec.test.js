'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const taskQuota = require(path.join(ROOT_DIR, 'lib', 'meter-task-quota'));
const metricsSpec = require(path.join(ROOT_DIR, 'lib', 'meter-metrics-spec'));

function buildHostSnap({ nowMs, accountScopeKey = 'acct_helium_01', pools }) {
  return {
    ok: true,
    accountScopeKey,
    email: 'helium.tester@example.com',
    identityVerified: true,
    fetchedAtMs: nowMs,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs: nowMs,
      pools: pools.map((p) => ({
        poolKey: p.poolKey,
        title: p.title || p.poolKey,
        sourceType: 'quota_summary_and_configs',
        buckets: [
          {
            windowKey: '5h',
            remainingFraction: p.frac5h,
            resetAtMs: nowMs + 3 * 3600 * 1000,
            resetTimeIso: new Date(nowMs + 3 * 3600 * 1000).toISOString()
          },
          {
            windowKey: 'weekly',
            remainingFraction: p.frac7d,
            resetAtMs: nowMs + 5 * 86400 * 1000,
            resetTimeIso: new Date(nowMs + 5 * 86400 * 1000).toISOString()
          }
        ]
      }))
    }
  };
}

test('R18-02-1: normalizePoolKey 完整映射 shared_gemini_helium 与 m556-m559 且 resolvePoolFromSnapshot 优先命中独立池并平滑回退 shared_gemini_main', () => {
  const heliumAliases = [
    'shared_gemini_helium',
    'SHARED_GEMINI_HELIUM',
    'gemini-4-helium',
    'gemini-4-helium-high',
    'gemini-helium',
    'Gemini Helium (High)',
    'helium',
    'MODEL_PLACEHOLDER_M556',
    'model_placeholder_m557',
    'placeholder-m558',
    'm556',
    'm557',
    'm558',
    'm559',
    'gemini/m559-xhigh'
  ];
  for (const alias of heliumAliases) {
    assert.equal(taskQuota.normalizePoolKey(alias), 'shared_gemini_helium', `${alias} 应归池为 shared_gemini_helium`);
  }

  assert.equal(taskQuota.normalizePoolKey('gemini-4-carbon'), 'shared_gemini_carbon');
  assert.equal(taskQuota.normalizePoolKey('gemini-4-argon'), 'shared_gemini_argon');
  assert.equal(taskQuota.normalizePoolKey('gemini-4-neon'), 'shared_gemini_main');

  const t0 = Date.UTC(2026, 11, 25, 8, 0, 0);
  const t1 = t0 + 12000;
  const t2 = t1 + 4000;

  const dedicatedStart = buildHostSnap({
    nowMs: t0,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_helium', frac5h: 0.88, frac7d: 0.94 }
    ]
  });
  const dedicatedEnd = buildHostSnap({
    nowMs: t2,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_helium', frac5h: 0.835, frac7d: 0.928 }
    ]
  });

  const trackerDedicated = taskQuota.createTaskQuotaTracker();
  trackerDedicated.recordSnapshot(dedicatedStart, { nowMs: t0 });
  trackerDedicated.beginTask({
    taskId: 'sess-helium-dedicated::user_1',
    sessionId: 'sess-helium-dedicated',
    accountScopeKey: 'acct_helium_01',
    modelId: 'model_placeholder_m556',
    nowMs: t0 + 500
  });
  trackerDedicated.finishTask('sess-helium-dedicated::user_1', { taskStatus: 'completed', nowMs: t1 });
  trackerDedicated.recordSnapshot(dedicatedEnd, { nowMs: t2 });

  const obsDedicated = trackerDedicated.getTaskObservation('sess-helium-dedicated::user_1', t2);
  assert.equal(obsDedicated.poolKey, 'shared_gemini_helium');
  assert.equal(obsDedicated.windows['5h'].status, 'observed');
  assert.equal(obsDedicated.windows['5h'].deltaPp, 4.5);
  assert.equal(obsDedicated.windows.weekly.status, 'observed');
  assert.equal(obsDedicated.windows.weekly.deltaPp, 1.2);

  const fallbackStart = buildHostSnap({
    nowMs: t0,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.75, frac7d: 0.82 }]
  });
  const fallbackEnd = buildHostSnap({
    nowMs: t2,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.72, frac7d: 0.81 }]
  });

  const normFallbackStart = taskQuota.normalizeHostQuotaSnapshot(fallbackStart, { nowMs: t0 });
  assert.equal(
    taskQuota.resolvePoolFromSnapshot(normFallbackStart, 'shared_gemini_helium')?.poolKey,
    'shared_gemini_main'
  );
  assert.equal(
    taskQuota.resolvePoolFromSnapshot(normFallbackStart, 'm558')?.poolKey,
    'shared_gemini_main'
  );

  const trackerFallback = taskQuota.createTaskQuotaTracker();
  trackerFallback.recordSnapshot(fallbackStart, { nowMs: t0 });
  trackerFallback.beginTask({
    taskId: 'sess-helium-fallback::user_1',
    sessionId: 'sess-helium-fallback',
    accountScopeKey: 'acct_helium_01',
    modelId: 'gemini-4-helium',
    nowMs: t0 + 500
  });
  trackerFallback.finishTask('sess-helium-fallback::user_1', { taskStatus: 'completed', nowMs: t1 });
  trackerFallback.recordSnapshot(fallbackEnd, { nowMs: t2 });

  const obsFallback = trackerFallback.getTaskObservation('sess-helium-fallback::user_1', t2);
  assert.equal(obsFallback.poolKey, 'shared_gemini_helium');
  assert.equal(obsFallback.windows['5h'].status, 'observed');
  assert.equal(obsFallback.windows['5h'].deltaPp, 3);
  assert.equal(obsFallback.windows.weekly.status, 'observed');
  assert.equal(obsFallback.windows.weekly.deltaPp, 1);
});

test('R18-02-2: resolveTaskQuotaHistoryEntryRecencyMs 采纳顶层时间戳与 ISO 回退，纯估算最新会话满 12 条裁剪时绝不误删', () => {
  const baseMs = Date.UTC(2026, 11, 25, 6, 0, 0);

  const estByEnded = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'est-turn-1',
    sessionId: 'sess-est-newest',
    accountScopeKey: 'acct_est',
    poolKey: 'shared_gemini_helium',
    turnTokens: 250000,
    startedAtMs: baseMs + 500000,
    endedAtMs: baseMs + 510000,
    anchorSnapshot: null,
    nowMs: baseMs + 510000
  });
  assert.equal(estByEnded.windows['5h'].before, null);
  assert.equal(estByEnded.windows['5h'].after, null);
  assert.equal(taskQuota.resolveTaskQuotaHistoryEntryRecencyMs(estByEnded), baseMs + 510000);

  const estWithUpdatedAt = {
    taskId: 'est-turn-updated',
    sessionId: 'sess-est-updated',
    startedAtMs: baseMs + 100000,
    endedAtMs: baseMs + 120000,
    updatedAtMs: baseMs + 900000,
    windows: { '5h': { status: 'estimated', before: null, after: null } }
  };
  assert.equal(taskQuota.resolveTaskQuotaHistoryEntryRecencyMs(estWithUpdatedAt), baseMs + 900000);

  const isoStr = '2026-12-25T09:30:00.000Z';
  const estWithIso = {
    taskId: 'est-turn-iso',
    sessionId: 'sess-est-iso',
    updatedAt: isoStr,
    windows: { '5h': { status: 'estimated', before: null, after: null } }
  };
  assert.equal(taskQuota.resolveTaskQuotaHistoryEntryRecencyMs(estWithIso), Date.parse(isoStr));

  const history = new Map();
  for (let i = 0; i < 12; i++) {
    const snapTs = baseMs + i * 10000;
    history.set(`sess-old-${i}`, new Map([[`old-task-${i}`, {
      taskId: `old-task-${i}`,
      sessionId: `sess-old-${i}`,
      windows: {
        '5h': { status: 'observed', deltaPp: 1, after: { sampledAtMs: snapTs } }
      }
    }]]));
  }
  history.set('sess-est-newest', new Map([[estByEnded.taskId, estByEnded]]));
  history.set('sess-est-iso', new Map([[estWithIso.taskId, estWithIso]]));

  const payload = taskQuota.buildTaskQuotaHistoryPayload(history, {
    maxSessions: 12,
    nowMs: baseMs + 1000000
  });
  assert.equal(payload.sessions.length, 12);
  const keptIds = payload.sessions.map((s) => s.sessionId);
  assert.ok(keptIds.includes('sess-est-newest'), '最新纯估算会话必须保留在 12 条上限内');
  assert.ok(keptIds.includes('sess-est-iso'), '带 ISO 时间戳的纯估算会话必须保留在 12 条上限内');
  assert.equal(keptIds.includes('sess-old-0'), false, '最老会话 sess-old-0 应被淘汰');
  assert.equal(keptIds.includes('sess-old-1'), false, '次老会话 sess-old-1 应被淘汰');
  assert.equal(keptIds[keptIds.length - 1], 'sess-est-iso');
  assert.equal(keptIds[keptIds.length - 2], 'sess-est-newest');
});

test('R18-03-1: normalizeCacheTokenRecord 与 computeEstimatedCostUsd 精准兼容 Claude、OpenAI 与 Gemini 缓存读取字段', () => {
  const pricing = { input: 3, cache: 0.3, write: 3.75, output: 15 };

  const claudeSnake = {
    input_tokens: 2000,
    cache_creation_input_tokens: 1000,
    cache_read_input_tokens: 7000,
    output_tokens: 500
  };
  const claudeSnakeNorm = metricsSpec.normalizeCacheTokenRecord(claudeSnake);
  assert.equal(claudeSnakeNorm.hasFields, true);
  assert.equal(claudeSnakeNorm.freshInputTokens, 2000);
  assert.equal(claudeSnakeNorm.cacheWriteTokens, 1000);
  assert.equal(claudeSnakeNorm.cacheReadTokens, 7000);
  assert.equal(claudeSnakeNorm.totalInputTokens, 10000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(claudeSnake).hitPct, 70);
  assert.equal(metricsSpec.computeEstimatedCostUsd(claudeSnake, pricing), 0.01935);

  const claudeCamel = {
    inputTokens: 2000,
    cacheCreationInputTokens: 1000,
    cacheReadInputTokens: 7000,
    outputTokens: 500
  };
  assert.equal(metricsSpec.normalizeCacheTokenRecord(claudeCamel).cacheReadTokens, 7000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(claudeCamel).hitPct, 70);
  assert.equal(metricsSpec.computeEstimatedCostUsd(claudeCamel, pricing), 0.01935);

  const openaiNested = {
    prompt_tokens: 10000,
    completion_tokens: 500,
    prompt_tokens_details: { cached_tokens: 8000 }
  };
  const openaiNestedNorm = metricsSpec.normalizeCacheTokenRecord(openaiNested);
  assert.equal(openaiNestedNorm.hasFields, true);
  assert.equal(openaiNestedNorm.freshInputTokens, 2000);
  assert.equal(openaiNestedNorm.cacheReadTokens, 8000);
  assert.equal(openaiNestedNorm.totalInputTokens, 10000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(openaiNested).hitPct, 80);
  assert.equal(
    metricsSpec.computeEstimatedCostUsd(openaiNested, { input: 2.5, cache: 1.25, output: 10 }),
    0.02
  );

  const openaiFlat = {
    inputTokens: 2000,
    cached_tokens: 8000,
    outputTokens: 500
  };
  assert.equal(metricsSpec.normalizeCacheTokenRecord(openaiFlat).cacheReadTokens, 8000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(openaiFlat).hitPct, 80);
  assert.equal(
    metricsSpec.computeEstimatedCostUsd(openaiFlat, { input: 2.5, cache: 1.25, output: 10 }),
    0.02
  );

  const geminiNative = {
    promptTokenCount: 20000,
    cachedContentTokenCount: 15000,
    candidatesTokenCount: 1000
  };
  const geminiNorm = metricsSpec.normalizeCacheTokenRecord(geminiNative);
  assert.equal(geminiNorm.hasFields, true);
  assert.equal(geminiNorm.freshInputTokens, 5000);
  assert.equal(geminiNorm.cacheReadTokens, 15000);
  assert.equal(geminiNorm.totalInputTokens, 20000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(geminiNative).hitPct, 75);
  assert.equal(
    metricsSpec.computeEstimatedCostUsd(geminiNative, { input: 2, cache: 0.2, output: 12 }),
    0.025
  );

  const geminiMixed = {
    inputTokens: 5000,
    cachedContentTokenCount: 15000,
    outputTokens: 1000
  };
  assert.equal(metricsSpec.normalizeCacheTokenRecord(geminiMixed).cacheReadTokens, 15000);
  assert.equal(metricsSpec.computeTurnCacheHitRate(geminiMixed).hitPct, 75);
  assert.equal(
    metricsSpec.computeEstimatedCostUsd(geminiMixed, { input: 2, cache: 0.2, output: 12 }),
    0.025
  );

  const sessRate = metricsSpec.computeSessionCacheHitRate([claudeSnake, openaiNested, geminiNative]);
  assert.equal(sessRate.hasData, true);
  assert.equal(sessRate.evaluatedCount, 3);
  assert.equal(sessRate.cacheReadTokens, 30000);
  assert.equal(sessRate.totalInputTokens, 40000);
  assert.equal(sessRate.hitPct, 75);
});

test('R18-03-2: isFallbackAccountIdentityCompatible 与 resolveQuotaSnapshotWithFallback 严格阻断无身份错误快照或切号上下文跨号串显', () => {
  const nowMs = Date.UTC(2026, 11, 25, 9, 0, 0);
  const validAcctA = {
    accountScopeKey: 'acct_alpha',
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

  assert.equal(metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, '', ''), false);
  assert.equal(metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, null, null), false);
  assert.equal(
    metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, 'acct_alpha', 'alpha@example.com', { accountSwitched: true }),
    false
  );
  assert.equal(
    metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, 'acct_alpha', 'alpha@example.com', { prevAccountScopeKey: 'acct_beta' }),
    false
  );
  assert.equal(
    metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, '', '', { expectedAccountScopeKey: 'acct_beta' }),
    false
  );
  assert.equal(
    metricsSpec.isFallbackAccountIdentityCompatible(validAcctA, 'acct_alpha', 'alpha@example.com'),
    true
  );

  const errNoIdentity = {
    syncState: 'error',
    lastError: 'offline',
    pools: []
  };
  const resUnknownIdentity = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errNoIdentity,
    lastValidView: validAcctA
  });
  assert.equal(resUnknownIdentity.usedFallbackSnapshot, false);
  assert.strictEqual(resUnknownIdentity.view, errNoIdentity);
  assert.equal(resUnknownIdentity.reason, 'no_valid_snapshot');

  const resSwitchedNoIdentity = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errNoIdentity,
    lastValidView: validAcctA,
    accountSwitched: true,
    prevAccountScopeKey: 'acct_alpha'
  });
  assert.equal(resSwitchedNoIdentity.usedFallbackSnapshot, false);
  assert.strictEqual(resSwitchedNoIdentity.view, errNoIdentity);

  const resExpectedOther = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errNoIdentity,
    lastValidView: validAcctA,
    expectedAccountScopeKey: 'acct_beta'
  });
  assert.equal(resExpectedOther.usedFallbackSnapshot, false);
  assert.strictEqual(resExpectedOther.view, errNoIdentity);

  const resUnverified = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: {
      accountScopeKey: 'acct_alpha',
      syncState: 'error',
      identityVerified: false,
      pools: []
    },
    lastValidView: validAcctA,
    accountScopeKey: 'acct_alpha'
  });
  assert.equal(resUnverified.usedFallbackSnapshot, false);

  const resSameAcctConfirmed = metricsSpec.resolveQuotaSnapshotWithFallback({
    currentView: errNoIdentity,
    lastValidView: validAcctA,
    accountScopeKey: 'acct_alpha',
    accountEmail: 'alpha@example.com'
  });
  assert.equal(resSameAcctConfirmed.usedFallbackSnapshot, true);
  assert.equal(resSameAcctConfirmed.reason, 'fallback_last_valid');
  assert.equal(resSameAcctConfirmed.view.syncState, 'stale');
  assert.equal(resSameAcctConfirmed.view.accountScopeKey, 'acct_alpha');
});
