'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
const PORTAL_MOD = require('../src/renderer/quick-issue-pr-portal.js');
const STAR_BADGE_MOD = require('../src/renderer/star-founder-badge.js');
const METER_CORE = require('../lib/meter-core.js');

function createCompactHeatmapHarness(options = {}) {
  const compactSliceEnd = HEATMAP_SRC.indexOf('  computeTimelineWindow();\n  void syncTokenHistoryFromHost();');
  const compactSlice = HEATMAP_SRC.slice(0, compactSliceEnd);

  class MiniEl {
    constructor(tag, id = '') {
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
      this.listeners = {};
      this.replaceChildrenCalls = 0;
      this.rectMeasureCalls = 0;
      this._width = options.initialWidth ?? 680;
    }
    setAttribute(k, v) { this.attrs[String(k)] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, String(k)) ? this.attrs[String(k)] : null; }
    removeAttribute(k) { delete this.attrs[String(k)]; }
    appendChild(c) {
      if (!c) return c;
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
      return { left: 0, top: 0, width: this._width, height: 120 };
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

  const scrollBox = new MiniEl('div', 'h-scroll-box');
  const weeklyBox = new MiniEl('div', 'h-weekly-box');
  const cumBox = new MiniEl('div', 'h-cum-box');
  const monthlyBox = new MiniEl('div', 'h-monthly-box');
  const yearlyBox = new MiniEl('div', 'h-yearly-box');
  const rangeEl = new MiniEl('span', 'h-win-range');
  const sumTokensEl = new MiniEl('span', 'h-sum-tokens');
  const sumCostEl = new MiniEl('span', 'h-sum-cost');
  const sumDailyAvgEl = new MiniEl('span', 'h-sum-daily-avg');
  const sumActiveAvgEl = new MiniEl('span', 'h-sum-active-avg');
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

  const windowListeners = new Map();
  const resizeObservers = [];
  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      resizeObservers.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
    trigger(target, width) {
      this.cb([{ target, contentRect: { width, height: 120 } }]);
    }
  }

  let cumSummaryCalls = 0;
  const wrappedCore = {
    ...METER_CORE,
    computeCumulativeStripSummary(...args) {
      cumSummaryCalls += 1;
      return METER_CORE.computeCumulativeStripSummary(...args);
    }
  };

  const dailyMap = {
    '2026-12-10': { total: 22_000_000, input: 10_000_000, output: 4_000_000, cache: 8_000_000 },
    '2026-12-15': { total: 48_000_000, input: 20_000_000, output: 8_000_000, cache: 20_000_000 },
    '2026-12-20': { total: 35_000_000, input: 15_000_000, output: 6_000_000, cache: 14_000_000 }
  };

  let currentTheme = 'dark';
  let currentPalette = ['#1f1f24', '#264f78', '#2f6fb0', '#4090e3', '#6db5ff'];
  const heatPopDate = new MiniEl('div');
  const heatPopVal = new MiniEl('div');
  const heatPopDet = new MiniEl('div');
  const heatPop = new MiniEl('div');

  const ctx = {
    console, Math, Date, Number, String, Array, Object, WeakMap, WeakSet, Map, Set, Intl, isFinite,
    ResizeObserver: FakeResizeObserver,
    window: {
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push(fn);
      }
    },
    document: {
      createElement: (tag) => new MiniEl(tag),
      createElementNS: (_ns, tag) => new MiniEl(tag),
      addEventListener() {}
    },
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
    getEffectiveHeatmapScale: () => currentPalette.slice(),
    resolveEffectiveTheme: () => currentTheme,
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
  ctx.__AGContextMeterCore = wrappedCore;

  vm.createContext(ctx);
  vm.runInContext(compactSlice, ctx);

  return {
    ctx,
    scrollBox,
    weeklyBox,
    cumBox,
    monthlyBox,
    yearlyBox,
    getCumSummaryCalls: () => cumSummaryCalls,
    setTheme: (next) => { currentTheme = next; },
    setPalette: (next) => { currentPalette = next.slice(); },
    fireWindowResize: () => {
      for (const fn of windowListeners.get('resize') || []) fn();
    },
    getResizeObserver: () => resizeObservers[resizeObservers.length - 1] || null
  };
}

function createInteractiveMiniDom() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    elementsById: new Map(),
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
        get childNodes() { return el.children; },
        get firstChild() { return el.children[0] || null; },
        get isConnected() {
          let cur = el;
          while (cur) {
            if (cur === doc.body || cur === doc.head) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        get id() { return attrs.get('id') || ''; },
        set id(v) {
          const prev = attrs.get('id');
          if (prev && doc.elementsById.get(prev) === el) doc.elementsById.delete(prev);
          attrs.set('id', String(v || ''));
          if (v) doc.elementsById.set(String(v), el);
        },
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
        setAttribute(k, v) {
          const ks = String(k);
          const vs = String(v);
          attrs.set(ks, vs);
          if (ks === 'id' && vs) doc.elementsById.set(vs, el);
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
            if (s.startsWith('.')) return node.classList.contains(s.slice(1));
            const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
            if (attrMatch) return node.getAttribute(attrMatch[1]) === attrMatch[2];
            if (/^[a-zA-Z]+$/.test(s)) return node.tagName === s.toUpperCase();
            return false;
          };
          return all.filter((n) => matchSimple(n, sel));
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        }
      };
      return el;
    },
    createElementNS(_ns, tag) { return doc.createElement(tag); },
    getElementById(id) { return doc.elementsById.get(id) || null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; }
  };
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  return doc;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('R16-11: compact heatmap removes unconditional scrollBoxW cache deletion and avoids layout reflow on polls', () => {
  const cumSlice = HEATMAP_SRC.slice(
    HEATMAP_SRC.indexOf('function renderHeatmapCum()'),
    HEATMAP_SRC.indexOf('function updateSummaryBar(')
  );
  const monthlySlice = HEATMAP_SRC.slice(
    HEATMAP_SRC.indexOf('function renderHeatmapMonthly('),
    HEATMAP_SRC.indexOf('function renderHeatmapYearly(')
  );
  const yearlySlice = HEATMAP_SRC.slice(
    HEATMAP_SRC.indexOf('function renderHeatmapYearly('),
    HEATMAP_SRC.indexOf('function omHmDefaultThresholdsM(')
  );

  assert.equal(cumSlice.includes('_compactGeomCache.scrollBoxW.delete(scrollBox)'), false);
  assert.equal(monthlySlice.includes('_compactGeomCache.scrollBoxW.delete(scrollBox)'), false);
  assert.equal(yearlySlice.includes('_compactGeomCache.scrollBoxW.delete(scrollBox)'), false);

  const h = createCompactHeatmapHarness({ initialWidth: 680 });
  h.ctx.renderHeatmapMonthly();
  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  assert.equal(h.monthlyBox.replaceChildrenCalls, 1);

  h.ctx.renderHeatmapMonthly();
  h.ctx.renderHeatmapYearly();
  h.ctx.renderHeatmapYearly();
  h.ctx.renderHeatmapCum();
  h.ctx.renderHeatmapCum();
  assert.equal(h.scrollBox.rectMeasureCalls, 1);
  assert.equal(h.monthlyBox.replaceChildrenCalls, 1);
  assert.equal(h.yearlyBox.replaceChildrenCalls, 1);
  assert.equal(h.cumBox.replaceChildrenCalls, 1);

  const ro = h.getResizeObserver();
  assert.ok(ro);
  h.scrollBox._width = 420;
  ro.trigger(h.scrollBox, 420);
  h.ctx.renderHeatmapCum();
  assert.equal(h.cumBox.replaceChildrenCalls, 2);
  assert.equal(h.scrollBox.rectMeasureCalls, 1);

  h.fireWindowResize();
  h.scrollBox._width = 720;
  h.ctx.renderHeatmapMonthly();
  assert.equal(h.scrollBox.rectMeasureCalls, 2);
  assert.equal(h.monthlyBox.replaceChildrenCalls, 2);

  h.ctx.renderHeatmapYearly(true);
  assert.equal(h.scrollBox.rectMeasureCalls, 3);
  assert.equal(h.yearlyBox.replaceChildrenCalls, 2);

  const hiddenHarness = createCompactHeatmapHarness({ initialWidth: 0 });
  hiddenHarness.ctx.renderHeatmapCum();
  assert.equal(hiddenHarness.scrollBox.rectMeasureCalls, 1);
  hiddenHarness.scrollBox._width = 400;
  hiddenHarness.ctx.renderHeatmapCum();
  assert.equal(hiddenHarness.scrollBox.rectMeasureCalls, 2);
  assert.equal(hiddenHarness.cumBox.replaceChildrenCalls, 2);
});

test('R16-11: renderHeatmapWeekly and renderHeatmapCum short-circuit via data-sig on unchanged polls', () => {
  const h = createCompactHeatmapHarness({ initialWidth: 680 });

  h.ctx.renderHeatmapWeekly();
  assert.equal(h.weeklyBox.replaceChildrenCalls, 1);
  const weeklySig1 = h.weeklyBox.getAttribute('data-sig');
  assert.ok(weeklySig1);
  const firstWeeklyChild = h.weeklyBox.children[0];

  h.ctx.renderHeatmapWeekly();
  h.ctx.renderHeatmapWeekly();
  assert.equal(h.weeklyBox.replaceChildrenCalls, 1);
  assert.equal(h.weeklyBox.children[0], firstWeeklyChild);

  h.ctx.currentPanelLanguage = 'zh-CN';
  h.ctx.renderHeatmapWeekly();
  assert.equal(h.weeklyBox.replaceChildrenCalls, 2);
  assert.notEqual(h.weeklyBox.getAttribute('data-sig'), weeklySig1);

  h.setTheme('light');
  h.ctx.renderHeatmapWeekly();
  assert.equal(h.weeklyBox.replaceChildrenCalls, 3);

  h.ctx.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-21'] = { total: 19_000_000, input: 9_000_000, output: 4_000_000, cache: 6_000_000 };
  h.ctx.renderHeatmapWeekly();
  assert.equal(h.weeklyBox.replaceChildrenCalls, 4);

  h.ctx.renderHeatmapWeekly(true);
  assert.equal(h.weeklyBox.replaceChildrenCalls, 5);

  h.ctx.renderHeatmapCum();
  assert.equal(h.cumBox.replaceChildrenCalls, 1);
  assert.equal(h.getCumSummaryCalls(), 1);
  const cumSig1 = h.cumBox.getAttribute('data-sig');
  assert.ok(cumSig1);
  const firstCumRoot = h.cumBox.children[0];

  h.ctx.renderHeatmapCum();
  h.ctx.renderHeatmapCum();
  assert.equal(h.cumBox.replaceChildrenCalls, 1);
  assert.equal(h.getCumSummaryCalls(), 1);
  assert.equal(h.cumBox.children[0], firstCumRoot);

  h.setTheme('dark');
  h.ctx.renderHeatmapCum();
  assert.equal(h.cumBox.replaceChildrenCalls, 2);
  assert.equal(h.getCumSummaryCalls(), 2);
  assert.notEqual(h.cumBox.getAttribute('data-sig'), cumSig1);

  h.ctx.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-22'] = { total: 25_000_000, input: 10_000_000, output: 5_000_000, cache: 10_000_000 };
  h.ctx.renderHeatmapCum();
  assert.equal(h.cumBox.replaceChildrenCalls, 3);
  assert.equal(h.getCumSummaryCalls(), 3);
});

test('R16-12: star-founder-badge restores unclaimed form and bindings after claimed true -> false rollback', () => {
  const doc = createInteractiveMiniDom();
  const root = doc.createElement('div');
  const card = doc.createElement('div');
  card.id = 'ag-ns-star-badge-card';

  const unclaimedBox = doc.createElement('div');
  unclaimedBox.id = 'ag-star-unclaimed-box';
  unclaimedBox.setAttribute('data-dynamic-clearable', 'true');

  const formWrap = doc.createElement('div');
  formWrap.className = 'ag-star-inline-form';
  const usernameInput = doc.createElement('input');
  usernameInput.id = 'ag-star-username-input';
  const openRepoBtn = doc.createElement('button');
  openRepoBtn.id = 'ag-star-btn-open-repo';
  const verifyBtn = doc.createElement('button');
  verifyBtn.id = 'ag-star-btn-verify';
  const oneClickBtn = doc.createElement('button');
  oneClickBtn.id = 'ag-star-btn-oneclick';
  formWrap.appendChild(usernameInput);
  formWrap.appendChild(openRepoBtn);
  formWrap.appendChild(verifyBtn);
  formWrap.appendChild(oneClickBtn);
  unclaimedBox.appendChild(formWrap);

  const claimedBox = doc.createElement('div');
  claimedBox.id = 'ag-star-claimed-box';
  claimedBox.hidden = true;
  const serialEl = doc.createElement('span');
  serialEl.id = 'ag-star-nameplate-serial';
  claimedBox.appendChild(serialEl);

  card.appendChild(unclaimedBox);
  card.appendChild(claimedBox);
  root.appendChild(card);
  root.getElementById = (id) => {
    const all = root.querySelectorAll('#' + id);
    return all[0] || null;
  };

  const verifiedUsers = [];
  let openRepoCount = 0;
  let oneClickCount = 0;

  STAR_BADGE_MOD.initStarBadgeSettings(root, {
    onVerify: (payload) => verifiedUsers.push(payload.username),
    onOpenRepo: () => { openRepoCount += 1; },
    onOneClickStar: () => { oneClickCount += 1; }
  });

  STAR_BADGE_MOD.renderStarBadgeSettings(root, {
    claimed: true,
    username: 'founder-pilot',
    badgeNumber: 12,
    tier: 'founder',
    founderThemeActive: true
  });
  assert.equal(unclaimedBox.hidden, true);
  assert.equal(claimedBox.hidden, false);
  assert.equal(root.querySelectorAll('input').length, 0);

  STAR_BADGE_MOD.renderStarBadgeSettings(root, {
    claimed: true,
    username: 'founder-pilot',
    badgeNumber: 12,
    tier: 'founder',
    founderThemeActive: false
  });
  assert.equal(root.querySelectorAll('input').length, 0);

  STAR_BADGE_MOD.renderStarBadgeSettings(root, {
    claimed: false,
    cachedStars: 1200,
    cachedAt: Date.now()
  }, {
    oneClickStarAvailable: true,
    detectedGithubUser: 'rolled-back-user'
  });

  assert.equal(unclaimedBox.hidden, false);
  assert.equal(claimedBox.hidden, true);
  const restoredInput = root.querySelector('#ag-star-username-input');
  const restoredVerify = root.querySelector('#ag-star-btn-verify');
  const restoredOpenRepo = root.querySelector('#ag-star-btn-open-repo');
  const restoredOneClick = root.querySelector('#ag-star-btn-oneclick');
  assert.ok(restoredInput);
  assert.ok(restoredVerify);
  assert.ok(restoredOpenRepo);
  assert.ok(restoredOneClick);

  restoredInput.value = 'restored-dev';
  restoredVerify.click();
  restoredOpenRepo.click();
  restoredOneClick.click();
  restoredInput.dispatchEvent('keydown', { key: 'Enter' });

  assert.deepEqual(verifiedUsers, ['restored-dev', 'restored-dev']);
  assert.equal(openRepoCount, 1);
  assert.equal(oneClickCount, 1);
});

test('R16-12: quick-issue-pr-portal guards async await continuations after dispose without throwing', async () => {
  const doc = createInteractiveMiniDom();
  const submitIssueDef = deferred();
  const submitPrDef = deferred();
  const authStartDef = deferred();
  const authPollDef = deferred();
  const disconnectDef = deferred();
  const clearTokenDef = deferred();

  const ctrlIssue = PORTAL_MOD.createQuickSubmitModalController({
    document: doc,
    submitIssue: () => submitIssueDef.promise,
    getStatus: async () => ({ ghAvailable: true, ghAuthenticated: true, ghLogin: 'tester' })
  });
  ctrlIssue.open('issue');
  const modal1 = ctrlIssue.getModalElement();
  modal1.querySelector('[data-testid="acv-issue-title-input"]').value = 'Valid issue title';
  modal1.querySelector('[data-testid="acv-issue-body-input"]').value = 'Detailed issue description body';
  modal1.querySelector('[data-testid="acv-submit-token-input"]').value = 'ghp_1234567890abcdef';
  modal1.querySelector('[data-testid="acv-submit-token-save"]').checked = true;
  const issuePromise = ctrlIssue.submitIssue();
  ctrlIssue.dispose();
  submitIssueDef.resolve({ ok: true, issueNumber: 901, issueUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/901' });
  const issueRes = await issuePromise;
  assert.equal(issueRes.ok, true);

  const ctrlPr = PORTAL_MOD.createQuickSubmitModalController({
    document: doc,
    submitPr: () => submitPrDef.promise
  });
  ctrlPr.open('pr');
  const modal2 = ctrlPr.getModalElement();
  modal2.querySelector('[data-testid="acv-pr-head-input"]').value = 'tester:fix/branch';
  modal2.querySelector('[data-testid="acv-pr-title-input"]').value = 'Valid PR title';
  modal2.querySelector('[data-testid="acv-pr-body-input"]').value = 'Detailed PR description body';
  modal2.querySelector('[data-testid="acv-submit-token-input"]').value = 'ghp_1234567890abcdef';
  modal2.querySelector('[data-testid="acv-submit-token-save"]').checked = true;
  const prPromise = ctrlPr.submitPr();
  ctrlPr.dispose();
  submitPrDef.resolve({ ok: true, prNumber: 902, prUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/902' });
  const prRes = await prPromise;
  assert.equal(prRes.ok, true);

  const ctrlAuth = PORTAL_MOD.createQuickSubmitModalController({
    document: doc,
    startBrowserAuth: () => authStartDef.promise,
    pollBrowserAuth: () => authPollDef.promise,
    disconnectAuth: () => disconnectDef.promise,
    clearSavedToken: () => clearTokenDef.promise,
    copyText: async () => true,
    openExternal: async () => true
  });
  ctrlAuth.open('issue');
  const startPromise = ctrlAuth.startBrowserAuthFlow();
  ctrlAuth.dispose();
  authStartDef.resolve({ ok: true, sessionId: 'sess-1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device' });
  await startPromise;

  const ctrlDisconnect = PORTAL_MOD.createQuickSubmitModalController({
    document: doc,
    disconnectAuth: () => disconnectDef.promise
  });
  ctrlDisconnect.open('issue');
  const discPromise = ctrlDisconnect.disconnectGithubAuth();
  ctrlDisconnect.dispose();
  disconnectDef.resolve({ ok: true });
  await discPromise;

  const ctrlClear = PORTAL_MOD.createQuickSubmitModalController({
    document: doc,
    clearSavedToken: () => clearTokenDef.promise
  });
  ctrlClear.open('issue');
  const clearBtn = ctrlClear.getModalElement().querySelector('[data-testid="acv-submit-token-clear"]');
  clearBtn.click();
  ctrlClear.dispose();
  clearTokenDef.resolve({ ok: true });
  await Promise.resolve();
});

test('R16-12: quick-issue-pr-portal tablist supports roving tabIndex, aria-controls, keyboard navigation, and tokenToggle aria-expanded', () => {
  const doc = createInteractiveMiniDom();
  const ctrl = PORTAL_MOD.createQuickSubmitModalController({ document: doc });
  ctrl.open('issue');

  const modal = ctrl.getModalElement();
  const tabIssue = modal.querySelector('[data-testid="acv-submit-tab-issue"]');
  const tabPr = modal.querySelector('[data-testid="acv-submit-tab-pr"]');
  const issuePanel = modal.querySelector('[data-testid="acv-submit-panel-issue"]');
  const prPanel = modal.querySelector('[data-testid="acv-submit-panel-pr"]');
  const tokenToggle = modal.querySelector('[data-testid="acv-submit-token-toggle"]');
  const tokenPanel = modal.querySelector('#acv-submit-token-panel');

  assert.equal(tabIssue.getAttribute('aria-controls'), issuePanel.id);
  assert.equal(tabPr.getAttribute('aria-controls'), prPanel.id);
  assert.equal(issuePanel.getAttribute('role'), 'tabpanel');
  assert.equal(prPanel.getAttribute('role'), 'tabpanel');
  assert.equal(issuePanel.getAttribute('aria-labelledby'), tabIssue.id);
  assert.equal(prPanel.getAttribute('aria-labelledby'), tabPr.id);

  assert.equal(tabIssue.tabIndex, 0);
  assert.equal(tabIssue.getAttribute('tabindex'), '0');
  assert.equal(tabIssue.getAttribute('aria-selected'), 'true');
  assert.equal(tabPr.tabIndex, -1);
  assert.equal(tabPr.getAttribute('tabindex'), '-1');
  assert.equal(tabPr.getAttribute('aria-selected'), 'false');

  tabIssue.dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true });
  assert.equal(ctrl.getActiveTab(), 'pr');
  assert.equal(doc.activeElement, tabPr);
  assert.equal(tabPr.tabIndex, 0);
  assert.equal(tabPr.getAttribute('tabindex'), '0');
  assert.equal(tabPr.getAttribute('aria-selected'), 'true');
  assert.equal(tabIssue.tabIndex, -1);
  assert.equal(tabIssue.getAttribute('tabindex'), '-1');
  assert.equal(tabIssue.getAttribute('aria-selected'), 'false');

  tabPr.dispatchEvent('keydown', { key: 'ArrowLeft', bubbles: true });
  assert.equal(ctrl.getActiveTab(), 'issue');
  assert.equal(doc.activeElement, tabIssue);
  assert.equal(tabIssue.tabIndex, 0);
  assert.equal(tabPr.tabIndex, -1);

  tabIssue.dispatchEvent('keydown', { key: 'End', bubbles: true });
  assert.equal(ctrl.getActiveTab(), 'pr');
  assert.equal(doc.activeElement, tabPr);

  tabPr.dispatchEvent('keydown', { key: 'Home', bubbles: true });
  assert.equal(ctrl.getActiveTab(), 'issue');
  assert.equal(doc.activeElement, tabIssue);

  assert.equal(tokenToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(tokenToggle.getAttribute('aria-controls'), tokenPanel.id);
  assert.equal(tokenPanel.hidden, true);

  tokenToggle.click();
  assert.equal(tokenToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(tokenPanel.hidden, false);

  ctrl.render();
  assert.equal(tokenToggle.getAttribute('aria-expanded'), 'true');

  tokenToggle.click();
  assert.equal(tokenToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(tokenPanel.hidden, true);

  ctrl.dispose();
});
