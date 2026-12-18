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
    get parentNode() { return el.parentElement; },
    set parentNode(v) { el.parentElement = v; },
    get nextSibling() {
      const p = el.parentElement;
      if (!p) return null;
      const idx = p.childNodes.indexOf(el);
      return idx >= 0 ? (p.childNodes[idx + 1] || null) : null;
    },
    childNodes: [],
    hidden: false,
    disabled: false,
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
    get children() {
      return el.childNodes.filter((n) => n.nodeType === 1);
    },
    get options() {
      return el.querySelectorAll('option');
    },
    get innerHTML() { return el._innerHTML || ''; },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (el._innerHTML === '') el.childNodes = [];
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
      if (k === 'hidden') el.hidden = true;
      if (k === 'disabled') el.disabled = true;
    },
    getAttribute(k) {
      if (k === 'class') return el.className || null;
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    removeAttribute(k) {
      attrs.delete(String(k));
      if (k === 'hidden') el.hidden = false;
      if (k === 'disabled') el.disabled = false;
    },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = el;
      el.childNodes.push(child);
      return child;
    },
    insertBefore(child, refNode) {
      if (!child) return child;
      child.parentElement = el;
      if (!refNode) {
        el.childNodes.push(child);
        return child;
      }
      const idx = el.childNodes.indexOf(refNode);
      if (idx < 0) el.childNodes.push(child);
      else el.childNodes.splice(idx, 0, child);
      return child;
    },
    replaceChildren(...nodes) {
      el.childNodes = [];
      for (const n of nodes) el.appendChild(n);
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
      const matchSimple = (node, rawPart) => {
        const s = rawPart.trim();
        if (!s || !node || node.nodeType !== 1) return false;
        let rest = s;
        const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
        if (tagM) {
          if (node.tagName !== tagM[0].toUpperCase()) return false;
          rest = rest.slice(tagM[0].length);
        }
        const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
        let m;
        while ((m = attrRe.exec(rest)) !== null) {
          const val = node.getAttribute(m[1].trim());
          if (m[2] === undefined) {
            if (val === null) return false;
          } else if (val !== m[2]) {
            return false;
          }
        }
        rest = rest.replace(attrRe, '');
        for (const idTok of (rest.match(/#[a-zA-Z0-9_-]+/g) || [])) {
          if (node.id !== idTok.slice(1)) return false;
        }
        rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
        for (const cTok of (rest.match(/\.[a-zA-Z0-9_-]+/g) || [])) {
          if (!node.classList.contains(cTok.slice(1))) return false;
        }
        return true;
      };
      return String(sel || '').split(',').some((part) => {
        const chain = part.trim().split(/\s+/).filter(Boolean);
        if (chain.length === 0) return false;
        if (!matchSimple(el, chain[chain.length - 1])) return false;
        let cur = el.parentElement;
        for (let ci = chain.length - 2; ci >= 0; ci--) {
          let found = false;
          while (cur) {
            if (matchSimple(cur, chain[ci])) {
              found = true;
              cur = cur.parentElement;
              break;
            }
            cur = cur.parentElement;
          }
          if (!found) return false;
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
      let e = ev || { type: '' };
      if (typeof Event !== 'undefined' && e instanceof Event) {
        const orig = e;
        e = {
          type: orig.type,
          bubbles: orig.bubbles,
          target: el,
          defaultPrevented: false,
          _stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          stopImmediatePropagation() { this._stopped = true; }
        };
      } else {
        if (!e.target) e.target = el;
        if (typeof e.preventDefault !== 'function') {
          e.defaultPrevented = false;
          e.preventDefault = () => { e.defaultPrevented = true; };
        }
        if (typeof e.stopPropagation !== 'function') {
          e._stopped = false;
          e.stopPropagation = () => { e._stopped = true; };
        } else if (e._stopped === undefined) {
          const prevStop = e.stopPropagation.bind(e);
          e._stopped = false;
          e.stopPropagation = () => { e._stopped = true; prevStop(); };
        }
        if (typeof e.stopImmediatePropagation !== 'function') {
          e.stopImmediatePropagation = () => { e._stopped = true; };
        }
      }
      const set = listeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
      if (!e._stopped && e.bubbles !== false && el.parentElement) {
        el.parentElement.dispatchEvent(e);
      } else if (!e._stopped && e.bubbles !== false && ownerDoc && (el === ownerDoc.documentElement || el === ownerDoc.body)) {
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

function mountHtmlIntoMiniDoc(html) {
  const doc = createMiniDoc();
  const voidTags = new Set(['input', 'path', 'br', 'hr', 'img', 'meta', 'link', 'circle', 'rect', 'line', 'polyline', 'polygon']);
  const cleanHtml = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
  const stack = [doc.body];
  let m;
  while ((m = tokenRe.exec(cleanHtml)) !== null) {
    if (m[4] !== undefined) {
      const txt = m[4];
      if (txt.trim().length > 0) {
        stack[stack.length - 1].childNodes.push({
          nodeType: 3,
          nodeValue: txt,
          textContent: txt,
          parentElement: stack[stack.length - 1]
        });
      }
      continue;
    }
    const raw = m[0];
    const tag = m[1].toLowerCase();
    const attrStr = m[2] || '';
    const selfClosing = m[3] === '/' || voidTags.has(tag);
    if (raw.startsWith('</')) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = doc.createElement(tag);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      el.setAttribute(am[1], am[2] !== undefined ? am[2] : '');
    }
    stack[stack.length - 1].appendChild(el);
    if (!selfClosing) stack.push(el);
  }
  return doc;
}

test('7. 设置页预测推理后端下拉框与输入框完全统一接入药丸浮层下拉体系（含动态加载、行级层级抬升与 CSS 红线）', () => {
  // 1) CSS 红线断言：严禁 .ag-tfx-select 使用 appearance: auto，严禁任何 :has( 选择器，严禁 .ag-tfx-input 使用 2px 粗紫框
  const tfxCss = fxMod.buildTypingPredictionSettingsCss();
  const nsCss = settingsUiMod.buildNativeSettingsPageCss();
  assert.equal(/\.ag-tfx-select\s*\{[^}]*appearance\s*:\s*auto/i.test(tfxCss), false, '.ag-tfx-select 严禁保留 appearance: auto');
  assert.equal(/:has\s*\(/i.test(tfxCss), false, 'typing-prediction-fx CSS 严禁包含 :has( 选择器');
  assert.equal(/:has\s*\(/i.test(nsCss), false, 'context-settings-ui CSS 严禁包含 :has( 选择器');
  assert.equal(/\.ag-tfx-input:focus-visible\s*\{[^}]*outline\s*:\s*2px/i.test(tfxCss), false, '.ag-tfx-input 严禁 2px 粗紫框');
  assert.match(nsCss, /\.ag-ns-row\.is-dropdown-open\s*\{[^}]*z-index\s*:\s*30/, 'context-settings-ui CSS 必须包含 .ag-ns-row.is-dropdown-open 层级抬升规则');

  // 2) 将完整设置页 HTML 挂载并初始化、渲染
  const doc = mountHtmlIntoMiniDoc(settingsUiMod.buildNativeSettingsPageHtml());
  const emittedChanges = [];
  let state = {
    panelLanguage: 'zh-CN',
    typingPredictionFx: fxMod.normalizeTypingPredictionFxConfig({
      enabled: false,
      predictEnabled: true,
      predictBackend: 'host_account',
      predictExternalModel: 'auto'
    })
  };
  let extModelsList = null;

  settingsUiMod.initContextSettingsUI(doc, {
    onChange: (key, val) => {
      emittedChanges.push({ key, val });
      if (key === 'typingPredictionFxPatch' && val && typeof val === 'object') {
        state = {
          ...state,
          typingPredictionFx: fxMod.normalizeTypingPredictionFxConfig({
            ...state.typingPredictionFx,
            ...val
          })
        };
        settingsUiMod.renderContextSettingsUI(doc, {
          settings: state,
          ...(Array.isArray(extModelsList) ? { externalModelsList: extModelsList } : {})
        });
      }
    }
  });

  settingsUiMod.renderContextSettingsUI(doc, { settings: state });

  // 3) 断言两个预测 <select> 均已增强为 .is-enhanced，紧邻生成 .ag-ns-dd-wrap、药丸触发按钮与自定义浮层菜单
  const selBackend = doc.getElementById('ag-tfx-sel-predictBackend');
  const selExtModel = doc.getElementById('ag-tfx-sel-predictExternalModel');
  assert.ok(selBackend && selBackend.classList.contains('is-enhanced'), '#ag-tfx-sel-predictBackend 必须被增强为 .is-enhanced');
  assert.ok(selExtModel && selExtModel.classList.contains('is-enhanced'), '#ag-tfx-sel-predictExternalModel 必须被增强为 .is-enhanced');

  const wrapBackend = selBackend.nextSibling;
  const wrapExtModel = selExtModel.nextSibling;
  assert.ok(wrapBackend && wrapBackend.classList.contains('ag-ns-dd-wrap'), '#ag-tfx-sel-predictBackend 紧邻兄弟必须为 .ag-ns-dd-wrap');
  assert.ok(wrapExtModel && wrapExtModel.classList.contains('ag-ns-dd-wrap'), '#ag-tfx-sel-predictExternalModel 紧邻兄弟必须为 .ag-ns-dd-wrap');
  assert.equal(wrapBackend.getAttribute('data-dd-for'), 'ag-tfx-sel-predictBackend');
  assert.equal(wrapExtModel.getAttribute('data-dd-for'), 'ag-tfx-sel-predictExternalModel');

  const trigBackend = doc.getElementById('ag-tfx-sel-predictBackend-trigger');
  const menuBackend = doc.getElementById('ag-tfx-sel-predictBackend-menu');
  assert.ok(trigBackend && trigBackend.classList.contains('ag-ns-dd-trigger'), '必须生成 #ag-tfx-sel-predictBackend-trigger.ag-ns-dd-trigger');
  assert.ok(menuBackend && menuBackend.classList.contains('ag-ns-dd-menu'), '必须生成 #ag-tfx-sel-predictBackend-menu.ag-ns-dd-menu');

  // 3 个自定义端点输入框统一具备 .ag-ns-input 与 .ag-tfx-input
  for (const inpId of ['ag-tfx-inp-predictCustomBaseUrl', 'ag-tfx-inp-predictCustomModel', 'ag-tfx-inp-predictCustomApiKey']) {
    const inpEl = doc.getElementById(inpId);
    assert.ok(inpEl && inpEl.classList.contains('ag-ns-input') && inpEl.classList.contains('ag-tfx-input'), `${inpId} 必须统一具备 ag-ns-input ag-tfx-input`);
  }

  // 4) 点击触发按钮展开浮层，检查 4 个选项及父行 .is-dropdown-open 抬升
  const rowBackend = doc.getElementById('ag-tfx-row-predict-backend');
  trigBackend.dispatchEvent({ type: 'click' });
  assert.equal(wrapBackend.classList.contains('is-open'), true, '点击触发按钮应展开浮层');
  assert.equal(rowBackend.classList.contains('is-dropdown-open'), true, '展开浮层时父行 .ag-ns-row 必须添加 .is-dropdown-open 抬升层级');
  const backendItems = menuBackend.querySelectorAll('.ag-ns-dd-item');
  assert.equal(backendItems.length, 4, '预测推理后端下拉浮层应包含 4 个 .ag-ns-dd-item 选项');

  // 5) 点击 external_models 选项 -> 关闭浮层、移除行抬升、更新触发按钮文字并仅触发 typingPredictionFxPatch（不误派发空 key）
  const extItem = backendItems.find((it) => it.getAttribute('data-value') === 'external_models');
  assert.ok(extItem, '必须存在 external_models 选项');
  extItem.dispatchEvent({ type: 'click' });

  assert.equal(wrapBackend.classList.contains('is-open'), false, '选中选项后应关闭浮层');
  assert.equal(rowBackend.classList.contains('is-dropdown-open'), false, '关闭浮层后父行必须移除 .is-dropdown-open');
  assert.equal(trigBackend.querySelector('.ag-ns-dd-label').textContent, '模型提供方', '触发按钮文字应同步更新为模型提供方');
  assert.equal(emittedChanges.some((c) => !c.key), false, '不得误派发空 key 的顶层 onChange');
  assert.deepEqual(emittedChanges.at(-1), {
    key: 'typingPredictionFxPatch',
    val: { predictBackend: 'external_models' }
  });

  // 6) 动态加载 externalModelsList 后，#ag-tfx-sel-predictExternalModel-trigger 显示友好标签且展开菜单列出对应 .ag-ns-dd-item
  extModelsList = [
    { value: 'ds-official::deepseek-chat', label: 'DeepSeek · DeepSeek Chat' },
    { value: 'anthropic-main::claude-3-5-haiku', label: 'Claude · Claude Haiku' }
  ];
  state = {
    ...state,
    typingPredictionFx: fxMod.normalizeTypingPredictionFxConfig({
      ...state.typingPredictionFx,
      predictExternalModel: 'ds-official::deepseek-chat'
    })
  };
  settingsUiMod.renderContextSettingsUI(doc, {
    settings: state,
    externalModelsList: extModelsList
  });

  const trigExtModel = doc.getElementById('ag-tfx-sel-predictExternalModel-trigger');
  const menuExtModel = doc.getElementById('ag-tfx-sel-predictExternalModel-menu');
  assert.ok(trigExtModel && trigExtModel.classList.contains('ag-ns-dd-trigger'));
  assert.equal(trigExtModel.querySelector('.ag-ns-dd-label').textContent, 'DeepSeek · DeepSeek Chat', '动态加载后触发按钮应显示友好模型标签');

  trigExtModel.dispatchEvent({ type: 'click' });
  const extModelItems = menuExtModel.querySelectorAll('.ag-ns-dd-item');
  assert.equal(extModelItems.length, 3, '指定预测模型菜单应列出 auto + 2 个已配置外部模型');
  assert.deepEqual(
    extModelItems.map((it) => it.getAttribute('data-value')),
    ['auto', 'ds-official::deepseek-chat', 'anthropic-main::claude-3-5-haiku']
  );

  // 7) 账号页 #ag-ns-sel-webhookProvider 也应被自动增强，且切换时触发自身脏态而不误派发顶层 onChange
  const acDoc = mountHtmlIntoMiniDoc(settingsUiMod.buildHostAccountsPageHtml());
  const acChanges = [];
  settingsUiMod.initHostAccountsPage(acDoc, {
    onChange: (key, val) => acChanges.push({ key, val })
  });
  settingsUiMod.renderHostAccountsPage(acDoc, {
    accounts: [],
    webhookConfig: { enabled: false, provider: 'generic', url: '' }
  });
  const whSel = acDoc.getElementById('ag-ns-sel-webhookProvider');
  const whTrig = acDoc.getElementById('ag-ns-sel-webhookProvider-trigger');
  const whMenu = acDoc.getElementById('ag-ns-sel-webhookProvider-menu');
  assert.ok(whSel && whSel.classList.contains('is-enhanced'), '#ag-ns-sel-webhookProvider 必须已被增强为 .is-enhanced');
  assert.ok(whTrig && whTrig.classList.contains('ag-ns-dd-trigger'), '#ag-ns-sel-webhookProvider 必须生成药丸触发器');
  whTrig.dispatchEvent({ type: 'click' });
  const tgItem = whMenu.querySelectorAll('.ag-ns-dd-item').find((it) => it.getAttribute('data-value') === 'telegram');
  assert.ok(tgItem, 'webhookProvider 菜单必须包含 telegram');
  tgItem.dispatchEvent({ type: 'click' });
  assert.equal(whSel.value, 'telegram');
  assert.equal(acDoc.getElementById('ag-ns-inp-webhookChatId').hidden, false, '选择 telegram 后原有 change 监听应正常显示 Chat ID 输入框');
  assert.equal(acChanges.some((c) => !c.key), false, 'webhookProvider 切换不得误派发空 key 顶层 onChange');
});
