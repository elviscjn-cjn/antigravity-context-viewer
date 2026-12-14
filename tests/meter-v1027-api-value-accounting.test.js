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
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));

test('切片 2-1: calculateRequestApiCost 精确核算 input + cache_read + cache_creation + output 与缓存节省', () => {
  // Claude Opus 5.5: input $4/M, cacheWrite $5/M (1.25x), cacheRead $0.20/M, output $20/M
  const claudeReq = {
    model: 'claude-opus-5-5',
    input_tokens: 1_000_000,
    cache_creation_tokens: 2_000_000,
    cache_read_tokens: 10_000_000,
    output_tokens: 500_000,
    // 同时携带 uncachedInput 字段时不得把显式 cache_creation_tokens 清零
    uncachedInput: 3_000_000
  };
  const c = core.calculateRequestApiCost(claudeReq);
  assert.equal(c.isPriced, true);
  assert.equal(c.modelKey, 'claude-opus-5-5');
  assert.equal(c.inputTokens, 1_000_000);
  assert.equal(c.cacheCreationTokens, 2_000_000);
  assert.equal(c.cacheReadTokens, 10_000_000);
  assert.equal(c.outputTokens, 500_000);
  assert.equal(c.totalTokens, 13_500_000);
  assert.equal(c.inputCostUSD, 4.0);
  assert.equal(c.cacheWriteCostUSD, 10.0);
  assert.equal(c.cacheReadCostUSD, 2.0);
  assert.equal(c.outputCostUSD, 10.0);
  assert.equal(c.costUSD, 26.0);
  // 10M cache read 省下 (4.0 - 0.2) * 10 = $38.00
  assert.equal(c.cacheSavingsUSD, 38.0);

  // Gemini 4 Neon: input $3/M, cacheWrite 默认同 input $3/M, cacheRead $0.15/M, output $15/M
  const neonReq = {
    model: 'gemini-4-neon',
    inputTokens: 500_000,
    cache_creation_input_tokens: 500_000,
    cacheReadTokens: 4_000_000,
    outputTokens: 200_000
  };
  const n = core.calculateRequestApiCost(neonReq);
  assert.equal(n.isPriced, true);
  assert.equal(n.inputCostUSD, 1.5);
  assert.equal(n.cacheWriteCostUSD, 1.5);
  assert.equal(n.cacheReadCostUSD, 0.6);
  assert.equal(n.outputCostUSD, 3.0);
  assert.equal(n.costUSD, 6.6);
  // 4M cache read 省下 (3.0 - 0.15) * 4 = $11.40
  assert.equal(n.cacheSavingsUSD, 11.4);
});

test('切片 2-2: summarizeSessionApiValue 会话级 API 等值美元汇总（含缓存节省、过滤失败调用与部分覆盖率）', () => {
  const sessionCalls = [
    {
      model: 'gemini-4-neon',
      input_tokens: 1_000_000,
      cache_read_tokens: 2_000_000,
      cache_creation_tokens: 0,
      output_tokens: 100_000,
      status: 'final'
    },
    {
      model: 'claude-sonnet-5-5',
      input_tokens: 500_000,
      cache_creation_tokens: 1_000_000,
      cache_read_tokens: 5_000_000,
      output_tokens: 200_000,
      status: 'final'
    },
    {
      // 失败调用默认不计入
      model: 'claude-opus-5-5',
      input_tokens: 9_000_000,
      output_tokens: 1_000_000,
      status: 'failed',
      error: 'rate_limited'
    },
    {
      // 未知模型无费率 -> 计入 unpriced 并拉低覆盖率
      model: 'unknown-experimental-model-xyz',
      input_tokens: 100_000,
      output_tokens: 10_000,
      status: 'final'
    }
  ];

  const summary = core.summarizeSessionApiValue(sessionCalls);
  // Neon: 1M*3 + 2M*0.15 + 0.1M*15 = 3 + 0.3 + 1.5 = $4.80; savings = 2M*(3-0.15) = $5.70
  // Sonnet 5.5: 0.5M*2 + 1M*2.5 + 5M*0.1 + 0.2M*10 = 1 + 2.5 + 0.5 + 2 = $6.00; savings = 5M*(2-0.1) = $9.50
  assert.equal(summary.equivalentApiSpendUsd, 10.8);
  assert.equal(summary.pricedCostUsd, 10.8);
  assert.equal(summary.cacheSavingsUsd, 15.2);
  assert.equal(summary.grossWithoutCacheUsd, 26.0);
  assert.equal(summary.pricedCalls, 2);
  assert.equal(summary.unpricedCalls, 1);
  assert.equal(summary.totalCalls, 3);
  assert.equal(summary.isPartialCoverage, true);
  assert.ok(summary.coveragePercent > 0 && summary.coveragePercent < 100);
  assert.equal(summary.tokenBreakdown.inputTokens, 1_600_000);
  assert.equal(summary.tokenBreakdown.cacheCreationTokens, 1_000_000);
  assert.equal(summary.tokenBreakdown.cacheReadTokens, 7_000_000);
  assert.equal(summary.tokenBreakdown.outputTokens, 310_000);
  assert.equal(summary.costBreakdown.inputUsd, 4.0);
  assert.equal(summary.costBreakdown.cacheCreationUsd, 2.5);
  assert.equal(summary.costBreakdown.cacheReadUsd, 0.8);
  assert.equal(summary.costBreakdown.outputUsd, 3.5);
  assert.equal(summary.byModel['gemini-4-neon'].costUsd, 4.8);
  assert.equal(summary.byModel['claude-sonnet-5-5'].costUsd, 6.0);
});

test('切片 2-3: computeAccountApiUsageSummary 账号级本周期/7D/累计 API 价值、分项金额与双池不重复叠加', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const reset5hMs = nowMs + 2 * 3600 * 1000;
  const resetWeeklyMs = nowMs + 4 * 86400 * 1000;

  const accounts = [
    {
      accountScopeKey: 'acct_alpha@example.com',
      email: 'acct_alpha@example.com',
      quotaSnapshot: {
        pools: [
          {
            poolKey: 'shared_gemini_main',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.7, resetAtMs: reset5hMs },
              { windowKey: 'weekly', remainingFraction: 0.85, resetAtMs: resetWeeklyMs }
            ]
          },
          {
            poolKey: 'shared_3p_pool',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.8, resetAtMs: reset5hMs },
              { windowKey: 'weekly', remainingFraction: 0.9, resetAtMs: resetWeeklyMs }
            ]
          }
        ]
      }
    }
  ];

  const calls = [
    {
      // 1 小时前（同时在 5h 和 weekly 周期内）：Gemini 4 Neon -> $4.80, cacheSavings $5.70
      accountScopeKey: 'acct_alpha@example.com',
      model: 'gemini-4-neon',
      inputTokens: 1_000_000,
      cacheReadTokens: 2_000_000,
      outputTokens: 100_000,
      timestampMs: nowMs - 3600 * 1000
    },
    {
      // 2 天前（仅在 weekly 周期内，不在 5h 内）：Claude Opus 5.5 -> $26.00, cacheSavings $38.00
      accountScopeKey: 'acct_alpha@example.com',
      model: 'claude-opus-5-5',
      input_tokens: 1_000_000,
      cache_creation_tokens: 2_000_000,
      cache_read_tokens: 10_000_000,
      output_tokens: 500_000,
      timestampMs: nowMs - 2 * 86400 * 1000
    },
    {
      // 15 天前（超出 7D 与 weekly 周期，仅计入累计 lifetime）：Gemini 4 Hydrogen -> 1M in ($1.5) + 0.1M out ($0.75) = $2.25
      accountScopeKey: 'acct_alpha@example.com',
      model: 'gemini-4-hydrogen',
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      timestampMs: nowMs - 15 * 86400 * 1000
    }
  ];

  const res = collector.computeAccountApiUsageSummary(accounts, { nowMs, calls });
  const alpha = res['acct_alpha@example.com'];
  assert.ok(alpha);
  assert.equal(alpha.totalApiCostUsd, 33.05);
  assert.equal(alpha.equivalentApiSpendUsd, 33.05);
  assert.equal(alpha.rolling7dApiCostUsd, 30.8);
  // 本周期不重复叠加同池 5h 与 weekly：shared_gemini_main(weekly $4.8) + shared_3p_pool(weekly $26.0) = $30.8
  assert.equal(alpha.currentCycleApiCostUsd, 30.8);
  assert.equal(alpha.todayApiCostUsd, 4.8);
  assert.equal(alpha.cacheSavingsUsd, 43.7);
  assert.equal(alpha.pricedCallCount, 3);
  assert.equal(alpha.unpricedCallCount, 0);
  assert.equal(alpha.coveragePercent, 100);
  assert.equal(alpha.tokenBreakdown.cacheCreationTokens, 2_000_000);
  assert.equal(alpha.costBreakdown.cacheCreationUsd, 10.0);
  assert.equal(alpha.byModel['claude-opus-5-5'].costUsd, 26.0);
  assert.equal(alpha.poolWindows['shared_3p_pool::weekly'].windowCacheCreationTokens, 2_000_000);
  assert.equal(alpha.poolWindows['shared_3p_pool::weekly'].windowCacheSavingsUsd, 38.0);
});

test('切片 2-4: JSONL transcript 增量解析保留 cache_creation_tokens 并同步参与会话 API 价值核算', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-tx-cw-'));
  try {
    const cid = '11111111-2222-3333-4444-555555555555';
    const txPath = path.join(tmpDir, `${cid}.jsonl`);
    const lines = [
      JSON.stringify({ type: 'USER_INPUT', step_index: 0, content: 'Audit API value', created_at: '2026-12-14T10:00:00.000Z' }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        model: 'claude-sonnet-5-5',
        input_tokens: 200_000,
        cache_creation_tokens: 400_000,
        cache_read_tokens: 1_000_000,
        output_tokens: 50_000,
        created_at: '2026-12-14T10:00:05.000Z'
      })
    ];
    fs.writeFileSync(txPath, lines.join('\n') + '\n', 'utf8');

    const lineRec = collector.parseTranscriptLineRecord(lines[1], 1, txPath, null);
    assert.equal(lineRec.cacheCreationInputTokens, 400_000);
    assert.equal(lineRec.tot, 1_650_000);

    collector.clearIncrementalReadCachesForTest();
    const timeline = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    assert.equal(timeline.calls.length, 1);
    assert.equal(timeline.calls[0].cacheCreationInputTokens, 400_000);
    assert.equal(timeline.calls[0].totalTokens, 1_650_000);

    const apiVal = core.summarizeSessionApiValue(timeline.calls);
    // Sonnet 5.5: 0.2M*2 + 0.4M*2.5 + 1M*0.1 + 0.05M*10 = 0.4 + 1.0 + 0.1 + 0.5 = $2.00
    assert.equal(apiVal.equivalentApiSpendUsd, 2.0);
    assert.equal(apiVal.costBreakdown.cacheCreationUsd, 1.0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
