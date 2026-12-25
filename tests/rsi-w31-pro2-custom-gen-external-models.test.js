'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');

const { generate, payload } = require('../lib/custom-generation');

const ROOT = path.resolve(__dirname, '..');
const extModelsPath = path.join(ROOT, 'src', 'renderer', 'external-models-ui.js');
const extModelsRawSrc = fs.readFileSync(extModelsPath, 'utf8');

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
  const texts = [];
  const functionCalls = [];
  for (const frame of frames) {
    for (const p of frame.response?.candidates?.[0]?.content?.parts || []) {
      if (typeof p.text === 'string' && !p.thought) texts.push(p.text);
      if (p.functionCall) functionCalls.push(p.functionCall);
    }
  }
  return { texts, functionCalls };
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

function createInteractiveDom() {
  const docCaptureListeners = new Map();
  const docBubbleListeners = new Map();
  const winCaptureListeners = new Map();
  const winBubbleListeners = new Map();
  let doc = null;
  let win = null;

  function matchesSimple(node, sel) {
    if (!node || !sel) return false;
    const trimmed = sel.trim();
    if (!trimmed) return false;
    if (trimmed === '*') return true;
    const parts = trimmed.split(/\s+/);
    if (parts.length > 1) {
      if (!matchesSimple(node, parts[parts.length - 1])) return false;
      let cur = node.parentNode;
      let idx = parts.length - 2;
      while (cur && idx >= 0) {
        if (matchesSimple(cur, parts[idx])) idx -= 1;
        cur = cur.parentNode;
      }
      return idx < 0;
    }
    let rem = trimmed;
    const attrRe = /\[([a-zA-Z0-9_:-]+)(?:="((?:\\.|[^"\\])*)")?\]/g;
    let m;
    while ((m = attrRe.exec(trimmed)) !== null) {
      const actual = node.getAttribute(m[1]);
      if (actual === null) return false;
      if (m[2] !== undefined && actual !== m[2].replace(/\\(.)/g, '$1')) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (node.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    const clsMatches = rem.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const cm of clsMatches) {
      if (!node.classList.contains(cm.slice(1))) return false;
      rem = rem.replace(cm, '');
    }
    const tagPart = rem.trim();
    if (tagPart && node.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    return true;
  }

  function matchesSelector(node, sel) {
    return String(sel || '').split(',').some((part) => matchesSimple(node, part));
  }

  function addMapListener(map, type, fn) {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  }

  function removeMapListener(map, type, fn) {
    const list = map.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  function invokeListenerList(list, eventObj, currentTarget) {
    eventObj.currentTarget = currentTarget;
    for (const fn of list.slice()) {
      fn(eventObj);
      if (eventObj._immediateStopped) break;
    }
  }

  function createNode(tagName, owner) {
    const attrs = new Map();
    const classSet = new Set();
    const captureListeners = new Map();
    const bubbleListeners = new Map();
    let textVal = '';
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      ownerDocument: owner || doc,
      parentNode: null,
      parentElement: null,
      children: [],
      style: {},
      dataset: {},
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      value: '',
      placeholder: '',
      title: '',
      type: '',
      autocomplete: '',
      isConnected: true,
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() { return attrs.get('class') || ''; },
      set className(v) {
        const s = String(v || '');
        attrs.set('class', s);
        classSet.clear();
        for (const item of s.split(/\s+/).filter(Boolean)) classSet.add(item);
      },
      classList: {
        add(...items) {
          for (const item of items) if (item) classSet.add(item);
          attrs.set('class', Array.from(classSet).join(' '));
        },
        remove(...items) {
          for (const item of items) classSet.delete(item);
          attrs.set('class', Array.from(classSet).join(' '));
        },
        toggle(item, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(item);
          if (on) classSet.add(item);
          else classSet.delete(item);
          attrs.set('class', Array.from(classSet).join(' '));
          return on;
        },
        contains(item) { return classSet.has(item); }
      },
      get textContent() {
        if (node.children.length > 0) return node.children.map((ch) => ch.textContent).join('');
        return textVal;
      },
      set textContent(v) {
        for (const ch of node.children) {
          ch.parentNode = null;
          ch.parentElement = null;
        }
        node.children = [];
        textVal = String(v ?? '');
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'class') {
          classSet.clear();
          for (const item of val.split(/\s+/).filter(Boolean)) classSet.add(item);
        } else if (key === 'title') {
          node.title = val;
        } else if (key === 'hidden') {
          node.hidden = true;
        }
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (k === 'hidden') node.hidden = false;
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentNode) ch.remove();
        ch.parentNode = node;
        ch.parentElement = node;
        node.children.push(ch);
        return ch;
      },
      replaceChildren(...items) {
        for (const ch of node.children.slice()) ch.remove();
        textVal = '';
        for (const item of items) {
          if (item) node.appendChild(item);
        }
      },
      remove() {
        if (!node.parentNode) return;
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
        node.parentNode = null;
        node.parentElement = null;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      matches(sel) { return matchesSelector(node, sel); },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn, opts) {
        const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
        addMapListener(useCapture ? captureListeners : bubbleListeners, type, fn);
      },
      removeEventListener(type, fn, opts) {
        const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
        removeMapListener(useCapture ? captureListeners : bubbleListeners, type, fn);
      },
      _getCaptureListeners(type) { return captureListeners.get(type) || []; },
      _getBubbleListeners(type) { return bubbleListeners.get(type) || []; },
      dispatch(type, ev = {}) {
        const ancestors = [];
        let cur = node;
        while (cur) {
          ancestors.push(cur);
          cur = cur.parentNode;
        }
        const captureChain = [win, doc, ...ancestors.slice().reverse()];
        const bubbleChain = [...ancestors, doc, win];
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          _stopped: false,
          _immediateStopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          stopImmediatePropagation() {
            this._stopped = true;
            this._immediateStopped = true;
          },
          composedPath() {
            return [...ancestors, doc, win];
          },
          ...ev
        };
        for (const item of captureChain) {
          const list = item === win
            ? (winCaptureListeners.get(type) || [])
            : item === doc
              ? (docCaptureListeners.get(type) || [])
              : item._getCaptureListeners(type);
          invokeListenerList(list, eventObj, item);
          if (eventObj._stopped) return eventObj;
        }
        for (const item of bubbleChain) {
          const list = item === win
            ? (winBubbleListeners.get(type) || [])
            : item === doc
              ? (docBubbleListeners.get(type) || [])
              : item._getBubbleListeners(type);
          invokeListenerList(list, eventObj, item);
          if (eventObj._stopped) return eventObj;
        }
        return eventObj;
      },
      click() {
        if (!node.disabled) return node.dispatch('click');
      },
      focus() {
        if (node.ownerDocument) node.ownerDocument.activeElement = node;
      },
      getRootNode() { return node.ownerDocument; }
    };
    return node;
  }

  doc = {
    activeElement: null,
    defaultView: null,
    createElement(tag) { return createNode(tag, doc); },
    createElementNS(_ns, tag) { return createNode(tag, doc); },
    addEventListener(type, fn, opts) {
      const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      addMapListener(useCapture ? docCaptureListeners : docBubbleListeners, type, fn);
    },
    removeEventListener(type, fn, opts) {
      const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      removeMapListener(useCapture ? docCaptureListeners : docBubbleListeners, type, fn);
    }
  };
  const body = createNode('body', doc);
  doc.body = body;
  win = {
    document: doc,
    dispatchEvent() {},
    addEventListener(type, fn, opts) {
      const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      addMapListener(useCapture ? winCaptureListeners : winBubbleListeners, type, fn);
    },
    removeEventListener(type, fn, opts) {
      const useCapture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      removeMapListener(useCapture ? winCaptureListeners : winBubbleListeners, type, fn);
    }
  };
  doc.defaultView = win;

  return { doc, win, body };
}

function loadExtModelsInVm(dict = null) {
  const dom = createInteractiveDom();
  const mod = { exports: {} };
  const ctx = {
    module: mod,
    exports: mod.exports,
    window: dom.win,
    document: dom.doc,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    t: (key) => (dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key),
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    JSON,
    Promise,
    Error,
    SyntaxError,
    structuredClone: global.structuredClone,
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(extModelsRawSrc, ctx);
  return { ...dom, ...mod.exports };
}

test('R31-03a: payload() 遇到空 turn、缺失 parts 或非数组 parts 时不抛 TypeError 并保留有效内容', () => {
  const body = {
    request: {
      contents: [
        null,
        undefined,
        { role: 'user' },
        { role: 'model', parts: null },
        { role: 'user', parts: 'not-an-array' },
        { role: 'user', parts: [null, { text: 'hello' }, undefined] },
        { role: 'model', parts: [{ text: 'world' }] }
      ]
    }
  };

  for (const proto of ['chat', 'responses', 'claude', 'deepseek']) {
    const out = payload({ protocol: proto, id: proto === 'deepseek' ? 'deepseek-chat' : 'demo-model' }, body, true);
    const list = proto === 'responses' ? out.input : out.messages;
    assert.equal(list.length, 2);
    assert.equal(list[0].role, 'user');
    assert.equal(list[1].role, 'assistant');
  }
});

test('R31-03b: Claude SSE 流式 tool_use 与末尾快照 m.content 按 item.id 查重合并且补齐缺失参数', async (t) => {
  const base = await startUpstreamServer(t, async (req, res) => {
    for await (const _ of req) { }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const sseEvents = [
      { type: 'message_start', message: { id: 'msg_1', model: 'claude-sonnet-4-6', content: [], usage: { input_tokens: 40 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_streamed', name: 'read_file', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"path":' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '"a.js"}' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_backfill', name: 'grep_search', input: {} } },
      {
        type: 'message',
        content: [
          { type: 'tool_use', id: 'toolu_streamed', name: 'read_file', input: { path: 'a.js' } },
          { type: 'tool_use', id: 'toolu_backfill', name: 'grep_search', input: { query: 'needle' } },
          { type: 'tool_use', id: 'toolu_snapshot_only', name: 'list_dir', input: { dir: '.' } }
        ]
      },
      {
        type: 'message_stop',
        message: {
          content: [
            { type: 'tool_use', id: 'toolu_streamed', name: 'read_file', input: { path: 'a.js' } }
          ]
        },
        usage: { output_tokens: 22 }
      }
    ];
    for (const evt of sseEvents) {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    }
    res.end();
  });

  const sink = createMockSseRes();
  await generate(
    {
      protocol: 'claude',
      id: 'claude-sonnet-4-6',
      provider: 'claude',
      tools: true,
      url: new URL(`${base}/v1/messages`),
      key: 'sk-ant-test'
    },
    { request: { contents: [{ role: 'user', parts: [{ text: 'run tools' }] }] } },
    true,
    sink.res,
    async () => false,
    null,
    null,
    { keepaliveIntervalMs: 5000 }
  );

  const frames = parseSseDataFrames(sink.chunks.join(''));
  const { functionCalls } = collectPartsFromFrames(frames);
  assert.equal(functionCalls.length, 3);
  assert.deepEqual(functionCalls, [
    { name: 'read_file', id: 'toolu_streamed', args: { path: 'a.js' } },
    { name: 'grep_search', id: 'toolu_backfill', args: { query: 'needle' } },
    { name: 'list_dir', id: 'toolu_snapshot_only', args: { dir: '.' } }
  ]);
});

test('R31-04a: 模型单价抽屉将内置参考价放进 placeholder 而非 input.value，改单项时不静默固化其余参考价', async () => {
  const env = loadExtModelsInVm({
    'extModels.pricing.title': 'API Pricing',
    'extModels.pricing.custom': 'Custom',
    'extModels.pricing.reference': 'Reference',
    'extModels.pricing.unpriced': 'Unpriced'
  });
  const container = env.doc.createElement('div');
  env.body.appendChild(container);
  let savedPayload = null;

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (req) => {
      if (req.save) {
        savedPayload = structuredClone(req.save);
        return {
          ok: true,
          config: { enabled: req.save.enabled, subagentRouting: req.save.subagentRouting, providers: req.save.providers },
          presets: [],
          prices: {
            'deepseek-chat': { input: 0.27, output: 1.1, cache: 0.07, write: 0.34 }
          }
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          providers: [
            {
              id: 'relay_one',
              name: 'Relay One',
              protocol: 'chat',
              baseUrl: 'https://relay-one.example.com/v1',
              enabled: true,
              models: [
                {
                  slot: 1620,
                  id: 'deepseek-chat',
                  label: 'DeepSeek Chat',
                  enabled: true
                },
                {
                  slot: 1621,
                  id: 'deepseek-chat',
                  upstreamId: 'deepseek-chat',
                  label: 'DeepSeek Partial Custom',
                  pricing: { output: 2.5 },
                  enabled: true
                }
              ]
            }
          ]
        },
        presets: [],
        prices: {
          'deepseek-chat': { input: 0.27, output: 1.1, cache: 0.07, write: 0.34 }
        }
      };
    }
  });

  await ctrl.load(true);
  const cards = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(cards.length, 2);

  cards[0].querySelector('.ctx-ext-model-head').click();
  const inInp0 = cards[0].querySelector('[data-ext-model-input="relay_one:1620:price:input"]');
  const outInp0 = cards[0].querySelector('[data-ext-model-input="relay_one:1620:price:output"]');
  const cacheInp0 = cards[0].querySelector('[data-ext-model-input="relay_one:1620:price:cache"]');
  const writeInp0 = cards[0].querySelector('[data-ext-model-input="relay_one:1620:price:write"]');

  assert.equal(inInp0.value, '');
  assert.equal(outInp0.value, '');
  assert.equal(cacheInp0.value, '');
  assert.equal(writeInp0.value, '');
  assert.equal(inInp0.placeholder, '0.27');
  assert.equal(outInp0.placeholder, '1.1');
  assert.equal(cacheInp0.placeholder, '0.07');
  assert.equal(writeInp0.placeholder, '0.34');

  inInp0.value = '0.5';
  inInp0.dispatch('input');

  cards[1].querySelector('.ctx-ext-model-head').click();
  const inInp1 = cards[1].querySelector('[data-ext-model-input="relay_one:1621:price:input"]');
  const outInp1 = cards[1].querySelector('[data-ext-model-input="relay_one:1621:price:output"]');
  assert.equal(inInp1.value, '');
  assert.equal(inInp1.placeholder, '0.27');
  assert.equal(outInp1.value, '2.5');
  assert.equal(outInp1.placeholder, '1.1');

  await ctrl.save();
  assert.ok(savedPayload);
  const savedModels = savedPayload.providers[0].models;
  assert.deepEqual(savedModels[0].pricing, { input: 0.5 });
  assert.deepEqual(savedModels[1].pricing, { output: 2.5 });

  ctrl.destroy();
});

test('R31-04b: 探测搜索框 qInp 遵守 IME 组合守卫，非空按 Escape 清空并阻断冒泡，空框按 Escape 放行', async () => {
  const env = loadExtModelsInVm();
  const hostModal = env.doc.createElement('div');
  const container = env.doc.createElement('div');
  hostModal.appendChild(container);
  env.body.appendChild(hostModal);

  let modalEscapeCount = 0;
  hostModal.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') modalEscapeCount += 1;
  });

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (req) => {
      if (req.detect) {
        return {
          ok: true,
          entries: [
            { model: { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' } },
            { model: { id: 'gpt-5', label: 'GPT-5' } },
            { model: { id: 'deepseek-chat', label: 'DeepSeek Chat' } }
          ]
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          providers: [
            {
              id: 'relay_search',
              name: 'Relay Search',
              protocol: 'chat',
              baseUrl: 'https://relay-search.example.com/v1',
              enabled: true,
              models: []
            }
          ]
        },
        presets: [],
        prices: {}
      };
    }
  });

  await ctrl.load(true);
  const detectBtn = container.querySelector('[data-action="detect-models"]');
  assert.ok(detectBtn);
  detectBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  const qInp = container.querySelector('.ctx-ext-detect-search');
  assert.ok(qInp);
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 3);

  qInp.value = 'claude';
  qInp.dispatch('input', { isComposing: true });
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 3);

  qInp.dispatch('compositionend');
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 1);

  const imeEsc1 = qInp.dispatch('keydown', { key: 'Escape', isComposing: true });
  assert.equal(qInp.value, 'claude');
  assert.equal(imeEsc1._stopped, false);
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 1);

  const imeEsc2 = qInp.dispatch('keydown', { key: 'Escape', keyCode: 229 });
  assert.equal(qInp.value, 'claude');
  assert.equal(imeEsc2._stopped, false);
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 1);

  const modalCountBeforeClear = modalEscapeCount;
  const clearEsc = qInp.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(qInp.value, '');
  assert.equal(clearEsc.defaultPrevented, true);
  assert.equal(clearEsc._stopped, true);
  assert.equal(modalEscapeCount, modalCountBeforeClear);
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 3);

  const passEsc = qInp.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(passEsc._stopped, false);
  assert.equal(modalEscapeCount, modalCountBeforeClear + 1);

  ctrl.destroy();
});

test('R31-04c: 多中转站启用同名模型时，子代理下拉与模型卡片清晰区分服务商名称及精简 host', async () => {
  const env = loadExtModelsInVm();
  const container = env.doc.createElement('div');
  env.body.appendChild(container);

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async () => ({
      ok: true,
      config: {
        enabled: true,
        subagentRouting: {
          mode: 'custom',
          targetModelId: 'relay_a::claude-sonnet-4-6',
          slotOverrides: {}
        },
        providers: [
          {
            id: 'relay_a',
            name: 'Shared Relay',
            protocol: 'claude',
            baseUrl: 'https://alpha.relay-hub.example.com/v1',
            enabled: true,
            models: [
              { slot: 1630, id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', enabled: true },
              { slot: 1631, id: 'unique-a', label: 'Unique Model A', enabled: true }
            ]
          },
          {
            id: 'relay_b',
            name: 'Shared Relay',
            protocol: 'claude',
            baseUrl: 'https://beta.relay-hub.example.com:8443/v1',
            enabled: true,
            models: [
              { slot: 1632, id: 'claude-sonnet-4-6', label: '  claude sonnet 4.6  ', enabled: true }
            ]
          },
          {
            id: 'relay_unnamed_1',
            name: '',
            protocol: 'chat',
            baseUrl: 'https://node1.anon.example/v1',
            enabled: true,
            models: [
              { slot: 1633, id: 'gpt-5', label: 'GPT-5', enabled: true }
            ]
          },
          {
            id: 'relay_unnamed_2',
            name: '',
            protocol: 'chat',
            baseUrl: 'https://node2.anon.example/v1',
            enabled: true,
            models: [
              { slot: 1634, id: 'gpt-5', label: 'GPT-5', enabled: true }
            ]
          },
          {
            id: 'relay_disabled',
            name: 'Disabled Relay',
            protocol: 'chat',
            baseUrl: 'https://disabled.example/v1',
            enabled: false,
            models: [
              { slot: 1635, id: 'unique-a', label: 'Unique Model A', enabled: true }
            ]
          }
        ]
      },
      presets: [],
      prices: {}
    })
  });

  await ctrl.load(true);

  const targetTrigger = container.querySelector('#ctx-ext-subagent-target-trigger');
  const targetMenu = container.querySelector('#ctx-ext-subagent-target-menu');
  assert.ok(targetTrigger && targetMenu);

  const triggerText = targetTrigger.querySelector('.ctx-ext-select-value').textContent;
  assert.match(triggerText, /Claude Sonnet 4\.6/);
  assert.match(triggerText, /Shared Relay \(alpha\.relay-hub\.example\.com\)/);

  const optNodes = targetMenu.querySelectorAll('.ctx-ext-select-option');
  const byValue = new Map(optNodes.map((n) => [n.getAttribute('data-value'), n]));

  const optA = byValue.get('relay_a::claude-sonnet-4-6');
  const optB = byValue.get('relay_b::claude-sonnet-4-6');
  const optAnon1 = byValue.get('relay_unnamed_1::gpt-5');
  const optAnon2 = byValue.get('relay_unnamed_2::gpt-5');
  const optUnique = byValue.get('relay_a::unique-a');

  assert.equal(optA.querySelector('.ctx-ext-select-opt-sub').textContent, 'Shared Relay (alpha.relay-hub.example.com)');
  assert.equal(optA.querySelector('.ctx-ext-select-opt-sub').getAttribute('data-ext-provider-disambig'), 'true');
  assert.equal(optB.querySelector('.ctx-ext-select-opt-sub').textContent, 'Shared Relay (beta.relay-hub.example.com:8443)');
  assert.equal(optB.querySelector('.ctx-ext-select-opt-sub').getAttribute('data-ext-provider-disambig'), 'true');

  assert.equal(optAnon1.querySelector('.ctx-ext-select-opt-sub').textContent, 'node1.anon.example');
  assert.equal(optAnon1.querySelector('.ctx-ext-select-opt-sub').getAttribute('data-ext-provider-disambig'), 'true');
  assert.equal(optAnon2.querySelector('.ctx-ext-select-opt-sub').textContent, 'node2.anon.example');
  assert.equal(optAnon2.querySelector('.ctx-ext-select-opt-sub').getAttribute('data-ext-provider-disambig'), 'true');

  assert.equal(optUnique.querySelector('.ctx-ext-select-opt-sub').getAttribute('data-ext-provider-disambig'), null);

  optB.click();
  assert.match(
    targetTrigger.querySelector('.ctx-ext-select-value').textContent,
    /Shared Relay \(beta\.relay-hub\.example\.com:8443\)/
  );

  const cardsA = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(cardsA.length, 2);
  const dupBadgeA = cardsA[0].querySelector('[data-ext-provider-badge="true"]');
  assert.ok(dupBadgeA);
  assert.equal(dupBadgeA.textContent, 'Shared Relay (alpha.relay-hub.example.com)');
  assert.equal(cardsA[1].querySelector('[data-ext-provider-badge="true"]'), null);

  const nameInp = container.querySelector('[data-ext-field="provider-name"]');
  nameInp.value = 'Relay Alpha Distinct';
  nameInp.dispatch('input');
  assert.equal(cardsA[0].querySelector('[data-ext-provider-badge="true"]').textContent, 'Relay Alpha Distinct');

  const swA = cardsA[0].querySelector('.ctx-ext-switch');
  swA.click();
  assert.equal(cardsA[0].querySelector('[data-ext-provider-badge="true"]'), null);
  swA.click();
  assert.equal(cardsA[0].querySelector('[data-ext-provider-badge="true"]').textContent, 'Relay Alpha Distinct');

  ctrl.setActiveProvider('relay_unnamed_1');
  const cardsAnon1 = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(cardsAnon1[0].querySelector('[data-ext-provider-badge="true"]').textContent, 'node1.anon.example');

  ctrl.destroy();
});
