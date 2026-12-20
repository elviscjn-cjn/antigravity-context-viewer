'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const pricing = require('../lib/model-pricing');
const icons = require('../lib/model-icons');
const proxy = require('../lib/meter-proxy');
const { runLaunchProxyProbe } = require('../lib/launch-proxy-probe');
const webhook = require('../lib/meter-webhook');
const quotaAutoStart = require('../lib/meter-quota-autostart');

test('W5-C 1: model-pricing 10,000 次计价与模型匹配 LRU 缓存一致性、安全拷贝及 Claude 5 / 5.5 严格语义', () => {
  pricing.clearPricingCacheForTest();

  const customCfgA = {
    providers: [
      {
        id: 'prov-a',
        models: [
          { id: 'claude-opus-5', slot: 1601, label: 'Claude Opus 5' },
          { id: 'claude-opus-5-5', slot: 1602, label: 'Claude Opus 5.5' },
          { id: 'claude-sonnet-5', slot: 1603, label: 'Claude Sonnet 5' },
          { id: 'claude-sonnet-5-5', slot: 1604, label: 'Claude Sonnet 5.5' },
          { id: 'deepseek-flash', slot: 1605, label: 'DeepSeek Flash' },
          { id: 'gpt-6.3-astra', slot: 1606, label: 'Astra Custom', pricing: { input: 9.5, cache: 0.5, output: 42 } }
        ]
      }
    ]
  };

  const matcherA1 = pricing.index(customCfgA);
  const matcherA2 = pricing.index(customCfgA);
  assert.equal(matcherA1, matcherA2, '自定义覆盖表签名未变时应 O(1) 复用已构建索引');

  // 严格区分 Claude 5 与 Claude 5.5 价格规格，包括 legacy custom-hermes 路径
  const opus5 = matcherA1({ model: 'custom-hermes-x-claude-opus-5-abc-high' });
  const opus55 = matcherA1({ model: 'custom-hermes-x-claude-opus-5-5-abc-high' });
  assert.equal(opus5.id, 'claude-opus-5');
  assert.equal(opus5.pricing.input, 5);
  assert.equal(opus5.pricing.output, 25);
  assert.equal(opus5.pricing.cache, 0.5);

  assert.equal(opus55.id, 'claude-opus-5-5');
  assert.equal(opus55.pricing.input, 4);
  assert.equal(opus55.pricing.output, 20);
  assert.equal(opus55.pricing.cache, 0.2);

  const sonnet5 = matcherA1({ modelExactId: 'model_placeholder_m1603' });
  const sonnet55 = matcherA1({ modelExactId: 'model_placeholder_m1604' });
  assert.equal(sonnet5.pricing.cache, 0.2);
  assert.equal(sonnet55.pricing.cache, 0.1);

  // 返回对象应为安全拷贝：外部修改不影响后续 LRU 命中结果
  const firstAstra = matcherA1({ modelExactId: 'model_placeholder_m1606' });
  assert.equal(firstAstra.pricing.input, 9.5);
  firstAstra.label = 'MUTATED';
  firstAstra.pricing.input = 99999;
  const secondAstra = matcherA1({ modelExactId: 'model_placeholder_m1606' });
  assert.equal(secondAstra.label, 'Astra Custom');
  assert.equal(secondAstra.pricing.input, 9.5);

  // 覆盖表价格变更后签名失效，立即返回最新自定义费率
  const customCfgB = {
    providers: [
      {
        id: 'prov-a',
        models: [
          { id: 'gpt-6.3-astra', slot: 1606, label: 'Astra Custom', pricing: { input: 12.25, cache: 0.75, output: 48 } }
        ]
      }
    ]
  };
  const matcherB = pricing.index(customCfgB);
  assert.notEqual(matcherB, matcherA1);
  assert.equal(matcherB({ modelExactId: 'model_placeholder_m1606' }).pricing.input, 12.25);

  // 10,000 次混合账本匹配与峰谷电价计算基准
  const sampleCalls = [
    { modelExactId: 'model_placeholder_m1601', inputTokens: 12000, cacheReadTokens: 8000, outputTokens: 2000, ts: Date.UTC(2026, 11, 15, 2, 30) },
    { modelExactId: 'model_placeholder_m1602', inputTokens: 12000, cacheReadTokens: 8000, outputTokens: 2000, ts: Date.UTC(2026, 11, 15, 2, 30) },
    { modelExactId: 'model_placeholder_m1605', responseModel: 'deepseek-v4.1-flash-1214', inputTokens: 50000, cacheReadTokens: 100000, outputTokens: 4000, ts: Date.UTC(2026, 11, 15, 2, 30) },
    { modelExactId: 'model_placeholder_m1606', inputTokens: 300000, cacheReadTokens: 10000, outputTokens: 5000, ts: Date.UTC(2026, 11, 15, 5, 0) },
    { model: 'custom-hermes-n-claude-opus-5-5-tail-high', inputTokens: 5000, outputTokens: 1500, ts: Date.UTC(2026, 11, 15, 11, 0) }
  ];

  // 计算单轮基线结果
  const expectedCosts = sampleCalls.map((c) => {
    const m = matcherA1(c);
    return pricing.quote(m.pricing, c, c.ts).costUSD;
  });

  const startedAt = Date.now();
  let sum = 0;
  for (let i = 0; i < 10000; i += 1) {
    const idx = i % sampleCalls.length;
    const c = sampleCalls[idx];
    const m = matcherA1(c);
    const q = pricing.quote(m.pricing, c, c.ts);
    assert.equal(q.costUSD, expectedCosts[idx]);
    sum += q.costUSD;
  }
  const elapsedMs = Date.now() - startedAt;
  assert.ok(sum > 0);
  assert.ok(elapsedMs < 1500, `10,000 次账本计价应在 1500ms 内完成，实际耗时 ${elapsedMs}ms`);
});

test('W5-C 2: model-icons 10,000 次后缀剥离、品牌识别与 SVG Data URI 记忆化一致性与吞吐基准', () => {
  const inputs = [
    { raw: 'GPT 5.4 (High)', meta: { id: 'openai/gpt-5.4-high', label: 'GPT 5.4 (High)' }, brand: 'openai', theme: 'dark' },
    { raw: 'DeepSeek V4.1 Flash · Max', meta: { id: 'deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash · Max' }, brand: 'deepseek', theme: 'light' },
    { raw: 'Claude Opus 5.5 高思考', meta: { id: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5 高思考' }, brand: 'claude', theme: 'dark' },
    { raw: 'Gemini 4 Neon Extra High', meta: { id: 'gemini-4-neon', label: 'Gemini 4 Neon Extra High' }, brand: 'gemini', theme: 'light' },
    { raw: 'Qwen 3 Coder (Low)', meta: { id: 'qwen-3-coder', baseUrl: 'https://dashscope.aliyuncs.com/v1' }, brand: 'qwen', theme: 'dark' },
    { raw: 'Custom Gateway Model', meta: { id: 'my-internal-model', baseUrl: 'https://gateway.example.com/v1' }, brand: 'custom', theme: 'light' }
  ];

  icons.clearModelIconCachesForTest();
  const coldResults = inputs.map((item) => ({
    stripped: icons.stripThinkingEffortSuffix(item.raw),
    brand: icons.resolveModelBrand(item.meta),
    uri: icons.getBrandSvgDataUri(item.brand, item.theme)
  }));

  for (let i = 0; i < inputs.length; i += 1) {
    assert.equal(coldResults[i].brand, inputs[i].brand);
    assert.ok(coldResults[i].uri.startsWith('data:image/svg+xml;charset=utf-8,'));
  }

  const startedAt = Date.now();
  for (let i = 0; i < 10000; i += 1) {
    const idx = i % inputs.length;
    const item = inputs[idx];
    assert.equal(icons.stripThinkingEffortSuffix(item.raw), coldResults[idx].stripped);
    assert.equal(icons.resolveModelBrand(item.meta), coldResults[idx].brand);
    assert.equal(icons.getBrandSvgDataUri(item.brand, item.theme), coldResults[idx].uri);
  }
  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 1000, `10,000 次品牌图标与 Data URI 缓存解析应在 1000ms 内完成，实际耗时 ${elapsedMs}ms`);
});

test('W5-C 3: 本地代理探测成功/超时/取消确定性销毁 socket，且无悬挂句柄与遗漏 windowsHide', async (t) => {
  // 1) 真实本地端口连接成功 -> 探测完成后服务端连接立即关闭
  const activeServerSockets = new Set();
  const tcpServer = net.createServer((sock) => {
    activeServerSockets.add(sock);
    sock.on('close', () => activeServerSockets.delete(sock));
  });
  await new Promise((resolve) => tcpServer.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const s of activeServerSockets) { try { s.destroy(); } catch { } }
    await new Promise((resolve) => tcpServer.close(resolve));
  });

  const okRes = await proxy.probeLocalProxySocket(`http://127.0.0.1:${tcpServer.address().port}`, { timeoutMs: 1000 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.reachable, true);
  for (let i = 0; i < 30 && activeServerSockets.size > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(activeServerSockets.size, 0, '探测成功后客户端 socket 应已销毁关闭');

  // 2) 超时分支：模拟永不触发 connect 的半开 socket，验证超时立刻 destroy()
  let createdFakeSock = null;
  let destroyCalls = 0;
  const fakeConnect = () => {
    const sock = new EventEmitter();
    sock.destroyed = false;
    sock.setTimeout = () => sock;
    sock.destroy = () => {
      destroyCalls += 1;
      sock.destroyed = true;
      sock.emit('close');
    };
    createdFakeSock = sock;
    return sock;
  };
  const timeoutRes = await proxy.probeLocalProxySocket('http://127.0.0.1:7897', {
    timeoutMs: 60,
    _connect: fakeConnect
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.errorCode, 'proxy_probe_timeout');
  assert.equal(createdFakeSock.destroyed, true);
  assert.equal(destroyCalls, 1);

  // 3) AbortSignal 取消分支：立即销毁 socket
  destroyCalls = 0;
  const ac = new AbortController();
  const pendingProbe = proxy.probeLocalProxySocket('http://127.0.0.1:7897', {
    timeoutMs: 5000,
    signal: ac.signal,
    _connect: fakeConnect
  });
  setTimeout(() => ac.abort(), 20);
  const abortedRes = await pendingProbe;
  assert.equal(abortedRes.ok, false);
  assert.equal(abortedRes.errorCode, 'proxy_probe_aborted');
  assert.equal(createdFakeSock.destroyed, true);
  assert.equal(destroyCalls, 1);

  // 4) openHttpConnectTunnel 超时确定性关闭服务端连接
  const hangSockets = new Set();
  const hangProxy = net.createServer((sock) => {
    hangSockets.add(sock);
    sock.resume();
    sock.on('close', () => hangSockets.delete(sock));
  });
  await new Promise((resolve) => hangProxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const s of hangSockets) { try { s.destroy(); } catch { } }
    await new Promise((resolve) => hangProxy.close(resolve));
  });

  const parsedHang = proxy.parseAndValidateProxyUrl(`http://127.0.0.1:${hangProxy.address().port}`);
  await assert.rejects(
    proxy.openHttpConnectTunnel(parsedHang, 'example.com', 443, 80),
    /CONNECT 超时/
  );
  for (let i = 0; i < 30 && hangSockets.size > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(hangSockets.size, 0, 'HTTP CONNECT 超时后服务端不应残留悬挂 socket');

  // 5) launch-proxy-probe 硬超时兜底与凭据脱敏
  const probeTimeout = await runLaunchProxyProbe(
    ['--url', 'http://alice:super-secret@127.0.0.1:7897', '--max-wait', '200'],
    {
      hardTimeoutMs: 60,
      probeProxyForLaunch: () => new Promise(() => { /* intentionally never settles */ })
    }
  );
  assert.equal(probeTimeout.exitCode, 2);
  assert.equal(probeTimeout.payload.bypassed, true);
  assert.equal(probeTimeout.payload.reason, 'proxy_probe_timeout');
  assert.equal(probeTimeout.payload.proxyUrlRedacted, 'http://127.0.0.1:7897');
  assert.ok(!JSON.stringify(probeTimeout.payload).includes('super-secret'));

  // 6) 静态审计 meter-proxy.js 中每处外部命令调用均携带 windowsHide: true
  const proxyLines = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-proxy.js'), 'utf8').split(/\r?\n/);
  const execCallIndices = [];
  for (let i = 0; i < proxyLines.length; i += 1) {
    if (/\b(?:execFileSyncFn|run)\s*\(\s*['"]/.test(proxyLines[i])) {
      execCallIndices.push(i);
    }
  }
  assert.ok(execCallIndices.length >= 4, '应覆盖 meter-proxy.js 中的全部外部命令调用');
  for (const idx of execCallIndices) {
    const snippet = proxyLines.slice(idx, Math.min(proxyLines.length, idx + 10)).join('\n');
    assert.match(snippet, /windowsHide\s*:\s*true/, `外部命令调用缺少 windowsHide: true (line ${idx + 1})`);
  }
});

test('W5-C 4: Webhook 慢滴总超时销毁、错误日志 URL 密钥脱敏与同告警键短窗口幂等抑制', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  // 1) scrubSensitiveText 对完整 Webhook URL 的 Query Token 与 Secret 路径段自动掩码
  const leakedLog = [
    'Failed POST https://oapi.dingtalk.com/robot/send?access_token=dingtalk_secret_token_9876543210',
    'wecom https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wecom-secret-key-abcdef1234',
    'discord https://discord.com/api/webhooks/123456789/SuperSecretDiscordTokenXYZ999',
    'feishu https://open.feishu.cn/open-apis/bot/v2/hook/11112222-3333-4444-5555-666677778888',
    'raw query token=raw_secret_value_777&api_key=my_api_key_secret_888'
  ].join(' | ');
  const scrubbed = webhook.scrubSensitiveText(leakedLog, 600);
  for (const rawSecret of [
    'dingtalk_secret_token_9876543210',
    'wecom-secret-key-abcdef1234',
    'SuperSecretDiscordTokenXYZ999',
    '11112222-3333-4444-5555-666677778888',
    'raw_secret_value_777',
    'my_api_key_secret_888'
  ]) {
    assert.ok(!scrubbed.includes(rawSecret), `脱敏输出不应包含明文密钥: ${rawSecret}`);
  }
  assert.ok(scrubbed.includes(webhook.WEBHOOK_MASK_MARKER));

  // 2) 本地服务端测试：慢滴响应总超时销毁 + 500 响应体回显敏感 URL 自动脱敏 + 短窗口防风暴去重
  let slowConnClosed = false;
  let slowDripTimer = null;
  let receivedAlertPosts = 0;

  const server = http.createServer((req, res) => {
    req.resume();
    if (req.url.startsWith('/slow-drip')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{');
      slowDripTimer = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) {
          try { res.write(' '); } catch { }
        }
      }, 25);
      req.socket.on('close', () => {
        slowConnClosed = true;
        if (slowDripTimer) { clearInterval(slowDripTimer); slowDripTimer = null; }
      });
      return;
    }
    if (req.url.startsWith('/err-echo')) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Upstream error on https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=ultra-secret-wecom-key-4242');
      return;
    }
    receivedAlertPosts += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    if (slowDripTimer) { clearInterval(slowDripTimer); slowDripTimer = null; }
    await new Promise((resolve) => server.close(resolve));
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 2a) 慢滴流即使每 25ms 有字节写入，也必须在总超时 120ms 内被硬超时销毁
  const t0 = Date.now();
  const slowRes = await webhook.sendWebhookNotification(
    { enabled: true, provider: 'generic', url: `${baseUrl}/slow-drip` },
    { event: 'test_ping' },
    { timeoutMs: 120, maxRetries: 0 }
  );
  const slowElapsed = Date.now() - t0;
  assert.equal(slowRes.ok, false);
  assert.equal(slowRes.code, 'timeout');
  assert.ok(slowElapsed < 1000, `慢滴响应应在总超时内中止，实际耗时 ${slowElapsed}ms`);
  for (let i = 0; i < 30 && !slowConnClosed; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(slowConnClosed, true, '总超时后应销毁底层连接并通知对端关闭');

  // 2b) 500 响应体中包含的 Webhook URL 敏感 token 在返回的 error 文案中被自动脱敏
  const errEchoRes = await webhook.sendWebhookNotification(
    { enabled: true, provider: 'generic', url: `${baseUrl}/err-echo?token=query-secret-9999` },
    { event: 'test_ping' },
    { maxRetries: 0 }
  );
  assert.equal(errEchoRes.ok, false);
  assert.equal(errEchoRes.code, 'http_status');
  assert.ok(!errEchoRes.error.includes('ultra-secret-wecom-key-4242'));
  assert.ok(errEchoRes.error.includes(webhook.WEBHOOK_MASK_MARKER));

  // 2c) 同告警键短窗口重复触发幂等抑制（防风暴）
  const cfg = {
    enabled: true,
    provider: 'generic',
    url: `${baseUrl}/alert`,
    events: { switchSucceeded: true, switchFailed: true, quotaLow: true }
  };
  const nowBase = Date.UTC(2026, 11, 20, 10, 0, 0);
  const ev = {
    event: 'switch_failed',
    fromAccount: 'user.a@example.com',
    poolLabel: 'Gemini 5H',
    reason: 'no_backup_account',
    alertKey: 'switch-failed:user-a:gemini-5h',
    nowMs: nowBase
  };

  const [r1, r2, r3] = await Promise.all([
    webhook.sendWebhookNotification(cfg, ev, { maxRetries: 0, dedupeWindowMs: 5000 }),
    webhook.sendWebhookNotification(cfg, ev, { maxRetries: 0, dedupeWindowMs: 5000 }),
    webhook.sendWebhookNotification(cfg, { ...ev, nowMs: nowBase + 2000 }, { maxRetries: 0, dedupeWindowMs: 5000 })
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r1.skipped, false);
  assert.equal(r2.skipped, true);
  assert.equal(r2.reason, 'alert_deduped');
  assert.equal(r3.skipped, true);
  assert.equal(r3.reason, 'alert_deduped');
  assert.equal(receivedAlertPosts, 1, '短窗口内同告警键并发触发只应发出 1 次请求');

  // 超过防抖窗口后允许再次发送
  const rAfter = await webhook.sendWebhookNotification(
    cfg,
    { ...ev, nowMs: nowBase + 6000 },
    { maxRetries: 0, dedupeWindowMs: 5000 }
  );
  assert.equal(rAfter.ok, true);
  assert.equal(rAfter.skipped, false);
  assert.equal(receivedAlertPosts, 2);
});

test('W5-C 5: quota-autostart 并发重入互斥、调度器定时器 unref 与 dispose 立即清理挂起等待', async (t) => {
  // 1) createQuotaAutoStartScheduler: 定时器 unref + 并发 tick 互斥 + 幂等启停
  let unrefCalled = false;
  let clearedCount = 0;
  let intervalCb = null;
  let runningTicks = 0;
  let maxConcurrentTicks = 0;
  let releaseTick = null;

  const sched = quotaAutoStart.createQuotaAutoStartScheduler({
    intervalMs: 100,
    setIntervalFn: (fn) => {
      intervalCb = fn;
      return {
        unref() { unrefCalled = true; }
      };
    },
    clearIntervalFn: () => { clearedCount += 1; },
    onTick: async () => {
      runningTicks += 1;
      maxConcurrentTicks = Math.max(maxConcurrentTicks, runningTicks);
      await new Promise((resolve) => { releaseTick = resolve; });
      runningTicks -= 1;
      return { ok: true };
    }
  });

  assert.equal(sched.start(), true);
  assert.equal(sched.start(), false, '重复 start 应保持幂等，不叠加多个定时器');
  assert.equal(unrefCalled, true, '调度定时器必须调用 unref() 避免阻塞退出');

  // 模拟连续多次定时器脉冲重入
  const p1 = sched.runTick();
  intervalCb();
  const pSkipped = await sched.runTick();
  assert.equal(pSkipped.skipped, 'in_flight');
  assert.equal(sched.isInFlight(), true);
  assert.equal(maxConcurrentTicks, 1, '上一轮 tick 未结束时不允许重入执行');

  releaseTick();
  await p1;
  assert.equal(sched.isInFlight(), false);

  sched.dispose();
  assert.equal(clearedCount, 1);
  assert.equal((await sched.runTick()).skipped, 'disposed');

  // 2) 多 pool 同账号并发 evaluateAndTrigger 互斥 + dispose 立即唤醒取消 15s 验证等待定时器
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w5c-qas-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const nowMs = Date.now();
  const account = 'acct_0123456789abcdef';
  const source = 'host_quota_summary';
  const fullBucket = { remainingFraction: 1, hasResetTime: false, resetAtMs: null, source };
  const multiPoolSnap = {
    source,
    isFresh: true,
    accountScopeKey: account,
    fetchedAtMs: nowMs,
    clientModelConfigs: [
      { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' },
      { modelId: 'claude-haiku-4', label: 'Claude Haiku 4' }
    ],
    pools: {
      shared_gemini_main: { source, buckets: { weekly: fullBucket, '5h': fullBucket } },
      shared_3p_pool: { source, buckets: { weekly: fullBucket, '5h': fullBucket } }
    }
  };

  let triggerSentCount = 0;
  let notifySent = null;
  const sentPromise = new Promise((resolve) => { notifySent = resolve; });

  const ctrl = quotaAutoStart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => ({
      weeklyEnabled: true,
      fiveHourEnabled: false,
      enabledPools: ['shared_gemini_main', 'shared_3p_pool']
    }),
    nowFn: () => nowMs,
    verifyAfterMs: 15000, // 使用默认真实 unref 定时器，测试 dispose 立即中断释放
    listRunningConversations: async () => [],
    invokeTrigger: async () => {
      triggerSentCount += 1;
      notifySent();
      return { ok: true };
    },
    fetchQuota: async () => multiPoolSnap
  });

  const run1 = ctrl.evaluateAndTrigger(multiPoolSnap);
  await sentPromise;
  // 此时 run1 正在 15s 验证等待中，同一 scope 再次并发调用必须立刻返回 in_flight，不会并发触发第二个 pool
  const run2 = await ctrl.evaluateAndTrigger(multiPoolSnap);
  assert.equal(run2.skipped, 'in_flight');
  assert.equal(triggerSentCount, 1);

  const disposeStart = Date.now();
  ctrl.dispose();
  const r1 = await run1;
  const disposeElapsed = Date.now() - disposeStart;
  assert.ok(disposeElapsed < 500, `dispose() 应立即取消 15s 验证等待定时器，实际耗时 ${disposeElapsed}ms`);
  assert.equal(r1.results[0].result, 'verification_cancelled');
  assert.equal(triggerSentCount, 1);
});
