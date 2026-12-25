'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');

const webhook = require('../lib/meter-webhook');
const collector = require('../lib/meter-collector');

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

async function createLocalWebhookServer(handler) {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let jsonBody = null;
      try { jsonBody = JSON.parse(rawBody); } catch { }
      const rec = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        rawBody,
        jsonBody
      };
      received.push(rec);
      if (typeof handler === 'function') {
        handler(rec, res);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      }
    });
  });
  const addr = await listenServer(server, '127.0.0.1');
  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    received,
    close: () => closeServer(server)
  };
}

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
    for (let i = 2; i < nums.length; i += 1) {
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
    const str = String(d.getUTCFullYear()).slice(-2)
      + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
      + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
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

async function startConnectForwardProxy(upstreamPort) {
  const connectTargets = [];
  const openClientSockets = new Set();
  const openUpstreamSockets = new Set();

  const server = net.createServer((clientSock) => {
    openClientSockets.add(clientSock);
    clientSock.on('close', () => openClientSockets.delete(clientSock));
    clientSock.on('error', () => { });

    let headerBuf = '';
    let upgraded = false;
    const onData = (chunk) => {
      if (upgraded) return;
      headerBuf += chunk.toString('latin1');
      const endIdx = headerBuf.indexOf('\r\n\r\n');
      if (endIdx === -1) return;
      upgraded = true;
      clientSock.removeListener('data', onData);
      const firstLine = headerBuf.slice(0, endIdx).split('\r\n')[0] || '';
      const target = firstLine.split(' ')[1] || '';
      connectTargets.push(target);
      const leftover = Buffer.from(headerBuf.slice(endIdx + 4), 'latin1');

      const upstreamSock = net.connect({ host: '127.0.0.1', port: upstreamPort }, () => {
        openUpstreamSockets.add(upstreamSock);
        upstreamSock.on('close', () => openUpstreamSockets.delete(upstreamSock));
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (leftover.length > 0) upstreamSock.write(leftover);
        clientSock.pipe(upstreamSock);
        upstreamSock.pipe(clientSock);
      });
      upstreamSock.on('error', () => { try { clientSock.destroy(); } catch { } });
      upstreamSock.on('close', () => { try { clientSock.destroy(); } catch { } });
      clientSock.on('close', () => { try { upstreamSock.destroy(); } catch { } });
    };
    clientSock.on('data', onData);
  });

  const addr = await listenServer(server, '127.0.0.1');
  return {
    port: addr.port,
    proxyUrl: `http://127.0.0.1:${addr.port}`,
    connectTargets,
    openClientSockets,
    close: async () => {
      for (const s of openClientSockets) { try { s.destroy(); } catch { } }
      for (const s of openUpstreamSockets) { try { s.destroy(); } catch { } }
      await closeServer(server);
    }
  };
}

async function startSocks5ForwardProxy(upstreamPort) {
  const targetHosts = [];
  const openClientSockets = new Set();
  const openUpstreamSockets = new Set();

  const server = net.createServer((clientSock) => {
    openClientSockets.add(clientSock);
    clientSock.on('close', () => openClientSockets.delete(clientSock));
    clientSock.on('error', () => { });

    let stage = 'greeting';
    let buf = Buffer.alloc(0);

    const onData = (chunk) => {
      if (stage === 'piped') return;
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nmethods = buf[1];
        if (buf.length < 2 + nmethods) return;
        buf = buf.subarray(2 + nmethods);
        stage = 'request';
        clientSock.write(Buffer.from([0x05, 0x00]));
      }
      if (stage === 'request') {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let host = '';
        let need = 0;
        if (atyp === 0x01) {
          need = 4 + 4 + 2;
          if (buf.length < need) return;
          host = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
        } else if (atyp === 0x03) {
          if (buf.length < 5) return;
          const dlen = buf[4];
          need = 4 + 1 + dlen + 2;
          if (buf.length < need) return;
          host = buf.subarray(5, 5 + dlen).toString('utf8');
        } else if (atyp === 0x04) {
          need = 4 + 16 + 2;
          if (buf.length < need) return;
          host = 'ipv6';
        }
        const port = buf.readUInt16BE(need - 2);
        const leftover = buf.subarray(need);
        buf = Buffer.alloc(0);
        targetHosts.push(`${host}:${port}`);
        stage = 'piped';
        clientSock.removeListener('data', onData);

        const upstreamSock = net.connect({ host: '127.0.0.1', port: upstreamPort }, () => {
          openUpstreamSockets.add(upstreamSock);
          upstreamSock.on('close', () => openUpstreamSockets.delete(upstreamSock));
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (leftover.length > 0) upstreamSock.write(leftover);
          clientSock.pipe(upstreamSock);
          upstreamSock.pipe(clientSock);
        });
        upstreamSock.on('error', () => { try { clientSock.destroy(); } catch { } });
        upstreamSock.on('close', () => { try { clientSock.destroy(); } catch { } });
        clientSock.on('close', () => { try { upstreamSock.destroy(); } catch { } });
      }
    };
    clientSock.on('data', onData);
  });

  const addr = await listenServer(server, '127.0.0.1');
  return {
    port: addr.port,
    proxyUrl: `socks5://127.0.0.1:${addr.port}`,
    targetHosts,
    openClientSockets,
    close: async () => {
      for (const s of openClientSockets) { try { s.destroy(); } catch { } }
      for (const s of openUpstreamSockets) { try { s.destroy(); } catch { } }
      await closeServer(server);
    }
  };
}

test('R33-01 (1): buildWebhookAlertDedupeKey isolates daily/monthly budgetPeriod and budgetPeriodKey while normalizing same-period inputs', () => {
  const urlObj = new URL('https://hooks.slack.com/services/T100/B200/SecretKey99999999');

  const dailyKey = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_exceeded',
    costBudget: {
      period: 'daily',
      periodKey: '2026-12-25'
    }
  });
  const monthlyKey = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_exceeded',
    costBudget: {
      period: 'monthly',
      periodKey: '2026-12'
    }
  });
  assert.notEqual(dailyKey, monthlyKey);

  const nextDayKey = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_exceeded',
    costBudget: {
      period: 'daily',
      periodKey: '2026-12-26'
    }
  });
  assert.notEqual(dailyKey, nextDayKey);

  const nextMonthKey = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_exceeded',
    costBudget: {
      period: 'monthly',
      periodKey: '2027-01'
    }
  });
  assert.notEqual(monthlyKey, nextMonthKey);

  const dailyExplicitNormalized = webhook.buildWebhookAlertDedupeKey({
    provider: ' SLACK ',
    urlObj,
    event: ' COST_BUDGET_EXCEEDED ',
    budgetPeriod: ' DAILY ',
    budgetPeriodKey: ' 2026-12-25 '
  });
  const dailyFlatNormalized = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_exceeded',
    period: 'Daily',
    periodKey: '2026-12-25'
  });
  assert.equal(dailyKey, dailyExplicitNormalized);
  assert.equal(dailyKey, dailyFlatNormalized);

  const dailyWarnKey = webhook.buildWebhookAlertDedupeKey({
    provider: 'slack',
    urlObj,
    event: 'cost_budget_warning',
    budgetPeriod: 'daily',
    budgetPeriodKey: '2026-12-25'
  });
  assert.notEqual(dailyKey, dailyWarnKey);
});

test('R33-01 (2): sendWebhookNotification delivers concurrent daily and monthly budget alerts without dropping either while deduping same-period repeats', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const srv = await createLocalWebhookServer();
  t.after(() => srv.close());

  const cfg = {
    enabled: true,
    provider: 'generic',
    url: `${srv.baseUrl}/budget-alerts`,
    events: {
      switchSucceeded: true,
      switchFailed: true,
      quotaLow: true,
      costBudgetWarning: true,
      costBudgetExceeded: true
    }
  };
  const nowBase = Date.UTC(2026, 11, 25, 9, 0, 0);

  const [dailyExceededRes, monthlyExceededRes] = await Promise.all([
    webhook.sendWebhookNotification(cfg, {
      event: 'cost_budget_exceeded',
      costBudget: {
        period: 'daily',
        periodKey: '2026-12-25',
        currentSpendUSD: 12.4,
        budgetCapUSD: 10,
        thresholdPct: 100
      },
      nowMs: nowBase
    }, { maxRetries: 0, dedupeWindowMs: 10000 }),
    webhook.sendWebhookNotification(cfg, {
      event: 'cost_budget_exceeded',
      costBudget: {
        period: 'monthly',
        periodKey: '2026-12',
        currentSpendUSD: 102.4,
        budgetCapUSD: 100,
        thresholdPct: 100
      },
      nowMs: nowBase
    }, { maxRetries: 0, dedupeWindowMs: 10000 })
  ]);

  assert.equal(dailyExceededRes.ok, true);
  assert.equal(dailyExceededRes.skipped, false);
  assert.equal(monthlyExceededRes.ok, true);
  assert.equal(monthlyExceededRes.skipped, false);
  assert.equal(srv.received.length, 2);

  const deliveredPeriods = srv.received.map((r) => `${r.jsonBody?.costBudget?.period}:${r.jsonBody?.costBudget?.periodKey}`).sort();
  assert.deepEqual(deliveredPeriods, ['daily:2026-12-25', 'monthly:2026-12']);

  const dailyRepeatRes = await webhook.sendWebhookNotification(cfg, {
    event: 'cost_budget_exceeded',
    costBudget: {
      period: ' DAILY ',
      periodKey: ' 2026-12-25 ',
      currentSpendUSD: 14.8,
      budgetCapUSD: 10,
      thresholdPct: 100
    },
    nowMs: nowBase + 1000
  }, { maxRetries: 0, dedupeWindowMs: 10000 });
  assert.equal(dailyRepeatRes.ok, true);
  assert.equal(dailyRepeatRes.skipped, true);
  assert.equal(dailyRepeatRes.reason, 'alert_deduped');

  const monthlyRepeatRes = await webhook.sendWebhookNotification(cfg, {
    event: 'cost_budget_exceeded',
    period: 'monthly',
    periodKey: '2026-12',
    currentSpendUSD: 108.9,
    budgetCapUSD: 100,
    thresholdPct: 100,
    nowMs: nowBase + 1500
  }, { maxRetries: 0, dedupeWindowMs: 10000 });
  assert.equal(monthlyRepeatRes.ok, true);
  assert.equal(monthlyRepeatRes.skipped, true);
  assert.equal(monthlyRepeatRes.reason, 'alert_deduped');
  assert.equal(srv.received.length, 2);

  const nextDayExceededRes = await webhook.sendWebhookNotification(cfg, {
    event: 'cost_budget_exceeded',
    costBudget: {
      period: 'daily',
      periodKey: '2026-12-26',
      currentSpendUSD: 10.5,
      budgetCapUSD: 10,
      thresholdPct: 100
    },
    nowMs: nowBase + 2000
  }, { maxRetries: 0, dedupeWindowMs: 10000 });
  assert.equal(nextDayExceededRes.ok, true);
  assert.equal(nextDayExceededRes.skipped, false);
  assert.equal(srv.received.length, 3);
});

test('R33-02 (1): proxy tunnel mode fails closed with webhook_dns_lookup_failed on DNS errors, timeouts, or empty records without opening proxy tunnels', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const targetHost = 'webhook-guard.example.test';
  const certPair = createSelfSignedHostCert(targetHost);
  const upstreamHits = [];
  const upstreamHttps = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
    req.resume();
    req.on('end', () => {
      upstreamHits.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const upstreamAddr = await listenServer(upstreamHttps, '127.0.0.1');
  t.after(() => closeServer(upstreamHttps));

  const httpProxy = await startConnectForwardProxy(upstreamAddr.port);
  t.after(() => httpProxy.close());

  const socksProxy = await startSocks5ForwardProxy(upstreamAddr.port);
  t.after(() => socksProxy.close());

  const isolatedHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r33-proxy-home-'));
  t.after(() => fs.rmSync(isolatedHome, { recursive: true, force: true }));

  const baseOpts = {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    maxRetries: 0,
    timeoutMs: 1500,
    ca: certPair.cert
  };

  const enotfoundHttpRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-err`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => {
      const err = new Error('getaddrinfo ENOTFOUND');
      err.code = 'ENOTFOUND';
      cb(err);
    }
  });
  assert.equal(enotfoundHttpRes.ok, false);
  assert.equal(enotfoundHttpRes.code, 'webhook_dns_lookup_failed');
  assert.equal(httpProxy.connectTargets.length, 0);
  assert.equal(upstreamHits.length, 0);

  const servfailSocksRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/socks-dns-err`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { ALL_PROXY: socksProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => {
      const err = new Error('queryA ESERVFAIL');
      err.code = 'ESERVFAIL';
      cb(err);
    }
  });
  assert.equal(servfailSocksRes.ok, false);
  assert.equal(servfailSocksRes.code, 'webhook_dns_lookup_failed');
  assert.equal(socksProxy.targetHosts.length, 0);

  const timeoutDnsRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-timeout`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    timeoutMs: 120,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: () => { }
  });
  assert.equal(timeoutDnsRes.ok, false);
  assert.equal(timeoutDnsRes.code, 'webhook_dns_lookup_failed');
  assert.equal(httpProxy.connectTargets.length, 0);

  const explicitDnsBudgetRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-budget-timeout`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    timeoutMs: 2500,
    dnsTimeoutMs: 60,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: () => { }
  });
  assert.equal(explicitDnsBudgetRes.ok, false);
  assert.equal(explicitDnsBudgetRes.code, 'webhook_dns_lookup_failed');
  assert.equal(httpProxy.connectTargets.length, 0);

  const emptyRecordsRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-empty`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => cb(null, [])
  });
  assert.equal(emptyRecordsRes.ok, false);
  assert.equal(emptyRecordsRes.code, 'webhook_dns_lookup_failed');
  assert.equal(httpProxy.connectTargets.length, 0);

  const ssrfMixedRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-ssrf`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => cb(null, [
      { address: '93.184.216.34', family: 4 },
      { address: '169.254.169.254', family: 4 }
    ])
  });
  assert.equal(ssrfMixedRes.ok, false);
  assert.equal(ssrfMixedRes.code, 'ssrf_blocked_ip');
  assert.equal(httpProxy.connectTargets.length, 0);

  const validPublicDnsRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/notify/dns-ok`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }])
  });
  assert.equal(validPublicDnsRes.ok, true);
  assert.equal(validPublicDnsRes.statusCode, 200);
  assert.equal(httpProxy.connectTargets.length, 1);
  assert.equal(upstreamHits.length, 1);
});

test('R33-02 (2): toPublicWebhookConfig and maskWebhookUrl strictly mask short custom Bark device_key on self-hosted domains while preserving lossless save merges', () => {
  const shortBarkCases = [
    {
      rawUrl: 'https://push.selfhost-notify.example/myShortKey12',
      secret: 'myShortKey12'
    },
    {
      rawUrl: 'https://notify.ops-center.example/k9876',
      secret: 'k9876'
    },
    {
      rawUrl: 'https://push.selfhost-notify.example/customKey88/AlertTitle/BodyText',
      secret: 'customKey88',
      preservedSuffix: '/AlertTitle/BodyText'
    },
    {
      rawUrl: 'https://gateway.selfhost-notify.example/bark/subKey1234',
      secret: 'subKey1234'
    },
    {
      rawUrl: 'https://gateway.selfhost-notify.example/api/v2/apiKeyShort9',
      secret: 'apiKeyShort9'
    }
  ];

  for (const tc of shortBarkCases) {
    const maskedDirect = webhook.maskWebhookUrl(tc.rawUrl, 'bark');
    assert.equal(maskedDirect.includes(tc.secret), false, `masked URL must not leak ${tc.secret}: ${maskedDirect}`);
    assert.equal(maskedDirect.includes(webhook.WEBHOOK_MASK_MARKER), true);
    if (tc.preservedSuffix) {
      assert.equal(maskedDirect.endsWith(tc.preservedSuffix), true);
    }

    const pubCfg = webhook.toPublicWebhookConfig({
      enabled: true,
      provider: 'bark',
      url: tc.rawUrl
    });
    assert.equal(pubCfg.provider, 'bark');
    assert.equal(pubCfg.url.includes(tc.secret), false, `public config url must not leak ${tc.secret}: ${pubCfg.url}`);
    assert.equal(pubCfg.maskedUrl.includes(tc.secret), false);
    assert.equal(pubCfg.url, maskedDirect);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r33-bark-cfg-'));
  try {
    const selfHostedBarkUrl = 'https://push.selfhost-notify.example/shortBarkKey9';
    const saveRes = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'bark',
        url: selfHostedBarkUrl,
        events: {
          switchSucceeded: true,
          switchFailed: true,
          quotaLow: true,
          costBudgetWarning: true,
          costBudgetExceeded: true
        }
      }
    }, tmpDir);
    assert.equal(saveRes.ok, true);

    const publicSettings = collector.getPluginSettings(tmpDir);
    assert.equal(publicSettings.webhookNotification.provider, 'bark');
    assert.equal(publicSettings.webhookNotification.url.includes('shortBarkKey9'), false);
    assert.equal(publicSettings.uiPreferences.webhookNotification.url.includes('shortBarkKey9'), false);
    assert.equal(publicSettings.webhookNotification.url.includes(webhook.WEBHOOK_MASK_MARKER), true);

    const updateOtherField = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'bark',
        url: publicSettings.webhookNotification.url,
        costBudget: {
          dailyCapUSD: 15,
          monthlyCapUSD: 150,
          warningPct: 80
        }
      }
    }, tmpDir);
    assert.equal(updateOtherField.ok, true);
    assert.equal(collector.loadRawWebhookNotificationConfig(tmpDir).url, selfHostedBarkUrl);

    const tamperedMaskedUrl = publicSettings.webhookNotification.url.replace(
      'push.selfhost-notify.example',
      'tampered.selfhost-notify.example'
    );
    const tamperedSave = collector.savePluginSettings({
      webhookNotification: {
        enabled: true,
        provider: 'bark',
        url: tamperedMaskedUrl
      }
    }, tmpDir);
    assert.equal(tamperedSave.ok, false);
    assert.equal(tamperedSave.code, 'masked_without_existing');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
