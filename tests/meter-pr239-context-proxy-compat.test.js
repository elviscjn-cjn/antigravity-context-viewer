'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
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
} = require('../lib/cloudcode-proxy');
const {
  getPluginSettings,
  savePluginSettings
} = require('../lib/meter-collector');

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

/**
 * 纯 Node DER 编码生成带 DNS SAN 的自签名 X.509 v3 测试证书（零外部依赖）
 */
function createSelfSignedHostCert(hostname) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const derLen = (len) => {
    if (len < 0x80) return Buffer.from([len]);
    const bytes = [];
    let n = len;
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n >>= 8;
    }
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...items) => tlv(0x30, Buffer.concat(items));
  const set = (...items) => tlv(0x31, Buffer.concat(items));
  const intBuf = (val) => {
    let b = Buffer.isBuffer(val) ? val : Buffer.from([val]);
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
    return tlv(0x02, b);
  };
  const bitStr = (buf) => tlv(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
  const oid = (nums) => {
    const out = [nums[0] * 40 + nums[1]];
    for (let i = 2; i < nums.length; i++) {
      let v = nums[i];
      const enc = [v & 0x7f];
      v >>= 7;
      while (v > 0) {
        enc.unshift((v & 0x7f) | 0x80);
        v >>= 7;
      }
      out.push(...enc);
    }
    return tlv(0x06, Buffer.from(out));
  };
  const utc = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    const str = String(d.getUTCFullYear()).slice(-2) +
      pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
    return tlv(0x17, Buffer.from(str, 'ascii'));
  };

  const sha256WithRsaAlg = seq(oid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid([2, 5, 4, 3]), tlv(0x0c, Buffer.from(hostname, 'utf8')))));
  const now = new Date(Date.now() - 60000);
  const later = new Date(Date.now() + 7 * 86400 * 1000);
  const sanVal = seq(tlv(0x82, Buffer.from(hostname, 'ascii')));
  const sanExt = seq(oid([2, 5, 29, 17]), tlv(0x04, sanVal));
  const exts = tlv(0xa3, seq(sanExt));
  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) || 0x01;

  const tbs = seq(
    tlv(0xa0, intBuf(2)),
    intBuf(serial),
    sha256WithRsaAlg,
    name,
    seq(utc(now), utc(later)),
    name,
    spkiDer,
    exts
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = seq(tbs, sha256WithRsaAlg, bitStr(sig));
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
  };
}

test('pr239-compat-4: 一次性隧道 Agent 单次消费保护与 HTTPS TLS 上游经 CONNECT 隧道全链路回归', async (t) => {
  // 1. 单次消费保护：同步二次调用抛错，经 Agent 回调二次调用安全通过 error 事件报错
  const fakeSock = { destroyed: false };
  const oneShotAgent = createTunneledRequestAgent(https, fakeSock);
  assert.equal(oneShotAgent.createConnection(), fakeSock, '首次调用应返回一次性 tunneledSocket');
  assert.throws(
    () => oneShotAgent.createConnection(),
    (err) => err && err.code === 'ERR_TUNNELED_SOCKET_CONSUMED' && /tunneled_socket_already_consumed/.test(err.message),
    '二次同步调用必须拒绝复用已消耗的隧道套接字'
  );
  const cbErr = await new Promise((resolve) => {
    const ret = oneShotAgent.createConnection({}, (err) => resolve(err));
    assert.equal(ret, null);
  });
  assert.equal(cbErr?.code, 'ERR_TUNNELED_SOCKET_CONSUMED', '经 Agent 回调二次调用必须经回调返回防复用错误');

  // 2. HTTPS TLS 上游经本地 HTTP CONNECT 隧道（含 SNI 与证书链校验）
  const tlsHost = 'cloudcode-tls-tunnel.invalid';
  const { key, cert } = createSelfSignedHostCert(tlsHost);
  const observedSni = [];
  const mockTlsUpstream = https.createServer({ key, cert }, (req, res) => {
    observedSni.push(req.socket.servername || '');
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
      res.end('ok-via-tls-tunnel');
    });
  });
  await new Promise((r) => mockTlsUpstream.listen(0, '127.0.0.1', r));
  const tlsUpstreamPort = mockTlsUpstream.address().port;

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
    const serverSocket = net.connect(tlsUpstreamPort, '127.0.0.1', () => {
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

  const trustedProxy = createCloudCodeContextProxy({
    upstreamUrl: `https://${tlsHost}:443`,
    probeTimeoutMs: 3000,
    proxyOptions: {
      proxyUrl: `http://127.0.0.1:${proxyPort}`,
      noProxy: '',
      tlsCaForTest: cert
    },
    setCloudCodeUrlFn: async () => ({ ok: true })
  });

  const untrustedProxy = createCloudCodeContextProxy({
    upstreamUrl: `https://${tlsHost}:443`,
    probeTimeoutMs: 3000,
    proxyOptions: {
      proxyUrl: `http://127.0.0.1:${proxyPort}`,
      noProxy: ''
    },
    setCloudCodeUrlFn: async () => ({ ok: true })
  });

  t.after(async () => {
    await trustedProxy.stop({ restoreUpstream: false });
    await untrustedProxy.stop({ restoreUpstream: false });
    for (const s of activeSockets) {
      try { s.destroy(); } catch { }
    }
    await new Promise((r) => mockConnectProxy.close(() => r()));
    try { mockTlsUpstream.closeAllConnections?.(); } catch { }
    await new Promise((r) => mockTlsUpstream.close(() => r()));
  });

  // 2a. 未受信任的自签证书经 CONNECT 隧道必须被 rejectUnauthorized: true 拦截
  const untrustedProbe = await untrustedProxy.probeUpstream();
  assert.equal(untrustedProbe.ok, false, '自签 HTTPS 上游未配置可信 CA 时必须探测失败');
  assert.equal(untrustedProbe.errorCode, 'cert_untrusted', `预期归类为 cert_untrusted，实际: ${JSON.stringify(untrustedProbe)}`);

  // 2b. 受信任 HTTPS 上游经 CONNECT 隧道探测成功，且 SNI 与目标主机一致
  const probe = await trustedProxy.probeUpstream();
  assert.equal(probe.ok, true, `预期 HTTPS TLS 经 CONNECT 隧道探测成功，实际: ${JSON.stringify(probe)}`);
  assert.equal(probe.httpStatus, 200);
  assert.ok(connectTargets.includes(`${tlsHost}:443`), 'HTTPS probeUpstream 应经本地代理发起 CONNECT :443');
  assert.ok(observedSni.includes(tlsHost), 'TLS 握手必须携带上游域名 SNI');

  // 2c. 启用上下文代理并转发 fetchAvailableModels 经 CONNECT + TLS 隧道改写上下文上限
  const applied = await trustedProxy.applyConfig({
    enabled: true,
    overrides: { '*': 'dynamic' },
    syncLs: true
  });
  assert.equal(applied.ok, true, `预期启用 HTTPS 隧道上下文代理成功，实际: ${JSON.stringify(applied)}`);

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
  assert.ok(connectTargets.filter((x) => x === `${tlsHost}:443`).length >= 4, '未受信任探测、可信探测、applyConfig 探测与业务请求均应走 CONNECT :443 隧道');
});

test('macos-lan-proxy-fallback: 主进程局域网代理触发 EHOSTUNREACH 时自动切到 electron.net 并剥离 content-encoding', async (t) => {
  const { EventEmitter } = require('events');
  const {
    isLanOrPrivateProxyHost,
    markLanProxyHostBlocked,
    resetLanProxyHostBlockedForTest
  } = require('../lib/meter-proxy');
  const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');

  assert.equal(isLanOrPrivateProxyHost('192.168.31.6'), true);
  assert.equal(isLanOrPrivateProxyHost('10.0.0.2'), true);
  assert.equal(isLanOrPrivateProxyHost('172.16.5.1'), true);
  assert.equal(isLanOrPrivateProxyHost('proxy.local'), true);
  assert.equal(isLanOrPrivateProxyHost('127.0.0.1'), false);
  assert.equal(isLanOrPrivateProxyHost('localhost'), false);
  assert.equal(isLanOrPrivateProxyHost('8.8.8.8'), false);

  const seenUrls = [];
  const fakeElectronNet = {
    request({ method, url }) {
      seenUrls.push(`${method} ${url}`);
      const req = new EventEmitter();
      req.headers = {};
      req.setHeader = (k, v) => { req.headers[k.toLowerCase()] = v; };
      req.write = () => {};
      req.abort = () => {};
      req.end = () => {
        setImmediate(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.statusMessage = 'OK';
          res.headers = {
            'content-type': 'application/json',
            'content-encoding': 'gzip',
            'content-length': '9999'
          };
          req.emit('response', res);
          res.emit('data', Buffer.from(JSON.stringify({ ok: true, via: 'electron-net' })));
          res.emit('end');
        });
      };
      return req;
    }
  };

  resetLanProxyHostBlockedForTest();
  markLanProxyHostBlocked('192.168.31.6');
  const proxy = createCloudCodeContextProxy({
    upstreamUrl: 'https://daily-cloudcode-pa.googleapis.com',
    proxyOptions: {
      httpProxy: 'socks5://192.168.31.6:7890',
      _platform: 'darwin',
      _electronNet: fakeElectronNet
    }
  });
  t.after(async () => {
    resetLanProxyHostBlockedForTest();
    await proxy.stop();
  });

  const started = await proxy.start();
  const resp = await new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: started.port,
      path: '/v1internal:loadCodeAssist',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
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
    req.end('{}');
  });

  assert.equal(resp.status, 200);
  assert.equal(resp.headers['content-encoding'], undefined, 'electron.net 响应必须剥离 content-encoding 避免二次解压失败');
  assert.deepEqual(JSON.parse(resp.body), { ok: true, via: 'electron-net' });
  assert.ok(seenUrls.some((u) => u === 'POST https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist'));

  // 额外验证 1：命中 NO_PROXY 的局域网目标 URL（如自建局域网外部模型端点 http://192.168.31.6:3002/v1）在已标记阻断时仍走 electron.net
  const { openUpstreamProxySocket, requestViaElectronNet } = require('../lib/meter-proxy');
  const { openUpstreamProxySocket: openCcSocket } = require('../lib/cloudcode-proxy');
  const lanDirect = await openCcSocket(new URL('http://192.168.31.6:3002/v1/chat/completions'), {
    httpProxy: 'socks5://192.168.31.6:7890',
    noProxy: 'localhost,127.0.0.1,192.168.0.0/16',
    allowElectronNetFallback: true,
    _platform: 'darwin',
    _electronNet: fakeElectronNet
  });
  assert.equal(Boolean(lanDirect && lanDirect.__electronNetFallback), true, '命中 NO_PROXY 的被阻断局域网目标也应回退 electron.net');

  // 额外验证 2：已进入响应流阶段后触发 AbortController.abort() 必须平稳关闭，不得抛出未捕获 AbortError
  const abortCtrl = new AbortController();
  let abortedFlag = false;
  const streamingElectronNet = {
    request() {
      const req = new EventEmitter();
      req.setHeader = () => {};
      req.write = () => {};
      req.abort = () => { abortedFlag = true; };
      req.end = () => {
        setImmediate(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'text/event-stream' };
          req.emit('response', res);
          res.emit('data', Buffer.from('data: {"hello":1}\n\n'));
        });
      };
      return req;
    }
  };
  const streamRes = await requestViaElectronNet('https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse', {
    method: 'POST',
    body: '{}',
    signal: abortCtrl.signal,
    _electronNet: streamingElectronNet
  });
  assert.doesNotThrow(() => abortCtrl.abort(), '流式阶段中止不应向未挂载 error 监听的流抛出未捕获异常');
  assert.equal(abortedFlag, true);
  assert.equal(streamRes.destroyed, true);
});
