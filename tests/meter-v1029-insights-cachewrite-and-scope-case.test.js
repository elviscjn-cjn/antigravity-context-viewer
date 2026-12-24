'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const insightsMod = require('../src/renderer/insights-and-views');

test('切片14-1: resolveUnifiedLedgerSnapshot 跨大小写账号/CLI源对齐且写缓存贯通 cacheHitPct 分母', () => {
  const upperScope = 'ACCT_ALPHA_001';
  const lowerScope = 'acct_alpha_001';
  const payload = {
    accounts: [
      { email: 'Alpha@Example.com', accountScopeKey: upperScope, isActive: true }
    ],
    dailyMap: {
      '2026-12-14': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000, total: 210000, steps: 2 }
    },
    usageByAccount: {
      [upperScope]: {
        dailyMapBySource: {
          all: {
            '2026-12-14': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000, total: 210000, steps: 2 }
          },
          cli: {
            '2026-12-14': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000, total: 210000, steps: 2 }
          }
        },
        dailyModelMapBySource: {
          all: {
            'claude-opus-5-5': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000 }
          },
          cli: {
            'claude-opus-5-5': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000 }
          }
        }
      }
    },
    crossSessionInsights: {
      dailyByAccount: {
        [lowerScope]: {
          '2026-12-14': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000, tokens: 210000, calls: 2, costUSD: 1.5 }
        }
      },
      sessionArchives: [
        {
          cascadeId: 'sess-upper-cli',
          title: 'CLI 重度写缓存会话',
          date: '2026-12-14',
          source: 'CLI',
          accountScopeKeys: [upperScope],
          totalTokens: 210000,
          inputTokens: 20000,
          cacheCreationTokens: 80000,
          cacheReadTokens: 100000,
          outputTokens: 10000,
          costUSD: 1.5
        }
      ]
    }
  };

  const snap = insightsMod.resolveUnifiedLedgerSnapshot(
    { tokenData: payload, accountState: { accounts: payload.accounts } },
    { accountScope: lowerScope, source: 'cli', dateRange: 'all', todayStr: '2026-12-14' }
  );

  assert.equal(snap.accountScopeKeys.length, 1);
  assert.equal(snap.account?.email, 'Alpha@Example.com');
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].cascadeId, 'sess-upper-cli');
  assert.equal(snap.summary.cacheWriteTokens, 80000);
  assert.equal(snap.summary.cacheHitPct, 50);
  assert.equal(snap.allDailyMap['2026-12-14'].cacheWrite, 80000);

  const snapFromLogs = insightsMod.resolveUnifiedLedgerSnapshot(
    {
      tokenData: {
        dailyMap: {},
        recentRequestLogs: [
          {
            cascadeId: 'log-sess-1',
            source: 'CLI',
            date: '2026-12-14',
            timestamp: Date.parse('2026-12-14T10:00:00Z'),
            inputTokens: 20000,
            cache_creation_tokens: 80000,
            cacheReadTokens: 100000,
            outputTokens: 10000
          }
        ]
      }
    },
    { source: 'cli', dateRange: 'all', todayStr: '2026-12-14' }
  );
  assert.equal(snapFromLogs.sessions.length, 1);
  assert.equal(snapFromLogs.sessions[0].source, 'cli');
  assert.equal(snapFromLogs.sessions[0].cacheWriteTokens, 80000);
  assert.equal(snapFromLogs.sessions[0].totalTokens, 210000);
  assert.equal(snapFromLogs.sessions[0].cacheReadPct, 50);
});

test('切片14-2: computeCacheOverviewMetrics 与 computeProfileHomeMetrics 写缓存分母/防null归零/精确节省', () => {
  const ledger = {
    todayStr: '2026-12-14',
    allDailyMap: {
      '2026-12-14': { total: 210000, input: 20000, cacheWrite: 80000, cache: 100000, output: 10000 }
    },
    dailyModelMap: {
      '2026-12-14': {
        'claude-opus-5-5': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000 }
      }
    },
    liveLatest: {
      cacheHitPct: null
    },
    sessions: [
      { cascadeId: 's1', date: '2026-12-14', modelLabel: 'claude-opus-5-5', cacheReadPct: 62.5, totalTokens: 210000 }
    ],
    costEstimate: {
      cacheSavingsUSD: 4.5
    },
    referenceCost: {
      matchedTier: { inputPerMillion: 5.0, cacheReadPerMillion: null }
    },
    summary: {
      totalTokens: 210000,
      inputTokens: 20000,
      cacheWriteTokens: 80000,
      cacheReadTokens: 100000,
      outputTokens: 10000,
      cacheHitPct: 50
    }
  };

  const cache = insightsMod.computeCacheOverviewMetrics(ledger);
  assert.equal(cache.totalCacheWrite, 80000);
  assert.equal(cache.totalInput, 200000);
  assert.equal(cache.globalHitPct, 50);
  assert.equal(cache.cacheSharePct, 50);
  assert.equal(cache.uncachedSharePct, 50);
  assert.equal(cache.sessionHitPct, 62.5);
  assert.equal(cache.savedUsd, 4.5);
  assert.equal(cache.byModel.length, 1);
  assert.equal(cache.byModel[0].cacheWrite, 80000);
  assert.equal(cache.byModel[0].hitPct, 50);
  assert.equal(cache.byModel[0].total, 210000);

  const fallbackCache = insightsMod.computeCacheOverviewMetrics({
    ...ledger,
    costEstimate: null,
    liveLatest: { cacheHitPct: '' },
    sessions: [{ cacheReadPct: false }]
  });
  assert.equal(fallbackCache.sessionHitPct, null);
  assert.ok(Math.abs(fallbackCache.savedUsd - 0.45) < 1e-6, `expected 0.45, got ${fallbackCache.savedUsd}`);

  const home = insightsMod.computeProfileHomeMetrics(ledger);
  assert.equal(home.topModel.tokens, 210000);
});

test('切片14-3: createContextInsightsPageController.filterSessions 大小写无关过滤 accountScopeKey 与 accountScopeKeys', () => {
  const ctrl = insightsMod.createContextInsightsPageController({});
  ctrl.setFilters({ accountScope: 'acct_case_test' });
  const res = ctrl.filterSessions([
    { sessionId: 's1', accountScopeKey: 'ACCT_CASE_TEST' },
    { sessionId: 's2', accountScopeKeys: ['acct_other', 'Acct_Case_Test'] },
    { sessionId: 's3', accountScopeKey: 'acct_other' }
  ]);
  assert.deepEqual(res.map((s) => s.sessionId), ['s1', 's2']);
});
