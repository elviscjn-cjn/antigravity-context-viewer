'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');

const ROOT = path.resolve(__dirname, '..');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendHttpPost(baseUrl, reqPath, body = '{}', extraHeaders = {}) {
  const parsed = new URL(reqPath, baseUrl);
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: parsed.hostname,
      port: Number(parsed.port) || 80,
      path: `${parsed.pathname}${parsed.search}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
        ...extraHeaders
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function createFakeOfficialUpstream({ rejectCustomModelsWith404 = true } = {}) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({ url: req.url, raw });
    if (req.url.includes('fetchAvailableModels')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        models: {
          'gemini-native': {
            displayName: 'Gemini Native',
            maxTokens: 1000000,
            maxOutputTokens: 64000
          }
        }
      }));
      return;
    }
    if (req.url.includes('GenerateContent') || req.url.includes('generateContent')) {
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch { }
      if (rejectCustomModelsWith404 && typeof parsed?.model === 'string' && parsed.model.startsWith('cv-')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Unknown custom model on official ESF' } }));
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  return { server, seen };
}

function createFakeCustomProvider() {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({ url: req.url, headers: req.headers, raw });
    let data = {};
    try { data = JSON.parse(raw); } catch { }
    if (data.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'w51-ok' })}\r\n\r\n`);
      res.write(`data: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 4 } } })}\r\n\r\n`);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ text: 'w51-ok' }] }]
    }));
  });
  return { server, seen };
}

function scanOrdinaryJsComments(source) {
  const comments = [];
  const len = source.length;
  const regexAllowedKeywords = new Set([
    'return', 'throw', 'case', 'in', 'instanceof', 'typeof',
    'void', 'delete', 'new', 'of', 'yield', 'await', 'else', 'do'
  ]);
  const regexAllowedPunct = new Set([
    '(', '[', '{', ',', ';', ':', '?', '=', '!', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>', '=>'
  ]);
  const templateBraceDepthStack = [];
  let state = 'code';
  let quoteChar = '';
  let inRegexCharClass = false;
  let lastTokenType = 'start';
  let lastTokenValue = '';
  let line = 1;
  let i = 0;

  const canStartRegex = () => {
    if (lastTokenType === 'start') return true;
    if (lastTokenType === 'keyword') return regexAllowedKeywords.has(lastTokenValue);
    if (lastTokenType === 'punct') return regexAllowedPunct.has(lastTokenValue);
    return false;
  };

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (state === 'string') {
      if (ch === '\\') {
        if (next === '\n') line += 1;
        i += 2;
        continue;
      }
      if (ch === '\n') line += 1;
      if (ch === quoteChar) {
        state = 'code';
        lastTokenType = 'literal';
        lastTokenValue = 'string';
      }
      i += 1;
      continue;
    }

    if (state === 'template') {
      if (ch === '\\') {
        if (next === '\n') line += 1;
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        templateBraceDepthStack.push(0);
        state = 'code';
        lastTokenType = 'punct';
        lastTokenValue = '{';
        i += 2;
        continue;
      }
      if (ch === '`') {
        state = 'code';
        lastTokenType = 'literal';
        lastTokenValue = 'template';
        i += 1;
        continue;
      }
      if (ch === '\n') line += 1;
      i += 1;
      continue;
    }

    if (state === 'regex') {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '[') {
        inRegexCharClass = true;
        i += 1;
        continue;
      }
      if (ch === ']') {
        inRegexCharClass = false;
        i += 1;
        continue;
      }
      if (ch === '/' && !inRegexCharClass) {
        i += 1;
        while (i < len && /[a-z]/i.test(source[i])) i += 1;
        state = 'code';
        lastTokenType = 'literal';
        lastTokenValue = 'regex';
        continue;
      }
      if (ch === '\n') line += 1;
      i += 1;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      const startLine = line;
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      comments.push({ kind: 'line', line: startLine });
      continue;
    }

    if (ch === '/' && next === '*') {
      const startLine = line;
      const isJsDoc = source[i + 2] === '*';
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      comments.push({ kind: isJsDoc ? 'jsdoc' : 'block', line: startLine });
      continue;
    }

    if (ch === '\'' || ch === '"') {
      state = 'string';
      quoteChar = ch;
      i += 1;
      continue;
    }

    if (ch === '`') {
      state = 'template';
      i += 1;
      continue;
    }

    if (ch === '/') {
      if (canStartRegex()) {
        state = 'regex';
        inRegexCharClass = false;
        i += 1;
        continue;
      }
      lastTokenType = 'punct';
      lastTokenValue = next === '=' ? '=' : '/';
      i += next === '=' ? 2 : 1;
      continue;
    }

    if (ch === '{') {
      if (templateBraceDepthStack.length > 0) {
        templateBraceDepthStack[templateBraceDepthStack.length - 1] += 1;
      }
      lastTokenType = 'punct';
      lastTokenValue = '{';
      i += 1;
      continue;
    }

    if (ch === '}') {
      if (templateBraceDepthStack.length > 0) {
        const top = templateBraceDepthStack[templateBraceDepthStack.length - 1];
        if (top === 0) {
          templateBraceDepthStack.pop();
          state = 'template';
          i += 1;
          continue;
        }
        templateBraceDepthStack[templateBraceDepthStack.length - 1] = top - 1;
      }
      lastTokenType = 'punct';
      lastTokenValue = '}';
      i += 1;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[A-Za-z0-9_$]/.test(source[end])) end += 1;
      const word = source.slice(i, end);
      lastTokenType = regexAllowedKeywords.has(word) ? 'keyword' : 'ident';
      lastTokenValue = word;
      i = end;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[0-9a-fA-FxXoObBn._eE+-]/.test(source[end])) {
        if ((source[end] === '+' || source[end] === '-') && !/[eE]/.test(source[end - 1])) break;
        end += 1;
      }
      lastTokenType = 'literal';
      lastTokenValue = 'number';
      i = end;
      continue;
    }

    if (ch === '=' && next === '>') {
      lastTokenType = 'punct';
      lastTokenValue = '=>';
      i += 2;
      continue;
    }
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      lastTokenType = 'postfix';
      lastTokenValue = ch + next;
      i += 2;
      continue;
    }
    if (ch === ')' || ch === ']') {
      lastTokenType = 'close';
      lastTokenValue = ch;
      i += 1;
      continue;
    }

    lastTokenType = 'punct';
    lastTokenValue = ch;
    i += 1;
  }

  return comments;
}

test('1. F-01: 默认 autoRebind=false + custom.enabled=true 时首次绑定与换端口重绑不失绑，首次外部模型对话不 404', async () => {
  const { server: officialUpstream } = createFakeOfficialUpstream({ rejectCustomModelsWith404: true });
  const { server: customProvider, seen: providerSeen } = createFakeCustomProvider();
  await new Promise((r) => officialUpstream.listen(0, '127.0.0.1', r));
  await new Promise((r) => customProvider.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${officialUpstream.address().port}`;
  const providerBaseUrl = `http://127.0.0.1:${customProvider.address().port}/v1`;

  let lsCloudCodeUrl = upstreamUrl;
  let extractedSlug = '';

  const createLsMock = (origin) => {
    const rpcLog = [];
    return {
      origin,
      rpcLog,
      async rpc(method, payload) {
        rpcLog.push({ method, payload });
        if (method === 'SetCloudCodeURL') {
          lsCloudCodeUrl = payload.url;
          return { ok: true };
        }
        if (method === 'GetUserStatus') {
          await sendHttpPost(lsCloudCodeUrl, '/v1internal:loadCodeAssist', '{}');
          const modelsRes = await sendHttpPost(lsCloudCodeUrl, '/v1internal:fetchAvailableModels', '{}');
          const parsed = JSON.parse(modelsRes.body);
          const slug = Object.keys(parsed.models || {}).find((k) => k.startsWith('cv-'));
          if (slug) extractedSlug = slug;
          lsCloudCodeUrl = upstreamUrl;
          return { ok: true };
        }
        return { ok: true };
      }
    };
  };

  const api1 = createLsMock('http://127.0.0.1:64101');
  const api2 = createLsMock('http://127.0.0.1:64102');

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    customModels: {
      enabled: true,
      providers: [{
        id: 'w51-provider',
        baseUrl: providerBaseUrl,
        protocol: 'responses',
        apiKey: 'w51-secret-key',
        models: [{ slot: 1610, id: 'w51-model' }]
      }]
    }
  });

  try {
    assert.equal(proxy.getStatus().autoRebind, false, '默认配置下 autoRebind 必须为 false');

    const started = await proxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: api1 }
    });
    assert.equal(started.ok, true);
    assert.equal(started.autoRebind, false);
    assert.equal(started.languageServerConnected, true);
    assert.deepEqual(
      api1.rpcLog.map((x) => x.method),
      ['SetCloudCodeURL', 'GetMendelFlags', 'GetUserStatus', 'SetCloudCodeURL'],
      '默认 autoRebind=false 时 GetUserStatus 后仍须无条件补发 SetCloudCodeURL'
    );
    assert.equal(lsCloudCodeUrl, started.localUrl, '首次绑定完成后 LS 必须停留在本地代理，绝不失绑回官方 ESF');
    assert.ok(extractedSlug.startsWith('cv-'), 'GetUserStatus 刷新后应成功暴露外部模型 slug');
    assert.equal(proxy.getStatus().customModels[0].catalogReady, true);

    const firstChat = await sendHttpPost(
      lsCloudCodeUrl,
      '/v1internal:streamGenerateContent',
      {
        model: extractedSlug,
        request: { contents: [{ role: 'user', parts: [{ text: 'hello w51' }] }] }
      },
      { authorization: 'Bearer native-token' }
    );
    assert.equal(firstChat.status, 200, '首次外部模型对话必须返回 200 而非官方 ESF 404');
    assert.match(firstChat.body, /w51-ok/);
    assert.equal(providerSeen.length, 1);

    lsCloudCodeUrl = upstreamUrl;
    const portRebind = await proxy.ensureLanguageServerBound({ api: api2, minIntervalMs: 0 });
    assert.equal(portRebind.ok, true);
    assert.equal(portRebind.rebound, true);
    assert.equal(portRebind.endpointChanged, true);
    assert.deepEqual(
      api2.rpcLog.map((x) => x.method),
      ['SetCloudCodeURL', 'GetMendelFlags', 'GetUserStatus', 'SetCloudCodeURL'],
      'autoRebind=false 换端口重绑刷新目录后也必须补发 SetCloudCodeURL'
    );
    assert.equal(lsCloudCodeUrl, started.localUrl, '换端口重绑后 LS 必须停留在本地代理');

    const postRebindChat = await sendHttpPost(
      lsCloudCodeUrl,
      '/v1internal:generateContent',
      {
        model: extractedSlug,
        request: { contents: [{ role: 'user', parts: [{ text: 'after port rebind' }] }] }
      },
      { authorization: 'Bearer native-token' }
    );
    assert.equal(postRebindChat.status, 200);
    assert.match(postRebindChat.body, /w51-ok/);
    assert.equal(providerSeen.length, 2);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => officialUpstream.close(r));
    await new Promise((r) => customProvider.close(r));
  }
});

test('2. F-02: GetUserStatus 挂起期间并发 proxy.stop({ restoreUpstream: true }) 绝不幽灵反绑已关闭死端口', async () => {
  const { server: officialUpstream } = createFakeOfficialUpstream({ rejectCustomModelsWith404: false });
  await new Promise((r) => officialUpstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${officialUpstream.address().port}`;

  let lsCloudCodeUrl = upstreamUrl;
  const rpcLog = [];
  let enteredGetUserStatusResolve = null;
  let releaseGetUserStatusResolve = null;
  const enteredGetUserStatus = new Promise((r) => { enteredGetUserStatusResolve = r; });
  const releaseGetUserStatus = new Promise((r) => { releaseGetUserStatusResolve = r; });

  const blockingApi = {
    origin: 'http://127.0.0.1:64201',
    async rpc(method, payload) {
      rpcLog.push({ method, url: payload?.url || null });
      if (method === 'SetCloudCodeURL') {
        lsCloudCodeUrl = payload.url;
        return { ok: true };
      }
      if (method === 'GetUserStatus') {
        enteredGetUserStatusResolve();
        await releaseGetUserStatus;
        return { ok: true };
      }
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    customModels: {
      enabled: true,
      providers: [{
        id: 'example',
        baseUrl: 'https://example.org/v1',
        protocol: 'responses',
        apiKey: 'demo-key',
        models: [{ slot: 1610, id: 'demo-model' }]
      }]
    }
  });

  try {
    const applyPromise = proxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: blockingApi }
    });

    await enteredGetUserStatus;
    const stopRes = await proxy.stop({ restoreUpstream: true, rpcOptions: { api: blockingApi } });
    assert.equal(stopRes.ok, true);
    assert.equal(lsCloudCodeUrl, upstreamUrl);

    releaseGetUserStatusResolve();
    const applyRes = await applyPromise;
    assert.equal(applyRes.ok, false);
    assert.equal(proxy.getStatus().running, false);
    assert.equal(proxy.getStatus().languageServerConnected, false);
    assert.equal(lsCloudCodeUrl, upstreamUrl, '并发 stop() 后绝不可再补发 SetCloudCodeURL 将 LS 反绑到已关闭死端口');

    const setCalls = rpcLog.filter((x) => x.method === 'SetCloudCodeURL');
    assert.equal(setCalls.length, 2, '只应有初始绑定与 stop 还原两次 SetCloudCodeURL，无第 3 次幽灵反绑');
    assert.equal(setCalls[1].url, upstreamUrl);

    const aliveCheck = await sendHttpPost(lsCloudCodeUrl, '/v1internal:loadCodeAssist', '{}');
    assert.equal(aliveCheck.status, 200, 'LS 当前端点必须正常连通官方上游，无 ECONNREFUSED');

    let enteredEnsureResolve = null;
    let releaseEnsureResolve = null;
    const enteredEnsure = new Promise((r) => { enteredEnsureResolve = r; });
    const releaseEnsure = new Promise((r) => { releaseEnsureResolve = r; });

    const fastApi = {
      origin: 'http://127.0.0.1:64202',
      async rpc(method, payload) {
        if (method === 'SetCloudCodeURL') lsCloudCodeUrl = payload.url;
        return { ok: true };
      }
    };
    const slowPortChangeApi = {
      origin: 'http://127.0.0.1:64203',
      async rpc(method, payload) {
        if (method === 'SetCloudCodeURL') {
          lsCloudCodeUrl = payload.url;
          return { ok: true };
        }
        if (method === 'GetUserStatus') {
          enteredEnsureResolve();
          await releaseEnsure;
          return { ok: true };
        }
        return { ok: true };
      }
    };

    const reStarted = await proxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: fastApi }
    });
    assert.equal(reStarted.ok, true);

    const ensurePromise = proxy.ensureLanguageServerBound({ api: slowPortChangeApi, minIntervalMs: 0 });
    await enteredEnsure;
    await proxy.stop({ restoreUpstream: true, rpcOptions: { api: slowPortChangeApi } });
    releaseEnsureResolve();
    const ensureRes = await ensurePromise;
    assert.equal(ensureRes.ok, false);
    assert.equal(ensureRes.reason, 'stopped_during_rebind');
    assert.equal(lsCloudCodeUrl, upstreamUrl, 'ensureLanguageServerBound 并发 stop 后也绝不可幽灵反绑死端口');
    assert.equal(proxy.getStatus().languageServerConnected, false);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => officialUpstream.close(r));
  }
});

test('3. F-04: 默认 1200ms 观察窗覆盖 400ms 串行 loadCodeAssist -> fetchAvailableModels 不抢跑重绑，且默认冷却与静默常量合规', async () => {
  const { server: officialUpstream } = createFakeOfficialUpstream({ rejectCustomModelsWith404: false });
  await new Promise((r) => officialUpstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${officialUpstream.address().port}`;

  const setCalls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindCooldownMs: 30,
    setCloudCodeUrlFn: async (u) => {
      setCalls.push(u);
      return { ok: true };
    }
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true
    });
    assert.equal(started.ok, true);
    assert.equal(setCalls.length, 1);

    await sleep(45);
    const lcaRes = await sendHttpPost(started.localUrl, '/v1internal:loadCodeAssist', '{}');
    assert.equal(lcaRes.status, 200);

    await sleep(400);
    const modelsRes = await sendHttpPost(started.localUrl, '/v1internal:fetchAvailableModels', '{}');
    assert.equal(modelsRes.status, 200);

    await sleep(1050);
    assert.equal(setCalls.length, 1, '400ms 串行 fetchAvailableModels 在默认 1200ms 观察窗内不得被抢跑重绑');
    assert.equal(proxy.getStatus().autoRebindCount, 0);

    const src = fs.readFileSync(path.join(ROOT, 'lib', 'cloudcode-proxy.js'), 'utf8');
    assert.match(src, /const DEFAULT_POST_AUTH_REBIND_DELAY_MS = 1200;/);
    assert.match(src, /const DEFAULT_POST_AUTH_REBIND_COOLDOWN_MS = 15000;/);
    assert.match(src, /const DEFAULT_TRAFFIC_STALE_AFTER_MS = 7 \* 60 \* 1000;/);
    assert.match(src, /const DEFAULT_CUSTOM_MODELS_TRAFFIC_STALE_AFTER_MS = 3 \* 60 \* 1000;/);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => officialUpstream.close(r));
  }
});

test('4. F-03 & F-05: 模拟真实 LS 异步回声下严格执行 1x -> 2x -> 4x 指数退避，二次补绑失败显式抛错重试，瞬态 refreshModelCatalog 不污染后续刷新', async () => {
  const { server: officialUpstream } = createFakeOfficialUpstream({ rejectCustomModelsWith404: false });
  await new Promise((r) => officialUpstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${officialUpstream.address().port}`;

  const echoTimers = [];
  const rpcCalls = [];
  const echoLsApi = {
    origin: 'http://127.0.0.1:64401',
    async rpc(method, payload) {
      rpcCalls.push({ method, payload, at: Date.now() });
      if (method === 'SetCloudCodeURL') {
        const target = payload.url;
        const t = setTimeout(() => {
          void sendHttpPost(target, '/v1internal:loadCodeAssist', '{}')
            .then(() => sendHttpPost(target, '/v1internal:fetchAvailableModels', '{}'))
            .catch(() => {});
        }, 5);
        t.unref?.();
        echoTimers.push(t);
      }
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    trafficStaleAfterMs: 65,
    postAuthRebindCooldownMs: 45,
    postAuthRebindDelayMs: 30
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: echoLsApi }
    });
    assert.equal(started.ok, true);
    assert.equal(rpcCalls.filter((x) => x.method === 'SetCloudCodeURL').length, 1);

    await sleep(80);
    const stale1 = await proxy.ensureLanguageServerBound({ api: echoLsApi, minIntervalMs: 0 });
    assert.equal(stale1.ok, true);
    assert.equal(stale1.rebound, true);
    assert.equal(stale1.trafficStale, true);
    assert.equal(rpcCalls.filter((x) => x.method === 'SetCloudCodeURL').length, 2);

    await sleep(80);
    const backedOff2x = await proxy.ensureLanguageServerBound({ api: echoLsApi, minIntervalMs: 0 });
    assert.equal(backedOff2x.ok, true);
    assert.equal(backedOff2x.rebound, false, '真实 LS 回声不得清零 consecutiveStaleRebinds，第 2 轮 1.2x 巡检必须受 2x 退避保护');
    assert.equal(rpcCalls.filter((x) => x.method === 'SetCloudCodeURL').length, 2);

    await sleep(65);
    const stale2 = await proxy.ensureLanguageServerBound({ api: echoLsApi, minIntervalMs: 0 });
    assert.equal(stale2.ok, true);
    assert.equal(stale2.rebound, true);
    assert.equal(stale2.trafficStale, true);
    assert.equal(rpcCalls.filter((x) => x.method === 'SetCloudCodeURL').length, 3);

    await sleep(145);
    const backedOff4x = await proxy.ensureLanguageServerBound({ api: echoLsApi, minIntervalMs: 0 });
    assert.equal(backedOff4x.ok, true);
    assert.equal(backedOff4x.rebound, false, '第 3 轮 2.2x 巡检必须受 4x 退避保护');

    const genRes = await sendHttpPost(started.localUrl, '/v1internal:generateContent', '{}');
    assert.equal(genRes.status, 200);
    await sleep(80);
    const staleAfterRealTraffic = await proxy.ensureLanguageServerBound({ api: echoLsApi, minIntervalMs: 0 });
    assert.equal(staleAfterRealTraffic.ok, true);
    assert.equal(staleAfterRealTraffic.rebound, true, '非回声真实生成流量必须重置退避计数回 1x');
  } finally {
    for (const t of echoTimers) clearTimeout(t);
    await proxy.stop({ restoreUpstream: false });
  }

  let secondSetFailuresRemaining = 1;
  let setCallCount = 0;
  const failRebindApi = {
    origin: 'http://127.0.0.1:64402',
    async rpc(method) {
      if (method === 'SetCloudCodeURL') {
        setCallCount += 1;
        if (setCallCount === 2 && secondSetFailuresRemaining > 0) {
          secondSetFailuresRemaining -= 1;
          throw new Error('ls_second_rebind_failed');
        }
      }
      return { ok: true };
    }
  };

  const failProxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    customModels: {
      enabled: true,
      providers: [{
        id: 'example',
        baseUrl: 'https://example.org/v1',
        protocol: 'responses',
        apiKey: 'demo-key',
        models: [{ slot: 1610, id: 'demo-model' }]
      }]
    }
  });

  try {
    const firstTry = await failProxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: failRebindApi }
    });
    assert.equal(firstTry.ok, false, '二次补发 SetCloudCodeURL 失败必须显式抛出而非吞掉');
    assert.match(String(firstTry.error || ''), /ls_second_rebind_failed/);
    assert.equal(failProxy.getStatus().languageServerConnected, false);
    assert.equal(failProxy.getStatus().boundLsEndpoint, null);

    setCallCount = 0;
    secondSetFailuresRemaining = 1;
    const bootHandle = failProxy.startBootRestore({
      overrides: {},
      syncLs: true,
      rpcOptions: { api: failRebindApi },
      retryDelaysMs: [20]
    });
    const bootRes = await bootHandle.promise;
    assert.equal(bootRes.ok, true, 'startBootRestore 捕获补绑异常后应自动重试并成功');
    assert.equal(failProxy.getStatus().bootRetryAttempt, 2);
    assert.equal(failProxy.getStatus().languageServerConnected, true);
  } finally {
    await failProxy.stop({ restoreUpstream: false });
  }

  const fnRpcLog = [];
  const fnProxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    trafficStaleAfterMs: 40,
    setCloudCodeUrlFn: async (u, rpcOpts) => {
      fnRpcLog.push({ url: u, refreshModelCatalog: rpcOpts?.refreshModelCatalog });
      return { ok: true };
    }
  });
  try {
    const st = await fnProxy.applyConfig({ enabled: true, overrides: { '*': 800000 }, syncLs: true, skipProbe: true });
    assert.equal(st.ok, true);
    await sleep(55);
    const staleFnRes = await fnProxy.ensureLanguageServerBound({ minIntervalMs: 0 });
    assert.equal(staleFnRes.ok, true);
    assert.equal(staleFnRes.rebound, true);
    assert.equal(fnRpcLog[1].refreshModelCatalog, false, 'setCloudCodeUrlFn 分支也必须透传 effectiveRefreshCatalog=false');
  } finally {
    await fnProxy.stop({ restoreUpstream: false });
  }

  const rpcLogA = [];
  const rpcLogB = [];
  const apiA = {
    origin: 'http://127.0.0.1:64403',
    async rpc(method) {
      rpcLogA.push(method);
      return { ok: true };
    }
  };
  const apiB = {
    origin: 'http://127.0.0.1:64404',
    async rpc(method) {
      rpcLogB.push(method);
      return { ok: true };
    }
  };
  const noPolluteProxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: true,
    postAuthRebindDelayMs: 25,
    postAuthRebindCooldownMs: 25,
    customModels: {
      enabled: true,
      providers: [{
        id: 'example',
        baseUrl: 'https://example.org/v1',
        protocol: 'responses',
        apiKey: 'demo-key',
        models: [{ slot: 1610, id: 'demo-model' }]
      }]
    }
  });
  try {
    const st = await noPolluteProxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: apiA, refreshModelCatalog: false }
    });
    assert.equal(st.ok, true);
    assert.ok(!rpcLogA.includes('GetUserStatus'), '显式瞬态 refreshModelCatalog=false 跳过当次目录刷新');

    const portSwitch = await noPolluteProxy.ensureLanguageServerBound({ api: apiB, minIntervalMs: 0 });
    assert.equal(portSwitch.ok, true);
    assert.equal(portSwitch.rebound, true);
    assert.deepEqual(
      rpcLogB,
      ['SetCloudCodeURL', 'GetMendelFlags', 'GetUserStatus', 'SetCloudCodeURL'],
      '瞬态 refreshModelCatalog=false 绝不可污染后续目录刷新'
    );

    const src = fs.readFileSync(path.join(ROOT, 'lib', 'cloudcode-proxy.js'), 'utf8');
    const rememberMatch = src.match(/function rememberBindRpcOptions\(rpcOptions\)\s*\{[\s\S]*?\n  \}/);
    assert.ok(rememberMatch, '应存在 rememberBindRpcOptions 定义');
    assert.equal(rememberMatch[0].includes('refreshModelCatalog'), false, 'rememberBindRpcOptions 不得持久化瞬态 refreshModelCatalog');
  } finally {
    await noPolluteProxy.stop({ restoreUpstream: false });
    await new Promise((r) => officialUpstream.close(r));
  }
});

test('5. F-07: 白名单涉及的 3 个 JS 文件词法级普通注释数严格为 0', () => {
  const sampleComments = scanOrdinaryJsComments([
    'const url = "https://example.org/a//b/*c*/";',
    'const tpl = `prefix ${1 / 2} // not a comment /* nope */`;',
    'const re = /https:\\/\\/foo\\/[/*]+/g;',
    'const val = 10 / 2 / 5;'
  ].join('\n'));
  assert.equal(sampleComments.length, 0, '词法扫描器不得误报字符串、模板字符串、正则与除法运算符');

  const files = [
    path.join(ROOT, 'lib', 'cloudcode-proxy.js'),
    path.join(ROOT, 'tests', 'meter-cloudcode-proxy-rebind.test.js'),
    path.join(ROOT, 'tests', 'meter-w51-pr582-audit-fixes.test.js')
  ];
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const hits = scanOrdinaryJsComments(content);
    assert.equal(
      hits.length,
      0,
      `${path.relative(ROOT, filePath)} 发现 ${hits.length} 处普通注释: ${JSON.stringify(hits.slice(0, 5))}`
    );
  }
});
