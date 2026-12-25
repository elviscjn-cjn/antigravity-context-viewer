'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const settingsUi = require(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'));

function loadPanelI18nDict() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const ctx = {};
  vm.runInNewContext(`${src}\nthis.__PANEL_I18N = PANEL_I18N;`, ctx);
  return ctx.__PANEL_I18N;
}

const PANEL_I18N = loadPanelI18nDict();

function translateZh(key, vars) {
  const entry = PANEL_I18N[key];
  if (!entry) return key;
  let text = entry['zh-CN'] || entry.en || key;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
    }
  }
  return text;
}

function createFakeDomHarness() {
  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(raw) {
      this._set = new Set(String(raw || '').split(/\s+/).filter(Boolean));
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
    }
    contains(name) {
      return this._set.has(name);
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      return next;
    }
    toString() {
      return Array.from(this._set).join(' ');
    }
  }

  function matchSingle(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    const tokens = [];
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      tokens.push(tagMatch[0]);
      rest = rest.slice(tagMatch[0].length);
    }
    const extra = rest.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || [];
    for (const part of extra) tokens.push(part);
    if (!tokens.length) return false;
    for (const tk of tokens) {
      if (tk.startsWith('#')) {
        if (el.id !== tk.slice(1)) return false;
      } else if (tk.startsWith('.')) {
        if (!el.classList.contains(tk.slice(1))) return false;
      } else if (tk.startsWith('[')) {
        const m = tk.match(/^\[([a-zA-Z0-9_:-]+)(?:([*^$]?=)"([^"]*)")?\]$/);
        if (!m) return false;
        const [, attr, op, val] = m;
        const actual = el.getAttribute(attr);
        if (!op) {
          if (actual === null) return false;
        } else if (op === '=') {
          if (actual !== val) return false;
        } else if (op === '*=') {
          if (actual === null || !actual.includes(val)) return false;
        } else if (op === '^=') {
          if (actual === null || !actual.startsWith(val)) return false;
        } else if (op === '$=') {
          if (actual === null || !actual.endsWith(val)) return false;
        }
      } else if (el.tagName !== tk.toUpperCase()) {
        return false;
      }
    }
    return true;
  }

  function matchSelector(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const group of groups) {
      const parts = group.split(/\s+/).filter(Boolean);
      if (parts.length === 1) {
        if (matchSingle(el, parts[0])) return true;
      } else if (parts.length > 1) {
        if (!matchSingle(el, parts[parts.length - 1])) continue;
        let cur = el.parentElement;
        let pi = parts.length - 2;
        while (cur && pi >= 0) {
          if (matchSingle(cur, parts[pi])) pi -= 1;
          cur = cur.parentElement;
        }
        if (pi < 0) return true;
      }
    }
    return false;
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.classList = new FakeClassList(this);
      this._styleMap = new Map();
      const styleMap = this._styleMap;
      this.style = new Proxy(styleMap, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => target.set(String(k), String(v));
          if (prop === 'getPropertyValue') return (k) => target.get(String(k)) || '';
          if (prop === 'removeProperty') return (k) => target.delete(String(k));
          return target.get(String(prop)) || '';
        },
        set(target, prop, val) {
          target.set(String(prop), val == null ? '' : String(val));
          return true;
        }
      });
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this._text = '';
      this._title = '';
      this._listeners = new Map();
      this.shadowRoot = null;
      this.writeCounts = { replaceChildren: 0, text: 0, attrs: 0, rect: 0 };
      this._rect = { left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120 };
      this._visible = true;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }
    get className() { return this.classList.toString(); }
    set className(v) {
      this.classList._syncFrom(v);
      this.attrs.set('class', this.classList.toString());
    }
    get title() { return this._title; }
    set title(v) { this._title = String(v ?? ''); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.writeCounts.text += 1;
      for (const ch of this.children) {
        ch.parentElement = null;
        ch.parentNode = null;
      }
      this.children = [];
      this._text = String(v ?? '');
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) {
          return true;
        }
        cur = cur.parentNode || cur.parentElement || cur.host || null;
      }
      return false;
    }
    setAttribute(k, v) {
      this.writeCounts.attrs += 1;
      const key = String(k);
      const val = String(v ?? '');
      this.attrs.set(key, val);
      if (key === 'class') this.classList._syncFrom(val);
      if (key === 'hidden') this.hidden = true;
    }
    getAttribute(k) {
      if (k === 'class') return this.classList.toString();
      if (k === 'hidden') return this.hidden ? '' : null;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      if (k === 'hidden') return Boolean(this.hidden);
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.writeCounts.replaceChildren += 1;
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx !== -1) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    attachShadow() {
      const sr = new FakeElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!this._listeners.has(key)) this._listeners.set(key, []);
      this._listeners.get(key).push(fn);
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      const list = this._listeners.get(key);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const event = ev || { type: '' };
      event.target = event.target || this;
      let stopped = false;
      let stoppedImmediate = false;
      event.preventDefault = event.preventDefault || (() => { event.defaultPrevented = true; });
      event.stopPropagation = event.stopPropagation || (() => { stopped = true; });
      event.stopImmediatePropagation = event.stopImmediatePropagation || (() => { stoppedImmediate = true; stopped = true; });
      const chain = [];
      let cur = this;
      while (cur) {
        chain.unshift(cur);
        cur = cur.parentElement;
      }
      for (const node of chain) {
        const list = node._listeners.get(`${event.type}:true`) || [];
        for (const fn of list.slice()) {
          event.currentTarget = node;
          fn(event);
          if (stoppedImmediate) return !event.defaultPrevented;
        }
        if (stopped) return !event.defaultPrevented;
      }
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        const node = chain[i];
        const list = node._listeners.get(`${event.type}:false`) || [];
        for (const fn of list.slice()) {
          event.currentTarget = node;
          fn(event);
          if (stoppedImmediate) return !event.defaultPrevented;
        }
        if (stopped || !event.bubbles) break;
      }
      return !event.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
    scrollIntoView() {}
    checkVisibility() {
      return !this.hidden && this._visible;
    }
    getBoundingClientRect() {
      this.writeCounts.rect += 1;
      if (typeof this.ownerDocument._onRectRead === 'function') {
        this.ownerDocument._onRectRead(this);
      }
      return { ...this._rect };
    }
    matches(sel) {
      return matchSelector(this, sel);
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getElementById(id) {
      if (!id) return null;
      const queue = [...this.children];
      while (queue.length) {
        const n = queue.shift();
        if (n.id === id) return n;
        if (n.children.length) queue.push(...n.children);
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const queue = [...this.children];
      while (queue.length) {
        const n = queue.shift();
        if (matchSelector(n, sel)) out.push(n);
        if (n.children.length) queue.push(...n.children);
      }
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    _listeners: new Map(),
    _onRectRead: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    createElementNS(_ns, tag) { return new FakeElement(tag, doc); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, []);
      doc._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = doc._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const list = doc._listeners.get(ev?.type) || [];
      for (const fn of list.slice()) fn(ev);
      return true;
    }
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, FakeElement };
}

function createManualScheduler() {
  let timerSeq = 0;
  let rafSeq = 0;
  const timers = new Map();
  const clearedTimers = [];
  const rafs = new Map();
  const cancelledRafs = [];
  return {
    timers,
    clearedTimers,
    rafs,
    cancelledRafs,
    setTimeout(fn, delay = 0) {
      const id = ++timerSeq;
      timers.set(id, { id, fn, delay });
      return id;
    },
    clearTimeout(id) {
      if (timers.has(id)) {
        timers.delete(id);
        clearedTimers.push(id);
      }
    },
    requestAnimationFrame(fn) {
      const id = ++rafSeq;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafs.has(id)) {
        rafs.delete(id);
        cancelledRafs.push(id);
      }
    },
    flushNextRaf() {
      const entries = Array.from(rafs.entries());
      rafs.clear();
      for (const [, fn] of entries) fn(16.6);
      return entries.length;
    },
    flushAllTimers() {
      const entries = Array.from(timers.entries());
      timers.clear();
      for (const [, entry] of entries) entry.fn();
      return entries.length;
    }
  };
}

function loadHostSettingsHarness() {
  const { doc } = createFakeDomHarness();
  const sched = createManualScheduler();
  const winListeners = new Map();
  const hostSettingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');

  const modal = doc.createElement('div');
  modal.setAttribute('role', 'dialog');
  modal.id = 'host-settings-modal';
  const splitRow = doc.createElement('div');
  const sidebar = doc.createElement('aside');
  const searchWrap = doc.createElement('div');
  const searchInput = doc.createElement('input');
  searchInput.setAttribute('type', 'search');
  searchInput.setAttribute('data-testid', 'settings-search-input');
  searchInput.setAttribute('placeholder', 'Search settings');
  searchWrap.appendChild(searchInput);
  const searchList = doc.createElement('ul');
  searchList.setAttribute('role', 'listbox');
  searchList.setAttribute('data-testid', 'settings-search-results');
  searchList.id = 'host-search-results';
  const navList = doc.createElement('div');
  const nativeBtn = doc.createElement('button');
  nativeBtn.id = 'settings-nav-item-agent';
  nativeBtn.textContent = 'Agent';
  navList.appendChild(nativeBtn);
  sidebar.appendChild(searchWrap);
  sidebar.appendChild(searchList);
  sidebar.appendChild(navList);
  const contentPane = doc.createElement('div');
  contentPane.className = 'overflow-y-auto';
  const nativeTarget = doc.createElement('div');
  nativeTarget.id = 'host-native-target';
  contentPane.appendChild(nativeTarget);
  splitRow.appendChild(sidebar);
  splitRow.appendChild(contentPane);
  modal.appendChild(splitRow);
  doc.body.appendChild(modal);

  const windowObj = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent() { return true; },
    getComputedStyle() {
      return {
        display: 'block',
        visibility: 'visible',
        backgroundColor: 'rgb(24, 24, 27)',
        color: 'rgb(244, 244, 245)',
        getPropertyValue: () => ''
      };
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame
  };

  class FakeMutationObserver {
    observe() {}
    disconnect() {}
  }

  const sandbox = {
    window: windowObj,
    document: doc,
    globalThis: null,
    console,
    Math, Date, Map, Set, WeakSet, WeakMap, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
    CustomEvent: function CustomEvent(type, init) { return { type, detail: init?.detail }; },
    KeyboardEvent: function KeyboardEvent(type, init) { return { type, ...(init || {}) }; },
    MutationObserver: FakeMutationObserver,
    getComputedStyle: windowObj.getComputedStyle,
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    buildNativeSettingsPageHtml: () => '<div id="ag-ns-sec-typing-fx"></div><div id="ag-ns-sec-dynamic-bg"></div>',
    buildPluginSettingsSearchIndex: settingsUi.buildPluginSettingsSearchIndex,
    matchPluginSettingsSearch: settingsUi.matchPluginSettingsSearch,
    resolveSubpageForSection: settingsUi.resolveSubpageForSection,
    getContextSettingsNavState: () => ({ view: 'hub', subpage: null }),
    setContextSettingsView: () => {},
    t: translateZh
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(hostSettingsSrc, sandbox);

  const ctrl = sandbox.createHostSettingsController({
    t: translateZh,
    getSnapshot: () => ({ lang: 'zh-CN', theme: 'dark', settings: {} }),
    onNativeAction: () => {}
  });
  ctrl.syncModalMount();

  return { doc, sched, ctrl, modal, sidebar, searchInput, searchList, contentPane, sandbox };
}

function loadColorsPickerHarness() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const { doc } = createFakeDomHarness();
  const sched = createManualScheduler();
  const winListeners = new Map();
  const lsStore = new Map();
  const lsCounters = { setItem: 0, removeItem: 0 };

  const host = doc.createElement('div');
  host.id = 'ag-context-meter';
  doc.body.appendChild(host);

  const byId = new Map();
  const makeNode = (id, tag = 'div', rect = null) => {
    const node = doc.createElement(tag);
    node.id = id;
    if (rect) node._rect = rect;
    byId.set(id, node);
    return node;
  };

  const pop = makeNode('color-picker-popover', 'div');
  pop.hidden = true;
  const svArea = makeNode('cp-sv-area', 'div', { left: 100, top: 100, width: 200, height: 100, right: 300, bottom: 200 });
  const svThumb = makeNode('cp-sv-thumb', 'div');
  const hueWrap = makeNode('cp-hue-wrap', 'div', { left: 100, top: 220, width: 360, height: 14, right: 460, bottom: 234 });
  const hueThumb = makeNode('cp-hue-thumb', 'div');
  const sidePreview = makeNode('cp-side-preview', 'div');
  const inHex = makeNode('cp-input-hex', 'input');
  const inRgb = makeNode('cp-input-rgb', 'input');
  const inHsl = makeNode('cp-input-hsl', 'input');
  makeNode('cp-target-name', 'span');
  makeNode('cp-reset-slot', 'button');
  pop.appendChild(svArea);
  pop.appendChild(svThumb);
  pop.appendChild(hueWrap);
  pop.appendChild(hueThumb);
  pop.appendChild(sidePreview);
  pop.appendChild(inHex);
  pop.appendChild(inRgb);
  pop.appendChild(inHsl);
  doc.body.appendChild(pop);

  const activeDisposers = new Set();
  let lastMutationCb = null;
  class FakeMutationObserver {
    constructor(cb) { lastMutationCb = cb; }
    observe() {}
    disconnect() {}
  }

  const windowObj = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: () => ({
      backgroundColor: 'rgb(20, 20, 24)',
      color: 'rgb(240, 240, 244)',
      getPropertyValue: () => ''
    }),
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame
  };

  const sb = {
    host,
    state: { disposed: false },
    activeDisposers,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    console,
    Math, Date, Map, Set, Symbol, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
    MutationObserver: FakeMutationObserver,
    CustomEvent: function CustomEvent(type, init) { return { type, detail: init?.detail }; },
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => { lsCounters.setItem += 1; lsStore.set(k, String(v)); },
      removeItem: (k) => { lsCounters.removeItem += 1; lsStore.delete(k); }
    },
    document: doc,
    window: windowObj,
    globalThis: null
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(
    `${src}
this.__PRO6_COLORS__ = {
  customColors,
  setCustomColor,
  resetCustomColors,
  syncColorsToLocalStorageCache,
  openColorPicker,
  closeColorPicker,
  getDragState: () => ({
    draggingSv,
    draggingHue,
    hasRaf: pickerDragRafId != null,
    hasStorageTimer: pickerStorageCommitTimer != null,
    hasPersistTimer: customColorsPersistTimer != null,
    hasOverlayTimer: overlaySyncDebounceTimer != null
  }),
  triggerOverlayDebounce: () => {
    overlaySyncDebounceTimer = setTimeout(() => { overlaySyncDebounceTimer = null; }, 60);
  }
};`,
    sb
  );

  return {
    api: sb.__PRO6_COLORS__,
    sched,
    winListeners,
    lsStore,
    lsCounters,
    activeDisposers,
    pop,
    svArea,
    hueWrap,
    inHex,
    triggerThemeMutation: () => lastMutationCb?.([{ type: 'attributes', target: doc.body }])
  };
}

function loadTrendPulseHarness() {
  const trendSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'trend-pulse.js'), 'utf8');
  const { doc } = createFakeDomHarness();
  const byId = new Map();
  for (const id of [
    'btn-trend-compress-all',
    'btn-trend-latency-overlay',
    'ctx-trend-step-quickbar',
    'ctx-trend-inspect',
    'ctx-trend-pill',
    'ctx-trend-trunc-note'
  ]) {
    const node = doc.createElement('div');
    node.id = id;
    byId.set(id, node);
    doc.body.appendChild(node);
  }
  const state = { trendCompressAll: false, trendLatencyOverlay: false };
  const sb = {
    document: doc,
    state,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    formatTrendInspectText: (pt) => `step:${pt.stepIndex}:${pt.totalContextTokens}`,
    createSvgEl: (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    },
    console,
    Math, Number, String, Boolean, Array, Object, Set, Map,
    globalThis: null
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(trendSrc, sb);
  return { tp: sb.__AGTrendPulse, doc, byId, state };
}

test('R18-11: host-settings dispose 显式回收 typing-fx 与 dynamic-bg WebGL 预览并清理搜索与 Fastpick 定时器链', () => {
  const { doc, sched, ctrl, modal } = loadHostSettingsHarness();

  const pageRoot = ctrl.getPageRoot();
  assert.ok(pageRoot, '主设置页挂载点必须存在');

  let tfxSec = pageRoot.getElementById('ag-ns-sec-typing-fx');
  if (!tfxSec) {
    tfxSec = doc.createElement('div');
    tfxSec.id = 'ag-ns-sec-typing-fx';
    pageRoot.appendChild(tfxSec);
  }
  let dbgSec = pageRoot.getElementById('ag-ns-sec-dynamic-bg');
  if (!dbgSec) {
    dbgSec = doc.createElement('div');
    dbgSec.id = 'ag-ns-sec-dynamic-bg';
    pageRoot.appendChild(dbgSec);
  }

  let tfxDisposed = 0;
  let dbgDisposed = 0;
  tfxSec.__agTfxPreviewCtrl = { dispose() { tfxDisposed += 1; } };
  dbgSec.__agDbgPreviewCtrl = { dispose() { dbgDisposed += 1; } };

  modal.remove();
  const fpDialog = doc.createElement('div');
  fpDialog.setAttribute('role', 'dialog');
  const fpInput = doc.createElement('input');
  fpInput.setAttribute('data-testid', 'fastpick-input');
  fpInput.value = '主题';
  const fpList = doc.createElement('div');
  fpList.setAttribute('role', 'listbox');
  fpDialog.appendChild(fpInput);
  fpDialog.appendChild(fpList);
  doc.body.appendChild(fpDialog);

  ctrl.syncModalMount({ force: true });
  const fpItem = fpDialog.querySelector('[data-ag-fastpick-result="true"]');
  assert.ok(fpItem, 'Fastpick 必须渲染出插件设置匹配项');
  fpItem.click();

  doc.body.appendChild(modal);
  ctrl.syncModalMount({ force: true });
  ctrl.navigateToSearchEntryForTest({
    id: 'host-native-probe',
    label: 'Native Probe',
    page: 'host-native',
    targetId: 'host-native-target'
  });

  assert.ok(sched.timers.size >= 2, 'dispose 前应存在活跃的搜索高亮与 Fastpick 跳转定时器');

  ctrl.dispose();

  assert.equal(tfxDisposed, 1, 'dispose 必须调用 #ag-ns-sec-typing-fx.__agTfxPreviewCtrl.dispose');
  assert.equal(dbgDisposed, 1, 'dispose 必须调用 #ag-ns-sec-dynamic-bg.__agDbgPreviewCtrl.dispose');
  assert.equal(tfxSec.__agTfxPreviewCtrl, null);
  assert.equal(dbgSec.__agDbgPreviewCtrl, null);
  assert.equal(sched.timers.size, 0, 'dispose 后严禁残留 searchFocusTimer 或 Fastpick 轮询定时器');
});

test('R18-11: syncFastpickSettingsResults 零 getBoundingClientRect 回流且搜索框 keydown/keyup 具备 IME 合成守卫', () => {
  const { doc, ctrl, modal, searchInput, searchList } = loadHostSettingsHarness();

  modal.remove();
  const fpDialog = doc.createElement('div');
  fpDialog.setAttribute('role', 'dialog');
  const fpWrap = doc.createElement('div');
  const fpInput = doc.createElement('input');
  fpInput.setAttribute('data-testid', 'fastpick-input');
  const fpList = doc.createElement('div');
  fpList.setAttribute('role', 'listbox');
  fpWrap.appendChild(fpInput);
  fpDialog.appendChild(fpWrap);
  fpDialog.appendChild(fpList);
  doc.body.appendChild(fpDialog);

  ctrl.syncModalMount({ force: true });

  let rectReads = 0;
  doc._onRectRead = () => { rectReads += 1; };

  const queries = ['主', '主题', '颜', '颜色', '热力', '配额', '语言', '主题'];
  for (const q of queries) {
    fpInput.value = q;
    fpInput.dispatchEvent({ type: 'input', bubbles: true });
    fpInput.dispatchEvent({ type: 'keyup', key: 'a', keyCode: 65, isComposing: false, bubbles: true });
  }

  assert.equal(rectReads, 0, 'Fastpick 每次敲键同步严禁循环调用 getBoundingClientRect');
  assert.ok(fpDialog.querySelector('[data-ag-fastpick-section="true"]'), '应正常插入 Fastpick 插件结果分区');

  fpInput.hidden = true;
  fpInput.value = '新查询';
  fpInput.dispatchEvent({ type: 'input', bubbles: true });
  assert.equal(rectReads, 0);

  doc._onRectRead = null;
  fpDialog.remove();
  doc.body.appendChild(modal);
  ctrl.syncModalMount({ force: true });

  searchInput.value = '主题';
  ctrl.syncHostSearchForTest();
  const stateBeforeIme = ctrl.getSettingsNavigationStateForTest();
  assert.ok(stateBeforeIme.searchResultCount > 0, '设置搜索应命中插件结果');
  assert.equal(stateBeforeIme.searchActiveIndex, 0);

  let imeKeydownPrevented = false;
  searchInput.dispatchEvent({
    type: 'keydown',
    key: 'ArrowDown',
    keyCode: 229,
    isComposing: false,
    preventDefault() { imeKeydownPrevented = true; }
  });
  assert.equal(imeKeydownPrevented, false, 'keyCode === 229 的合成态 keydown 不得劫持方向键');
  assert.equal(ctrl.getSettingsNavigationStateForTest().searchActiveIndex, 0);

  let imeComposingPrevented = false;
  searchInput.dispatchEvent({
    type: 'keydown',
    key: 'ArrowDown',
    keyCode: 40,
    isComposing: true,
    preventDefault() { imeComposingPrevented = true; }
  });
  assert.equal(imeComposingPrevented, false, 'isComposing === true 的 keydown 不得劫持方向键');
  assert.equal(ctrl.getSettingsNavigationStateForTest().searchActiveIndex, 0);

  const prevChildrenCount = searchList.children.length;
  searchInput.value = '颜色';
  searchInput.dispatchEvent({ type: 'keyup', key: 'Process', keyCode: 229, isComposing: true });
  assert.equal(ctrl.getSettingsNavigationStateForTest().searchQuery, '主题', 'IME 合成态 keyup 不得触发同步覆盖');
  assert.equal(searchList.children.length, prevChildrenCount);

  let normalPrevented = false;
  searchInput.value = '主题';
  ctrl.syncHostSearchForTest();
  searchInput.dispatchEvent({
    type: 'keydown',
    key: 'ArrowDown',
    keyCode: 40,
    isComposing: false,
    preventDefault() { normalPrevented = true; }
  });
  assert.equal(normalPrevented, true, '非 IME 合成态方向键应正常接管导航');

  ctrl.dispose();
});

test('R18-12: colors.js 空配额覆盖色显式 removeItem、120Hz 拖拽 rAF 合帧延迟写盘及 close/dispose 全清理', () => {
  const h = loadColorsPickerHarness();

  h.api.setCustomColor('poolGem7d', '#ff3366');
  assert.ok(h.lsStore.get('ag-quota-pool-colors')?.includes('#FF3366'));

  h.api.resetCustomColors();
  assert.equal(h.lsStore.get('ag-quota-pool-colors'), undefined, '重置清空全部配额池自定义色后必须显式 removeItem');

  h.api.openColorPicker('ringUsed', null, 'Ring Used');
  h.sched.flushNextRaf();
  h.lsCounters.setItem = 0;

  h.svArea.dispatchEvent({ type: 'mousedown', clientX: 150, clientY: 120, bubbles: true });
  assert.equal(h.lsCounters.setItem, 0, '按下拖拽预览期间不得立即同步写 localStorage');
  assert.equal(h.api.getDragState().draggingSv, true);

  for (let i = 1; i <= 12; i += 1) {
    h.winListeners.get('mousemove').forEach((fn) => fn({ clientX: 150 + i * 10, clientY: 120 + i * 3 }));
  }
  assert.equal(h.sched.rafs.size, 1, '120Hz 单帧内多次 mousemove 必须合并为单次 rAF');
  assert.equal(h.lsCounters.setItem, 0, 'rAF 刷新前不得写入 localStorage');

  h.sched.flushNextRaf();
  assert.equal(h.lsCounters.setItem, 0, '拖拽合帧预览更新后仅刷新界面预览，尚未落盘 localStorage');
  assert.ok(/^#[0-9a-f]{6}$/i.test(h.inHex.value));

  h.winListeners.get('mouseup').forEach((fn) => fn({}));
  assert.equal(h.api.getDragState().draggingSv, false);
  assert.ok(h.lsCounters.setItem > 0, '松手后必须落盘写入 localStorage');

  const hexBeforeCloseDrag = h.api.customColors.ringUsed;
  h.hueWrap.dispatchEvent({ type: 'mousedown', clientX: 280, clientY: 225, bubbles: true });
  assert.equal(h.api.getDragState().draggingHue, true);
  h.api.closeColorPicker(true);
  assert.equal(h.api.getDragState().draggingHue, false, 'closeColorPicker 必须复位拖拽标志');
  assert.equal(h.api.getDragState().draggingSv, false);
  const hexAfterClose = h.api.customColors.ringUsed;
  assert.notEqual(hexAfterClose, hexBeforeCloseDrag);

  h.winListeners.get('mousemove').forEach((fn) => fn({ clientX: 420, clientY: 225 }));
  h.sched.flushNextRaf();
  assert.equal(h.api.customColors.ringUsed, hexAfterClose, '关闭拾色器后 mousemove 不得继续修改颜色');

  h.api.setCustomColor('ringUsed', '#123456');
  h.api.triggerOverlayDebounce();
  assert.equal(h.api.getDragState().hasPersistTimer, true);
  assert.equal(h.api.getDragState().hasOverlayTimer, true);
  assert.ok((h.winListeners.get('mousemove')?.size || 0) >= 1);
  assert.ok((h.winListeners.get('mouseup')?.size || 0) >= 1);

  for (const fn of h.activeDisposers) fn();

  assert.equal(h.api.getDragState().hasPersistTimer, false, 'activeDisposers 必须清理 customColorsPersistTimer');
  assert.equal(h.api.getDragState().hasOverlayTimer, false, 'activeDisposers 必须清理 overlaySyncDebounceTimer');
  assert.equal(h.api.getDragState().hasStorageTimer, false, 'activeDisposers 必须清理拖拽防抖写盘定时器');
  assert.equal(h.winListeners.get('mousemove')?.size || 0, 0, 'activeDisposers 必须解绑 window mousemove');
  assert.equal(h.winListeners.get('mouseup')?.size || 0, 0, 'activeDisposers 必须解绑 window mouseup');
});

test('R18-12: trend-pulse 非截断复位、headroomRatio 纳入签名防误短路及步点悬停零整树 replaceChildren', () => {
  const { tp, doc, byId, state } = loadTrendPulseHarness();
  tp.clearTrendSparklineCache();

  const pts = [
    { index: 0, stepIndex: 1, turnIndex: 1, callId: 'c1', label: '#1', totalContextTokens: 30000, deltaTokens: 10000, durationSec: 1.1 },
    { index: 1, stepIndex: 2, turnIndex: 1, callId: 'c2', label: '#2', totalContextTokens: 60000, deltaTokens: 30000, durationSec: 2.2 },
    { index: 2, stepIndex: 3, turnIndex: 2, callId: 'c3', label: '#3', totalContextTokens: 90000, deltaTokens: 30000, durationSec: 1.7 }
  ];
  const layout = { width: 320, height: 96, padL: 8, padR: 8, padT: 8, padB: 8, plotW: 304, plotH: 80, slotW: 100 };
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const truncEl = byId.get('ctx-trend-trunc-note');

  state.trendCompressAll = true;
  tp.renderTrendPulseExtras({ totalPoints: 18 }, pts, svg, {}, { ...layout, displayPt: pts[2] });
  assert.equal(truncEl.hidden, false, '压缩截断态应显示截断提示');
  assert.ok(truncEl.textContent.includes('3 / 18'));

  tp.renderTrendPulseExtras({ totalPoints: 3 }, pts, svg, {}, { ...layout, displayPt: pts[2] });
  assert.equal(truncEl.hidden, true, '非截断态必须将 truncEl.hidden 复位为 true');

  tp.renderTrendPulseExtras({ totalPoints: 18 }, pts, svg, {}, { ...layout, displayPt: pts[2] });
  assert.equal(truncEl.hidden, false);
  state.trendCompressAll = false;
  tp.renderTrendPulseExtras({ totalPoints: 18 }, pts, svg, {}, { ...layout, displayPt: pts[2] });
  assert.equal(truncEl.hidden, true, '关闭 compressAll 后必须将 truncEl.hidden 复位为 true');

  const sparkSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const r1 = tp.renderTrendSparkline(sparkSvg, pts, { ...layout, headroomRatio: 1 });
  assert.equal(r1.skipped, false);
  const pathD1 = sparkSvg.children[0].getAttribute('d');

  const r1Dup = tp.renderTrendSparkline(sparkSvg, pts, { ...layout, headroomRatio: 1 });
  assert.equal(r1Dup.skipped, true, '相同 headroomRatio 时应命中签名短路');

  const r2 = tp.renderTrendSparkline(sparkSvg, pts, { ...layout, headroomRatio: 1.35 });
  assert.equal(r2.skipped, false, 'headroomRatio 变化后 projected.signature 必须更新并触发重绘');
  assert.notEqual(r2.signature, r1.signature);
  assert.notEqual(sparkSvg.children[0].getAttribute('d'), pathD1, '阈值系数变化后折线坐标必须重新投影');

  const quickbar = byId.get('ctx-trend-step-quickbar');
  const timelineSrc = {
    executionTrace: {
      stepQuickSummaries: pts.map((p) => ({
        stepIndex: p.stepIndex,
        turnIndex: p.turnIndex,
        intent: `Intent ${p.stepIndex}`,
        loaded: `File ${p.stepIndex}`,
        action: `Action ${p.stepIndex}`
      }))
    }
  };
  tp.handleTrendPointHover(pts[0], timelineSrc);
  const initialReplaceCount = quickbar.writeCounts.replaceChildren;
  const rowRefs = quickbar.children.filter((ch) => ch.classList.contains('ctx-trend-quick-row'));
  assert.equal(rowRefs.length, 3);

  for (let round = 0; round < 4; round += 1) {
    for (const pt of pts) {
      tp.handleTrendPointHover(pt, timelineSrc);
    }
  }
  tp.renderTrendStepQuickbar(null, timelineSrc);
  assert.equal(quickbar.classList.contains('is-empty'), true);
  tp.handleTrendPointHover(pts[1], timelineSrc);
  assert.equal(quickbar.classList.contains('is-empty'), false);

  assert.equal(quickbar.writeCounts.replaceChildren, initialReplaceCount, '高频步点悬停与空态切换不得触发整树 replaceChildren');
  const rowRefsAfter = quickbar.children.filter((ch) => ch.classList.contains('ctx-trend-quick-row'));
  for (let i = 0; i < 3; i += 1) {
    assert.strictEqual(rowRefsAfter[i], rowRefs[i], '应复用既有快览行子节点');
  }
  assert.equal(quickbar.getAttribute('data-step-index'), '2');
});
