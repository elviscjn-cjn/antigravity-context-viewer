'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const { createSidebarAccountController } = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));

function createDomEnv() {
  let nowMs = 2000;
  let rafSeq = 0;
  const rafQueue = new Map();

  class FakeClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _fromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _sync() {
      this._owner._className = Array.from(this._set).join(' ');
      if (this._owner._className) this._owner._attrs.set('class', this._owner._className);
      else this._owner._attrs.delete('class');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(String(n));
      this._sync();
    }
    remove(...names) {
      for (const n of names) this._set.delete(String(n));
      this._sync();
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._sync();
      return next;
    }
    contains(name) {
      return this._set.has(String(name));
    }
  }

  function matchSingle(el, token) {
    if (!el || el.nodeType !== 1) return false;
    let rest = String(token || '').trim();
    if (!rest) return false;
    const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
        continue;
      }
      if (rest.startsWith('.')) {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
        continue;
      }
      if (rest.startsWith('[')) {
        const closeIdx = rest.indexOf(']');
        if (closeIdx < 0) return false;
        const inner = rest.slice(1, closeIdx).trim();
        rest = rest.slice(closeIdx + 1);
        const m = inner.match(/^([a-zA-Z0-9_:-]+)(?:="([^"]*)")?$/);
        if (!m) return false;
        const [, attrName, expected] = m;
        if (expected === undefined) {
          if (!el.hasAttribute(attrName)) return false;
        } else if (el.getAttribute(attrName) !== expected) {
          return false;
        }
        continue;
      }
      return false;
    }
    return true;
  }

  function matchesSelector(el, sel) {
    const groups = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const g of groups) {
      const parts = g.split(/\s+/).filter(Boolean);
      if (!parts.length) continue;
      if (!matchSingle(el, parts[parts.length - 1])) continue;
      let cur = el.parentElement;
      let idx = parts.length - 2;
      while (cur && idx >= 0) {
        if (matchSingle(cur, parts[idx])) idx -= 1;
        cur = cur.parentElement;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  function parseHtmlInto(parent, html, doc) {
    const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'stop']);
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(String(html || ''))) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt.trim()) {
          const top = stack[stack.length - 1];
          if (top && top._children.length === 0) top._textContent += txt;
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = m[4] === '/' || VOID_TAGS.has(tag.toLowerCase());
      if (isClose) {
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tag.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const el = doc.createElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? '');
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  class FakeEl {
    constructor(tagName, ownerDoc, nodeType = 1) {
      this.nodeType = nodeType;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this._children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._textContent = '';
      this._className = '';
      this.classList = new FakeClassList(this);
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.style = {
        setProperty(k, v) { this[k] = String(v ?? ''); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.shadowRoot = null;
      this.host = null;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.offsetWidth = 220;
      this.offsetHeight = 36;
    }
    get parentNode() { return this.parentElement; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
        cur = cur.parentElement || cur.host;
      }
      return false;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { if (!v) this.removeAttribute('id'); else this.setAttribute('id', v); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._fromString(this._className);
      if (this._className) this._attrs.set('class', this._className);
      else this._attrs.delete('class');
    }
    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v ?? ''); }
    get children() { return this._children.filter((c) => c.nodeType === 1); }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const els = this.parentElement.children;
      const idx = els.indexOf(this);
      return idx >= 0 ? (els[idx + 1] || null) : null;
    }
    get textContent() {
      if (this._children.length === 0) return this._textContent;
      return this._textContent + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const c of this._children) c.parentElement = null;
      this._children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return ''; }
    set innerHTML(html) {
      for (const c of this._children) c.parentElement = null;
      this._children = [];
      this._textContent = '';
      if (html) parseHtmlInto(this, html, this.ownerDocument);
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'class') {
        this._className = val;
        this.classList._fromString(val);
      } else if (key === 'hidden') {
        this.hidden = val !== 'false';
      }
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'hidden') return this.hidden ? '' : null;
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) {
      const key = String(k);
      if (key === 'hidden') return Boolean(this.hidden);
      return this._attrs.has(key);
    }
    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'class') {
        this._className = '';
        this.classList._fromString('');
      } else if (key === 'hidden') {
        this.hidden = false;
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this._children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = this._children.indexOf(ref);
      child.parentElement = this;
      if (idx >= 0) this._children.splice(idx, 0, child);
      else this._children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this._children.indexOf(child);
      if (idx >= 0) {
        this._children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this._children) c.parentElement = null;
      this._children = [];
      for (const n of nodes) if (n) this.appendChild(n);
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur;
    }
    attachShadow() {
      const sr = new FakeEl('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    getElementById(id) {
      const wanted = String(id || '');
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.id === wanted) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this);
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getBoundingClientRect() {
      return { left: 10, top: 20, right: 240, bottom: 60, width: 230, height: 40 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const e = Object.assign({ target: this, stopPropagation() {}, preventDefault() {} }, ev);
      const set = this._listeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
    focus() {}
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 40,
    screenY: 40,
    performance: { now: () => nowMs },
    requestAnimationFrame(fn) {
      const id = ++rafSeq;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({
      display: 'flex',
      visibility: 'visible',
      opacity: '1',
      backgroundColor: 'rgb(20, 22, 28)',
      getPropertyValue: () => ''
    }),
    addEventListener() {},
    removeEventListener() {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    createElement: (tag) => new FakeEl(tag, doc, 1),
    createElementNS: (_ns, tag) => new FakeEl(tag, doc, 1),
    getElementById: (id) => doc.documentElement.getElementById(id),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = new FakeEl('html', doc, 1);
  doc.head = new FakeEl('head', doc, 1);
  doc.body = new FakeEl('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  function stepRaf(stepMs = 16) {
    nowMs += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of batch) fn(nowMs);
    return batch.length;
  }

  return { doc, win, stepRaf, getNow: () => nowMs };
}

function loadQuotaBoard(env) {
  const storage = new Map();
  const sandbox = {
    window: env.win,
    document: env.doc,
    ResizeObserver: env.win.ResizeObserver,
    MutationObserver: env.win.MutationObserver,
    requestAnimationFrame: env.win.requestAnimationFrame.bind(env.win),
    cancelAnimationFrame: env.win.cancelAnimationFrame.bind(env.win),
    performance: env.win.performance,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: (k) => { storage.delete(k); }
    },
    setTimeout,
    clearTimeout,
    currentPanelLanguage: 'zh-CN',
    __AGContextMeterCore: core,
    t: (k) => k,
    formatCountdownMsCompact: (ms) => `${Math.max(1, Math.round(Number(ms || 0) / 60000))}m`,
    formatQuotaWindowTitle: (b) => String(b?.windowKey || '5h'),
    formatBucketTokenEstimateLine: () => '',
    console,
    Math,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${QUOTA_BOARD_SRC}\nthis.__qb = { qbFiniteNumOrNull, qbResolveBucketRemainingFraction, getDecileStep, resolveDecileSpec, computeCellSpec, qbFormatBoundaryAwarePercent, qbComputePaceLabel, buildQuotaBoardItemsFromView, createQuotaBoardController };`,
    sandbox
  );
  return sandbox.__qb;
}

test('W44-2-A: quota-board 未采样/空桶/非有限值/瞬态失败无历史快照时展示中性占位 --，绝不误报 0% 或红警', () => {
  const env = createDomEnv();
  const qb = loadQuotaBoard(env);
  const nowMs = Date.UTC(2026, 11, 26, 2, 0, 0);

  const invalidRawValues = [null, undefined, '', '   ', NaN, Infinity, -Infinity, false, true, [], {}];
  for (const bad of invalidRawValues) {
    assert.equal(qb.qbFiniteNumOrNull(bad), null);
    assert.equal(qb.qbResolveBucketRemainingFraction({ remainingFraction: bad }), null);
    assert.equal(qb.qbResolveBucketRemainingFraction({ remainingPct: bad }), null);
    assert.equal(qb.qbResolveBucketRemainingFraction({ usedPct: bad }), null);
    assert.equal(qb.getDecileStep(bad), 0);
    const spec = qb.resolveDecileSpec('gemini-5h', bad);
    assert.equal(spec.isUnknown, true);
    assert.equal(spec.isRedAlert, false);
    assert.equal(spec.isZero, false);
    assert.equal(qb.computeCellSpec(bad).activeCells, 0);
    assert.equal(qb.qbComputePaceLabel(bad, 50), 'quota.state.unknown');
  }

  const boardEl = env.doc.createElement('div');
  env.doc.body.appendChild(boardEl);
  const ctrl = qb.createQuotaBoardController(boardEl, {});

  const transientPayloads = [
    { syncState: 'error', accountScopeKey: 'acct_s0_a', pools: [] },
    { syncState: 's0', accountScopeKey: 'acct_s0_b', pools: [] },
    {
      syncState: 'error',
      accountScopeKey: 'acct_s0_c',
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [
            { windowKey: '5h', remainingFraction: null, percentText: '0%' },
            { windowKey: 'weekly', remainingFraction: '   ', percentText: '0.0%' }
          ]
        },
        {
          poolKey: 'shared_3p_pool',
          title: 'Claude / GPT',
          buckets: [
            { windowKey: '5h', remainingFraction: NaN },
            { windowKey: 'weekly', remainingFraction: undefined, remainingPct: '' }
          ]
        }
      ]
    }
  ];

  for (const view of transientPayloads) {
    const built = qb.buildQuotaBoardItemsFromView(view, nowMs, { accountScopeKey: view.accountScopeKey });
    ctrl.syncStatic(built.items, { forceStatic: true, accountScopeKey: view.accountScopeKey });
    const dbg = ctrl.getDebugState();
    assert.equal(dbg.rows.length, 4);
    for (const r of dbg.rows) {
      assert.equal(r.pct, null);
      assert.equal(r.visualPct, null);
      assert.equal(r.isUnknown, true);
      assert.equal(r.isRedAlert, false);
      assert.equal(r.isZero, false);
      assert.equal(r.visualLitCount, 0);
      assert.equal(r.pctText, '--');
      assert.equal(/^0(?:\.0+)?%$/.test(r.pctText), false);
      assert.notEqual(r.pacePillText, 'quota.board.paceExhausted');
    }
    const rowEls = boardEl.querySelectorAll('.quota-row');
    for (const rowEl of rowEls) {
      assert.equal(rowEl.getAttribute('data-quota-state'), 'unknown');
      assert.equal(rowEl.getAttribute('data-red-alert'), 'false');
      const segGrid = rowEl.querySelector('.seg-grid');
      assert.equal(segGrid.getAttribute('aria-valuenow'), null);
      assert.equal(segGrid.getAttribute('aria-valuetext'), '--');
    }
  }

  const corruptDirectItem = {
    id: 'gemini-5h',
    paletteId: 'gemini-5h',
    groupId: 'gemini',
    groupTitle: 'GEMINI',
    groupSubtitle: 'sub',
    accountScopeKey: 'acct_corrupt_direct',
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    title: 'Gemini 5H',
    badges: [{ label: '5H', shared: false }],
    pct: '',
    percentText: '0.0%',
    unknown: false,
    noPermission: false,
    hasResetTime: false,
    resetAtMs: null,
    remainSec: null,
    totalSec: 18000,
    resetAt: null,
    benchmarkPct: null,
    timeSummary: '',
    resetSubtext: ''
  };
  ctrl.syncStatic([corruptDirectItem], { forceStatic: true, accountScopeKey: 'acct_corrupt_direct' });
  const directRow = ctrl.getDebugState().rows[0];
  assert.equal(directRow.pct, null);
  assert.equal(directRow.isUnknown, true);
  assert.equal(directRow.isRedAlert, false);
  assert.equal(directRow.pctText, '--');

  ctrl.destroy();
});

test('W44-2-B: quota-board 已有 68% 有效快照后遭遇瞬态失败/空桶时稳态保留 68%，切至无缓存新账号不串用', async () => {
  const env = createDomEnv();
  const qb = loadQuotaBoard(env);
  const nowMs = Date.UTC(2026, 11, 26, 3, 0, 0);

  const boardEl = env.doc.createElement('div');
  env.doc.body.appendChild(boardEl);
  const ctrl = qb.createQuotaBoardController(boardEl, {});

  const healthyView = {
    syncState: 'fresh',
    accountScopeKey: 'acct_steady',
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.68, hasResetTime: true, resetAtMs: nowMs + 7200000 },
          { windowKey: 'weekly', remainingFraction: 0.82, hasResetTime: true, resetAtMs: nowMs + 86400000 * 3 }
        ]
      }
    ]
  };
  const healthyItems = qb.buildQuotaBoardItemsFromView(healthyView, nowMs, { accountScopeKey: 'acct_steady' }).items;
  ctrl.syncStatic(healthyItems, { forceStatic: true });

  const initial5h = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-5h');
  const initial7d = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-7d');
  assert.equal(initial5h.pctText, '68%');
  assert.equal(initial5h.isStale, false);
  assert.equal(initial7d.pctText, '82%');

  const rowDomBefore = boardEl.querySelector('[data-row-id="gemini-5h"]');

  const errEmptyView = {
    syncState: 'error',
    accountScopeKey: 'acct_steady',
    error: 'ECONNRESET',
    pools: []
  };
  const errEmptyItems = qb.buildQuotaBoardItemsFromView(errEmptyView, nowMs + 5000, { accountScopeKey: 'acct_steady' }).items;
  ctrl.syncStatic(errEmptyItems, { forceStatic: true });

  const afterEmpty5h = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-5h');
  const afterEmpty7d = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-7d');
  assert.equal(afterEmpty5h.pct, 68);
  assert.equal(afterEmpty5h.pctText, '68%');
  assert.equal(afterEmpty5h.isUnknown, false);
  assert.equal(afterEmpty5h.isRedAlert, false);
  assert.equal(afterEmpty5h.isStale, true);
  assert.equal(afterEmpty7d.pctText, '82%');
  assert.strictEqual(boardEl.querySelector('[data-row-id="gemini-5h"]'), rowDomBefore);
  assert.equal(rowDomBefore.getAttribute('data-quota-stale'), 'true');

  const errNullBucketsView = {
    syncState: 'error',
    accountScopeKey: 'acct_steady',
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: null },
          { windowKey: 'weekly', remainingFraction: NaN }
        ]
      }
    ]
  };
  const errNullItems = qb.buildQuotaBoardItemsFromView(errNullBucketsView, nowMs + 10000, { accountScopeKey: 'acct_steady' }).items;
  const runId = ctrl.beginManualRefreshCycle(1, healthyItems);
  for (let i = 0; i < 20; i += 1) env.stepRaf(30);
  await Promise.resolve();
  const donePromise = ctrl.completeManualRefreshCycle(runId, errNullItems, { kind: 'error', skipPause: true });
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
    env.stepRaf(40);
  }
  await donePromise;

  const afterManualFail5h = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-5h');
  assert.equal(afterManualFail5h.pct, 68);
  assert.equal(afterManualFail5h.pctText, '68%');
  assert.equal(afterManualFail5h.isRedAlert, false);
  assert.equal(afterManualFail5h.isStale, true);

  const otherAccFailView = {
    syncState: 'error',
    accountScopeKey: 'acct_brand_new',
    pools: []
  };
  const otherAccItems = qb.buildQuotaBoardItemsFromView(otherAccFailView, nowMs + 15000, { accountScopeKey: 'acct_brand_new' }).items;
  ctrl.syncStatic(otherAccItems, { forceStatic: true, accountScopeKey: 'acct_brand_new' });
  const newAcc5h = ctrl.getDebugState().rows.find((r) => r.id === 'gemini-5h');
  assert.equal(newAcc5h.pct, null);
  assert.equal(newAcc5h.pctText, '--');
  assert.equal(newAcc5h.isUnknown, true);
  assert.equal(newAcc5h.isRedAlert, false);

  ctrl.destroy();
});

test('W44-2-C: quota-board 真实 remainingFraction=0 / remainingPct=0 / usedPct=100 精确渲染 0% 红警耗尽态', () => {
  const env = createDomEnv();
  const qb = loadQuotaBoard(env);
  const nowMs = Date.UTC(2026, 11, 26, 4, 0, 0);

  const boardEl = env.doc.createElement('div');
  env.doc.body.appendChild(boardEl);
  const ctrl = qb.createQuotaBoardController(boardEl, {});

  const startItems = qb.buildQuotaBoardItemsFromView({
    syncState: 'fresh',
    accountScopeKey: 'acct_zero',
    pools: [{
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      buckets: [
        { windowKey: '5h', remainingFraction: 0.68, hasResetTime: true, resetAtMs: nowMs + 3600000 },
        { windowKey: 'weekly', remainingFraction: 0.75, hasResetTime: true, resetAtMs: nowMs + 86400000 }
      ]
    }]
  }, nowMs, { accountScopeKey: 'acct_zero' }).items;
  ctrl.syncStatic(startItems, { forceStatic: true });
  assert.equal(ctrl.getDebugState().rows.find((r) => r.id === 'gemini-5h').pctText, '68%');

  const zeroItems = qb.buildQuotaBoardItemsFromView({
    syncState: 'fresh',
    accountScopeKey: 'acct_zero',
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0, hasResetTime: true, resetAtMs: nowMs + 3600000 },
          { windowKey: 'weekly', remainingPct: 0, hasResetTime: true, resetAtMs: nowMs + 86400000 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        buckets: [
          { windowKey: '5h', usedPct: 100, hasResetTime: true, resetAtMs: nowMs + 3600000 }
        ]
      }
    ]
  }, nowMs + 1000, { accountScopeKey: 'acct_zero' }).items;
  ctrl.syncStatic(zeroItems, { forceStatic: true });

  const dbg = ctrl.getDebugState();
  for (const rowId of ['gemini-5h', 'gemini-7d', 'shared-5h']) {
    const row = dbg.rows.find((r) => r.id === rowId);
    assert.equal(row.pct, 0);
    assert.equal(row.pctText, '0%');
    assert.equal(row.isUnknown, false);
    assert.equal(row.isRedAlert, true);
    assert.equal(row.isZero, true);
    assert.equal(row.visualLitCount, 0);
    assert.equal(row.pacePillText, 'quota.board.paceExhausted');
    const rowEl = boardEl.querySelector(`[data-row-id="${rowId}"]`);
    assert.equal(rowEl.getAttribute('data-quota-state'), 'alert');
    assert.equal(rowEl.getAttribute('data-red-alert'), 'true');
    assert.equal(rowEl.querySelector('.seg-grid').getAttribute('aria-valuenow'), '0');
  }

  ctrl.destroy();
});

test('W44-2-D: sidebar-account 区分空值/瞬态失败(--与稳态缓存保留68%)与真实0%耗尽(danger红态)', () => {
  const env = createDomEnv();
  const prevWin = global.window;
  const prevDoc = global.document;
  const prevGcs = global.getComputedStyle;
  const prevMO = global.MutationObserver;
  const prevRO = global.ResizeObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCaf = global.cancelAnimationFrame;

  global.window = env.win;
  global.document = env.doc;
  global.getComputedStyle = env.win.getComputedStyle;
  global.MutationObserver = env.win.MutationObserver;
  global.ResizeObserver = env.win.ResizeObserver;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;

  try {
    const sidebar = env.doc.createElement('aside');
    sidebar.setAttribute('data-testid', 'left-sidebar');
    const nativeBtn = env.doc.createElement('button');
    nativeBtn.setAttribute('data-testid', 'settings-button');
    sidebar.appendChild(nativeBtn);
    env.doc.body.appendChild(sidebar);

    const stateRef = {
      lang: 'zh-CN',
      accounts: [
        {
          accountId: 'acc-s0',
          accountScopeKey: 'scope_s0',
          email: 's0@example.com',
          name: 'S0 User',
          tierCode: 'PRO',
          isActive: true,
          hasRefreshToken: true,
          quotaSnapshot: {
            credits: { remaining: '   ', unit: 'credits' },
            pools: [
              {
                poolKey: 'shared_gemini_main',
                title: 'Gemini',
                buckets: [
                  { windowKey: '5h', remainingFraction: null },
                  { windowKey: 'weekly', remainingFraction: '   ' }
                ]
              }
            ]
          }
        }
      ],
      quotaView: {
        syncState: 'error',
        accountScopeKey: 'scope_s0',
        email: 's0@example.com',
        credits: { remaining: [], unit: 'credits' },
        pools: [
          {
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: NaN },
              { windowKey: 'weekly', remainingFraction: '' }
            ]
          }
        ]
      }
    };

    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => stateRef
    });

    assert.equal(ctrl.start({ watchDom: false }), true);
    assert.equal(ctrl.openQuotaCard(), true);
    assert.equal(ctrl.openMenu(), true);

    const sr = ctrl.getShadowRoot();
    const qsr = ctrl.getQuotaPortalShadowRoot();
    const popSr = ctrl.getPopoverShadowRoot();

    const ringEl = sr.getElementById('ag-sa-quota-ring');
    const arc5hFill = sr.getElementById('ag-sa-quota-5h-fill');
    const val5h = qsr.getElementById('ag-sa-quota-val-5h');
    const valWk = qsr.getElementById('ag-sa-quota-val-week');
    const rowCredits = qsr.getElementById('ag-sa-quota-row-credits');

    assert.equal(ringEl.getAttribute('data-state'), 'unknown');
    assert.equal(ringEl.getAttribute('data-5h-pct'), '');
    assert.equal(ringEl.getAttribute('data-week-pct'), '');
    assert.equal(ringEl.getAttribute('data-exhausted'), null);
    assert.equal(arc5hFill.getAttribute('stroke-dasharray'), '0 100');

    ctrl.openQuotaCard();
    assert.equal(val5h.textContent, '--');
    assert.equal(valWk.textContent, '--');
    assert.equal(val5h.getAttribute('data-tone'), null);
    assert.equal(valWk.getAttribute('data-tone'), null);
    assert.equal(rowCredits.hidden, true);

    ctrl.closeQuotaCard(false, true);
    ctrl.showQuotaTooltip('5h');
    const tipEl = qsr.getElementById('ag-sa-quota-tooltip');
    assert.equal(tipEl.textContent, '5 小时 · --');
    ctrl.hideQuotaTooltip();

    ctrl.openMenu();
    const s0Row = popSr.querySelector('.sa-opt-row');
    assert.equal(s0Row.querySelector('.sa-opt-bar'), null);
    const s0QText = s0Row.querySelector('.sa-opt-qtext');
    assert.equal(s0QText.textContent, '--');
    assert.equal(s0QText.getAttribute('data-tone'), 'muted');

    const partialNullHint = ctrl.resolveCompactQuotaHint({
      quotaSnapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [
            { windowKey: '5h', remainingFraction: '   ' },
            { windowKey: 'weekly', remainingFraction: 0.72 }
          ]
        }]
      }
    });
    assert.equal(partialNullHint.pct, 72);
    assert.equal(partialNullHint.text, '7D 72%');

    stateRef.accounts[0].quotaSnapshot = {
      fetchedAtMs: Date.now(),
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.68, countdownText: '3h 10m' },
          { windowKey: 'weekly', remainingFraction: 0.84, countdownText: '5d 2h' }
        ]
      }]
    };
    stateRef.quotaView = {
      syncState: 'ok',
      identityVerified: true,
      accountScopeKey: 'scope_s0',
      email: 's0@example.com',
      fetchedAtMs: Date.now(),
      pools: stateRef.accounts[0].quotaSnapshot.pools
    };
    ctrl.render(true);

    assert.equal(ringEl.getAttribute('data-state'), 'ready');
    assert.equal(ringEl.getAttribute('data-5h-pct'), '68');
    assert.equal(arc5hFill.getAttribute('stroke-dasharray'), '68.0 100');
    assert.equal(s0Row.querySelector('.sa-opt-qtext').textContent, '5H 68%');
    assert.equal(s0Row.querySelector('.sa-opt-fill').style.width, '68%');

    stateRef.quotaView = {
      syncState: 'error',
      accountScopeKey: 'scope_s0',
      email: 's0@example.com',
      error: 'proxy timeout',
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: null },
          { windowKey: 'weekly', remainingFraction: undefined }
        ]
      }]
    };
    ctrl.render(true);
    ctrl.openQuotaCard();
    assert.equal(ringEl.getAttribute('data-state'), 'ready');
    assert.equal(ringEl.getAttribute('data-5h-pct'), '68');
    assert.equal(arc5hFill.getAttribute('stroke-dasharray'), '68.0 100');
    assert.equal(val5h.textContent, '剩余 68%');
    assert.equal(valWk.textContent, '剩余 84%');
    assert.equal(qsr.getElementById('ag-sa-quota-card').getAttribute('data-stale'), 'true');

    stateRef.accounts[0].quotaSnapshot = { pools: [] };
    stateRef.quotaView = {
      syncState: 'error',
      accountScopeKey: 'scope_s0',
      email: 's0@example.com',
      pools: []
    };
    ctrl.render(true);
    assert.equal(ringEl.getAttribute('data-state'), 'ready');
    assert.equal(ringEl.getAttribute('data-5h-pct'), '68');
    assert.equal(val5h.textContent, '剩余 68%');
    assert.equal(qsr.getElementById('ag-sa-quota-card').getAttribute('data-stale'), 'true');
    assert.equal(s0Row.getAttribute('data-quota-stale'), 'true');
    assert.equal(s0Row.querySelector('.sa-opt-qtext').textContent, '5H 68%');
    assert.equal(s0Row.querySelector('.sa-opt-fill').style.width, '68%');

    stateRef.accounts[0].quotaSnapshot = {
      fetchedAtMs: Date.now(),
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0 },
          { windowKey: 'weekly', remainingPct: 0 }
        ]
      }]
    };
    stateRef.quotaView = {
      syncState: 'ok',
      identityVerified: true,
      accountScopeKey: 'scope_s0',
      email: 's0@example.com',
      fetchedAtMs: Date.now(),
      pools: stateRef.accounts[0].quotaSnapshot.pools
    };
    ctrl.render(true);
    assert.equal(ringEl.getAttribute('data-state'), 'ready');
    assert.equal(ringEl.getAttribute('data-exhausted'), 'true');
    assert.equal(ringEl.getAttribute('data-5h-pct'), '0');
    assert.equal(ringEl.getAttribute('data-week-pct'), '0');
    assert.equal(val5h.textContent, '剩余 0%');
    assert.equal(val5h.getAttribute('data-tone'), 'danger');
    assert.equal(valWk.textContent, '剩余 0%');
    assert.equal(valWk.getAttribute('data-tone'), 'danger');
    assert.equal(s0Row.querySelector('.sa-opt-qtext').textContent, '5H 0%');
    assert.equal(s0Row.querySelector('.sa-opt-qtext').getAttribute('data-tone'), 'danger');
    assert.equal(s0Row.querySelector('.sa-opt-fill').style.width, '0%');
    assert.equal(s0Row.querySelector('.sa-opt-fill').getAttribute('data-tone'), 'danger');

    stateRef.accounts = [
      {
        accountId: 'acc-fresh',
        accountScopeKey: 'scope_fresh',
        email: 'fresh@example.com',
        name: 'Fresh User',
        tierCode: 'FREE',
        isActive: true,
        hasRefreshToken: true,
        quotaSnapshot: { pools: [] }
      }
    ];
    stateRef.quotaView = {
      syncState: 'error',
      accountScopeKey: 'scope_fresh',
      email: 'fresh@example.com',
      pools: []
    };
    ctrl.render(true);
    assert.equal(ringEl.getAttribute('data-state'), 'unknown');
    assert.equal(ringEl.getAttribute('data-exhausted'), null);
    assert.equal(ringEl.getAttribute('data-5h-pct'), '');
    assert.equal(val5h.textContent, '--');
    assert.equal(val5h.getAttribute('data-tone'), null);

    ctrl.dispose();
  } finally {
    global.window = prevWin;
    global.document = prevDoc;
    global.getComputedStyle = prevGcs;
    global.MutationObserver = prevMO;
    global.ResizeObserver = prevRO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCaf;
  }
});
