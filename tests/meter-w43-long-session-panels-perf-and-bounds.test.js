'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const requestsTable = require('../src/renderer/requests-table.js');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const kernelXray = require('../src/renderer/kernel-xray.js');

function loadI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const f of fs.readdirSync(localesDir).filter((x) => x.endsWith('.json')).sort()) {
    bundles[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
  }
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(
    i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles)),
    ctx,
    { filename: 'i18n.js' }
  );
  return {
    __AG_NORMALIZE_PANEL_LANG__: ctx.__AG_NORMALIZE_PANEL_LANG__,
    __AG_T_FOR_LANG__: ctx.__AG_T_FOR_LANG__,
    __AG_TR__: ctx.__AG_TR__,
    __AG_LOCALIZE_DICT__: ctx.__AG_LOCALIZE_DICT__,
    __AG_IS_RTL_PANEL_LANG__: ctx.__AG_IS_RTL_PANEL_LANG__
  };
}

const I18N_RUNTIME = loadI18nRuntime();

function createBubblingDom(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const resizeObservers = [];
  let intervalSeq = 1;
  const activeIntervals = new Map();
  let rectCallCount = 0;

  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cs) { cs.forEach((c) => { if (c) this._set.add(c); }); this._sync(); }
    remove(...cs) { cs.forEach((c) => this._set.delete(c)); this._sync(); }
    toggle(c, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (next) this._set.add(c); else this._set.delete(c);
      this._sync();
      return next;
    }
    contains(c) { return this._set.has(c); }
    _sync() { this._el._className = Array.from(this._set).join(' '); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  function makeCanvasCtx() {
    return {
      setTransform() {},
      translate() {},
      clearRect() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      bezierCurveTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      setLineDash() {},
      fillText() {},
      drawImage() {},
      measureText: (t) => ({ width: String(t || '').length * 6 }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left'
    };
  }

  class MockEl {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MockClassList(this);
      this.style = {
        _props: new Map(),
        display: '',
        visibility: '',
        height: '',
        width: '',
        transform: '',
        cssText: '',
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { this._props.delete(k); delete this[k]; },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this._textContent = '';
      this.title = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 2000;
      this.clientWidth = opts.clientWidth ?? 1200;
      this.clientHeight = opts.clientHeight ?? 520;
      this.offsetWidth = 220;
      this.offsetHeight = 32;
      this.offsetLeft = 2;
      this.width = 0;
      this.height = 0;
      this.shadowRoot = null;
      this.host = null;
      this._rectOverride = null;
      this._ctx2d = makeCanvasCtx();
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextSibling() {
      const p = this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      this._attrs.set(String(k), String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null; }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    attachShadow() {
      const sh = new MockEl('#shadow-root', this.ownerDocument, 11);
      sh.host = this;
      this.shadowRoot = sh;
      return sh;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getContext(kind) { return kind === '2d' ? this._ctx2d : null; }
    getBoundingClientRect() {
      rectCallCount += 1;
      if (this._rectOverride) return { left: 0, top: 0, ...this._rectOverride };
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    focus() { this.ownerDocument.activeElement = this; }
    scrollIntoView() {}
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        for (const c of child.children.slice()) this.appendChild(c);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      return child;
    }
    append(...kids) { for (const k of kids) this.appendChild(k); }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...kids) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      for (const k of kids) this.appendChild(k);
    }
    remove() {
      const p = this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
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
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((p) => {
        let rem = p;
        const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
        let m;
        while ((m = attrRe.exec(p)) !== null) {
          const val = this.getAttribute(m[1]);
          if (val == null) return false;
          if (m[2] !== undefined && val !== m[2]) return false;
          rem = rem.replace(m[0], '');
        }
        const idM = rem.match(/#([\w-]+)/);
        if (idM) {
          if (this.id !== idM[1]) return false;
          rem = rem.replace(idM[0], '');
        }
        for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
          if (!this.classList.contains(cm[1])) return false;
          rem = rem.replace(cm[0], '');
        }
        const tag = rem.trim();
        if (tag && tag !== '*' && this.tagName !== tag.toUpperCase()) return false;
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch instanceof MockEl) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    getTotalListeners() {
      let total = 0;
      for (const arr of this._listeners.values()) total += arr.length;
      return total;
    }
    dispatchEvent(ev) {
      const evt = {
        ...ev,
        type: ev.type,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.stopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
          return p;
        }
      };
      let cur = this;
      while (cur && !evt.stopped) {
        for (const fn of (cur._listeners.get(evt.type) || []).slice()) fn(evt);
        cur = cur.parentNode;
      }
      return !evt.defaultPrevented;
    }
    dispatch(type, ev = {}) {
      return this.dispatchEvent({ type, ...ev });
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', button: 0, target: this });
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.observed = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) { this.observed.push(target); }
    disconnect() { this.disconnected = true; this.observed = []; }
    trigger(width, height) {
      if (this.disconnected) return;
      const target = this.observed[0];
      this._cb([{ target, contentRect: { width, height } }]);
    }
  }

  const win = {
    devicePixelRatio: 1,
    ResizeObserver: MockResizeObserver,
    performance,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      arr.push(fn);
      winListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev.type;
      const evt = typeof ev === 'string' ? { type } : ev;
      for (const fn of (winListeners.get(type) || []).slice()) fn(evt);
    },
    getListenerCount() {
      let s = 0;
      for (const arr of winListeners.values()) s += arr.length;
      return s;
    }
  };

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    hidden: false,
    __omBubbles: true,
    activeElement: null,
    defaultView: win,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => new MockEl(tag, doc, 1),
    createElementNS: (_ns, tag) => new MockEl(tag, doc, 1),
    createDocumentFragment: () => new MockEl('#frag', doc, 11),
    createTextNode: (txt) => ({ nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? '') }),
    getElementById: (id) => doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      arr.push(fn);
      docListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    setVisibility(vis) {
      doc.visibilityState = vis;
      doc.hidden = vis === 'hidden';
      for (const fn of (docListeners.get('visibilitychange') || []).slice()) {
        fn({ type: 'visibilitychange', target: doc });
      }
    },
    getListenerCount() {
      let s = 0;
      for (const arr of docListeners.values()) s += arr.length;
      return s;
    }
  };
  doc.documentElement = new MockEl('html', doc, 1);
  doc.head = new MockEl('head', doc, 1);
  doc.body = new MockEl('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const fakeSetInterval = (fn, ms) => {
    const id = intervalSeq++;
    activeIntervals.set(id, { fn, ms });
    return id;
  };
  const fakeClearInterval = (id) => { activeIntervals.delete(id); };

  return {
    doc,
    win,
    resizeObservers,
    fakeSetInterval,
    fakeClearInterval,
    getActiveIntervalCount: () => activeIntervals.size,
    getRectCallCount: () => rectCallCount,
    resetRectCallCount: () => { rectCallCount = 0; }
  };
}

function build2000RequestRecords(now) {
  return Array.from({ length: 2000 }, (_, i) => ({
    callId: `req-${i}`,
    cascadeId: `sess-${i % 12}`,
    sessionTitle: `Long Session ${i % 12}`,
    timestamp: now - i * 1000,
    source: i % 5 === 0 ? 'cli' : (i % 7 === 0 ? 'ide' : 'desktop'),
    modelKey: 'gemini-4-neon',
    accountScopeKey: i % 2 === 0 ? 'acct_alpha' : 'acct_beta',
    accountEmail: i % 2 === 0 ? 'alpha@example.com' : 'beta@example.com',
    inputTokens: 1500 + (i % 60) * 120,
    cacheReadTokens: 18000 + (i % 40) * 500,
    cacheWriteTokens: i % 10 === 0 ? 1200 : 0,
    outputTokens: 320 + (i % 35) * 40,
    durationSec: 1.4 + (i % 9) * 0.6,
    ttftSec: 0.35,
    costUSD: Number((0.008 + (i % 20) * 0.002).toFixed(4)),
    isPriced: true,
    status: 'final',
    outcomeStatus: i % 19 === 0 ? 'failed' : 'success',
    error: i % 19 === 0 ? 'UPSTREAM_429' : ''
  }));
}

function build2000TracePayload(now, route = 'sess-w43-2000') {
  const nodes = Array.from({ length: 2000 }, (_, i) => ({
    id: `ev-${i}`,
    turnIndex: Math.floor(i / 20) + 1,
    stepIndex: i + 1,
    category: i % 4 === 0 ? 'thinking' : (i % 4 === 1 ? 'file_read' : (i % 4 === 2 ? 'command' : 'assistant')),
    label: i % 4 === 1 ? 'read_file' : (i % 4 === 2 ? 'run_command' : (i % 4 === 0 ? '模型思考' : '助手输出')),
    filePath: i % 4 === 1 ? `src/module_${i % 25}.js` : '',
    startMs: now + i * 500,
    endMs: now + i * 500 + 300,
    durationSec: 0.3,
    inputTokens: 4200,
    cacheReadTokens: 16800,
    outputTokens: 280,
    tokens: 21280,
    status: i === 555 ? 'error' : 'ok',
    summary: `Step summary payload ${i}`,
    argsSummary: JSON.stringify({ path: `src/module_${i % 25}.js`, line: i }),
    outputSummary: 'chunk '.repeat(24)
  }));
  return {
    route,
    modelLabel: 'Gemini Neon',
    executionTrace: { totalSpanSec: 1000, nodes },
    contextChangeEvents: [
      { id: 'cp-1', type: 'compact', timestamp: now + 500000, turnIndex: 50, stepIndex: 1000, freedTokens: 64000 }
    ]
  };
}

function build2000ContextPayload(now, route = 'sess-ctx-2000') {
  const turns = Array.from({ length: 100 }, (_, t) => ({
    turnIndex: t + 1,
    preview: `Turn preview ${t + 1}`,
    calls: Array.from({ length: 20 }, (_, j) => ({
      stepIndex: t * 20 + j + 1,
      inputTokens: 2000 + (j % 5) * 100,
      cacheReadTokens: 18000,
      cacheWriteTokens: j === 0 ? 800 : 0,
      outputTokens: 320,
      durationSec: 1.1,
      ttftSec: 0.28,
      tps: 64,
      timestamp: now + (t * 20 + j) * 1000
    }))
  }));
  return {
    route,
    modelLabel: 'Gemini Neon',
    latest: { actual: 142000, budget: 200000, timestamp: now + 1999000 },
    breakdown: {
      items: [
        { key: 'system', median: 12000, count: 40, entries: Array.from({ length: 80 }, (_, i) => ({ label: `sys-${i}`, tokens: 150, preview: `sys ${i}` })) },
        { key: 'tools', median: 38000, count: 120, entries: Array.from({ length: 120 }, (_, i) => ({ label: `tool-${i}`, tokens: 310, preview: `tool ${i}` })) },
        { key: 'user', median: 46000, count: 100, entries: Array.from({ length: 100 }, (_, i) => ({ label: `user-${i}`, tokens: 460, preview: `user ${i}` })) },
        { key: 'assistant', median: 46000, count: 200, entries: Array.from({ length: 200 }, (_, i) => ({ label: `asst-${i}`, tokens: 230, preview: `asst ${i}` })) }
      ]
    },
    timeline: {
      turns,
      contextChangeEvents: [
        { type: 'compact', stepIndex: 1000, timestamp: now + 1000000, tokensSaved: 42000 }
      ],
      fileActivities: Array.from({ length: 120 }, (_, i) => ({
        path: `src/file_${i}.js`,
        readCount: 3,
        writeCount: 1,
        addedLines: 12,
        removedLines: 4,
        totalCount: 4
      })),
      commandExecutions: Array.from({ length: 120 }, (_, i) => ({
        program: 'node',
        command: `node verify-${i}.js`,
        durationSec: 0.7,
        status: 'ok',
        stepIndex: i + 1,
        timestamp: now + i * 1000
      }))
    }
  };
}

function loadSandboxedModule(relPath, env) {
  const sandbox = {
    console,
    Date,
    setTimeout,
    clearTimeout,
    setInterval: env.fakeSetInterval,
    clearInterval: env.fakeClearInterval,
    document: env.doc,
    window: env.win,
    ResizeObserver: env.win.ResizeObserver,
    performance,
    __AGKernelXray: kernelXray,
    ...I18N_RUNTIME,
    require,
    __dirname: path.join(ROOT, 'src', 'renderer')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, relPath), 'utf8'), sandbox, { filename: relPath });
  return sandbox;
}

test('W43-1 requests-table: 2000 条请求相同快照 O(1) 签名短路 < 2ms、DOM 引用稳定、多语/主题/筛选/增量必刷与隐藏容器惰性跳过', () => {
  const prevNorm = globalThis.__AG_NORMALIZE_PANEL_LANG__;
  const prevT = globalThis.__AG_T_FOR_LANG__;
  const prevRtl = globalThis.__AG_IS_RTL_PANEL_LANG__;
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = I18N_RUNTIME.__AG_NORMALIZE_PANEL_LANG__;
  globalThis.__AG_T_FOR_LANG__ = I18N_RUNTIME.__AG_T_FOR_LANG__;
  globalThis.__AG_IS_RTL_PANEL_LANG__ = I18N_RUNTIME.__AG_IS_RTL_PANEL_LANG__;

  try {
    const env = createBubblingDom();
    const hostWrap = env.doc.createElement('div');
    env.doc.body.appendChild(hostWrap);

    const now = Date.now();
    let records = build2000RequestRecords(now);
    const table = requestsTable.createRequestsTable(hostWrap, {
      document: env.doc,
      window: env.win,
      sortDropdownMod: reqSortDropdown,
      initialWidth: 1200,
      lang: 'zh-CN',
      theme: 'dark',
      getRecords: () => records
    });

    const firstRowBefore = table.shadow.querySelector('tr.rt-row');
    assert.ok(firstRowBefore);
    assert.equal(firstRowBefore.getTotalListeners(), 0);
    const firstSessBtn = firstRowBefore.querySelector('.rt-session-link');
    assert.ok(firstSessBtn);
    assert.equal(firstSessBtn.getTotalListeners(), 0);

    for (let w = 0; w < 3; w += 1) table.update();
    env.resetRectCallCount();
    const statsBefore = table.getState().perfStats;
    const t0 = performance.now();
    for (let k = 0; k < 25; k += 1) {
      table.update({ theme: 'dark', lang: 'zh-CN' });
    }
    const avgMs = (performance.now() - t0) / 25;
    const statsAfter = table.getState().perfStats;

    assert.ok(avgMs < 2, `requests-table 2000 条重复轮询均耗时应 < 2ms，实际 ${avgMs.toFixed(3)}ms`);
    assert.equal(statsAfter.domRebuildCount, statsBefore.domRebuildCount);
    assert.equal(statsAfter.sortCount, statsBefore.sortCount);
    assert.equal(statsAfter.renderSkipCount, statsBefore.renderSkipCount + 25);
    assert.strictEqual(table.shadow.querySelector('tr.rt-row'), firstRowBefore);
    assert.equal(env.getRectCallCount(), 0);

    const summaryEl = table.shadow.querySelector('[data-rt-summary="true"]');
    const zhSummary = summaryEl.textContent;
    table.update({ lang: 'en' });
    const enSummary = summaryEl.textContent;
    assert.notEqual(enSummary, zhSummary);
    assert.match(enSummary, /2000 requests/);

    table.update({ lang: 'ja' });
    const jaSummary = summaryEl.textContent;
    assert.notEqual(jaSummary, enSummary);
    assert.notEqual(jaSummary, zhSummary);

    const rebuildBeforeTheme = table.getState().perfStats.domRebuildCount;
    table.update({ theme: 'light' });
    assert.equal(table.root.getAttribute('data-theme'), 'light');
    assert.ok(table.getState().perfStats.domRebuildCount > rebuildBeforeTheme || table.getState().perfStats.inPlacePatchCount > 0);

    table.setStatusFilter('error');
    const errCount = table.getState().totalFilteredCount;
    assert.ok(errCount > 0 && errCount < 2000);
    table.setStatusFilter('all');
    table.setSortBy('tokens_desc');
    assert.equal(table.getState().sortBy, 'tokens_desc');
    table.setSortBy('time_desc');

    records = [
      {
        callId: 'req-brand-new-top',
        cascadeId: 'sess-new',
        sessionTitle: 'Brand New Request',
        timestamp: now + 5000,
        source: 'desktop',
        modelKey: 'gemini-4-neon',
        accountScopeKey: 'acct_alpha',
        inputTokens: 2000,
        cacheReadTokens: 10000,
        outputTokens: 500,
        durationSec: 2.0,
        ttftSec: 0.4,
        costUSD: 0.02,
        isPriced: true,
        status: 'final',
        outcomeStatus: 'success'
      },
      ...records
    ];
    table.update();
    assert.equal(table.getState().totalFilteredCount, 2001);
    assert.equal(table.shadow.querySelector('tr.rt-row').getAttribute('data-rt-row-key'), 'req-brand-new-top');

    table.destroy();
    assert.equal(env.doc.getListenerCount(), 0);

    const zeroWrap = env.doc.createElement('div');
    zeroWrap._rectOverride = { width: 0, height: 0 };
    env.doc.body.appendChild(zeroWrap);
    const hiddenTbl = requestsTable.createRequestsTable(zeroWrap, {
      document: env.doc,
      window: env.win,
      sortDropdownMod: reqSortDropdown,
      lang: 'zh-CN',
      getRecords: () => records
    });
    assert.equal(hiddenTbl.getState().perfStats.domRebuildCount, 0);
    assert.ok(hiddenTbl.getState().perfStats.hiddenSkipCount >= 1);
    assert.equal(hiddenTbl.shadow.querySelectorAll('tr.rt-row').length, 0);

    hiddenTbl.update();
    assert.equal(hiddenTbl.getState().perfStats.domRebuildCount, 0);

    zeroWrap._rectOverride = { width: 1180, height: 520 };
    env.resizeObservers[env.resizeObservers.length - 1].trigger(1180, 520);
    assert.ok(hiddenTbl.getState().perfStats.domRebuildCount >= 1);
    assert.equal(hiddenTbl.shadow.querySelectorAll('tr.rt-row').length, 100);
    hiddenTbl.destroy();
    assert.equal(env.doc.getListenerCount(), 0);
  } finally {
    globalThis.__AG_NORMALIZE_PANEL_LANG__ = prevNorm;
    globalThis.__AG_T_FOR_LANG__ = prevT;
    globalThis.__AG_IS_RTL_PANEL_LANG__ = prevRtl;
  }
});

test('W43-2 execution-trace: 2000 步轨迹重复轮询 < 2ms、事件委托零逐行闭包、多语/主题/单步增量必刷与隐藏容器惰性跳过', () => {
  const env = createBubblingDom();
  const sb = loadSandboxedModule('src/renderer/execution-trace.js', env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const now = Date.now();
  const payload = build2000TracePayload(now, 'sess-trace-a');
  const handle = sb.renderExecutionTraceInto(host, payload, { lang: 'zh-CN', theme: 'dark', active: true });

  assert.equal(handle.getState().renderCount, 1);
  assert.equal(handle.getState().eventsCount, 2001);

  const wfFirstRow = host.querySelector('[data-om-tl-wf-ev]');
  const logFirstRow = host.querySelector('[data-om-trace-row]');
  const swimRects = host.querySelectorAll('[data-om-node-id]');
  assert.ok(wfFirstRow && logFirstRow);
  assert.equal(wfFirstRow.getTotalListeners(), 0);
  assert.equal(logFirstRow.getTotalListeners(), 0);
  assert.ok(swimRects.length > 0 && swimRects.length < 520);
  assert.equal(swimRects[0].getTotalListeners(), 0);

  for (let w = 0; w < 3; w += 1) handle.update(payload, { lang: 'zh-CN', theme: 'dark', active: true });
  const skipBefore = handle.getState().skipCount;
  const t0 = performance.now();
  for (let k = 0; k < 25; k += 1) {
    handle.update(payload, { lang: 'zh-CN', theme: 'dark', active: true });
  }
  const avgMs = (performance.now() - t0) / 25;

  assert.ok(avgMs < 2, `execution-trace 2000 步重复轮询均耗时应 < 2ms，实际 ${avgMs.toFixed(3)}ms`);
  assert.equal(handle.getState().renderCount, 1);
  assert.equal(handle.getState().skipCount, skipBefore + 25);
  assert.strictEqual(host.querySelector('[data-om-tl-wf-ev]'), wfFirstRow);
  assert.strictEqual(host.querySelector('[data-om-trace-row]'), logFirstRow);

  wfFirstRow.click();
  assert.equal(handle.getState().drawerOpen, true);
  assert.equal(handle.getState().selectedEventId, wfFirstRow.getAttribute('data-om-tl-wf-ev'));
  assert.strictEqual(host.querySelector('[data-om-tl-wf-ev]'), wfFirstRow);

  const zhModeText = host.querySelector('[data-om-trace-mode="duration"]').textContent;
  const zhBtnText = host.querySelector('[data-om-tl-zoom-reset="true"]').textContent;
  handle.update(payload, { lang: 'en', theme: 'dark', active: true });
  assert.equal(handle.getState().renderCount, 2);
  const enModeText = host.querySelector('[data-om-trace-mode="duration"]').textContent;
  const enBtnText = host.querySelector('[data-om-tl-zoom-reset="true"]').textContent;
  assert.notEqual(enModeText, zhModeText);
  assert.notEqual(enBtnText, zhBtnText);

  handle.update(payload, { lang: 'ja', theme: 'dark', active: true });
  assert.equal(handle.getState().renderCount, 3);
  const jaModeText = host.querySelector('[data-om-trace-mode="duration"]').textContent;
  assert.notEqual(jaModeText, enModeText);
  assert.notEqual(jaModeText, zhModeText);

  handle.update(payload, { lang: 'ja', theme: 'light', active: true });
  assert.equal(handle.getState().renderCount, 4);
  assert.equal(host.querySelector('.om-trace-root').getAttribute('data-theme'), 'light');

  const withExtraNode = {
    ...payload,
    executionTrace: {
      totalSpanSec: 1005,
      nodes: [
        ...payload.executionTrace.nodes,
        {
          id: 'ev-2000-extra',
          turnIndex: 101,
          stepIndex: 2001,
          category: 'tool',
          label: 'edit_file',
          startMs: now + 1001000,
          endMs: now + 1001800,
          durationSec: 0.8,
          tokens: 1500,
          status: 'ok',
          summary: 'extra final step'
        }
      ]
    }
  };
  handle.update(withExtraNode, { lang: 'ja', theme: 'light', active: true });
  assert.equal(handle.getState().renderCount, 5);
  assert.equal(handle.getState().eventsCount, 2002);

  const otherSession = build2000TracePayload(now + 2000000, 'sess-trace-b');
  handle.update(otherSession, { lang: 'en', theme: 'dark', active: true });
  assert.equal(handle.getState().selectedEventId, null);
  assert.equal(handle.getState().drawerOpen, false);

  const fgCanvas = host.querySelector('[data-om-tl-canvas="true"]');
  const wfCanvas = host.querySelector('[data-om-tl-waterfall-canvas="true"]');
  handle.cleanup();
  assert.equal(fgCanvas.width, 0);
  assert.equal(wfCanvas.width, 0);
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.resizeObservers[env.resizeObservers.length - 1].disconnected, true);

  const hiddenHost = env.doc.createElement('div');
  hiddenHost._rectOverride = { width: 0, height: 0 };
  env.doc.body.appendChild(hiddenHost);
  const hiddenHandle = sb.renderExecutionTraceInto(hiddenHost, payload, { lang: 'zh-CN', active: true });
  assert.equal(hiddenHandle.getState().renderCount, 0);
  assert.ok(hiddenHandle.getState().hiddenSkipCount >= 1);
  assert.equal(hiddenHandle.getState().pendingRenderOnVisible, true);

  hiddenHost._rectOverride = { width: 960, height: 480 };
  env.resizeObservers[env.resizeObservers.length - 1].trigger(960, 480);
  assert.equal(hiddenHandle.getState().renderCount, 1);
  assert.equal(hiddenHandle.getState().pendingRenderOnVisible, false);
  hiddenHandle.cleanup();
});

test('W43-3 context-inspector: 2000 步拆解树重复轮询 < 2ms、窗口有界、多语/主题必刷、0x0 跳过补绘与跨会话缓存上限', () => {
  const env = createBubblingDom();
  const sb = loadSandboxedModule('src/renderer/context-inspector.js', env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const now = Date.now();
  const payload = build2000ContextPayload(now, 'sess-ctx-0');
  const handle = sb.renderContextInspectorInto(host, payload, { lang: 'zh-CN', theme: 'dark', active: true });

  assert.equal(handle.getState().renderCount, 1);
  const beamBefore = host.querySelector('[data-om-ctx-card="current-context"]');
  const chartBefore = host.querySelector('[data-om-ctx-timeline-chart="true"]');
  const bars = host.querySelectorAll('[data-om-timeline-bar="true"]');
  assert.ok(beamBefore && chartBefore);
  assert.equal(chartBefore.getAttribute('data-om-timeline-windowed'), 'true');
  assert.equal(chartBefore.getAttribute('data-om-timeline-total'), '2000');
  assert.ok(bars.length <= 160 && bars.length > 0);
  assert.equal(bars[0].getTotalListeners(), 0);

  for (let w = 0; w < 3; w += 1) handle.update(payload, { lang: 'zh-CN', theme: 'dark', active: true });
  const skipBefore = handle.getState().skipCount;
  const t0 = performance.now();
  for (let k = 0; k < 25; k += 1) {
    handle.update(payload, { lang: 'zh-CN', theme: 'dark', active: true });
  }
  const avgMs = (performance.now() - t0) / 25;

  assert.ok(avgMs < 2, `context-inspector 2000 步重复轮询均耗时应 < 2ms，实际 ${avgMs.toFixed(3)}ms`);
  assert.equal(handle.getState().renderCount, 1);
  assert.equal(handle.getState().skipCount, skipBefore + 25);
  assert.strictEqual(host.querySelector('[data-om-ctx-card="current-context"]'), beamBefore);

  const zhText = host.textContent;
  handle.setLang('en');
  assert.equal(handle.getState().renderCount, 2);
  const enText = host.textContent;
  assert.notEqual(enText, zhText);

  handle.setLang('ja');
  assert.equal(handle.getState().renderCount, 3);
  const jaText = host.textContent;
  assert.notEqual(jaText, enText);

  handle.setTheme('light');
  assert.equal(handle.getState().renderCount, 4);
  assert.equal(host.querySelector('.om-ctx-scroll').getAttribute('data-theme'), 'light');

  const updated = build2000ContextPayload(now, 'sess-ctx-0');
  updated.latest.actual = 158000;
  updated.timeline.turns[99].calls.push({
    stepIndex: 2001,
    inputTokens: 4000,
    cacheReadTokens: 20000,
    outputTokens: 600,
    durationSec: 1.5,
    ttftSec: 0.3,
    tps: 70,
    timestamp: now + 2001000
  });
  handle.update(updated, { lang: 'ja', theme: 'light', active: true });
  assert.equal(handle.getState().renderCount, 5);
  assert.equal(host.querySelector('[data-om-ctx-timeline-chart="true"]').getAttribute('data-om-timeline-total'), '2001');

  for (let s = 1; s <= 24; s += 1) {
    handle.update({
      route: `sess-lru-${s}`,
      modelLabel: 'Gemini Neon',
      latest: { actual: 10000 + s * 500, budget: 200000, timestamp: now + s * 1000 },
      timeline: {
        turns: [{
          turnIndex: 1,
          preview: `Session ${s}`,
          calls: [{ stepIndex: 1, inputTokens: 1000 + s, cacheReadTokens: 8000, outputTokens: 200, timestamp: now + s * 1000 }]
        }]
      }
    }, { lang: 'en', theme: 'dark', active: true });
  }
  assert.ok(handle.getState().snapshotCacheSize <= 12);

  handle.cleanup();
  assert.equal(env.getActiveIntervalCount(), 0);
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.resizeObservers[env.resizeObservers.length - 1].disconnected, true);

  const zeroBox = env.doc.createElement('div');
  zeroBox._rectOverride = { width: 0, height: 0 };
  env.doc.body.appendChild(zeroBox);
  const hiddenCtx = sb.renderContextInspectorInto(zeroBox, payload, { lang: 'zh-CN', active: true });
  assert.equal(hiddenCtx.getState().renderCount, 0);
  assert.ok(hiddenCtx.getState().hiddenSkipCount >= 1);
  assert.equal(hiddenCtx.getState().pendingRenderOnVisible, true);

  hiddenCtx.update(updated, { lang: 'en', active: true });
  assert.equal(hiddenCtx.getState().renderCount, 0);

  zeroBox._rectOverride = { width: 900, height: 600 };
  env.resizeObservers[env.resizeObservers.length - 1].trigger(900, 600);
  assert.equal(hiddenCtx.getState().renderCount, 1);
  assert.equal(hiddenCtx.getState().pendingRenderOnVisible, false);
  assert.equal(hiddenCtx.getState().lang, 'en');
  hiddenCtx.cleanup();
});
