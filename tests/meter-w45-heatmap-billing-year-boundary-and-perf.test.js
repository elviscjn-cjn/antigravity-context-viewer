'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT_DIR = path.resolve(__dirname, '..');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'heatmap.js'), 'utf8');
const BILLING_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
const CHART_PALETTE_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'chart-palette.js'), 'utf8');
const QUOTA_ACTIVITY_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'i18n.js'), 'utf8');

const PANEL_LANGS = (() => {
  const m = I18N_SRC.match(/const PANEL_LANGUAGES = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(m, 'PANEL_LANGUAGES registry must exist in src/renderer/i18n.js');
  const out = [];
  const itemRe = /code:\s*'([^']+)'[\s\S]*?dateLocale:\s*'([^']+)'[\s\S]*?rtl:\s*(true|false)/g;
  let hit;
  while ((hit = itemRe.exec(m[1])) !== null) {
    out.push({ code: hit[1], dateLocale: hit[2], rtl: hit[3] === 'true' });
  }
  return out;
})();
const DATE_LOCALE_BY_LANG = Object.fromEntries(PANEL_LANGS.map(x => [x.code, x.dateLocale]));

const HOUR = 3600000;
const DAY = 24 * HOUR;

function matchesSimple(node, selector) {
  if (!node || !selector || node.nodeType !== 1) return false;
  return String(selector).split(',').some(part => {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    const matchOne = (el, sel) => {
      if (!el || el.nodeType !== 1) return false;
      if (sel === '*') return true;
      const tagM = sel.match(/^([a-zA-Z0-9_-]+)/);
      if (tagM && el.tagName !== tagM[1].toLowerCase()) return false;
      for (const idM of sel.matchAll(/#([\w-]+)/g)) {
        if (el.id !== idM[1]) return false;
      }
      for (const clsM of sel.matchAll(/\.([\w-]+)/g)) {
        if (!el.classList.contains(clsM[1])) return false;
      }
      for (const attrM of sel.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
        const val = el.getAttribute(attrM[1]);
        if (attrM[2] === undefined) {
          if (val == null) return false;
        } else if (val !== attrM[2]) {
          return false;
        }
      }
      return true;
    };
    if (!matchOne(node, tokens[tokens.length - 1])) return false;
    let cur = node.parentNode;
    for (let i = tokens.length - 2; i >= 0; i--) {
      let ok = false;
      while (cur) {
        if (matchOne(cur, tokens[i])) {
          ok = true;
          cur = cur.parentNode;
          break;
        }
        cur = cur.parentNode;
      }
      if (!ok) return false;
    }
    return true;
  });
}

function createProfileHeatmapEnv(options = {}) {
  const {
    initialWidth = 760,
    initialHeight = 260,
    nowMs = null,
    data = {},
    opts = {}
  } = options;

  let currentNowMs = nowMs ?? new Date(2026, 11, 26, 11, 0, 0).getTime();
  const RealDate = Date;
  class ClockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(currentNowMs);
      else super(...args);
    }
    static now() { return currentNowMs; }
    static UTC(...args) { return RealDate.UTC(...args); }
    static parse(s) { return RealDate.parse(s); }
  }

  const docListeners = {};
  const winListeners = {};
  const store = new Map();
  const resizeObservers = [];
  let rafSeq = 0;
  const rafQueue = new Map();

  class TrackedElement {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toLowerCase();
      this.attrs = {};
      this.dataset = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.listeners = {};
      this.addListenerCount = 0;
      this.replaceChildrenCount = 0;
      this.rectCallCount = 0;
      this._rect = { width: initialWidth, height: initialHeight, left: 0, top: 0, right: initialWidth, bottom: initialHeight };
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
        toggle: (c, force) => {
          const has = this.classList.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(c);
          else this.classList.remove(c);
          return next;
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get childElementCount() { return this.children.length; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc || cur === doc.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
      if (k === 'hidden') this.hidden = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      if (k === 'hidden') return this.hidden ? '' : (k in this.attrs ? this.attrs[k] : null);
      return k in this.attrs ? this.attrs[k] : null;
    }
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(n) {
      if (n.tagName === 'fragment') {
        for (const c of n.children.slice()) this.appendChild(c);
      } else {
        this.children.push(n);
        n.parentNode = this;
      }
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) {
      this.replaceChildrenCount += 1;
      for (const old of this.children) old.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    addEventListener(k, fn) {
      this.addListenerCount += 1;
      (this.listeners[k] ||= []).push(fn);
    }
    removeEventListener(k, fn) {
      this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn);
    }
    dispatchBubbling(type, extra = {}) {
      const ev = { type, target: this, stopPropagation() { this._stopped = true; }, preventDefault() {}, ...extra };
      let cur = this;
      while (cur && !ev._stopped) {
        ev.currentTarget = cur;
        for (const fn of (cur.listeners?.[type] || []).slice()) fn(ev);
        cur = cur.parentNode;
      }
      return ev;
    }
    click() {
      if (!this.disabled) this.dispatchBubbling('click');
    }
    focus() { doc.activeElement = this; this.dispatchBubbling('focusin'); }
    getBoundingClientRect() {
      this.rectCallCount += 1;
      return { ...this._rect };
    }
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
      while (cur && cur.nodeType === 1) {
        if (matchesSimple(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = node => {
        for (const c of node.children || []) {
          if (matchesSimple(c, selector)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const requestAnimationFrame = cb => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = id => { rafQueue.delete(id); };
  const flushRaf = () => {
    const items = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of items) cb(16);
    return items.length;
  };

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) { this.observed.push(target); }
    unobserve(target) { this.observed = this.observed.filter(t => t !== target); }
    disconnect() { this.disconnected = true; this.observed = []; }
    trigger(width, height = initialHeight) {
      if (this.disconnected) return;
      for (const target of this.observed) {
        target._rect = { width, height, left: 0, top: 0, right: width, bottom: height };
      }
      this.cb([{ target: this.observed[0], contentRect: { width, height } }]);
    }
  }

  const winObj = {
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame,
    cancelAnimationFrame,
    ResizeObserver: MockResizeObserver,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: winObj,
    createElement: tag => new TrackedElement(tag),
    createElementNS: (_, tag) => new TrackedElement(tag),
    createTextNode: v => Object.assign(new TrackedElement('text'), { textContent: v }),
    createDocumentFragment: () => new TrackedElement('fragment'),
    head: null,
    body: null,
    activeElement: null,
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (docListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  doc.head = new TrackedElement('head');
  doc.body = new TrackedElement('body');
  const mount = new TrackedElement('main');
  doc.body.appendChild(mount);

  const ctx = {
    console, Math, Date: ClockDate, Number, String, Array, Object, Set, Map, WeakMap, RegExp, Intl, JSON, Error, TypeError, Symbol,
    parseInt, parseFloat, isNaN, isFinite, setTimeout, clearTimeout,
    requestAnimationFrame,
    cancelAnimationFrame,
    ResizeObserver: MockResizeObserver,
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
    __AG_NORMALIZE_PANEL_LANG__: l => l || 'en',
    __AG_GET_PANEL_DATE_LOCALE__: l => DATE_LOCALE_BY_LANG[l] || 'en-US',
    __AG_T_FOR_LANG__: (_, k) => k
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CHART_PALETTE_SRC, ctx);
  vm.runInContext(HEATMAP_SRC.slice(HEATMAP_SRC.indexOf('const OM_PROFILE_HM_STYLE_ID')), ctx);
  vm.runInContext(QUOTA_ACTIVITY_SRC, ctx);

  const ctrl = ctx.renderProfileHeatmapInto(mount, data, { lang: 'en', ...opts });

  return {
    ctx,
    ctrl,
    doc,
    win: winObj,
    mount,
    wrap: () => mount.querySelector('[data-om-profile-heatmap="true"]'),
    get: sel => mount.querySelector(sel),
    all: sel => mount.querySelectorAll(sel),
    setClockMs: ms => { currentNowMs = ms; },
    flushRaf,
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null
  };
}

function createCompactHeatmapEnv(options = {}) {
  const {
    todayDate = new Date(2026, 11, 31),
    winStartDate = new Date(2025, 11, 29),
    totalDays = 371,
    dailyMap = {},
    entries = null,
    lang = 'en'
  } = options;

  let curToday = todayDate;
  let curWinStart = winStartDate;
  let curTotalDays = totalDays;
  const docListeners = {};
  const winListeners = {};
  const resizeObservers = [];

  class CompactEl {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toLowerCase();
      this.attrs = {};
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.children = [];
      this.parentNode = null;
      this.listeners = {};
      this.addListenerCount = 0;
      this.rectCallCount = 0;
      this.offsetWidth = 170;
      this.offsetHeight = 56;
      this._rect = { left: 20, top: 40, width: 720, height: 120 };
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        contains: c => String(this.className || '').split(/\s+/).includes(c)
      };
    }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get childElementCount() { return this.children.length; }
    get isConnected() { return true; }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
      if (k === 'hidden') this.hidden = true;
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      if (k === 'hidden') return this.hidden ? '' : (k in this.attrs ? this.attrs[k] : null);
      return k in this.attrs ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; if (k === 'hidden') this.hidden = false; }
    appendChild(n) { this.children.push(n); n.parentNode = this; return n; }
    replaceChildren(...nodes) {
      for (const old of this.children) old.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(k, fn) {
      this.addListenerCount += 1;
      (this.listeners[k] ||= []).push(fn);
    }
    removeEventListener(k, fn) {
      this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn);
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimple(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    dispatchBubbling(type, extra = {}) {
      const ev = { type, target: this, stopPropagation() { this._stopped = true; }, preventDefault() {}, ...extra };
      let cur = this;
      while (cur && !ev._stopped) {
        ev.currentTarget = cur;
        for (const fn of (cur.listeners?.[type] || []).slice()) fn(ev);
        cur = cur.parentNode;
      }
      return ev;
    }
    getBoundingClientRect() {
      this.rectCallCount += 1;
      return { ...this._rect };
    }
  }

  class MockRO {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      resizeObservers.push(this);
    }
    observe(target) { this.observed.push(target); }
    unobserve(target) { this.observed = this.observed.filter(t => t !== target); }
    disconnect() { this.observed = []; }
    trigger(width, height = 120) {
      for (const target of this.observed) {
        target._rect = { left: 20, top: 40, width, height };
      }
      this.cb(this.observed.map(target => ({ target, contentRect: { width, height } })));
    }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    createElement: tag => new CompactEl(tag),
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (docListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  const winObj = {
    innerWidth: 1280,
    innerHeight: 800,
    ResizeObserver: MockRO,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };

  const scrollBox = new CompactEl('div');
  scrollBox.id = 'h-scroll-box';
  const colsBox = new CompactEl('div');
  colsBox.id = 'h-grid-cols';
  const monthsBox = new CompactEl('div');
  monthsBox.id = 'h-months';
  scrollBox.appendChild(colsBox);
  scrollBox.appendChild(monthsBox);

  const heatPop = new CompactEl('div');
  const heatPopDate = new CompactEl('div');
  const heatPopVal = new CompactEl('div');
  const heatPopDet = new CompactEl('div');
  heatPop.appendChild(heatPopDate);
  heatPop.appendChild(heatPopVal);
  heatPop.appendChild(heatPopDet);

  const legends = Array.from({ length: 5 }, (_, i) => {
    const sw = new CompactEl('span');
    sw.id = `heat-leg-${i}`;
    return sw;
  });
  const byId = {
    'h-scroll-box': scrollBox,
    'h-grid-cols': colsBox,
    'h-months': monthsBox
  };
  legends.forEach((sw, i) => { byId[`heat-leg-${i}`] = sw; });

  const pad2 = n => String(n).padStart(2, '0');
  const formatLocalYmd = dt => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  const addDays = (dt, delta) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta);

  let summaryCalls = 0;
  let hidePopoverCalls = 0;
  let selectedDays = [];
  const compactSlice = HEATMAP_SRC.slice(0, HEATMAP_SRC.indexOf('function renderHeatmapWeekly()'));
  const thresholdHelpersStart = HEATMAP_SRC.indexOf('function omHmDefaultThresholdsM()');
  const thresholdHelpersEnd = HEATMAP_SRC.indexOf('const OM_PROFILE_HM_I18N');
  const thresholdHelpers = HEATMAP_SRC.slice(thresholdHelpersStart, thresholdHelpersEnd);

  const ctx = {
    console, Math, Date, Number, String, Array, Object, WeakMap, Map, Set, RegExp, Intl, JSON, isFinite,
    window: winObj,
    document: doc,
    ResizeObserver: MockRO,
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    ANTIGRAVITY_TOKEN_DATA: {
      dailyMap,
      entries,
      planStatus: { planName: 'Pro' },
      customPlanSettings: { actualPricePaid: 19.99, currency: 'USD' }
    },
    activeCostModel: 'gemini-3.1-pro',
    activeCostMode: 'standard',
    activeTokenSource: 'all',
    activeTokenAccountFilter: 'all',
    currentPanelLanguage: lang,
    customColors: {},
    state: { csiSelectedDate: null, currency: 'USD' },
    el: id => byId[id] || null,
    getEffectiveHeatmapScale: () => ['#1f1f24', '#2a4b7c', '#3b6cb7', '#4f8ef7', '#79b2ff'],
    getPanelDateLocale: l => DATE_LOCALE_BY_LANG[l] || 'en-US',
    isolateRtlNumericSegments: s => s,
    computeTimelineWindow: () => ({
      firstStr: formatLocalYmd(curWinStart),
      winStart: curWinStart,
      winEnd: addDays(curWinStart, curTotalDays - 1),
      today: curToday,
      totalDays: curTotalDays
    }),
    addDays,
    formatLocalYmd,
    getDailyModelCost: rec => ({ costUSD: Number(rec?.costUSD || 0) }),
    formatUsdMetricDisplay: v => `$${Number(v || 0).toFixed(2)}`,
    fmtYi: v => `${Math.round(Number(v || 0))}`,
    getLvl: v => (v > 0 ? 2 : 0),
    t: k => k,
    hidePopover: () => { hidePopoverCalls += 1; heatPop.hidden = true; },
    handleHeatmapDaySelected: k => { selectedDays.push(k); },
    updateSummaryBar: () => { summaryCalls += 1; }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(thresholdHelpers + '\n' + compactSlice, ctx);

  return {
    ctx,
    doc,
    win: winObj,
    scrollBox,
    colsBox,
    monthsBox,
    heatPop,
    heatPopDate,
    heatPopVal,
    getSummaryCalls: () => summaryCalls,
    getHidePopoverCalls: () => hidePopoverCalls,
    getSelectedDays: () => selectedDays,
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null,
    setWindow: ({ todayDate: td, winStartDate: ws, totalDays: days }) => {
      if (td) curToday = td;
      if (ws) curWinStart = ws;
      if (days) curTotalDays = days;
    }
  };
}

function createBillingCenterEnv() {
  const winListeners = {};
  const docListeners = {};
  const resizeObservers = [];
  let rafSeq = 0;
  const rafQueue = new Map();

  function parseTagAttrs(tagStr) {
    const attrs = {};
    const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(tagStr)) !== null) {
      const v = m[2] ?? m[3] ?? m[4] ?? '';
      attrs[m[1]] = v.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
    }
    return attrs;
  }

  function makeCanvasCtx() {
    return {
      fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, font: '',
      textAlign: '', textBaseline: '', lineJoin: '', lineCap: '',
      save() {}, restore() {}, clearRect() {}, fillRect() {}, beginPath() {},
      rect() {}, roundRect() {}, clip() {}, fill() {}, stroke() {},
      moveTo() {}, lineTo() {}, arc() {}, fillText() {}, setLineDash() {}
    };
  }

  const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'path', 'circle', 'rect', 'line']);

  function parseInto(container, html, ownerDoc) {
    const cleaned = String(html ?? '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    const stack = [container];
    const tokenRe = /<(\/)?([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(cleaned)) !== null) {
      const top = stack[stack.length - 1];
      if (m[4] !== undefined) {
        top._text += m[4].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
      } else if (m[1]) {
        const closeTag = m[2].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName === closeTag) { stack.length = i; break; }
        }
      } else {
        const tag = m[2].toLowerCase();
        const attrRaw = m[3] || '';
        const selfClose = /\/\s*$/.test(attrRaw) || VOID_TAGS.has(tag);
        const cleanAttrs = attrRaw.replace(/\/\s*$/, '').trim();
        const node = new MockNode(tag, ownerDoc);
        if (cleanAttrs) {
          for (const [k, v] of Object.entries(parseTagAttrs(cleanAttrs))) node.setAttribute(k, v);
        }
        top.appendChild(node);
        if (!selfClose) stack.push(node);
      }
    }
  }

  class MockNode {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toLowerCase();
      this.ownerDocument = ownerDoc;
      this.attrs = {};
      this.dataset = {};
      this.children = [];
      this.parentNode = null;
      this.shadowRoot = null;
      this.listeners = {};
      this._text = '';
      this._clientWidth = this.tagName === 'canvas' ? 420 : 800;
      this._clientHeight = this.tagName === 'canvas' ? 168 : 600;
      this.scrollHeight = 1600;
      this.scrollWidth = 800;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.width = 0;
      this.height = 0;
      this.offsetWidth = 140;
      this.offsetLeft = 0;
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this._ctx = null;
      this.innerHtmlWrites = 0;
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const set = new Set(String(this.attrs.class || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => c && set.add(c));
          this.attrs.class = [...set].join(' ');
        },
        remove: (...cs) => {
          const set = new Set(String(this.attrs.class || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => set.delete(c));
          this.attrs.class = [...set].join(' ');
        },
        toggle: (c, force) => {
          const has = this.classList.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(c);
          else this.classList.remove(c);
          return next;
        },
        contains: c => String(this.attrs.class || '').split(/\s+/).includes(c)
      };
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get className() { return this.attrs.class || ''; }
    set className(v) { this.attrs.class = String(v); }
    get clientWidth() { return this._clientWidth; }
    set clientWidth(v) { this._clientWidth = v; }
    get clientHeight() { return this._clientHeight; }
    set clientHeight(v) { this._clientHeight = v; }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx > 0 ? this.parentNode.children[idx - 1] : null;
    }
    get isConnected() {
      let cur = this;
      const seen = new Set();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        if (cur === doc || cur === doc.body || cur === doc.documentElement) return true;
        if (cur.parentNode) cur = cur.parentNode;
        else if (cur.host) cur = cur.host;
        else return false;
      }
      return false;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._rawHtml || ''; }
    set innerHTML(html) {
      this.innerHtmlWrites += 1;
      this._rawHtml = String(html ?? '');
      this.children = [];
      this._text = '';
      parseInto(this, this._rawHtml, this.ownerDocument);
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs[k] = val;
      if (k === 'hidden') this.hidden = true;
      if (k === 'disabled') this.disabled = true;
      if (k === 'checked') this.checked = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      if (k === 'hidden') return this.hidden ? '' : (k in this.attrs ? this.attrs[k] : null);
      return k in this.attrs ? this.attrs[k] : null;
    }
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
    }
    toggleAttribute(k, force) {
      const has = this.getAttribute(k) != null;
      const next = force === undefined ? !has : Boolean(force);
      if (next) this.setAttribute(k, '');
      else this.removeAttribute(k);
      return next;
    }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    attachShadow() {
      const sr = new MockShadowRoot(this, this.ownerDocument);
      this.shadowRoot = sr;
      return sr;
    }
    getContext() { if (!this._ctx) this._ctx = makeCanvasCtx(); return this._ctx; }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this._clientWidth, height: this._clientHeight, right: this._clientWidth, bottom: this._clientHeight };
    }
    animate() { return { onfinish: null, oncancel: null }; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    matches(sel) { return matchesSimple(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimple(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.children) {
          if (matchesSimple(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    focus() { this.ownerDocument.activeElement = this; }
    blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
    click() {
      if (this.disabled) return;
      let cur = this;
      const ev = { target: this, currentTarget: this, detail: 1, preventDefault() {}, stopPropagation() {} };
      while (cur) {
        for (const fn of (cur.listeners?.click || []).slice()) fn({ ...ev, currentTarget: cur });
        cur = cur.parentNode;
      }
    }
  }

  class MockShadowRoot {
    constructor(host, ownerDoc) {
      this.nodeType = 11;
      this.host = host;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.activeElement = null;
    }
    get innerHTML() { return this._rawHtml || ''; }
    set innerHTML(html) {
      this._rawHtml = String(html ?? '');
      this.children = [];
      parseInto(this, this._rawHtml, this.ownerDocument);
    }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.children) {
          if (matchesSimple(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: null,
    createElement: tag => new MockNode(tag, doc),
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (docListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  doc.documentElement = new MockNode('html', doc);
  doc.documentElement.parentNode = doc;
  doc.body = new MockNode('body', doc);
  doc.documentElement.appendChild(doc.body);

  const requestAnimationFrame = cb => { const id = ++rafSeq; rafQueue.set(id, cb); return id; };
  const cancelAnimationFrame = id => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  };
  const getComputedStyle = () => ({
    color: 'rgb(236, 236, 239)',
    fontFamily: 'system-ui',
    backgroundColor: 'rgb(25, 25, 25)',
    getPropertyValue: () => ''
  });
  class MockRO {
    constructor(cb) { this.cb = cb; this.observed = []; resizeObservers.push(this); }
    observe(t) { this.observed.push(t); }
    disconnect() { this.observed = []; }
    trigger() { this.cb([]); }
  }
  const win = {
    devicePixelRatio: 1,
    document: doc,
    getComputedStyle,
    requestAnimationFrame,
    cancelAnimationFrame,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  doc.defaultView = win;

  const sandbox = {
    console, Math, Date, Number, String, Array, Object, Map, Set, RegExp, Intl, JSON, Promise, Error, TypeError,
    parseInt, parseFloat, isNaN, isFinite,
    CSS: { escape: s => String(s) },
    window: win,
    document: doc,
    getComputedStyle,
    requestAnimationFrame,
    cancelAnimationFrame,
    matchMedia: win.matchMedia,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    ResizeObserver: MockRO
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const createUsageBillingCenter = vm.runInContext(`${BILLING_SRC}\n;createUsageBillingCenter;`, sandbox);

  return {
    createUsageBillingCenter,
    doc,
    win,
    flushRaf,
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null
  };
}

test('W45-1: cross-year 2026-12-26..2027-01-04 calendar bucketing, natural year 53-week grid, future masking and midnight rollover auto-invalidation', () => {
  const entries = [
    { ts: new Date(2026, 11, 26, 10, 0).getTime(), tokens: 12000000, costUSD: 0.8, model: 'Gemini 3.1 Pro' },
    { ts: new Date(2026, 11, 31, 23, 55).getTime(), tokens: 24000000, costUSD: 1.6, model: 'Gemini 3.1 Pro' },
    { ts: new Date(2027, 0, 1, 0, 5).getTime(), tokens: 18000000, costUSD: 1.2, model: 'Gemini 3.1 Pro' },
    { ts: new Date(2027, 0, 4, 9, 0).getTime(), tokens: 9000000, costUSD: 0.6, model: 'Gemini 3.1 Pro' }
  ];
  const data = { firstUseDate: '2026-01-01', entries };

  const h = createProfileHeatmapEnv({
    nowMs: new Date(2026, 11, 31, 23, 59, 50).getTime(),
    data,
    opts: {
      firstUseDate: '2026-01-01',
      range: 'day',
      rollingWeeks: 53,
      subviews: { day: 'daily_classic' }
    }
  });

  const cellsBefore = h.all('[data-om-hm-cell="true"]');
  assert.equal(cellsBefore.length, 371);
  const cDec31 = h.get('[data-om-hm-cell="true"][data-date="2026-12-31"]');
  assert.ok(cDec31);
  assert.equal(cDec31.classList.contains('is-today'), true);
  assert.equal(cDec31.classList.contains('is-future'), false);
  assert.equal(cDec31.getAttribute('data-tokens'), '24000000');

  const rendersBeforeMidnight = h.wrap().replaceChildrenCount;
  h.ctrl.update(data);
  assert.equal(h.wrap().replaceChildrenCount, rendersBeforeMidnight);

  h.setClockMs(new Date(2027, 0, 1, 0, 0, 10).getTime());
  h.ctrl.update(data);
  assert.equal(h.wrap().replaceChildrenCount, rendersBeforeMidnight + 1);
  const cDec31After = h.get('[data-om-hm-cell="true"][data-date="2026-12-31"]');
  const cJan01After = h.get('[data-om-hm-cell="true"][data-date="2027-01-01"]');
  assert.ok(cDec31After && cJan01After);
  assert.equal(cDec31After.classList.contains('is-today'), false);
  assert.equal(cJan01After.classList.contains('is-today'), true);
  assert.equal(cJan01After.classList.contains('is-future'), false);
  assert.equal(cJan01After.getAttribute('data-tokens'), '18000000');

  h.ctrl.setCalendarYear(2026);
  const y2026Cells = h.all('[data-om-hm-cell="true"]');
  assert.equal(y2026Cells.length, 371);
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2025-12-31"]').getAttribute('data-outside-year'), 'true');
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2026-01-01"]').getAttribute('data-outside-year'), null);
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2026-12-31"]').getAttribute('data-tokens'), '24000000');
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-01"]').getAttribute('data-outside-year'), 'true');
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-01"]').getAttribute('data-tokens'), '0');
  const firstMonth2026 = h.all('.om-hm-month-item')[0];
  assert.equal(firstMonth2026.textContent, 'Jan');

  h.ctrl.setCalendarYear(2027);
  assert.equal(h.all('[data-om-hm-cell="true"]').length, 371);
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2026-12-31"]').getAttribute('data-outside-year'), 'true');
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-01"]').getAttribute('data-tokens'), '18000000');
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-01"]').classList.contains('is-today'), true);
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-02"]').classList.contains('is-future'), true);
  assert.equal(h.get('[data-om-hm-cell="true"][data-date="2027-01-04"]').classList.contains('is-future'), true);
  h.ctrl.destroy();
});

test('W45-2: all 32 panel languages prevent month header overlap across tight cross-year partial leading months', () => {
  assert.equal(PANEL_LANGS.length, 32);

  const scenarios = [
    { name: 'dec26-col0-jan-col1', firstUseDate: '2026-12-26', todayStr: '2026-12-26', rollingWeeks: 52 },
    { name: 'dec18-col0-jan-col2', firstUseDate: '2025-12-18', todayStr: '2026-12-17', rollingWeeks: 52 },
    { name: 'rolling53-dec31', firstUseDate: '2025-01-01', todayStr: '2026-12-31', rollingWeeks: 53 }
  ];

  for (const sc of scenarios) {
    const h = createProfileHeatmapEnv({
      data: {
        firstUseDate: sc.firstUseDate,
        todayStr: sc.todayStr,
        dailyMap: { [sc.todayStr]: { total: 15000000, costUSD: 1.0 } }
      },
      opts: {
        firstUseDate: sc.firstUseDate,
        todayStr: sc.todayStr,
        range: 'day',
        rollingWeeks: sc.rollingWeeks,
        subviews: { day: 'daily_classic' }
      }
    });
    const totalPx = sc.rollingWeeks * 14;
    for (const langInfo of PANEL_LANGS) {
      h.ctrl.setLang(langInfo.code);
      const items = h.all('.om-hm-month-item');
      assert.ok(items.length >= 6, `${sc.name} ${langInfo.code} must render visible month markers`);
      if (sc.name === 'dec26-col0-jan-col1' || sc.name === 'dec18-col0-jan-col2') {
        const firstCol = Number(items[0].getAttribute('data-month-col'));
        assert.ok(firstCol >= 1, `${sc.name} ${langInfo.code} must suppress colliding partial leading month at col 0`);
      }
      for (let i = 0; i < items.length; i++) {
        const left = parseInt(items[i].style.left, 10);
        const width = Number(items[i].getAttribute('data-est-width'));
        assert.ok(left + width <= totalPx + 2, `${sc.name} ${langInfo.code} label overflow right: ${left}+${width} > ${totalPx}`);
        if (i > 0) {
          const prevLeft = parseInt(items[i - 1].style.left, 10);
          const prevWidth = Number(items[i - 1].getAttribute('data-est-width'));
          const prevCol = Number(items[i - 1].getAttribute('data-month-col'));
          const curCol = Number(items[i].getAttribute('data-month-col'));
          assert.ok(curCol - prevCol >= 3, `${sc.name} ${langInfo.code} col gap < 3: ${prevCol} -> ${curCol}`);
          assert.ok(left >= prevLeft + prevWidth + 6, `${sc.name} ${langInfo.code} pixel collision: ${prevLeft}+${prevWidth} vs ${left}`);
        }
      }
    }
    h.ctrl.destroy();
  }

  const hD1 = createProfileHeatmapEnv({
    initialWidth: 420,
    data: {
      firstUseDate: '2026-01-01',
      todayStr: '2027-01-03',
      dailyMap: { '2026-12-31': { total: 20000000 }, '2027-01-03': { total: 15000000 } }
    },
    opts: {
      firstUseDate: '2026-01-01',
      todayStr: '2027-01-03',
      range: 'day',
      subviews: { day: 'daily_1' }
    }
  });
  for (const langInfo of PANEL_LANGS) {
    hD1.ctrl.setLang(langInfo.code);
    const tagged = hD1.all('.om-v-d1-month-cell').filter(n => n.textContent.trim().length > 0);
    assert.ok(tagged.length >= 2, `daily_1 ${langInfo.code} should render non-empty month labels`);
    const pitch = Math.max(12, Math.floor((420 - 52) / 19));
    for (let i = 1; i < tagged.length; i++) {
      const prevCol = Number(tagged[i - 1].getAttribute('data-month-col'));
      const curCol = Number(tagged[i].getAttribute('data-month-col'));
      const prevW = Number(tagged[i - 1].getAttribute('data-est-width'));
      assert.ok((curCol - prevCol) * pitch >= prevW + 6, `daily_1 ${langInfo.code} collision between col ${prevCol} and ${curCol}`);
    }
  }
  hD1.ctrl.destroy();

  const compact = createCompactHeatmapEnv({
    todayDate: new Date(2026, 11, 26),
    winStartDate: new Date(2026, 11, 26),
    totalDays: 371,
    dailyMap: { '2026-12-26': { total: 12000000, costUSD: 0.7 } }
  });
  for (const langInfo of PANEL_LANGS) {
    compact.ctx.currentPanelLanguage = langInfo.code;
    compact.ctx.renderHeatmapGrid(true);
    const items = compact.monthsBox.children;
    assert.ok(items.length >= 6, `compact ${langInfo.code} must render month items`);
    assert.ok(Number(items[0].getAttribute('data-month-col')) >= 1, `compact ${langInfo.code} must hide col 0 colliding partial Dec`);
    for (let i = 1; i < items.length; i++) {
      const prevLeft = parseInt(items[i - 1].style.left, 10);
      const prevW = Number(items[i - 1].getAttribute('data-est-width'));
      const curLeft = parseInt(items[i].style.left, 10);
      const prevCol = Number(items[i - 1].getAttribute('data-month-col'));
      const curCol = Number(items[i].getAttribute('data-month-col'));
      assert.ok(curCol - prevCol >= 3, `compact ${langInfo.code} col gap < 3`);
      assert.ok(curLeft >= prevLeft + prevW + 6, `compact ${langInfo.code} pixel overlap`);
    }
  }
});

test('W45-3: heatmap 20,000 entries O(1) short-circuit < 1.5ms, zero per-cell listeners, single reused tooltip with zero reflow, hidden 0x0 skip and exact invalidation', () => {
  const baseTs = new Date(2026, 11, 26, 12, 0).getTime();
  const entries = Array.from({ length: 20000 }, (_, i) => ({
    ts: baseTs - (i % 360) * DAY - (i % 20) * 60000,
    tokens: 50000 + (i % 997) * 50,
    costUSD: 0.015,
    model: i % 2 === 0 ? 'Gemini 3.1 Pro' : 'Claude Sonnet'
  }));
  const makeData = () => ({ firstUseDate: '2026-01-01', todayStr: '2026-12-26', entries });

  const h = createProfileHeatmapEnv({
    data: makeData(),
    opts: {
      firstUseDate: '2026-01-01',
      todayStr: '2026-12-26',
      range: 'day',
      rollingWeeks: 53,
      subviews: { day: 'daily_classic' }
    }
  });

  const cells = h.all('[data-om-hm-cell="true"]');
  assert.equal(cells.length, 371);
  const totalPerCellListeners = cells.reduce((sum, c) => sum + c.addListenerCount, 0);
  assert.equal(totalPerCellListeners, 0);

  const colsBox = h.get('[data-om-hm-grid="true"]');
  assert.ok(colsBox.addListenerCount >= 4);
  const tips = h.all('[data-om-hm-tooltip="true"]');
  assert.equal(tips.length, 1);
  const singleTip = tips[0];
  assert.equal(singleTip.hidden, true);

  for (let i = 0; i < 30; i++) {
    cells[i * 10].dispatchBubbling('mouseover');
  }
  const perCellRectReads = cells.reduce((sum, c) => sum + c.rectCallCount, 0);
  assert.equal(perCellRectReads, 0);
  assert.equal(singleTip.hidden, false);
  assert.match(singleTip.style.transform, /^translate3d\(\d+px, \d+px, 0\)$/);
  assert.equal(h.all('[data-om-hm-tooltip="true"]').length, 1);

  const todayCell = h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]');
  todayCell.click();
  const detailNode = h.get('[data-om-hm-day-detail="true"]');
  assert.ok(detailNode);

  const wrap = h.wrap();
  const repBefore = wrap.replaceChildrenCount;
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    h.ctrl.update(makeData());
  }
  const avgMs = (performance.now() - t0) / 20;
  assert.ok(avgMs < 1.5, `profile heatmap 20k steady poll avg ${avgMs.toFixed(3)}ms must be < 1.5ms`);
  assert.equal(wrap.replaceChildrenCount, repBefore);
  assert.strictEqual(h.get('[data-om-hm-day-detail="true"]'), detailNode);
  assert.strictEqual(h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]'), todayCell);

  const prevTok = Number(todayCell.getAttribute('data-tokens'));
  entries.push({ ts: baseTs, tokens: 5000000, costUSD: 0.4, model: 'Gemini 3.1 Pro' });
  h.ctrl.update(makeData());
  assert.equal(wrap.replaceChildrenCount, repBefore + 1);
  assert.equal(Number(h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]').getAttribute('data-tokens')), prevTok + 5000000);

  const repAfterAdd = wrap.replaceChildrenCount;
  h.ctrl.setLang('ja');
  assert.equal(wrap.replaceChildrenCount, repAfterAdd + 1);

  h.ctrl.setCurrency('EUR', 0.92);
  assert.equal(wrap.replaceChildrenCount, repAfterAdd + 2);
  assert.ok(h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]').title.includes('€'));

  h.ctrl.setModelFilter('Claude Sonnet');
  assert.equal(wrap.replaceChildrenCount, repAfterAdd + 3);
  const filteredTok = Number(h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]').getAttribute('data-tokens'));
  assert.ok(filteredTok < prevTok + 5000000);

  h.ctrl.setCalendarYear(2026);
  assert.equal(wrap.replaceChildrenCount, repAfterAdd + 4);

  const repBeforeHide = wrap.replaceChildrenCount;
  wrap._rect = { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  entries.push({ ts: baseTs, tokens: 3000000, costUSD: 0.2, model: 'Claude Sonnet' });
  h.ctrl.update(makeData());
  assert.equal(wrap.replaceChildrenCount, repBeforeHide);

  wrap._rect = { width: 760, height: 260, left: 0, top: 0, right: 760, bottom: 260 };
  const ro = h.getResizeObserver();
  ro.trigger(760, 260);
  h.flushRaf();
  assert.equal(wrap.replaceChildrenCount, repBeforeHide + 1);
  assert.equal(Number(h.get('[data-om-hm-cell="true"][data-date="2026-12-26"]').getAttribute('data-tokens')), filteredTok + 3000000);
  h.ctrl.destroy();

  const compactDailyMap = {};
  for (let i = 0; i < 365; i++) {
    const d = new Date(2026, 0, 1 + i);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    compactDailyMap[k] = { total: 500000 + i * 1000, input: 200000, cache: 200000, output: 100000, costUSD: 0.1 };
  }
  const compact = createCompactHeatmapEnv({
    todayDate: new Date(2026, 11, 26),
    winStartDate: new Date(2025, 11, 21),
    totalDays: 371,
    dailyMap: compactDailyMap,
    entries
  });
  compact.ctx.renderHeatmapGrid(true);
  const compactCells = compact.colsBox.children.flatMap(col => col.children);
  assert.equal(compactCells.length, 371);
  assert.equal(compactCells.reduce((s, c) => s + c.addListenerCount, 0), 0);
  assert.ok(compact.colsBox.addListenerCount >= 4);

  compact.colsBox.children[0].children[0]._rect = { left: 20, top: 40, width: 10, height: 10 };
  compact.colsBox.children[1].children[0]._rect = { left: 33, top: 40, width: 10, height: 10 };
  compact.colsBox.children[0].children[1]._rect = { left: 20, top: 53, width: 10, height: 10 };
  compact.colsBox.dispatchBubbling('pointerenter');
  const rectReadsBeforeHover = compactCells.reduce((s, c) => s + c.rectCallCount, 0);
  for (let i = 0; i < 30; i++) {
    compactCells[i * 10].dispatchBubbling('mouseover');
  }
  assert.equal(compactCells.reduce((s, c) => s + c.rectCallCount, 0), rectReadsBeforeHover);
  assert.equal(compact.heatPop.hidden, false);

  const sumBefore = compact.getSummaryCalls();
  const ct0 = performance.now();
  for (let i = 0; i < 20; i++) {
    compact.ctx.renderHeatmapGrid(false);
  }
  const cAvgMs = (performance.now() - ct0) / 20;
  assert.ok(cAvgMs < 1.5, `compact heatmap steady poll avg ${cAvgMs.toFixed(3)}ms must be < 1.5ms`);
  assert.equal(compact.getSummaryCalls(), sumBefore);

  compact.colsBox._rect = { left: 0, top: 0, width: 0, height: 0 };
  compact.ctx.currentPanelLanguage = 'ja';
  compact.ctx.renderHeatmapGrid(false);
  assert.equal(compact.getSummaryCalls(), sumBefore);

  compact.colsBox._rect = { left: 20, top: 40, width: 720, height: 120 };
  compact.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(compact.getSummaryCalls(), sumBefore + 1);
});

test('W45-4: usage-billing-center 20,000 calls O(1) short-circuit < 1.5ms, preserves expanded details and scroll, hidden skip, midnight and filter invalidation', () => {
  const env = createBillingCenterEnv();
  let currentNow = new Date(2026, 11, 31, 23, 58).getTime();
  let currentLang = 'en';
  let currentCurrency = 'USD';
  const scope = 'acct_0123456789abcdef';
  const labels = [scope, 'chat-1', 'chat-2', 'Gemini 3.1 Pro', 'Claude Sonnet', 'High', 'shared_gemini_main', 'chat', 'terminal'];
  const calls = Array.from({ length: 20000 }, (_, i) => [
    currentNow - (i % (25 * 24)) * HOUR - (i % 55) * 1000,
    0,
    i % 2 === 0 ? 1 : 2,
    i % 2 === 0 ? 3 : 4,
    5,
    6,
    i % 3,
    6000,
    2500,
    1200,
    0.04,
    300,
    i % 2 === 0 ? 3 : 4,
    [1, 1, 0, 0],
    115,
    7
  ]);

  const makePayload = () => ({
    scope,
    snapshot: {
      fetchedAtMs: currentNow - 120000,
      pools: [{
        poolKey: 'shared_gemini_main',
        remainingFraction: 0.82,
        buckets: [
          { windowKey: '5h', remainingFraction: 0.82, resetAtMs: currentNow + 3 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.88, resetAtMs: currentNow + 5 * DAY }
        ]
      }]
    },
    plan: {
      tierName: 'Google AI Pro',
      actualPricePaid: currentCurrency === 'JPY' ? 2900 : 19.99,
      actualPricePaidUSD: 19.99,
      currency: currentCurrency
    },
    accounts: [{
      isActive: true,
      accountScopeKey: scope,
      email: 'billing@example.com'
    }],
    intervals: [],
    raw: {
      usageBilling: { labels, calls },
      crossSessionInsights: {
        sessionArchives: [
          { cascadeId: 'chat-1', title: 'Primary Session' },
          { cascadeId: 'chat-2', title: 'Secondary Session' }
        ]
      }
    }
  });

  const api = env.createUsageBillingCenter({
    t: k => `${currentLang}:${k.split('.').pop()}`,
    locale: () => currentLang,
    now: () => currentNow,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => makePayload()
  });

  const scrollWrap = env.doc.createElement('div');
  const host = env.doc.createElement('div');
  scrollWrap.appendChild(host);
  env.doc.body.appendChild(scrollWrap);

  const ctrl = api.mount(host);
  try {
    ctrl.state.tab = 'analytics';
    ctrl.render({ tabChanged: true });

    const ubRoot = host.shadowRoot.querySelector('.ub');
    const stCanvasBefore = ubRoot.querySelector('.st-canvas');
    const firstChatBtn = ubRoot.querySelector('.chat-row');
    assert.ok(stCanvasBefore && firstChatBtn);
    firstChatBtn.click();
    const expandedDetail = firstChatBtn.nextElementSibling;
    assert.equal(expandedDetail.hidden, false);
    scrollWrap.scrollTop = 420;

    const writesBefore = ubRoot.innerHtmlWrites;
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      ctrl.render();
    }
    const avgMs = (performance.now() - t0) / 20;
    assert.ok(avgMs < 1.5, `billing 20k steady poll avg ${avgMs.toFixed(3)}ms must be < 1.5ms`);
    assert.equal(ubRoot.innerHtmlWrites, writesBefore);
    assert.strictEqual(ubRoot.querySelector('.st-canvas'), stCanvasBefore);
    assert.strictEqual(ubRoot.querySelector('.chat-row').nextElementSibling, expandedDetail);
    assert.equal(expandedDetail.hidden, false);
    assert.equal(scrollWrap.scrollTop, 420);

    currentNow = new Date(2027, 0, 1, 0, 2).getTime();
    ctrl.render();
    assert.equal(ubRoot.innerHtmlWrites, writesBefore + 1);
    assert.match(ubRoot.querySelector('#ub-usage-date-label').textContent, /2027\/01\/01/);

    const writesAfterMidnight = ubRoot.innerHtmlWrites;
    currentLang = 'ja';
    ctrl.render();
    assert.equal(ubRoot.innerHtmlWrites, writesAfterMidnight + 1);
    assert.ok(ubRoot.querySelector('h1').textContent.startsWith('ja:'));

    const writesAfterLang = ubRoot.innerHtmlWrites;
    calls.push([currentNow - 1000, 0, 1, 3, 5, 6, 0, 100000, 50000, 20000, 1.5, 0, 3, [2, 0, 0, 0], 130, 7]);
    ctrl.render();
    assert.equal(ubRoot.innerHtmlWrites, writesAfterLang + 1);

    ctrl.state.tab = 'overview';
    ctrl.render({ tabChanged: true });
    const writesOverview = ubRoot.innerHtmlWrites;
    currentCurrency = 'JPY';
    ctrl.render();
    assert.equal(ubRoot.innerHtmlWrites, writesOverview + 1);
    assert.match(ubRoot.querySelector('[data-ub-slot="plan-head"]').textContent, /￥|¥|JPY/);

    const writesBeforeHide = ubRoot.innerHtmlWrites;
    host.clientWidth = 0;
    host.clientHeight = 0;
    currentCurrency = 'USD';
    ctrl.render();
    assert.equal(ubRoot.innerHtmlWrites, writesBeforeHide);

    host.clientWidth = 800;
    host.clientHeight = 600;
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ubRoot.innerHtmlWrites, writesBeforeHide + 1);
    assert.match(ubRoot.querySelector('[data-ub-slot="plan-head"]').textContent, /\$19\.99/);
  } finally {
    ctrl.destroy();
  }
});
