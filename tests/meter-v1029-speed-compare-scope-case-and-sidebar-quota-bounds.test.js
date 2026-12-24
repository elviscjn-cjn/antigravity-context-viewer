'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const speedCompare = require('../src/renderer/model-speed-compare');
const { createSidebarAccountController } = require('../src/renderer/sidebar-account');

test('切片11-1: model-speed-compare 跨大小写 accountScopeKey 与聚合/缺失速度桶严格对齐并保留 cacheCreationTokens', () => {
  const scopeLower = 'acct_0123456789abcdef';
  const scopeUpper = 'ACCT_0123456789ABCDEF';
  const scopeMixed = 'Acct_0123456789AbCdEf';

  const records = speedCompare.collectSpeedLedgerRecords({
    speedRecords: [
      {
        callId: 'sp_1',
        source: 'CLI',
        accountScopeKey: scopeUpper,
        model: 'claude-opus-5-5',
        date: '2026-12-14',
        timestamp: Date.parse('2026-12-14T10:00:00Z'),
        inputTokens: 1000,
        outputTokens: 200,
        durationSec: 2.0,
        ttftSec: 0.4,
        streamingSec: 1.6,
        tps: 100,
        streamingTps: 125
      }
    ],
    speedAggregateBuckets: [
      {
        source: 'CLI',
        accountScopeKey: scopeMixed,
        model: 'claude-opus-5-5',
        date: '2026-12-13',
        count: 5,
        durationCount: 5,
        durationSecSum: 10,
        ttftCount: 5,
        ttftSecSum: 2,
        streamingCount: 5,
        streamingSecSum: 8,
        tpsCount: 5,
        tpsSum: 500,
        streamingTpsCount: 5,
        streamingTpsSum: 625,
        inputTokens: 5000,
        cacheCreationTokens: 12345,
        cacheReadTokens: 20000,
        outputTokens: 1000,
        totalTokens: 38345
      }
    ],
    missingCallBuckets: [
      {
        source: 'CLI',
        accountScopeKey: scopeUpper,
        model: 'claude-opus-5-5',
        date: '2026-12-12',
        count: 3
      }
    ]
  });

  assert.equal(records._speedAggregateBuckets.length, 1);
  assert.equal(records._speedAggregateBuckets[0].accountScopeKey, scopeLower);
  assert.equal(records._speedAggregateBuckets[0].cacheCreationTokens, 12345);
  assert.equal(records._speedAggregateBuckets[0].source, 'cli');

  const pool = speedCompare.filterAndBuildModelPool(records, {
    dateRange: 'all',
    source: 'CLI',
    accountScope: scopeUpper,
    todayStr: '2026-12-14'
  });
  const models = pool.models;
  assert.equal(models.length, 1);
  assert.equal(models[0].totalCalls, 9, '原始记录(1) + 聚合速度桶(5) + 缺失速度桶(3) 必须全量命中');
  assert.equal(models[0].cliCalls, 9);
  assert.equal(models[0].desktopCalls, 0);
  assert.equal(models[0].missingSpeedCount, 3);
});

test('切片11-2: sidebar-account 跳过无权限池、免疫空串/布尔 remainingFraction 与 null credits 误报 0', () => {
  const ctrl = createSidebarAccountController({ t: (k) => k });

  const dual = ctrl.resolveDualWindowQuota({
    email: 'test@example.com',
    quotaSnapshot: {
      credits: { remaining: null, available: null, unit: 'credits' },
      pools: [
        {
          poolKey: 'shared_gemini_main',
          noPermission: true,
          buckets: [{ windowShort: '5h', remainingFraction: 0.9 }]
        },
        {
          poolKey: 'shared_3p_pool',
          title: 'Claude / GPT',
          buckets: [
            { windowShort: '5h', remainingFraction: '' },
            { bucketId: 'pool-weekly', remainingFraction: 0.72 }
          ]
        }
      ]
    }
  }, null);

  assert.equal(dual.poolKey, 'shared_3p_pool', '主池无权限时应自动跳过并回退至有权限池');
  assert.equal(dual.pct5h, null, 'remainingFraction: "" 绝不可被 Number("")===0 误报成 0%');
  assert.equal(dual.pctWeekly, 72);
  assert.equal(dual.credits, null, 'credits.remaining=null 绝不可被 Number(null)===0 误报成 0 credits');

  const hintGood = ctrl.resolveCompactQuotaHint({
    quotaSnapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          status: 'no_permission',
          buckets: [{ windowShort: '5h', remainingFraction: 0.99 }]
        },
        {
          poolKey: 'shared_3p_pool',
          buckets: [
            { windowKey: 'quota', remainingFraction: 0.1 },
            { bucketId: 'quota_weekly', remainingFraction: 0.65 }
          ]
        }
      ]
    }
  });
  assert.equal(hintGood.pct, 65);
  assert.equal(hintGood.text, '7D 65%');

  const hintCorrupt = ctrl.resolveCompactQuotaHint({
    quotaSnapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          buckets: [{ windowShort: '5h', remainingFraction: false }]
        }
      ]
    }
  });
  assert.equal(hintCorrupt.pct, null);
  assert.equal(hintCorrupt.tone, 'muted');
});
