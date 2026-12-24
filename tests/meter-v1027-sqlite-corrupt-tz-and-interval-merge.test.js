'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const { createAccountsManager, buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 10-1: 损坏 SQLite 热库/冷归档下 lookup 与 cascadeId 查询安全降级返回 null 并自动回退 JSON 账本', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-corrupt-sql-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
    const coldPath = storage.getPricingLedgerColdArchivePath(ledgerPath);
    const scopeKey = buildAccountScopeKey('fallback-user@example.com');

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: '2026-12-14T08:00:00.000Z',
      calls: {
        'resp_existing_1': {
          callId: 'resp_existing_1',
          responseId: 'resp_existing_1',
          cascadeId: 'cas-fallback-001',
          stepIndex: 1,
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 12000,
          cacheCreationInputTokens: 3000,
          cacheReadTokens: 5000,
          outputTokens: 1000,
          totalTokens: 21000,
          isPriced: true,
          costUSD: 0.12,
          timestampMs: Date.UTC(2026, 11, 14, 8, 0, 0),
          date: '2026-12-14'
        }
      }
    });
    fs.writeFileSync(sqlitePath, 'NOT_A_VALID_SQLITE_DATABASE_HEADER_CORRUPT_BYTES', 'utf8');
    fs.writeFileSync(coldPath, 'CORRUPTED_COLD_ARCHIVE_FILE_BYTES', 'utf8');

    assert.equal(storage.lookupSqliteLedgerCallsSync(ledgerPath, { keys: ['resp_existing_1'] }), null);
    assert.equal(storage.querySqliteLedgerByCascadeIdsSync(ledgerPath, ['cas-fallback-001']), null);
    assert.equal(storage.querySqliteColdArchiveByCascadeIdsSync(ledgerPath, ['cas-fallback-001']), null);

    const queried = collector.loadLedgerCallsForCascadeSync(ledgerPath, ['cas-fallback-001']);
    assert.equal(queried.length, 1);
    assert.equal(queried[0].callId, 'resp_existing_1');
    assert.equal(queried[0].cacheCreationInputTokens, 3000);

    const recRes = collector.recordModelCalls([
      {
        callId: 'resp_new_after_corrupt',
        responseId: 'resp_new_after_corrupt',
        cascadeId: 'cas-fallback-001',
        stepIndex: 2,
        accountScopeKey: scopeKey,
        model: 'claude-opus-5-5',
        inputTokens: 4000,
        cacheCreationInputTokens: 2000,
        cacheReadTokens: 1000,
        outputTokens: 800,
        timestampMs: Date.UTC(2026, 11, 14, 8, 5, 0)
      }
    ], tmpDir);
    assert.equal(recRes.ok, true);
    assert.equal(recRes.changed, true);

    const afterQuery = collector.loadLedgerCallsForCascadeSync(ledgerPath, ['cas-fallback-001']);
    assert.equal(afterQuery.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 10-2: 跨时区本地日切修复（resolveEffectivePlanStatus、calculateIntervalCost 与 archiveOldSqliteLedgerCallsSync）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-tz-cutoff-'));
  try {
    const utcMidnightCrossMs = Date.UTC(2026, 11, 14, 16, 30, 0);

    const planUtc8 = core.resolveEffectivePlanStatus(
      { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'tz@example.com' },
      { email: 'tz@example.com', validEndDate: '2026-12-14' },
      { nowMs: utcMidnightCrossMs, tzOffsetMinutes: 480 }
    );
    const planUtc0 = core.resolveEffectivePlanStatus(
      { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'tz@example.com' },
      { email: 'tz@example.com', validEndDate: '2026-12-14' },
      { nowMs: utcMidnightCrossMs, tzOffsetMinutes: 0 }
    );
    assert.equal(planUtc8.isExpired, true);
    assert.equal(planUtc0.isExpired, false);

    const dailyMap = {
      '2026-12-14': { input: 100000, cache: 0, output: 10000, total: 110000, costUSD: 1.5 },
      '2026-12-15': { input: 200000, cache: 0, output: 20000, total: 220000, costUSD: 2.5 }
    };
    const intervalUtc8 = core.calculateIntervalCost(dailyMap, ['2026-12-14', '2026-12-15'], 'gemini-3.8-flash', {
      nowMs: utcMidnightCrossMs,
      tzOffsetMinutes: 480
    });
    const intervalUtc0 = core.calculateIntervalCost(dailyMap, ['2026-12-14', '2026-12-15'], 'gemini-3.8-flash', {
      nowMs: utcMidnightCrossMs,
      tzOffsetMinutes: 0
    });
    assert.equal(intervalUtc8.pastDays, 2);
    assert.equal(intervalUtc8.totalCostUSD, 4);
    assert.equal(intervalUtc0.pastDays, 1);

    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: '2026-12-14T16:30:00.000Z',
      calls: {
        'legacy_date_only_dec04': {
          callId: 'legacy_date_only_dec04',
          date: '2026-12-04',
          inputTokens: 1000,
          outputTokens: 500
        },
        'legacy_date_only_dec05': {
          callId: 'legacy_date_only_dec05',
          date: '2026-12-05',
          inputTokens: 2000,
          outputTokens: 500
        }
      }
    });
    assert.equal(writeRes.ok, true);
    const rawDb = new DatabaseSync(storage.getPricingLedgerSqlitePath(ledgerPath));
    try {
      rawDb.exec("UPDATE calls SET timestamp = NULL WHERE call_key = 'legacy_date_only_dec04'");
      rawDb.exec("UPDATE calls SET timestamp = 0 WHERE call_key = 'legacy_date_only_dec05'");
    } finally {
      rawDb.close();
    }

    const archUtcMinus5 = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: 10,
      nowMs: utcMidnightCrossMs,
      tzOffsetMinutes: -300
    });
    assert.equal(archUtcMinus5.ok, true);
    assert.equal(archUtcMinus5.cutoffDate, '2026-12-04');
    assert.equal(archUtcMinus5.archivedCount, 0);

    const archUtcPlus8 = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: 10,
      nowMs: utcMidnightCrossMs,
      tzOffsetMinutes: 480
    });
    assert.equal(archUtcPlus8.ok, true);
    assert.equal(archUtcPlus8.cutoffDate, '2026-12-05');
    assert.equal(archUtcPlus8.archivedCount, 1);
    assert.equal(archUtcPlus8.remainingCount, 1);
    assert.equal(archUtcPlus8.archivedCalls[0].callId, 'legacy_date_only_dec04');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 10-3: computeBucketTokenEstimate 写缓存分项守恒、Orchestrator (Carbon) 跨池防护与 Carbon 7d 周窗回退', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const resetIso = new Date(nowMs + 4 * 3600_000).toISOString();
  const scopeKey = buildAccountScopeKey('carbon-pool@example.com');

  const snapCarbonOnly = core.buildModelQuotaSnapshot({
    nowMs,
    userStatusRes: {
      userStatus: {
        email: 'carbon-pool@example.com',
        cascadeModelConfigData: {
          clientModelConfigs: [
            {
              label: 'Gemini 4 Carbon (High)',
              modelOrAlias: { model: 'MODEL_PLACEHOLDER_M670' },
              quotaInfo: { remainingFraction: 0.72, resetTime: new Date(nowMs + 5 * 86400_000).toISOString() }
            }
          ]
        }
      }
    }
  });
  const carbonPool = snapCarbonOnly.pools.find(p => p.poolKey === 'shared_gemini_carbon');
  assert.ok(carbonPool, '应存在 shared_gemini_carbon 独立池');
  assert.equal(carbonPool.primaryBucket?.windowKey, 'weekly');
  assert.equal(carbonPool.primaryBucket?.windowShort, '7d');
  assert.equal(carbonPool.primaryBucket?.isIncompleteSource, false);

  const mainPool = {
    poolKey: 'shared_gemini_main',
    models: [
      {
        productKey: 'product:google:gemini-4-neon',
        productLabel: 'Gemini 4 Neon',
        modelIds: ['gemini-4-neon-high'],
        aliases: []
      },
      {
        productKey: 'product:google:orchestrator-carbon',
        productLabel: 'Orchestrator (Carbon)',
        modelIds: ['model_placeholder_m667'],
        aliases: []
      }
    ],
    buckets: [
      {
        bucketId: 'five-hour',
        windowKey: 'five_hour',
        remainingFraction: 0.8,
        hasResetTime: true,
        resetTimeIso: resetIso,
        resetAtMs: nowMs + 4 * 3600_000
      }
    ]
  };
  mainPool.primaryBucket = mainPool.buckets[0];

  const events = [
    {
      accountScopeKey: scopeKey,
      poolKey: 'gemini-4-neon',
      sharedGroupKey: 'shared_gemini_main',
      modelId: 'gemini-4-neon-high',
      ts: nowMs - 10 * 60_000,
      inputTokens: 100_000,
      cacheCreationInputTokens: 40_000,
      cacheReadTokens: 60_000,
      outputTokens: 20_000
    },
    {
      accountScopeKey: scopeKey,
      poolKey: 'gemini-4-carbon',
      sharedGroupKey: 'shared_gemini_carbon',
      modelId: 'model_placeholder_m670',
      ts: nowMs - 8 * 60_000,
      inputTokens: 900_000,
      cacheReadTokens: 100_000,
      outputTokens: 50_000
    }
  ];

  const applied = core.applyQuotaTokenEstimates(
    { fetchedAtMs: nowMs, accountScopeKey: scopeKey, pools: [mainPool] },
    {
      nowMs,
      accountScopeKey: scopeKey,
      usageEvents: events,
      historyCoverageStartMs: nowMs - 6 * 3600_000,
      historyLoaded: true
    }
  );
  const te = applied.snapshot.pools[0].primaryBucket.tokenEstimate;
  assert.equal(te.cycleInputTokens, 100_000);
  assert.equal(te.cycleCacheWriteTokens, 40_000);
  assert.equal(te.cycleCacheTokens, 60_000);
  assert.equal(te.cycleOutputTokens, 20_000);
  assert.equal(
    te.cycleInputTokens + te.cycleCacheWriteTokens + te.cycleCacheTokens + te.cycleOutputTokens,
    te.cycleTokensUsed,
    '四项分项 Token 之和必须与 cycleTokensUsed 严格守恒（不得吞掉写缓存，也不得反吞独立 Carbon 池）'
  );
  assert.equal(te.cycleTokensUsed, 220_000);
});

test('Round 10-4: rebuildQuotaIntervalsFromHistory 按池独立合并交错碎片，同时拦截跨账号插队与重置边界', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-rebuild-merge-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const accA = buildAccountScopeKey('alpha@example.com');
    const accB = buildAccountScopeKey('beta@example.com');
    const baseMs = Date.UTC(2026, 11, 14, 10, 0, 0);
    const resetMain1 = new Date(baseMs + 5 * 3600_000).toISOString();
    const resetMain2 = new Date(baseMs + 10 * 3600_000).toISOString();
    const reset3p = new Date(baseMs + 7 * 86400_000).toISOString();

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(baseMs).toISOString(),
      calls: {
        c1: {
          callId: 'c1',
          accountScopeKey: accA,
          model: 'gemini-4-neon',
          inputTokens: 50000,
          cacheCreationInputTokens: 10000,
          cacheReadTokens: 20000,
          outputTokens: 5000,
          totalTokens: 85000,
          isPriced: true,
          costUSD: 0.4,
          timestampMs: baseMs + 60_000,
          date: '2026-12-14'
        },
        c2: {
          callId: 'c2',
          accountScopeKey: accA,
          model: 'claude-opus-5-5',
          inputTokens: 40000,
          cacheCreationInputTokens: 5000,
          cacheReadTokens: 15000,
          outputTokens: 4000,
          totalTokens: 64000,
          isPriced: true,
          costUSD: 0.9,
          timestampMs: baseMs + 90_000,
          date: '2026-12-14'
        }
      }
    });

    const mgr = createAccountsManager({ stateDir: tmpDir, collector });
    const storePath = path.join(tmpDir, 'accounts_v1.json');
    storage.safeWriteJsonSync(storePath, {
      version: 1,
      accounts: {},
      quotaIntervals: [
        {
          id: 'iv1', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs, endAtMs: baseMs + 60_000,
          startRemainingPct: 100, endRemainingPct: 95, deltaPp: -5,
          bucketDeltas: { five_hour: { startRemainingFraction: 1, endRemainingFraction: 0.95, resetTimeIso: resetMain1 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv2', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 10_000, endAtMs: baseMs + 70_000,
          startRemainingPct: 100, endRemainingPct: 96, deltaPp: -4,
          bucketDeltas: { weekly: { startRemainingFraction: 1, endRemainingFraction: 0.96, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv3', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs + 60_000, endAtMs: baseMs + 120_000,
          startRemainingPct: 95, endRemainingPct: 90, deltaPp: -5,
          bucketDeltas: { five_hour: { startRemainingFraction: 0.95, endRemainingFraction: 0.9, resetTimeIso: resetMain1 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv4', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 70_000, endAtMs: baseMs + 130_000,
          startRemainingPct: 96, endRemainingPct: 91, deltaPp: -5,
          bucketDeltas: { weekly: { startRemainingFraction: 0.96, endRemainingFraction: 0.91, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv5', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs + 120_000, endAtMs: baseMs + 180_000,
          startRemainingPct: 90, endRemainingPct: 86, deltaPp: -4,
          bucketDeltas: { five_hour: { startRemainingFraction: 0.9, endRemainingFraction: 0.86, resetTimeIso: resetMain2 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv6', email: 'beta@example.com', accountScopeKey: accB,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 140_000, endAtMs: baseMs + 160_000,
          startRemainingPct: 100, endRemainingPct: 98, deltaPp: -2,
          bucketDeltas: { weekly: { startRemainingFraction: 1, endRemainingFraction: 0.98, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        {
          id: 'iv7', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 170_000, endAtMs: baseMs + 200_000,
          startRemainingPct: 91, endRemainingPct: 88, deltaPp: -3,
          bucketDeltas: { weekly: { startRemainingFraction: 0.91, endRemainingFraction: 0.88, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        }
      ]
    });

    const res = mgr.rebuildQuotaIntervalsFromHistory({ ledgerPath });
    assert.equal(res.ok, true);
    assert.equal(res.beforeCount, 7);
    assert.equal(res.afterCount, 5, '7 条碎片应精确合并为 5 条（main 合并 1 次、3p 合并 1 次，重置与跨账号插队均保留隔离）');

    const accAMain = res.intervals.filter(iv => iv.accountScopeKey === accA && iv.poolKey === 'shared_gemini_main');
    assert.equal(accAMain.length, 2);
    assert.equal(accAMain[0].startRemainingPct, 100);
    assert.equal(accAMain[0].endRemainingPct, 90);
    assert.equal(accAMain[0].deltaPp, -10);
    assert.equal(accAMain[0].cacheCreationTokens, 10000);
    assert.equal(accAMain[1].startRemainingPct, 90);
    assert.equal(accAMain[1].endRemainingPct, 86);

    const accA3p = res.intervals.filter(iv => iv.accountScopeKey === accA && iv.poolKey === 'shared_3p_pool');
    assert.equal(accA3p.length, 2, 'accB 插队后 accA 的前后两段 3p 严禁跨账号拼接');
    assert.equal(accA3p[0].startRemainingPct, 100);
    assert.equal(accA3p[0].endRemainingPct, 91);
    assert.equal(accA3p[0].deltaPp, -9);
    assert.equal(accA3p[0].cacheCreationTokens, 5000);
    assert.equal(accA3p[1].startRemainingPct, 91);
    assert.equal(accA3p[1].endRemainingPct, 88);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
