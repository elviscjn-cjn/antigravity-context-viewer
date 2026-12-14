'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const accounts = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 24-1: computeBucketTokenEstimate 支持 timestampMs/created_at、大小写无关 scopeKey 与写缓存四分项守恒', () => {
  const nowMs = Date.UTC(2026, 11, 14, 15, 0, 0);
  const resetAtMs = nowMs + 3 * 3600_000;
  const pool = {
    poolKey: 'shared_3p_pool',
    models: [{ modelIds: ['claude-opus-5-5'], aliases: [] }]
  };
  const bucket = {
    bucketId: 'b_5h',
    windowKey: 'five_hour',
    remainingFraction: 0.90,
    hasResetTime: true,
    resetAtMs
  };
  const scopeLower = 'acct_0123456789abcdef';
  const scopeUpper = 'ACCT_0123456789ABCDEF';

  // 事件 1 仅带 timestampMs + cacheCreationTokens + 大写 scopeKey，且 totalTokens 旧口径未含写缓存
  // 事件 2 仅带 created_at + cacheWrite
  const usageEvents = [
    {
      accountScopeKey: scopeUpper,
      modelExactId: 'claude-opus-5-5',
      sharedGroupKey: 'shared_3p_pool',
      timestampMs: nowMs - 1800_000,
      inputTokens: 20_000,
      cacheCreationTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 10_000,
      totalTokens: 130_000 // 旧口径漏了 80k cacheWrite -> 应按四分项守恒修正为 210,000
    },
    {
      accountScopeKey: scopeLower,
      modelExactId: 'claude-opus-5-5',
      sharedGroupKey: 'shared_3p_pool',
      created_at: new Date(nowMs - 600_000).toISOString(),
      inputTokens: 10_000,
      cacheWrite: 30_000,
      cacheReadTokens: 40_000,
      outputTokens: 10_000
    }
  ];

  const est = core.computeBucketTokenEstimate(pool, bucket, {
    nowMs,
    accountScopeKey: scopeLower,
    usageEvents,
    historyCoverageStartMs: nowMs - 10 * 3600_000,
    calibrationEntry: {
      schemaVersion: 2,
      usageAccountingRev: 2,
      anchorFraction: 1.0,
      anchorCycleTokens: 0,
      lastFraction: 1.0,
      lastResetAtMs: resetAtMs,
      observedCycleFromStart: true,
      fullStartCycleResetMs: resetAtMs
    }
  });

  // 210k + 90k = 300k，消耗 10% -> 推算满池 3,000,000，剩余 2,700,000
  assert.equal(est.cycleInputTokens, 30_000);
  assert.equal(est.cycleCacheWriteTokens, 110_000);
  assert.equal(est.cycleCacheTokens, 140_000);
  assert.equal(est.cycleOutputTokens, 20_000);
  assert.equal(est.cycleTokensUsed, 300_000);
  assert.equal(est.estTotalTokens, 3_000_000);
  assert.equal(est.estRemainingTokens, 2_700_000);

  // noPermission 路径对称透出 cycleCacheWriteTokens: 0
  const noPerm = core.computeBucketTokenEstimate({ ...pool, noPermission: true }, bucket, { nowMs });
  assert.equal(noPerm.cycleCacheWriteTokens, 0);
});

test('Round 24-2: applyQuotaTokenEstimates 跨 5h/five_hour 与 weekly/7d 协议别名无缝继承校准基线并对齐 TTL', () => {
  const nowMs = Date.UTC(2026, 11, 14, 15, 0, 0);
  const scopeKey = 'acct_fedcba9876543210';
  const prevCalibrationMap = {
    // 18 天前校准的 weekly 桶（在 21 天 TTL 内，但超过 14 天 default TTL）
    [`${scopeKey}::shared_gemini_main::weekly`]: {
      schemaVersion: 2,
      usageAccountingRev: 2,
      calibratedTotalTokens: 10_000_000,
      calibratedAt: nowMs - 18 * 86400_000,
      sampleCount: 3,
      source: 'delta',
      lastFraction: 0.80,
      anchorFraction: 0.80,
      anchorCycleTokens: 0
    },
    // 2 天前以旧别名键 five_hour 存下的 5h 桶校准
    [`${scopeKey}::shared_gemini_main::five_hour`]: {
      schemaVersion: 2,
      usageAccountingRev: 2,
      calibratedTotalTokens: 2_000_000,
      calibratedAt: nowMs - 2 * 86400_000,
      sampleCount: 2,
      source: 'delta',
      lastFraction: 0.70,
      anchorFraction: 0.70,
      anchorCycleTokens: 0
    }
  };

  const snapshot = {
    accountScopeKey: scopeKey,
    fetchedAtMs: nowMs,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        models: [{ modelIds: ['gemini-4-neon'] }],
        buckets: [
          { bucketId: 'b_5h', windowKey: 'five-hour', remainingFraction: 0.70, hasResetTime: true, resetAtMs: nowMs + 3 * 3600_000 },
          { bucketId: 'b_7d', windowKey: '7d', remainingFraction: 0.80, hasResetTime: true, resetAtMs: nowMs + 5 * 86400_000 }
        ]
      }
    ]
  };

  const { snapshot: outSnap, nextCalibrationMap } = core.applyQuotaTokenEstimates(snapshot, {
    nowMs,
    accountScopeKey: scopeKey,
    calibrationMap: prevCalibrationMap,
    usageEvents: []
  });

  const b5h = outSnap.pools[0].buckets[0];
  const b7d = outSnap.pools[0].buckets[1];
  // five-hour 成功从 five_hour 旧键迁移继承 2M 基线并写回标准键 5h
  assert.equal(b5h.tokenEstimate.estTotalTokens, 2_000_000);
  assert.equal(b5h.tokenEstimate.estRemainingTokens, 1_400_000);
  assert.ok(nextCalibrationMap[`${scopeKey}::shared_gemini_main::5h`]);

  // 7d 成功命中 weekly 21天 TTL（18 天未过期），不因跌落 14 天 default TTL 而丢失 10M 基线
  assert.equal(b7d.tokenEstimate.estTotalTokens, 10_000_000);
  assert.equal(b7d.tokenEstimate.estRemainingTokens, 8_000_000);
  assert.ok(nextCalibrationMap[`${scopeKey}::shared_gemini_main::weekly`]);
});

test('Round 24-3: validateAutoSwitchQuotaTarget 与 normalizeAutoSwitchTargets 兼容 five_hour/five-hour/weekly 窗口别名', () => {
  const v5 = accounts.validateAutoSwitchQuotaTarget('shared_gemini_main', 'five_hour');
  assert.equal(v5.valid, true);
  assert.equal(v5.targetKey, 'shared_gemini_main:5h');
  assert.equal(v5.windowKey, '5h');

  const v7 = accounts.validateAutoSwitchQuotaTarget('shared_3p_pool', 'weekly');
  assert.equal(v7.valid, true);
  assert.equal(v7.targetKey, 'shared_3p_pool:7d');
  assert.equal(v7.windowKey, '7d');

  const norm = accounts.normalizeAutoSwitchTargets([
    'shared_gemini_main:five-hour',
    { poolKey: 'shared_3p_pool', windowKey: 'weekly' }
  ]);
  assert.deepEqual(norm, ['shared_gemini_main:5h', 'shared_3p_pool:7d']);
});
