'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const PACK_C_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-c.js'), 'utf8');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));

function createMockCanvasCtx() {
  return {
    save() {},
    restore() {},
    setTransform() {},
    scale() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {},
    clip() {},
    drawImage() {},
    fillText() {},
    setLineDash() {},
    measureText(txt) { return { width: String(txt || '').length * 6 }; },
    createLinearGradient() { return { addColorStop() {} }; }
  };
}

function createFakeTimers() {
  let now = 1000;
  let seq = 0;
  const tasks = new Map();
  const setTimeoutFn = (fn, delay = 0) => {
    const id = ++seq;
    tasks.set(id, { id, fn, runAt: now + Math.max(0, Number(delay) || 0) });
    return id;
  };
  const clearTimeoutFn = (id) => {
    tasks.delete(id);
  };
  const advance = (ms) => {
    now += Math.max(0, Number(ms) || 0);
    while (true) {
      let next = null;
      for (const item of tasks.values()) {
        if (item.runAt <= now && (!next || item.runAt < next.runAt || (item.runAt === next.runAt && item.id < next.id))) {
          next = item;
        }
      }
      if (!next) break;
      tasks.delete(next.id);
      next.fn();
    }
  };
  return {
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    advance,
    pendingCount: () => tasks.size,
    now: () => now
  };
}

function createQuotaBoardSandbox(opts = {}) {
  const timers = createFakeTimers();
  const winListeners = new Map();
  const rafQueue = [];
  let rafSeq = 0;

  const raf = (fn) => {
    const id = ++rafSeq;
    rafQueue.push({ id, fn });
    return id;
  };
  const caf = (id) => {
    const idx = rafQueue.findIndex((x) => x.id === id);
    if (idx >= 0) rafQueue.splice(idx, 1);
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.fn(timers.now());
  };

  function makeNode(tag, ownerDoc) {
    const attrs = new Map();
    const listeners = new Map();
    const classSet = new Set();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      children: [],
      style: {},
      value: '',
      textContent: '',
      _clickCount: 0,
      classList: {
        add(...cs) { cs.filter(Boolean).forEach((c) => classSet.add(c)); },
        remove(...cs) { cs.filter(Boolean).forEach((c) => classSet.delete(c)); },
        toggle(c, force) {
          const on = force === undefined ? !classSet.has(c) : Boolean(force);
          if (on) classSet.add(c); else classSet.delete(c);
          return on;
        },
        contains(c) { return classSet.has(c); }
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = node;
        node.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const i = node.children.indexOf(ch);
        if (i >= 0) {
          node.children.splice(i, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      remove() {
        if (node.parentNode) node.parentNode.removeChild(node);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.get(type).delete(fn);
      },
      dispatchEvent(ev) {
        const e = Object.assign({ target: node, stopPropagation() {}, preventDefault() {} }, ev);
        const set = listeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        return true;
      },
      click() {
        node._clickCount += 1;
        node.dispatchEvent({ type: 'click' });
      },
      getBoundingClientRect() {
        return { left: 10, top: 20, right: 90, bottom: 50, width: 80, height: 30 };
      },
      getRootNode() { return ownerDoc; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (sel === '[data-ag-pool-color-picker="true"]' && ch.getAttribute('data-ag-pool-color-picker') === 'true') out.push(ch);
            else if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      }
    };
    return node;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) { return makeNode(tag, doc); },
    createElementNS(_ns, tag) { return makeNode(tag, doc); }
  };
  doc.head = makeNode('head', doc);
  doc.body = makeNode('body', doc);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (winListeners.has(type)) winListeners.get(type).delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
      return true;
    },
    getListenerCount(type) {
      return winListeners.has(type) ? winListeners.get(type).size : 0;
    },
    getComputedStyle: () => ({ backgroundColor: 'rgb(24, 24, 28)', display: 'block', visibility: 'visible', getPropertyValue: () => '' })
  };
  doc.defaultView = win;

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };

  const sandbox = {
    document: doc,
    window: win,
    localStorage,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Date,
    RegExp,
    Promise,
    __AGContextMeterCore: core,
    currentPanelLanguage: 'zh-CN',
    t: (k) => k,
    resolveTheme: () => 'dark',
    formatCountdownMsCompact: (ms) => `${Math.max(1, Math.round(ms / 60000))}m`
  };
  if (typeof opts.formatQuotaWindowTitle === 'function') {
    sandbox.formatQuotaWindowTitle = opts.formatQuotaWindowTitle;
  }
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${QUOTA_BOARD_SRC}\nthis.__exports = { pickPoolColor, disposeActivePoolColorPicker, readPoolColorOverrides, savePoolColorOverride, inferPoolDefaultWindowKey, buildQuotaBoardItemsFromView, createQuotaBoardController };`,
    sandbox
  );

  return { qb: sandbox.__exports, doc, win, timers, flushRaf };
}

function createPackCDomEnv() {
  const winListeners = new Map();
  const rafQueue = [];
  let rafSeq = 0;
  let perfNow = 1000;

  const raf = (fn) => {
    const id = ++rafSeq;
    rafQueue.push({ id, fn });
    return id;
  };
  const caf = (id) => {
    const idx = rafQueue.findIndex((x) => x.id === id);
    if (idx >= 0) rafQueue.splice(idx, 1);
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.fn(perfNow);
  };

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cls) { cls.filter(Boolean).forEach((c) => set.add(c)); el._syncClass(); },
      remove(...cls) { cls.filter(Boolean).forEach((c) => set.delete(c)); el._syncClass(); },
      toggle(c, force) {
        const on = force === undefined ? !set.has(c) : Boolean(force);
        if (on) set.add(c); else set.delete(c);
        el._syncClass();
        return on;
      },
      contains(c) { return set.has(c); },
      _set: set
    };
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function matchSingle(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    const parts = s.match(/\[[^\]]+\]|[.#][^.#\[]+|[^.#\[]+/g) || [];
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('.')) {
        if (!el.classList.contains(part.slice(1))) return false;
      } else if (part.startsWith('#')) {
        if (el.id !== part.slice(1)) return false;
      } else if (part.startsWith('[')) {
        const m = part.match(/^\[([^=\]]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
        if (!m) return false;
        const key = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        if (!el.hasAttribute(key)) return false;
        if (expected !== undefined && String(el.getAttribute(key)) !== expected) return false;
      } else {
        const tag = part.replace(/:not\([^)]*\)/g, '');
        if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      }
    }
    return true;
  }

  function matches(el, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const group of groups) {
      const tokens = group.replace(/:scope\s*>\s*/g, '').split(/\s+/).filter(Boolean);
      if (!tokens.length) continue;
      let i = tokens.length - 1;
      if (!matchSingle(el, tokens[i])) continue;
      i -= 1;
      let cur = el.parentElement;
      let ok = true;
      while (i >= 0) {
        if (tokens[i] === '>') {
          i -= 1;
          if (!cur || !matchSingle(cur, tokens[i])) { ok = false; break; }
          cur = cur.parentElement;
          i -= 1;
        } else {
          while (cur && !matchSingle(cur, tokens[i])) cur = cur.parentElement;
          if (!cur) { ok = false; break; }
          cur = cur.parentElement;
          i -= 1;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  function parseHtmlInto(parent, html) {
    parent.children.forEach((ch) => { ch.parentNode = null; ch.parentElement = null; });
    parent.children.length = 0;
    const str = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'col']);
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m[4] != null) {
        const cur = stack[stack.length - 1];
        if (cur) cur._text = (cur._text || '') + decodeEntities(m[4]);
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      if (isClose) {
        for (let i = stack.length - 1; i >= 1; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const el = createElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        if (!k || k === '/') continue;
        const v = am[2] != null ? am[2] : (am[3] != null ? am[3] : (am[4] != null ? am[4] : ''));
        el.setAttribute(k, decodeEntities(v));
      }
      const cur = stack[stack.length - 1];
      cur.appendChild(el);
      if (!voidTags.has(tag) && !attrStr.trim().endsWith('/')) {
        stack.push(el);
      }
    }
  }

  function createElement(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const datasetRaw = {};
    const dataset = new Proxy(datasetRaw, {
      set(target, prop, val) {
        target[prop] = String(val);
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrs.set(attrKey, String(val));
        return true;
      },
      deleteProperty(target, prop) {
        delete target[prop];
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrs.delete(attrKey);
        return true;
      }
    });
    const styleProps = new Map();
    const style = new Proxy({
      cursor: '',
      transform: '',
      width: '',
      height: '',
      transition: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); }
    }, {
      set(target, prop, val) { target[prop] = val; return true; }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      ownerDocument: null,
      id: '',
      children: [],
      parentNode: null,
      parentElement: null,
      style,
      dataset,
      hidden: false,
      disabled: false,
      tabIndex: -1,
      clientWidth: 1040,
      clientHeight: 220,
      offsetWidth: 1040,
      offsetHeight: 220,
      offsetLeft: 0,
      offsetTop: 0,
      width: 1040,
      height: 220,
      _text: '',
      _rectCalls: 0,
      _capturedPointers: new Set(),
      _syncClass() {
        const cls = Array.from(el.classList._set).join(' ');
        if (cls) attrs.set('class', cls); else attrs.delete('class');
      },
      get className() { return Array.from(el.classList._set).join(' '); },
      set className(v) {
        el.classList._set.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => el.classList._set.add(c));
        el._syncClass();
      },
      get textContent() {
        return (el._text || '') + el.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        el.children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() { return el._innerHTML || ''; },
      set innerHTML(v) {
        el._innerHTML = String(v || '');
        el._text = '';
        parseHtmlInto(el, el._innerHTML);
      },
      setAttribute(k, v) {
        const s = String(v);
        attrs.set(k, s);
        if (k === 'id') el.id = s;
        else if (k === 'class') el.className = s;
        else if (k === 'hidden') el.hidden = true;
        else if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          datasetRaw[camel] = s;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'hidden') el.hidden = false;
      },
      appendChild(ch) {
        if (ch.nodeType === 11) {
          for (const item of ch.children.slice()) el.appendChild(item);
          ch.children.length = 0;
          return ch;
        }
        if (ch.parentNode) {
          const idx = ch.parentNode.children.indexOf(ch);
          if (idx >= 0) ch.parentNode.children.splice(idx, 1);
        }
        ch.parentNode = el;
        ch.parentElement = el;
        ch.ownerDocument = doc;
        el.children.push(ch);
        return ch;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentNode = null;
          ch.parentElement = null;
        }
        return ch;
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.get(type).delete(fn);
      },
      dispatchEvent(ev) {
        const e = Object.assign({
          target: el,
          bubbles: true,
          stopPropagation() { this._stopped = true; },
          preventDefault() { this._defaultPrevented = true; }
        }, ev);
        let cur = el;
        while (cur) {
          e.currentTarget = cur;
          const propFn = cur[`on${e.type}`];
          if (typeof propFn === 'function') propFn.call(cur, e);
          const set = cur._listeners && cur._listeners.get(e.type);
          if (set) {
            for (const fn of Array.from(set)) fn.call(cur, e);
          }
          if (!e.bubbles || e._stopped) break;
          cur = cur.parentElement;
        }
        return true;
      },
      click() {
        el.dispatchEvent({ type: 'click', bubbles: true });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matches(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matches(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        el._rectCalls += 1;
        const w = el.tagName === 'CANVAS' ? (el.clientWidth || 640) : (el.clientWidth || 1040);
        const h = el.tagName === 'CANVAS' ? (el.clientHeight || 160) : (el.clientHeight || 520);
        return { left: 10, top: 20, right: 10 + w, bottom: 20 + h, width: w, height: h };
      },
      getContext() { return createMockCanvasCtx(); },
      getRootNode() { return doc; },
      setPointerCapture(id) { el._capturedPointers.add(id); },
      hasPointerCapture(id) { return el._capturedPointers.has(id); },
      releasePointerCapture(id) { el._capturedPointers.delete(id); },
      _listeners: listeners
    };
    el.classList = makeClassList(el);
    el.ownerDocument = doc;
    return el;
  }

  const doc = {
    nodeType: 9,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement,
    createTextNode(txt) {
      return { nodeType: 3, textContent: String(txt ?? ''), children: [], parentNode: null, parentElement: null };
    },
    createDocumentFragment() {
      return {
        nodeType: 11,
        children: [],
        appendChild(ch) { this.children.push(ch); return ch; }
      };
    },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; }
  };
  doc.documentElement = createElement('html');
  doc.body = createElement('body');
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (winListeners.has(type)) winListeners.get(type).delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
      return true;
    },
    getListenerCount(type) {
      return winListeners.has(type) ? winListeners.get(type).size : 0;
    },
    getComputedStyle: () => ({
      getPropertyValue: (k) => ({
        '--ink': '#ECECEF',
        '--card': '#151517',
        '--soft': '#6F7079',
        '--sea': '#51C4AE',
        '--amber': '#D49B38',
        '--red': '#E5534B',
        '--line': 'rgba(255,255,255,0.08)',
        '--line-2': 'rgba(255,255,255,0.12)',
        '--edge': '#51C4AE',
        '--wash': 'rgba(81,196,174,0.14)',
        '--t1': '#ECECEF',
        '--t2': '#A6A7AE',
        '--t3': '#6F7079',
        '--dir-bg': 'rgba(255,255,255,0.03)',
        '--dir-bd': 'rgba(255,255,255,0.08)',
        '--cell-empty': 'rgba(255,255,255,0.04)',
        '--c-write': '#5F8DE8',
        '--c-read': '#3E9E8F',
        '--c-search': '#D49B38'
      }[k] || '#888888')
    })
  };
  doc.defaultView = win;

  const sandbox = {
    window: win,
    document: doc,
    ShadowRoot: function ShadowRoot() {},
    getComputedStyle: win.getComputedStyle,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    performance: { now: () => perfNow },
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Date,
    RegExp,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    isFinite
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(PACK_C_SRC, sandbox);

  return {
    packC: sandbox.__AGProtoPackC,
    doc,
    win,
    flushRaf,
    pendingRafCount: () => rafQueue.length,
    advancePerf: (ms) => { perfNow += ms; }
  };
}

test('R22-08: pickPoolColor 失焦不提前销毁、支持 blur 后 input/change 正常提交、单实例替换与 window focus 300ms 延迟回收', () => {
  const { qb, doc, win, timers, flushRaf } = createQuotaBoardSandbox();
  const anchor = doc.createElement('button');
  doc.body.appendChild(anchor);

  let changeCount = 0;
  qb.pickPoolColor('pool:shared_gemini_carbon:5h', anchor, () => { changeCount += 1; }, { ownerKey: 'board-1' });
  let pickers = doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);
  assert.equal(pickers[0]._clickCount, 1);
  assert.equal(win.getListenerCount('focus'), 1);

  pickers[0].dispatchEvent({ type: 'blur' });
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);

  pickers[0].value = '#22AA88';
  pickers[0].dispatchEvent({ type: 'input' });
  flushRaf();
  assert.equal(changeCount, 1);
  assert.equal(qb.readPoolColorOverrides()['pool:shared_gemini_carbon:5h'], '#22AA88');
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);

  pickers[0].value = '#1188CC';
  pickers[0].dispatchEvent({ type: 'change' });
  assert.equal(changeCount, 2);
  assert.equal(qb.readPoolColorOverrides()['pool:shared_gemini_carbon:5h'], '#1188CC');
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
  assert.equal(win.getListenerCount('focus'), 0);

  qb.pickPoolColor('pool:shared_gemini_carbon:5h', anchor, () => { changeCount += 1; }, { ownerKey: 'board-1' });
  qb.pickPoolColor('pool:shared_gemini_argon:7d', anchor, () => { changeCount += 1; }, { ownerKey: 'board-1' });
  pickers = doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);
  assert.equal(win.getListenerCount('focus'), 1);

  win.dispatchEvent({ type: 'focus' });
  timers.advance(200);
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  pickers[0].value = '#DD6633';
  pickers[0].dispatchEvent({ type: 'change' });
  assert.equal(qb.readPoolColorOverrides()['pool:shared_gemini_argon:7d'], '#DD6633');
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
  assert.equal(win.getListenerCount('focus'), 0);

  qb.pickPoolColor('pool:shared_gemini_argon:7d', anchor, () => {}, { ownerKey: 'board-1' });
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  win.dispatchEvent({ type: 'focus' });
  timers.advance(299);
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  timers.advance(1);
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
  assert.equal(win.getListenerCount('focus'), 0);

  qb.pickPoolColor('pool:shared_gemini_argon:7d', anchor, () => {}, { ownerKey: 'board-1' });
  doc.body.querySelector('[data-ag-pool-color-picker="true"]').dispatchEvent({ type: 'cancel' });
  assert.equal(doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
  assert.equal(win.getListenerCount('focus'), 0);
  assert.equal(timers.pendingCount(), 0);
});

test('R22-08: extraPools 空桶/无权限项复用 inferPoolDefaultWindowKey 推导 5h/7d 且独立加载无 formatQuotaWindowTitle 不抛 ReferenceError', () => {
  const { qb } = createQuotaBoardSandbox();
  const nowMs = Date.UTC(2026, 11, 25, 8, 0, 0);

  assert.equal(qb.inferPoolDefaultWindowKey({ poolKey: 'shared_gemini_argon', buckets: [] }), 'weekly');
  assert.equal(qb.inferPoolDefaultWindowKey({ poolKey: 'shared_gemini_carbon', buckets: [] }), '5h');
  assert.equal(qb.inferPoolDefaultWindowKey({ poolKey: 'custom_pool', primaryBucket: { windowKey: 'weekly' }, buckets: [] }), 'weekly');

  const view = {
    accountScopeKey: 'acct_w22',
    currentModel: { poolKey: 'shared_gemini_carbon' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini Main',
        buckets: [
          { bucketId: 'gem_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.9, resetAtMs: nowMs + 5 * 86400_000 },
          { bucketId: 'gem_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.8, resetAtMs: nowMs + 3 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        buckets: [
          { bucketId: '3p_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.7, resetAtMs: nowMs + 4 * 86400_000 },
          { bucketId: '3p_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.6, resetAtMs: nowMs + 2 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_argon',
        title: 'Gemini Argon',
        noPermission: true,
        buckets: []
      },
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini Carbon',
        noPermission: true,
        buckets: []
      },
      {
        poolKey: 'custom_weekly_empty',
        title: 'Custom Weekly',
        windowKey: 'weekly',
        buckets: []
      }
    ]
  };

  const { items } = qb.buildQuotaBoardItemsFromView(view, nowMs, {});
  const argonItem = items.find((it) => it.poolKey === 'shared_gemini_argon');
  const carbonItem = items.find((it) => it.poolKey === 'shared_gemini_carbon');
  const customWeeklyItem = items.find((it) => it.poolKey === 'custom_weekly_empty');

  assert.ok(argonItem);
  assert.equal(argonItem.windowKey, 'weekly');
  assert.equal(argonItem.totalSec, 7 * 86400);
  assert.equal(argonItem.badges[0].label, '7D');
  assert.equal(argonItem.title, 'Gemini Argon · quota.win.weekly');

  assert.ok(carbonItem);
  assert.equal(carbonItem.windowKey, '5h');
  assert.equal(carbonItem.totalSec, 5 * 3600);
  assert.equal(carbonItem.badges[0].label, '5H');
  assert.equal(carbonItem.title, 'Gemini Carbon · quota.win.5h');

  assert.ok(customWeeklyItem);
  assert.equal(customWeeklyItem.windowKey, 'weekly');
  assert.equal(customWeeklyItem.totalSec, 7 * 86400);
  assert.equal(customWeeklyItem.badges[0].label, '7D');

  const customFmtEnv = createQuotaBoardSandbox({
    formatQuotaWindowTitle: (b) => `CUSTOM:${b.windowKey}`
  });
  const customRes = customFmtEnv.qb.buildQuotaBoardItemsFromView(view, nowMs, {});
  const customCarbon = customRes.items.find((it) => it.poolKey === 'shared_gemini_carbon');
  assert.equal(customCarbon.title, 'Gemini Carbon · CUSTOM:5h');
});

test('R22-09: Card 09 文件雷达跨目录同名文件以唯一规范化 path 消歧、准确预览、目录多选不串位且保留二次点击 Toggle', () => {
  const { packC, doc } = createPackCDomEnv();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const liveData = {
    files: [
      {
        path: './src/index.js',
        basename: 'index.js',
        writeCount: 2,
        readCount: 1,
        addedLines: 30,
        removedLines: 5,
        testStatus: 'tested_ok',
        preview: { startLine: 1, lines: ['export const ENTRY = "SRC_INDEX";'] }
      },
      {
        path: 'lib\\index.js',
        basename: 'index.js',
        writeCount: 1,
        readCount: 2,
        addedLines: 12,
        removedLines: 3,
        testStatus: 'untested',
        preview: { startLine: 1, lines: ['export const ENTRY = "LIB_INDEX";'] }
      },
      {
        path: 'packages/alpha/src/index.js',
        basename: 'index.js',
        writeCount: 1,
        readCount: 0,
        addedLines: 8,
        removedLines: 1,
        testStatus: 'tested_ok',
        preview: { startLine: 1, lines: ['export const ENTRY = "ALPHA_INDEX";'] }
      },
      {
        path: 'packages/beta/src/index.js',
        basename: 'index.js',
        writeCount: 1,
        readCount: 0,
        addedLines: 6,
        removedLines: 0,
        testStatus: 'tested_ok',
        preview: { startLine: 1, lines: ['export const ENTRY = "BETA_INDEX";'] }
      },
      {
        path: 'src/unique.js',
        basename: 'unique.js',
        writeCount: 0,
        readCount: 3,
        addedLines: 0,
        removedLines: 0,
        testStatus: 'read_only',
        preview: { startLine: 1, lines: ['export const ENTRY = "UNIQUE_ONLY";'] }
      }
    ],
    readSearchLogs: [
      { stepIndex: 1, reqNum: 1, kind: 'read', path: 'src/index.js', target: 'index.js', shortRange: 'L1-L20', tokens: 120 },
      { stepIndex: 2, reqNum: 1, kind: 'read', path: 'lib\\index.js', target: 'index.js', shortRange: 'L10-L40', tokens: 240 },
      { stepIndex: 3, reqNum: 2, kind: 'read', path: 'src/unique.js', target: 'unique.js', shortRange: 'L1-L10', tokens: 80 }
    ]
  };

  const ctrl = packC.mountCard09(host, liveData, { width: 1080, height: 520, tier: 'FS', disableResizeObserver: true });

  const fileRows = host.querySelectorAll('table[data-tbl="file_c"] tbody tr[data-file]');
  assert.equal(fileRows.length, 5);
  const labelByPath = new Map(fileRows.map((tr) => [tr.dataset.file, tr.querySelector('.fsp-li').textContent]));
  assert.equal(labelByPath.get('src/unique.js'), 'unique.js');
  assert.equal(labelByPath.get('lib/index.js'), 'lib/index.js');
  assert.equal(labelByPath.get('packages/alpha/src/index.js'), 'alpha/src/index.js');
  assert.equal(labelByPath.get('packages/beta/src/index.js'), 'beta/src/index.js');

  const libRow = host.querySelector('tr[data-file="lib/index.js"]');
  assert.ok(libRow);
  libRow.click();
  assert.equal(ctrl.getState().selFile, 'lib/index.js');
  assert.equal(ctrl.getState().pvOpen, true);
  assert.equal(host.querySelector('.pv-path').textContent, 'lib/index.js');
  assert.ok(host.querySelector('[data-testid="fsp-codeview-lines"]').textContent.includes('LIB_INDEX'));
  assert.ok(!host.querySelector('[data-testid="fsp-codeview-lines"]').textContent.includes('SRC_INDEX'));
  assert.equal(host.querySelector('.lk b').textContent, 'lib/index.js');

  const filteredLogRows = host.querySelectorAll('table[data-tbl="file_r"] tbody tr[data-logfile]');
  assert.equal(filteredLogRows.length, 1);
  assert.equal(filteredLogRows[0].dataset.logfile, 'lib/index.js');

  const libRowAfter = host.querySelector('tr[data-file="lib/index.js"]');
  libRowAfter.click();
  assert.equal(ctrl.getState().selFile, null);
  assert.equal(ctrl.getState().pvOpen, false);

  const uniqueRow = host.querySelector('tr[data-file="src/unique.js"]');
  uniqueRow.click();
  assert.equal(ctrl.getState().selFile, 'src/unique.js');
  assert.equal(host.querySelector('.lk b').textContent, 'unique.js');
  host.querySelector('tr[data-file="src/unique.js"]').click();
  assert.equal(ctrl.getState().selFile, null);

  const srcDirBtn = host.querySelector('button[data-tree-dir="src/"]');
  assert.ok(srcDirBtn);
  srcDirBtn.click();
  const dirFset = ctrl.getState().fset;
  assert.deepEqual(dirFset.slice().sort(), ['src/index.js', 'src/unique.js']);
  const visibleAfterDir = host.querySelectorAll('table[data-tbl="file_c"] tbody tr[data-file]').map((tr) => tr.dataset.file);
  assert.ok(!visibleAfterDir.includes('lib/index.js'));
  assert.equal(visibleAfterDir.length, 2);

  host.querySelector('button[data-tree-dir="src/"]').click();
  assert.equal(ctrl.getState().fset, null);
  assert.equal(ctrl.getState().selFile, null);

  ctrl.setView('treemap');
  const cv = host.querySelector('canvas[data-fsp-v="fmatrix"]');
  const libTile = cv._geo.tiles.find((tile) => tile.path === 'lib/index.js');
  assert.ok(libTile);
  const br = cv.getBoundingClientRect();
  const cx = br.left + (libTile.x + libTile.w / 2) * (br.width / Math.max(1, cv._geo.W));
  const cy = br.top + (libTile.y + libTile.h / 2) * (br.height / Math.max(1, cv._geo.H));
  cv.dispatchEvent({ type: 'click', bubbles: true, clientX: cx, clientY: cy });
  assert.equal(ctrl.getState().selFile, 'lib/index.js');
  assert.equal(ctrl.getState().pvOpen, true);
  assert.ok(host.querySelector('[data-testid="fsp-codeview-lines"]').textContent.includes('LIB_INDEX'));

  const cv2 = host.querySelector('canvas[data-fsp-v="fmatrix"]');
  const libTile2 = cv2._geo.tiles.find((tile) => tile.path === 'lib/index.js');
  const br2 = cv2.getBoundingClientRect();
  cv2.dispatchEvent({
    type: 'click',
    bubbles: true,
    clientX: br2.left + (libTile2.x + libTile2.w / 2) * (br2.width / Math.max(1, cv2._geo.W)),
    clientY: br2.top + (libTile2.y + libTile2.h / 2) * (br2.height / Math.max(1, cv2._geo.H))
  });
  assert.equal(ctrl.getState().selFile, null);
  assert.equal(ctrl.getState().pvOpen, false);

  ctrl.destroy();
});

test('R22-09: Card 12 延迟画布框选在 pointercancel / lostpointercapture / window blur / 真实鼠标 buttons=0 时自动收尾自愈', () => {
  const { packC, doc, win } = createPackCDomEnv();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const now = Date.now();
  const samples = [];
  for (let i = 0; i < 30; i += 1) {
    samples.push({ seq: i + 1, lane: 0, tsMs: now - (30 - i) * 2000, latencyMs: 8 + (i % 5) * 3 });
    samples.push({ seq: i + 1, lane: 1, tsMs: now - (30 - i) * 2000, latencyMs: 5 + (i % 4) * 2 });
  }
  const ctrl = packC.mountCard12(host, { samples, requests: [{ n: 1 }, { n: 2 }], attachments: [] }, {
    width: 1080,
    height: 520,
    tier: 'FS',
    disableResizeObserver: true
  });

  const cv = host.querySelector('canvas[data-fsp-v="ipclat"]');
  assert.ok(cv);
  assert.ok(cv._geo);

  const paintCalls = [];
  const origPaint = cv._geo.paint;
  cv._geo.paint = (box, hits) => {
    paintCalls.push({ hasBox: Boolean(box), hitCount: Array.isArray(hits) ? hits.length : 0 });
    return origPaint(box, hits);
  };

  const beginDrag = (pointerId) => {
    paintCalls.length = 0;
    cv.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, pointerId, pointerType: 'mouse', clientX: 120, clientY: 60 });
    assert.equal(win.getListenerCount('blur'), 1);
    assert.equal(cv.hasPointerCapture(pointerId), true);
    cv.dispatchEvent({ type: 'pointermove', buttons: 1, pointerId, pointerType: 'mouse', clientX: 280, clientY: 90 });
    assert.equal(paintCalls[paintCalls.length - 1].hasBox, true);
  };

  beginDrag(11);
  cv.dispatchEvent({ type: 'pointercancel', pointerId: 11 });
  assert.equal(win.getListenerCount('blur'), 0);
  assert.equal(cv.hasPointerCapture(11), false);
  assert.equal(paintCalls[paintCalls.length - 1].hasBox, false);
  const countAfterCancel = paintCalls.length;
  cv.dispatchEvent({ type: 'pointermove', buttons: 0, pointerId: 11, pointerType: 'mouse', clientX: 340, clientY: 95 });
  assert.equal(paintCalls.length, countAfterCancel);

  beginDrag(12);
  cv.dispatchEvent({ type: 'lostpointercapture', pointerId: 12 });
  assert.equal(win.getListenerCount('blur'), 0);
  assert.equal(paintCalls[paintCalls.length - 1].hasBox, false);

  beginDrag(13);
  win.dispatchEvent({ type: 'blur' });
  assert.equal(win.getListenerCount('blur'), 0);
  assert.equal(cv.hasPointerCapture(13), false);
  assert.equal(paintCalls[paintCalls.length - 1].hasBox, false);

  beginDrag(14);
  cv.dispatchEvent({ type: 'pointermove', buttons: 0, pointerId: 14, pointerType: 'mouse', clientX: 320, clientY: 95 });
  assert.equal(win.getListenerCount('blur'), 0);
  assert.equal(cv.hasPointerCapture(14), false);
  assert.equal(paintCalls[paintCalls.length - 1].hasBox, false);
  assert.equal(ctrl.getState().range, null);

  beginDrag(15);
  cv.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0, pointerId: 15, pointerType: 'mouse', clientX: 320, clientY: 95 });
  assert.equal(win.getListenerCount('blur'), 0);
  assert.ok(ctrl.getState().range);

  const cvAfterRender = host.querySelector('canvas[data-fsp-v="ipclat"]');
  cvAfterRender.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, pointerId: 16, pointerType: 'mouse', clientX: 120, clientY: 60 });
  assert.equal(win.getListenerCount('blur'), 1);
  ctrl.destroy();
  assert.equal(win.getListenerCount('blur'), 0);
});

test('R22-09: C07 / C09 / C10 画布 mousemove 悬停单帧 rAF 合帧并复用矩形缓存，消除 120Hz 同步 getBoundingClientRect 抖动', () => {
  const { packC, doc, flushRaf, pendingRafCount, advancePerf } = createPackCDomEnv();

  const c07El = doc.createElement('div');
  const c09El = doc.createElement('div');
  const c10El = doc.createElement('div');
  doc.body.appendChild(c07El);
  doc.body.appendChild(c09El);
  doc.body.appendChild(c10El);

  const h07 = packC.mountCard07(c07El, {
    limit: 200000,
    used: 80000,
    categories: [
      { key: 'system', tokens: 30000 },
      { key: 'dialogue', tokens: 50000 }
    ]
  }, { width: 1000, height: 480, tier: 'FS', disableResizeObserver: true });

  const h09 = packC.mountCard09(c09El, {
    files: [
      { path: 'src/a.js', basename: 'a.js', writeCount: 2, readCount: 1, addedLines: 20, removedLines: 2, operations: [{ kind: 'write', stepIndex: 2 }] },
      { path: 'lib/a.js', basename: 'a.js', writeCount: 1, readCount: 1, addedLines: 10, removedLines: 1, operations: [{ kind: 'read', stepIndex: 5 }] }
    ]
  }, { width: 1000, height: 480, tier: 'FS', cardView: 'matrix', disableResizeObserver: true });

  const h10 = packC.mountCard10(c10El, {
    commands: [
      { id: 'cmd1', stepIndex: 1, reqNum: 1, command: 'npm test', status: 'completed', exitCode: 0, durationSec: 2.1, execSec: 2.0, reviewSec: 0.1 },
      { id: 'cmd2', stepIndex: 2, reqNum: 1, command: 'git status', status: 'completed', exitCode: 0, durationSec: 0.4, execSec: 0.35, reviewSec: 0.05 }
    ]
  }, { width: 1000, height: 480, tier: 'FS', disableResizeObserver: true });

  const cv07 = c07El.querySelector('canvas[data-fsp-v="memmap"]');
  const cv09 = c09El.querySelector('canvas[data-fsp-v="fmatrix"]');
  const cv10 = c10El.querySelector('canvas[data-fsp-v="ticks"]');
  assert.ok(cv07);
  assert.ok(cv09);
  assert.ok(cv10);

  const verifyThrottled = (cv, targetX, targetY) => {
    cv._rectCalls = 0;
    for (let i = 0; i < 30; i += 1) {
      cv.dispatchEvent({ type: 'mousemove', bubbles: false, clientX: targetX - 30 + i + 1, clientY: targetY });
    }
    assert.equal(cv._rectCalls, 0);
    assert.ok(pendingRafCount() >= 1);
    flushRaf();
    assert.equal(cv._rectCalls, 1);

    for (let i = 0; i < 20; i += 1) {
      cv.dispatchEvent({ type: 'mousemove', bubbles: false, clientX: targetX, clientY: targetY });
    }
    flushRaf();
    assert.equal(cv._rectCalls, 1);

    advancePerf(300);
    cv.dispatchEvent({ type: 'mousemove', bubbles: false, clientX: targetX, clientY: targetY });
    flushRaf();
    assert.equal(cv._rectCalls, 2);

    cv.dispatchEvent({ type: 'mousemove', bubbles: false, clientX: targetX, clientY: targetY });
    cv.dispatchEvent({ type: 'mouseleave', bubbles: false });
    flushRaf();
    assert.equal(cv._rectCalls, 2);
  };

  verifyThrottled(cv07, 120, 70);
  assert.ok(cv07._hit);

  const targetCell = cv09._brush.activeCells.find((c) => c.path === 'lib/a.js');
  assert.ok(targetCell);
  verifyThrottled(cv09, 10 + targetCell.x + targetCell.w / 2, 20 + targetCell.y + targetCell.h / 2);
  assert.equal(cv09._hit, 'file:lib/a.js');
  assert.equal(cv09._hitFmatCell.file, 'lib/a.js');

  verifyThrottled(cv10, 180, 50);

  h07.destroy();
  h09.destroy();
  h10.destroy();
  assert.equal(pendingRafCount(), 0);
});
