'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { Readable } = require('node:stream');

const {
  rewriteFetchAvailableModelsPayload,
  openUpstreamProxySocket,
  createTunneledRequestAgent,
  createCloudCodeContextProxy
} = require('../lib/cloudcode-proxy');
const {
  events,
  generate
} = require('../lib/custom-generation');
const {
  createModels,
  readConfig,
  saveConfig,
  writeConfig,
  saveQuickEffort,
  panelConfig,
  invalidateConfigCache
} = require('../lib/custom-models');

function splitBufferByStep(buf, stepBytes) {
  const out = [];
  for (let i = 0; i < buf.length; i += stepBytes) {
    out.push(buf.subarray(i, Math.min(buf.length, i + stepBytes)));
  }
  return out;
}

test('SSE events() uses StringDecoder to preserve 3-byte CJK, 4-byte Emoji and split CRLF across 1-byte TCP chunks', async () => {
  const richText = '深度推理链：上下文窗口覆写 🚀🔥🧠✨👨‍💻 代码块 `const x = "你好世界";`';
  const sseFrames = [
    `data: ${JSON.stringify({ type: 'content_block_delta', delta: { thinking: '先分析多字节边界 🧪🎯' } })}\r\n\r\n`,
    ': keep-alive comment\r\n\r\n',
    `data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: richText } })}\r\n\r\n`,
    `data: ${JSON.stringify({ type: 'message_stop' })}\r\n\r\n`,
    'data: [DONE]\r\n\r\n'
  ].join('');

  const rawBuf = Buffer.from(sseFrames, 'utf8');
  for (const step of [1, 2, 3, 5, 7]) {
    const stream = Readable.from(splitBufferByStep(rawBuf, step));
    stream.headers = { 'content-type': 'text/event-stream; charset=utf-8' };
    const parsed = [];
    for await (const evt of events(stream)) {
      parsed.push(evt);
    }
    assert.equal(parsed.length, 4, `step=${step} should yield 3 JSON frames + done`);
    assert.equal(parsed[0].delta.thinking, '先分析多字节边界 🧪🎯');
    assert.equal(parsed[1].delta.text, richText);
    assert.equal(parsed[1].delta.text.includes('\uFFFD'), false, `step=${step} must never emit U+FFFD`);
    assert.equal(parsed[2].type, 'message_stop');
    assert.deepEqual(parsed[3], { done: true });
  }

  // Non-SSE JSON response split mid-UTF8 across 2-byte chunks
  const jsonBuf = Buffer.from(JSON.stringify({
    choices: [{ message: { content: richText }, finish_reason: 'stop' }]
  }), 'utf8');
  const jsonStream = Readable.from(splitBufferByStep(jsonBuf, 2));
  jsonStream.headers = { 'content-type': 'application/json' };
  const nonSseOut = [];
  for await (const item of events(jsonStream)) {
    nonSseOut.push(item);
  }
  assert.equal(nonSseOut.length, 1);
  assert.equal(nonSseOut[0].choices[0].message.content, richText);
  assert.equal(nonSseOut[0].choices[0].message.content.includes('\uFFFD'), false);
});

test('End-to-end proxy streaming across Chat/Responses/Claude preserves split UTF-8 multibyte chunks and large tool arguments', async (t) => {
  const expectedThought = '思考过程：检查跨分片中文与 Emoji 🚀🧠✨ 边界安全性。';
  const expectedAnswer = '结论：流式 UTF-8 解码完整无乱码 🎯🔥👨‍💻！';
  const largeToolCode = Array.from({ length: 120 }, (_, idx) => `const line_${idx} = "中文行_${idx}_🚀";`).join('\n');

  for (const protocol of ['chat', 'responses', 'claude']) {
    const upstreamSrv = http.createServer(async (req, res) => {
      for await (const _ of req) { /* drain */ }
      if (req.url.startsWith('/v1internal:')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: {} }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache'
      });
      res.socket?.setNoDelay(true);

      let ssePayload = '';
      if (protocol === 'chat') {
        ssePayload += `data: ${JSON.stringify({ model: 'deepseek-chat-test', choices: [{ delta: { reasoning_content: expectedThought } }] })}\r\n\r\n`;
        ssePayload += `data: ${JSON.stringify({ choices: [{ delta: { content: expectedAnswer } }] })}\r\n\r\n`;
        const argJson = JSON.stringify({ code: largeToolCode });
        ssePayload += `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'write_snippet', arguments: '' } }] } }] })}\r\n\r\n`;
        for (let i = 0; i < argJson.length; i += 37) {
          ssePayload += `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: argJson.slice(i, i + 37) } }] } }] })}\r\n\r\n`;
        }
        ssePayload += `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 50 } })}\r\n\r\n`;
        ssePayload += 'data: [DONE]\r\n\r\n';
      } else if (protocol === 'responses') {
        ssePayload += `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: expectedAnswer })}\r\n\r\n`;
        ssePayload += `data: ${JSON.stringify({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_r1', name: 'write_snippet', arguments: JSON.stringify({ code: largeToolCode }) } })}\r\n\r\n`;
        ssePayload += `data: ${JSON.stringify({ type: 'response.completed', response: { model: 'gpt-responses-test', usage: { input_tokens: 30, output_tokens: 50 } } })}\r\n\r\n`;
      } else {
        ssePayload += `data: ${JSON.stringify({ type: 'content_block_delta', delta: { thinking: expectedThought } })}\r\n\r\n`;
        ssePayload += `data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: expectedAnswer } })}\r\n\r\n`;
        const argJson = JSON.stringify({ code: largeToolCode });
        ssePayload += `data: ${JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'write_snippet' } })}\r\n\r\n`;
        for (let i = 0; i < argJson.length; i += 41) {
          ssePayload += `data: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { partial_json: argJson.slice(i, i + 41) } })}\r\n\r\n`;
        }
        ssePayload += `data: ${JSON.stringify({ type: 'message_stop', usage: { input_tokens: 30, output_tokens: 50 } })}\r\n\r\n`;
      }

      // Intentionally slice raw UTF-8 bytes every 5 bytes so multi-byte CJK/Emoji and CRLF are cut mid-sequence
      const rawBytes = Buffer.from(ssePayload, 'utf8');
      for (const piece of splitBufferByStep(rawBytes, 5)) {
        res.write(piece);
      }
      res.end();
    });

    upstreamSrv.listen(0, '127.0.0.1');
    await once(upstreamSrv, 'listening');
    const base = `http://127.0.0.1:${upstreamSrv.address().port}`;
    const proxy = createCloudCodeContextProxy({
      allowLoopbackUpstreamForTest: true,
      upstreamUrl: base,
      customModels: {
        enabled: true,
        providers: [{
          id: `prov_${protocol}`,
          protocol,
          baseUrl: `${base}/v1`,
          apiKey: 'sk-test-key',
          models: [{ id: 'utf8-model', slot: 1601, tools: true }]
        }]
      }
    });

    try {
      const st = await proxy.applyConfig({ enabled: true, overrides: {}, syncLs: false, skipProbe: true });
      const resp = await fetch(`${st.localUrl}/v1internal:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: 2601,
          request: { contents: [{ role: 'user', parts: [{ text: 'run test' }] }] }
        })
      });
      assert.equal(resp.status, 200);
      const rawOut = await resp.text();
      assert.equal(rawOut.includes('\uFFFD'), false, `${protocol} output must contain zero U+FFFD replacement chars`);

      const outFrames = rawOut
        .split(/\r?\n\r?\n/)
        .filter((f) => f.startsWith('data: '))
        .map((f) => JSON.parse(f.slice(6)));

      let joinedThought = '';
      let joinedText = '';
      let capturedToolCall = null;
      for (const frame of outFrames) {
        for (const p of frame.response?.candidates?.[0]?.content?.parts || []) {
          if (p.thought) joinedThought += p.text || '';
          else if (typeof p.text === 'string') joinedText += p.text;
          if (p.functionCall) capturedToolCall = p.functionCall;
        }
      }

      if (protocol !== 'responses') {
        assert.equal(joinedThought, expectedThought);
      }
      assert.equal(joinedText, expectedAnswer);
      assert.ok(capturedToolCall, `${protocol} should reconstruct streamed functionCall`);
      assert.equal(capturedToolCall.name, 'write_snippet');
      assert.equal(capturedToolCall.args.code, largeToolCode);
    } finally {
      await proxy.stop({ restoreUpstream: false });
      upstreamSrv.closeAllConnections?.();
      await new Promise((r) => upstreamSrv.close(r));
    }
  }

  // Non-streaming codex mode coalesces streamed thought & text deltas without O(N^2) concat
  const codexSrv = http.createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { thinking: '第一段思考，' } })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { thinking: '第二段思考 🚀' } })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: '代码片段 A + ' } })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: '代码片段 B ✨' } })}\n\n`);
    res.end(`data: ${JSON.stringify({ type: 'message_stop', usage: { input_tokens: 10, output_tokens: 8 } })}\n\n`);
  });
  codexSrv.listen(0, '127.0.0.1');
  await once(codexSrv, 'listening');
  t.after(() => { codexSrv.closeAllConnections?.(); codexSrv.close(); });

  const capturedChunks = [];
  const mockRes = {
    headersSent: false,
    writableEnded: false,
    writeHead() { this.headersSent = true; },
    write(c) { capturedChunks.push(String(c)); return true; },
    end(c) { if (c) capturedChunks.push(String(c)); this.writableEnded = true; }
  };
  await generate(
    {
      id: 'claude-codex-coalesce',
      protocol: 'claude',
      codex: true,
      url: new URL(`http://127.0.0.1:${codexSrv.address().port}/v1/messages`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
    false,
    mockRes,
    async () => false
  );
  const nonStreamJson = JSON.parse(capturedChunks.join(''));
  assert.deepEqual(nonStreamJson.response.candidates[0].content.parts, [
    { text: '第一段思考，第二段思考 🚀', thought: true },
    { text: '代码片段 A + 代码片段 B ✨' }
  ]);
});

test('Client mid-stream abort immediately destroys upstream streams & sockets with zero leak, while normal direct requests reuse keep-alive sockets', async (t) => {
  let customUpstreamCloseResolve;
  const customUpstreamClosed = new Promise((r) => { customUpstreamCloseResolve = r; });
  let nativeUpstreamCloseResolve;
  const nativeUpstreamClosed = new Promise((r) => { nativeUpstreamCloseResolve = r; });
  const activeUpstreamTimers = new Set();
  let directConnections = 0;

  const upstreamSrv = http.createServer((req, res) => {
    req.resume();
    if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'first-token-🚀' } }] })}\n\n`);
      const timer = setInterval(() => {
        if (!res.destroyed) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'tick' } }] })}\n\n`);
        }
      }, 30);
      activeUpstreamTimers.add(timer);
      res.once('close', () => {
        clearInterval(timer);
        activeUpstreamTimers.delete(timer);
        customUpstreamCloseResolve(true);
      });
      return;
    }
    if (req.url.startsWith('/v1internal:streamGenerateContent')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {"candidates":[{"content":{"parts":[{"text":"native-chunk-1"}]}}]}\n\n');
      const timer = setInterval(() => {
        if (!res.destroyed) res.write('data: {"candidates":[]}\n\n');
      }, 30);
      activeUpstreamTimers.add(timer);
      res.once('close', () => {
        clearInterval(timer);
        activeUpstreamTimers.delete(timer);
        nativeUpstreamCloseResolve(true);
      });
      return;
    }
    if (req.url === '/v1internal:ping') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      return;
    }
    if (req.url === '/v1internal:fetchAvailableModels') {
      // Simulate stalled upstream models endpoint to verify requestTimeoutMs 504 & socket cleanup
      return;
    }
    res.writeHead(404);
    res.end();
  });
  upstreamSrv.on('connection', () => { directConnections += 1; });
  upstreamSrv.listen(0, '127.0.0.1');
  await once(upstreamSrv, 'listening');

  const base = `http://127.0.0.1:${upstreamSrv.address().port}`;
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    requestTimeoutMs: 120,
    customModels: {
      enabled: true,
      providers: [{
        id: 'abort_prov',
        protocol: 'chat',
        baseUrl: `${base}/v1`,
        apiKey: 'sk-abort',
        models: [{ id: 'abort-model', slot: 1605 }]
      }]
    }
  });

  t.after(async () => {
    for (const timer of activeUpstreamTimers) clearInterval(timer);
    await proxy.stop({ restoreUpstream: false });
    upstreamSrv.closeAllConnections?.();
    await new Promise((r) => upstreamSrv.close(r));
  });

  const st = await proxy.applyConfig({ enabled: true, overrides: {}, syncLs: false, skipProbe: true });

  // 1. Direct upstream connection reuse via Keep-Alive pool
  directConnections = 0;
  for (let i = 0; i < 3; i++) {
    const pingRes = await fetch(`${st.localUrl}/v1internal:ping`, { method: 'POST', body: '{}' });
    assert.equal(pingRes.status, 200);
    await pingRes.text();
  }
  assert.equal(directConnections, 1, 'sequential direct upstream requests should reuse 1 keep-alive TCP connection');

  // 2. Client aborts custom external model SSE stream mid-flight -> upstream socket destroyed immediately
  await new Promise((resolve, reject) => {
    const clientReq = http.request(`${st.localUrl}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, (clientRes) => {
      clientRes.once('data', (chunk) => {
        assert.ok(chunk.toString('utf8').includes('first-token-🚀'));
        clientReq.destroy();
        resolve();
      });
    });
    clientReq.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    clientReq.end(JSON.stringify({
      modelId: 2605,
      request: { contents: [{ role: 'user', parts: [{ text: 'stream and cancel' }] }] }
    }));
  });

  const customClosedFast = await Promise.race([
    customUpstreamClosed,
    new Promise((r) => setTimeout(() => r(false), 600))
  ]);
  assert.equal(customClosedFast, true, 'custom model upstream request stream must be destroyed immediately when client disconnects');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(proxy.getStatus().customModels[0].lastAttempt.state, 'cancelled');

  // 3. Client aborts native passthrough SSE stream after sending POST body -> upstream socket destroyed immediately
  await new Promise((resolve, reject) => {
    const clientReq = http.request(`${st.localUrl}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, (clientRes) => {
      clientRes.once('data', (chunk) => {
        assert.ok(chunk.toString('utf8').includes('native-chunk-1'));
        clientReq.destroy();
        resolve();
      });
    });
    clientReq.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    clientReq.end(JSON.stringify({
      model: 'NATIVE_PASSTHROUGH',
      request: { contents: [{ role: 'user', parts: [{ text: 'stream native and cancel' }] }] }
    }));
  });

  const nativeClosedFast = await Promise.race([
    nativeUpstreamClosed,
    new Promise((r) => setTimeout(() => r(false), 600))
  ]);
  assert.equal(nativeClosedFast, true, 'native CloudCode upstream stream must be destroyed immediately on client disconnect');
  assert.equal(activeUpstreamTimers.size, 0, 'all upstream streaming timers must be cleaned up');

  // 4. Stalled fetchAvailableModels triggers 504 timeout cleanly without double-counting transient failures
  const timeoutResp = await fetch(`${st.localUrl}/v1internal:fetchAvailableModels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(timeoutResp.status, 504);
  const timeoutBody = await timeoutResp.json();
  assert.equal(timeoutBody.errorCode, 'timeout');
  assert.equal(proxy.getStatus().enabled, true, 'single timeout must not double-count into auto-disable threshold (2)');

  // 5. TLS handshake timeout over CONNECT tunnel releases both client/server tunnel sockets idempotently
  const acceptedTargetSockets = new Set();
  const stalledTlsTarget = net.createServer((sock) => {
    acceptedTargetSockets.add(sock);
    sock.resume();
    sock.once('close', () => acceptedTargetSockets.delete(sock));
    sock.once('end', () => sock.destroy());
    // Accept TCP but never send TLS ServerHello
    sock.on('error', () => { });
  });
  await new Promise((r) => stalledTlsTarget.listen(0, '127.0.0.1', r));
  const tunnelSockets = new Set();
  const connectProxy = http.createServer((_req, res) => { res.writeHead(405); res.end(); });
  connectProxy.on('connect', (_req, clientSock) => {
    tunnelSockets.add(clientSock);
    clientSock.once('close', () => tunnelSockets.delete(clientSock));
    const targetSock = net.connect(stalledTlsTarget.address().port, '127.0.0.1', () => {
      tunnelSockets.add(targetSock);
      targetSock.once('close', () => {
        tunnelSockets.delete(targetSock);
        if (!clientSock.destroyed) { try { clientSock.destroy(); } catch { } }
      });
      clientSock.once('close', () => {
        if (!targetSock.destroyed) { try { targetSock.destroy(); } catch { } }
      });
      clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      targetSock.pipe(clientSock);
      clientSock.pipe(targetSock);
    });
    targetSock.on('error', () => { try { clientSock.destroy(); } catch { } });
    clientSock.on('error', () => { try { targetSock.destroy(); } catch { } });
  });
  await new Promise((r) => connectProxy.listen(0, '127.0.0.1', r));

  try {
    await assert.rejects(
      openUpstreamProxySocket(new URL('https://stalled-tls.invalid:443/v1internal:fetchAvailableModels'), {
        proxyUrl: `http://127.0.0.1:${connectProxy.address().port}`,
        noProxy: '',
        handshakeTimeoutMs: 90
      }),
      /TLS handshake timeout/
    );
    for (let i = 0; i < 20 && (tunnelSockets.size > 0 || acceptedTargetSockets.size > 0); i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(tunnelSockets.size, 0, 'TLS handshake timeout must destroy tunneled sockets completely');
  } finally {
    for (const s of tunnelSockets) { try { s.destroy(); } catch { } }
    for (const s of acceptedTargetSockets) { try { s.destroy(); } catch { } }
    await new Promise((r) => connectProxy.close(r));
    await new Promise((r) => stalledTlsTarget.close(r));
  }

  // 6. Unconsumed one-shot tunneled agent destroy() releases underlying socket
  let rawDestroyed = false;
  const mockRawSock = { destroyed: false, destroy() { this.destroyed = true; rawDestroyed = true; } };
  const unusedTunnelAgent = createTunneledRequestAgent(http, mockRawSock);
  unusedTunnelAgent.destroy();
  assert.equal(rawDestroyed, true, 'destroying an unconsumed tunnelAgent must destroy its underlying tunneledSocket');
});

test('custom-models readConfig stat cache hits, clone safety, multi-path isolation, write invalidation and illegal field defense', (t) => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-cache-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-cache-b-'));
  t.after(() => {
    invalidateConfigCache(null);
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  });

  const fileA = path.join(dirA, 'models.json');
  const fileB = path.join(dirB, 'models.json');
  const fileMissing = path.join(dirA, 'nonexistent.json');

  assert.deepEqual(readConfig(fileMissing), {});

  saveConfig({
    enabled: true,
    providers: [{
      id: 'alpha',
      protocol: 'chat',
      baseUrl: 'https://alpha.example/v1',
      apiKey: 'sk-alpha-1',
      models: [{ id: 'alpha-m1', slot: 1610, effort: 'high' }]
    }]
  }, fileA);

  saveConfig({
    enabled: false,
    providers: [{
      id: 'beta',
      protocol: 'responses',
      baseUrl: 'https://beta.example/v1',
      apiKey: 'sk-beta-1',
      models: [{ id: 'beta-m1', slot: 1620, effort: 'low' }]
    }]
  }, fileB);

  // Count fs.readFileSync invocations on fileA & fileB
  const origReadFileSync = fs.readFileSync;
  const diskReads = { a: 0, b: 0 };
  fs.readFileSync = function (targetPath, ...rest) {
    const resolved = typeof targetPath === 'string' ? path.resolve(targetPath) : '';
    if (resolved === path.resolve(fileA)) diskReads.a += 1;
    if (resolved === path.resolve(fileB)) diskReads.b += 1;
    return origReadFileSync.call(this, targetPath, ...rest);
  };
  t.after(() => { fs.readFileSync = origReadFileSync; });

  // First read after saveConfig invalidation populates stat cache (1 disk read each)
  const a1 = readConfig(fileA);
  const b1 = readConfig(fileB);
  assert.equal(diskReads.a, 1);
  assert.equal(diskReads.b, 1);
  assert.equal(a1.providers[0].apiKey, 'sk-alpha-1');
  assert.equal(b1.providers[0].apiKey, 'sk-beta-1');

  // Mutate returned clone in-memory -> cached snapshot and other path must remain isolated
  a1.enabled = false;
  a1.providers[0].apiKey = 'polluted-in-memory';
  a1.providers[0].models[0].effort = 'none';
  a1.providers.push({ id: 'injected' });

  for (let i = 0; i < 6; i++) {
    const aCached = readConfig(fileA);
    const bCached = readConfig(fileB);
    assert.equal(aCached.enabled, true);
    assert.equal(aCached.providers.length, 1);
    assert.equal(aCached.providers[0].apiKey, 'sk-alpha-1');
    assert.equal(aCached.providers[0].models[0].effort, 'high');
    assert.equal(bCached.enabled, false);
    assert.equal(bCached.providers[0].apiKey, 'sk-beta-1');
  }
  assert.equal(diskReads.a, 1, 'repeated readConfig(fileA) with unchanged (mtimeMs, size) must hit memory cache');
  assert.equal(diskReads.b, 1, 'repeated readConfig(fileB) with unchanged (mtimeMs, size) must hit memory cache');

  // saveQuickEffort (via saveConfig -> writeConfig) immediately invalidates fileA without invalidating fileB
  saveQuickEffort(1610, 'low', fileA);
  const aAfterQuick = readConfig(fileA);
  const bStillCached = readConfig(fileB);
  assert.equal(aAfterQuick.providers[0].models[0].effort, 'low');
  assert.equal(diskReads.a, 2, 'saveQuickEffort/saveConfig must invalidate cache so next read loads fresh disk state');
  assert.equal(diskReads.b, 1, 'updating fileA must not invalidate isolated fileB cache');
  assert.equal(bStillCached.providers[0].id, 'beta');

  // Direct writeConfig also invalidates immediately even when byte length is identical within same millisecond
  const directNext = readConfig(fileA);
  directNext.providers[0].apiKey = 'sk-alpha-2'; // exact same byte length as 'sk-alpha-1'
  writeConfig(directNext, fileA);
  const aAfterWriteConfig = readConfig(fileA);
  assert.equal(aAfterWriteConfig.providers[0].apiKey, 'sk-alpha-2');
  assert.equal(diskReads.a, 3, 'writeConfig must immediately invalidate cache even for identical file byte size');

  // Defensive hardening against prototype pollution & malformed fields
  const protoFile = path.join(dirA, 'proto.json');
  fs.writeFileSync(
    protoFile,
    '{"enabled":true,"__proto":{"ok":1},"__proto__":{"pollutedFlag":true},"providers":[]}\n',
    { mode: 0o600 }
  );
  const cleanProto = readConfig(protoFile);
  assert.equal(({}).pollutedFlag, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(cleanProto, '__proto__'), false);

  const arrayRootFile = path.join(dirA, 'bad-root.json');
  fs.writeFileSync(arrayRootFile, '[1,2,3]\n', { mode: 0o600 });
  assert.throws(() => readConfig(arrayRootFile), /Invalid model settings/);

  assert.deepEqual(panelConfig(null), {
    enabled: false,
    subagentRouting: { mode: 'default', targetModelId: '', slotOverrides: {} },
    providers: []
  });
  assert.deepEqual(panelConfig({ enabled: 'yes', providers: [null, { id: 'x', protocol: 'chat', models: 'bad' }] }).providers[0].models, []);

  assert.throws(() => createModels(null), /Invalid model settings/);
  assert.throws(() => createModels({ providers: 'not-array' }), /Invalid provider/);
  assert.throws(() => createModels({
    providers: [{ id: 'p', protocol: 'chat', baseUrl: 123, apiKey: 'k', models: [] }]
  }), /Invalid provider/);
  assert.throws(() => createModels({
    providers: [{
      id: 'p',
      protocol: 'chat',
      baseUrl: 'https://example.org/v1',
      apiKey: 'k',
      models: [{ id: 'm', slot: 1600, effort: 'invalid_level' }]
    }]
  }), /Invalid thinking levels/);
  assert.throws(() => createModels({
    providers: [{
      id: 'p',
      protocol: 'chat',
      baseUrl: 'https://example.org/v1',
      apiKey: 'k',
      models: [{ id: 'm', slot: 1600, thinking: 'yes' }]
    }]
  }), /Invalid thinking option/);
  assert.throws(() => saveConfig({ enabled: true, providers: 'bad' }, fileA), /Invalid model settings/);
});

test('rewriteFetchAvailableModelsPayload & custom.rewrite hot-path short-circuits and SHA-1 cache preserve 1M context rules', () => {
  // 1. Short-circuit when overrides are empty or payload lacks "models"
  const nonModelsText = '{"experimentFlags":[{"key":"other","val":1}]}';
  assert.deepEqual(rewriteFetchAvailableModelsPayload(nonModelsText, { '*': 'dynamic' }), {
    modified: false,
    text: nonModelsText
  });
  // When overrides are empty, even non-JSON text returns untouched immediately without JSON.parse
  const unparsedSentinel = '{not-json-but-no-overrides';
  assert.deepEqual(rewriteFetchAvailableModelsPayload(unparsedSentinel, {}), {
    modified: false,
    text: unparsedSentinel
  });

  // 2. Full 1M experiment contract (sharedModelExperiments + checkpoint-variant + ignoreExperimentNames + small model skip)
  const samplePayload = JSON.stringify({
    sharedModelExperiments: {
      exp_group_1: {
        experiments: {
          'checkpoint-variant': { stringValue: 'v2' },
          CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
            stringValue: JSON.stringify({ strategy: 'sliding', max_token_limit: '200000', maxTokens: 200000 })
          }
        }
      }
    },
    models: {
      'claude-sonnet-5-5-medium': {
        model: 'claude-sonnet-5-5-medium',
        maxTokens: 1000000,
        maxOutputTokens: 128000,
        modelExperimentIds: ['exp_group_1'],
        ignoreExperimentNames: [
          'CASCADE_USE_EXPERIMENT_CHECKPOINTER',
          'CASCADE_USE_EXPERIMENT_CHECKPOINTER/v2',
          'KEEP_OTHER_EXPERIMENT'
        ]
      },
      tab_small: {
        model: 'tab_small',
        maxTokens: 16384,
        maxOutputTokens: 4096
      }
    }
  });

  const origJsonParse = JSON.parse;
  let parseCount = 0;
  JSON.parse = function (...args) {
    parseCount += 1;
    return origJsonParse.apply(this, args);
  };
  let coldRes;
  let warmRes;
  let pctRes;
  try {
    coldRes = rewriteFetchAvailableModelsPayload(samplePayload, { '*': 'dynamic' });
    const parsesAfterCold = parseCount;
    assert.ok(parsesAfterCold >= 1, 'cold rewrite must parse JSON payload');

    // Warm call with identical payload and equivalent overrides hits SHA-1 + length cache with 0 JSON.parse calls
    warmRes = rewriteFetchAvailableModelsPayload(samplePayload, { '*': 'auto' });
    assert.equal(parseCount, parsesAfterCold, 'warm cache hit with canonicalized identical rule must perform 0 JSON.parse');

    // Different override rule ('50%') must miss cache and compute distinct limit
    pctRes = rewriteFetchAvailableModelsPayload(samplePayload, { '*': '50%' });
    assert.ok(parseCount > parsesAfterCold, 'distinct override rule must not collide with cached dynamic result');
  } finally {
    JSON.parse = origJsonParse;
  }

  assert.equal(coldRes.modified, true);
  assert.equal(warmRes.modified, true);
  assert.equal(warmRes.text, coldRes.text);

  const parsedDynamic = JSON.parse(coldRes.text);
  assert.equal(parsedDynamic.models.tab_small.modelExperiments, undefined, 'small <32K ceiling model must remain untouched');
  const sonnetExp = parsedDynamic.models['claude-sonnet-5-5-medium'].modelExperiments.experiments;
  const baseCk = JSON.parse(sonnetExp.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue);
  const variantCk = JSON.parse(sonnetExp['CASCADE_USE_EXPERIMENT_CHECKPOINTER/v2'].stringValue);
  assert.equal(baseCk.max_token_limit, '872000');
  assert.equal(baseCk.strategy, 'sliding');
  assert.equal(baseCk.maxTokens, undefined);
  assert.equal(variantCk.max_token_limit, '872000');
  assert.deepEqual(parsedDynamic.models['claude-sonnet-5-5-medium'].ignoreExperimentNames, ['KEEP_OTHER_EXPERIMENT']);

  const parsedPct = JSON.parse(pctRes.text);
  const pctCk = JSON.parse(
    parsedPct.models['claude-sonnet-5-5-medium'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue
  );
  assert.equal(pctCk.max_token_limit, '436000');

  // 3. custom.rewrite fast substring short-circuit when listExperiments payload lacks orchestrator-model-roles
  const cm = createModels({
    enabled: true,
    providers: [{
      id: 'fast_roles',
      protocol: 'responses',
      baseUrl: 'https://example.org/v1',
      apiKey: 'sk-roles',
      models: [{ id: 'orch', slot: 1633, roles: ['orchestrator'] }]
    }]
  });
  const withRoles = cm.rewrite(JSON.stringify({
    flags: [{ name: 'orchestrator-model-roles', stringValue: '{"orchestrators":["native"],"executors":[]}' }]
  }), true);
  assert.equal(cm.status()[0].rolesReady, true);
  assert.notEqual(withRoles, '');

  let roleShortCircuitParses = 0;
  JSON.parse = function (...args) {
    roleShortCircuitParses += 1;
    return origJsonParse.apply(this, args);
  };
  try {
    const noRoleFlags = '{"flags":[{"name":"unrelated-mendel-flag","boolValue":true}]}';
    assert.equal(cm.rewrite(noRoleFlags, true), noRoleFlags);
    assert.equal(roleShortCircuitParses, 0, 'listExperiments without orchestrator-model-roles should short-circuit before JSON.parse');
    assert.equal(cm.status()[0].rolesReady, false);
  } finally {
    JSON.parse = origJsonParse;
  }
});
