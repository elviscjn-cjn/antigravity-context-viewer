'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { PassThrough, Writable } = require('node:stream');

const localApi = require('../lib/local-api');
const liveHost = require('../lib/live-host');
const cliMonitor = require('../lib/meter-cli-monitor');
const mcp = require('../lib/meter-mcp');

function postJson(port, routePath, { token, origin, body = {} }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: routePath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'Origin': origin,
        'X-AG-Context-Token': token
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({
          statusCode: res.statusCode,
          raw,
          json: raw ? JSON.parse(raw) : null
        });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function createLocalWsEchoServer({ onFrame = null } = {}) {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let handshakeDone = false;
    let buf = Buffer.alloc(0);

    const sendServerTextFrame = (text) => {
      if (socket.destroyed) return;
      const payload = Buffer.from(String(text), 'utf8');
      let header;
      if (payload.length < 126) {
        header = Buffer.from([0x81, payload.length]);
      } else {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 126;
        header.writeUInt16BE(payload.length, 2);
      }
      socket.write(Buffer.concat([header, payload]));
    };

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!handshakeDone) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = buf.subarray(0, idx).toString('utf8');
        buf = buf.subarray(idx + 4);
        const keyMatch = head.match(/Sec-WebSocket-Key:\s*([^\r\n]+)/i);
        const key = keyMatch ? keyMatch[1].trim() : '';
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
        handshakeDone = true;
      }
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + len) return;
        let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
        if (masked) {
          const mask = buf.subarray(offset, offset + 4);
          const out = Buffer.alloc(len);
          for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
          payload = out;
        }
        buf = buf.subarray(offset + maskLen + len);
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x1 && typeof onFrame === 'function') {
          onFrame(payload.toString('utf8'), sendServerTextFrame, socket);
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        port,
        wsUrl: `ws://127.0.0.1:${port}/devtools/page/test-1`,
        forceCloseAllSockets() {
          for (const s of Array.from(sockets)) {
            try { s.destroy(); } catch {}
          }
        },
        close() {
          for (const s of Array.from(sockets)) {
            try { s.destroy(); } catch {}
          }
          return new Promise((r) => server.close(() => r()));
        }
      });
    });
  });
}

test('1. createReadHotPathCache: Single-Flight 并发合并、Buffer 短窗复用与写后防陈旧回填', async () => {
  let nowMs = 1000;
  const cache = localApi.createReadHotPathCache({
    defaultTtlMs: 300,
    maxEntries: 8,
    now: () => nowMs
  });

  // 1.1 并发 8 个只读请求合并为 1 次 producer 调用
  let producerCalls = 0;
  let releaseFirst;
  const firstGate = new Promise((r) => { releaseFirst = r; });
  const sharedBuf = Buffer.from(JSON.stringify({ ok: true, rev: 1 }), 'utf8');

  const pList = Array.from({ length: 8 }, () =>
    cache.getOrLoad('/scan:1', async () => {
      producerCalls += 1;
      await firstGate;
      return { statusCode: 200, bodyBuffer: sharedBuf };
    })
  );
  releaseFirst();
  const results = await Promise.all(pList);
  assert.equal(producerCalls, 1, '8 个并发只读请求应合并为 1 次底层采集');
  for (const r of results) {
    assert.equal(r.bodyBuffer, sharedBuf, '所有并发等待方应复用同一预序列化 Buffer');
  }

  // 1.2 短窗内二次读取直接命中缓存，零 producer 调用
  nowMs += 100;
  const cachedHit = await cache.getOrLoad('/scan:1', async () => {
    producerCalls += 1;
    return { statusCode: 200, bodyBuffer: Buffer.from('{"rev":2}') };
  });
  assert.equal(producerCalls, 1);
  assert.equal(cachedHit.bodyBuffer, sharedBuf);

  // 1.3 写前启动的在途旧读完成后不得回填污染写后缓存（epoch 防竞态）
  nowMs += 400; // 过期
  let releaseStaleRead;
  const staleGate = new Promise((r) => { releaseStaleRead = r; });
  const stalePromise = cache.getOrLoad('/get-settings:{}', async () => {
    await staleGate;
    return { statusCode: 200, bodyBuffer: Buffer.from('{"theme":"old"}') };
  });
  // 模拟在途读期间发生写操作失效
  cache.invalidateAll();
  releaseStaleRead();
  const staleRes = await stalePromise;
  assert.equal(staleRes.bodyBuffer.toString('utf8'), '{"theme":"old"}');

  // 写后立即发起的新读必须触发重新采集，绝不命中写前陈旧结果
  let freshCalls = 0;
  const freshRes = await cache.getOrLoad('/get-settings:{}', async () => {
    freshCalls += 1;
    return { statusCode: 200, bodyBuffer: Buffer.from('{"theme":"new"}') };
  });
  assert.equal(freshCalls, 1);
  assert.equal(freshRes.bodyBuffer.toString('utf8'), '{"theme":"new"}');

  // 1.4 失败结果绝不被缓存
  await assert.rejects(
    cache.getOrLoad('/scan:err', async () => { throw new Error('transient_fail'); }),
    /transient_fail/
  );
  let retryCalls = 0;
  const okAfterErr = await cache.getOrLoad('/scan:err', async () => {
    retryCalls += 1;
    return { statusCode: 200, bodyBuffer: Buffer.from('{"ok":true}') };
  });
  assert.equal(retryCalls, 1);
  assert.equal(okAfterErr.bodyBuffer.toString('utf8'), '{"ok":true}');

  const stats = cache.getStats();
  assert.equal(stats.coalescedHits, 7);
  assert.equal(stats.cacheHits, 1);
  assert.equal(stats.invalidations, 1);
  cache.dispose();
  assert.equal(cache.getStats().size, 0);
});

test('2. local-api.connectOrigin: 并发只读 LS RPC Single-Flight 合并且写 RPC 立即失效透传', async () => {
  let readReqCount = 0;
  let writeReqCount = 0;
  let releaseRead;
  let readGate = new Promise((r) => { releaseRead = r; });

  const lsServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<script>window.__APP_CONFIG__ = {"csrfToken":"tok-w4d"};</script>');
        return;
      }
      if (req.url.endsWith('/GetAllCascadeTrajectories')) {
        readReqCount += 1;
        await readGate;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ trajectories: [{ id: 't-1' }], seq: readReqCount }));
        return;
      }
      if (req.url.endsWith('/JetboxWriteState')) {
        writeReqCount += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, writeSeq: writeReqCount }));
        return;
      }
      res.writeHead(404);
      res.end('{}');
    });
  });

  await new Promise((r) => lsServer.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${lsServer.address().port}`;
  try {
    const client = await localApi.connectOrigin(origin);
    const concurrentReads = Array.from({ length: 6 }, () => client.call('GetAllCascadeTrajectories', {}));
    releaseRead();
    const readResults = await Promise.all(concurrentReads);
    assert.equal(readReqCount, 1, '6 个并发只读 LS RPC 应合并为 1 次底层请求');
    for (const r of readResults) {
      assert.equal(r.seq, 1);
    }

    // 写 RPC 不合并，每次都真实穿透执行
    const w1 = await client.call('JetboxWriteState', { userConfig: { userSettings: { themeMode: 'THEME_MODE_DARK' } } });
    const w2 = await client.call('JetboxWriteState', { userConfig: { userSettings: { themeMode: 'THEME_MODE_LIGHT' } } });
    assert.equal(writeReqCount, 2);
    assert.equal(w1.writeSeq, 1);
    assert.equal(w2.writeSeq, 2);

    // 完成后后续只读请求重新发起（无滞后陈旧缓存）
    readGate = Promise.resolve();
    const nextRead = await client.call('GetAllCascadeTrajectories', {});
    assert.equal(readReqCount, 2);
    assert.equal(nextRead.seq, 2);
  } finally {
    await new Promise((r) => lsServer.close(r));
  }
});

test('3. live-host.createLiveRequestHandler: /scan、/turn-state、/get-settings 并发合并复用与 /save-settings 写后即时失效', async () => {
  const secret = 'w4d-secret-token';
  const origin = 'http://127.0.0.1:45123';
  let scanCalls = 0;
  let turnCalls = 0;
  let settingsCalls = 0;
  let storedTheme = 'dark';
  let releaseScan;
  const scanGate = new Promise((r) => { releaseScan = r; });

  const handler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    readCacheTtlMs: 2000,
    _collect: async () => {
      scanCalls += 1;
      if (scanCalls === 1) await scanGate;
      return { totalTokens: 12345, scanSeq: scanCalls };
    },
    _collectTurnState: async () => {
      turnCalls += 1;
      return { activeTurn: turnCalls, running: true };
    },
    _getPluginSettings: () => {
      settingsCalls += 1;
      return { theme: storedTheme, readSeq: settingsCalls };
    },
    _savePluginSettings: (payload) => {
      if (payload?.theme) storedTheme = payload.theme;
      return { ok: true, theme: storedTheme };
    }
  });

  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  try {
    // 3.1 并发 5 个 /scan 请求合并为 1 次底层采集（等待全部并发请求进入在途态后再放行）
    const scanReqs = Array.from({ length: 5 }, () => postJson(port, '/scan', { token: secret, origin, body: { id: 'conv-1' } }));
    const waitDeadline = Date.now() + 1000;
    while (handler.getReadCacheStats().coalescedHits < 4 && Date.now() < waitDeadline) {
      await new Promise((r) => setTimeout(r, 5));
    }
    releaseScan();
    const scanResList = await Promise.all(scanReqs);
    assert.equal(scanCalls, 1, '5 个并发 /scan 应合并为 1 次采集');
    assert.equal(handler.getReadCacheStats().coalescedHits, 4, '其余 4 个并发 /scan 必须命中 Single-Flight 合并');
    for (const r of scanResList) {
      assert.equal(r.statusCode, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.data.scanSeq, 1);
    }

    // 3.2 短窗内再次 /scan 命中已序列化 Buffer；force:true 绕过缓存
    const scanCached = await postJson(port, '/scan', { token: secret, origin, body: { id: 'conv-1' } });
    assert.equal(scanCalls, 1);
    assert.equal(scanCached.json.data.scanSeq, 1);

    const scanForced = await postJson(port, '/scan', { token: secret, origin, body: { id: 'conv-1', force: true } });
    assert.equal(scanCalls, 2);
    assert.equal(scanForced.json.data.scanSeq, 2);

    // 3.3 并发 4 个 /turn-state 合并为 1 次采集
    const turnResList = await Promise.all(
      Array.from({ length: 4 }, () => postJson(port, '/turn-state', { token: secret, origin, body: { id: 'conv-1' } }))
    );
    assert.equal(turnCalls, 1);
    for (const r of turnResList) {
      assert.equal(r.json.ok, true);
      assert.equal(r.json.data.activeTurn, 1);
    }

    // 3.4 /get-settings 并发+短窗缓存命中 -> /save-settings 写后立即失效 -> 下一次 /get-settings 立即读到新值
    const settingsBefore = settingsCalls;
    const [s1, s2] = await Promise.all([
      postJson(port, '/get-settings', { token: secret, origin, body: {} }),
      postJson(port, '/get-settings', { token: secret, origin, body: {} })
    ]);
    const s3Cached = await postJson(port, '/get-settings', { token: secret, origin, body: {} });
    assert.equal(settingsCalls - settingsBefore, 1, '并发及短窗连续 /get-settings 应合计仅执行 1 次底层读取');
    assert.equal(s1.json.theme, 'dark');
    assert.equal(s2.json.theme, 'dark');
    assert.equal(s3Cached.json.theme, 'dark');

    const saveRes = await postJson(port, '/save-settings', { token: secret, origin, body: { theme: 'light' } });
    assert.equal(saveRes.json.ok, true);

    const s4AfterWrite = await postJson(port, '/get-settings', { token: secret, origin, body: {} });
    assert.equal(settingsCalls - settingsBefore, 2, '写操作后必须立即失效缓存');
    assert.equal(s4AfterWrite.json.theme, 'light');

    const stats = handler.getReadCacheStats();
    assert.ok(stats.coalescedHits >= 4);
    assert.ok(stats.cacheHits >= 2);
    assert.ok(stats.invalidations >= 1);
  } finally {
    handler.dispose();
    await new Promise((r) => srv.close(r));
  }
});

test('4. CDP 客户端与 Live-Host 桥接销毁/断连：立即取消挂起请求、零定时器与零监听器残留', async () => {
  const wsServer = await createLocalWsEchoServer({
    onFrame(raw, send) {
      const msg = JSON.parse(raw);
      // 握手和绑定调用即时响应，业务长时间调用故意挂起以测试断连回收
      if (msg.method === 'Runtime.enable' || msg.method === 'Runtime.addBinding') {
        send(JSON.stringify({ id: msg.id, result: {} }));
        return;
      }
      if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('__AGContextMeterHostTransport')) {
        send(JSON.stringify({ id: msg.id, result: { result: { value: true } } }));
      }
    }
  });

  try {
    // 4.1 独立验证 createCdpClient: 挂起 call 在 close() 时立即 reject，零 pending 残留，close 回调仅触发一次
    const client = await localApi.createCdpClient(wsServer.wsUrl, { timeoutMs: 3000 });
    let closeCount = 0;
    client.onClose(() => { closeCount += 1; });

    const hungCall1 = client.call('Runtime.evaluate', { expression: 'hang1' }, 60000);
    const hungCall2 = client.call('Runtime.evaluate', { expression: 'hang2' }, 60000);
    assert.equal(client.getPendingCount(), 2);

    const t0 = Date.now();
    client.close();
    await assert.rejects(hungCall1, /CDP connection closed/);
    await assert.rejects(hungCall2, /CDP connection closed/);
    assert.ok(Date.now() - t0 < 1000, 'close() 应立即 reject 挂起请求而非等待 60s 超时');
    assert.equal(client.getPendingCount(), 0);
    assert.equal(client.isClosed(), true);
    assert.equal(closeCount, 1);

    // 关闭后再调用绝不创建挂起定时器
    await assert.rejects(client.call('Runtime.evaluate', { expression: 'afterClose' }, 60000), /CDP connection closed/);
    assert.equal(client.getPendingCount(), 0);

    // 等待底层 socket 关闭后验证 close 回调不会重复触发
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(closeCount, 1);

    // 4.2 验证 createCdpBridgeManager 挂起 sessionFetch 在 closeAll() 时立即释放并零残留
    let capturedCdp = null;
    const bridgeMgr = liveHost.createCdpBridgeManager({
      secret: 'bridge-sec',
      getPort: () => 51234,
      createCdpClientFn: async (url, opts) => {
        capturedCdp = await localApi.createCdpClient(url, opts);
        return capturedCdp;
      }
    });

    const attached = await bridgeMgr.attachPage({
      id: 'page-w4d-1',
      url: 'http://127.0.0.1:43210/index.html',
      title: 'Antigravity (SSH: dev)',
      webSocketDebuggerUrl: wsServer.wsUrl
    });
    assert.equal(attached.ok, true);
    assert.equal(bridgeMgr.getActiveCount(), 1);

    const sessionFetch = bridgeMgr.getCdpSessionFetch('http://127.0.0.1:43210');
    assert.equal(typeof sessionFetch, 'function');

    const ac = new AbortController();
    const hungFetch = sessionFetch('http://127.0.0.1:43210/exa.language_server_pb.LanguageServerService/GetUserStatus', {
      method: 'POST',
      body: '{}',
      signal: ac.signal
    });

    const tClose = Date.now();
    bridgeMgr.closeAll();
    await assert.rejects(hungFetch, /CDP (bridge|connection) closed/);
    assert.ok(Date.now() - tClose < 1000, 'bridgeMgr.closeAll() 必须立即释放挂起的 sessionFetch');
    assert.equal(bridgeMgr.getActiveCount(), 0);
    assert.equal(capturedCdp.getPendingCount(), 0);
    assert.equal(capturedCdp.isClosed(), true);
  } finally {
    await wsServer.close();
  }
});

test('5. meter-cli-monitor.runCliMonitor: 终端宽度与 ANSI 状态行相同帧零重复写入，变化时立即重绘', async () => {
  const writes = [];
  const fakeTty = new Writable({
    write(chunk, _enc, cb) {
      writes.push(chunk.toString('utf8'));
      cb();
    }
  });
  fakeTty.isTTY = true;
  fakeTty.columns = 120;

  let tick = 0;
  const mockScan = () => {
    tick += 1;
    // 第 1~4 帧返回完全相同的会话数据；第 4 帧改变终端宽度；第 5 帧改变 token 数值
    if (tick === 4) {
      fakeTty.columns = 96;
    }
    const usedTokens = tick >= 5 ? 64000 : 32000;
    return {
      ok: true,
      agCliDir: '/tmp/cli',
      sessionCount: 1,
      activeSessionCount: 1,
      staleSessionCount: 0,
      scannedAt: '2026-12-21T00:00:00.000Z',
      sessions: [
        {
          sessionId: 'cccccccc-0000-0000-0000-000000000003',
          shortId: 'cccccccc',
          model: 'gemini-4-hydrogen',
          modelLabel: 'Gemini 4 Hydrogen',
          contextUsedTokens: usedTokens,
          contextLimitTokens: 200000,
          contextPercent: Number(((usedTokens / 200000) * 100).toFixed(1)),
          sessionTotalTokens: usedTokens,
          requestCount: tick >= 5 ? 2 : 1,
          status: 'active'
        }
      ]
    };
  };

  const ac = new AbortController();
  const res = await cliMonitor.runCliMonitor({
    compact: true,
    intervalMs: 250,
    maxIterations: 5,
    handleSignals: false,
    signal: ac.signal,
    stdout: fakeTty,
    scanSessions: mockScan
  });

  assert.equal(res.ok, true);
  assert.equal(res.iterations, 5);
  assert.equal(res.writtenFrames, 3, '第 1 帧首绘 + 第 4 帧宽度变化重绘 + 第 5 帧数据变化重绘，共 3 帧');
  assert.equal(res.skippedWrites, 2, '第 2、3 帧完全一致必须零写入跳过');
  // writes 包含 3 帧 ANSI 输出 + 退出时 1 个收尾换行
  assert.equal(writes.length, 4);
  assert.ok(writes[0].includes('\x1b]0;') && writes[0].includes('32.0K/200.0K'));
  assert.equal(writes[1], writes[0], '宽度变化时应重绘当前状态行');
  assert.ok(writes[2].includes('64.0K/200.0K'), '数据变化时应立即刷新');
  assert.equal(writes[3], '\n');
});

test('6. meter-mcp.handleMcpJsonRpcMessage: 畸形报文、缺失字段、未知方法与超深/超大/循环入参零崩溃安全错误返回', async () => {
  // 6.1 缺失 method / 非字符串 method / 空白 method / 含控制字符 method -> -32600
  for (const badReq of [
    null,
    'not-an-object',
    { jsonrpc: '1.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', id: 1 },
    { jsonrpc: '2.0', id: 2, method: 12345 },
    { jsonrpc: '2.0', id: 3, method: '   ' },
    { jsonrpc: '2.0', id: 4, method: 'ping\x00evil' },
    { jsonrpc: '2.0', id: { bad: true }, method: 'ping' },
    { jsonrpc: '2.0', id: NaN, method: 'ping' },
    { jsonrpc: '2.0', id: 'x'.repeat(600), method: 'ping' },
    []
  ]) {
    const resp = await mcp.handleMcpJsonRpcMessage(badReq);
    assert.equal(resp?.error?.code, -32600, `畸形请求应返回 -32600: ${JSON.stringify(badReq)}`);
  }

  // 6.2 嵌套 batch -> 内部元素返回 -32600
  const nestedBatchResp = await mcp.handleMcpJsonRpcMessage([[{ jsonrpc: '2.0', id: 1, method: 'ping' }]]);
  assert.ok(Array.isArray(nestedBatchResp));
  assert.equal(nestedBatchResp[0]?.error?.code, -32600);

  // 6.3 未知方法名 -> -32601；未知工具名 -> -32601
  const unknownMethod = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 'u1', method: 'nonexistent/method' });
  assert.equal(unknownMethod.error.code, -32601);
  assert.equal(unknownMethod.id, 'u1');

  const unknownTool = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 'u2',
    method: 'tools/call',
    params: { name: 'does_not_exist', arguments: {} }
  });
  assert.equal(unknownTool.error.code, -32601);

  // 6.4 原始类型 params / 超深嵌套 / 超大载荷 / 循环引用 -> -32602 且绝不抛未捕获异常
  const badParamsPrimitive = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 'p1',
    method: 'tools/call',
    params: 'bad'
  });
  assert.equal(badParamsPrimitive.error.code, -32602);

  let deepObj = { leaf: true };
  for (let i = 0; i < 30; i++) deepObj = { next: deepObj };
  const deepResp = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 'p2',
    method: 'tools/call',
    params: { name: 'get_accounts_quota', arguments: deepObj }
  });
  assert.equal(deepResp.error.code, -32602);
  assert.match(deepResp.error.message, /depth_exceeded/);

  const hugeResp = await mcp.handleMcpJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 'p3',
      method: 'tools/call',
      params: { name: 'get_accounts_quota', arguments: { blob: 'A'.repeat(4096) } }
    },
    { maxParamsBytes: 1024 }
  );
  assert.equal(hugeResp.error.code, -32602);
  assert.match(hugeResp.error.message, /size_exceeded/);

  const cyclic = { name: 'get_accounts_quota', arguments: {} };
  cyclic.arguments.self = cyclic.arguments;
  const cyclicResp = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 'p4',
    method: 'tools/call',
    params: cyclic
  });
  assert.equal(cyclicResp.error.code, -32602);
  assert.match(cyclicResp.error.message, /circular_reference/);

  // 6.5 恶意 Proxy 抛出同步异常 -> 捕获返回 -32603，进程零崩溃
  const hostileProxy = new Proxy({}, {
    get() {
      throw new Error('hostile_getter_boom');
    }
  });
  const proxyResp = await mcp.handleMcpJsonRpcMessage(hostileProxy);
  assert.equal(proxyResp.error.code, -32603);
});

test('7. meter-mcp.createMcpStdioTransport: 超大 Content-Length 与超长 NDJSON 帧安全拒绝并自动恢复后续帧同步', async () => {
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const transport = mcp.createMcpStdioTransport({
    input,
    output,
    maxFrameBytes: 512,
    accountsState: { accounts: [] }
  });

  try {
    // 7.1 发送一个超出 maxFrameBytes (512) 的 Content-Length 帧（分两片发），紧跟一个合法 ping 帧
    const bigBody = JSON.stringify({ jsonrpc: '2.0', id: 'big-cl', method: 'ping', params: { pad: 'X'.repeat(700) } });
    const bigLen = Buffer.byteLength(bigBody, 'utf8');
    const validPing = JSON.stringify({ jsonrpc: '2.0', id: 'ok-cl', method: 'ping' });
    const validClFrame = `Content-Length: ${Buffer.byteLength(validPing, 'utf8')}\r\n\r\n${validPing}`;

    input.write(`Content-Length: ${bigLen}\r\n\r\n${bigBody.slice(0, 200)}`);
    input.write(bigBody.slice(200) + validClFrame);
    await transport.flush();

    const clOut = outChunks.join('');
    assert.ok(clOut.includes('Payload exceeds maximum frame size'), '超大 Content-Length 帧应返回超限错误');
    assert.ok(clOut.includes('"id":"ok-cl"') && clOut.includes('"result":{}'), '超大 Content-Length 帧丢弃后必须无缝恢复后续合法帧');

    // 7.2 发送一个超长 NDJSON 行（分片不换行再换行），紧跟一个合法 NDJSON ping
    outChunks.length = 0;
    const oversizedPart1 = '{"jsonrpc":"2.0","id":"big-nd","method":"ping","params":{"pad":"' + 'Y'.repeat(600);
    const oversizedPart2 = 'Y'.repeat(300) + '"}}\n';
    const validNdPing = '{"jsonrpc":"2.0","id":"ok-nd","method":"ping"}\n';

    input.write(oversizedPart1);
    input.write(oversizedPart2 + validNdPing);
    await transport.flush();

    const ndLines = outChunks.join('').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(ndLines.length, 2, '超长 NDJSON 行分片到达时仅应报 1 次超限错，换行后正常处理下一帧');
    assert.equal(ndLines[0].error.code, -32600);
    assert.equal(ndLines[1].id, 'ok-nd');
    assert.deepEqual(ndLines[1].result, {});
  } finally {
    transport.destroy();
    input.end();
  }
});
