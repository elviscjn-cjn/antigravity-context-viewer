'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));

test('Round 22-1: calculateRequestApiCost 从 timestampMs / createdAt 精准匹配生效日阶梯价（修复 2026-12 Carbon 50% 低估）与 cacheCreationTokens 别名', () => {
  // 2026-12-14: gemini-4-carbon 仅带 timestampMs（无 date / created_at）必须命中 2026-12-01 新阶梯 ($4 / $20)
  const carbonDec = core.calculateRequestApiCost({
    model: 'gemini-4-carbon',
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    timestampMs: Date.UTC(2026, 11, 14, 12, 0, 0)
  });
  assert.equal(carbonDec.isPriced, true);
  assert.equal(carbonDec.matchedTier.inputPerMillion, 4);
  assert.equal(carbonDec.costUSD, 6, '2026-12-14 Carbon 1M in + 100k out 应按 $4/$20 计 $6.00，绝不跌落旧价 $3.00');

  // 2026-11-20: gemini-4-carbon 仅带 timestampMs 命中 2026-11-30 前旧阶梯 ($2 / $10)
  const carbonNov = core.calculateRequestApiCost({
    model: 'gemini-4-carbon',
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    timestampMs: Date.UTC(2026, 10, 20, 12, 0, 0)
  });
  assert.equal(carbonNov.isPriced, true);
  assert.equal(carbonNov.matchedTier.inputPerMillion, 2);
  assert.equal(carbonNov.costUSD, 3);

  // 2027-01-15: gemini-3.8-flash 仅带 camelCase createdAt 命中 2027-01-01 新阶梯 ($1.50 / $7.50)
  const flash2027 = core.calculateRequestApiCost({
    model: 'gemini-3.8-flash',
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    createdAt: '2027-01-15T08:00:00Z'
  });
  assert.equal(flash2027.isPriced, true);
  assert.equal(flash2027.matchedTier.inputPerMillion, 1.5);
  assert.equal(flash2027.costUSD, 9);

  // cacheCreationTokens 别名在 calculateRequestApiCost 与 summarizeSessionRequestCosts 均精确计费
  const opusCw = core.calculateRequestApiCost({
    model: 'claude-opus-5-5',
    inputTokens: 0,
    cacheCreationTokens: 1_000_000,
    outputTokens: 0
  });
  assert.equal(opusCw.isPriced, true);
  assert.equal(opusCw.cacheWriteTokens, 1_000_000);
  assert.equal(opusCw.cacheWriteCostUSD, 5);
  assert.equal(opusCw.costUSD, 5);

  const sessCosts = core.summarizeSessionRequestCosts([
    { model: 'claude-opus-5-5', cacheCreationTokens: 1_000_000, status: 'final' }
  ]);
  assert.equal(sessCosts.rows.length, 1);
  assert.equal(sessCosts.rows[0].cacheWrite, 1_000_000);
  assert.equal(sessCosts.costUSD, 5);
});

test('Round 22-2: summarizeSpeedByModel 支持 timestampMs / createdAt 时间窗筛选且纳入写缓存到输入中位数与缓存命中率分母', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const calls = [
    {
      callId: 'spd_1',
      status: 'final',
      model: 'claude-opus-5-5',
      modelExactId: 'claude-opus-5-5',
      inputTokens: 20_000,
      cacheCreationInputTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 500,
      durationSec: 5,
      tps: 100,
      timestampMs: nowMs - 60_000
    },
    {
      callId: 'spd_2',
      status: 'final',
      model: 'claude-opus-5-5',
      modelExactId: 'claude-opus-5-5',
      inputTokens: 20_000,
      cache_creation_tokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 600,
      durationSec: 6,
      tps: 100,
      createdAt: new Date(nowMs - 30_000).toISOString()
    }
  ];

  const rows = core.summarizeSpeedByModel(calls, {
    nowMs,
    days: 1
  });
  assert.equal(rows.length, 1, '仅带 timestampMs / createdAt 的测速样本不得被 24h 时间窗丢弃');
  assert.equal(rows[0].count, 2);
  // 总提示词输入 = 20k + 80k + 100k = 200,000（而非漏算写缓存的 120,000）
  assert.equal(rows[0].medianInputTokens, 200_000);
  // cacheHitRate = 100k / (20k + 80k + 100k) = 50%（而非虚高的 83.3%）
  assert.equal(rows[0].cacheHitRate, 50);
  assert.equal(rows[0].samples[0].cacheCreationTokens, 80_000);
});
