'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));

test('Round 23-1: getDailyModelCost 与 calculateIntervalCost / calculateUnifiedIntervalCost 完整核算写缓存且防 cacheKey 碰撞', () => {
  core.clearDailyCostCache();
  try {
    // Claude Opus 5.5: input $4/1M, cacheWrite $5/1M
    const noCw = core.getDailyModelCost(
      { input: 1_000_000, cache: 0, output: 0, total: 1_000_000 },
      '2026-12-14',
      'claude-opus-5-5'
    );
    const withCw = core.getDailyModelCost(
      { input: 1_000_000, cacheWrite: 1_000_000, cache: 0, output: 0, total: 2_000_000 },
      '2026-12-14',
      'claude-opus-5-5'
    );
    assert.equal(noCw.costUSD, 4);
    assert.equal(noCw.cacheWriteCost, 0);
    assert.equal(withCw.cacheWriteCost, 5, '应按 1.25x ($5/1M) 单独核算写缓存费用');
    assert.equal(withCw.costUSD, 9, '总费用应等于 input $4 + cacheWrite $5 = $9');

    // 同 total/input/cache/output 但不同 cacheWrite 绝不碰撞缓存
    const sameTotDiffCw = core.getDailyModelCost(
      { input: 1_000_000, cacheWrite: 2_000_000, cache: 0, output: 0, total: 2_000_000 },
      '2026-12-14',
      'claude-opus-5-5'
    );
    assert.equal(sameTotDiffCw.cacheWriteCost, 10);
    assert.equal(sameTotDiffCw.costUSD, 14);

    // calculateUnifiedIntervalCost 同步透出 cacheWriteTokens 并计入参考模型估算日总成本
    const dailyMap = {
      '2026-12-14': { input: 1_000_000, cacheWrite: 1_000_000, cache: 0, output: 0, total: 2_000_000 }
    };
    const interval = core.calculateUnifiedIntervalCost(dailyMap, ['2026-12-14'], {
      modelKey: 'claude-opus-5-5',
      todayStr: '2026-12-14',
      forceReferenceModel: true
    });
    assert.equal(interval.cacheWriteTokens, 1_000_000);
    assert.equal(interval.totalCostUSD, 9);
  } finally {
    core.clearDailyCostCache();
  }
});

test('Round 23-2: _dailyCostCache 严格遵守真 LRU 硬上限 (<= 2000)，防止长周期实时刷新内存泄漏', () => {
  core.clearDailyCostCache();
  try {
    for (let i = 1; i <= 2500; i++) {
      core.getDailyModelCost(
        { input: i * 100, cacheWrite: 50, cache: 200, output: 100, total: i * 100 + 350 },
        '2026-12-14',
        'gemini-3.8-flash'
      );
    }
    const sz = core.getDailyCostCacheSizeForTest();
    assert.ok(sz <= 2000, `_dailyCostCache 应被封顶在 <= 2000，实际 ${sz}`);
    assert.equal(sz, 2000);
  } finally {
    core.clearDailyCostCache();
  }
});

test('Round 23-3: groupSessionCallsByTurns 流式→终态合并保底保留写缓存，不丢写缓存也不双计', () => {
  const cascadeId = '33333333-4444-4555-8666-777777777777';
  const ts = Date.UTC(2026, 11, 14, 12, 0, 0);
  const turns = [
    { stepIndex: 0, turnIndex: 1, timestamp: ts - 5000, userText: 'Test stream to final cacheWrite merge' }
  ];
  const calls = [
    {
      callId: 'stream_to_final_cw_1',
      cascadeId,
      stepIndex: 1,
      status: 'streaming',
      model: 'claude-opus-5-5',
      inputTokens: 20_000,
      cacheCreationInputTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 1_000,
      timestamp: ts - 2000
    },
    {
      callId: 'stream_to_final_cw_1',
      cascadeId,
      stepIndex: 1,
      status: 'final',
      model: 'claude-opus-5-5',
      // 终态未重传 cacheCreationInputTokens，仅 output 增长至 5000
      inputTokens: 20_000,
      cacheReadTokens: 100_000,
      outputTokens: 5_000,
      timestamp: ts
    }
  ];

  const grouped = core.groupSessionCallsByTurns(turns, calls, { cascadeId });
  assert.equal(grouped.totalCalls, 1);
  const merged = grouped.turns[0]?.calls?.[0];
  assert.ok(merged, '应合并为 1 条终态调用');
  assert.equal(merged.status, 'final');
  assert.equal(merged.cacheCreationTokensIncluded, 80_000, '应无损继承流式阶段 80K 写缓存');
  // uncachedInput = fresh 20k + cacheWrite 80k = 100k（绝不丢失也不双计）
  assert.equal(merged.inputTokens, 100_000);
  assert.equal(merged.cacheReadTokens, 100_000);
  assert.equal(merged.outputTokens, 5_000);
  assert.equal(merged.totalTokens, 205_000);
  // cacheReadPct = 100k / (100k + 100k) = 50%
  assert.equal(merged.cacheReadPct, 50);
});
