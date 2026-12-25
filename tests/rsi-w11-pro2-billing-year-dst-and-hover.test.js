'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const BILLING_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'usage-billing-center.js');
const BILLING_SRC = fs.readFileSync(BILLING_SRC_PATH, 'utf8');
const HOUR = 3600000;
const DAY = 24 * HOUR;

function createBillingTestEnv(opts = {}) {
  const winListeners = {};
  const docListeners = {};
  const intervalCallbacks = [];
  let rafSeq = 0;
  const rafQueue = new Map();
  let computedStyleReads = 0;
  let dateCtorCalls = 0;

  function parseTagAttrs(tagStr) {
    const attrs = {};
    const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(tagStr)) !== null) {
      const k = m[1];
      const v = m[2] ?? m[3] ?? m[4] ?? '';
      attrs[k] = v.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
    }
    return attrs;
  }

  function matchesSingle(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const s = sel.trim();
    if (!s || s === '*') return true;
    const tagMatch = s.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch && el.tagName !== tagMatch[1].toLowerCase()) return false;
    for (const m of s.matchAll(/#([\w-]+)/g)) {
      if (el.id !== m[1]) return false;
    }
    for (const m of s.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(m[1])) return false;
    }
    for (const m of s.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      const val = el.getAttribute(m[1]);
      if (m[2] === undefined) {
        if (val == null) return false;
      } else if (val !== m[2]) {
        return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    return selector.split(',').some(part => {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (!tokens.length) return false;
      if (!matchesSingle(el, tokens[tokens.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = tokens.length - 2; i >= 0; i--) {
        let matched = false;
        while (cur) {
          if (matchesSingle(cur, tokens[i])) {
            matched = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!matched) return false;
      }
      return true;
    });
  }

  function makeCanvasCtx() {
    const ops = [];
    return {
      ops,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      lineJoin: '',
      lineCap: '',
      save() { ops.push({ op: 'save' }); },
      restore() { ops.push({ op: 'restore' }); },
      clearRect(x, y, w, h) { ops.push({ op: 'clearRect', x, y, w, h }); },
      fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
      beginPath() { ops.push({ op: 'beginPath' }); },
      rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
      roundRect(x, y, w, h, r) { ops.push({ op: 'roundRect', x, y, w, h, r }); },
      clip() { ops.push({ op: 'clip' }); },
      fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
      stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, alpha: this.globalAlpha }); },
      moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
      lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
      arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
      fillText(t, x, y) { ops.push({ op: 'fillText', t, x, y }); },
      setLineDash() {}
    };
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
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.listeners = {};
      this._text = '';
      this._clientWidth = this.tagName === 'canvas' ? 400 : 800;
      this._clientHeight = this.tagName === 'canvas' ? 168 : 600;
      this.width = 0;
      this.height = 0;
      this.offsetWidth = 140;
      this.offsetLeft = 0;
      this.clientWidthReads = 0;
      this.clientHeightReads = 0;
      this.rectReads = 0;
      this.textContentWrites = 0;
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this._ctx = null;
      this._rect = null;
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
    get clientWidth() {
      this.clientWidthReads += 1;
      return this._clientWidth;
    }
    set clientWidth(v) { this._clientWidth = v; }
    get clientHeight() {
      this.clientHeightReads += 1;
      return this._clientHeight;
    }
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
      this.textContentWrites += 1;
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._rawHtml || ''; }
    set innerHTML(html) {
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
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    attachShadow() {
      const sr = new MockShadowRoot(this, this.ownerDocument);
      this.shadowRoot = sr;
      return sr;
    }
    getContext() {
      if (!this._ctx) this._ctx = makeCanvasCtx();
      return this._ctx;
    }
    getBoundingClientRect() {
      this.rectReads += 1;
      if (this._rect) return { ...this._rect };
      return { left: 0, top: 0, width: this._clientWidth, height: this._clientHeight, right: this._clientWidth, bottom: this._clientHeight };
    }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    matches(sel) { return matchesSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, sel)) return cur;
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
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    focus() {
      this.ownerDocument.activeElement = this;
      if (typeof this.onfocus === 'function') this.onfocus({ target: this, currentTarget: this });
    }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
      if (typeof this.onblur === 'function') this.onblur({ target: this, currentTarget: this });
    }
    click() {
      if (this.disabled) return;
      let cur = this;
      const ev = { target: this, currentTarget: this, detail: 1, preventDefault() {}, stopPropagation() {} };
      if (typeof this.onclick === 'function') this.onclick(ev);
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
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.children) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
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
        const decoded = m[4].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
        if (top.children.length === 0) top._text += decoded;
        else top._text += decoded;
      } else if (m[1]) {
        const closeTag = m[2].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else {
        const tag = m[2].toLowerCase();
        const attrRaw = m[3] || '';
        const selfClose = /\/\s*$/.test(attrRaw) || VOID_TAGS.has(tag);
        const cleanAttrs = attrRaw.replace(/\/\s*$/, '').trim();
        const el = new MockNode(tag, ownerDoc);
        if (cleanAttrs) {
          const parsed = parseTagAttrs(cleanAttrs);
          for (const [k, v] of Object.entries(parsed)) el.setAttribute(k, v);
        }
        top.appendChild(el);
        if (!selfClose) stack.push(el);
      }
    }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: null,
    createElement(tag) { return new MockNode(tag, doc); },
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) {
      for (const fn of (docListeners[ev.type] || []).slice()) fn(ev);
      return true;
    }
  };
  doc.documentElement = new MockNode('html', doc);
  doc.documentElement.parentNode = doc;
  doc.body = new MockNode('body', doc);
  doc.documentElement.appendChild(doc.body);

  const requestAnimationFrame = cb => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = id => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  };

  const getComputedStyle = () => {
    computedStyleReads += 1;
    return {
      color: 'rgb(236, 236, 239)',
      fontFamily: 'system-ui',
      backgroundColor: 'rgb(25, 25, 25)',
      overflowY: 'visible',
      getPropertyValue: () => ''
    };
  };

  const win = {
    devicePixelRatio: opts.dpr || 1,
    document: doc,
    getComputedStyle,
    requestAnimationFrame,
    cancelAnimationFrame,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) {
      for (const fn of (winListeners[ev.type] || []).slice()) fn(ev);
      return true;
    }
  };
  doc.defaultView = win;

  const RealDate = Date;
  class TrackedDate extends RealDate {
    constructor(...args) {
      dateCtorCalls += 1;
      super(...args);
    }
  }

  const sandbox = {
    console,
    Math,
    Date: opts.trackDate ? TrackedDate : Date,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Intl,
    JSON,
    Promise,
    Error,
    TypeError,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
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
    setInterval: (fn, ms) => {
      const entry = { fn, ms, cleared: false };
      intervalCallbacks.push(entry);
      return entry;
    },
    clearInterval: entry => {
      if (entry && typeof entry === 'object') entry.cleared = true;
    },
    ResizeObserver: class {
      constructor(cb) { this.cb = cb; }
      observe() {}
      disconnect() {}
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const createUsageBillingCenter = vm.runInContext(`${BILLING_SRC}\n;createUsageBillingCenter;`, sandbox);

  return {
    createUsageBillingCenter,
    doc,
    win,
    MockNode,
    flushRaf,
    getPendingRafCount: () => rafQueue.size,
    getComputedStyleReads: () => computedStyleReads,
    resetDateCtorCalls: () => { dateCtorCalls = 0; },
    getDateCtorCalls: () => dateCtorCalls,
    triggerIntervals: () => {
      for (const entry of intervalCallbacks.slice()) {
        if (!entry.cleared) entry.fn();
      }
    }
  };
}

function buildSamplePayload(nowMs, opts = {}) {
  const scope = 'acct_0123456789abcdef';
  const fiveEnd = opts.fiveEnd ?? (nowMs + 3 * HOUR);
  const weekEnd = opts.weekEnd ?? (nowMs + 6 * DAY);
  const snapshot = {
    fetchedAtMs: opts.fetchedAtMs ?? (nowMs - 5 * 60000),
    pools: [
      {
        poolKey: 'shared_gemini_main',
        remainingFraction: 0.85,
        buckets: [
          { windowKey: '5h', remainingFraction: 0.85, resetAtMs: fiveEnd },
          { windowKey: 'weekly', remainingFraction: 0.9, resetAtMs: weekEnd }
        ]
      }
    ]
  };
  const labels = [scope, 'chat-1', 'Gemini 3.1 Pro', 'High', 'shared_gemini_main', 'chat', 'terminal'];
  const calls = opts.calls ?? [
    [nowMs - 2 * HOUR, 0, 1, 2, 3, 4, 0, 10000, 5000, 2000, 0.12, 0, 2, [2, 1, 0, 0], 120, 5],
    [nowMs - 2 * DAY, 0, 1, 2, 3, 4, 1, 8000, 4000, 1500, 0.09, 0, 2, [1, 0, 0, 0], 110, 6]
  ];
  const weekStart = weekEnd - 7 * DAY;
  const quotaLedger = {
    ok: true,
    accountScopeKey: scope,
    windowKey: 'weekly',
    byPool: { shared_gemini_main: { dailyMap: {}, recentSnapshots: [] } },
    rawTimelineByWindow: {
      weekly: {
        shared_gemini_main: {
          snapshots: [
            { ts: weekStart - 6 * DAY, pct: 80, resetAtMs: weekStart },
            { ts: nowMs - 5 * 60000, pct: 90, resetAtMs: weekEnd }
          ],
          verifiedResets: [
            { resetAtMs: weekStart, prevPct: 42, nextPct: 100, nextResetAtMs: weekEnd }
          ]
        }
      },
      '5h': {
        shared_gemini_main: {
          snapshots: [
            { ts: nowMs - 5 * 60000, pct: 85, resetAtMs: fiveEnd }
          ],
          verifiedResets: []
        }
      }
    }
  };
  return {
    scope,
    snapshot,
    quotaLedger,
    plan: { tierName: 'Google AI Pro', actualPricePaid: 19.99, actualPricePaidUSD: 19.99, currency: 'USD' },
    accounts: [{ isActive: true, accountScopeKey: scope, email: 'elvis@example.com', quotaSnapshot: snapshot, lastQuotaUpdatedAtMs: snapshot.fetchedAtMs }],
    intervals: [],
    raw: {
      usageBilling: { labels, calls },
      quotaLedger,
      crossSessionInsights: { sessionArchives: [{ cascadeId: 'chat-1', title: 'Cross Year Session' }] }
    }
  };
}

test('R11-03A: cross-year windows prefix year in stamp, detail lists and chart axes without redundant year in same-year views', () => {
  const env = createBillingTestEnv();
  const decNow = new Date(2026, 11, 28, 10, 30).getTime();
  const janReset = new Date(2027, 0, 3, 14, 15).getTime();
  const decSameDay = new Date(2026, 11, 28, 8, 5).getTime();
  const decPrevDay = new Date(2026, 11, 25, 9, 0).getTime();
  const janNow = new Date(2027, 0, 3, 11, 0).getTime();

  const decPayload = buildSamplePayload(decNow, {
    weekEnd: janReset,
    fiveEnd: decNow + 3 * HOUR
  });

  const apiDec = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => decNow,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => decPayload
  });

  assert.equal(apiDec.stamp(decSameDay, decNow), 'today 08:05');
  assert.equal(apiDec.stamp(decPrevDay, decNow), '12/25 09:00');
  assert.equal(apiDec.stamp(janReset, decNow), '2027/01/03 14:15');
  assert.equal(apiDec.stamp(decPrevDay, janNow), '2026/12/25 09:00');

  const hostDec = env.doc.createElement('div');
  env.doc.body.appendChild(hostDec);
  const ctrlDec = apiDec.mount(hostDec);
  try {
    const ubDec = hostDec.shadowRoot.querySelector('.ub');
    const weekLimit = ubDec.querySelector('[data-limit-pool="shared_gemini_main:week"]');
    assert.ok(weekLimit);
    assert.match(weekLimit.textContent, /2027\/01\/03 14:15/);

    const histRows = ubDec.querySelectorAll('.hist-row');
    assert.ok(histRows.length >= 2);
    assert.ok(histRows.some(r => r.textContent.includes('2027/01/03')));
    assert.ok(histRows.some(r => r.textContent.includes('2026/12/28')));

    ctrlDec.state.tab = 'analytics';
    ctrlDec.render({ tabChanged: true });
    const weekCycles = ubDec.querySelectorAll('[data-col="week"] .cy-row');
    assert.ok(weekCycles.length >= 1);
    assert.match(weekCycles[0].textContent, /2026\/12\/27.*2027\/01\/03/);
  } finally {
    ctrlDec.destroy();
  }

  const janPayload = buildSamplePayload(janNow, {
    fetchedAtMs: new Date(2026, 11, 31, 23, 50).getTime(),
    calls: [
      [new Date(2026, 11, 20, 12, 0).getTime(), 0, 1, 2, 3, 4, 0, 5000, 3000, 1000, 0.08, 0, 2, [2, 0, 0, 0], 110, 5],
      [new Date(2027, 0, 2, 15, 0).getTime(), 0, 1, 2, 3, 4, 0, 7000, 4000, 1500, 0.11, 0, 2, [3, 1, 0, 0], 125, 5]
    ]
  });
  const apiJan = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => janNow,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => janPayload
  });
  const hostJan = env.doc.createElement('div');
  env.doc.body.appendChild(hostJan);
  const ctrlJan = apiJan.mount(hostJan);
  try {
    const ubJan = hostJan.shadowRoot.querySelector('.ub');
    ctrlJan.state.period = 'week';
    ctrlJan.render();
    const bhAxis = ubJan.querySelector('.bh-axis');
    assert.ok(bhAxis);
    assert.match(bhAxis.textContent, /2026\/12\//);

    ctrlJan.state.tab = 'analytics';
    ctrlJan.state.span = 30;
    ctrlJan.state.toolSpan = 30;
    ctrlJan.state.msgSpan = 30;
    ctrlJan.render({ tabChanged: true });

    const usageAxis = ubJan.querySelector('.ub-usage-plot .axis');
    assert.match(usageAxis.textContent, /2026\/12\//);
    assert.match(usageAxis.textContent, /2027\/01\/03/);

    const toolAxis = ubJan.querySelector('[data-lc="tools"] .lc-axis');
    assert.match(toolAxis.textContent, /2026\/12\//);
    assert.match(toolAxis.textContent, /2027\/01\/03/);

    const stCanvas = ubJan.querySelector('.st-canvas');
    stCanvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
    const dateLabel = ubJan.querySelector('#ub-usage-date-label');
    assert.equal(dateLabel.textContent, '2027/01/03');

    const toolCanvas = ubJan.querySelector('[data-lc-canvas="tools"]');
    toolCanvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
    const tip = toolCanvas.parentElement.querySelector('.tip');
    assert.match(tip.textContent, /2027\/01\/03/);
  } finally {
    ctrlJan.destroy();
  }

  const midYearNow = new Date(2026, 5, 15, 10, 0).getTime();
  const midPayload = buildSamplePayload(midYearNow, {
    weekEnd: midYearNow + 5 * DAY,
    fiveEnd: midYearNow + 2 * HOUR
  });
  const apiMid = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => midYearNow,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => midPayload
  });
  const hostMid = env.doc.createElement('div');
  env.doc.body.appendChild(hostMid);
  const ctrlMid = apiMid.mount(hostMid);
  try {
    ctrlMid.state.tab = 'analytics';
    ctrlMid.state.span = 7;
    ctrlMid.render({ tabChanged: true });
    const usageAxisMid = hostMid.shadowRoot.querySelector('.ub-usage-plot .axis');
    assert.doesNotMatch(usageAxisMid.textContent, /2026\//);
  } finally {
    ctrlMid.destroy();
  }
});

test('R11-03B: series and dailyCounts share exact [start, end) bounds, binary-search DST 23h/25h days and avoid per-row Date allocation', () => {
  const env = createBillingTestEnv({ trackDate: true });
  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en'
  });

  const t0 = 1709942400000;
  const dstBounds = [
    t0,
    t0 + 24 * HOUR,
    t0 + 24 * HOUR + 23 * HOUR,
    t0 + 24 * HOUR + 23 * HOUR + 25 * HOUR,
    t0 + 24 * HOUR + 23 * HOUR + 25 * HOUR + 24 * HOUR
  ];
  assert.equal(api.findDayBucket(dstBounds, t0 - 1), -1);
  assert.equal(api.findDayBucket(dstBounds, t0), 0);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[1] - 1), 0);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[1]), 1);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[1] + 22 * HOUR + 59 * 60000), 1);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[2]), 2);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[2] + 24 * HOUR + 30 * 60000), 2);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[3] - 1), 2);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[3]), 3);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[4] - 1), 3);
  assert.equal(api.findDayBucket(dstBounds, dstBounds[4]), -1);

  const now = new Date(2026, 11, 28, 12, 0).getTime();
  const bounds = api.buildDayBounds(new Date(2026, 11, 22, 0, 0).getTime(), 7);
  assert.equal(bounds.length, 8);

  const hugeRows = Array.from({ length: 20000 }, (_, i) => ({
    ts: bounds[i % 7] + ((i * 7919) % (23 * HOUR)),
    source: 'desktop',
    model: 'Gemini 3.1 Pro',
    effort: 'high',
    feature: 'chat',
    trigger: 'user',
    tokens: 100,
    requests: 1,
    cost: 0.01,
    cache: 50,
    input: 30,
    output: 20
  }));

  env.resetDateCtorCalls();
  const sData = api.series(hugeRows, { span: 7, page: 0, group: 'feature', metric: 'requests' }, now);
  const dateCallsFor20k = env.getDateCtorCalls();
  assert.equal(sData.totals.get('chat'), 20000);
  assert.ok(dateCallsFor20k < 40, `series must not allocate Date per row, got ${dateCallsFor20k}`);

  const lateTodayTs = new Date(2026, 11, 28, 22, 30).getTime();
  const payload = buildSamplePayload(now, {
    calls: [
      [now - 2 * HOUR, 0, 1, 2, 3, 4, 0, 1000, 500, 200, 0.02, 0, 2, [2, 0, 0, 0], 100, 5],
      [lateTodayTs, 0, 1, 2, 3, 4, 0, 1000, 500, 200, 0.02, 0, 2, [3, 0, 0, 0], 100, 5]
    ]
  });
  const envUi = createBillingTestEnv();
  const apiUi = envUi.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => payload
  });
  const host = envUi.doc.createElement('div');
  envUi.doc.body.appendChild(host);
  const ctrl = apiUi.mount(host);
  try {
    ctrl.state.tab = 'analytics';
    ctrl.state.span = 7;
    ctrl.state.toolSpan = 7;
    ctrl.state.metric = 'requests';
    ctrl.render({ tabChanged: true });
    const rows = apiUi.ledger(payload.raw, payload.accounts[0]);
    const seriesOut = apiUi.series(rows, { span: 7, page: 0, group: 'feature', metric: 'requests' }, now);
    assert.equal(seriesOut.totals.get('chat'), 2);
    const toolTotalEl = host.shadowRoot.querySelector('[data-lc="tools"] .lc-total');
    assert.equal(toolTotalEl.textContent, '5');
  } finally {
    ctrl.destroy();
  }
});

test('R11-04A: legend hover reuses geometry and palette cache with zero reflow, pointer hover batches text in rAF and aria-live only activates on keyboard', () => {
  const env = createBillingTestEnv();
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const payload = buildSamplePayload(now, {
    calls: [
      [now - 1 * HOUR, 0, 1, 2, 3, 4, 0, 12000, 6000, 2000, 0.2, 0, 2, [2, 1, 0, 0], 120, 5],
      [now - 1 * DAY, 0, 1, 2, 3, 4, 1, 9000, 4000, 1500, 0.14, 0, 2, [1, 2, 0, 0], 115, 6],
      [now - 3 * DAY, 0, 1, 2, 3, 4, 0, 7000, 3000, 1000, 0.1, 0, 2, [1, 0, 0, 0], 110, 5]
    ]
  });
  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => payload
  });
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const ctrl = api.mount(host);
  try {
    ctrl.state.tab = 'analytics';
    ctrl.render({ tabChanged: true });

    const ub = host.shadowRoot.querySelector('.ub');
    const stCanvas = ub.querySelector('.st-canvas');
    const labelEl = ub.querySelector('#ub-usage-date-label');
    const legends = ub.querySelectorAll('.lg');
    assert.ok(stCanvas && labelEl && legends.length >= 2);
    assert.equal(labelEl.getAttribute('aria-live'), 'off');

    const styleReadsBefore = env.getComputedStyleReads();
    const rectReadsBefore = stCanvas.pg.perf.rectReads;
    const layoutReadsBefore = stCanvas.pg.perf.layoutReads;
    const paintBefore = stCanvas.pg.perf.paintCount;

    legends[0].onpointerenter();
    legends[0].onpointerleave();
    legends[1].onpointerenter();
    assert.equal(env.getComputedStyleReads(), styleReadsBefore);
    assert.equal(stCanvas.pg.perf.rectReads, rectReadsBefore);
    assert.equal(stCanvas.pg.perf.layoutReads, layoutReadsBefore);
    assert.equal(stCanvas.pg.perf.paintCount, paintBefore);
    assert.ok(env.getPendingRafCount() >= 1);

    env.flushRaf();
    assert.equal(stCanvas.pg.perf.paintCount, paintBefore + 1);
    assert.equal(env.getComputedStyleReads(), styleReadsBefore);
    assert.equal(stCanvas.pg.perf.rectReads, rectReadsBefore);
    assert.equal(stCanvas.pg.perf.layoutReads, layoutReadsBefore);

    legends[1].onfocus();
    legends[1].onblur();
    assert.equal(env.getComputedStyleReads(), styleReadsBefore);
    assert.equal(stCanvas.pg.perf.rectReads, rectReadsBefore);
    assert.equal(stCanvas.pg.perf.layoutReads, layoutReadsBefore);

    const initialRange = labelEl.textContent;
    const writesBeforeMove = labelEl.textContentWrites;
    const bars = stCanvas.pg.bars;
    stCanvas.onpointermove({ clientX: bars[0].x + bars[0].w / 2, clientY: 60 });
    assert.equal(labelEl.textContentWrites, writesBeforeMove + 1, 'first hover must display immediately');
    const firstDate = labelEl.textContent;
    assert.notEqual(firstDate, initialRange);
    stCanvas.onpointermove({ clientX: bars[3].x + bars[3].w / 2, clientY: 60 });
    stCanvas.onpointermove({ clientX: bars[6].x + bars[6].w / 2, clientY: 60 });

    assert.equal(labelEl.textContentWrites, writesBeforeMove + 1);
    assert.equal(labelEl.textContent, firstDate);
    assert.equal(labelEl.getAttribute('aria-live'), 'off');

    env.flushRaf();
    assert.equal(labelEl.textContentWrites, writesBeforeMove + 2);
    assert.notEqual(labelEl.textContent, firstDate);
    assert.notEqual(labelEl.textContent, initialRange);
    assert.equal(labelEl.getAttribute('aria-live'), 'off');

    stCanvas.onpointerleave();
    env.flushRaf();
    assert.equal(labelEl.textContent, initialRange);
    assert.equal(labelEl.getAttribute('aria-live'), 'off');

    stCanvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
    assert.equal(labelEl.getAttribute('aria-live'), 'polite');
    assert.notEqual(labelEl.textContent, initialRange);

    stCanvas.onkeydown({ key: 'Escape', preventDefault() {} });
    assert.equal(labelEl.getAttribute('aria-live'), 'off');
    assert.equal(labelEl.textContent, initialRange);

    stCanvas.onkeydown({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(labelEl.getAttribute('aria-live'), 'polite');
    stCanvas.blur();
    assert.equal(labelEl.getAttribute('aria-live'), 'off');
  } finally {
    ctrl.destroy();
  }
});

test('R11-04B: zero-height bar draws visible baseline focus indicator and initial keyboard focus lands on latest day', () => {
  const env = createBillingTestEnv();
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const payload = buildSamplePayload(now, {
    calls: [
      [now - 4 * DAY, 0, 1, 2, 3, 4, 0, 15000, 6000, 2000, 0.25, 0, 2, [2, 0, 0, 0], 120, 5]
    ]
  });
  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => payload
  });
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const ctrl = api.mount(host);
  try {
    ctrl.state.tab = 'analytics';
    ctrl.state.span = 7;
    ctrl.render({ tabChanged: true });

    const stCanvas = host.shadowRoot.querySelector('.st-canvas');
    assert.ok(stCanvas);
    const lastIdx = stCanvas.pg.bars.length - 1;
    assert.equal(lastIdx, 6);
    assert.equal(stCanvas.pg.bars[lastIdx].h, 0);

    const ctx = stCanvas.getContext('2d');
    ctx.ops.length = 0;

    stCanvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
    assert.equal(stCanvas.pg.hover, lastIdx);
    assert.ok(stCanvas.pg.hoverBox);
    assert.equal(stCanvas.pg.hoverBox.baseline, true);
    assert.ok(stCanvas.pg.hoverBox.h >= 2);
    assert.ok(ctx.ops.some(op => op.op === 'fill'), 'zero-height focused bar must draw baseline highlight fill');

    ctx.ops.length = 0;
    stCanvas.onkeydown({ key: 'Enter', preventDefault() {} });
    assert.equal(stCanvas.pg.hover, lastIdx);
    assert.ok(stCanvas.pg.selBox);
    assert.equal(stCanvas.pg.selBox.baseline, true);
    assert.ok(ctx.ops.some(op => op.op === 'stroke'), 'selected zero-height bar must stroke baseline highlight');

    stCanvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
    assert.equal(stCanvas.pg.hover, lastIdx - 1);
  } finally {
    ctrl.destroy();
  }
});

test('R11-04C: isBillingHostVisible traverses ShadowRoot.host and doc.hidden gates 30s polling and background repaints', () => {
  const env = createBillingTestEnv();
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  let remaining = 0.85;
  let readCount = 0;

  const outerWrapper = env.doc.createElement('div');
  const shadowHost = env.doc.createElement('section');
  outerWrapper.appendChild(shadowHost);
  env.doc.body.appendChild(outerWrapper);
  const outerShadow = shadowHost.attachShadow({ mode: 'open' });
  const innerContainer = env.doc.createElement('div');
  const host = env.doc.createElement('div');
  innerContainer.appendChild(host);
  outerShadow.appendChild(innerContainer);

  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => {
      readCount += 1;
      const p = buildSamplePayload(now);
      p.snapshot.pools[0].remainingFraction = remaining;
      p.snapshot.pools[0].buckets[0].remainingFraction = remaining;
      return p;
    }
  });

  const ctrl = api.mount(host);
  try {
    const bhCanvas = host.shadowRoot.querySelector('.bh-canvas');
    assert.ok(bhCanvas);
    assert.equal(ctrl.isHostVisible(), true);

    const readsAfterMount = readCount;
    env.triggerIntervals();
    assert.equal(readCount, readsAfterMount + 1);

    outerWrapper.hidden = true;
    assert.equal(ctrl.isHostVisible(), false);
    const readsWhileShadowAncestorHidden = readCount;
    const paintsWhileShadowAncestorHidden = bhCanvas.pg.perf.paintCount;
    remaining = 0.72;
    env.triggerIntervals();
    env.win.dispatchEvent({ type: 'ag-host-theme-palette-change', detail: {} });
    assert.equal(readCount, readsWhileShadowAncestorHidden);
    assert.equal(bhCanvas.pg.perf.paintCount, paintsWhileShadowAncestorHidden);

    outerWrapper.hidden = false;
    outerWrapper.style.display = 'none';
    assert.equal(ctrl.isHostVisible(), false);
    env.triggerIntervals();
    assert.equal(readCount, readsWhileShadowAncestorHidden);

    outerWrapper.style.display = '';
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    assert.equal(ctrl.isHostVisible(), false);
    env.triggerIntervals();
    env.win.dispatchEvent({ type: 'ag-host-theme-palette-change', detail: {} });
    assert.equal(readCount, readsWhileShadowAncestorHidden);
    assert.equal(bhCanvas.pg.perf.paintCount, paintsWhileShadowAncestorHidden);

    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    assert.equal(ctrl.isHostVisible(), true);
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(bhCanvas.pg.perf.paintCount, paintsWhileShadowAncestorHidden + 1);

    env.triggerIntervals();
    assert.equal(readCount, readsWhileShadowAncestorHidden + 1);
  } finally {
    ctrl.destroy();
  }
});
