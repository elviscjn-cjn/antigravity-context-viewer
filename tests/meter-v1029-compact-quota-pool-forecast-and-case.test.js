'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const compactPane = require('../src/renderer/compact-right-pane');

test('切片15-1: buildCompactQuotaModel 精准隔离 Carbon/Argon 与 Gemini 主池，免疫大小写 accountScopeKey 误判 stale', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const reset5hSec = Math.floor((nowMs + 2 * 3600 * 1000) / 1000);
  const reset7dIso = new Date(nowMs + 4 * 86400 * 1000).toISOString();

  const quotaView = {
    accountScopeKey: 'ACCT_RIGHTPANE_01',
    accountEmail: 'User@Example.com',
    syncState: 'fresh',
    updatedAtMs: Math.floor((nowMs - 10_000) / 1000),
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { bucketId: 'gemini_five_hour', windowKey: 'five_hour', remainingFraction: 0.9, resetAtMs: reset5hSec },
          { bucketId: 'gemini_7day', windowKey: '7day', remainingFraction: 0.88, reset_time: reset7dIso }
        ]
      },
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini 4 Carbon',
        buckets: [
          { bucketId: 'carbon_five_hour', windowKey: 'five_hour', remainingFraction: 0.42, resetAtMs: reset5hSec },
          { bucketId: 'carbon_week', windowKey: 'week', remainingFraction: 0.55, reset_time: reset7dIso }
        ]
      }
    ]
  };

  const carbonModel = compactPane.buildCompactQuotaModel({
    nowMs,
    accountScopeKey: 'acct_rightpane_01',
    prevAccountScopeKey: 'ACCT_RIGHTPANE_01',
    activeModel: 'gemini-4-carbon',
    quotaView,
    autoSwitchConfig: {
      enabled: true,
      targets: [
        { poolKey: 'shared_gemini_carbon', windowKey: '7day', thresholdPct: 15, enabled: true }
      ]
    }
  });

  assert.equal(carbonModel.isStale, false);
  const w5h = carbonModel.windows.find(w => w.windowKey === '5h');
  const w7d = carbonModel.windows.find(w => w.windowKey === 'weekly');
  assert.equal(w5h.hasData, true);
  assert.equal(Math.round(w5h.remainingPct), 42);
  assert.equal(w5h.resetAtMs, reset5hSec * 1000);
  assert.equal(w5h.autoSwitchThresholdPct, null);
  assert.equal(w7d.hasData, true);
  assert.equal(Math.round(w7d.remainingPct), 55);
  assert.equal(w7d.resetAtMs, Date.parse(reset7dIso));
  assert.equal(w7d.autoSwitchThresholdPct, 15);

  const reversedView = { ...quotaView, pools: [quotaView.pools[1], quotaView.pools[0]] };
  const mainModel = compactPane.buildCompactQuotaModel({
    nowMs,
    accountScopeKey: 'acct_rightpane_01',
    activeModel: 'gemini-4-neon',
    quotaView: reversedView
  });
  const m5h = mainModel.windows.find(w => w.windowKey === '5h');
  assert.equal(Math.round(m5h.remainingPct), 90);
});

test('切片15-2: computeCompactQuotaDepletionForecast 与 buildCompactQuotaModel 免疫空串/布尔/null 与 no_permission', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const resetAtMs = nowMs + 2 * 3600 * 1000;

  const fEmpty = compactPane.computeCompactQuotaDepletionForecast({
    nowMs,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: '',
    bucket: { resetAtMs }
  });
  assert.equal(fEmpty.isExhausted, false);
  assert.equal(fEmpty.reason, 'no_data');

  const fFalse = compactPane.computeCompactQuotaDepletionForecast({
    nowMs,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: false,
    bucket: { resetAtMs }
  });
  assert.equal(fFalse.isExhausted, false);
  assert.equal(fFalse.reason, 'no_data');

  const fBoolReset = compactPane.computeCompactQuotaDepletionForecast({
    nowMs,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: 20,
    bucket: { resetAtMs: true }
  });
  assert.equal(fBoolReset.reason, 'missing_reset_time');

  const realResetSec = Math.floor((Date.now() + 2 * 3600 * 1000) / 1000);
  const fNullNow = compactPane.computeCompactQuotaDepletionForecast({
    nowMs: null,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: 10,
    bucket: { resetAtMs: realResetSec }
  });
  assert.equal(fNullNow.kind, 'over_pace');
  assert.equal(fNullNow.isOverPace, true);

  const noPermModel = compactPane.buildCompactQuotaModel({
    nowMs,
    activeModel: 'claude-opus-5-5',
    quotaView: {
      syncState: 'fresh',
      pools: [
        {
          poolKey: 'shared_3p_pool',
          status: 'no_permission',
          buckets: [
            { bucketId: '3p_5h', windowKey: '5h', remainingFraction: false, resetAtMs: true }
          ]
        }
      ]
    }
  });
  const np5h = noPermModel.windows.find(w => w.windowKey === '5h');
  assert.equal(np5h.noPermission, true);
  assert.equal(np5h.hasData, false);
  assert.equal(np5h.remainingPct, null);
  assert.equal(np5h.resetAtMs, null);

  assert.equal(compactPane.resolveQuotaUsageTier(false), 'unknown');
  assert.equal(compactPane.resolveQuotaUsageTier(''), 'unknown');
  assert.equal(compactPane.buildQuotaSegments(true).every(s => s.fillRatio === 0), true);
});
