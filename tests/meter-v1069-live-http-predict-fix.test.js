'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
const NEXT_PROMPT_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
const BUNDLE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
const typingPredictorMod = require(path.join(ROOT, 'src', 'renderer', 'typing-predictor.js'));
const typingPredictionFxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));

function createTinyElement(tagName = 'div', id = '') {
  const attrs = new Map();
  if (id) attrs.set('id', id);
  const classSet = new Set();
  const children = [];
  const listeners = new Map();
  const el = {
    tagName: String(tagName).toUpperCase(),
    nodeType: 1,
    children,
    childNodes: children,
    parentElement: null,
    parentNode: null,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    isConnected: true,
    style: {},
    classList: {
      add(...xs) { xs.forEach((x) => x && classSet.add(String(x))); },
      remove(...xs) { xs.forEach((x) => classSet.delete(String(x))); },
      contains(x) { return classSet.has(String(x)); },
      toggle(x, force) {
        const k = String(x);
        if (force === true) { classSet.add(k); return true; }
        if (force === false) { classSet.delete(k); return false; }
        if (classSet.has(k)) { classSet.delete(k); return false; }
        classSet.add(k);
        return true;
      }
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { if (v) attrs.set('id', String(v)); else attrs.delete('id'); },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(c) {
      c.parentElement = this;
      c.parentNode = this;
      children.push(c);
      return c;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  return el;
}

function extractFunctionSource(src, signaturePrefix) {
  const idx = src.indexOf(signaturePrefix);
  assert.ok(idx >= 0, `未找到函数声明: ${signaturePrefix}`);
  const parenStart = src.indexOf('(', idx);
  assert.ok(parenStart > idx, `未找到参数列表左括号: ${signaturePrefix}`);
  let pDepth = 0;
  let parenEnd = -1;
  for (let i = parenStart; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') pDepth += 1;
    else if (ch === ')') {
      pDepth -= 1;
      if (pDepth === 0) { parenEnd = i; break; }
    }
  }
  assert.ok(parenEnd > parenStart, `未找到参数列表右括号: ${signaturePrefix}`);
  const braceStart = src.indexOf('{', parenEnd);
  assert.ok(braceStart > parenEnd, `未找到函数体左花括号: ${signaturePrefix}`);
  let depth = 0;
  let inStr = false;
  let q = '';
  let esc = false;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === q) inStr = false;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      inStr = true;
      q = ch;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl < 0) break;
      i = nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return src.slice(idx, i + 1);
      }
    }
  }
  throw new Error(`未能闭合函数体: ${signaturePrefix}`);
}

test('1. 源码与打包产物契约：resolveLiveHttpUrl 位于 postLiveHttpEndpoint 上方，且消除裸 fetch(resolveLiveHttpUrl(...))', () => {
  for (const [label, src] of [['src/renderer/main.js', MAIN_SRC], ['lib/meter-renderer.js', BUNDLE_SRC]]) {
    const resolveIdx = src.indexOf('function resolveLiveHttpUrl(');
    const postIdx = src.indexOf('async function postLiveHttpEndpoint(');
    assert.ok(resolveIdx > 0, `${label} 必须定义 resolveLiveHttpUrl`);
    assert.ok(postIdx > resolveIdx, `${label} 中 resolveLiveHttpUrl 必须定义在 postLiveHttpEndpoint 上方`);
    assert.equal(
      src.includes('fetch(resolveLiveHttpUrl('),
      false,
      `${label} 不得残留裸 fetch(resolveLiveHttpUrl(...)) 调用`
    );
    assert.match(
      src,
      /function ensureHostWorkspaceStyles\(\)\s*\{\s*if\s*\(state\.disposed\s*\|\|\s*state\.pluginSuspended\)\s*return;/,
      `${label} 的 ensureHostWorkspaceStyles 入口必须检查 state.disposed || state.pluginSuspended`
    );
    assert.match(
      src,
      /function applyCompactSilentHostShell\(\)\s*\{\s*if\s*\(!host\s*\|\|\s*state\.disposed\s*\|\|\s*state\.pluginSuspended\)\s*return;/,
      `${label} 的 applyCompactSilentHostShell 入口必须检查 state.pluginSuspended`
    );
    assert.match(
      src,
      /'\[class\*="@container\/titlebar"\] \[data-testid="pane-titlebar-toolbar"\] button,\[class\*="@container\/titlebar"\] \[data-testid="pane-titlebar-toolbar"\] \[role="button"\]\{flex-shrink:0 !important;white-space:nowrap !important;\}'/,
      `${label} 必须在常规态下为窄顶栏工具按钮注入单行防折行保护`
    );
  }
  assert.equal(
    NEXT_PROMPT_SRC.includes('fetch(resolveLiveHttpUrl('),
    false,
    'src/renderer/next-prompt.js 不得残留裸 fetch(resolveLiveHttpUrl(...)) 调用'
  );
  assert.match(
    NEXT_PROMPT_SRC,
    /postLiveHttpEndpoint\('\/predict-next-prompt',\s*payload\)/,
    'src/renderer/next-prompt.js 必须通过 postLiveHttpEndpoint 发送 /predict-next-prompt'
  );
});

test('2. 真实本地 HTTP 桥接验证：resolveLiveHttpUrl + postLiveHttpEndpoint + invokeWorkStepsBridge 完整鉴权、优先路由与回退', async () => {
  const received = [];
  const TOKEN = 'ag-native-sidecar-token-161';
  let workStepsMode = 'ok';

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      const tokenHdr = req.headers['x-ag-context-token'] || '';
      received.push({
        url: req.url,
        method: req.method,
        token: tokenHdr,
        body: bodyStr ? JSON.parse(bodyStr) : null
      });
      if (tokenHdr !== TOKEN) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'unauthorized_missing_token' }));
        return;
      }
      if (req.url === '/predict-next-prompt') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          suggestion: '并运行全部单元测试确认修复结果',
          model: 'external_provider:gpt-5-mini'
        }));
        return;
      }
      if (req.url === '/translate-work-steps') {
        if (workStepsMode === '404') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, translations: { 'Running tests': '正在运行测试' }, source: 'live-http' }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'unknown_route' }));
    });
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  try {
    const fnResolve = extractFunctionSource(MAIN_SRC, 'function resolveLiveHttpUrl(');
    const fnPost = extractFunctionSource(MAIN_SRC, 'async function postLiveHttpEndpoint(');
    const fnWorkSteps = extractFunctionSource(MAIN_SRC, 'async function invokeWorkStepsBridge(');

    const sandbox = {
      fetch,
      URL,
      AbortController,
      window: {
        __AGContextMeterLive: { port, token: TOKEN, nativePlugin: true }
      },
      hasHostTransport: () => false,
      invokeHostTransport: async () => ({ ok: true, source: 'host-transport' }),
      hasLiveHttpBridge: () => Boolean(sandbox.window.__AGContextMeterLive?.port && sandbox.window.__AGContextMeterLive?.token),
      shouldPreferLiveHost: (ipcAvailable) => !ipcAvailable
    };

    vm.runInNewContext(
      `${fnResolve}\n${fnPost}\n${fnWorkSteps}\nglobalThis.__out = { resolveLiveHttpUrl, postLiveHttpEndpoint, invokeWorkStepsBridge };`,
      sandbox
    );
    const { resolveLiveHttpUrl, postLiveHttpEndpoint, invokeWorkStepsBridge } = sandbox.__out;

    assert.equal(resolveLiveHttpUrl('/predict-next-prompt'), `http://127.0.0.1:${port}/predict-next-prompt`);
    assert.equal(resolveLiveHttpUrl('translate-work-steps'), `http://127.0.0.1:${port}/translate-work-steps`);
    sandbox.window.__AGContextMeterLive = {};
    assert.equal(resolveLiveHttpUrl('/predict-next-prompt'), '');
    sandbox.window.__AGContextMeterLive = { port, token: TOKEN, nativePlugin: true };

    const predRes = await postLiveHttpEndpoint('/predict-next-prompt', {
      mode: 'inline',
      draftPrefix: '请帮我检查改动',
      source: 'typing-predictor'
    });
    assert.equal(predRes.ok, true);
    assert.equal(predRes.suggestion, '并运行全部单元测试确认修复结果');
    assert.equal(received[received.length - 1].token, TOKEN);

    const wsRes = await invokeWorkStepsBridge('/translate-work-steps', 'translateWorkSteps', { texts: ['Running tests'] });
    assert.equal(wsRes.ok, true);
    assert.equal(wsRes.translations['Running tests'], '正在运行测试');
    assert.equal(received[received.length - 1].token, TOKEN);

    workStepsMode = '404';
    sandbox.shouldPreferLiveHost = () => true;
    let ipcFallbackCalled = 0;
    sandbox.window.contextMeterAPI = {
      translateWorkSteps: async (p) => {
        ipcFallbackCalled += 1;
        return { ok: true, translations: { 'Running tests': 'IPC 回退译文' }, count: p.texts.length };
      }
    };
    const wsFallbackRes = await invokeWorkStepsBridge('/translate-work-steps', 'translateWorkSteps', { texts: ['Running tests'] });
    assert.equal(ipcFallbackCalled, 1);
    assert.equal(wsFallbackRes.ok, true);
    assert.equal(wsFallbackRes.translations['Running tests'], 'IPC 回退译文');

    let hostTransportCalls = 0;
    sandbox.window.contextMeterAPI = undefined;
    sandbox.hasHostTransport = () => true;
    sandbox.invokeHostTransport = async (routePath, body) => {
      hostTransportCalls += 1;
      return { ok: true, routePath, source: body?.source || 'host-transport', suggestion: '来自宿主传输层建议' };
    };
    const htRes = await postLiveHttpEndpoint('/predict-next-prompt', { source: 'typing-predictor' });
    assert.equal(hostTransportCalls, 1);
    assert.equal(htRes.ok, true);
    assert.equal(htRes.suggestion, '来自宿主传输层建议');
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('3. typingPredictor 实时预测诊断与设置页错误回显生命周期：失败低调展示、成功自动清除、AbortError 静默忽略', async () => {
  const editorEl = createTinyElement('div', 'mock-editor');
  editorEl.setAttribute('data-lexical-editor', 'true');
  editorEl.setAttribute('contenteditable', 'true');
  editorEl.textContent = '请帮我分析一下';
  editorEl.contains = (n) => n === editorEl;
  editorEl.closest = () => null;

  const doc = {
    hidden: false,
    activeElement: editorEl,
    querySelectorAll: (selector) => selector.includes('[data-lexical-editor') ? [editorEl] : [],
    addEventListener() {},
    removeEventListener() {}
  };
  const win = {
    getSelection: () => ({ rangeCount: 0 }),
    addEventListener() {},
    removeEventListener() {}
  };

  let diagChangeEvents = 0;
  let mode = 'fail';
  let nowMs = 1_700_000_000_000;

  const ctrl = typingPredictorMod.createTypingPredictorController({
    document: doc,
    window: win,
    enabled: true,
    now: () => nowMs,
    getPredictBackend: () => 'external_models',
    getRouteId: () => 'route-161',
    getRecentTurns: () => [{ user: '你好', assistant: '已准备好检查代码。' }],
    onDiagnosticsChange: () => { diagChangeEvents += 1; },
    requestPrediction: async (_payload, opts) => {
      if (mode === 'abort') {
        const e = new Error('The operation was aborted');
        e.name = 'AbortError';
        throw e;
      }
      if (mode === 'fail') {
        return { ok: false, error: 'HTTP 502: external provider responses timeout' };
      }
      return { ok: true, suggestion: '这个报错的根因', model: 'responses-mini' };
    }
  });
  ctrl.start();

  const sec = createTinyElement('div', 'ag-ns-sec-typing-fx');
  const diagBox = createTinyElement('div', 'ag-tfx-predict-diag-error');
  diagBox.hidden = true;
  const diagText = createTinyElement('span', 'ag-tfx-predict-diag-error-text');
  const backendPanel = createTinyElement('div', 'ag-tfx-predict-backend-panel');
  const byIdMap = new Map([
    ['ag-ns-sec-typing-fx', sec],
    ['ag-tfx-predict-diag-error', diagBox],
    ['ag-tfx-predict-diag-error-text', diagText],
    ['ag-tfx-predict-backend-panel', backendPanel]
  ]);
  const settingsRoot = { getElementById: (id) => byIdMap.get(id) || null };

  typingPredictionFxMod.renderTypingPredictionSettings(
    settingsRoot,
    { enabled: false, predictEnabled: true, predictBackend: 'external_models' },
    { predictorDiagnostics: ctrl.getDiagnostics() }
  );
  assert.equal(diagBox.hidden, true);
  assert.equal(diagText.textContent, '');

  mode = 'abort';
  const abortRes = await ctrl.requestImmediateForTest(editorEl, 'inline', 'test');
  assert.equal(abortRes.aborted, true);
  assert.equal(ctrl.getDiagnostics().metrics.aiErrorCount, 0);
  assert.equal(ctrl.getDiagnostics().lastFailureReason, '');

  mode = 'fail';
  const failRes = await ctrl.requestImmediateForTest(editorEl, 'inline', 'test');
  assert.equal(failRes.ok, false);
  const diagAfterFail = ctrl.getDiagnostics();
  assert.equal(diagAfterFail.metrics.aiErrorCount, 1);
  assert.equal(diagAfterFail.lastFailureReason, 'HTTP 502: external provider responses timeout');
  assert.ok(diagChangeEvents >= 1, '预测失败应触发 onDiagnosticsChange 通知设置页刷新');

  typingPredictionFxMod.renderTypingPredictionSettings(
    settingsRoot,
    { enabled: false, predictEnabled: true, predictBackend: 'external_models' },
    { predictorDiagnostics: diagAfterFail }
  );
  assert.equal(diagBox.hidden, false, '存在最近失败原因时应在设置卡底部显示低调错误回显');
  assert.equal(diagText.textContent, 'AI Error: HTTP 502: external provider responses timeout');

  typingPredictionFxMod.renderTypingPredictionSettings(
    settingsRoot,
    { enabled: false, predictEnabled: true, predictBackend: 'local_only' },
    { predictorDiagnostics: diagAfterFail }
  );
  assert.equal(diagBox.hidden, true, 'local_only 模式下应隐藏 AI 请求错误条');

  nowMs += 70_000;
  mode = 'ok';
  const okRes = await ctrl.requestImmediateForTest(editorEl, 'inline', 'test');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.suggestion, '这个报错的根因');
  const diagAfterOk = ctrl.getDiagnostics();
  assert.equal(diagAfterOk.lastFailureReason, '', '预测成功后必须立即清空 lastFailureReason');
  assert.equal(diagAfterOk.metrics.aiSuccessCount, 1);

  typingPredictionFxMod.renderTypingPredictionSettings(
    settingsRoot,
    { enabled: false, predictEnabled: true, predictBackend: 'external_models' },
    { predictorDiagnostics: diagAfterOk }
  );
  assert.equal(diagBox.hidden, true, '后续请求成功后必须立即清除设置页错误回显');
  assert.equal(diagText.textContent, '');

  ctrl.dispose();
});

test('4. HTML 设置模板契约：预测后端配置区底部包含低调诊断错误容器且零硬编码未国际化中文', () => {
  const html = typingPredictionFxMod.buildTypingPredictionSettingsHtml();
  assert.match(html, /id="ag-tfx-predict-diag-error"[^>]*hidden/, '默认必须 hidden 隐藏');
  assert.match(html, /id="ag-tfx-predict-diag-error-text"/, '必须包含诊断文本节点');
  const css = typingPredictionFxMod.buildTypingPredictionSettingsCss();
  assert.match(css, /\.ag-tfx-diag-error\s*\{/, '必须包含诊断条样式');
});

test('5. 打包产物 lib/meter-renderer.js 原生插件模式端到端：无 contextMeterAPI 时真实携带 X-AG-Context-Token 调通 /predict-next-prompt 且零 ReferenceError', async () => {
  const TOKEN = 'ag-e2e-native-token-v1069';
  const hits = [];
  let failNext = false;

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      const tokenHdr = req.headers['x-ag-context-token'] || '';
      const parsed = bodyStr ? JSON.parse(bodyStr) : null;
      hits.push({ url: req.url, token: tokenHdr, body: parsed });
      if (req.url === '/predict-next-prompt') {
        if (tokenHdr !== TOKEN) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
          return;
        }
        if (failNext) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'responses_upstream_502' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          suggestion: '并把验证证据写入结果文件',
          model: 'external_provider:responses-mini'
        }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  try {
    const bundleResolve = extractFunctionSource(BUNDLE_SRC, 'function resolveLiveHttpUrl(');
    const bundlePost = extractFunctionSource(BUNDLE_SRC, 'async function postLiveHttpEndpoint(');
    const reqPredMatch = BUNDLE_SRC.match(/requestPrediction:\s*async\s*\(payload,\s*reqOpts\s*=\s*\{\}\)\s*=>\s*\{[\s\S]*?return\s*\{\s*ok:\s*false,\s*error:\s*'no_prediction_transport'\s*\};\s*\}/);
    assert.ok(reqPredMatch, 'lib/meter-renderer.js 中必须能定位完整的 typingPredictor requestPrediction 实现');
    const reqPredExpr = reqPredMatch[0].replace(/^requestPrediction:\s*/, '');

    const sandbox = {
      fetch,
      URL,
      AbortController,
      window: {
        __AGContextMeterLive: { port, token: TOKEN, nativePlugin: true }
      },
      hasHostTransport: () => false,
      invokeHostTransport: async () => ({ ok: false }),
      hasLiveHttpBridge: () => Boolean(sandbox.window.__AGContextMeterLive?.port && sandbox.window.__AGContextMeterLive?.token),
      shouldPreferLiveHost: (ipcAvailable) => !ipcAvailable
    };
    vm.runInNewContext(
      `${bundleResolve}\n${bundlePost}\nglobalThis.__reqPred = (${reqPredExpr});`,
      sandbox
    );

    const okOut = await sandbox.__reqPred({ mode: 'inline', draftPrefix: '请跑完单测', cascadeId: 'cid-161' }, {});
    assert.equal(okOut.ok, true, '原生插件模式下 requestPrediction 必须成功返回预测建议');
    assert.equal(okOut.suggestion, '并把验证证据写入结果文件');
    const predHit = hits.find((h) => h.url === '/predict-next-prompt');
    assert.ok(predHit, '必须向 /predict-next-prompt 发出真实 HTTP POST');
    assert.equal(predHit.token, TOKEN, '必须携带 X-AG-Context-Token 鉴权头');
    assert.equal(predHit.body.source, 'typing-predictor');

    failNext = true;
    const errOut = await sandbox.__reqPred({ mode: 'inline', draftPrefix: '请跑完单测', cascadeId: 'cid-161' }, {});
    assert.equal(errOut.ok, false);
    assert.match(String(errOut.error || ''), /responses_upstream_502/);

    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      () => sandbox.__reqPred({ mode: 'inline', draftPrefix: '请跑完单测' }, { signal: ac.signal }),
      (err) => err && err.name === 'AbortError'
    );
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

