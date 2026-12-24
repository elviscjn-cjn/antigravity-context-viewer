'use strict';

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
  const futureResetSec = Math.floor((nowMs + 3 * 3600 * 1000) / 1000);
  const weeklyResetIso = new Date(nowMs + 4 * 86400 * 1000).toISOString();

  const view = {
    currentModel: { poolKey: 'shared_gemini_carbon' },
    pools: [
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
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        models: ['gemini-4-neon', 'gemini-3.8-flash'],
        buckets: [
          {
            bucketId: 'gemini_five_hour',
            windowKey: 'five_hour',
            remainingFraction: '',
            hasResetTime: true,
            resetAtMs: true
          },
          {
            bucketId: 'gemini_weekly',
            windowKey: '7d',
            remainingFraction: 0.60,
            hasResetTime: true,
            resetAtMs: futureResetSec,
            pace: { available: true, timeRemaining: null }
          }
        ]
      },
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

  assert.equal(extraPools.length, 1);
  assert.equal(extraPools[0].poolKey, 'shared_gemini_carbon');

  const g7d = items.find(i => i.id === 'gemini-7d');
  const g5h = items.find(i => i.id === 'gemini-5h');
  const s5h = items.find(i => i.id === 'shared-5h');
  assert.equal(g7d.poolKey, 'shared_gemini_main');
  assert.equal(g5h.poolKey, 'shared_gemini_main');

  assert.equal(g5h.unknown, true);
  assert.equal(g5h.pct, null);
  assert.equal(g5h.hasResetTime, false);
  assert.equal(g5h.resetAtMs, null);

  assert.equal(g7d.hasResetTime, true);
  assert.equal(g7d.resetAtMs, futureResetSec * 1000);
  assert.ok(g7d.benchmarkPct > 1 && g7d.benchmarkPct < 3, `expected fallback benchmarkPct ~1.78%, got ${g7d.benchmarkPct}`);

  assert.equal(s5h.noPermission, true);
  assert.equal(s5h.pct, null);

  const carbonRows = items.filter(i => i.poolKey === 'shared_gemini_carbon');
  assert.equal(carbonRows.length, 2);
  assert.equal(carbonRows[0].windowKey, 'weekly');
  assert.equal(carbonRows[0].resetAtMs, Date.parse(weeklyResetIso));
  assert.equal(carbonRows[1].windowKey, '5h');
  assert.equal(carbonRows[1].resetAtMs, futureResetSec * 1000);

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
  const resetAtMs = nowMs + 144 * 3600 * 1000;
  const resetAtSec = Math.floor(resetAtMs / 1000);
  const nowSec = Math.floor(nowMs / 1000);

  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: false, resetAtMs, nowMs }).active, false);
  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: true, resetAtMs, nowMs }).active, false);
  assert.equal(core.computeWeeklyQuotaPacing({ remainingPct: '   ', resetAtMs, nowMs }).active, false);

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

  const realReset = Date.now() + 144 * 3600 * 1000;
  const pNullNow = core.computeWeeklyQuotaPacing({ remainingPct: 50, resetAtMs: realReset, nowMs: null });
  assert.equal(pNullNow.active, true);
  assert.equal(pNullNow.warnEarlyExhaust, true);

  const recentDoneMs = Date.now() - 60 * 1000;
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
    nowMs: Math.floor(baseNow / 1000)
  });
  assert.equal(pFalse.remainingPct, null);
  assert.equal(pFalse.timestampIso, new Date(baseNow).toISOString());

  const resetA = new Date(baseNow + 4 * 3600 * 1000).toISOString();
  const resetJitter45s = new Date(baseNow + 4 * 3600 * 1000 + 45 * 1000).toISOString();
  const resetNextCycle = new Date(baseNow + 9 * 3600 * 1000).toISOString();

  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'Alice@Example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetA,
    nowMs: baseNow,
    cooldownMs: null
  }), true);

  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetNextCycle,
    nowMs: baseNow + 10 * 60 * 1000,
    cooldownMs: false
  }), false);

  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetJitter45s,
    nowMs: baseNow + 45 * 60 * 1000
  }), false);

  assert.equal(webhook.shouldAllowQuotaLowNotification({
    accountEmail: 'alice@example.com',
    poolKey: 'shared_gemini_main:5h',
    resetAtIso: resetNextCycle,
    nowMs: baseNow + 45 * 60 * 1000
  }), true);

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
