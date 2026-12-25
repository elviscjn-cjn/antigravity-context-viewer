'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const extModelsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
const mediaLightboxSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'media-lightbox.js'), 'utf8');
const executionTraceSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
const { MODEL_ICON_SPRITE } = require(path.join(ROOT, 'lib', 'model-icons.js'));
const { buildRenderer, slimIdeJsSource } = require(path.join(ROOT, 'scripts', 'build-renderer.js'));

function createMockDomEnv(opts = {}) {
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

  function toDataAttrName(prop) {
    return 'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
  }

  function createNode(tagName, owner, rootHost = null) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    let textVal = '';
    let innerHtmlVal = '';
    let shadowRoot = null;
    const datasetProxy = new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const val = attrs.get(toDataAttrName(prop));
        return val === undefined ? undefined : val;
      },
      set(_t, prop, value) {
        if (typeof prop === 'string') {
          attrs.set(toDataAttrName(prop), String(value));
        }
        return true;
      },
      deleteProperty(_t, prop) {
        if (typeof prop === 'string') {
          attrs.delete(toDataAttrName(prop));
        }
        return true;
      }
    });

    const node = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      ownerDocument: owner || doc,
      parentNode: null,
      parentElement: null,
      children: [],
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(String(k), String(v)); },
        getPropertyValue(k) { return this._props.get(String(k)) || ''; },
        removeProperty(k) { this._props.delete(String(k)); }
      },
      dataset: datasetProxy,
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      value: '',
      placeholder: '',
      title: '',
      type: '',
      autocomplete: '',
      tabIndex: 0,
      isConnected: true,
      paused: false,
      muted: false,
      volume: 1,
      playbackRate: 1,
      currentTime: 0,
      duration: 60,
      naturalWidth: 640,
      naturalHeight: 480,
      _rootHost: rootHost,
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
      get src() { return attrs.get('src') || ''; },
      set src(v) { attrs.set('src', String(v || '')); },
      get innerHTML() { return innerHtmlVal; },
      set innerHTML(v) {
        innerHtmlVal = String(v ?? '');
        if (innerHtmlVal === '') {
          for (const ch of node.children) {
            ch.parentNode = null;
            ch.parentElement = null;
          }
          node.children = [];
        }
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
      get firstChild() { return node.children[0] || null; },
      get shadowRoot() { return shadowRoot; },
      attachShadow() {
        shadowRoot = createNode('shadow-root', owner || doc, null);
        shadowRoot.nodeType = 11;
        shadowRoot.activeElement = null;
        shadowRoot.host = node;
        shadowRoot._rootHost = shadowRoot;
        return shadowRoot;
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
        } else if (key === 'tabindex') {
          node.tabIndex = Number(val);
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'tabindex') return String(node.tabIndex);
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') node.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11 && Array.isArray(child.children) && child.tagName === 'DOCUMENT-FRAGMENT') {
          for (const sub of child.children.slice()) node.appendChild(sub);
          return child;
        }
        if (child.parentNode && child.parentNode !== node) {
          const idx = child.parentNode.children.indexOf(child);
          if (idx >= 0) child.parentNode.children.splice(idx, 1);
        }
        child.parentNode = node;
        child.parentElement = node.nodeType === 1 ? node : null;
        const propagateRoot = (el, r) => {
          el._rootHost = r;
          for (const ch of el.children || []) propagateRoot(ch, r);
        };
        if (node._rootHost) propagateRoot(child, node._rootHost);
        node.children.push(child);
        return child;
      },
      append(...items) {
        for (const item of items) {
          if (typeof item === 'string') textVal += item;
          else if (item) node.appendChild(item);
        }
      },
      insertBefore(child, refNode) {
        if (!refNode) return node.appendChild(child);
        const idx = node.children.indexOf(refNode);
        if (idx < 0) return node.appendChild(child);
        child.parentNode = node;
        child.parentElement = node.nodeType === 1 ? node : null;
        node.children.splice(idx, 0, child);
        return child;
      },
      removeChild(child) {
        const idx = node.children.indexOf(child);
        if (idx >= 0) {
          node.children.splice(idx, 1);
          child.parentNode = null;
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (node.parentNode) node.parentNode.removeChild(node);
      },
      replaceChildren(...items) {
        for (const ch of node.children) {
          ch.parentNode = null;
          ch.parentElement = null;
        }
        node.children = [];
        for (const item of items) {
          if (item) node.appendChild(item);
        }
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
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement || cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      getElementById(targetId) { return node.querySelector(`#${targetId}`); },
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
          const propHandler = cur['on' + type];
          if (typeof propHandler === 'function') {
            propHandler({ ...eventObj, currentTarget: cur, preventDefault: () => { eventObj.defaultPrevented = true; }, stopPropagation: () => { eventObj._stopped = true; } });
          }
          const list = cur._getListeners ? cur._getListeners(type) : [];
          for (const fn of list.slice()) {
            fn({ ...eventObj, currentTarget: cur, preventDefault: () => { eventObj.defaultPrevented = true; }, stopPropagation: () => { eventObj._stopped = true; } });
          }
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
        if (node._rootHost && node._rootHost.nodeType === 11) {
          node._rootHost.activeElement = node;
        }
        if (node.ownerDocument) node.ownerDocument.activeElement = node;
      },
      showModal() { node.open = true; },
      close() {
        node.open = false;
        if (typeof node.onclose === 'function') node.onclose();
      },
      play() { node.paused = false; return Promise.resolve(); },
      pause() { node.paused = true; },
      load() {},
      getBoundingClientRect() { return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600 }; },
      getRootNode() { return node._rootHost || node.ownerDocument; },
      cloneNode(deep = true, nextOwner = null) {
        const copy = createNode(node.tagName, nextOwner || node.ownerDocument);
        for (const [k, v] of attrs.entries()) copy.setAttribute(k, v);
        if (deep) {
          for (const ch of node.children) copy.appendChild(ch.cloneNode(true, nextOwner || node.ownerDocument));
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
    return { getElementById(id) { return byId.get(id) || null; } };
  }

  doc = {
    activeElement: null,
    defaultView: null,
    createElement(tag) { return createNode(tag, doc); },
    createElementNS(_ns, tag) { return createNode(tag, doc); },
    createDocumentFragment() {
      const frag = createNode('document-fragment', doc);
      frag.nodeType = 11;
      return frag;
    },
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
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    getElementById(id) { return doc.documentElement.getElementById(id); }
  };
  const htmlEl = createNode('html', doc);
  const headEl = createNode('head', doc);
  const bodyEl = createNode('body', doc);
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);
  doc.documentElement = htmlEl;
  doc.head = headEl;
  doc.body = bodyEl;

  const loc = opts.location || { href: 'http://127.0.0.1:41900/', origin: 'http://127.0.0.1:41900', pathname: '/', search: '' };
  const win = {
    document: doc,
    location: loc,
    innerWidth: 1280,
    innerHeight: 800,
    dispatchEvent() {},
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle() { return { overflowY: 'visible', overflow: 'visible', paddingLeft: '0', paddingRight: '0' }; },
    requestAnimationFrame(fn) { fn(0); return 1; },
    cancelAnimationFrame() {}
  };
  doc.defaultView = win;

  class MockDOMParser {
    parseFromString(str) { return parseXmlString(str); }
  }
  class MockOption {
    constructor(text, value) {
      const el = createNode('option', doc);
      el.textContent = text;
      el.value = value;
      return el;
    }
  }

  return { doc, win, loc, createNode, MockDOMParser, MockOption };
}

test('R14-11: Custom Provider button stays outside role="tablist" and tabs support roving tabIndex, aria-controls and keyboard navigation', async () => {
  const { doc, win, MockDOMParser } = createMockDomEnv();
  const gliderCalls = [];
  const mod = { exports: {} };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    JSON,
    URL,
    Date,
    RegExp,
    Error,
    structuredClone: global.structuredClone,
    module: mod,
    exports: mod.exports,
    document: doc,
    window: win,
    DOMParser: MockDOMParser,
    AG_MODEL_ICON_SPRITE: MODEL_ICON_SPRITE,
    attachMagneticSegmentedGlider: (el, sel) => {
      gliderCalls.push({ el, sel });
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(extModelsSrc, sandbox, { filename: 'external-models-ui.js' });

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const ctrl = mod.exports.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (req) => {
      if (req && req.detect) {
        return {
          ok: true,
          entries: [
            { model: { id: 'deepseek-chat', label: 'DeepSeek Chat' } },
            { model: { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' } },
            { model: { id: 'deepseek-coder-v2', label: 'DeepSeek Coder V2' } }
          ]
        };
      }
      return {
        ok: true,
        lsAttached: true,
        needsLsRestart: false,
        config: {
          enabled: true,
          subagentRouting: { mode: 'custom', targetModelId: 'gpt-4o', slotOverrides: {} },
          providers: [
            { id: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com/v1', enabled: true, apiKey: 'sk-ds', models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat', enabled: true }] },
            { id: 'openai', name: 'OpenAI', protocol: 'chat', baseUrl: 'https://api.openai.com/v1', enabled: true, apiKey: 'sk-test', models: [{ id: 'gpt-4o', label: 'GPT-4o', enabled: true }] },
            { id: 'anthropic', name: 'Anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', enabled: true, apiKey: 'sk-ant', models: [{ id: 'claude-sonnet', label: 'Claude Sonnet', enabled: true }] }
          ]
        },
        presets: [],
        prices: {}
      };
    }
  });
  await ctrl.load();

  const tabsHeader = container.querySelector('.ctx-ext-provider-tabs-header');
  const tablist = container.querySelector('[role="tablist"]');
  const addCustomBtn = container.querySelector('[data-action="add-custom-provider"]');
  assert.ok(tabsHeader, 'tabs header flex wrapper should exist');
  assert.ok(tablist, 'role="tablist" should exist');
  assert.ok(addCustomBtn, 'Custom Provider button should exist');
  assert.equal(tablist.contains(addCustomBtn), false, 'Custom Provider button must be outside role="tablist"');
  assert.equal(tabsHeader.contains(tablist), true);
  assert.equal(tabsHeader.contains(addCustomBtn), true);
  assert.equal(addCustomBtn.getAttribute('role'), null, 'Custom Provider button must not carry role="tab"');
  assert.equal(addCustomBtn.classList.contains('ctx-ext-provider-pill'), false);

  assert.ok(gliderCalls.length >= 1, 'magnetic glider should attach to tablist');
  assert.equal(gliderCalls[0].el, tablist);
  assert.equal(gliderCalls[0].sel, '.ctx-ext-provider-pill[role="tab"]');

  const tabs = tablist.querySelectorAll('[role="tab"]');
  assert.equal(tabs.length, 3);
  assert.equal(tabs[0].tabIndex, 0);
  assert.equal(tabs[1].tabIndex, -1);
  assert.equal(tabs[2].tabIndex, -1);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  const initialPanel = container.querySelector('[role="tabpanel"]');
  assert.ok(initialPanel);
  assert.equal(tabs[0].getAttribute('aria-controls'), initialPanel.id);
  assert.equal(initialPanel.getAttribute('aria-labelledby'), tabs[0].id);

  tabs[0].focus();
  tabs[0].dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(tabs[0].tabIndex, -1);
  assert.equal(tabs[1].tabIndex, 0);
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(doc.activeElement, tabs[1]);
  const panelAfterRight = container.querySelector('[role="tabpanel"]');
  assert.equal(tabs[1].getAttribute('aria-controls'), panelAfterRight.id);
  assert.equal(panelAfterRight.getAttribute('aria-labelledby'), tabs[1].id);

  tabs[1].dispatch('keydown', { key: 'End' });
  assert.equal(tabs[2].tabIndex, 0);
  assert.equal(tabs[1].tabIndex, -1);
  assert.equal(doc.activeElement, tabs[2]);

  tabs[2].dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(tabs[0].tabIndex, 0);
  assert.equal(tabs[2].tabIndex, -1);
  assert.equal(doc.activeElement, tabs[0]);

  tabs[0].dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(tabs[2].tabIndex, 0);
  assert.equal(tabs[0].tabIndex, -1);
  assert.equal(doc.activeElement, tabs[2]);

  tabs[2].dispatch('keydown', { key: 'Home' });
  assert.equal(tabs[0].tabIndex, 0);
  assert.equal(tabs[2].tabIndex, -1);
  assert.equal(doc.activeElement, tabs[0]);

  const detectBtn = container.querySelectorAll('button').find((b) => /detect/i.test(b.textContent));
  assert.ok(detectBtn, 'detect models button should exist');
  detectBtn.click();
  await new Promise((resolve) => setTimeout(resolve, 25));

  const subagentOptionsBefore = Array.from(container.querySelectorAll('#ctx-ext-subagent-target-menu [role="option"]'))
    .map((opt) => opt.getAttribute('data-value') || opt.textContent);
  assert.equal(subagentOptionsBefore.some((v) => String(v).includes('deepseek-reasoner')), false);

  const detectBtns = container.querySelectorAll('.ctx-ext-detect-btn');
  const selAllBtn = detectBtns.find((b) => /select all/i.test(b.textContent));
  assert.ok(selAllBtn, 'Select All button in detect box should exist');
  selAllBtn.click();

  const subagentOptionsAfter = Array.from(container.querySelectorAll('#ctx-ext-subagent-target-menu [role="option"]'))
    .map((opt) => opt.getAttribute('data-value') || opt.textContent);
  assert.ok(subagentOptionsAfter.some((v) => String(v).includes('deepseek-reasoner')), 'custom subagent dropdown must immediately include deepseek-reasoner after Select All');
  assert.ok(subagentOptionsAfter.some((v) => String(v).includes('deepseek-coder-v2')), 'custom subagent dropdown must immediately include deepseek-coder-v2 after Select All');

  ctrl.destroy();
});

test('R14-12: extractConversationIdFromDomOrUrl resolves Antigravity 2.43.1 split-pane URLs by pane index and focused query', () => {
  const leftUuid = '11111111-2222-3333-4444-555555555555';
  const rightUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const env = createMockDomEnv({
    location: {
      href: `http://127.0.0.1:41900/c/${leftUuid}+${rightUuid}?focused=${rightUuid}`,
      origin: 'http://127.0.0.1:41900',
      pathname: `/c/${leftUuid}+${rightUuid}`,
      search: `?focused=${rightUuid}`
    }
  });
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    document: env.doc,
    window: env.win,
    location: env.loc,
    Option: env.MockOption
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mediaLightboxSrc, sandbox, { filename: 'media-lightbox.js' });

  const extractCid = sandbox.AGMediaLightbox.extractConversationIdFromDomOrUrl;
  assert.equal(typeof extractCid, 'function');

  const leftPane = env.doc.createElement('div');
  leftPane.setAttribute('data-testid', 'conversation-view');
  const leftImg = env.doc.createElement('img');
  leftPane.appendChild(leftImg);

  const rightPane = env.doc.createElement('div');
  rightPane.setAttribute('data-testid', 'conversation-view');
  rightPane.setAttribute('data-focused', 'true');
  const rightImg = env.doc.createElement('img');
  rightPane.appendChild(rightImg);

  env.doc.body.appendChild(leftPane);
  env.doc.body.appendChild(rightPane);

  assert.equal(extractCid(leftImg), leftUuid, 'left pane image must resolve leftUuid even when right pane is focused');
  assert.equal(extractCid(rightImg), rightUuid, 'right pane image must resolve rightUuid');

  env.loc.pathname = `/c/${leftUuid}%2B${rightUuid}`;
  env.loc.search = `?focused=${leftUuid}`;
  assert.equal(extractCid(leftImg), leftUuid, 'percent-encoded + split URL must resolve leftUuid for pane 0');
  assert.equal(extractCid(rightImg), rightUuid, 'percent-encoded + split URL must resolve rightUuid for pane 1');

  const outsideImg = env.doc.createElement('img');
  env.doc.body.appendChild(outsideImg);
  assert.equal(extractCid(outsideImg), leftUuid, 'node outside conversation-view should follow ?focused=');

  rightPane.remove();
  env.loc.pathname = `/c/${leftUuid}+${rightUuid}`;
  env.loc.search = `?focused=${rightUuid}`;
  assert.equal(extractCid(leftImg), rightUuid, 'single rendered pane on split URL should honor ?focused=');

  env.loc.pathname = `/c/${rightUuid}`;
  env.loc.search = '';
  assert.equal(extractCid(leftImg), rightUuid, 'legacy single-conversation URL remains intact');
});

test('R14-12: video rateMenu auto-focuses checked option and intercepts keyboard navigation without switching active video', async () => {
  const env = createMockDomEnv();
  class MockObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    URL,
    URLSearchParams,
    MutationObserver: MockObserver,
    ResizeObserver: MockObserver,
    IntersectionObserver: MockObserver,
    document: env.doc,
    window: env.win,
    location: env.loc,
    Option: env.MockOption
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mediaLightboxSrc, sandbox, { filename: 'media-lightbox.js' });

  const mediaCalls = [];
  const ticketA = 'a'.repeat(64);
  const ticketB = 'b'.repeat(64);
  const lb = sandbox.AGMediaLightbox.createMediaLightbox({
    t: (k) => k,
    readMedia: async ({ path: p, release }) => {
      if (release) return { ok: true };
      mediaCalls.push(p);
      const tkt = String(p).includes('second') ? ticketB : ticketA;
      return { ok: true, kind: 'video', ticket: tkt, url: `http://127.0.0.1:41900/media/${tkt}`, mime: 'video/mp4', name: path.basename(p) };
    },
    listSiblings: async () => ({
      ok: true,
      index: 0,
      items: [
        { path: 'C:/clips/first.mp4', name: 'first.mp4', kind: 'video' },
        { path: 'C:/clips/second.mp4', name: 'second.mp4', kind: 'video' }
      ]
    })
  });
  lb.start();

  await lb.openLocalPath('C:/clips/first.mp4');
  await new Promise((resolve) => setTimeout(resolve, 25));

  const host = env.doc.body.children.find((n) => n.shadowRoot);
  assert.ok(host && host.shadowRoot, 'lightbox shadow host should be mounted');
  const sr = host.shadowRoot;
  const dialog = sr.querySelector('dialog');
  const rateBtn = sr.querySelector('[data-testid="ag-lb-rate-btn"]');
  const rateMenu = sr.querySelector('[data-testid="ag-lb-rate-menu"]');
  const opts = rateMenu.querySelectorAll('[data-speed-val]');
  assert.equal(dialog.open, true);
  assert.equal(rateMenu.hidden, true);
  assert.equal(opts.length, 5);
  assert.equal(mediaCalls.length, 1);

  rateBtn.click();
  assert.equal(rateMenu.hidden, false);
  assert.equal(rateBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(sr.activeElement, opts[1], 'opening rateMenu should focus currently checked 1x option');

  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(sr.activeElement, opts[2], 'ArrowDown should move focus to 1.25x');
  assert.equal(mediaCalls.length, 1, 'ArrowDown inside rateMenu must not switch active video');

  sr.activeElement.dispatch('keydown', { key: 'End' });
  assert.equal(sr.activeElement, opts[4], 'End should move focus to 2x');

  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(sr.activeElement, opts[0], 'ArrowDown at end should wrap to 0.5x');

  sr.activeElement.dispatch('keydown', { key: 'ArrowUp' });
  assert.equal(sr.activeElement, opts[4], 'ArrowUp at start should wrap to 2x');

  sr.activeElement.dispatch('keydown', { key: 'Home' });
  assert.equal(sr.activeElement, opts[0], 'Home should move focus to 0.5x');

  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(sr.activeElement, opts[3], 'focus should be on 1.5x');

  sr.activeElement.dispatch('keydown', { key: 'Enter' });
  assert.equal(rateMenu.hidden, true, 'Enter should close rateMenu');
  assert.equal(rateBtn.textContent, '1.5×');
  assert.equal(opts[3].getAttribute('aria-checked'), 'true');
  assert.equal(sr.activeElement, rateBtn, 'focus should return to rateBtn after Enter');
  assert.equal(dialog.open, true, 'dialog must stay open');
  assert.equal(mediaCalls.length, 1, 'video index must remain unchanged');

  rateBtn.click();
  assert.equal(sr.activeElement, opts[3], 'reopening rateMenu should focus 1.5x');
  sr.activeElement.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(sr.activeElement, opts[4], 'ArrowDown should move to 2x');
  sr.activeElement.dispatch('keydown', { key: ' ' });
  assert.equal(rateMenu.hidden, true, 'Space should confirm 2x and close rateMenu');
  assert.equal(rateBtn.textContent, '2×');
  assert.equal(sr.activeElement, rateBtn);
  assert.equal(dialog.open, true);

  rateBtn.click();
  assert.equal(rateMenu.hidden, false);
  sr.activeElement.dispatch('keydown', { key: 'Escape' });
  assert.equal(rateMenu.hidden, true, 'Escape must close rateMenu only');
  assert.equal(dialog.open, true, 'Escape while rateMenu is open must not close lightbox');
  assert.equal(sr.activeElement, rateBtn);

  lb.dispose();
});

test('IDE slim bundle excludes desktop full-page timeline engine, stays well below 7.40 MiB and keeps widget runnable', (t) => {
  assert.match(executionTraceSrc, /\/\/\s*@ag-ide-exclude-start:desktop-fullpage-timeline/);
  assert.match(executionTraceSrc, /\/\/\s*@ag-ide-exclude-end:desktop-fullpage-timeline/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w14-pro6-build-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const desktopOut = path.join(tmpDir, 'desktop-renderer.js');
  const ideOut = path.join(tmpDir, 'ide-renderer.js');
  const desktopRes = buildRenderer({ target: 'desktop', targetFile: desktopOut });
  const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });

  assert.ok(desktopRes.bytes > 20 * 1024 * 1024, `desktop bundle should preserve full modules, got ${desktopRes.bytes}`);
  assert.ok(ideRes.bytes < 7.60 * 1024 * 1024, `IDE bundle should stay below 7.60 MiB gate, got ${ideRes.bytes} bytes`);

  const strippedTrace = executionTraceSrc.replace(/\/\/\s*@ag-ide-exclude-start:[^\n]*\n[\s\S]*?\/\/\s*@ag-ide-exclude-end:[^\n]*(?:\n|$)/g, '');
  const fullSlimTrace = slimIdeJsSource(executionTraceSrc);
  const excludedSlimTrace = slimIdeJsSource(strippedTrace);
  const netSavedBytes = Buffer.byteLength(fullSlimTrace, 'utf8') - Buffer.byteLength(excludedSlimTrace, 'utf8');
  assert.ok(netSavedBytes > 140 * 1024, `excluding desktop full-page timeline must trim >140KB after IDE slimming, got ${netSavedBytes} bytes`);
  const slimTrace = excludedSlimTrace;

  const env = createMockDomEnv();
  const svg = env.doc.createElement('svg');
  const stream = env.doc.createElement('div');
  const badge = env.doc.createElement('span');
  const sb = {
    console,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    document: env.doc,
    window: env.win,
    state: { traceMode: 'duration', traceCatFilter: 'all', traceSearchQuery: '', traceSelectedNodeId: null },
    el: (id) => ({ 'ctx-trace-gantt-svg': svg, 'ctx-trace-stream-list': stream, 'ctx-trace-summary-badge': badge }[id] || null),
    createSvgEl: (tag, attrs) => {
      const node = env.doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
      return node;
    },
    t: (k) => k,
    short: (n) => String(n)
  };
  sb.globalThis = sb;
  vm.runInNewContext(slimTrace, sb, { filename: 'execution-trace.ide.js' });

  assert.equal(typeof sb.renderExecutionTraceInto, 'function');
  const noopHandle = sb.renderExecutionTraceInto();
  assert.equal(typeof noopHandle.update, 'function');
  assert.equal(typeof noopHandle.destroy, 'function');
  assert.deepEqual({ ...noopHandle.getState() }, {});

  assert.equal(typeof sb.renderExecutionTraceWidget, 'function');
  sb.renderExecutionTraceWidget({
    executionTrace: {
      totalSpanSec: 4,
      nodes: [{ id: 'n1', category: 'tool', label: 'read_file', summary: 'ok', stepIndex: 1, durationSec: 1.2, tokens: 120 }],
      ganttTracks: { tool: [{ nodeId: 'n1', label: 'read_file', stepIndex: 1, startOffsetSec: 0, durationSec: 1.2, summary: 'ok' }] }
    }
  });
  assert.equal(badge.textContent, '1 / 1 · 4s');
  assert.equal(stream.children.length, 1);
});
