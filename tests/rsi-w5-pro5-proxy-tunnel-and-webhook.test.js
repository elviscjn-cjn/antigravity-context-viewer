'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const http = require('node:http');
const net = require('node:net');

const proxy = require('../lib/meter-proxy');
const webhook = require('../lib/meter-webhook');

function listenServer(server, host) {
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

async function canConnectIpv6Loopback() {
  const probe = net.createServer((s) => s.end());
  try {
    const addr = await listenServer(probe, '::1');
    await new Promise((resolve, reject) => {
      const c = net.connect({ host: '::1', port: addr.port });
      c.once('connect', () => { c.destroy(); resolve(); });
      c.once('error', (err) => { c.destroy(); reject(err); });
    });
    await closeServer(probe);
    return true;
  } catch {
    try { await closeServer(probe); } catch { }
    return false;
  }
}

test('R5-09 (1): SOCKS5 IPv6 目标编码为 ATYP=0x04 16 字节二进制且代理主机剥离方括号', async (t) => {
  const receivedRequests = [];
  const ipv6Available = await canConnectIpv6Loopback();
  const bindHost = ipv6Available ? '::1' : '127.0.0.1';

  const socksServer = net.createServer((sock) => {
    let stage = 'greeting';
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 3) return;
        const nmethods = buf[1];
        if (buf.length < 2 + nmethods) return;
        buf = buf.subarray(2 + nmethods);
        stage = 'request';
        sock.write(Buffer.from([0x05, 0x00]));
      }
      if (stage === 'request') {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let need = 0;
        if (atyp === 0x01) need = 4 + 4 + 2;
        else if (atyp === 0x04) need = 4 + 16 + 2;
        else if (atyp === 0x03) {
          if (buf.length < 5) return;
          need = 4 + 1 + buf[4] + 2;
        }
        if (buf.length < need) return;
        receivedRequests.push(Buffer.from(buf.subarray(0, need)));
        buf = buf.subarray(need);
        stage = 'done';
        sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 80]));
      }
    });
  });

  const addr = await listenServer(socksServer, bindHost);
  t.after(() => closeServer(socksServer));

  const proxyUrl = ipv6Available
    ? `socks5://[::1]:${addr.port}`
    : `socks5://127.0.0.1:${addr.port}`;
  const parsedProxy = proxy.parseAndValidateProxyUrl(proxyUrl);
  assert.equal(parsedProxy.ok, true);

  let capturedConnectOpts = null;
  const probeMockRes = await proxy.probeLocalProxySocket('http://[::1]:7897', {
    timeoutMs: 500,
    _connect: (opts) => {
      capturedConnectOpts = opts;
      const fake = new EventEmitter();
      fake.destroyed = false;
      fake.setTimeout = () => fake;
      fake.destroy = () => { fake.destroyed = true; };
      setImmediate(() => fake.emit('connect'));
      return fake;
    }
  });
  assert.equal(probeMockRes.ok, true);
  assert.equal(capturedConnectOpts.host, '::1');
  assert.equal(capturedConnectOpts.port, 7897);

  const origNetConnect = net.connect;
  let capturedSocksConnectHost = null;
  net.connect = function (opts, ...rest) {
    capturedSocksConnectHost = opts && typeof opts === 'object' ? opts.host : opts;
    if (opts && typeof opts === 'object' && opts.host === '::1' && !ipv6Available) {
      return origNetConnect.call(net, { ...opts, host: '127.0.0.1' }, ...rest);
    }
    return origNetConnect.call(net, opts, ...rest);
  };
  t.after(() => { net.connect = origNetConnect; });

  const bracketedIpv6Proxy = proxy.parseAndValidateProxyUrl(`socks5://[::1]:${addr.port}`);
  assert.equal(bracketedIpv6Proxy.ok, true);
  assert.equal(bracketedIpv6Proxy.hostname, '[::1]');

  const cases = [
    {
      targetHost: '[2001:db8::1]',
      targetPort: 443,
      expectedBytes: Buffer.from('20010db8000000000000000000000001', 'hex')
    },
    {
      targetHost: '::ffff:192.0.2.128',
      targetPort: 8443,
      expectedBytes: Buffer.from('00000000000000000000ffffc0000280', 'hex')
    },
    {
      targetHost: 'fe80::',
      targetPort: 80,
      expectedBytes: Buffer.from('fe800000000000000000000000000000', 'hex')
    }
  ];

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const sock = await proxy.openSocks5Tunnel(bracketedIpv6Proxy, c.targetHost, c.targetPort, 2000);
    sock.destroy();
    assert.equal(capturedSocksConnectHost, '::1', 'SOCKS5 net.connect 必须剥离代理 IPv6 方括号');

    const pkt = receivedRequests[i];
    assert.ok(pkt, `case ${i} 应收到 SOCKS5 CONNECT 请求包`);
    assert.equal(pkt.length, 22);
    assert.equal(pkt[0], 0x05);
    assert.equal(pkt[1], 0x01);
    assert.equal(pkt[2], 0x00);
    assert.equal(pkt[3], 0x04);
    assert.deepEqual(pkt.subarray(4, 20), c.expectedBytes);
    assert.equal(pkt.readUInt16BE(20), c.targetPort);
  }
});

test('R5-09 (2): HTTP CONNECT IPv6 目标补齐方括号且含裸百分号密码在 HTTP 与 SOCKS5 均不抛 URIError', async (t) => {
  const seenConnects = [];
  const ipv6Available = await canConnectIpv6Loopback();
  const httpBindHost = ipv6Available ? '::1' : '127.0.0.1';

  const httpProxyServer = http.createServer();
  httpProxyServer.on('connect', (req, clientSock) => {
    seenConnects.push({
      url: req.url,
      hostHeader: req.headers.host,
      proxyAuth: req.headers['proxy-authorization'] || ''
    });
    clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    clientSock.end();
  });
  const httpAddr = await listenServer(httpProxyServer, httpBindHost);
  t.after(() => closeServer(httpProxyServer));

  const origHttpRequest = http.request;
  let capturedHttpProxyHost = null;
  http.request = function (opts, ...rest) {
    capturedHttpProxyHost = opts && typeof opts === 'object' ? opts.host : null;
    if (opts && typeof opts === 'object' && opts.host === '::1' && !ipv6Available) {
      return origHttpRequest.call(http, { ...opts, host: '127.0.0.1' }, ...rest);
    }
    return origHttpRequest.call(http, opts, ...rest);
  };
  t.after(() => { http.request = origHttpRequest; });

  const httpProxyUrl = `http://user:100%pass%20ok%zz@[::1]:${httpAddr.port}`;
  const parsedHttpProxy = proxy.parseAndValidateProxyUrl(httpProxyUrl);
  assert.equal(parsedHttpProxy.ok, true);

  const s1 = await proxy.openHttpConnectTunnel(parsedHttpProxy, '2001:db8::abcd', 443, 2000);
  s1.destroy();
  const s2 = await proxy.openHttpConnectTunnel(parsedHttpProxy, '[2001:db8::abcd]', 8443, 2000);
  s2.destroy();
  assert.equal(capturedHttpProxyHost, '::1', 'HTTP CONNECT 连接代理必须剥离 IPv6 方括号');

  assert.equal(seenConnects.length, 2);
  assert.equal(seenConnects[0].url, '[2001:db8::abcd]:443');
  assert.equal(seenConnects[0].hostHeader, '[2001:db8::abcd]:443');
  assert.equal(seenConnects[1].url, '[2001:db8::abcd]:8443');
  assert.equal(seenConnects[1].hostHeader, '[2001:db8::abcd]:8443');

  const expectedBasic = `Basic ${Buffer.from('user:100%pass ok%zz', 'utf8').toString('base64')}`;
  assert.equal(seenConnects[0].proxyAuth, expectedBasic);

  let capturedAuth = null;
  const authSocksServer = net.createServer((sock) => {
    let stage = 'greeting';
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const n = buf[1];
        if (buf.length < 2 + n) return;
        buf = buf.subarray(2 + n);
        stage = 'auth';
        sock.write(Buffer.from([0x05, 0x02]));
      }
      if (stage === 'auth') {
        if (buf.length < 2) return;
        const ulen = buf[1];
        if (buf.length < 2 + ulen + 1) return;
        const plen = buf[2 + ulen];
        if (buf.length < 3 + ulen + plen) return;
        const username = buf.subarray(2, 2 + ulen).toString('utf8');
        const password = buf.subarray(3 + ulen, 3 + ulen + plen).toString('utf8');
        capturedAuth = { username, password };
        buf = buf.subarray(3 + ulen + plen);
        stage = 'connect';
        sock.write(Buffer.from([0x01, 0x00]));
      }
      if (stage === 'connect') {
        if (buf.length < 4) return;
        sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 80]));
        stage = 'done';
      }
    });
  });
  const socksAddr = await listenServer(authSocksServer, '127.0.0.1');
  t.after(() => closeServer(authSocksServer));

  const parsedAuthSocks = proxy.parseAndValidateProxyUrl(
    `socks5://u%25name:p%40ss100%raw%zz@127.0.0.1:${socksAddr.port}`
  );
  assert.equal(parsedAuthSocks.ok, true);
  const s3 = await proxy.openSocks5Tunnel(parsedAuthSocks, 'example.com', 443, 2000);
  s3.destroy();

  assert.deepEqual(capturedAuth, {
    username: 'u%name',
    password: 'p@ss100%raw%zz'
  });
});

test('R5-09 (3): SOCKS5 握手接收缓冲超过 4096 字节上限立即中止并销毁连接', async (t) => {
  const serverSockets = new Set();
  const floodServer = net.createServer((sock) => {
    serverSockets.add(sock);
    sock.on('close', () => serverSockets.delete(sock));
    sock.once('data', () => {
      sock.write(Buffer.from([0x05, 0x00]));
      sock.once('data', () => {
        sock.write(Buffer.concat([
          Buffer.from([0x05, 0x00, 0x00, 0x03, 0xff]),
          Buffer.alloc(4200, 0x41)
        ]));
      });
    });
  });

  const addr = await listenServer(floodServer, '127.0.0.1');
  t.after(async () => {
    for (const s of serverSockets) { try { s.destroy(); } catch { } }
    await closeServer(floodServer);
  });

  const parsed = proxy.parseAndValidateProxyUrl(`socks5://127.0.0.1:${addr.port}`);
  await assert.rejects(
    proxy.openSocks5Tunnel(parsed, 'example.com', 443, 3000),
    /超出缓冲上限.*4096/
  );

  for (let i = 0; i < 30 && serverSockets.size > 0; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(serverSockets.size, 0);
});

test('R5-09 (4): requestWithProxyTunnel 按统一 deadline 扣减隧道后剩余超时并无条件销毁已消费的 tunnelSocket', async (t) => {
  const openTunnelSockets = new Set();
  const slowConnectProxy = net.createServer((clientSock) => {
    openTunnelSockets.add(clientSock);
    clientSock.on('close', () => openTunnelSockets.delete(clientSock));
    let headerDone = false;
    let raw = '';
    clientSock.on('data', (chunk) => {
      if (headerDone) return;
      raw += chunk.toString('latin1');
      if (raw.includes('\r\n\r\n')) {
        headerDone = true;
        const delayTimer = setTimeout(() => {
          if (!clientSock.destroyed) {
            clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          }
        }, 180);
        if (typeof delayTimer.unref === 'function') delayTimer.unref();
      }
    });
  });

  const addr = await listenServer(slowConnectProxy, '127.0.0.1');
  t.after(async () => {
    for (const s of openTunnelSockets) { try { s.destroy(); } catch { } }
    await closeServer(slowConnectProxy);
  });

  const startedAt = Date.now();
  await assert.rejects(
    proxy.requestWithProxyTunnel('http://example.invalid:80/hang-after-tunnel', {
      proxyUrl: `http://127.0.0.1:${addr.port}`,
      timeoutMs: 300
    }),
    (err) => err && err.code === 'ETIMEDOUT'
  );
  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 480, `总耗时应受统一 deadline 限制而非双倍超时，实际 ${elapsedMs}ms`);

  for (let i = 0; i < 30 && openTunnelSockets.size > 0; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(openTunnelSockets.size, 0, '超时后已建立的 HTTP 隧道 socket 必须无条件销毁');

  const tlsHangSockets = new Set();
  const instantConnectProxy = net.createServer((clientSock) => {
    tlsHangSockets.add(clientSock);
    clientSock.on('close', () => tlsHangSockets.delete(clientSock));
    let headerDone = false;
    let raw = '';
    clientSock.on('data', (chunk) => {
      if (headerDone) return;
      raw += chunk.toString('latin1');
      if (raw.includes('\r\n\r\n')) {
        headerDone = true;
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      }
    });
  });
  const tlsProxyAddr = await listenServer(instantConnectProxy, '127.0.0.1');
  t.after(async () => {
    for (const s of tlsHangSockets) { try { s.destroy(); } catch { } }
    await closeServer(instantConnectProxy);
  });

  await assert.rejects(
    proxy.requestWithProxyTunnel('https://example.invalid:443/tls-hang', {
      proxyUrl: `http://127.0.0.1:${tlsProxyAddr.port}`,
      timeoutMs: 120
    }),
    (err) => err && err.code === 'ETIMEDOUT'
  );

  for (let i = 0; i < 30 && tlsHangSockets.size > 0; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(tlsHangSockets.size, 0, 'HTTPS TLS 握手阶段超时必须无条件销毁底层 tunnelSocket');
});

test('R5-09 (5): requestViaElectronNet 在响应头后至 end 期间保持空闲超时保护且活跃数据块刷新超时', async () => {
  let stalledAborted = false;
  const stalledElectronNet = {
    request() {
      const req = new EventEmitter();
      req.setHeader = () => {};
      req.write = () => {};
      req.abort = () => { stalledAborted = true; };
      req.end = () => {
        setTimeout(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'text/event-stream' };
          req.emit('response', res);
          res.emit('data', Buffer.from('data: first\n\n'));
        }, 15);
      };
      return req;
    }
  };

  const stalledStream = await proxy.requestViaElectronNet('https://example.invalid/stream-stall', {
    method: 'POST',
    body: '{}',
    timeoutMs: 100,
    _electronNet: stalledElectronNet
  });

  const stallErr = await new Promise((resolve) => {
    stalledStream.resume();
    stalledStream.once('error', resolve);
  });
  assert.equal(stallErr.code, 'ETIMEDOUT');
  assert.equal(stalledAborted, true);
  assert.equal(stalledStream.destroyed, true);

  let activeAborted = false;
  const activeElectronNet = {
    request() {
      const req = new EventEmitter();
      req.setHeader = () => {};
      req.write = () => {};
      req.abort = () => { activeAborted = true; };
      req.end = () => {
        setTimeout(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'text/plain' };
          req.emit('response', res);
          let count = 0;
          const iv = setInterval(() => {
            count += 1;
            res.emit('data', Buffer.from(`chunk-${count}|`));
            if (count >= 5) {
              clearInterval(iv);
              res.emit('end');
            }
          }, 45);
        }, 10);
      };
      return req;
    }
  };

  const activeStream = await proxy.requestViaElectronNet('https://example.invalid/stream-active', {
    method: 'GET',
    timeoutMs: 110,
    _electronNet: activeElectronNet
  });
  const chunks = [];
  await new Promise((resolve, reject) => {
    activeStream.on('data', (c) => chunks.push(c));
    activeStream.on('end', resolve);
    activeStream.on('error', reject);
  });
  assert.equal(activeAborted, false);
  assert.equal(Buffer.concat(chunks).toString('utf8'), 'chunk-1|chunk-2|chunk-3|chunk-4|chunk-5|');
});

test('R5-10 (1): sendWebhookNotification 失败不提前提交冷却与去重、并发在途互斥锁防重发、仅成功后提交冷却', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  let mode = 'fail_slow';
  let requestCount = 0;
  const server = http.createServer((req, res) => {
    requestCount += 1;
    req.resume();
    req.on('end', () => {
      if (mode === 'fail_slow') {
        setTimeout(() => {
          res.writeHead(502, { 'Content-Type': 'text/plain' });
          res.end('transient gateway failure');
        }, 70);
        return;
      }
      if (mode === 'fail_fast') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('server error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });

  const addr = await listenServer(server, '127.0.0.1');
  t.after(() => closeServer(server));

  const cfg = {
    enabled: true,
    provider: 'generic',
    url: `http://127.0.0.1:${addr.port}/alerts`,
    events: { switchSucceeded: true, switchFailed: true, quotaLow: true }
  };
  const nowBase = Date.UTC(2026, 11, 24, 12, 0, 0);
  const resetIso = new Date(nowBase + 4 * 3600 * 1000).toISOString();
  const quotaEvent = {
    event: 'quota_low',
    rawAccountKey: 'elvis@example.com',
    fromAccount: 'elvis@example.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    remainingPct: 8,
    resetAtIso: resetIso,
    nowMs: nowBase
  };

  const [c1, c2, c3] = await Promise.all([
    webhook.sendWebhookNotification(cfg, quotaEvent, { maxRetries: 0 }),
    webhook.sendWebhookNotification(cfg, quotaEvent, { maxRetries: 0 }),
    webhook.sendWebhookNotification(cfg, quotaEvent, { maxRetries: 0 })
  ]);
  assert.equal(c1.ok, false);
  assert.equal(c1.skipped, false);
  assert.equal(c2.skipped, true);
  assert.equal(c2.reason, 'quota_low_cooldown');
  assert.equal(c3.skipped, true);
  assert.equal(c3.reason, 'quota_low_cooldown');
  assert.equal(requestCount, 1, '在途互斥锁必须阻止并发重复发出 HTTP 请求');

  mode = 'ok';
  const retryNextPoll = await webhook.sendWebhookNotification(
    cfg,
    { ...quotaEvent, nowMs: nowBase + 1000 },
    { maxRetries: 0 }
  );
  assert.equal(retryNextPoll.ok, true);
  assert.equal(retryNextPoll.skipped, false);
  assert.equal(requestCount, 2, '前次发送失败后必须立即释放在途锁且未写入冷却，允许下一轮补发');

  const afterSuccess = await webhook.sendWebhookNotification(
    cfg,
    { ...quotaEvent, nowMs: nowBase + 2000 },
    { maxRetries: 0 }
  );
  assert.equal(afterSuccess.ok, true);
  assert.equal(afterSuccess.skipped, true);
  assert.equal(afterSuccess.reason, 'quota_low_cooldown');
  assert.equal(requestCount, 2, '发送成功后必须正式提交 30 分钟冷却');

  const switchFailedEvent = {
    event: 'switch_failed',
    rawAccountKey: 'elvis@example.com',
    fromAccount: 'elvis@example.com',
    poolKey: 'shared_3p_pool:5h',
    poolLabel: 'Claude 5H',
    reason: 'no_backup_account',
    alertKey: 'r5-10-switch-failed-key',
    nowMs: nowBase
  };

  mode = 'fail_slow';
  const [sf1, sf2] = await Promise.all([
    webhook.sendWebhookNotification(cfg, switchFailedEvent, { maxRetries: 0, dedupeWindowMs: 10000 }),
    webhook.sendWebhookNotification(cfg, switchFailedEvent, { maxRetries: 0, dedupeWindowMs: 10000 })
  ]);
  assert.equal(sf1.ok, false);
  assert.equal(sf1.skipped, false);
  assert.equal(sf2.skipped, true);
  assert.equal(sf2.reason, 'alert_deduped');
  assert.equal(requestCount, 3);

  mode = 'ok';
  const sfRetry = await webhook.sendWebhookNotification(
    cfg,
    { ...switchFailedEvent, nowMs: nowBase + 500 },
    { maxRetries: 0, dedupeWindowMs: 10000 }
  );
  assert.equal(sfRetry.ok, true);
  assert.equal(sfRetry.skipped, false);
  assert.equal(requestCount, 4);

  const sfDeduped = await webhook.sendWebhookNotification(
    cfg,
    { ...switchFailedEvent, nowMs: nowBase + 1000 },
    { maxRetries: 0, dedupeWindowMs: 10000 }
  );
  assert.equal(sfDeduped.ok, true);
  assert.equal(sfDeduped.skipped, true);
  assert.equal(sfDeduped.reason, 'alert_deduped');
  assert.equal(requestCount, 4);
});

test('R5-10 (2): maskWebhookUrl 完整脱敏关键段后短密钥、Slack 三段式中间段与 URL #hash 片段', () => {
  const slackUrl = 'https://hooks.slack.com/services/T01234567/B89012345/shortKey12';
  const maskedSlack = webhook.maskWebhookUrl(slackUrl);
  assert.ok(maskedSlack.startsWith('https://hooks.slack.com/services/'));
  assert.equal(maskedSlack.includes('T01234567'), false);
  assert.equal(maskedSlack.includes('B89012345'), false);
  assert.equal(maskedSlack.includes('shortKey12'), false);

  const shortSecretUrls = [
    ['https://example.com/hook/abcd1234', 'abcd1234'],
    ['https://example.com/hooks/k1234567890', 'k1234567890'],
    ['https://example.com/webhook/sec987654321', 'sec987654321'],
    ['https://example.com/webhooks/123456/tok87654321', 'tok87654321'],
    ['https://example.com/webhooks/123456/tok87654321', '123456'],
    ['https://example.com/token/myTok1234', 'myTok1234'],
    ['https://example.com/secret/mySec123456', 'mySec123456'],
    ['https://example.com/bot/botKey12345/send', 'botKey12345']
  ];
  for (const [rawUrl, secret] of shortSecretUrls) {
    const masked = webhook.maskWebhookUrl(rawUrl);
    assert.equal(masked.includes(secret), false, `URL ${rawUrl} 不得泄漏短密钥 ${secret}，实际 ${masked}`);
    assert.ok(masked.includes(webhook.WEBHOOK_MASK_MARKER));
  }
  assert.ok(webhook.maskWebhookUrl('https://example.com/bot/botKey12345/send').endsWith('/send'));

  const hashOnlyUrl = 'https://example.com/notify#superSecretFragment999';
  const maskedHashOnly = webhook.maskWebhookUrl(hashOnlyUrl);
  assert.equal(maskedHashOnly, `https://example.com/notify#${webhook.WEBHOOK_MASK_MARKER}`);
  assert.equal(maskedHashOnly.includes('superSecretFragment999'), false);
  assert.equal(maskedHashOnly.includes('999'), false);
  assert.equal(webhook.isMaskedWebhookUrl(maskedHashOnly), true);

  const combinedHashUrl = 'https://example.com/hook/abcd12345678?foo=1#token=hashSecretXYZ';
  const maskedCombined = webhook.maskWebhookUrl(combinedHashUrl);
  assert.equal(maskedCombined.includes('abcd12345678'), false);
  assert.equal(maskedCombined.includes('hashSecretXYZ'), false);
  assert.ok(maskedCombined.endsWith(`?foo=1#${webhook.WEBHOOK_MASK_MARKER}`));

  const scrubbed = webhook.scrubSensitiveText('Failed https://example.com/notify#hashSecretXYZ due to 500');
  assert.equal(scrubbed.includes('hashSecretXYZ'), false);
  assert.ok(scrubbed.includes(`#${webhook.WEBHOOK_MASK_MARKER}`));
});

test('R5-10 (3): isBlockedTargetIpAddress 与 validateWebhookTargetUrl 拦截 fec0::/10 与 ::ffff:0.0.0.0/8 且放行公网 IPv6', () => {
  const blockedIpv6s = [
    'fec0::',
    'fec0::1',
    'fed5:1234::1',
    'fee0:abcd::42',
    'feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    '::ffff:0.0.0.0',
    '::ffff:0.0.0.1',
    '::ffff:0.255.255.255',
    '0:0:0:0:0:ffff:0:0',
    '0:0:0:0:0:ffff:0:1',
    '0:0:0:0:0:ffff:00ff:ffff'
  ];
  for (const ip of blockedIpv6s) {
    assert.equal(webhook.isBlockedTargetIpAddress(ip, false), true, `allowLoopback=false 必须拦截 ${ip}`);
    assert.equal(webhook.isBlockedTargetIpAddress(ip, true), true, `allowLoopback=true 同样必须拦截 ${ip}`);
  }

  for (const badUrl of [
    'https://[fec0::1]/hook',
    'https://[feff::1]/hook',
    'https://[::ffff:0.0.0.0]/hook',
    'https://[::ffff:0.0.0.1]/hook',
    'https://[::ffff:0.255.255.255]/hook'
  ]) {
    const res = webhook.validateWebhookTargetUrl(badUrl);
    assert.equal(res.ok, false, `必须拦截 ${badUrl}`);
    assert.equal(res.code, 'ssrf_blocked_ip');
  }

  assert.equal(webhook.isBlockedTargetIpAddress('2606:4700:4700::1111', false), false);
  assert.equal(webhook.isBlockedTargetIpAddress('2001:4860:4860::8888', false), false);
  assert.equal(webhook.validateWebhookTargetUrl('https://[2606:4700:4700::1111]/hook').ok, true);
});
