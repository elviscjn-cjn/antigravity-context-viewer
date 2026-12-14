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

    // 写入合法 JSON 账本，同时制造损坏的热库和冷归档 SQLite 文件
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

    // 1. 底层只读查询绝不抛出 ERR_SQLITE_ERROR，统一安全返回 null
    assert.equal(storage.lookupSqliteLedgerCallsSync(ledgerPath, { keys: ['resp_existing_1'] }), null);
    assert.equal(storage.querySqliteLedgerByCascadeIdsSync(ledgerPath, ['cas-fallback-001']), null);
    assert.equal(storage.querySqliteColdArchiveByCascadeIdsSync(ledgerPath, ['cas-fallback-001']), null);

    // 2. 上层按 cascadeId 查询无感回退 JSON 账本并读出完整记录
    const queried = collector.loadLedgerCallsForCascadeSync(ledgerPath, ['cas-fallback-001']);
    assert.equal(queried.length, 1);
    assert.equal(queried[0].callId, 'resp_existing_1');
    assert.equal(queried[0].cacheCreationInputTokens, 3000);

    // 3. 上层 recordModelCalls 遇到损坏热库安全回退 JSON 路径而不抛异常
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
    // 2026-12-14T16:30:00Z -> UTC 仍为 2026-12-14，北京 UTC+8 (+480) 已进入 2026-12-15 00:30，纽约 UTC-5 (-300) 为 2026-12-14 11:30
    const utcMidnightCrossMs = Date.UTC(2026, 11, 14, 16, 30, 0);

    // 1. 订阅有效期判断：validEndDate = 2026-12-14 在 UTC+8 凌晨已过期，在 UTC+0 未过期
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

    // 2. 区间成本统计：UTC+8 凌晨 00:30 统计 12-14 与 12-15 两天时，12-15 不应被误判为未来日期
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

    // 3. SQLite 冷归档 cutoffDate 按 tzOffsetMinutes 确定性计算（10 天前：UTC+8 为 12-05，UTC-5 为 12-04）
    // 同时验证旧库 timestamp IS NULL 的仅日期遗留行也能按本地 cutoffDate 准确归档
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
    // 模拟旧版数据库里 timestamp 为 NULL 或 0 的遗留行
    const rawDb = new DatabaseSync(storage.getPricingLedgerSqlitePath(ledgerPath));
    try {
      rawDb.exec("UPDATE calls SET timestamp = NULL WHERE call_key = 'legacy_date_only_dec04'");
      rawDb.exec("UPDATE calls SET timestamp = 0 WHERE call_key = 'legacy_date_only_dec05'");
    } finally {
      rawDb.close();
    }

    // UTC-5 下 cutoffDate 为 2026-12-04，date < '2026-12-04' 为 0 条
    const archUtcMinus5 = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: 10,
      nowMs: utcMidnightCrossMs,
      tzOffsetMinutes: -300
    });
    assert.equal(archUtcMinus5.ok, true);
    assert.equal(archUtcMinus5.cutoffDate, '2026-12-04');
    assert.equal(archUtcMinus5.archivedCount, 0);

    // UTC+8 下 cutoffDate 为 2026-12-05，date < '2026-12-05' 准确迁出 legacy_date_only_dec04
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

  // 1. 仅 clientModelConfigs 合成的 Gemini 4 Carbon 应识别为 weekly/7d 且 isIncompleteSource=false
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

  // 2. computeBucketTokenEstimate 完整透出 cycleCacheWriteTokens 且不让主池反吞独立 Carbon 池事件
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
    // 独立 Gemini 4 Carbon 池调用：不应被 shared_gemini_main 中挂接的 orchestrator-carbon 误吞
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

    // 写入少量真实账本记录供 rebuild 重算校验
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
    // 构造多池按时间交错的连续碎片 + 重置跳变 + 同池跨账号插队
    storage.safeWriteJsonSync(storePath, {
      version: 1,
      accounts: {},
      quotaIntervals: [
        // t0~t1: accA main (100% -> 95%)
        {
          id: 'iv1', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs, endAtMs: baseMs + 60_000,
          startRemainingPct: 100, endRemainingPct: 95, deltaPp: -5,
          bucketDeltas: { five_hour: { startRemainingFraction: 1, endRemainingFraction: 0.95, resetTimeIso: resetMain1 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t0~t1: accA 3p (100% -> 96%) — 与 main 交错排列！
        {
          id: 'iv2', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 10_000, endAtMs: baseMs + 70_000,
          startRemainingPct: 100, endRemainingPct: 96, deltaPp: -4,
          bucketDeltas: { weekly: { startRemainingFraction: 1, endRemainingFraction: 0.96, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t1~t2: accA main 续段 (95% -> 90%) — 应与 iv1 合并！
        {
          id: 'iv3', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs + 60_000, endAtMs: baseMs + 120_000,
          startRemainingPct: 95, endRemainingPct: 90, deltaPp: -5,
          bucketDeltas: { five_hour: { startRemainingFraction: 0.95, endRemainingFraction: 0.9, resetTimeIso: resetMain1 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t1~t2: accA 3p 续段 (96% -> 91%) — 应与 iv2 合并！
        {
          id: 'iv4', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 70_000, endAtMs: baseMs + 130_000,
          startRemainingPct: 96, endRemainingPct: 91, deltaPp: -5,
          bucketDeltas: { weekly: { startRemainingFraction: 0.96, endRemainingFraction: 0.91, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t2~t3: accA main 主桶 resetTimeIso 漂移（新周期）— 严禁与前面合并！
        {
          id: 'iv5', email: 'alpha@example.com', accountScopeKey: accA,
          poolKey: 'shared_gemini_main', windowKey: 'five_hour',
          startAtMs: baseMs + 120_000, endAtMs: baseMs + 180_000,
          startRemainingPct: 90, endRemainingPct: 86, deltaPp: -4,
          bucketDeltas: { five_hour: { startRemainingFraction: 0.9, endRemainingFraction: 0.86, resetTimeIso: resetMain2 } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t2~t3: accB 插入 shared_3p_pool — 应阻断 accA 后续同池向前回溯合并！
        {
          id: 'iv6', email: 'beta@example.com', accountScopeKey: accB,
          poolKey: 'shared_3p_pool', windowKey: 'weekly',
          startAtMs: baseMs + 140_000, endAtMs: baseMs + 160_000,
          startRemainingPct: 100, endRemainingPct: 98, deltaPp: -2,
          bucketDeltas: { weekly: { startRemainingFraction: 1, endRemainingFraction: 0.98, resetTimeIso: reset3p } },
          isReliableContinuous: true, hasSamplingGap: false, splitReason: null
        },
        // t3~t4: accA 再次切回 shared_3p_pool — 因为中间有 accB，严禁并回 iv2+iv4！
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
