'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const webhook = require('../lib/meter-webhook');
const collector = require('../lib/meter-collector');
const accountsMod = require('../lib/meter-accounts');
const contextSettingsUi = require('../src/renderer/context-settings-ui');

function createLocalWebhookServer(handler) {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let jsonBody = null;
      try { jsonBody = JSON.parse(rawBody); } catch { }
      const rec = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        rawBody,
        jsonBody
      };
      received.push(rec);
      if (typeof handler === 'function') {
        handler(rec, res);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        received,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
    server.once('error', reject);
  });
}

test('Slack provider formatting, URL masking, SSRF preservation, and cost payload scrubbing', async () => {
  assert.ok(webhook.WEBHOOK_PROVIDERS.includes('slack'), 'WEBHOOK_PROVIDERS must include slack');

  const slackUrl = 'https://hooks.slack.com/services/T00000001/B00000002/SuperSecretSlackToken9999';
  assert.equal(webhook.validateWebhookTargetUrl(slackUrl).ok, true);
  const masked = webhook.maskWebhookUrl(slackUrl);
  assert.ok(!masked.includes('SuperSecretSlackToken9999'), `Slack webhook token must be masked: ${masked}`);
  assert.ok(masked.includes('••••'), `Masked Slack URL should include mask marker: ${masked}`);

  // SSRF protections remain intact for Slack
  assert.equal(webhook.validateWebhookTargetUrl('http://hooks.slack.com/services/T0/B0/X0').ok, false);
  assert.equal(webhook.validateWebhookTargetUrl('https://user:pass@hooks.slack.com/services/T0/B0/X0').ok, false);
  assert.equal(webhook.validateWebhookTargetUrl('https://169.254.169.254/services/T0/B0/X0').ok, false);

  const safeData = webhook.buildSafeWebhookEventPayload({
    event: 'cost_budget_warning',
    period: 'daily',
    periodKey: '2026-12-24',
    currentSpendUSD: 8.25,
    budgetCapUSD: 10,
    thresholdPct: 80,
    reason: 'Triggered by alice@example.com with ya29.secret_tok_123 at /Users/alice/.env',
    nowMs: 1798137600000
  });

  assert.equal(safeData.event, 'cost_budget_warning');
  assert.deepEqual(safeData.costBudget, {
    period: 'daily',
    periodKey: '2026-12-24',
    currentSpendUSD: 8.25,
    budgetCapUSD: 10,
    thresholdPct: 80,
    utilizationPct: 82.5
  });
  assert.equal(safeData.reason.includes('ya29.secret_tok_123'), false);
  assert.equal(safeData.reason.includes('alice@example.com'), false);
  assert.equal(safeData.reason.includes('/Users/alice/.env'), false);

  const formatted = webhook.formatProviderRequest('slack', slackUrl, safeData);
  assert.equal(formatted.provider, 'slack');
  assert.ok(typeof formatted.bodyObject.text === 'string' && formatted.bodyObject.text.includes('$8.25 / $10.00'));
  assert.ok(formatted.bodyObject.text.includes('82.5%'));
  assert.ok(Array.isArray(formatted.bodyObject.blocks) && formatted.bodyObject.blocks.length === 2);
  assert.equal(formatted.bodyObject.blocks[0].type, 'header');
  assert.equal(formatted.bodyObject.blocks[1].type, 'section');
  assert.equal(formatted.body.includes('ya29.'), false);
  assert.equal(formatted.body.includes('alice@example.com'), false);
  assert.equal(formatted.body.includes('/Users/alice'), false);

  // Test Slack delivery via test_webhook action
  const srv = await createLocalWebhookServer();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-slack-test-'));
  try {
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      agDir: tmpDir,
      disableOsKeyring: true
    });
    const out = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'test_webhook',
      config: {
        provider: 'slack',
        url: `${srv.baseUrl}/services/T0/B0/LOCALTEST`
      }
    });
    assert.equal(out.ok, true);
    assert.equal(out.provider, 'slack');
    assert.equal(out.statusCode, 200);
    assert.equal(srv.received.length, 1);
    assert.ok(srv.received[0].jsonBody.text.includes('[Antigravity]'));
    assert.equal(srv.received[0].jsonBody.blocks[0].type, 'header');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('costBudget validation, defaults, and persistence across reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-budget-cfg-'));
  try {
    // Defaults disable caps so upgrading users get no unexpected alerts
    const initial = collector.getPluginSettings(tmpDir).webhookNotification;
    assert.deepEqual(initial.costBudget, { dailyCapUSD: 0, monthlyCapUSD: 0, warningPct: 80 });
    assert.equal(initial.events.costBudgetWarning, true);
    assert.equal(initial.events.costBudgetExceeded, true);

    // Reject invalid numeric values
    const invalidCases = [
      { costBudget: { dailyCapUSD: -1 }, expectedCode: 'invalid_cost_budget' },
      { costBudget: { monthlyCapUSD: -0.01 }, expectedCode: 'invalid_cost_budget' },
      { costBudget: { dailyCapUSD: Number.NaN }, expectedCode: 'invalid_cost_budget' },
      { costBudget: { monthlyCapUSD: 'not-a-number' }, expectedCode: 'invalid_cost_budget' },
      { costBudget: { warningPct: 0 }, expectedCode: 'invalid_warning_pct' },
      { costBudget: { warningPct: 100 }, expectedCode: 'invalid_warning_pct' },
      { costBudget: { warningPct: -10 }, expectedCode: 'invalid_warning_pct' },
      { costBudget: { warningPct: Number.NaN }, expectedCode: 'invalid_warning_pct' }
    ];
    for (const tc of invalidCases) {
      const res = collector.savePluginSettings({
        webhookNotification: {
          enabled: false,
          provider: 'slack',
          url: 'https://hooks.slack.com/services/T1/B1/SecretToken123456',
          costBudget: tc.costBudget
        }
      }, tmpDir);
      assert.equal(res.ok, false, `Should reject invalid costBudget: ${JSON.stringify(tc.costBudget)}`);
      assert.equal(res.code, tc.expectedCode);
    }

    // Save valid Slack + costBudget settings and verify persistence
    const saveOk = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'slack',
        url: 'https://hooks.slack.com/services/T1/B1/SecretToken123456',
        events: {
          switchSucceeded: true,
          switchFailed: true,
          quotaLow: true,
          costBudgetWarning: true,
          costBudgetExceeded: false
        },
        costBudget: {
          dailyCapUSD: 10,
          monthlyCapUSD: 100.5,
          warningPct: 85
        }
      }
    }, tmpDir);
    assert.equal(saveOk.ok, true);

    const reloaded = collector.getPluginSettings(tmpDir).webhookNotification;
    assert.equal(reloaded.enabled, true);
    assert.equal(reloaded.provider, 'slack');
    assert.ok(reloaded.url.includes('••••'));
    assert.equal(reloaded.events.costBudgetWarning, true);
    assert.equal(reloaded.events.costBudgetExceeded, false);
    assert.deepEqual(reloaded.costBudget, {
      dailyCapUSD: 10,
      monthlyCapUSD: 100.5,
      warningPct: 85
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Threshold boundary math, disabled event/cap suppression, and per-period deduplication across restarts', async () => {
  webhook.resetWebhookCooldownForTest();
  const srv = await createLocalWebhookServer();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-budget-eval-'));
  try {
    const hookUrl = `${srv.baseUrl}/slack-cost`;
    const saveRes = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'slack',
        url: hookUrl,
        events: {
          switchSucceeded: true,
          switchFailed: true,
          quotaLow: true,
          costBudgetWarning: true,
          costBudgetExceeded: true
        },
        costBudget: {
          dailyCapUSD: 10,
          monthlyCapUSD: 100,
          warningPct: 80
        }
      }
    }, tmpDir);
    assert.equal(saveRes.ok, true);

    // 1. Below warning threshold -> 0 alerts
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 7.99,
      monthlySpendUSD: 79.99,
      todayKey: '2026-12-24',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798137600000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 0);

    // 2. Daily reaches 80% ($8.00) -> 1 daily warning
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 8.0,
      monthlySpendUSD: 50.0,
      todayKey: '2026-12-24',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798137610000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 1);
    assert.ok(srv.received[0].jsonBody.text.includes('2026-12-24'));
    assert.ok(srv.received[0].jsonBody.text.includes('$8.00 / $10.00'));

    // 3. Simulated app restart (clear in-memory cooldowns) + refresh at $9.50 -> still suppressed by persisted marker!
    webhook.resetWebhookCooldownForTest();
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 9.5,
      monthlySpendUSD: 51.5,
      todayKey: '2026-12-24',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798137700000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 1, 'Daily warning must not re-fire across app restarts');

    // 4. Daily reaches 100% ($10.00) and monthly reaches 80% ($80.00) -> 2 new alerts
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 10.0,
      monthlySpendUSD: 80.0,
      todayKey: '2026-12-24',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798137800000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 3);

    // 5. Persisted markers contain exact keys
    const settingsAfter = collector.loadCustomPlanSettings(tmpDir);
    const markers = settingsAfter.uiPreferences.costBudgetAlertMarkers;
    assert.ok(markers['daily:2026-12-24:warning']);
    assert.ok(markers['daily:2026-12-24:exceeded']);
    assert.ok(markers['monthly:2026-12:warning']);
    assert.equal(markers['monthly:2026-12:exceeded'], undefined);

    // 6. Repeat at $12 daily / $85 monthly -> suppressed
    webhook.resetWebhookCooldownForTest();
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 12.0,
      monthlySpendUSD: 85.0,
      todayKey: '2026-12-24',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798137900000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 3);

    // 7. Next calendar day (2026-12-25) fires daily alert again, while monthly warning stays suppressed until 100%
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 8.5,
      monthlySpendUSD: 100.0,
      todayKey: '2026-12-25',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798224000000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 5);
    const markersDay2 = collector.loadCustomPlanSettings(tmpDir).uiPreferences.costBudgetAlertMarkers;
    assert.ok(markersDay2['daily:2026-12-25:warning']);
    assert.ok(markersDay2['monthly:2026-12:exceeded']);

    // 8. Disabled cost event checkboxes suppress cost alerts without affecting switch_succeeded
    collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'slack',
        url: hookUrl,
        events: {
          switchSucceeded: true,
          switchFailed: true,
          quotaLow: true,
          costBudgetWarning: false,
          costBudgetExceeded: false
        },
        costBudget: { dailyCapUSD: 5, monthlyCapUSD: 50, warningPct: 80 }
      }
    }, tmpDir);
    await collector.evaluateCostBudgetAlertsAsync({
      dailySpendUSD: 20,
      monthlySpendUSD: 200,
      todayKey: '2026-12-26',
      monthPrefix: '2026-12',
      targetDir: tmpDir,
      nowMs: 1798310400000,
      sendOptions: { maxRetries: 0 }
    });
    assert.equal(srv.received.length, 5, 'Disabled cost checkboxes must suppress cost alerts');

    const rawCfg = collector.loadRawWebhookNotificationConfig(tmpDir);
    const swRes = await webhook.sendWebhookNotification(rawCfg, {
      event: 'switch_succeeded',
      fromAccount: 'a@example.com',
      toAccount: 'b@example.com',
      nowMs: 1798310410000
    }, { maxRetries: 0 });
    assert.equal(swRes.ok, true);
    assert.equal(swRes.skipped, false);
    assert.equal(srv.received.length, 6, 'Existing switch_succeeded webhook must continue working');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('collectTokenHistoryAsync computes costEstimateToday alongside costEstimateCurrentMonth and dispatches async alert', async () => {
  webhook.resetWebhookCooldownForTest();
  const srv = await createLocalWebhookServer();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-collector-cost-'));
  try {
    const todayKey = collector.formatLocalDateKey(new Date());
    const nowIso = new Date().toISOString();

    collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'slack',
        url: `${srv.baseUrl}/collector-slack`,
        events: {
          switchSucceeded: true,
          switchFailed: true,
          quotaLow: true,
          costBudgetWarning: true,
          costBudgetExceeded: true
        },
        costBudget: {
          dailyCapUSD: 1,
          monthlyCapUSD: 0,
          warningPct: 80
        }
      }
    }, tmpDir);

    // Seed a priced ledger call for today whose cost exceeds $1
    const ledgerPath = collector.getPricingLedgerPath(tmpDir);
    collector.recordModelCalls([
      {
        callId: 'evt-today-cost-1',
        date: todayKey,
        timestamp: Date.now(),
        model: 'claude-opus-5-5',
        inputTokens: 400000,
        outputTokens: 50000,
        cacheReadTokens: 0,
        source: 'desktop'
      }
    ], { ledgerPath });

    const snap = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDirs: [],
      disableWsl: true,
      skipSubprocess: true
    });

    assert.ok(snap.costEstimateToday, 'Snapshot must include costEstimateToday');
    assert.ok(snap.summary.costEstimateToday, 'Snapshot summary must include costEstimateToday');
    assert.ok(snap.costEstimateToday.pricedCostUSD >= 1, `Expected daily pricedCostUSD >= 1, got ${snap.costEstimateToday.pricedCostUSD}`);
    assert.ok(snap.costEstimateCurrentMonth.pricedCostUSD >= snap.costEstimateToday.pricedCostUSD);

    // Wait briefly for fire-and-forget async webhook delivery to complete
    const deadline = Date.now() + 3000;
    while (srv.received.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(srv.received.length, 1, 'Async budget alert should dispatch to Slack after collector refresh');
    assert.ok(srv.received[0].jsonBody.text.includes(todayKey));
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Settings UI markup, search index, and 21-language cost budget error resolution', () => {
  const html = contextSettingsUi.buildHostAccountsPageHtml();
  assert.ok(html.includes('<option value="slack"'), 'Provider select must include slack option');
  assert.ok(html.includes('id="ag-ns-chk-wh-cost-warn"'), 'UI must include cost warning checkbox');
  assert.ok(html.includes('id="ag-ns-chk-wh-cost-exceeded"'), 'UI must include cost exceeded checkbox');
  assert.ok(html.includes('id="ag-ns-inp-wh-dailyCap"'), 'UI must include daily cap input');
  assert.ok(html.includes('id="ag-ns-inp-wh-monthlyCap"'), 'UI must include monthly cap input');
  assert.ok(html.includes('id="ag-ns-inp-wh-warningPct"'), 'UI must include warning percentage input');

  const searchItems = contextSettingsUi.buildPluginSettingsSearchIndex({ lang: 'en' });
  const whItem = searchItems.find((it) => it.id === 'accountsPage.webhookNotification');
  assert.ok(whItem && whItem.keywords.includes('slack'));

  // Verify 21-language error resolution for new cost budget error codes
  const i18nPath = path.join(__dirname, '..', 'src', 'renderer', 'i18n.js');
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  const localeBundles = {};
  for (const fn of fs.readdirSync(localesDir)) {
    if (fn.endsWith('.json')) {
      localeBundles[fn.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(localesDir, fn), 'utf8'));
    }
  }
  const i18nCode = fs.readFileSync(i18nPath, 'utf8');
  const ctx = {
    Object, Array, String, Number, Boolean, Set, Map, RegExp, Math, JSON, Date, console,
    currentPanelLanguage: 'en',
    AG_LOCALE_BUNDLES: localeBundles,
    window: { AG_LOCALE_BUNDLES: localeBundles },
    globalThis: {}
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${i18nCode}\n;globalThis.__resolveWhErr = resolveWebhookErrorText; globalThis.__langs = PANEL_LANGUAGES;`, ctx);

  const nonCjkLangs = ctx.__langs
    .map((l) => l.code)
    .filter((c) => !['zh-CN', 'zh-TW', 'ja'].includes(c));
  for (const langCode of nonCjkLangs) {
    for (const code of ['invalid_cost_budget', 'invalid_warning_pct']) {
      const msg = ctx.__resolveWhErr({ ok: false, code, error: '费用上限必须为大于等于 0 的有效数字' }, langCode);
      assert.ok(msg && !msg.startsWith('ns.webhook.'), `${langCode} / ${code} must resolve`);
      assert.equal(/[\u4e00-\u9fff]/.test(msg), false, `${langCode} / ${code} must not leak Chinese: ${msg}`);
    }
  }
});
