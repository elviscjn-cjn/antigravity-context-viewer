'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const webhook = require(path.join(ROOT_DIR, 'lib', 'meter-webhook.js'));
const meterProxy = require(path.join(ROOT_DIR, 'lib', 'meter-proxy.js'));

function makeTmpDir(t, prefix) {
  const base = os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  if (t && typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  return dir;
}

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
  return new Promise((resolve) => {
    try {
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

async function waitForZeroSockets(socketSet, maxWaitMs = 1200) {
  const deadline = Date.now() + maxWaitMs;
  while (socketSet.size > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
}

function createSelfSignedMultiHostCert(hostnames) {
  const list = Array.isArray(hostnames) && hostnames.length > 0 ? hostnames : ['localhost'];
  const primaryHost = list[0];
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
  const name = seq(set(seq(oid([2, 5, 4, 3]), tlv(0x0c, Buffer.from(primaryHost, 'utf8')))));
  const now = new Date(Date.now() - 60000);
  const later = new Date(Date.now() + 7 * 86400 * 1000);
  const sanEntries = list.map((h) => tlv(0x82, Buffer.from(h, 'ascii')));
  const sanVal = seq(...sanEntries);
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

async function startConnectProxy(upstreamPort, behavior = 'forward') {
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

      const mode = typeof behavior === 'function' ? behavior(target) : behavior;
      if (mode === 'hang_after_connect') {
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        return;
      }
      if (mode === 'garbage_tls_after_connect') {
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        clientSock.end(Buffer.from([0x16, 0x03, 0x01, 0x00, 0x05, 0xff, 0xff, 0xff, 0xff, 0xff]));
        return;
      }
      if (mode === 'reset_after_connect') {
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        setImmediate(() => {
          try { clientSock.destroy(); } catch { }
        });
        return;
      }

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

async function startSocks5Proxy(upstreamPort, behavior = 'forward') {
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
        const target = `${host}:${port}`;
        targetHosts.push(target);
        stage = 'piped';
        clientSock.removeListener('data', onData);

        const mode = typeof behavior === 'function' ? behavior(target) : behavior;
        if (mode === 'hang_after_connect') {
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          return;
        }
        if (mode === 'garbage_tls_after_connect') {
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          clientSock.end(Buffer.from([0x16, 0x03, 0x01, 0x00, 0x05, 0xff, 0xff, 0xff, 0xff, 0xff]));
          return;
        }
        if (mode === 'reset_after_connect') {
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          setImmediate(() => {
            try { clientSock.destroy(); } catch { }
          });
          return;
        }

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

function stripLeadingMitLicenseBlock(rawCode) {
  const src = String(rawCode || '');
  const match = /^(\s*\/\*[\s\S]*?\*\/)/.exec(src);
  if (match && /MIT\s+License/i.test(match[1])) {
    return src.slice(match[1].length);
  }
  return src;
}

function scanJsOrdinaryComments(rawCode) {
  let code = String(rawCode || '');
  let line = 1;
  if (code.startsWith('#!')) {
    const nlIdx = code.indexOf('\n');
    if (nlIdx === -1) return [];
    code = code.slice(nlIdx + 1);
    line = 2;
  }
  const hits = [];
  const len = code.length;
  const regexPrevKeywords = new Set([
    'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
    'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield'
  ]);
  let i = 0;
  let lastTokType = 'punct';
  let lastTokVal = '';
  const tplStack = [];

  const advanceLine = (ch, nextCh) => {
    if (ch === '\r') {
      line += 1;
      return nextCh === '\n' ? 2 : 1;
    }
    if (ch === '\n') {
      line += 1;
      return 1;
    }
    return 0;
  };

  while (i < len) {
    if (tplStack.length > 0 && tplStack[tplStack.length - 1] === 0) {
      while (i < len) {
        const c = code[i];
        if (c === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (c === '`') {
          tplStack.pop();
          i += 1;
          lastTokType = 'val';
          lastTokVal = '`';
          break;
        }
        if (c === '$' && code[i + 1] === '{') {
          tplStack[tplStack.length - 1] = 1;
          i += 2;
          lastTokType = 'punct';
          lastTokVal = '${';
          break;
        }
        const nl = advanceLine(c, code[i + 1]);
        if (nl > 0) {
          i += nl;
          continue;
        }
        i += 1;
      }
      continue;
    }

    const ch = code[i];
    const nl = advanceLine(ch, code[i + 1]);
    if (nl > 0) {
      i += nl;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    if (ch === '\'' || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (code[i] === q) break;
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      i += 1;
      lastTokType = 'val';
      lastTokVal = q;
      continue;
    }

    if (ch === '`') {
      tplStack.push(0);
      i += 1;
      continue;
    }

    if (ch === '{' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] += 1;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '{';
      continue;
    }

    if (ch === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] -= 1;
      i += 1;
      if (tplStack[tplStack.length - 1] > 0) {
        lastTokType = 'punct';
        lastTokVal = '}';
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '/') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && code[i] !== '\n' && code[i] !== '\r') i += 1;
      hits.push({ line: cLine, kind: 'line', preview: code.slice(start, i).trim().slice(0, 80) });
      continue;
    }

    if (ch === '/' && code[i + 1] === '*') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      hits.push({ line: cLine, kind: 'block', preview: code.slice(start, Math.min(len, i + 2)).slice(0, 80) });
      i += 2;
      continue;
    }

    if (ch === '/') {
      const canRegex = lastTokType === 'punct'
        ? (lastTokVal !== ')' && lastTokVal !== ']' && lastTokVal !== '++' && lastTokVal !== '--')
        : (lastTokType === 'kw' && regexPrevKeywords.has(lastTokVal));
      if (canRegex) {
        let j = i + 1;
        let inCls = false;
        let valid = false;
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '[') { inCls = true; j += 1; continue; }
          if (code[j] === ']') { inCls = false; j += 1; continue; }
          if (code[j] === '/' && !inCls) {
            j += 1;
            while (j < len && /[a-z]/i.test(code[j])) j += 1;
            valid = true;
            break;
          }
          j += 1;
        }
        if (valid) {
          i = j;
          lastTokType = 'val';
          lastTokVal = 'regex';
          continue;
        }
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i += 1;
      const word = code.slice(start, i);
      lastTokType = regexPrevKeywords.has(word) ? 'kw' : 'val';
      lastTokVal = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9A-Za-z_.]/.test(code[i])) i += 1;
      lastTokType = 'val';
      lastTokVal = 'num';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      lastTokType = 'punct';
      lastTokVal = code.slice(i, i + 2);
      i += 2;
      continue;
    }

    lastTokType = 'punct';
    lastTokVal = ch;
    i += 1;
  }

  return hits;
}

test('W48-2 (1): 官方公网 Webhook 域名在受限网络无本机外网 DNS 时支持 HTTP CONNECT 与 SOCKS5 远端解析投递，自定义域名与超时空记录严格 Fail-Closed', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const certHosts = [
    'api.telegram.org',
    'discord.com',
    'hooks.slack.com',
    'open.feishu.cn',
    'qyapi.weixin.qq.com',
    'api.day.app',
    'corp-internal.example.com'
  ];
  const certPair = createSelfSignedMultiHostCert(certHosts);
  const receivedHits = [];

  const upstreamHttps = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      receivedHits.push({
        url: req.url,
        sni: req.socket?.servername || '',
        body: Buffer.concat(chunks).toString('utf8')
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const upstreamAddr = await listenServer(upstreamHttps, '127.0.0.1');
  t.after(() => closeServer(upstreamHttps));

  const httpProxy = await startConnectProxy(upstreamAddr.port, 'forward');
  t.after(() => httpProxy.close());

  const socksProxy = await startSocks5Proxy(upstreamAddr.port, 'forward');
  t.after(() => socksProxy.close());

  const isolatedHome = makeTmpDir(t, 'ag-w48-dns-home-');
  const baseOpts = {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    maxRetries: 0,
    timeoutMs: 3000,
    ca: certPair.cert
  };

  const makeErrLookup = (code) => (_host, _opts, cb) => {
    const err = new Error(`lookup failed ${code}`);
    err.code = code;
    cb(err);
  };

  const trustedRemoteDnsCases = [
    {
      provider: 'telegram',
      url: 'https://api.telegram.org/bot111222:secretTokA/sendMessage',
      host: 'api.telegram.org',
      errCode: 'ENOTFOUND',
      useSocks: false
    },
    {
      provider: 'discord',
      url: 'https://discord.com/api/webhooks/100/secretTokB',
      host: 'discord.com',
      errCode: 'EAI_AGAIN',
      useSocks: true
    },
    {
      provider: 'slack',
      url: 'https://hooks.slack.com/services/T1/B2/secretTokC',
      host: 'hooks.slack.com',
      errCode: 'ENODATA',
      useSocks: false
    },
    {
      provider: 'feishu',
      url: 'https://open.feishu.cn/open-apis/bot/v2/hook/11111111-2222-3333-4444-555555555555',
      host: 'open.feishu.cn',
      errCode: 'EREFUSED',
      useSocks: true
    }
  ];

  for (const tc of trustedRemoteDnsCases) {
    const res = await webhook.sendWebhookNotification({
      enabled: true,
      provider: tc.provider,
      url: tc.url,
      telegramChatId: tc.provider === 'telegram' ? '-100888' : ''
    }, { event: 'test_ping' }, {
      ...baseOpts,
      env: tc.useSocks ? { ALL_PROXY: socksProxy.proxyUrl } : { HTTPS_PROXY: httpProxy.proxyUrl },
      dnsLookup: makeErrLookup(tc.errCode)
    });
    assert.equal(res.ok, true);
    assert.equal(res.statusCode, 200);
  }

  assert.equal(receivedHits.length, 4);
  assert.deepEqual(
    receivedHits.map((h) => h.sni),
    ['api.telegram.org', 'discord.com', 'hooks.slack.com', 'open.feishu.cn']
  );

  const connectBeforeFailClosed = httpProxy.connectTargets.length;
  const socksBeforeFailClosed = socksProxy.targetHosts.length;

  for (const errCode of ['ENOTFOUND', 'EAI_AGAIN', 'ESERVFAIL']) {
    const customDomainRes = await webhook.sendWebhookNotification({
      enabled: true,
      provider: 'generic',
      url: 'https://corp-internal.example.com/hooks/alert'
    }, { event: 'test_ping' }, {
      ...baseOpts,
      env: { HTTPS_PROXY: httpProxy.proxyUrl },
      dnsLookup: makeErrLookup(errCode)
    });
    assert.equal(customDomainRes.ok, false);
    assert.equal(customDomainRes.code, 'webhook_dns_lookup_failed');
  }

  const spoofSubdomainRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: 'https://evil.discord.com/api/webhooks/1/tok'
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: makeErrLookup('ENOTFOUND')
  });
  assert.equal(spoofSubdomainRes.ok, false);
  assert.equal(spoofSubdomainRes.code, 'webhook_dns_lookup_failed');

  const tgTimeoutErrCodeRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: 'https://api.telegram.org/bot111222:secretTokA/sendMessage'
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: makeErrLookup('ETIMEOUT')
  });
  assert.equal(tgTimeoutErrCodeRes.ok, false);
  assert.equal(tgTimeoutErrCodeRes.code, 'webhook_dns_lookup_failed');

  const tgHangBudgetRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: 'https://api.telegram.org/bot111222:secretTokA/sendMessage'
  }, { event: 'test_ping' }, {
    ...baseOpts,
    dnsTimeoutMs: 50,
    env: { ALL_PROXY: socksProxy.proxyUrl },
    dnsLookup: () => { }
  });
  assert.equal(tgHangBudgetRes.ok, false);
  assert.equal(tgHangBudgetRes.code, 'webhook_dns_lookup_failed');

  const tgEmptyRecordsRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: 'https://api.telegram.org/bot111222:secretTokA/sendMessage'
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => cb(null, [])
  });
  assert.equal(tgEmptyRecordsRes.ok, false);
  assert.equal(tgEmptyRecordsRes.code, 'webhook_dns_lookup_failed');

  const tgServfailRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: 'https://api.telegram.org/bot111222:secretTokA/sendMessage'
  }, { event: 'test_ping' }, {
    ...baseOpts,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    dnsLookup: makeErrLookup('ESERVFAIL')
  });
  assert.equal(tgServfailRes.ok, false);
  assert.equal(tgServfailRes.code, 'webhook_dns_lookup_failed');

  const plainHttpPrecheck = await webhook.precheckWebhookDnsSsrf(
    'api.telegram.org',
    false,
    makeErrLookup('ENOTFOUND'),
    500,
    true,
    { protocol: 'http:' }
  );
  assert.equal(plainHttpPrecheck.ok, false);
  assert.equal(plainHttpPrecheck.code, 'webhook_dns_lookup_failed');

  assert.equal(httpProxy.connectTargets.length, connectBeforeFailClosed);
  assert.equal(socksProxy.targetHosts.length, socksBeforeFailClosed);

  await waitForZeroSockets(httpProxy.openClientSockets);
  await waitForZeroSockets(socksProxy.openClientSockets);
  assert.equal(httpProxy.openClientSockets.size, 0);
  assert.equal(socksProxy.openClientSockets.size, 0);
});

test('W48-2 (2): 代理隧道前本机 DNS 返回私网、回环、CGNAT、ULA 或云元数据网段 IP 时一律拦截为 ssrf_blocked_ip 且兼容直连与 Fake-IP 契约', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  assert.equal(webhook.isBlockedTargetIpAddress('192.168.1.50', false), false);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('192.168.1.50', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('10.0.0.8', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('172.20.1.9', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('100.64.10.2', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('fc00::1', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('fd12:3456:789a::1', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('::ffff:10.0.0.8', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('64:ff9b::192.168.1.5', false), true);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('198.18.0.2', false), false);
  assert.equal(webhook.isBlockedTunnelTargetIpAddress('149.154.167.220', false), false);

  const httpProxy = await startConnectProxy(65530, 'hang_after_connect');
  t.after(() => httpProxy.close());

  const socksProxy = await startSocks5Proxy(65530, 'hang_after_connect');
  t.after(() => socksProxy.close());

  const isolatedHome = makeTmpDir(t, 'ag-w48-ssrf-home-');
  const blockedDnsSamples = [
    [{ address: '127.0.0.1', family: 4 }],
    [{ address: '10.0.0.8', family: 4 }],
    [{ address: '172.16.0.10', family: 4 }],
    [{ address: '192.168.31.1', family: 4 }],
    [{ address: '100.64.0.9', family: 4 }],
    [{ address: '169.254.169.254', family: 4 }],
    [{ address: '100.100.100.200', family: 4 }],
    [{ address: '::1', family: 6 }],
    [{ address: 'fc00::99', family: 6 }],
    [{ address: 'fd00:ec2::254', family: 6 }],
    [{ address: '::ffff:10.0.0.8', family: 6 }],
    [{ address: '149.154.167.220', family: 4 }, { address: '10.0.0.8', family: 4 }]
  ];

  for (let idx = 0; idx < blockedDnsSamples.length; idx += 1) {
    const records = blockedDnsSamples[idx];
    const useSocks = idx % 2 === 1;
    const res = await webhook.sendWebhookNotification({
      enabled: true,
      provider: 'telegram',
      url: 'https://api.telegram.org/bot123456:secretToken888/sendMessage',
      telegramChatId: '-1001'
    }, { event: 'test_ping' }, {
      homeDir: isolatedHome,
      proxyConfigOptions: { candidates: [] },
      maxRetries: 0,
      timeoutMs: 1500,
      env: useSocks ? { ALL_PROXY: socksProxy.proxyUrl } : { HTTPS_PROXY: httpProxy.proxyUrl },
      dnsLookup: (_host, _opts, cb) => cb(null, records)
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'ssrf_blocked_ip');
  }

  assert.equal(httpProxy.connectTargets.length, 0);
  assert.equal(socksProxy.targetHosts.length, 0);
});

test('W48-2 (3): Webhook 冷启动首次告警可靠预热 ensureSystemProxyDetectedAsync，遵守 execFileSync/execFile 注入契约且在隔离测试下不触碰宿主系统代理', async (t) => {
  webhook.resetWebhookCooldownForTest();
  meterProxy.resetSystemProxyCacheForTest();
  t.after(() => {
    webhook.resetWebhookCooldownForTest();
    meterProxy.resetSystemProxyCacheForTest();
  });

  const targetHost = 'api.telegram.org';
  const certPair = createSelfSignedMultiHostCert([targetHost]);
  const receivedBodies = [];

  const upstreamHttps = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      receivedBodies.push(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const upstreamAddr = await listenServer(upstreamHttps, '127.0.0.1');
  t.after(() => closeServer(upstreamHttps));

  const httpProxy = await startConnectProxy(upstreamAddr.port, 'forward');
  t.after(() => httpProxy.close());

  const socksProxy = await startSocks5Proxy(upstreamAddr.port, 'forward');
  t.after(() => socksProxy.close());

  const isolatedHome = makeTmpDir(t, 'ag-w48-warmup-home-');

  let winAsyncExecCalls = 0;
  const mockWinAsyncExecFile = (_bin, _args, _opts, cb) => {
    winAsyncExecCalls += 1;
    const regOut = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyEnable    REG_DWORD    0x1',
      `    ProxyServer    REG_SZ       127.0.0.1:${httpProxy.port}`,
      '    ProxyOverride  REG_SZ       localhost;127.0.0.1'
    ].join('\r\n');
    setTimeout(() => cb(null, regOut, ''), 10);
    return { kill() {} };
  };

  meterProxy.resetSystemProxyCacheForTest();
  const coldWinQuotaLowRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot555:coldStartToken/sendMessage`,
    telegramChatId: '-100777',
    events: { quotaLow: true }
  }, {
    event: 'quota_low',
    fromAccount: 'ops.member@example.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    remainingPct: 6,
    nowMs: Date.UTC(2026, 11, 26, 6, 0, 0)
  }, {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    maxRetries: 0,
    timeoutMs: 3000,
    platform: 'win32',
    env: {},
    systemProxyExecFile: mockWinAsyncExecFile,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => {
      const err = new Error('ENOTFOUND');
      err.code = 'ENOTFOUND';
      cb(err);
    }
  });
  assert.equal(coldWinQuotaLowRes.ok, true);
  assert.equal(coldWinQuotaLowRes.skipped, false);
  assert.equal(winAsyncExecCalls, 1);
  assert.equal(httpProxy.connectTargets.length, 1);
  assert.equal(receivedBodies.length, 1);

  webhook.resetWebhookCooldownForTest();
  meterProxy.resetSystemProxyCacheForTest();
  let macScutilAsyncCalls = 0;
  const mockMacScutilExecFile = (_bin, _args, _opts, cb) => {
    macScutilAsyncCalls += 1;
    const scutilOut = [
      '<dictionary> {',
      '  SOCKSEnable : 1',
      '  SOCKSProxy : 127.0.0.1',
      `  SOCKSPort : ${socksProxy.port}`,
      '}'
    ].join('\n');
    setTimeout(() => cb(null, scutilOut, ''), 10);
    return { kill() {} };
  };

  const coldMacSwitchRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot555:coldStartToken/sendMessage`,
    telegramChatId: '-100777',
    events: { switchSucceeded: true }
  }, {
    event: 'switch_succeeded',
    fromAccount: 'alpha.team@example.com',
    toAccount: 'beta.team@example.com',
    poolLabel: 'Claude 5H',
    remainingPct: 4,
    nowMs: Date.UTC(2026, 11, 26, 6, 5, 0)
  }, {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    maxRetries: 0,
    timeoutMs: 3000,
    platform: 'darwin',
    env: {},
    execFile: mockMacScutilExecFile,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => {
      const err = new Error('EAI_AGAIN');
      err.code = 'EAI_AGAIN';
      cb(err);
    }
  });
  assert.equal(coldMacSwitchRes.ok, true);
  assert.equal(macScutilAsyncCalls, 1);
  assert.equal(socksProxy.targetHosts.length, 1);

  let ensureWarmupCalls = 0;
  let capturedWarmupPlatform = null;
  const customWarmupProxyMod = {
    ...meterProxy,
    ensureSystemProxyDetectedAsync: async (opts) => {
      ensureWarmupCalls += 1;
      capturedWarmupPlatform = opts?.platform || null;
      return {
        detected: true,
        source: 'win32_registry',
        proxyUrl: httpProxy.proxyUrl,
        noProxy: 'localhost,127.0.0.1'
      };
    }
  };

  const customWarmupRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot555:coldStartToken/sendMessage`
  }, { event: 'test_ping' }, {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    _proxyMod: customWarmupProxyMod,
    platform: 'win32',
    env: {},
    maxRetries: 0,
    timeoutMs: 3000,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(customWarmupRes.ok, true);
  assert.equal(ensureWarmupCalls, 1);
  assert.equal(capturedWarmupPlatform, 'win32');
  assert.equal(httpProxy.connectTargets.length, 2);

  let skippedWarmupCalls = 0;
  const mustSkipWarmupProxyMod = {
    ...meterProxy,
    ensureSystemProxyDetectedAsync: async () => {
      skippedWarmupCalls += 1;
      return { detected: false, source: null, proxyUrl: null, noProxy: '' };
    }
  };

  const explicitEnvSkipRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot555:coldStartToken/sendMessage`
  }, { event: 'test_ping' }, {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    _proxyMod: mustSkipWarmupProxyMod,
    env: { HTTPS_PROXY: httpProxy.proxyUrl },
    maxRetries: 0,
    timeoutMs: 3000,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(explicitEnvSkipRes.ok, true);
  assert.equal(skippedWarmupCalls, 0);

  let syncInjectCalls = 0;
  const syncInjectRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot555:coldStartToken/sendMessage`
  }, { event: 'test_ping' }, {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    _proxyMod: mustSkipWarmupProxyMod,
    platform: 'win32',
    env: {},
    execFileSync: () => {
      syncInjectCalls += 1;
      return `ProxyEnable REG_DWORD 0x1\r\nProxyServer REG_SZ 127.0.0.1:${httpProxy.port}\r\n`;
    },
    maxRetries: 0,
    timeoutMs: 3000,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(syncInjectRes.ok, true);
  assert.equal(syncInjectCalls, 1);
  assert.equal(skippedWarmupCalls, 0);

  const subEnv = { ...process.env };
  delete subEnv.AG_METER_TEST_MODE;
  delete subEnv.NODE_ENV;
  delete subEnv.NODE_TEST_CONTEXT;
  delete subEnv.HTTPS_PROXY;
  delete subEnv.https_proxy;
  delete subEnv.HTTP_PROXY;
  delete subEnv.http_proxy;
  delete subEnv.ALL_PROXY;
  delete subEnv.all_proxy;
  subEnv.W48_CERT_PEM = certPair.cert;
  subEnv.W48_PROXY_PORT = String(httpProxy.port);
  subEnv.W48_ISOLATED_HOME = isolatedHome;
  subEnv.W48_ROOT_DIR = ROOT_DIR;

  const prodColdStartScript = [
    '(async () => {',
    '  const path = require("node:path");',
    '  const childProcess = require("node:child_process");',
    '  let asyncRegProbes = 0;',
    '  let syncRegProbes = 0;',
    '  const proxyPort = process.env.W48_PROXY_PORT;',
    '  childProcess.execFile = (_bin, _args, _opts, cb) => {',
    '    asyncRegProbes += 1;',
    '    const out = "ProxyEnable REG_DWORD 0x1\\r\\nProxyServer REG_SZ 127.0.0.1:" + proxyPort + "\\r\\n";',
    '    setImmediate(() => cb(null, out, ""));',
    '    return { kill() {} };',
    '  };',
    '  childProcess.execFileSync = () => {',
    '    syncRegProbes += 1;',
    '    throw new Error("sync probe should not execute on cold async warmup");',
    '  };',
    '  const wh = require(path.join(process.env.W48_ROOT_DIR, "lib", "meter-webhook.js"));',
    '  const res = await wh.sendWebhookNotification({',
    '    enabled: true,',
    '    provider: "telegram",',
    '    url: "https://api.telegram.org/bot777:prodCold/sendMessage",',
    '    events: { quotaLow: true }',
    '  }, {',
    '    event: "quota_low",',
    '    fromAccount: "prod.user@example.com",',
    '    poolKey: "shared_gemini_main:5h",',
    '    poolLabel: "Gemini 5H",',
    '    remainingPct: 5',
    '  }, {',
    '    homeDir: process.env.W48_ISOLATED_HOME,',
    '    proxyConfigOptions: { candidates: [] },',
    '    platform: "win32",',
    '    maxRetries: 0,',
    '    timeoutMs: 3000,',
    '    ca: process.env.W48_CERT_PEM,',
    '    dnsLookup: (_h, _o, cb) => { const e = new Error("ENOTFOUND"); e.code = "ENOTFOUND"; cb(e); }',
    '  });',
    '  console.log(JSON.stringify({ ok: res.ok, statusCode: res.statusCode, asyncRegProbes, syncRegProbes }));',
    '})().catch((err) => { console.error(err); process.exit(1); });'
  ].join('\n');

  const subRes = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', prodColdStartScript], {
      windowsHide: true,
      env: subEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    const killTimer = setTimeout(() => {
      try { child.kill(); } catch { }
      reject(new Error('subprocess timed out'));
    }, 10000);
    if (typeof killTimer.unref === 'function') killTimer.unref();
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', (err) => {
      clearTimeout(killTimer);
      reject(err);
    });
    child.once('close', (status) => {
      clearTimeout(killTimer);
      resolve({ status, stdout, stderr });
    });
  });
  assert.equal(subRes.status, 0, subRes.stderr);
  const prodOut = JSON.parse(String(subRes.stdout || '').trim().split(/\r?\n/).pop());
  assert.equal(prodOut.ok, true);
  assert.equal(prodOut.statusCode, 200);
  assert.equal(prodOut.asyncRegProbes, 1);
  assert.equal(prodOut.syncRegProbes, 0);

  await waitForZeroSockets(httpProxy.openClientSockets);
  await waitForZeroSockets(socksProxy.openClientSockets);
  assert.equal(httpProxy.openClientSockets.size, 0);
  assert.equal(socksProxy.openClientSockets.size, 0);
});

test('W48-2 (4): HTTP CONNECT 与 SOCKS5 隧道在 TLS 握手失败、请求超时、4xx/5xx 重试及 200 完成的全分支销毁全部 tunnelSocket', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const targetHost = 'api.telegram.org';
  const validCert = createSelfSignedMultiHostCert([targetHost]);
  const wrongHostCert = createSelfSignedMultiHostCert(['mismatch-host.example.org']);

  let failWith502Count = 0;
  const upstreamHttps = https.createServer({ key: validCert.key, cert: validCert.cert }, (req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.includes('/status-400')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"error":"bad_request"}');
        return;
      }
      if (req.url.includes('/status-502-once') && failWith502Count < 1) {
        failWith502Count += 1;
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end('Bad Gateway');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const upstreamAddr = await listenServer(upstreamHttps, '127.0.0.1');
  t.after(() => closeServer(upstreamHttps));

  const mismatchHttps = https.createServer({ key: wrongHostCert.key, cert: wrongHostCert.cert }, (req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200);
      res.end('ok');
    });
  });
  const mismatchAddr = await listenServer(mismatchHttps, '127.0.0.1');
  t.after(() => closeServer(mismatchHttps));

  const createdTunnelSockets = [];
  const trackingProxyMod = {
    ...meterProxy,
    openHttpConnectTunnel: async (...args) => {
      const sock = await meterProxy.openHttpConnectTunnel(...args);
      createdTunnelSockets.push(sock);
      return sock;
    },
    openSocks5Tunnel: async (...args) => {
      const sock = await meterProxy.openSocks5Tunnel(...args);
      createdTunnelSockets.push(sock);
      return sock;
    }
  };

  const isolatedHome = makeTmpDir(t, 'ag-w48-sock-home-');
  const baseOpts = {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    _proxyMod: trackingProxyMod,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  };

  const httpForwardProxy = await startConnectProxy(upstreamAddr.port, 'forward');
  t.after(() => httpForwardProxy.close());

  const socksForwardProxy = await startSocks5Proxy(upstreamAddr.port, 'forward');
  t.after(() => socksForwardProxy.close());

  const httpMismatchProxy = await startConnectProxy(mismatchAddr.port, 'forward');
  t.after(() => httpMismatchProxy.close());

  const socksGarbageTlsProxy = await startSocks5Proxy(upstreamAddr.port, 'garbage_tls_after_connect');
  t.after(() => socksGarbageTlsProxy.close());

  const socksHangProxy = await startSocks5Proxy(upstreamAddr.port, 'hang_after_connect');
  t.after(() => socksHangProxy.close());

  const socksResetProxy = await startSocks5Proxy(upstreamAddr.port, 'reset_after_connect');
  t.after(() => socksResetProxy.close());

  const http400Res = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/status-400`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 1,
    retryDelayMs: 10,
    timeoutMs: 2500,
    ca: validCert.cert,
    env: { HTTPS_PROXY: httpForwardProxy.proxyUrl }
  });
  assert.equal(http400Res.ok, false);
  assert.equal(http400Res.code, 'http_status');
  assert.equal(http400Res.statusCode, 400);
  assert.equal(http400Res.attempts, 1);

  failWith502Count = 0;
  const socks502RetryRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/status-502-once`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 1,
    retryDelayMs: 15,
    timeoutMs: 2500,
    ca: validCert.cert,
    env: { ALL_PROXY: socksForwardProxy.proxyUrl }
  });
  assert.equal(socks502RetryRes.ok, true);
  assert.equal(socks502RetryRes.statusCode, 200);
  assert.equal(socks502RetryRes.attempts, 2);

  const untrustedCaRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/untrusted-ca`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 0,
    timeoutMs: 2000,
    env: { HTTPS_PROXY: httpForwardProxy.proxyUrl }
  });
  assert.equal(untrustedCaRes.ok, false);
  assert.equal(untrustedCaRes.code, 'network_error');

  const sanMismatchRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/san-mismatch`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 0,
    timeoutMs: 2000,
    ca: wrongHostCert.cert,
    env: { HTTPS_PROXY: httpMismatchProxy.proxyUrl }
  });
  assert.equal(sanMismatchRes.ok, false);
  assert.equal(sanMismatchRes.code, 'network_error');

  const socksTlsGarbageRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/tls-garbage`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 0,
    timeoutMs: 2000,
    ca: validCert.cert,
    env: { ALL_PROXY: socksGarbageTlsProxy.proxyUrl }
  });
  assert.equal(socksTlsGarbageRes.ok, false);
  assert.equal(socksTlsGarbageRes.code, 'network_error');

  const socksTimeoutRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/socks-hang`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 0,
    timeoutMs: 160,
    ca: validCert.cert,
    env: { ALL_PROXY: socksHangProxy.proxyUrl }
  });
  assert.equal(socksTimeoutRes.ok, false);
  assert.equal(socksTimeoutRes.code, 'timeout');

  const socksResetRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: `https://${targetHost}/socks-reset`
  }, { event: 'test_ping' }, {
    ...baseOpts,
    maxRetries: 0,
    timeoutMs: 1500,
    ca: validCert.cert,
    env: { ALL_PROXY: socksResetProxy.proxyUrl }
  });
  assert.equal(socksResetRes.ok, false);
  assert.equal(socksResetRes.code, 'network_error');

  for (const proxyInst of [
    httpForwardProxy,
    socksForwardProxy,
    httpMismatchProxy,
    socksGarbageTlsProxy,
    socksHangProxy,
    socksResetProxy
  ]) {
    await waitForZeroSockets(proxyInst.openClientSockets);
    assert.equal(proxyInst.openClientSockets.size, 0);
  }

  assert.equal(createdTunnelSockets.length, 8);
  for (let i = 0; i < createdTunnelSockets.length; i += 1) {
    assert.equal(createdTunnelSockets[i].destroyed, true, `tunnelSocket #${i + 1} must be destroyed`);
  }
});

test('W48-2 (5): lib/meter-webhook.js 与 tests/meter-w48-webhook-proxy-dns-and-warmup.test.js 词法级普通注释计数为 0', () => {
  const sampleLine = ['const x = 1; ', '/', '/ trailing'].join('');
  const sampleBlock = ['const y = ', '/', '* inline *', '/ 2;'].join('');
  const sampleClean = 'const u = "https://example.com/a/*b*//c"; const r = /^https?:\\/\\//i;';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleClean).length, 0);

  const webhookSrc = stripLeadingMitLicenseBlock(
    fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-webhook.js'), 'utf8')
  );
  const webhookComments = scanJsOrdinaryComments(webhookSrc);
  assert.deepEqual(webhookComments, [], `lib/meter-webhook.js ordinary comments: ${JSON.stringify(webhookComments)}`);

  const selfTestSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'tests', 'meter-w48-webhook-proxy-dns-and-warmup.test.js'),
    'utf8'
  );
  const selfComments = scanJsOrdinaryComments(selfTestSrc);
  assert.deepEqual(selfComments, [], `test file ordinary comments: ${JSON.stringify(selfComments)}`);
});
