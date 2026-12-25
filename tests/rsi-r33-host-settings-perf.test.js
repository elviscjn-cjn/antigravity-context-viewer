'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const HOST_SETTINGS_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
const navAlignMod = require(path.join(ROOT, 'src', 'renderer', 'host-settings-nav-align.js'));

function createHostSettingsPerfEnv({ screenX = 100, screenY = 80 } = {}) {
  const activeObservers = new Set();
  const rafQueue = new Map();
  let rafSeq = 1;
  const timerQueue = new Map();
  let timerSeq = 1;

  const counters = {
    measuring: false,
    inObserverDepth: 0,
    docQueryCalls: 0,
    chatSubtreeQueryCalls: 0,
    computedStyleCalls: 0,
    boundingRectCalls: 0,
    observerReflowCalls: 0,
    rafSchedules: 0,
    timerSchedules: 0
  };

  function resetCounters() {
    counters.docQueryCalls = 0;
    counters.chatSubtreeQueryCalls = 0;
    counters.computedStyleCalls = 0;
    counters.boundingRectCalls = 0;
    counters.observerReflowCalls = 0;
    counters.rafSchedules = 0;
    counters.timerSchedules = 0;
  }

  function splitSelectorGroups(sel) {
    const out = [];
    let buf = '';
    let depth = 0;
    for (const ch of String(sel || '')) {
      if (ch === '[' || ch === '(') depth += 1;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function matchSingleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel === '*') return true;
    if (sel.includes('>') || sel.includes(' ')) {
      const normalized = sel.replace(/\s*>\s*/g, ' > ');
      const tokens = normalized.split(/\s+/).filter(Boolean);
      if (tokens.length > 1) {
        let idx = tokens.length - 1;
        if (!matchSingleSelector(el, tokens[idx])) return false;
        idx -= 1;
        let cur = el;
        while (idx >= 0) {
          const tok = tokens[idx];
          if (tok === '>') {
            idx -= 1;
            const parent = cur.parentElement;
            if (!parent || !matchSingleSelector(parent, tokens[idx])) return false;
            cur = parent;
            idx -= 1;
          } else {
            let anc = cur.parentElement;
            let hit = null;
            while (anc) {
              if (matchSingleSelector(anc, tok)) {
                hit = anc;
                break;
              }
              anc = anc.parentElement;
            }
            if (!hit) return false;
            cur = hit;
            idx -= 1;
          }
        }
        return true;
      }
    }

    let rest = sel;
    const notRe = /:not\(([^)]+)\)/g;
    let nm;
    while ((nm = notRe.exec(rest)) !== null) {
      if (matchSingleSelector(el, nm[1])) return false;
    }
    rest = rest.replace(/:not\([^)]+\)/g, '');

    const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]/g;
    let am;
    while ((am = attrRe.exec(rest)) !== null) {
      const aName = am[1].trim();
      const op = am[2];
      const expected = am[3];
      const actual = el.getAttribute(aName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.toLowerCase().includes(expected.toLowerCase())) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.toLowerCase().startsWith(expected.toLowerCase())) return false;
      } else if (op === '$=') {
        if (actual === null || !actual.toLowerCase().endsWith(expected.toLowerCase())) return false;
      }
    }
    rest = rest.replace(/\[[^\]]+\]/g, '');

    const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
    }

    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    let cm;
    while ((cm = clsRe.exec(rest)) !== null) {
      if (!el.classList.contains(cm[1])) return false;
    }
    rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '').trim();

    if (rest && rest !== '*') {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    return true;
  }

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(raw) {
      this._set = new Set(String(raw || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      const val = Array.from(this._set).join(' ');
      this._el._className = val;
      if (val) this._el._attrs.set('class', val);
      else this._el._attrs.delete('class');
    }
    add(...items) {
      for (const it of items) if (it) this._set.add(String(it));
      this._syncTo();
    }
    remove(...items) {
      for (const it of items) this._set.delete(String(it));
      this._syncTo();
    }
    contains(it) {
      return this._set.has(String(it));
    }
    toggle(it, force) {
      const key = String(it || '');
      if (!key) return false;
      const next = force === undefined ? !this._set.has(key) : Boolean(force);
      if (next) this._set.add(key);
      else this._set.delete(key);
      this._syncTo();
      return next;
    }
  }

  function createStyleProxy() {
    const map = new Map();
    const priorities = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v, prio = '') {
        map.set(String(k), String(v ?? ''));
        if (prio) priorities.set(String(k), String(prio));
        else priorities.delete(String(k));
      },
      removeProperty(k) {
        map.delete(String(k));
        priorities.delete(String(k));
      },
      getPropertyValue(k) {
        return map.get(String(k)) || '';
      },
      getPropertyPriority(k) {
        return priorities.get(String(k)) || '';
      }
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'string') return map.get(prop) || '';
        return undefined;
      },
      set(target, prop, val) {
        if (prop === 'cssText') {
          target.cssText = String(val ?? '');
          return true;
        }
        if (typeof prop === 'string') {
          map.set(prop, String(val ?? ''));
          return true;
        }
        target[prop] = val;
        return true;
      }
    });
  }

  class MockTextNode {
    constructor(text, ownerDoc) {
      this.nodeType = 3;
      this.nodeValue = String(text ?? '');
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.parentElement = null;
    }
    get isConnected() {
      return Boolean(this.parentElement && this.parentElement.isConnected);
    }
    get textContent() { return this.nodeValue; }
    set textContent(v) { this.nodeValue = String(v ?? ''); }
  }

  class MockShadowRoot {
    constructor(host, ownerDoc) {
      this.nodeType = 11;
      this.host = host;
      this.ownerDocument = ownerDoc;
      this.childNodes = [];
      this.children = [];
      this._innerHTML = '';
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.childNodes = [];
      this.children = [];
      const idRe = /<([a-zA-Z0-9-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
      let m;
      while ((m = idRe.exec(this._innerHTML)) !== null) {
        const node = this.ownerDocument.createElement(m[1]);
        node.id = m[2];
        this.appendChild(node);
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this.host;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    querySelectorAll(sel) {
      const groups = splitSelectorGroups(sel);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (groups.some((g) => matchSingleSelector(ch, g))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
  }

  class MockElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.parentElement = null;
      this.childNodes = [];
      this.children = [];
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._listeners = new Map();
      this._isChatTracked = false;
      this._rect = { left: 20, top: 20, width: 920, height: 540, right: 940, bottom: 560 };
      this.style = createStyleProxy();
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.scrollTop = 0;
      this.shadowRoot = null;
      this.classList = new MockClassList(this);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      if (this._id) this._attrs.set('id', this._id);
      else this._attrs.delete('id');
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFrom(this._className);
      if (this._className) this._attrs.set('class', this._className);
      else this._attrs.delete('class');
    }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? (this.parentNode.childNodes[idx + 1] || null) : null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }
    get textContent() {
      let out = '';
      for (const ch of this.childNodes) {
        out += ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || '');
      }
      return out;
    }
    set textContent(v) {
      for (const ch of this.childNodes) { ch.parentNode = null; ch.parentElement = null; }
      this.childNodes = [];
      this.children = [];
      const s = String(v ?? '');
      if (s) {
        const tn = new MockTextNode(s, this.ownerDocument);
        tn.parentNode = this;
        tn.parentElement = this;
        this.childNodes.push(tn);
      }
    }
    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.childNodes) { ch.parentNode = null; ch.parentElement = null; }
      this.childNodes = [];
      this.children = [];
      const idRe = /<([a-zA-Z0-9-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
      let m;
      while ((m = idRe.exec(this._innerHTML)) !== null) {
        const node = this.ownerDocument.createElement(m[1]);
        node.id = m[2];
        this.appendChild(node);
      }
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') {
        this._className = val;
        this.classList._syncFrom(val);
      }
      if (key === 'hidden') this.hidden = true;
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this._id || null;
      if (key === 'class') return this._className || null;
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this._id = '';
      if (key === 'class') {
        this._className = '';
        this.classList._syncFrom('');
      }
      if (key === 'hidden') this.hidden = false;
    }
    attachShadow() {
      if (!this.shadowRoot) this.shadowRoot = new MockShadowRoot(this, this.ownerDocument);
      return this.shadowRoot;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!newNode) return newNode;
      if (newNode.parentNode && typeof newNode.parentNode.removeChild === 'function') {
        newNode.parentNode.removeChild(newNode);
      }
      if (!refNode) return this.appendChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this;
      this.childNodes.splice(idx, 0, newNode);
      this.children = this.childNodes.filter((n) => n.nodeType === 1);
      return newNode;
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const next = this.nextSibling;
      for (const n of nodes) {
        if (n) this.parentNode.insertBefore(n, next);
      }
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      if (child) {
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
        this.parentNode.removeChild(this);
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      const groups = splitSelectorGroups(sel);
      return groups.some((g) => matchSingleSelector(this, g));
    }
    closest(sel) {
      const groups = splitSelectorGroups(sel);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (groups.some((g) => matchSingleSelector(cur, g))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelector(sel) {
      if (counters.measuring && this._isChatTracked) {
        counters.chatSubtreeQueryCalls += 1;
      }
      const groups = splitSelectorGroups(sel);
      let found = null;
      const visit = (node) => {
        for (let i = 0; i < node.children.length; i += 1) {
          const ch = node.children[i];
          if (groups.some((g) => matchSingleSelector(ch, g))) {
            found = ch;
            return;
          }
          visit(ch);
          if (found) return;
        }
      };
      visit(this);
      return found;
    }
    querySelectorAll(sel) {
      if (counters.measuring && this._isChatTracked) {
        counters.chatSubtreeQueryCalls += 1;
      }
      const groups = splitSelectorGroups(sel);
      const out = [];
      const visit = (node) => {
        for (let i = 0; i < node.children.length; i += 1) {
          const ch = node.children[i];
          if (groups.some((g) => matchSingleSelector(ch, g))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
    getBoundingClientRect() {
      if (counters.measuring) {
        counters.boundingRectCalls += 1;
        if (counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      }
      return { ...this._rect };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const list = this._listeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createTextNode(txt) { return new MockTextNode(txt, doc); },
    getElementById(id) {
      if (counters.measuring) counters.docQueryCalls += 1;
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      if (counters.measuring) counters.docQueryCalls += 1;
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      if (counters.measuring) counters.docQueryCalls += 1;
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = docListeners.get(type);
      if (set) {
        set.delete(fn);
        if (set.size === 0) docListeners.delete(type);
      }
    },
    dispatchEvent(ev) {
      const list = docListeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    },
    listenerCount(type) {
      return docListeners.get(type)?.size || 0;
    }
  };

  doc.documentElement = new MockElement('html', doc);
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._connected = false;
    }
    observe(target, opts = {}) {
      if (!target) return;
      this._targets.push({ target, opts: { ...opts } });
      this._connected = true;
      activeObservers.add(this);
    }
    disconnect() {
      this._targets = [];
      this._connected = false;
      activeObservers.delete(this);
    }
    takeRecords() { return []; }
    _matchesRecord(rec) {
      for (const sub of this._targets) {
        const { target, opts } = sub;
        if (!target) continue;
        const hit = rec.target === target || (opts.subtree && target.contains?.(rec.target));
        if (!hit) continue;
        if (rec.type === 'childList' && opts.childList) return true;
        if (rec.type === 'attributes' && opts.attributes) {
          if (!Array.isArray(opts.attributeFilter) || opts.attributeFilter.includes(rec.attributeName)) {
            return true;
          }
        }
      }
      return false;
    }
  }

  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const requestAnimationFrameMock = (fn) => {
    if (counters.measuring) counters.rafSchedules += 1;
    const id = rafSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrameMock = (id) => {
    rafQueue.delete(id);
  };
  const setTimeoutMock = (fn, ms = 0) => {
    if (counters.measuring) counters.timerSchedules += 1;
    const id = timerSeq++;
    timerQueue.set(id, { fn, ms });
    return id;
  };
  const clearTimeoutMock = (id) => {
    timerQueue.delete(id);
  };

  const win = {
    document: doc,
    screenX,
    screenY,
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    AGHostSettingsNavAlign: navAlignMod,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    performance,
    requestAnimationFrame: requestAnimationFrameMock,
    cancelAnimationFrame: cancelAnimationFrameMock,
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    getComputedStyle() {
      if (counters.measuring) {
        counters.computedStyleCalls += 1;
        if (counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      }
      return {
        display: 'flex',
        visibility: 'visible',
        opacity: '1',
        fontFamily: 'Inter, sans-serif',
        fontSize: '13px',
        fontWeight: '400',
        lineHeight: '18px',
        letterSpacing: '0px',
        color: 'rgb(161, 161, 170)',
        backgroundColor: 'rgba(119, 72, 207, 0.2)',
        paddingLeft: '10px',
        paddingRight: '10px',
        paddingTop: '6px',
        paddingBottom: '6px',
        borderRadius: '7px',
        gap: '8px',
        columnGap: '8px',
        getPropertyValue(prop) {
          if (prop === '--foreground' || prop === '--secondary-foreground') return '#ececef';
          return '';
        }
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = winListeners.get(type);
      if (set) {
        set.delete(fn);
        if (set.size === 0) winListeners.delete(type);
      }
    },
    dispatchEvent(ev) {
      const list = winListeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    },
    listenerCount(type) {
      return winListeners.get(type)?.size || 0;
    }
  };
  doc.defaultView = win;

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    RegExp,
    String,
    Number,
    Boolean,
    Promise,
    performance,
    document: doc,
    window: win,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame: requestAnimationFrameMock,
    cancelAnimationFrame: cancelAnimationFrameMock,
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    buildNativeSettingsHtml: () => '<section id="ag-ns-root" class="ag-ns-page"></section>',
    buildAccountsPageHtml: () => '<section id="ag-ac-root" class="ag-ns-page"></section>',
    buildModelsPageHtml: () => '<section id="ag-md-root" class="ag-ns-page"></section>',
    buildCompactionProgressHtml: () => '<section id="ag-cp-root" class="ag-ns-page"></section>',
    buildComposerGlowPageHtml: () => '<section id="ag-cg-root" class="ag-ns-page"></section>'
  };
  sandbox.globalThis = sandbox;
  win.window = win;
  vm.createContext(sandbox);
  vm.runInContext(`${HOST_SETTINGS_SRC}\nglobalThis.__createHostSettingsController = createHostSettingsController;`, sandbox);

  function createController(extraDeps = {}) {
    return sandbox.__createHostSettingsController({
      t: (k) => (k === 'hostSettings.navLabel' ? 'Context Viewer' : k),
      getSnapshot: () => ({ lang: 'zh-CN' }),
      getNativeSettingsSnapshot: () => ({ lang: 'zh-CN' }),
      getAccountsPageSnapshot: () => ({ lang: 'zh-CN', accounts: [] }),
      ...extraDeps
    });
  }

  function dispatchMutations(records) {
    const t0 = performance.now();
    counters.inObserverDepth += 1;
    try {
      for (const obs of Array.from(activeObservers)) {
        if (!obs._connected) continue;
        const matched = [];
        for (let i = 0; i < records.length; i += 1) {
          if (obs._matchesRecord(records[i])) matched.push(records[i]);
        }
        if (matched.length > 0) obs._cb(matched, obs);
      }
    } finally {
      counters.inObserverDepth -= 1;
    }
    return performance.now() - t0;
  }

  function flushNextRafFrame() {
    const jobs = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of jobs) fn(performance.now());
    return jobs.length;
  }

  function buildHostSettingsModalDom({ withBackdrop = true, hidden = false } = {}) {
    const modal = doc.createElement('div');
    modal.className = 'settings-modal-container';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Settings');
    if (hidden) {
      modal.setAttribute('hidden', '');
      modal.setAttribute('data-state', 'closed');
    }

    const splitRow = doc.createElement('div');
    splitRow.className = 'relative flex w-full h-full';

    const sidebar = doc.createElement('aside');
    sidebar.setAttribute('data-testid', 'settings-sidebar');

    const sectionsWrap = doc.createElement('div');
    sectionsWrap.className = 'sidebar-sections';

    const addSection = (heading, btnId, label, selected) => {
      const sec = doc.createElement('div');
      sec.className = 'settings-nav-section';
      const hdr = doc.createElement('div');
      hdr.className = 'host-group-heading';
      hdr.textContent = heading;
      const row = doc.createElement('div');
      row.className = 'relative group/nav-item mx-2';
      const btn = doc.createElement('button');
      btn.id = btnId;
      btn.setAttribute('data-testid', btnId);
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.className = selected ? 'host-nav-btn bg-sidebar-secondary' : 'host-nav-btn';
      btn.textContent = label;
      row.appendChild(btn);
      sec.appendChild(hdr);
      sec.appendChild(row);
      sectionsWrap.appendChild(sec);
    };

    addSection('Preferences', 'settings-nav-item-General', 'General', true);
    addSection('Agent', 'settings-nav-item-Browser', 'Browser', false);
    sidebar.appendChild(sectionsWrap);

    const contentPane = doc.createElement('section');
    contentPane.className = 'host-right-pane flex-1 overflow-y-auto';
    contentPane.setAttribute('data-settings-content-pane', 'true');
    const nativeBody = doc.createElement('div');
    nativeBody.className = 'native-pane-body';
    nativeBody.textContent = 'General Settings Content';
    contentPane.appendChild(nativeBody);

    splitRow.appendChild(sidebar);
    splitRow.appendChild(contentPane);
    modal.appendChild(splitRow);

    if (!withBackdrop) {
      return { root: modal, modal, sidebar, contentPane };
    }
    const portal = doc.createElement('div');
    portal.setAttribute('data-radix-portal', '');
    const backdrop = doc.createElement('div');
    backdrop.className = 'host-backdrop';
    backdrop.appendChild(modal);
    portal.appendChild(backdrop);
    return { root: portal, modal, sidebar, contentPane };
  }

  return {
    doc,
    win,
    activeObservers,
    rafQueue,
    timerQueue,
    counters,
    resetCounters,
    createController,
    dispatchMutations,
    flushNextRafFrame,
    buildHostSettingsModalDom
  };
}

function createChatBurstTree(doc, count = 2000) {
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._isChatTracked = true;

  const messageList = doc.createElement('div');
  messageList.setAttribute('data-testid', 'message-list');
  messageList._isChatTracked = true;
  convView.appendChild(messageList);

  const items = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', i % 2 === 0 ? 'user-message' : 'agent-response');
    msg._isChatTracked = true;

    const md = doc.createElement('div');
    md.className = i % 2 === 0 ? 'prose' : 'markdown-body';
    md._isChatTracked = true;

    const p = doc.createElement('p');
    p._isChatTracked = true;
    const span = doc.createElement('span');
    span._isChatTracked = true;
    span.textContent = `token-stream-${i}`;
    p.appendChild(span);
    md.appendChild(p);

    if (i % 2 === 1) {
      const pre = doc.createElement('pre');
      pre._isChatTracked = true;
      const code = doc.createElement('code');
      code._isChatTracked = true;
      code.textContent = `const frame_${i} = ${i};`;
      pre.appendChild(code);
      md.appendChild(pre);
    }

    msg.appendChild(md);
    messageList.appendChild(msg);
    items[i] = msg;
  }

  return { convView, messageList, items };
}

test('R33-07 P0 (Refs #516): activeModal === null 时 120Hz 流式对话与 2,000 节点消息树切换 O(1) 快跳零重扫', () => {
  navAlignMod.clearNavAlignStyleCacheForTest();
  const env = createHostSettingsPerfEnv();
  const { doc } = env;

  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const statusLabel = doc.createElement('div');
  statusLabel.className = 'sidebar-status-row';
  sidebar.appendChild(statusLabel);
  const main = doc.createElement('main');
  shell.appendChild(sidebar);
  shell.appendChild(main);
  doc.body.appendChild(shell);

  const initialChat = createChatBurstTree(doc, 200);
  main.appendChild(initialChat.convView);

  const standaloneMd = doc.createElement('div');
  standaloneMd.className = 'markdown-body';
  standaloneMd._isChatTracked = true;
  const standaloneProse = doc.createElement('div');
  standaloneProse.className = 'prose';
  standaloneProse._isChatTracked = true;
  const standalonePre = doc.createElement('pre');
  standalonePre._isChatTracked = true;
  const standaloneCode = doc.createElement('code');
  standaloneCode._isChatTracked = true;
  standalonePre.appendChild(standaloneCode);
  main.appendChild(standaloneMd);
  main.appendChild(standaloneProse);
  main.appendChild(standalonePre);

  const ctrl = env.createController();
  ctrl.start({ watchDom: true });
  assert.equal(ctrl.getStateForTest().mounted, false);

  const scansBefore = ctrl.getPerfStatsForTest().fullScanCount;
  assert.equal(scansBefore, 1);

  env.resetCounters();
  env.counters.measuring = true;

  const streamTargets = [
    initialChat.messageList,
    initialChat.items[1].firstElementChild,
    standaloneMd,
    standaloneProse,
    standalonePre,
    standaloneCode
  ];

  for (let frame = 0; frame < 480; frame += 1) {
    const target = streamTargets[frame % streamTargets.length];
    const tag = frame % 3 === 0 ? 'p' : (frame % 3 === 1 ? 'span' : 'code');
    const chunk = doc.createElement(tag);
    chunk._isChatTracked = true;
    chunk.textContent = `delta-${frame}`;
    target.appendChild(chunk);
    env.dispatchMutations([{
      type: 'childList',
      target,
      addedNodes: [chunk],
      removedNodes: []
    }]);
  }

  const nextChat = createChatBurstTree(doc, 2000);
  main.removeChild(initialChat.convView);
  main.appendChild(nextChat.convView);
  const swapElapsedMs = env.dispatchMutations([{
    type: 'childList',
    target: main,
    addedNodes: [nextChat.convView],
    removedNodes: [initialChat.convView]
  }]);

  const badge = doc.createElement('span');
  badge.textContent = '2m';
  statusLabel.appendChild(badge);
  statusLabel.setAttribute('data-state', 'closed');
  env.dispatchMutations([
    { type: 'childList', target: statusLabel, addedNodes: [badge], removedNodes: [] },
    { type: 'attributes', target: statusLabel, attributeName: 'data-state' }
  ]);

  env.counters.measuring = false;

  const perfAfter = ctrl.getPerfStatsForTest();
  assert.ok(swapElapsedMs < 15, `2,000 节点整树替换回调耗时必须 < 15ms，实际=${swapElapsedMs.toFixed(3)}ms`);
  assert.equal(env.counters.rafSchedules, 0, '未打开设置弹窗时聊天流与无关节点突变严禁调度 rAF');
  assert.equal(env.counters.timerSchedules, 0, '未打开设置弹窗时聊天流与无关节点突变严禁调度定时器');
  assert.equal(env.counters.docQueryCalls, 0, '未打开设置弹窗时聊天流期间全文档 DOM 查询必须为 0');
  assert.equal(env.counters.chatSubtreeQueryCalls, 0, '严禁在聊天消息容器子树上执行 querySelector / querySelectorAll');
  assert.equal(env.counters.observerReflowCalls, 0, '观察器微任务回调内同步布局回流必须为 0');
  assert.equal(perfAfter.fullScanCount, scansBefore, 'fullScanCount 在聊天流期间必须保持零增长');
  assert.ok(perfAfter.observerIgnoredOutsideCount >= 483, '聊天流与无关节点突变应全部计入快速跳过统计');

  ctrl.dispose();
  assert.equal(env.activeObservers.size, 0);
});

test('R33-07 P0 (Refs #516): 真实打开宿主 Settings 弹窗（含 Portal 整体挂载、分步懒加载与隐藏显式化）单帧 100% 挂载成功', () => {
  navAlignMod.clearNavAlignStyleCacheForTest();
  const env = createHostSettingsPerfEnv();
  const { doc } = env;

  const chat = createChatBurstTree(doc, 100);
  doc.body.appendChild(chat.convView);

  const ctrl = env.createController();
  ctrl.start({ watchDom: true });
  assert.equal(ctrl.getStateForTest().mounted, false);

  const { root: portalRoot } = env.buildHostSettingsModalDom({ withBackdrop: true });
  doc.body.appendChild(portalRoot);
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [portalRoot],
    removedNodes: []
  }]);

  assert.equal(env.rafQueue.size, 1, '命中设置弹窗特征时必须立即调度单次 rAF');
  const flushedFrames = env.flushNextRafFrame();
  assert.equal(flushedFrames, 1);

  const mountedState = ctrl.getStateForTest();
  assert.equal(mountedState.mounted, true, 'Portal 设置弹窗打开后单帧必须 100% 挂载 Context Viewer 主导航');
  assert.equal(mountedState.accountsNavMounted, true, '账号管理导航必须单帧同步挂载');
  assert.equal(mountedState.modelsNavMounted, true, '模型管理导航必须单帧同步挂载');
  assert.equal(mountedState.groupHeaderMounted, true, '独立分组标题必须单帧同步挂载');

  portalRoot.remove();
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [],
    removedNodes: [portalRoot]
  }]);
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, false, '关闭宿主设置弹窗后应干净卸载引用');

  const stagedDialog = doc.createElement('div');
  stagedDialog.setAttribute('role', 'dialog');
  doc.body.appendChild(stagedDialog);
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [stagedDialog],
    removedNodes: []
  }]);
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, false);

  const stagedBuilt = env.buildHostSettingsModalDom({ withBackdrop: false });
  const splitRow = stagedBuilt.modal.firstElementChild;
  const stagedSidebar = splitRow.children[0];
  const stagedContent = splitRow.children[1];
  const stagedSplit = doc.createElement('div');
  stagedSplit.className = 'relative flex w-full h-full';
  stagedSplit.appendChild(stagedSidebar);
  stagedDialog.appendChild(stagedSplit);
  env.dispatchMutations([{
    type: 'childList',
    target: stagedDialog,
    addedNodes: [stagedSplit],
    removedNodes: []
  }]);
  env.flushNextRafFrame();

  stagedSplit.appendChild(stagedContent);
  env.dispatchMutations([{
    type: 'childList',
    target: stagedSplit,
    addedNodes: [stagedContent],
    removedNodes: []
  }]);
  assert.equal(env.rafQueue.size, 1, '已挂载 role=dialog 内懒加载补齐右侧内容面板时必须触发单帧挂载');
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, true, '分步懒加载宿主设置弹窗必须单帧 100% 挂载成功');

  stagedDialog.remove();
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [],
    removedNodes: [stagedDialog]
  }]);
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, false);

  const hiddenModal = env.buildHostSettingsModalDom({ withBackdrop: false, hidden: true });
  doc.body.appendChild(hiddenModal.root);
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [hiddenModal.root],
    removedNodes: []
  }]);
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, false);

  hiddenModal.modal.removeAttribute('hidden');
  hiddenModal.modal.setAttribute('data-state', 'open');
  env.dispatchMutations([{
    type: 'attributes',
    target: hiddenModal.modal,
    attributeName: 'hidden'
  }]);
  assert.equal(env.rafQueue.size, 1);
  env.flushNextRafFrame();
  assert.equal(ctrl.getStateForTest().mounted, true, '隐藏态设置弹窗属性切换为可见时必须单帧挂载成功');

  ctrl.dispose();
  assert.equal(env.activeObservers.size, 0);
});

test('R33-07 P0 (Refs #516): host-settings Windows -30000 离屏最小化期间零 DOM 查询并在 window focus 恢复正常坐标时按需单次补检', () => {
  navAlignMod.clearNavAlignStyleCacheForTest();
  const env = createHostSettingsPerfEnv({ screenX: 120, screenY: 90 });
  const { doc, win } = env;

  const chat = createChatBurstTree(doc, 40);
  doc.body.appendChild(chat.convView);

  const ctrl = env.createController();
  ctrl.start({ watchDom: true });
  assert.equal(ctrl.getStateForTest().mounted, false);
  assert.equal(win.listenerCount('focus'), 1);

  win.screenX = -32000;
  win.screenY = -32000;

  env.resetCounters();
  env.counters.measuring = true;

  const streamSpan = doc.createElement('span');
  streamSpan.textContent = 'minimized-chat-delta';
  chat.messageList.appendChild(streamSpan);
  env.dispatchMutations([{
    type: 'childList',
    target: chat.messageList,
    addedNodes: [streamSpan],
    removedNodes: []
  }]);

  assert.equal(env.counters.docQueryCalls, 0);
  assert.equal(env.counters.computedStyleCalls, 0);
  assert.equal(env.counters.rafSchedules, 0);

  win.screenX = 120;
  win.screenY = 90;
  const scansBeforeChatFocus = ctrl.getPerfStatsForTest().fullScanCount;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getPerfStatsForTest().fullScanCount, scansBeforeChatFocus, '最小化期间仅发生聊天流变更时 focus 恢复不应触发多余扫描');
  assert.equal(ctrl.getPerfStatsForTest().focusResumeSyncCount, 0);

  win.screenX = -30000;
  win.screenY = 80;
  env.resetCounters();

  const { root: modalPortal } = env.buildHostSettingsModalDom({ withBackdrop: true });
  doc.body.appendChild(modalPortal);
  env.dispatchMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [modalPortal],
    removedNodes: []
  }]);
  ctrl.scheduleSync();
  assert.equal(ctrl.syncModalMount(), false);

  win.screenX = 100;
  win.screenY = -32000;
  win.dispatchEvent({ type: 'focus' });

  assert.equal(env.counters.docQueryCalls, 0, 'Windows -30000 离屏最小化期间全文档 DOM 查询必须严格为 0');
  assert.equal(env.counters.computedStyleCalls, 0, 'Windows -30000 离屏最小化期间 getComputedStyle 调用必须严格为 0');
  assert.equal(env.counters.boundingRectCalls, 0, 'Windows -30000 离屏最小化期间 getBoundingClientRect 调用必须严格为 0');
  assert.equal(env.counters.rafSchedules, 0, 'Windows -30000 离屏最小化期间不得调度 rAF');
  assert.equal(ctrl.getStateForTest().mounted, false);
  assert.ok(ctrl.getPerfStatsForTest().minimizedSkipCount >= 3);

  env.counters.measuring = false;

  win.screenX = 140;
  win.screenY = 100;
  win.dispatchEvent({ type: 'focus' });

  const afterResumeState = ctrl.getStateForTest();
  const afterResumePerf = ctrl.getPerfStatsForTest();
  assert.equal(afterResumeState.mounted, true, '恢复正常坐标并触发 window focus 后必须立即按需补检挂载设置导航');
  assert.equal(afterResumePerf.focusResumeSyncCount, 1, 'focus 恢复补检计数必须为 1');

  const scansAfterFirstFocus = afterResumePerf.fullScanCount;
  win.dispatchEvent({ type: 'focus' });
  win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getPerfStatsForTest().focusResumeSyncCount, 1, '无新最小化挂起变更时重复 focus 严禁重复补检');
  assert.equal(ctrl.getPerfStatsForTest().fullScanCount, scansAfterFirstFocus);

  ctrl.dispose();
  assert.equal(win.listenerCount('focus'), 0, 'dispose 后必须移除 window focus 监听器');
  assert.equal(doc.listenerCount('visibilitychange'), 0, 'dispose 后必须移除 document visibilitychange 监听器');
  assert.equal(env.activeObservers.size, 0);
});

test('R33-07 P0 (Refs #516): host-settings-nav-align Windows -30000 最小化零 DOM 查询与 window focus 恢复正常坐标按需单次补检', () => {
  navAlignMod.clearNavAlignStyleCacheForTest();
  const env = createHostSettingsPerfEnv({ screenX: -32000, screenY: -32000 });
  const { doc, win } = env;

  const nativeBtn = doc.createElement('button');
  nativeBtn.id = 'settings-nav-item-Browser';
  const nativeSpan = doc.createElement('span');
  nativeSpan.textContent = 'Browser';
  nativeBtn.appendChild(nativeSpan);
  doc.body.appendChild(nativeBtn);

  const pluginBtn = doc.createElement('button');
  pluginBtn.id = 'ag-cm-host-settings-nav';
  const pluginLbl = doc.createElement('span');
  pluginLbl.className = 'ag-hs-nav-label';
  pluginLbl.textContent = 'Context Viewer';
  pluginBtn.appendChild(pluginLbl);
  doc.body.appendChild(pluginBtn);

  let nativeQueryCount = 0;
  const origQsa = nativeBtn.querySelectorAll.bind(nativeBtn);
  nativeBtn.querySelectorAll = (sel) => {
    nativeQueryCount += 1;
    return origQsa(sel);
  };

  env.resetCounters();
  env.counters.measuring = true;

  const resX = navAlignMod.alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(resX.applied, false);
  assert.equal(resX.skippedHidden, true);
  assert.equal(resX.skippedMinimized, true);

  win.screenX = 100;
  win.screenY = -30000;
  const resY = navAlignMod.alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(resY.applied, false);
  assert.equal(resY.skippedHidden, true);
  assert.equal(resY.skippedMinimized, true);
  assert.equal(win.listenerCount('focus'), 1, '最小化期间多次调用不得叠加重复 focus 监听器');

  win.dispatchEvent({ type: 'focus' });
  assert.equal(env.counters.computedStyleCalls, 0, '最小化坐标未恢复前触发 focus 必须保持零 getComputedStyle');
  assert.equal(nativeQueryCount, 0, '最小化坐标未恢复前触发 focus 必须保持零 DOM 子树查询');

  env.counters.measuring = false;
  win.screenX = 160;
  win.screenY = 120;
  win.dispatchEvent({ type: 'focus' });

  const statsAfterResume = navAlignMod.getNavAlignStyleCacheStats();
  assert.equal(statsAfterResume.minimizedSkips, 2);
  assert.equal(statsAfterResume.focusResumes, 1, '恢复正常坐标 focus 时必须自动执行单次补检');
  assert.equal(pluginBtn.style.fontSize, '13px', '单次补检后插件导航字号必须对齐宿主原生按钮');
  assert.equal(pluginBtn.style.paddingLeft, '10px', '单次补检后插件导航左内边距必须对齐宿主原生按钮');
  assert.equal(win.listenerCount('focus'), 0, '单次补检完成后应立即自动解绑临时 focus 监听器');

  env.resetCounters();
  env.counters.measuring = true;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(env.counters.computedStyleCalls, 0, '补检完成后再次触发 focus 不得产生额外计算样式查询');
  assert.equal(navAlignMod.getNavAlignStyleCacheStats().focusResumes, 1);
  env.counters.measuring = false;

  navAlignMod.clearNavAlignStyleCacheForTest();
});

test('R33-07 P0 (Refs #516): host-settings 5 轮 x 2,000 节点 (250 records/轮) 会话切换突发风暴含冷启动首轮均严格 < 5ms 且零泄漏', () => {
  navAlignMod.clearNavAlignStyleCacheForTest();
  const env = createHostSettingsPerfEnv();
  const { doc } = env;

  const shell = doc.createElement('div');
  const main = doc.createElement('main');
  shell.appendChild(main);
  doc.body.appendChild(shell);

  const chat = createChatBurstTree(doc, 2000);
  main.appendChild(chat.convView);
  let prevItems = chat.items;

  const ctrl = env.createController();
  ctrl.start({ watchDom: true });

  env.resetCounters();
  env.counters.measuring = true;

  const perSwitchMs = [];
  const SWITCH_COUNT = 5;
  const NODES_PER_SWITCH = 2000;
  const CHUNK_SIZE = 10;

  for (let round = 0; round < SWITCH_COUNT; round += 1) {
    const nextBatch = createChatBurstTree(doc, NODES_PER_SWITCH);
    const nextItems = nextBatch.items;
    for (let i = 0; i < prevItems.length; i += 1) {
      chat.messageList.removeChild(prevItems[i]);
    }
    for (let i = 0; i < nextItems.length; i += 1) {
      chat.messageList.appendChild(nextItems[i]);
    }

    const records = [];
    for (let offset = 0; offset < NODES_PER_SWITCH; offset += CHUNK_SIZE) {
      records.push({
        type: 'childList',
        target: chat.messageList,
        addedNodes: nextItems.slice(offset, offset + CHUNK_SIZE),
        removedNodes: prevItems.slice(offset, offset + CHUNK_SIZE)
      });
    }
    for (let k = 0; k < 50; k += 1) {
      const mdBody = nextItems[k * 20]?.firstElementChild;
      if (mdBody && mdBody.firstElementChild) {
        records.push({
          type: 'childList',
          target: mdBody,
          addedNodes: [mdBody.firstElementChild],
          removedNodes: []
        });
      }
    }
    prevItems = nextItems;
    const elapsed = env.dispatchMutations(records);
    perSwitchMs.push(Number(elapsed.toFixed(3)));
  }

  env.counters.measuring = false;
  const maxMs = Math.max(...perSwitchMs);
  assert.ok(maxMs < 5, `含首轮冷启动在内每轮 2,000 节点 (250 records) 同步耗时应 < 5ms，实际=${JSON.stringify(perSwitchMs)}`);
  assert.equal(env.counters.docQueryCalls, 0);
  assert.equal(env.counters.chatSubtreeQueryCalls, 0);
  assert.equal(env.counters.observerReflowCalls, 0);
  assert.equal(env.counters.rafSchedules, 0);
  assert.equal(env.counters.timerSchedules, 0);

  ctrl.dispose();
  assert.equal(env.activeObservers.size, 0);
});
