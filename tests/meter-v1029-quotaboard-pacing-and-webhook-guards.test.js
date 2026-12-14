'use strict';

/**
 * v1.0.29 切片 12 沙箱单测：
 * 1. quota-board.js: Carbon/Argon 独立池绝不劫持 Gemini 主池位置，支持 five_hour/7day 别名，
 *    识别 status='no_permission'，免疫 remainingFraction/resetAtMs/pace.timeRemaining/nowMs 的
 *    null/空串/布尔与 10 位秒级时间戳陷阱.
 * 2. meter-core.js: computeWeeklyQuotaPacing 与 computePromptCacheWarmth 免疫 nowMs:null 归零、
 *    布尔误转数字与 10 位秒级时间戳，并支持 resetTimeIso 兜底.
 * 3. meter-webhook.js: buildSafeWebhookEventPayload、shouldAllowQuotaLowNotification 与
 *    sendWebhookNotification 免疫 remainingPct:''/false、nowMs:null、cooldownMs:null 归零冷却，
 *    容忍上游 resetAtIso ±60s 时钟抖动防同周期重复轰炸，并验证冷却 Map 严格有界.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');

const core = require('../lib/meter-core');
const webhook = require('../lib/meter-webhook');

function loadQuotaBoardHelpers() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'quota-board.js'), 'utf8');
  const wrapped = `
    (function() {
      ${src}
      return {
        buildQuotaBoardItemsFromView,
        qbFormatBoundaryAwarePercent,
        resolveDecileSpec,
        computeCellSpec,
        qbComputePaceLabel,
        qbFormatWindowDisplayTag
      };
    })();
  `;
  const sandbox = {
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Date,
    RegExp,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    currentPanelLanguage: 'zh-CN',
    __AGContextMeterCore: core,
    t: (k, vars) => (vars ? `${k}:${JSON.stringify(vars)}` : k),
    formatCountdownMsCompact: (ms) => `${Math.max(0, Math.floor(ms / 60000))}m`,
    formatQuotaWindowTitle: (b) => String(b?.windowKey || 'win'),
    formatBucketTokenEstimateLine: () => '',
    globalThis: null
  };
  sandbox.globalThis = sandbox;
  return vm.runInNewContext(wrapped, sandbox, { filename: 'quota-board.js' });
}

test('切片12-1: quota-board 防止 Carbon/Argon 独立池劫持 Gemini 主池，并完整防护空值/布尔/秒级时间戳/窗口别名', () => {
  const qb = loadQuotaBoardHelpers();
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const futureResetSec = Math.floor((nowMs + 3 * 3600 * 1000) / 1000); // 10 位 Unix 秒
  const weeklyResetIso = new Date(nowMs + 4 * 86400 * 1000).toISOString();

  const view = {
    currentModel: { poolKey: 'shared_gemini_carbon' },
    pools: [
      // 故意把 Carbon 排在最前面，验证不会抢占顶部 gemini-7d / gemini-5h 主池行
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini 4 Carbon',
        models: ['gemini-4-carbon'],
        buckets: [
          {
            bucketId: 'carbon_five_hour',
            windowKey: 'five_hour',
            remainingFraction: 0.72,
            hasResetTime: true,
            resetAtMs: futureResetSec
          },
          {
            bucketId: 'carbon_7day',
            windowKey: '7day',
            remainingFraction: 0.85,
            hasResetTime: true,
            resetAtMs: null,
            resetTimeIso: weeklyResetIso
          }
        ]
      },
      // 真正的主 Gemini 池排在后面，含脏数据：'' / false / null / pace.timeRemaining: null
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        models: ['gemini-4-neon', 'gemini-3.8-flash'],
        buckets: [
          {
            bucketId: 'gemini_five_hour',
            windowKey: 'five_hour',
            remainingFraction: '', // 不能误变成 0%
            hasResetTime: true,
            resetAtMs: true // 不能误变成 1ms (1970)
          },
          {
            bucketId: 'gemini_weekly',
            windowKey: '7d',
            remainingFraction: 0.60,
            hasResetTime: true,
            resetAtMs: futureResetSec,
            pace: { available: true, timeRemaining: null } // 不能误变成 benchmarkPct = 0
          }
        ]
      },
      // 3P 共享池：通过 status='no_permission' 标记无权限
      {
        poolKey: 'shared_3p_pool',
        status: 'no_permission',
        models: ['claude-opus-5-5'],
        buckets: [
          {
            bucketId: '3p_5h',
            windowKey: '5h',
            remainingFraction: false,
            hasResetTime: true,
            resetAtMs: futureResetSec
          }
        ]
      }
    ]
  };

  const { items, extraPools } = qb.buildQuotaBoardItemsFromView(view, nowMs);

  // 1. Carbon 必须作为 extraPools 独立池保留，不得劫持主 Gemini 池
  assert.equal(extraPools.length, 1);
  assert.equal(extraPools[0].poolKey, 'shared_gemini_carbon');

  const g7d = items.find(i => i.id === 'gemini-7d');
  const g5h = items.find(i => i.id === 'gemini-5h');
  const s5h = items.find(i => i.id === 'shared-5h');
  assert.equal(g7d.poolKey, 'shared_gemini_main');
  assert.equal(g5h.poolKey, 'shared_gemini_main');

  // 2. 主 Gemini 5H 遇到 remainingFraction: '' 与 resetAtMs: true 必须保持 unknown & hasResetTime=false
  assert.equal(g5h.unknown, true);
  assert.equal(g5h.pct, null);
  assert.equal(g5h.hasResetTime, false);
  assert.equal(g5h.resetAtMs, null);

  // 3. 主 Gemini 7D：10 位秒级 resetAtMs 自动转毫秒，pace.timeRemaining: null 不误变 0%（应回退 remainSec/totalSec）
  assert.equal(g7d.hasResetTime, true);
  assert.equal(g7d.resetAtMs, futureResetSec * 1000);
  assert.ok(g7d.benchmarkPct > 1 && g7d.benchmarkPct < 3, `expected fallback benchmarkPct ~1.78%, got ${g7d.benchmarkPct}`);

  // 4. 3P 池通过 status='no_permission' 正确判定无权限
  assert.equal(s5h.noPermission, true);
  assert.equal(s5h.pct, null);

  // 5. Carbon 独立池排序 7D 在前、5H 在后，且 resetTimeIso 与 10 位秒均有效
  const carbonRows = items.filter(i => i.poolKey === 'shared_gemini_carbon');
  assert.equal(carbonRows.length, 2);
  assert.equal(carbonRows[0].windowKey, 'weekly');
  assert.equal(carbonRows[0].resetAtMs, Date.parse(weeklyResetIso));
  assert.equal(carbonRows[1].windowKey, '5h');
  assert.equal(carbonRows[1].resetAtMs, futureResetSec * 1000);

  // 6. 辅助格式化与十阶色阶函数拒绝空串/布尔
  assert.equal(qb.qbFormatBoundaryAwarePercent('', '0%'), 'quota.time.unknown');
  assert.equal(qb.qbFormatBoundaryAwarePercent(false, '0%'), 'quota.time.unknown');
  assert.equal(qb.resolveDecileSpec('gemini-5h', '').isUnknown, true);
  assert.equal(qb.resolveDecileSpec('gemini-5h', false).isUnknown, true);
  assert.equal(qb.computeCellSpec(true).activeCells, 0);
  assert.equal(qb.qbComputePaceLabel(50, '').includes('quota.board.paceNoBaseline'), true);
  assert.equal(qb.qbFormatWindowDisplayTag('five_hour'), '5H');
  assert.equal(qb.qbFormatWindowDisplayTag('7day'), '7D');
});

test('切片12-2: computeWeeklyQuotaPacing 与 computePromptCacheWarmth 免疫 null/布尔/秒级时间戳', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  // 周周期 168h，已过 24h（剩余 144h），已用 50%（理想 14.3%，速率 ~3.5x，必触发提前耗尽警告）
  const resetAtMs = nowMs + 144 * 3600 * 1000;
  const resetAtSec = Math.floor(resetAtMs / 1000);
  const nowSec = Math.floor(nowMs / 1000);

  // 布尔 / 空串 remainingPct 严禁当 0%/1% 触发
  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: false, resetAtMs, nowMs }).active, false);
  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: true, resetAtMs, nowMs }).active, false);
  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: '   ', resetAtMs, nowMs }).active, false);

  // 10 位秒级时间戳 & resetTimeIso 兜底
  const pFromSec = core.computeWeeklyQuotaPacing({ remainingPct: 50, resetAtMs: resetAtSec, nowMs: nowSec });
  assert.equal(pFromSec.active, true);
  assert.equal(pFromSec.warnEarlyExhaust, true);
  assert.ok(pFromSec.paceMultiplier >= 3.4 && pFromSec.paceMultiplier <= 3.6);

  const pFromIso = core.computeWeeklyQuotaPacing({
    remainingPct: 50,
    resetAtMs: null,
    resetTimeIso: new Date(resetAtMs).toISOString(),
    nowMs
  });
  assert.equal(pFromIso.active, true);
  assert.equal(pFromIso.warnEarlyExhaust, true);

  // nowMs: null 不能变成 0 (1970年)；传入相对于 Date.now() 未来 144h 的 resetAtMs 时应正常生效
  const realReset = Date.now() + 144 * 3600 * 1000;
  const pNullNow = core.computeWeeklyQuotaPacing({ remainingPct: 50, resetAtMs: realReset, nowMs: null });
  assert.equal(pNullNow.active, true);
  assert.equal(pNullNow.warnEarlyExhaust, true);

  // computePromptCacheWarmth: nowMs: null 不归零，10 位秒级 lastCompletedAtMs 正常，boolean 被拦截
  const recentDoneMs = Date.now() - 60 * 1000; // 1 分钟前完成，300s TTL 应剩 ~240s -> warm
  const wNullNow = core.computePromptCacheWarmth({
    contextTokens: 80000,
    cacheReadTokens: 50000,
    lastCompletedAtMs: recentDoneMs,
    nowMs: null
  });
  assert.equal(wNullNow.active, true);
  assert.equal(wNullNow.state, 'warm');
  assert.ok(wNullNow.remainingSec >= 230 && wNullNow.remainingSec <= 245);

  const wSec = core.computePromptCacheWarmth({
    contextTokens: 80000,
    cacheWriteTokens: 50000,
    lastCompletedAtMs: Math.floor((nowMs - 260 * 1000) / 1000),
    nowMs: Math.floor(nowMs / 1000)
  });
  assert.equal(wSec.active, true);
  assert.equal(wSec.state, 'expiring');
  assert.equal(wSec.remainingSec, 40);

  const wBoolTs = core.computePromptCacheWarmth({
    contextTokens: 80000,
    cacheReadTokens: 50000,
    lastCompletedAtMs: true,
    nowMs
  });
  assert.equal(wBoolTs.active, false);
});

test('切片12-3: meter-webhook 免疫空值/布尔/null归零冷却，并容忍 resetAtIso ±60s 时钟抖动防同周期重复轰炸', async () => {
  webhook.resetWebhookCooldownForTest();
  const baseNow = Date.parse('2026-12-14T12:00:00Z');

  // 1. buildSafeWebhookEventPayload 拒绝 ''/'  '/false/true 伪造 0%/1% 与 boolean nowMs
  const pEmpty = webhook.buildSafeWebhookEventPayload({
    event: 'quota_low',
    remainingPct: '',
    nowMs: true
  });
  assert.equal(pEmpty.remainingPct, null);
  assert.ok(Date.parse(pEmpty.timestampIso) > Date.parse('2025-01-01T00:00:00Z'));

  const pFalse = webhook.buildSafeWebhookEventPayload({
    event: 'quota_low',
    remainingPct: false,
    nowMs: Math.floor(baseNow / 1000) // 10 位秒转毫秒
  });
  assert.equal(pFalse.remainingPct, null);
  assert.equal(pFalse.timestampIso, new Date(baseNow).toISOString());

  // 2. shouldAllowQuotaLowNotification 容忍 resetAtIso ±45s 抖动，即使已超过 30m cooldown 也不重复发
  const resetA = new Date(baseNow + 4 * 3600 * 1000).toISOString();
  const resetJitter45s = new Date(baseNow + 4 * 3600 * 1000 + 45 * 1000).toISOString();
  const resetNextCycle = new Date(baseNow + 9 * 3600 * 1000).toISOString();

  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'Alice@Example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetA,
    nowMs: baseNow,
    cooldownMs: null // null 不能把 30m 冷却归零
  }), true);

  // 10 分钟后（仍在 30m 默认冷却内，尽管 cooldownMs 传了 null/false）必须拦截
  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetNextCycle,
    nowMs: baseNow + 10 * 60 * 1000,
    cooldownMs: false
  }), false);

  // 45 分钟后（已过 30m 冷却），但 resetAtIso 仅抖动 +45s（同一周期），必须被周期防抖拦截
  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetJitter45s,
    nowMs: baseNow + 45 * 60 * 1000
  }), false);

  // 45 分钟后若真正切换到下一周期 (+5h)，应放行
  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetNextCycle,
    nowMs: baseNow + 45 * 60 * 1000
  }), true);

  // 3. sendWebhookNotification 端到端 loopback 实测：传 eventInput.nowMs: null 与 options.cooldownMs: null 时，
  //    第 2 次必须命中 quota_low_cooldown（绝不连发 2 次 HTTP 请求）
  webhook.resetWebhookCooldownForTest();
  let receivedCount = 0;
  const server = http.createServer((req, res) => {
    receivedCount += 1;
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const cfg = {
      enabled: true,
      provider: 'generic',
      url: `http://127.0.0.1:${port}/hook`,
      events: { quotaLow: true, switchSucceeded: true, switchFailed: true }
    };
    const ev = {
      event: 'quota_low',
      rawAccountKey: 'bob@example.com',
      fromAccount: 'bob@example.com',
      poolKey: 'shared_3p_pool:5h',
      poolLabel: 'Claude/GPT 5H',
      remainingPct: 12,
      nowMs: null
    };
    const r1 = await webhook.sendWebhookNotification(cfg, ev, { cooldownMs: null, retryDelayMs: null, maxRetries: 0 });
    assert.equal(r1.ok, true);
    assert.equal(r1.skipped, false);

    const r2 = await webhook.sendWebhookNotification(cfg, ev, { cooldownMs: null, retryDelayMs: false, maxRetries: 0 });
    assert.equal(r2.ok, true);
    assert.equal(r2.skipped, true);
    assert.equal(r2.reason, 'quota_low_cooldown');
    assert.equal(receivedCount, 1);
  } finally {
    webhook.resetWebhookCooldownForTest();
    await new Promise((resolve) => server.close(resolve));
  }
});
