'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const os = require('os');
const path = require('path');

const {
  resolveModelContextLimit,
  rewriteFetchAvailableModelsPayload,
  createCloudCodeContextProxy,
  createTunneledRequestAgent
} = require('./cloudcode-proxy');
const {
  getPluginSettings,
  savePluginSettings
} = require('./meter-collector');

test('pr239-compat-1: 固定值与旧版整数规则遇到物理可用窗口不足 32K 的小模型时必须跳过不改写，不得写入超过模型 maxTokens 的上限', () => {
  const tinyTabModel = { model: 'tab_flash_lite_preview', maxTokens: 16384, maxOutputTokens: 4096 };
  const imageModel = { model: 'gemini-3.1-flash-image', maxTokens: 65536, maxOutputTokens: 65536 };
  const claude1m = { model: 'claude-sonnet-5-5-medium', maxTokens: 1000000, maxOutputTokens: 128000 };
  const unknownWindowModel = { model: 'custom-no-metadata' };

  assert.equal(resolveModelContextLimit(500000, tinyTabModel), null, '16K 模型可用输入上界不足 32K，500K 固定值应跳过');
  assert.equal(resolveModelContextLimit(1000000, imageModel), null, '64K/64K 模型可用输入上界为 0，旧版 1000000 规则应跳过');
  assert.equal(resolveModelContextLimit(1000000, claude1m), 872000, '1M/128K 模型应自动封顶至 872000');
  assert.equal(resolveModelContextLimit(500000, unknownWindowModel), 500000, '未上报 maxTokens 的模型保留固定值');

  const payload = JSON.stringify({
    models: {
      tab_flash_lite_preview: { ...tinyTabModel },
      'gemini-3.1-flash-image': { ...imageModel },
      'claude-sonnet-5-5-medium': { ...claude1m, modelExperiments: { experiments: { CASCADE_USE_EXPERIMENT_CHECKPOINTER: { stringValue: '{"max_token_limit":"256000"}' } } } }
    }
  });
  const rewritten = rewriteFetchAvailableModelsPayload(payload, { '*': 1000000 });
  assert.equal(rewritten.modified, true);
  const parsed = JSON.parse(rewritten.text);
  assert.equal(parsed.models.tab_flash_lite_preview.modelExperiments, undefined, '16K 模型不得被写入 1000000');
  assert.equal(parsed.models['gemini-3.1-flash-image'].modelExperiments, undefined, '64K/64K 模型不得被写入 1000000');
  const ck = JSON.parse(parsed.models['claude-sonnet-5-5-medium'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue);
  assert.equal(ck.max_token_limit, '872000');
});

test('pr239-compat-2: 旧版本保存的整数上下文规则 ({"*": 1000000}) 升级后可读且保存不丢', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr239-legacy-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const planFile = path.join(tmpDir, 'custom_plan_v1.json');
  fs.writeFileSync(planFile, JSON.stringify({
    version: 1,
    uiPreferences: {
      cloudCodeContextProxyEnabled: true,
      cloudCodeContextOverrides: { '*': 1000000 }
    }
  }, null, 2), 'utf8');

  const loaded = getPluginSettings({ agDir: tmpDir });
  assert.equal(loaded.cloudCodeContextProxyEnabled, true);
  assert.deepEqual(loaded.cloudCodeContextOverrides, { '*': 1000000 });

  savePluginSettings({ cloudCodeContextProxyEnabled: true, cloudCodeContextOverrides: loaded.cloudCodeContextOverrides }, { agDir: tmpDir });
  const reloaded = getPluginSettings({ agDir: tmpDir });
  assert.deepEqual(reloaded.cloudCodeContextOverrides, { '*': 1000000 });
});

test('pr239-compat-3: 免 TUN 代理模式下 probeUpstream 与反代转发必须通过专属隧道 Agent 复用 CONNECT 隧道，不得因 agent:false 回退直连', async (t) => {
  const fakeSock = { destroyed: false };
  const httpsAgent = createTunneledRequestAgent(https, fakeSock);
  assert.ok(httpsAgent instanceof https.Agent);
  assert.equal(httpsAgent.keepAlive, false);
  assert.equal(httpsAgent.createConnection(), fakeSock);

  const mockUpstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.url === '/v1internal:fetchAvailableModels') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          models: {
            'claude-sonnet-5-5-medium': {
              model: 'claude-sonnet-5-5-medium',
              maxTokens: 1000000,
              maxOutputTokens: 128000,
              modelExperiments: {
                experiments: {
                  CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                    stringValue: '{"max_token_limit":"256000"}'
                  }
                }
              }
            }
          }
        }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok-via-tunnel');
    });
  });
  await new Promise((r) => mockUpstream.listen(0, '127.0.0.1', r));
  const upstreamPort = mockUpstream.address().port;

  const connectTargets = [];
  const activeSockets = new Set();
  const mockConnectProxy = http.createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  mockConnectProxy.on('connect', (req, clientSocket, head) => {
    connectTargets.push(req.url);
    activeSockets.add(clientSocket);
    clientSocket.once('close', () => activeSockets.delete(clientSocket));
    const serverSocket = net.connect(upstreamPort, '127.0.0.1', () => {
      activeSockets.add(serverSocket);
      serverSocket.once('close', () => activeSockets.delete(serverSocket));
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) serverSocket.write(head);
      serverSocket.pipe(clientSocket);
      clientSocket.pipe(serverSocket);
    });
    serverSocket.on('error', () => {
      try { clientSocket.destroy(); } catch { }
    });
    clientSocket.on('error', () => {
      try { serverSocket.destroy(); } catch { }
    });
  });
  await new Promise((r) => mockConnectProxy.listen(0, '127.0.0.1', r));
  const proxyPort = mockConnectProxy.address().port;

  const proxy = createCloudCodeContextProxy({
    upstreamUrl: 'http://cloudcode-tunnel.invalid:80',
    allowLoopbackUpstreamForTest: true,
    probeTimeoutMs: 3000,
    proxyOptions: {
      proxyUrl: `http://127.0.0.1:${proxyPort}`,
      noProxy: ''
    },
    setCloudCodeUrlFn: async () => ({ ok: true })
  });

  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    for (const s of activeSockets) {
      try { s.destroy(); } catch { }
    }
    await new Promise((r) => mockConnectProxy.close(() => r()));
    await new Promise((r) => mockUpstream.close(() => r()));
  });

  // 1. probeUpstream 必须走 CONNECT 隧道（cloudcode-tunnel.invalid 不可直连 DNS）
  const probe = await proxy.probeUpstream();
  assert.equal(probe.ok, true, `预期经 CONNECT 隧道探测成功，实际: ${JSON.stringify(probe)}`);
  assert.equal(probe.httpStatus, 200);
  assert.ok(connectTargets.includes('cloudcode-tunnel.invalid:80'), 'probeUpstream 应经本地代理发起 CONNECT');

  // 2. 开启本地上下文代理后，转发 fetchAvailableModels 也必须经 CONNECT 隧道并改写上限
  const applied = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': 'dynamic' },
    syncLs: true
  });
  assert.equal(applied.ok, true, `预期启用上下文代理成功，实际: ${JSON.stringify(applied)}`);

  const resp = await new Promise((resolve, reject) => {
    const body = '{}';
    const req = http.request({
      hostname: '127.0.0.1',
      port: applied.port,
      path: '/v1internal:fetchAvailableModels',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(body))
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });

  assert.equal(resp.status, 200);
  const parsed = JSON.parse(resp.text);
  const ck = JSON.parse(parsed.models['claude-sonnet-5-5-medium'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue);
  assert.equal(ck.max_token_limit, '872000');
  assert.ok(connectTargets.length >= 3, 'probe、applyConfig 探测与业务请求均应走 CONNECT 隧道');
});
