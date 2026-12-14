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

test('Round 19-1: coldArchiveCacheByPath 命中真 LRU 零重读、冷归档写入自动失效且严格封顶 <= 4', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cold-cache-'));
  try {
    const now = new Date(Date.UTC(2026, 11, 14, 12, 0, 0));
    const nowMs = now.getTime();
    const oldMs1 = nowMs - 45 * 86400_000;
    const oldMs2 = nowMs - 50 * 86400_000;

    const agDir = path.join(tmpDir, 'ag0');
    const agCliDir = path.join(tmpDir, 'ag0-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: now.toISOString(),
      calls: {
        cold_call_1: {
          callId: 'cold_call_1',
          cascadeId: 'cas-cold-1',
          source: 'desktop',
          model: 'gemini-4-neon',
          inputTokens: 10_000,
          outputTokens: 2_000,
          totalTokens: 12_000,
          date: '2026-10-30',
          timestampMs: oldMs1
        },
        hot_call_1: {
          callId: 'hot_call_1',
          cascadeId: 'cas-hot-1',
          source: 'desktop',
          model: 'gemini-4-neon',
          inputTokens: 3_000,
          outputTokens: 1_000,
          totalTokens: 4_000,
          date: '2026-12-14',
          timestampMs: nowMs - 1000
        }
      }
    }).ok, true);

    const arch1 = collector.archiveColdPricingLedger(agDir, { retentionDays: 30, nowMs });
    assert.equal(arch1.ok, true);
    assert.equal(arch1.archivedCount, 1);

    collector.clearIncrementalReadCachesForTest();
    const h1 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      now,
      force: true,
      useWorker: false,
      skipWslDiscovery: true
    });
    assert.equal(h1.summary.grandTotalTokens, 16_000);
    const st1 = collector.getIncrementalReadStatsForTest();
    assert.equal(st1.coldArchiveFullReads, 1, '首次扫描应全表加载 1 次冷归档');
    assert.equal(st1.coldArchiveCacheHits, 0);

    // 二次强制重扫：冷归档文件未变，应 O(1) 命中 coldArchiveCacheByPath，不增加 coldArchiveFullReads
    const h2 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      now,
      force: true,
      useWorker: false,
      skipWslDiscovery: true
    });
    assert.equal(h2.summary.grandTotalTokens, 16_000);
    const st2 = collector.getIncrementalReadStatsForTest();
    assert.equal(st2.coldArchiveFullReads, 1, '二次扫描应零重读冷归档 SQLite');
    assert.ok(st2.coldArchiveCacheHits >= 1, '应命中冷归档内存缓存');

    // 新增一条超期记录并再次归档：缓存必须自动失效并准确包含新增冷记录
    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerPath, {
      upserts: [{
        key: 'cold_call_2',
        value: {
          callId: 'cold_call_2',
          cascadeId: 'cas-cold-2',
          source: 'desktop',
          model: 'gemini-4-neon',
          inputTokens: 5_000,
          outputTokens: 1_000,
          totalTokens: 6_000,
          date: '2026-10-25',
          timestampMs: oldMs2
        }
      }],
      deletes: [],
      version: '1.0.0',
      updatedAt: now.toISOString()
    }).ok, true);
    const arch2 = collector.archiveColdPricingLedger(agDir, { retentionDays: 30, nowMs });
    assert.equal(arch2.ok, true);
    assert.equal(arch2.archivedCount, 1);

    const h3 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      now,
      force: true,
      useWorker: false,
      skipWslDiscovery: true
    });
    assert.equal(h3.summary.grandTotalTokens, 22_000, '冷归档更新后应自动失效缓存并汇总新冷记录');

    // 连续创建 6 个不同目录的冷归档并扫描，验证 coldArchiveCacheByPath 严格封顶 <= 4
    for (let i = 1; i <= 5; i++) {
      const dAg = path.join(tmpDir, `ag${i}`);
      const dCli = path.join(tmpDir, `ag${i}-cli`);
      fs.mkdirSync(dAg, { recursive: true });
      fs.mkdirSync(dCli, { recursive: true });
      const lp = path.join(dAg, 'pricing_ledger_v1.json');
      storage.writeSqliteLedgerAllSync(lp, {
        version: '1.0.0',
        updatedAt: now.toISOString(),
        calls: {
          [`c_${i}`]: {
            callId: `c_${i}`,
            cascadeId: `cas-${i}`,
            source: 'desktop',
            model: 'gemini-4-neon',
            inputTokens: 1000 * i,
            outputTokens: 100,
            totalTokens: 1000 * i + 100,
            date: '2026-10-20',
            timestampMs: oldMs1
          }
        }
      });
      collector.archiveColdPricingLedger(dAg, { retentionDays: 30, nowMs });
      await collector.collectTokenHistoryAsync({
        agDir: dAg,
        agCliDir: dCli,
        stateDir: tmpDir,
        homeDir: tmpDir,
        now,
        force: true,
        useWorker: false,
        skipWslDiscovery: true
      });
    }
    const bounds = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(bounds.limits.coldArchiveCacheByPath, 4);
    assert.ok(
      bounds.sizes.coldArchiveCacheByPath <= 4,
      `coldArchiveCacheByPath 应 <= 4，实际 ${bounds.sizes.coldArchiveCacheByPath}`
    );
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 19-2: collectTokenHistoryAsync 触发写缓存富化回写，且纯写缓存与同步骤异写缓存调用互不丢不撞', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-match-cw-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    const cascadeId = '11111111-2222-4333-8444-555555555555';
    const logsDir = path.join(agDir, 'brain', cascadeId, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const now = new Date();
    const todayKey = collector.formatLocalDateKey(now);
    const nowIso = now.toISOString();

    // 预置旧账本：req_enrich_cw 缺失 cacheCreationInputTokens，且 totalTokens 恰好已等于 52000
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: nowIso,
      calls: {
        req_enrich_cw: {
          callId: 'req_enrich_cw',
          responseId: 'req_enrich_cw',
          cascadeId,
          stepIndex: 1,
          source: 'desktop',
          model: 'claude-opus-5-5',
          inputTokens: 10_000,
          outputTokens: 2_000,
          totalTokens: 52_000,
          date: todayKey,
          created_at: nowIso,
          timestampMs: now.getTime() - 20_000
        }
      }
    }).ok, true);

    // 构造真实 Antigravity transcript.jsonl 事件：
    // 1) req_enrich_cw 补全 cache_creation_tokens = 40000
    // 2) req_pure_cw 纯写缓存调用（input=0, cache_creation=30000, output=0）
    // 3) 同步骤 3 下两条 (input=5000, cache_read=0, output=1000) 相同但写缓存分别为 20000 与 80000 的独立调用
    const lines = [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: new Date(now.getTime() - 25_000).toISOString(),
        content: 'Run cache-write reconciliation'
      },
      {
        type: 'MODEL_RESPONSE',
        step_index: 1,
        status: 'DONE',
        response_id: 'req_enrich_cw',
        cascadeId,
        created_at: new Date(now.getTime() - 20_000).toISOString(),
        model: 'claude-opus-5-5',
        input_tokens: 10_000,
        cache_creation_tokens: 40_000,
        cache_read_tokens: 0,
        output_tokens: 2_000
      },
      {
        type: 'MODEL_RESPONSE',
        step_index: 2,
        status: 'DONE',
        response_id: 'req_pure_cw',
        cascadeId,
        created_at: new Date(now.getTime() - 15_000).toISOString(),
        model: 'claude-sonnet-5-5',
        input_tokens: 0,
        cache_creation_tokens: 30_000,
        cache_read_tokens: 0,
        output_tokens: 0
      },
      {
        type: 'MODEL_RESPONSE',
        step_index: 3,
        status: 'DONE',
        response_id: 'req_same_step_cw_a',
        cascadeId,
        created_at: new Date(now.getTime() - 10_000).toISOString(),
        model: 'claude-sonnet-5-5',
        input_tokens: 5_000,
        cache_creation_tokens: 20_000,
        cache_read_tokens: 0,
        output_tokens: 1_000
      },
      {
        type: 'MODEL_RESPONSE',
        step_index: 3,
        status: 'DONE',
        response_id: 'req_same_step_cw_b',
        cascadeId,
        created_at: new Date(now.getTime() - 5_000).toISOString(),
        model: 'claude-sonnet-5-5',
        input_tokens: 5_000,
        cache_creation_tokens: 80_000,
        cache_read_tokens: 0,
        output_tokens: 1_000
      }
    ];
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      lines.map((l) => JSON.stringify(l)).join('\n') + '\n',
      'utf8'
    );

    collector.clearIncrementalReadCachesForTest();
    const hist = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      now,
      force: true,
      useWorker: false,
      skipWslDiscovery: true
    });

    // 总写缓存应精确等于 40k + 30k + 20k + 80k = 170,000
    assert.equal(hist.summary.totalCacheCreationTokens, 170_000);
    // 验证账本已持久化写回富化后的 req_enrich_cw 与纯写缓存 req_pure_cw 及同步骤两条独立记录
    const persisted = collector.loadLedgerCallsForCascadeSync(agDir, [cascadeId]);
    assert.equal(persisted.length, 4, '应完整保留 4 条独立记录，纯写缓存与异写缓存绝不丢失或碰撞');
    const enrichedRec = persisted.find((r) => r.callId === 'req_enrich_cw');
    assert.equal(enrichedRec?.cacheCreationInputTokens, 40_000, '旧记录应通过 usageEnriched 回写 40K 写缓存');
    const pureRec = persisted.find((r) => r.callId === 'req_pure_cw');
    assert.equal(pureRec?.cacheCreationInputTokens, 30_000, '纯写缓存记录必须持久化落盘');
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
