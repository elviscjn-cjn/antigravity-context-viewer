'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Duplex } = require('node:stream');
const tls = require('node:tls');
const { DatabaseSync } = require('node:sqlite');

const localApi = require('../lib/local-api');
const communitySubmit = require('../lib/meter-community-submit');
const stepTranslator = require('../lib/meter-step-translator');
const storage = require('../lib/meter-storage');

const PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

function makeBusyError() {
  const err = new Error('database is locked');
  err.code = 'ERR_SQLITE_ERROR';
  err.errcode = 5;
  return err;
}

function makeFakeGhChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = {
    chunks: [],
    write(chunk) {
      this.chunks.push(String(chunk));
      return true;
    }
  };
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    return true;
  };
  return child;
}

function listenServer(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      server.removeListener('error', reject);
      resolve(server.address());
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try {
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function createMockWsSocket(connectEventName, onRequestHeader) {
  let reqBuf = Buffer.alloc(0);
  let upgraded = false;
  const sock = new Duplex({
    read() {},
    write(chunk, _enc, cb) {
      if (!upgraded) {
        reqBuf = Buffer.concat([reqBuf, Buffer.from(chunk)]);
        const idx = reqBuf.indexOf('\r\n\r\n');
        if (idx !== -1) {
          const headerText = reqBuf.subarray(0, idx).toString('utf8');
          if (typeof onRequestHeader === 'function') onRequestHeader(headerText);
          const keyMatch = /Sec-WebSocket-Key:\s*([^\r\n]+)/i.exec(headerText);
          const key = keyMatch ? keyMatch[1].trim() : '';
          const accept = crypto
            .createHash('sha1')
            .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
            .digest('base64');
          upgraded = true;
          setImmediate(() => {
            sock.push(
              [
                'HTTP/1.1 101 Switching Protocols',
                'Upgrade: websocket',
                'Connection: Upgrade',
                `Sec-WebSocket-Accept: ${accept}`,
                '\r\n'
              ].join('\r\n')
            );
          });
        }
      } else {
        setImmediate(() => {
          sock.push(encodeWsTextFrame(JSON.stringify({ ok: true, transport: connectEventName })));
        });
      }
      cb();
    }
  });
  setImmediate(() => sock.emit(connectEventName));
  return sock;
}

test('R22-06-A: local-api 原生放行 IPv6 [::1] 环回 HTTP/HTTPS/WS/WSS 并严格拒绝非回环地址', async (t) => {
  assert.equal(localApi.normalizeLoopbackOrigin('http://[::1]:58321'), 'http://[::1]:58321');
  assert.equal(localApi.normalizeLoopbackOrigin('https://[::1]:44321/path?x=1'), 'https://[::1]:44321');
  assert.equal(localApi.normalizeLoopbackOrigin('http://[0:0:0:0:0:0:0:1]:58321/'), 'http://[::1]:58321');
  assert.equal(localApi.normalizeLoopbackOrigin('http://127.0.0.1:58321'), 'http://127.0.0.1:58321');
  assert.equal(localApi.normalizeLoopbackOrigin('https://localhost:58321'), 'https://localhost:58321');

  const rejectedOrigins = [
    'http://[::2]:58321',
    'https://[fe80::1]:58321',
    'http://[::ffff:127.0.0.1]:58321',
    'http://[::1].evil.com:58321',
    'https://example.com:58321',
    'http://127.0.0.2:58321',
    'http://[::1]:0',
    'http://[::1]:65536',
    'ftp://[::1]:58321'
  ];
  for (const origin of rejectedOrigins) {
    assert.equal(localApi.normalizeLoopbackOrigin(origin), null, `应拒绝非回环地址: ${origin}`);
  }

  assert.equal(localApi.isSameLoopbackEndpoint('https://[::1]:58321', 'https://127.0.0.1:58321'), true);
  assert.equal(localApi.isSameLoopbackEndpoint('https://[::1]:58321', 'https://127.0.0.1:58322'), false);

  const rejectedWsUrls = [
    'ws://example.com:9222/devtools/page/1',
    'wss://example.com:9222/devtools/page/1',
    'ws://[::2]:9222/devtools/page/1',
    'wss://[fe80::1]:9222/devtools/page/1',
    'ws://192.168.1.10:9222/devtools/page/1',
    'http://[::1]:9222/devtools/page/1'
  ];
  for (const url of rejectedWsUrls) {
    await assert.rejects(
      () => localApi.connectCdpWebSocket(url, { timeoutMs: 1000 }),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
  }

  const netConnectCalls = [];
  let wsHostHeader = '';
  t.mock.method(net, 'connect', (port, host) => {
    netConnectCalls.push({ port, host });
    return createMockWsSocket('connect', (headerText) => {
      const m = /Host:\s*([^\r\n]+)/i.exec(headerText);
      if (m) wsHostHeader = m[1].trim();
    });
  });

  const ws = await localApi.connectCdpWebSocket('ws://[::1]:59222/devtools/page/ipv6', { timeoutMs: 3000 });
  const receivedMsg = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ws message timeout')), 2000);
    ws.addEventListener('message', (ev) => {
      clearTimeout(timer);
      resolve(JSON.parse(ev.data));
    });
    ws.send('ping-ipv6-ws');
  });
  ws.close();
  assert.deepEqual(netConnectCalls, [{ port: 59222, host: '::1' }]);
  assert.equal(wsHostHeader, '[::1]:59222');
  assert.deepEqual(receivedMsg, { ok: true, transport: 'connect' });

  const tlsConnectCalls = [];
  let wssHostHeader = '';
  t.mock.method(tls, 'connect', (opts) => {
    tlsConnectCalls.push({ host: opts.host, port: opts.port, rejectUnauthorized: opts.rejectUnauthorized });
    return createMockWsSocket('secureConnect', (headerText) => {
      const m = /Host:\s*([^\r\n]+)/i.exec(headerText);
      if (m) wssHostHeader = m[1].trim();
    });
  });

  const wss = await localApi.connectCdpWebSocket('wss://[::1]:59443/devtools/page/tls', { timeoutMs: 3000 });
  const receivedTlsMsg = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('wss message timeout')), 2000);
    wss.addEventListener('message', (ev) => {
      clearTimeout(timer);
      resolve(JSON.parse(ev.data));
    });
    wss.send('ping-ipv6-wss');
  });
  wss.close();
  assert.deepEqual(tlsConnectCalls, [{ host: '::1', port: 59443, rejectUnauthorized: false }]);
  assert.equal(wssHostHeader, '[::1]:59443');
  assert.deepEqual(receivedTlsMsg, { ok: true, transport: 'secureConnect' });
});

test('R22-06-B: GetSidecars 纳入 READ_ONLY_LS_METHODS 后不误杀并发单飞读请求', async () => {
  assert.equal(localApi.READ_ONLY_LS_METHODS.has('GetSidecars'), true);

  const methodCalls = [];
  let releaseTrajectories = null;
  let releaseSidecars = null;

  const sessionFetch = async (url) => {
    const method = String(url).split('/').pop();
    methodCalls.push(method);
    if (method === 'GetAllCascadeTrajectories') {
      await new Promise((resolve) => {
        releaseTrajectories = resolve;
      });
      return {
        status: 200,
        text: async () => JSON.stringify({ trajectorySummaries: { 'cas-1': { status: 'IDLE' } } })
      };
    }
    if (method === 'GetSidecars') {
      await new Promise((resolve) => {
        releaseSidecars = resolve;
      });
      return {
        status: 200,
        text: async () => JSON.stringify({ sidecars: [{ name: 'swarm_board' }] })
      };
    }
    return {
      status: 200,
      text: async () => JSON.stringify({ ok: true })
    };
  };

  const client = await localApi.connectOrigin('https://[::1]:58321', null, null, {}, {
    capturedCsrfToken: 'csrf-ipv6-test-token',
    sessionFetch
  });

  const traj1 = client.call('GetAllCascadeTrajectories', {});
  const sidecar1 = client.call('GetSidecars', {});
  const sidecar2 = client.call('GetSidecars', {});
  const traj2 = client.call('GetAllCascadeTrajectories', {});

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(methodCalls.filter((m) => m === 'GetAllCascadeTrajectories').length, 1);
  assert.equal(methodCalls.filter((m) => m === 'GetSidecars').length, 1);

  releaseSidecars();
  releaseTrajectories();
  const [rTraj1, rTraj2, rSide1, rSide2] = await Promise.all([traj1, traj2, sidecar1, sidecar2]);
  assert.deepEqual(rTraj1, rTraj2);
  assert.deepEqual(rSide1, rSide2);

  let releaseTrajAfterWrite = null;
  const writeSessionFetch = async (url) => {
    const method = String(url).split('/').pop();
    methodCalls.push(`w:${method}`);
    if (method === 'GetAllCascadeTrajectories') {
      if (!releaseTrajAfterWrite) {
        await new Promise((resolve) => {
          releaseTrajAfterWrite = resolve;
        });
      }
      return { status: 200, text: async () => JSON.stringify({ ok: true }) };
    }
    return { status: 200, text: async () => JSON.stringify({ ok: true }) };
  };

  const writeClient = await localApi.connectOrigin('https://[::1]:58322', null, null, {}, {
    capturedCsrfToken: 'csrf-ipv6-test-token-2',
    sessionFetch: writeSessionFetch
  });
  const wTraj1 = writeClient.call('GetAllCascadeTrajectories', {});
  await new Promise((resolve) => setImmediate(resolve));
  await writeClient.call('DeleteCascadeTrajectory', { cascadeId: 'cas-x' });
  const wTraj2 = writeClient.call('GetAllCascadeTrajectories', {});
  releaseTrajAfterWrite();
  await Promise.all([wTraj1, wTraj2]);
  assert.equal(methodCalls.filter((m) => m === 'w:GetAllCascadeTrajectories').length, 2);
});

test('R22-07-A: startGhWebBrowserAuthEngine 退出码 0 必须以 ghAuthenticated 复核为准，严禁假登录', async () => {
  communitySubmit.clearCommunitySubmitCapabilityCache();

  const childFalseImmediate = makeFakeGhChild();
  const immediateResPromise = communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    ghWebSpawner: () => {
      setImmediate(() => childFalseImmediate.emit('exit', 0));
      return childFalseImmediate;
    },
    ghRunner: async () => ({ ok: false, stdout: '', stderr: 'not logged in', code: 1 }),
    disableOAuthFileStore: true
  });
  const immediateRes = await immediateResPromise;
  assert.equal(immediateRes.ok, false);
  assert.equal(immediateRes.status, 'failed');
  assert.equal(immediateRes.reason, 'gh_web_not_authenticated');
  assert.ok(String(immediateRes.message || '').length > 0);

  const childFalsePending = makeFakeGhChild();
  const pendingRes = await communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    ghWebSpawner: () => {
      setImmediate(() => {
        childFalsePending.stdout.emit('data', 'First copy your one-time code: ABCD-1234\nhttps://github.com/login/device\n');
      });
      return childFalsePending;
    },
    ghRunner: async () => ({ ok: false, stdout: '', stderr: 'auth failed', code: 1 }),
    disableOAuthFileStore: true
  });
  assert.equal(pendingRes.ok, true);
  assert.equal(pendingRes.status, 'pending');

  childFalsePending.emit('exit', 0);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const polledFailed = await communitySubmit.pollGithubBrowserAuth({ sessionId: pendingRes.sessionId });
  assert.equal(polledFailed.ok, false);
  assert.equal(polledFailed.status, 'failed');
  assert.ok(String(polledFailed.message || '').length > 0);

  const childVerifyThrow = makeFakeGhChild();
  const throwPendingRes = await communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    ghWebSpawner: () => {
      setImmediate(() => {
        childVerifyThrow.stdout.emit('data', 'one-time code: EFGH-5678\n');
      });
      return childVerifyThrow;
    },
    ghRunner: async () => {
      throw new Error('gh_capability_probe_crashed');
    },
    disableOAuthFileStore: true
  });
  assert.equal(throwPendingRes.ok, true);
  childVerifyThrow.emit('exit', 0);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const polledThrow = await communitySubmit.pollGithubBrowserAuth({ sessionId: throwPendingRes.sessionId });
  assert.equal(polledThrow.ok, false);
  assert.equal(polledThrow.status, 'failed');

  const childRealOk = makeFakeGhChild();
  const realOkPending = await communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    ghWebSpawner: () => {
      setImmediate(() => {
        childRealOk.stdout.emit('data', 'one-time code: WXYZ-9012\n');
      });
      return childRealOk;
    },
    ghRunner: async (args) => {
      if (args[0] === 'api' && args[1] === 'user') {
        return { ok: true, stdout: 'verified-octocat\n', stderr: '', code: 0 };
      }
      return { ok: true, stdout: 'Logged in to github.com account verified-octocat\n', stderr: '', code: 0 };
    },
    disableOAuthFileStore: true
  });
  assert.equal(realOkPending.ok, true);
  childRealOk.emit('exit', 0);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const polledOk = await communitySubmit.pollGithubBrowserAuth({ sessionId: realOkPending.sessionId });
  assert.equal(polledOk.ok, true);
  assert.equal(polledOk.status, 'authorized');
  assert.equal(polledOk.login, 'verified-octocat');
  assert.equal(polledOk.ghAuthenticated, true);
});

test('R22-07-B: runGhExecAsync 与 startGhWebBrowserAuthEngine 自动透传 meter-proxy 代理且不覆盖宿主显式代理', async () => {
  const execEnvs = [];
  const mockExecFile = (_bin, _args, opts, cb) => {
    execEnvs.push({ ...(opts?.env || {}) });
    cb(null, 'gh version 2.70.0\n', '');
  };

  const resInjected = await communitySubmit.runGhExecAsync(['--version'], {
    resolvedGhPath: '/usr/bin/gh',
    env: { PATH: '/usr/bin' },
    proxyUrl: 'http://127.0.0.1:7897',
    execFile: mockExecFile
  });
  assert.equal(resInjected.ok, true);
  assert.equal(execEnvs[0].HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(execEnvs[0].HTTP_PROXY, 'http://127.0.0.1:7897');
  assert.equal(execEnvs[0].https_proxy, 'http://127.0.0.1:7897');
  assert.equal(execEnvs[0].http_proxy, 'http://127.0.0.1:7897');
  assert.ok(String(execEnvs[0].NO_PROXY || '').includes('127.0.0.1'));

  const resPreserved = await communitySubmit.runGhExecAsync(['--version'], {
    resolvedGhPath: '/usr/bin/gh',
    env: { PATH: '/usr/bin', HTTPS_PROXY: 'http://127.0.0.1:9999' },
    proxyUrl: 'http://127.0.0.1:7897',
    execFile: mockExecFile
  });
  assert.equal(resPreserved.ok, true);
  assert.equal(execEnvs[1].HTTPS_PROXY, 'http://127.0.0.1:9999');
  assert.equal(execEnvs[1].HTTP_PROXY, undefined);

  const spawnEnvs = [];
  const spawnFactory = (_bin, _args, opts) => {
    spawnEnvs.push({ ...(opts?.env || {}) });
    const c = makeFakeGhChild();
    setImmediate(() => {
      c.stdout.emit('data', 'one-time code: PRXY-7897\n');
    });
    return c;
  };

  const webInjected = await communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    env: { PATH: '/usr/bin' },
    proxyUrl: 'http://127.0.0.1:7897',
    spawn: spawnFactory
  });
  assert.equal(webInjected.ok, true);
  assert.equal(spawnEnvs[0].HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(spawnEnvs[0].HTTP_PROXY, 'http://127.0.0.1:7897');
  assert.equal(spawnEnvs[0].GH_NO_UPDATE_NOTIFIER, '1');
  communitySubmit.cancelGithubBrowserAuth({ sessionId: webInjected.sessionId });

  const webPreserved = await communitySubmit.startGhWebBrowserAuthEngine('mock-gh', {
    env: { PATH: '/usr/bin', HTTP_PROXY: 'http://127.0.0.1:8888' },
    proxyUrl: 'http://127.0.0.1:7897',
    spawn: spawnFactory
  });
  assert.equal(webPreserved.ok, true);
  assert.equal(spawnEnvs[1].HTTP_PROXY, 'http://127.0.0.1:8888');
  assert.equal(spawnEnvs[1].HTTPS_PROXY, undefined);
  communitySubmit.cancelGithubBrowserAuth({ sessionId: webPreserved.sessionId });
});

test('R22-07-C: 图片上传缓存 64 条有界淘汰、download_url 受信校验与含斜杠分支逐段编码', async (t) => {
  assert.equal(communitySubmit.COMMUNITY_IMAGE_CACHE_MAX_ENTRIES, 64);
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://raw.githubusercontent.com/alice/acv-community-assets/main/uploads/a.png'),
    true
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://user-images.githubusercontent.com/12345/demo.png'),
    true
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://github.com/user-attachments/assets/abc'),
    true
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('http://raw.githubusercontent.com/alice/repo/main/a.png'),
    false
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://evil.example.com/a.png'),
    false
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://raw.githubusercontent.com.evil.com/a.png'),
    false
  );
  assert.equal(
    communitySubmit.isTrustedGithubAssetDownloadUrl('https://user:pass@raw.githubusercontent.com/a.png'),
    false
  );
  assert.equal(communitySubmit.encodeGithubBranchPath('release/v1.0 beta#1'), 'release/v1.0%20beta%231');

  communitySubmit.clearCommunityImageUploadCache();
  t.after(() => communitySubmit.clearCommunityImageUploadCache());

  const userLookupCounts = new Map();
  const repoLookupCounts = new Map();
  let responseDownloadUrlMode = 'untrusted_evil';
  let defaultBranchName = 'release/team #1';

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const urlPath = new URL(req.url, 'http://127.0.0.1').pathname;
      const auth = String(req.headers.authorization || '');
      const tok = auth.replace(/^Bearer\s+/i, '').trim();
      const login = `user-${tok.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
      if (req.method === 'GET' && urlPath === '/user') {
        userLookupCounts.set(tok, (userLookupCounts.get(tok) || 0) + 1);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ login }));
        return;
      }
      const repoMatch = /^\/repos\/([^/]+)\/([^/]+)$/.exec(urlPath);
      if (req.method === 'GET' && repoMatch) {
        const key = `${repoMatch[1]}/${repoMatch[2]}`;
        repoLookupCounts.set(key, (repoLookupCounts.get(key) || 0) + 1);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ private: false, default_branch: defaultBranchName }));
        return;
      }
      const putMatch = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(urlPath);
      if (req.method === 'PUT' && putMatch) {
        const objPath = putMatch[3];
        const dlUrl = responseDownloadUrlMode === 'untrusted_evil'
          ? 'https://evil.attacker.invalid/phish.png'
          : (responseDownloadUrlMode === 'http_downgrade'
            ? `http://raw.githubusercontent.com/${putMatch[1]}/${putMatch[2]}/main/${objPath}`
            : `https://raw.githubusercontent.com/${putMatch[1]}/${putMatch[2]}/main/${objPath}`);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          content: {
            path: objPath,
            download_url: dlUrl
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
  const apiBaseUrl = `http://127.0.0.1:${addr.port}`;
  const basePayload = {
    dataBase64: PNG_BYTES.toString('base64'),
    fileName: 'shot.png'
  };

  const token0 = 'ghp_boundedcache000000000000';
  const resUntrusted = await communitySubmit.uploadCommunityImage(
    { ...basePayload, githubToken: token0 },
    { apiBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, nowMs: 1_700_300_000_000 }
  );
  assert.equal(resUntrusted.ok, true);
  assert.equal(
    resUntrusted.url,
    `https://raw.githubusercontent.com/${resUntrusted.repo}/release/team%20%231/${resUntrusted.path}`
  );

  responseDownloadUrlMode = 'http_downgrade';
  const resDowngrade = await communitySubmit.uploadCommunityImage(
    { ...basePayload, githubToken: token0 },
    { apiBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, nowMs: 1_700_300_001_000 }
  );
  assert.equal(resDowngrade.ok, true);
  assert.ok(resDowngrade.url.startsWith('https://raw.githubusercontent.com/'));
  assert.ok(resDowngrade.url.includes('/release/team%20%231/'));
  assert.equal(userLookupCounts.get(token0), 1);

  responseDownloadUrlMode = 'trusted';
  defaultBranchName = 'main';
  for (let i = 1; i <= 64; i++) {
    const tok = `ghp_boundedcache${String(i).padStart(12, '0')}`;
    const up = await communitySubmit.uploadCommunityImage(
      { ...basePayload, githubToken: tok },
      { apiBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, nowMs: 1_700_300_001_000 + i * 100 }
    );
    assert.equal(up.ok, true);
  }

  const resEvicted = await communitySubmit.uploadCommunityImage(
    { ...basePayload, githubToken: token0 },
    { apiBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, nowMs: 1_700_300_050_000 }
  );
  assert.equal(resEvicted.ok, true);
  assert.equal(userLookupCounts.get(token0), 2);
  assert.equal(repoLookupCounts.get(resUntrusted.repo), 2);
});

test('R22-12-A: meter-step-translator 原生 Gemini generateContent 协议与 /openai 兼容层正确分流', async () => {
  assert.equal(
    stepTranslator.buildGeminiGenerateContentUrl('https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );
  assert.equal(
    stepTranslator.buildGeminiGenerateContentUrl('https://generativelanguage.googleapis.com', 'models/gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );
  assert.equal(
    stepTranslator.buildGeminiGenerateContentUrl('https://generativelanguage.googleapis.com/v1beta/models', 'gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );

  const nativeCalls = [];
  const nativeFetch = async (url, init) => {
    nativeCalls.push({
      url: String(url),
      method: init?.method,
      headers: { ...(init?.headers || {}) },
      body: JSON.parse(String(init?.body || '{}'))
    });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify(['正在读取 ACVTK0X 配置文件']) }
              ]
            }
          }
        ]
      })
    };
  };

  const nativeCfg = {
    providers: [
      {
        id: 'google-gemini',
        enabled: true,
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIzaSyFakeNativeGeminiKey0000000001',
        models: [
          { id: 'gemini-2.5-flash', upstreamId: 'gemini-2.5-flash', enabled: true }
        ]
      }
    ]
  };

  const nativeRes = await stepTranslator.translateViaExternalModel(
    ['Reading ACVTK0X config file'],
    'zh-CN',
    {
      customModelsConfig: nativeCfg,
      fetch: nativeFetch,
      proxyConfigOptions: { useProxy: false }
    }
  );
  assert.deepEqual(nativeRes, {
    translations: ['正在读取 ACVTK0X 配置文件'],
    model: 'gemini-2.5-flash'
  });
  assert.equal(nativeCalls.length, 1);
  assert.equal(
    nativeCalls[0].url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );
  assert.equal(nativeCalls[0].headers['x-goog-api-key'], 'AIzaSyFakeNativeGeminiKey0000000001');
  assert.equal(nativeCalls[0].headers.Authorization, undefined);
  assert.ok(String(nativeCalls[0].body.systemInstruction?.parts?.[0]?.text || '').includes('Simplified Chinese'));
  assert.equal(nativeCalls[0].body.contents?.[0]?.role, 'user');
  assert.equal(nativeCalls[0].body.contents?.[0]?.parts?.[0]?.text, JSON.stringify(['Reading ACVTK0X config file']));

  const compatCalls = [];
  const compatFetch = async (url, init) => {
    compatCalls.push({
      url: String(url),
      headers: { ...(init?.headers || {}) },
      body: JSON.parse(String(init?.body || '{}'))
    });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify(['正在运行单元测试'])
            }
          }
        ]
      })
    };
  };

  const compatCfg = {
    providers: [
      {
        id: 'google-gemini-openai',
        enabled: true,
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: 'AIzaSyFakeOpenAiCompatKey0000000002',
        models: [
          { id: 'gemini-2.5-flash', upstreamId: 'gemini-2.5-flash', enabled: true }
        ]
      }
    ]
  };

  const compatRes = await stepTranslator.translateViaExternalModel(
    ['Running unit tests'],
    'zh-CN',
    {
      customModelsConfig: compatCfg,
      fetch: compatFetch,
      proxyConfigOptions: { useProxy: false }
    }
  );
  assert.deepEqual(compatRes, {
    translations: ['正在运行单元测试'],
    model: 'gemini-2.5-flash'
  });
  assert.equal(compatCalls.length, 1);
  assert.equal(compatCalls[0].url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(compatCalls[0].headers.Authorization, 'Bearer AIzaSyFakeOpenAiCompatKey0000000002');
  assert.equal(compatCalls[0].headers['x-goog-api-key'], undefined);
});

test('R22-12-B: meter-storage SQLite 查询包装器参数透传与导出/冷归档重试及游标安全关闭', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-rsi-w22-pro4-storage-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
  const nowMs = Date.UTC(2026, 11, 25, 0, 0, 0);
  const oldMs = nowMs - 45 * 86400000;
  const seed = storage.writeSqliteLedgerAllSync(ledgerJsonPath, {
    version: '1.0.0',
    updatedAt: '2026-12-25T00:00:00Z',
    calls: {
      hot_1: {
        callId: 'hot_1',
        responseId: 'hot_1',
        cascadeId: 'cas-hot-001',
        stepIndex: 1,
        source: 'desktop',
        accountScopeKey: 'acct-1',
        inputTokens: 100,
        outputTokens: 20,
        date: '2026-12-24',
        timestamp: nowMs - 1000
      },
      old_1: {
        callId: 'old_1',
        responseId: 'old_1',
        cascadeId: 'cas-cold-001',
        stepIndex: 1,
        source: 'desktop',
        accountScopeKey: 'acct-1',
        inputTokens: 200,
        outputTokens: 40,
        date: '2026-11-05',
        timestamp: oldMs
      },
      old_2: {
        callId: 'old_2',
        responseId: 'old_2',
        cascadeId: 'cas-cold-001',
        stepIndex: 2,
        source: 'cli',
        accountScopeKey: 'acct-1',
        inputTokens: 300,
        outputTokens: 60,
        date: '2026-11-05',
        timestamp: oldMs + 1000
      }
    }
  });
  assert.equal(seed.ok, true);

  function createFaultDatabaseSync(failOnIterateCount = 1) {
    const stats = {
      openCount: 0,
      closeCount: 0,
      iteratorReturnCount: 0,
      busyTimeoutValues: [],
      injectedBusyErrors: 0
    };
    let remainingFailures = failOnIterateCount;

    function FaultDatabaseSync(dbPath, dbOptions) {
      stats.openCount += 1;
      const realDb = dbOptions !== undefined ? new DatabaseSync(dbPath, dbOptions) : new DatabaseSync(dbPath);
      let isClosed = false;

      this.exec = (sql) => {
        const m = /PRAGMA\s+busy_timeout\s*=\s*(\d+)/i.exec(String(sql || ''));
        if (m) stats.busyTimeoutValues.push(Number(m[1]));
        return realDb.exec(sql);
      };

      this.prepare = (sql) => {
        const realStmt = realDb.prepare(sql);
        const proxyStmt = {
          get: (...args) => realStmt.get(...args),
          all: (...args) => realStmt.all(...args),
          run: (...args) => realStmt.run(...args),
          iterate: (...args) => {
            const realIter = realStmt.iterate(...args);
            let yielded = 0;
            return {
              next() {
                if (remainingFailures > 0 && yielded >= 1) {
                  remainingFailures -= 1;
                  stats.injectedBusyErrors += 1;
                  throw makeBusyError();
                }
                const step = realIter.next();
                if (!step.done) yielded += 1;
                return step;
              },
              return() {
                stats.iteratorReturnCount += 1;
                if (typeof realIter.return === 'function') {
                  return realIter.return();
                }
                return { value: undefined, done: true };
              },
              [Symbol.iterator]() {
                return this;
              }
            };
          }
        };
        return proxyStmt;
      };

      this.close = () => {
        if (!isClosed) {
          isClosed = true;
          stats.closeCount += 1;
        }
        return realDb.close();
      };
    }

    return { FaultDatabaseSync, stats };
  }

  const archFault = createFaultDatabaseSync(1);
  const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerJsonPath, {
    retentionDays: 30,
    nowMs,
    DatabaseSync: archFault.FaultDatabaseSync,
    busyTimeoutMs: 3456,
    maxBusyAttempts: 3,
    busyRetryBaseDelayMs: 0
  });
  assert.equal(archRes.ok, true);
  assert.equal(archRes.archivedCount, 2);
  assert.equal(archRes.remainingCount, 1);
  assert.equal(archFault.stats.injectedBusyErrors, 1);
  assert.equal(archFault.stats.iteratorReturnCount, 1);
  assert.equal(archFault.stats.openCount, archFault.stats.closeCount);
  assert.ok(archFault.stats.busyTimeoutValues.includes(3456));

  const hotQueryFault = createFaultDatabaseSync(0);
  const hotRows = storage.querySqliteLedgerByCascadeIdsSync(ledgerJsonPath, ['cas-hot-001'], {
    DatabaseSync: hotQueryFault.FaultDatabaseSync,
    busyTimeoutMs: 1234,
    maxBusyAttempts: 3,
    busyRetryBaseDelayMs: 0
  });
  assert.equal(Array.isArray(hotRows), true);
  assert.equal(hotRows.length, 1);
  assert.equal(hotRows[0].callId, 'hot_1');
  assert.equal(hotQueryFault.stats.openCount, 1);
  assert.equal(hotQueryFault.stats.closeCount, 1);
  assert.ok(hotQueryFault.stats.busyTimeoutValues.includes(1234));

  const coldQueryFault = createFaultDatabaseSync(1);
  const coldRows = storage.querySqliteColdArchiveByCascadeIdsSync(ledgerJsonPath, ['cas-cold-001'], {
    DatabaseSync: coldQueryFault.FaultDatabaseSync,
    busyTimeoutMs: 2345,
    maxBusyAttempts: 3,
    busyRetryBaseDelayMs: 0
  });
  assert.equal(Array.isArray(coldRows), true);
  assert.equal(coldRows.length, 2);
  assert.equal(coldQueryFault.stats.injectedBusyErrors, 1);
  assert.equal(coldQueryFault.stats.iteratorReturnCount, 1);
  assert.equal(coldQueryFault.stats.openCount, coldQueryFault.stats.closeCount);
  assert.ok(coldQueryFault.stats.busyTimeoutValues.includes(2345));

  const exportPath = path.join(tmpDir, 'exported_ledger.json');
  const exportFault = createFaultDatabaseSync(1);
  const exportRes = storage.exportSqliteLedgerToJsonSync(ledgerJsonPath, exportPath, {
    includeColdArchive: true,
    DatabaseSync: exportFault.FaultDatabaseSync,
    busyTimeoutMs: 4567,
    maxBusyAttempts: 3,
    busyRetryBaseDelayMs: 0
  });
  assert.equal(exportRes.ok, true);
  assert.equal(exportRes.written, 3);
  assert.equal(exportRes.hotWritten, 1);
  assert.equal(exportRes.coldWritten, 2);
  assert.equal(exportFault.stats.injectedBusyErrors, 1);
  assert.equal(exportFault.stats.iteratorReturnCount, 1);
  assert.equal(exportFault.stats.openCount, exportFault.stats.closeCount);
  assert.ok(exportFault.stats.busyTimeoutValues.includes(4567));

  const exportedJson = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
  assert.deepEqual(Object.keys(exportedJson.calls).sort(), ['hot_1', 'old_1', 'old_2']);
  const tmpLeftovers = fs.readdirSync(tmpDir).filter((f) => f.includes('.tmp'));
  assert.deepEqual(tmpLeftovers, []);
});
