'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fxMod = require('../src/renderer/typing-prediction-fx.js');
const predictorMod = require('../src/renderer/typing-predictor.js');
const settingsUiMod = require('../src/renderer/context-settings-ui.js');
const collector = require('../lib/meter-collector.js');
const nextPrompt = require('../lib/meter-next-prompt.js');

function createMiniElement(tagName, ownerDoc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    childNodes: [],
    hidden: false,
    disabled: false,
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    style: {},
    get children() {
      return el.childNodes.filter((n) => n.nodeType === 1);
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v || '')); },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return Boolean(force);
      }
    },
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get textContent() {
      return el.childNodes.map((c) => c.textContent).join('');
    },
    set textContent(v) {
      el.childNodes = [];
      const s = String(v ?? '');
      if (s.length > 0) {
        el.childNodes.push({
          nodeType: 3,
          nodeValue: s,
          textContent: s,
          parentElement: el
        });
      }
    },
    setAttribute(k, v) {
      attrs.set(String(k), String(v));
      if (k === 'class') el.className = String(v);
      if (k === 'value') el.value = String(v);
    },
    getAttribute(k) {
      if (k === 'class') return el.className || null;
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = el;
      el.childNodes.push(child);
      return child;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    focus() { ownerDoc.activeElement = el; },
    setSelectionRange(s, e) {
      el.selectionStart = s;
      el.selectionEnd = e;
    },
    matches(sel) {
      return String(sel || '').split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        let rest = s;
        const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
        if (tagM) {
          if (el.tagName !== tagM[0].toUpperCase()) return false;
          rest = rest.slice(tagM[0].length);
        }
        const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
        let m;
        while ((m = attrRe.exec(rest)) !== null) {
          const val = el.getAttribute(m[1].trim());
          if (m[2] === undefined) {
            if (val === null) return false;
          } else if (val !== m[2]) {
            return false;
          }
        }
        rest = rest.replace(attrRe, '');
        for (const idTok of (rest.match(/#[a-zA-Z0-9_-]+/g) || [])) {
          if (el.id !== idTok.slice(1)) return false;
        }
        rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
        for (const cTok of (rest.match(/\.[a-zA-Z0-9_-]+/g) || [])) {
          if (!el.classList.contains(cTok.slice(1))) return false;
        }
        return true;
      });
    },
    closest(sel) {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = el;
      if (typeof e.preventDefault !== 'function') {
        e.defaultPrevented = false;
        e.preventDefault = () => { e.defaultPrevented = true; };
      }
      if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => { };
      if (typeof e.stopImmediatePropagation !== 'function') e.stopImmediatePropagation = () => { };
      const set = listeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
      if (e.bubbles !== false && el.parentElement) {
        el.parentElement.dispatchEvent(e);
      } else if (e.bubbles !== false && ownerDoc && (el === ownerDoc.documentElement || el === ownerDoc.body)) {
        ownerDoc.dispatchEvent(e);
      }
      return !e.defaultPrevented;
    }
  };
  return el;
}

function createMiniDoc() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) { return createMiniElement(tag, doc); },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of (n.children || [])) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.documentElement = createMiniElement('html', doc);
  doc.body = createMiniElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('1. 配置归一化、meter-collector 往返持久化与 localStorage 不泄漏明文 predictCustomApiKey', () => {
  const normalized = fxMod.normalizeTypingPredictionFxConfig({
    predictEnabled: true,
    predictBackend: 'custom_endpoint',
    predictExternalModel: '  ',
    predictCustomBaseUrl: '  http://127.0.0.1:11434/v1///  ',
    predictCustomModel: '  qwen2.5-coder:1.5b  ',
    predictCustomApiKey: '  sk-secret-predict-key-999  ',
    predictStrictIsolation: false
  });
  assert.equal(normalized.predictBackend, 'custom_endpoint');
  assert.equal(normalized.predictExternalModel, 'auto');
  assert.equal(normalized.predictCustomBaseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(normalized.predictCustomModel, 'qwen2.5-coder:1.5b');
  assert.equal(normalized.predictCustomApiKey, 'sk-secret-predict-key-999');
  assert.equal(normalized.predictStrictIsolation, false);

  // 非法 predictBackend 回退 host_account，predictStrictIsolation 默认 true
  const fallback = fxMod.normalizeTypingPredictionFxConfig({
    predictBackend: 'evil_backend',
    predictStrictIsolation: 'nope'
  });
  assert.equal(fallback.predictBackend, 'host_account');
  assert.equal(fallback.predictStrictIsolation, true);

  // stripTypingPredictionFxSecrets 严格剥离明文 API Key，确保 localStorage / BroadcastChannel 绝不泄露
  const stripped = fxMod.stripTypingPredictionFxSecrets(normalized);
  assert.equal(Object.prototype.hasOwnProperty.call(stripped, 'predictCustomApiKey'), false);
  assert.equal(JSON.stringify(stripped).includes('sk-secret-predict-key-999'), false);
  assert.equal(stripped.predictCustomBaseUrl, 'http://127.0.0.1:11434/v1');

  // 验证 main.js 持久化源码已通过 stripTypingPredictionFxSecretsForLocal 剥离 localStorage 与 BroadcastChannel
  const mainSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /localStorage\.setItem\(TYPING_PREDICTION_FX_LOCAL_KEY,\s*JSON\.stringify\(stripTypingPredictionFxSecretsForLocal\(/);
  assert.match(mainSrc, /typingPredictionFxChannel\?\.postMessage\?\.\(\{\s*type:\s*'typingPredictionFxUpdate',\s*config:\s*safeLocalCopy\s*\}\)/);

  // meter-collector.js savePluginSettings / getPluginSettings 往返持久化
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-predict-backend-'));
  try {
    const settingsPath = path.join(tmpDir, 'settings.json');
    collector.savePluginSettings({
      typingPredictionFx: {
        predictEnabled: true,
        predictBackend: 'external_models',
        predictExternalModel: 'deepseek-official::deepseek-chat',
        predictCustomBaseUrl: 'https://api.example.com/v1///',
        predictCustomModel: 'deepseek-chat',
        predictCustomApiKey: 'sk-persisted-in-settings-json',
        predictStrictIsolation: true
      }
    }, { settingsPath });

    const loaded = collector.getPluginSettings({ settingsPath });
    assert.equal(loaded.typingPredictionFx.predictBackend, 'external_models');
    assert.equal(loaded.typingPredictionFx.predictExternalModel, 'deepseek-official::deepseek-chat');
    assert.equal(loaded.typingPredictionFx.predictCustomBaseUrl, 'https://api.example.com/v1');
    assert.equal(loaded.typingPredictionFx.predictCustomModel, 'deepseek-chat');
    assert.equal(loaded.typingPredictionFx.predictCustomApiKey, 'sk-persisted-in-settings-json');
    assert.equal(loaded.typingPredictionFx.predictStrictIsolation, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. local_only 模式：前端第 1 层本地补全正常弹窗并可 Tab 采纳，AI 请求严格为 0；后端短路 0 请求', async () => {
  const doc = createMiniDoc();
  const timers = new Map();
  let nextTimerId = 1;
  let aiCallCount = 0;

  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  const textarea = doc.createElement('textarea');
  composer.appendChild(textarea);
  doc.body.appendChild(composer);
  textarea.focus();

  const win = {
    addEventListener(type, fn) { doc.addEventListener(type, fn); },
    removeEventListener(type, fn) { doc.removeEventListener(type, fn); }
  };

  const ctrl = predictorMod.createTypingPredictorController({
    document: doc,
    window: win,
    enabled: true,
    debounceMs: 120,
    getPredictBackend: () => 'local_only',
    getRecentTurns: () => [
      { role: 'user', text: '请帮我运行 tests/meter-predict-backend-isolation.test.js' },
      { role: 'assistant', text: '已执行 npm run build:renderer 并验证完成。' }
    ],
    setTimeout: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    requestPrediction: async () => {
      aiCallCount += 1;
      return { ok: true, suggestion: 'SHOULD_NEVER_CALL' };
    }
  });
  ctrl.start();

  // 1) 空框聚焦：不设 AI 防抖定时器，AI 请求严格为 0
  textarea.value = '';
  textarea.dispatchEvent({ type: 'focusin' });
  for (const fn of Array.from(timers.values())) fn();
  timers.clear();
  assert.equal(aiCallCount, 0, 'local_only 空框聚焦不得触发 AI 请求');

  // 2) 轮次完成通知：直接短路，AI 请求严格为 0
  const turnRes = await ctrl.notifyTurnCompleted({ editorEl: textarea });
  assert.equal(turnRes.skipped, true);
  assert.equal(turnRes.reason, 'local_only_mode');
  assert.equal(aiCallCount, 0);

  // 3) 输入匹配第 1 层本地常用短语前缀 -> 瞬时弹出幽灵字，停顿超过防抖后 AI 请求仍为 0，按 Tab 无损采纳
  textarea.value = '请帮我检查';
  textarea.selectionStart = textarea.value.length;
  textarea.selectionEnd = textarea.value.length;
  textarea.dispatchEvent({ type: 'input' });

  const activeSug = ctrl.getActiveSuggestion(textarea);
  assert.ok(activeSug.length > 0, 'local_only 应保留第 1 层本地瞬时前缀补全');
  assert.equal(timers.size, 0, 'local_only 不应启动第 2 层 AI 续写防抖定时器');
  assert.equal(aiCallCount, 0);

  const tabEv = {
    type: 'keydown',
    key: 'Tab',
    target: textarea,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { },
    stopImmediatePropagation() { }
  };
  textarea.dispatchEvent(tabEv);
  assert.equal(tabEv.defaultPrevented, true, 'local_only 命中本地补全后按 Tab 应采纳');
  assert.equal(textarea.value, `请帮我检查${activeSug}`);
  assert.equal(ctrl.getDiagnostics().metrics.aiRequestCount, 0);
  assert.equal(aiCallCount, 0);

  ctrl.dispose();

  // 4) 后端 predictNextPromptAsync 在 local_only 下严格 0 请求短路（含 inline 与 enhanced）
  let backendFetchCount = 0;
  const backendInline = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我检查' },
    {
      mode: 'inline',
      predictBackend: 'local_only',
      fetch: async () => { backendFetchCount += 1; throw new Error('must not fetch'); }
    }
  );
  assert.equal(backendInline.ok, true);
  assert.equal(backendInline.abstained, true);
  assert.equal(backendInline.reason, 'local_only_mode');
  assert.equal(backendInline.transport, 'local_only');
  assert.equal(backendInline.requestCount, 0);

  const backendEnhanced = await nextPrompt.predictNextPromptAsync(
    {
      turns: [
        { role: 'user', text: '跑一下测试' },
        { role: 'assistant', text: '测试全部通过，是否提交代码？' }
      ]
    },
    {
      predictBackend: 'local_only',
      fetch: async () => { backendFetchCount += 1; throw new Error('must not fetch'); }
    }
  );
  assert.equal(backendEnhanced.ok, true);
  assert.equal(backendEnhanced.abstained, true);
  assert.equal(backendEnhanced.transport, 'local_only');
  assert.equal(backendEnhanced.requestCount, 0);
  assert.equal(backendFetchCount, 0);
});

test('3. external_models 模式：未开全局替换也可调用，支持 auto 优选轻量模型与显式指定模型（inline + enhanced）', async () => {
  const customModelsConfig = {
    enabled: false, // 全局槽位替换关闭，但已录入有效服务商
    providers: [
      {
        id: 'ds-official',
        name: 'DeepSeek',
        protocol: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-ds-test-key',
        enabled: true,
        models: [
          { id: 'deepseek-reasoner', upstreamId: 'deepseek-reasoner', label: 'DeepSeek R1' },
          { id: 'deepseek-chat', upstreamId: 'deepseek-chat', label: 'DeepSeek Chat' }
        ]
      },
      {
        id: 'anthropic-main',
        name: 'Claude',
        protocol: 'claude',
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: 'sk-ant-test-key',
        enabled: true,
        models: [
          { id: 'claude-3-5-haiku', upstreamId: 'claude-3-5-haiku-latest', label: 'Claude Haiku' }
        ]
      }
    ]
  };

  // A) auto 模式下自动优选 deepseek-chat（100 分）而非 deepseek-reasoner（10 分），inline 续写走外部端点
  const calls = [];
  const mockFetch = async (url, init) => {
    const parsedBody = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body: parsedBody });
    if (String(url).includes('anthropic')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ content: [{ type: 'text', text: '提交本次修改并推送分支' }] }),
        text: async () => JSON.stringify({ content: [{ type: 'text', text: '提交本次修改并推送分支' }] })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '一下构建产物并运行回归单测' } }],
        usage: { prompt_tokens: 32, completion_tokens: 12, total_tokens: 44 }
      }),
      text: async () => JSON.stringify({
        choices: [{ message: { content: '一下构建产物并运行回归单测' } }],
        usage: { prompt_tokens: 32, completion_tokens: 12, total_tokens: 44 }
      })
    };
  };

  const inlineRes = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我检查' },
    {
      mode: 'inline',
      predictBackend: 'external_models',
      predictExternalModel: 'auto',
      predictStrictIsolation: true,
      customModelsConfig,
      fetch: mockFetch,
      proxyConfigOptions: { proxyUrl: '' }
    }
  );

  assert.equal(inlineRes.ok, true);
  assert.equal(inlineRes.transport, 'external_models');
  assert.equal(inlineRes.model, 'deepseek-chat');
  assert.equal(inlineRes.suggestion, '一下构建产物并运行回归单测');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(calls[0].headers.Authorization, 'Bearer sk-ds-test-key');
  assert.equal(calls[0].body.max_tokens, 64);

  // B) 显式指定 anthropic-main::claude-3-5-haiku-latest，enhanced 空框预测走 Claude /messages 协议
  const enhancedRes = await nextPrompt.predictNextPromptAsync(
    {
      cascadeId: 'sess-ext-01',
      turns: [
        { role: 'user', text: '请跑一下单测' },
        { role: 'assistant', text: '全部 12 项单元测试已经通过，代码工作区干净。' }
      ]
    },
    {
      predictBackend: 'external_models',
      predictExternalModel: 'anthropic-main::claude-3-5-haiku-latest',
      predictStrictIsolation: true,
      customModelsConfig,
      fetch: mockFetch,
      proxyConfigOptions: { proxyUrl: '' }
    }
  );

  assert.equal(enhancedRes.ok, true);
  assert.equal(enhancedRes.transport, 'external_models');
  assert.equal(enhancedRes.model, 'claude-3-5-haiku-latest');
  assert.equal(enhancedRes.suggestion, '提交本次修改并推送分支');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[1].headers['x-api-key'], 'sk-ant-test-key');
  assert.equal(calls[1].headers['anthropic-version'], '2023-06-01');
  assert.equal(calls[1].body.max_tokens, 96);
});

test('4. custom_endpoint 模式：本地免 Key Ollama 直连免代理拦截 + 远程 https 带 Bearer Key', async () => {
  // 场景 A：仅填 http://127.0.0.1:11434（无 /v1、无 apiKey），同时故意配置一个坏代理地址，验证本地回环直连不受阻断
  const ollamaCalls = [];
  const ollamaFetch = async (url, init) => {
    ollamaCalls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '并验证 Ollama 离线续写结果' } }]
      })
    };
  };

  const resA = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我运行测试' },
    {
      mode: 'inline',
      predictBackend: 'custom_endpoint',
      predictCustomBaseUrl: 'http://127.0.0.1:11434',
      predictCustomModel: 'qwen2.5-coder:1.5b',
      predictCustomApiKey: '',
      predictStrictIsolation: true,
      proxyConfigOptions: { proxyUrl: 'http://127.0.0.1:1' },
      fetch: ollamaFetch
    }
  );
  assert.equal(resA.ok, true);
  assert.equal(resA.transport, 'custom_endpoint');
  assert.equal(resA.model, 'qwen2.5-coder:1.5b');
  assert.equal(resA.suggestion, '并验证 Ollama 离线续写结果');
  assert.equal(ollamaCalls.length, 1);
  assert.equal(ollamaCalls[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(Object.prototype.hasOwnProperty.call(ollamaCalls[0].headers, 'Authorization'), false, '无 apiKey 时不携带 Authorization 头');

  // 场景 B：带 /v1 后缀 http://127.0.0.1:11434/v1 自动拼为 /v1/chat/completions
  const candB = nextPrompt.resolveCustomEndpointCandidate({
    predictCustomBaseUrl: 'http://127.0.0.1:11434/v1/',
    predictCustomModel: 'qwen2.5-coder:1.5b',
    predictCustomApiKey: ''
  });
  assert.equal(candB.ok, true);
  assert.equal(candB.candidate.url, 'http://127.0.0.1:11434/v1/chat/completions');

  // 场景 C：远程 https:// OpenAI 兼容端点正确携带 Authorization: Bearer
  const remoteCalls = [];
  const resC = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: 'check build' },
    {
      mode: 'inline',
      predictBackend: 'custom_endpoint',
      predictCustomBaseUrl: 'https://openrouter.ai/api/v1',
      predictCustomModel: 'openai/gpt-4o-mini',
      predictCustomApiKey: 'sk-or-v1-remote-secret',
      predictStrictIsolation: true,
      proxyConfigOptions: { proxyUrl: '' },
      fetch: async (url, init) => {
        remoteCalls.push({ url, headers: init.headers });
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: ' output and run tests' } }] }),
          text: async () => JSON.stringify({ choices: [{ message: { content: ' output and run tests' } }] })
        };
      }
    }
  );
  assert.equal(resC.ok, true);
  assert.equal(remoteCalls.length, 1);
  assert.equal(remoteCalls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(remoteCalls[0].headers.Authorization, 'Bearer sk-or-v1-remote-secret');
});

test('5. 严格主账号隔离物理断言：外部 500/超时/未配置绝不回退主账号，仅显式关闭严格隔离时允许回退', async () => {
  nextPrompt.resetCloudCodeCooldownForTest();
  const baseTurns = [
    { role: 'user', text: '检查一下修改后的测试' },
    { role: 'assistant', text: '已经完成修改，准备执行验证。' }
  ];

  // A) custom_endpoint 返回 HTTP 500 + strictIsolation=true -> 绝不调用 CloudCode 或 GetModelResponse
  let cloudOrHostCalls = 0;
  let connectCalls = 0;
  const fail500Res = await nextPrompt.predictNextPromptAsync(
    { turns: baseTurns },
    {
      predictBackend: 'custom_endpoint',
      predictCustomBaseUrl: 'http://127.0.0.1:11434/v1',
      predictCustomModel: 'qwen2.5-coder:1.5b',
      predictStrictIsolation: true,
      directGoogleInternalApiEnabled: true,
      accessToken: 'ya29.host-account-token-must-never-touch',
      allowGetModelResponseFallback: true,
      connect: async () => {
        connectCalls += 1;
        return { call: async () => ({ response: 'HOST_LEAK' }) };
      },
      fetch: async (url) => {
        if (String(url).includes('cloudcode') || String(url).includes('v1internal')) {
          cloudOrHostCalls += 1;
        }
        return { ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }) };
      }
    }
  );
  assert.equal(fail500Res.ok, false);
  assert.equal(fail500Res.abstained, true);
  assert.equal(fail500Res.strictIsolated, true);
  assert.equal(fail500Res.transport, 'custom_endpoint');
  assert.equal(cloudOrHostCalls, 0, '严格隔离下绝不可触碰 CloudCode');
  assert.equal(connectCalls, 0, '严格隔离下绝不可回退调用宿主 GetModelResponse');

  // B) external_models 请求超时 + strictIsolation=true -> 严格隔离静默弃权
  const timeoutRes = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我检查' },
    {
      mode: 'inline',
      predictBackend: 'external_models',
      predictExternalModel: 'auto',
      predictStrictIsolation: true,
      directGoogleInternalApiEnabled: true,
      accessToken: 'ya29.host-token',
      allowGetModelResponseFallback: true,
      customModelsConfig: {
        enabled: false,
        providers: [{
          id: 'local-ds',
          protocol: 'chat',
          baseUrl: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          models: [{ id: 'qwen2.5-coder:1.5b' }]
        }]
      },
      connect: async () => {
        connectCalls += 1;
        return { call: async () => ({ response: 'HOST_LEAK' }) };
      },
      fetch: async () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      }
    }
  );
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.abstained, true);
  assert.equal(timeoutRes.strictIsolated, true);
  assert.equal(timeoutRes.reason, 'external_timeout');
  assert.equal(connectCalls, 0);

  // C) custom_endpoint 未配置 + strictIsolation=true -> requestCount=0 且不触碰主账号
  const uncfgRes = await nextPrompt.predictNextPromptAsync(
    { turns: baseTurns },
    {
      predictBackend: 'custom_endpoint',
      predictCustomBaseUrl: '',
      predictCustomModel: '',
      predictStrictIsolation: true,
      directGoogleInternalApiEnabled: true,
      accessToken: 'ya29.host-token',
      allowGetModelResponseFallback: true,
      connect: async () => {
        connectCalls += 1;
        return { call: async () => ({ response: 'HOST_LEAK' }) };
      }
    }
  );
  assert.equal(uncfgRes.ok, false);
  assert.equal(uncfgRes.abstained, true);
  assert.equal(uncfgRes.strictIsolated, true);
  assert.equal(uncfgRes.reason, 'custom_endpoint_not_configured');
  assert.equal(uncfgRes.requestCount, 0);
  assert.equal(connectCalls, 0);

  // D) 显式关闭 predictStrictIsolation=false 时允许受控回退到主账号链路
  const fallbackRes = await nextPrompt.predictNextPromptAsync(
    { turns: baseTurns },
    {
      predictBackend: 'custom_endpoint',
      predictCustomBaseUrl: 'http://127.0.0.1:11434/v1',
      predictCustomModel: 'qwen2.5-coder:1.5b',
      predictStrictIsolation: false,
      directGoogleInternalApiEnabled: false,
      allowGetModelResponseFallback: true,
      fetch: async () => ({ ok: false, status: 500, json: async () => ({ error: 'offline' }) }),
      connect: async () => {
        connectCalls += 1;
        return { call: async () => ({ response: '请开始运行完整回归测试' }) };
      }
    }
  );
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.transport, 'get_model_response_fallback');
  assert.equal(fallbackRes.suggestion, '请开始运行完整回归测试');
  assert.equal(connectCalls, 1, '仅当显式关闭严格隔离时才允许回退宿主通道');
});

test('6. 设置页 4 档后端条件行切换、光束关闭不遮挡后端配置与 Google 风险弹窗智能免打扰', () => {
  // 1) 样式字体红线检查：严禁 font-weight >= 600 或硬编码 SF Pro Rounded
  const css = fxMod.buildTypingPredictionSettingsCss();
  assert.equal(/font-weight\s*:\s*(?:[6-9]\d\d|bold)\b/i.test(css), false, '设置页 CSS 严禁 font-weight >= 600');
  assert.equal(/SF Pro Rounded/i.test(css), false, '设置页 CSS 严禁硬编码 SF Pro Rounded');

  // 2) 设置页条件行 DOM 渲染与切换
  const doc = createMiniDoc();
  const sec = doc.createElement('div');
  sec.id = 'ag-ns-sec-typing-fx';
  doc.body.appendChild(sec);

  const panel = doc.createElement('div');
  panel.id = 'ag-tfx-predict-backend-panel';
  panel.hidden = true;
  sec.appendChild(panel);

  const selBackend = doc.createElement('select');
  selBackend.id = 'ag-tfx-sel-predictBackend';
  for (const v of ['host_account', 'external_models', 'custom_endpoint', 'local_only']) {
    const opt = doc.createElement('option');
    opt.value = v;
    opt.setAttribute('value', v);
    selBackend.appendChild(opt);
  }
  panel.appendChild(selBackend);

  const rowExt = doc.createElement('div');
  rowExt.id = 'ag-tfx-row-predict-ext-model';
  rowExt.hidden = true;
  const selExtModel = doc.createElement('select');
  selExtModel.id = 'ag-tfx-sel-predictExternalModel';
  rowExt.appendChild(selExtModel);
  const emptyHint = doc.createElement('div');
  emptyHint.id = 'ag-tfx-ext-models-empty-hint';
  emptyHint.hidden = true;
  rowExt.appendChild(emptyHint);
  panel.appendChild(rowExt);

  const rowCustom = doc.createElement('div');
  rowCustom.id = 'ag-tfx-row-predict-custom-endpoint';
  rowCustom.hidden = true;
  panel.appendChild(rowCustom);

  const rowStrict = doc.createElement('div');
  rowStrict.id = 'ag-tfx-row-predict-strict-isolation';
  rowStrict.hidden = true;
  const swStrict = doc.createElement('button');
  swStrict.id = 'ag-tfx-sw-predictStrictIsolation';
  swStrict.setAttribute('aria-checked', 'true');
  rowStrict.appendChild(swStrict);
  panel.appendChild(rowStrict);

  let cfg = fxMod.normalizeTypingPredictionFxConfig({
    enabled: false, // 故意关闭光束，仅开智能续写预测
    predictEnabled: true,
    predictBackend: 'host_account'
  });

  fxMod.initTypingPredictionSettings(doc, {
    onPatch: (p) => {
      cfg = fxMod.normalizeTypingPredictionFxConfig({ ...cfg, ...p });
      fxMod.renderTypingPredictionSettings(doc, cfg, {
        externalModelsList: [{ value: 'ds::deepseek-chat', label: 'DeepSeek · deepseek-chat' }]
      });
    }
  });

  // host_account：后端面板可见（即使 enabled=false），三个条件行全部隐藏
  fxMod.renderTypingPredictionSettings(doc, cfg);
  assert.equal(panel.hidden, false, 'predictEnabled=true 且 enabled=false 时推理后端区块必须可见');
  assert.equal(rowExt.hidden, true);
  assert.equal(rowCustom.hidden, true);
  assert.equal(rowStrict.hidden, true);

  // 切换到 external_models：显示指定模型行 + 严格隔离行，隐藏自定义端点行
  selBackend.value = 'external_models';
  selBackend.dispatchEvent({ type: 'change' });
  assert.equal(rowExt.hidden, false);
  assert.equal(rowCustom.hidden, true);
  assert.equal(rowStrict.hidden, false);
  assert.equal(selExtModel.children.length, 2, '应加载 auto 与外部模型选项');

  // 切换到 custom_endpoint：显示自定义端点行 + 严格隔离行，隐藏指定模型行
  selBackend.value = 'custom_endpoint';
  selBackend.dispatchEvent({ type: 'change' });
  assert.equal(rowExt.hidden, true);
  assert.equal(rowCustom.hidden, false);
  assert.equal(rowStrict.hidden, false);

  // 切换到 local_only：隐藏全部外部条件行
  selBackend.value = 'local_only';
  selBackend.dispatchEvent({ type: 'change' });
  assert.equal(rowExt.hidden, true);
  assert.equal(rowCustom.hidden, true);
  assert.equal(rowStrict.hidden, true);

  // 关闭 predictEnabled：整个推理后端面板自动收起
  cfg = fxMod.normalizeTypingPredictionFxConfig({ ...cfg, predictEnabled: false });
  fxMod.renderTypingPredictionSettings(doc, cfg);
  assert.equal(panel.hidden, true);

  // 3) doesPredictionTouchGoogleDirectApi 与设置页 nextPromptEnabled 风险弹窗智能免打扰
  assert.equal(settingsUiMod.doesPredictionTouchGoogleDirectApi({ typingPredictionFx: { predictBackend: 'host_account', predictStrictIsolation: true } }), true);
  assert.equal(settingsUiMod.doesPredictionTouchGoogleDirectApi({ typingPredictionFx: { predictBackend: 'local_only', predictStrictIsolation: true } }), false);
  assert.equal(settingsUiMod.doesPredictionTouchGoogleDirectApi({ typingPredictionFx: { predictBackend: 'external_models', predictStrictIsolation: true } }), false);
  assert.equal(settingsUiMod.doesPredictionTouchGoogleDirectApi({ typingPredictionFx: { predictBackend: 'custom_endpoint', predictStrictIsolation: true } }), false);
  assert.equal(settingsUiMod.doesPredictionTouchGoogleDirectApi({ typingPredictionFx: { predictBackend: 'custom_endpoint', predictStrictIsolation: false } }), true);

  // 验证真实点击 nextPromptEnabled 开关在严格隔离外部后端下直接放行不弹 ag-ns-direct-query-confirm
  const nsDoc = createMiniDoc();
  const root = nsDoc.createElement('div');
  root.id = 'ag-ns-root';
  nsDoc.body.appendChild(root);

  const swNextPrompt = nsDoc.createElement('button');
  swNextPrompt.id = 'ag-ns-sw-nextPromptEnabled';
  swNextPrompt.setAttribute('data-ag-ns-switch', 'nextPromptEnabled');
  swNextPrompt.setAttribute('aria-checked', 'false');
  root.appendChild(swNextPrompt);

  const dqModal = nsDoc.createElement('div');
  dqModal.id = 'ag-ns-direct-query-confirm';
  dqModal.hidden = true;
  root.appendChild(dqModal);

  const emitted = [];
  settingsUiMod.initContextSettingsUI(nsDoc, {
    onChange: (key, val) => emitted.push({ key, val })
  });

  // 场景 1：local_only 且 directBackupAccountQuotaQueryEnabled=false -> 不弹风险确认框，直接开启
  settingsUiMod.renderContextSettingsUI(nsDoc, {
    settings: {
      nextPromptEnabled: false,
      directBackupAccountQuotaQueryEnabled: false,
      typingPredictionFx: { predictBackend: 'local_only', predictStrictIsolation: true }
    }
  });
  swNextPrompt.dispatchEvent({ type: 'click' });
  assert.equal(dqModal.hidden, true, 'local_only 下开启 nextPromptEnabled 不得弹 Google 风险弹窗');
  assert.deepEqual(emitted.at(-1), { key: 'nextPromptEnabled', val: true });

  // 场景 2：custom_endpoint + 严格隔离，开启后同步渲染状态保持 is-on
  settingsUiMod.renderContextSettingsUI(nsDoc, {
    settings: {
      nextPromptEnabled: true,
      directBackupAccountQuotaQueryEnabled: false,
      typingPredictionFx: { predictBackend: 'custom_endpoint', predictStrictIsolation: true }
    }
  });
  assert.equal(swNextPrompt.getAttribute('aria-checked'), 'true', '严格隔离外部后端下即使未开直连授权，nextPromptEnabled 也应保持开启态');

  // 场景 3：切回 host_account 且未开直连授权 -> 必须拦截弹出 Google 风险确认框
  settingsUiMod.renderContextSettingsUI(nsDoc, {
    settings: {
      nextPromptEnabled: false,
      directBackupAccountQuotaQueryEnabled: false,
      typingPredictionFx: { predictBackend: 'host_account', predictStrictIsolation: true }
    }
  });
  const countBefore = emitted.length;
  swNextPrompt.dispatchEvent({ type: 'click' });
  assert.equal(dqModal.hidden, false, 'host_account 且未开直连授权时开启 nextPromptEnabled 应弹出 Google 风险确认框');
  assert.equal(emitted.length, countBefore);
});
