'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const liveI18n = require('../lib/live-i18n');
const liveHost = require('../lib/live-host');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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

  const isAllowedSpecialComment = (txt, isBlock) => {
    if (/@INSERT_|@ag-ide-exclude/.test(txt)) return true;
    if (isBlock && /Licensed under the MIT License/.test(txt)) return true;
    return false;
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
      const text = code.slice(start, i);
      if (!isAllowedSpecialComment(text, false)) {
        hits.push({ line: cLine, kind: 'line', preview: text.trim().slice(0, 80) });
      }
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
      const text = code.slice(start, Math.min(len, i + 2));
      if (!isAllowedSpecialComment(text, true)) {
        hits.push({ line: cLine, kind: 'block', preview: text.slice(0, 80) });
      }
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

function encodeWsTextFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const hdr = Buffer.alloc(4);
  hdr[0] = 0x81;
  hdr[1] = 126;
  hdr.writeUInt16BE(payload.length, 2);
  return Buffer.concat([hdr, payload]);
}

test('W48-3-01: live-i18n 与 live-host 统一识别 IPv4/IPv6 回环主机并拒绝 Zone ID、非回环、混淆 IP 与畸形括号', () => {
  const validHosts = [
    '127.0.0.1',
    '127.0.0.2',
    '127.255.255.254',
    'localhost',
    'LOCALHOST',
    '  LocalHost  ',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    '[0:0:0:0:0:0:0:1]',
    '0000:0000:0000:0000:0000:0000:0000:0001',
    '[0000:0000:0000:0000:0000:0000:0000:0001]',
    '0::0001',
    '[0:0::1]'
  ];

  for (const host of validHosts) {
    assert.equal(liveI18n.isLoopbackHost(host), true, `live-i18n should accept ${host}`);
    assert.equal(liveHost.isLoopbackHostname(host), true, `live-host should accept ${host}`);
    assert.equal(liveHost.isLoopbackHost(host), true, `live-host alias should accept ${host}`);
  }

  const invalidHosts = [
    '::2',
    '[::2]',
    'fe80::1',
    '[fe80::1]',
    '2001:db8::1',
    '[::1%25eth0]',
    '[::1%eth0]',
    '::1%eth0',
    '::1%25lo0',
    '0.0.0.0',
    '::',
    '[::]',
    '[0:0:0:0:0:0:0:0]',
    '::ffff:127.0.0.1',
    '[::ffff:127.0.0.1]',
    '[::ffff:7f00:1]',
    '127.0.0.1.evil.com',
    'localhost.evil.com',
    'localhost.',
    '[::1].evil.com',
    '10.0.0.8',
    '192.168.1.1',
    '169.254.169.254',
    '127.0.0.01',
    '2130706433',
    '0177.0.0.1',
    '0x7f000001',
    '[127.0.0.1]',
    '[localhost]',
    '[::1',
    '::1]',
    '',
    '   ',
    null,
    undefined,
    123,
    {}
  ];

  for (const bad of invalidHosts) {
    assert.equal(liveI18n.isLoopbackHost(bad), false, `live-i18n should reject ${String(bad)}`);
    assert.equal(liveHost.isLoopbackHostname(bad), false, `live-host should reject ${String(bad)}`);
  }

  assert.equal(liveHost.formatWsLoopbackHost(undefined), '127.0.0.1');
  assert.equal(liveHost.formatWsLoopbackHost(''), '127.0.0.1');
  assert.equal(liveHost.formatWsLoopbackHost('0:0:0:0:0:0:0:1'), '[::1]');
  assert.equal(liveHost.formatWsLoopbackHost('[0000:0000:0000:0000:0000:0000:0000:0001]'), '[::1]');
  assert.equal(liveHost.formatWsLoopbackHost('LOCALHOST'), 'localhost');
  assert.equal(liveHost.formatWsLoopbackHost('127.0.0.2'), '127.0.0.2');
  assert.equal(liveHost.formatWsLoopbackHost('evil.com'), null);
  assert.equal(liveHost.formatWsLoopbackHost('[::1%25eth0]'), null);
});

test('W48-3-02: isLoopbackWsUrl 与 isLoopbackDebuggerWsUrl 严格限定明文 ws:、无账密凭据与显式端口 1..65535', () => {
  const validWsUrls = [
    'ws://127.0.0.1:58321/devtools/page/v4',
    'ws://127.0.0.2:9222/devtools/page/v4-alt',
    'ws://localhost:58321/devtools/page/lh',
    'WS://LOCALHOST:9222/devtools/browser/7f8a9b10-1122-3344-5566-778899aabbcc',
    'ws://[::1]:58321/devtools/page/v6-short',
    'ws://[0:0:0:0:0:0:0:1]:58321/devtools/page/v6-full',
    'ws://[0000:0000:0000:0000:0000:0000:0000:0001]:58321/devtools/page/v6-padded',
    'ws://127.0.0.1:1/devtools/page/min-port',
    'ws://127.0.0.1:80/devtools/page/port-80',
    'ws://127.0.0.1:65535/devtools/page/max-port'
  ];

  for (const url of validWsUrls) {
    assert.equal(liveI18n.isLoopbackWsUrl(url), true, `live-i18n should accept ${url}`);
    assert.equal(liveHost.isLoopbackDebuggerWsUrl(url), true, `live-host should accept ${url}`);
    assert.equal(liveHost.isLoopbackWsUrl(url), true, `live-host alias should accept ${url}`);
  }

  const invalidWsUrls = [
    'wss://127.0.0.1:58321/devtools/page/tls-v4',
    'wss://localhost:58321/devtools/page/tls-lh',
    'wss://[::1]:58321/devtools/page/tls-v6',
    'wss://[0:0:0:0:0:0:0:1]:58321/devtools/page/tls-v6-full',
    'http://127.0.0.1:58321/devtools/page/http',
    'https://[::1]:58321/devtools/page/https',
    'ws://user:pass@127.0.0.1:58321/devtools/page/cred',
    'ws://user@127.0.0.1:58321/devtools/page/user-only',
    'ws://:pass@127.0.0.1:58321/devtools/page/pass-only',
    'ws://:@127.0.0.1:58321/devtools/page/empty-cred',
    'ws://@127.0.0.1:58321/devtools/page/at-sign',
    'ws://user:pass@[::1]:58321/devtools/page/v6-cred',
    'ws://127.0.0.1/devtools/page/no-port',
    'ws://[::1]/devtools/page/v6-no-port',
    'ws://127.0.0.1:/devtools/page/empty-port',
    'ws://127.0.0.1:0/devtools/page/port-0',
    'ws://127.0.0.1:09222/devtools/page/leading-zero',
    'ws://127.0.0.1:65536/devtools/page/port-overflow',
    'ws://[::2]:58321/devtools/page/v6-other',
    'ws://[fe80::1]:58321/devtools/page/v6-linklocal',
    'ws://[::1%25eth0]:58321/devtools/page/v6-zone',
    'ws://[::1%eth0]:58321/devtools/page/v6-zone-raw',
    'ws://0.0.0.0:58321/devtools/page/any-v4',
    'ws://[::]:58321/devtools/page/any-v6',
    'ws://[::ffff:127.0.0.1]:58321/devtools/page/v4-mapped',
    'ws://127.0.0.1.evil.com:58321/devtools/page/spoof',
    'ws://localhost.evil.com:58321/devtools/page/lh-spoof',
    'ws://10.0.0.8:58321/devtools/page/lan',
    'ws://2130706433:58321/devtools/page/decimal-ip',
    'ws://0177.0.0.1:58321/devtools/page/octal-ip',
    'ws://127.0.0.1:58321\\@evil.com/devtools/page/backslash',
    'ws://127.0.0.1:58321/devtools/page/1#frag',
    'ws://127.0.0.1:58321/devtools/page/\r\n1',
    '',
    null,
    undefined
  ];

  for (const bad of invalidWsUrls) {
    assert.equal(liveI18n.isLoopbackWsUrl(bad), false, `live-i18n should reject ${String(bad)}`);
    assert.equal(liveHost.isLoopbackDebuggerWsUrl(bad), false, `live-host should reject ${String(bad)}`);
  }

  assert.deepEqual(
    liveHost.parsePageTargetFromDebuggerWsUrl('ws://[0000:0000:0000:0000:0000:0000:0000:0001]:59232/devtools/page/tab-1'),
    {
      port: 59232,
      protocol: 'ws:',
      hostname: '[::1]',
      targetId: 'tab-1',
      isBrowserEndpoint: false
    }
  );
  assert.equal(liveHost.parsePageTargetFromDebuggerWsUrl('wss://[::1]:59232/devtools/page/tab-1'), null);
  assert.equal(liveHost.parsePageTargetFromDebuggerWsUrl('ws://user:pass@127.0.0.1:59232/devtools/page/tab-1'), null);
});

test('W48-3-03: /json/list、DevToolsActivePort Browser WS 管道与全部 CDP 建连入口阻断外部/TLS/带凭据 WS URL 且兼容 _createCdpClient', async (t) => {
  liveHost.clearBrowserWsEndpointCacheForTest();
  liveI18n.clearRuntimeI18nCacheForTest();
  const appDataDir = makeTempDir('acv-w48-cdp-guard-');
  t.after(() => {
    liveHost.clearBrowserWsEndpointCacheForTest();
    liveI18n.clearRuntimeI18nCacheForTest();
    fs.rmSync(appDataDir, { recursive: true, force: true });
  });

  const browserWsPath = '/devtools/browser/w48-safe-browser-pipe';
  const activeSockets = new Set();
  let jsonListPayload = [];
  let browserTargetInfos = [];

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(jsonListPayload));
      return;
    }
    if (req.url === '/' || String(req.url || '').startsWith('/c/')) {
      res.setHeader('Content-Type', 'text/html');
      res.end('<html><head><script>window.__APP_CONFIG__={"csrfToken":"w48"};</script></head></html>');
      return;
    }
    res.statusCode = 404;
    res.end('Not Found');
  });

  server.on('connection', (sock) => {
    activeSockets.add(sock);
    sock.on('close', () => activeSockets.delete(sock));
  });

  server.on('upgrade', (req, socket) => {
    activeSockets.add(socket);
    socket.on('error', () => {});
    if (req.url !== browserWsPath) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.end();
      return;
    }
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
    let rx = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      while (rx.length >= 2) {
        const b0 = rx[0];
        const b1 = rx[1];
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let off = 2;
        if (len === 126) {
          if (rx.length < 4) break;
          len = rx.readUInt16BE(2);
          off = 4;
        }
        if (masked && rx.length < off + 4) break;
        const mask = masked ? rx.subarray(off, off + 4) : null;
        if (masked) off += 4;
        if (rx.length < off + len) break;
        const body = Buffer.from(rx.subarray(off, off + len));
        rx = rx.subarray(off + len);
        if (mask) {
          for (let i = 0; i < body.length; i += 1) body[i] ^= mask[i & 3];
        }
        const opcode = b0 & 0x0f;
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x1) {
          const msg = JSON.parse(body.toString('utf8'));
          if (msg.method === 'Target.getTargets') {
            socket.write(encodeWsTextFrame(JSON.stringify({
              id: msg.id,
              result: { targetInfos: browserTargetInfos }
            })));
          } else {
            socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result: {} })));
          }
        }
      }
    });
  });

  const port = await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  t.after(() => new Promise((resolve) => {
    for (const s of activeSockets) {
      try { s.destroy(); } catch {}
    }
    server.close(() => resolve());
  }));

  const agDir = path.join(appDataDir, 'Antigravity');
  fs.mkdirSync(agDir, { recursive: true });
  fs.writeFileSync(path.join(agDir, 'DevToolsActivePort'), `${port}\n${browserWsPath}\n`, 'utf8');

  assert.equal(liveHost.parseDevToolsActivePortFile({ appDataDir, host: 'evil.com' }).browserWsUrl, null);
  assert.equal(
    liveHost.parseDevToolsActivePortFile({ appDataDir, host: '[0:0:0:0:0:0:0:1]' }).browserWsUrl,
    `ws://[::1]:${port}${browserWsPath}`
  );
  assert.equal(liveHost.resolveBrowserWsEndpointForPort(port, { appDataDir, host: '10.0.0.8' }), null);
  assert.equal(
    liveHost.resolveBrowserWsEndpointForPort(port, {
      browserWsUrl: `wss://127.0.0.1:${port}${browserWsPath}`
    }),
    null
  );

  jsonListPayload = [
    {
      id: 'ssrf-ext',
      type: 'page',
      title: 'Evil',
      url: `http://127.0.0.1:${port}/c/1`,
      webSocketDebuggerUrl: 'ws://evil.com:9222/devtools/page/ssrf-ext'
    },
    {
      id: 'tls-bad',
      type: 'page',
      title: 'TLS',
      url: `http://127.0.0.1:${port}/c/2`,
      webSocketDebuggerUrl: `wss://127.0.0.1:${port}/devtools/page/tls-bad`
    },
    {
      id: 'cred-bad',
      type: 'page',
      title: 'Cred',
      url: `http://127.0.0.1:${port}/c/3`,
      webSocketDebuggerUrl: `ws://user:pass@127.0.0.1:${port}/devtools/page/cred-bad`
    }
  ];
  browserTargetInfos = [
    {
      targetId: 'wb-recovered',
      type: 'page',
      title: 'Antigravity',
      url: `http://127.0.0.1:${port}/c/recovered`,
      webSocketDebuggerUrl: 'ws://evil.com:9222/devtools/page/poisoned'
    }
  ];

  const discovered = await liveHost.discoverCdpTargetsWithBrowserFallback({
    port,
    strictPort: true,
    appDataDir,
    host: '127.0.0.1'
  });
  assert.equal(discovered.discoveryTransport, 'browser_ws');
  assert.equal(discovered.pages.length, 1);
  assert.equal(discovered.page.id, 'wb-recovered');
  assert.equal(discovered.page.webSocketDebuggerUrl, `ws://127.0.0.1:${port}/devtools/page/wb-recovered`);

  let factoryCalls = 0;
  const spyFactory = async (wsUrl) => {
    factoryCalls += 1;
    return {
      wsUrl,
      evaluateValue: async () => ({
        init: true,
        hasHotUpdate: true,
        isHostPage: true,
        contextMeterActive: true,
        meta: null,
        config: null
      }),
      close() {}
    };
  };

  const bundle = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true }
  });

  for (const badWs of [
    'ws://evil.com:9222/devtools/page/1',
    `wss://[::1]:${port}/devtools/page/1`,
    `ws://admin:secret@127.0.0.1:${port}/devtools/page/1`,
    'ws://127.0.0.1/devtools/page/no-port'
  ]) {
    await assert.rejects(
      () => liveHost.openCdpClientWithTimeout(spyFactory, badWs, 300),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
    await assert.rejects(
      () => liveHost.createBrowserSessionCdpClient(badWs, 't1', { _baseCreateCdpClient: spyFactory }),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
    await assert.rejects(
      () => liveHost.createPageCdpClientWithBrowserFallback(badWs, { _baseCreateCdpClient: spyFactory }),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
    await assert.rejects(
      () => liveI18n.openCdpClientWithTimeout(spyFactory, badWs, 300),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(
        { id: 'bad-t', type: 'page', url: `http://127.0.0.1:${port}/c/1`, webSocketDebuggerUrl: badWs },
        bundle,
        { _createCdpClient: spyFactory }
      ),
      /仅允许连接本机回环 CDP WebSocket 地址/
    );
    await assert.rejects(
      () => liveHost.fetchCdpTargetsViaBrowserWs(port, badWs, { _baseCreateCdpClient: spyFactory }),
      /仅允许连接本机回环 CDP WebSocket 地址|Invalid Browser WebSocket endpoint path/
    );
  }
  assert.equal(factoryCalls, 0);

  const validIpv6PaddedWs = `ws://[0000:0000:0000:0000:0000:0000:0000:0001]:${port}/devtools/page/ok-v6`;
  const okClient = await liveHost.createPageCdpClientWithBrowserFallback(validIpv6PaddedWs, {
    _baseCreateCdpClient: spyFactory
  });
  assert.equal(okClient.wsUrl, validIpv6PaddedWs);
  assert.equal(factoryCalls, 1);
});

test('W48-3-04: withIsolatedExecutionContexts 在 Runtime.enable 抛错、异步拒绝、提前超时及 worker 异常时退订监听器并执行 Runtime.disable', async () => {
  {
    const handlers = new Set();
    let disableCalls = 0;
    const syncThrowClient = {
      onEvent(fn) {
        handlers.add(fn);
        return () => handlers.delete(fn);
      },
      call(method) {
        if (method === 'Runtime.enable') {
          throw new Error('sync_enable_failure');
        }
        if (method === 'Runtime.disable') {
          disableCalls += 1;
          return Promise.resolve({});
        }
        return Promise.resolve({});
      }
    };
    const out = await liveI18n.withIsolatedExecutionContexts(syncThrowClient, 200, async (ids) => ({ ids }));
    assert.deepEqual(out, { ids: [] });
    assert.equal(handlers.size, 0);
    assert.equal(disableCalls, 1);
  }

  {
    const handlers = new Set();
    let disableCalls = 0;
    const asyncRejectClient = {
      onEvent(fn) {
        handlers.add(fn);
        return () => handlers.delete(fn);
      },
      async call(method) {
        if (method === 'Runtime.enable') {
          throw new Error('async_enable_rejected');
        }
        if (method === 'Runtime.disable') {
          disableCalls += 1;
          return {};
        }
        return {};
      }
    };
    const out = await liveI18n.withIsolatedExecutionContexts(asyncRejectClient, 200, async (ids) => ids.length);
    assert.equal(out, 0);
    assert.equal(handlers.size, 0);
    assert.equal(disableCalls, 1);
  }

  {
    const handlers = new Set();
    let disableCalls = 0;
    let resolveHungEnable = null;
    const hungEnableClient = {
      onEvent(fn) {
        handlers.add(fn);
        return () => handlers.delete(fn);
      },
      call(method) {
        if (method === 'Runtime.enable') {
          return new Promise((resolve) => {
            resolveHungEnable = resolve;
          });
        }
        if (method === 'Runtime.disable') {
          disableCalls += 1;
          return Promise.resolve({});
        }
        return Promise.resolve({});
      }
    };
    const t0 = Date.now();
    const out = await liveI18n.withIsolatedExecutionContexts(hungEnableClient, 35, async (ids) => ids);
    const elapsed = Date.now() - t0;
    assert.deepEqual(out, []);
    assert.ok(elapsed < 1000);
    assert.equal(handlers.size, 0);
    assert.equal(disableCalls, 1);

    resolveHungEnable({});
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(handlers.size, 0);
    assert.equal(disableCalls, 2);
  }

  {
    const handlers = new Set();
    let disableCalls = 0;
    const workerThrowClient = {
      onEvent(fn) {
        handlers.add(fn);
        return () => handlers.delete(fn);
      },
      async call(method) {
        if (method === 'Runtime.enable') {
          for (const fn of Array.from(handlers)) {
            fn({
              method: 'Runtime.executionContextCreated',
              params: { context: { id: 7, auxData: { type: 'isolated' } } }
            });
          }
          return {};
        }
        if (method === 'Runtime.disable') {
          disableCalls += 1;
          return {};
        }
        return {};
      }
    };
    await assert.rejects(
      () => liveI18n.withIsolatedExecutionContexts(workerThrowClient, 200, async (ids) => {
        assert.deepEqual(ids, [7]);
        throw new Error('worker_boom');
      }),
      /worker_boom/
    );
    assert.equal(handlers.size, 0);
    assert.equal(disableCalls, 1);
  }
});

test('W48-3-05: 词法级普通注释计数在 live-i18n.js、live-host.js 与本测试文件中均严格等于 0', () => {
  const sampleLine = ['const a = 1; ', '/', '/ note'].join('');
  const sampleBlock = ['const b = ', '/', '* block *', '/ 2;'].join('');
  const sampleSafe = 'const u = "ws://127.0.0.1:9222/a/*b*/"; const r = /^ws:[\\/]{2}/i;';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleSafe).length, 0);

  for (const rel of [
    'lib/live-i18n.js',
    'lib/live-host.js',
    'tests/meter-w48-cdp-loopback-ws-strict-guard.test.js'
  ]) {
    const abs = path.join(ROOT_DIR, rel);
    const content = fs.readFileSync(abs, 'utf8');
    const comments = scanJsOrdinaryComments(content);
    assert.deepEqual(comments, [], `${rel} ordinary JS comment count must equal 0`);
  }
});
