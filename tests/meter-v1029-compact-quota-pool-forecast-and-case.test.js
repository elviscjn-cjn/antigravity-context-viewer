'use strict';

/**
 * v1.0.29 切片 15 沙箱单测：
 * 验证 compact-right-pane.js 紧凑右侧面板配额模型与耗尽预测：
 * 1. Carbon/Argon 独立池与 Gemini 主池互不抢占，支持 five_hour/7day/week 与 bucketId 窗口别名.
 * 2. 跨大小写 accountScopeKey（ACCT_... vs acct_...）不误判切号导致面板变 stale 无数据.
 * 3. 免疫 nowMs:null、remainingFraction/remainingPct 为 ''/false/true、resetAtMs:true 伪造 1970 过期，
 *    支持 10 位秒级时间戳、snake_case reset_time 与 status='no_permission'.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

const compactPane = require('../src/renderer/compact-right-pane');

test('切片15-1: buildCompactQuotaModel 精准隔离 Carbon/Argon 与 Gemini 主池，免疫大小写 accountScopeKey 误判 stale', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const reset5hSec = Math.floor((nowMs + 2 * 3600 * 1000) / 1000); // 10 位秒
  const reset7dIso = new Date(nowMs + 4 * 86400 * 1000).toISOString();

  const quotaView = {
    accountScopeKey: 'ACCT_RIGHTPANE_01',
    accountEmail: 'User@Example.com',
    syncState: 'fresh',
    updatedAtMs: Math.floor((nowMs - 10_000) / 1000), // 10 位秒级 updatedAtMs 兜底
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

  // 1. 活跃模型为 gemini-4-carbon 时，即使 shared_gemini_main 排在前，也必须精确命中 Carbon 池
  const carbonModel = compactPane.buildCompactQuotaModel({
    nowMs,
    accountScopeKey: 'acct_rightpane_01', // 小写 vs view 大写，不得误判 mismatch/stale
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
  assert.equal(w5h.autoSwitchThresholdPct, null); // 7day 别名绝不能错匹配到 5h
  assert.equal(w7d.hasData, true);
  assert.equal(Math.round(w7d.remainingPct), 55);
  assert.equal(w7d.resetAtMs, Date.parse(reset7dIso));
  assert.equal(w7d.autoSwitchThresholdPct, 15); // 7day 别名精确命中 weekly

  // 2. Carbon 排在最前、活跃模型为 gemini-4-neon 时，必须精确命中 shared_gemini_main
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
  const resetAtMs = nowMs + 2 * 3600 * 1000; // 5h 窗口已过 3h (60%)

  // 1. remainingPct: '' / false / true 不能被误判为 0% 已耗尽或 1%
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

  // 2. resetAtMs: true 不能变成 1ms 触发 reset_passed，应安全归为 missing_reset_time
  const fBoolReset = compactPane.computeCompactQuotaDepletionForecast({
    nowMs,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: 20,
    bucket: { resetAtMs: true }
  });
  assert.equal(fBoolReset.reason, 'missing_reset_time');

  // 3. nowMs: null 不能变 0，且 10 位秒级 resetAtMs 正常算出 over_pace
  const realResetSec = Math.floor((Date.now() + 2 * 3600 * 1000) / 1000);
  const fNullNow = compactPane.computeCompactQuotaDepletionForecast({
    nowMs: null,
    hasData: true,
    windowKey: 'five_hour',
    remainingPct: 10, // 已过 60% 用了 90% -> 预计 150% -> over_pace
    bucket: { resetAtMs: realResetSec }
  });
  assert.equal(fNullNow.kind, 'over_pace');
  assert.equal(fNullNow.isOverPace, true);

  // 4. status='no_permission' 池与布尔 remainingFraction 必须安全标无权限/未知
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

  // 5. 辅助色阶与分块函数拒绝空串/布尔
  assert.equal(compactPane.resolveQuotaUsageTier(false), 'unknown');
  assert.equal(compactPane.resolveQuotaUsageTier(''), 'unknown');
  assert.equal(compactPane.buildQuotaSegments(true).every(s => s.fillRatio === 0), true);
});
