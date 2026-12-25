'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const extModelsPath = path.join(ROOT, 'src', 'renderer', 'external-models-ui.js');
const extModelsRawSrc = fs.readFileSync(extModelsPath, 'utf8');

function validateStrictSelector(sel) {
  const raw = String(sel || '');
  let idx = 0;
  while (idx < raw.length) {
    const open = raw.indexOf('[', idx);
    if (open < 0) break;
    let pos = open + 1;
    let inQuote = false;
    let closed = false;
    let sawQuoteEnd = false;
    while (pos < raw.length) {
      const ch = raw[pos];
      if (!inQuote) {
        if (ch === '"') {
          if (sawQuoteEnd) throw new SyntaxError(`Invalid selector: ${raw}`);
          inQuote = true;
        } else if (ch === ']') {
          closed = true;
          pos += 1;
          break;
        } else if (sawQuoteEnd && !/\s/.test(ch)) {
          throw new SyntaxError(`Invalid selector: ${raw}`);
        }
      } else if (ch === '\\') {
        if (pos + 1 >= raw.length) throw new SyntaxError(`Invalid selector: ${raw}`);
        const nextCh = raw[pos + 1];
        if (!/[\\"'[\]]/.test(nextCh)) throw new SyntaxError(`Invalid escape in selector: ${raw}`);
        pos += 1;
      } else if (ch === '"') {
        inQuote = false;
        sawQuoteEnd = true;
      }
      pos += 1;
    }
    if (!closed || inQuote) throw new SyntaxError(`Unclosed attribute selector: ${raw}`);
    idx = pos;
  }
}

function createStrictInteractiveDom() {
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
    validateStrictSelector(sel);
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
        validateStrictSelector(sel);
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

function loadExtModelsInVm() {
  const dom = createStrictInteractiveDom();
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
    t: (key) => key,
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

test('R23-09.1A: 打开自定义下拉菜单后按 Escape 仅收起下拉框并阻断穿透，无打开菜单时放行关闭外层弹窗', async () => {
  const env = loadExtModelsInVm();
  const hostModal = env.doc.createElement('div');
  const container = env.doc.createElement('div');
  hostModal.appendChild(container);
  env.body.appendChild(hostModal);

  let hostModalCloseCount = 0;
  let docBubbleCloseCount = 0;
  let docLateCaptureCloseCount = 0;

  hostModal.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') hostModalCloseCount += 1;
  });
  env.doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') docBubbleCloseCount += 1;
  });

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async () => ({
      ok: true,
      config: {
        enabled: true,
        providers: [
          {
            id: 'custom_alpha',
            name: 'Alpha',
            protocol: 'chat',
            baseUrl: 'https://api.alpha.example/v1',
            enabled: true,
            models: []
          }
        ]
      },
      presets: [],
      prices: {}
    })
  });

  await ctrl.load(true);

  env.doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') docLateCaptureCloseCount += 1;
  }, true);

  const selectWrap = container.querySelector('.ctx-ext-select-wrap');
  const trigger = selectWrap.querySelector('.ctx-ext-select-trigger');
  const menu = selectWrap.querySelector('.ctx-ext-select-menu');
  assert.equal(menu.hidden, true);

  trigger.click();
  assert.equal(menu.hidden, false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');

  const firstEsc = trigger.dispatch('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(env.doc.activeElement, trigger);
  assert.equal(firstEsc.defaultPrevented, true);
  assert.equal(firstEsc._stopped, true);
  assert.equal(firstEsc._immediateStopped, true);
  assert.equal(hostModalCloseCount, 0);
  assert.equal(docBubbleCloseCount, 0);
  assert.equal(docLateCaptureCloseCount, 0);

  const secondEsc = trigger.dispatch('keydown', { key: 'Escape' });
  assert.equal(secondEsc.defaultPrevented, false);
  assert.equal(secondEsc._stopped, false);
  assert.equal(secondEsc._immediateStopped, false);
  assert.equal(hostModalCloseCount, 1);
  assert.equal(docBubbleCloseCount, 1);
  assert.equal(docLateCaptureCloseCount, 1);

  ctrl.destroy();
});

test('R23-09.1B: IME 组合态 isComposing 或 keyCode 229 按 Escape 不关闭下拉菜单也不拦截事件', async () => {
  const env = loadExtModelsInVm();
  const container = env.doc.createElement('div');
  env.body.appendChild(container);

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async () => ({
      ok: true,
      config: {
        enabled: true,
        providers: [
          {
            id: 'custom_ime',
            name: 'IME Test',
            protocol: 'chat',
            baseUrl: 'https://api.ime.example/v1',
            enabled: true,
            models: []
          }
        ]
      },
      presets: [],
      prices: {}
    })
  });

  await ctrl.load(true);

  const selectWrap = container.querySelector('.ctx-ext-select-wrap');
  const trigger = selectWrap.querySelector('.ctx-ext-select-trigger');
  const menu = selectWrap.querySelector('.ctx-ext-select-menu');
  const firstOpt = menu.querySelector('.ctx-ext-select-option');

  trigger.click();
  assert.equal(menu.hidden, false);

  const composingEv = trigger.dispatch('keydown', { key: 'Escape', isComposing: true });
  assert.equal(menu.hidden, false);
  assert.equal(composingEv.defaultPrevented, false);
  assert.equal(composingEv._stopped, false);

  const keyCode229Ev = firstOpt.dispatch('keydown', { key: 'Escape', keyCode: 229 });
  assert.equal(menu.hidden, false);
  assert.equal(keyCode229Ev.defaultPrevented, false);
  assert.equal(keyCode229Ev._stopped, false);

  const realEscEv = firstOpt.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(menu.hidden, true);
  assert.equal(realEscEv.defaultPrevented, true);
  assert.equal(realEscEv._stopped, true);
  assert.equal(realEscEv._immediateStopped, true);

  ctrl.destroy();
});

test('R23-09.2: 多张未保存新建模型卡使用稳定 _uiKey，删前卡后后续卡片展开态与定价面板不串位且不泄漏保存负载', async () => {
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
          prices: {}
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          providers: [
            {
              id: 'custom_cards',
              name: 'Cards Provider',
              protocol: 'chat',
              baseUrl: 'https://api.cards.example/v1',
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

  const addModelBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Add Model') || b.textContent.includes('extModels.btn.addModel'));
  assert.ok(addModelBtn);

  addModelBtn.click();
  addModelBtn.click();
  addModelBtn.click();

  const initialCards = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(initialCards.length, 3);

  const idInputs = initialCards.map((card) => card.querySelectorAll('input').find((inp) => String(inp.getAttribute('data-ext-model-input') || '').endsWith(':id')));
  const cardKeys = idInputs.map((inp) => String(inp.getAttribute('data-ext-model-input')).replace(/:id$/, ''));
  assert.equal(new Set(cardKeys).size, 3);
  assert.ok(cardKeys.every((k) => /:u\d+$/.test(k)));

  idInputs[0].value = 'draft-alpha';
  idInputs[0].dispatch('input');
  idInputs[1].value = 'draft-beta';
  idInputs[1].dispatch('input');
  idInputs[2].value = 'draft-gamma';
  idInputs[2].dispatch('input');

  initialCards[0].querySelector('.ctx-ext-model-head').click();
  initialCards[2].querySelector('.ctx-ext-model-head').click();

  const betaPricing = initialCards[1].querySelector('.ctx-ext-pricing-details');
  betaPricing.open = true;
  betaPricing.dispatch('toggle');

  assert.equal(initialCards[0].querySelector('.ctx-ext-model-head').getAttribute('aria-expanded'), 'false');
  assert.equal(initialCards[1].querySelector('.ctx-ext-model-head').getAttribute('aria-expanded'), 'true');
  assert.equal(initialCards[1].querySelector('.ctx-ext-pricing-details').open, true);
  assert.equal(initialCards[2].querySelector('.ctx-ext-model-head').getAttribute('aria-expanded'), 'false');

  initialCards[0].querySelector('[data-action="quick-remove-model"]').click();

  const afterRemoveFirst = container.querySelectorAll('.ctx-ext-model-card');
  assert.equal(afterRemoveFirst.length, 2);

  const remainingBetaCard = afterRemoveFirst[0];
  const remainingGammaCard = afterRemoveFirst[1];
  assert.equal(remainingBetaCard.getAttribute('data-ext-model-id'), 'draft-beta');
  assert.equal(remainingGammaCard.getAttribute('data-ext-model-id'), 'draft-gamma');

  assert.equal(remainingBetaCard.querySelector('.ctx-ext-model-head').getAttribute('aria-expanded'), 'true');
  assert.equal(remainingBetaCard.querySelector('.ctx-ext-model-drawer').hidden, false);
  assert.equal(remainingBetaCard.querySelector('.ctx-ext-pricing-details').open, true);
  const betaIdInputAfter = remainingBetaCard.querySelectorAll('input').find((inp) => String(inp.getAttribute('data-ext-model-input') || '').endsWith(':id'));
  assert.equal(betaIdInputAfter.value, 'draft-beta');
  assert.equal(betaIdInputAfter.getAttribute('data-ext-model-input'), `${cardKeys[1]}:id`);

  assert.equal(remainingGammaCard.querySelector('.ctx-ext-model-head').getAttribute('aria-expanded'), 'false');
  assert.equal(remainingGammaCard.querySelector('.ctx-ext-model-drawer').hidden, true);

  await ctrl.save();
  assert.ok(savedPayload);
  const savedProv = savedPayload.providers.find((p) => p.id === 'custom_cards');
  assert.equal(savedProv.models.length, 2);
  for (const m of savedProv.models) {
    assert.equal(Object.prototype.hasOwnProperty.call(m, '_uiKey'), false);
    assert.equal(JSON.stringify(m).includes('_uiKey'), false);
  }

  ctrl.destroy();
});

test('R23-09.3: 自定义服务商标识含双引号与反斜杠时 syncProviderCountInPlace 与焦点恢复不抛 SyntaxError', async () => {
  const env = loadExtModelsInVm();
  const container = env.doc.createElement('div');
  env.body.appendChild(container);
  const trickyProviderId = 'custom"quote\\slash[1]';

  const ctrl = env.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async () => ({
      ok: true,
      config: {
        enabled: true,
        providers: [
          {
            id: trickyProviderId,
            name: 'Tricky Provider',
            protocol: 'chat',
            baseUrl: 'https://api.tricky.example/v1',
            enabled: true,
            models: [
              {
                id: 'model-one',
                label: 'Model One',
                enabled: true
              }
            ]
          }
        ]
      },
      presets: [],
      prices: {}
    })
  });

  await ctrl.load(true);

  const findTrickyPill = () => container
    .querySelectorAll('[data-provider-tab]')
    .find((el) => el.getAttribute('data-provider-tab') === trickyProviderId);

  const pillBefore = findTrickyPill();
  assert.ok(pillBefore);
  assert.equal(pillBefore.querySelector('.ctx-ext-provider-count')?.textContent, '1');

  const addModelBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Add Model') || b.textContent.includes('extModels.btn.addModel'));
  assert.ok(addModelBtn);
  assert.doesNotThrow(() => addModelBtn.click());
  assert.equal(findTrickyPill().querySelector('.ctx-ext-provider-count')?.textContent, '2');

  const modelSwitches = container.querySelectorAll('.ctx-ext-model-card .ctx-ext-switch');
  assert.equal(modelSwitches.length, 2);
  assert.doesNotThrow(() => modelSwitches[0].click());
  assert.equal(findTrickyPill().querySelector('.ctx-ext-provider-count')?.textContent, '1');

  assert.doesNotThrow(() => modelSwitches[1].click());
  assert.equal(findTrickyPill().querySelector('.ctx-ext-provider-count'), null);

  assert.doesNotThrow(() => modelSwitches[1].click());
  assert.equal(findTrickyPill().querySelector('.ctx-ext-provider-count')?.textContent, '1');

  const secondCardIdInput = container
    .querySelectorAll('.ctx-ext-model-card')[1]
    .querySelectorAll('input')
    .find((inp) => String(inp.getAttribute('data-ext-model-input') || '').endsWith(':id'));
  assert.ok(secondCardIdInput);
  secondCardIdInput.focus();
  assert.doesNotThrow(() => ctrl.render({ force: true }));
  assert.equal(
    env.doc.activeElement?.getAttribute?.('data-ext-model-input'),
    secondCardIdInput.getAttribute('data-ext-model-input')
  );

  ctrl.destroy();
});
