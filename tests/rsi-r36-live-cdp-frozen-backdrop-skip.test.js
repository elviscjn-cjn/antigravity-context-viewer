'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const childProcess = require('node:child_process');

const liveHost = require('../lib/live-host');
const liveI18n = require('../lib/live-i18n');
const localApi = require('../lib/local-api');
const { PROJECT_VERSION } = require('../lib/modules-config');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function encodeWsTextFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  if (payload.length < 65536) {
    const hdr = Buffer.alloc(4);
    hdr[0] = 0x81;
    hdr[1] = 126;
    hdr.writeUInt16BE(payload.length, 2);
    return Buffer.concat([hdr, payload]);
  }
  const hdr = Buffer.alloc(10);
  hdr[0] = 0x81;
  hdr[1] = 127;
  hdr.writeBigUInt64BE(BigInt(payload.length), 2);
  return Buffer.concat([hdr, payload]);
}

function createRealMockCdpServer(config = {}) {
  const activeSockets = new Set();
  const wsUpgrades = [];
  const wsClosedIds = [];
  const evalLog = [];
  let listEntries = [];

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(listEntries));
      return;
    }
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<script>window.__APP_CONFIG__ = {"csrfToken":"mock-token"};</script>');
      return;
    }
    res.statusCode = 404;
    res.end('Not found');
  });

  server.on('connection', (socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
  });

  server.on('upgrade', (req, socket) => {
    activeSockets.add(socket);
    const targetId = String(req.url || '').split('/').pop() || '';
    wsUpgrades.push(targetId);
    socket.on('close', () => {
      activeSockets.delete(socket);
      wsClosedIds.push(targetId);
    });

    if (config.hangHandshakeIds && config.hangHandshakeIds.has(targetId)) {
      socket.on('error', () => {});
      socket.once('end', () => socket.end());
      socket.resume();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    let rxBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (rxBuf.length < offset + 2) break;
          payloadLen = rxBuf.readUInt16BE(offset);
          offset += 2;
        } else if (payloadLen === 127) {
          if (rxBuf.length < offset + 8) break;
          payloadLen = Number(rxBuf.readBigUInt64BE(offset));
          offset += 8;
        }
        if (masked && rxBuf.length < offset + 4) break;
        const maskKey = masked ? rxBuf.subarray(offset, offset + 4) : null;
        if (masked) offset += 4;
        if (rxBuf.length < offset + payloadLen) break;
        const payload = Buffer.from(rxBuf.subarray(offset, offset + payloadLen));
        rxBuf = rxBuf.subarray(offset + payloadLen);

        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          socket.write(Buffer.from([0x8a, 0x00]));
          continue;
        }
        if (opcode === 0x1) {
          if (masked && maskKey) {
            for (let i = 0; i < payload.length; i += 1) {
              payload[i] ^= maskKey[i % 4];
            }
          }
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.method === 'Runtime.evaluate') {
            evalLog.push({ targetId, id: msg.id });
            if (config.hangEvalIds && config.hangEvalIds.has(targetId)) {
              continue;
            }
            const handler = config.onEvaluate;
            try {
              const value = typeof handler === 'function'
                ? handler({ targetId, expression: String(msg.params?.expression || '') })
                : true;
              socket.write(encodeWsTextFrame(JSON.stringify({
                id: msg.id,
                result: { result: { value } }
              })));
            } catch (err) {
              socket.write(encodeWsTextFrame(JSON.stringify({
                id: msg.id,
                result: { exceptionDetails: { text: err?.message || String(err) } }
              })));
            }
          } else {
            socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result: {} })));
          }
        }
      }
    });
  });

  const listen = () => new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

  const close = () => new Promise((resolve) => {
    for (const sock of activeSockets) {
      try { sock.destroy(); } catch {}
    }
    activeSockets.clear();
    try { server.closeAllConnections?.(); } catch {}
    server.close(() => resolve());
  });

  return {
    server,
    listen,
    close,
    setListEntries: (entries) => { listEntries = entries; },
    wsUpgrades,
    wsClosedIds,
    evalLog,
    getActiveSocketCount: () => activeSockets.size
  };
}

function createHostVmSandbox() {
  const body = {
    nodeType: 1,
    tagName: 'BODY',
    id: '',
    className: '',
    children: [],
    childNodes: [],
    getAttribute: () => null,
    hasAttribute: () => false,
    setAttribute: () => {},
    matches: () => false,
    closest: () => null
  };
  const doc = {
    documentElement: body,
    body,
    readyState: 'complete',
    title: 'Antigravity',
    getElementById: (id) => (id === 'workbench' ? body : null),
    querySelector: () => null,
    addEventListener: () => {}
  };
  const sandbox = {
    window: {
      __APP_CONFIG__: { csrfToken: 'mock-csrf' },
      __AGContextMeter: { version: PROJECT_VERSION },
      document: doc
    },
    document: doc,
    performance,
    Date,
    Object,
    Boolean,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1
  };
  sandbox.window.window = sandbox.window;
  sandbox.globalThis = sandbox.window;
  return sandbox;
}

test('R36-01: O(1) 精确过滤 data:/about:/agy-loading.invalid/devtools:// 非工作台目标并保留合法工作台目标', () => {
  const ignoredUrls = [
    'data:text/html,<!doctype html><html><body style="background:#000"></body></html>',
    'DATA:text/html;charset=utf-8,%3Chtml%3E%3Cscript%3Elocation=%22https://agy-loading.invalid/boot%22%3C/script%3E',
    'about:blank',
    'about:srcdoc',
    'ABOUT:blank#init',
    'https://agy-loading.invalid/index.html',
    'http://127.0.0.1:63382/boot?next=https://agy-loading.invalid/splash',
    'devtools://devtools/bundled/inspector.html?ws=127.0.0.1:9222/devtools/page/1',
    'chrome-devtools://devtools/bundled/inspector.html'
  ];

  for (const url of ignoredUrls) {
    assert.equal(liveHost.isIgnoredCdpTargetUrl(url), true, `live-host must skip ${url}`);
    assert.equal(liveI18n.isIgnoredCdpTargetUrl(url), true, `live-i18n must skip ${url}`);
    assert.equal(liveHost.isIgnoredCdpPageTarget({ id: 'x', type: 'page', url }), true);
    assert.equal(liveI18n.isIgnoredCdpPageTarget({ id: 'x', type: 'page', url }), true);
  }

  const validUrls = [
    'http://127.0.0.1:63382/c/11111111-2222-3333-4444-555555555555',
    'https://[::1]:63382/c/workspace',
    'vscode-file://vscode-app/out/vs/code/electron-sandbox/workbench/workbench.html',
    'file:///D:/Antigravity/resources/app/workbench.html'
  ];

  for (const url of validUrls) {
    assert.equal(liveHost.isIgnoredCdpTargetUrl(url), false, `live-host must keep ${url}`);
    assert.equal(liveI18n.isIgnoredCdpTargetUrl(url), false, `live-i18n must keep ${url}`);
    assert.equal(liveHost.isIgnoredCdpPageTarget({ id: 'ok', type: 'page', url }), false);
    assert.equal(liveI18n.isIgnoredCdpPageTarget({ id: 'ok', type: 'page', url }), false);
  }

  assert.equal(liveHost.isIgnoredCdpPageTarget({ id: 'w', type: 'worker', url: 'http://127.0.0.1:63382/w.js' }), true);
  assert.equal(liveI18n.isIgnoredCdpPageTarget({ id: 'w', type: 'service_worker', url: 'http://127.0.0.1:63382/sw.js' }), true);
  assert.equal(liveI18n.isIgnoredCdpPageTarget({ id: 'if', type: 'iframe', url: 'plugin://swarm--board/' }), false);
});

test('R36-02: Antigravity 2.43.1 双层 WebContentsView 真机模拟，/json/list 含永不响应的 agy-loading.invalid 底板层时毫秒跳过且 100% 注入正常工作台', async (t) => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const stateDir = makeTempDir('ag-r36-backdrop-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const workbenchSandbox = createHostVmSandbox();
  let workbenchInjected = false;

  const mock = createRealMockCdpServer({
    hangEvalIds: new Set(['backdrop-blank', 'backdrop-loading', 'about-blank', 'devtools-panel']),
    onEvaluate: ({ targetId, expression }) => {
      if (targetId === 'workbench-main') {
        if (expression.includes('window.__AGContextMeterLive')) {
          return workbenchInjected
            ? { mounted: true, ownerKind: 'live', version: PROJECT_VERSION, port: 45555, pid: process.pid, token: 'tok' }
            : { mounted: false };
        }
        return vm.runInNewContext(expression, workbenchSandbox);
      }
      return true;
    }
  });
  const port = await mock.listen();
  t.after(() => mock.close());

  const backdropBlank = {
    id: 'backdrop-blank',
    type: 'page',
    title: '',
    url: 'data:text/html,<!doctype html><html><body style="background:#141414"></body></html>',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/backdrop-blank`
  };
  const backdropLoading = {
    id: 'backdrop-loading',
    type: 'page',
    title: 'Loading',
    url: 'data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Cscript%3Ewindow.__BOOT__=%22https://agy-loading.invalid/boot%22%3C/script%3E',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/backdrop-loading`
  };
  const aboutBlank = {
    id: 'about-blank',
    type: 'page',
    title: 'about:blank',
    url: 'about:blank',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/about-blank`
  };
  const devtoolsTarget = {
    id: 'devtools-panel',
    type: 'page',
    title: 'DevTools',
    url: 'devtools://devtools/bundled/inspector.html',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/devtools-panel`
  };
  const workbenchPage = {
    id: 'workbench-main',
    type: 'page',
    title: 'Antigravity',
    url: 'http://127.0.0.1:63382/c/11111111-2222-3333-4444-555555555555',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/workbench-main`
  };

  const rawJsonList = [backdropBlank, backdropLoading, aboutBlank, devtoolsTarget, workbenchPage];
  mock.setListEntries(rawJsonList);

  const tStart = performance.now();

  const stateFromRaw = await liveHost.inspectLiveCdpState({
    _discoverCdp: async () => ({ port, pages: rawJsonList, allPages: rawJsonList })
  });
  assert.deepEqual(stateFromRaw.pages.map(p => p.id), ['workbench-main']);
  assert.deepEqual(stateFromRaw.origins, ['http://127.0.0.1:63382']);

  const stateFromHttp = await liveHost.inspectLiveCdpState({ port, strictPort: true });
  assert.deepEqual(stateFromHttp.pages.map(p => p.id), ['workbench-main']);

  const hotInjectTargets = [];
  const reinjectRes = await liveHost.reinjectMissingCdpPagesIfNeeded(
    { port, pages: rawJsonList, allTargets: rawJsonList },
    { port: 45555, pid: process.pid, token: 'tok', version: PROJECT_VERSION },
    {
      stateDir,
      _ignoreWatchLock: true,
      connectTimeoutMs: 120,
      evalTimeoutMs: 120,
      _hotInject: async (opts) => {
        for (const p of opts.targetPages || []) {
          hotInjectTargets.push(p.id);
        }
        workbenchInjected = true;
        return { ok: true, injectedCount: (opts.targetPages || []).length };
      }
    }
  );
  assert.equal(reinjectRes.reinjected, true);
  assert.deepEqual(hotInjectTargets, ['workbench-main']);

  const directBackdropVerdict = await liveHost.evaluatePageNeedsReinject(backdropLoading, {
    expectedVer: PROJECT_VERSION,
    expectedPort: 45555,
    cdpClientFactory: localApi.createCdpClient,
    probeOwnerHealthFn: async () => false,
    connectTimeoutMs: 120,
    evalTimeoutMs: 120
  });
  assert.equal(directBackdropVerdict.status, 'ignored_non_workbench');
  assert.equal(directBackdropVerdict.needsInject, false);

  const bridgeMgr = liveHost.createCdpBridgeManager({
    secret: 'r36-bridge-secret',
    getPort: () => 45555,
    connectTimeoutMs: 120,
    evalTimeoutMs: 120,
    probeTimeoutMs: 120
  });
  t.after(() => bridgeMgr.closeAll());
  const attachBackdrop = await bridgeMgr.attachPage(backdropLoading);
  assert.equal(attachBackdrop.ok, false);
  assert.equal(attachBackdrop.reason, 'ignored_non_workbench_target');
  await bridgeMgr.syncPages(rawJsonList);

  const i18nBundle = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
  });
  const directI18nSkip = await liveI18n.injectRuntimeI18nTarget(backdropLoading, i18nBundle, {
    connectTimeoutMs: 120,
    evalTimeoutMs: 120
  });
  assert.equal(directI18nSkip.ok, true);
  assert.equal(directI18nSkip.skipped, true);
  assert.equal(directI18nSkip.reason, 'ignored_non_workbench_target');

  const i18nRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true },
    connectTimeoutMs: 150,
    evalTimeoutMs: 150,
    injectTimeoutMs: 1500,
    _discoverCdp: async () => ({ port, pages: rawJsonList, allPages: rawJsonList })
  });
  assert.equal(i18nRes.ok, true);
  assert.equal(i18nRes.targetCount, 1);
  assert.equal(i18nRes.injectedCount, 1);
  assert.equal(i18nRes.targets[0].id, 'workbench-main');

  const probeRes = await liveI18n.probeRuntimeI18nTargets({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true },
    connectTimeoutMs: 150,
    evalTimeoutMs: 150,
    _discoverCdp: async () => ({ port, pages: rawJsonList, allPages: rawJsonList })
  });
  assert.equal(probeRes.totalTargets, 1);
  assert.equal(probeRes.activeTargets, 1);
  assert.equal(probeRes.targets[0].id, 'workbench-main');

  const elapsedMs = performance.now() - tStart;
  const forbiddenIds = new Set(['backdrop-blank', 'backdrop-loading', 'about-blank', 'devtools-panel']);
  assert.deepEqual(
    mock.wsUpgrades.filter(id => forbiddenIds.has(id)),
    [],
    'must never open WebSocket to skipped backdrop or devtools targets'
  );
  assert.deepEqual(
    mock.evalLog.filter(entry => forbiddenIds.has(entry.targetId)),
    [],
    'must never send Runtime.evaluate to skipped backdrop or devtools targets'
  );
  assert.ok(elapsedMs < 3000, `backdrop skip + workbench inject took ${elapsedMs.toFixed(1)}ms`);
});

test('R36-03: 单目标 WebSocket 握手超时与 Runtime.evaluate 硬超时立即关闭连接且绝不阻塞同窗口正常活跃工作台', async (t) => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const stateDir = makeTempDir('ag-r36-timeout-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const healthySandbox = createHostVmSandbox();
  let firstHealthyEvalFinishedAt = 0;

  const mock = createRealMockCdpServer({
    hangHandshakeIds: new Set(['hung-handshake-tab']),
    hangEvalIds: new Set(['hung-eval-tab']),
    onEvaluate: ({ targetId, expression }) => {
      if (targetId === 'healthy-tab') {
        if (firstHealthyEvalFinishedAt === 0) {
          firstHealthyEvalFinishedAt = performance.now();
        }
        if (expression.includes('window.__AGContextMeterLive')) {
          return { mounted: false };
        }
        return vm.runInNewContext(expression, healthySandbox);
      }
      return true;
    }
  });
  const port = await mock.listen();
  t.after(() => mock.close());

  const hungHandshakePage = {
    id: 'hung-handshake-tab',
    type: 'page',
    title: 'Antigravity',
    url: 'http://127.0.0.1:63382/c/hung-handshake',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/hung-handshake-tab`
  };
  const hungEvalPage = {
    id: 'hung-eval-tab',
    type: 'page',
    title: 'Antigravity',
    url: 'http://127.0.0.1:63382/c/hung-eval',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/hung-eval-tab`
  };
  const healthyPage = {
    id: 'healthy-tab',
    type: 'page',
    title: 'Antigravity',
    url: 'http://127.0.0.1:63382/c/healthy',
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/healthy-tab`
  };

  const mixedPages = [hungHandshakePage, hungEvalPage, healthyPage];
  const injectedIds = [];
  const t0 = performance.now();
  const reinjectOut = await liveHost.reinjectMissingCdpPagesIfNeeded(
    { port, pages: mixedPages, allTargets: mixedPages },
    { port: 46666, pid: process.pid, token: 'tok-r36', version: PROJECT_VERSION },
    {
      stateDir,
      _ignoreWatchLock: true,
      connectTimeoutMs: 220,
      evalTimeoutMs: 220,
      _hotInject: async (opts) => {
        for (const p of opts.targetPages || []) injectedIds.push(p.id);
        return { ok: true, injectedCount: (opts.targetPages || []).length };
      }
    }
  );
  const reinjectElapsed = performance.now() - t0;

  assert.equal(reinjectOut.reinjected, true);
  assert.deepEqual(injectedIds, ['healthy-tab']);
  assert.ok(firstHealthyEvalFinishedAt > 0 && (firstHealthyEvalFinishedAt - t0) < 200, 'healthy tab must be inspected concurrently without waiting for hung tabs');
  assert.ok(reinjectElapsed < 1500, `parallel bounded timeout elapsed ${reinjectElapsed.toFixed(1)}ms`);

  await new Promise((r) => setTimeout(r, 150));
  assert.ok(mock.wsClosedIds.includes('hung-eval-tab'), 'timed-out eval target WebSocket must be closed');
  assert.ok(mock.wsClosedIds.includes('hung-handshake-tab'), 'timed-out handshake socket must be closed');

  const i18nStart = performance.now();
  const i18nOut = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true },
    connectTimeoutMs: 90,
    evalTimeoutMs: 90,
    injectTimeoutMs: 1500,
    _discoverCdp: async () => ({ port, pages: mixedPages, allPages: mixedPages })
  });
  const i18nElapsed = performance.now() - i18nStart;
  assert.equal(i18nOut.injectedCount, 1);
  assert.equal(i18nOut.failedCount, 2);
  assert.equal(i18nOut.targets.find(x => x.id === 'healthy-tab')?.ok, true);
  assert.match(String(i18nOut.targets.find(x => x.id === 'hung-eval-tab')?.error || ''), /timeout/i);
  assert.ok(i18nElapsed < 1500, `live-i18n parallel timeout elapsed ${i18nElapsed.toFixed(1)}ms`);

  const probeOut = await liveI18n.probeRuntimeI18nTargets({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true },
    connectTimeoutMs: 90,
    evalTimeoutMs: 90,
    _discoverCdp: async () => ({ port, pages: mixedPages, allPages: mixedPages })
  });
  assert.equal(probeOut.totalTargets, 3);
  assert.equal(probeOut.activeTargets, 1);
  assert.equal(probeOut.targets.find(x => x.id === 'healthy-tab')?.i18nActive, true);
  assert.match(String(probeOut.targets.find(x => x.id === 'hung-eval-tab')?.error || ''), /timeout/i);

  let lateWsClosed = 0;
  const lateConnectFactory = () => new Promise((resolve) => {
    setTimeout(() => {
      resolve({
        ws: { close() { lateWsClosed += 1; } },
        evaluateValue: async () => true
      });
    }, 80);
  });
  await assert.rejects(
    () => liveHost.openCdpClientWithTimeout(lateConnectFactory, `ws://127.0.0.1:${port}/devtools/page/late`, 30),
    /connect timeout/i
  );
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(lateWsClosed, 1, 'late-resolving CDP client must close ws automatically');

  let evalTimeoutWsClosed = 0;
  const hungEvalClient = {
    ws: { close() { evalTimeoutWsClosed += 1; } },
    evaluateValue: () => new Promise(() => {})
  };
  await assert.rejects(
    () => liveHost.evaluateCdpValueWithTimeout(hungEvalClient, '1+1', 35, 'test-eval'),
    /timeout/i
  );
  assert.equal(evalTimeoutWsClosed, 1, 'eval timeout must immediately close ws once');

  const rawHangSockets = new Set();
  const rawHangServer = net.createServer((sock) => {
    rawHangSockets.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => rawHangSockets.delete(sock));
    sock.resume();
  });
  await new Promise((r) => rawHangServer.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => {
    for (const sock of rawHangSockets) {
      try { sock.destroy(); } catch {}
    }
    rawHangSockets.clear();
    rawHangServer.close(() => r());
  }));
  const hangPort = rawHangServer.address().port;

  let syncedHealthy = false;
  const bridgeMgr = liveHost.createCdpBridgeManager({
    secret: 'r36-sync-secret',
    getPort: () => 46666,
    connectTimeoutMs: 70,
    evalTimeoutMs: 70,
    probeTimeoutMs: 70,
    createCdpClientFn: async (wsUrl, opts) => {
      if (wsUrl.includes(`:${hangPort}/`)) {
        return localApi.createCdpClient(wsUrl, opts);
      }
      syncedHealthy = true;
      return {
        evaluateValue: async () => false,
        close: () => {}
      };
    }
  });
  t.after(() => bridgeMgr.closeAll());

  const syncStart = performance.now();
  await bridgeMgr.syncPages([
    { id: 'raw-hang', type: 'page', url: 'http://127.0.0.1:63382/c/raw-hang', webSocketDebuggerUrl: `ws://127.0.0.1:${hangPort}/devtools/page/raw-hang` },
    { id: 'sync-ok', type: 'page', url: 'http://127.0.0.1:63382/c/sync-ok', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/sync-ok` }
  ]);
  const syncElapsed = performance.now() - syncStart;
  assert.equal(syncedHealthy, true, 'hung page in syncPages must not block healthy sibling page');
  assert.ok(syncElapsed < 1000, `syncPages bounded timeout elapsed ${syncElapsed.toFixed(1)}ms`);
});

test('R36-04: 保留 AG_METER_TEST_MODE=1 / NODE_TEST_CONTEXT 下 /open-external 测试态拦截护栏零回退', async (t) => {
  const origSpawn = childProcess.spawn;
  const realSpawnCalls = [];
  childProcess.spawn = function spySpawn(...args) {
    realSpawnCalls.push(args);
    throw new Error(`unexpected spawn in test mode: ${String(args[0])}`);
  };
  t.after(() => { childProcess.spawn = origSpawn; });

  assert.equal(liveHost.isExternalOpenBlockedInTestMode({ env: { AG_METER_TEST_MODE: '1' } }), true);
  assert.equal(liveHost.isExternalOpenBlockedInTestMode({ env: { NODE_TEST_CONTEXT: 'child' } }), true);

  const origin = 'http://127.0.0.1:63382';
  const secret = 'r36-open-ext-secret';
  const handler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    getAllowedOrigins: () => [origin]
  });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => {
    handler.dispose();
    await new Promise((r) => {
      server.closeAllConnections?.();
      server.close(r);
    });
  });

  const payload = JSON.stringify({ url: 'https://example.com' });
  const resp = await new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: server.address().port,
      path: '/open-external',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Origin: origin,
        'X-AG-Context-Token': secret
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(payload);
  });

  assert.equal(resp.status, 200);
  assert.equal(resp.json.ok, false);
  assert.equal(resp.json.blockedInTestMode, true);
  assert.equal(realSpawnCalls.length, 0);
});
