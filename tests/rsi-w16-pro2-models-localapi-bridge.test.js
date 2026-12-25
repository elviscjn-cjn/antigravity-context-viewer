'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { PassThrough, Readable } = require('node:stream');

const {
  createModels,
  readConfig,
  saveConfig,
  saveQuickEffort,
  writeConfig,
  isLoopbackHost,
  isIpLiteralHost,
  isDirectLocalOrPrivateHost,
  isAllowedLocalHttpUrl,
  LOCAL_HTTP_FALLBACK_KEY
} = require('../lib/custom-models');

const {
  connect,
  connectOrigin,
  DEFAULT_ORIGIN_PROBE_TIMEOUT_MS,
  _readJsoncFileCached,
  _readJsoncFileCachedAsync,
  resetHostThemeCacheForTest,
  getHostThemeCacheStats
} = require('../lib/local-api');

const {
  inspectProcessCommandLines,
  startIdeBridgeServer,
  clearIdeBridgeCacheForTest
} = require('../lib/ide-bridge');

function makeBaseProviderConfig(modelOverrides = {}) {
  return {
    enabled: true,
    providers: [
      {
        id: 'p_r16',
        name: 'R16 Provider',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-r16-test-key',
        enabled: true,
        models: [
          {
            id: 'r16-model',
            slot: 1620,
            effort: 'low',
            levels: ['low', 'medium', 'high'],
            ...modelOverrides
          }
        ]
      }
    ]
  };
}

test('R16-03a: saveConfig 单模型模式保留稳定的 baseEffort 并清理 levelSlots，多档移除旧 baseEffort 时重锚至有效 effort 并修剪孤儿槽位', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r1603-savecfg-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const file = path.join(tmpDir, 'custom-models.json');

  const initialPanel = saveConfig(makeBaseProviderConfig(), file);
  const initialDisk = readConfig(file).providers[0].models[0];
  assert.equal(initialDisk.baseEffort, 'low');
  assert.deepEqual(Object.keys(initialDisk.levelSlots).sort(), ['high', 'medium']);
  const highSlotBefore = initialDisk.levelSlots.high;

  const reanchoredInput = structuredClone(initialPanel);
  reanchoredInput.providers[0].models[0].levels = ['medium', 'high'];
  reanchoredInput.providers[0].models[0].effort = 'medium';
  saveConfig(reanchoredInput, file);

  const reanchoredDisk = readConfig(file).providers[0].models[0];
  assert.equal(reanchoredDisk.baseEffort, 'medium');
  assert.deepEqual(Object.keys(reanchoredDisk.levelSlots), ['high']);
  assert.equal(reanchoredDisk.levelSlots.high, highSlotBefore);
  assert.equal(reanchoredDisk.levelSlots.medium, undefined);
  assert.equal(reanchoredDisk.levelSlots.low, undefined);

  const cmGrouped = createModels(readConfig(file));
  assert.equal(cmGrouped.select({ model: 'MODEL_PLACEHOLDER_M1620' }).effort, 'medium');
  assert.equal(cmGrouped.select({ model: `MODEL_PLACEHOLDER_M${highSlotBefore}` }).effort, 'high');

  const singleInput = structuredClone(reanchoredInput);
  delete singleInput.providers[0].models[0].levels;
  singleInput.providers[0].models[0].effort = 'high';
  saveConfig(singleInput, file);

  const singleDisk = readConfig(file).providers[0].models[0];
  assert.equal(singleDisk.baseEffort, 'medium', '保留原模型标识的锚点');
  assert.equal('levelSlots' in singleDisk, false);
  assert.equal(singleDisk.effort, 'high');
  assert.equal(createModels(readConfig(file)).select({ model: 'MODEL_PLACEHOLDER_M1620' }).effort, 'high');
});

test('R16-03b: saveQuickEffort 在单模型模式保留稳定的 baseEffort 并清理 levelSlots，在多档模式修复失效 baseEffort 与孤儿 levelSlots', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r1603-quick-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const groupedFile = path.join(tmpDir, 'grouped-dirty.json');
  writeConfig(
    {
      enabled: true,
      providers: [
        {
          id: 'p_dirty_grp',
          protocol: 'chat',
          baseUrl: 'https://example.org/v1',
          apiKey: 'sk-dirty-grp',
          enabled: true,
          models: [
            {
              id: 'grp-model',
              slot: 1622,
              effort: 'medium',
              baseEffort: 'low',
              levels: ['medium', 'high'],
              levelSlots: { medium: 1621, high: 1620, max: 1619 }
            }
          ]
        }
      ]
    },
    groupedFile
  );

  saveQuickEffort(1622, 'high', groupedFile);
  const cleanedGrouped = readConfig(groupedFile).providers[0].models[0];
  assert.equal(cleanedGrouped.effort, 'high');
  assert.equal(cleanedGrouped.baseEffort, 'high');
  assert.deepEqual(Object.keys(cleanedGrouped.levelSlots), ['medium']);
  assert.equal(cleanedGrouped.levelSlots.medium, 1621);
  assert.equal(cleanedGrouped.levelSlots.high, undefined);
  assert.equal(cleanedGrouped.levelSlots.max, undefined);
  const cmAfterQuick = createModels(readConfig(groupedFile));
  assert.equal(cmAfterQuick.select({ model: 'MODEL_PLACEHOLDER_M1622' }).effort, 'high');
  assert.equal(cmAfterQuick.select({ model: 'MODEL_PLACEHOLDER_M1621' }).effort, 'medium');

  const singleFile = path.join(tmpDir, 'single-dirty.json');
  writeConfig(
    {
      enabled: true,
      providers: [
        {
          id: 'p_dirty_single',
          protocol: 'chat',
          baseUrl: 'https://example.org/v1',
          apiKey: 'sk-dirty-single',
          enabled: true,
          models: [
            {
              id: 'single-model',
              slot: 1625,
              effort: 'low',
              baseEffort: 'low',
              levelSlots: { high: 1624 }
            }
          ]
        }
      ]
    },
    singleFile
  );

  saveQuickEffort(1625, 'medium', singleFile);
  const cleanedSingle = readConfig(singleFile).providers[0].models[0];
  assert.equal(cleanedSingle.effort, 'medium');
  assert.equal(cleanedSingle.baseEffort, 'low', '切换实际推理档位时不改变模型标识');
  assert.equal('levelSlots' in cleanedSingle, false);
});

test('R16-03c: route 异步解压兼容大写 BR/GZIP/DEFLATE 并拦截超限压缩炸弹，selectDirect 安全处理畸形百分比编码', async (t) => {
  const relayServer = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const parsed = JSON.parse(raw || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(
      JSON.stringify({
        id: 'chatcmpl-r1603',
        model: parsed.model || 'r16-enc-model',
        choices: [{ message: { content: 'ok-decompressed' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 3 }
      })
    );
  });
  relayServer.listen(0, '127.0.0.1');
  await once(relayServer, 'listening');
  t.after(() => {
    relayServer.closeAllConnections?.();
    relayServer.close();
  });
  const relayPort = relayServer.address().port;

  const cm = createModels({
    enabled: true,
    providers: [
      {
        id: 'enc_provider',
        protocol: 'chat',
        baseUrl: `http://127.0.0.1:${relayPort}/v1`,
        apiKey: LOCAL_HTTP_FALLBACK_KEY,
        enabled: true,
        models: [{ id: 'r16-enc-model', slot: 1630 }]
      }
    ]
  });

  const payloadBuf = Buffer.from(
    JSON.stringify({
      modelId: 'MODEL_PLACEHOLDER_M1630',
      request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] }
    }),
    'utf8'
  );

  const encodingCases = [
    { header: 'BR', buf: zlib.brotliCompressSync(payloadBuf) },
    { header: 'GZIP', buf: zlib.gzipSync(payloadBuf) },
    { header: 'DEFLATE', buf: zlib.deflateSync(payloadBuf) },
    { header: 'IDENTITY', buf: payloadBuf }
  ];

  for (const item of encodingCases) {
    const req = Readable.from([item.buf]);
    req.headers = { 'content-encoding': item.header };
    const chunks = [];
    const res = new PassThrough();
    res.writeHead = () => {};
    res.on('data', (c) => chunks.push(c.toString('utf8')));
    const routed = await cm.route(
      req,
      res,
      new URL('http://localhost/v1internal:generateContent'),
      () => false
    );
    assert.equal(routed, null);
    assert.match(chunks.join(''), /ok-decompressed/);
  }

  const bombRaw = Buffer.alloc(33 * 1024 * 1024, 0x20);
  const gzipBomb = zlib.gzipSync(bombRaw);
  const brBomb = zlib.brotliCompressSync(bombRaw, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 }
  });
  assert.ok(gzipBomb.length < 1024 * 1024);
  assert.ok(brBomb.length < 1024 * 1024);

  for (const [enc, buf] of [
    ['GZIP', gzipBomb],
    ['BR', brBomb]
  ]) {
    const req = Readable.from([buf]);
    req.headers = { 'content-encoding': enc };
    const res = new PassThrough();
    res.writeHead = () => {};
    await assert.rejects(
      () => cm.route(req, res, new URL('http://localhost/v1internal:generateContent'), () => false),
      (err) => err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError)
    );
  }

  assert.doesNotThrow(() => {
    const resMiss = cm.select({}, new URL('http://localhost/v1beta/models/%E0%A4%A:streamGenerateContent'));
    assert.equal(resMiss, undefined);
  });
  const selectedWithMalformedPath = cm.select(
    { model: 'MODEL_PLACEHOLDER_M1630' },
    new URL('http://localhost/v1/models/bad%ZZmodel:generateContent')
  );
  assert.equal(selectedWithMalformedPath.slot, 1630);
});

test('R16-03d: isLoopbackHost 与地址分类剥离 IPv6 Zone ID 并识别十六进制 IPv4 映射回环与私网段', () => {
  const loopbackHosts = [
    '::1%lo0',
    '[::1%25lo0]',
    '0:0:0:0:0:0:0:1%eth0',
    '::ffff:7f00:1',
    '[::ffff:7f00:1]',
    '::ffff:7f00:0',
    '::ffff:7fff:ffff',
    '0:0:0:0:0:ffff:7f00:1',
    '::ffff:7f00:1%eth0',
    '[::ffff:7f00:1%25eth0]',
    '::ffff:127.0.0.1',
    new URL('http://[::ffff:127.0.0.1]:8080/v1').hostname
  ];
  for (const host of loopbackHosts) {
    assert.equal(isLoopbackHost(host), true, host);
    assert.equal(isDirectLocalOrPrivateHost(host), true, host);
    assert.equal(isIpLiteralHost(host), true, host);
  }
  assert.equal(isAllowedLocalHttpUrl('http://[::ffff:127.0.0.1]:8080/v1', false), true);

  const privateMappedHosts = [
    'fe80::1%eth0',
    '[fe80::1%25eth0]',
    '::ffff:a00:1',
    '::ffff:ac10:1',
    '::ffff:c0a8:101',
    '::ffff:c0a8:101%eth0',
    '[::ffff:c0a8:101%25eth0]',
    '::ffff:6440:1',
    '::ffff:a9fe:1',
    '0:0:0:0:0:ffff:c0a8:101',
    new URL('http://[::ffff:192.168.1.1]:8080/v1').hostname
  ];
  for (const host of privateMappedHosts) {
    assert.equal(isLoopbackHost(host), false, host);
    assert.equal(isDirectLocalOrPrivateHost(host), true, host);
    assert.equal(isIpLiteralHost(host), true, host);
  }

  for (const pub of ['::ffff:808:808', '[::ffff:808:808%25eth0]', '::ffff:8.8.8.8']) {
    assert.equal(isLoopbackHost(pub), false, pub);
    assert.equal(isDirectLocalOrPrivateHost(pub), false, pub);
    assert.equal(isIpLiteralHost(pub), true, pub);
  }
});

test('R16-04a: connectOrigin 首页 HTML 探测默认超时 2500ms 且支持 options.probeTimeoutMs 显式覆盖', async (t) => {
  assert.equal(DEFAULT_ORIGIN_PROBE_TIMEOUT_MS, 2500);

  const openSockets = new Set();
  const blackholeServer = http.createServer((_req, _res) => {});
  blackholeServer.on('connection', (sock) => {
    openSockets.add(sock);
    sock.on('close', () => openSockets.delete(sock));
  });
  blackholeServer.listen(0, '127.0.0.1');
  await once(blackholeServer, 'listening');
  t.after(async () => {
    for (const sock of openSockets) sock.destroy();
    await new Promise((resolve) => blackholeServer.close(() => resolve()));
  });

  const origin = `http://127.0.0.1:${blackholeServer.address().port}`;

  const t0 = Date.now();
  await assert.rejects(
    () => connectOrigin(origin, null, [origin], {}, { probeTimeoutMs: 120 }),
    /请求超时|timeout|aborted/i
  );
  const overrideElapsed = Date.now() - t0;
  assert.ok(overrideElapsed < 1500, `overrideElapsed=${overrideElapsed}`);

  const t1 = Date.now();
  await assert.rejects(
    () => connect({ origin, probeTimeoutMs: 120 }),
    /请求超时|timeout|aborted/i
  );
  const viaConnectElapsed = Date.now() - t1;
  assert.ok(viaConnectElapsed < 1500, `viaConnectElapsed=${viaConnectElapsed}`);

  const t2 = Date.now();
  await assert.rejects(
    () => connectOrigin(origin, null, [origin]),
    /请求超时|timeout|aborted/i
  );
  const defaultElapsed = Date.now() - t2;
  assert.ok(defaultElapsed >= 2000 && defaultElapsed < 6500, `defaultElapsed=${defaultElapsed}`);
});

test('R16-04b: _readJsoncFileCached 与 _readJsoncFileCachedAsync 返回深拷贝副本防止原位修改污染缓存', async (t) => {
  resetHostThemeCacheForTest();
  t.after(() => resetHostThemeCacheForTest());

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r1604-jsonc-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const syncFile = path.join(tmpDir, 'sync-theme.jsonc');
  const asyncFile = path.join(tmpDir, 'async-theme.jsonc');
  const content = JSON.stringify({
    mode: 'dark',
    colors: { background: '#111111', accent: '#22aa88' },
    presets: [{ name: 'base', tokens: ['a', 'b'] }]
  });
  fs.writeFileSync(syncFile, content, 'utf8');
  fs.writeFileSync(asyncFile, content, 'utf8');

  const syncMiss = _readJsoncFileCached(syncFile, { useLstat: false });
  assert.equal(syncMiss.ok, true);
  assert.equal(syncMiss.cached, false);
  syncMiss.parsed.mode = 'mutated-on-miss';
  syncMiss.parsed.colors.background = '#ff0000';
  syncMiss.parsed.presets[0].tokens.push('polluted');

  const syncHit1 = _readJsoncFileCached(syncFile, { useLstat: false });
  assert.equal(syncHit1.cached, true);
  assert.equal(syncHit1.parsed.mode, 'dark');
  assert.equal(syncHit1.parsed.colors.background, '#111111');
  assert.deepEqual(syncHit1.parsed.presets[0].tokens, ['a', 'b']);

  syncHit1.parsed.colors.accent = '#000000';
  const syncHit2 = _readJsoncFileCached(syncFile, { useLstat: false });
  assert.equal(syncHit2.cached, true);
  assert.equal(syncHit2.parsed.colors.accent, '#22aa88');
  assert.equal(getHostThemeCacheStats().fileReads, 1);

  const asyncMiss = await _readJsoncFileCachedAsync(asyncFile, { useLstat: false });
  assert.equal(asyncMiss.ok, true);
  assert.equal(asyncMiss.cached, false);
  asyncMiss.parsed.mode = 'async-mutated-miss';
  asyncMiss.parsed.colors.background = '#00ff00';
  asyncMiss.parsed.presets[0].tokens[0] = 'corrupted';

  const asyncHit1 = await _readJsoncFileCachedAsync(asyncFile, { useLstat: false });
  assert.equal(asyncHit1.cached, true);
  assert.equal(asyncHit1.parsed.mode, 'dark');
  assert.equal(asyncHit1.parsed.colors.background, '#111111');
  assert.deepEqual(asyncHit1.parsed.presets[0].tokens, ['a', 'b']);

  asyncHit1.parsed.presets.push({ name: 'extra', tokens: ['z'] });
  const asyncHit2 = await _readJsoncFileCachedAsync(asyncFile, { useLstat: false });
  assert.equal(asyncHit2.cached, true);
  assert.equal(asyncHit2.parsed.presets.length, 1);
  assert.equal(getHostThemeCacheStats().fileReads, 2);
});

test('R16-04c: inspectProcessCommandLines 按缺失 PID 集合单飞合并避免并发重复拉起 powershell.exe', async (t) => {
  clearIdeBridgeCacheForTest();
  t.after(() => clearIdeBridgeCacheForTest());

  let spawnCount = 0;
  const mockExecFile = (file, args, _opts, cb) => {
    spawnCount += 1;
    assert.equal(file, 'powershell.exe');
    const cmdArg = args[args.length - 1];
    setTimeout(() => {
      const rows = [];
      for (const m of cmdArg.matchAll(/ProcessId=(\d+)/g)) {
        const pid = Number(m[1]);
        rows.push({ ProcessId: pid, CommandLine: `agy.exe --hub --pid=${pid}` });
      }
      cb(null, JSON.stringify(rows));
    }, 35);
  };

  const [m1, m2, m3] = await Promise.all([
    inspectProcessCommandLines([5101, 5102], { platform: 'win32', execFile: mockExecFile }),
    inspectProcessCommandLines([5102, 5101], { platform: 'win32', execFile: mockExecFile }),
    inspectProcessCommandLines([5101, 5102, 5101], { platform: 'win32', execFile: mockExecFile })
  ]);

  assert.equal(spawnCount, 1);
  assert.notEqual(m1, m2);
  assert.equal(m1.get(5101), 'agy.exe --hub --pid=5101');
  assert.equal(m2.get(5102), 'agy.exe --hub --pid=5102');
  assert.equal(m3.get(5101), 'agy.exe --hub --pid=5101');

  m1.delete(5101);
  assert.equal(m2.get(5101), 'agy.exe --hub --pid=5101');

  const [m4, m5] = await Promise.all([
    inspectProcessCommandLines([5101, 5103], { platform: 'win32', execFile: mockExecFile }),
    inspectProcessCommandLines([5103], { platform: 'win32', execFile: mockExecFile })
  ]);
  assert.equal(spawnCount, 2);
  assert.equal(m4.get(5101), 'agy.exe --hub --pid=5101');
  assert.equal(m4.get(5103), 'agy.exe --hub --pid=5103');
  assert.equal(m5.get(5103), 'agy.exe --hub --pid=5103');
});

test('R16-04d: SSE 补齐 Referrer-Policy no-referrer 安全头，半关闭立即清理订阅与心跳且写入前严格校验可写状态', async (t) => {
  const listeners = new Set();
  let subscribeCount = 0;
  let unsubscribeCount = 0;
  const fakeBridge = {
    subscribe(fn) {
      subscribeCount += 1;
      listeners.add(fn);
      return () => {
        if (listeners.delete(fn)) {
          unsubscribeCount += 1;
        }
      };
    },
    emit(ev) {
      for (const fn of Array.from(listeners)) fn(ev);
    },
    async dispatch() {
      return { ok: true };
    },
    dispose() {
      listeners.clear();
    }
  };

  const srv = await startIdeBridgeServer({
    bridge: fakeBridge,
    token: 'r16-sse-secret',
    sseKeepAliveMs: 35
  });
  t.after(() => srv.close());

  assert.equal(subscribeCount, 0);

  const sock = net.connect({ host: '127.0.0.1', port: srv.port });
  await once(sock, 'connect');

  let rawBuffer = '';
  let resolveReady;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });
  sock.on('data', (chunk) => {
    rawBuffer += chunk.toString('utf8');
    if (rawBuffer.includes('event: ready')) resolveReady();
  });

  sock.write(
    `GET /events?token=${srv.token} HTTP/1.1\r\n` +
      `Host: 127.0.0.1:${srv.port}\r\n` +
      'Accept: text/event-stream\r\n' +
      '\r\n'
  );

  await readyPromise;
  const [headerPart] = rawBuffer.split('\r\n\r\n');
  assert.match(headerPart, /referrer-policy:\s*no-referrer/i);
  assert.match(headerPart, /content-type:\s*text\/event-stream/i);
  assert.equal(subscribeCount, 1);
  assert.equal(listeners.size, 1);

  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.match(rawBuffer, /: keepalive/);

  fakeBridge.emit({ type: 'ping', value: 42 });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.match(rawBuffer, /event: ping/);
  assert.match(rawBuffer, /"value":42/);

  sock.end();
  const waitDeadline = Date.now() + 1500;
  while (listeners.size > 0 && Date.now() < waitDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }

  assert.equal(listeners.size, 0);
  assert.equal(unsubscribeCount, 1);

  assert.doesNotThrow(() => {
    fakeBridge.emit({ type: 'after-half-close', value: 99 });
  });
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(listeners.size, 0);
  sock.destroy();
});
