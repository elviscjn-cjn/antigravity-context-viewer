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
const cliMonitor = require(path.join(ROOT_DIR, 'lib', 'meter-cli-monitor'));
const { buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 15-1: getSessionDetail 走 SQLite 热+冷索引直查（零全表读），完整还原冷归档会话详情与写缓存上下文', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-detail-cold-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const oldTsMs = nowMs - 45 * 86400_000;

    // 1. 构造含 800 条其它会话噪音的热库 + 1 条 45 天前的目标会话，执行冷归档迁入 .cold-archive.sqlite
    const calls = {};
    for (let i = 0; i < 800; i++) {
      calls[`noise_hot_${i}`] = {
        callId: `noise_hot_${i}`,
        source: 'desktop',
        cascadeId: `other-sess-${i % 20}`,
        model: 'gemini-4-neon',
        inputTokens: 5000,
        outputTokens: 500,
        totalTokens: 5500,
        timestampMs: nowMs - i * 1000
      };
    }
    calls.cold_detail_call_1 = {
      callId: 'cold_detail_call_1',
      source: 'cli',
      cascadeId: 'sess-cold-detail',
      stepIndex: 1,
      model: 'claude-opus-5-5',
      inputTokens: 20_000,
      cacheCreationInputTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 5_000,
      timestampMs: oldTsMs,
      date: '2026-10-30'
    };
    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    }).ok, true);

    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);

    // 2. 查询已迁入冷归档的 sess-cold-detail：零全表读 (ledgerFullReads === 0) 且完整还原写缓存
    collector.clearIncrementalReadCachesForTest();
    const detail = cliMonitor.getSessionDetail({
      sessionId: 'sess-cold-detail',
      source: 'cli',
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      nowMs
    });
    assert.equal(collector.getIncrementalReadStatsForTest().ledgerFullReads, 0, 'getSessionDetail 应走 cascadeId 索引直查，严禁全表反序列化账本');
    assert.equal(detail.ok, true);
    assert.equal(detail.sessionId, 'sess-cold-detail');
    // groupSessionCallsByTurns 口径下 sessionInputTokens 为 uncachedInput (input 20k + cacheWrite 80k = 100k)
    assert.equal(detail.sessionInputTokens, 100_000);
    assert.equal(detail.sessionCacheCreationTokens, 80_000);
    assert.equal(detail.sessionCacheTokens, 100_000);
    assert.equal(detail.sessionOutputTokens, 5_000);
    assert.equal(detail.sessionTotalTokens, 205_000);
    assert.equal(detail.contextUsedTokens, 205_000);
    // 100k / (20k + 80k + 100k) = 50%（绝不双计写缓存）
    assert.equal(detail.cacheHitRate, 50);
    assert.equal(detail.lastActiveMs, oldTsMs);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 15-2: collectTokenHistoryAsync 账号缓存命中率、sessionArchives 与 speedRecords 完整闭环写缓存分母', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-history-cw-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const scopeKey = buildAccountScopeKey('cache-write-acct@example.com');
    const now = new Date();
    const todayKey = collector.formatLocalDateKey(now);
    const nowMs = now.getTime();
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: now.toISOString(),
      calls: {
        cw_speed_call_1: {
          callId: 'cw_speed_call_1',
          responseId: 'cw_speed_call_1',
          cascadeId: 'cas-cachewrite-archive',
          stepIndex: 1,
          source: 'desktop',
          accountScopeKey: scopeKey,
          accountAttributionConfidence: 'verified_session_window',
          model: 'claude-opus-5-5',
          modelExactId: 'claude-opus-5-5',
          modelLabel: 'Claude Opus 5.5',
          inputTokens: 20_000,
          cacheCreationInputTokens: 80_000,
          cacheReadTokens: 100_000,
          outputTokens: 500,
          totalTokens: 200_500,
          durationSec: 4.0,
          ttftSec: 0.8,
          streamingSec: 3.2,
          tps: 125,
          streamingTps: 156.2,
          status: 'final',
          isPriced: true,
          costUSD: 1.5,
          timestampMs: nowMs - 60_000,
          date: todayKey
        }
      }
    });

    const hist = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      readOnly: true,
      skipAutoRepair: true,
      force: true
    });

    const acct = hist.usageByAccount?.[scopeKey];
    assert.ok(acct, '应生成目标账号历史聚合');
    assert.equal(acct.totalCacheCreationTokens, 80_000);
    assert.equal(acct.currentMonthCacheCreation, 80_000);
    // 含写缓存分母：100k / (20k + 80k + 100k) = 50%（而非漏算写缓存的 83.3%）
    assert.equal(acct.cacheReadStats?.cacheReadPct, 50);
    assert.equal(acct.currentMonthCacheReadStats?.cacheReadPct, 50);

    const arch = (hist.crossSessionInsights?.sessionArchives || []).find(s => s.cascadeId === 'cas-cachewrite-archive');
    assert.ok(arch, 'crossSessionInsights.sessionArchives 应包含目标会话');
    assert.equal(arch.cacheCreationTokens, 80_000);
    assert.equal(arch.cacheReadPct, 50);
    assert.ok(arch.compositionRatios.cacheWritePct > 35 && arch.compositionRatios.cacheWritePct < 45);

    const spd = (hist.speedRecords || []).find(r => r.callId === 'cw_speed_call_1');
    assert.ok(spd, 'speedRecords 应包含目标测速调用');
    assert.equal(spd.cacheCreationTokens, 80_000);
    assert.equal(spd.totalTokens, 200_500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
