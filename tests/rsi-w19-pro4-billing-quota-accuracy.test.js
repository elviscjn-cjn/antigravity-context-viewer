'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const BILLING_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
const PALETTE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'chart-palette.js'), 'utf8');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
const QUOTA_ACTIVITY_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-activity.js'), 'utf8');

const createUsageBillingCenter = new Function(BILLING_SRC + '; return createUsageBillingCenter')();
const HOUR = 3600000;
const NOW = new Date(2026, 11, 20, 12, 0).getTime();

function createBillingThumbDomSandbox() {
  const ops = [];
  let gcrCallsOnThumb = 0;
  const rafQueue = [];
  let nextRafId = 1;
  const cancelledRafs = new Set();

  class SimpleClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...names) {
      ops.push({ kind: 'write', op: 'classAdd', target: this.el.tagName, cls: this.el.className, names });
      for (const n of names) if (n) this.set.add(n);
    }
    remove(...names) {
      ops.push({ kind: 'write', op: 'classRemove', target: this.el.tagName, cls: this.el.className, names });
      for (const n of names) this.set.delete(n);
    }
    contains(n) {
      return this.set.has(n);
    }
    toggle(n, force) {
      const next = force === undefined ? !this.set.has(n) : Boolean(force);
      if (next) this.add(n);
      else this.remove(n);
      return next;
    }
  }

  class SimpleNode {
    constructor(tagName, className = '') {
      this.tagName = tagName;
      this.className = className;
      this.dataset = {};
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.isConnected = true;
      this.classList = new SimpleClassList(this);
      this._offsetLeft = 0;
      this._offsetWidth = 0;
      const rawStyle = {};
      this.style = new Proxy(rawStyle, {
        set: (obj, prop, val) => {
          ops.push({ kind: 'write', op: 'style', prop: String(prop), val, cls: this.className });
          obj[prop] = val;
          return true;
        },
        get: (obj, prop) => obj[prop] ?? ''
      });
    }
    get offsetLeft() {
      ops.push({ kind: 'read', op: 'offsetLeft', cls: this.className });
      return this._offsetLeft;
    }
    get offsetWidth() {
      ops.push({ kind: 'read', op: 'offsetWidth', cls: this.className });
      return this._offsetWidth;
    }
    getBoundingClientRect() {
      if (this.className.includes('ub-seg-thumb')) gcrCallsOnThumb += 1;
      ops.push({ kind: 'read', op: 'getBoundingClientRect', cls: this.className });
      return { left: 0, top: 0, width: 100, height: 30, right: 100, bottom: 30 };
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    toggleAttribute(k, force) {
      if (force) this.attrs[k] = '';
      else delete this.attrs[k];
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    matchesSelector(sel) {
      if (sel === '.seg') return this.className.split(/\s+/).includes('seg');
      if (sel === '.ub-seg-thumb') return this.className.split(/\s+/).includes('ub-seg-thumb');
      if (sel === 'button[aria-pressed=true]') return this.tagName === 'button' && this.attrs['aria-pressed'] === 'true';
      if (sel === 'button[aria-pressed]') return this.tagName === 'button' && Object.prototype.hasOwnProperty.call(this.attrs, 'aria-pressed');
      if (sel === '.ub') return this.className.split(/\s+/).includes('ub');
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matchesSelector(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    addEventListener() {}
    removeEventListener() {}
    closest() { return null; }
  }

  function buildSegTree(root, segSpecs) {
    root.children = [];
    for (const spec of segSpecs) {
      const seg = new SimpleNode('div', 'seg');
      seg.dataset.seg = spec.key;
      const thumb = new SimpleNode('span', 'ub-seg-thumb');
      seg.appendChild(thumb);
      for (const btnSpec of spec.buttons) {
        const btn = new SimpleNode('button', '');
        btn.setAttribute('aria-pressed', btnSpec.active ? 'true' : 'false');
        btn._offsetLeft = btnSpec.left;
        btn._offsetWidth = btnSpec.width;
        seg.appendChild(btn);
      }
      root.appendChild(seg);
    }
  }

  const root = new SimpleNode('main', 'ub');
  let curSegSpecs = [
    { key: 'tab', buttons: [{ active: true, left: 3, width: 64 }, { active: false, left: 67, width: 76 }] },
    { key: 'period', buttons: [{ active: false, left: 3, width: 52 }, { active: true, left: 55, width: 60 }] },
    { key: 'schedule', buttons: [{ active: true, left: 3, width: 70 }, { active: false, left: 73, width: 58 }] }
  ];
  Object.defineProperty(root, 'innerHTML', {
    get() { return ''; },
    set() {
      ops.length = 0;
      gcrCallsOnThumb = 0;
      buildSegTree(root, curSegSpecs);
    }
  });
  Object.defineProperty(root, 'firstElementChild', {
    get() { return root.children[0] || null; }
  });

  const target = {
    activeElement: null,
    innerHTML: '',
    querySelector(sel) { return sel === '.ub' ? root : root.querySelector(sel); }
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {}
  };
  const host = {
    shadowRoot: target,
    ownerDocument: doc,
    isConnected: true,
    clientWidth: 900,
    clientHeight: 600,
    closest() { return null; },
    getBoundingClientRect() { return { width: 900, height: 600 }; }
  };

  class FakeResizeObserver {
    observe() {}
    disconnect() {}
  }

  const sandbox = {
    console,
    Date,
    Intl,
    Math,
    Map,
    Set,
    WeakSet,
    WeakMap,
    Promise,
    CSS: { escape: (s) => String(s) },
    document: doc,
    window: {
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    ResizeObserver: FakeResizeObserver,
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    queueMicrotask,
    requestAnimationFrame: (fn) => {
      const id = nextRafId++;
      rafQueue.push({ id, fn });
      return id;
    },
    cancelAnimationFrame: (id) => {
      cancelledRafs.add(id);
    },
    attachMagneticSegmentedGlider: (segEl) => {
      ops.push({ kind: 'write', op: 'attachGlider', seg: segEl.dataset.seg });
    }
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(BILLING_SRC, ctx, { filename: 'usage-billing-center.js' });

  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    let ran = 0;
    for (const item of batch) {
      if (cancelledRafs.has(item.id)) continue;
      ran += 1;
      item.fn();
    }
    return ran;
  };

  return {
    ctx,
    host,
    root,
    ops,
    getGcrCallsOnThumb: () => gcrCallsOnThumb,
    getPendingRafCount: () => rafQueue.filter((x) => !cancelledRafs.has(x.id)).length,
    getCancelledRafCount: () => cancelledRafs.size,
    setSegSpecs: (specs) => { curSegSpecs = specs; },
    clearOps: () => { ops.length = 0; gcrCallsOnThumb = 0; },
    flushRaf
  };
}

function createQuotaActivityTestEnv({
  withPointerEvent = true,
  saveBridge = null,
  initialSettings = null
} = {}) {
  const docListeners = [];
  const winListeners = [];
  const store = new Map();
  let focusedEl = null;

  function addTracked(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    list.push({ type, fn, capture, active: true });
  }

  function removeTracked(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    for (const item of list) {
      if (item.active && item.type === type && item.fn === fn && item.capture === capture) {
        item.active = false;
      }
    }
  }

  function countActive(list, type) {
    return list.filter((x) => x.active && (!type || x.type === type)).length;
  }

  function fireList(list, type, ev) {
    let calls = 0;
    for (const item of list.slice()) {
      if (item.active && item.type === type) {
        calls += 1;
        item.fn(ev);
      }
    }
    return calls;
  }

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || 'div').toLowerCase();
      this.nodeType = 1;
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = true;
      this.className = '';
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.tabIndex = -1;
      this.title = '';
      this.value = '';
      this.type = '';
      this.inputMode = '';
      this.listeners = {};
      this.style = {
        display: '',
        visibility: '',
        background: '',
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach((c) => { if (c) s.add(c); });
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach((c) => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c),
        toggle: (c, force) => {
          const has = this.classList.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(c);
          else this.classList.remove(c);
          return next;
        }
      };
      this.ownerDocument = doc;
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.children) {
        old.parentNode = null;
        old.parentElement = null;
      }
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) {
        if (c === node || (typeof c.contains === 'function' && c.contains(node))) return true;
      }
      return false;
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    removeEventListener(type, fn) {
      if (!this.listeners[type]) return;
      this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
    }
    fire(type, ev = {}) {
      const event = {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...ev
      };
      for (const fn of (this.listeners[type] || []).slice()) fn(event);
      return event;
    }
    click() {
      if (this.disabled) return;
      this.fire('click');
    }
    focus() {
      if (this.disabled) return;
      focusedEl = this;
      doc.activeElement = this;
    }
    blur() {
      if (focusedEl === this) {
        focusedEl = null;
        doc.activeElement = null;
      }
      this.fire('blur');
    }
    getBoundingClientRect() {
      return { left: 120, top: 120, right: 320, bottom: 160, width: 860, height: 240 };
    }
    matchesSimple(sel) {
      if (sel === '*') return true;
      const attrMatch = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const [, k, v] = attrMatch;
        const cur = this.getAttribute(k);
        return v === undefined ? cur !== null : cur === v;
      }
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
      return this.tagName === sel.toLowerCase();
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matchesSimple(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: (v) => Object.assign(new MockElement('text'), { _text: String(v ?? '') }),
    addEventListener: (type, fn, opts) => addTracked(docListeners, type, fn, opts),
    removeEventListener: (type, fn, opts) => removeTracked(docListeners, type, fn, opts)
  };
  doc.head = new MockElement('head');

  const winObj = {
    innerWidth: 1280,
    innerHeight: 800,
    __AGContextMeterSettings: initialSettings || { uiPreferences: {} },
    addEventListener: (type, fn, opts) => addTracked(winListeners, type, fn, opts),
    removeEventListener: (type, fn, opts) => removeTracked(winListeners, type, fn, opts),
    dispatchEvent: (ev) => {
      fireList(winListeners, ev?.type, ev);
      return true;
    }
  };
  if (withPointerEvent) {
    winObj.PointerEvent = function PointerEvent() {};
  }

  class MockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [2026, 11, 21, 10, 0, 0]));
    }
    static now() {
      return new Date(2026, 11, 21, 10, 0, 0).getTime();
    }
  }

  const sandbox = {
    document: doc,
    window: winObj,
    console,
    setTimeout,
    clearTimeout,
    Date: MockDate,
    Intl,
    WeakSet,
    WeakMap,
    Map,
    Set,
    Promise,
    userActionSeq: 0,
    CustomEvent: function CustomEvent(type, init = {}) {
      return { type, detail: init.detail };
    },
    __AG_NORMALIZE_PANEL_LANG__: (l) => l,
    __AG_T_FOR_LANG__: (_lang, key) => key,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); }
    }
  };
  if (withPointerEvent) {
    sandbox.PointerEvent = winObj.PointerEvent;
  }
  if (saveBridge) {
    sandbox.saveSettingsPayloadBridge = saveBridge;
  }

  const context = vm.createContext(sandbox);
  vm.runInContext(PALETTE_SRC, context, { filename: 'chart-palette.js' });
  vm.runInContext(HEATMAP_SRC.slice(HEATMAP_SRC.indexOf('const OM_PROFILE_HM_STYLE_ID')), context, { filename: 'heatmap.js' });
  vm.runInContext(QUOTA_ACTIVITY_SRC, context, { filename: 'quota-activity.js' });

  return {
    doc,
    winObj,
    context,
    store,
    createSvgNode: (tag) => doc.createElementNS('http://www.w3.org/2000/svg', tag),
    getFocused: () => focusedEl,
    countDocListeners: (t) => countActive(docListeners, t),
    fireDoc: (type, ev = {}) => fireList(docListeners, type, { type, preventDefault() {}, stopPropagation() {}, ...ev }),
    fireWin: (type, ev = {}) => fireList(winListeners, type, { type, ...ev })
  };
}

function buildQuotaLedgerFixture(accountScopeKey = 'acct_alpha') {
  return {
    accountScopeKey,
    pools: ['shared_gemini_main', 'shared_gemini_helium', 'shared_3p_pool'],
    tokenStartDayYmd: '2026-11-28',
    tokenEndDayYmd: '2026-12-21',
    tokenSlots: {
      '2026-12-01': [1000, 1200, 1400, 1600],
      '2026-12-19': [2000, 2200, 2400, 2600],
      '2026-12-20': [2500, 2700, 2900, 3100],
      '2026-12-21': [3000, 3200, 3400, 3600]
    },
    byPool: {
      shared_gemini_main: {
        dailyMap: {
          '2026-11-29': { totalPp: 4, slots: [{ slotIdx: 0, samples: 1, pp: 4 }] },
          '2026-12-01': { totalPp: 6, slots: [{ slotIdx: 0, samples: 1, pp: 6 }] },
          '2026-12-19': { totalPp: 10, slots: [{ slotIdx: 1, samples: 1, pp: 10 }] },
          '2026-12-20': { totalPp: 12, slots: [{ slotIdx: 1, samples: 2, pp: 12 }] },
          '2026-12-21': { totalPp: 16, slots: [{ slotIdx: 2, samples: 2, pp: 16 }] }
        },
        weeklyCapacity: {
          approxTotalTokens: 45_000_000,
          tokensPerPp: 450_000,
          matchedPp: 20,
          unmatchedPp: 0,
          pricedPp: 20,
          intervals: 4,
          matchedTokens: 9_000_000,
          startDayYmd: '2026-12-15',
          endDayYmd: '2026-12-21',
          priceDate: '2026-12-21',
          models: [
            { modelKey: 'gemini-4-helium', equivalentTokens: 42_000_000 },
            { modelKey: 'gemini-helium', equivalentTokens: 41_000_000 },
            { modelKey: 'claude-opus-4-7', equivalentTokens: 18_000_000 }
          ]
        }
      },
      shared_gemini_helium: {
        dailyMap: {
          '2026-12-20': { totalPp: 8, slots: [{ slotIdx: 0, samples: 1, pp: 8 }] },
          '2026-12-21': { totalPp: 14, slots: [{ slotIdx: 1, samples: 1, pp: 14 }] }
        },
        weeklyCapacity: {
          approxTotalTokens: 36_000_000,
          tokensPerPp: 360_000,
          matchedPp: 14,
          unmatchedPp: 0,
          pricedPp: 14,
          intervals: 2,
          matchedTokens: 5_040_000,
          startDayYmd: '2026-12-18',
          endDayYmd: '2026-12-21',
          priceDate: '2026-12-21',
          models: [
            { modelKey: 'gemini-4-helium', equivalentTokens: 36_000_000 }
          ]
        }
      },
      shared_3p_pool: {
        dailyMap: {
          '2026-12-21': { totalPp: 9, slots: [{ slotIdx: 0, samples: 1, pp: 9 }] }
        }
      }
    }
  };
}

test('R19-07 1/3: ledger, summarize, parts, series and resolveWindowRate close cacheWrite tokens 100%', () => {
  const api = createUsageBillingCenter({
    price: (r) => ({
      cacheReadCostUSD: r.cache * 0.000001,
      inputCostUSD: r.input * 0.000003,
      cacheWriteCostUSD: r.cacheWrite * 0.00000375,
      outputCostUSD: r.output * 0.000015
    })
  });
  const raw = {
    usageBilling: {
      labels: ['acct_a', 'chat_1', 'Claude Opus 4.7', 'High', 'shared_3p_pool'],
      calls: [
        [NOW - HOUR, 0, 1, 2, 3, 4, 1, 1000, 500, 300, 0.3445, 90000],
        [NOW - 2 * HOUR, 0, 1, 2, 3, 4, 0, 400, 200, 100, 0.01, -50]
      ]
    }
  };
  const rows = api.ledger(raw, { accountScopeKey: 'acct_a' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].cacheWrite, 90000);
  assert.equal(rows[0].tokens, 91800);
  assert.equal(rows[1].cacheWrite, 0);
  assert.equal(rows[1].tokens, 700);

  const summary = api.summarize(rows);
  assert.equal(summary.tokens, 92500);

  const tokenParts0 = api.parts(rows[0], 'tokens');
  assert.deepEqual(tokenParts0, [1000, 90500, 300]);
  assert.equal(tokenParts0.reduce((a, b) => a + b, 0), rows[0].tokens);

  const costParts0 = api.parts(rows[0], 'cost');
  assert.equal(costParts0.length, 3);
  assert.ok(costParts0[1] > costParts0[0] + costParts0[2]);
  assert.ok(Math.abs(costParts0.reduce((a, b) => a + b, 0) - rows[0].cost) < 1e-9);

  for (const group of ['parts', 'source', 'model', 'effort', 'feature', 'trigger']) {
    const s = api.series(rows, { span: 7, page: 0, group, metric: 'tokens' }, NOW);
    const total = [...s.totals.values()].reduce((a, b) => a + b, 0);
    assert.equal(total, 92500, `group=${group} must match total tokens including cacheWrite`);
  }

  const win = {
    pool: 'shared_3p_pool:five',
    key: 'shared_3p_pool',
    kind: 'five',
    remaining: 90,
    start: NOW - 3 * HOUR,
    end: NOW + 2 * HOUR,
    valid: true,
    shared: false
  };
  const resolved = api.resolveWindowRate({
    rows,
    now: NOW,
    intervals: [],
    active: { accountScopeKey: 'acct_a' },
    accounts: [],
    price: {},
    raw
  }, win);
  assert.equal(resolved.level, 1);
  assert.ok(Math.abs(resolved.rate - (10 / 92500)) < 1e-12);
});

test('R19-07 2/3: windows() maps shared_gemini_helium to Gemini Helium without leaking raw pool keys', () => {
  const api = createUsageBillingCenter({});
  const snap = {
    pools: [
      {
        poolKey: 'shared_gemini_helium',
        buckets: [{ windowKey: '5h', remainingFraction: 0.85, resetAtMs: NOW + 2 * HOUR }]
      },
      {
        poolKey: 'shared_gemini_carbon',
        buckets: [{ windowKey: 'weekly', remainingFraction: 0.72, resetAtMs: NOW + 24 * HOUR }]
      },
      {
        poolKey: 'shared_gemini_argon',
        buckets: [{ windowKey: '5h', remainingFraction: 0.91, resetAtMs: NOW + 3 * HOUR }]
      }
    ]
  };
  const limits = api.windows(snap, NOW);
  assert.equal(limits.find((w) => w.key === 'shared_gemini_helium')?.label, 'Gemini Helium');
  assert.equal(limits.find((w) => w.key === 'shared_gemini_carbon')?.label, 'Gemini Carbon');
  assert.equal(limits.find((w) => w.key === 'shared_gemini_argon')?.label, 'Gemini Argon');
});

test('R19-07 3/3: placeThumbs batches all geometry reads before writes and advances transitions via single rAF without getBoundingClientRect reflow', () => {
  const sb = createBillingThumbDomSandbox();
  const billing = sb.ctx.createUsageBillingCenter({
    read: () => ({
      scope: 'acct_a',
      accounts: [{ isActive: true, accountScopeKey: 'acct_a', email: 'a@example.com' }],
      snapshot: { pools: [], fetchedAtMs: NOW },
      intervals: [],
      raw: { usageBilling: { labels: [], calls: [] } }
    }),
    preferences: () => ({}),
    now: () => NOW,
    t: (_k, fb) => fb || _k
  });

  const handle = billing.mount(sb.host, { account: 'acct_a' });
  assert.equal(sb.getGcrCallsOnThumb(), 0);
  const firstWriteIdx1 = sb.ops.findIndex((o) => o.kind === 'write');
  const lastReadIdx1 = sb.ops.map((o, i) => (o.kind === 'read' ? i : -1)).filter((i) => i >= 0).pop();
  assert.ok(lastReadIdx1 >= 0 && firstWriteIdx1 > lastReadIdx1, 'all offset reads must finish before any DOM or style write');
  assert.equal(sb.getPendingRafCount(), 1);
  assert.equal(sb.flushRaf(), 1);
  for (const thumb of sb.root.querySelectorAll('.ub-seg-thumb')) {
    assert.equal(thumb.classList.contains('ub-seg-no-anim'), false);
  }

  sb.clearOps();
  sb.setSegSpecs([
    { key: 'tab', buttons: [{ active: false, left: 3, width: 64 }, { active: true, left: 67, width: 76 }] },
    { key: 'period', buttons: [{ active: true, left: 3, width: 52 }, { active: false, left: 55, width: 60 }] },
    { key: 'schedule', buttons: [{ active: true, left: 3, width: 70 }, { active: false, left: 73, width: 58 }] }
  ]);
  handle.render({ force: true });

  assert.equal(sb.getGcrCallsOnThumb(), 0, 'placeThumbs must never trigger forced getBoundingClientRect reflow');
  const firstWriteIdx2 = sb.ops.findIndex((o) => o.kind === 'write');
  const lastReadIdx2 = sb.ops.map((o, i) => (o.kind === 'read' ? i : -1)).filter((i) => i >= 0).pop();
  assert.ok(lastReadIdx2 >= 0 && firstWriteIdx2 > lastReadIdx2, 'second render must keep strict read-batch then write-batch order');

  const tabThumb = sb.root.querySelectorAll('.seg')[0].querySelector('.ub-seg-thumb');
  assert.equal(tabThumb.classList.contains('ub-seg-no-anim'), true);
  assert.equal(tabThumb.style.transform, 'translate3d(3px,0,0)');
  assert.equal(tabThumb.style.width, '64px');
  assert.equal(sb.getPendingRafCount(), 1);

  assert.equal(sb.flushRaf(), 1);
  assert.equal(tabThumb.classList.contains('ub-seg-no-anim'), false);
  assert.equal(tabThumb.style.transform, 'translate3d(67px,0,0)');
  assert.equal(tabThumb.style.width, '76px');

  sb.clearOps();
  handle.render({ force: true });
  assert.equal(sb.getPendingRafCount(), 1);
  handle.destroy();
  assert.ok(sb.getCancelledRafCount() >= 1);
});

test('R19-08 1/4: poolDisplayName and capacity model table map shared_gemini_helium, gemini-4-helium and claude-opus-4-7 cleanly', () => {
  const env = createQuotaActivityTestEnv();
  const wrap = env.doc.createElement('div');
  const hdr = env.doc.createElement('div');
  const winNav = env.doc.createElement('div');
  const titleEl = env.doc.createElement('h2');
  const firstBadge = env.doc.createElement('span');
  const footerEl = env.doc.createElement('div');

  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_classic' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota', activityPool: 'shared_gemini_helium' } },
    data: { todayStr: '2026-12-21', quotaLedger: buildQuotaLedgerFixture('acct_alpha') }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  activity.header(hdr, winNav, titleEl, firstBadge);
  const poolLabel = hdr.querySelector('.om-qa-pool-label');
  assert.equal(poolLabel.textContent, 'Gemini Helium');
  const optTexts = hdr.querySelectorAll('.om-qa-pool-opt-text').map((el) => el.textContent);
  assert.ok(optTexts.includes('Gemini Helium'));
  assert.ok(!optTexts.includes('shared_gemini_helium'));

  st.opts.navState.activityPool = 'shared_gemini_main';
  activity.renderFooterExtras(footerEl);
  const footerText = footerEl.textContent;
  assert.ok(footerText.includes('Gemini 4 Helium'));

  const mainActivity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap: env.doc.createElement('div'),
    st: {
      ...st,
      opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota', activityPool: 'shared_gemini_main' } }
    },
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });
  const mainFooter = env.doc.createElement('div');
  mainActivity.renderFooterExtras(mainFooter);
  const bdiLabels = mainFooter.querySelectorAll('bdi').map((el) => el.textContent);
  assert.deepEqual(bdiLabels, ['Gemini 4 Helium', 'Gemini Helium', 'Claude Opus 4.7']);

  activity.destroy();
  mainActivity.destroy();
});

test('R19-08 2/4: renderPaletteThresholdBar isolates per-input IME composing state, clears on blur and guards keydown isComposing/keyCode 229', () => {
  const env = createQuotaActivityTestEnv();
  const wrap = env.doc.createElement('div');
  const editor = env.doc.createElement('div');
  const previews = [];
  const commits = [];
  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_2' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: {
      todayStr: '2026-12-21',
      navState: { activityMetric: 'quota', activityPool: 'shared_gemini_main' },
      quotaHeatThresholdConfig: { mode: 'custom', thresholdsPct: [5, 15, 25] }
    },
    data: { todayStr: '2026-12-21', quotaLedger: buildQuotaLedgerFixture('acct_ime') }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  activity.renderPaletteThresholdBar(editor, '2026-12-21', {
    copy: { thresholdBaseLabel: 'Scale', thresholdCutsLabel: 'Cuts (M)' },
    onPreview: (spec) => previews.push(spec),
    onCommit: (sel) => commits.push(sel)
  });

  const inputs = editor.querySelectorAll('[data-quota-cut]');
  assert.equal(inputs.length, 3);

  inputs[0].fire('compositionstart');
  inputs[0].value = '6';
  inputs[0].fire('input');
  assert.equal(previews.length, 0, 'composing input 0 must not trigger live preview');
  inputs[0].fire('keydown', { key: 'Enter' });
  assert.equal(commits.length, 0, 'composing input 0 must not submit on Enter');

  inputs[1].value = '18';
  inputs[1].fire('input');
  assert.equal(previews.length, 1, 'input 1 must remain unblocked while input 0 is composing');

  inputs[1].fire('keydown', { key: 'Enter', isComposing: true });
  assert.equal(commits.length, 0, 'keydown with ev.isComposing must be guarded');
  inputs[1].fire('keydown', { key: 'Enter', keyCode: 229 });
  assert.equal(commits.length, 0, 'keydown with ev.keyCode === 229 must be guarded');

  inputs[0].blur();
  assert.equal(previews.length, 2, 'blur must clear stuck composing state on input 0');
  inputs[0].fire('keydown', { key: 'Enter' });
  assert.equal(commits.length, 1, 'Enter must commit cleanly after blur clears composing');
  assert.deepEqual(JSON.parse(JSON.stringify(activity.getThresholdConfig())), { mode: 'custom', thresholdsPct: [6, 18, 25] });

  activity.destroy();
});

test('R19-08 3/4: threshold save failure rolls back cleanly and account switching resets in-memory draft without cross-account leakage', async () => {
  let bridgeMode = 'fail_ok_false';
  const pendingResolvers = [];
  const env = createQuotaActivityTestEnv({
    saveBridge: () => {
      if (bridgeMode === 'fail_ok_false') return Promise.resolve({ ok: false });
      if (bridgeMode === 'throw') return Promise.reject(new Error('disk_readonly'));
      if (bridgeMode === 'deferred') {
        return new Promise((resolve) => { pendingResolvers.push(resolve); });
      }
      return Promise.resolve({ ok: true });
    }
  });
  const wrap = env.doc.createElement('div');
  let renderCount = 0;
  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_2' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: {
      todayStr: '2026-12-21',
      navState: { activityMetric: 'quota', activityPool: 'shared_gemini_main' },
      quotaHeatThresholdConfig: { mode: 'custom', thresholdsPct: [5, 15, 25] }
    },
    data: { todayStr: '2026-12-21', quotaLedger: buildQuotaLedgerFixture('acct_alpha') }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() { renderCount += 1; },
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });
  const editor = env.doc.createElement('div');
  activity.renderPaletteThresholdBar(editor, '2026-12-21', {
    copy: { thresholdBaseLabel: 'Scale', thresholdCutsLabel: 'Cuts (%)' },
    onPreview() {},
    onCommit() { renderCount += 1; }
  });

  const inputs = editor.querySelectorAll('[data-quota-cut]');
  inputs[0].value = '2';
  inputs[1].value = '9';
  inputs[2].value = '19';
  inputs[2].fire('keydown', { key: 'Enter' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.deepEqual(JSON.parse(JSON.stringify(activity.getThresholdConfig())), { mode: 'custom', thresholdsPct: [5, 15, 25] });
  assert.deepEqual(inputs.map((i) => i.value), ['5', '15', '25']);
  assert.deepEqual(
    JSON.parse(env.store.get('ag_quota_heat_threshold_config_v1')),
    { mode: 'custom', thresholdsPct: [5, 15, 25] }
  );

  bridgeMode = 'throw';
  activity.setThresholdConfig({ mode: 'custom', thresholdsPct: [3, 12, 22] });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(JSON.parse(JSON.stringify(activity.getThresholdConfig())), { mode: 'custom', thresholdsPct: [5, 15, 25] });
  assert.equal(env.context.omQuotaRestoreThresholdConfig({ mode: 'custom', thresholdsPct: [4, 14, 28] }), true);

  bridgeMode = 'deferred';
  inputs[0].value = '1';
  inputs[1].value = '7';
  inputs[2].value = '14';
  activity.setThresholdConfig({ mode: 'custom', thresholdsPct: [1, 7, 14] });
  assert.equal(pendingResolvers.length, 1);

  st.data = { todayStr: '2026-12-21', quotaLedger: buildQuotaLedgerFixture('acct_beta') };
  st.opts.quotaHeatThresholdConfig = { mode: 'absolute', thresholdsPct: [5, 15, 25] };
  activity.bounds({ todayStr: '2026-12-21', earliestDate: '2026-12-01', hasFirstUse: true });

  assert.deepEqual(JSON.parse(JSON.stringify(activity.getThresholdConfig())), { mode: 'absolute', thresholdsPct: [5, 15, 25] });
  assert.deepEqual(inputs.map((i) => i.value), ['5', '15', '25']);

  pendingResolvers.shift()({ ok: true });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    JSON.parse(JSON.stringify(activity.getThresholdConfig())),
    { mode: 'absolute', thresholdsPct: [5, 15, 25] },
    'stale save completion from previous account must not leak into switched account'
  );
  assert.ok(renderCount > 0);
  activity.destroy();
});

test('R19-08 4/4: openCal auto-focuses calendar day, navigates via Arrow keys including month rollover, and binds single pointerdown when PointerEvent exists', () => {
  const env = createQuotaActivityTestEnv({ withPointerEvent: true });
  const wrap = env.doc.createElement('div');
  const stage = env.doc.createElement('div');
  wrap.appendChild(stage);

  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota', activityPool: 'shared_gemini_main' } },
    data: { todayStr: '2026-12-21', firstUseDate: '2026-11-28', quotaLedger: buildQuotaLedgerFixture('acct_cal') }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  activity.drawLines(stage, {
    today: new env.context.Date(2026, 11, 21, 10, 0, 0),
    firstDate: new env.context.Date(2026, 10, 28, 10, 0, 0)
  });

  const dateTrigger = stage.querySelector('[data-qa-compare-date="true"]');
  const popover = stage.querySelector('[data-qa-date-popover="true"]');
  assert.ok(dateTrigger && popover);

  const pointerBeforeOpen = env.countDocListeners('pointerdown');
  dateTrigger.click();
  assert.equal(popover.hidden, false);
  assert.equal(env.countDocListeners('pointerdown') - pointerBeforeOpen, 1, 'PointerEvent environment must bind single pointerdown listener');
  assert.equal(env.countDocListeners('mousedown'), 0, 'PointerEvent environment must not double-bind mousedown');

  const initialFocus = env.getFocused();
  assert.ok(initialFocus, 'openCal must move focus into the calendar grid');
  assert.equal(initialFocus.getAttribute('data-qa-cal-day'), '2026-12-19');
  assert.equal(initialFocus.tabIndex, 0);

  initialFocus.fire('keydown', { key: 'ArrowLeft' });
  assert.equal(env.getFocused().getAttribute('data-qa-cal-day'), '2026-12-18');
  assert.equal(env.getFocused().tabIndex, 0);
  assert.equal(initialFocus.tabIndex, -1);

  env.getFocused().fire('keydown', { key: 'ArrowRight' });
  assert.equal(env.getFocused().getAttribute('data-qa-cal-day'), '2026-12-19');

  env.getFocused().fire('keydown', { key: 'ArrowUp' });
  assert.equal(env.getFocused().getAttribute('data-qa-cal-day'), '2026-12-12');

  env.getFocused().fire('keydown', { key: 'ArrowDown' });
  assert.equal(env.getFocused().getAttribute('data-qa-cal-day'), '2026-12-19');

  env.getFocused().fire('keydown', { key: 'ArrowUp' });
  env.getFocused().fire('keydown', { key: 'ArrowUp' });
  env.getFocused().fire('keydown', { key: 'ArrowUp' });
  assert.equal(env.getFocused().getAttribute('data-qa-cal-day'), '2026-11-28', 'ArrowUp across month boundary rolls month and clamps to minDate');

  env.getFocused().fire('keydown', { key: 'Enter' });
  assert.equal(popover.hidden, true);
  assert.equal(dateTrigger.value, '2026-11-28');
  assert.equal(env.getFocused(), dateTrigger);
  assert.equal(env.countDocListeners('pointerdown'), pointerBeforeOpen);

  activity.destroy();
});
