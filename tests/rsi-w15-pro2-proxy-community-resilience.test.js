'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const http = require('node:http');
const net = require('node:net');
const childProcess = require('node:child_process');

const proxy = require('../lib/meter-proxy');
const communitySubmit = require('../lib/meter-community-submit');

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);

function listenServer(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const onErr = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onErr);
      resolve(server.address());
    };
    server.once('error', onErr);
    server.once('listening', onListening);
    server.listen(0, host);
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function makeFakeIssue(num, overrides = {}) {
  return {
    id: 10000 + num,
    number: num,
    title: overrides.title || `Issue #${num}`,
    body: overrides.body || `Body for #${num}`,
    state: overrides.state || 'open',
    comments: overrides.comments ?? 0,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`,
    created_at: overrides.created_at || '2026-12-20T00:00:00Z',
    updated_at: overrides.updated_at || '2026-12-21T00:00:00Z',
    user: { login: overrides.author || 'tester-user', avatar_url: '' },
    labels: [],
    reactions: {}
  };
}

function makeFakeComment(id, issueNum, bodyText) {
  return {
    id,
    body: bodyText,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}#issuecomment-${id}`,
    issue_url: `https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}`,
    created_at: '2026-12-21T01:00:00Z',
    updated_at: '2026-12-21T01:00:00Z',
    user: { login: 'comment-user', avatar_url: '' },
    reactions: {}
  };
}

test('R15-03 (1): detectSystemProxy 60s 负缓存与热路径零阻塞异步单飞刷新', async (t) => {
  proxy.resetSystemProxyCacheForTest();
  t.after(() => proxy.resetSystemProxyCacheForTest());

  const proxyEnvKeys = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy'];
  const savedEnv = {};
  for (const k of proxyEnvKeys) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  t.after(() => {
    for (const k of proxyEnvKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  assert.equal(proxy.SYSTEM_PROXY_CACHE_TTL_MS, 60000);

  const origExecFileSync = childProcess.execFileSync;
  let syncCalls = 0;
  childProcess.execFileSync = function () {
    syncCalls += 1;
    throw new Error('hot path must not invoke execFileSync');
  };
  t.after(() => { childProcess.execFileSync = origExecFileSync; });

  const pendingCallbacks = [];
  let asyncCalls = 0;
  const mockExecFile = (_bin, _args, _opts, cb) => {
    asyncCalls += 1;
    pendingCallbacks.push(cb);
    return { kill() { } };
  };

  const t0 = 1_700_000_000_000;
  const cold1 = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 });
  const cold2 = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 + 100 });
  assert.equal(syncCalls, 0);
  assert.equal(asyncCalls, 1);
  assert.equal(cold1.detected, false);
  assert.equal(cold2.detected, false);

  pendingCallbacks.shift()(null, '    ProxyEnable    REG_DWORD    0x0\r\n');
  await new Promise((r) => setImmediate(r));

  for (let i = 0; i < 10; i += 1) {
    const negHit = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 + 1000 + i * 5000 });
    assert.equal(negHit.detected, false);
  }
  assert.equal(syncCalls, 0);
  assert.equal(asyncCalls, 1);

  const staleSnapshot = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 + 60001 });
  const staleConcurrent = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 + 60002 });
  assert.equal(syncCalls, 0);
  assert.equal(asyncCalls, 2);
  assert.equal(staleSnapshot.detected, false);
  assert.equal(staleConcurrent.detected, false);

  const winOut = '    ProxyEnable    REG_DWORD    0x1\r\n    ProxyServer    REG_SZ    127.0.0.1:7897\r\n';
  const macOut = '<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 7897\n}\n';
  pendingCallbacks.shift()(null, process.platform === 'darwin' ? macOut : winOut);
  await new Promise((r) => setImmediate(r));

  const fresh = proxy.detectSystemProxy({ execFile: mockExecFile, nowMs: t0 + 61000 });
  assert.equal(syncCalls, 0);
  assert.equal(asyncCalls, 2);
  if (process.platform === 'win32' || process.platform === 'darwin') {
    assert.equal(fresh.detected, true);
    assert.equal(fresh.proxyUrl, 'http://127.0.0.1:7897');
  }

  let macAsyncCalls = 0;
  let releaseMac = null;
  const macExecFile = (_bin, _args, _opts, cb) => {
    macAsyncCalls += 1;
    releaseMac = () => cb(null, macOut);
    return { kill() { } };
  };
  proxy.resetSystemProxyCacheForTest();
  const p1 = proxy.refreshSystemProxyCacheAsync({
    platform: 'darwin',
    env: {},
    execFile: macExecFile,
    updateCache: true,
    nowMs: t0 + 200000
  });
  const p2 = proxy.refreshSystemProxyCacheAsync({
    platform: 'darwin',
    env: {},
    execFile: macExecFile,
    updateCache: true,
    nowMs: t0 + 200000
  });
  assert.equal(p1, p2);
  assert.equal(macAsyncCalls, 1);
  releaseMac();
  const macRes = await p1;
  assert.equal(macRes.detected, true);
  assert.equal(macRes.source, 'darwin_scutil');
  assert.equal(macRes.proxyUrl, 'http://127.0.0.1:7897');

  let killedOnTimeout = false;
  const hangingExecFile = () => ({
    kill() { killedOnTimeout = true; }
  });
  const timedOutRes = await proxy.refreshSystemProxyCacheAsync({
    platform: 'win32',
    env: {},
    execFile: hangingExecFile,
    timeoutMs: 40
  });
  assert.equal(killedOnTimeout, true);
  assert.equal(timedOutRes.detected, false);

  const explicitSyncRes = proxy.detectSystemProxy({
    platform: 'win32',
    env: {},
    allowSyncProbe: true,
    execFileSync: () => winOut
  });
  assert.equal(explicitSyncRes.detected, true);
  assert.equal(explicitSyncRes.proxyUrl, 'http://127.0.0.1:7897');
});

test('R15-03 (2): isLoopbackHost 正确识别 IPv4 映射回环地址并拒绝非回环地址', () => {
  const loopbackCases = [
    'localhost',
    'api.localhost',
    '127.0.0.1',
    '127.42.99.7',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    '::ffff:127.0.0.1',
    '[::ffff:127.0.0.1]',
    '::ffff:127.0.0.2',
    '::ffff:127.255.255.254',
    '0:0:0:0:0:ffff:127.0.0.1',
    '0000:0000:0000:0000:0000:ffff:127.10.20.30',
    '::ffff:7f00:1',
    '[::ffff:7f00:fffe]',
    new URL('http://[::ffff:127.0.0.1]:8080/ping').hostname,
    new URL('http://[::ffff:127.12.34.56]:9090/ping').hostname
  ];
  for (const host of loopbackCases) {
    assert.equal(proxy.isLoopbackHost(host), true, `expected loopback: ${host}`);
  }

  const nonLoopbackCases = [
    '',
    'example.com',
    '128.0.0.1',
    '192.168.1.1',
    '::ffff:192.168.1.1',
    '::ffff:128.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:127.999.0.1',
    '::ffff:8000:1',
    '2001:db8::1'
  ];
  for (const host of nonLoopbackCases) {
    assert.equal(proxy.isLoopbackHost(host), false, `expected non-loopback: ${host}`);
  }
});

test('R15-03 (3): requestViaElectronNet 上下行背压 pause/drain 与 set-cookie 原始数组保留', async () => {
  const reqWriteChunks = [];
  let reqStreamPauseCount = 0;
  let reqStreamResumeCount = 0;
  let eResPauseCount = 0;
  let eResResumeCount = 0;

  let activeEReq = null;
  let activeERes = null;

  const mockElectronNet = {
    request() {
      const eReq = new EventEmitter();
      let writeCalls = 0;
      eReq.setHeader = () => { };
      eReq.abort = () => { };
      eReq.write = (chunk) => {
        writeCalls += 1;
        reqWriteChunks.push(Buffer.from(chunk));
        if (writeCalls === 1) return false;
        return true;
      };
      eReq.end = () => {
        const eRes = new EventEmitter();
        eRes.statusCode = 200;
        eRes.statusMessage = 'OK';
        eRes.headers = {
          'content-type': ['application/octet-stream'],
          'set-cookie': ['session=abc123; Path=/; HttpOnly'],
          'x-multi': ['v1', 'v2']
        };
        eRes.pause = () => { eResPauseCount += 1; };
        eRes.resume = () => { eResResumeCount += 1; };
        activeERes = eRes;
        setImmediate(() => eReq.emit('response', eRes));
      };
      activeEReq = eReq;
      return eReq;
    }
  };

  const reqStream = new EventEmitter();
  reqStream.pause = () => { reqStreamPauseCount += 1; };
  reqStream.resume = () => { reqStreamResumeCount += 1; };

  const resPromise = proxy.requestViaElectronNet('https://example.invalid/upload-stream', {
    method: 'POST',
    reqStream,
    highWaterMark: 16,
    _electronNet: mockElectronNet
  });

  reqStream.emit('data', Buffer.from('part-one-'));
  assert.equal(reqStreamPauseCount, 1);
  const resumeBeforeDrain = reqStreamResumeCount;
  activeEReq.emit('drain');
  assert.equal(reqStreamResumeCount, resumeBeforeDrain + 1);
  reqStream.emit('data', Buffer.from('part-two'));
  reqStream.emit('end');

  const pass = await resPromise;
  assert.equal(Buffer.concat(reqWriteChunks).toString('utf8'), 'part-one-part-two');
  assert.ok(Array.isArray(pass.headers['set-cookie']));
  assert.deepEqual(pass.headers['set-cookie'], ['session=abc123; Path=/; HttpOnly']);
  assert.equal(pass.headers['content-type'], 'application/octet-stream');

  const bigChunk1 = Buffer.alloc(64, 0x61);
  const bigChunk2 = Buffer.alloc(64, 0x62);
  activeERes.emit('data', bigChunk1);
  assert.equal(eResPauseCount, 1);

  const received = [];
  await new Promise((resolve, reject) => {
    pass.on('data', (c) => received.push(c));
    pass.on('error', reject);
    pass.on('end', resolve);
    setImmediate(() => {
      activeERes.emit('data', bigChunk2);
      activeERes.emit('end');
    });
  });

  assert.ok(eResResumeCount >= 1);
  assert.equal(Buffer.concat(received).length, 128);
  assert.deepEqual(Buffer.concat(received), Buffer.concat([bigChunk1, bigChunk2]));
});

test('R15-03 (4): requestWithProxyTunnel 响应 AbortSignal 并在握手与传输阶段立即销毁隧道 Socket', async (t) => {
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    () => proxy.requestWithProxyTunnel('http://127.0.0.1:1/never', {
      signal: preAborted.signal,
      useProxy: false
    }),
    (err) => err && (err.code === 'ABORT_ERR' || err.name === 'AbortError')
  );

  const httpHandshakeSockets = new Set();
  const stalledHttpProxy = net.createServer((sock) => {
    httpHandshakeSockets.add(sock);
    sock.on('error', () => { });
    sock.on('close', () => httpHandshakeSockets.delete(sock));
    sock.resume();
  });
  const httpProxyAddr = await listenServer(stalledHttpProxy);
  t.after(async () => {
    for (const s of httpHandshakeSockets) { try { s.destroy(); } catch { } }
    await closeServer(stalledHttpProxy);
  });

  const acHttp = new AbortController();
  const pHttp = proxy.requestWithProxyTunnel('http://example.invalid:80/slow-connect', {
    proxyUrl: `http://127.0.0.1:${httpProxyAddr.port}`,
    noProxy: '',
    timeoutMs: 10000,
    signal: acHttp.signal
  });
  for (let i = 0; i < 40 && httpHandshakeSockets.size === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(httpHandshakeSockets.size, 1);
  acHttp.abort();
  await assert.rejects(
    () => pHttp,
    (err) => err && (err.code === 'ABORT_ERR' || err.name === 'AbortError')
  );
  for (let i = 0; i < 40 && httpHandshakeSockets.size > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(httpHandshakeSockets.size, 0);

  const socksHandshakeSockets = new Set();
  const stalledSocksProxy = net.createServer((sock) => {
    socksHandshakeSockets.add(sock);
    sock.on('error', () => { });
    sock.on('close', () => socksHandshakeSockets.delete(sock));
    sock.resume();
  });
  const socksProxyAddr = await listenServer(stalledSocksProxy);
  t.after(async () => {
    for (const s of socksHandshakeSockets) { try { s.destroy(); } catch { } }
    await closeServer(stalledSocksProxy);
  });

  const acSocks = new AbortController();
  const pSocks = proxy.requestWithProxyTunnel('http://example.invalid:80/slow-socks', {
    proxyUrl: `socks5://127.0.0.1:${socksProxyAddr.port}`,
    noProxy: '',
    timeoutMs: 10000,
    signal: acSocks.signal
  });
  for (let i = 0; i < 40 && socksHandshakeSockets.size === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(socksHandshakeSockets.size, 1);
  acSocks.abort();
  await assert.rejects(
    () => pSocks,
    (err) => err && (err.code === 'ABORT_ERR' || err.name === 'AbortError')
  );
  for (let i = 0; i < 40 && socksHandshakeSockets.size > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(socksHandshakeSockets.size, 0);

  const activeTunnelSockets = new Set();
  const stalledBodyProxy = net.createServer((sock) => {
    activeTunnelSockets.add(sock);
    sock.on('close', () => activeTunnelSockets.delete(sock));
    let connected = false;
    sock.on('data', () => {
      if (!connected) {
        connected = true;
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      }
    });
  });
  const bodyProxyAddr = await listenServer(stalledBodyProxy);
  t.after(async () => {
    for (const s of activeTunnelSockets) { try { s.destroy(); } catch { } }
    await closeServer(stalledBodyProxy);
  });

  const acBody = new AbortController();
  const pBody = proxy.requestWithProxyTunnel('http://example.invalid:80/stalled-response', {
    proxyUrl: `http://127.0.0.1:${bodyProxyAddr.port}`,
    noProxy: '',
    timeoutMs: 10000,
    signal: acBody.signal
  });
  for (let i = 0; i < 40 && activeTunnelSockets.size === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(activeTunnelSockets.size, 1);
  acBody.abort();
  await assert.rejects(
    () => pBody,
    (err) => err && (err.code === 'ABORT_ERR' || err.name === 'AbortError')
  );
  for (let i = 0; i < 40 && activeTunnelSockets.size > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(activeTunnelSockets.size, 0);
});

test('R15-04 (1): loungeFeedCache 鉴权态隔离、401 匿名重试清空 If-None-Match 且不污染匿名共享缓存', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  communitySubmit.clearCanonicalRepoApiCache();
  t.after(() => {
    communitySubmit.clearCommunityLoungeFeedCache();
    communitySubmit.clearCanonicalRepoApiCache();
  });

  assert.equal(communitySubmit.buildLoungeAuthCacheFingerprint(''), 'anon');
  const fpA = communitySubmit.buildLoungeAuthCacheFingerprint('ghp_expired_token_aaaaaaaaaa');
  const fpB = communitySubmit.buildLoungeAuthCacheFingerprint('ghp_fresh_token_bbbbbbbbbbbb');
  assert.match(fpA, /^tok_[0-9a-f]{12}$/);
  assert.match(fpB, /^tok_[0-9a-f]{12}$/);
  assert.notEqual(fpA, fpB);
  assert.equal(fpA.includes('ghp_expired'), false);

  const expiredToken = 'ghp_expired_token_aaaaaaaaaa';
  const freshToken = 'ghp_fresh_token_bbbbbbbbbbbb';
  const seenRequests = [];

  const stubServer = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    const inm = req.headers['if-none-match'] || '';
    seenRequests.push({
      path: parsed.pathname,
      search: parsed.search,
      auth,
      ifNoneMatch: inm
    });

    if (auth === `Bearer ${expiredToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }

    if (parsed.pathname.endsWith('/issues/161/comments')) {
      const etag = 'W/"comments-161-v1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeComment(9001, 161, 'clean comment')]));
      return;
    }

    if (parsed.pathname.endsWith('/issues/161')) {
      const etag = 'W/"issue-161-v1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(makeFakeIssue(161, { title: 'Lounge 161', comments: 1 })));
      return;
    }

    if (parsed.pathname.endsWith('/issues/comments')) {
      const etag = 'W/"recent-v1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeComment(9001, 161, 'clean comment')]));
      return;
    }

    if (parsed.pathname.endsWith('/pulls')) {
      const etag = 'W/"pulls-v1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([]));
      return;
    }

    if (parsed.pathname.endsWith('/issues')) {
      const etag = 'W/"issues-v1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeIssue(161, { title: 'Lounge 161', comments: 1 })]));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  const addr = await listenServer(stubServer);
  t.after(() => closeServer(stubServer));
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const baseOpts = {
    apiBaseUrl: baseUrl,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true,
    disableDiskCache: true
  };
  const t0 = 1_700_100_000_000;

  const anonIdx = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index' },
    { ...baseOpts, nowMs: t0 }
  );
  assert.equal(anonIdx.ok, true);
  assert.equal(anonIdx.authExpired, undefined);

  seenRequests.length = 0;
  const expiredIdx = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', githubToken: expiredToken },
    { ...baseOpts, nowMs: t0 + 1000 }
  );
  assert.equal(expiredIdx.ok, true);
  assert.equal(expiredIdx.authExpired, true);
  assert.equal(expiredIdx.degradedToAnonymous, true);
  const anonRetryIdxReqs = seenRequests.filter((r) => r.auth === '' && (r.path.endsWith('/issues') || r.path.endsWith('/pulls') || r.path.endsWith('/issues/comments')));
  assert.ok(anonRetryIdxReqs.length >= 3);
  for (const r of anonRetryIdxReqs) {
    assert.equal(r.ifNoneMatch, '');
  }

  const anonIdxAgain = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index' },
    { ...baseOpts, nowMs: t0 + 2000 }
  );
  assert.equal(anonIdxAgain.ok, true);
  assert.equal(anonIdxAgain.fromCache, true);
  assert.equal(anonIdxAgain.authExpired, undefined);
  assert.equal(anonIdxAgain.degradedToAnonymous, undefined);
  assert.equal(anonIdxAgain.errorCategory, null);

  seenRequests.length = 0;
  const freshIdx = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', githubToken: freshToken },
    { ...baseOpts, nowMs: t0 + 2500 }
  );
  assert.equal(freshIdx.ok, true);
  assert.equal(freshIdx.authReady, true);
  assert.equal(freshIdx.authExpired, undefined);
  assert.equal(freshIdx.degradedToAnonymous, undefined);
  assert.equal(freshIdx.errorCategory, null);
  assert.ok(seenRequests.some((r) => r.auth === `Bearer ${freshToken}`));

  let tokenARevoked = false;
  const tokenATemp = 'ghp_rotatable_token_ccccccccc';
  const threadSeen = [];
  const threadStub = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    const inm = req.headers['if-none-match'] || '';
    threadSeen.push({ path: parsed.pathname, auth, ifNoneMatch: inm });

    if (tokenARevoked && auth === `Bearer ${tokenATemp}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }
    if (parsed.pathname.endsWith('/issues/161/comments')) {
      const etag = 'W/"thread-c-1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeComment(9101, 161, 'thread comment')]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/161')) {
      const etag = 'W/"thread-h-1"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(makeFakeIssue(161, { title: 'Thread 161', comments: 1 })));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const threadAddr = await listenServer(threadStub);
  t.after(() => closeServer(threadStub));
  const threadOpts = {
    apiBaseUrl: `http://127.0.0.1:${threadAddr.port}`,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true,
    disableDiskCache: true
  };

  const thWarm = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 161, githubToken: tokenATemp },
    { ...threadOpts, nowMs: t0 }
  );
  assert.equal(thWarm.ok, true);
  assert.equal(thWarm.etag, 'W/"thread-h-1"');

  tokenARevoked = true;
  threadSeen.length = 0;
  const thDegraded = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 161, githubToken: tokenATemp },
    { ...threadOpts, nowMs: t0 + 20000 }
  );
  assert.equal(thDegraded.ok, true);
  assert.equal(thDegraded.authExpired, true);
  assert.equal(thDegraded.degradedToAnonymous, true);
  const firstAuthedAttempt = threadSeen.find((r) => r.auth === `Bearer ${tokenATemp}` && r.path.endsWith('/issues/161'));
  assert.equal(firstAuthedAttempt?.ifNoneMatch, 'W/"thread-h-1"');
  const anonThreadRetries = threadSeen.filter((r) => r.auth === '');
  assert.ok(anonThreadRetries.length >= 2);
  for (const r of anonThreadRetries) {
    assert.equal(r.ifNoneMatch, '');
  }

  const thAnonAfter = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 161 },
    { ...threadOpts, nowMs: t0 + 21000 }
  );
  assert.equal(thAnonAfter.ok, true);
  assert.equal(thAnonAfter.authExpired, undefined);
  assert.equal(thAnonAfter.errorCategory, null);

  const thRelogin = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 161, githubToken: freshToken },
    { ...threadOpts, nowMs: t0 + 22000 }
  );
  assert.equal(thRelogin.ok, true);
  assert.equal(thRelogin.authReady, true);
  assert.equal(thRelogin.authExpired, undefined);
  assert.equal(thRelogin.errorCategory, null);
});

test('R15-04 (2): communityImageAssetsRepoCache 30 分钟 TTL 与上传 404/422 清缓存自愈重探', async (t) => {
  communitySubmit.clearCommunityImageUploadCache();
  t.after(() => communitySubmit.clearCommunityImageUploadCache());

  assert.equal(communitySubmit.COMMUNITY_IMAGE_ASSETS_REPO_CACHE_TTL_MS, 30 * 60 * 1000);

  const state = {
    repoExists: true,
    defaultBranch: 'main',
    nextPutStatus: null,
    getRepoCalls: 0,
    createRepoCalls: 0,
    putCalls: 0
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const urlPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      if (req.method === 'GET' && urlPath === '/user') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ login: 'asset-tester' }));
        return;
      }
      if (req.method === 'GET' && urlPath === '/repos/asset-tester/acv-community-assets') {
        state.getRepoCalls += 1;
        if (!state.repoExists) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: 'acv-community-assets',
          private: false,
          default_branch: state.defaultBranch
        }));
        return;
      }
      if (req.method === 'POST' && urlPath === '/user/repos') {
        state.createRepoCalls += 1;
        state.repoExists = true;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: 'acv-community-assets',
          private: false,
          default_branch: state.defaultBranch
        }));
        return;
      }
      const putMatch = /^\/repos\/asset-tester\/acv-community-assets\/contents\/(.+)$/.exec(urlPath);
      if (req.method === 'PUT' && putMatch) {
        state.putCalls += 1;
        if (state.nextPutStatus) {
          const code = state.nextPutStatus;
          state.nextPutStatus = null;
          res.writeHead(code, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: code === 404 ? 'Not Found' : 'Unprocessable Entity' }));
          return;
        }
        const objectPath = putMatch[1];
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          content: {
            path: objectPath,
            download_url: `https://raw.githubusercontent.com/asset-tester/acv-community-assets/${state.defaultBranch}/${objectPath}`
          }
        }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const uploadPayload = {
    dataBase64: PNG_BYTES.toString('base64'),
    fileName: 'shot.png',
    githubToken: 'ghp_upload_resilience_123456'
  };
  const commonOpts = {
    apiBaseUrl: baseUrl,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true
  };
  const t0 = 1_700_200_000_000;

  const u1 = await communitySubmit.uploadCommunityImage(uploadPayload, { ...commonOpts, nowMs: t0 });
  assert.equal(u1.ok, true);
  assert.equal(state.getRepoCalls, 1);

  const u2 = await communitySubmit.uploadCommunityImage(uploadPayload, { ...commonOpts, nowMs: t0 + 15 * 60 * 1000 });
  assert.equal(u2.ok, true);
  assert.equal(state.getRepoCalls, 1);

  const u3 = await communitySubmit.uploadCommunityImage(uploadPayload, { ...commonOpts, nowMs: t0 + 30 * 60 * 1000 + 1000 });
  assert.equal(u3.ok, true);
  assert.equal(state.getRepoCalls, 2);

  state.repoExists = false;
  state.nextPutStatus = 404;
  const u404 = await communitySubmit.uploadCommunityImage(uploadPayload, { ...commonOpts, nowMs: t0 + 31 * 60 * 1000 });
  assert.equal(u404.ok, true);
  assert.equal(state.getRepoCalls, 3);
  assert.equal(state.createRepoCalls, 1);

  state.defaultBranch = 'assets-v2';
  state.nextPutStatus = 422;
  const u422 = await communitySubmit.uploadCommunityImage(uploadPayload, { ...commonOpts, nowMs: t0 + 32 * 60 * 1000 });
  assert.equal(u422.ok, true);
  assert.equal(state.getRepoCalls, 4);
  assert.ok(u422.url.includes('/assets-v2/'));
});
