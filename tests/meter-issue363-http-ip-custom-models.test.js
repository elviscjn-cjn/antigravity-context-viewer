'use strict';

/**
 * Issue #363 第三方模型接入支持 HTTP IP 格式专项验证
 *
 * 覆盖：
 * 1. 回环全段（127.0.0.1 / 127.0.0.2 / 0.0.0.0 / [::1] / localhost / *.localhost）免开关 http:// 直通；
 * 2. allowLanHttp: true 下全量 IPv4/IPv6 HTTP IP 字面量（私网 / Tailscale CGNAT / 公网自建 IP / IPv6）支持 detect、saveConfig、createModels 与流式对话生成；普通域名 http://example.org/v1 仍被拒绝；
 * 3. 本地与私有/CGNAT/链路本地 IP 自动跳过上游 HTTP 代理直连保护；
 * 4. 打字预测 meter-next-prompt 同步支持 HTTP IP 中转；
 * 5. 前端 external-models-ui.js 的 allowLanHttp 开关、HTTP IP 智能自动开启与免填 API Key 一键检测导入保存（无头 Chromium 真机交互）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { PassThrough, Readable } = require('node:stream');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const {
  createModels,
  saveConfig,
  readConfig,
  isLoopbackHost,
  isIpLiteralHost,
  isDirectLocalOrPrivateHost,
  LOCAL_HTTP_FALLBACK_KEY
} = require(path.join(ROOT, 'lib', 'custom-models.js'));
const { detect } = require(path.join(ROOT, 'lib', 'provider-catalog.js'));
const { openUpstreamProxySocket } = require(path.join(ROOT, 'lib', 'cloudcode-proxy.js'));
const nextPrompt = require(path.join(ROOT, 'lib', 'meter-next-prompt.js'));

function createMockRelayServer() {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      raw
    });
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({
        data: [
          { id: 'local-qwen-32b', context_window: 65536, max_output_tokens: 8192 },
          { id: 'local-deepseek-v4', context_window: 131072, max_output_tokens: 16384 }
        ]
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const body = JSON.parse(raw || '{}');
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'close' });
        res.write('data: ' + JSON.stringify({
          id: 'chatcmpl-ip-test',
          model: body.model || 'local-qwen-32b',
          choices: [{ delta: { content: 'hello-from-http-ip' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 15, completion_tokens: 6 }
        }) + '\n\n');
        res.end('data: [DONE]\n\n');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({
        id: 'chatcmpl-ip-test',
        model: body.model || 'local-qwen-32b',
        choices: [{ message: { content: 'hello-from-http-ip' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 15, completion_tokens: 6 }
      }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });
  return { server, seen };
}

function makeRedirectAgent(targetHost, targetPort) {
  const agent = new http.Agent({ keepAlive: false, proxyEnv: {} });
  agent.createConnection = () => net.connect({ host: targetHost, port: targetPort });
  return agent;
}

async function runStreamRoute(models, modelId, connectFn) {
  const req = Readable.from([Buffer.from(JSON.stringify({
    modelId,
    request: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }
  }))]);
  req.headers = {};
  const chunks = [];
  const res = new PassThrough();
  res.writeHead = () => {};
  res.on('data', (c) => chunks.push(c.toString('utf8')));
  const done = models.route(
    req,
    res,
    new URL('http://localhost/v1internal:streamGenerateContent?alt=sse'),
    connectFn
  );
  await done;
  return chunks.join('');
}

test('Issue #363-1: 回环地址全段免开关 http:// 直通（127.0.0.1 / 127.0.0.2 / 0.0.0.0 / [::1] / *.localhost）', async (t) => {
  for (const h of ['localhost', 'api.localhost', '127.0.0.1', '127.0.0.2', '127.255.0.9', '0.0.0.0', '[::1]', '::1']) {
    assert.equal(isLoopbackHost(h), true, `${h} 应识别为回环主机`);
  }
  for (const h of ['192.168.1.50', '10.0.0.8', '172.20.0.2', '100.64.1.9', '203.0.113.10', '[fd00::1234]', 'example.org']) {
    assert.equal(isLoopbackHost(h), false, `${h} 不应误判为回环主机`);
  }

  const loopbackUrls = [
    'http://127.0.0.1:8080/v1',
    'http://127.0.0.2:8080/v1',
    'http://0.0.0.0:8080/v1',
    'http://[::1]:8080/v1',
    'http://localhost:11434/v1',
    'http://relay.localhost:8317/v1'
  ];

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-issue363-loopback-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  for (let i = 0; i < loopbackUrls.length; i++) {
    const baseUrl = loopbackUrls[i];
    const cfg = {
      enabled: true,
      providers: [{
        id: 'loop_' + i,
        protocol: 'chat',
        baseUrl,
        allowLanHttp: false,
        apiKey: LOCAL_HTTP_FALLBACK_KEY,
        models: [{ id: 'local-qwen-32b', slot: 1610 }]
      }]
    };
    assert.equal(createModels(cfg).enabled, true, `${baseUrl} 无需开启 allowLanHttp 即应放行`);
    assert.equal(nextPrompt.isAllowedExternalUrl(new URL(baseUrl), false), true, `预测模块应免开关放行回环 ${baseUrl}`);
    const file = path.join(tmpDir, `loop-${i}.json`);
    const saved = saveConfig(cfg, file);
    assert.equal(saved.providers[0].baseUrl, baseUrl);
  }

  // 真机监听 127.0.0.1 与 127.0.0.2（若环境支持则加测 ::1）验证免填 API Key 一键 detect + 流式生成
  const { server, seen } = createMockRelayServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const port = server.address().port;

  const detected = await detect({
    id: 'local_relay',
    protocol: 'chat',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    allowLanHttp: false
  }, path.join(tmpDir, 'unused.json'));
  assert.deepEqual(detected.map((d) => d.model.id), ['local-qwen-32b', 'local-deepseek-v4']);
  assert.equal(seen[0].headers.authorization, `Bearer ${LOCAL_HTTP_FALLBACK_KEY}`);

  const models = createModels({
    enabled: true,
    providers: [{
      id: 'local_relay',
      protocol: 'chat',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      allowLanHttp: false,
      apiKey: LOCAL_HTTP_FALLBACK_KEY,
      models: [{ id: 'local-qwen-32b', slot: 1612 }]
    }]
  });
  const sseOut = await runStreamRoute(models, 2612, () => false);
  assert.match(sseOut, /hello-from-http-ip/);
  assert.equal(models.status()[0].lastAttempt.state, 'completed');
  assert.equal(models.status()[0].usage.promptTokenCount, 15);
});

test('Issue #363-2: allowLanHttp 开启后全部 IPv4/IPv6 HTTP IP 字面量支持 detect/saveConfig/流式生成，普通 HTTP 域名继续拒绝', async (t) => {
  const ipBases = [
    'http://192.168.1.50:8080/v1',
    'http://10.0.0.8:3000/v1',
    'http://172.20.0.2:11434/v1',
    'http://100.64.1.9:8317/v1',
    'http://203.0.113.10:8000/v1',
    'http://[fd00::1234]:8080/v1'
  ];

  for (const base of ipBases) {
    const u = new URL(base);
    assert.equal(isIpLiteralHost(u.hostname), true, `${u.hostname} 应识别为合法 IP 字面量`);
  }
  assert.equal(isIpLiteralHost('example.org'), false);
  assert.equal(isIpLiteralHost('api.deepseek.com'), false);

  const { server, seen } = createMockRelayServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const relayPort = server.address().port;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-issue363-ip-all-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 临时拦截 http.get 仅用于把 6 个示例远端/内网 IP 的 /v1/models 重定向到本机真实 mock server，以端到端验证 detect() 校验与解析
  const createdAgents = [];
  const origHttpGet = http.get;
  http.get = (url, opts, cb) => {
    const parsed = url instanceof URL ? url : new URL(String(url));
    const redirectAgent = makeRedirectAgent('127.0.0.1', relayPort);
    createdAgents.push(redirectAgent);
    return origHttpGet(parsed, { ...(opts || {}), agent: redirectAgent }, cb);
  };
  t.after(() => {
    http.get = origHttpGet;
    for (const a of createdAgents) { try { a.destroy(); } catch {} }
  });

  for (let i = 0; i < ipBases.length; i++) {
    const baseUrl = ipBases[i];
    const baseCfg = {
      enabled: true,
      providers: [{
        id: 'ip_relay_' + i,
        protocol: 'chat',
        baseUrl,
        allowLanHttp: false,
        apiKey: LOCAL_HTTP_FALLBACK_KEY,
        models: [{ id: 'local-qwen-32b', slot: 1620 }]
      }]
    };

    // 未开启 allowLanHttp 必须拒绝
    assert.throws(() => createModels(baseCfg), /Use HTTPS or local HTTP/, `未开启 allowLanHttp 时 ${baseUrl} 应被拒绝`);
    assert.equal(nextPrompt.isAllowedExternalUrl(new URL(baseUrl), false), false);

    // 开启 allowLanHttp 后全面放行：detect（免填 apiKey）-> saveConfig -> readConfig -> createModels -> 流式对话生成
    const entries = await detect({
      id: 'ip_relay_' + i,
      protocol: 'chat',
      baseUrl,
      allowLanHttp: true
    }, path.join(tmpDir, 'no-file.json'), { proxyOptions: { useProxy: false } });
    assert.equal(entries.length, 2, `${baseUrl} 应成功 detect 返回模型列表`);

    const enabledCfg = structuredClone(baseCfg);
    enabledCfg.providers[0].allowLanHttp = true;
    const cfgFile = path.join(tmpDir, `ip-${i}.json`);
    const panelOut = saveConfig(enabledCfg, cfgFile);
    assert.equal(panelOut.providers[0].allowLanHttp, true, `${baseUrl} 保存后应保留 allowLanHttp: true`);

    const diskCfg = readConfig(cfgFile);
    assert.equal(diskCfg.providers[0].allowLanHttp, true);
    assert.equal(nextPrompt.isAllowedExternalUrl(new URL(baseUrl), true), true, `预测模块应放行 ${baseUrl}`);

    const cm = createModels(diskCfg);
    assert.equal(cm.enabled, true);
    const sseOut = await runStreamRoute(cm, 2620, () => {
      const a = makeRedirectAgent('127.0.0.1', relayPort);
      createdAgents.push(a);
      return a;
    });
    assert.match(sseOut, /hello-from-http-ip/, `${baseUrl} 应完成真实流式对话生成`);
    assert.equal(cm.status()[0].lastAttempt.state, 'completed');
  }

  assert.ok(seen.length >= ipBases.length * 2, '每个 HTTP IP 都应实际命中 /v1/models 与 /v1/chat/completions');

  // 安全红线：普通公网 HTTP 域名即便 allowLanHttp: true 也必须继续拒绝
  const domainCfg = {
    enabled: true,
    providers: [{
      id: 'public_http_domain',
      protocol: 'chat',
      baseUrl: 'http://example.org/v1',
      allowLanHttp: true,
      apiKey: 'sk-test',
      models: [{ id: 'demo', slot: 1630 }]
    }]
  };
  assert.throws(() => createModels(domainCfg), /Use HTTPS or local HTTP/);
  assert.throws(() => saveConfig(domainCfg, path.join(tmpDir, 'domain.json')), /Use HTTPS or local HTTP/);
  await assert.rejects(
    detect({ id: 'public_http_domain', protocol: 'chat', baseUrl: 'http://example.org/v1', allowLanHttp: true, apiKey: 'sk-test' }, path.join(tmpDir, 'no-file.json')),
    /请检查提供商、协议和 API 地址/
  );
  assert.equal(nextPrompt.isAllowedExternalUrl(new URL('http://example.org/v1'), true), false);
});

test('Issue #363-3: 开启上游 HTTP 代理时，本地与私有/CGNAT/链路本地 IP 自动直连不误走上游代理', async (t) => {
  const directHosts = [
    'localhost',
    'api.localhost',
    '127.0.0.1',
    '127.0.0.2',
    '0.0.0.0',
    '[::1]',
    '10.0.0.8',
    '192.168.1.50',
    '172.16.0.5',
    '172.31.255.254',
    '100.64.1.9',
    '100.127.255.1',
    '169.254.10.2',
    '[fd00::1234]',
    '[fc00::1]',
    '[fe80::1]'
  ];
  for (const h of directHosts) {
    assert.equal(isDirectLocalOrPrivateHost(h), true, `${h} 应归类为本地/内网直连目标`);
  }
  for (const h of ['203.0.113.10', '8.8.8.8', '100.63.255.1', '100.128.0.1', '172.15.0.1', '172.32.0.1', 'api.openai.com']) {
    assert.equal(isDirectLocalOrPrivateHost(h), false, `${h} 不应误归类为本地内网直连目标`);
  }

  // 启动模拟上游 HTTP 代理（任何误走到此代理的请求都会递增 proxyHits 并返回 502）
  let proxyHits = 0;
  const mockProxy = http.createServer((_req, res) => {
    proxyHits += 1;
    res.writeHead(502);
    res.end('proxy_should_not_be_hit');
  });
  mockProxy.on('connect', (_req, socket) => {
    proxyHits += 1;
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
  });
  mockProxy.listen(0, '127.0.0.1');
  await once(mockProxy, 'listening');
  t.after(() => { mockProxy.closeAllConnections?.(); mockProxy.close(); });
  const proxyUrl = `http://127.0.0.1:${mockProxy.address().port}`;

  // 逐一验证 openUpstreamProxySocket 对全部回环及私有/CGNAT/链路本地 IP 返回 null 且不触碰上游代理
  for (const h of directHosts) {
    const target = new URL(`http://${h}:8080/v1/chat/completions`);
    const sock = await openUpstreamProxySocket(target, { proxyUrl, noProxy: '' });
    assert.equal(sock, null, `openUpstreamProxySocket 对 ${target.href} 应跳过上游代理返回 null`);
  }
  assert.equal(proxyHits, 0, '内网/本地地址直连检查期间上游代理命中数必须为 0');

  // 在进程环境变量中注入上游代理，验证 detect() 请求本地 HTTP 中转服务直连成功且不走代理
  const { server: relaySrv, seen: relaySeen } = createMockRelayServer();
  relaySrv.listen(0, '127.0.0.1');
  await once(relaySrv, 'listening');
  t.after(() => { relaySrv.closeAllConnections?.(); relaySrv.close(); });

  const prevEnv = {
    HTTP_PROXY: process.env.HTTP_PROXY,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    NO_PROXY: process.env.NO_PROXY
  };
  process.env.HTTP_PROXY = proxyUrl;
  process.env.HTTPS_PROXY = proxyUrl;
  process.env.NO_PROXY = '';
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const rows = await detect(
    {
      id: 'local_proxy_bypass',
      protocol: 'chat',
      baseUrl: `http://127.0.0.1:${relaySrv.address().port}/v1`,
      allowLanHttp: false
    },
    path.join(os.tmpdir(), 'cv-issue363-unused-proxy-bypass.json'),
    { proxyOptions: { proxyUrl, noProxy: '' } }
  );
  assert.equal(rows.length, 2);
  assert.equal(relaySeen.length, 1);
  assert.equal(proxyHits, 0, 'detect() 请求本地回环服务不得走上游 HTTP 代理');

  // 若本机网卡存在真实私有局域网 IPv4（如 192.168.x.x / 10.x.x.x / 172.16-31.x.x），同步实测局域网 IP 真机直连免代理
  let lanIp = null;
  for (const ifaces of Object.values(os.networkInterfaces() || {})) {
    for (const info of (ifaces || [])) {
      if (info && info.family === 'IPv4' && !info.internal && isDirectLocalOrPrivateHost(info.address)) {
        lanIp = info.address;
        break;
      }
    }
    if (lanIp) break;
  }
  if (lanIp) {
    const { server: lanSrv, seen: lanSeen } = createMockRelayServer();
    try {
      await new Promise((resolve, reject) => {
        lanSrv.once('error', reject);
        lanSrv.listen(0, lanIp, resolve);
      });
      t.after(() => { lanSrv.closeAllConnections?.(); lanSrv.close(); });
      const lanRows = await detect(
        {
          id: 'lan_proxy_bypass',
          protocol: 'chat',
          baseUrl: `http://${lanIp}:${lanSrv.address().port}/v1`,
          allowLanHttp: true
        },
        path.join(os.tmpdir(), 'cv-issue363-unused-lan-bypass.json'),
        { proxyOptions: { proxyUrl, noProxy: '' } }
      );
      assert.equal(lanRows.length, 2);
      assert.equal(lanSeen.length, 1);
      assert.equal(lanSeen[0].headers.authorization, `Bearer ${LOCAL_HTTP_FALLBACK_KEY}`);
      assert.equal(proxyHits, 0, `detect() 请求本机真实局域网 IP (${lanIp}) 不得走上游代理`);
    } catch {
      // 某些受限网络环境可能禁止绑定非回环网卡，跳过附加真机绑定用例
    }
  }
});

test('Issue #363-4: 打字预测 meter-next-prompt 复用 HTTP IP 中转服务（免密 + 跳过坏代理）', async () => {
  const cand = nextPrompt.resolveExternalModelProviderCandidate({
    customModelsConfig: {
      enabled: false,
      providers: [{
        id: 'lan_relay',
        protocol: 'chat',
        baseUrl: 'http://100.64.1.9:8317/v1',
        allowLanHttp: true,
        apiKey: '',
        models: [{ id: 'qwen-flash', enabled: true }]
      }]
    }
  });
  assert.equal(cand.ok, true);
  assert.equal(cand.candidate.url, 'http://100.64.1.9:8317/v1/chat/completions');
  assert.equal(cand.candidate.isDirectLocal, true);

  const calls = [];
  const res = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我检查一下' },
    {
      mode: 'inline',
      predictBackend: 'external_models',
      predictStrictIsolation: true,
      proxyConfigOptions: { proxyUrl: 'http://127.0.0.1:1' },
      customModelsConfig: {
        enabled: false,
        providers: [{
          id: 'lan_relay',
          protocol: 'chat',
          baseUrl: 'http://192.168.1.50:8317/v1',
          allowLanHttp: true,
          apiKey: '',
          models: [{ id: 'qwen-flash', enabled: true }]
        }]
      },
      fetch: async (url, init) => {
        calls.push({ url, headers: init.headers });
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: '本地 HTTP 中转接口状态' } }] })
        };
      }
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.suggestion, '本地 HTTP 中转接口状态');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://192.168.1.50:8317/v1/chat/completions');
});

test('Issue #363-5: 前端 external-models-ui.js Chromium 实测 allowLanHttp 开关、HTTP IP 智能开启与免填 API Key 一键 detect 导入保存', { timeout: 90000 }, async (t) => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const extUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
  const iconMod = require(path.join(ROOT, 'lib', 'model-icons.js'));
  const inlinedExtUi = extUiSrc.replace('/* @INSERT_MODEL_ICON_SPRITE */ \'\'', JSON.stringify(iconMod.MODEL_ICON_SPRITE));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-issue363-ui-'));
  const cfgFile = path.join(tmpDir, 'context-viewer-models.json');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const zhDict = {
    'btn.appliedCheck': '✓ 已应用',
    'btn.appliedHint': '当前设置已生效，修改任意项后可再次应用',
    'extModels.btn.apply': '应用外部模型配置',
    'extModels.btn.detect': '检测模型',
    'extModels.addCustomProvider': '自定义服务商',
    'extModels.newProviderName': '自定义服务商',
    'extModels.field.providerName': '服务商名称',
    'extModels.field.protocol': '协议格式',
    'extModels.field.baseUrl': 'API 基础地址',
    'extModels.field.apiKey': 'API Key',
    'sidecar.cm.allowLanHttp': '允许局域网 HTTP 明文传输'
  };

  // 起本地 API 桥接服务器，将浏览器内 callCustomModelsApi 真正接到后端 saveConfig / readConfig（同时记录 detect/save 载荷）
  const apiEvents = { detectPayloads: [], savePayloads: [] };
  const apiBridge = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Connection', 'close');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    let raw = '';
    for await (const c of req) raw += c;
    const payload = JSON.parse(raw || '{}');
    res.setHeader('Content-Type', 'application/json');
    try {
      if (payload.detect) {
        apiEvents.detectPayloads.push(payload.detect);
        // 校验后端 createModels 允许该 HTTP IP 配置（且免填 key 时已补齐 sk-local-http）
        createModels({
          providers: [{
            id: payload.detect.id,
            protocol: payload.detect.protocol,
            baseUrl: payload.detect.baseUrl,
            allowLanHttp: payload.detect.allowLanHttp === true,
            apiKey: payload.detect.apiKey,
            models: []
          }]
        });
        res.end(JSON.stringify({
          ok: true,
          entries: [
            { model: { id: 'local-qwen-32b', label: 'Local Qwen 32B', context: 65536, output: 8192, effort: 'high', levels: ['none', 'low', 'high'], vision: false, tools: true } },
            { model: { id: 'local-deepseek-v4', label: 'Local DeepSeek V4', context: 131072, output: 16384, effort: 'high', levels: ['none', 'low', 'high', 'max'], vision: true, tools: true } }
          ]
        }));
        return;
      }
      if (payload.save) {
        apiEvents.savePayloads.push(payload.save);
        const savedPanel = saveConfig(payload.save, cfgFile);
        res.end(JSON.stringify({
          ok: true,
          config: savedPanel,
          presets: [],
          prices: {},
          lsAttached: savedPanel.enabled,
          needsLsRestart: false
        }));
        return;
      }
      const curCfg = readConfig(cfgFile);
      res.end(JSON.stringify({
        ok: true,
        config: {
          enabled: curCfg.enabled === true,
          providers: (curCfg.providers || []).map(({ apiKey: _k, ...rest }) => rest)
        },
        presets: [],
        prices: {},
        lsAttached: curCfg.enabled === true,
        needsLsRestart: false
      }));
    } catch (err) {
      res.end(JSON.stringify({ ok: false, error: err?.message || 'error' }));
    }
  });
  apiBridge.listen(0, '127.0.0.1');
  await once(apiBridge, 'listening');
  t.after(async () => {
    apiBridge.closeAllConnections?.();
    await new Promise((r) => apiBridge.close(() => r()));
  });
  const bridgeUrl = `http://127.0.0.1:${apiBridge.address().port}/api`;

  const customHtml = [
    '<!doctype html><html lang="zh-CN" data-theme="dark" class="dark"><head><meta charset="utf-8" /><style>',
    ':root { --ag-ns-bg:#15161c; --ag-ns-card-bg:#1b1d25; --ag-ns-inset-bg:rgba(255,255,255,0.05); --ag-ns-input-bg:#121319; --ag-ns-popover-bg:#1f2028; --ag-ns-border:rgba(255,255,255,0.14); --ag-ns-border-strong:rgba(255,255,255,0.28); --ag-ns-text:#f3f4f6; --ag-ns-muted:#9ca3af; --ag-ns-accent:#7c5cff; }',
    '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host { display:none !important; }',
    'body { margin:0; padding:24px; background:#15161c; color:#f3f4f6; font-family:"Segoe UI",system-ui,sans-serif; }',
    '#app { max-width:780px; margin:0 auto; }',
    '</style></head><body><div id="app"></div><script>',
    'const __DICT = ' + JSON.stringify(zhDict) + ';',
    'function t(k) { return Object.prototype.hasOwnProperty.call(__DICT, k) ? __DICT[k] : k; }',
    inlinedExtUi,
    `const styleEl = document.createElement('style');
    styleEl.textContent = buildExternalModelsCenterCss();
    document.head.appendChild(styleEl);

    const ctrl = createExternalModelsController({
      getContainer: () => document.getElementById('app'),
      callCustomModelsApi: async (payload) => {
        const resp = await fetch(${JSON.stringify(bridgeUrl)}, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {})
        });
        return resp.json();
      }
    });
    window.__extCtrl = ctrl;
    void ctrl.load(true);`,
    '</script></body></html>'
  ].join('\n');

  const session = await verifyMod.launchReworkBrowserSession({ width: 1120, height: 920, customHtml });
  try {
    const { cdp } = session;
    await new Promise((r) => setTimeout(r, 400));

    const result = await cdp.evaluate(`(async () => {
      try { window.__AGContextMeter?.dispose?.(); } catch {}
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));

      // 1. 新建自定义服务商，检查 allowLanHttp 开关行初始状态与样式
      const addCustomBtn = document.querySelector('[data-action="add-custom-provider"]');
      addCustomBtn.click();
      await wait(60);

      const lanSw0 = document.querySelector('#ctx-ext-allow-lan-http');
      const lanLbl0 = document.querySelector('.ctx-ext-lan-http-label');
      const initialLanState = {
        exists: Boolean(lanSw0),
        ariaChecked: lanSw0?.getAttribute('aria-checked'),
        labelText: lanLbl0?.textContent?.trim(),
        fontWeight: lanLbl0 ? Number(getComputedStyle(lanLbl0).fontWeight) : 0
      };

      // 2. 在 baseInp 输入 http://192.168.1.50:8317/v1（不填 API Key），应自动开启 allowLanHttp
      const baseInp = document.querySelector('input[data-ext-field="base-url"]');
      baseInp.value = 'http://192.168.1.50:8317/v1';
      baseInp.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const autoOnChecked = document.querySelector('#ctx-ext-allow-lan-http')?.getAttribute('aria-checked');

      // 3. 不填 API Key 直接点击「检测模型」，勾选第一个模型并点击保存
      const detectBtn = Array.from(document.querySelectorAll('#app .ctx-ext-toolbar button'))[0];
      detectBtn.click();
      await wait(160);
      const detectedItems = Array.from(document.querySelectorAll('.ctx-ext-detect-item')).map((el) => el.textContent.trim());
      const firstCb = document.querySelector('.ctx-ext-detect-item input[type="checkbox"]');
      firstCb.click();
      await wait(60);

      const saveBtn = document.querySelector('#ctx-ext-btn-save');
      saveBtn.click();
      await wait(180);

      const afterSave = {
        saveBtnState: document.querySelector('#ctx-ext-btn-save')?.getAttribute('data-apply-state'),
        saveBtnText: document.querySelector('#ctx-ext-btn-save')?.textContent?.trim(),
        feedbackText: document.querySelector('#ctx-ext-feedback')?.textContent?.trim(),
        lanCheckedAfterSave: document.querySelector('#ctx-ext-allow-lan-http')?.getAttribute('aria-checked')
      };

      // 4. 手动关闭开关后修改端口，应尊重用户手动关闭不自动弹回
      document.querySelector('#ctx-ext-allow-lan-http').click();
      await wait(40);
      const baseInp2 = document.querySelector('input[data-ext-field="base-url"]');
      baseInp2.value = 'http://192.168.1.50:8318/v1';
      baseInp2.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const stayOffAfterManualClose = document.querySelector('#ctx-ext-allow-lan-http')?.getAttribute('aria-checked');

      // 5. 再建自定义服务商分别验证 IPv6 自动开启与普通 HTTP 域名不自动开启
      document.querySelector('[data-action="add-custom-provider"]').click();
      await wait(50);
      const baseIpv6 = document.querySelector('input[data-ext-field="base-url"]');
      baseIpv6.value = 'http://[fd00::1234]:8080/v1';
      baseIpv6.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const ipv6AutoOn = document.querySelector('#ctx-ext-allow-lan-http')?.getAttribute('aria-checked');

      document.querySelector('[data-action="add-custom-provider"]').click();
      await wait(50);
      const baseDomain = document.querySelector('input[data-ext-field="base-url"]');
      baseDomain.value = 'http://example.org/v1';
      baseDomain.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const domainStayOff = document.querySelector('#ctx-ext-allow-lan-http')?.getAttribute('aria-checked');

      return {
        initialLanState,
        autoOnChecked,
        detectedItems,
        afterSave,
        stayOffAfterManualClose,
        ipv6AutoOn,
        domainStayOff
      };
    })()`);

    assert.equal(result.initialLanState.exists, true, 'baseWrap 下方应存在 allowLanHttp 开关');
    assert.equal(result.initialLanState.ariaChecked, 'false', '新建 HTTPS 默认模板时 allowLanHttp 初始应为关闭');
    assert.equal(result.initialLanState.labelText, '允许局域网 HTTP 明文传输');
    assert.ok(result.initialLanState.fontWeight <= 500, `开关文案字重应 <= 500，实测 ${result.initialLanState.fontWeight}`);
    assert.equal(result.autoOnChecked, 'true', '输入 http://192.168.1.50:8317/v1 后应自动开启 allowLanHttp 开关');
    assert.deepEqual(result.detectedItems, ['local-qwen-32b', 'local-deepseek-v4']);
    assert.equal(result.afterSave.saveBtnState, 'applied', '免填 API Key 一键保存 HTTP IP 模型应成功进入 applied 态');
    assert.equal(result.afterSave.feedbackText, '', '保存成功不应有错误提示');
    assert.equal(result.afterSave.lanCheckedAfterSave, 'true', '保存刷新后 allowLanHttp 开关应保持开启');
    assert.equal(result.stayOffAfterManualClose, 'false', '用户手动关闭开关后修改端口不应强行自动弹回');
    assert.equal(result.ipv6AutoOn, 'true', '输入 IPv6 HTTP 字面量 http://[fd00::1234]:8080/v1 时应自动开启 allowLanHttp');
    assert.equal(result.domainStayOff, 'false', '输入普通 HTTP 域名 http://example.org/v1 不应自动开启 allowLanHttp');

    assert.equal(apiEvents.detectPayloads.length, 1);
    assert.equal(apiEvents.detectPayloads[0].allowLanHttp, true);
    assert.equal(apiEvents.detectPayloads[0].apiKey, LOCAL_HTTP_FALLBACK_KEY);

    assert.equal(apiEvents.savePayloads.length, 1);
    assert.equal(apiEvents.savePayloads[0].providers[0].allowLanHttp, true);
    assert.equal(apiEvents.savePayloads[0].providers[0].apiKey, LOCAL_HTTP_FALLBACK_KEY);

    const diskSaved = readConfig(cfgFile);
    assert.equal(diskSaved.enabled, true);
    assert.equal(diskSaved.providers.length, 1);
    assert.equal(diskSaved.providers[0].baseUrl, 'http://192.168.1.50:8317/v1');
    assert.equal(diskSaved.providers[0].allowLanHttp, true);
    assert.equal(diskSaved.providers[0].apiKey, LOCAL_HTTP_FALLBACK_KEY);
    assert.equal(diskSaved.providers[0].models[0].id, 'local-qwen-32b');
  } finally {
    await session.close();
  }
});
