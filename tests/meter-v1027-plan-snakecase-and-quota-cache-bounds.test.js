'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));

test('Round 18-1: parseUserPlanStatus 完整兼容 snake_case 套餐载荷与月度积分推断，且免疫 2x/10x 营销描述误判', () => {
  // 场景 A: 纯 snake_case 载荷 + quota_multiplier: 20
  const u20 = core.parseUserPlanStatus({
    user_status: {
      email: 'ultra20@example.com',
      user_tier: {
        id: 'g1-ultra-tier',
        display_name: 'Google AI Ultra',
        quota_multiplier: 20
      },
      plan_status: {
        available_prompt_credits: 450000,
        available_flow_credits: 1800000,
        plan_info: {
          plan_name: 'Google AI Ultra',
          teams_tier: 'TEAMS_TIER_ULTRA',
          monthly_prompt_credits: 600000,
          monthly_flow_credits: 2400000
        }
      }
    }
  });
  assert.equal(u20.status, 'identified');
  assert.equal(u20.tierKey, 'ultra');
  assert.equal(u20.tierSpecKey, 'ultra_20x');
  assert.equal(u20.tierName, 'Google AI Ultra 20x');
  assert.equal(u20.multiplier, 20);
  assert.equal(u20.officialPriceMonthly, 199.99);
  assert.equal(u20.promptCredits.available, 450000);
  assert.equal(u20.promptCredits.monthly, 600000);
  assert.equal(u20.flowCredits.monthly, 2400000);

  // 场景 B: 无显式倍率，仅凭 snake_case 月度积分量级推断 5x
  const u5 = core.parseUserPlanStatus({
    user_status: {
      email: 'ultra5@example.com',
      user_tier: {
        id: 'g1-ultra-tier',
        display_name: 'Google AI Ultra'
      },
      plan_status: {
        plan_info: {
          monthly_prompt_credits: 250000
        }
      }
    }
  });
  assert.equal(u5.tierSpecKey, 'ultra_5x');
  assert.equal(u5.tierName, 'Google AI Ultra 5x');
  assert.equal(u5.multiplier, 5);
  assert.equal(u5.officialPriceMonthly, 99.99);

  // 场景 C: 描述文案与链接包含 "10x faster" / "2x speed" 噪音，绝不能误判成 Ultra 10x / Ultra 2x
  const uNoisy = core.parseUserPlanStatus({
    user_status: {
      email: 'ultranoisy@example.com',
      user_tier: {
        id: 'g1-ultra-tier',
        display_name: 'Google AI Ultra',
        description: 'Up to 10x faster reasoning and 2x speed boost'
      },
      plan_status: {
        plan_info: {
          upgrade_subscription_uri: 'https://one.google.com/plans/10x-boost'
        }
      }
    }
  });
  assert.equal(uNoisy.tierKey, 'ultra');
  assert.equal(uNoisy.tierSpecKey, 'ultra');
  assert.equal(uNoisy.tierName, 'Google AI Ultra');
  assert.equal(uNoisy.multiplier, null);

  // 场景 D: snake_case PRO 套餐
  const pro = core.parseUserPlanStatus({
    user_status: {
      email: 'pro@example.com',
      plan_status: {
        plan_info: {
          teams_tier: 'TEAMS_TIER_PRO',
          plan_name: 'Google AI Pro'
        }
      }
    }
  });
  assert.equal(pro.status, 'identified');
  assert.equal(pro.tierKey, 'pro');
  assert.equal(pro.officialPriceMonthly, 19.99);
});

test('Round 18-2: 运行时配额缓存与内联图片尺寸缓存严格执行真 LRU 硬上限，防切号/换端口内存泄漏', () => {
  collector.resetQuotaHostCacheForTest();
  collector.INLINE_IMAGE_DIMS_CACHE.clear();
  try {
    // 1. 模拟客户端反复重启换端口写入 80 个 origin 配额缓存，验证 <= 32 上限
    for (let i = 0; i < 80; i++) {
      collector.setCachedQuotaStateForTest(`http://127.0.0.1:${40000 + i}`, {
        ok: true,
        fetchedAtMs: 1000 + i,
        accountScopeKey: `acct_${String(i).padStart(16, '0')}`
      });
    }
    const stats = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(stats.limits.cachedQuotaStateByOrigin, 32);
    assert.ok(
      stats.sizes.cachedQuotaStateByOrigin <= stats.limits.cachedQuotaStateByOrigin,
      `cachedQuotaStateByOrigin 应 <= ${stats.limits.cachedQuotaStateByOrigin}，实际 ${stats.sizes.cachedQuotaStateByOrigin}`
    );

    // 2. 验证 INLINE_IMAGE_DIMS_CACHE 命中真 LRU 晋升与 512 硬上限
    const hotImg = collector.inspectInlineImageMeta('hot.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    assert.equal(hotImg.cacheHit, false);
    for (let i = 0; i < 520; i++) {
      if (i === 250) {
        // 中途命中热点图，将其晋升至 LRU 尾部
        const hit = collector.inspectInlineImageMeta('hot.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
        assert.equal(hit.cacheHit, true);
      }
      collector.inspectInlineImageMeta(`img_${i}.bin`, 'image/png', Buffer.from(`payload_${i}_${'x'.repeat(20)}`).toString('base64'));
    }
    const stats2 = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(stats2.sizes.inlineImageDimsCache, 512);
    // 热点图因中途晋升仍应保留在缓存中
    const hotStillHit = collector.inspectInlineImageMeta('hot.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    assert.equal(hotStillHit.cacheHit, true, '频繁命中的内联图片应通过真 LRU 晋升免于误淘汰');
  } finally {
    collector.resetQuotaHostCacheForTest();
    collector.INLINE_IMAGE_DIMS_CACHE.clear();
  }
});

test('Round 18-3: summarizeApiCost 与 summarizeSessionApiValue 未计价分支完整识别 cacheCreationTokens / cacheWrite 别名', () => {
  const unpricedCalls = [
    {
      model: 'future-experimental-model-v9',
      cacheCreationTokens: 50_000,
      status: 'final'
    },
    {
      model: 'future-experimental-model-v9',
      cacheWrite: 30_000,
      status: 'final'
    }
  ];

  const apiCost = core.summarizeApiCost(unpricedCalls);
  assert.equal(apiCost.unpricedRequestsCount, 2);
  assert.equal(apiCost.unpricedTokens, 80_000);
  assert.equal(apiCost.unpricedReasons.missingUsage, 0, '纯写缓存未计价调用不得误判为 missingUsage');
  assert.equal(apiCost.unpricedReasons.unsupportedModel, 2);

  const sessVal = core.summarizeSessionApiValue(unpricedCalls);
  assert.equal(sessVal.unpricedCalls, 2);
  assert.equal(sessVal.tokenBreakdown.cacheCreationTokens, 80_000);
  assert.equal(sessVal.tokenBreakdown.totalTokens, 80_000);
});
