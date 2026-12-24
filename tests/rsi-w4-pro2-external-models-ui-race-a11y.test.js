'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const extModelsPath = path.join(ROOT, 'src', 'renderer', 'external-models-ui.js');
const extModelsRawSrc = fs.readFileSync(extModelsPath, 'utf8');
const { MODEL_ICON_SPRITE } = require(path.join(ROOT, 'lib', 'model-icons.js'));

function createMockSvgDom() {
  const docListeners = new Map();
  let doc = null;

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
    const attrRe = /\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(trimmed)) !== null) {
      const actual = node.getAttribute(m[1]);
      if (actual === null) return false;
      if (m[2] !== undefined && actual !== m[2]) return false;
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

  function createNode(tagName, owner) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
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
      get attributes() {
        return Array.from(attrs.entries()).map(([name, value]) => ({ name, value }));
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
      getElementById(targetId) {
        return node.querySelector(`#${targetId}`);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatch(type, ev = {}) {
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          composedPath() {
            const p = [];
            let cur = node;
            while (cur) { p.push(cur); cur = cur.parentNode; }
            return p;
          },
          ...ev
        };
        let cur = node;
        while (cur) {
          const list = cur._getListeners ? cur._getListeners(type) : [];
          for (const fn of list.slice()) fn({ ...eventObj, currentTarget: cur });
          if (eventObj._stopped) break;
          cur = cur.parentNode;
        }
        return eventObj;
      },
      _getListeners(type) { return listeners.get(type) || []; },
      click() {
        if (!node.disabled) return node.dispatch('click');
      },
      focus() {
        if (node.ownerDocument) node.ownerDocument.activeElement = node;
      },
      getRootNode() { return node.ownerDocument; },
      cloneNode(deep = true, nextOwner = null) {
        const copy = createNode(node.tagName, nextOwner || node.ownerDocument);
        for (const [k, v] of attrs.entries()) copy.setAttribute(k, v);
        if (deep) {
          for (const ch of node.children) {
            copy.appendChild(ch.cloneNode(true, nextOwner || node.ownerDocument));
          }
        }
        return copy;
      }
    };
    return node;
  }

  function parseXmlString(xmlStr) {
    const xmlDocRoot = createNode('document', null);
    const byId = new Map();
    const stack = [xmlDocRoot];
    const tokenRe = /<(\/)?([a-zA-Z0-9_:-]+)([^>]*?)(\/)?>/g;
    let m;
    while ((m = tokenRe.exec(String(xmlStr || ''))) !== null) {
      const isClose = Boolean(m[1]);
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = Boolean(m[4]);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = createNode(tag, null);
      const attrRe = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2]);
        if (am[1] === 'id') byId.set(am[2], el);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
    return {
      getElementById(id) { return byId.get(id) || null; }
    };
  }

  doc = {
    activeElement: null,
    defaultView: null,
    createElement(tag) { return createNode(tag, doc); },
    createElementNS(_ns, tag) { return createNode(tag, doc); },
    importNode(srcNode, deep = true) { return srcNode.cloneNode(deep, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
  };
  const body = createNode('body', doc);
  doc.body = body;
  const win = {
    document: doc,
    dispatchEvent() {}
  };
  doc.defaultView = win;

  class MockDOMParser {
    parseFromString(str) {
      return parseXmlString(str);
    }
  }

  return { doc, win, body, MockDOMParser };
}

function loadExtModelsInVm({ withSprite = false, dict = null } = {}) {
  const dom = createMockSvgDom();
  const source = withSprite
    ? extModelsRawSrc.replace("/* @INSERT_MODEL_ICON_SPRITE */ ''", () => JSON.stringify(MODEL_ICON_SPRITE))
    : extModelsRawSrc;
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
    DOMParser: withSprite ? dom.MockDOMParser : undefined,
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
    structuredClone: global.structuredClone,
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return { ...dom, ...mod.exports };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('R4-03.1: save() 完整保留模型的 thinking、budget 与 codex 字段且不丢失不串改', async () => {
  const env = loadExtModelsInVm();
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
          prices: {},
          lsAttached: true,
          needsLsRestart: false
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          providers: [
            {
              id: 'official_claude',
              name: 'Claude',
              preset: 'claude',
              protocol: 'claude',
              baseUrl: 'https://api.anthropic.com/v1',
              enabled: true,
              models: [
                {
                  slot: 1610,
                  id: 'claude-sonnet-4-6',
                  label: 'Claude Sonnet 4.6',
                  context: 200000,
                  output: 16384,
                  thinking: true,
                  budget: 16000,
                  tools: true,
                  vision: true,
                  enabled: true
                },
                {
                  slot: 1611,
                  id: 'claude-haiku-4-5',
                  label: 'Claude Haiku 4.5',
                  context: 200000,
                  output: 8192,
                  thinking: false,
                  tools: true,
                  vision: false,
                  enabled: true
                }
              ]
            },
            {
              id: 'official_openai',
              name: 'OpenAI',
              preset: 'openai',
              protocol: 'responses',
              baseUrl: 'https://api.openai.com/v1',
              enabled: true,
              models: [
                {
                  slot: 1612,
                  id: 'gpt-5.3-codex',
                  label: 'GPT-5.3 Codex',
                  context: 272000,
                  output: 32768,
                  effort: 'high',
                  levels: ['low', 'high'],
                  codex: true,
                  thinking: true,
                  tools: true,
                  vision: true,
                  enabled: true
                }
              ]
            }
          ]
        },
        presets: [
          { preset: 'claude', name: 'Claude', protocol: 'claude', baseUrl: 'https://api.anthropic.com/v1', models: [] },
          { preset: 'openai', name: 'OpenAI', protocol: 'responses', baseUrl: 'https://api.openai.com/v1', models: [] }
        ],
        prices: {}
      };
    }
  });

  await ctrl.load(true);
  const nameInp = container.querySelector('[data-ext-field="provider-name"]');
  nameInp.value = 'OpenAI Prod';
  nameInp.dispatch('input');
  await ctrl.save();

  assert.ok(savedPayload, '应成功提交保存负载');
  const claudeProv = savedPayload.providers.find((p) => p.id === 'official_claude');
  const openaiProv = savedPayload.providers.find((p) => p.id === 'official_openai');
  assert.ok(claudeProv && openaiProv);

  const sonnet = claudeProv.models.find((m) => m.id === 'claude-sonnet-4-6');
  assert.equal(sonnet.thinking, true);
  assert.equal(sonnet.budget, 16000);
  assert.equal(sonnet.effort, undefined);

  const haiku = claudeProv.models.find((m) => m.id === 'claude-haiku-4-5');
  assert.equal(haiku.thinking, false);
  assert.equal(haiku.budget, undefined);

  const codexModel = openaiProv.models.find((m) => m.id === 'gpt-5.3-codex');
  assert.equal(codexModel.codex, true);
  assert.equal(codexModel.thinking, true);

  ctrl.destroy();
});

test('R4-03.2: 清空四项自定义单价后 pricing 规范化为 undefined 且徽章干净回退至参考价/未定价', async () => {
  const env = loadExtModelsInVm({
    dict: {
      'extModels.pricing.title': 'API Pricing',
      'extModels.pricing.custom': 'Custom',
      'extModels.pricing.reference': 'Reference',
      'extModels.pricing.unpriced': 'Unpriced'
    }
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
          presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
          prices: { 'deepseek-chat': { input: 0.27, output: 1.1 } },
          lsAttached: true,
          needsLsRestart: false
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          providers: [
            {
              id: 'official_deepseek',
              name: 'DeepSeek',
              preset: 'deepseek',
              protocol: 'chat',
              baseUrl: 'https://api.deepseek.com',
              enabled: true,
              models: [
                {
                  slot: 1620,
                  id: 'deepseek-chat',
                  label: 'DeepSeek Chat',
                  pricing: { input: 1.5, output: 6, cache: 0.2, write: 0.4 },
                  enabled: true
                },
                {
                  slot: 1621,
                  id: 'custom-unpriced-model',
                  label: 'Custom Unpriced',
                  pricing: { input: 3 },
                  enabled: true
                }
              ]
            }
          ]
        },
        presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
        prices: { 'deepseek-chat': { input: 0.27, output: 1.1 } }
      };
    }
  });

  await ctrl.load(true);
  const headBtns = container.querySelectorAll('.ctx-ext-model-head');
  assert.equal(headBtns.length, 2);

  headBtns[0].click();
  const card0 = container.querySelectorAll('.ctx-ext-model-card')[0];
  const summary0 = card0.querySelector('.ctx-ext-pricing-details summary');
  assert.match(summary0.textContent, /Custom/);

  for (const field of ['input', 'output', 'cache', 'write']) {
    const inp = card0.querySelector(`[data-ext-model-input="deepseek:1620:price:${field}"]`);
    assert.ok(inp);
    inp.value = '';
    inp.dispatch('input');
  }
  assert.match(summary0.textContent, /Reference/, '清空全部四项单价后价格徽章必须立即回退至 Reference');

  headBtns[1].click();
  const card1 = container.querySelectorAll('.ctx-ext-model-card')[1];
  const summary1 = card1.querySelector('.ctx-ext-pricing-details summary');
  assert.match(summary1.textContent, /Custom/);
  const inp1 = card1.querySelector('[data-ext-model-input="deepseek:1621:price:input"]');
  inp1.value = '';
  inp1.dispatch('input');
  assert.match(summary1.textContent, /Unpriced/, '无参考价模型清空自定义单价后应回退至 Unpriced');

  await ctrl.save();
  const savedDs = savedPayload.providers[0].models.find((m) => m.id === 'deepseek-chat');
  const savedUnpriced = savedPayload.providers[0].models.find((m) => m.id === 'custom-unpriced-model');
  assert.equal(Object.prototype.hasOwnProperty.call(savedDs, 'pricing'), false);
  assert.equal(savedDs.pricing, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(savedUnpriced, 'pricing'), false);
  assert.equal(savedUnpriced.pricing, undefined);

  ctrl.destroy();
});

test('R4-03.3: detectReqSeq 拦截跨提供方晚归、探测中可点击取消、超时保护与 destroy 清理', async () => {
  const env = loadExtModelsInVm({
    dict: {
      'extModels.btn.detect': 'Detect Models',
      'extModels.btn.detecting': 'Detecting…',
      'plan.form.cancel': 'Cancel',
      'diag.net.defDiag': 'Connection dropped or timed out'
    }
  });
  const container = env.doc.createElement('div');
  env.body.appendChild(container);

  const pendingDetects = [];
  const presets = [
    { preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] },
    { preset: 'openai', name: 'OpenAI', protocol: 'responses', baseUrl: 'https://api.openai.com/v1', models: [] }
  ];

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    detectTimeoutMs: 45,
    callCustomModelsApi: (req) => {
      if (req.detect) {
        const d = createDeferred();
        pendingDetects.push({ providerId: req.detect.id, deferred: d });
        return d.promise;
      }
      return Promise.resolve({
        ok: true,
        config: { enabled: true, providers: [] },
        presets,
        prices: {}
      });
    }
  });

  await ctrl.load(true);

  const getDetectBtn = () => container.querySelectorAll('.ctx-ext-toolbar .ctx-ext-btn')[0];
  const seq0 = ctrl.getState().detectReqSeq;

  getDetectBtn().click();
  assert.equal(ctrl.getState().detectLoading, true);
  assert.equal(ctrl.getState().detectReqSeq, seq0 + 1);
  assert.equal(getDetectBtn().disabled, false, '探测进行中按钮应保持可点击以允许取消');
  assert.equal(getDetectBtn().getAttribute('data-action'), 'cancel-detect');
  assert.match(getDetectBtn().textContent, /Cancel/);

  container.querySelector('[data-provider-tab="openai"]').click();
  assert.equal(ctrl.getState().activeProviderKey, 'openai');
  assert.equal(ctrl.getState().detectLoading, false);
  assert.ok(ctrl.getState().detectReqSeq > seq0 + 1, '切换提供方 Tab 必须立即推进 detectReqSeq');

  pendingDetects[0].deferred.resolve({
    ok: true,
    entries: [{ model: { id: 'deepseek-stale-late-model', label: 'Stale DeepSeek' } }]
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(container.querySelector('.ctx-ext-detect-box'), null, '提供方 A 晚归列表绝不能冲掉提供方 B 面板');

  container.querySelector('[data-provider-tab="deepseek"]').click();
  assert.equal(container.querySelector('.ctx-ext-detect-box'), null, '切回提供方 A 后旧探测结果依然已作废');

  const seqBeforeCancel = ctrl.getState().detectReqSeq;
  getDetectBtn().click();
  assert.equal(ctrl.getState().detectLoading, true);
  assert.equal(getDetectBtn().getAttribute('data-action'), 'cancel-detect');
  getDetectBtn().click();
  assert.equal(ctrl.getState().detectLoading, false, '再次点击取消必须立刻退出探测态');
  assert.ok(ctrl.getState().detectReqSeq > seqBeforeCancel + 1);

  pendingDetects[1].deferred.resolve({
    ok: true,
    entries: [{ model: { id: 'deepseek-canceled-late', label: 'Canceled Late' } }]
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(container.querySelector('.ctx-ext-detect-box'), null, '取消后的晚归响应必须被丢弃');

  getDetectBtn().click();
  assert.equal(ctrl.getState().detectLoading, true);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(ctrl.getState().detectLoading, false, '超过 detectTimeoutMs 必须自动超时收敛');
  const timeoutErrEl = container.querySelector('.ctx-ext-detect-box .ctx-ext-feedback.is-error');
  assert.ok(timeoutErrEl, '超时后应渲染错误提示');
  assert.match(timeoutErrEl.textContent, /timed out/i);

  pendingDetects[2].deferred.resolve({
    ok: true,
    entries: [{ model: { id: 'deepseek-after-timeout', label: 'After Timeout' } }]
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(container.querySelectorAll('.ctx-ext-detect-item').length, 0, '超时后晚归响应绝不能覆盖错误态');

  getDetectBtn().click();
  const seqBeforeDestroy = ctrl.getState().detectReqSeq;
  ctrl.destroy();
  assert.ok(ctrl.getState().detectReqSeq > seqBeforeDestroy, 'destroy() 必须推进序号并清理在途探测');
  pendingDetects[3].deferred.resolve({
    ok: true,
    entries: [{ model: { id: 'after-destroy', label: 'After Destroy' } }]
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(container.children.length, 0);
});

test('R4-03.4: editEpoch 防止非强制或飞行中晚归 load() 重置覆盖用户正在填写的密钥与草稿', async () => {
  const env = loadExtModelsInVm();
  const container = env.doc.createElement('div');
  env.body.appendChild(container);

  const load1 = createDeferred();
  const load2 = createDeferred();
  let callIndex = 0;

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: () => {
      callIndex += 1;
      if (callIndex === 1) return load1.promise;
      if (callIndex === 2) return load2.promise;
      return Promise.resolve({
        ok: true,
        config: {
          enabled: false,
          providers: [
            {
              id: 'official_deepseek',
              name: 'DeepSeek Server Fresh',
              preset: 'deepseek',
              protocol: 'chat',
              baseUrl: 'https://api.deepseek.com',
              enabled: true,
              models: []
            }
          ]
        },
        presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
        prices: {},
        lsAttached: true,
        needsLsRestart: false
      });
    }
  });

  const p1 = ctrl.load(false);
  load1.resolve({
    ok: true,
    config: {
      enabled: true,
      providers: [
        {
          id: 'official_deepseek',
          name: 'DeepSeek Initial',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com',
          enabled: true,
          models: []
        }
      ]
    },
    presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
    prices: {},
    lsAttached: false,
    needsLsRestart: true
  });
  await p1;

  const epochBeforeEdit = ctrl.getState().editEpoch;
  const p2 = ctrl.load(true);

  const keyInp = container.querySelector('[data-ext-field="api-key"]');
  const nameInp = container.querySelector('[data-ext-field="provider-name"]');
  keyInp.value = 'sk-user-typing-secret-123';
  keyInp.dispatch('input');
  nameInp.value = 'My Edited Provider';
  nameInp.dispatch('input');
  assert.ok(ctrl.getState().editEpoch > epochBeforeEdit, '编辑表单必须推进 editEpoch');
  assert.equal(ctrl.getState().isDirty, true);

  load2.resolve({
    ok: true,
    config: {
      enabled: false,
      providers: [
        {
          id: 'official_deepseek',
          name: 'Stale Server Snapshot',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://stale.example.com',
          enabled: true,
          models: []
        }
      ]
    },
    presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
    prices: {},
    lsAttached: true,
    needsLsRestart: false
  });
  await p2;

  assert.equal(ctrl.getState().isDirty, true, '晚归 load 返回不得清除脏状态');
  assert.equal(container.querySelector('[data-ext-field="api-key"]').value, 'sk-user-typing-secret-123', '晚归 load 严禁清空用户正在输入的 API Key');
  assert.equal(container.querySelector('[data-ext-field="provider-name"]').value, 'My Edited Provider', '晚归 load 严禁覆盖用户草稿名称');
  assert.equal(ctrl.getState().lsAttached, true, '非草稿的 LS 连通态仍可安全原地同步');

  await ctrl.load(false);
  assert.equal(callIndex, 2, '已加载且非强制 load() 不应发起冗余请求覆盖草稿');

  const container2 = env.doc.createElement('div');
  env.body.appendChild(container2);
  const firstSlowLoad = createDeferred();
  const ctrl2 = env.createExternalModelsController({
    getContainer: () => container2,
    callCustomModelsApi: () => firstSlowLoad.promise
  });
  const pFirst = ctrl2.load(false);
  ctrl2.render();
  const addProvBtn = container2.querySelector('[data-action="add-custom-provider"]');
  addProvBtn.click();
  const keyInp2 = container2.querySelector('[data-ext-field="api-key"]');
  keyInp2.value = 'sk-early-draft-key';
  keyInp2.dispatch('input');

  firstSlowLoad.resolve({
    ok: true,
    config: { enabled: false, providers: [] },
    presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
    prices: {},
    lsAttached: false,
    needsLsRestart: false
  });
  await pFirst;
  assert.equal(container2.querySelector('[data-ext-field="api-key"]').value, 'sk-early-draft-key', '首次非强制 load 晚归同样不得覆盖用户已编辑的密钥');

  ctrl.destroy();
  ctrl2.destroy();
});

test('R4-04.1: 模型卡片头部解除 WAI-ARIA 嵌套交互违规，createFlatSelect 补齐唯一 menu id 与 aria-controls', async () => {
  const env = loadExtModelsInVm();
  const container = env.doc.createElement('div');
  env.body.appendChild(container);

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async () => ({
      ok: true,
      config: {
        enabled: true,
        subagentRouting: { mode: 'custom', targetModelId: 'official_deepseek::deepseek-chat', slotOverrides: {} },
        providers: [
          {
            id: 'official_deepseek',
            name: 'DeepSeek',
            preset: 'deepseek',
            protocol: 'chat',
            baseUrl: 'https://api.deepseek.com',
            enabled: true,
            models: [
              { slot: 1630, id: 'deepseek-chat', label: 'DeepSeek Chat', enabled: true },
              { slot: 1631, id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', enabled: true }
            ]
          }
        ]
      },
      presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }],
      prices: {}
    })
  });

  await ctrl.load(true);

  const cards = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(cards.length, 2);
  const drawerIds = new Set();

  for (const card of cards) {
    const headRow = card.querySelector('.ctx-ext-model-head-row');
    assert.ok(headRow, '卡片头部外层必须为纯布局容器 .ctx-ext-model-head-row');
    assert.equal(headRow.tagName, 'DIV');
    assert.equal(headRow.getAttribute('role'), null, '外层 div 严禁声明 role="button"');
    assert.equal(headRow.getAttribute('tabindex'), null, '外层 div 严禁设置 tabindex');

    const directChildren = headRow.children;
    assert.equal(directChildren.length, 3, '启用开关、折叠触发器、快速删除按钮必须为平级三兄弟');
    const [swBtn, foldBtn, rmBtn] = directChildren;

    assert.equal(swBtn.tagName, 'BUTTON');
    assert.equal(swBtn.type, 'button');
    assert.equal(swBtn.getAttribute('role'), 'switch');

    assert.equal(foldBtn.tagName, 'BUTTON');
    assert.equal(foldBtn.type, 'button');
    assert.equal(foldBtn.classList.contains('ctx-ext-model-head'), true);
    assert.equal(foldBtn.getAttribute('aria-expanded'), 'false');
    const controlsId = foldBtn.getAttribute('aria-controls');
    assert.ok(controlsId, '折叠触发器必须带非空 aria-controls');
    assert.equal(drawerIds.has(controlsId), false, '每张模型卡片的 drawer id 必须唯一');
    drawerIds.add(controlsId);

    assert.equal(foldBtn.querySelector('button, [role="switch"], input'), null, '折叠按钮内部严禁嵌套任何交互控件');
    assert.ok(foldBtn.querySelector('.ctx-ext-model-chevron'), '折叠按钮内应包含展开箭头 SVG');

    assert.equal(rmBtn.tagName, 'BUTTON');
    assert.equal(rmBtn.type, 'button');
    assert.equal(rmBtn.getAttribute('data-action'), 'quick-remove-model');

    const drawer = card.querySelector('.ctx-ext-model-drawer');
    assert.equal(drawer.id, controlsId, 'aria-controls 必须精准指向对应抽屉 id');
    assert.equal(drawer.hidden, true);
  }

  const firstRowChildren = cards[0].querySelector('.ctx-ext-model-head-row').children;
  firstRowChildren[0].click();
  assert.equal(firstRowChildren[1].getAttribute('aria-expanded'), 'false', '点击启用开关绝不能误触折叠展开');

  firstRowChildren[1].click();
  assert.equal(firstRowChildren[1].getAttribute('aria-expanded'), 'true');
  assert.equal(cards[0].querySelector('.ctx-ext-model-drawer').hidden, false);

  firstRowChildren[1].dispatch('keydown', { key: 'Escape' });
  assert.equal(firstRowChildren[1].getAttribute('aria-expanded'), 'false', '在折叠按钮上按 Escape 应收起抽屉');

  const comboboxes = container.querySelectorAll('[role="combobox"]');
  assert.ok(comboboxes.length >= 5, '应覆盖协议选择与子代理自定义路由全部 combobox');
  const seenMenuIds = new Set();
  for (const combo of comboboxes) {
    const ariaControls = combo.getAttribute('aria-controls');
    assert.ok(ariaControls && ariaControls.trim().length > 0, '每个 combobox 必须设置非空 aria-controls');
    assert.equal(seenMenuIds.has(ariaControls), false, `combobox 菜单 id 不得重复: ${ariaControls}`);
    seenMenuIds.add(ariaControls);
    const menuEl = container.querySelector(`#${ariaControls}`);
    assert.ok(menuEl, `必须存在与 aria-controls 匹配的 listbox 节点 #${ariaControls}`);
    assert.equal(menuEl.getAttribute('role'), 'listbox');
  }

  ctrl.destroy();
});

test('R4-04.2: createBrandSvgElement 唯一递增渐变 ID 且 resolveBrandClient 剥离思考强度后缀并识别 meta 品牌', () => {
  const env = loadExtModelsInVm({ withSprite: true });

  const gradientBrands = ['gemini', 'qwen', 'minimax', 'meta'];
  const allGradientIds = new Set();

  for (const brand of gradientBrands) {
    const svgA = env.createBrandSvgElement(env.doc, brand, 16);
    const svgB = env.createBrandSvgElement(env.doc, brand, 16);

    const collectGradientAudit = (svg) => {
      const defIds = new Set();
      const urlRefs = new Set();
      const walk = (node) => {
        for (const ch of node.children) {
          const id = ch.getAttribute('id');
          if (id) defIds.add(id);
          const fill = ch.getAttribute('fill') || '';
          for (const m of fill.matchAll(/url\(#([^)]+)\)/g)) {
            urlRefs.add(m[1]);
          }
          walk(ch);
        }
      };
      walk(svg);
      return { defIds, urlRefs };
    };

    const auditA = collectGradientAudit(svgA);
    const auditB = collectGradientAudit(svgB);
    assert.ok(auditA.defIds.size > 0, `${brand} 图标应包含渐变定义 id`);
    assert.ok(auditB.defIds.size > 0, `${brand} 第二个实例应包含渐变定义 id`);
    assert.ok(auditA.urlRefs.size > 0, `${brand} 图标应引用渐变 url(#...)`);

    for (const refId of auditA.urlRefs) {
      assert.equal(auditA.defIds.has(refId), true, `${brand} 实例 A 的 url(#${refId}) 必须指向本实例重写后的渐变 id`);
    }
    for (const refId of auditB.urlRefs) {
      assert.equal(auditB.defIds.has(refId), true, `${brand} 实例 B 的 url(#${refId}) 必须指向本实例重写后的渐变 id`);
    }
    for (const id of [...auditA.defIds, ...auditB.defIds]) {
      assert.equal(allGradientIds.has(id), false, `面板内渐变 SVG id 必须全局唯一，发现重复: ${id}`);
      allGradientIds.add(id);
    }
  }

  assert.equal(env.resolveBrandClient('meta-llama/Meta-Llama-3.3-70B-Instruct (High)'), 'meta');
  assert.equal(env.resolveBrandClient('Llama-3.1-405B · \u9ad8\u601d\u8003'), 'meta');
  assert.equal(env.resolveBrandClient('claude(\u8d85\u9ad8)'), 'claude');
  assert.equal(env.resolveBrandClient('gpt-5 - Extra High'), 'openai');
  assert.equal(env.resolveBrandClient('deepseek-r1 · Max'), 'deepseek');
  assert.equal(env.resolveBrandClient('o3(\u6700\u5927)'), 'openai');
  assert.equal(env.resolveBrandClient({ baseUrl: 'https://api.meta.ai/v1', id: 'custom-slot-1' }), 'meta');
  assert.equal(env.resolveBrandClient({ providerName: 'Meta AI', id: 'custom-slot-2' }), 'meta');
  assert.equal(env.resolveBrandClient({ preset: 'meta', id: 'custom-slot-3' }), 'meta');
  assert.equal(env.resolveBrandClient({ brand: 'meta', id: 'custom-slot-4' }), 'meta');
});
