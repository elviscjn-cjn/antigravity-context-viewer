'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const HEATMAP_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'heatmap.js');
const QUOTA_ACTIVITY_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js');
const CHART_PALETTE_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'chart-palette.js');
const BILLING_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'usage-billing-center.js');

const TODAY = '2026-12-21';
const FIRST_USE = '2026-12-10';
const MAIN_POOL = 'shared_gemini_main';
const HOUR = 3600000;
const DAY = 24 * HOUR;

function parseTranslate3d(transformStr) {
  const m = String(transformStr || '').match(/translate3d\(\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*0(?:px)?\s*\)/i);
  if (!m) return null;
  return { x: Number(m[1]), y: Number(m[2]) };
}

function createCompactPopHarness(viewport = { width: 1024, height: 700 }) {
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const topSlice = hmSrc.slice(0, hmSrc.indexOf('function resetCumSelectionState()'));
  const winListeners = {};
  const docListeners = {};

  const heatPopDate = { textContent: '', children: [], childElementCount: 0, style: {} };
  const heatPopVal = { textContent: '', children: [], childElementCount: 0, style: {} };
  const heatPopDet = { textContent: '', innerHTML: '', children: [], childElementCount: 0, style: { display: 'none' } };

  let rectReads = 0;
  const heatPop = {
    hidden: true,
    attrs: {},
    style: {},
    children: [heatPopDate, heatPopVal, heatPopDet],
    get childElementCount() { return this.children.length; },
    get textContent() {
      return `${heatPopDate.textContent}${heatPopVal.textContent}${heatPopDet.style.display === 'none' ? '' : (heatPopDet.textContent || heatPopDet.innerHTML)}`;
    },
    offsetWidth: 108,
    offsetHeight: 42,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getBoundingClientRect() {
      rectReads += 1;
      return { width: this.offsetWidth, height: this.offsetHeight, left: 0, top: 0 };
    }
  };

  const winObj = {
    innerWidth: viewport.width,
    innerHeight: viewport.height,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); }
  };
  const docObj = {
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); }
  };

  const ctx = {
    console, Math, Number, String, Array, Object, WeakMap, Map, Set,
    isFinite,
    window: winObj,
    document: docObj,
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(topSlice, ctx);

  return {
    ctx,
    win: winObj,
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    getRectReads: () => rectReads
  };
}

function createMonthTooltipHarness() {
  const docListeners = {};
  const winListeners = {};
  const store = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();

  function collectText(node) {
    if (!node) return '';
    let out = String(node.textContent || '');
    for (const c of node.children || []) out += collectText(c);
    return out;
  }

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || '').toLowerCase();
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.listeners = {};
      this._dynamicTip = false;
      this._fixedOffsetW = 212;
      this._fixedOffsetH = 116;
      this.offsetMeasureCount = 0;
      this._rect = { width: 640, height: 240, left: 20, top: 20, right: 660, bottom: 260 };
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => c && s.add(c));
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    get childElementCount() { return this.children.length; }
    get offsetWidth() {
      this.offsetMeasureCount += 1;
      if (!this._dynamicTip) return this._fixedOffsetW;
      const len = collectText(this).length;
      return len < 60 ? 116 : 304;
    }
    set offsetWidth(v) { this._fixedOffsetW = v; }
    get offsetHeight() {
      if (!this._dynamicTip) return this._fixedOffsetH;
      const len = collectText(this).length;
      return len < 60 ? 52 : 162;
    }
    set offsetHeight(v) { this._fixedOffsetH = v; }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(n) {
      if (n.tagName === 'fragment') {
        for (const c of n.children) this.appendChild(c);
      } else {
        this.children.push(n);
        n.parentNode = this;
      }
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, extra = {}) {
      for (const fn of (this.listeners[k] || []).slice()) {
        fn({ target: this, currentTarget: this, stopPropagation() {}, preventDefault() {}, ...extra });
      }
    }
    click() { if (!this.disabled) this.fire('click'); }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() { return { ...this._rect }; }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
      if (selector === '*') return nodes;
      return nodes.filter(c => matchesSimpleSelector(c, selector));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  function matchesSimpleSelector(node, selector) {
    if (!node || !selector) return false;
    const tagMatch = selector.match(/^([a-zA-Z0-9_-]+)/);
    const tagName = tagMatch ? tagMatch[1].toLowerCase() : null;
    const attrs = Array.from(selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
    const classes = Array.from(selector.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
    if (!tagName && !attrs.length && !classes.length) return false;
    if (tagName && node.tagName !== tagName) return false;
    const okAttr = attrs.every(([, k, v]) => k in node.attrs && (v === undefined || node.attrs[k] === v));
    const okCls = classes.every(cls => node.classList.contains(cls));
    return okAttr && okCls;
  }

  const doc = {
    createElement: tag => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: v => Object.assign(new MockElement('text'), { textContent: v }),
    createDocumentFragment: () => new MockElement('fragment'),
    head: null,
    activeElement: null,
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); }
  };
  doc.head = new MockElement('head');
  const mount = new MockElement('main');

  const requestAnimationFrame = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  };

  const winObj = {
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame,
    cancelAnimationFrame,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };

  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026, 11, 30, 10, 0, 0])); }
    static now() { return new Date(2026, 11, 30, 10, 0, 0).getTime(); }
  }

  const dailyMap = {};
  const tokenSlots = {};
  const baseMs = Date.UTC(2026, 11, 20);
  for (let i = 0; i <= 10; i++) {
    const dk = new Date(baseMs + i * DAY).toISOString().slice(0, 10);
    dailyMap[dk] = {
      total: (i + 1) * 18_000_000,
      input: (i + 1) * 5_000_000,
      cache: (i + 1) * 9_000_000,
      output: (i + 1) * 4_000_000,
      costUSD: 1.25 * (i + 1)
    };
    tokenSlots[dk] = [5_000_000, 4_000_000, 5_000_000, 4_000_000];
  }
  const monthToday = '2026-12-30';
  const data = {
    firstUseDate: '2026-12-20',
    todayStr: monthToday,
    dailyMap,
    quotaLedger: {
      accountScopeKey: 'acct_r307',
      pools: [MAIN_POOL],
      tokenStartDayYmd: '2026-12-20',
      tokenEndDayYmd: monthToday,
      tokenSlots,
      byPool: { [MAIN_POOL]: { dailyMap: {} } }
    }
  };

  const ctx = {
    console, Math, Date: MockDate, Number, String, Array, Object, Set, Map, RegExp, Intl, JSON, Error, TypeError,
    parseInt, parseFloat, isNaN, isFinite,
    requestAnimationFrame,
    cancelAnimationFrame,
    document: doc,
    window: winObj,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    __AG_NORMALIZE_PANEL_LANG__: l => l || 'zh-CN',
    __AG_T_FOR_LANG__: (_, k) => k
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8'), ctx);
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  vm.runInContext(hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID')), ctx);
  vm.runInContext(fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8'), ctx);

  const ctrl = ctx.renderProfileHeatmapInto(mount, data, {
    lang: 'zh-CN',
    todayStr: monthToday,
    firstUseDate: '2026-12-20',
    range: 'month',
    monthView: 'pulse'
  });

  return { ctrl, mount, flushRaf, get: sel => mount.querySelector(sel) };
}

function createBillingDomHarness() {
  let rafSeq = 0;
  const rafQueue = new Map();
  const requestAnimationFrame = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  };

  const mqlRegistry = [];
  const winListeners = {};
  const docListeners = {};

  function createMatchMedia(query) {
    const entry = {
      media: String(query),
      matches: true,
      listeners: new Set(),
      addEventListener(type, fn) {
        if (type === 'change') this.listeners.add(fn);
      },
      removeEventListener(type, fn) {
        if (type === 'change') this.listeners.delete(fn);
      },
      triggerChange() {
        for (const fn of [...this.listeners]) fn({ matches: false, media: this.media });
      }
    };
    mqlRegistry.push(entry);
    return entry;
  }

  function splitSelectorPart(part) {
    const tagMatch = part.match(/^([a-zA-Z0-9_-]+)/);
    const tag = tagMatch ? tagMatch[1].toLowerCase() : null;
    const idMatch = part.match(/#([\w-]+)/);
    const id = idMatch ? idMatch[1] : null;
    const classes = Array.from(part.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
    const attrs = Array.from(part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
    return { tag, id, classes, attrs };
  }

  function matchesSingle(node, simpleSel) {
    if (!node || node.nodeType !== 1) return false;
    const spec = splitSelectorPart(simpleSel.trim());
    if (!spec.tag && !spec.id && !spec.classes.length && !spec.attrs.length) return false;
    if (spec.tag && node.tagName !== spec.tag) return false;
    if (spec.id && node.id !== spec.id) return false;
    for (const cls of spec.classes) {
      if (!node.classList.contains(cls)) return false;
    }
    for (const [, k, v] of spec.attrs) {
      if (!node.hasAttribute(k)) return false;
      if (v !== undefined && node.getAttribute(k) !== v) return false;
    }
    return true;
  }

  function matchesSelector(node, selector) {
    return String(selector || '').split(',').some(branch => {
      const tokens = branch.trim().split(/\s+/).filter(Boolean);
      if (!tokens.length) return false;
      if (!matchesSingle(node, tokens[tokens.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = tokens.length - 2; i >= 0; i--) {
        while (cur && !matchesSingle(cur, tokens[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    });
  }

  function parseHtmlInto(parent, html) {
    parent.children = [];
    const stack = [parent];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(String(html || ''))) !== null) {
      if (m[1]) {
        const closeTag = m[1].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrRaw = m[3] || '';
        const selfClose = Boolean(m[4]) || ['input', 'br', 'hr', 'img', 'path'].includes(tag);
        const el = createEl(tag);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrRaw)) !== null) {
          const name = am[1];
          const val = am[2] ?? am[3] ?? am[4] ?? '';
          el.setAttribute(name, val);
        }
        stack[stack.length - 1].appendChild(el);
        if (!selfClose) stack.push(el);
      } else if (m[5]) {
        const txt = m[5].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        const top = stack[stack.length - 1];
        top._ownText = (top._ownText || '') + txt;
      }
    }
  }

  const fakeCanvasCtx = {
    clearRect() {},
    fillRect() {},
    save() {},
    restore() {},
    beginPath() {},
    roundRect() {},
    rect() {},
    clip() {},
    stroke() {},
    fillText() {},
    moveTo() {},
    lineTo() {},
    setLineDash() {},
    arc() {},
    fill() {}
  };

  let tipWidthResolver = null;

  function createEl(tag) {
    const tagLower = String(tag || 'div').toLowerCase();
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: tagLower,
      children: [],
      parentNode: null,
      parentElement: null,
      ownerDocument: doc,
      _ownText: '',
      _innerHtml: '',
      id: '',
      className: '',
      title: '',
      hidden: false,
      disabled: false,
      checked: false,
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 600,
      scrollWidth: 640,
      clientWidth: tagLower === 'canvas' ? 400 : 640,
      clientHeight: tagLower === 'canvas' ? 168 : 480,
      width: 0,
      height: 0,
      offsetLeft: 0,
      _offsetWidth: 80,
      style: {
        width: '',
        transform: '',
        transition: '',
        opacity: '',
        display: '',
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; }
      },
      dataset: {},
      classList: {
        add(...cs) {
          const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => c && s.add(c));
          el.className = [...s].join(' ');
          attrs.set('class', el.className);
        },
        remove(...cs) {
          const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.delete(c));
          el.className = [...s].join(' ');
          attrs.set('class', el.className);
        },
        toggle(c, force) {
          const has = this.contains(c);
          const want = force === undefined ? !has : Boolean(force);
          if (want) this.add(c);
          else this.remove(c);
          return want;
        },
        contains(c) {
          return String(el.className || '').split(/\s+/).includes(c);
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === host || cur === shadowRoot) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      get firstElementChild() { return el.children[0] || null; },
      get nextElementSibling() {
        const siblings = el.parentNode?.children || [];
        const idx = siblings.indexOf(el);
        return idx >= 0 ? (siblings[idx + 1] || null) : null;
      },
      get previousElementSibling() {
        const siblings = el.parentNode?.children || [];
        const idx = siblings.indexOf(el);
        return idx > 0 ? (siblings[idx - 1] || null) : null;
      },
      get offsetWidth() {
        if (el.classList.contains('tip') && typeof tipWidthResolver === 'function') {
          return tipWidthResolver(el);
        }
        return el._offsetWidth;
      },
      set offsetWidth(v) { el._offsetWidth = v; },
      get textContent() {
        return (el._ownText || '') + el.children.map(c => c.textContent).join('');
      },
      set textContent(v) {
        el.children = [];
        el._ownText = String(v ?? '');
      },
      get innerHTML() { return el._innerHtml; },
      set innerHTML(v) {
        el._innerHtml = String(v ?? '');
        el._ownText = '';
        parseHtmlInto(el, el._innerHtml);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') el.id = val;
        if (key === 'class') el.className = val;
        if (key === 'title') el.title = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'disabled') el.disabled = true;
        if (key === 'checked') el.checked = true;
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          el.dataset[camel] = val;
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className;
        if (key === 'title') return el.title;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        if (k === 'hidden') return el.hidden || attrs.has('hidden');
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (k === 'hidden') el.hidden = false;
      },
      toggleAttribute(k, force) {
        const has = this.hasAttribute(k);
        const want = force === undefined ? !has : Boolean(force);
        if (want) this.setAttribute(k, '');
        else this.removeAttribute(k);
        return want;
      },
      appendChild(child) {
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: el.clientWidth, height: el.clientHeight, right: el.clientWidth, bottom: el.clientHeight };
      },
      getContext() { return fakeCanvasCtx; },
      animate() { return { onfinish: null, oncancel: null }; },
      focus() { shadowRoot.activeElement = el; },
      matches(sel) { return matchesSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelectorAll(sel) {
        const all = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            all.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return all.filter(n => matchesSelector(n, sel));
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter(f => f !== fn));
      },
      dispatchEvent(ev) {
        const event = {
          target: el,
          currentTarget: el,
          detail: 1,
          preventDefault() {},
          stopPropagation() {},
          composedPath() {
            const p = [];
            let cur = el;
            while (cur) { p.push(cur); cur = cur.parentNode; }
            return p;
          },
          ...ev
        };
        let cur = el;
        while (cur) {
          event.currentTarget = cur;
          const handlerProp = cur['on' + event.type];
          if (typeof handlerProp === 'function') handlerProp(event);
          const list = cur._listeners?.get(event.type);
          if (list) {
            for (const fn of [...list]) fn(event);
          }
          if (!event.bubbles) break;
          cur = cur.parentNode;
        }
        return true;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', bubbles: true, detail: 1 });
      },
      _listeners: listeners
    };
    return el;
  }

  const win = {
    devicePixelRatio: 1,
    matchMedia: createMatchMedia,
    requestAnimationFrame,
    cancelAnimationFrame,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); }
  };

  const doc = {
    defaultView: win,
    documentElement: { getAttribute() { return 'dark'; } },
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); }
  };

  const shadowRoot = createEl('shadow-root');
  shadowRoot.activeElement = null;
  const host = createEl('div');
  host.shadowRoot = shadowRoot;
  host.attachShadow = () => shadowRoot;
  host.closest = () => null;

  class MockResizeObserver {
    observe() {}
    disconnect() {}
  }

  const sandbox = {
    console, Math, Date, Number, String, Array, Object, Set, Map, RegExp, Intl, JSON, Error, TypeError, Promise,
    parseInt, parseFloat, isNaN, isFinite, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    window: win,
    document: doc,
    matchMedia: createMatchMedia,
    requestAnimationFrame,
    cancelAnimationFrame,
    ResizeObserver: MockResizeObserver,
    CSS: { escape: s => String(s).replace(/([^\w-])/g, '\\$1') },
    getComputedStyle: () => ({
      color: '#ececef',
      fontFamily: 'system-ui',
      backgroundColor: '#191919',
      getPropertyValue: () => '#191919'
    })
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(BILLING_SRC_PATH, 'utf8');
  const createUsageBillingCenter = vm.runInContext(`${src}; createUsageBillingCenter`, sandbox);

  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const aliceScope = 'acct_a11ce00000000001';
  const fiveEnd = now + 4 * HOUR;
  const fiveStart = fiveEnd - 5 * HOUR;
  const weekEnd = now + 5 * DAY;
  const weekStart = weekEnd - 7 * DAY;

  const snapshot = {
    fetchedAtMs: now - 5 * 60000,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        remainingFraction: 0.88,
        buckets: [
          { windowKey: '5h', remainingFraction: 0.88, resetAtMs: fiveEnd },
          { windowKey: 'weekly', remainingFraction: 0.92, resetAtMs: weekEnd }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        remainingFraction: 0.65,
        buckets: [
          { windowKey: '5h', remainingFraction: 0.65, resetAtMs: now + 3 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.54, resetAtMs: now + 4 * DAY }
        ]
      }
    ]
  };

  const fiveSnapshots = [];
  const fiveResets = [];
  for (let c = 6; c >= 1; c--) {
    const cyEnd = fiveStart - (c - 1) * 5 * HOUR;
    const cyStart = cyEnd - 5 * HOUR;
    fiveSnapshots.push({ ts: cyStart + 30 * 60000, pct: 95 - c * 4, resetAtMs: cyEnd });
    fiveSnapshots.push({ ts: cyEnd - 20 * 60000, pct: 40 + c * 5, resetAtMs: cyEnd });
    fiveResets.push({ resetAtMs: cyEnd, prevPct: 40 + c * 5, nextPct: 100, nextResetAtMs: cyEnd + 5 * HOUR });
  }
  fiveSnapshots.push({ ts: now - 5 * 60000, pct: 88, resetAtMs: fiveEnd });

  const weekSnapshots = [];
  const weekResets = [];
  for (let c = 5; c >= 1; c--) {
    const cyEnd = weekStart - (c - 1) * 7 * DAY;
    const cyStart = cyEnd - 7 * DAY;
    weekSnapshots.push({ ts: cyStart + DAY, pct: 90 - c * 3, resetAtMs: cyEnd });
    weekSnapshots.push({ ts: cyEnd - HOUR, pct: 35 + c * 6, resetAtMs: cyEnd });
    weekResets.push({ resetAtMs: cyEnd, prevPct: 35 + c * 6, nextPct: 100, nextResetAtMs: cyEnd + 7 * DAY });
  }
  weekSnapshots.push({ ts: now - 5 * 60000, pct: 92, resetAtMs: weekEnd });

  const chatTitles = ['Chat-Alpha', 'Chat-Beta', 'Chat-Gamma', 'Chat-Delta', 'Chat-Epsilon', 'Chat-Zeta', 'Chat-Eta'];
  const labels = [
    aliceScope,
    'Model-Short',
    'Model-Very-Long-Enterprise-Flagship-Edition',
    'Model-Medium-Pro',
    'High',
    'shared_gemini_main',
    ...chatTitles,
    'chat'
  ];
  const calls = [];
  for (let sIdx = 0; sIdx < chatTitles.length; sIdx++) {
    const dayOffset = sIdx % 7;
    const ts = now - dayOffset * DAY - sIdx * 180000;
    const modelIdx = dayOffset === 0 ? 2 : (dayOffset === 1 ? 1 : 3);
    calls.push([ts, 0, 6 + sIdx, modelIdx, 4, 5, 1, 50000 * (sIdx + 1), 20000 * (sIdx + 1), 10000 * (sIdx + 1), 0.5 * (sIdx + 1), 0, modelIdx, [2, 1, 0, 1], 140, 13]);
    if (dayOffset === 0) {
      calls.push([ts - 200000, 0, 6 + sIdx, 1, 4, 5, 1, 10000, 5000, 2000, 0.2, 0, 1, [1, 0, 0, 0], 120, 13]);
      calls.push([ts - 400000, 0, 6 + sIdx, 3, 4, 5, 1, 15000, 6000, 3000, 0.3, 0, 3, [1, 1, 0, 0], 130, 13]);
    }
  }

  const quotaLedger = {
    ok: true,
    accountScopeKey: aliceScope,
    windowKey: 'weekly',
    byPool: { shared_gemini_main: { dailyMap: {}, recentSnapshots: [] } },
    rawTimelineByWindow: {
      '5h': { shared_gemini_main: { snapshots: fiveSnapshots, verifiedResets: fiveResets } },
      weekly: { shared_gemini_main: { snapshots: weekSnapshots, verifiedResets: weekResets } }
    }
  };

  const rawPayload = {
    usageBilling: { labels, calls },
    quotaLedger,
    crossSessionInsights: { sessionArchives: chatTitles.map(t => ({ cascadeId: t, title: t })) }
  };

  const storageMap = new Map();
  const deps = {
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({ usageBilling_low: false, usageBilling_full: false }),
    persist: async () => ({ ok: true }),
    storage: {
      getItem: k => storageMap.get(k) ?? null,
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    read: () => ({
      scope: aliceScope,
      snapshot,
      quotaLedger,
      plan: { tierName: 'Google AI Ultra (20x)', actualPricePaid: 249.99, actualPricePaidUSD: 249.99, currency: 'USD' },
      accounts: [{ isActive: true, accountScopeKey: aliceScope, email: 'alice@example.com', quotaSnapshot: snapshot, lastQuotaUpdatedAtMs: snapshot.fetchedAtMs }],
      intervals: [],
      raw: rawPayload
    })
  };

  const api = createUsageBillingCenter(deps);
  const ctrl = api.mount(host);
  const root = shadowRoot.querySelector('.ub');

  return {
    ctrl,
    root,
    win,
    mqlRegistry,
    flushRaf,
    setTipWidthResolver: fn => { tipWidthResolver = fn; }
  };
}

test('R3-07A: positionCompactHeatPop remeasures on content signature change and clamps top/bottom/right bounds in short viewports', () => {
  const h = createCompactPopHarness({ width: 1000, height: 700 });

  h.heatPopDate.textContent = '2026-12-01';
  h.heatPopVal.textContent = '0 Tokens';
  h.heatPopDet.style.display = 'none';
  h.heatPop.offsetWidth = 104;
  h.heatPop.offsetHeight = 42;
  h.ctx.positionCompactHeatPop({ left: 200, top: 300, width: 10, height: 10 });
  const shortTr = parseTranslate3d(h.heatPop.style.transform);
  assert.ok(shortTr);
  assert.equal(shortTr.x, 205);

  const readsAfterFirst = h.getRectReads();
  h.ctx.positionCompactHeatPop({ left: 320, top: 300, width: 10, height: 10 });
  assert.equal(h.getRectReads(), readsAfterFirst);

  h.heatPopDate.textContent = '2026-12-21 Today';
  h.heatPopVal.textContent = '1.85B Tokens · $412.50';
  h.heatPopDet.innerHTML = '<div class="pop-det-col">Prompt: 450M</div><div class="pop-det-col">Output: 200M</div><div class="pop-det-col">Cache: 1.20B</div>';
  h.heatPopDet.style.display = 'flex';
  h.heatPop.offsetWidth = 290;
  h.heatPop.offsetHeight = 114;

  h.ctx.positionCompactHeatPop({ left: 970, top: 300, width: 10, height: 10 });
  const longRightTr = parseTranslate3d(h.heatPop.style.transform);
  assert.ok(longRightTr);
  assert.ok(longRightTr.x + 290 / 2 <= 1000 - 8, `right edge overflow: cx=${longRightTr.x}, w=290`);

  h.win.innerHeight = 180;
  h.win.dispatchEvent({ type: 'resize' });
  h.heatPop.offsetWidth = 260;
  h.heatPop.offsetHeight = 112;

  h.ctx.positionCompactHeatPop({ left: 400, top: 52, width: 10, height: 10 });
  assert.match(h.heatPop.style.transform, /translate\(-50%, 0%\)/);
  const belowTr = parseTranslate3d(h.heatPop.style.transform);
  assert.ok(belowTr.y + 8 >= 8);
  assert.ok(belowTr.y + 8 + 112 <= 180 - 8, `flipped-below bottom overflow: cy=${belowTr.y}`);

  h.ctx.positionCompactHeatPop({ left: 400, top: 112, width: 10, height: 10 });
  assert.match(h.heatPop.style.transform, /translate\(-50%, -100%\)/);
  const aboveTr = parseTranslate3d(h.heatPop.style.transform);
  const visualTop = aboveTr.y - 112 - 6;
  assert.ok(visualTop >= 8, `above-mode visual top must not be negative or clipped: cy=${aboveTr.y}, top=${visualTop}`);

  h.win.innerHeight = 110;
  h.win.dispatchEvent({ type: 'resize' });
  h.ctx.positionCompactHeatPop({ left: 400, top: 96, width: 10, height: 10 });
  const extremeAboveTr = parseTranslate3d(h.heatPop.style.transform);
  assert.ok(extremeAboveTr.y - 112 - 6 >= 8, `extreme short viewport top must stay >= pad: cy=${extremeAboveTr.y}`);
});

test('R3-07B: positionMonthTooltip remeasures when transitioning from narrow empty day to wide detailed day at right edge', () => {
  const h = createMonthTooltipHarness();
  try {
    const mStage = h.get('[data-om-hm-month-stage="pulse"]');
    const svg = h.get('[data-om-hm-pulse-svg="true"]');
    const tip = h.get('[data-om-hm-month-tooltip="true"]');
    assert.ok(mStage && svg && tip);
    mStage._rect = { width: 640, height: 240, left: 0, top: 0, right: 640, bottom: 240 };
    svg._rect = { width: 640, height: 240, left: 0, top: 0, right: 640, bottom: 240 };
    tip._dynamicTip = true;

    svg.fire('pointermove', { clientX: 625, clientY: 120 });
    h.flushRaf();
    const firstMeasures = tip.offsetMeasureCount;
    assert.ok(firstMeasures >= 1);

    svg.fire('pointermove', { clientX: 564, clientY: 220 });
    h.flushRaf();
    assert.ok(tip.offsetMeasureCount > firstMeasures, 'content signature change must re-read offsetWidth/offsetHeight');

    const tr = parseTranslate3d(tip.style.transform);
    assert.ok(tr);
    assert.ok(tr.x >= 6 && tr.x + 304 <= 640 - 6 + 0.5, `month tooltip right edge clipped: x=${tr.x}, w=304`);
    assert.ok(tr.y >= 6 && tr.y + 162 <= 240 - 6 + 0.5, `month tooltip bottom edge clipped: y=${tr.y}, h=162`);
  } finally {
    h.ctrl.destroy();
  }
});

test('R3-08A: local boolean toggles patch DOM in place and preserve all mounted Canvas instances without rebuild', () => {
  const h = createBillingDomHarness();
  try {
    const bhCanvasBefore = h.root.querySelector('.bh-canvas');
    assert.ok(bhCanvasBefore);
    const bhPaintBefore = bhCanvasBefore.pg.perf.paintCount;

    const usedBtn = h.root.querySelector('[data-action="used"]');
    assert.match(usedBtn.textContent, /88%/);
    usedBtn.click();
    assert.equal(h.root.querySelector('.bh-canvas'), bhCanvasBefore, 'clicking used must preserve .bh-canvas node');
    assert.equal(bhCanvasBefore.pg.perf.paintCount, bhPaintBefore, 'clicking used must not repaint .bh-canvas');
    assert.match(h.root.querySelector('[data-action="used"]').textContent, /12%/);
    assert.equal(h.root.querySelector('.card.limits .meter i').style.width, '12%');

    h.root.querySelector('[data-action="schedule:past"]').click();
    const bhCanvasAfterSchedule = h.root.querySelector('.bh-canvas');
    assert.ok(bhCanvasAfterSchedule);
    const bhPaintAfterSchedule = bhCanvasAfterSchedule.pg.perf.paintCount;
    assert.equal(h.root.querySelectorAll('.hist-row').length, 4);
    h.root.querySelector('[data-action="allHistory"]').click();
    assert.equal(h.root.querySelector('.bh-canvas'), bhCanvasAfterSchedule, 'clicking allHistory must preserve .bh-canvas node');
    assert.equal(bhCanvasAfterSchedule.pg.perf.paintCount, bhPaintAfterSchedule);
    assert.ok(h.root.querySelectorAll('.hist-row').length > 4);
    h.root.querySelector('[data-action="allHistory"]').click();
    assert.equal(h.root.querySelector('.bh-canvas'), bhCanvasAfterSchedule);
    assert.equal(h.root.querySelectorAll('.hist-row').length, 4);

    h.root.querySelector('[data-action="tab:analytics"]').click();
    const stCanvas = h.root.querySelector('.st-canvas');
    const toolCanvas = h.root.querySelector('[data-lc-canvas="tools"]');
    const msgCanvas = h.root.querySelector('[data-lc-canvas="messages"]');
    assert.ok(stCanvas && toolCanvas && msgCanvas);
    const initCounts = [stCanvas.pg.perf.paintCount, toolCanvas.pg.perf.paintCount, msgCanvas.pg.perf.paintCount];

    assert.equal(h.root.querySelectorAll('.chat-row').length, 4);
    h.root.querySelector('[data-action="moreChats"]').click();
    assert.equal(h.root.querySelectorAll('.chat-row').length, 7);
    assert.equal(h.root.querySelector('.st-canvas'), stCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="tools"]'), toolCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="messages"]'), msgCanvas);

    assert.equal(h.root.querySelectorAll('[data-col="five"] .cy-row').length, 4);
    h.root.querySelector('[data-action="moreFive"]').click();
    assert.ok(h.root.querySelectorAll('[data-col="five"] .cy-row').length > 4);
    assert.equal(h.root.querySelector('.st-canvas'), stCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="tools"]'), toolCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="messages"]'), msgCanvas);

    assert.equal(h.root.querySelectorAll('[data-col="week"] .cy-row').length, 4);
    h.root.querySelector('[data-action="moreWeek"]').click();
    assert.ok(h.root.querySelectorAll('[data-col="week"] .cy-row').length > 4);
    assert.equal(h.root.querySelector('.st-canvas'), stCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="tools"]'), toolCanvas);
    assert.equal(h.root.querySelector('[data-lc-canvas="messages"]'), msgCanvas);
    assert.deepEqual(
      [stCanvas.pg.perf.paintCount, toolCanvas.pg.perf.paintCount, msgCanvas.pg.perf.paintCount],
      initCounts
    );
  } finally {
    h.ctrl.destroy();
  }
});

test('R3-08B: line chart applyTipFrame remeasures offsetWidth on tipSig change and clamps both left and right edges', () => {
  const h = createBillingDomHarness();
  try {
    h.root.querySelector('[data-action="tab:analytics"]').click();
    const msgCanvas = h.root.querySelector('[data-lc-canvas="messages"]');
    const tip = msgCanvas.parentElement.querySelector('.tip');
    assert.ok(msgCanvas && tip);
    msgCanvas.clientWidth = 300;
    msgCanvas.width = 300;

    let tipMeasures = 0;
    h.setTipWidthResolver(el => {
      tipMeasures += 1;
      const rowCount = el.querySelectorAll('.row').length;
      const textLen = el.textContent.length;
      return (rowCount >= 2 || textLen > 60) ? 240 : 110;
    });

    const xs = msgCanvas.pg.xs;
    assert.ok(xs.length >= 2);
    msgCanvas.onpointermove({ clientX: xs[0] * 300 / msgCanvas.width, clientY: 40 });
    h.flushRaf();
    assert.equal(tip.hidden, false);
    const measuresAfterFirst = tipMeasures;
    assert.ok(measuresAfterFirst >= 1);

    const lastIdx = xs.length - 1;
    msgCanvas.onpointermove({ clientX: xs[lastIdx] * 300 / msgCanvas.width, clientY: 40 });
    h.flushRaf();
    assert.ok(tipMeasures > measuresAfterFirst, 'tipSig change must trigger offsetWidth remeasurement');
    const wideTr = parseTranslate3d(tip.style.transform);
    assert.ok(wideTr);
    assert.ok(wideTr.x >= 0 && wideTr.x <= Math.max(0, 300 - 240), `line tooltip must clamp within [0, cw - tipW]: x=${wideTr.x}`);

    msgCanvas.clientWidth = 180;
    const midIdx = Math.floor(xs.length / 2);
    msgCanvas.onpointermove({ clientX: xs[midIdx] * 180 / msgCanvas.width, clientY: 40 });
    h.flushRaf();
    const narrowTr = parseTranslate3d(tip.style.transform);
    assert.ok(narrowTr);
    assert.equal(narrowTr.x, 0);
  } finally {
    h.ctrl.destroy();
  }
});

test('R3-08C: cross-display devicePixelRatio changes resize and repaint Canvas backing store, and destroy unbinds all MQL listeners', () => {
  const h = createBillingDomHarness();
  try {
    h.root.querySelector('[data-action="tab:analytics"]').click();

    const stCanvas = h.root.querySelector('.st-canvas');
    const toolCanvas = h.root.querySelector('[data-lc-canvas="tools"]');
    const msgCanvas = h.root.querySelector('[data-lc-canvas="messages"]');
    assert.equal(stCanvas.width, 400);
    assert.equal(stCanvas.height, 168);

    const dprMqls = () => h.mqlRegistry.filter(m => m.media.includes('resolution:'));
    assert.equal(dprMqls().length, 1);
    assert.equal(dprMqls()[0].media, '(resolution: 1dppx)');
    assert.equal(dprMqls()[0].listeners.size, 1);

    h.win.devicePixelRatio = 2;
    dprMqls()[0].triggerChange();
    h.flushRaf();

    assert.equal(dprMqls()[0].listeners.size, 0, 'old 1dppx MQL listener must detach after DPR switch');
    assert.equal(dprMqls().length, 2);
    assert.equal(dprMqls()[1].media, '(resolution: 2dppx)');
    assert.equal(dprMqls()[1].listeners.size, 1);
    assert.equal(stCanvas.width, 800);
    assert.equal(stCanvas.height, 336);
    assert.equal(toolCanvas.width, 800);
    assert.equal(msgCanvas.width, 800);

    h.win.devicePixelRatio = 1.5;
    dprMqls()[1].triggerChange();
    h.flushRaf();

    assert.equal(dprMqls()[1].listeners.size, 0);
    assert.equal(dprMqls().length, 3);
    assert.equal(dprMqls()[2].media, '(resolution: 1.5dppx)');
    assert.equal(stCanvas.width, 600);
    assert.equal(stCanvas.height, 252);

    const countBeforeDestroy = stCanvas.pg.perf.paintCount;
    h.ctrl.destroy();
    assert.equal(dprMqls().every(m => m.listeners.size === 0), true, 'destroy() must detach 100% of DPR matchMedia listeners');

    h.win.devicePixelRatio = 3;
    dprMqls()[2].triggerChange();
    h.flushRaf();
    assert.equal(dprMqls().length, 3);
    assert.equal(stCanvas.pg.perf.paintCount, countBeforeDestroy);
  } finally {
    h.ctrl.destroy();
  }
});
