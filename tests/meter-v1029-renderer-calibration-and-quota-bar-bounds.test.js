'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const ctxSettingsUi = require('../src/renderer/context-settings-ui');

test('切片10-1: buildAccountsTokenCalibrationIndex 免疫 nowMs:null 与 bucketDeltas 中 null 分数造成的虚假 80% 下降斜率污染', () => {
  const scopeA = 'acct_0123456789abcdef';
  const nowMs = Date.parse('2026-12-14T12:00:00Z');

  const calIndex = ctxSettingsUi.buildAccountsTokenCalibrationIndex([], {
    nowMs: null,
    rawQuotaIntervals: [
      {
        accountScopeKey: scopeA,
        poolKey: 'shared_gemini_main',
        totalTokens: 1000000,
        isReliableContinuous: true,
        bucketDeltas: {
          '5h': { startRemainingFraction: 0.9, endRemainingFraction: 0.8, deltaPp: -10 }
        }
      },
      {
        accountScopeKey: scopeA,
        poolKey: 'shared_gemini_main',
        totalTokens: 1000000,
        isReliableContinuous: true,
        bucketDeltas: {
          '5h': { startRemainingFraction: 0.8, endRemainingFraction: null, deltaPp: null }
        }
      },
      {
        accountScopeKey: scopeA,
        poolKey: 'shared_gemini_main',
        totalTokens: 1000000,
        isReliableContinuous: true,
        bucketDeltas: {
          '5h': { startRemainingFraction: '', endRemainingFraction: false, deltaPp: '' }
        }
      }
    ]
  });

  const entry = calIndex.byAccount.get(scopeA)?.get('shared_gemini_main::5h');
  assert.ok(entry, '必须产出有效历史校准条目');
  assert.equal(entry.samples, 1, '2 条损坏的 null/空/false bucketDeltas 必须被过滤，不得拉偏斜率');
  assert.equal(entry.totalTokens, 10000000, '满池估算必须精准保持 10M，不被 Number(null)===0 稀释');

  const calExpired = ctxSettingsUi.buildAccountsTokenCalibrationIndex([], {
    nowMs: null,
    accountCalibrations: {
      [scopeA]: {
        'v2::shared_gemini_main::5h': {
          calibratedTotalTokens: 5000000,
          calibratedAt: Date.now() - 30 * 86400000,
          source: 'cycle'
        }
      }
    }
  });
  assert.equal(calExpired.byAccount.get(scopeA)?.get('shared_gemini_main::5h'), undefined, 'nowMs:null 回退当前时间后必须正常淘汰超时 30 天的 5h 缓存');
  assert.ok(nowMs > 0);
});

test('切片10-2: resolveAccountBarTokenEstimate 免疫 estRemainingTokens:null 覆盖为 0 且残缺 remainingFraction 不变 0', () => {
  const scopeA = 'acct_0123456789abcdef';
  const calIndex = ctxSettingsUi.buildAccountsTokenCalibrationIndex([], {
    rawQuotaIntervals: [
      {
        accountScopeKey: scopeA,
        poolKey: 'shared_gemini_main',
        totalTokens: 2000000,
        isReliableContinuous: true,
        bucketDeltas: {
          '5h': { startRemainingFraction: 1.0, endRemainingFraction: 0.8, deltaPp: -20 }
        }
      }
    ]
  });

  const acc = { accountScopeKey: scopeA, email: 'alice@example.com' };
  const pool = { poolKey: 'shared_gemini_main' };
  const barSpec = { barKey: '5h', pct: 60, hasVal: true, assumedReset: false, isIncomplete: false };
  const bucket = {
    windowShort: '5h',
    remainingFraction: '',
    tokenEstimate: {
      estRemainingTokens: null,
      estTotalTokens: null,
      estSource: 'calibrated'
    }
  };

  const est = ctxSettingsUi.resolveAccountBarTokenEstimate(acc, barSpec, bucket, pool, calIndex, 'zh-CN');
  assert.ok(est, '应穿透损坏的优先级 1 命中优先级 2 历史斜率估算');
  assert.equal(est.source, 'history_interval');
  assert.equal(est.estTotalTokens, 10000000);
  assert.equal(est.estRemainingTokens, 6000000, 'remainingFraction 为空串时应回退 barSpec.pct=60% 而非 Number("")===0');
});

test('切片10-3: buildAccountQuotaBarsSpec 免疫 nowMs:null、空串/布尔分数误标 0% 及秒级/布尔 resetAtMs 误标已重置', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const futureSec = Math.floor(Date.parse('2026-12-14T16:00:00Z') / 1000);
  const acc = {
    isActive: false,
    email: 'backup@example.com',
    lastQuotaUpdatedAtMs: nowMs - 30000,
    quotaSnapshot: {
      fetchedAtMs: nowMs - 30000,
      pools: [
        {
          poolKey: 'shared_gemini_main',
          buckets: [
            { windowShort: '5h', remainingFraction: 0.45, resetAtMs: futureSec },
            { windowShort: '7d', remainingFraction: '', resetAtMs: true }
          ]
        },
        {
          poolKey: 'shared_3p_pool',
          buckets: [
            { windowShort: '5h', remainingFraction: false, resetAtMs: futureSec }
          ]
        }
      ]
    }
  };

  const bars = ctxSettingsUi.buildAccountQuotaBarsSpec(acc, {
    poolGemini5h: 'Gemini 5H',
    poolGeminiWeekly: 'Gemini 7D',
    pool3p5h: 'Claude 5H',
    backupAssumedReset: '≈ 已重置'
  }, { nowMs });

  const g5h = bars.find((b) => b.barKey === 'gemini:5h');
  const g7d = bars.find((b) => b.barKey === 'gemini:7d');
  const p5h = bars.find((b) => b.barKey === '3p:5h');

  assert.ok(g5h, '应包含 Gemini 5H 胶囊');
  assert.equal(g5h.hasVal, true);
  assert.equal(g5h.pct, 45);
  assert.equal(g5h.assumedReset, false, '10 位秒级未来 resetAtMs 绝不可误触发 ≈ 已重置');

  assert.ok(g7d, '应包含 Gemini 7D 胶囊以验证损坏读数防护');
  assert.equal(g7d.hasVal, false, 'remainingFraction: "" 绝不可误标为有效 0%');
  assert.equal(g7d.pct, null);
  assert.equal(g7d.assumedReset, false, 'resetAtMs: true 绝不可被 Number(true)===1 误判为已重置');

  assert.ok(p5h, '应包含 3P 5H 胶囊以验证布尔损坏读数防护');
  assert.equal(p5h.hasVal, false, 'remainingFraction: false 绝不可误标为有效 0%');
  assert.equal(p5h.pct, null);
});
