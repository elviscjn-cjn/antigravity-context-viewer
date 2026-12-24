'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const { buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 13-1: computeAccountApiUsageSummary 精准隔离 Carbon/Argon 独立池、识别 M670 并兼容 five_hour 窗口别名', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const scopeKey = buildAccountScopeKey('ultra-pools@example.com');
  const accounts = [
    {
      email: 'ultra-pools@example.com',
      accountScopeKey: scopeKey,
      quotaSnapshot: {
        pools: [
          {
            poolKey: 'shared_gemini_main',
            buckets: [{ windowKey: 'five_hour', resetAtMs: nowMs + 2 * 3600_000 }]
          },
          {
            poolKey: 'shared_gemini_carbon',
            buckets: [{ windowKey: 'weekly', resetAtMs: nowMs + 5 * 86400_000 }]
          },
          {
            poolKey: 'shared_gemini_argon',
            buckets: [{ windowKey: '7d', resetAtMs: nowMs + 6 * 86400_000 }]
          },
          {
            poolKey: 'shared_3p_pool',
            buckets: [{ windowKey: '5h', resetAtMs: nowMs + 3 * 3600_000 }]
          }
        ]
      }
    }
  ];

  const calls = [
    {
      callId: 'c_neon',
      accountScopeKey: scopeKey,
      model: 'gemini-4-neon',
      inputTokens: 100_000,
      outputTokens: 10_000,
      totalTokens: 110_000,
      isPriced: true,
      costUSD: 0.5,
      timestampMs: nowMs - 30 * 60_000
    },
    {
      callId: 'c_carbon_placeholder',
      accountScopeKey: scopeKey,
      rawPlaceholderId: 'MODEL_PLACEHOLDER_M670',
      model: 'MODEL_PLACEHOLDER_M670',
      inputTokens: 400_000,
      outputTokens: 50_000,
      totalTokens: 450_000,
      isPriced: true,
      costUSD: 3.2,
      timestampMs: nowMs - 20 * 60_000
    },
    {
      callId: 'c_argon',
      accountScopeKey: scopeKey,
      model: 'gemini-4-argon',
      inputTokens: 200_000,
      outputTokens: 20_000,
      totalTokens: 220_000,
      isPriced: true,
      costUSD: 1.4,
      timestampMs: nowMs - 15 * 60_000
    },
    {
      callId: 'c_claude',
      accountScopeKey: scopeKey,
      model: 'claude-opus-5-5',
      inputTokens: 80_000,
      outputTokens: 10_000,
      totalTokens: 90_000,
      isPriced: true,
      costUSD: 2.1,
      timestampMs: nowMs - 10 * 60_000
    }
  ];

  const summaryMap = collector.computeAccountApiUsageSummary(accounts, { nowMs, calls });
  const acc = summaryMap[scopeKey];
  assert.ok(acc, '应返回目标账号汇总');

  assert.equal(acc.poolWindows['shared_gemini_main::5h']?.windowLedgerTokens, 110_000);
  assert.equal(acc.poolWindows['shared_gemini_main::5h']?.windowCostUsd, 0.5);

  assert.equal(acc.poolWindows['shared_gemini_carbon::weekly']?.windowLedgerTokens, 450_000);
  assert.equal(acc.poolWindows['shared_gemini_carbon::weekly']?.windowCostUsd, 3.2);
  assert.equal(acc.poolWindows['shared_gemini_argon::weekly']?.windowLedgerTokens, 220_000);
  assert.equal(acc.poolWindows['shared_gemini_argon::weekly']?.windowCostUsd, 1.4);

  assert.equal(acc.poolWindows['shared_3p_pool::5h']?.windowLedgerTokens, 90_000);
  assert.equal(acc.currentCycleApiCostUsd, 7.2);
});

test('Round 13-2: resolveLedgerCallTimestampMs 优先解析 created_at (snake_case) 精确时分秒，避免跌落 date 丢失 5H 窗口', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const scopeKey = buildAccountScopeKey('created-at@example.com');
  const accounts = [
    {
      email: 'created-at@example.com',
      accountScopeKey: scopeKey,
      quotaSnapshot: {
        pools: [
          {
            poolKey: 'shared_3p_pool',
            buckets: [{ windowKey: '5h', resetAtMs: nowMs + 2 * 3600_000 }]
          }
        ]
      }
    }
  ];

  const calls = [
    {
      callId: 'c_snake_created_at',
      accountScopeKey: scopeKey,
      model: 'claude-opus-5-5',
      inputTokens: 50_000,
      outputTokens: 5_000,
      totalTokens: 55_000,
      isPriced: true,
      costUSD: 1.1,
      created_at: '2026-12-14T11:30:00.000Z',
      date: '2026-12-14'
    }
  ];

  const summaryMap = collector.computeAccountApiUsageSummary(accounts, { nowMs, calls, tzOffsetMinutes: 0 });
  const acc = summaryMap[scopeKey];
  assert.equal(acc.poolWindows['shared_3p_pool::5h']?.windowLedgerTokens, 55_000);
  assert.equal(acc.poolWindows['shared_3p_pool::5h']?.windowCostUsd, 1.1);
  assert.equal(acc.todayTokens, 55_000);
});

test('Round 13-3: estimateQuotaCapacityFromLedgerSamples 兼容 five_hour / bucketDeltas 别名并免疫负 costUsd', () => {
  const scopeKey = buildAccountScopeKey('slope-alias@example.com');
  const est = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: scopeKey,
    poolKey: 'shared_gemini_main',
    windowKey: 'five_hour',
    remainingFraction: 0.5,
    quotaIntervals: [
      {
        accountScopeKey: scopeKey,
        poolKey: 'shared_gemini_main',
        isReliableContinuous: true,
        totalTokens: 1_000_000,
        costUsd: 4.0,
        bucketDeltas: {
          '5h': { startRemainingFraction: 1.0, endRemainingFraction: 0.9 }
        }
      },
      {
        accountScopeKey: scopeKey,
        poolKey: 'shared_gemini_main',
        isReliableContinuous: true,
        totalTokens: 1_000_000,
        costUsd: -50.0,
        bucketDeltas: {
          'five-hour': { startRemainingFraction: 0.9, endRemainingFraction: 0.8 }
        }
      }
    ]
  });

  assert.equal(est.source, 'history_interval');
  assert.equal(est.sampleCount, 2);
  assert.equal(est.estTotalTokens, 10_000_000);
  assert.equal(est.estRemainingTokens, 5_000_000);
  assert.equal(est.estTotalApiUsd, 40);
  assert.equal(est.estRemainingApiUsd, 20);
});

test('Round 13-4: JSON 热账本 + 独立冷归档走 O(1) 流式融合（includeHot: false）且热优先去重零缩水', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-json-cold-stream-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const coldPath = storage.getPricingLedgerColdArchivePath(ledgerPath);
    const scopeKey = buildAccountScopeKey('cold-stream@example.com');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);

    const tmpSeedJson = path.join(tmpDir, '_seed_cold.json');
    const seedRes = storage.writeSqliteLedgerAllSync(tmpSeedJson, {
      version: '1.0.0',
      updatedAt: '2026-11-01T00:00:00.000Z',
      calls: {
        dup_key: {
          callId: 'dup_key',
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 10_000,
          outputTokens: 1_000,
          totalTokens: 11_000,
          isPriced: true,
          costUSD: 0.1,
          timestampMs: nowMs - 2 * 3600_000
        },
        cold_only_old: {
          callId: 'cold_only_old',
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 200_000,
          cacheCreationInputTokens: 50_000,
          outputTokens: 20_000,
          totalTokens: 270_000,
          isPriced: true,
          costUSD: 5.5,
          timestampMs: nowMs - 45 * 86400_000
        }
      }
    });
    assert.equal(seedRes.ok, true);
    fs.renameSync(storage.getPricingLedgerSqlitePath(tmpSeedJson), coldPath);

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        dup_key: {
          callId: 'dup_key',
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 100_000,
          outputTokens: 10_000,
          totalTokens: 110_000,
          isPriced: true,
          costUSD: 2.0,
          timestampMs: nowMs - 3600_000
        }
      }
    });

    const coldScanned = [];
    const coldOnlyRes = storage.forEachSqliteLedgerCallSync(
      ledgerPath,
      (c, k, tier) => coldScanned.push({ k, tier }),
      { includeHot: false, includeColdArchive: true }
    );
    assert.equal(coldOnlyRes.ok, true);
    assert.equal(coldOnlyRes.hotOk, false);
    assert.equal(coldOnlyRes.coldOk, true);
    assert.equal(coldScanned.length, 2);

    const summaryMap = collector.computeAccountApiUsageSummary(
      [{ email: 'cold-stream@example.com', accountScopeKey: scopeKey }],
      { agDir: tmpDir, nowMs }
    );
    const acc = summaryMap[scopeKey];
    assert.equal(acc.callCount, 2, '热 JSON 与冷归档同 key 必须去重，总计 2 条调用');
    assert.equal(acc.totalTokens, 380_000);
    assert.equal(acc.tokenBreakdown.cacheCreationTokens, 50_000);
    assert.equal(acc.totalApiCostUsd, 7.5);

    const winStats = collector.summarizeAccountWindowUsage({
      agDir: tmpDir,
      accountScopeKey: scopeKey,
      poolKey: 'shared_3p_pool',
      startMs: nowMs - 60 * 86400_000,
      endMs: nowMs
    });
    assert.equal(winStats.requestCount, 2);
    assert.equal(winStats.totalTokens, 380_000);
    assert.equal(winStats.cacheCreationTokens, 50_000);
    assert.equal(Number(winStats.costUsd.toFixed(2)), 7.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
