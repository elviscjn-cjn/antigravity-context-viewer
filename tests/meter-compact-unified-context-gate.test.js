'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const metricsSpec = require('../lib/meter-metrics-spec.js');
const kernelXray = require('../src/renderer/kernel-xray.js');
const compactMod = require('../src/renderer/compact-right-pane.js');

test('1. cross-session switch: unmatched sessionTimeline does not leak streaming, calls, or 91% cache hit into idle session-B', () => {
  const nowMs = 1_770_000_000_000;
  const sessionATimeline = {
    cascadeId: 'session-A',
    isLiveStreaming: true,
    cacheSummary: {
      hitRatePct: 91,
      evaluatedRequestCount: 5,
      cacheHitRequestCount: 5
    },
    calls: [
      {
        id: 'call-a-1',
        turnIndex: 1,
        status: 'streaming',
        isStreaming: true,
        inputTokens: 4_000,
        cacheReadTokens: 45_000,
        cacheWriteTokens: 500,
        completedAtMs: nowMs - 5_000
      }
    ]
  };

  const input = {
    lang: 'en',
    sessionId: 'session-B',
    nowMs,
    latest: {
      actual: 42_000,
      budget: 200_000,
      model: 'claude-sonnet-4-5',
      cacheReadTokens: 12_000,
      completedAtMs: nowMs - 30_000
    },
    sessionTimeline: sessionATimeline
  };

  const unified = compactMod.resolveUnifiedSessionContext(input);
  assert.equal(unified.timelineMatched, false);
  assert.equal(unified.matchedTimeline, null);

  const model = compactMod.buildCompactContextModel(input);
  assert.ok(metricsSpec && typeof metricsSpec.computeDualCacheMetrics === 'function');
  assert.ok(kernelXray && typeof kernelXray.buildKernelXraySnapshot === 'function');
  assert.equal(model.cacheMetrics?.session?.hasData, false);
  assert.equal(model.cacheWarmth?._input?.isStreaming, false);
  assert.equal(model.cacheWarmth?.active, true);
  assert.equal(model.kernelXray?.isRunning, false);
});

test('2. post-compaction: stale pre-compaction dbContext rule is excluded from kernelXray.injections', () => {
  const nowMs = 1_770_000_000_000;
  const staleDbContext = {
    usedTokens: 185_000,
    maxTokens: 200_000,
    groups: [
      {
        key: 'rules',
        name: 'Rules',
        tokens: 25_000,
        items: [
          {
            category: 'rules',
            name: 'STALE_PRE_COMPACT_RULE.md',
            tokens: 25_000
          }
        ]
      }
    ]
  };

  const input = {
    lang: 'en',
    sessionId: 'session-C',
    nowMs,
    latest: {
      compacted: true,
      actual: null,
      postCompactEstimate: 32_000,
      budget: 200_000,
      model: 'claude-sonnet-4-5'
    },
    dbContext: staleDbContext,
    sessionTimeline: {
      cascadeId: 'session-C',
      isLiveStreaming: false,
      contextFromDb: staleDbContext,
      calls: []
    }
  };

  const unified = compactMod.resolveUnifiedSessionContext(input);
  assert.equal(unified.isPostCompactEstimate, true);
  assert.equal(unified.dbContextIsStalePreCompact, true);
  assert.equal(unified.dbContext, null);

  const model = compactMod.buildCompactContextModel(input);
  assert.equal(model.usedTokens, 32_000);
  assert.equal(model.kernelXray?.injections?.totalTokens, 0);
  const labels = (model.kernelXray?.injections?.items || []).map((it) => it.label);
  assert.equal(labels.includes('STALE_PRE_COMPACT_RULE.md'), false);
});

test('3. matched-session happy path: matching sessionTimeline and fresh dbContext preserve live status, dual cache metrics, and Kernel X-Ray injections', () => {
  const nowMs = 1_770_000_000_000;
  const freshDbContext = {
    usedTokens: 48_000,
    maxTokens: 200_000,
    groups: [
      {
        key: 'rules',
        name: 'Rules',
        tokens: 6_000,
        items: [
          {
            category: 'rules',
            name: 'AGENTS.md',
            tokens: 6_000
          }
        ]
      }
    ]
  };

  const matchedTimeline = {
    cascadeId: 'session-D',
    isLiveStreaming: true,
    cacheSummary: {
      hitRatePct: 84,
      evaluatedRequestCount: 4,
      cacheHitRequestCount: 4
    },
    calls: [
      {
        id: 'call-d-1',
        turnIndex: 1,
        isStreaming: false,
        inputTokens: 5_000,
        cacheReadTokens: 35_000,
        cacheWriteTokens: 0,
        completedAtMs: nowMs - 15_000
      },
      {
        id: 'call-d-2',
        turnIndex: 2,
        status: 'streaming',
        isStreaming: true,
        inputTokens: 2_000,
        cacheReadTokens: 40_000,
        cacheWriteTokens: 0
      }
    ]
  };

  const input = {
    lang: 'en',
    sessionId: 'session-D',
    nowMs,
    latest: {
      actual: 48_000,
      budget: 200_000,
      model: 'claude-sonnet-4-5'
    },
    dbContext: freshDbContext,
    sessionTimeline: matchedTimeline
  };

  const unified = compactMod.resolveUnifiedSessionContext(input);
  assert.equal(unified.timelineMatched, true);
  assert.equal(unified.matchedTimeline, matchedTimeline);
  assert.equal(unified.dbContextIsStalePreCompact, false);
  assert.equal(unified.dbContext, freshDbContext);

  const model = compactMod.buildCompactContextModel(input);
  assert.equal(model.cacheWarmth?._input?.isStreaming, true);
  assert.equal(model.cacheMetrics?.session?.hasData, true);
  assert.ok(model.cacheMetrics.session.hitPct > 80);
  assert.equal(model.kernelXray?.isRunning, true);
  assert.ok((model.kernelXray?.injections?.totalTokens || 0) >= 6_000);
});

test('4. explicit caller overrides are preserved without falling back to an unmatched timeline', () => {
  const nowMs = 1_770_000_000_000;
  const unmatchedTimeline = {
    cascadeId: 'session-OTHER',
    isLiveStreaming: false,
    cacheSummary: {
      hitRatePct: 99,
      evaluatedRequestCount: 10,
      cacheHitRequestCount: 10
    },
    calls: [
      {
        id: 'other-call',
        isStreaming: false,
        inputTokens: 100,
        cacheReadTokens: 99_900,
        completedAtMs: nowMs - 2_000
      }
    ]
  };

  const directCalls = [
    {
      id: 'direct-call-1',
      isStreaming: false,
      inputTokens: 5_000,
      cacheReadTokens: 5_000,
      completedAtMs: nowMs - 20_000
    }
  ];

  const model = compactMod.buildCompactContextModel({
    lang: 'en',
    sessionId: 'session-ACTIVE',
    nowMs,
    isStreaming: true,
    calls: directCalls,
    cacheSummary: {
      hitRatePct: 50,
      evaluatedRequestCount: 1,
      cacheHitRequestCount: 1
    },
    latest: {
      actual: 40_000,
      budget: 200_000,
      model: 'claude-sonnet-4-5'
    },
    sessionTimeline: unmatchedTimeline
  });

  assert.equal(model.cacheWarmth?._input?.isStreaming, true);
  assert.equal(model.kernelXray?.isRunning, true);
  assert.equal(model.cacheMetrics?.session?.hasData, true);
  assert.equal(model.cacheMetrics?.session?.hitPct, 50);
});
