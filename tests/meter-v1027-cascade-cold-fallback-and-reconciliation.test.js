'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const cliUi = require(path.join(ROOT_DIR, 'lib', 'meter-cli-ui'));
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));

test('Round 17-1: loadLedgerCallsForCascadeSync 在无热 SQLite 或热 SQLite 损坏时绝不被冷归档遮蔽，完整热优先融合 JSON+冷归档', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cascade-fallback-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    fs.mkdirSync(agDir, { recursive: true });
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const oldMs = nowMs - 45 * 86400_000;

    // 1. 先写入含旧记录的 SQLite 并执行冷归档，生成真实 .cold-archive.sqlite
    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        cold_only_1: {
          callId: 'cold_only_1',
          cascadeId: 'cas-mixed-hot-cold',
          model: 'gemini-4-neon',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200,
          timestampMs: oldMs
        },
        shared_dup_1: {
          callId: 'shared_dup_1',
          cascadeId: 'cas-mixed-hot-cold',
          model: 'gemini-4-neon',
          inputTokens: 500,
          outputTokens: 100,
          totalTokens: 600,
          timestampMs: oldMs
        }
      }
    }).ok, true);
    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 2);

    // 2. 删除热 .sqlite，只留热 JSON + 独立 .cold-archive.sqlite
    fs.rmSync(sqlitePath, { force: true });
    try { fs.rmSync(`${sqlitePath}-wal`, { force: true }); } catch { }
    try { fs.rmSync(`${sqlitePath}-shm`, { force: true }); } catch { }

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        hot_json_1: {
          callId: 'hot_json_1',
          cascadeId: 'cas-mixed-hot-cold',
          model: 'claude-opus-5-5',
          inputTokens: 4000,
          cacheCreationInputTokens: 6000,
          outputTokens: 500,
          totalTokens: 10500,
          timestampMs: nowMs
        },
        shared_dup_1: {
          callId: 'shared_dup_1',
          cascadeId: 'cas-mixed-hot-cold',
          model: 'gemini-4-neon',
          inputTokens: 999,
          outputTokens: 100,
          totalTokens: 1099,
          timestampMs: nowMs
        }
      }
    });

    collector.clearIncrementalReadCachesForTest();
    const rowsNoHotSql = collector.loadLedgerCallsForCascadeSync(agDir, ['CAS-MIXED-HOT-COLD']);
    assert.equal(rowsNoHotSql.length, 3, '应融合热 JSON (2条) + 冷归档独有 (1条)，绝不丢失热 JSON');
    const dupRow = rowsNoHotSql.find((r) => r.callId === 'shared_dup_1');
    assert.equal(dupRow?.inputTokens, 999, '同 callId 冲突时必须热账本优先');
    assert.ok(rowsNoHotSql.some((r) => r.callId === 'hot_json_1'), '必须保留热 JSON 独有记录');
    assert.ok(rowsNoHotSql.some((r) => r.callId === 'cold_only_1'), '必须保留冷归档独有记录');

    // 3. 写入损坏的热 .sqlite 垃圾字节，应安全降级至热 JSON + 冷归档融合不崩溃
    fs.writeFileSync(sqlitePath, 'CORRUPTED_SQLITE_BYTES_NOT_A_DB');
    collector.clearIncrementalReadCachesForTest();
    const rowsCorruptHotSql = collector.loadLedgerCallsForCascadeSync(agDir, ['cas-mixed-hot-cold']);
    assert.equal(rowsCorruptHotSql.length, 3, '热 SQLite 损坏时应安全降级融合热 JSON 与冷归档');
    assert.ok(rowsCorruptHotSql.some((r) => r.callId === 'hot_json_1'));
    assert.ok(rowsCorruptHotSql.some((r) => r.callId === 'cold_only_1'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 17-2: getCliSessionTimeline 走 SQLite 热+冷索引直查（零全表读）并完整还原冷归档会话时间线', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cliui-timeline-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const oldMs = nowMs - 40 * 86400_000;

    const calls = {};
    for (let i = 0; i < 600; i++) {
      calls[`noise_${i}`] = {
        callId: `noise_${i}`,
        source: 'desktop',
        cascadeId: `other-sess-${i % 15}`,
        model: 'gemini-4-neon',
        inputTokens: 2000,
        outputTokens: 300,
        totalTokens: 2300,
        timestampMs: nowMs - i * 1000
      };
    }
    calls.cold_cli_timeline_1 = {
      callId: 'cold_cli_timeline_1',
      source: 'cli',
      cascadeId: 'Sess-Cold-Timeline-01',
      stepIndex: 1,
      model: 'claude-opus-5-5',
      inputTokens: 15_000,
      cacheCreationInputTokens: 35_000,
      cacheReadTokens: 50_000,
      outputTokens: 4_000,
      timestampMs: oldMs
    };

    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    }).ok, true);
    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);

    collector.clearIncrementalReadCachesForTest();
    const timeline = cliUi.getCliSessionTimeline({
      sessionId: 'sess-cold-timeline-01',
      source: 'cli',
      agDir,
      agCliDir
    });
    assert.equal(collector.getIncrementalReadStatsForTest().ledgerFullReads, 0, 'getCliSessionTimeline 应直查 SQLite 索引，零全表读');
    assert.equal(timeline.ok, true);
    assert.equal(timeline.totalCalls, 1);
    assert.equal(timeline.calls.length, 1);
    assert.equal(timeline.sessionTokenTotals?.totalTokens, 104_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 17-3: buildUsageOverviewReconciliation 精确计入写缓存分母、支持 timestampMs/created_at 与跨时区日切', () => {
  // UTC 2026-12-14T16:30:00Z -> UTC+8 (tzOffsetMinutes = +480) 为 2026-12-15 00:30
  const utcEveningMs = Date.UTC(2026, 11, 14, 16, 30, 0);
  const calls = [
    {
      callId: 'rec_1',
      source: 'desktop',
      model: 'claude-opus-5-5',
      inputTokens: 20_000,
      cacheCreationInputTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 10_000,
      timestampMs: utcEveningMs,
      status: 'final'
    },
    {
      callId: 'rec_2',
      source: 'cli',
      model: 'claude-sonnet-5-5',
      inputTokens: 10_000,
      cache_creation_tokens: 40_000,
      cacheReadTokens: 50_000,
      outputTokens: 5_000,
      created_at: '2026-12-14T17:15:00Z',
      status: 'final'
    }
  ];

  const rec = core.buildUsageOverviewReconciliation(calls, {
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    tzOffsetMinutes: 480
  });

  assert.equal(rec.requests.total, 2, 'UTC+8 凌晨两条记录均应落入 2026-12-15');
  assert.equal(rec.tokens.uncachedInput, 30_000);
  assert.equal(rec.tokens.cacheWrite, 120_000);
  assert.equal(rec.tokens.cacheRead, 150_000);
  assert.equal(rec.tokens.totalInput, 300_000);
  assert.equal(rec.tokens.output, 15_000);
  assert.equal(rec.tokens.grandTotal, 315_000);
  // 150k / (30k + 120k + 150k) = 50.0%（绝不虚高为 150k / 180k = 83.3%）
  assert.equal(rec.tokens.cacheHitPct, 50);
  assert.equal(rec.dailyBuckets?.['2026-12-15']?.tokens, 315_000);
  assert.equal(rec.cost.pricedCount, 2);
  assert.ok(rec.cost.totalCostUSD > 0);

  // 同一批调用在纽约 UTC-5 (-300) 视角仍属 2026-12-14，按 2026-12-15 筛选应为空，按 2026-12-14 应命中 2 条
  const recNy15 = core.buildUsageOverviewReconciliation(calls, {
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    tzOffsetMinutes: -300
  });
  assert.equal(recNy15.requests.total, 0);
  const recNy14 = core.buildUsageOverviewReconciliation(calls, {
    startDate: '2026-12-14',
    endDate: '2026-12-14',
    tzOffsetMinutes: -300
  });
  assert.equal(recNy14.requests.total, 2);
});
