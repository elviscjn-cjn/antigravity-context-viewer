'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const liveHost = require('../lib/live-host');
const cli = require('../cli');
const { PROJECT_VERSION } = require('../lib/modules-config');

const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'cli.js');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeDevToolsActivePort(appDataDir, lines) {
  const dir = path.join(appDataDir, 'Antigravity');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'DevToolsActivePort');
  const content = Array.isArray(lines) ? lines.join('\n') : String(lines);
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function runCliSubprocess(args, env, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      reject(new Error(`CLI subprocess timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    child.stdout.on('data', (c) => outChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    child.stderr.on('data', (c) => errChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        status: code,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8')
      });
    });
  });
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

function createMockElectronCdpServer(config = {}) {
  const activeSockets = new Set();
  const browserWsPath = config.browserWsPath || '/devtools/browser/w43-browser-pipe-uuid';
  const httpRequests = [];
  const wsUpgradePaths = [];
  const directPageUpgrades = [];
  const getTargetsCalls = [];
  const attachCalls = [];
  const detachCalls = [];
  const evalLog = [];
  const hangEvalIds = config.hangEvalIds instanceof Set ? config.hangEvalIds : new Set();

  let jsonListMode = config.jsonListMode || '404';
  let allowDirectPageWs = config.allowDirectPageWs !== undefined ? Boolean(config.allowDirectPageWs) : false;
  let targets = Array.isArray(config.targets) ? config.targets.slice() : [];
  let sessionSeq = 0;

  const server = http.createServer((req, res) => {
    httpRequests.push(req.url);
    if (req.url === '/json/list') {
      if (jsonListMode === 'hang') {
        return;
      }
      if (jsonListMode === '404') {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      if (jsonListMode === '500') {
        res.statusCode = 500;
        res.end('Internal Error');
        return;
      }
      if (jsonListMode === 'empty') {
        res.setHeader('Content-Type', 'application/json');
        res.end('[]');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      const port = server.address()?.port || 0;
      const listPayload = targets.map((t) => ({
        id: t.targetId || t.id,
        type: t.type || 'page',
        title: t.title || '',
        url: t.url || '',
        webSocketDebuggerUrl: t.webSocketDebuggerUrl || `ws://127.0.0.1:${port}/devtools/page/${t.targetId || t.id}`
      }));
      res.end(JSON.stringify(listPayload));
      return;
    }
    if (req.url === '/' || String(req.url || '').startsWith('/c/')) {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><html><head><script>window.__APP_CONFIG__ = {"csrfToken":"w43-csrf"};</script></head><body></body></html>');
      return;
    }
    res.statusCode = 404;
    res.end('Not Found');
  });

  server.on('connection', (socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
  });

  const attachWsFrameLoop = (socket, onJsonMessage) => {
    let rxBuf = Buffer.alloc(0);
    let fragParts = [];
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const fin = (b0 & 0x80) !== 0;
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
        if (masked && maskKey) {
          for (let i = 0; i < payload.length; i += 1) {
            payload[i] ^= maskKey[i & 3];
          }
        }

        if (opcode === 0x8) {
          try { socket.end(); } catch {}
          return;
        }
        if (opcode === 0x9) {
          try { socket.write(Buffer.from([0x8a, 0x00])); } catch {}
          continue;
        }
        if (opcode === 0x1 || opcode === 0x2) {
          if (fin) {
            fragParts = [];
            onJsonMessage(JSON.parse(payload.toString('utf8')));
          } else {
            fragParts = [payload];
          }
        } else if (opcode === 0x0 && fragParts.length > 0) {
          fragParts.push(payload);
          if (fin) {
            const merged = Buffer.concat(fragParts);
            fragParts = [];
            onJsonMessage(JSON.parse(merged.toString('utf8')));
          }
        }
      }
    });
  };

  const completeWsHandshake = (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
  };

  const handleTargetCommand = (socket, targetId, msg, sessionId = null) => {
    const sendReply = (resultObj, errorObj = null) => {
      const envelope = {
        id: msg.id,
        ...(sessionId ? { sessionId } : {}),
        ...(errorObj ? { error: errorObj } : { result: resultObj })
      };
      if (!socket.destroyed) {
        socket.write(encodeWsTextFrame(JSON.stringify(envelope)));
      }
    };

    if (msg.method === 'Runtime.evaluate') {
      const expression = String(msg.params?.expression || '');
      evalLog.push({
        targetId,
        via: sessionId ? 'browser_session' : 'direct_page_ws',
        sessionId,
        length: expression.length,
        snippet: expression.slice(0, 120)
      });
      if (hangEvalIds.has(targetId)) {
        return;
      }
      try {
        const value = typeof config.onEvaluate === 'function'
          ? config.onEvaluate({ targetId, expression, sessionId })
          : true;
        sendReply({ result: { type: typeof value, value } });
      } catch (err) {
        sendReply({
          exceptionDetails: {
            text: err?.message || String(err)
          }
        });
      }
      return;
    }

    if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
      sendReply({ identifier: `doc-script-${targetId}` });
      return;
    }

    sendReply({});
  };

  server.on('upgrade', (req, socket) => {
    activeSockets.add(socket);
    socket.on('error', () => {});
    const reqUrl = String(req.url || '');
    wsUpgradePaths.push(reqUrl);

    if (reqUrl === browserWsPath) {
      completeWsHandshake(req, socket);
      const sessions = new Map();
      attachWsFrameLoop(socket, (msg) => {
        if (msg.sessionId) {
          const boundTargetId = sessions.get(msg.sessionId);
          if (!boundTargetId) {
            socket.write(encodeWsTextFrame(JSON.stringify({
              id: msg.id,
              sessionId: msg.sessionId,
              error: { code: -32001, message: 'Session not found' }
            })));
            return;
          }
          handleTargetCommand(socket, boundTargetId, msg, msg.sessionId);
          return;
        }

        if (msg.method === 'Target.getTargets') {
          getTargetsCalls.push(msg.id);
          const targetInfos = targets.map((t) => ({
            targetId: String(t.targetId || t.id),
            type: t.type || 'page',
            title: t.title || '',
            url: t.url || '',
            attached: false
          }));
          socket.write(encodeWsTextFrame(JSON.stringify({
            id: msg.id,
            result: { targetInfos }
          })));
          return;
        }

        if (msg.method === 'Target.attachToTarget') {
          const targetId = String(msg.params?.targetId || '');
          attachCalls.push({ targetId, flatten: Boolean(msg.params?.flatten) });
          const found = targets.find((t) => String(t.targetId || t.id) === targetId);
          if (!found) {
            socket.write(encodeWsTextFrame(JSON.stringify({
              id: msg.id,
              error: { code: -32602, message: `No target with given id: ${targetId}` }
            })));
            return;
          }
          const sessionId = `w43-sess-${++sessionSeq}-${targetId}`;
          sessions.set(sessionId, targetId);
          socket.write(encodeWsTextFrame(JSON.stringify({
            id: msg.id,
            result: { sessionId }
          })));
          return;
        }

        if (msg.method === 'Target.detachFromTarget') {
          const sid = String(msg.params?.sessionId || '');
          detachCalls.push(sid);
          sessions.delete(sid);
          socket.write(encodeWsTextFrame(JSON.stringify({
            id: msg.id,
            result: {}
          })));
          return;
        }

        socket.write(encodeWsTextFrame(JSON.stringify({
          id: msg.id,
          result: {}
        })));
      });
      return;
    }

    const pageMatch = reqUrl.match(/^\/devtools\/page\/([^/?#]+)$/);
    if (pageMatch && allowDirectPageWs) {
      const targetId = decodeURIComponent(pageMatch[1]);
      directPageUpgrades.push(targetId);
      completeWsHandshake(req, socket);
      attachWsFrameLoop(socket, (msg) => {
        handleTargetCommand(socket, targetId, msg, null);
      });
      return;
    }

    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.end();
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
    browserWsPath,
    listen,
    close,
    setTargets: (next) => { targets = Array.isArray(next) ? next.slice() : []; },
    setJsonListMode: (mode) => { jsonListMode = mode; },
    setAllowDirectPageWs: (allow) => { allowDirectPageWs = Boolean(allow); },
    hangEvalIds,
    httpRequests,
    wsUpgradePaths,
    directPageUpgrades,
    getTargetsCalls,
    attachCalls,
    detachCalls,
    evalLog
  };
}

test('W43-01: parseDevToolsActivePortFile 同时提取第 1 行端口与第 2 行 /devtools/browser/ 路径并防御非法格式', (t) => {
  liveHost.clearBrowserWsEndpointCacheForTest();
  const appDataDir = makeTempDir('acv-w43-portfile-');
  t.after(() => fs.rmSync(appDataDir, { recursive: true, force: true }));

  const missing = liveHost.parseDevToolsActivePortFile({ appDataDir });
  assert.equal(missing.exists, false);
  assert.equal(missing.valid, false);
  assert.equal(missing.port, null);
  assert.equal(missing.browserWsPath, null);

  writeDevToolsActivePort(appDataDir, ['59232', '/devtools/browser/7f8a9b10-1122-3344-5566-778899aabbcc']);
  const validTwoLines = liveHost.parseDevToolsActivePortFile({ appDataDir });
  assert.equal(validTwoLines.exists, true);
  assert.equal(validTwoLines.valid, true);
  assert.equal(validTwoLines.port, 59232);
  assert.equal(validTwoLines.browserWsPath, '/devtools/browser/7f8a9b10-1122-3344-5566-778899aabbcc');
  assert.equal(validTwoLines.browserWsUrl, 'ws://127.0.0.1:59232/devtools/browser/7f8a9b10-1122-3344-5566-778899aabbcc');

  writeDevToolsActivePort(appDataDir, ['59233', '/devtools/page/not-a-browser-path']);
  const nonBrowserPath = liveHost.parseDevToolsActivePortFile({ appDataDir });
  assert.equal(nonBrowserPath.valid, true);
  assert.equal(nonBrowserPath.port, 59233);
  assert.equal(nonBrowserPath.browserWsPath, null);
  assert.equal(nonBrowserPath.browserWsUrl, null);

  writeDevToolsActivePort(appDataDir, ['invalid-port', '/devtools/browser/abc']);
  const badPort = liveHost.parseDevToolsActivePortFile({ appDataDir });
  assert.equal(badPort.exists, true);
  assert.equal(badPort.valid, false);
  assert.equal(badPort.port, null);
  assert.equal(badPort.browserWsPath, null);
});

test('W43-02: /json/list 不可用时通过 DevToolsActivePort Browser WebSocket Target.getTargets 与 attachToTarget 成功发现并注入主工作台', async (t) => {
  liveHost.clearBrowserWsEndpointCacheForTest();
  const appDataDir = makeTempDir('acv-w43-bws-appdata-');
  const stateDir = makeTempDir('acv-w43-bws-state-');
  t.after(() => {
    liveHost.clearBrowserWsEndpointCacheForTest();
    fs.rmSync(appDataDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  const pageState = {
    injectedBundleLoaded: false,
    liveConfig: null
  };

  const mock = createMockElectronCdpServer({
    jsonListMode: '404',
    allowDirectPageWs: false,
    hangEvalIds: new Set(['splash-loading', 'blank-181818']),
    onEvaluate: ({ targetId, expression }) => {
      if (targetId !== 'workbench-primary') return null;
      if (expression.startsWith('window.__AGContextMeterLive=')) {
        const jsonPart = expression.slice('window.__AGContextMeterLive='.length);
        pageState.liveConfig = JSON.parse(jsonPart);
        return true;
      }
      if (expression.includes('__AGContextMeter') && expression.length > 25000) {
        pageState.injectedBundleLoaded = true;
        return true;
      }
      if (expression.includes('verifyHotReloadAndRefreshQuota')) {
        return {
          rendererVersion: PROJECT_VERSION,
          backendSource: 'live-host',
          backendVersion: PROJECT_VERSION,
          quotaOk: true
        };
      }
      if (expression.includes('effectiveBackendSource') && expression.includes('domMounted')) {
        return {
          active: pageState.injectedBundleLoaded,
          domMounted: pageState.injectedBundleLoaded,
          pluginSuspended: false,
          version: pageState.injectedBundleLoaded ? PROJECT_VERSION : null,
          rendererBuildId: 'w43-build-id',
          hasIpcBridge: false,
          hasQuotaIpcBridge: false,
          hasAccountsIpcBridge: false,
          hasRehydrateIpcBridge: false,
          hasRestartBridge: false,
          ipcBackendVersion: null,
          liveBridgeAttached: pageState.liveConfig
            ? { version: pageState.liveConfig.version, port: pageState.liveConfig.port, backendSource: 'live-host' }
            : null,
          effectiveBackendSource: pageState.injectedBundleLoaded ? 'live-host' : null,
          effectiveBackendVersion: pageState.injectedBundleLoaded ? PROJECT_VERSION : null,
          badgeText: '18%',
          route: '/c/w43-main',
          latest: null,
          runtimeI18nActive: false
        };
      }
      if (expression.includes('ownerKind: "live"')) {
        return pageState.injectedBundleLoaded
          ? {
              mounted: true,
              suspended: false,
              ownerKind: 'live',
              version: PROJECT_VERSION,
              port: 49100,
              pid: process.pid,
              token: 'w43-tok'
            }
          : { mounted: false };
      }
      return null;
    }
  });

  const port = await mock.listen();
  t.after(() => mock.close());

  mock.setTargets([
    {
      targetId: 'splash-loading',
      type: 'page',
      title: 'Loading Antigravity',
      url: 'data:text/html;charset=utf-8,%3Chtml%3E%3Cbody%3Ehttps://agy-loading.invalid/splash%3C/body%3E%3C/html%3E'
    },
    {
      targetId: 'blank-181818',
      type: 'page',
      title: '',
      url: 'data:text/html,<!doctype html><html><body style="background:#181818"></body></html>'
    },
    {
      targetId: 'workbench-primary',
      type: 'page',
      title: 'Antigravity',
      url: `http://127.0.0.1:${port}/c/w43-main`
    }
  ]);

  writeDevToolsActivePort(appDataDir, [String(port), mock.browserWsPath]);

  const discoveredAuto = await liveHost.discoverCdpTargetsWithBrowserFallback({ appDataDir });
  assert.equal(discoveredAuto.port, port);
  assert.equal(discoveredAuto.discoveryTransport, 'browser_ws');
  assert.equal(discoveredAuto.pages.length, 1);
  assert.equal(discoveredAuto.page.id, 'workbench-primary');
  assert.equal(discoveredAuto.page.webSocketDebuggerUrl, `ws://127.0.0.1:${port}/devtools/page/workbench-primary`);

  const discoveredExplicitMatch = await liveHost.discoverCdpTargetsWithBrowserFallback({
    port,
    strictPort: true,
    appDataDir
  });
  assert.equal(discoveredExplicitMatch.port, port);
  assert.equal(discoveredExplicitMatch.discoveryTransport, 'browser_ws');
  assert.deepEqual(discoveredExplicitMatch.pages.map((p) => p.id), ['workbench-primary']);

  const unusedOtherPort = port === 65000 ? 64999 : port + 1;
  liveHost.clearBrowserWsEndpointCacheForTest();
  await assert.rejects(
    () => liveHost.discoverCdpTargetsWithBrowserFallback({
      port: unusedOtherPort,
      strictPort: true,
      appDataDir,
      timeoutMs: 180
    }),
    /尚未就绪|未找到/
  );

  const liveRes = await cli.cmdLive(
    null,
    { port, strictPort: true, appDataDir, stateDir },
    {
      stateDir,
      silent: true,
      chinese: false,
      _ensureBridge: async () => ({
        needed: true,
        ready: true,
        reused: true,
        backendSource: 'live-host',
        backendVersion: PROJECT_VERSION,
        liveInfo: {
          port: 49100,
          token: 'w43-tok',
          pid: process.pid,
          origin: `http://127.0.0.1:${port}`,
          origins: [`http://127.0.0.1:${port}`],
          version: PROJECT_VERSION,
          backendSource: 'live-host'
        }
      })
    }
  );

  assert.equal(liveRes.ok, true);
  assert.equal(liveRes.injectedCount, 1);
  assert.equal(liveRes.windowCount, 1);
  assert.equal(pageState.injectedBundleLoaded, true);
  assert.ok(mock.getTargetsCalls.length >= 1);
  assert.ok(mock.attachCalls.some((c) => c.targetId === 'workbench-primary' && c.flatten === true));

  const postSnap = await cli.queryLiveWindow({ port, strictPort: true, appDataDir });
  assert.equal(postSnap.running, true);
  assert.equal(postSnap.cdpEnabled, true);
  assert.equal(postSnap.pageFound, true);
  assert.equal(postSnap.active, true);
  assert.equal(postSnap.version, PROJECT_VERSION);
  assert.equal(Boolean(postSnap.pageFrozen), false);
});

test('W43-03: 严格跳过 data:text/html (#181818) / agy-loading.invalid / about: / devtools:// 冻结背景页，不触发任何 Runtime.evaluate', async (t) => {
  liveHost.clearBrowserWsEndpointCacheForTest();
  const appDataDir = makeTempDir('acv-w43-skip-appdata-');
  const stateDir = makeTempDir('acv-w43-skip-state-');
  t.after(() => {
    liveHost.clearBrowserWsEndpointCacheForTest();
    fs.rmSync(appDataDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  const nonWorkbenchIds = new Set([
    'splash-data-invalid',
    'splash-http-invalid',
    'backdrop-dark-181818',
    'about-blank-bg',
    'devtools-inspector',
    'worker-bg'
  ]);

  const mock = createMockElectronCdpServer({
    jsonListMode: 'empty',
    allowDirectPageWs: false,
    hangEvalIds: nonWorkbenchIds,
    onEvaluate: ({ targetId }) => {
      if (targetId === 'workbench-file') {
        return {
          active: true,
          domMounted: true,
          version: PROJECT_VERSION
        };
      }
      return { mounted: false };
    }
  });

  const port = await mock.listen();
  t.after(() => mock.close());

  mock.setTargets([
    {
      targetId: 'splash-data-invalid',
      type: 'page',
      title: 'Splash',
      url: 'data:text/html;base64,PGh0bWw+PGJvZHk+YWd5LWxvYWRpbmcuaW52YWxpZDwvYm9keT48L2h0bWw+'
    },
    {
      targetId: 'splash-http-invalid',
      type: 'page',
      title: 'Boot',
      url: `http://127.0.0.1:${port}/boot?redirect=https://agy-loading.invalid/frame`
    },
    {
      targetId: 'backdrop-dark-181818',
      type: 'page',
      title: '',
      url: 'data:text/html,<html><body style="background:#181818;margin:0"></body></html>'
    },
    {
      targetId: 'about-blank-bg',
      type: 'page',
      title: 'about:blank',
      url: 'about:blank'
    },
    {
      targetId: 'devtools-inspector',
      type: 'page',
      title: 'DevTools',
      url: 'devtools://devtools/bundled/inspector.html'
    },
    {
      targetId: 'worker-bg',
      type: 'service_worker',
      title: 'SW',
      url: `http://127.0.0.1:${port}/sw.js`
    },
    {
      targetId: 'workbench-file',
      type: 'page',
      title: 'Antigravity Workbench',
      url: 'vscode-file://vscode-app/out/vs/code/electron-sandbox/workbench/workbench.html'
    }
  ]);

  writeDevToolsActivePort(appDataDir, [String(port), mock.browserWsPath]);

  const t0 = performance.now();
  const cdpState = await liveHost.inspectLiveCdpState({ appDataDir });
  assert.equal(cdpState.cdpPortAlive, true);
  assert.deepEqual(cdpState.pages.map((p) => p.id), ['workbench-file']);

  const snap = await cli.queryLiveWindow({
    appDataDir,
    connectTimeoutMs: 400,
    evalTimeoutMs: 400
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(snap.running, true);
  assert.equal(snap.cdpEnabled, true);
  assert.equal(snap.pageFound, true);
  assert.equal(snap.active, true);
  assert.ok(elapsedMs < 1500, `expected fast completion without backdrop timeout, got ${elapsedMs.toFixed(1)}ms`);

  assert.deepEqual(
    mock.attachCalls.filter((c) => nonWorkbenchIds.has(c.targetId)),
    []
  );
  assert.deepEqual(
    mock.directPageUpgrades.filter((id) => nonWorkbenchIds.has(id)),
    []
  );
  assert.deepEqual(
    mock.evalLog.filter((e) => nonWorkbenchIds.has(e.targetId)),
    []
  );
});

test('W43-04: 主工作台页面因系统锁屏或后台休眠冻结导致 Runtime.evaluate 超时时，status 与 live 诚实报告 cdpEnabled=true, pageFrozen=true，且解锁后可自动恢复热注入', async (t) => {
  liveHost.clearBrowserWsEndpointCacheForTest();
  const appDataDir = makeTempDir('acv-w43-frozen-appdata-');
  const stateDir = makeTempDir('acv-w43-frozen-state-');
  t.after(() => {
    liveHost.clearBrowserWsEndpointCacheForTest();
    fs.rmSync(appDataDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  const mock = createMockElectronCdpServer({
    jsonListMode: '404',
    allowDirectPageWs: true,
    hangEvalIds: new Set(['workbench-frozen', 'splash-backdrop']),
    onEvaluate: ({ targetId, expression }) => {
      if (targetId === 'workbench-frozen') {
        if (expression.includes('ownerKind: "live"')) {
          return { mounted: false };
        }
        return {
          active: true,
          domMounted: true,
          version: PROJECT_VERSION
        };
      }
      return null;
    }
  });

  const port = await mock.listen();
  t.after(() => mock.close());

  mock.setTargets([
    {
      targetId: 'splash-backdrop',
      type: 'page',
      title: 'Loading',
      url: 'data:text/html,<html><body style="background:#181818">https://agy-loading.invalid</body></html>'
    },
    {
      targetId: 'workbench-frozen',
      type: 'page',
      title: 'Antigravity',
      url: `http://127.0.0.1:${port}/c/frozen-session`
    }
  ]);

  writeDevToolsActivePort(appDataDir, [String(port), mock.browserWsPath]);

  const queryFrozen = await cli.queryLiveWindow({
    port,
    strictPort: true,
    appDataDir,
    connectTimeoutMs: 180,
    evalTimeoutMs: 180
  });
  assert.equal(queryFrozen.running, true);
  assert.equal(queryFrozen.cdpEnabled, true);
  assert.equal(queryFrozen.cdpPort, port);
  assert.equal(queryFrozen.pageFound, true);
  assert.equal(queryFrozen.pageFrozen, true);
  assert.equal(queryFrozen.reason, 'page_frozen');
  assert.match(String(queryFrozen.diagnostic || ''), /锁屏|休眠冻结/);
  assert.doesNotMatch(String(queryFrozen.diagnostic || ''), /未开启 CDP/);

  await assert.rejects(
    () => cli.cmdLive(
      null,
      { port, strictPort: true, appDataDir, stateDir, connectTimeoutMs: 180, evalTimeoutMs: 180 },
      { stateDir, silent: true }
    ),
    (err) => {
      assert.equal(err.code, 'CDP_PAGE_FROZEN');
      assert.equal(err.reason, 'page_frozen');
      assert.equal(err.cdpEnabled, true);
      assert.equal(err.pageFound, true);
      assert.equal(err.pageFrozen, true);
      assert.equal(err.cdpPort, port);
      assert.match(err.message, /已连接/);
      assert.match(err.message, /锁屏|休眠冻结/);
      assert.match(err.message, /Sidecar/);
      assert.doesNotMatch(err.message, /未开启 CDP/);
      return true;
    }
  );

  await assert.rejects(
    () => cli.runLiveCommand(
      { port, strictPort: true, appDataDir, stateDir, connectTimeoutMs: 180, evalTimeoutMs: 180 },
      null,
      { stateDir }
    ),
    (err) => {
      assert.equal(err.code, 'CDP_PAGE_FROZEN');
      assert.equal(err.cdpEnabled, true);
      assert.equal(err.pageFound, true);
      assert.equal(err.pageFrozen, true);
      assert.doesNotMatch(err.message, /未开启 CDP/);
      return true;
    }
  );

  const childEnv = {
    ...process.env,
    APPDATA: appDataDir,
    XDG_CONFIG_HOME: appDataDir,
    AG_METER_STATE_DIR: stateDir,
    AG_METER_TEST_MODE: '1',
    AG_CDP_EVAL_TIMEOUT_MS: '180'
  };

  const statusRun = await runCliSubprocess(
    ['status', '--port', String(port), '--state-dir', stateDir],
    childEnv
  );
  assert.equal(statusRun.status, 0, `cli status stderr: ${statusRun.stderr}`);
  const statusJson = JSON.parse(statusRun.stdout);
  assert.equal(statusJson.liveWindow.running, true);
  assert.equal(statusJson.liveWindow.cdpEnabled, true);
  assert.equal(statusJson.liveWindow.cdpPort, port);
  assert.equal(statusJson.liveWindow.pageFound, true);
  assert.equal(statusJson.liveWindow.pageFrozen, true);
  assert.equal(statusJson.liveWindow.reason, 'page_frozen');

  const liveRun = await runCliSubprocess(
    ['live', '--port', String(port), '--state-dir', stateDir],
    childEnv
  );
  assert.notEqual(liveRun.status, 0);
  const combinedLiveOut = `${liveRun.stdout || ''}\n${liveRun.stderr || ''}`;
  assert.match(combinedLiveOut, /已连接/);
  assert.match(combinedLiveOut, /锁屏|休眠冻结/);
  assert.match(combinedLiveOut, /唤醒客户端窗口后重试/);
  assert.match(combinedLiveOut, /Sidecar/);
  assert.doesNotMatch(combinedLiveOut, /未开启 CDP/);
  assert.doesNotMatch(combinedLiveOut, /未检测到运行中的 Antigravity 主窗口/);

  const cdpState = await liveHost.inspectLiveCdpState({ port, strictPort: true, appDataDir });
  const verifiedPageMap = new Map();
  const frozenReinject = await liveHost.reinjectMissingCdpPagesIfNeeded(
    cdpState,
    { port: 49200, pid: process.pid, token: 'tok-w43', version: PROJECT_VERSION },
    {
      stateDir,
      _ignoreWatchLock: true,
      verifiedPageMap,
      connectTimeoutMs: 160,
      evalTimeoutMs: 160
    }
  );
  assert.equal(frozenReinject.reinjected, false);
  assert.equal(frozenReinject.pageFrozen, true);
  assert.equal(frozenReinject.cdpEnabled, true);
  assert.equal(frozenReinject.pageFound, true);
  assert.equal(verifiedPageMap.size, 0);

  mock.hangEvalIds.delete('workbench-frozen');
  const injectedTargetsAfterWake = [];
  const wokeReinject = await liveHost.reinjectMissingCdpPagesIfNeeded(
    cdpState,
    { port: 49200, pid: process.pid, token: 'tok-w43', version: PROJECT_VERSION },
    {
      stateDir,
      _ignoreWatchLock: true,
      verifiedPageMap,
      connectTimeoutMs: 300,
      evalTimeoutMs: 300,
      _hotInject: async (opts) => {
        for (const p of opts.targetPages || []) {
          injectedTargetsAfterWake.push(p.id);
        }
        return { ok: true, injectedCount: (opts.targetPages || []).length };
      }
    }
  );
  assert.equal(wokeReinject.reinjected, true);
  assert.deepEqual(injectedTargetsAfterWake, ['workbench-frozen']);
});
