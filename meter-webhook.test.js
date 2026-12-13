'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const webhook = require('./meter-webhook');
const collector = require('./meter-collector');
const accountsMod = require('./meter-accounts');
const contextSettingsUi = require('./src/renderer/context-settings-ui');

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

test('V21-P0-2 (1): SSRF 严格拦截非回环 http、云元数据网段 169.254/fe80/0.0.0.0、内嵌凭据与非安全协议', () => {
  const blockedUrls = [
    'http://example.com/hook',
    'https://169.254.169.254/latest/meta-data/',
    'https://[fe80::1]/hook',
    'https://0.0.0.0:8080/hook',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://user:secret@hooks.slack.com/services/T0/B0/X0',
    'file:///etc/passwd',
    'ftp://example.com/hook',
    'https://2852039166/latest'
  ];
  for (const bad of blockedUrls) {
    const res = webhook.validateWebhookTargetUrl(bad);
    assert.equal(res.ok, false, `URL 必须被 SSRF 拦截: ${bad}`);
  }

  const allowedUrls = [
    'https://api.day.app/MyDeviceKey12345678',
    'https://api.telegram.org/bot123456:ABC-DEF1234/sendMessage?chat_id=1001',
    'https://open.feishu.cn/open-apis/bot/v2/hook/11111111-2222-3333-4444-555555555555',
    'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcdef1234567890',
    'https://discord.com/api/webhooks/123456789/superSecretTokenValue9876',
    'http://127.0.0.1:18999/local-test',
    'http://localhost:18999/local-test'
  ];
  for (const good of allowedUrls) {
    const res = webhook.validateWebhookTargetUrl(good);
    assert.equal(res.ok, true, `合法 URL 应放行: ${good} (err=${res.error})`);
  }
});

test('V21-P0-2 (2): 本地 http.createServer 实测 6 种平台模板 (generic/bark/telegram/feishu/wecom/discord) 载荷结构与 5xx 单次重试', async () => {
  let failOnce = false;
  const srv = await createLocalWebhookServer((rec, res) => {
    if (failOnce) {
      failOnce = false;
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad Gateway');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });

  try {
    const providers = ['generic', 'bark', 'telegram', 'feishu', 'wecom', 'discord'];
    for (const p of providers) {
      webhook.resetWebhookCooldownForTest();
      const sendRes = await webhook.sendWebhookNotification({
        enabled: true,
        provider: p,
        url: `${srv.baseUrl}/hook/${p}`,
        telegramChatId: p === 'telegram' ? '-100987654' : '',
        events: { switchSucceeded: true, switchFailed: true, quotaLow: true }
      }, {
        event: 'switch_succeeded',
        fromAccount: 'alice.full.name@gmail.com',
        toAccount: 'bob.target@gmail.com',
        poolLabel: 'Gemini 5H',
        remainingPct: 7.5,
        resetAtIso: '2026-12-13T10:00:00Z',
        nowMs: 1765600000000
      }, { retryDelayMs: 10 });

      assert.equal(sendRes.ok, true, `${p} 发送应返回 ok=true`);
      assert.equal(sendRes.statusCode, 200);
    }

    assert.equal(srv.received.length, 6);
    const byUrl = new Map(srv.received.map((r) => [r.url, r.jsonBody]));

    // 1. generic
    const g = byUrl.get('/hook/generic');
    assert.equal(g.event, 'switch_succeeded');
    assert.equal(g.fromAccount, 'al***@gmail.com');
    assert.equal(g.toAccount, 'bo***@gmail.com');
    assert.equal(g.poolLabel, 'Gemini 5H');
    assert.equal(g.remainingPct, 7.5);
    assert.ok(typeof g.title === 'string' && typeof g.message === 'string');

    // 2. bark
    const b = byUrl.get('/hook/bark');
    assert.equal(b.group, 'Antigravity');
    assert.ok(b.title.includes('Antigravity') && b.body.includes('al***@gmail.com'));

    // 3. telegram
    const tg = byUrl.get('/hook/telegram');
    assert.equal(tg.chat_id, '-100987654');
    assert.equal(tg.disable_web_page_preview, true);
    assert.ok(tg.text.includes('al***@gmail.com'));

    // 4. feishu
    const fsBody = byUrl.get('/hook/feishu');
    assert.equal(fsBody.msg_type, 'text');
    assert.ok(fsBody.content.text.includes('bo***@gmail.com'));

    // 5. wecom
    const wcBody = byUrl.get('/hook/wecom');
    assert.equal(wcBody.msgtype, 'text');
    assert.ok(wcBody.text.content.includes('Gemini 5H'));

    // 6. discord
    const dcBody = byUrl.get('/hook/discord');
    assert.ok(dcBody.content.startsWith('**[Antigravity]') && dcBody.content.includes('al***@gmail.com'));

    // 验证 502 最多重试 1 次后恢复成功
    failOnce = true;
    const retryRes = await webhook.sendWebhookNotification({
      enabled: true,
      provider: 'generic',
      url: `${srv.baseUrl}/hook/retry-check`
    }, { event: 'test_ping' }, { retryDelayMs: 15 });
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.attempts, 2, '首次 502 后应仅重试 1 次即第 2 次成功');
  } finally {
    await srv.close();
  }
});

test('V21-P0-2 (3): 切号成功/失败/低额度全链路集成 —— 零 token 与零完整邮箱泄漏、quota_low 防轰炸冷却与设置 URL 掩码防窥', async () => {
  webhook.resetWebhookCooldownForTest();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-webhook-int-'));
  const srv = await createLocalWebhookServer();

  try {
    // 1. 测试设置持久化、SSRF 保存拦截与 URL 掩码防窥
    const badSave = collector.savePluginSettings({
      webhookNotification: { enabled: true, provider: 'generic', url: 'http://example.com/hook' }
    }, tmpDir);
    assert.equal(badSave.ok, false, 'savePluginSettings 必须拦截非回环 http URL');

    const secretTgUrl = 'https://api.telegram.org/bot123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11/sendMessage?chat_id=7788';
    const okSaveTg = collector.savePluginSettings({
      webhookNotification: { enabled: true, provider: 'telegram', url: secretTgUrl }
    }, tmpDir);
    assert.equal(okSaveTg.ok, true);
    const pubSettings = collector.getPluginSettings(tmpDir);
    assert.ok(!pubSettings.webhookNotification.url.includes('ABC-DEF1234ghIkl'), 'getPluginSettings 回显必须掩码隐藏密钥');
    assert.ok(!pubSettings.uiPreferences.webhookNotification.url.includes('ABC-DEF1234ghIkl'), 'uiPreferences 回显同样必须掩码隐藏密钥');
    assert.ok(pubSettings.webhookNotification.url.includes('••••'), '掩码串应包含 ••••');

    // 前端未修改掩码串直接保存其他字段 -> 后端真实 URL 必须保留
    const keepMaskedSave = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'telegram',
        url: pubSettings.webhookNotification.url,
        events: { switchSucceeded: true, switchFailed: true, quotaLow: false }
      }
    }, tmpDir);
    assert.equal(keepMaskedSave.ok, true);
    assert.equal(collector.loadRawWebhookNotificationConfig(tmpDir).url, secretTgUrl, '未改掩码值保存时必须无损保留后端原 URL');

    // 切换为本地测试服务器 URL 用于真实切号与低额度触发验证
    const localHookUrl = `${srv.baseUrl}/autoswitch-events`;
    assert.equal(collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'generic',
        url: localHookUrl,
        events: { switchSucceeded: true, switchFailed: true, quotaLow: true }
      }
    }, tmpDir).ok, true);

    // 2. 初始化隔离 AccountsManager，注入含真实形态 OAuth Token 与完整邮箱的账号
    const secretAccessA = 'ya29.mock_secret_access_token_ALICE_999';
    const secretRefreshA = '1//mock_refresh_token_ALICE_888';
    const secretAccessB = 'ya29.mock_secret_access_token_BOB_777';
    const secretRefreshB = '1//mock_refresh_token_BOB_666';
    const fullEmailA = 'alice.full.name@gmail.com';
    const fullEmailB = 'bob.candidate.account@gmail.com';
    const nowMs = 1765605000000;
    const reset5hIso = new Date(nowMs + 2 * 3600 * 1000).toISOString();

    const makeSnap = (frac5h) => ({
      fetchedAtMs: nowMs - 1000,
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [
            {
              bucketId: 'gemini_5h',
              windowKey: '5h',
              windowShort: '5h',
              remainingFraction: frac5h,
              resetAtMs: Date.parse(reset5hIso),
              resetTimeIso: reset5hIso
            }
          ]
        }
      ]
    });

    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      agDir: tmpDir,
      disableOsKeyring: true
    });
    const store = mgr.loadStore();
    store.activeAccountEmail = fullEmailA;
    store.accounts[fullEmailA] = {
      email: fullEmailA,
      addedAtMs: nowMs - 100000,
      lastQuotaUpdatedAtMs: nowMs - 1000,
      credential: { accessToken: secretAccessA, refreshToken: secretRefreshA, expiryDateMs: nowMs + 3600000 },
      quotaSnapshot: makeSnap(0.05) // 剩余 5% <= 10% 阈值
    };
    store.accounts[fullEmailB] = {
      email: fullEmailB,
      addedAtMs: nowMs - 90000,
      lastQuotaUpdatedAtMs: nowMs - 1000,
      credential: { accessToken: secretAccessB, refreshToken: secretRefreshB, expiryDateMs: nowMs + 3600000 },
      quotaSnapshot: makeSnap(0.92) // 剩余 92% 候选可用
    };
    store.autoSwitch = {
      ...store.autoSwitch,
      enabled: true,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      targets: ['shared_gemini_main:5h'],
      metricMode: 'remaining_pct',
      thresholdPct: 10,
      debounceSec: 0,
      cooldownSec: 0,
      candidates: [fullEmailB]
    };
    mgr.saveStore(store);

    // 2A. 连续两次处于 productionAlertOnly 触发低额度预警 -> quota_low 必须仅发送 1 次！
    await mgr.evaluateAutoSwitch({
      nowMs,
      syncState: 'fresh',
      autoQuotaEnabled: true,
      productionAlertOnly: true,
      _awaitWebhookForTest: true,
      _webhookRetryDelayMs: 10
    });
    await mgr.evaluateAutoSwitch({
      nowMs: nowMs + 5000,
      syncState: 'fresh',
      autoQuotaEnabled: true,
      productionAlertOnly: true,
      _awaitWebhookForTest: true,
      _webhookRetryDelayMs: 10
    });
    const lowEvents = srv.received.filter((r) => r.jsonBody?.event === 'quota_low');
    assert.equal(lowEvents.length, 1, '同一 resetTime 与 30m 冷却期内连续触发两次低额度仅允许发送 1 次请求');

    // 2B. 触发切号成功 (switch_succeeded)
    await mgr.evaluateAutoSwitch({
      nowMs: nowMs + 20000,
      syncState: 'fresh',
      autoQuotaEnabled: true,
      skipCandidateRefresh: true,
      _awaitWebhookForTest: true,
      _webhookRetryDelayMs: 10,
      switchFn: async (targetEmail) => ({ ok: true, email: targetEmail })
    });
    const okEvents = srv.received.filter((r) => r.jsonBody?.event === 'switch_succeeded');
    assert.equal(okEvents.length, 1, '自动切号成功应发送 1 次 switch_succeeded');
    assert.equal(okEvents[0].jsonBody.fromAccount, 'al***@gmail.com');
    assert.equal(okEvents[0].jsonBody.toAccount, 'bo***@gmail.com');

    // 2C. 触发切号失败 (switch_failed)，且错误原因中故意夹带明文 token、完整邮箱与本地路径
    const s2 = mgr.loadStore();
    s2.autoSwitch.enabled = true;
    s2.autoSwitchStatus.lastSwitchAtMs = 0;
    mgr.saveStore(s2);
    await mgr.evaluateAutoSwitch({
      nowMs: nowMs + 40000,
      syncState: 'fresh',
      autoQuotaEnabled: true,
      skipCandidateRefresh: true,
      _awaitWebhookForTest: true,
      _webhookRetryDelayMs: 10,
      switchFn: async () => ({
        ok: false,
        reason: 'write_failed',
        error: `Failed for ${fullEmailA} with token ${secretAccessA} and ${secretRefreshA} at C:\\Users\\alice\\.gemini\\oauth.json`
      })
    });
    const failEvents = srv.received.filter((r) => r.jsonBody?.event === 'switch_failed');
    assert.equal(failEvents.length, 1, '自动切号失败应发送 1 次 switch_failed');

    // 2D. 通过 dispatchAccountsAction 测试前端「发送测试通知」真实后端路径
    const testPingOut = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'test_webhook',
      config: {
        provider: 'generic',
        url: mgr.getOverviewState().webhookNotification.url // 传掩码串也能自动用后端真实 URL 发送测试！
      }
    });
    assert.equal(testPingOut.ok, true);
    assert.equal(testPingOut.statusCode, 200);
    assert.ok(testPingOut.durationMs >= 1);

    // 3. 终极红线核验：遍历服务端收到的每一条原始 HTTP Body，断言 0 token / 0 完整邮箱 / 0 本机路径泄漏！
    assert.equal(srv.received.length, 4);
    for (const reqRec of srv.received) {
      const body = reqRec.rawBody;
      assert.equal(body.includes(secretAccessA), false, `HTTP Body 严禁泄漏 accessToken A: ${body}`);
      assert.equal(body.includes(secretRefreshA), false, `HTTP Body 严禁泄漏 refreshToken A: ${body}`);
      assert.equal(body.includes(secretAccessB), false, `HTTP Body 严禁泄漏 accessToken B: ${body}`);
      assert.equal(body.includes(secretRefreshB), false, `HTTP Body 严禁泄漏 refreshToken B: ${body}`);
      assert.equal(body.includes('ya29.'), false, `HTTP Body 严禁包含 ya29. 前缀: ${body}`);
      assert.equal(body.includes('1//'), false, `HTTP Body 严禁包含 1// 刷新令牌前缀: ${body}`);
      assert.equal(body.includes(fullEmailA), false, `HTTP Body 严禁泄漏未打码完整邮箱 A: ${body}`);
      assert.equal(body.includes(fullEmailB), false, `HTTP Body 严禁泄漏未打码完整邮箱 B: ${body}`);
      assert.equal(body.includes('C:\\Users\\alice'), false, `HTTP Body 严禁泄漏本机文件系统路径: ${body}`);
    }

    // 4. 验证设置模板与 21 语搜索索引包含 Webhook 条目
    const acHtml = contextSettingsUi.buildHostAccountsPageHtml();
    assert.ok(acHtml.includes('id="ag-ac-webhook-details"'), '账号页自动切号区应挂载紧凑 Webhook 折叠区');
    assert.ok(acHtml.includes('id="ag-ns-btn-test-webhook"'), '应提供发送测试通知按钮');
    const searchItems = contextSettingsUi.buildPluginSettingsSearchIndex({ lang: 'nb-NO' });
    assert.ok(searchItems.some((it) => it.id === 'accountsPage.webhookNotification'), '21 语设置搜索索引必须包含 Webhook 通知项');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
