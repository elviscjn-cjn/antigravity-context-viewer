'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { once } = require('node:events');

const {
  CHECKPOINTER_KEY,
  MAX_DECOMPRESSED_INTERCEPT_BYTES,
  BROTLI_FAST_QUALITY,
  decodeContentBuffer,
  encodeContentBuffer,
  isLoopbackProxySelfTarget,
  createCloudCodeContextProxy
} = require('../lib/cloudcode-proxy');
const { payload } = require('../lib/custom-generation');

function buildCustomModelsConfig(baseUrl, protocol = 'chat') {
  return {
    enabled: true,
    providers: [
      {
        id: 'prov_demo',
        name: 'Demo Provider',
        protocol,
        baseUrl,
        apiKey: 'sk-test-demo-key',
        enabled: true,
        models: [
          {
            id: 'demo-model',
            label: 'Demo Model',
            slot: 1605,
            enabled: true
          }
        ]
      }
    ]
  };
}

test('R20-01a: decodeContentBuffer enforces maxOutputLength across gzip/deflate/br and proxy safely passes through bombs', async (t) => {
  assert.equal(MAX_DECOMPRESSED_INTERCEPT_BYTES, 32 * 1024 * 1024);

  const oversizedPlain = Buffer.alloc(128 * 1024, 0x41);
  const gzipBomb = zlib.gzipSync(oversizedPlain);
  const deflateBomb = zlib.deflateSync(oversizedPlain);
  const brBomb = zlib.brotliCompressSync(oversizedPlain, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
  });

  for (const [encoding, compressed] of [
    ['gzip', gzipBomb],
    ['x-gzip', gzipBomb],
    ['deflate', deflateBomb],
    ['br', brBomb]
  ]) {
    assert.throws(
      () => decodeContentBuffer(compressed, encoding, 4096),
      (err) => err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError),
      `${encoding} bomb should fail when decompressed size exceeds limit`
    );
    const okDecoded = decodeContentBuffer(compressed, encoding, 256 * 1024);
    assert.equal(okDecoded.length, oversizedPlain.length);
  }

  const bombJson = JSON.stringify({
    models: {
      'MODEL_BOMB': {
        model: 'MODEL_BOMB',
        displayName: 'Bomb Model',
        description: 'x'.repeat(64 * 1024)
      }
    }
  });
  const bombCompressed = zlib.gzipSync(Buffer.from(bombJson, 'utf8'));

  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      'Content-Length': String(bombCompressed.length)
    });
    res.end(bombCompressed);
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl,
    maxDecompressedInterceptBytesForTest: 4096
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    upstream.close();
  });

  const st = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': 512000 },
    syncLs: false,
    skipProbe: true
  });

  const resp = await new Promise((resolve, reject) => {
    const req = http.request(`${st.localUrl}/v1internal:fetchAvailableModels`, { method: 'POST' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end('{}');
  });

  assert.equal(resp.status, 200);
  assert.equal(resp.headers['content-encoding'], 'gzip');
  assert.equal(Buffer.compare(resp.body, bombCompressed), 0);
  assert.equal(proxy.getStatus().rewriteCount, 0);
});

test('R20-01b: encodeContentBuffer uses fast Brotli quality 4 and rewrites br catalog responses accurately', async (t) => {
  assert.equal(BROTLI_FAST_QUALITY, 4);

  const sampleCatalog = {
    models: Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [
        `MODEL_NATIVE_${i}`,
        {
          model: `MODEL_NATIVE_${i}`,
          displayName: `Native Model ${i}`,
          maxTokens: 1000000,
          description: `Catalog entry payload ${i} `.repeat(20)
        }
      ])
    )
  };
  const plainBuf = Buffer.from(JSON.stringify(sampleCatalog), 'utf8');
  const fastEncoded = encodeContentBuffer(plainBuf, 'br');
  const explicitQ4 = zlib.brotliCompressSync(plainBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
  });
  assert.equal(Buffer.compare(fastEncoded, explicitQ4), 0);
  assert.equal(decodeContentBuffer(fastEncoded, 'br').toString('utf8'), plainBuf.toString('utf8'));

  const upstreamBrBody = zlib.brotliCompressSync(plainBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
  });
  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'br',
      'Content-Length': String(upstreamBrBody.length)
    });
    res.end(upstreamBrBody);
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    upstream.close();
  });

  const st = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': 512000 },
    syncLs: false,
    skipProbe: true
  });

  const resp = await new Promise((resolve, reject) => {
    const req = http.request(`${st.localUrl}/v1internal:fetchAvailableModels`, { method: 'POST' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end('{}');
  });

  assert.equal(resp.status, 200);
  assert.equal(resp.headers['content-encoding'], 'br');
  const decoded = JSON.parse(zlib.brotliDecompressSync(resp.body).toString('utf8'));
  const checkpointerRaw = decoded.models.MODEL_NATIVE_0.modelExperiments.experiments[CHECKPOINTER_KEY].stringValue;
  const checkpointer = JSON.parse(checkpointerRaw);
  assert.equal(checkpointer.max_token_limit, '512000');
  assert.equal(proxy.getStatus().rewriteCount, 1);
});

test('R20-01c: disabling context override while custom models remain enabled does not bounce enabled back to true', async (t) => {
  const upstreamHits = [];
  const upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    upstreamHits.push({ url: req.url, raw });
    if (req.url.startsWith('/v1internal:fetchAvailableModels')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        models: {
          MODEL_NATIVE: {
            model: 'MODEL_NATIVE',
            displayName: 'Native Model',
            maxTokens: 1000000
          }
        }
      }));
      return;
    }
    if (req.url.startsWith('/v1/chat/completions')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        model: 'demo-model',
        choices: [{ message: { content: 'custom-ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5 }
      }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const base = `http://127.0.0.1:${upstream.address().port}`;

  const setUrlCalls = [];
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: buildCustomModelsConfig(`${base}/v1`, 'chat'),
    setCloudCodeUrlFn: async (u) => {
      setUrlCalls.push(u);
      return { ok: true };
    }
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    upstream.close();
  });

  const onState = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': 512000 },
    syncLs: true,
    skipProbe: true
  });
  assert.equal(onState.ok, true);
  assert.equal(onState.enabled, true);
  assert.equal(onState.contextOverrideEnabled, true);
  assert.equal(onState.proxyActive, true);
  assert.equal(onState.customModelsEnabled, true);
  assert.equal(onState.running, true);
  assert.equal(onState.languageServerConnected, true);

  const offContextState = await proxy.applyConfig({
    enabled: false,
    syncLs: true,
    skipProbe: true
  });
  assert.equal(offContextState.ok, true);
  assert.equal(offContextState.enabled, false);
  assert.equal(offContextState.contextOverrideEnabled, false);
  assert.equal(offContextState.proxyActive, true);
  assert.equal(offContextState.customModelsEnabled, true);
  assert.equal(offContextState.running, true);
  assert.equal(offContextState.languageServerConnected, true);
  assert.deepEqual(offContextState.overrides, {});

  const polledStatus = proxy.getStatus();
  assert.equal(polledStatus.enabled, false);
  assert.equal(polledStatus.contextOverrideEnabled, false);
  assert.equal(polledStatus.proxyActive, true);
  assert.equal(polledStatus.running, true);
  assert.equal(polledStatus.languageServerConnected, true);

  const catalogResp = await fetch(`${offContextState.localUrl}/v1internal:fetchAvailableModels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  const catalogJson = await catalogResp.json();
  assert.equal(catalogJson.models.MODEL_NATIVE.modelExperiments, undefined);
  const customSlug = Object.keys(catalogJson.models).find((k) => k.startsWith('cv-'));
  assert.ok(customSlug);

  const genResp = await fetch(`${offContextState.localUrl}/v1internal:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: customSlug,
      request: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }
    })
  });
  assert.equal(genResp.status, 200);
  const genText = await genResp.text();
  assert.match(genText, /"text":"custom-ok"/);

  await proxy.ensureLanguageServerBound({ force: true });
  assert.equal(proxy.getStatus().enabled, false);
  assert.equal(proxy.getStatus().contextOverrideEnabled, false);
  assert.equal(proxy.getStatus().proxyActive, true);

  proxy.updateCustomModels({ enabled: false, providers: [] });
  const fullyOffState = await proxy.applyConfig({
    enabled: false,
    syncLs: true,
    skipProbe: true
  });
  assert.equal(fullyOffState.enabled, false);
  assert.equal(fullyOffState.contextOverrideEnabled, false);
  assert.equal(fullyOffState.proxyActive, false);
  assert.equal(fullyOffState.customModelsEnabled, false);
  assert.equal(fullyOffState.running, false);
  assert.equal(fullyOffState.languageServerConnected, false);
  assert.equal(setUrlCalls.at(-1), base);
});

test('R20-01d: custom.route loop guard checks loopback hostname plus port and does not reject remote gateways sharing the same port', async (t) => {
  assert.equal(isLoopbackProxySelfTarget(new URL('http://127.0.0.1:45678/v1/chat/completions'), 45678), true);
  assert.equal(isLoopbackProxySelfTarget(new URL('http://localhost:45678/v1/chat/completions'), 45678), true);
  assert.equal(isLoopbackProxySelfTarget(new URL('http://[::1]:45678/v1/chat/completions'), 45678), true);
  assert.equal(isLoopbackProxySelfTarget(new URL('http://127.0.0.1:45679/v1/chat/completions'), 45678), false);
  assert.equal(isLoopbackProxySelfTarget(new URL('https://gateway.example.test:45678/v1/chat/completions'), 45678), false);
  assert.equal(isLoopbackProxySelfTarget(new URL('http://192.168.1.50:45678/v1/chat/completions'), 45678), false);

  const connectTargets = [];
  const mockConnectProxy = http.createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  mockConnectProxy.on('connect', (req, clientSocket) => {
    connectTargets.push(req.url);
    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    clientSocket.end();
  });
  mockConnectProxy.listen(0, '127.0.0.1');
  await once(mockConnectProxy, 'listening');
  const connectProxyUrl = `http://127.0.0.1:${mockConnectProxy.address().port}`;

  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: {} }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl,
    proxyOptions: {
      proxyUrl: connectProxyUrl,
      noProxy: ''
    }
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    upstream.close();
    mockConnectProxy.close();
  });

  const started = await proxy.applyConfig({
    enabled: true,
    overrides: {},
    syncLs: false,
    skipProbe: true
  });
  const selfPort = started.port;
  assert.ok(selfPort > 0);

  proxy.updateCustomModels(buildCustomModelsConfig(`http://127.0.0.1:${selfPort}/v1`, 'chat'));
  const loopResp = await fetch(`${started.localUrl}/v1internal:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      modelId: 2605,
      request: { contents: [{ role: 'user', parts: [{ text: 'loop-check' }] }] }
    })
  });
  assert.equal(loopResp.status, 502);
  assert.equal(connectTargets.length, 0);

  proxy.updateCustomModels(buildCustomModelsConfig(`http://localhost:${selfPort}/v1`, 'chat'));
  const localhostLoopResp = await fetch(`${started.localUrl}/v1internal:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      modelId: 2605,
      request: { contents: [{ role: 'user', parts: [{ text: 'localhost-loop-check' }] }] }
    })
  });
  assert.equal(localhostLoopResp.status, 502);
  assert.equal(connectTargets.length, 0);

  proxy.updateCustomModels(buildCustomModelsConfig(`https://remote-gw.example.test:${selfPort}/v1`, 'chat'));
  const remoteSamePortResp = await fetch(`${started.localUrl}/v1internal:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      modelId: 2605,
      request: { contents: [{ role: 'user', parts: [{ text: 'remote-same-port' }] }] }
    })
  });
  assert.equal(remoteSamePortResp.status, 502);
  assert.deepEqual(connectTargets, [`remote-gw.example.test:${selfPort}`]);
});

test('R20-02a: OpenAI Responses payload emits output_text for assistant inlineData text attachments and input_text for user turns', () => {
  const userAttachment = Buffer.from('user-markdown-body', 'utf8').toString('base64');
  const assistantAttachment = Buffer.from('{"answer":42}', 'utf8').toString('base64');
  const assistantPlain = Buffer.from('assistant-note', 'utf8').toString('base64');

  const req = payload(
    { protocol: 'responses', id: 'gpt-5.4' },
    {
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'inspect attachment' },
            { inlineData: { mimeType: 'text/markdown', data: userAttachment } }
          ]
        },
        {
          role: 'model',
          parts: [
            { text: 'summary' },
            { inlineData: { mimeType: 'application/json', data: assistantAttachment } },
            { inlineData: { mimeType: 'text/plain', data: assistantPlain } }
          ]
        },
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'text/plain', data: Buffer.from('follow-up', 'utf8').toString('base64') } }
          ]
        }
      ]
    },
    true
  );

  assert.deepEqual(req.input, [
    {
      role: 'user',
      content: [
        { type: 'input_text', text: 'inspect attachment' },
        { type: 'input_text', text: 'user-markdown-body' }
      ]
    },
    {
      role: 'assistant',
      content: [
        { type: 'output_text', text: 'summary' },
        { type: 'output_text', text: '{"answer":42}' },
        { type: 'output_text', text: 'assistant-note' }
      ]
    },
    {
      role: 'user',
      content: [
        { type: 'input_text', text: 'follow-up' }
      ]
    }
  ]);

  const claudeReq = payload(
    { protocol: 'claude', id: 'claude-opus-4-6' },
    {
      contents: [
        {
          role: 'model',
          parts: [{ inlineData: { mimeType: 'text/plain', data: assistantPlain } }]
        }
      ]
    },
    false
  );
  assert.deepEqual(claudeReq.messages, [
    { role: 'assistant', content: [{ type: 'text', text: 'assistant-note' }] }
  ]);
});

test('R20-02b: budgetOnlyClaude recognizes slash and dot gateway prefixes without misclassifying Claude 4.6 adaptive models', () => {
  const sampleBody = {
    contents: [{ role: 'user', parts: [{ text: 'solve this' }] }]
  };

  const budgetOnlyModels = [
    'claude-3-7-sonnet-20250219',
    'anthropic/claude-3-7-sonnet',
    'anthropic/claude-3.7-sonnet',
    'bedrock/anthropic.claude-3-7-sonnet-20250219-v1:0',
    'bedrock/us.anthropic.claude-sonnet-4-5-20250929-v1:0',
    'us.anthropic.claude-opus-4-5-20251101-v1:0',
    'anthropic/claude-haiku-4-5',
    'bedrock/anthropic.claude-3-5-sonnet-20241022-v2:0',
    'openrouter/anthropic/claude-3.5-sonnet'
  ];

  for (const modelId of budgetOnlyModels) {
    const out = payload(
      { protocol: 'claude', id: modelId, effort: 'high', output: 16384 },
      sampleBody,
      true
    );
    assert.deepEqual(
      out.thinking,
      { type: 'enabled', budget_tokens: 12000 },
      `${modelId} must emit budget_tokens thinking instead of adaptive`
    );
    assert.equal(out.output_config, undefined, `${modelId} must not emit adaptive output_config`);
  }

  const adaptiveModels = [
    'claude-opus-4-6',
    'anthropic/claude-opus-4-6',
    'bedrock/us.anthropic.claude-sonnet-4-6-v1:0',
    'claude-sonnet-4-6-20260201'
  ];

  for (const modelId of adaptiveModels) {
    const out = payload(
      { protocol: 'claude', id: modelId, effort: 'high', output: 16384 },
      sampleBody,
      true
    );
    assert.deepEqual(out.thinking, { type: 'adaptive' }, `${modelId} should keep adaptive thinking`);
    assert.deepEqual(out.output_config, { effort: 'high' }, `${modelId} should keep output_config effort`);
  }
});
