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
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const {
  buildAccountScopeKey,
  fetchAccountQuotaViaCloudCode,
  resolveAccountSubscriptionTier
} = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 16-1: fetchAccountQuotaViaCloudCode 完整兼容 CloudCode snake_case 载荷与 5x/20x 数值倍率，绝不退化误判为 FREE', async () => {
  const makeMockFetch = (loadPayload) => async (url, init) => {
    const u = String(url || '');
    if (u.includes(':loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(loadPayload)
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      const bodyObj = JSON.parse(String(init?.body || '{}'));
      assert.equal(bodyObj.project, loadPayload.cloudaicompanion_project?.id || loadPayload.cloudaicompanion_project);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          agent_model_sorts: [
            { groups: [{ model_ids: ['gemini-4-neon', 'claude-opus-5-5'] }] }
          ],
          models: {
            'gemini-4-neon': {
              display_name: 'Gemini 4 Neon',
              model: 'gemini-4-neon',
              quota_info: { remainingFraction: 0.85, resetTime: '2026-12-15T00:00:00Z' }
            },
            'claude-opus-5-5': {
              display_name: 'Claude Opus 5.5',
              model: 'claude-opus-5-5',
              quota_info: { remainingFraction: 0.72, resetTime: '2026-12-15T00:00:00Z' }
            },
            'internal-debug-model': {
              display_name: 'Internal Debug',
              is_internal: true,
              quota_info: { remainingFraction: 1 }
            }
          }
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            {
              display_name: 'Gemini',
              windows: [
                { duration: '5h', remainingFraction: 0.85, resetTime: '2026-12-15T00:00:00Z' },
                { duration: '7d', remainingFraction: 0.90, resetTime: '2026-12-20T00:00:00Z' }
              ]
            },
            {
              display_name: 'Claude / 3P',
              windows: [
                { duration: '5h', remainingFraction: 0.72, resetTime: '2026-12-15T00:00:00Z' }
              ]
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => '{}' };
  };

  const res20x = await fetchAccountQuotaViaCloudCode('mock-token-20x', {
    fetch: makeMockFetch({
      cloudaicompanion_project: { id: 'proj-snake-20x' },
      paid_tier: {
        id: 'g1-ultra-tier',
        display_name: 'Google AI Ultra',
        quota_multiplier: 20
      },
      allowed_tiers: [{ id: 'free-tier', is_default: true }]
    }),
    baseUrl: 'https://daily-cloudcode-pa.googleapis.com'
  });

  assert.equal(res20x.projectId, 'proj-snake-20x');
  assert.equal(res20x.tierCode, 'ULTRA');
  assert.equal(res20x.tierName, 'Google AI Ultra 20x');
  assert.match(String(res20x.tierId || ''), /20x/i);
  const pools20x = res20x.snapshot?.pools || [];
  const allModels20x = pools20x.flatMap((p) => Array.isArray(p.models) ? p.models : []);
  const allModelIds20x = allModels20x.flatMap((m) => (Array.isArray(m.modelIds) && m.modelIds.length ? m.modelIds : [m.modelId]).filter(Boolean));
  const uniqueModelIds20x = Array.from(new Set(allModelIds20x));
  assert.equal(uniqueModelIds20x.length, allModelIds20x.length, '各池挂载的 modelId 应全局唯一无重复');
  assert.ok(
    !allModels20x.some((m) => [
      m.modelId,
      m.label,
      m.productKey,
      m.productLabel,
      ...(Array.isArray(m.modelIds) ? m.modelIds : []),
      ...(Array.isArray(m.aliases) ? m.aliases : [])
    ].join(' ').toLowerCase().includes('internal')),
    'is_internal 模型应被彻底过滤'
  );
  assert.ok(
    !(res20x.snapshot?.availableModels || []).some((name) => String(name || '').toLowerCase().includes('internal')),
    'availableModels 中不得泄露 is_internal 模型'
  );
  assert.deepEqual(
    uniqueModelIds20x.filter((id) => id !== 'gemini-pro-orchestrator-neon'),
    ['gemini-4-neon', 'claude-opus-5-5'],
    '应仅保留服务端支持的 2 个非内部核心模型'
  );
  assert.ok(
    uniqueModelIds20x.includes('gemini-pro-orchestrator-neon'),
    '拥有 Neon 权限且下发 agent_model_sorts 时应按客户端契约自动合成 Orchestrator (Neon)'
  );
  const gemPool20x = pools20x.find((p) => p.poolKey === 'shared_gemini_main');
  const pool3p20x = pools20x.find((p) => p.poolKey === 'shared_3p_pool');
  assert.ok(gemPool20x && gemPool20x.remainingFraction === 0.85, 'snake_case quota_info 应准确映射剩余比例');
  assert.ok(pool3p20x && pool3p20x.remainingFraction === 0.72, 'snake_case quota_info 应准确映射 3P 池剩余比例');
  const resolved20x = resolveAccountSubscriptionTier({
    quotaSnapshot: {
      ...res20x.snapshot,
      tierCode: res20x.tierCode,
      tierName: res20x.tierName,
      rawTier: res20x.tierId
    }
  });
  assert.equal(resolved20x.tierCode, 'ULTRA');
  assert.equal(resolved20x.tierName, 'Google AI Ultra 20x');
  assert.equal(resolved20x.tierLockedByOfficial, true);

  const res5x = await fetchAccountQuotaViaCloudCode('mock-token-5x', {
    fetch: makeMockFetch({
      cloudaicompanion_project: 'proj-snake-5x',
      allowed_tiers: [
        { id: 'free-tier', is_default: true },
        { id: 'google-ai-ultra', display_name: 'Google AI Ultra', is_active: true, tier_multiplier: 5 }
      ]
    }),
    baseUrl: 'https://daily-cloudcode-pa.googleapis.com'
  });

  assert.equal(res5x.projectId, 'proj-snake-5x');
  assert.equal(res5x.tierCode, 'ULTRA');
  assert.equal(res5x.tierName, 'Google AI Ultra 5x');
  const resolved5x = resolveAccountSubscriptionTier({
    quotaSnapshot: {
      ...res5x.snapshot,
      tierCode: res5x.tierCode,
      tierName: res5x.tierName,
      rawTier: res5x.tierId
    }
  });
  assert.equal(resolved5x.tierCode, 'ULTRA');
  assert.equal(resolved5x.tierName, 'Google AI Ultra 5x');
  assert.equal(resolved5x.tierLockedByOfficial, true);
});

test('Round 16-2: collectTokenHistoryAsync 全链路写缓存日汇总、全站参考/混合成本与账号+未归属守恒', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-daily-cw-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const scopeKey = buildAccountScopeKey('daily-cw-acct@example.com');
    const now = new Date();
    const todayKey = collector.formatLocalDateKey(now);
    const nowMs = now.getTime();
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');

    const calls = {
      desk_acct_cw: {
        callId: 'desk_acct_cw',
        responseId: 'desk_acct_cw',
        cascadeId: 'cas-desk-acct',
        stepIndex: 1,
        source: 'desktop',
        accountScopeKey: scopeKey,
        accountAttributionConfidence: 'verified_session_window',
        model: 'claude-opus-5-5',
        modelLabel: 'Claude Opus 5.5',
        inputTokens: 20_000,
        cacheCreationInputTokens: 80_000,
        cacheReadTokens: 100_000,
        outputTokens: 10_000,
        totalTokens: 210_000,
        date: todayKey,
        timestampMs: nowMs - 30_000,
        isPriced: true,
        costUSD: 2.15
      },
      cli_acct_cw: {
        callId: 'cli_acct_cw',
        responseId: 'cli_acct_cw',
        cascadeId: 'cas-cli-acct',
        stepIndex: 1,
        source: 'cli',
        accountScopeKey: scopeKey,
        accountAttributionConfidence: 'verified_session_window',
        model: 'claude-sonnet-5-5',
        modelLabel: 'Claude Sonnet 5.5',
        inputTokens: 10_000,
        cache_creation_tokens: 40_000,
        cacheReadTokens: 50_000,
        outputTokens: 5_000,
        totalTokens: 105_000,
        date: todayKey,
        timestampMs: nowMs - 20_000,
        isPriced: true,
        costUSD: 0.45
      },
      desk_unattr_cw: {
        callId: 'desk_unattr_cw',
        responseId: 'desk_unattr_cw',
        cascadeId: 'cas-desk-unattr',
        stepIndex: 1,
        source: 'desktop',
        model: 'unknown-unpriced-model-x',
        modelLabel: 'Unknown Model X',
        inputTokens: 5_000,
        cacheCreationInputTokens: 30_000,
        cacheReadTokens: 15_000,
        outputTokens: 2_000,
        totalTokens: 52_000,
        date: todayKey,
        timestampMs: nowMs - 10_000,
        isPriced: false,
        costUSD: 0
      }
    };

    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: now.toISOString(),
      calls
    }).ok, true);

    const hist = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      homeDir: tmpDir,
      now
    });

    assert.equal(hist.dailyMap[todayKey]?.cacheWrite, 150_000);
    assert.equal(hist.dailyMapBySource.desktop[todayKey]?.cacheWrite, 110_000);
    assert.equal(hist.dailyMapBySource.cli[todayKey]?.cacheWrite, 40_000);
    assert.equal(hist.summary.totalCacheCreationTokens, 150_000);
    assert.equal(hist.summary.currentMonthCacheCreation, 150_000);

    assert.equal(hist.summary.cacheReadStats.cacheReadPct, 47.1);
    assert.equal(hist.crossSessionInsights.dailyInsights[todayKey]?.cacheWrite, 150_000);
    assert.equal(hist.crossSessionInsights.dailyInsights[todayKey]?.cacheReadPct, 47.1);

    const acctRec = hist.usageByAccount[scopeKey];
    const unattrRec = hist.unattributedUsage;
    assert.ok(acctRec, '应生成已归属账号明细');
    assert.equal(acctRec.totalCacheCreationTokens, 120_000);
    assert.equal(acctRec.dailyMap[todayKey]?.cacheWrite, 120_000);
    assert.equal(unattrRec.totalCacheCreationTokens, 30_000);
    assert.equal(unattrRec.currentMonthCacheCreation, 30_000);
    assert.equal(unattrRec.dailyMap[todayKey]?.cacheWrite, 30_000);
    assert.equal(unattrRec.cacheReadStats.cacheReadPct, 30);

    assert.equal(hist.crossSessionInsights.dailyByAccount[scopeKey]?.[todayKey]?.cacheWrite, 120_000);
    assert.equal(hist.crossSessionInsights.dailyByAccount.unattributed?.[todayKey]?.cacheWrite, 30_000);

    const hybrid = hist.referenceCost?.hybrid;
    assert.ok(hybrid && hybrid.hybrid, '应返回有效 hybrid 参考成本');
    assert.equal(hybrid.cacheWriteTokens, 150_000, '全站参考成本应携带完整 150k 写缓存');
    assert.equal(hybrid.hybrid.residualTokensBreakdown?.cacheWrite, 30_000, 'hybrid 残差写缓存应恰好等于未计价的 30,000 tokens');
    assert.ok(hybrid.hybrid.residualTokensBreakdown?.cacheWriteCostUSD > 0, '未计价写缓存残差应产生正参考成本');
    assert.ok(hist.costEstimate.pricedCostUSD > 0, '已计价调用应产生正 API 价值');
    assert.ok(
      Math.abs(hybrid.hybrid.combinedTotalUSD - (hist.costEstimate.pricedCostUSD + hybrid.hybrid.unpricedResidualCostUSD)) < 0.001,
      'hybrid 总成本应精确等于已计价精确成本与未计价残差成本之和'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 16-3: meter-core 缓存命中率统计完整兼容 snake_case 写缓存与 dailyMap cacheWrite', () => {
  const stats = core.summarizeCacheReadStats([
    {
      inputTokens: 10_000,
      cache_creation_input_tokens: 40_000,
      cacheReadTokens: 50_000,
      outputTokens: 5_000
    }
  ]);
  assert.equal(stats.cacheReadPct, 50);
  assert.equal(stats.totalUncachedInput, 50_000);
  assert.equal(stats.totalCacheRead, 50_000);

  const dailyStats = core.summarizeDailyMapCacheStats({
    '2026-12-14': { input: 20_000, cacheWrite: 80_000, cache: 100_000, output: 10_000, total: 210_000 }
  });
  assert.equal(dailyStats.cacheReadPct, 50);
  assert.equal(dailyStats.totalUncachedInput, 100_000);
  assert.equal(dailyStats.totalCacheRead, 100_000);
});
