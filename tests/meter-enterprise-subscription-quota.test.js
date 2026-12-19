'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const accountsMod = require('../lib/meter-accounts');

const ROOT_DIR = path.resolve(__dirname, '..');

test('企业与团队订阅识别：standard-tier / Team Standard 绝不误判为 Free，完整支持 Team Premium / Gemini Enterprise / PAYG', () => {
  // 1. meter-accounts.js normalizeSubscriptionTierInfo
  const normStd = accountsMod.normalizeSubscriptionTierInfo('standard-tier');
  assert.equal(normStd.tierCode, 'TEAM_STANDARD');
  assert.equal(normStd.tierName, 'Team Standard');

  const normTeamStd = accountsMod.normalizeSubscriptionTierInfo('Team Standard');
  assert.equal(normTeamStd.tierCode, 'TEAM_STANDARD');
  assert.equal(normTeamStd.tierName, 'Team Standard');

  const normTeamPrem = accountsMod.normalizeSubscriptionTierInfo('TEAMS_TIER_PREMIUM');
  assert.equal(normTeamPrem.tierCode, 'TEAM_PREMIUM');
  assert.equal(normTeamPrem.tierName, 'Team Premium');

  const normEnt = accountsMod.normalizeSubscriptionTierInfo('enterprise-tier');
  assert.equal(normEnt.tierCode, 'ENTERPRISE');
  assert.equal(normEnt.tierName, 'Gemini Enterprise');

  const normPayg = accountsMod.normalizeSubscriptionTierInfo('Workspace Pay-As-You-Go');
  assert.equal(normPayg.tierCode, 'PAYG');
  assert.equal(normPayg.tierName, 'Workspace Pay-As-You-Go');

  // Starter Quota 仍正确归为 Free
  const normStarter = accountsMod.normalizeSubscriptionTierInfo('Antigravity Starter Quota');
  assert.equal(normStarter.tierCode, 'FREE');

  // 2. resolveAccountSubscriptionTier 锁定官方企业档位
  const resolvedTeamPrem = accountsMod.resolveAccountSubscriptionTier({
    email: 'lead@company.com',
    tierId: 'teams_tier_premium',
    tierName: 'Team Premium'
  });
  assert.equal(resolvedTeamPrem.tierCode, 'TEAM_PREMIUM');
  assert.equal(resolvedTeamPrem.tierSpecKey, 'team_premium');
  assert.equal(resolvedTeamPrem.multiplier, 5);
  assert.equal(resolvedTeamPrem.tierLockedByOfficial, true);

  // 3. meter-core.js parseUserPlanStatus 与 resolveEffectivePlanStatus
  const parsedStd = core.parseUserPlanStatus({
    userStatus: {
      email: 'dev@corp.example.com',
      userTier: { id: 'standard-tier', name: 'Gemini Code Assist Standard' },
      planStatus: { planInfo: { teamsTier: 'TEAMS_TIER_STANDARD', planName: 'Team Standard' } }
    }
  });
  assert.equal(parsedStd.status, 'identified');
  assert.equal(parsedStd.tierKey, 'team');
  assert.equal(parsedStd.tierSpecKey, 'team_standard');
  assert.equal(parsedStd.tierName, 'Team Standard');
  assert.equal(parsedStd.multiplier, 1);
  assert.equal(parsedStd.officialPriceMonthly, 20);

  const parsedEnt = core.parseUserPlanStatus({
    userStatus: {
      email: 'arch@enterprise.example.com',
      userTier: { id: 'enterprise-tier', name: 'Gemini Enterprise' },
      planStatus: { planInfo: { teamsTier: 'TEAMS_TIER_ENTERPRISE', planName: 'Gemini Enterprise' } }
    }
  });
  assert.equal(parsedEnt.tierKey, 'enterprise');
  assert.equal(parsedEnt.tierSpecKey, 'enterprise');
  assert.equal(parsedEnt.tierName, 'Gemini Enterprise');
  assert.equal(parsedEnt.officialPriceMonthly, 45);

  const effEntJp = core.resolveEffectivePlanStatus(parsedEnt, { region: 'JP' }, { currentEmail: 'arch@enterprise.example.com' });
  assert.equal(effEntJp.tierSpecKey, 'enterprise');
  assert.equal(effEntJp.currency, 'JPY');
  assert.ok(effEntJp.actualPricePaid > 4000, 'Enterprise 参考月价可正常按订阅国家汇率换算以支持 ROI 计算');

  const parsedPayg = core.parseUserPlanStatus({
    userStatus: {
      email: 'billing@workspace.example.com',
      userTier: { id: 'workspace-payg', name: 'Workspace Pay-As-You-Go' }
    }
  });
  assert.equal(parsedPayg.tierKey, 'payg');
  assert.equal(parsedPayg.tierSpecKey, 'payg');
  assert.equal(parsedPayg.officialPriceMonthly, 0);
});

test('企业模型权限与多样化配额字段解析：allowedTiers 放行企业档位且 parseQuotaFraction 支持百分比与积分比值', () => {
  const entPlan = core.parseUserPlanStatus({
    userStatus: {
      email: 'ent@company.com',
      userTier: { id: 'enterprise-tier', name: 'Gemini Enterprise' }
    }
  });
  const availCarbon = core.classifyModelQuotaAvailability({
    modelId: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    allowedTiers: ['g1-ultra-tier', 'enterprise-tier']
  }, entPlan);
  assert.equal(availCarbon.noPermission, false);
  assert.equal(availCarbon.unavailable, false);

  // parseQuotaFraction 支持企业常见的 remainingPercentage / usedFraction / usedAmount+limit / availableCredits+totalCredits
  assert.equal(core.parseQuotaFraction({ remainingPercentage: '62.5' }).fraction, 0.625);
  assert.equal(core.parseQuotaFraction({ usedFraction: 0.25 }).fraction, 0.75);
  assert.equal(core.parseQuotaFraction({ usedAmount: '3000', limit: '10000' }).fraction, 0.7);
  assert.equal(core.parseQuotaFraction({ availableCredits: 40000, monthlyCredits: 50000 }).fraction, 0.8);
});

test('企业共享池无个人 5H/7D remainingFraction 时：快照状态为 fresh/available，并基于本机 7D 账本精确核算已用 Token 与 API 价值', () => {
  const nowMs = Date.parse('2026-12-19T12:00:00Z');
  const userStatusRes = {
    userStatus: {
      email: 'member@company.com',
      userTier: { id: 'standard-tier', name: 'Team Standard' },
      planStatus: { planInfo: { teamsTier: 'TEAMS_TIER_STANDARD', planName: 'Team Standard' } },
      cascadeModelConfigData: {
        clientModelConfigs: [
          { modelId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' }, quotaInfo: {} },
          { modelId: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M530' }, quotaInfo: {} },
          { modelId: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', modelOrAlias: { model: 'claude-sonnet-5-5' }, quotaInfo: {} }
        ]
      }
    }
  };
  // 官方 Workspace Team Plans 返回信息性 Gemini Teams Quota 分组且无个人 5h/weekly remainingFraction
  const quotaSummaryRes = {
    groups: [
      {
        groupId: 'gemini_teams_quota',
        displayName: 'Gemini Teams Quota',
        description: 'Shared team seat quota across Gemini and Antigravity',
        buckets: []
      }
    ]
  };

  const snap = core.buildModelQuotaSnapshot({
    userStatusRes,
    quotaSummaryRes,
    currentModel: 'Gemini 4 Neon (High)',
    fetchMeta: { fetchedAtMs: nowMs },
    nowMs
  });

  assert.equal(snap.syncState, 'fresh', '企业共享池快照应为 fresh 而非 unknown 或 incomplete');
  assert.equal(snap.activeStatus, 'available');
  assert.equal(snap.badge.text, '共享池');

  const gemPool = snap.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.ok(gemPool);
  assert.equal(gemPool.isEnterpriseShared, true);
  assert.equal(gemPool.status, 'available');
  assert.equal(gemPool.percentText, '共享池');

  const p3Pool = snap.pools.find(p => p.poolKey === 'shared_3p_pool');
  assert.ok(p3Pool);
  assert.equal(p3Pool.isEnterpriseShared, true);
  assert.equal(p3Pool.quotaModel, 'payg_usage', 'Team 套餐下的第三方模型按官方规则归为组织 PAYG 计费池');

  // 接入本机 7D 真实账本核算 Token 与 API 等效美元费用
  const applied = core.applyQuotaTokenEstimates(snap, {
    accountScopeKey: 'member@company.com',
    nowMs,
    historyLoaded: true,
    usageEvents: [
      {
        accountScopeKey: 'member@company.com',
        poolKey: 'shared_gemini_main',
        ts: nowMs - 2 * 3600 * 1000,
        inputTokens: 120000,
        cacheTokens: 1800000,
        outputTokens: 80000,
        totalTokens: 2000000
      },
      {
        accountScopeKey: 'member@company.com',
        poolKey: 'shared_3p_pool',
        ts: nowMs - 4 * 3600 * 1000,
        inputTokens: 50000,
        cacheTokens: 400000,
        outputTokens: 50000,
        totalTokens: 500000
      }
    ]
  });

  const estGem = applied.snapshot.pools.find(p => p.poolKey === 'shared_gemini_main').tokenEstimate;
  assert.ok(estGem);
  assert.equal(estGem.estSource, 'enterprise_shared');
  assert.equal(estGem.cycleTokensUsed, 2000000);
  assert.ok(estGem.cycleCostUsd > 0, '应计算出 Gemini 共享池本机 7D API 等效消耗金额');

  const est3p = applied.snapshot.pools.find(p => p.poolKey === 'shared_3p_pool').tokenEstimate;
  assert.ok(est3p);
  assert.equal(est3p.estSource, 'enterprise_payg');
  assert.equal(est3p.cycleTokensUsed, 500000);
  assert.ok(est3p.cycleCostUsd > 0, '应计算出第三方按量池本机 7D API 消耗金额');

  // estimateQuotaCapacityFromLedgerSamples 企业账本模式校验
  const capRes = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: 'member@company.com',
    poolKey: 'shared_gemini_main',
    remainingFraction: null,
    tierSpecKey: 'team_standard',
    poolWindowUsage: {
      windowLedgerTokens: 4850000,
      windowCostUsd: 12.64
    }
  });
  assert.equal(capRes.source, 'enterprise_shared');
  assert.equal(capRes.usedWindowTokens, 4850000);
  assert.equal(capRes.usedWindowApiUsd, 12.64);
});

test('企业订阅若宿主返回有效 promptCredits 上限与余额，自动合成精确组织积分池剩余比例', () => {
  const nowMs = Date.parse('2026-12-19T12:00:00Z');
  const snap = core.buildModelQuotaSnapshot({
    userStatusRes: {
      userStatus: {
        email: 'seat@enterprise.com',
        userTier: { id: 'enterprise-tier', name: 'Gemini Enterprise' },
        planStatus: {
          availablePromptCredits: 187500,
          planInfo: {
            planName: 'Gemini Enterprise',
            teamsTier: 'TEAMS_TIER_ENTERPRISE',
            monthlyPromptCredits: 250000
          }
        },
        cascadeModelConfigData: {
          clientModelConfigs: [
            { modelId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', quotaInfo: {} }
          ]
        }
      }
    },
    currentModel: 'Gemini 4 Neon (High)',
    fetchMeta: { fetchedAtMs: nowMs },
    nowMs
  });

  assert.equal(snap.syncState, 'fresh');
  assert.equal(snap.activeStatus, 'available');
  assert.equal(snap.badge.text, '75%');
  const gemPool = snap.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.equal(gemPool.remainingFraction, 0.75);
});

test('前端套餐视觉徽标与账号管理页 buildAccountQuotaBarsSpec 完整渲染企业共享池与 7D 账本额度', () => {
  const planRedesignSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'plan-page-redesign.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');

  const sandbox = { globalThis: {}, window: {}, console };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(planRedesignSrc, sandbox);

  const redesign = sandbox.AGPlanPageRedesign;
  assert.ok(redesign);

  const teamStdMeta = redesign.resolveAccountVisualTierMeta({
    email: 'dev@company.com',
    tierCode: 'TEAM_STANDARD',
    tierSpecKey: 'team_standard',
    tierName: 'Team Standard'
  }, null, core);
  assert.equal(teamStdMeta.specKey, 'team_standard');
  assert.equal(teamStdMeta.badgeLabel, 'TEAM');
  assert.equal(teamStdMeta.isPaid, true);

  const entMeta = redesign.resolveAccountVisualTierMeta({
    email: 'cto@company.com',
    tierId: 'enterprise-tier',
    tierName: 'Gemini Enterprise'
  }, null, core);
  assert.equal(entMeta.specKey, 'enterprise');
  assert.equal(entMeta.badgeLabel, 'ENTERPRISE');
  assert.equal(entMeta.isPaid, true);

  // 加载 context-settings-ui 验证企业账号不会返回空 bars（不会误显示“暂未同步配额快照”）
  const settingsHelper = vm.runInNewContext(`${settingsUiSrc}\n;({ buildAccountQuotaBarsSpec });`, {
    globalThis: { __AGContextMeterCore: core },
    t: (k) => k,
    console
  });
  const nowMs = Date.parse('2026-12-19T12:00:00Z');
  const entSnap = core.buildModelQuotaSnapshot({
    userStatusRes: {
      userStatus: {
        email: 'dev@company.com',
        userTier: { id: 'standard-tier', name: 'Team Standard' },
        cascadeModelConfigData: {
          clientModelConfigs: [
            { modelId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', quotaInfo: {} },
            { modelId: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', quotaInfo: {} }
          ]
        }
      }
    },
    fetchMeta: { fetchedAtMs: nowMs },
    nowMs
  });

  const usageByScope = {
    'dev@company.com': {
      rolling7dApiCostUsd: 24.8,
      totalApiCostUsd: 96.5,
      poolWindows: {
        'shared_gemini_main::weekly': { windowLedgerTokens: 12500000, windowCostUsd: 18.6 },
        'shared_3p_pool::weekly': { windowLedgerTokens: 1400000, windowCostUsd: 6.2 }
      }
    }
  };

  const bars = settingsHelper.buildAccountQuotaBarsSpec(
    {
      email: 'dev@company.com',
      accountScopeKey: 'dev@company.com',
      isActive: true,
      tierCode: 'TEAM_STANDARD',
      tierSpecKey: 'team_standard',
      tierName: 'Team Standard',
      quotaSnapshot: entSnap,
      lastQuotaUpdatedAtMs: nowMs
    },
    {},
    {
      nowMs,
      lang: 'zh-CN',
      calIndex: { usageByScope, byAccount: new Map() }
    }
  );

  assert.equal(bars.length, 2, '应为 Gemini 共享池与 Claude/GPT 按量池生成 2 条企业配额胶囊');
  assert.equal(bars[0].isEnterpriseShared, true);
  assert.equal(bars[0].displayText, '共享池');
  assert.match(bars[0].tokenEst.text, /7D 已用 12\.5M/);
  assert.match(bars[0].tokenEst.text, /18\.6/);

  assert.equal(bars[1].isEnterpriseShared, true);
  assert.equal(bars[1].displayText, 'PAYG');
  assert.match(bars[1].tokenEst.text, /7D 计费 1\.40?M/);
  assert.match(bars[1].tokenEst.text, /6\.20?/);
});
