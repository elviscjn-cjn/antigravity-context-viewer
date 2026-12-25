'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const coreMod = require('../lib/meter-core');
const accountsMod = require('../lib/meter-accounts');
const pricingMod = require('../lib/model-pricing');

function computeCvSlug(providerId, modelId, effort) {
  return 'cv-' + crypto.createHash('sha256')
    .update(JSON.stringify([providerId, modelId, effort]))
    .digest('hex')
    .slice(0, 20);
}

test('R22-02: resolveEffectiveSharedQuotaGroupKey 独立 Helium 池感知与无参向后兼容', () => {
  const heliumInputs = [
    'MODEL_PLACEHOLDER_M556',
    'MODEL_PLACEHOLDER_M557',
    'MODEL_PLACEHOLDER_M558',
    'MODEL_PLACEHOLDER_M559',
    'gemini-helium-high',
    'gemini-helium-medium',
    'gemini-helium-low',
    'gemini-helium-xhigh',
    { modelId: 'MODEL_PLACEHOLDER_M556', label: 'Gemini Helium (High)' },
    { modelId: 'orch-helium', label: 'Orchestrator (Helium)' }
  ];

  for (const input of heliumInputs) {
    assert.equal(coreMod.getSharedQuotaGroupKey(input), 'shared_gemini_main');
    assert.equal(coreMod.resolveEffectiveSharedQuotaGroupKey(input), 'shared_gemini_main');
    assert.equal(
      coreMod.resolveEffectiveSharedQuotaGroupKey(input, { hasDedicatedHeliumPool: false }),
      'shared_gemini_main'
    );
    assert.equal(
      coreMod.resolveEffectiveSharedQuotaGroupKey(input, { hasDedicatedHeliumPool: true }),
      'shared_gemini_helium'
    );
    assert.equal(
      coreMod.resolveEffectiveSharedQuotaGroupKey(input, { pools: [{ poolKey: 'shared_gemini_helium' }] }),
      'shared_gemini_helium'
    );
  }

  assert.equal(
    coreMod.resolveEffectiveSharedQuotaGroupKey('gemini-4-neon-high', { hasDedicatedHeliumPool: true }),
    'shared_gemini_main'
  );
  assert.equal(
    coreMod.resolveEffectiveSharedQuotaGroupKey('gemini-4-hydrogen-high', { hasDedicatedHeliumPool: true }),
    'shared_gemini_main'
  );
  assert.equal(
    coreMod.resolveEffectiveSharedQuotaGroupKey('claude-sonnet-5-5', { hasDedicatedHeliumPool: true }),
    'shared_3p_pool'
  );
  assert.equal(
    coreMod.resolveEffectiveSharedQuotaGroupKey('gemini-4-argon', { hasDedicatedHeliumPool: true }),
    'shared_gemini_argon'
  );
  assert.equal(
    coreMod.resolveEffectiveSharedQuotaGroupKey('gemini-4-carbon', { hasDedicatedHeliumPool: true }),
    'shared_gemini_carbon'
  );
});

test('R22-02: buildModelQuotaSnapshot baseModels 与 orchestratorConfigs 独立 Helium 池精准绑定且不偷读主池余量', () => {
  const nowMs = Date.parse('2026-12-25T06:00:00Z');
  const reset5h = '2026-12-25T11:00:00Z';
  const reset7d = '2026-12-31T06:00:00Z';

  const configs = [
    {
      modelId: 'gemini-4-neon-high',
      label: 'Gemini 4 Neon (High)',
      modelOrAlias: { model: 'gemini-4-neon-high' }
    },
    {
      modelId: 'MODEL_PLACEHOLDER_M556',
      label: 'Gemini Helium (High)',
      modelOrAlias: { model: 'gemini-helium-high' }
    },
    {
      modelId: 'MODEL_PLACEHOLDER_M557',
      label: 'Gemini Helium (Medium)',
      modelOrAlias: { model: 'gemini-helium-medium' }
    },
    {
      modelId: 'MODEL_PLACEHOLDER_M558',
      label: 'Gemini Helium (Low)',
      modelOrAlias: { model: 'gemini-helium-low' }
    },
    {
      modelId: 'MODEL_PLACEHOLDER_M559',
      label: 'Gemini Helium (XHigh)',
      modelOrAlias: { model: 'gemini-helium-xhigh' }
    },
    {
      modelId: 'gemini-pro-orchestrator-neon',
      label: 'Orchestrator (Neon)',
      modelOrAlias: { model: 'MODEL_PLACEHOLDER_M537' }
    },
    {
      modelId: 'gemini-pro-orchestrator-helium',
      label: 'Orchestrator (Helium)',
      modelOrAlias: { model: 'gemini-pro-orchestrator-helium' }
    }
  ];

  const dedicatedSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    currentModel: 'MODEL_PLACEHOLDER_M556',
    cascadeModelConfigs: configs,
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-main',
          displayName: 'Gemini Models',
          description: 'Gemini 4 Neon, Gemini 4 Hydrogen',
          buckets: [
            { bucketId: 'main-5h', window: '5h', remainingFraction: 0.87, resetTime: reset5h },
            { bucketId: 'main-weekly', window: 'weekly', remainingFraction: 0.92, resetTime: reset7d }
          ]
        },
        {
          groupId: 'grp-helium',
          displayName: 'Gemini Helium',
          buckets: [
            { bucketId: 'helium-5h', window: '5h', remainingFraction: 0.38, resetTime: reset5h },
            { bucketId: 'helium-weekly', window: 'weekly', remainingFraction: 0.64, resetTime: reset7d }
          ]
        }
      ]
    }
  });

  const heliumBase = dedicatedSnap.groupedModels.baseModels.find(m => m.productLabel === 'Gemini Helium');
  const neonBase = dedicatedSnap.groupedModels.baseModels.find(m => m.productLabel === 'Gemini 4 Neon');
  assert.ok(heliumBase);
  assert.ok(neonBase);

  assert.equal(heliumBase.poolKey, 'shared_gemini_helium');
  assert.equal(heliumBase.remainingFraction, 0.38);
  assert.equal(heliumBase.percentText, '38%');
  assert.equal(heliumBase.variants.length, 4);
  for (const variant of heliumBase.variants) {
    assert.equal(variant.remainingFraction, 0.38);
    assert.equal(variant.percentText, '38%');
  }

  assert.equal(neonBase.poolKey, 'shared_gemini_main');
  assert.equal(neonBase.remainingFraction, 0.87);
  assert.equal(neonBase.percentText, '87%');

  const orchHelium = dedicatedSnap.groupedModels.orchestrator.presets.find(p => p.modelId === 'gemini-pro-orchestrator-helium');
  const orchNeon = dedicatedSnap.groupedModels.orchestrator.presets.find(p => p.modelId === 'gemini-pro-orchestrator-neon');
  assert.ok(orchHelium);
  assert.ok(orchNeon);
  assert.equal(orchHelium.poolKey, 'shared_gemini_helium');
  assert.equal(orchHelium.remainingFraction, 0.38);
  assert.equal(orchHelium.percentText, '38%');
  assert.equal(orchNeon.poolKey, 'shared_gemini_main');
  assert.equal(orchNeon.remainingFraction, 0.87);
  assert.equal(orchNeon.percentText, '87%');

  const mergedSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    currentModel: 'MODEL_PLACEHOLDER_M556',
    cascadeModelConfigs: configs,
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-main',
          displayName: 'Gemini Models',
          description: 'Gemini 4 Neon, Gemini Helium, Gemini 4 Hydrogen',
          buckets: [
            { bucketId: 'main-5h', window: '5h', remainingFraction: 0.87, resetTime: reset5h }
          ]
        }
      ]
    }
  });

  const mergedHeliumBase = mergedSnap.groupedModels.baseModels.find(m => m.productLabel === 'Gemini Helium');
  assert.ok(mergedHeliumBase);
  assert.equal(mergedHeliumBase.poolKey, 'shared_gemini_main');
  assert.equal(mergedHeliumBase.remainingFraction, 0.87);
  assert.equal(mergedHeliumBase.percentText, '87%');
});

test('R22-02: resolveModelQuota 与 classifyRequestError 在独立 Helium 池下准确回传 shared_gemini_helium', () => {
  const reset5h = '2026-12-25T11:00:00Z';
  const configs = [
    {
      modelId: 'MODEL_PLACEHOLDER_M556',
      label: 'Gemini Helium (High)',
      modelOrAlias: { model: 'gemini-helium-high' }
    },
    {
      modelId: 'gemini-4-neon-high',
      label: 'Gemini 4 Neon (High)',
      quotaInfo: { remainingFraction: 0.85, resetTime: reset5h }
    }
  ];
  const pools = [
    {
      poolKey: 'shared_gemini_main',
      remainingFraction: 0.85,
      resetTime: reset5h,
      isExhausted: false
    },
    {
      poolKey: 'shared_gemini_helium',
      remainingFraction: 0.29,
      resetTime: reset5h,
      isExhausted: false
    }
  ];

  const compatQuota = coreMod.resolveModelQuota('MODEL_PLACEHOLDER_M556', configs);
  assert.ok(compatQuota);
  assert.equal(compatQuota.sharedGroupKey, 'shared_gemini_main');
  assert.equal(compatQuota.remainingFraction, null);

  const dedicatedQuota = coreMod.resolveModelQuota('MODEL_PLACEHOLDER_M556', configs, {
    hasDedicatedHeliumPool: true,
    pools
  });
  assert.ok(dedicatedQuota);
  assert.equal(dedicatedQuota.poolKey, 'gemini-helium');
  assert.equal(dedicatedQuota.sharedGroupKey, 'shared_gemini_helium');
  assert.equal(dedicatedQuota.remainingFraction, 0.29);
  assert.equal(dedicatedQuota.resetTime, reset5h);
  assert.match(dedicatedQuota.poolName, /Helium/);

  const exhaustedErr = coreMod.classifyRequestError('quota exceeded', {
    currentModel: 'MODEL_PLACEHOLDER_M556',
    cascadeModelConfigs: configs,
    pools
  });
  assert.equal(exhaustedErr.kind, 'quota_exhausted');
  assert.equal(exhaustedErr.modelOrPool, 'Gemini Helium 独立配额池');
});

test('R22-02: fetchAccountQuotaViaCloudCode 闭合独立 shared_gemini_helium 模型桶与 baseModels 余量', async () => {
  const nowMs = Date.parse('2026-12-25T06:00:00Z');
  const reset5h = '2026-12-25T11:00:00Z';
  const reset7d = '2026-12-31T06:00:00Z';

  const makeResp = (status, bodyObj) => ({
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(bodyObj),
    json: async () => bodyObj
  });

  const makeMockFetch = (hasDedicatedHeliumGroup) => async (rawUrl) => {
    const url = String(rawUrl || '');
    if (url.includes('loadCodeAssist')) {
      return makeResp(200, {
        cloudaicompanionProject: 'proj-helium-test',
        paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }
      });
    }
    if (url.includes('fetchAvailableModels')) {
      return makeResp(200, {
        agentModelSorts: [
          {
            name: 'default',
            groups: [
              {
                modelIds: [
                  'gemini-4-neon-high',
                  'gemini-helium-high',
                  'MODEL_PLACEHOLDER_M557'
                ]
              }
            ]
          }
        ],
        models: {
          'gemini-4-neon-high': {
            displayName: 'Gemini 4 Neon (High)',
            model: 'gemini-4-neon-high'
          },
          'gemini-helium-high': {
            displayName: 'Gemini Helium (High)',
            model: 'MODEL_PLACEHOLDER_M556'
          },
          'MODEL_PLACEHOLDER_M557': {
            displayName: 'Gemini Helium (Medium)',
            model: 'gemini-helium-medium'
          }
        }
      });
    }
    if (url.includes('retrieveUserQuotaSummary')) {
      const groups = hasDedicatedHeliumGroup
        ? [
            {
              groupId: 'grp-main',
              displayName: 'Gemini Models',
              description: 'Gemini 4 Neon',
              buckets: [
                { bucketId: 'main-5h', window: '5h', remainingFraction: 0.89, resetTime: reset5h }
              ]
            },
            {
              groupId: 'grp-helium',
              displayName: 'Gemini Helium',
              buckets: [
                { bucketId: 'helium-5h', window: '5h', remainingFraction: 0.41, resetTime: reset5h },
                { bucketId: 'helium-weekly', window: 'weekly', remainingFraction: 0.72, resetTime: reset7d }
              ]
            }
          ]
        : [
            {
              groupId: 'grp-main',
              displayName: 'Gemini Models',
              description: 'Gemini 4 Neon, Gemini Helium',
              buckets: [
                { bucketId: 'main-5h', window: '5h', remainingFraction: 0.89, resetTime: reset5h }
              ]
            }
          ];
      return makeResp(200, { response: { groups } });
    }
    return makeResp(404, {});
  };

  const dedicatedRes = await accountsMod.fetchAccountQuotaViaCloudCode('tok-helium-dedicated', {
    email: 'helium@example.com',
    nowMs,
    fetch: makeMockFetch(true)
  });

  const heliumPool = dedicatedRes.snapshot.pools.find(p => p.poolKey === 'shared_gemini_helium');
  const mainPool = dedicatedRes.snapshot.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.ok(heliumPool);
  assert.ok(mainPool);
  assert.equal(heliumPool.percentText, '41%');
  assert.equal(mainPool.percentText, '89%');

  const heliumBase = dedicatedRes.snapshot.groupedModels.baseModels.find(m => m.productLabel === 'Gemini Helium');
  const neonBase = dedicatedRes.snapshot.groupedModels.baseModels.find(m => m.productLabel === 'Gemini 4 Neon');
  assert.ok(heliumBase);
  assert.ok(neonBase);
  assert.equal(heliumBase.poolKey, 'shared_gemini_helium');
  assert.equal(heliumBase.remainingFraction, 0.41);
  assert.equal(heliumBase.percentText, '41%');
  assert.equal(neonBase.poolKey, 'shared_gemini_main');
  assert.equal(neonBase.remainingFraction, 0.89);
  assert.equal(neonBase.percentText, '89%');

  const mergedRes = await accountsMod.fetchAccountQuotaViaCloudCode('tok-helium-merged', {
    email: 'helium-merged@example.com',
    nowMs,
    fetch: makeMockFetch(false)
  });
  assert.equal(mergedRes.snapshot.pools.some(p => p.poolKey === 'shared_gemini_helium'), false);
  const mergedHeliumBase = mergedRes.snapshot.groupedModels.baseModels.find(m => m.productLabel === 'Gemini Helium');
  assert.ok(mergedHeliumBase);
  assert.equal(mergedHeliumBase.poolKey, 'shared_gemini_main');
  assert.equal(mergedHeliumBase.remainingFraction, 0.89);
});

test('R22-03: 无 slot 退役模型绝不串绑现役 cv- 模型且非法 slot 与缺省 id 条目安全容错', () => {
  pricingMod.clearPricingCacheForTest();

  const retiredExpensive = { input: 99, cache: 9.9, output: 199 };
  const activePricingA = { input: 1.2, cache: 0.12, output: 3.6 };
  const activePricingB = { input: 4.5, cache: 0.45, output: 12.0 };
  const slotZeroPricing = { input: 0.5, cache: 0.05, output: 1.5 };
  const retiredValidSlotPricing = { input: 7.5, cache: 0.75, output: 22.5 };
  const noIdSlotPricing = { input: 2.2, cache: 0.22, output: 6.6 };

  const matcher = pricingMod.index({
    retiredPricing: [
      null,
      {},
      { id: 'old-retired-no-slot', pricing: retiredExpensive },
      { id: 'old-retired-neg-slot', slot: -1, pricing: retiredExpensive },
      { id: 'old-retired-float-slot', slot: 1.5, pricing: retiredExpensive },
      { id: 'old-retired-nan-slot', slot: Number.NaN, pricing: retiredExpensive },
      { id: 'old-retired-str-slot', slot: '12', pricing: retiredExpensive },
      { id: 'old-retired-valid-slot', slot: 1650, pricing: retiredValidSlotPricing },
      { pricing: retiredExpensive }
    ],
    providers: [
      null,
      {
        id: 'prov-alpha',
        models: [
          null,
          {},
          { slot: 1700, pricing: noIdSlotPricing },
          { id: 'custom-alpha', label: 'Custom Alpha', pricing: activePricingA },
          { id: 'custom-beta', label: 'Custom Beta', effort: 'high', pricing: activePricingB },
          {
            id: 'custom-slot-zero',
            slot: 0,
            levelSlots: { low: 1701, badNeg: -5, badStr: '1702', badFloat: 1703.5 },
            pricing: slotZeroPricing
          }
        ]
      }
    ]
  });

  assert.equal(matcher({ modelExactId: 'model_placeholder_mundefined' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_mnull' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_mNaN' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m-1' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m1.5' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m12' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m-5' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m1702' }), undefined);
  assert.equal(matcher({ modelExactId: 'model_placeholder_m1703.5' }), undefined);

  const slugAlpha = computeCvSlug('prov-alpha', 'custom-alpha', undefined);
  const slugBeta = computeCvSlug('prov-alpha', 'custom-beta', 'high');

  const hitAlpha = matcher({ model: slugAlpha });
  assert.ok(hitAlpha);
  assert.equal(hitAlpha.id, 'custom-alpha');
  assert.deepEqual(hitAlpha.pricing, activePricingA);

  const hitBeta = matcher({ model: slugBeta });
  assert.ok(hitBeta);
  assert.equal(hitBeta.id, 'custom-beta');
  assert.deepEqual(hitBeta.pricing, activePricingB);

  const hitSlotZero = matcher({ modelExactId: 'model_placeholder_m0' });
  assert.ok(hitSlotZero);
  assert.deepEqual(hitSlotZero.pricing, slotZeroPricing);

  const hitLevelSlot = matcher({ modelExactId: 'model_placeholder_m1701' });
  assert.ok(hitLevelSlot);
  assert.deepEqual(hitLevelSlot.pricing, slotZeroPricing);

  const hitRetiredSlot = matcher({ modelExactId: 'model_placeholder_m1650' });
  assert.ok(hitRetiredSlot);
  assert.deepEqual(hitRetiredSlot.pricing, retiredValidSlotPricing);

  const hitNoIdSlot = matcher({ modelExactId: 'model_placeholder_m1700' });
  assert.ok(hitNoIdSlot);
  assert.deepEqual(hitNoIdSlot.pricing, noIdSlotPricing);
});

test('R22-03: quote 多协议 Token 字段全兼容与四类 Token 有限非负硬钳制', () => {
  const rate = { input: 2, cache: 0.2, write: 2.5, output: 10 };

  const expectedCost = (1000 * 2 + 2000 * 0.2 + 500 * 2.5 + 300 * 10) / 1e6;

  assert.equal(
    pricingMod.quote(rate, {
      inputTokens: 1000,
      cacheReadTokens: 2000,
      cacheWriteTokens: 500,
      outputTokens: 300
    }).costUSD,
    expectedCost
  );

  assert.equal(
    pricingMod.quote(rate, {
      input_tokens: 1000,
      cache_read_tokens: 2000,
      cache_write_tokens: 500,
      output_tokens: 300
    }).costUSD,
    expectedCost
  );

  assert.equal(
    pricingMod.quote(rate, {
      input_tokens: 1000,
      cache_read_input_tokens: 2000,
      cache_creation_input_tokens: 500,
      output_tokens: 300
    }).costUSD,
    expectedCost
  );

  assert.equal(
    pricingMod.quote(rate, {
      inputTokens: 1000,
      cacheReadInputTokens: 2000,
      cache_creation_tokens: 500,
      outputTokens: 300
    }).costUSD,
    expectedCost
  );

  assert.equal(
    pricingMod.quote(rate, {
      input_tokens: 1000,
      cached_tokens: 2000,
      cacheWriteInputTokens: 500,
      output_tokens: 300
    }).costUSD,
    expectedCost
  );

  assert.equal(
    pricingMod.quote(rate, {
      input_tokens: 1000,
      cachedContentTokenCount: 2000,
      cacheCreationInputTokens: 500,
      output_tokens: 300
    }).costUSD,
    expectedCost
  );

  const longRate = pricingMod.rates['claude-haiku-5-5'];
  const longRes = pricingMod.quote(longRate, {
    input_tokens: 0,
    cached_tokens: 100000,
    cache_creation_tokens: 1,
    output_tokens: 0
  });
  assert.deepEqual(longRes.rules, ['long']);

  const invalidCases = [
    { inputTokens: Number.NaN, outputTokens: Number.POSITIVE_INFINITY, cacheReadTokens: -500, cacheWriteTokens: Number.NEGATIVE_INFINITY },
    { input_tokens: -100, output_tokens: -200, cached_tokens: 'invalid', cache_write_tokens: true },
    null,
    undefined
  ];
  for (const badUsage of invalidCases) {
    const res = pricingMod.quote(rate, badUsage);
    assert.ok(res);
    assert.equal(Number.isFinite(res.costUSD), true);
    assert.equal(res.costUSD, 0);
  }

  const partialBad = pricingMod.quote(rate, {
    input_tokens: -500,
    cachedContentTokenCount: Number.NaN,
    cacheWriteInputTokens: Number.POSITIVE_INFINITY,
    output_tokens: 1000
  });
  assert.ok(partialBad);
  assert.equal(partialBad.costUSD, (1000 * 10) / 1e6);
});
