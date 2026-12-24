'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { PassThrough, Readable } = require('node:stream');

const {
  generate,
  usageOf,
  events,
  mergeStreamUsage,
  MAX_SSE_EVENT_BYTES
} = require('../lib/custom-generation');
const {
  createModels,
  readConfig,
  saveConfig,
  saveQuickEffort,
  inferSubagentSlot
} = require('../lib/custom-models');
const {
  createCloudCodeContextProxy,
  CHECKPOINTER_KEY
} = require('../lib/cloudcode-proxy');

function createMockSseRes() {
  const chunks = [];
  const headCalls = [];
  const listeners = new Map();
  const res = {
    headersSent: false,
    writableEnded: false,
    writableFinished: false,
    destroyed: false,
    writeHead(status, headers) {
      this.headersSent = true;
      headCalls.push({ status, headers });
    },
    write(chunk) {
      chunks.push(String(chunk));
      return true;
    },
    end(chunk) {
      if (chunk) chunks.push(String(chunk));
      this.writableEnded = true;
      this.writableFinished = true;
    },
    once(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeListener(ev, fn) {
      const list = listeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      const list = (listeners.get('close') || []).slice();
      listeners.delete('close');
      for (const fn of list) fn();
    }
  };
  return { res, chunks, headCalls };
}

function parseSseDataFrames(raw) {
  return raw
    .split(/\r?\n\r?\n/)
    .filter((block) => block.includes('data: '))
    .map((block) => {
      const dataLine = block.split(/\r?\n/).find((line) => line.startsWith('data: '));
      return JSON.parse(dataLine.slice(6));
    });
}

async function startUpstreamServer(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('R11-09a: mergeStreamUsage 单调非零合并防护 Claude message_delta 零值/空值倒退清零', async (t) => {
  const merged = {};
  mergeStreamUsage(merged, {
    input_tokens: 1500,
    cache_read_input_tokens: 1200,
    cache_creation_input_tokens: 300,
    output_tokens: 1,
    input_tokens_details: { cached_tokens: 800, cache_creation_tokens: 200 }
  });
  mergeStreamUsage(merged, {
    input_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: null,
    output_tokens: 240,
    input_tokens_details: { cached_tokens: 0, cache_creation_tokens: undefined }
  });
  mergeStreamUsage(merged, {
    input_tokens: 100,
    cache_read_input_tokens: undefined,
    input_tokens_details: null,
    __proto__: { polluted: true }
  });

  assert.equal(merged.input_tokens, 1500);
  assert.equal(merged.cache_read_input_tokens, 1200);
  assert.equal(merged.cache_creation_input_tokens, 300);
  assert.equal(merged.output_tokens, 240);
  assert.equal(merged.input_tokens_details.cached_tokens, 800);
  assert.equal(merged.input_tokens_details.cache_creation_tokens, 200);
  assert.equal(({}).polluted, undefined);

  const { base } = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frames = [
      {
        type: 'message_start',
        message: {
          model: 'claude-sonnet-4-6',
          usage: {
            input_tokens: 1000,
            cache_read_input_tokens: 500,
            cache_creation_input_tokens: 200,
            output_tokens: 2
          }
        }
      },
      { type: 'content_block_delta', delta: { text: 'hello' } },
      {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: {
          input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: null,
          output_tokens: 88
        }
      },
      { type: 'message_stop' }
    ];
    for (const evt of frames) {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    }
    res.end();
  });

  const sink = createMockSseRes();
  const usage = await generate(
    {
      protocol: 'claude',
      id: 'claude-sonnet-4-6',
      provider: 'anthropic',
      url: new URL(`${base}/v1/messages`),
      key: 'sk-ant-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
    true,
    sink.res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 0 }
  );

  assert.equal(usage.promptTokenCount, 1700);
  assert.equal(usage.cachedContentTokenCount, 500);
  assert.equal(usage.cacheWriteTokens, 200);
  assert.equal(usage.candidatesTokenCount, 88);
  assert.equal(usage.totalTokenCount, 1788);

  const outFrames = parseSseDataFrames(sink.chunks.join(''));
  const finalMeta = outFrames.at(-1).response.usageMetadata;
  assert.deepEqual(finalMeta, usage);
});

test('R11-09b: usageOf 补齐非 Claude 协议 cache_creation_input_tokens 与嵌套缓存写字段归一化', () => {
  const openRouterChat = usageOf({
    prompt_tokens: 1000,
    prompt_tokens_details: { cached_tokens: 600, cache_write_tokens: 200 },
    completion_tokens: 50
  }, false);
  assert.deepEqual(openRouterChat, {
    promptTokenCount: 1000,
    candidatesTokenCount: 50,
    totalTokenCount: 1050,
    cachedContentTokenCount: 600,
    cacheWriteTokens: 200
  });

  const responsesDetails = usageOf({
    input_tokens: 800,
    input_tokens_details: { cached_tokens: 300, cache_creation_tokens: 150 },
    output_tokens: 40
  }, false);
  assert.deepEqual(responsesDetails, {
    promptTokenCount: 800,
    candidatesTokenCount: 40,
    totalTokenCount: 840,
    cachedContentTokenCount: 300,
    cacheWriteTokens: 150
  });

  const relayAnthropicSplit = usageOf({
    prompt_tokens: 100,
    cache_read_input_tokens: 800,
    cache_creation_input_tokens: 300,
    completion_tokens: 50
  }, false);
  assert.deepEqual(relayAnthropicSplit, {
    promptTokenCount: 1200,
    candidatesTokenCount: 50,
    totalTokenCount: 1250,
    cachedContentTokenCount: 800,
    cacheWriteTokens: 300
  });

  const uncountedCacheWrite = usageOf({
    prompt_tokens: 100,
    cache_creation_input_tokens: 400,
    completion_tokens: 25
  }, false);
  assert.deepEqual(uncountedCacheWrite, {
    promptTokenCount: 500,
    candidatesTokenCount: 25,
    totalTokenCount: 525,
    cachedContentTokenCount: undefined,
    cacheWriteTokens: 400
  });

  const ephemeralBuckets = usageOf({
    input_tokens: 50,
    cache_creation: { ephemeral_5m_input_tokens: 250, ephemeral_1h_input_tokens: 150 },
    output_tokens: 10
  }, true);
  assert.deepEqual(ephemeralBuckets, {
    promptTokenCount: 450,
    candidatesTokenCount: 10,
    totalTokenCount: 460,
    cachedContentTokenCount: undefined,
    cacheWriteTokens: 400
  });
});

test('R11-09c: 用户中途取消与流中断时 finally 兜底回调 onMeta 归账已产生用量', async (t) => {
  let mode = 'cancel';
  const { base } = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({
      type: 'message_start',
      message: {
        model: 'claude-opus-4-6',
        usage: {
          input_tokens: 900,
          cache_read_input_tokens: 300,
          cache_creation_input_tokens: 100,
          output_tokens: 1
        }
      }
    })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: 'partial-token' } })}\n\n`);
    if (mode === 'truncated') {
      res.end();
      return;
    }
    if (mode === 'complete') {
      res.write(`data: ${JSON.stringify({ type: 'message_delta', usage: { output_tokens: 12 } })}\n\n`);
      res.end(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
      return;
    }
  });

  const models = createModels({
    enabled: true,
    providers: [{
      id: 'ant',
      protocol: 'claude',
      baseUrl: `${base}/v1`,
      apiKey: 'sk-ant',
      models: [{ id: 'claude-opus-4-6', slot: 1620 }]
    }]
  });

  const makeRouteReq = () => {
    const req = Readable.from([Buffer.from(JSON.stringify({
      modelId: 2620,
      request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] }
    }))]);
    req.headers = {};
    return req;
  };

  mode = 'cancel';
  const cancelRes = new PassThrough();
  cancelRes.writeHead = () => { cancelRes.headersSent = true; };
  cancelRes.once('data', () => {
    cancelRes.destroy();
  });
  await assert.rejects(
    models.route(makeRouteReq(), cancelRes, new URL('http://127.0.0.1/v1internal:streamGenerateContent?alt=sse'), async () => false),
    { name: 'AbortError' }
  );
  const cancelledStatus = models.status()[0];
  assert.equal(cancelledStatus.lastAttempt.state, 'cancelled');
  assert.equal(cancelledStatus.usage.promptTokenCount, 1300);
  assert.equal(cancelledStatus.usage.cachedContentTokenCount, 300);
  assert.equal(cancelledStatus.usage.cacheWriteTokens, 100);
  assert.equal(cancelledStatus.usage.candidatesTokenCount, 1);

  mode = 'truncated';
  const metaCalls = [];
  const truncSink = createMockSseRes();
  await assert.rejects(
    generate(
      {
        protocol: 'claude',
        id: 'claude-opus-4-6',
        provider: 'ant',
        url: new URL(`${base}/v1/messages`),
        key: 'sk-ant'
      },
      { request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } },
      true,
      truncSink.res,
      async () => false,
      (meta) => metaCalls.push(meta),
      null,
      { keepaliveIntervalMs: 0 }
    ),
    /Truncated stream/
  );
  const partialMeta = metaCalls.find((m) => m.partial === true && m.usage);
  assert.ok(partialMeta);
  assert.equal(partialMeta.usage.promptTokenCount, 1300);

  mode = 'complete';
  const normalMetaCalls = [];
  const normalSink = createMockSseRes();
  const normalUsage = await generate(
    {
      protocol: 'claude',
      id: 'claude-opus-4-6',
      provider: 'ant',
      url: new URL(`${base}/v1/messages`),
      key: 'sk-ant'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } },
    true,
    normalSink.res,
    async () => false,
    (meta) => normalMetaCalls.push(meta),
    null,
    { keepaliveIntervalMs: 0 }
  );
  assert.equal(normalUsage.candidatesTokenCount, 12);
  assert.equal(normalMetaCalls.some((m) => m.partial === true), false);
});

test('R11-09d: events() 强制 16MB 单事件缓冲上限且不误杀跨事件总流量大于上限的正常长流', async () => {
  assert.equal(MAX_SSE_EVENT_BYTES, 16 * 1024 * 1024);

  const over16MbChunks = [];
  const oneMbBlock = Buffer.alloc(1024 * 1024, 0x61);
  over16MbChunks.push(Buffer.from('data: {"text":"'));
  for (let i = 0; i < 17; i += 1) over16MbChunks.push(oneMbBlock);
  const oversizeStream = Readable.from(over16MbChunks);
  oversizeStream.headers = { 'content-type': 'text/event-stream' };
  await assert.rejects(async () => {
    for await (const _ of events(oversizeStream)) { }
  }, (err) => err && err.code === 'SSE_EVENT_TOO_LARGE');

  const multiLineOver = Readable.from([
    Buffer.from(`data: ${'x'.repeat(600)}\n`),
    Buffer.from(`data: ${'y'.repeat(600)}\n\n`)
  ]);
  multiLineOver.headers = { 'content-type': 'text/event-stream' };
  await assert.rejects(async () => {
    for await (const _ of events(multiLineOver, { maxEventBytes: 1024 })) { }
  }, (err) => err && err.code === 'SSE_EVENT_TOO_LARGE');

  const nonSseOver = Readable.from([Buffer.from(JSON.stringify({ big: 'z'.repeat(1200) }))]);
  nonSseOver.headers = { 'content-type': 'application/json' };
  await assert.rejects(async () => {
    for await (const _ of events(nonSseOver, { maxEventBytes: 1024 })) { }
  }, (err) => err && err.code === 'SSE_EVENT_TOO_LARGE');

  const manySmallFrames = Array.from(
    { length: 20 },
    (_, i) => Buffer.from(`data: ${JSON.stringify({ idx: i, pad: 'p'.repeat(80) })}\n\n`)
  );
  const multiEventStream = Readable.from(manySmallFrames);
  multiEventStream.headers = { 'content-type': 'text/event-stream' };
  const collected = [];
  for await (const evt of events(multiEventStream, { maxEventBytes: 512 })) {
    collected.push(evt);
  }
  assert.equal(collected.length, 20);
  assert.equal(collected[19].idx, 19);
});

test('R11-09e: responses 终态提前 break 时若 upstream 未完结立即 destroy（含 keepAlive Agent）', async (t) => {
  let resolveUpstreamClosed;
  const upstreamClosed = new Promise((r) => { resolveUpstreamClosed = r; });

  const { base } = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.socket?.setNoDelay(true);
    res.once('close', () => resolveUpstreamClosed(true));
    res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'done-early' })}\n\n`);
    res.write(`data: ${JSON.stringify({
      type: 'response.completed',
      response: { usage: { input_tokens: 33, output_tokens: 11 } }
    })}\n\n`);
  });

  const keepAliveAgent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  t.after(() => keepAliveAgent.destroy());

  const sink = createMockSseRes();
  const usage = await generate(
    {
      protocol: 'responses',
      id: 'gpt-5',
      provider: 'openai',
      url: new URL(`${base}/v1/responses`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
    true,
    sink.res,
    async () => keepAliveAgent,
    null,
    null,
    { keepaliveIntervalMs: 0 }
  );

  assert.equal(usage.promptTokenCount, 33);
  assert.equal(usage.candidatesTokenCount, 11);
  const closedPromptly = await Promise.race([
    upstreamClosed,
    new Promise((r) => setTimeout(() => r(false), 600))
  ]);
  assert.equal(closedPromptly, true);
});

test('R11-09f: cloudcode-proxy 未发头透传脱敏 401/429 状态码与摘要，已发 Keepalive 200 头后写出标准 SSE error 帧并优雅 end', async (t) => {
  let mode = '401';
  const { base } = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    if (req.url.startsWith('/v1internal:')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: {} }));
      return;
    }
    if (mode === '401') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        error: {
          message: 'Invalid API key sk-live-secret-99999 with Bearer tok-secret-abcdef123'
        }
      }));
      return;
    }
    if (mode === '429') {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        error: { message: 'Rate limit exceeded for model gpt-5' }
      }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    res.socket?.setNoDelay(true);
    await new Promise((r) => setTimeout(r, 85));
    res.end(`data: ${JSON.stringify({
      type: 'response.failed',
      error: { message: 'Backend overloaded for key sk-live-secret-99999' }
    })}\n\n`);
  });

  const prevEnv = process.env.AG_SSE_KEEPALIVE_MS;
  process.env.AG_SSE_KEEPALIVE_MS = '25';
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: {
      enabled: true,
      providers: [{
        id: 'err_prov',
        protocol: 'responses',
        baseUrl: `${base}/v1`,
        apiKey: 'sk-live-secret-99999',
        models: [{ id: 'gpt-5', slot: 1621 }]
      }]
    }
  });
  t.after(async () => {
    if (prevEnv === undefined) delete process.env.AG_SSE_KEEPALIVE_MS;
    else process.env.AG_SSE_KEEPALIVE_MS = prevEnv;
    await proxy.stop({ restoreUpstream: false });
  });

  const st = await proxy.applyConfig({ enabled: true, overrides: {}, syncLs: false, skipProbe: true });
  const sendReq = () => fetch(`${st.localUrl}/v1internal:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      modelId: 2621,
      request: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }
    })
  });

  mode = '401';
  const resp401 = await sendReq();
  assert.equal(resp401.status, 401);
  const body401 = await resp401.json();
  assert.equal(body401.error.code, 401);
  assert.equal(body401.error.status, 'UNAUTHENTICATED');
  assert.equal(body401.error.providerStatus, 401);
  assert.match(body401.error.message, /Invalid API key/);
  assert.equal(body401.error.message.includes('sk-live-secret-99999'), false);
  assert.equal(body401.error.message.includes('tok-secret-abcdef123'), false);
  assert.match(body401.error.message, /\[REDACTED\]/);

  mode = '429';
  const resp429 = await sendReq();
  assert.equal(resp429.status, 429);
  const body429 = await resp429.json();
  assert.equal(body429.error.code, 429);
  assert.equal(body429.error.status, 'RESOURCE_EXHAUSTED');
  assert.equal(body429.error.providerStatus, 429);
  assert.match(body429.error.message, /Rate limit exceeded/);

  mode = 'keepaliveFail';
  const respKeepalive = await sendReq();
  assert.equal(respKeepalive.status, 200);
  const sseText = await respKeepalive.text();
  assert.ok(sseText.includes(': keepalive\n\n'));
  assert.ok(sseText.includes('event: error\n'));
  const errorBlock = sseText.split(/\r?\n\r?\n/).find((b) => b.startsWith('event: error\n'));
  assert.ok(errorBlock);
  const dataLine = errorBlock.split(/\r?\n/).find((l) => l.startsWith('data: '));
  const sseErr = JSON.parse(dataLine.slice(6));
  assert.equal(sseErr.error.code, 502);
  assert.match(sseErr.error.message, /Backend overloaded/);
  assert.equal(sseErr.error.message.includes('sk-live-secret-99999'), false);
});

test('R11-10a: saveQuickEffort 匹配主 slot 与 levelSlots 子档，分组模型快切 none 保留分组兼容且零 catalog 冲突抛错', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-r11-10a-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'models.json');

  saveConfig({
    enabled: true,
    providers: [{
      id: 'ds_grouped',
      preset: 'deepseek',
      protocol: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-ds-grouped',
      enabled: true,
      models: [{
        id: 'deepseek-v4',
        label: 'DeepSeek V4',
        slot: 1610,
        effort: 'high',
        thinking: true,
        levels: ['low', 'high']
      }]
    }]
  }, cfgFile);

  const initialDisk = readConfig(cfgFile);
  const lowSubSlot = initialDisk.providers[0].models[0].levelSlots.low;
  assert.ok(Number.isInteger(lowSubSlot));
  assert.notEqual(lowSubSlot, 1610);

  saveQuickEffort(lowSubSlot, 'medium', cfgFile);
  const afterMedium = readConfig(cfgFile).providers[0].models[0];
  assert.equal(afterMedium.effort, 'medium');
  assert.equal(afterMedium.levels.includes('medium'), true);
  assert.ok(Number.isInteger(afterMedium.levelSlots.medium));

  saveQuickEffort(lowSubSlot, 'none', cfgFile);
  const afterNoneDisk = readConfig(cfgFile);
  const afterNoneModel = afterNoneDisk.providers[0].models[0];
  assert.equal(afterNoneModel.effort, 'none');
  assert.equal(afterNoneModel.levels.includes('none'), true);
  assert.ok(Number.isInteger(afterNoneModel.levelSlots.none));
  assert.notEqual(afterNoneModel.thinking, false);

  const cm = createModels(afterNoneDisk);
  const rewritten = JSON.parse(cm.rewrite('{"models":{}}', false));
  const family = Object.keys(rewritten.groupedModels)[0];
  assert.equal(rewritten.groupedModels[family].defaultThinkingSuffix, 'none');
  assert.deepEqual(
    rewritten.groupedModels[family].supportedThinkingLevels.map((x) => x.thinkingSuffix),
    ['none', 'low', 'medium', 'high']
  );
  assert.equal(rewritten.models[`${family}-none`].supportsThinking, false);
  assert.equal(rewritten.models[`${family}-high`].supportsThinking, true);
  assert.equal(rewritten.models[`${family}-high`].thinkingLevel, 3);

  const legacyDisk = structuredClone(afterNoneDisk);
  legacyDisk.providers[0].models[0].thinking = false;
  const legacyCm = createModels(legacyDisk);
  const legacyRewritten = JSON.parse(legacyCm.rewrite('{"models":{}}', false));
  assert.equal(legacyRewritten.models[`${family}-none`].supportsThinking, false);
  assert.equal(legacyRewritten.models[`${family}-high`].supportsThinking, true);
});

test('R11-10b: inferSubagentSlot 识别 Antigravity 2.43.1 helium 与 m556~m559 自动绑定 pro 子代理槽位', () => {
  const proModels = [
    'gemini-helium',
    'gemini-helium-high',
    'gemini-helium-medium',
    'gemini-helium-low',
    'gemini-helium-xhigh',
    'gemini_helium_high',
    'Gemini Helium (High)',
    'm556',
    'm557',
    'm558',
    'm559',
    'MODEL_PLACEHOLDER_M556',
    'MODEL_PLACEHOLDER_M557',
    'MODEL_PLACEHOLDER_M558',
    'MODEL_PLACEHOLDER_M559',
    'placeholder-m556',
    'models/MODEL_PLACEHOLDER_M559'
  ];
  for (const name of proModels) {
    assert.equal(inferSubagentSlot(name), 'pro', `${name} 应识别为 pro 子代理槽位`);
  }

  for (const nonMatch of ['m555', 'm560', 'm5560', 'MODEL_PLACEHOLDER_M555']) {
    assert.equal(inferSubagentSlot(nonMatch), 'default', `${nonMatch} 不应误判为 pro`);
  }

  const cm = createModels({
    enabled: true,
    subagentRouting: {
      mode: 'custom',
      targetModelId: 'prov_a::fallback-model',
      slotOverrides: {
        pro: 'prov_a::pro-override-model'
      }
    },
    providers: [{
      id: 'prov_a',
      protocol: 'chat',
      baseUrl: 'https://example.org/v1',
      apiKey: 'sk-test',
      models: [
        { id: 'fallback-model', slot: 1630 },
        { id: 'pro-override-model', slot: 1631 }
      ]
    }]
  });

  const url = new URL('http://127.0.0.1:9000/v1internal:streamGenerateContent?alt=sse');
  for (const rawModel of ['gemini-helium-high', 'MODEL_PLACEHOLDER_M556', 'MODEL_PLACEHOLDER_M559']) {
    const routed = cm.resolveSubagentTarget({
      model: rawModel,
      isSubagent: true,
      request: { contents: [{ role: 'user', parts: [{ text: 'inspect' }] }] }
    }, url);
    assert.ok(routed);
    assert.equal(routed.meta.slot, 'pro');
    assert.equal(routed.model.id, 'pro-override-model');
  }
});

test('R11-10c: rewrite 对 groupedModels.supportedThinkingLevels 去重并保持升序', () => {
  const cm = createModels({
    enabled: true,
    providers: [{
      id: 'dedup_prov',
      protocol: 'responses',
      baseUrl: 'https://example.org/v1',
      apiKey: 'sk-dedup',
      models: [{
        id: 'gpt-5',
        label: 'GPT-5',
        slot: 1640,
        effort: 'high',
        levels: ['none', 'low', 'high'],
        levelSlots: { none: 1641, low: 1642 }
      }]
    }]
  });

  const baseSlug = cm.select({ model: 'MODEL_PLACEHOLDER_M1640' }).family;
  const upstreamPayload = JSON.stringify({
    models: {},
    groupedModels: {
      [baseSlug]: {
        displayName: 'GPT-5',
        supportedThinkingLevels: [
          { thinkingSuffix: 'high', thinkingDisplayName: 'High' },
          { thinkingSuffix: 'low', thinkingDisplayName: 'Low' },
          { thinkingSuffix: 'high', thinkingDisplayName: 'High' }
        ]
      }
    }
  });

  const rewritten = JSON.parse(cm.rewrite(upstreamPayload, false));
  const suffixes = rewritten.groupedModels[baseSlug].supportedThinkingLevels.map((x) => x.thinkingSuffix);
  assert.deepEqual(suffixes, ['none', 'low', 'high']);
});

test('R11-10d: cloudcode-proxy 在 custom.rewrite 注入完成后统一补齐 CHECKPOINTER_KEY 动态上下文窗口扩容覆盖', async (t) => {
  const { base } = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      models: {
        'gemini-helium-high': {
          displayName: 'Gemini Helium (High)',
          model: 'MODEL_PLACEHOLDER_M556',
          maxTokens: 1000000,
          maxOutputTokens: 65536
        }
      }
    }));
  });

  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: {
      enabled: true,
      providers: [{
        id: 'ctx_prov',
        protocol: 'claude',
        baseUrl: `${base}/v1`,
        apiKey: 'sk-ctx',
        models: [{
          id: 'claude-1m',
          label: 'Claude 1M',
          slot: 1645,
          context: 1000000,
          output: 128000
        }]
      }]
    }
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
  });

  const fetchModels = async (localUrl) => {
    const r = await fetch(`${localUrl}/v1internal:fetchAvailableModels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(r.status, 200);
    return await r.json();
  };

  const stDynamic = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': 'dynamic' },
    syncLs: false,
    skipProbe: true
  });
  const catalogDynamic = await fetchModels(stDynamic.localUrl);
  const customSlug = Object.keys(catalogDynamic.models).find((k) => k.startsWith('cv-'));
  assert.ok(customSlug);
  const customCkDynamic = JSON.parse(
    catalogDynamic.models[customSlug].modelExperiments.experiments[CHECKPOINTER_KEY].stringValue
  );
  const nativeCkDynamic = JSON.parse(
    catalogDynamic.models['gemini-helium-high'].modelExperiments.experiments[CHECKPOINTER_KEY].stringValue
  );
  assert.equal(customCkDynamic.max_token_limit, '872000');
  assert.equal(nativeCkDynamic.max_token_limit, '934464');

  const stEmpty = await proxy.applyConfig({
    enabled: true,
    overrides: {},
    syncLs: false,
    skipProbe: true
  });
  const catalogEmpty = await fetchModels(stEmpty.localUrl);
  const customCkEmpty = JSON.parse(
    catalogEmpty.models[customSlug].modelExperiments.experiments[CHECKPOINTER_KEY].stringValue
  );
  assert.equal(customCkEmpty.max_token_limit, '872000');
  assert.equal(catalogEmpty.models['gemini-helium-high'].modelExperiments, undefined);

  const stHalf = await proxy.applyConfig({
    enabled: true,
    overrides: { '*': '50%' },
    syncLs: false,
    skipProbe: true
  });
  const catalogHalf = await fetchModels(stHalf.localUrl);
  const customCkHalf = JSON.parse(
    catalogHalf.models[customSlug].modelExperiments.experiments[CHECKPOINTER_KEY].stringValue
  );
  assert.equal(customCkHalf.max_token_limit, '436000');
});
