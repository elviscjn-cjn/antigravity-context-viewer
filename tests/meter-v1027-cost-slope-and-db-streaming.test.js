'use strict';

/**
 * v1.0.27 Round 9（切片 11）专项单测：
 * 1. estimateQuotaCapacityFromLedgerSamples 混合有价/无价历史对照区间无偏推算满池 API 价值
 * 2. summarizeSessionRequestCosts 完整保留并计费纯写缓存（cacheCreationInputTokens）调用
 * 3. summarizeSpeedByModel 在 fullHistory 15 万条大样本下零栈溢出（无 Math.min/max 展开崩溃）
 * 4. loadConversationDbMeta 流式迭代 gen_metadata 与真 LRU 缓存上线验证
 *
 * 所有用例严格使用 os.tmpdir() 独立临时沙箱目录，并在 finally 中彻底清理。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Round 9-1: estimateQuotaCapacityFromLedgerSamples 混合有价与无价历史区间时满池 API 价值无偏', () => {
  const scope = 'acct_1122334455667788';
  const intervals = [
    // 3 组早期无 costUsd 记录的历史对照区间（每组消耗 10%，1,000,000 Token）
    { accountScopeKey: scope, poolKey: 'shared_gemini_main', windowKey: '5h', isReliableContinuous: true, totalTokens: 1_000_000, deltaPp: -10, costUsd: 0 },
    { accountScopeKey: scope, poolKey: 'shared_gemini_main', windowKey: '5h', isReliableContinuous: true, totalTokens: 1_000_000, deltaPp: -10, costUsd: 0 },
    { accountScopeKey: scope, poolKey: 'shared_gemini_main', windowKey: '5h', isReliableContinuous: true, totalTokens: 1_000_000, deltaPp: -10 },
    // 1 组新版含精确 costUsd=$2.00 的区间（消耗 10%，真实满池价值应为 $2.00 / 0.10 = $20.00）
    { accountScopeKey: scope, poolKey: 'shared_gemini_main', windowKey: '5h', isReliableContinuous: true, totalTokens: 1_000_000, deltaPp: -10, costUsd: 2.0 }
  ];

  const est = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: scope,
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    remainingFraction: 0.5,
    quotaIntervals: intervals
  });

  assert.equal(est.source, 'history_interval');
  assert.equal(est.sampleCount, 4);
  assert.equal(est.estTotalTokens, 10_000_000);
  assert.equal(est.estRemainingTokens, 5_000_000);
  assert.equal(est.estTotalApiUsd, 20, '有价区间美元总额不得被无价老区间的 dropFrac 稀释低估');
  assert.equal(est.estRemainingApiUsd, 10);

  // 若全部区间均无 costUsd，则回退 avgUsdPerMillionTokens
  const estFallback = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: scope,
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    remainingFraction: 0.5,
    avgUsdPerMillionTokens: 3.0,
    quotaIntervals: intervals.slice(0, 3)
  });
  assert.equal(estFallback.estTotalApiUsd, 30);
  assert.equal(estFallback.estRemainingApiUsd, 15);
});

test('Round 9-2: summarizeSessionRequestCosts 完整计入纯写缓存（cacheCreationInputTokens）请求并透出 cacheWrite', () => {
  const calls = [
    {
      model: 'claude-opus-5-5',
      inputTokens: 0,
      cacheCreationInputTokens: 1_000_000,
      cacheReadTokens: 0,
      outputTokens: 0,
      status: 'final'
    },
    {
      model: 'claude-opus-5-5',
      inputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      status: 'final'
    }
  ];

  const summary = core.summarizeSessionRequestCosts(calls);
  assert.equal(summary.rows.length, 1, '纯写缓存调用不应被零输入门禁误跳过，真正零用量调用应过滤');
  assert.equal(summary.rows[0].cacheWrite, 1_000_000);
  // Opus 5.5 写缓存费率 $5.00 / 1M
  assert.equal(summary.costUSD, 5);
  assert.equal(summary.unpriced, 0);
});

test('Round 9-3: summarizeSpeedByModel 在 fullHistory 130,000 条大样本下零栈溢出且 minTs/maxTs 精确', () => {
  const count = 130_000;
  const baseTs = Date.UTC(2026, 11, 1, 0, 0, 0);
  const calls = new Array(count);
  for (let i = 0; i < count; i++) {
    calls[i] = {
      status: 'final',
      modelExactId: 'gemini-4-neon',
      model: 'gemini-4-neon',
      outputTokens: 100,
      inputTokens: 200,
      durationSec: 2,
      streamingTps: 60,
      tps: 50,
      ttftSec: 0.3,
      timestamp: baseTs + i * 1000,
      date: '2026-12-01'
    };
  }

  const stats = core.summarizeSpeedByModel(calls, { fullHistory: true });
  assert.equal(stats.length, 1);
  assert.equal(stats[0].count, count);
  assert.equal(stats[0].minTs, baseTs);
  assert.equal(stats[0].maxTs, baseTs + (count - 1) * 1000);
  assert.equal(stats[0].medianTps, 50);
});

test('Round 9-4: loadConversationDbMeta 走 gen_metadata 流式迭代并命中真 LRU 缓存', () => {
  const tmpDir = makeSandboxDir('ag-v1027-db-stream-');
  try {
    const dbPath = path.join(tmpDir, 'conv-stream-test.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('CREATE TABLE gen_metadata (id INTEGER PRIMARY KEY, data BLOB)');
      const ins = db.prepare('INSERT INTO gen_metadata (data) VALUES (?)');
      // 写入多条占位 BLOB 验证流式遍历正常完成不抛错
      for (let i = 0; i < 25; i++) {
        ins.run(Buffer.from(`mock-gen-meta-row-${i}`, 'utf8'));
      }
    } finally {
      db.close();
    }

    collector.clearIncrementalReadCachesForTest();
    const first = collector.loadConversationDbMeta(dbPath, 'conv-stream-test');
    const statsAfterFirst = collector.getIncrementalReadStatsForTest();
    assert.equal(first.readMode, 'immutable');
    assert.equal(first.skippedReason, null);
    assert.equal(statsAfterFirst.dbMetaStreamingReads, 1, '首次加载 .db 必须走流式 gen_metadata 迭代');

    // 二次读取同签名 .db 应直接命中 LRU 缓存，不重复开库扫描
    const second = collector.loadConversationDbMeta(dbPath, 'conv-stream-test');
    const statsAfterSecond = collector.getIncrementalReadStatsForTest();
    assert.equal(second.readMode, 'immutable');
    assert.equal(statsAfterSecond.dbMetaStreamingReads, 1, '缓存命中后不得重复开库');

    const bounds = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(bounds.limits.conversationDbMetaCache, 64);
    assert.ok(bounds.sizes.conversationDbMetaCache >= 1 && bounds.sizes.conversationDbMetaCache <= 64);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
