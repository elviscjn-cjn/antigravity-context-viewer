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

test('Round 21-1: models.dev / LiteLLM 双源动态价格目录完整提取并双向补齐 cacheWritePerMillion（含 >200K 阶梯）', () => {
  const prevCatalog = core.getDynamicPricingCatalog();
  try {
    // models.dev: 模型 A 含 cache_write 及 context_over_200k.cache_write；模型 B 缺 cache_write
    const modelsDevMap = core.parseModelsDevPricingCatalog({
      anthropic: {
        models: {
          'claude-future-v9': {
            id: 'claude-future-v9',
            cost: {
              input: 3.0,
              output: 15.0,
              cache_read: 0.3,
              cache_write: 3.75,
              context_over_200k: {
                input: 6.0,
                output: 22.5,
                cache_read: 0.6,
                cache_write: 7.5
              }
            }
          },
          'claude-merged-v9': {
            id: 'claude-merged-v9',
            cost: {
              input: 4.0,
              output: 20.0,
              cache_read: 0.4
            }
          }
        }
      }
    });

    // LiteLLM: 模型 B 提供 cache_creation_input_token_cost (5.0 / 1M)；模型 C 仅由 LiteLLM 提供且含 >200K 写缓存
    const liteLlmMap = core.parseLiteLlmPricingCatalog({
      'anthropic/claude-merged-v9': {
        litellm_provider: 'anthropic',
        mode: 'chat',
        input_cost_per_token: 4e-6,
        output_cost_per_token: 20e-6,
        cache_read_input_token_cost: 0.4e-6,
        cache_creation_input_token_cost: 5.0e-6
      },
      'anthropic/claude-lite-v9': {
        litellm_provider: 'anthropic',
        mode: 'chat',
        input_cost_per_token: 2e-6,
        output_cost_per_token: 10e-6,
        cache_read_input_token_cost: 0.2e-6,
        cache_creation_input_token_cost: 2.5e-6,
        input_cost_per_token_above_200k_tokens: 4e-6,
        output_cost_per_token_above_200k_tokens: 15e-6,
        cache_read_input_token_cost_above_200k_tokens: 0.4e-6,
        cache_creation_input_token_cost_above_200k_tokens: 5.0e-6
      }
    });

    const merged = core.mergePricingCatalogs(modelsDevMap, liteLlmMap);
    assert.equal(merged['claude-future-v9'][0].cacheWritePerMillion, 3.75);
    assert.equal(merged['claude-future-v9'][1].cacheWritePerMillion, 7.5);
    assert.equal(merged['claude-merged-v9'][0].cacheWritePerMillion, 5, 'mergePricingCatalogs 应从备源补齐缺失的 cacheWritePerMillion');
    assert.equal(merged['claude-lite-v9'][0].cacheWritePerMillion, 2.5);
    assert.equal(merged['claude-lite-v9'][1].cacheWritePerMillion, 5);

    core.setDynamicPricingCatalog({ models: merged, sources: ['models.dev', 'litellm'] });

    // 核算 claude-merged-v9: 1M cache_creation @ $5.0/1M = $5.0（而非退化为 input $4.0）
    const calcMerged = core.calculateRequestApiCost({
      model: 'claude-merged-v9',
      inputTokens: 0,
      cacheCreationInputTokens: 1_000_000,
      cacheReadTokens: 0,
      outputTokens: 0
    });
    assert.equal(calcMerged.isPriced, true);
    assert.equal(calcMerged.cacheWriteCostUSD, 5);
    assert.equal(calcMerged.costUSD, 5);

    // 核算 claude-lite-v9 超 200K 上下文阶梯: 300k cache_creation @ $5.0/1M = $1.50
    const calcOver200k = core.calculateRequestApiCost({
      model: 'claude-lite-v9',
      inputTokens: 0,
      cacheCreationInputTokens: 300_000,
      cacheReadTokens: 0,
      outputTokens: 0
    });
    assert.equal(calcOver200k.isPriced, true);
    assert.equal(calcOver200k.cacheWriteCostUSD, 1.5);
    assert.equal(calcOver200k.costUSD, 1.5);
  } finally {
    core.setDynamicPricingCatalog({
      models: prevCatalog?.models || {},
      sources: prevCatalog?.sources || []
    });
  }
});

test('Round 21-2: 自定义价格覆写表完整保留 cacheWritePerMillion 并生效于 calculateRequestApiCost', () => {
  const prevCustom = core.getDynamicPricingCatalog()?.customModels || {};
  try {
    core.setCustomPricingCatalog({
      'my-custom-cw-model': {
        inputPerMillion: 2.0,
        cache_write: 3.5,
        cacheReadPerMillion: 0.2,
        outputPerMillion: 10.0
      }
    });
    const calc = core.calculateRequestApiCost({
      model: 'my-custom-cw-model',
      inputTokens: 1_000_000,
      cacheCreationInputTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      outputTokens: 100_000
    });
    assert.equal(calc.isPriced, true);
    // $2.0 + $3.5 + $0.2 + $1.0 = $6.7
    assert.equal(calc.cacheWriteCostUSD, 3.5);
    assert.equal(calc.costUSD, 6.7);
  } finally {
    core.setCustomPricingCatalog(prevCustom);
  }
});

test('Round 21-3: parseTranscriptForSessionTimeline 无损发射纯写缓存事件且同步骤异写缓存事件互不误吞', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-timeline-cw-'));
  try {
    const cid = '22222222-3333-4444-8555-666666666666';
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
    const createdAt = '2026-12-14T11:00:00.000Z';
    const lines = [
      { type: 'USER_INPUT', step_index: 0, created_at: createdAt, content: 'Test pure cache write in timeline' },
      // 1) 纯写缓存事件：无 input_tokens / output_tokens / cache_read_tokens / chatModel
      {
        type: 'MODEL_RESPONSE',
        step_index: 1,
        status: 'DONE',
        response_id: 'pure_cw_timeline_1',
        created_at: createdAt,
        model: 'claude-opus-5-5',
        cache_creation_tokens: 45_000
      },
      // 2) 同步骤 2 无显式 response_id 的两条同时间戳事件，仅 cache_creation_tokens 不同（20k vs 70k），绝不能误判 exactSame 合并
      {
        type: 'MODEL_RESPONSE',
        step_index: 2,
        status: 'DONE',
        created_at: createdAt,
        model: 'claude-sonnet-5-5',
        input_tokens: 1000,
        cache_creation_tokens: 20_000,
        output_tokens: 500
      },
      {
        type: 'MODEL_RESPONSE',
        step_index: 2,
        status: 'DONE',
        created_at: createdAt,
        model: 'claude-sonnet-5-5',
        input_tokens: 1000,
        cache_creation_tokens: 70_000,
        output_tokens: 500
      }
    ];
    fs.writeFileSync(transcriptPath, lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');

    collector.clearIncrementalReadCachesForTest();
    const res = collector.parseTranscriptForSessionTimeline(transcriptPath, cid, null, 'desktop');
    assert.equal(res.calls.length, 3, '应无损发射 1 条纯写缓存 + 2 条同步骤异写缓存共 3 条调用');
    const pureCall = res.calls.find((c) => c.callId === 'pure_cw_timeline_1');
    assert.ok(pureCall, '纯写缓存事件不得被 hasTokenFields 过滤跳过');
    assert.equal(pureCall.cacheCreationInputTokens, 45_000);
    assert.equal(pureCall.totalTokens, 45_000);
    assert.equal(pureCall.hasInputCacheFields, true);

    const step2Calls = res.calls.filter((c) => c.stepIndex === 2);
    assert.equal(step2Calls.length, 2, '同步骤不同写缓存的调用不得被误合并');
    const step2CwSum = step2Calls.reduce((s, c) => s + (c.cacheCreationInputTokens || 0), 0);
    assert.equal(step2CwSum, 90_000);
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
