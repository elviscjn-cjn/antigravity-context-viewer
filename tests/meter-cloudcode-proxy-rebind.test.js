'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
const { createLiveRequestHandler } = require('../lib/live-host');
const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');

const ROOT = path.resolve(__dirname, '..');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendProxyPost(port, reqPath, body = '{}') {
  return new Promise((resolve, reject) => {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload))
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function createFakeUpstream({ onStreamGenerate = null, loadCodeAssistDelayMs = 0 } = {}) {
  const seenPaths = [];
  const server = http.createServer((req, res) => {
    seenPaths.push(req.url);
    req.resume();
    if (req.url.includes('streamGenerateContent') && typeof onStreamGenerate === 'function') {
      onStreamGenerate(req, res);
      return;
    }
    if (req.url.includes('fetchAvailableModels')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        models: {
          'gemini-neon': {
            displayName: 'Gemini Neon',
            maxTokens: 1000000,
            maxOutputTokens: 64000,
            modelExperiments: {
              experiments: {
                CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                  stringValue: JSON.stringify({ max_token_limit: '512000' })
                }
              }
            }
          }
        }
      }));
      return;
    }
    const replyOk = () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    };
    if (req.url.includes('loadCodeAssist') && loadCodeAssistDelayMs > 0) {
      const t = setTimeout(replyOk, loadCodeAssistDelayMs);
      t.unref?.();
      return;
    }
    replyOk();
  });
  return { server, seenPaths };
}

test('1. loadCodeAssist 完成后若无后续流量则自动重绑，并屏蔽绑定后回声避免死循环', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const rpcCalls = [];
  const mockApi = {
    origin: 'http://127.0.0.1:63101',
    async rpc(method, payload) {
      rpcCalls.push({ method, payload, at: Date.now() });
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 40,
    postAuthRebindCooldownMs: 60
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: mockApi }
    });
    assert.equal(started.ok, true);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 1);

    // 绑定刚完成 10ms 内的 loadCodeAssist（模拟 SetCloudCodeURL -> resetCaches 回声）不得触发再次重绑
    const echoRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(echoRes.status, 200);
    await sleep(90);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 1, '绑定冷却期内的 loadCodeAssist 回声不得触发重绑');

    // 超过冷却期后，模拟 Antigravity 2.42 每 6 分钟一次的 AuthClient loadCodeAssist（随后 LS 被重置，不再有流量抵达代理）
    const authRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(authRes.status, 200);
    await sleep(90);

    const setUrlCalls = rpcCalls.filter((c) => c.method === 'SetCloudCodeURL');
    assert.equal(setUrlCalls.length, 2, '静默失绑后应自动调用一次 SetCloudCodeURL 重绑');
    assert.equal(setUrlCalls[1].payload?.url, started.localUrl);
    assert.equal(proxy.getStatus().autoRebindCount, 1);

    // 自动重绑后紧接着到来的回声 loadCodeAssist 必须再次被冷却窗口吞掉，绝不死循环
    const postRebindEcho = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(postRebindEcho.status, 200);
    await sleep(90);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 2, '自动重绑后的 loadCodeAssist 回声不得引起重绑循环');

    // 验证重绑后的模型目录响应继续正常改写上限
    const modelsRes = await sendProxyPost(started.port, '/v1internal:fetchAvailableModels');
    assert.equal(modelsRes.status, 200);
    const parsed = JSON.parse(modelsRes.body);
    assert.equal(
      JSON.parse(parsed.models['gemini-neon'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
      '800000'
    );
    assert.equal(proxy.getStatus().rewriteCount, 1);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('2. loadCodeAssist 结束后观察窗口内收到后续代理请求，证明未失绑并取消多余重绑', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 80,
    postAuthRebindCooldownMs: 30,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true
    });
    assert.equal(setCalls.length, 1);

    await sleep(45);
    const lcaRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lcaRes.status, 200);

    // 紧随 loadCodeAssist 后发出 fetchAvailableModels（模拟 CodeAssistClient 正常成对刷新，未触发 UpdateEndpointURL）
    await sleep(15);
    const modelsRes = await sendProxyPost(started.port, '/v1internal:fetchAvailableModels');
    assert.equal(modelsRes.status, 200);
    assert.equal(proxy.getStatus().rewriteCount, 1);

    await sleep(120);
    assert.equal(setCalls.length, 1, '观察窗口内已有后续流量证明 LS 仍在本地代理上，应取消多余 SetCloudCodeURL');
    assert.equal(proxy.getStatus().autoRebindCount, 0);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('3. 流式生成进行中时推迟 post-loadCodeAssist 重绑，待生成结束后再执行', async () => {
  let releaseStream = null;
  let streamStartedResolve = null;
  const streamStarted = new Promise((r) => { streamStartedResolve = r; });

  const { server: upstream } = createFakeUpstream({
    onStreamGenerate: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {"chunk":1}\n\n');
      streamStartedResolve();
      releaseStream = () => {
        res.end('data: {"done":true}\n\n');
      };
    }
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 35,
    postAuthRebindCooldownMs: 25,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true
    });
    assert.equal(setCalls.length, 1);

    await sleep(35);
    // 启动一条进行中的流式生成请求
    const streamPromise = sendProxyPost(started.port, '/v1internal:streamGenerateContent');
    await streamStarted;

    // 流式生成进行期间触发 6 分钟 loadCodeAssist
    const lcaRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lcaRes.status, 200);

    // 即使已超过 postAuthRebindDelayMs，只要流式生成还在进行就不得触发重绑
    await sleep(80);
    assert.equal(setCalls.length, 1, '流式生成尚未结束前不得调用 SetCloudCodeURL');

    // 结束流式生成 -> 推迟的重绑立即补发
    releaseStream();
    const streamRes = await streamPromise;
    assert.equal(streamRes.status, 200);
    await sleep(40);
    assert.equal(setCalls.length, 2, '流式生成结束后应立即执行推迟的重绑');
    assert.equal(setCalls[1], started.localUrl);
  } finally {
    if (releaseStream) {
      try { releaseStream(); } catch { }
    }
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('4. 停用或关闭代理时必须取消待执行的 post-loadCodeAssist 重绑定时器', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 60,
    postAuthRebindCooldownMs: 20,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true
    });
    assert.equal(setCalls.length, 1);

    await sleep(30);
    const lcaRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lcaRes.status, 200);

    // 观察窗口内用户关闭代理，应切回原上游且不再触发任何指向本地端口的残留重绑
    const offRes = await proxy.applyConfig({ enabled: false, syncLs: true });
    assert.equal(offRes.enabled, false);
    assert.equal(setCalls.length, 2);
    assert.equal(setCalls[1], upstreamUrl);

    await sleep(110);
    assert.equal(setCalls.length, 2, '关闭代理后不得触发残留的延迟重绑');
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('5. ensureLanguageServerBound 在同端口静默失绑（流量超时）时兜底重绑，并对离线空转执行指数退避', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const rpcCalls = [];
  const mockApi = {
    origin: 'http://127.0.0.1:63201',
    async rpc(method, payload) {
      rpcCalls.push({ method, payload });
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    trafficStaleAfterMs: 55
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: mockApi }
    });
    assert.equal(started.ok, true);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 1);

    // 刚收到流量时，同端口巡检应跳过
    const m1 = await sendProxyPost(started.port, '/v1internal:fetchAvailableModels');
    assert.equal(m1.status, 200);
    const freshCheck = await proxy.ensureLanguageServerBound({ api: mockApi, minIntervalMs: 0 });
    assert.equal(freshCheck.ok, true);
    assert.equal(freshCheck.rebound, false);

    // 超过 1x 静默阈值（55ms）无任何流量 -> 判定静默失绑并执行同端口重绑
    await sleep(70);
    const staleRebind1 = await proxy.ensureLanguageServerBound({ api: mockApi, minIntervalMs: 0 });
    assert.equal(staleRebind1.ok, true);
    assert.equal(staleRebind1.rebound, true);
    assert.equal(staleRebind1.trafficStale, true);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 2);

    // 若离线仍持续无流量，第 2 次静默重绑应退避到 2x（110ms），70ms 时不应频繁刷 SetCloudCodeURL
    await sleep(70);
    const backedOff = await proxy.ensureLanguageServerBound({ api: mockApi, minIntervalMs: 0 });
    assert.equal(backedOff.ok, true);
    assert.equal(backedOff.rebound, false, '离线持续无流量时应受 2x 退避保护');

    // 再等待超过 2x 阈值 -> 允许再次兜底重绑
    await sleep(55);
    const staleRebind2 = await proxy.ensureLanguageServerBound({ api: mockApi, minIntervalMs: 0 });
    assert.equal(staleRebind2.ok, true);
    assert.equal(staleRebind2.rebound, true);
    assert.equal(staleRebind2.trafficStale, true);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 3);

    // 一旦恢复真实流量，退避计数立刻清零回到 1x（55ms）
    const m2 = await sendProxyPost(started.port, '/v1internal:fetchAvailableModels');
    assert.equal(m2.status, 200);
    await sleep(70);
    const staleAfterRecovery = await proxy.ensureLanguageServerBound({ api: mockApi, minIntervalMs: 0 });
    assert.equal(staleAfterRecovery.ok, true);
    assert.equal(staleAfterRecovery.rebound, true);
    assert.equal(rpcCalls.filter((c) => c.method === 'SetCloudCodeURL').length, 4);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('6. 启动固定端点模式（syncLs: false，如 --cloud_code_endpoint）绝不误发 SetCloudCodeURL', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    fixedEndpoint: true,
    autoRebind: true,
    postAuthRebindDelayMs: 25,
    postAuthRebindCooldownMs: 10,
    trafficStaleAfterMs: 25,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: false,
      skipProbe: true
    });
    assert.equal(started.ok, true);
    assert.equal(started.languageServerConnected, false);

    const lcaRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lcaRes.status, 200);
    await sleep(70);
    assert.equal(setCalls.length, 0, '未通过 SetCloudCodeURL 动态绑定的固定端点不得触发自动重绑');
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('7. sidecars/panel/main.mjs 在仅开启上下文上限代理（无外部模型）且 sidecar-only 模式下也能触发巡检重绑与安全退出还原', async () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidecar-rebind-'));
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevAgDir = process.env.AG_DIR;
  process.env.AG_METER_TEST_MODE = '1';
  process.env.AG_METER_STATE_DIR = tmpState;
  process.env.AG_DIR = path.join(tmpState, 'ag');
  fs.mkdirSync(process.env.AG_DIR, { recursive: true });

  const ensureCalls = [];
  const stopCalls = [];
  const fakeProxy = {
    getStatus: () => ({
      ok: true,
      enabled: true,
      running: true,
      languageServerConnected: true,
      port: 57179,
      localUrl: 'http://127.0.0.1:57179',
      overrides: { '*': 800000 },
      customModels: [],
      rewriteCount: 2
    }),
    ensureLanguageServerBound: async (opts) => {
      ensureCalls.push(opts);
      return { ok: true, rebound: false };
    },
    cancelBootRestore: () => {},
    stop: async (opts) => {
      stopCalls.push(opts);
      return { ok: true, stopped: true };
    }
  };

  let sidecarRt = null;
  try {
    const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
    sidecarRt = await mod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      enableCloudCodeEnsureForTest: true,
      cloudCodeProxy: fakeProxy
    });

    // 切到 sidecar-only 模式后调用轮询循环：即使跳过 CDP 注入也必须执行代理绑定巡检
    await sidecarRt.setNativeMountMode('sidecar-only');
    ensureCalls.length = 0;
    await sidecarRt.runDualModePollCycle();
    assert.equal(ensureCalls.length, 1, 'sidecar-only 模式下轮询周期也应对纯上下文上限代理触发 ensureLanguageServerBound');
    assert.equal(ensureCalls[0]?.connectOptions?.useSidecarEnv, true);

    // /api/snapshot 同样应对纯上下文上限代理触发巡检
    await sidecarRt.dispatchPanelApi('/api/snapshot', {});
    assert.equal(ensureCalls.length, 2, '快照刷新应对纯上下文上限代理触发 ensureLanguageServerBound');
    assert.equal(ensureCalls[1]?.connectOptions?.useSidecarEnv, true);

    await sidecarRt.shutdown({ disposeWindows: false });
    sidecarRt = null;
    assert.equal(stopCalls.length, 1);
    assert.equal(stopCalls[0]?.restoreUpstream, true);
    assert.equal(stopCalls[0]?.rpcOptions?.connectOptions?.useSidecarEnv, true, 'sidecar 退出还原应透传 useSidecarEnv');
  } finally {
    if (sidecarRt) await sidecarRt.shutdown({ disposeWindows: false });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE; else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR; else process.env.AG_METER_STATE_DIR = prevStateDir;
    if (prevAgDir === undefined) delete process.env.AG_DIR; else process.env.AG_DIR = prevAgDir;
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('8. live-host /scan 与 /cloudcode-context-save 对纯上下文代理触发巡检并在 nativeSidecarMode 下透传 useSidecarEnv', async () => {
  const ensureCalls = [];
  const applyCalls = [];
  const fakeProxy = {
    getStatus: () => ({
      ok: true,
      enabled: true,
      running: true,
      languageServerConnected: true,
      port: 57179,
      localUrl: 'http://127.0.0.1:57179',
      overrides: { '*': 800000 },
      customModels: [],
      rewriteCount: 1
    }),
    applyConfig: async (cfg) => {
      applyCalls.push(cfg);
      return { ok: true, enabled: cfg.enabled, running: cfg.enabled, overrides: cfg.overrides || {} };
    },
    ensureLanguageServerBound: async (opts) => {
      ensureCalls.push(opts);
      return { ok: true, rebound: false };
    }
  };

  let savedSettings = { cloudCodeContextProxyEnabled: true, cloudCodeContextOverrides: { '*': 800000 } };
  const secret = 'test-secret-rebind';
  const handler = createLiveRequestHandler({
    api: { origin: 'http://127.0.0.1:59999' },
    secret,
    getAllowedOrigins: () => ['http://127.0.0.1:59999'],
    nativeSidecarMode: true,
    cloudCodeProxy: fakeProxy,
    _collect: async () => ({ conversation: 'conv-1', totalTokens: 1000 }),
    _getPluginSettings: () => savedSettings,
    _savePluginSettings: (patch) => { savedSettings = { ...savedSettings, ...patch }; }
  });

  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const postLive = (route, payload) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AG-Context-Token': secret,
        'Origin': 'http://127.0.0.1:59999',
        'Content-Length': String(Buffer.byteLength(raw))
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(raw);
  });

  try {
    const scanRes = await postLive('/scan', { id: 'conv-1', origin: 'http://127.0.0.1:59999', force: true });
    assert.equal(scanRes.status, 200);
    assert.equal(scanRes.json.ok, true);
    assert.equal(ensureCalls.length, 1, '纯上下文代理启用时 /scan 应触发 ensureLanguageServerBound');
    assert.equal(ensureCalls[0]?.connectOptions?.useSidecarEnv, true);

    const saveRes = await postLive('/cloudcode-context-save', { enabled: true, overrides: { '*': 900000 } });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.json.ok, true);
    assert.equal(applyCalls.length, 1);
    assert.equal(applyCalls[0]?.rpcOptions?.connectOptions?.useSidecarEnv, true, 'nativeSidecarMode 下 /cloudcode-context-save 应透传 useSidecarEnv');
  } finally {
    handler.dispose?.();
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
});

test('9. 端到端模拟 Antigravity 2.42 连续 3 轮 6 分钟鉴权重置（UpdateEndpointURL），每轮均自动自愈且保持覆写上下文上限', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  let lsEndpointUrl = upstreamUrl;
  let setCloudCodeCount = 0;
  let echoTimers = [];

  const postToUrl = (baseUrl, reqPath) => {
    const parsed = new URL(reqPath, baseUrl);
    return sendProxyPost(Number(parsed.port), `${parsed.pathname}${parsed.search}`);
  };

  const fakeLsApi = {
    origin: 'http://127.0.0.1:63301',
    async rpc(method, payload) {
      if (method === 'SetCloudCodeURL') {
        setCloudCodeCount += 1;
        lsEndpointUrl = payload.url;
        // 模拟 CodeAssistClient.SetEndpointURL -> resetCaches() 异步触发回声 loadCodeAssist + fetchAvailableModels
        const t = setTimeout(() => {
          void postToUrl(lsEndpointUrl, '/v1internal:loadCodeAssist')
            .then(() => postToUrl(lsEndpointUrl, '/v1internal:fetchAvailableModels'))
            .catch(() => {});
        }, 5);
        t.unref?.();
        echoTimers.push(t);
      }
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 35,
    postAuthRebindCooldownMs: 50
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: fakeLsApi }
    });
    assert.equal(started.ok, true);
    assert.equal(lsEndpointUrl, started.localUrl);

    // 等待首次 resetCaches 回声完成
    await sleep(75);
    assert.equal(setCloudCodeCount, 1, '首次绑定后的回声不得引发二次重绑');
    assert.equal(proxy.getStatus().rewriteCount, 1);

    // 连续模拟 3 轮 Antigravity 2.42 周期性 AuthClient 校验（发送 loadCodeAssist 后将 endpointURL 重置回官方直连）
    for (let cycle = 1; cycle <= 3; cycle += 1) {
      const lcaRes = await postToUrl(lsEndpointUrl, '/v1internal:loadCodeAssist');
      assert.equal(lcaRes.status, 200);
      // 模拟 ValidateAndOnboardAccount -> AntigravityHubAuthProvider.UpdateEndpointURL 静默覆盖回官方上游
      lsEndpointUrl = upstreamUrl;

      // 等待代理观察窗口结束并完成自动重绑 + 回声吸收
      await sleep(100);
      assert.equal(lsEndpointUrl, started.localUrl, `第 ${cycle} 轮静默重置后 LS 端点必须自愈回本地代理`);
      assert.equal(setCloudCodeCount, 1 + cycle, `第 ${cycle} 轮应且仅应触发 1 次自愈重绑（无死循环）`);

      // 验证随后拉取的模型上限仍为覆写值 800000，而非官方默认 512000
      const modelsRes = await postToUrl(lsEndpointUrl, '/v1internal:fetchAvailableModels');
      assert.equal(modelsRes.status, 200);
      const parsed = JSON.parse(modelsRes.body);
      const effectiveLimit = JSON.parse(
        parsed.models['gemini-neon'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue
      ).max_token_limit;
      assert.equal(effectiveLimit, '800000', `第 ${cycle} 轮后上下文上限应保持 800000`);
    }

    assert.equal(proxy.getStatus().autoRebindCount, 3);
  } finally {
    for (const t of echoTimers) clearTimeout(t);
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('10. 动态自动重连开关默认关闭：关闭时不触发同端口重绑（不影响 LS 换端口恢复），运行时可即时启停', async () => {
  const { server: upstream } = createFakeUpstream();
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const ls1Calls = [];
  const ls2Calls = [];
  const api1 = {
    origin: 'http://127.0.0.1:63401',
    async rpc(method, payload) {
      ls1Calls.push({ method, payload });
      return { ok: true };
    }
  };
  const api2 = {
    origin: 'http://127.0.0.1:63402',
    async rpc(method, payload) {
      ls2Calls.push({ method, payload });
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    postAuthRebindDelayMs: 30,
    postAuthRebindCooldownMs: 20,
    trafficStaleAfterMs: 35
  });

  try {
    assert.equal(proxy.getStatus().autoRebind, false, '默认必须关闭动态自动重连');
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: api1 }
    });
    assert.equal(started.ok, true);
    assert.equal(started.autoRebind, false);
    assert.equal(ls1Calls.filter((c) => c.method === 'SetCloudCodeURL').length, 1);

    // 开关关闭时：loadCodeAssist 后与流量超时后均不得对同端口 LS 重发 SetCloudCodeURL
    await sleep(30);
    const lca1 = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lca1.status, 200);
    await sleep(60);
    assert.equal(ls1Calls.filter((c) => c.method === 'SetCloudCodeURL').length, 1, '关闭开关时 loadCodeAssist 不得触发同端口重绑');

    const staleCheckOff = await proxy.ensureLanguageServerBound({ api: api1, minIntervalMs: 0 });
    assert.equal(staleCheckOff.ok, true);
    assert.equal(staleCheckOff.rebound, false, '关闭开关时同端口流量超时不得触发重绑');

    // 但当 LS 真正重启换端口（endpointChanged=true）时，仍应照常恢复绑定
    const portChangeRes = await proxy.ensureLanguageServerBound({ api: api2, minIntervalMs: 0 });
    assert.equal(portChangeRes.ok, true);
    assert.equal(portChangeRes.rebound, true);
    assert.equal(portChangeRes.endpointChanged, true);
    assert.equal(ls2Calls.filter((c) => c.method === 'SetCloudCodeURL').length, 1);

    // 运行期通过 setAutoRebind(true) 即时开启：不重启代理即可开始处理 post-loadCodeAssist 自愈
    assert.equal(proxy.setAutoRebind(true), true);
    assert.equal(proxy.getStatus().autoRebind, true);
    await sleep(30);
    const lca2 = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lca2.status, 200);
    await sleep(60);
    assert.equal(ls2Calls.filter((c) => c.method === 'SetCloudCodeURL').length, 2, '运行期开启后应自动重绑');

    // 观察窗口内运行期关闭 setAutoRebind(false) 必须立刻取消挂起的重绑
    await sleep(30);
    const lca3 = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(lca3.status, 200);
    assert.equal(proxy.setAutoRebind(false), false);
    await sleep(60);
    assert.equal(ls2Calls.filter((c) => c.method === 'SetCloudCodeURL').length, 2, '运行期关闭后必须取消待执行重绑');
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});

test('11. cloudCodeContextAutoRebind 默认持久化为 false、单独切换开关不误启停代理，且双端 UI 与 21 语风险提示完整', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cc-rebind-pref-'));
  try {
    const initial = getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.cloudCodeContextAutoRebind, false, '未配置时 cloudCodeContextAutoRebind 默认应为 false');

    savePluginSettings({ cloudCodeContextAutoRebind: true }, { agDir: tmpDir });
    assert.equal(getPluginSettings({ agDir: tmpDir }).cloudCodeContextAutoRebind, true);

    savePluginSettings({ cloudCodeContextAutoRebind: false }, { agDir: tmpDir });
    assert.equal(getPluginSettings({ agDir: tmpDir }).cloudCodeContextAutoRebind, false);

    // 验证 live-host /cloudcode-context-save 仅传 { autoRebind } 时只更新重连开关，不调用 applyConfig 误启停主代理
    let applyCount = 0;
    const setAutoRebindLog = [];
    let currentAutoRebind = false;
    const fakeProxy = {
      getStatus: () => ({
        ok: true,
        enabled: false,
        autoRebind: currentAutoRebind,
        running: false,
        languageServerConnected: false,
        overrides: {},
        customModels: [],
        rewriteCount: 0
      }),
      setAutoRebind: (v) => {
        currentAutoRebind = Boolean(v);
        setAutoRebindLog.push(currentAutoRebind);
        return currentAutoRebind;
      },
      applyConfig: async () => {
        applyCount += 1;
        return { ok: true };
      }
    };

    let saved = { cloudCodeContextProxyEnabled: false, cloudCodeContextAutoRebind: false, cloudCodeContextOverrides: {} };
    const secret = 'test-secret-autorebind-only';
    const handler = createLiveRequestHandler({
      api: { origin: 'http://127.0.0.1:59998' },
      secret,
      getAllowedOrigins: () => ['http://127.0.0.1:59998'],
      nativeSidecarMode: true,
      cloudCodeProxy: fakeProxy,
      _getPluginSettings: () => saved,
      _savePluginSettings: (patch) => { saved = { ...saved, ...patch }; }
    });
    const srv = http.createServer(handler);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    try {
      const postLive = (route, body) => new Promise((resolve, reject) => {
        const raw = JSON.stringify(body);
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: route,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-AG-Context-Token': secret,
            'Origin': 'http://127.0.0.1:59998',
            'Content-Length': String(Buffer.byteLength(raw))
          }
        }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
        });
        req.on('error', reject);
        req.end(raw);
      });

      const resOn = await postLive('/cloudcode-context-save', { autoRebind: true });
      assert.equal(resOn.status, 200);
      assert.equal(resOn.json.ok, true);
      assert.equal(resOn.json.autoRebind, true);
      assert.equal(resOn.json.savedAutoRebind, true);
      assert.equal(resOn.json.savedEnabled, false, '单独开启自动重连不得擅自打开主代理开关');
      assert.equal(applyCount, 0, '单独切换 autoRebind 不得触发多余 applyConfig / SetCloudCodeURL');
      assert.deepEqual(setAutoRebindLog, [true]);

      const stAfter = await postLive('/cloudcode-context-status', {});
      assert.equal(stAfter.json.savedAutoRebind, true);
    } finally {
      handler.dispose?.();
      srv.closeAllConnections?.();
      await new Promise((r) => srv.close(r));
    }

    // 校验双端 UI 标记与 21 国语言风险提示完整性
    const sidecarHtml = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.html'), 'utf8');
    assert.ok(sidecarHtml.includes('id="ag-sc-toggle-cc-rebind"'), 'Sidecar UI 应包含防失绑自动重连按钮');
    assert.ok(sidecarHtml.includes('data-i18n="sidecar.ctxProxyAutoRebindDesc"'), 'Sidecar UI 应展示简短风险提示');

    const ctxSettingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
    assert.ok(ctxSettingsSrc.includes('data-ag-ns-switch="cloudCodeAutoRebind"'), '主窗口设置页应包含防失绑自动重连开关');
    assert.ok(ctxSettingsSrc.includes('data-i18n="sidecar.ctxProxyAutoRebindDesc"'), '主窗口设置页应展示简短风险提示');

    const scI18n = JSON.parse(fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8'));
    assert.equal(Object.keys(scI18n).length, 21);
    for (const [lang, dict] of Object.entries(scI18n)) {
      assert.ok(typeof dict['sidecar.ctxProxyAutoRebindTitle'] === 'string' && dict['sidecar.ctxProxyAutoRebindTitle'].trim().length > 0, `sidecar-i18n 缺失 title: ${lang}`);
      assert.ok(typeof dict['sidecar.ctxProxyAutoRebindDesc'] === 'string' && dict['sidecar.ctxProxyAutoRebindDesc'].trim().length > 0, `sidecar-i18n 缺失 desc: ${lang}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. loadCodeAssist 等待上游返回期间若并发抵达 fetchAvailableModels，视为成对刷新并免除多余重绑', async () => {
  const { server: upstream } = createFakeUpstream({ loadCodeAssistDelayMs: 90 });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 40,
    postAuthRebindCooldownMs: 25,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true
    });
    assert.equal(setCalls.length, 1);

    await sleep(35);
    // 模拟真实 5 分钟刷新：loadCodeAssist 先发出并在等待上游，20ms 后 fetchAvailableModels 并发到达
    const lcaPromise = sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    await sleep(20);
    const modelsRes = await sendProxyPost(started.port, '/v1internal:fetchAvailableModels');
    const lcaRes = await lcaPromise;
    assert.equal(lcaRes.status, 200);
    assert.equal(modelsRes.status, 200);
    assert.equal(proxy.getStatus().rewriteCount, 1);

    // 超过 postAuthRebindDelayMs 后仍不得触发多余 SetCloudCodeURL
    await sleep(90);
    assert.equal(setCalls.length, 1, '并发 fetchAvailableModels 同组刷新不得触发多余 SetCloudCodeURL');
    assert.equal(proxy.getStatus().autoRebindCount, 0);

    // 随后单独发出的 6 分钟 AuthClient loadCodeAssist（无并发 fetchAvailableModels）仍应正常触发自愈重绑
    const authRes = await sendProxyPost(started.port, '/v1internal:loadCodeAssist');
    assert.equal(authRes.status, 200);
    await sleep(90);
    assert.equal(setCalls.length, 2, '独立 AuthClient loadCodeAssist 必须正常触发 1 次重绑');
    assert.equal(proxy.getStatus().autoRebindCount, 1);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => upstream.close(r));
  }
});
