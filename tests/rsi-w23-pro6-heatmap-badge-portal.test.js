'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
const STAR_BADGE_MOD = require('../src/renderer/star-founder-badge.js');
const PORTAL_MOD = require('../src/renderer/quick-issue-pr-portal.js');
const METER_CORE = require('../lib/meter-core.js');

function createCompactHeatmapScrollHarness(options = {}) {
  const compactSliceEnd = HEATMAP_SRC.indexOf('  computeTimelineWindow();\n  void syncTokenHistoryFromHost();');
  const compactSlice = HEATMAP_SRC.slice(0, compactSliceEnd) + '\nglobalThis.__compactGeomCacheRef = _compactGeomCache;\nglobalThis.__compactObservedScrollBoxesRef = _compactObservedScrollBoxes;\nglobalThis.__readCompactNodeRect = readCompactNodeRect;\nglobalThis.__readCompactScrollBoxWidth = readCompactScrollBoxWidth;\nglobalThis.__positionCompactHeatPop = positionCompactHeatPop;\n';

  class TrackedNode {
    constructor(tag, id = '', opts = {}) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.id = id;
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.title = '';
      this.hidden = false;
      this.attrs = {};
      this.style = {};
      this.children = [];
      this.parentElement = null;
      this.listeners = {};
      this._rootNode = opts.rootNode || null;
      this._connected = opts.connected !== undefined ? Boolean(opts.connected) : true;
      this._rect = {
        left: opts.left ?? 12,
        top: opts.top ?? 24,
        width: opts.width ?? (options.initialWidth ?? 680),
        height: opts.height ?? 120
      };
      this.rectMeasureCalls = 0;
      this.replaceChildrenCalls = 0;
    }
    get isConnected() {
      if (!this._connected) return false;
      let cur = this.parentElement;
      while (cur) {
        if (cur._connected === false) return false;
        cur = cur.parentElement;
      }
      return true;
    }
    set isConnected(v) {
      this._connected = Boolean(v);
    }
    get offsetWidth() {
      this.offsetMeasureCalls = (this.offsetMeasureCalls || 0) + 1;
      return this._offsetWidth ?? 0;
    }
    get offsetHeight() {
      return this._offsetHeight ?? 0;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur._rootNode || cur;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    setAttribute(k, v) { this.attrs[String(k)] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, String(k)) ? this.attrs[String(k)] : null; }
    removeAttribute(k) { delete this.attrs[String(k)]; }
    appendChild(c) {
      if (!c) return c;
      if (c.parentElement) {
        const idx = c.parentElement.children.indexOf(c);
        if (idx >= 0) c.parentElement.children.splice(idx, 1);
      }
      c.parentElement = this;
      this.children.push(c);
      return c;
    }
    replaceChildren(...cs) {
      this.replaceChildrenCalls += 1;
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const c of cs) this.appendChild(c);
    }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    getBoundingClientRect() {
      this.rectMeasureCalls += 1;
      return { ...this._rect };
    }
    get classList() {
      const self = this;
      return {
        add(cls) {
          const set = new Set(String(self.className || '').split(/\s+/).filter(Boolean));
          set.add(cls);
          self.className = Array.from(set).join(' ');
        },
        remove(cls) {
          const set = new Set(String(self.className || '').split(/\s+/).filter(Boolean));
          set.delete(cls);
          self.className = Array.from(set).join(' ');
        },
        toggle(cls, force) {
          const set = new Set(String(self.className || '').split(/\s+/).filter(Boolean));
          const has = set.has(cls);
          const next = force === undefined ? !has : Boolean(force);
          if (next) set.add(cls); else set.delete(cls);
          self.className = Array.from(set).join(' ');
          return next;
        }
      };
    }
  }

  const outerScroller = new TrackedNode('div', 'outer-panel-scroller');
  const shadowHost = new TrackedNode('div', 'ag-panel-shadow-host');
  outerScroller.appendChild(shadowHost);
  const shadowRootStub = { host: shadowHost };

  const chatStreamScroller = new TrackedNode('div', 'chat-stream-scroller');
  const chatMessageRow = new TrackedNode('div', 'chat-message-row');
  chatStreamScroller.appendChild(chatMessageRow);

  const scrollBox = new TrackedNode('div', 'h-scroll-box', { rootNode: shadowRootStub, width: options.initialWidth ?? 680 });
  const weeklyBox = new TrackedNode('div', 'h-weekly-box');
  const cumBox = new TrackedNode('div', 'h-cum-box');
  const monthlyBox = new TrackedNode('div', 'h-monthly-box');
  const yearlyBox = new TrackedNode('div', 'h-yearly-box');
  const rangeEl = new TrackedNode('span', 'h-win-range');
  const sumTokensEl = new TrackedNode('span', 'h-sum-tokens');
  const sumCostEl = new TrackedNode('span', 'h-sum-cost');
  const sumDailyAvgEl = new TrackedNode('span', 'h-sum-daily-avg');
  const sumActiveAvgEl = new TrackedNode('span', 'h-sum-active-avg');
  scrollBox.appendChild(weeklyBox);
  scrollBox.appendChild(cumBox);
  scrollBox.appendChild(monthlyBox);
  scrollBox.appendChild(yearlyBox);

  const elements = {
    'h-scroll-box': scrollBox,
    'h-weekly-box': weeklyBox,
    'h-cum-box': cumBox,
    'h-monthly-box': monthlyBox,
    'h-yearly-box': yearlyBox,
    'h-win-range': rangeEl,
    'h-sum-tokens': sumTokensEl,
    'h-sum-cost': sumCostEl,
    'h-sum-daily-avg': sumDailyAvgEl,
    'h-sum-active-avg': sumActiveAvgEl
  };

  let weakMapAllocCount = 0;
  class CountingWeakMap extends WeakMap {
    constructor(entries) {
      super(entries);
      weakMapAllocCount += 1;
    }
  }

  const windowListeners = new Map();
  const documentListeners = new Map();
  const resizeObservers = [];
  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.unobserved = [];
      resizeObservers.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) {
      this.targets.delete(target);
      this.unobserved.push(target);
    }
    disconnect() { this.targets.clear(); }
    trigger(entries) {
      this.cb(entries);
    }
  }

  const heatPopDate = new TrackedNode('div');
  const heatPopVal = new TrackedNode('div');
  const heatPopDet = new TrackedNode('div');
  const heatPop = new TrackedNode('div', 'heat-pop', { width: 180, height: 64 });
  heatPop._offsetWidth = 180;
  heatPop._offsetHeight = 64;
  heatPop.textContent = '2026-12-20 35M';

  const dailyMap = {
    '2026-12-10': { total: 22_000_000, input: 10_000_000, output: 4_000_000, cache: 8_000_000 },
    '2026-12-15': { total: 48_000_000, input: 20_000_000, output: 8_000_000, cache: 20_000_000 },
    '2026-12-20': { total: 35_000_000, input: 15_000_000, output: 6_000_000, cache: 14_000_000 }
  };

  const winObj = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    }
  };
  const docObj = {
    nodeType: 9,
    createElement: (tag) => new TrackedNode(tag),
    createElementNS: (_ns, tag) => new TrackedNode(tag),
    addEventListener(type, fn) {
      if (!documentListeners.has(type)) documentListeners.set(type, []);
      documentListeners.get(type).push(fn);
    }
  };

  const ctx = {
    console, Math, Date, Number, String, Array, Object,
    WeakMap: CountingWeakMap,
    WeakSet, Map, Set, Intl, isFinite,
    ResizeObserver: FakeResizeObserver,
    window: winObj,
    document: docObj,
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    ANTIGRAVITY_TOKEN_DATA: { dailyMap, planStatus: {}, customPlanSettings: {} },
    activeHeatView: 'weekly',
    activeCostModel: 'gemini-3.8-flash',
    activeCostMode: 'standard',
    activeTokenSource: 'all',
    activeTokenAccountFilter: 'all',
    currentPanelLanguage: 'en',
    heatMonthOffset: 0,
    heatYearOffset: 0,
    customColors: { tokenAccent: '#3274f6' },
    state: { csiSelectedDate: '' },
    el: (id) => elements[id] || null,
    getEffectiveHeatmapScale: () => ['#1f1f24', '#264f78', '#2f6fb0', '#4090e3', '#6db5ff'],
    resolveEffectiveTheme: () => 'dark',
    computeTimelineWindow: () => ({
      firstStr: '2026-12-10',
      winStart: new Date(2026, 0, 4),
      winEnd: new Date(2026, 11, 25),
      today: new Date(2026, 11, 25),
      totalDays: 356
    }),
    addDays: (dt, delta) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta),
    formatLocalYmd: (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
    formatDotYmd: (dt) => `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, '0')}.${String(dt.getDate()).padStart(2, '0')}`,
    calculateIntervalCost: (_map, dates) => ({
      totalTokens: 105_000_000,
      totalCostUSD: 12.5,
      dailyAverageUSD: 0.42,
      activeDailyAverageUSD: 4.16,
      activeDays: Math.min(3, (dates || []).length)
    }),
    getDailyModelCost: () => ({ costUSD: 1.5 }),
    formatUsdMetricDisplay: (v) => `$${Number(v).toFixed(2)}`,
    formatUsdMetricTooltip: (v) => `$${Number(v).toFixed(2)}`,
    fmtYi: (v) => `${(Number(v || 0) / 1e6).toFixed(1)}M`,
    formatCompactTokenCount: (v) => `${(Number(v || 0) / 1e6).toFixed(0)}M`,
    getLvl: (tokens) => (tokens > 0 ? 3 : 0),
    getContinuousHeatColor: () => '#4090e3',
    omHmLoadHeatThresholdConfig: () => ({ mode: 'auto', thresholdsM: [10, 30, 80, 180] }),
    omHmBuildClassicScaleSpec: () => ({ fallbackToAbsolute: true, exactLabels: null, resolveLevel: () => 2 }),
    resolveEffectivePlanStatus: () => ({ isZeroExtraCost: true }),
    hidePopover() {},
    switchHeatView() {},
    t: (k, vars) => (vars ? `${k}:${JSON.stringify(vars)}` : k),
    globalThis: null
  };
  ctx.globalThis = ctx;
  ctx.__AGContextMeterCore = METER_CORE;

  vm.createContext(ctx);
  vm.runInContext(compactSlice, ctx);

  return {
    ctx,
    TrackedNode,
    elements,
    outerScroller,
    shadowHost,
    shadowRootStub,
    chatStreamScroller,
    chatMessageRow,
    scrollBox,
    heatPop,
    winObj,
    docObj,
    getWeakMapAllocCount: () => weakMapAllocCount,
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null,
    fireDocumentScroll: (target) => {
      for (const fn of documentListeners.get('scroll') || []) fn({ target });
    },
    fireWindowScroll: (target) => {
      for (const fn of windowListeners.get('scroll') || []) fn({ target });
    },
    fireWindowResize: () => {
      for (const fn of windowListeners.get('resize') || []) fn({ target: winObj });
    }
  };
}

function createConnectedMiniDom() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    head: null,
    body: null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const listeners = new Map();
      const el = {
        nodeType: 1,
        tagName: String(tag || 'DIV').toUpperCase(),
        ownerDocument: doc,
        parentElement: null,
        children: [],
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        title: '',
        placeholder: '',
        type: '',
        tabIndex: 0,
        style: {},
        _textContent: '',
        _innerHTML: '',
        get isConnected() {
          let cur = el;
          while (cur) {
            if (cur === doc.body || cur === doc.head) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        get id() { return attrs.get('id') || ''; },
        set id(v) { attrs.set('id', String(v || '')); },
        get className() { return Array.from(classes).join(' '); },
        set className(v) {
          classes.clear();
          String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        classList: {
          add(...cs) { cs.forEach((c) => classes.add(c)); },
          remove(...cs) { cs.forEach((c) => classes.delete(c)); },
          contains(c) { return classes.has(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c); else classes.delete(c);
            return Boolean(force);
          }
        },
        get textContent() {
          if (!el.children.length) return el._textContent;
          return el._textContent + el.children.map((c) => c.textContent).join('');
        },
        set textContent(v) {
          el._textContent = String(v ?? '');
          el.children = [];
        },
        get innerHTML() { return el._innerHTML || ''; },
        set innerHTML(v) {
          el._innerHTML = String(v ?? '');
          for (const c of el.children) c.parentElement = null;
          el.children = [];
          el._textContent = '';
        },
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        setAttribute(k, v) {
          const ks = String(k);
          const vs = String(v);
          attrs.set(ks, vs);
          if (ks === 'tabindex') el.tabIndex = Number(vs);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        hasAttribute(k) { return attrs.has(String(k)); },
        removeAttribute(k) { attrs.delete(String(k)); },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          el.children.push(child);
          return child;
        },
        insertBefore(child, ref) {
          if (!child) return child;
          if (ref && ref.parentElement !== el) {
            throw new Error('NotFoundError: reference node is not a child of this node');
          }
          if (child.parentElement) child.remove();
          child.parentElement = el;
          const idx = ref ? el.children.indexOf(ref) : -1;
          if (idx >= 0) el.children.splice(idx, 0, child);
          else el.children.push(child);
          return child;
        },
        removeChild(child) {
          const idx = el.children.indexOf(child);
          if (idx >= 0) {
            el.children.splice(idx, 1);
            child.parentElement = null;
          }
          return child;
        },
        remove() {
          if (!el.parentElement) return;
          el.parentElement.removeChild(el);
        },
        replaceChildren(...nodes) {
          for (const c of el.children) c.parentElement = null;
          el.children = [];
          for (const n of nodes) el.appendChild(n);
        },
        contains(target) {
          let cur = target;
          while (cur) {
            if (cur === el) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        focus() { doc.activeElement = el; },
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
        dispatchEvent(type, extra = {}) {
          let stopped = false;
          const ev = {
            type,
            target: extra.target || el,
            defaultPrevented: false,
            stopPropagation() { stopped = true; },
            preventDefault() { ev.defaultPrevented = true; },
            ...extra
          };
          for (const fn of (listeners.get(type) || []).slice()) fn(ev);
          if (!stopped && extra.bubbles) {
            let p = el.parentElement;
            while (p && !stopped) {
              for (const fn of (p._getListeners?.(type) || []).slice()) fn(ev);
              p = p.parentElement;
            }
            if (!stopped) {
              for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
            }
          }
          return ev;
        },
        _getListeners(type) {
          return listeners.get(type) || [];
        },
        click() {
          if (el.disabled) return;
          el.dispatchEvent('click', { target: el, bubbles: true });
        },
        querySelectorAll(sel) {
          const all = [];
          const walk = (n) => {
            for (const c of n.children || []) {
              all.push(c);
              walk(c);
            }
          };
          walk(el);
          const matchSimple = (node, s) => {
            if (!s) return false;
            if (s.startsWith('#')) return node.id === s.slice(1);
            if (s.startsWith('.')) {
              return s.split('.').filter(Boolean).every((c) => node.classList.contains(c));
            }
            const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
            if (attrMatch) return node.getAttribute(attrMatch[1]) === attrMatch[2];
            if (s === 'input.ag-star-input') return node.tagName === 'INPUT' && node.classList.contains('ag-star-input');
            if (/^[a-zA-Z]+$/.test(s)) return node.tagName === s.toUpperCase();
            return false;
          };
          const parts = String(sel || '').trim().split(/\s+/).filter(Boolean);
          if (!parts.length) return [];
          const leaf = parts[parts.length - 1];
          const ancestors = parts.slice(0, -1);
          return all.filter((n) => {
            if (!matchSimple(n, leaf)) return false;
            if (!ancestors.length) return true;
            let ancIdx = ancestors.length - 1;
            let cur = n.parentElement;
            while (cur && ancIdx >= 0) {
              if (matchSimple(cur, ancestors[ancIdx])) ancIdx -= 1;
              cur = cur.parentElement;
            }
            return ancIdx < 0;
          });
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        },
        getElementById(id) {
          return el.querySelector('#' + id);
        }
      };
      return el;
    },
    createElementNS(_ns, tag) { return doc.createElement(tag); },
    getElementById(id) { return doc.body ? doc.body.querySelector('#' + id) : null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    dispatchDocEvent(type, extra = {}) {
      const ev = {
        type,
        target: extra.target || doc,
        defaultPrevented: false,
        stopPropagation() {},
        preventDefault() { ev.defaultPrevented = true; },
        ...extra
      };
      for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
      return ev;
    }
  };
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  return doc;
}

test('R23-10: unrelated 120Hz chat stream scrolls ignore geometry invalidation with zero WeakMap allocations', () => {
  const h = createCompactHeatmapScrollHarness({ initialWidth: 680 });
  const cellNode = new h.TrackedNode('div', 'sample-cell', { left: 40, top: 80, width: 12, height: 12 });
  h.scrollBox.appendChild(cellNode);

  h.ctx.renderHeatmapMonthly();
  const rect1 = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  h.ctx.__positionCompactHeatPop(rect1);

  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  assert.equal(cellNode.rectMeasureCalls, 1);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.width, 180);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.height, 64);
  assert.equal(h.ctx.__compactGeomCacheRef.viewportDirty, false);

  const allocsBefore = h.getWeakMapAllocCount();
  const rectEpochBefore = h.ctx.__compactGeomCacheRef.rectEpoch;
  const sizeEpochBefore = h.ctx.__compactGeomCacheRef.sizeEpoch;

  for (let i = 0; i < 120; i += 1) {
    h.fireDocumentScroll(h.chatStreamScroller);
    h.fireDocumentScroll(h.chatMessageRow);
  }

  assert.equal(h.getWeakMapAllocCount(), allocsBefore);
  assert.equal(h.ctx.__compactGeomCacheRef.rectEpoch, rectEpochBefore);
  assert.equal(h.ctx.__compactGeomCacheRef.sizeEpoch, sizeEpochBefore);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.width, 180);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.height, 64);
  assert.equal(h.ctx.__compactGeomCacheRef.viewportDirty, false);

  h.ctx.renderHeatmapMonthly();
  const rect2 = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  assert.equal(cellNode.rectMeasureCalls, 1);
  assert.equal(rect2.left, 40);
  assert.equal(rect2.top, 80);
});

test('R23-10: relevant scroll bumps rectEpoch only while keeping scrollBoxW and tipSize cached; resize invalidates size', () => {
  const h = createCompactHeatmapScrollHarness({ initialWidth: 680 });
  const cellNode = new h.TrackedNode('div', 'sample-cell', { left: 40, top: 80, width: 12, height: 12 });
  h.scrollBox.appendChild(cellNode);

  h.ctx.renderHeatmapMonthly();
  const firstRect = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  h.ctx.__positionCompactHeatPop(firstRect);
  const allocsBefore = h.getWeakMapAllocCount();
  const tipMeasuresBefore = h.heatPop.offsetMeasureCalls;

  cellNode._rect.top = 152;
  h.fireDocumentScroll(h.scrollBox);
  assert.equal(h.getWeakMapAllocCount(), allocsBefore);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.width, 180);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize?.height, 64);
  assert.equal(h.ctx.__compactGeomCacheRef.viewportDirty, false);

  const refreshedAfterSelfScroll = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  assert.equal(refreshedAfterSelfScroll.top, 152);
  assert.equal(cellNode.rectMeasureCalls, 2);

  h.ctx.renderHeatmapMonthly();
  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  h.ctx.__positionCompactHeatPop(refreshedAfterSelfScroll);
  assert.equal(h.heatPop.offsetMeasureCalls, tipMeasuresBefore);

  cellNode._rect.top = 210;
  h.fireDocumentScroll(h.outerScroller);
  const refreshedAfterHostAncestorScroll = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  assert.equal(refreshedAfterHostAncestorScroll.top, 210);
  assert.equal(cellNode.rectMeasureCalls, 3);
  assert.equal(h.scrollBox.rectMeasureCalls, 1);

  cellNode._rect.top = 260;
  h.fireWindowScroll(h.winObj);
  const refreshedAfterWindowScroll = h.ctx.__readCompactNodeRect(cellNode, { left: 0, top: 0, width: 10, height: 10 });
  assert.equal(refreshedAfterWindowScroll.top, 260);
  assert.equal(cellNode.rectMeasureCalls, 4);
  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  assert.equal(h.getWeakMapAllocCount(), allocsBefore);

  h.fireWindowResize();
  assert.equal(h.getWeakMapAllocCount(), allocsBefore);
  assert.equal(h.ctx.__compactGeomCacheRef.tipSize, null);
  assert.equal(h.ctx.__compactGeomCacheRef.viewportDirty, true);
  h.scrollBox._rect.width = 740;
  h.ctx.renderHeatmapMonthly();
  assert.equal(h.scrollBox.rectMeasureCalls, 2);
});

test('R23-10: singleton ResizeObserver unobserves disconnected scrollBox nodes on rebind and callback', () => {
  const h = createCompactHeatmapScrollHarness({ initialWidth: 680 });
  const firstScrollBox = h.scrollBox;

  h.ctx.renderHeatmapMonthly();
  const ro = h.getResizeObserver();
  assert.ok(ro);
  assert.equal(ro.targets.has(firstScrollBox), true);

  firstScrollBox.isConnected = false;
  const secondScrollBox = new h.TrackedNode('div', 'h-scroll-box', { rootNode: h.shadowRootStub, width: 520 });
  h.elements['h-scroll-box'] = secondScrollBox;

  const measuredW = h.ctx.__readCompactScrollBoxWidth(secondScrollBox, 400);
  assert.equal(measuredW, 520);
  assert.equal(ro.targets.has(firstScrollBox), false);
  assert.equal(ro.unobserved.includes(firstScrollBox), true);
  assert.equal(ro.targets.has(secondScrollBox), true);
  assert.equal(h.ctx.__compactObservedScrollBoxesRef.has(firstScrollBox), false);
  assert.equal(h.ctx.__compactObservedScrollBoxesRef.has(secondScrollBox), true);

  secondScrollBox.isConnected = false;
  ro.trigger([{ target: secondScrollBox, contentRect: { width: 500, height: 120 } }]);
  assert.equal(ro.targets.has(secondScrollBox), false);
  assert.equal(ro.unobserved.includes(secondScrollBox), true);
  assert.equal(h.ctx.__compactObservedScrollBoxesRef.has(secondScrollBox), false);

  const detachedBox = new h.TrackedNode('div', 'h-scroll-box', { connected: false, width: 300 });
  h.ctx.__readCompactScrollBoxWidth(detachedBox, 300);
  assert.equal(ro.targets.has(detachedBox), false);
  assert.equal(h.ctx.__compactObservedScrollBoxesRef.has(detachedBox), false);
});

test('R23-11: star-founder-badge remounts pill and inline bar cleanly across Popover, Aux bar, and Full-page switches', () => {
  const doc = createConnectedMiniDom();
  const shadow = doc.createElement('div');
  doc.body.appendChild(shadow);

  const panel1 = doc.createElement('section');
  panel1.id = 'panel';
  const hdr1 = doc.createElement('div');
  hdr1.className = 'panel-header-bar';
  const actions1 = doc.createElement('div');
  actions1.className = 'panel-header-actions ctx-header-actions';
  const ghBtn1 = doc.createElement('button');
  ghBtn1.id = 'btn-github-repo';
  actions1.appendChild(ghBtn1);
  hdr1.appendChild(actions1);
  const body1 = doc.createElement('div');
  body1.id = 'panel-body';
  panel1.appendChild(hdr1);
  panel1.appendChild(body1);
  shadow.appendChild(panel1);

  const ctrl = STAR_BADGE_MOD.createStarBadgePanelController({
    document: doc,
    shadow,
    initialBadge: {
      claimed: true,
      username: 'elvis-supporter',
      badgeNumber: 128,
      tier: 'founder',
      founderThemeActive: false
    }
  });

  ctrl.render();
  const pillInitial = shadow.querySelector('#ag-star-corner-pill');
  const inlineInitial = shadow.querySelector('#ag-star-inline-bar');
  assert.ok(pillInitial);
  assert.ok(inlineInitial);
  assert.equal(pillInitial.parentElement, actions1);
  assert.equal(actions1.children[0], pillInitial);
  assert.equal(actions1.children[1], ghBtn1);
  assert.equal(inlineInitial.parentElement, panel1);
  assert.equal(panel1.children[0], hdr1);
  assert.equal(panel1.children[1], inlineInitial);
  assert.equal(panel1.children[2], body1);

  actions1.remove();
  const auxBar = doc.createElement('div');
  auxBar.id = 'dock-aux-context-bar';
  const auxActions = doc.createElement('div');
  auxActions.className = 'panel-header-actions';
  const auxQuickPortal = doc.createElement('div');
  auxQuickPortal.id = 'acv-quick-portal-topbar';
  const auxGhBtn = doc.createElement('button');
  auxGhBtn.id = 'btn-github-repo';
  auxActions.appendChild(auxQuickPortal);
  auxActions.appendChild(auxGhBtn);
  auxBar.appendChild(auxActions);
  shadow.appendChild(auxBar);

  assert.equal(pillInitial.isConnected, false);
  ctrl.render();
  assert.equal(pillInitial.isConnected, true);
  assert.equal(pillInitial.parentElement, auxActions);
  assert.equal(auxActions.children[0], pillInitial);
  assert.equal(auxActions.children[1], auxQuickPortal);
  assert.equal(auxActions.children[2], auxGhBtn);

  panel1.remove();
  auxBar.remove();
  const panel2 = doc.createElement('section');
  panel2.id = 'panel';
  const hdr2 = doc.createElement('div');
  hdr2.className = 'panel-header-bar';
  const actions2 = doc.createElement('div');
  actions2.className = 'panel-header-actions ctx-header-actions';
  const ghBtn2 = doc.createElement('button');
  ghBtn2.id = 'btn-github-repo';
  actions2.appendChild(ghBtn2);
  hdr2.appendChild(actions2);
  const body2 = doc.createElement('div');
  body2.id = 'panel-body-full';
  panel2.appendChild(hdr2);
  panel2.appendChild(body2);
  shadow.appendChild(panel2);

  assert.equal(pillInitial.isConnected, false);
  assert.equal(inlineInitial.isConnected, false);
  ctrl.render();

  assert.equal(pillInitial.isConnected, true);
  assert.equal(pillInitial.parentElement, actions2);
  assert.equal(actions2.children[0], pillInitial);
  assert.equal(actions2.children[1], ghBtn2);
  assert.equal(inlineInitial.isConnected, true);
  assert.equal(inlineInitial.parentElement, panel2);
  assert.equal(panel2.children[0], hdr2);
  assert.equal(panel2.children[1], inlineInitial);
  assert.equal(panel2.children[2], body2);

  const badgeBtn = pillInitial.querySelector('[data-testid="ag-star-corner-badge-btn"]');
  assert.ok(badgeBtn);
  badgeBtn.click();
  assert.equal(ctrl.getState().inlineOpen, true);
  assert.equal(inlineInitial.hidden, false);
  ctrl.dispose();
});

test('R23-11: star-founder-badge guards all Enter and Escape handlers against IME composition (isComposing and keyCode 229)', () => {
  const doc = createConnectedMiniDom();
  const settingsRoot = doc.createElement('div');
  const card = doc.createElement('div');
  card.id = 'ag-ns-star-badge-card';
  const settingsInput = doc.createElement('input');
  settingsInput.id = 'ag-star-username-input';
  settingsInput.value = 'ime-user';
  card.appendChild(settingsInput);
  settingsRoot.appendChild(card);
  doc.body.appendChild(settingsRoot);

  const settingsVerified = [];
  STAR_BADGE_MOD.initStarBadgeSettings(settingsRoot, {
    onVerify: (p) => settingsVerified.push(p.username)
  });

  const ev1 = settingsInput.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 13 });
  assert.equal(ev1.defaultPrevented, false);
  assert.equal(settingsVerified.length, 0);

  const ev2 = settingsInput.dispatchEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(ev2.defaultPrevented, false);
  assert.equal(settingsVerified.length, 0);

  const ev3 = settingsInput.dispatchEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(ev3.defaultPrevented, true);
  assert.deepEqual(settingsVerified, ['ime-user']);

  const shadow = doc.createElement('div');
  const panel = doc.createElement('section');
  panel.id = 'panel';
  const hdr = doc.createElement('div');
  hdr.className = 'panel-header-bar';
  const actions = doc.createElement('div');
  actions.className = 'panel-header-actions ctx-header-actions';
  hdr.appendChild(actions);
  panel.appendChild(hdr);
  shadow.appendChild(panel);
  doc.body.appendChild(shadow);

  const inlineVerified = [];
  const ctrl = STAR_BADGE_MOD.createStarBadgePanelController({
    document: doc,
    shadow,
    initialBadge: { claimed: false, cachedStars: 1200, cachedAt: Date.now() },
    onVerify: (p) => inlineVerified.push(p.username)
  });
  ctrl.render();
  ctrl.setInlineOpen(true);
  assert.equal(ctrl.getState().inlineOpen, true);

  const inlineBar = shadow.querySelector('#ag-star-inline-bar');
  const inlineInput = inlineBar.querySelector('[data-testid="ag-star-inline-username"]');
  inlineInput.value = 'inline-ime-user';

  const ie1 = inlineInput.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 13, bubbles: true });
  assert.equal(ie1.defaultPrevented, false);
  assert.equal(inlineVerified.length, 0);

  const ie2 = inlineInput.dispatchEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 229, bubbles: true });
  assert.equal(ie2.defaultPrevented, false);
  assert.equal(inlineVerified.length, 0);

  const ie3 = inlineInput.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 27, bubbles: true });
  assert.equal(ie3.defaultPrevented, false);
  assert.equal(ctrl.getState().inlineOpen, true);

  const ie4 = inlineInput.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 229, bubbles: true });
  assert.equal(ie4.defaultPrevented, false);
  assert.equal(ctrl.getState().inlineOpen, true);

  const barEscIme = inlineBar.dispatchEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true });
  assert.equal(barEscIme.defaultPrevented, false);
  assert.equal(ctrl.getState().inlineOpen, true);

  const ieEnterOk = inlineInput.dispatchEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 13, bubbles: true });
  assert.equal(ieEnterOk.defaultPrevented, true);
  assert.deepEqual(inlineVerified, ['inline-ime-user']);

  const ieEscOk = inlineInput.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27, bubbles: true });
  assert.equal(ieEscOk.defaultPrevented, true);
  assert.equal(ctrl.getState().inlineOpen, false);
  ctrl.dispose();
});

test('R23-11: quick-issue-pr-portal modal ignores IME composition Escape and Tab/Arrow events', () => {
  const doc = createConnectedMiniDom();
  const ctrl = PORTAL_MOD.createQuickSubmitModalController({ document: doc });
  ctrl.open('issue');
  assert.equal(ctrl.isOpen(), true);

  const modal = ctrl.getModalElement();
  const titleInput = modal.querySelector('[data-testid="acv-issue-title-input"]');
  const tabIssue = modal.querySelector('[data-testid="acv-submit-tab-issue"]');
  assert.ok(titleInput);
  assert.ok(tabIssue);

  const escIme1 = titleInput.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 27, bubbles: true });
  assert.equal(escIme1.defaultPrevented, false);
  assert.equal(ctrl.isOpen(), true);

  const escIme2 = titleInput.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 229, bubbles: true });
  assert.equal(escIme2.defaultPrevented, false);
  assert.equal(ctrl.isOpen(), true);

  const docEscIme = doc.dispatchDocEvent('keydown', { key: 'Escape', keyCode: 229 });
  assert.equal(docEscIme.defaultPrevented, false);
  assert.equal(ctrl.isOpen(), true);

  const tabIme1 = tabIssue.dispatchEvent('keydown', { key: 'ArrowRight', isComposing: true, keyCode: 39, bubbles: true });
  assert.equal(tabIme1.defaultPrevented, false);
  assert.equal(ctrl.getActiveTab(), 'issue');

  const tabIme2 = tabIssue.dispatchEvent('keydown', { key: 'ArrowRight', isComposing: false, keyCode: 229, bubbles: true });
  assert.equal(tabIme2.defaultPrevented, false);
  assert.equal(ctrl.getActiveTab(), 'issue');

  const escReal = titleInput.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27, bubbles: true });
  assert.equal(escReal.defaultPrevented, true);
  assert.equal(ctrl.isOpen(), false);
  ctrl.dispose();
});
