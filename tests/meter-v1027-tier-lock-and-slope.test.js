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
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));
const contextSettingsUi = require(path.join(ROOT_DIR, 'src/renderer/context-settings-ui'));

test('切片 1-1: 官方返回明确 subscription_tier 时自动锁定，手选冲突档位无法把 PRO / ULTRA 5x 篡改为 20x', () => {
  const proRes = accountsMod.resolveAccountSubscriptionTier(
    { tierId: 'g1-pro-tier', tierName: 'Google AI Pro' },
    'ultra_20x'
  );
  assert.equal(proRes.tierCode, 'PRO');
  assert.equal(proRes.tierSpecKey, 'pro');
  assert.equal(proRes.tierName, 'Google AI Pro');
  assert.equal(proRes.tierSource, 'official_api');
  assert.equal(proRes.tierLockedByOfficial, true);
  assert.equal(proRes.ignoredManualOverride, 'ultra_20x');

  const ultra5xByTier = accountsMod.resolveAccountSubscriptionTier(
    { quotaSnapshot: { subscription_tier: 'g1-ultra-5x', pools: [] } },
    'ultra_20x'
  );
  assert.equal(ultra5xByTier.tierCode, 'ULTRA');
  assert.equal(ultra5xByTier.tierSpecKey, 'ultra_5x');
  assert.equal(ultra5xByTier.multiplier, 5);
  assert.equal(ultra5xByTier.tierLockedByOfficial, true);
  assert.equal(ultra5xByTier.tierSource, 'official_api');
  assert.equal(ultra5xByTier.ignoredManualOverride, 'ultra_20x');

  const ultra20xByCredits = accountsMod.resolveAccountSubscriptionTier(
    {
      tierId: 'g1-ultra-tier',
      quotaSnapshot: {
        planStatus: { planInfo: { monthlyPromptCredits: 1000000, monthlyFlowCredits: 3000000 } }
      }
    },
    'ultra_5x'
  );
  assert.equal(ultra20xByCredits.tierSpecKey, 'ultra_20x');
  assert.equal(ultra20xByCredits.multiplier, 20);
  assert.equal(ultra20xByCredits.tierLockedByOfficial, true);
  assert.equal(ultra20xByCredits.ignoredManualOverride, 'ultra_5x');

  const ultraRefine = accountsMod.resolveAccountSubscriptionTier(
    { tierId: 'g1-ultra-tier', tierName: 'Google AI Ultra' },
    'ultra_5x'
  );
  assert.equal(ultraRefine.tierCode, 'ULTRA');
  assert.equal(ultraRefine.tierSpecKey, 'ultra_5x');
  assert.equal(ultraRefine.multiplier, 5);
  assert.equal(ultraRefine.tierSource, 'official_ultra_manual_multiplier');
  assert.equal(ultraRefine.tierLockedByOfficial, false);
  assert.equal(ultraRefine.ignoredManualOverride, null);

  const ultraRejectDowngrade = accountsMod.resolveAccountSubscriptionTier(
    { tierId: 'g1-ultra-tier', tierName: 'Google AI Ultra' },
    'pro'
  );
  assert.equal(ultraRejectDowngrade.tierCode, 'ULTRA');
  assert.equal(ultraRejectDowngrade.tierSpecKey, 'ultra');
  assert.equal(ultraRejectDowngrade.tierLockedByOfficial, true);
  assert.equal(ultraRejectDowngrade.ignoredManualOverride, 'pro');

  const noOfficial = accountsMod.resolveAccountSubscriptionTier(
    {
      quotaSnapshot: {
        pools: [
          { poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h' }, { windowKey: 'weekly' }] },
          { poolKey: 'shared_3p_pool', buckets: [{ windowKey: '5h' }, { windowKey: 'weekly' }] }
        ]
      }
    },
    'ultra_5x'
  );
  assert.equal(noOfficial.tierCode, 'ULTRA');
  assert.equal(noOfficial.tierSpecKey, 'ultra_5x');
  assert.equal(noOfficial.tierSource, 'manual_override');
  assert.equal(noOfficial.tierLockedByOfficial, false);
  assert.equal(noOfficial.bucketStructureHint.has5hWindow, true);
  assert.equal(noOfficial.bucketStructureHint.hasWeeklyWindow, true);
  assert.equal(noOfficial.bucketStructureHint.has3pAccess, true);
  assert.equal(noOfficial.bucketStructureHint.hintTierCode, 'PAID');
});

test('切片 1-2: 真实账本斜率倒推抗离群过滤、支持高精度 remainingFraction、多窗口 bucketDeltas 与免疫手选档位', () => {
  const scope = 'acct_ultra5x@example.com';
  const intervals = [
    {
      accountScopeKey: scope,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      deltaPp: -10,
      totalTokens: 15000000,
      costUsd: 4.5,
      isReliableContinuous: true,
      bucketDeltas: {
        '5h': { windowKey: '5h', startRemainingFraction: 1.0, endRemainingFraction: 0.9, deltaPp: -10 },
        weekly: { windowKey: 'weekly', startRemainingFraction: 1.0, endRemainingFraction: 0.975, deltaPp: -2.5 }
      }
    },
    {
      accountScopeKey: scope,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      deltaPp: -20,
      totalTokens: 30000000,
      costUsd: 9.0,
      isReliableContinuous: true,
      bucketDeltas: {
        '5h': { windowKey: '5h', startRemainingFraction: 0.9, endRemainingFraction: 0.7, deltaPp: -20 },
        weekly: { windowKey: 'weekly', startRemainingFraction: 0.975, endRemainingFraction: 0.925, deltaPp: -5.0 }
      }
    },
    {
      accountScopeKey: scope,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      deltaPp: -10,
      totalTokens: 15000000,
      costUsd: 4.5,
      isReliableContinuous: true,
      bucketDeltas: {
        '5h': { windowKey: '5h', startRemainingFraction: 0.7, endRemainingFraction: 0.6, deltaPp: -10 },
        weekly: { windowKey: 'weekly', startRemainingFraction: 0.925, endRemainingFraction: 0.90, deltaPp: -2.5 }
      }
    },
    {
      accountScopeKey: scope,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      deltaPp: -25,
      totalTokens: 50000,
      costUsd: 0.015,
      isReliableContinuous: true,
      bucketDeltas: {
        '5h': { windowKey: '5h', startRemainingFraction: 0.6, endRemainingFraction: 0.35, deltaPp: -25 },
        weekly: { windowKey: 'weekly', startRemainingFraction: 0.90, endRemainingFraction: 0.85, deltaPp: -5.0 }
      }
    }
  ];

  const est5h = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: scope,
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    remainingFraction: 0.6,
    quotaIntervals: intervals
  });
  assert.equal(est5h.source, 'history_interval');
  assert.equal(est5h.outlierCount, 1, '应识别并剔除 1 组极端离群区间');
  assert.equal(est5h.sampleCount, 3);
  assert.equal(est5h.confidence, 'high');
  assert.equal(est5h.estTotalTokens, 150000000);
  assert.equal(est5h.estRemainingTokens, 90000000);
  assert.equal(est5h.estTotalApiUsd, 45);
  assert.equal(est5h.estRemainingApiUsd, 27);

  const est7d = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: scope,
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    remainingFraction: 0.90,
    quotaIntervals: intervals
  });
  assert.equal(est7d.source, 'history_interval');
  assert.equal(est7d.outlierCount, 1);
  assert.equal(est7d.estTotalTokens, 600000000);
  assert.equal(est7d.estRemainingTokens, 540000000);

  const estPrecise = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: 'acct_precise',
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    remainingFraction: 0.975,
    remainingPct: 98,
    poolWindowUsage: { windowLedgerTokens: 10000000, windowCostUsd: 2.5 }
  });
  assert.equal(estPrecise.source, 'window_ledger');
  assert.equal(estPrecise.estTotalTokens, 400000000, '10M / 0.025 应严格为 400M，而非被整数 98% 误算为 500M');
  assert.equal(estPrecise.estRemainingTokens, 390000000);
  assert.equal(estPrecise.estTotalApiUsd, 100);
  assert.equal(estPrecise.estRemainingApiUsd, 97.5);
});

test('切片 1-3: AccountsManager.sanitizeAccountForView 联动锁定官方档位，且前端反推复用高精度 remainingFraction', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-tierlock-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'custom_plan_v1.json'), JSON.stringify({
      accounts: {
        'pro.user@example.com': { account: 'pro.user@example.com', planTierOverride: 'ultra_20x' }
      }
    }), 'utf8');

    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      pluginSettingsDir: tmpDir
    });
    mgr.addAccountWithCredential({
      email: 'pro.user@example.com',
      name: 'Pro User',
      accessToken: 'tok-a',
      refreshToken: 'ref-a'
    });
    mgr.syncActiveHostQuotaSnapshot({
      fetchedAtMs: Date.now(),
      userTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
      snapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          remainingFraction: 0.975,
          buckets: [
            { windowKey: '5h', remainingFraction: 0.9, resetAtMs: Date.now() + 3600 * 1000 },
            { windowKey: 'weekly', remainingFraction: 0.975, resetAtMs: Date.now() + 5 * 86400 * 1000 }
          ]
        }]
      }
    }, 'pro.user@example.com');

    const overview = mgr.getOverviewState();
    const acc = overview.accounts.find(a => a.email === 'pro.user@example.com');
    assert.ok(acc);
    assert.equal(acc.tierCode, 'PRO', '官方明确返回 PRO 时必须自动锁定，严禁被手选 ultra_20x 覆盖');
    assert.equal(acc.tierSpecKey, 'pro');
    assert.equal(acc.tierLockedByOfficial, true);
    assert.equal(acc.tierSource, 'official_api');
    assert.equal(acc.ignoredManualOverride, 'ultra_20x');

    const calIndex = contextSettingsUi.buildAccountsTokenCalibrationIndex([acc], {
      nowMs: Date.now(),
      accountUsageByScope: {
        [acc.accountScopeKey]: {
          totalApiCostUsd: 2.5,
          rolling7dApiCostUsd: 2.5,
          poolWindows: {
            'shared_gemini_main::weekly': {
              windowLedgerTokens: 10000000,
              windowCostUsd: 2.5
            }
          }
        }
      }
    });
    const weeklyBucket = acc.quotaSnapshot.pools[0].buckets.find(b => b.windowKey === 'weekly');
    const est = contextSettingsUi.resolveAccountBarTokenEstimate(
      acc,
      { barKey: 'gemini:7d', hasVal: true, pct: 98, isIncomplete: false, assumedReset: false },
      weeklyBucket,
      acc.quotaSnapshot.pools[0],
      calIndex,
      'zh-CN'
    );
    assert.equal(est.source, 'window_ledger');
    assert.equal(est.estTotalTokens, 400000000);
    assert.equal(est.estRemainingTokens, 390000000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
