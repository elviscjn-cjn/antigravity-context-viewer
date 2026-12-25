'use strict';

process.env.AG_METER_TEST_MODE = '1';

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

function createBillingDomSandbox(opts = {}) {
  const winListeners = {};
  const docListeners = {};
  const intervalCallbacks = [];
  let rafSeq = 0;
  const rafQueue = new Map();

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
    for (const m of s.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      const val = el.getAttribute(m[1]);
      if (m[2] === undefined) {
        if (val == null) return false;
      } else if (val !== m[2]) {
        return false;
      }
    }
    const stripped = s.replace(/\[[^\]]*\]/g, '');
    const tagMatch = stripped.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch && el.tagName !== tagMatch[1].toLowerCase()) return false;
    for (const m of stripped.matchAll(/#([\w-]+)/g)) {
      if (el.id !== m[1]) return false;
    }
    for (const m of stripped.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(m[1])) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    return selector.split(',').some(part => {
      const tokens = part.trim().match(/(?:\[[^\]]*\]|[^\s])+/g) || [];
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
      fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h }); },
      beginPath() { ops.push({ op: 'beginPath' }); },
      rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
      roundRect(x, y, w, h, r) { ops.push({ op: 'roundRect', x, y, w, h, r }); },
      clip() { ops.push({ op: 'clip' }); },
      fill() { ops.push({ op: 'fill' }); },
      stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle }); },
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
      this._clientHeight = this.tagName === 'canvas' ? 176 : 600;
      this.width = 0;
      this.height = 0;
      this.offsetWidth = 120;
      this.offsetLeft = 0;
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this._ctx = null;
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
    remove() {
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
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
        top._text += decoded;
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
  doc.body = new MockNode('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    devicePixelRatio: 1,
    screenX: opts.screenX ?? 100,
    screenY: opts.screenY ?? 80,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) {
      for (const fn of (winListeners[ev.type] || []).slice()) fn(ev);
      return true;
    },
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    }
  };
  doc.defaultView = win;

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
    Array,
    Object,
    Number,
    String,
    JSON,
    Promise,
    Blob,
    URL: {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => {}
    },
    CSS: { escape: s => String(s) },
    document: doc,
    window: win,
    matchMedia: win.matchMedia,
    getComputedStyle: () => ({
      color: '#ececef',
      fontFamily: 'system-ui',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      getPropertyValue: () => ''
    }),
    ResizeObserver: FakeResizeObserver,
    setInterval(fn) {
      const id = intervalCallbacks.length + 1;
      intervalCallbacks.push({ id, fn, active: true });
      return id;
    },
    clearInterval(id) {
      const item = intervalCallbacks.find(x => x.id === id);
      if (item) item.active = false;
    },
    setTimeout,
    clearTimeout,
    queueMicrotask,
    requestAnimationFrame(fn) {
      const id = ++rafSeq;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    }
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(`${BILLING_SRC}\nthis.createUsageBillingCenter = createUsageBillingCenter;`, ctx, { filename: 'usage-billing-center.js' });

  return {
    createUsageBillingCenter: sandbox.createUsageBillingCenter,
    doc,
    win,
    winListeners,
    docListeners,
    triggerIntervals() {
      for (const item of intervalCallbacks) {
        if (item.active) item.fn();
      }
    },
    flushRaf() {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of entries) fn();
    }
  };
}

function buildBillingPayload(now, overrides = {}) {
  const scope = overrides.scope || 'acct_a11ce00000000001';
  const remaining = overrides.remaining ?? 0.86;
  const labels = overrides.labels || [
    scope,
    'sess-1',
    'sess-2',
    'Gemini 4 Neon',
    'Claude Sonnet 4.6',
    'High',
    'shared_gemini_main',
    'chat'
  ];
  const calls = overrides.calls || [
    [now - 6 * HOUR, 0, 1, 3, 5, 6, 1, 1000, 500, 200, 0.05, 0, 3, [4, 2, 1, 3], 110, 7],
    [now - 2 * DAY, 0, 1, 3, 5, 6, 0, 1200, 600, 300, 0.08, 0, 3, [3, 1, 0, 2], 120, 7],
    [now - 3 * DAY, 0, 2, 4, 5, 6, 1, 800, 400, 150, 0.04, 0, 4, [2, 3, 2, 1], 95, 7],
    [now - 10 * DAY, 0, 2, 4, 5, 6, 0, 900, 500, 200, 0.06, 0, 4, [5, 4, 0, 0], 105, 7]
  ];
  const snapshot = {
    fetchedAtMs: now - 60000,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        remainingFraction: remaining,
        buckets: [
          { windowKey: '5h', remainingFraction: remaining, resetAtMs: now + 3 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.92, resetAtMs: now + 5 * DAY }
        ]
      }
    ]
  };
  return {
    scope,
    snapshot,
    plan: { tierName: 'Google AI Pro', tierKey: 'pro', actualPricePaid: 19.99, currency: 'USD', email: 'alice@example.com' },
    accounts: [
      {
        isActive: true,
        accountScopeKey: scope,
        email: 'alice@example.com',
        quotaSnapshot: snapshot,
        lastQuotaUpdatedAtMs: snapshot.fetchedAtMs
      }
    ],
    intervals: [],
    raw: {
      usageBilling: { labels, calls }
    }
  };
}

test('R31-07A: line chart filter chips keep card header .lc-total synchronized on click and rerender', () => {
  const env = createBillingDomSandbox();
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const payload = buildBillingPayload(now);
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
    ctrl.state.toolSpan = 7;
    ctrl.state.msgSpan = 7;
    ctrl.state.msgGroup = 'model';
    ctrl.render({ tabChanged: true });

    const ub = host.shadowRoot.querySelector('.ub');
    const toolTotalEl = ub.querySelector('[data-lc="tools"] .lc-total');
    const toolCanvasBefore = ub.querySelector('[data-lc-canvas="tools"]');
    assert.equal(toolTotalEl.textContent, '24');

    const fileChip = ub.querySelector('[data-action="toolKey:file"]');
    const terminalChip = ub.querySelector('[data-action="toolKey:terminal"]');
    const browserChip = ub.querySelector('[data-action="toolKey:browser"]');
    const mcpChip = ub.querySelector('[data-action="toolKey:mcp"]');
    assert.ok(fileChip && terminalChip && browserChip && mcpChip);

    const paintsBeforeClick = toolCanvasBefore.pg.perf.paintCount;
    fileChip.click();
    assert.equal(fileChip.getAttribute('aria-pressed'), 'false');
    assert.equal(ub.querySelector('[data-lc-canvas="tools"]'), toolCanvasBefore);
    assert.equal(toolCanvasBefore.pg.perf.paintCount, paintsBeforeClick + 1);
    assert.equal(toolTotalEl.textContent, '15');

    terminalChip.click();
    assert.equal(toolTotalEl.textContent, '9');

    browserChip.click();
    mcpChip.click();
    assert.equal(toolTotalEl.textContent, '0');

    fileChip.click();
    assert.equal(fileChip.getAttribute('aria-pressed'), 'true');
    assert.equal(toolTotalEl.textContent, '9');

    ub.querySelector('[data-action="toolSpan:30"]').click();
    const toolTotalAfter30d = ub.querySelector('[data-lc="tools"] .lc-total');
    assert.equal(toolTotalAfter30d.textContent, '14');

    const msgTotalEl = ub.querySelector('[data-lc="messages"] .lc-total');
    assert.equal(msgTotalEl.textContent, '3');

    const geminiChip = ub.querySelector('[data-action="msgKey:Gemini 4 Neon"]');
    const claudeChip = ub.querySelector('[data-action="msgKey:Claude Sonnet 4.6"]');
    assert.ok(geminiChip && claudeChip);

    geminiChip.click();
    assert.equal(geminiChip.getAttribute('aria-pressed'), 'false');
    assert.equal(msgTotalEl.textContent, '1');

    claudeChip.click();
    assert.equal(msgTotalEl.textContent, '0');

    geminiChip.click();
    assert.equal(msgTotalEl.textContent, '2');

    ub.querySelector('[data-action="msgGroup:surface"]').click();
    const msgSurfaceTotalEl = ub.querySelector('[data-lc="messages"] .lc-total');
    assert.equal(msgSurfaceTotalEl.textContent, '3');

    const desktopChip = ub.querySelector('[data-action="msgKey:desktop"]');
    assert.ok(desktopChip);
    desktopChip.click();
    assert.equal(msgSurfaceTotalEl.textContent, '1');

    desktopChip.click();
    assert.equal(msgSurfaceTotalEl.textContent, '3');
  } finally {
    ctrl.destroy();
  }
});

test('R31-07B: max reasoning effort maps to xhigh and classifyTier recognizes TEAM_PREMIUM, ENTERPRISE 5x and PLUS', () => {
  const createUsageBillingCenter = new Function(BILLING_SRC + '; return createUsageBillingCenter')();
  const api = createUsageBillingCenter({});
  const now = Date.UTC(2026, 11, 20, 10, 0, 0);

  assert.equal(api.family('Claude Opus 4.6 (Max)'), 'Claude Opus 4.6');
  assert.equal(api.family('Claude Opus 4.6 (Thinking, Max)'), 'Claude Opus 4.6');
  assert.equal(api.family('Gemini 4 Neon - Max'), 'Gemini 4 Neon');

  const labels = [
    'acct_effort',
    'sess-a',
    'Claude Opus 4.6',
    'Claude Opus 4.6 (Max)',
    'Gemini 4 Neon (Thinking, Max)',
    'Gemini 4 Neon',
    'max',
    'MAX',
    '\u6700\u9ad8',
    '',
    'High',
    'Low',
    'shared_gemini_main'
  ];
  const raw = {
    usageBilling: {
      labels,
      calls: [
        [now, 0, 1, 2, 6, 12, 1, 100, 200, 100, 0.05],
        [now, 0, 1, 2, 7, 12, 1, 100, 100, 100, 0.04],
        [now, 0, 1, 3, 9, 12, 1, 200, 200, 100, 0.06],
        [now, 0, 1, 4, 9, 12, 1, 150, 150, 100, 0.05],
        [now, 0, 1, 5, 8, 12, 1, 120, 180, 100, 0.04],
        [now, 0, 1, 5, 10, 12, 1, 50, 50, 50, 0.02],
        [now, 0, 1, 5, 11, 12, 1, 40, 40, 20, 0.01],
        [now, 0, 1, 5, 9, 12, 1, 30, 30, 10, 0.01]
      ]
    }
  };
  const rows = api.ledger(raw, { accountScopeKey: 'acct_effort' });
  assert.deepEqual(
    rows.map(r => r.effort),
    ['xhigh', 'xhigh', 'xhigh', 'xhigh', 'xhigh', 'high', 'light', 'standard']
  );

  const byEffort = api.series(rows, { span: 7, page: 0, group: 'effort', metric: 'tokens' }, now);
  assert.equal(byEffort.totals.get('xhigh'), 400 + 300 + 500 + 400 + 400);
  assert.equal(byEffort.totals.get('standard'), 70);

  assert.deepEqual(api.classifyTier({ tierCode: 'TEAM_PREMIUM' }), { tier: 'team_premium', multiplier: 5 });
  assert.deepEqual(api.classifyTier({ tierSpecKey: 'team_premium', tierName: 'Team Premium' }), { tier: 'team_premium', multiplier: 5 });
  assert.deepEqual(api.classifyTier({ teamsTier: 'teams_tier_premium' }), { tier: 'team_premium', multiplier: 5 });

  assert.deepEqual(api.classifyTier({ tierCode: 'ENTERPRISE' }), { tier: 'enterprise', multiplier: 5 });
  assert.deepEqual(api.classifyTier({ tierName: 'Gemini Enterprise' }), { tier: 'enterprise', multiplier: 5 });
  assert.deepEqual(api.classifyTier({ tierSpecKey: 'enterprise', multiplier: 10 }), { tier: 'enterprise', multiplier: 10 });

  assert.deepEqual(api.classifyTier({ tierCode: 'PLUS' }), { tier: 'plus', multiplier: 1 });
  assert.deepEqual(api.classifyTier({ tierName: 'Google AI Plus' }), { tier: 'plus', multiplier: 1 });
  assert.deepEqual(api.classifyTier({ tierId: 'g1-plus-tier' }), { tier: 'plus', multiplier: 1 });
  assert.deepEqual(api.classifyTier({ teamsTier: 'teams_tier_plus' }), { tier: 'plus', multiplier: 1 });

  assert.deepEqual(api.classifyTier({ tierName: 'Google AI Ultra (20x)' }), { tier: 'ultra', multiplier: 20 });
  assert.deepEqual(api.classifyTier({ tierName: 'Google AI Ultra (5x)' }), { tier: 'ultra', multiplier: 5 });
  assert.deepEqual(api.classifyTier({ tierCode: 'FREE' }), { tier: 'free', multiplier: 1 });
  assert.deepEqual(api.classifyTier({ tierCode: 'PRO' }), { tier: 'pro', multiplier: 1 });

  const proWeekCap = api.tierBaseCapacity({ tier: 'pro', multiplier: 1 }, 'week');
  const proFiveCap = api.tierBaseCapacity({ tier: 'pro', multiplier: 1 }, 'five');
  assert.equal(api.tierBaseCapacity(api.classifyTier({ tierCode: 'TEAM_PREMIUM' }), 'week'), proWeekCap * 5);
  assert.equal(api.tierBaseCapacity(api.classifyTier({ tierCode: 'TEAM_PREMIUM' }), 'five'), proFiveCap * 5);
  assert.equal(api.tierBaseCapacity(api.classifyTier({ tierCode: 'ENTERPRISE' }), 'week'), proWeekCap * 5);
  assert.equal(api.tierBaseCapacity(api.classifyTier({ tierCode: 'ENTERPRISE' }), 'five'), proFiveCap * 5);
  assert.equal(api.tierBaseCapacity({ tier: 'enterprise', multiplier: 1 }, 'week'), proWeekCap * 5);

  const wWeek = { valid: true, shared: false, key: 'shared_gemini_main', kind: 'week', remaining: 100, start: now - DAY, end: now + 6 * DAY };
  const tpRate = api.resolveWindowRate({
    rows: [],
    now,
    intervals: [],
    active: { accountScopeKey: 'acct_tp', tierCode: 'TEAM_PREMIUM' },
    accounts: [{ accountScopeKey: 'acct_pro', tierCode: 'PRO', quotaSnapshot: { pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: 'weekly', tokenEstimate: { estTotalTokens: 75000000 } }] }] } }],
    price: { tierCode: 'TEAM_PREMIUM' }
  }, wWeek);
  assert.equal(tpRate.level, 4);
  assert.equal(tpRate.rate, 100 / (proWeekCap * 5));

  const entRate = api.resolveWindowRate({
    rows: [],
    now,
    intervals: [],
    active: { accountScopeKey: 'acct_ent', tierCode: 'ENTERPRISE' },
    accounts: [{ accountScopeKey: 'acct_pro', tierCode: 'PRO', quotaSnapshot: { pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: 'weekly', tokenEstimate: { estTotalTokens: 75000000 } }] }] } }],
    price: { tierCode: 'ENTERPRISE' }
  }, wWeek);
  assert.equal(entRate.level, 4);
  assert.equal(entRate.rate, 100 / (proWeekCap * 5));

  const plusRate = api.resolveWindowRate({
    rows: [],
    now,
    intervals: [],
    active: { accountScopeKey: 'acct_plus', tierCode: 'PLUS' },
    accounts: [{ accountScopeKey: 'acct_pro', tierCode: 'PRO', quotaSnapshot: { pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: 'weekly', tokenEstimate: { estTotalTokens: 60000000 } }] }] } }],
    price: { tierCode: 'PLUS' }
  }, wWeek);
  assert.equal(plusRate.level, 4);
  assert.equal(plusRate.rate, 100 / proWeekCap);
});

test('R31-07C: Windows -30000 offscreen minimization suspends 30s polling and repaints until window focus wake-up', () => {
  const env = createBillingDomSandbox({ screenX: 120, screenY: 90 });
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  let remaining = 0.86;
  let readCount = 0;
  let isLightTheme = false;

  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => {
      readCount += 1;
      return buildBillingPayload(now, { remaining });
    }
  });

  const ctrl = api.mount(host, { light: () => isLightTheme });
  try {
    const ub = host.shadowRoot.querySelector('.ub');
    const bhCanvas = ub.querySelector('.bh-canvas');
    assert.ok(bhCanvas);
    assert.equal(ctrl.isHostVisible(), true);
    assert.equal(ub.classList.contains('light'), false);

    env.win.screenX = -1920;
    env.win.screenY = 0;
    assert.equal(ctrl.isHostVisible(), true);

    env.win.screenX = -32000;
    env.win.screenY = -32000;
    assert.equal(env.doc.hidden, false);
    assert.equal(ctrl.isHostVisible(), false);

    env.win.screenX = -30000;
    env.win.screenY = 100;
    assert.equal(ctrl.isHostVisible(), false);

    env.win.screenX = 100;
    env.win.screenY = -32000;
    assert.equal(ctrl.isHostVisible(), false);

    const readsBeforeMin = readCount;
    const paintsBeforeMin = bhCanvas.pg.perf.paintCount;

    remaining = 0.64;
    isLightTheme = true;
    env.triggerIntervals();
    env.triggerIntervals();
    ctrl.refreshQuotaStatus();
    env.win.dispatchEvent({ type: 'ag-host-theme-palette-change', detail: {} });

    assert.equal(readCount, readsBeforeMin);
    assert.equal(bhCanvas.pg.perf.paintCount, paintsBeforeMin);

    env.win.screenX = 120;
    env.win.screenY = 90;
    assert.equal(ctrl.isHostVisible(), true);

    env.win.dispatchEvent({ type: 'focus' });
    assert.equal(readCount, readsBeforeMin + 1);
    assert.equal(ub.classList.contains('light'), true);
    assert.equal(ub.querySelector('.bh-v').textContent, '64%');

    const canvasAfterPollWake = ub.querySelector('.bh-canvas');
    const paintsAfterWake = canvasAfterPollWake.pg.perf.paintCount;
    const readsAfterWake = readCount;

    env.win.screenX = -32000;
    env.win.screenY = -32000;
    isLightTheme = false;
    env.win.dispatchEvent({ type: 'ag-host-theme-palette-change', detail: {} });
    assert.equal(canvasAfterPollWake.pg.perf.paintCount, paintsAfterWake);

    env.win.screenX = 120;
    env.win.screenY = 90;
    env.win.dispatchEvent({ type: 'focus' });
    assert.equal(readCount, readsAfterWake);
    assert.equal(ub.classList.contains('light'), false);
    assert.equal(canvasAfterPollWake.pg.perf.paintCount, paintsAfterWake + 1);
  } finally {
    const focusListenersBeforeDestroy = (env.winListeners.focus || []).length;
    assert.equal(focusListenersBeforeDestroy, 1);
    ctrl.destroy();
    assert.equal((env.winListeners.focus || []).length, 0);
  }
});

test('R31-07D: preserves buildUsageHistoryExport and exportUsage CSV/JSON export flow intact', async () => {
  const env = createBillingDomSandbox();
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const payload = buildBillingPayload(now);
  const exportedRequests = [];
  const api = env.createUsageBillingCenter({
    t: k => k.split('.').pop(),
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => payload,
    exportUsageHistory: async (req) => {
      exportedRequests.push(req);
      return { ok: true, canceled: false, count: req.count, format: req.format };
    }
  });

  const rows = api.ledger(payload.raw, payload.accounts[0]);
  const sd = api.series(rows, { span: 7, page: 0, group: 'model', metric: 'tokens' }, now);
  const csvOut = api.buildUsageHistoryExport(sd, { span: 7, group: 'model', metric: 'tokens' }, 'csv');
  const jsonOut = api.buildUsageHistoryExport(sd, { span: 7, group: 'model', metric: 'tokens' }, 'json');
  assert.equal(csvOut.format, 'csv');
  assert.ok(csvOut.content.startsWith('\uFEFF'));
  assert.equal(jsonOut.format, 'json');
  assert.equal(JSON.parse(jsonOut.content).schemaVersion, 1);

  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const ctrl = api.mount(host);
  try {
    ctrl.state.tab = 'analytics';
    ctrl.render({ tabChanged: true });
    const ub = host.shadowRoot.querySelector('.ub');
    ub.querySelector('[data-action="exportUsage:csv"]').click();
    await new Promise(r => setTimeout(r, 10));
    ub.querySelector('[data-action="exportUsage:json"]').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(exportedRequests.length, 2);
    assert.equal(exportedRequests[0].format, 'csv');
    assert.equal(exportedRequests[1].format, 'json');
  } finally {
    ctrl.destroy();
  }
});
