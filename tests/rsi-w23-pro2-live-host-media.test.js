'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const childProcess = require('node:child_process');

const {
  isLoopbackHostname,
  isLoopbackWatchControlUrl,
  isLoopbackDebuggerWsUrl,
  hasAllowedLoopbackOrigin,
  detectRunningHostProxyArgs,
  closeLiveDashboardServer,
  createWatchRestartClient,
  createLiveRequestHandler,
  startEmbeddedLiveHost
} = require('../lib/live-host');

const {
  listSiblingMedia,
  readLocalMediaSlice,
  releaseMediaTicket,
  buildSiblingSliceFromSorted,
  isLoopbackRemoteAddress
} = require('../lib/meter-media-preview');

function makeTmpDir(prefix = 'ag-w23-pro2-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

async function startHttpServer(handler, host = '127.0.0.1') {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const addr = server.address();
  const formattedHost = host.includes(':') ? `[${host}]` : host;
  return {
    server,
    port: addr.port,
    baseUrl: `http://${formattedHost}:${addr.port}`,
    async close() {
      await new Promise((resolve) => {
        try {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
          if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
          if (!server.listening) {
            resolve();
            return;
          }
          server.close(() => resolve());
        } catch {
          resolve();
        }
      });
    }
  };
}

async function postJson(baseUrl, routePath, { token, origin, body = {} }) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      'X-AG-Context-Token': token
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { }
  return { status: res.status, json, text };
}

test('R23-03 P1: unified loopback validators accept IPv6 [::1]/::1 and reject all non-loopback hosts', async (t) => {
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('LOCALHOST'), true);
  assert.equal(isLoopbackHostname('::1'), true);
  assert.equal(isLoopbackHostname('[::1]'), true);
  assert.equal(isLoopbackHostname('0.0.0.0'), false);
  assert.equal(isLoopbackHostname('::'), false);
  assert.equal(isLoopbackHostname('127.0.0.1.evil.com'), false);
  assert.equal(isLoopbackHostname('localhost.evil.com'), false);
  assert.equal(isLoopbackHostname('[::1].evil.com'), false);
  assert.equal(isLoopbackHostname('192.168.1.10'), false);

  assert.equal(isLoopbackDebuggerWsUrl('ws://127.0.0.1:9222/devtools/page/1'), true);
  assert.equal(isLoopbackDebuggerWsUrl('ws://localhost:9222/devtools/page/1'), true);
  assert.equal(isLoopbackDebuggerWsUrl('ws://[::1]:9222/devtools/page/1'), true);
  assert.equal(isLoopbackDebuggerWsUrl('wss://[::1]:9222/devtools/page/1'), false);
  assert.equal(isLoopbackDebuggerWsUrl('ws://[0:0:0:0:0:0:0:1]:9222/devtools/page/1'), true);
  assert.equal(isLoopbackDebuggerWsUrl('ws://example.com:9222/devtools/page/1'), false);
  assert.equal(isLoopbackDebuggerWsUrl('ws://192.168.0.2:9222/devtools/page/1'), false);
  assert.equal(isLoopbackDebuggerWsUrl('http://[::1]:9222/devtools/page/1'), false);

  assert.equal(isLoopbackWatchControlUrl('http://127.0.0.1:45555/restart-host'), true);
  assert.equal(isLoopbackWatchControlUrl('http://localhost:45555/restart-host'), true);
  assert.equal(isLoopbackWatchControlUrl('http://[::1]:45555/restart-host'), true);
  assert.equal(isLoopbackWatchControlUrl('http://[0:0:0:0:0:0:0:1]:45555/restart-host'), true);
  assert.equal(isLoopbackWatchControlUrl('http://[::1]:45555/other'), false);
  assert.equal(isLoopbackWatchControlUrl('https://[::1]:45555/restart-host'), false);
  assert.equal(isLoopbackWatchControlUrl('http://10.0.0.5:45555/restart-host'), false);

  const ipv4Set = new Set(['http://127.0.0.1:43123']);
  assert.equal(hasAllowedLoopbackOrigin(ipv4Set, 'http://[::1]:43123'), true);
  assert.equal(hasAllowedLoopbackOrigin(ipv4Set, 'http://localhost:43123'), true);
  assert.equal(hasAllowedLoopbackOrigin(ipv4Set, 'http://[::1]:43124'), false);
  assert.equal(hasAllowedLoopbackOrigin(ipv4Set, 'https://[::1]:43123'), false);
  assert.equal(hasAllowedLoopbackOrigin(ipv4Set, 'http://evil.example:43123'), false);

  const ipv6Set = new Set(['http://[::1]:43123']);
  assert.equal(hasAllowedLoopbackOrigin(ipv6Set, 'http://127.0.0.1:43123'), true);
  assert.equal(hasAllowedLoopbackOrigin(ipv6Set, 'http://localhost:43123'), true);
  assert.equal(hasAllowedLoopbackOrigin(ipv6Set, 'http://127.0.0.1:43999'), false);

  const token = 'w23-pro2-loopback-token';
  const handler = createLiveRequestHandler({
    api: { origin: 'http://127.0.0.1:43123', origins: ['http://127.0.0.1:43123'] },
    secret: token
  });
  const srv = await startHttpServer(handler);
  t.after(async () => {
    handler.dispose?.();
    await srv.close();
  });

  const v6Allowed = await postJson(srv.baseUrl, '/runtime-info', {
    token,
    origin: 'http://[::1]:43123'
  });
  assert.equal(v6Allowed.status, 200);
  assert.equal(v6Allowed.json.ok, true);

  const v6WrongPort = await postJson(srv.baseUrl, '/runtime-info', {
    token,
    origin: 'http://[::1]:49999'
  });
  assert.equal(v6WrongPort.status, 403);

  const externalOrigin = await postJson(srv.baseUrl, '/runtime-info', {
    token,
    origin: 'https://evil.example'
  });
  assert.equal(externalOrigin.status, 403);

  const blockedOpenExt = await postJson(srv.baseUrl, '/open-external', {
    token,
    origin: 'http://[::1]:43123',
    body: { url: 'https://example.com/docs' }
  });
  assert.equal(blockedOpenExt.status, 200);
  assert.equal(blockedOpenExt.json.ok, false);
  assert.equal(blockedOpenExt.json.blockedInTestMode, true);

  let capturedReqOpts = null;
  const origHttpRequest = http.request;
  http.request = function patchedHttpRequest(opts, cb) {
    capturedReqOpts = opts;
    const { EventEmitter } = require('node:events');
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.destroy = () => {};
    req.write = () => {};
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      res.setEncoding = () => {};
      process.nextTick(() => {
        cb(res);
        res.emit('data', JSON.stringify({ ok: true, accepted: true }));
        res.emit('end');
      });
    };
    return req;
  };
  try {
    const watchClient = createWatchRestartClient({
      controlUrl: 'http://[::1]:45555/restart-host',
      controlToken: 'watch-v6-tok',
      watchPid: process.pid,
      isPidAlive: () => true
    });
    assert.equal(watchClient.isAvailable(), true);
    const restartRes = await watchClient.requestRestart({ reason: 'test_ipv6' });
    assert.equal(restartRes.ok, true);
    assert.equal(restartRes.accepted, true);
    assert.equal(capturedReqOpts.hostname, '::1');
    assert.equal(capturedReqOpts.port, 45555);
    assert.equal(capturedReqOpts.path, '/restart-host');
    assert.equal(capturedReqOpts.headers['X-AG-Watch-Token'], 'watch-v6-tok');
  } finally {
    http.request = origHttpRequest;
  }
});

test('R23-03 P1: detectRunningHostProxyArgs avoids POSIX ps on win32 and detects proxy via command line and launcher state fallback', async (t) => {
  const invokedBinaries = [];
  const winCmdResult = detectRunningHostProxyArgs({
    platform: 'win32',
    allowInTest: true,
    _execFileSync: (bin) => {
      invokedBinaries.push(bin);
      return [
        '"D:\\AntigravityContextViewer\\antigravity-test\\Antigravity.exe" --type=renderer --proxy-server=http://127.0.0.1:9999',
        '"D:\\AntigravityContextViewer\\antigravity-test\\Antigravity.exe" --remote-debugging-port=0 --proxy-server="http://127.0.0.1:7897" --proxy-bypass-list="localhost;127.0.0.1;<local>"'
      ].join('\r\n');
    }
  });
  assert.equal(invokedBinaries.length, 1);
  assert.notEqual(path.basename(invokedBinaries[0]).toLowerCase(), 'ps');
  assert.deepEqual(winCmdResult, {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7897',
    bypassList: 'localhost;127.0.0.1;<local>'
  });

  const stateDir = makeTmpDir('ag-w23-proxy-state-');
  t.after(() => rmDirSafe(stateDir));
  fs.mkdirSync(path.join(stateDir, 'launchers'), { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'launchers', 'launch-config.json'), JSON.stringify({
    proxyEnabled: true,
    proxyUrl: 'http://127.0.0.1:10809',
    chromiumBypass: 'localhost;127.0.0.1;::1'
  }), 'utf8');

  const fallbackRes = detectRunningHostProxyArgs({
    platform: 'win32',
    allowInTest: true,
    stateDir,
    _execFileSync: () => {
      throw new Error('powershell_unavailable');
    }
  });
  assert.deepEqual(fallbackRes, {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:10809',
    bypassList: 'localhost;127.0.0.1;::1'
  });

  const directMainRes = detectRunningHostProxyArgs({
    platform: 'win32',
    allowInTest: true,
    stateDir,
    _execFileSync: () => '"D:\\AntigravityContextViewer\\antigravity-test\\Antigravity.exe" --remote-debugging-port=0'
  });
  assert.equal(directMainRes, null);

  fs.writeFileSync(path.join(stateDir, 'launch-proxy-status.json'), JSON.stringify({
    ts: Date.now(),
    bypassed: true,
    reason: 'proxy_port_unreachable',
    proxyUrlRedacted: 'http://127.0.0.1:10809'
  }), 'utf8');
  const bypassedRes = detectRunningHostProxyArgs({
    platform: 'win32',
    allowInTest: true,
    stateDir,
    _execFileSync: () => ''
  });
  assert.equal(bypassedRes, null);
});

test('R23-03 P1: /open-dashboard-browser heals closed cached server, blocks external launch in test mode, and closes on host disposal', async (t) => {
  await closeLiveDashboardServer();
  const createdServers = [];
  const startMockDashboard = async () => {
    const srvObj = await startHttpServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    const record = {
      ok: true,
      port: srvObj.port,
      pid: process.pid,
      baseUrl: srvObj.baseUrl,
      url: srvObj.baseUrl,
      server: srvObj.server,
      close: () => {
        if (typeof srvObj.server.closeAllConnections === 'function') srvObj.server.closeAllConnections();
        if (srvObj.server.listening) srvObj.server.close();
      }
    };
    createdServers.push(record);
    return record;
  };
  t.after(async () => {
    await closeLiveDashboardServer();
    for (const item of createdServers) {
      try { item.close(); } catch { }
    }
  });

  const origin = 'http://127.0.0.1:43210';
  const token = 'w23-pro2-dashboard-token';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: token,
    _startCliUiServer: startMockDashboard
  });
  const hostSrv = await startHttpServer(handler);
  t.after(async () => {
    handler.dispose?.();
    await hostSrv.close();
  });

  const first = await postJson(hostSrv.baseUrl, '/open-dashboard-browser', {
    token,
    origin,
    body: { sessionId: 'sess-a', source: 'desktop', openExternal: true }
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.openedExternal, false);
  assert.equal(createdServers.length, 1);
  assert.equal(createdServers[0].server.listening, true);

  const second = await postJson(hostSrv.baseUrl, '/open-dashboard-browser', {
    token,
    origin,
    body: { sessionId: 'sess-b', source: 'cli', openExternal: false }
  });
  assert.equal(second.status, 200);
  assert.equal(second.json.port, first.json.port);
  assert.equal(createdServers.length, 1);

  await new Promise((resolve) => createdServers[0].server.close(() => resolve()));
  assert.equal(createdServers[0].server.listening, false);

  const healed = await postJson(hostSrv.baseUrl, '/open-dashboard-browser', {
    token,
    origin,
    body: { sessionId: 'sess-c', source: 'desktop', openExternal: true }
  });
  assert.equal(healed.status, 200);
  assert.equal(healed.json.ok, true);
  assert.equal(healed.json.openedExternal, false);
  assert.equal(createdServers.length, 2);
  assert.notEqual(healed.json.port, first.json.port);
  assert.equal(createdServers[1].server.listening, true);

  handler.dispose();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(createdServers[1].server.listening, false);
  assert.equal(globalThis.__agLiveDashboardServerPromise, null);

  const embedded = await startEmbeddedLiveHost({
    api: { origin, origins: [origin] },
    initialOrigins: [origin],
    _startCliUiServer: startMockDashboard
  });
  const embRes = await embedded.invokeLocal('/open-dashboard-browser', { openExternal: true });
  assert.equal(embRes.ok, true);
  assert.equal(embRes.openedExternal, false);
  assert.equal(createdServers.length, 3);
  assert.equal(createdServers[2].server.listening, true);

  await embedded.stop();
  assert.equal(createdServers[2].server.listening, false);
  assert.equal(globalThis.__agLiveDashboardServerPromise, null);
});

test('R23-04 P1: buildSiblingSliceFromSorted centers around current item with boundary compensation and preserves disk casing', () => {
  const all1000 = Array.from({ length: 1000 }, (_, i) => `Frame_${String(i).padStart(4, '0')}.PNG`);
  const mid = buildSiblingSliceFromSorted(all1000, 'frame_0599.png', 500, 'D:\\pics');
  assert.equal(mid.ok, true);
  assert.equal(mid.truncated, true);
  assert.equal(mid.items.length, 500);
  assert.equal(mid.index, 249);
  assert.equal(mid.items[0].name, 'Frame_0350.PNG');
  assert.equal(mid.items[248].name, 'Frame_0598.PNG');
  assert.equal(mid.items[249].name, process.platform === 'win32' ? 'Frame_0599.PNG' : 'frame_0599.png');
  assert.equal(mid.items[250].name, 'Frame_0600.PNG');
  assert.equal(mid.items[499].name, 'Frame_0849.PNG');

  const nearStart = buildSiblingSliceFromSorted(all1000, 'Frame_0005.PNG', 500, 'D:\\pics');
  assert.equal(nearStart.items.length, 500);
  assert.equal(nearStart.index, 5);
  assert.equal(nearStart.items[0].name, 'Frame_0000.PNG');
  assert.equal(nearStart.items[499].name, 'Frame_0499.PNG');

  const nearEnd = buildSiblingSliceFromSorted(all1000, 'Frame_0995.PNG', 500, 'D:\\pics');
  assert.equal(nearEnd.items.length, 500);
  assert.equal(nearEnd.index, 495);
  assert.equal(nearEnd.items[0].name, 'Frame_0500.PNG');
  assert.equal(nearEnd.items[499].name, 'Frame_0999.PNG');
});

test('R23-04 P1: oversized directory (>4000 files) streams a single-pass centered window without tail cut or jump', async (t) => {
  const bigDir = makeTmpDir('ag-w23-bigdir-');
  t.after(() => rmDirSafe(bigDir));
  for (let i = 0; i < 4020; i += 1) {
    fs.writeFileSync(path.join(bigDir, `shot_${String(i).padStart(4, '0')}.png`), '');
  }
  const target = path.join(bigDir, 'shot_2099.png');

  let spawnCount = 0;
  const origSpawn = childProcess.spawn;
  childProcess.spawn = function patchedSpawn(...args) {
    spawnCount += 1;
    return origSpawn.apply(this, args);
  };
  try {
    const res = await listSiblingMedia(target, { maxItems: 500 });
    assert.equal(res.ok, true);
    assert.equal(res.truncated, true);
    assert.equal(res.items.length, 500);
    assert.equal(res.index, 249);
    assert.equal(res.items[0].name, 'shot_1850.png');
    assert.equal(res.items[248].name, 'shot_2098.png');
    assert.equal(res.items[249].name, 'shot_2099.png');
    assert.equal(res.items[250].name, 'shot_2100.png');
    assert.equal(res.items[499].name, 'shot_2349.png');
    if (process.platform === 'win32') {
      assert.equal(spawnCount, 1);
    }
  } finally {
    childProcess.spawn = origSpawn;
  }
});

test('R23-04 P1: Windows hidden/system target file is inserted at natural sort position without polluting normal sibling cache', {
  skip: process.platform !== 'win32'
}, async (t) => {
  const dir = makeTmpDir('ag-w23-hidden-');
  t.after(() => rmDirSafe(dir));
  const attribExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe');

  const soleDir = path.join(dir, 'sole');
  fs.mkdirSync(soleDir);
  const soleHidden = path.join(soleDir, 'OnlyHidden.png');
  fs.writeFileSync(soleHidden, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
  childProcess.execFileSync(attribExe, ['+H', soleHidden], { windowsHide: true });

  const soleRes = await listSiblingMedia(soleHidden);
  assert.equal(soleRes.ok, true);
  assert.equal(soleRes.index, 0);
  assert.deepEqual(soleRes.items.map(x => x.name), ['OnlyHidden.png']);

  const mixDir = path.join(dir, 'mixed');
  fs.mkdirSync(mixDir);
  const f1 = path.join(mixDir, 'pic_1.png');
  const f2Hidden = path.join(mixDir, 'pic_2.png');
  const f3System = path.join(mixDir, 'pic_3.png');
  const f4 = path.join(mixDir, 'pic_4.png');
  for (const f of [f1, f2Hidden, f3System, f4]) {
    fs.writeFileSync(f, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
  }
  childProcess.execFileSync(attribExe, ['+H', f2Hidden], { windowsHide: true });
  childProcess.execFileSync(attribExe, ['+S', f3System], { windowsHide: true });

  const openHidden = await listSiblingMedia(f2Hidden);
  assert.equal(openHidden.ok, true);
  assert.deepEqual(openHidden.items.map(x => x.name), ['pic_1.png', 'pic_2.png', 'pic_4.png']);
  assert.equal(openHidden.index, 1);

  const openSystem = await listSiblingMedia(f3System);
  assert.equal(openSystem.ok, true);
  assert.deepEqual(openSystem.items.map(x => x.name), ['pic_1.png', 'pic_3.png', 'pic_4.png']);
  assert.equal(openSystem.index, 1);

  const openNormal = await listSiblingMedia(f1);
  assert.equal(openNormal.ok, true);
  assert.deepEqual(openNormal.items.map(x => x.name), ['pic_1.png', 'pic_4.png']);
  assert.equal(openNormal.index, 0);
});

test('R23-04 P1: createVideoTicket supports IPv6 loopback remote address check and [::1] origin tickets', async (t) => {
  assert.equal(isLoopbackRemoteAddress('127.0.0.1'), true);
  assert.equal(isLoopbackRemoteAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackRemoteAddress('::1'), true);
  assert.equal(isLoopbackRemoteAddress('[::1]'), true);
  assert.equal(isLoopbackRemoteAddress('192.168.1.5'), false);
  assert.equal(isLoopbackRemoteAddress('2001:db8::1'), false);

  const dir = makeTmpDir('ag-w23-video-v6-');
  t.after(() => rmDirSafe(dir));
  const videoFile = path.join(dir, 'clip.mp4');
  const header = Buffer.from('000000206674797069736f6d00000000', 'hex');
  fs.writeFileSync(videoFile, Buffer.concat([header, Buffer.alloc(256, 7)]));

  const v6Origin = 'http://[::1]:4488';
  const slice = await readLocalMediaSlice(videoFile, { origin: v6Origin });
  assert.equal(slice.ok, true);
  assert.equal(slice.kind, 'video');
  t.after(() => releaseMediaTicket(slice.ticket));

  const res = await fetch(slice.url, { headers: { Origin: v6Origin, Range: 'bytes=4-11' } });
  assert.equal(res.status, 206);
  assert.equal(await res.text(), 'ftypisom');
});
