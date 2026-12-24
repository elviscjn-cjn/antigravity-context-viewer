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

const HEATMAP_SRC = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
const QUOTA_ACTIVITY_SRC = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
const CHART_PALETTE_SRC = fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8');

function createProfileHeatmapHarness(options = {}) {
  const {
    initialWidth = 680,
    dateClass = null,
    data = {},
    opts = {}
  } = options;

  const docListeners = {};
  const winListeners = {};
  const store = new Map();
  let rafSeq = 0;
  let rafScheduleCount = 0;
  let rafCancelCount = 0;
  const rafQueue = new Map();
  const resizeObservers = [];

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

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || '').toLowerCase();
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.listeners = {};
      this.replaceChildrenCount = 0;
      this._rect = { width: initialWidth, height: 260, left: 0, top: 0, right: initialWidth, bottom: 260 };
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
    get childElementCount() { return this.children.length; }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    hasAttribute(k) { return k in this.attrs; }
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
    replaceChildren(...nodes) {
      this.replaceChildrenCount += 1;
      this.children = [];
      this.append(...nodes);
    }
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

  const requestAnimationFrame = (cb) => {
    rafScheduleCount += 1;
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    if (rafQueue.has(id)) rafCancelCount += 1;
    rafQueue.delete(id);
  };
  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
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
    trigger(width, height = 260) {
      if (this.disconnected) return;
      for (const target of this.observed) {
        target._rect = { width, height, left: 0, top: 0, right: width, bottom: height };
      }
      this.cb([{ contentRect: { width, height } }]);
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
    defaultView: winObj,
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

  const ctx = {
    console, Math, Date: dateClass || Date, Number, String, Array, Object, Set, Map, WeakMap, RegExp, Intl, JSON, Error, TypeError, Symbol,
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
    __AG_T_FOR_LANG__: (_, k) => k
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CHART_PALETTE_SRC, ctx);
  vm.runInContext(HEATMAP_SRC.slice(HEATMAP_SRC.indexOf('const OM_PROFILE_HM_STYLE_ID')), ctx);
  vm.runInContext(QUOTA_ACTIVITY_SRC, ctx);

  const ctrl = ctx.renderProfileHeatmapInto(mount, data, {
    lang: 'en',
    ...opts
  });

  return {
    ctx,
    ctrl,
    mount,
    wrap: () => mount.querySelector('[data-om-profile-heatmap="true"]'),
    get: sel => mount.querySelector(sel),
    all: sel => mount.querySelectorAll(sel),
    flushRaf,
    pendingRafCount: () => rafQueue.size,
    getRafScheduleCount: () => rafScheduleCount,
    getRafCancelCount: () => rafCancelCount,
    resetRafCounters: () => { rafScheduleCount = 0; rafCancelCount = 0; },
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null
  };
}

function createCompactWeeklyAndCumHarness() {
  const topSlice = HEATMAP_SRC.slice(0, HEATMAP_SRC.indexOf('function renderHeatmapGrid('));
  const weeklySliceStart = HEATMAP_SRC.indexOf('function renderHeatmapWeekly()');
  const weeklySliceEnd = HEATMAP_SRC.indexOf('function renderHeatmapCum()');
  const weeklySlice = HEATMAP_SRC.slice(weeklySliceStart, weeklySliceEnd);

  const heatPopDate = { textContent: '', children: [], childElementCount: 0, style: {} };
  const heatPopVal = { textContent: '', children: [], childElementCount: 0, style: {} };
  const heatPopDet = { textContent: '', innerHTML: '', children: [], childElementCount: 0, style: { display: 'none' } };
  const heatPop = {
    hidden: true,
    attrs: {},
    style: {},
    children: [heatPopDate, heatPopVal, heatPopDet],
    get childElementCount() { return this.children.length; },
    offsetWidth: 160,
    offsetHeight: 54,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getBoundingClientRect() { return { width: 160, height: 54, left: 0, top: 0 }; }
  };

  class MiniEl {
    constructor(tag) {
      this.tagName = tag;
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.attrs = {};
      this.style = {};
      this.children = [];
      this.listeners = {};
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    appendChild(c) { this.children.push(c); return c; }
    replaceChildren(...cs) { this.children = cs; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    fire(k) { for (const fn of this.listeners[k] || []) fn(); }
    getBoundingClientRect() { return { left: 100, top: 100, width: 10, height: 96 }; }
  }

  const weeklyBox = new MiniEl('div');
  const dailyMap = {
    '2026-12-28': { total: 12_000_000, input: 4_000_000, cache: 5_000_000, output: 3_000_000 },
    '2027-01-02': { total: 18_000_000, input: 6_000_000, cache: 8_000_000, output: 4_000_000 }
  };

  const ctx = {
    console, Math, Date, Number, String, Array, Object, WeakMap, Map, Set, isFinite,
    window: { innerWidth: 1200, innerHeight: 800, addEventListener() {} },
    document: { createElement: t => new MiniEl(t), addEventListener() {} },
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    ANTIGRAVITY_TOKEN_DATA: { dailyMap },
    activeCostModel: 'gemini-3.8-flash',
    activeCostMode: 'standard',
    currentPanelLanguage: 'en',
    el: id => (id === 'h-weekly-box' ? weeklyBox : null),
    getEffectiveHeatmapScale: () => ['#1f1f24', '#335', '#447', '#55a', '#66f'],
    computeTimelineWindow: () => ({
      winStart: new Date(2026, 0, 5),
      winEnd: new Date(2027, 0, 3),
      today: new Date(2027, 0, 3),
      totalDays: 364
    }),
    addDays: (dt, delta) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta),
    formatLocalYmd: dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
    calculateIntervalCost: () => ({ totalCostUSD: 4.5, dailyAverageUSD: 0.64 }),
    formatUsdMetricDisplay: v => `$${Number(v).toFixed(2)}`,
    fmtYi: v => `${(v / 1e6).toFixed(1)}M`,
    formatCompactTokenCount: v => `${(v / 1e6).toFixed(0)}M`,
    t: k => k,
    hidePopover: () => {},
    updateSummaryBar: () => {}
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(topSlice + '\n' + weeklySlice, ctx);
  return { ctx, weeklyBox, heatPopDate };
}

function collectAllText(node) {
  if (!node) return '';
  let out = String(node.textContent || '');
  for (const c of node.children || []) out += ' ' + collectAllText(c);
  return out;
}

test('R11-01A: computeWindow uses UTC calendar day diff immune to spring-forward DST 23h transition at 364-day canPrev boundary', () => {
  const RealDate = Date;
  class SpringDstDate extends RealDate {
    constructor(...args) {
      super(...args);
    }
    getTime() {
      const base = super.getTime();
      const y = this.getFullYear();
      const m = this.getMonth();
      const d = this.getDate();
      const isDst2026 = (y === 2026 && (m > 2 || (m === 2 && d >= 8)));
      return isDst2026 ? base - 3600000 : base;
    }
  }
  SpringDstDate.UTC = RealDate.UTC;
  SpringDstDate.now = RealDate.now;
  SpringDstDate.parse = RealDate.parse;

  const firstDt = new SpringDstDate(2025, 2, 10);
  const todayDt = new SpringDstDate(2026, 2, 9);
  const buggyElapsed = Math.max(0, Math.floor((todayDt.getTime() - firstDt.getTime()) / 86400000)) + 1;
  assert.equal(buggyElapsed, 364);

  const h = createProfileHeatmapHarness({
    dateClass: SpringDstDate,
    data: {
      firstUseDate: '2025-03-10',
      todayStr: '2026-03-09',
      dailyMap: {
        '2025-03-10': { total: 10_000_000 },
        '2026-03-09': { total: 20_000_000 }
      }
    },
    opts: {
      firstUseDate: '2025-03-10',
      todayStr: '2026-03-09',
      range: 'day'
    }
  });

  assert.equal(h.ctx.omHmDiffCalendarDays(firstDt, todayDt), 364);
  const prevBtn = h.get('[data-om-hm-nav="prev"]');
  assert.ok(prevBtn, 'prev nav button should exist');
  assert.equal(prevBtn.disabled, false, '365 elapsed calendar days across spring DST must enable canPrev');
  const winRangeText = h.get('[data-om-hm-win-range="true"]').textContent;
  assert.ok(winRangeText.includes('2025.03.11') && winRangeText.includes('2026.03.09'), `unexpected window range: ${winRangeText}`);
  h.ctrl.destroy();
});

test('R11-01B: yearly view computes real January MoM from previous year December summary', () => {
  const dailyMap = {
    '2025-12-05': { total: 40_000_000, costUSD: 2.0 },
    '2025-12-20': { total: 60_000_000, costUSD: 3.0 },
    '2026-01-04': { total: 75_000_000, costUSD: 3.5 },
    '2026-01-15': { total: 75_000_000, costUSD: 3.5 }
  };

  const h = createProfileHeatmapHarness({
    data: {
      firstUseDate: '2025-12-05',
      todayStr: '2026-01-20',
      dailyMap
    },
    opts: {
      firstUseDate: '2025-12-05',
      todayStr: '2026-01-20',
      range: 'year'
    }
  });
  h.ctrl.setSubview('year', 'yearly_2');

  const janRow = h.all('[data-om-hm-year-month="2026-01"]').find(n => n.classList.contains('om-v-y2-mrow'));
  assert.ok(janRow, 'January row in yearly_2 should exist');
  const janText = collectAllText(janRow);
  assert.ok(janText.includes('+50%'), `January MoM should be +50% from 2025-12 (100M -> 150M), got: ${janText}`);
  assert.ok(janText.includes('150.0%'), `January in-progress vs prev Dec ratio should be 150.0%, got: ${janText}`);
  h.ctrl.destroy();

  const hNoPrev = createProfileHeatmapHarness({
    data: {
      firstUseDate: '2026-01-04',
      todayStr: '2026-01-20',
      dailyMap: {
        '2026-01-04': { total: 50_000_000, costUSD: 2.0 }
      }
    },
    opts: {
      firstUseDate: '2026-01-04',
      todayStr: '2026-01-20',
      range: 'year'
    }
  });
  hNoPrev.ctrl.setSubview('year', 'yearly_2');
  const janRowEmpty = hNoPrev.all('[data-om-hm-year-month="2026-01"]').find(n => n.classList.contains('om-v-y2-mrow'));
  const emptyText = collectAllText(janRowEmpty);
  assert.equal(/NaN|Infinity|MoM/.test(emptyText), false, `January without prev Dec data must not show MoM/NaN, got: ${emptyText}`);
  hNoPrev.ctrl.destroy();
});

test('R11-01C: peak week matches unique startKey without cross-year Wxx collision, and cross-year week/cumulative ranges include years', () => {
  const byPoolDaily = {};
  const addObserved = (ymd, total) => {
    byPoolDaily[ymd] = {
      observed: true,
      estimated: false,
      resetCrossed: false,
      consumedPct: total,
      totalPct: total,
      deltaPct: total
    };
  };
  addObserved('2025-01-02', 25);
  addObserved('2026-01-01', 90);
  addObserved('2026-12-29', 40);
  addObserved('2027-01-02', 35);

  const hQuota = createProfileHeatmapHarness({
    data: {
      firstUseDate: '2025-01-01',
      todayStr: '2027-01-03',
      dailyMap: {
        '2025-01-02': { total: 25_000_000 },
        '2026-01-01': { total: 90_000_000 },
        '2026-12-29': { total: 40_000_000 },
        '2027-01-02': { total: 35_000_000 }
      },
      quotaLedger: {
        accountScopeKey: 'acct_r11',
        pools: ['shared_gemini_main'],
        startDayYmd: '2025-01-01',
        endDayYmd: '2027-01-03',
        byPool: {
          shared_gemini_main: {
            dailyMap: byPoolDaily
          }
        }
      }
    },
    opts: {
      firstUseDate: '2025-01-01',
      todayStr: '2027-01-03',
      range: 'week'
    }
  });

  hQuota.ctrl.setSubview('week', 'weekly_2');
  const peakFills = hQuota.all('.om-v-w2-vol-fill.is-peak');
  assert.equal(peakFills.length, 1, 'only one week should be marked as peak even across multi-year duplicate Wxx');

  const crossYearWeekBtn = hQuota.get('[data-week-start="2026-12-28"]');
  assert.ok(crossYearWeekBtn, 'cross-year week 2026-12-28 button should exist');
  assert.ok(
    String(crossYearWeekBtn.title || '').includes('2026.12.28 - 2027.01.03'),
    `cross-year week rangeLabel must include both years, got: ${crossYearWeekBtn.title}`
  );

  hQuota.ctrl.setRange('all');
  const cumText = collectAllText(hQuota.get('[data-om-hm-cum="true"]'));
  assert.ok(cumText.includes('2026.12') || cumText.includes('2027.01.03'), `cross-year cumulative short dates must include year, got: ${cumText}`);
  hQuota.ctrl.destroy();

  const hSameYear = createProfileHeatmapHarness({
    data: {
      firstUseDate: '2026-11-01',
      todayStr: '2026-12-15',
      dailyMap: {
        '2026-11-01': { total: 10_000_000 },
        '2026-12-15': { total: 20_000_000 }
      }
    },
    opts: {
      firstUseDate: '2026-11-01',
      todayStr: '2026-12-15',
      range: 'all'
    }
  });
  const sameYearCumText = collectAllText(hSameYear.get('[data-om-hm-cum="true"]'));
  assert.ok(sameYearCumText.includes('11.01') && sameYearCumText.includes('12.15'));
  assert.equal(sameYearCumText.includes('2026.11.01'), false);
  hSameYear.ctrl.destroy();

  const compact = createCompactWeeklyAndCumHarness();
  compact.ctx.renderHeatmapWeekly();
  const crossCol = compact.weeklyBox.children.find(c => c.getAttribute('data-week-start') === '2026-12-28');
  assert.ok(crossCol, 'compact weekly cross-year column should exist');
  crossCol.fire('mouseenter');
  assert.equal(compact.heatPopDate.textContent, '2026.12.28 - 2027.01.03');

  assert.equal(compact.ctx.formatCumShortDate('2026-12-28', true), '2026.12.28');
  assert.equal(compact.ctx.formatCumShortDate('2026-12-28', '2027-01-03'), '2026.12.28');
  assert.equal(compact.ctx.formatCumShortDate('2026-12-28', false), '12.28');
});

test('R11-02A: ResizeObserver coalesces in single rAF, skips hidden/zero width, reflows daily_1/daily_2 across 460/560 breakpoints, and cancels rAF on destroy', () => {
  const dailyMap = {
    '2026-12-10': { total: 15_000_000, costUSD: 1.1 },
    '2026-12-20': { total: 42_000_000, costUSD: 2.9 }
  };
  const h = createProfileHeatmapHarness({
    initialWidth: 680,
    data: {
      firstUseDate: '2026-12-10',
      todayStr: '2026-12-20',
      dailyMap
    },
    opts: {
      firstUseDate: '2026-12-10',
      todayStr: '2026-12-20',
      range: 'day'
    }
  });

  h.ctrl.setSubview('day', 'daily_1');
  const ro = h.getResizeObserver();
  assert.ok(ro, 'ResizeObserver should be attached');
  const wrap = h.wrap();

  assert.equal(h.get('[data-om-hm-grid="true"]').getAttribute('data-stage-bp'), 'wide');

  h.resetRafCounters();
  const beforeHiddenRenders = wrap.replaceChildrenCount;
  wrap.style.display = 'none';
  ro.trigger(420);
  assert.equal(h.getRafScheduleCount(), 1);
  h.flushRaf();
  assert.equal(wrap.replaceChildrenCount, beforeHiddenRenders, 'hidden container must skip reflow');

  wrap.style.display = '';
  ro.trigger(0);
  h.flushRaf();
  assert.equal(wrap.replaceChildrenCount, beforeHiddenRenders, 'zero-width resize must skip reflow');

  h.resetRafCounters();
  for (let i = 0; i < 10; i++) {
    ro.trigger(620 - i * 12);
  }
  assert.equal(h.getRafScheduleCount(), 1, '10 rapid resize notifications must coalesce into 1 rAF');
  const rendersBeforeFlush = wrap.replaceChildrenCount;
  h.flushRaf();
  assert.equal(wrap.replaceChildrenCount, rendersBeforeFlush + 1, 'crossing 560px in daily_1 must trigger single reflow');
  assert.equal(h.get('[data-om-hm-grid="true"]').getAttribute('data-stage-bp'), 'compact');

  ro.trigger(420);
  h.flushRaf();
  const d1GridNarrow = h.get('[data-om-hm-grid="true"]');
  assert.equal(d1GridNarrow.getAttribute('data-stage-bp'), 'narrow');
  assert.equal(d1GridNarrow.classList.contains('is-full'), true);

  h.ctrl.setSubview('day', 'daily_2');
  assert.equal(h.get('[data-om-v-daily-bento="true"]').getAttribute('data-stage-bp'), 'narrow');
  ro.trigger(520);
  h.flushRaf();
  assert.equal(h.get('[data-om-v-daily-bento="true"]').getAttribute('data-stage-bp'), 'compact');
  ro.trigger(640);
  h.flushRaf();
  assert.equal(h.get('[data-om-v-daily-bento="true"]').getAttribute('data-stage-bp'), 'wide');

  h.resetRafCounters();
  ro.trigger(410);
  assert.equal(h.pendingRafCount(), 1);
  h.ctrl.destroy();
  assert.equal(h.getRafCancelCount(), 1, 'destroy must cancel pending resize rAF');
  assert.equal(h.pendingRafCount(), 0);
});

test('R11-02B: daily_1 onD1CellHover, daily_2 hover, and month dial renderCenterHud coalesce to single rAF and update persistent text nodes in place without replaceChildren', () => {
  const dailyMap = {};
  for (let d = 1; d <= 20; d++) {
    const k = `2026-12-${String(d).padStart(2, '0')}`;
    dailyMap[k] = {
      total: d * 10_000_000,
      input: d * 3_000_000,
      cache: d * 5_000_000,
      output: d * 2_000_000,
      costUSD: Number((d * 0.8).toFixed(2))
    };
  }

  const h = createProfileHeatmapHarness({
    data: {
      firstUseDate: '2026-12-01',
      todayStr: '2026-12-20',
      dailyMap
    },
    opts: {
      firstUseDate: '2026-12-01',
      todayStr: '2026-12-20',
      range: 'day'
    }
  });

  h.ctrl.setSubview('day', 'daily_1');
  const colsBox = h.get('[data-om-hm-grid="true"]');
  const d1Cells = h.all('[data-om-hm-cell="true"]').filter(c => c.getAttribute('data-date') >= '2026-12-01' && c.getAttribute('data-date') <= '2026-12-18');
  assert.ok(d1Cells.length >= 15);
  const d1BannerEl = h.get('[data-om-v-banner="true"]');
  const d1BannerSlot = d1BannerEl.parentNode;
  const d1TitleEl = d1BannerEl.querySelector('.om-v-banner-title');
  const d1S1El = d1BannerEl.querySelector('.om-v-banner-s1');
  d1BannerSlot.replaceChildrenCount = 0;
  d1BannerEl.replaceChildrenCount = 0;

  h.resetRafCounters();
  for (let i = 0; i < 15; i++) {
    colsBox.fire('mouseover', { target: d1Cells[i] });
  }
  assert.equal(h.getRafScheduleCount(), 1, '15 high-frequency daily_1 hovers must coalesce into 1 rAF');
  h.flushRaf();
  const lastD1Date = d1Cells[14].getAttribute('data-date');
  assert.ok(collectAllText(d1TitleEl).includes(lastD1Date), `d1 banner title should show last hovered date ${lastD1Date}`);
  assert.equal(d1BannerSlot.replaceChildrenCount, 0, 'd1 bannerSlot must never call replaceChildren during hover');
  assert.equal(d1BannerEl.replaceChildrenCount, 0, 'd1 banner must never call replaceChildren during hover');
  assert.strictEqual(h.get('[data-om-v-banner="true"]'), d1BannerEl);
  assert.strictEqual(h.get('[data-om-v-banner="true"]').querySelector('.om-v-banner-s1'), d1S1El);

  h.ctrl.setSubview('day', 'daily_2');
  const d2Cells = h.all('[data-om-hm-cell="true"]').filter(c => c.getAttribute('data-date') >= '2026-12-01' && c.getAttribute('data-date') <= '2026-12-12');
  const d2BannerEl = h.get('[data-om-v-banner="true"]');
  const d2BannerSlot = d2BannerEl.parentNode;
  d2BannerSlot.replaceChildrenCount = 0;
  d2BannerEl.replaceChildrenCount = 0;
  h.resetRafCounters();
  for (let i = 0; i < 10; i++) {
    d2Cells[i].fire('mouseenter');
  }
  assert.equal(h.getRafScheduleCount(), 1, '10 high-frequency daily_2 hovers must coalesce into 1 rAF');
  h.flushRaf();
  assert.ok(collectAllText(d2BannerEl).includes(d2Cells[9].getAttribute('data-date')));
  assert.equal(d2BannerSlot.replaceChildrenCount, 0, 'd2 bannerSlot must never call replaceChildren during hover');
  assert.strictEqual(h.get('[data-om-v-banner="true"]'), d2BannerEl);

  h.ctrl.setRange('month');
  const dialBtn = h.get('[data-om-hm-month-view-btn="dial"]');
  assert.ok(dialBtn, 'dial view button must exist');
  dialBtn.click();

  const hudEl = h.get('[data-om-hm-dial-hud="true"]');
  assert.ok(hudEl, 'month dial HUD must exist');
  const hudChildrenSnapshot = hudEl.children.slice();
  assert.equal(hudChildrenSnapshot.length, 4, 'HUD should maintain 4 persistent text nodes');
  const rays = h.all('g[data-om-hm-month-day]');
  assert.ok(rays.length >= 20, 'month dial rays should exist');
  const svgEl = h.get('[data-om-hm-dial-svg="true"]');
  hudEl.replaceChildrenCount = 0;

  h.resetRafCounters();
  for (let i = 0; i < 15; i++) {
    rays[i].fire('mouseenter');
  }
  assert.equal(h.getRafScheduleCount(), 1, '15 high-frequency month dial ray hovers must coalesce into 1 rAF');
  h.flushRaf();
  const targetDay = rays[14].getAttribute('data-om-hm-month-day');
  assert.equal(hudEl.getAttribute('data-hud-date'), targetDay);
  assert.equal(hudEl.replaceChildrenCount, 0, 'renderCenterHud must never call replaceChildren during hover');
  for (let i = 0; i < hudChildrenSnapshot.length; i++) {
    assert.strictEqual(hudEl.children[i], hudChildrenSnapshot[i], `persistent HUD text node ${i} must be reused in place`);
  }
  assert.equal(rays[14].style.opacity, '1');
  assert.equal(rays[0].style.opacity, '0.28');

  svgEl.fire('mouseleave');
  h.flushRaf();
  assert.equal(hudEl.getAttribute('data-hud-date'), '');
  assert.equal(hudEl.replaceChildrenCount, 0);
  assert.equal(rays[0].style.opacity, '1');

  h.resetRafCounters();
  rays[2].fire('mouseenter');
  assert.equal(h.pendingRafCount(), 1);
  h.ctrl.destroy();
  assert.equal(h.getRafCancelCount(), 1, 'destroy must cancel pending hover rAF');
  assert.equal(h.pendingRafCount(), 0);
});
