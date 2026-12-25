'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rightPaneMod = require('../src/renderer/right-pane-session.js');

const ROOT = path.resolve(__dirname, '..');
const INSPECTOR_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');

function createMiniInspectorDom() {
  class MiniClassList {
    constructor() { this._set = new Set(); }
    _load(str) { this._set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
    add(...xs) { xs.forEach(x => x && this._set.add(x)); }
    remove(...xs) { xs.forEach(x => this._set.delete(x)); }
    contains(x) { return this._set.has(x); }
    toggle(x, f) { const on = f === undefined ? !this._set.has(x) : Boolean(f); if (on) this._set.add(x); else this._set.delete(x); return on; }
    toString() { return Array.from(this._set).join(' '); }
  }

  function matchSingle(el, sel) {
    sel = sel.trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    let matchedAny = false;
    while ((m = attrRe.exec(sel)) !== null) {
      matchedAny = true;
      const k = m[1].trim();
      const v = m[2];
      if (!el._attrs.has(k)) return false;
      if (v !== undefined && el._attrs.get(k) !== v) return false;
    }
    const tagPart = sel.replace(/\[[^\]]+\]/g, '').trim();
    if (tagPart && tagPart.startsWith('.')) {
      matchedAny = true;
      if (!el.classList.contains(tagPart.slice(1))) return false;
    } else if (tagPart) {
      matchedAny = true;
      if (el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    }
    return matchedAny;
  }

  function matchesSelector(el, selector) {
    return String(selector).split(',').some(part => matchSingle(el, part));
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this.classList = new MiniClassList();
      this.children = [];
      this.parentElement = null;
      this._rootNode = null;
      this.style = { cssText: '', display: '' };
      this._listeners = new Map();
      this._text = '';
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this.scrollTop = 0;
      this._forcedConnected = undefined;
      this._computedDisplay = 'block';
    }
    get isConnected() {
      if (typeof this._forcedConnected === 'boolean') return this._forcedConnected;
      let cur = this;
      let depth = 0;
      while (cur && depth < 64) {
        if (cur === this.ownerDocument.root) return true;
        if (cur._rootNode && cur._rootNode.host) {
          cur = cur._rootNode.host;
        } else {
          cur = cur.parentElement;
        }
        depth += 1;
      }
      return false;
    }
    getRootNode() {
      let cur = this;
      let depth = 0;
      while (cur && depth < 64) {
        if (cur._rootNode) return cur._rootNode;
        if (!cur.parentElement) return cur;
        cur = cur.parentElement;
        depth += 1;
      }
      return this.ownerDocument;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._load(v); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) {
      if (k === 'class') this.className = String(v);
      else this._attrs.set(k, String(v));
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this._attrs.has(k);
    }
    removeAttribute(k) {
      this._attrs.delete(k);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.isFragment) {
        const list = child.children.slice();
        child.children = [];
        for (const c of list) this.appendChild(c);
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          this.appendChild(this.ownerDocument.createTextNode(n));
        } else if (n) {
          this.appendChild(n);
        }
      }
    }
    contains(target) {
      for (let cur = target; cur; cur = cur.parentElement) {
        if (cur === this) return true;
      }
      return false;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const e = Object.assign({
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      }, ev);
      const set = this._listeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) fn(e);
      }
      return e;
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (matchesSelector(cur, sel)) return cur;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchesSelector(c, sel)) out.push(c);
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
    visibilityState: 'visible',
    activeElement: null,
    _listeners: new Map(),
    createElement(tag) { return new MiniElement(tag, doc); },
    createTextNode(txt) {
      const n = new MiniElement('#text', doc);
      n._text = String(txt ?? '');
      return n;
    },
    createDocumentFragment() {
      return {
        isFragment: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    },
    querySelectorAll(sel) { return doc.root.querySelectorAll(sel); },
    querySelector(sel) { return doc.root.querySelector(sel); }
  };
  doc.root = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.root.appendChild(doc.head);
  doc.root.appendChild(doc.body);

  const win = {
    document: doc,
    getComputedStyle(target) {
      const disp = target?.style?.display || target?._computedDisplay || 'block';
      return { display: disp };
    },
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); }
  };
  doc.defaultView = win;

  return { doc, win, MiniElement };
}

function loadContextInspectorVm(overrides = {}) {
  const intervals = [];
  let nextTimerId = 1;
  const fakeSetInterval = (fn, ms) => {
    const rec = { id: nextTimerId++, fn, ms, cleared: false };
    intervals.push(rec);
    return rec.id;
  };
  const fakeClearInterval = (id) => {
    const rec = intervals.find(x => x.id === id);
    if (rec) rec.cleared = true;
  };
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    METER_DISPLAY_VERSION: '1.1.51',
    ...overrides
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(INSPECTOR_SRC, ctx, { filename: 'context-inspector.js' });
  return { ctx, intervals };
}

test('R25-07: normalizeSessionTurnRecord 完整提取驼峰与蛇形写缓存并修正单轮上下文与相邻轮次差值', () => {
  const variants = [
    { key: 'cacheWriteTokens', val: 90000 },
    { key: 'cacheCreationInputTokens', val: 90000 },
    { key: 'cacheCreationTokens', val: 90000 },
    { key: 'cache_creation_input_tokens', val: 90000 },
    { key: 'cache_write_tokens', val: 90000 },
    { key: 'cache_creation_tokens', val: 90000 }
  ];

  for (const { key, val } of variants) {
    const rec = rightPaneMod.normalizeSessionTurnRecord({
      callId: `call-${key}`,
      cascadeId: 'sess-cw-1',
      stepIndex: 1,
      timestamp: 1733400000000,
      model: 'Claude Opus 4.6',
      inputTokens: 10000,
      cacheReadTokens: 0,
      [key]: val,
      windowTokens: 200000
    });
    assert.equal(rec.cacheWriteTokens, 90000, `${key} 应透出 cacheWriteTokens`);
    assert.equal(rec.usedTokens, 100000, `${key} 应计入 usedTokens 防止首轮上下文低估 90%`);
    assert.equal(rec.basis, 'reported');
  }

  const turn1 = rightPaneMod.normalizeSessionTurnRecord({
    callId: 't1',
    cascadeId: 'sess-cw-delta',
    stepIndex: 1,
    timestamp: 1733400010000,
    model: 'Claude Opus 4.6',
    inputTokens: 10000,
    cache_creation_input_tokens: 90000,
    cacheReadTokens: 0,
    windowTokens: 200000
  });
  const turn2 = rightPaneMod.normalizeSessionTurnRecord({
    callId: 't2',
    cascadeId: 'sess-cw-delta',
    stepIndex: 2,
    timestamp: 1733400020000,
    model: 'Claude Opus 4.6',
    inputTokens: 4000,
    cacheWriteTokens: 0,
    cacheReadTokens: 100000,
    windowTokens: 200000
  });

  const cmp = rightPaneMod.compareAdjacentTurnRecords(turn1, turn2);
  assert.equal(cmp.comparable, true);
  assert.equal(cmp.delta, 4000);
  assert.equal(cmp.direction, 'up');

  const writeOnly = rightPaneMod.normalizeSessionTurnRecord({
    callId: 't-write-only',
    cascadeId: 'sess-cw-only',
    stepIndex: 1,
    model: 'Claude Opus 4.6',
    cache_write_tokens: 42000
  });
  assert.equal(writeOnly.cacheWriteTokens, 42000);
  assert.equal(writeOnly.usedTokens, 42000);
  assert.equal(writeOnly.basis, 'reported');
});

test('R25-07: 防双计标志与 contextWindowTokens 直传优先级及合并去重保留 cacheWriteTokens', () => {
  const includedFlagBool = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-1',
    cascadeId: 'sess-dup',
    stepIndex: 1,
    model: 'Claude Sonnet 4.6',
    inputTokens: 100000,
    cacheWriteTokens: 90000,
    cacheReadTokens: 5000,
    freshInputIncludesCacheWrite: true
  });
  assert.equal(includedFlagBool.cacheWriteTokens, 90000);
  assert.equal(includedFlagBool.usedTokens, 105000);

  const includedCreatedBool = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-2',
    cascadeId: 'sess-dup',
    stepIndex: 2,
    model: 'Claude Sonnet 4.6',
    inputTokens: 100000,
    cache_creation_input_tokens: 90000,
    cacheReadTokens: 5000,
    cacheCreationTokensIncluded: true
  });
  assert.equal(includedCreatedBool.cacheWriteTokens, 90000);
  assert.equal(includedCreatedBool.usedTokens, 105000);

  const includedNumOnly = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-3',
    cascadeId: 'sess-dup',
    stepIndex: 3,
    model: 'Claude Sonnet 4.6',
    inputTokens: 100000,
    cacheReadTokens: 5000,
    cacheCreationTokensIncluded: 90000
  });
  assert.equal(includedNumOnly.cacheWriteTokens, 90000);
  assert.equal(includedNumOnly.usedTokens, 105000);

  const partialIncludedNum = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-4',
    cascadeId: 'sess-dup',
    stepIndex: 4,
    model: 'Claude Sonnet 4.6',
    inputTokens: 60000,
    cacheWriteTokens: 80000,
    cacheCreationTokensIncluded: 50000,
    cacheReadTokens: 10000
  });
  assert.equal(partialIncludedNum.cacheWriteTokens, 80000);
  assert.equal(partialIncludedNum.usedTokens, 100000);

  const falseFlags = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-5',
    cascadeId: 'sess-dup',
    stepIndex: 5,
    model: 'Claude Sonnet 4.6',
    inputTokens: 10000,
    cacheWriteTokens: 40000,
    cacheCreationTokensIncluded: false,
    freshInputIncludesCacheWrite: false
  });
  assert.equal(falseFlags.cacheWriteTokens, 40000);
  assert.equal(falseFlags.usedTokens, 50000);

  const directCtx = rightPaneMod.normalizeSessionTurnRecord({
    callId: 'dup-6',
    cascadeId: 'sess-dup',
    stepIndex: 6,
    model: 'Claude Sonnet 4.6',
    contextWindowTokens: 123456,
    inputTokens: 10000,
    cacheWriteTokens: 40000,
    cacheReadTokens: 70000
  });
  assert.equal(directCtx.usedTokens, 123456);
  assert.equal(directCtx.cacheWriteTokens, 40000);

  const detailMerged = rightPaneMod.computeRightPaneSessionDetail({
    sessionId: 'sess-merge-cw',
    calls: [
      {
        callId: 'same-call',
        cascadeId: 'sess-merge-cw',
        stepIndex: 7,
        timestamp: 1733400001000,
        model: 'Claude Opus 4.6',
        inputTokens: 5000,
        cacheWriteTokens: 65000,
        cacheReadTokens: 0,
        windowTokens: 200000
      },
      {
        callId: 'same-call',
        cascadeId: 'sess-merge-cw',
        stepIndex: 7,
        timestamp: 1733400002000,
        model: 'Claude Opus 4.6',
        inputTokens: 5000,
        cacheReadTokens: 0,
        windowTokens: 200000
      }
    ]
  });
  assert.equal(detailMerged.latestRecord.cacheWriteTokens, 65000);
});

test('R25-08: buildUpdateSignature 纳入 cacheWrite 且顶部缓存构成轨道按写缓存动态补绘与分母对齐', () => {
  const { doc, win } = createMiniInspectorDom();
  const { ctx } = loadContextInspectorVm({
    window: win,
    document: doc,
    t: (k) => k
  });

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const nowTs = Date.now();

  const makePayload = (cw) => ({
    route: 'conv-cache-track',
    latest: { actual: 100000, budget: 200000, timestamp: nowTs },
    turns: [
      {
        turnIndex: 1,
        preview: 'Turn 1',
        calls: [
          {
            stepIndex: 1,
            inputTokens: 10000,
            cacheWriteTokens: cw,
            cacheReadTokens: 20000,
            outputTokens: 10000,
            totalInputTokens: 30000 + cw,
            durationSec: 2,
            timestamp: nowTs - 1000
          }
        ]
      }
    ]
  });

  const ctrl = ctx.renderContextInspectorInto(host, makePayload(0), { lang: 'zh-CN' });
  assert.equal(ctrl.getState().renderCount, 1);

  const cacheStrip0 = host.querySelector('[data-track="cache"]');
  assert.ok(cacheStrip0);
  assert.equal(cacheStrip0.children.length, 3);
  assert.equal(cacheStrip0.querySelector('[data-track-seg="cache-write"]'), null);

  ctrl.update(makePayload(60000));
  assert.equal(ctrl.getState().renderCount, 2, '仅 cacheWrite 变化时 buildUpdateSignature 应失效并触发重绘');

  const cacheStrip1 = host.querySelector('[data-track="cache"]');
  assert.ok(cacheStrip1);
  assert.equal(cacheStrip1.children.length, 4);
  const cwMark = cacheStrip1.querySelector('[data-track-seg="cache-write"]');
  assert.ok(cwMark);
  assert.equal(cwMark.style.width, '60%');

  const totalPct = cacheStrip1.children.reduce((acc, el) => acc + parseFloat(el.style.width), 0);
  assert.ok(Math.abs(totalPct - 100) < 0.01, `四段宽度之和应为 100%，实际 ${totalPct}`);

  const crMark = cacheStrip1.querySelector('[data-track-seg="cache-read"]');
  const freshMark = cacheStrip1.querySelector('[data-track-seg="fresh"]');
  const outMark = cacheStrip1.querySelector('[data-track-seg="output"]');
  assert.equal(crMark.style.width, '20%');
  assert.equal(freshMark.style.width, '10%');
  assert.equal(outMark.style.width, '10%');

  ctrl.update({
    route: 'conv-cache-track',
    latest: { actual: 100000, budget: 200000, timestamp: nowTs },
    sessionTokenTotals: {
      inputTokens: 10000,
      cacheWriteTokens: 40000,
      cacheReadTokens: 20000,
      outputTokens: 10000,
      totalTokens: 120000
    },
    turns: [
      {
        turnIndex: 1,
        preview: 'Turn 1',
        calls: [
          {
            stepIndex: 1,
            inputTokens: 10000,
            cacheReadTokens: 20000,
            outputTokens: 10000,
            totalInputTokens: 90000,
            durationSec: 2,
            timestamp: nowTs - 1000
          }
        ]
      }
    ]
  });
  const countAfterBase = ctrl.getState().renderCount;
  ctrl.update({
    route: 'conv-cache-track',
    latest: { actual: 100000, budget: 200000, timestamp: nowTs },
    sessionTokenTotals: {
      inputTokens: 10000,
      cacheWriteTokens: 50000,
      cacheReadTokens: 20000,
      outputTokens: 10000,
      totalTokens: 120000
    },
    turns: [
      {
        turnIndex: 1,
        preview: 'Turn 1',
        calls: [
          {
            stepIndex: 1,
            inputTokens: 10000,
            cacheReadTokens: 20000,
            outputTokens: 10000,
            totalInputTokens: 90000,
            durationSec: 2,
            timestamp: nowTs - 1000
          }
        ]
      }
    ]
  });
  assert.equal(ctrl.getState().renderCount, countAfterBase + 1, '仅有 snap.cacheWrite 变动时签名仍必须变化');

  ctrl.cleanup();
});

test('R25-08: tickCacheTimer 容器与 ShadowRoot host 不可见时跳过每秒 DOM 改写并在展开后恢复', () => {
  const { doc, win } = createMiniInspectorDom();
  let fakeNow = 1733500000000;
  const RealDate = Date;
  class FakeDate extends RealDate {
    static now() { return fakeNow; }
  }

  const { ctx, intervals } = loadContextInspectorVm({
    window: win,
    document: doc,
    Date: FakeDate,
    t: (k) => k
  });

  const shadowHost = doc.createElement('div');
  doc.body.appendChild(shadowHost);
  const shadowChildren = [];
  const shadowRoot = {
    nodeType: 11,
    host: shadowHost,
    children: shadowChildren,
    appendChild(c) { shadowChildren.push(c); return c; },
    querySelector: () => null
  };
  const container = doc.createElement('div');
  container._rootNode = shadowRoot;

  const ctrl = ctx.renderContextInspectorInto(container, {
    route: 'conv-timer-guard',
    latest: { actual: 50000, budget: 200000, timestamp: fakeNow - 10000 },
    turns: [
      {
        turnIndex: 1,
        calls: [{ stepIndex: 1, inputTokens: 10000, cacheReadTokens: 40000, outputTokens: 500, timestamp: fakeNow - 10000 }]
      }
    ]
  }, { lang: 'zh-CN' });

  const activeInterval = intervals.find(x => !x.cleared);
  assert.ok(activeInterval);
  const timerEl = container.querySelector('.om-window');
  assert.ok(timerEl);

  let textWriteCount = 0;
  let storedText = timerEl._text;
  Object.defineProperty(timerEl, 'textContent', {
    get() { return storedText; },
    set(v) { textWriteCount += 1; storedText = String(v ?? ''); },
    configurable: true
  });

  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1);

  container.hidden = true;
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'container.hidden=true 时应跳过每秒 DOM 改写');
  container.hidden = false;

  container.setAttribute('aria-hidden', 'true');
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'container aria-hidden=true 时应跳过每秒 DOM 改写');
  container.removeAttribute('aria-hidden');

  container.style.display = 'none';
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'container display:none 时应跳过每秒 DOM 改写');
  container.style.display = '';

  shadowHost.hidden = true;
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'ShadowRoot host hidden=true 时应跳过每秒 DOM 改写');
  shadowHost.hidden = false;

  shadowHost.setAttribute('aria-hidden', 'true');
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'ShadowRoot host aria-hidden=true 时应跳过每秒 DOM 改写');
  shadowHost.removeAttribute('aria-hidden');

  shadowHost._computedDisplay = 'none';
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'ShadowRoot host computed display:none 时应跳过每秒 DOM 改写');
  shadowHost._computedDisplay = 'block';

  shadowHost._forcedConnected = false;
  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 1, 'ShadowRoot host isConnected=false 时应跳过每秒 DOM 改写');
  assert.equal(activeInterval.cleared, false);
  shadowHost._forcedConnected = undefined;

  fakeNow += 1000;
  activeInterval.fn();
  assert.equal(textWriteCount, 2, '恢复可见后下一次 tick 应恢复倒计时 DOM 更新');

  ctrl.cleanup();
  assert.equal(activeInterval.cleared, true);
});

test('R25-08: 命令搜索框与底部 Bento 搜索框 keydown Escape 均具备完整组合输入早退守卫', () => {
  const { doc, win } = createMiniInspectorDom();
  const byId = new Map();
  const makeEl = (id, tag = 'div') => {
    const node = doc.createElement(tag);
    node.id = id;
    doc.body.appendChild(node);
    byId.set(id, node);
    return node;
  };
  for (const id of [
    'btn-inspector-view-tree', 'btn-inspector-view-slices',
    'ctx-tree-mode-full', 'ctx-tree-mode-delta',
    'btn-inspector-sort-size', 'btn-inspector-sort-order', 'btn-inspector-sort-name',
    'ctx-comp-preview-mode-raw', 'ctx-comp-preview-mode-render',
    'ctx-tree-coverage-badge', 'ctx-tree-scope-note',
    'ctx-composition-tree-list', 'ctx-slices-list',
    'ctx-comp-preview-title', 'ctx-comp-preview-meta', 'ctx-comp-preview-body',
    'ctx-inspector-attachments', 'btn-comp-preview-copy', 'ctx-inspector-asst-filters'
  ]) makeEl(id);
  const searchInp = makeEl('inp-inspector-search', 'input');

  const state = {
    inspectorViewMode: 'tree',
    inspectorSortBy: 'size',
    inspectorPreviewMode: 'raw',
    inspectorSearchQuery: '',
    inspectorAsstSubFilter: 'all'
  };
  let bentoRenderCount = 0;

  const { ctx } = loadContextInspectorVm({
    window: win,
    document: doc,
    state,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    setPillActive: () => {},
    jumpToStepOrTurn: () => {},
    CTX_COMP_COLOR_MAP: { system: '#5B8DEF' },
    renderSessionBentoSections: () => { bentoRenderCount += 1; }
  });

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const ctrl = ctx.renderContextInspectorInto(host, {
    route: 'conv-ime-guard',
    latest: { actual: 12000, budget: 100000, timestamp: Date.now() },
    commandExecutions: [
      { program: 'npm', command: 'npm test', status: 'ok', durationSec: 1.2, timestamp: Date.now() }
    ]
  }, { lang: 'zh-CN' });

  let cmdInp = host.querySelector('[data-om-ctx-cmd-search="true"]');
  assert.ok(cmdInp);
  cmdInp.value = 'npm';
  cmdInp.dispatchEvent({ type: 'input' });
  cmdInp = host.querySelector('[data-om-ctx-cmd-search="true"]');
  const rendersAfterInput = ctrl.getState().renderCount;

  cmdInp.dispatchEvent({ type: 'compositionstart' });
  const evCompState = cmdInp.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(evCompState.defaultPrevented, false);
  assert.equal(cmdInp.value, 'npm');
  assert.equal(ctrl.getState().renderCount, rendersAfterInput);
  cmdInp.dispatchEvent({ type: 'compositionend' });
  cmdInp = host.querySelector('[data-om-ctx-cmd-search="true"]');
  const rendersAfterCompEnd = ctrl.getState().renderCount;

  const evIsComp = cmdInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(evIsComp.defaultPrevented, false);
  assert.equal(cmdInp.value, 'npm');
  assert.equal(ctrl.getState().renderCount, rendersAfterCompEnd);

  const evKey229 = cmdInp.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(evKey229.defaultPrevented, false);
  assert.equal(cmdInp.value, 'npm');
  assert.equal(ctrl.getState().renderCount, rendersAfterCompEnd);

  const evNormalEsc = cmdInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(evNormalEsc.defaultPrevented, true);
  assert.equal(evNormalEsc.propagationStopped, true);
  assert.equal(host.querySelector('[data-om-ctx-cmd-search="true"]').value, '');
  assert.equal(ctrl.getState().renderCount, rendersAfterCompEnd + 1);

  ctx.initContextInspectorControls();
  searchInp.value = 'prompt';
  searchInp.dispatchEvent({ type: 'input' });
  assert.equal(state.inspectorSearchQuery, 'prompt');
  const bentoAfterInput = bentoRenderCount;

  searchInp.dispatchEvent({ type: 'compositionstart' });
  const bEvComp = searchInp.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(bEvComp.defaultPrevented, false);
  assert.equal(searchInp.value, 'prompt');
  assert.equal(state.inspectorSearchQuery, 'prompt');
  assert.equal(bentoRenderCount, bentoAfterInput);
  searchInp.dispatchEvent({ type: 'compositionend' });
  const bentoAfterCompEnd = bentoRenderCount;

  const bEvIsComp = searchInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(bEvIsComp.defaultPrevented, false);
  assert.equal(searchInp.value, 'prompt');
  assert.equal(bentoRenderCount, bentoAfterCompEnd);

  const bEv229 = searchInp.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(bEv229.defaultPrevented, false);
  assert.equal(searchInp.value, 'prompt');
  assert.equal(bentoRenderCount, bentoAfterCompEnd);

  const bEvEsc = searchInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(bEvEsc.defaultPrevented, true);
  assert.equal(bEvEsc.propagationStopped, true);
  assert.equal(searchInp.value, '');
  assert.equal(state.inspectorSearchQuery, '');
  assert.equal(bentoRenderCount, bentoAfterCompEnd + 1);

  ctrl.cleanup();
});
