'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { generate, payload } = require('../lib/custom-generation');
const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');

function createMockSseRes() {
  const chunks = [];
  const headCalls = [];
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
    once() {},
    removeListener() {}
  };
  return { res, chunks, headCalls };
}

function parseSseDataFrames(raw) {
  return raw
    .split(/\r?\n\r?\n/)
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice(6)));
}

function collectPartsFromFrames(frames) {
  const thoughts = [];
  const texts = [];
  const functionCalls = [];
  for (const frame of frames) {
    for (const p of frame.response?.candidates?.[0]?.content?.parts || []) {
      if (p.thought) thoughts.push(p.text || '');
      else if (typeof p.text === 'string') texts.push(p.text);
      if (p.functionCall) functionCalls.push(p.functionCall);
    }
  }
  return { thoughts, texts, functionCalls };
}

async function startUpstreamServer(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('Issue #489: Responses payload 不注入 reasoning.summary，且流式 reasoning_summary_text.delta / reasoning_text.delta 与多段分隔正确转发', async (t) => {
  // 1. 校验 payload 绝不注入 reasoning.summary，避免未完成组织认证的账号报 HTTP 400
  const reqPayload = payload(
    { protocol: 'responses', id: 'o3-mini', effort: 'high', provider: 'openai' },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } },
    true
  );
  assert.deepEqual(reqPayload.reasoning, { effort: 'high' });
  assert.equal(Object.prototype.hasOwnProperty.call(reqPayload.reasoning, 'summary'), false);

  let receivedBody = null;
  const base = await startUpstreamServer(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    receivedBody = JSON.parse(raw);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const events = [
      // 首段开始前的 added 不应产生前导空行
      { type: 'response.reasoning_summary_part.added', part: { type: 'summary_text', text: '' } },
      { type: 'response.reasoning_summary_text.delta', delta: '第一段摘要：分析需求' },
      { type: 'response.reasoning_summary_text.delta', delta: '与约束。' },
      // 第二段开始应插入 \n\n 分隔
      { type: 'response.reasoning_summary_part.added', part: { type: 'summary_text', text: '' } },
      { type: 'response.reasoning_text.delta', delta: '第二段推理：校验边界。' },
      // 空 delta 应被忽略，不产生空思考帧
      { type: 'response.reasoning_summary_text.delta', delta: '' },
      // response.output_item.done 缺少 item 时应安全防御不抛异常
      { type: 'response.output_item.done' },
      { type: 'response.output_text.delta', delta: '最终正文回答。' },
      // completed 中的 reasoning 不应重复发出，也不应泄漏到正文
      {
        type: 'response.completed',
        response: {
          model: 'gpt-5-responses',
          output: [
            {
              type: 'reasoning',
              summary: [{ type: 'summary_text', text: '不应重复输出的兜底摘要' }],
              content: [{ type: 'reasoning_text', text: '不应泄漏的兜底推理' }]
            },
            {
              type: 'message',
              content: [{ type: 'output_text', text: '最终正文回答。' }]
            }
          ],
          usage: { input_tokens: 120, output_tokens: 45 }
        }
      }
    ];
    for (const evt of events) {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    }
    res.end();
  });

  const { res, chunks, headCalls } = createMockSseRes();
  const usage = await generate(
    {
      protocol: 'responses',
      id: 'gpt-5',
      effort: 'high',
      provider: 'openai',
      url: new URL(`${base}/v1/responses`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'solve' }] }] } },
    true,
    res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 5000 }
  );

  assert.equal(receivedBody.reasoning?.summary, undefined, '实际发往上游的请求体严禁包含 reasoning.summary');
  assert.equal(headCalls.length, 1);
  assert.equal(headCalls[0].status, 200);
  assert.equal(headCalls[0].headers['content-type'], 'text/event-stream');

  const rawOut = chunks.join('');
  assert.equal(rawOut.includes(': keepalive'), false, '快速完成的流不应产生多余心跳帧');
  const frames = parseSseDataFrames(rawOut);
  const { thoughts, texts } = collectPartsFromFrames(frames);

  assert.equal(thoughts.join(''), '第一段摘要：分析需求与约束。\n\n第二段推理：校验边界。');
  assert.equal(thoughts[0].startsWith('\n'), false, '首段推理前不得出现多余空行');
  assert.equal(texts.join(''), '最终正文回答。');
  assert.equal(usage.promptTokenCount, 120);
  assert.equal(usage.candidatesTokenCount, 45);
});

test('Issue #489: 隐藏思考 + 仅 function_call 慢回合触发 : keepalive\\n\\n 保活并最终正常输出 functionCall', async (t) => {
  const base = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.socket?.setNoDelay(true);
    // 模拟上游返回 200 后进入长时间静默隐藏思考（无推理 delta、无正文 delta）
    res.write(`data: ${JSON.stringify({ type: 'response.created', response: { id: 'resp_slow_1' } })}\n\n`);
    await new Promise((r) => setTimeout(r, 110));
    res.write(`data: ${JSON.stringify({
      type: 'response.output_item.done',
      item: {
        type: 'function_call',
        call_id: 'call_slow_489',
        name: 'read_file',
        arguments: '{"path":"lib/custom-generation.js"}'
      }
    })}\n\n`);
    res.write(`data: ${JSON.stringify({
      type: 'response.completed',
      response: {
        output: [
          { type: 'reasoning', summary: [] },
          {
            type: 'function_call',
            call_id: 'call_slow_489',
            name: 'read_file',
            arguments: '{"path":"lib/custom-generation.js"}'
          }
        ],
        usage: { input_tokens: 200, output_tokens: 30 }
      }
    })}\n\n`);
    res.end();
  });

  const { res, chunks, headCalls } = createMockSseRes();
  await generate(
    {
      protocol: 'responses',
      id: 'gpt-5-codex',
      provider: 'openai',
      tools: true,
      url: new URL(`${base}/v1/responses`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'inspect file' }] }] } },
    true,
    res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 30 }
  );

  const keepaliveFrames = chunks.filter((c) => c === ': keepalive\n\n');
  assert.ok(keepaliveFrames.length >= 2, `慢思考期间应触发至少 2 次 SSE 心跳保活，实际=${keepaliveFrames.length}`);
  assert.equal(headCalls.length, 1, '心跳抢先发送 200 SSE 响应头后，后续 emit 不应重复调用 writeHead');
  assert.deepEqual(headCalls[0], { status: 200, headers: { 'content-type': 'text/event-stream' } });

  const rawOut = chunks.join('');
  const frames = parseSseDataFrames(rawOut);
  const { thoughts, texts, functionCalls } = collectPartsFromFrames(frames);
  assert.equal(thoughts.join(''), '');
  assert.equal(texts.join(''), '');
  assert.equal(functionCalls.length, 1);
  assert.deepEqual(functionCalls[0], {
    name: 'read_file',
    id: 'call_slow_489',
    args: { path: 'lib/custom-generation.js' }
  });

  // 确认结束后定时器已清除，后续不再继续向 res 写入心跳
  const countAfterEnd = chunks.length;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(chunks.length, countAfterEnd, '流结束后必须清理心跳定时器，不得继续写入');
});

test('Issue #489: response.completed 与非流式响应中 item.type === reasoning 兜底严格输出为 thought 且绝不泄漏到正文', async (t) => {
  // 场景 1：流式无 delta，仅在 response.completed 的 output 中返回 reasoning(summary + content) 与 function_call
  const streamBase = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({
      type: 'response.completed',
      response: {
        output: [
          {
            type: 'reasoning',
            summary: [{ type: 'summary_text', text: '兜底思考摘要A' }],
            content: [{ type: 'reasoning_text', text: '兜底思考明细B' }]
          },
          {
            type: 'function_call',
            call_id: 'call_fb_1',
            name: 'run_check',
            arguments: '{"ok":true}'
          }
        ],
        usage: { input_tokens: 15, output_tokens: 10 }
      }
    })}\n\n`);
  });

  const streamSink = createMockSseRes();
  await generate(
    {
      protocol: 'responses',
      id: 'gpt-5',
      provider: 'openai',
      tools: true,
      url: new URL(`${streamBase}/v1/responses`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'check' }] }] } },
    true,
    streamSink.res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 5000 }
  );

  const streamParsed = collectPartsFromFrames(parseSseDataFrames(streamSink.chunks.join('')));
  assert.equal(streamParsed.thoughts.join(''), '兜底思考摘要A\n\n兜底思考明细B');
  assert.equal(streamParsed.texts.join(''), '', 'reasoning 条目绝不能泄漏到普通正文');
  assert.equal(streamParsed.functionCalls.length, 1);
  assert.equal(streamParsed.functionCalls[0].name, 'run_check');

  // 场景 2：非流式 JSON 响应（stream=false），同时包含 reasoning 与 message，且延迟超过 keepaliveIntervalMs 时绝不发 SSE 心跳
  const nonStreamBase = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { /* drain */ }
    await new Promise((r) => setTimeout(r, 80));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      status: 'completed',
      output: [
        {
          type: 'reasoning',
          content: [{ type: 'reasoning_text', text: '非流式内部推理文本' }]
        },
        {
          type: 'message',
          content: [{ type: 'output_text', text: '非流式最终正文' }]
        }
      ],
      usage: { input_tokens: 20, output_tokens: 12 }
    }));
  });

  const nonStreamSink = createMockSseRes();
  await generate(
    {
      protocol: 'responses',
      id: 'gpt-5',
      provider: 'openai',
      url: new URL(`${nonStreamBase}/v1/responses`),
      key: 'sk-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'non-stream' }] }] } },
    false,
    nonStreamSink.res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 25 }
  );

  const nonStreamRaw = nonStreamSink.chunks.join('');
  assert.equal(nonStreamRaw.includes(': keepalive'), false, '非流式请求绝不能发送 SSE 心跳');
  assert.deepEqual(nonStreamSink.headCalls, [{ status: 200, headers: { 'content-type': 'application/json' } }]);
  const nonStreamPayload = JSON.parse(nonStreamRaw);
  assert.deepEqual(nonStreamPayload.response.candidates[0].content.parts, [
    { text: '非流式内部推理文本', thought: true },
    { text: '非流式最终正文' }
  ]);
});

test('Issue #489: 上游 HTTP 400/500 或 200 首包即失败时不被心跳抢发 200 头破坏错误状态码（含代理端到端验证）', async (t) => {
  let mode = 'http400';
  const base = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { /* drain */ }
    if (req.url.startsWith('/v1internal:')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: {} }));
      return;
    }
    if (mode === 'http400') {
      await new Promise((r) => setTimeout(r, 80));
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'organization not verified' } }));
      return;
    }
    if (mode === 'http500') {
      await new Promise((r) => setTimeout(r, 80));
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'upstream internal error' } }));
      return;
    }
    if (mode === 'firstPacketError') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ type: 'response.failed', error: { message: 'failed immediately' } })}\n\n`);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    res.socket?.setNoDelay(true);
    await new Promise((r) => setTimeout(r, 110));
    res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'ok-after-keepalive' })}\n\n`);
    res.end(`data: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 3 } } })}\n\n`);
  });

  // 1. 直接验证 generate() 在上游延迟返回 400/500 时，即使延迟大于 keepaliveIntervalMs 也绝不抢发 200 响应头
  for (const [mName, expectedStatus] of [['http400', 400], ['http500', 500]]) {
    mode = mName;
    const sink = createMockSseRes();
    await assert.rejects(
      generate(
        {
          protocol: 'responses',
          id: 'gpt-5',
          provider: 'openai',
          url: new URL(`${base}/v1/responses`),
          key: 'sk-test'
        },
        { request: { contents: [{ role: 'user', parts: [{ text: 'fail' }] }] } },
        true,
        sink.res,
        async () => false,
        null,
        null,
        { keepaliveIntervalMs: 25 }
      ),
      (err) => err && err.providerStatus === expectedStatus
    );
    assert.equal(sink.res.headersSent, false, `上游 HTTP ${expectedStatus} 时绝不能提前发 200 响应头`);
    assert.equal(sink.headCalls.length, 0);
    assert.equal(sink.chunks.length, 0);
  }

  // 2. 通过 CloudCode 本地代理端到端验证：400 / 500 / 首包即失败均正常返回 HTTP 502，且慢流通过环境变量触发保活返回 200
  const prevEnv = process.env.AG_SSE_KEEPALIVE_MS;
  process.env.AG_SSE_KEEPALIVE_MS = '30';
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: {
      enabled: true,
      providers: [{
        id: 'openai_test',
        protocol: 'responses',
        baseUrl: `${base}/v1`,
        apiKey: 'sk-test',
        models: [{ id: 'gpt-5', slot: 1612, tools: true }]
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
      modelId: 2612,
      request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }
    })
  });

  for (const [mName, expectedProviderStatus] of [['http400', 400], ['http500', 500], ['firstPacketError', undefined]]) {
    mode = mName;
    const resp = await sendReq();
    assert.equal(resp.status, 502, `mode=${mName} 应正常返回 502 而非被心跳抢发 200`);
    const body = await resp.json();
    assert.equal(body.error?.code, 502);
    const attempt = proxy.getStatus().customModels[0].lastAttempt;
    assert.equal(attempt.state, 'failed');
    if (expectedProviderStatus !== undefined) {
      assert.equal(attempt.providerStatus, expectedProviderStatus);
    }
  }

  mode = 'slowSuccess';
  const okResp = await sendReq();
  assert.equal(okResp.status, 200);
  const okText = await okResp.text();
  assert.ok(okText.includes(': keepalive\n\n'), '端到端代理慢流应收到 : keepalive\\n\\n 心跳帧');
  assert.ok(okText.includes('ok-after-keepalive'), '端到端代理慢流应完整收到后续正文');
});

async function runSse(protocol, events) {
  let returned = false;
  const upstream = {
    statusCode: 200,
    headers: { 'content-type': 'text/event-stream' },
    async *[Symbol.asyncIterator]() {
      try {
        for (const event of events) {
          yield Buffer.from(`data: ${JSON.stringify(event)}\n\n`);
        }
        if (protocol === 'responses') {
          assert.fail('read past terminal event');
        }
      } finally {
        returned = true;
      }
    },
    destroy() {}
  };
  const { res, chunks } = createMockSseRes();
  const usage = await generate(
    { protocol, id: 'test', url: new URL('https://example.invalid/'), tools: true },
    { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
    true,
    res,
    async () => ({ request: async () => upstream }),
    null,
    null,
    { keepaliveIntervalMs: 0 }
  );
  assert.equal(res.writableEnded, true);
  assert.equal(returned, true);
  const frames = parseSseDataFrames(chunks.join(''));
  const finals = frames.filter((f) => f.response?.candidates?.[0]?.finishReason);
  assert.equal(finals.length, 1);
  return { ...collectPartsFromFrames(frames), final: finals[0].response, usage };
}

test('Responses 终态事件 response.completed / response.incomplete 无需 [DONE] 或 EOF 即可结束下游 SSE 且保留末帧数据', async () => {
  const completed = await runSse('responses', [
    {
      type: 'response.output_item.done',
      item: { type: 'function_call', call_id: 'call_pre', name: 'read_file', arguments: '{"path":"a.js"}' }
    },
    {
      type: 'response.completed',
      response: {
        output: [
          { type: 'reasoning', summary: [{ type: 'summary_text', text: '末帧兜底思考' }] },
          { type: 'message', content: [{ type: 'output_text', text: '末帧正文' }] },
          { type: 'function_call', call_id: 'call_last', name: 'check_ok', arguments: '{"ok":true}' }
        ],
        usage: { input_tokens: 40, output_tokens: 18 }
      }
    }
  ]);
  assert.equal(completed.final.candidates[0].finishReason, 'STOP');
  assert.equal(completed.usage.promptTokenCount, 40);
  assert.equal(completed.usage.candidatesTokenCount, 18);
  assert.equal(completed.final.usageMetadata?.promptTokenCount, 40);
  assert.equal(completed.final.usageMetadata?.candidatesTokenCount, 18);
  assert.equal(completed.thoughts.join(''), '末帧兜底思考');
  assert.equal(completed.texts.join(''), '末帧正文');
  assert.deepEqual(completed.functionCalls.map((c) => c.name), ['read_file', 'check_ok']);

  const incomplete = await runSse('responses', [
    { type: 'response.output_text.delta', delta: '截断前片段' },
    { type: 'response.incomplete', response: { status: 'incomplete', usage: { input_tokens: 55, output_tokens: 64 } } }
  ]);
  assert.equal(incomplete.final.candidates[0].finishReason, 'MAX_TOKENS');
  assert.equal(incomplete.usage.promptTokenCount, 55);
  assert.equal(incomplete.usage.candidatesTokenCount, 64);
  assert.equal(incomplete.final.usageMetadata?.promptTokenCount, 55);
  assert.equal(incomplete.final.usageMetadata?.candidatesTokenCount, 64);
});

test('Chat Completions 收到 finish_reason 后仍继续读取尾部 usage 块', async () => {
  const chat = await runSse('chat', [
    { choices: [{ index: 0, delta: { content: 'hello' }, finish_reason: 'stop' }] },
    { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } }
  ]);
  assert.equal(chat.final.candidates[0].finishReason, 'STOP');
  assert.equal(chat.usage.promptTokenCount, 11);
  assert.equal(chat.usage.candidatesTokenCount, 7);
});
