'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  collectSpeedLedgerRecords,
  filterAndBuildModelPool,
  computeModelStats,
  safeStatObj,
  safeWeightedStatObj
} = require('../src/renderer/model-speed-compare');

test('Case 1: mixed hot call and 100-call cold bucket preserves bucket weights and meta counts', () => {
  const hotRecord = {
    callId: 'hot-call-1',
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-12-20',
    timestamp: Date.parse('2026-12-20T10:00:00Z'),
    durationSec: 10.0,
    ttftSec: 5.0,
    streamingSec: 5.0,
    tps: 20,
    streamingTps: 20,
    inputTokens: 1000,
    outputTokens: 100,
    thinkingTokens: 80,
    responseTokens: 20
  };

  const coldBucket = {
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-11-15',
    accountScopeKey: 'unattributed',
    count: 100,
    durationCount: 100,
    durationSecSum: 100 * 3.0,
    ttftCount: 100,
    ttftSecSum: 100 * 1.0,
    streamingCount: 100,
    streamingSecSum: 100 * 2.0,
    tpsCount: 100,
    tpsSum: 100 * 100,
    streamingTpsCount: 100,
    streamingTpsSum: 100 * 100,
    inputTokens: 100 * 1000,
    outputTokens: 100 * 200,
    thinkingTokens: 100 * 20,
    responseTokens: 100 * 180,
    totalTokens: 100 * 1200
  };

  const collected = collectSpeedLedgerRecords({
    speedRecords: [hotRecord],
    speedAggregateBuckets: [coldBucket]
  });

  const pool = filterAndBuildModelPool(collected, {
    dateRange: 'all',
    todayStr: '2026-12-24'
  });

  assert.equal(pool.meta.localRecordsTotal, 101);
  assert.equal(pool.meta.filteredRecords, 101);
  assert.equal(pool.meta.validSpeedSamples, 101);
  assert.ok(pool.meta.validSpeedSamples <= pool.meta.filteredRecords);
  assert.equal(pool.models.length, 1);

  const model = pool.models[0];
  const stats = computeModelStats(model, 'streaming');

  assert.equal(stats.tps.n, 101);
  assert.equal(stats.speedN, 101);
  assert.equal(stats.ttft.n, 101);
  assert.equal(stats.ttftN, 101);
  assert.equal(stats.pairedN, 101);
  assert.equal(stats.displayN, 101);
  assert.equal(stats.durationSec.n, 101);
  assert.equal(stats.genSec.n, 101);
  assert.equal(stats.outputTokens.n, 101);

  const expectedTpsMean = (20 + 100 * 100) / 101;
  const expectedTtftMean = (5.0 + 100 * 1.0) / 101;
  assert.ok(Math.abs(stats.tps.mean - expectedTpsMean) < 0.01, `expected tps.mean ~${expectedTpsMean}, got ${stats.tps.mean}`);
  assert.ok(Math.abs(stats.tps.mean - 99.21) < 0.1, `expected tps.mean within 0.1 of 99.21, got ${stats.tps.mean}`);
  assert.ok(Math.abs(stats.ttft.mean - expectedTtftMean) < 0.01, `expected ttft.mean ~${expectedTtftMean}, got ${stats.ttft.mean}`);
  assert.ok(Math.abs(stats.ttft.mean - 1.04) < 0.02, `expected ttft.mean within 0.02 of 1.04, got ${stats.ttft.mean}`);

  // Weighted thinking ratio: (80 + 100*20) / (100 + 100*200) = 2080 / 20100 ~= 10%
  assert.equal(stats.thinkRatioPct, 10);

  // Also check e2e mode uses tpsCount
  const statsE2e = computeModelStats(model, 'e2e');
  assert.equal(statsE2e.tps.n, 101);
  assert.ok(Math.abs(statsE2e.tps.mean - 99.21) < 0.1);
});

test('Case 2: cold-only pool with unequal buckets weights by per-metric observation counts', () => {
  const largeBucket = {
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-11-10',
    accountScopeKey: 'unattributed',
    count: 100,
    durationCount: 100,
    durationSecSum: 100 * 3.0,
    ttftCount: 100,
    ttftSecSum: 100 * 1.0,
    streamingCount: 100,
    streamingSecSum: 100 * 2.0,
    tpsCount: 100,
    tpsSum: 100 * 100,
    streamingTpsCount: 100,
    streamingTpsSum: 100 * 100,
    inputTokens: 100 * 1000,
    outputTokens: 100 * 200,
    thinkingTokens: 0,
    responseTokens: 100 * 200,
    totalTokens: 100 * 1200
  };

  const smallBucket = {
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-11-11',
    accountScopeKey: 'unattributed',
    count: 1,
    durationCount: 1,
    durationSecSum: 10.0,
    ttftCount: 1,
    ttftSecSum: 5.0,
    streamingCount: 1,
    streamingSecSum: 5.0,
    tpsCount: 1,
    tpsSum: 20,
    streamingTpsCount: 1,
    streamingTpsSum: 20,
    inputTokens: 1000,
    outputTokens: 100,
    thinkingTokens: 0,
    responseTokens: 100,
    totalTokens: 1100
  };

  const collected = collectSpeedLedgerRecords({
    speedRecords: [],
    speedAggregateBuckets: [largeBucket, smallBucket]
  });

  const pool = filterAndBuildModelPool(collected, {
    dateRange: 'all',
    todayStr: '2026-12-24'
  });

  assert.equal(pool.meta.localRecordsTotal, 101);
  assert.equal(pool.meta.filteredRecords, 101);
  assert.equal(pool.meta.validSpeedSamples, 101);

  const stats = computeModelStats(pool.models[0], 'streaming');
  assert.equal(stats.tps.n, 101);
  assert.equal(stats.ttft.n, 101);
  assert.ok(Math.abs(stats.tps.mean - 99.21) < 0.1, `expected weighted tps.mean ~99.21, got ${stats.tps.mean}`);
  assert.ok(Math.abs(stats.ttft.mean - 1.04) < 0.02, `expected weighted ttft.mean ~1.04, got ${stats.ttft.mean}`);

  // Verify partial per-metric observation counts (e.g. ttftCount < count)
  const partialCollected = collectSpeedLedgerRecords({
    speedRecords: [],
    speedAggregateBuckets: [
      { ...largeBucket, ttftCount: 50, ttftSecSum: 50 * 1.0 },
      smallBucket
    ]
  });
  const partialPool = filterAndBuildModelPool(partialCollected, { dateRange: 'all', todayStr: '2026-12-24' });
  const partialStats = computeModelStats(partialPool.models[0], 'streaming');
  assert.equal(partialStats.tps.n, 101);
  assert.equal(partialStats.ttft.n, 51);
  assert.equal(partialStats.pairedN, 51);
  assert.ok(Math.abs(partialStats.ttft.mean - (50 * 1.0 + 5.0) / 51) < 1e-6);
});

test('Hot-only regression: safeWeightedStatObj and computeModelStats match safeStatObj identically', () => {
  const hotRecords = [
    { callId: 'h1', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-20', timestamp: Date.parse('2026-12-20T09:00:00Z'), durationSec: 4.0, ttftSec: 0.8, streamingSec: 3.2, tps: 50, streamingTps: 62.5, inputTokens: 800, outputTokens: 200, thinkingTokens: 40, responseTokens: 160 },
    { callId: 'h2', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-21', timestamp: Date.parse('2026-12-21T09:00:00Z'), durationSec: 5.0, ttftSec: 1.2, streamingSec: 3.8, tps: 44, streamingTps: 57.9, inputTokens: 900, outputTokens: 220, thinkingTokens: 20, responseTokens: 200 },
    { callId: 'h3', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-22', timestamp: Date.parse('2026-12-22T09:00:00Z'), durationSec: 3.0, ttftSec: 0.5, streamingSec: 2.5, tps: 70, streamingTps: 84.0, inputTokens: 700, outputTokens: 210, thinkingTokens: 0, responseTokens: 210 },
    { callId: 'h4', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-23', timestamp: Date.parse('2026-12-23T09:00:00Z'), durationSec: 6.5, ttftSec: 1.5, streamingSec: 5.0, tps: 38, streamingTps: 49.4, inputTokens: 1100, outputTokens: 247, thinkingTokens: 50, responseTokens: 197 },
    { callId: 'h5', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-24', timestamp: Date.parse('2026-12-24T09:00:00Z'), durationSec: 4.2, ttftSec: 0.9, streamingSec: 3.3, tps: 55, streamingTps: 70.0, inputTokens: 850, outputTokens: 231, thinkingTokens: 30, responseTokens: 201 }
  ];

  const collected = collectSpeedLedgerRecords({ speedRecords: hotRecords });
  const pool = filterAndBuildModelPool(collected, { dateRange: 'all', todayStr: '2026-12-24' });
  const stats = computeModelStats(pool.models[0], 'streaming');

  const expectedTps = safeStatObj(hotRecords.map((r) => r.streamingTps));
  const expectedTtft = safeStatObj(hotRecords.map((r) => r.ttftSec));
  const expectedDur = safeStatObj(hotRecords.map((r) => r.durationSec));
  const expectedGen = safeStatObj(hotRecords.map((r) => r.streamingSec));
  const expectedOut = safeStatObj(hotRecords.map((r) => r.outputTokens));

  assert.deepEqual(stats.tps, expectedTps);
  assert.deepEqual(stats.ttft, expectedTtft);
  assert.deepEqual(stats.durationSec, expectedDur);
  assert.deepEqual(stats.genSec, expectedGen);
  assert.deepEqual(stats.outputTokens, expectedOut);
  assert.deepEqual(
    safeWeightedStatObj(hotRecords.map((r) => ({ value: r.streamingTps, weight: 1 }))),
    expectedTps
  );
});

test('Model ranking sorts by weighted sample count so cold-heavy models rank above smaller hot-only models', () => {
  const hotRecords = [
    { callId: 'hot-a-1', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-20', timestamp: Date.parse('2026-12-20T09:00:00Z'), durationSec: 3.0, ttftSec: 0.6, streamingSec: 2.4, tps: 60, streamingTps: 75, inputTokens: 500, outputTokens: 180 },
    { callId: 'hot-a-2', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-21', timestamp: Date.parse('2026-12-21T09:00:00Z'), durationSec: 3.1, ttftSec: 0.7, streamingSec: 2.4, tps: 58, streamingTps: 74, inputTokens: 500, outputTokens: 180 },
    { callId: 'hot-a-3', model: 'claude-4-sonnet', source: 'desktop', date: '2026-12-22', timestamp: Date.parse('2026-12-22T09:00:00Z'), durationSec: 2.9, ttftSec: 0.5, streamingSec: 2.4, tps: 62, streamingTps: 76, inputTokens: 500, outputTokens: 180 }
  ];

  const coldHeavyBucket = {
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-11-10',
    accountScopeKey: 'unattributed',
    count: 100,
    durationCount: 100,
    durationSecSum: 300,
    ttftCount: 100,
    ttftSecSum: 100,
    streamingCount: 100,
    streamingSecSum: 200,
    tpsCount: 100,
    tpsSum: 9000,
    streamingTpsCount: 100,
    streamingTpsSum: 9500,
    inputTokens: 100000,
    outputTokens: 20000,
    thinkingTokens: 0,
    responseTokens: 20000,
    totalTokens: 120000
  };

  const collected = collectSpeedLedgerRecords({
    speedRecords: hotRecords,
    speedAggregateBuckets: [coldHeavyBucket]
  });

  const pool = filterAndBuildModelPool(collected, { dateRange: 'all', todayStr: '2026-12-24' });
  assert.equal(pool.models.length, 2);
  assert.equal(pool.models[0].familySlug, 'gemini-3-pro', 'cold-heavy model (100 calls) should rank before hot-only model (3 calls)');
  assert.equal(pool.models[1].familySlug, 'claude-4-sonnet');
});

test('Non-divisible cold buckets preserve exact token totals for thinkRatioPct and outputTokens mean (archived-only and mixed with live)', () => {
  const nonDivisibleBucket = {
    model: 'gemini-3-pro',
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    source: 'desktop',
    date: '2026-11-12',
    accountScopeKey: 'unattributed',
    count: 100,
    durationCount: 100,
    durationSecSum: 100 * 2.0,
    ttftCount: 100,
    ttftSecSum: 100 * 0.8,
    streamingCount: 100,
    streamingSecSum: 100 * 1.2,
    tpsCount: 100,
    tpsSum: 100 * 80,
    streamingTpsCount: 100,
    streamingTpsSum: 100 * 90,
    inputTokens: 1049,
    outputTokens: 149,
    thinkingTokens: 49,
    responseTokens: 100,
    totalTokens: 1198
  };

  // Archived-only non-divisible bucket: 100 calls, 149 output tokens, 49 thinking tokens
  const coldOnlyCollected = collectSpeedLedgerRecords({
    speedRecords: [],
    speedAggregateBuckets: [nonDivisibleBucket]
  });
  const coldOnlyPool = filterAndBuildModelPool(coldOnlyCollected, {
    dateRange: 'all',
    todayStr: '2026-12-24'
  });
  const coldOnlyStats = computeModelStats(coldOnlyPool.models[0], 'streaming');
  assert.equal(coldOnlyStats.outputTokens.n, 100);
  assert.ok(
    Math.abs(coldOnlyStats.outputTokens.mean - 1.49) < 1e-9,
    `expected outputTokens.mean === 1.49, got ${coldOnlyStats.outputTokens.mean}`
  );
  assert.equal(coldOnlyStats.thinkRatioPct, 33);

  // Mix of non-divisible archived bucket + live samples
  const liveSamples = [
    {
      callId: 'live-nondiv-1',
      model: 'gemini-3-pro',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      source: 'desktop',
      date: '2026-12-22',
      timestamp: Date.parse('2026-12-22T10:00:00Z'),
      durationSec: 3.0,
      ttftSec: 1.0,
      streamingSec: 2.0,
      tps: 50,
      streamingTps: 60,
      inputTokens: 500,
      outputTokens: 51,
      thinkingTokens: 17,
      responseTokens: 34
    },
    {
      callId: 'live-nondiv-2',
      model: 'gemini-3-pro',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      source: 'desktop',
      date: '2026-12-23',
      timestamp: Date.parse('2026-12-23T10:00:00Z'),
      durationSec: 4.0,
      ttftSec: 1.2,
      streamingSec: 2.8,
      tps: 55,
      streamingTps: 65,
      inputTokens: 600,
      outputTokens: 100,
      thinkingTokens: 34,
      responseTokens: 66
    }
  ];

  const mixedCollected = collectSpeedLedgerRecords({
    speedRecords: liveSamples,
    speedAggregateBuckets: [nonDivisibleBucket]
  });
  const mixedPool = filterAndBuildModelPool(mixedCollected, {
    dateRange: 'all',
    todayStr: '2026-12-24'
  });
  const mixedStats = computeModelStats(mixedPool.models[0], 'streaming');

  // Exact totals: outputTokens = 149 + 51 + 100 = 300 across 102 calls; thinkingTokens = 49 + 17 + 34 = 100
  assert.equal(mixedStats.outputTokens.n, 102);
  const expectedMixedMean = 300 / 102;
  assert.ok(
    Math.abs(mixedStats.outputTokens.mean - expectedMixedMean) < 1e-9,
    `expected mixed outputTokens.mean ~${expectedMixedMean}, got ${mixedStats.outputTokens.mean}`
  );
  assert.equal(mixedStats.thinkRatioPct, Math.round((100 / 300) * 100));
});
