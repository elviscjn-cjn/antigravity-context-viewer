'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const compactMod = require('../src/renderer/compact-right-pane.js');
const sidebarMod = require('../src/renderer/sidebar-account.js');

const ROOT = path.join(__dirname, '..');
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');

function createMiniDoc() {
  let createCalls = 0;
  let createNsCalls = 0;

  function makeNode(tag, ownerDoc) {
    const attrs = new Map();
    const listeners = new Map();
    const classSet = new Set();
    const style = {
      setProperty(k, v) { this[k] = String(v); },
      getPropertyValue(k) { return this[k] || ''; }
    };
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children: [],
      style,
      hidden: false,
      title: '',
      type: '',
      value: '',
      _text: '',
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === ownerDoc.body || cur === ownerDoc.head || cur === ownerDoc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ''); },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
      },
      classList: {
        add(...tokens) { for (const tok of tokens) if (tok) classSet.add(tok); },
        remove(...tokens) { for (const tok of tokens) classSet.delete(tok); },
        contains(tok) { return classSet.has(tok); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      getClientRects() { return this.hidden ? [] : [{ width: 320, height: 480 }]; },
      getBoundingClientRect() { return this.hidden ? { left: 0, top: 0, width: 0, height: 0 } : { left: 20, top: 40, width: 14, height: 14, bottom: 54, right: 34 }; },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const event = {
          type: typeof ev === 'string' ? ev : ev.type,
          stopped: false,
          defaultPrevented: false,
          stopPropagation() { this.stopped = true; },
          preventDefault() { this.defaultPrevented = true; },
          ...(typeof ev === 'object' ? ev : {})
        };
        const list = (listeners.get(event.type) || []).slice();
        for (const fn of list) fn(event);
        if (!event.stopped && this.parentNode) this.parentNode.dispatchEvent(event);
        return event;
      },
      click() { return this.dispatchEvent({ type: 'click' }); },
      matches(sel) {
        const s = String(sel || '').trim();
        if (s.startsWith('.')) return classSet.has(s.slice(1));
        const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = this.getAttribute(m[1]);
          return m[2] !== undefined ? val === m[2] : val !== null;
        }
        return this.tagName === s.toUpperCase();
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return node;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    getCreateCount() { return createCalls; },
    getCreateNsCount() { return createNsCalls; },
    resetCounts() { createCalls = 0; createNsCalls = 0; },
    createElement(tag) {
      createCalls += 1;
      return makeNode(tag, doc);
    },
    createElementNS(_ns, tag) {
      createNsCalls += 1;
      return makeNode(tag, doc);
    },
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    },
    querySelector(sel) {
      return doc.body ? doc.body.querySelector(sel) : null;
    },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = makeNode('html', doc);
  doc.head = makeNode('head', doc);
  doc.body = makeNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.resetCounts();
  return doc;
}

function createQuotaBoardEnv({ openColorPickerSpy = null } = {}) {
  const globalDoc = createMiniDoc();
  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  let rafSeq = 0;
  const rafQueue = new Map();
  const raf = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const caf = (id) => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
  };

  const win = {
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    getComputedStyle: () => ({ backgroundColor: 'rgb(24, 24, 28)', display: 'block', visibility: 'visible', getPropertyValue: () => '' })
  };
  globalDoc.defaultView = win;

  const sandbox = {
    document: globalDoc,
    window: win,
    localStorage,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Date,
    RegExp,
    Promise,
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    currentPanelLanguage: 'zh-CN',
    t: (k) => k,
    resolveTheme: () => 'dark',
    formatCountdownMsCompact: (ms) => `${Math.max(1, Math.round(ms / 60000))}m`,
    formatQuotaWindowTitle: (b) => (b?.windowKey === 'weekly' ? '7D' : '5H'),
    ...(openColorPickerSpy ? { openColorPicker: openColorPickerSpy } : {})
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${QUOTA_BOARD_SRC}\nthis.__exports = { POOL_PALETTES, POOL_SLOT_BY_PALETTE, getPoolPalette, readPoolColorOverrides, savePoolColorOverride, pickPoolColor, disposeActivePoolColorPicker, qbCreateEl, qbCreateSvgEl, buildQuotaBoardItemsFromView, createQuotaBoardController };`,
    sandbox
  );

  return {
    qb: sandbox.__exports,
    globalDoc,
    win,
    localStorage,
    flushRaf
  };
}

function makeMultiPoolView(nowMs) {
  return {
    accountScopeKey: 'acct_w15_pro6',
    currentModel: { poolKey: 'shared_gemini_carbon' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini Main',
        models: ['gemini-4-neon-high'],
        buckets: [
          { bucketId: 'gem_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.92, resetAtMs: nowMs + 5 * 86400_000 },
          { bucketId: 'gem_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.88, resetAtMs: nowMs + 3 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        models: ['claude-sonnet-4-5'],
        buckets: [
          { bucketId: '3p_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.70, resetAtMs: nowMs + 4 * 86400_000 },
          { bucketId: '3p_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.65, resetAtMs: nowMs + 2 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini Carbon',
        models: ['gemini-4-carbon'],
        buckets: [
          { bucketId: 'carbon_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.54, resetAtMs: nowMs + 6 * 86400_000 },
          { bucketId: 'carbon_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.41, resetAtMs: nowMs + 4 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_argon',
        title: 'Gemini Argon',
        models: ['gemini-4-argon'],
        buckets: [
          { bucketId: 'argon_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.78, resetAtMs: nowMs + 5 * 86400_000 },
          { bucketId: 'argon_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.62, resetAtMs: nowMs + 3 * 3600_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_helium',
        title: 'Gemini Helium',
        models: ['gemini-helium-high'],
        buckets: [
          { bucketId: 'helium_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.44, resetAtMs: nowMs + 5 * 86400_000 },
          { bucketId: 'helium_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.33, resetAtMs: nowMs + 2 * 3600_000 }
        ]
      }
    ]
  };
}

test('R15-10: extraPools 独立颜色槽位按 poolKey+windowShort 隔离且未自定义时继承主题调色板，不串改 Gemini 主池', () => {
  const nowMs = Date.UTC(2026, 11, 25, 6, 0, 0);
  const openPickerCalls = [];
  const env = createQuotaBoardEnv({
    openColorPickerSpy: (slotKey, anchor, title) => {
      openPickerCalls.push({ slotKey, title, anchor });
    }
  });
  const { qb, globalDoc } = env;

  const boardEl = globalDoc.createElement('div');
  globalDoc.body.appendChild(boardEl);

  const view = makeMultiPoolView(nowMs);
  const { items, extraPools } = qb.buildQuotaBoardItemsFromView(view, nowMs, {});

  assert.equal(extraPools.length, 3);
  const gem7d = items.find((it) => it.id === 'gemini-7d');
  const gem5h = items.find((it) => it.id === 'gemini-5h');
  const carbon7d = items.find((it) => it.poolKey === 'shared_gemini_carbon' && it.windowKey === 'weekly');
  const carbon5h = items.find((it) => it.poolKey === 'shared_gemini_carbon' && it.windowKey === '5h');
  const argon7d = items.find((it) => it.poolKey === 'shared_gemini_argon' && it.windowKey === 'weekly');
  const argon5h = items.find((it) => it.poolKey === 'shared_gemini_argon' && it.windowKey === '5h');
  const helium7d = items.find((it) => it.poolKey === 'shared_gemini_helium' && it.windowKey === 'weekly');
  const helium5h = items.find((it) => it.poolKey === 'shared_gemini_helium' && it.windowKey === '5h');

  assert.equal(gem7d.paletteId, 'gemini-7d');
  assert.equal(gem5h.paletteId, 'gemini-5h');

  const extraPaletteIds = [
    carbon7d.paletteId,
    carbon5h.paletteId,
    argon7d.paletteId,
    argon5h.paletteId,
    helium7d.paletteId,
    helium5h.paletteId
  ];
  assert.equal(new Set(extraPaletteIds).size, 6);
  for (const pid of extraPaletteIds) {
    assert.equal(Object.prototype.hasOwnProperty.call(qb.POOL_SLOT_BY_PALETTE, pid), false);
    assert.notEqual(pid, 'gemini-7d');
    assert.notEqual(pid, 'gemini-5h');
  }

  assert.equal(qb.getPoolPalette(carbon7d.paletteId).steps[8], qb.POOL_PALETTES['gemini-7d'].steps[8]);
  assert.equal(qb.getPoolPalette(carbon5h.paletteId).steps[8], qb.POOL_PALETTES['gemini-5h'].steps[8]);
  assert.equal(qb.getPoolPalette(helium5h.paletteId).steps[8], qb.POOL_PALETTES['gemini-5h'].steps[8]);

  const ctrl = qb.createQuotaBoardController(boardEl, {});
  ctrl.syncStatic(items, { forceStatic: true });

  const domRows = boardEl.querySelectorAll('.quota-row');
  const domCarbon5h = domRows.find((r) => r.getAttribute('data-pool-key') === 'shared_gemini_carbon' && r.getAttribute('data-window-key') === '5h');
  const domGem5h = domRows.find((r) => r.getAttribute('data-row-id') === 'gemini-5h');
  assert.ok(domCarbon5h);
  assert.ok(domGem5h);

  const carbonDot = domCarbon5h.querySelector('.row-color-dot');
  carbonDot.click();
  assert.equal(openPickerCalls.length, 0);

  const pickers = globalDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);
  pickers[0].value = '#7C3AED';
  pickers[0].dispatchEvent({ type: 'change' });

  const overrides = qb.readPoolColorOverrides();
  assert.equal(overrides[carbon5h.paletteId], '#7C3AED');
  assert.equal(overrides['gemini-5h'], undefined);
  assert.equal(overrides['gemini-7d'], undefined);
  assert.equal(overrides[carbon7d.paletteId], undefined);
  assert.equal(overrides[argon5h.paletteId], undefined);
  assert.equal(overrides[helium5h.paletteId], undefined);

  const dbg = ctrl.getDebugState();
  const gem5hHex = dbg.rows.find((r) => r.id === 'gemini-5h').colorHex;
  const carbon5hHex = dbg.rows.find((r) => r.poolKey === 'shared_gemini_carbon' && r.windowKey === '5h').colorHex;
  const argon5hHex = dbg.rows.find((r) => r.poolKey === 'shared_gemini_argon' && r.windowKey === '5h').colorHex;
  assert.notEqual(carbon5hHex, gem5hHex);
  assert.equal(qb.getPoolPalette('gemini-5h').steps[8], qb.POOL_PALETTES['gemini-5h'].steps[8]);
  assert.equal(qb.getPoolPalette(argon5h.paletteId).steps[8], qb.POOL_PALETTES['gemini-5h'].steps[8]);
  assert.ok(argon5hHex);

  const gemDot = domGem5h.querySelector('.row-color-dot');
  gemDot.click();
  assert.equal(openPickerCalls.length, 1);
  assert.equal(openPickerCalls[0].slotKey, 'poolGem5h');

  carbonDot.dispatchEvent({ type: 'dblclick' });
  assert.equal(qb.readPoolColorOverrides()[carbon5h.paletteId], undefined);
  assert.equal(qb.getPoolPalette(carbon5h.paletteId).steps[8], qb.POOL_PALETTES['gemini-5h'].steps[8]);

  ctrl.destroy();
});

test('R15-10: qbCreateEl 优先使用容器 ownerDocument 且 pickPoolColor 在 cancel/焦点返回/destroy/cleanup 下零残留', async () => {
  const nowMs = Date.UTC(2026, 11, 25, 6, 0, 0);
  const env = createQuotaBoardEnv();
  const { qb, globalDoc, win } = env;

  const subDoc = createMiniDoc();
  subDoc.defaultView = Object.assign(new EventTarget(), win);
  const boardEl = subDoc.createElement('div');
  subDoc.body.appendChild(boardEl);
  globalDoc.resetCounts();

  const view = makeMultiPoolView(nowMs);
  const { items } = qb.buildQuotaBoardItemsFromView(view, nowMs, {});
  const ctrl = qb.createQuotaBoardController(boardEl, {});
  ctrl.syncStatic(items, { forceStatic: true });

  assert.equal(globalDoc.getCreateCount(), 0);
  assert.equal(globalDoc.getCreateNsCount(), 0);
  const firstRow = boardEl.querySelector('.quota-row');
  assert.ok(firstRow);
  assert.equal(firstRow.ownerDocument, subDoc);
  const firstDot = firstRow.querySelector('.row-color-dot');
  assert.equal(firstDot.ownerDocument, subDoc);

  const directEl = qb.qbCreateEl('span', 'probe', 'ok', subDoc);
  assert.equal(directEl.ownerDocument, subDoc);
  const directViaNode = qb.qbCreateEl('span', 'probe2', 'ok', boardEl);
  assert.equal(directViaNode.ownerDocument, subDoc);

  qb.pickPoolColor('pool:shared_gemini_carbon:5h', firstDot, () => {}, { ownerKey: 'owner-1' });
  let pickers = subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);
  assert.equal(globalDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
  pickers[0].dispatchEvent({ type: 'cancel' });
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);

  qb.pickPoolColor('pool:shared_gemini_carbon:5h', firstDot, () => {}, { ownerKey: 'owner-1', focusCleanupDelayMs: 0 });
  pickers = subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);
  // Opening the native dialog blurs the input. Only a return to the owning window
  // schedules cleanup, so an active picker can still deliver its change event.
  pickers[0].dispatchEvent({ type: 'blur' });
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  subDoc.defaultView.dispatchEvent(new Event('focus'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);

  const carbonDot = boardEl.querySelectorAll('.quota-row')
    .find((r) => r.getAttribute('data-pool-key') === 'shared_gemini_carbon')
    .querySelector('.row-color-dot');
  carbonDot.click();
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  ctrl.cleanup();
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);

  ctrl.syncStatic(items, { forceStatic: true });
  const carbonDot2 = boardEl.querySelectorAll('.quota-row')
    .find((r) => r.getAttribute('data-pool-key') === 'shared_gemini_carbon')
    .querySelector('.row-color-dot');
  carbonDot2.click();
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);
  ctrl.destroy();
  assert.equal(subDoc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
});

test('R15-11: resolveCompactQuotaPool 优先匹配 poolKey 与精确模型 ID，不被宽泛 Gemini 家族规则短路劫持', () => {
  const fixedNow = Date.UTC(2026, 11, 25, 6, 0, 0);
  const HOUR = 3600_000;
  const view = {
    accountScopeKey: 'acct_ultra',
    syncState: 'fresh',
    fetchedAtMs: fixedNow - 5_000,
    currentModel: {
      modelId: 'MODEL_PLACEHOLDER_M556',
      productKey: 'gemini-helium',
      productLabel: 'Gemini Helium (High)',
      poolKey: 'shared_gemini_helium'
    },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini Main',
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M540', productKey: 'gemini-4-neon', productLabel: 'Gemini 4 Neon (High)' }
        ],
        buckets: [
          { windowKey: '5h', remainingFraction: 0.92, resetAtMs: fixedNow + 3 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.88, resetAtMs: fixedNow + 5 * 86400_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_helium',
        title: 'Gemini Helium',
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M556', productKey: 'gemini-helium', productLabel: 'Gemini Helium (High)' }
        ],
        buckets: [
          { windowKey: '5h', remainingFraction: 0.33, resetAtMs: fixedNow + 2 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.44, resetAtMs: fixedNow + 4 * 86400_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini Carbon',
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M667', productKey: 'gemini-4-carbon', productLabel: 'Gemini Carbon (High)' }
        ],
        buckets: [
          { windowKey: '5h', remainingFraction: 0.51, resetAtMs: fixedNow + 4 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.61, resetAtMs: fixedNow + 6 * 86400_000 }
        ]
      },
      {
        poolKey: 'shared_gemini_argon',
        title: 'Gemini Argon',
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M681', productKey: 'gemini-4-argon', productLabel: 'Gemini Argon (High)' }
        ],
        buckets: [
          { windowKey: '5h', remainingFraction: 0.27, resetAtMs: fixedNow + 1 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.77, resetAtMs: fixedNow + 5 * 86400_000 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        models: [
          { modelId: 'claude-opus-4-6', productKey: 'claude-opus-4-6', productLabel: 'Claude Opus 4.6' }
        ],
        buckets: [
          { windowKey: '5h', remainingFraction: 0.59, resetAtMs: fixedNow + 2 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.18, resetAtMs: fixedNow + 4 * 86400_000 }
        ]
      }
    ]
  };

  const pByActiveKey = compactMod.resolveCompactQuotaPool(view, {
    productLabel: 'Gemini Helium (High)',
    poolKey: 'shared_gemini_helium'
  });
  assert.equal(pByActiveKey.poolKey, 'shared_gemini_helium');

  const pByCurrentKey = compactMod.resolveCompactQuotaPool(view, null);
  assert.equal(pByCurrentKey.poolKey, 'shared_gemini_helium');

  const pByExactId = compactMod.resolveCompactQuotaPool(
    { ...view, currentModel: { poolKey: 'shared_gemini_main' } },
    { modelId: 'MODEL_PLACEHOLDER_M556', productLabel: 'Gemini Helium (High)' }
  );
  assert.equal(pByExactId.poolKey, 'shared_gemini_helium');

  const pCarbon = compactMod.resolveCompactQuotaPool(
    { ...view, currentModel: { poolKey: 'shared_gemini_main' } },
    { modelId: 'MODEL_PLACEHOLDER_M667', productLabel: 'Gemini Carbon (High)' }
  );
  assert.equal(pCarbon.poolKey, 'shared_gemini_carbon');

  const pArgon = compactMod.resolveCompactQuotaPool(
    { ...view, currentModel: { poolKey: 'shared_gemini_main' } },
    { modelId: 'MODEL_PLACEHOLDER_M681', productLabel: 'Gemini Argon (High)' }
  );
  assert.equal(pArgon.poolKey, 'shared_gemini_argon');

  const qHelium = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    activeModel: { modelId: 'MODEL_PLACEHOLDER_M556', productLabel: 'Gemini Helium (High)', poolKey: 'shared_gemini_helium' },
    quotaView: view,
    nowMs: fixedNow
  });
  assert.equal(qHelium.poolTitle, 'Gemini Helium');
  assert.equal(Math.round(qHelium.windows[0].remainingPct), 33);
  assert.equal(Math.round(qHelium.windows[1].remainingPct), 44);

  const qClaude = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    activeModel: { modelId: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
    quotaView: view,
    nowMs: fixedNow
  });
  assert.equal(qClaude.isClaudePool, true);
  assert.equal(Math.round(qClaude.windows[0].remainingPct), 59);

  const sharedMainOnlyView = {
    ...view,
    currentModel: { poolKey: 'shared_gemini_main' },
    pools: [view.pools[0], view.pools[4]]
  };
  const pHeliumOnMain = compactMod.resolveCompactQuotaPool(sharedMainOnlyView, {
    modelId: 'MODEL_PLACEHOLDER_M556',
    productLabel: 'Gemini Helium (High)'
  });
  assert.equal(pHeliumOnMain.poolKey, 'shared_gemini_main');
});

test('R15-11: findOverviewMountTarget 在分屏模式下优先匹配当前活跃焦点面板容器', () => {
  const doc = createMiniDoc();
  const splitRoot = doc.createElement('div');
  splitRoot.className = 'split-root';
  doc.body.appendChild(splitRoot);

  const buildSplitPane = (paneId) => {
    const pane = doc.createElement('div');
    pane.setAttribute('data-pane-id', paneId);
    const editorArea = doc.createElement('div');
    const textarea = doc.createElement('textarea');
    editorArea.appendChild(textarea);

    const overview = doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    overview.setAttribute('data-pane-owner', paneId);
    const scroll = doc.createElement('div');
    scroll.className = 'overflow-y-auto';
    const innerBtn = doc.createElement('button');
    scroll.appendChild(innerBtn);
    overview.appendChild(scroll);

    pane.appendChild(editorArea);
    pane.appendChild(overview);
    splitRoot.appendChild(pane);
    return { pane, textarea, overview, scroll, innerBtn };
  };

  const left = buildSplitPane('left');
  const right = buildSplitPane('right');

  const defaultTarget = compactMod.findOverviewMountTarget(doc);
  assert.equal(defaultTarget.overviewPanel, left.overview);

  doc.activeElement = right.textarea;
  const focusedEditorTarget = compactMod.findOverviewMountTarget(doc);
  assert.equal(focusedEditorTarget.overviewPanel, right.overview);
  assert.equal(focusedEditorTarget.scrollContainer, right.scroll);

  doc.activeElement = right.innerBtn;
  const focusedOverviewTarget = compactMod.findOverviewMountTarget(doc);
  assert.equal(focusedOverviewTarget.overviewPanel, right.overview);

  doc.activeElement = doc.body;
  right.pane.setAttribute('data-focused', 'true');
  const markerTarget = compactMod.findOverviewMountTarget(doc);
  assert.equal(markerTarget.overviewPanel, right.overview);

  right.pane.removeAttribute('data-focused');
  doc.activeElement = left.textarea;
  const switchedBackTarget = compactMod.findOverviewMountTarget(doc);
  assert.equal(switchedBackTarget.overviewPanel, left.overview);
});

test('R15-11: sidebar-account resolveDualWindowQuota 修复 isFallbackPool 重言式且无权限/无额度桶时平滑回退主池', () => {
  const ctrl = sidebarMod.createSidebarAccountController({});
  const resolveDual = ctrl.resolveDualWindowQuota;
  assert.equal(typeof resolveDual, 'function');

  const baseAcc = {
    email: 'tester@example.com',
    quotaSnapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini Main',
          buckets: [
            { windowKey: '5h', windowShort: '5h', remainingFraction: 0.84, countdownText: '3h 10m' },
            { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.72, countdownText: '4d 12h' }
          ]
        }
      ]
    }
  };

  const resDefaultNoView = resolveDual(baseAcc, null);
  assert.equal(resDefaultNoView.hasAny, true);
  assert.equal(resDefaultNoView.poolKey, 'shared_gemini_main');
  assert.equal(resDefaultNoView.pct5h, 84);
  assert.equal(resDefaultNoView.pctWeekly, 72);
  assert.equal(resDefaultNoView.isFallbackPool, false);

  // Live quota must identify the active account before it can override a snapshot.
  const unscoped = resolveDual(baseAcc, {
    currentModel: { poolKey: 'shared_gemini_carbon' },
    pools: [{ poolKey: 'shared_gemini_carbon', buckets: [{ windowKey: '5h', remainingFraction: 0.01 }] }]
  });
  assert.equal(unscoped.quotaSource, 'snapshot');
  assert.equal(unscoped.poolKey, 'shared_gemini_main');
  assert.equal(unscoped.pct5h, 84);
  assert.equal(unscoped.currentModelPoolKey, '');
  assert.equal(unscoped.isFallbackPool, false);

  const resDefaultEmptyKey = resolveDual(baseAcc, {
    email: baseAcc.email,
    currentModel: { poolKey: '' },
    pools: baseAcc.quotaSnapshot.pools
  });
  assert.equal(resDefaultEmptyKey.hasAny, true);
  assert.equal(resDefaultEmptyKey.poolKey, 'shared_gemini_main');
  assert.equal(resDefaultEmptyKey.isFallbackPool, false);

  const resCarbonReady = resolveDual(baseAcc, {
    email: baseAcc.email,
    currentModel: { poolKey: 'shared_gemini_carbon', productLabel: 'Gemini Carbon' },
    pools: [
      ...baseAcc.quotaSnapshot.pools,
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini Carbon',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: 0.45 },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.60 }
        ]
      }
    ]
  });
  assert.equal(resCarbonReady.quotaSource, 'live');
  assert.equal(resCarbonReady.hasAny, true);
  assert.equal(resCarbonReady.poolKey, 'shared_gemini_carbon');
  assert.equal(resCarbonReady.pct5h, 45);
  assert.equal(resCarbonReady.pctWeekly, 60);
  assert.equal(resCarbonReady.isFallbackPool, false);

  const resNoPermFallback = resolveDual(baseAcc, {
    email: baseAcc.email,
    currentModel: { poolKey: 'shared_gemini_carbon', productLabel: 'Gemini Carbon' },
    pools: [
      ...baseAcc.quotaSnapshot.pools,
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini Carbon',
        noPermission: true,
        status: 'no_permission',
        buckets: []
      }
    ]
  });
  assert.equal(resNoPermFallback.hasAny, true);
  assert.equal(resNoPermFallback.poolKey, 'shared_gemini_main');
  assert.equal(resNoPermFallback.pct5h, 84);
  assert.equal(resNoPermFallback.pctWeekly, 72);
  assert.equal(resNoPermFallback.isFallbackPool, true);

  const resEmptyBucketsFallback = resolveDual(baseAcc, {
    email: baseAcc.email,
    currentModel: { poolKey: 'shared_gemini_helium', productLabel: 'Gemini Helium' },
    pools: [
      ...baseAcc.quotaSnapshot.pools,
      {
        poolKey: 'shared_gemini_helium',
        title: 'Gemini Helium',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: null },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: null }
        ]
      }
    ]
  });
  assert.equal(resEmptyBucketsFallback.hasAny, true);
  assert.equal(resEmptyBucketsFallback.poolKey, 'shared_gemini_main');
  assert.equal(resEmptyBucketsFallback.pct5h, 84);
  assert.equal(resEmptyBucketsFallback.pctWeekly, 72);
  assert.equal(resEmptyBucketsFallback.isFallbackPool, true);

  const resMissingPoolFallback = resolveDual(baseAcc, {
    email: baseAcc.email,
    currentModel: { poolKey: 'shared_gemini_argon', productLabel: 'Gemini Argon' },
    pools: baseAcc.quotaSnapshot.pools
  });
  assert.equal(resMissingPoolFallback.hasAny, true);
  assert.equal(resMissingPoolFallback.poolKey, 'shared_gemini_main');
  assert.equal(resMissingPoolFallback.isFallbackPool, true);

  ctrl.dispose();
});
