'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const HEATMAP_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'heatmap.js');
const QUOTA_ACTIVITY_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js');
const INSIGHTS_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'insights-and-views.js');
const CHART_PALETTE_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'chart-palette.js');

const TODAY = '2026-12-21';
const FIRST_USE = '2026-12-10';
const MAIN_POOL = 'shared_gemini_main';

function parseTranslate3d(transformStr) {
  const m = String(transformStr || '').match(/translate3d\(\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*0(?:px)?\s*\)/i);
  if (!m) return null;
  return { x: Number(m[1]), y: Number(m[2]) };
}

function buildNormalData() {
  const dailyMap = {};
  const tokenSlots = {};
  const mainDailyMap = {};
  const baseMs = Date.UTC(2026, 11, 10);
  for (let i = 0; i <= 11; i++) {
    const dk = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const s0 = (i + 1) * 6_000_000;
    const s1 = (i + 1) * 4_000_000;
    const s2 = (i + 2) * 5_000_000;
    const s3 = (i + 3) * 7_000_000;
    dailyMap[dk] = { total: s0 + s1 + s2 + s3, input: s0, cache: s1 + s2, output: s3, costUSD: 0.42 * (i + 1) };
    tokenSlots[dk] = [s0, s1, s2, s3];
    mainDailyMap[dk] = {
      totalPp: 8 + (i % 5) * 3,
      slots: [0, 1, 2, 3].map(slotIdx => ({ slotIdx, samples: 2, pp: 2 + slotIdx }))
    };
  }
  return {
    firstUseDate: FIRST_USE,
    todayStr: TODAY,
    dailyMap,
    quotaLedger: {
      accountScopeKey: 'acct_wave1c',
      pools: [MAIN_POOL],
      tokenStartDayYmd: FIRST_USE,
      tokenEndDayYmd: TODAY,
      tokenSlots,
      byPool: { [MAIN_POOL]: { dailyMap: mainDailyMap } }
    }
  };
}

function mountMockHeatmapEnv(data, opts = {}) {
  const docListeners = {};
  const winListeners = {};
  const store = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  let rafScheduledCount = 0;

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || '').toLowerCase();
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.listeners = {};
      this.offsetWidth = 212;
      this.offsetHeight = 116;
      this._rect = { width: 820, height: 235, left: 40, top: 20, right: 860, bottom: 255 };
      this.rectCallCount = 0;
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
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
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
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, extra = {}) {
      for (const fn of (this.listeners[k] || []).slice()) {
        fn({ target: this, currentTarget: this, stopPropagation() {}, preventDefault() {}, ...extra });
      }
    }
    click() { if (!this.disabled) this.fire('click'); }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() {
      this.rectCallCount += 1;
      return { ...this._rect };
    }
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

  const doc = {
    createElement: tag => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: v => Object.assign(new MockElement('text'), { textContent: v }),
    createDocumentFragment: () => new MockElement('fragment'),
    head: null,
    activeElement: null,
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    fireDoc(k, ev = {}) {
      for (const fn of (docListeners[k] || []).slice()) {
        fn({ stopPropagation() {}, preventDefault() {}, ...ev });
      }
    }
  };
  doc.head = new MockElement('head');
  const mount = new MockElement('main');

  const requestAnimationFrame = (cb) => {
    rafScheduledCount += 1;
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  };

  const winObj = {
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame,
    cancelAnimationFrame,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) {
      for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev);
      return true;
    }
  };

  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026, 11, 21, 10, 0, 0])); }
    static now() { return new Date(2026, 11, 21, 10, 0, 0).getTime(); }
  }

  const ctx = {
    console, Math, Date: MockDate, Number, String, Array, Object, Set, Map, RegExp, Intl, JSON, Error, TypeError,
    parseInt, parseFloat, isNaN, isFinite,
    requestAnimationFrame,
    cancelAnimationFrame,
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
    __AG_NORMALIZE_PANEL_LANG__: l => l || 'zh-CN',
    __AG_T_FOR_LANG__: (_, k) => k
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8'), ctx);
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  vm.runInContext(hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID')), ctx);
  vm.runInContext(fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8'), ctx);

  const ctrl = ctx.renderProfileHeatmapInto(mount, data, {
    lang: opts.lang || 'zh-CN',
    todayStr: TODAY,
    firstUseDate: opts.firstUseDate !== undefined ? opts.firstUseDate : FIRST_USE,
    ...opts
  });

  return {
    ctrl,
    mount,
    doc,
    win: winObj,
    ctx,
    get: sel => mount.querySelector(sel),
    all: sel => mount.querySelectorAll(sel),
    flushRaf,
    getRafScheduledCount: () => rafScheduledCount,
    resetRafScheduledCount: () => { rafScheduledCount = 0; }
  };
}

function collectInvalidSvgCoords(root) {
  const issues = [];
  const nodes = root.querySelectorAll('*');
  for (const el of nodes) {
    if (el.tagName === 'path') {
      const d = String(el.getAttribute('d') || '');
      if (/NaN|Infinity|undefined/i.test(d)) issues.push(`path[d] invalid: ${d}`);
    }
    for (const attr of ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'width', 'height']) {
      const raw = el.getAttribute(attr);
      if (raw === null || raw === undefined || raw === '') continue;
      if (/%$|px$|auto$/i.test(raw)) continue;
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        issues.push(`${el.tagName}[${attr}] non-finite: ${raw}`);
      } else if ((attr === 'width' || attr === 'height' || attr === 'r') && num < 0) {
        issues.push(`${el.tagName}[${attr}] negative: ${raw}`);
      }
    }
  }
  return issues;
}

test('1. 分时段折线高频 pointermove 扫描：容器矩形缓存命中、rAF 单帧合并、resize/scroll 正确失效与 translate3d 定位', () => {
  const env = mountMockHeatmapEnv(buildNormalData(), { lang: 'zh-CN' });
  env.get('[data-om-v-subview="daily_slots_line"]').click();

  const stage = env.get('[data-qa-chart-stage="true"]');
  const tooltip = env.get('[data-qa-tooltip="true"]');
  assert.ok(stage && tooltip, '分时段折线舞台与悬浮小卡应挂载');

  // 初始 inspect(0) 后，清零计数并进入指针交互会话
  stage._rect = { width: 820, height: 235, left: 40, top: 20, right: 860, bottom: 255 };
  tooltip._rect = { width: 220, height: 118, left: 0, top: 0, right: 220, bottom: 118 };
  const initialCount = stage.rectCallCount;
  assert.equal(initialCount, 1, '挂载首帧仅应测量舞台矩形 1 次');

  env.resetRafScheduledCount();
  stage.fire('pointerenter');
  assert.equal(stage.rectCallCount, initialCount, '缓存有效时 pointerenter 不应重复回流测量');

  // 一帧内高频连续派发 30 次 pointermove 扫过全部 4 个时段
  for (let k = 0; k < 30; k++) {
    const clientX = 100 + k * 24;
    stage.fire('pointermove', { clientX, clientY: 120 });
  }
  assert.equal(stage.rectCallCount, initialCount, '连续 30 次 pointermove 期间容器 getBoundingClientRect 必须 100% 命中缓存（0 次额外调用）');
  assert.equal(env.getRafScheduledCount(), 1, '同帧内 30 次 pointermove 必须被 rAF 合并为 1 次调度');

  const flushed = env.flushRaf();
  assert.equal(flushed, 1, '应执行 1 次合帧回调');
  assert.equal(stage.rectCallCount, initialCount, 'rAF 合帧刷新悬浮小卡时仍命中缓存');

  const tr = parseTranslate3d(tooltip.style.transform);
  assert.ok(tr, '悬浮小卡应使用 GPU translate3d 定位: ' + tooltip.style.transform);
  assert.ok(tr.x >= 0 && tr.y >= 0, 'translate3d 坐标不得为负');
  assert.ok(tr.x + 220 <= 820 && tr.y + 118 <= 235, 'translate3d 坐标不得超出舞台边界');

  // 触发 resize 后缓存失效，下一次 pointermove 精确重测 1 次后继续命中缓存
  stage._rect = { width: 640, height: 220, left: 20, top: 10, right: 660, bottom: 230 };
  env.win.dispatchEvent({ type: 'resize' });
  stage.fire('pointermove', { clientX: 120, clientY: 100 });
  assert.equal(stage.rectCallCount, initialCount + 1, 'resize 失效后首次 pointermove 应重测 1 次');
  env.flushRaf();
  for (let k = 0; k < 10; k++) {
    stage.fire('pointermove', { clientX: 140 + k * 40, clientY: 100 });
  }
  env.flushRaf();
  assert.equal(stage.rectCallCount, initialCount + 1, '重测后继续连续扫描应再次命中缓存');

  // 触发 scroll 后缓存失效并重测 1 次
  env.doc.fireDoc('scroll');
  stage.fire('pointermove', { clientX: 200, clientY: 100 });
  assert.equal(stage.rectCallCount, initialCount + 2, 'scroll 失效后首次 pointermove 应重测 1 次');
  env.flushRaf();

  env.ctrl.destroy();
});

test('2. 月度脉冲与周际山脊连续 pointermove 扫描：零逐事件回流、scroll/resize 失效与 GPU translate3d 四边防裁切', () => {
  const env = mountMockHeatmapEnv(buildNormalData(), { lang: 'zh-CN', range: 'month', monthView: 'pulse' });
  const mStage = env.get('[data-om-hm-month-stage="pulse"]');
  const svg = env.get('[data-om-hm-pulse-svg="true"]');
  const tip = env.get('[data-om-hm-month-tooltip="true"]');
  assert.ok(mStage && svg && tip, '月度脉冲舞台、SVG 与悬浮卡应挂载');

  mStage._rect = { width: 680, height: 244, left: 30, top: 50, right: 710, bottom: 294 };
  svg._rect = { width: 680, height: 244, left: 30, top: 50, right: 710, bottom: 294 };
  tip.offsetWidth = 212;
  tip.offsetHeight = 116;

  mStage.fire('pointerenter');
  const stageCountAfterEnter = mStage.rectCallCount;
  assert.equal(stageCountAfterEnter, 1, 'pointerenter 仅应测量舞台矩形 1 次');

  env.resetRafScheduledCount();
  for (let k = 0; k < 25; k++) {
    svg.fire('pointermove', { clientX: 50 + k * 24, clientY: 140 });
  }
  assert.equal(env.getRafScheduledCount(), 1, '月度脉冲连续 25 次 pointermove 应合并为单帧 rAF');
  env.flushRaf();
  assert.equal(mStage.rectCallCount, stageCountAfterEnter, '25 次扫描期间 mStage.getBoundingClientRect 必须命中缓存');
  assert.ok(svg.rectCallCount <= 1, '25 次扫描期间 svg.getBoundingClientRect 至多测 1 次，实际: ' + svg.rectCallCount);

  const tr = parseTranslate3d(tip.style.transform);
  assert.ok(tr, '月度悬浮卡应采用 GPU translate3d 定位: ' + tip.style.transform);
  assert.ok(tr.x >= 6 && tr.x + 212 <= 680 - 5, `X 坐标应夹紧在舞台内: ${tr.x}`);
  assert.ok(tr.y >= 6 && tr.y + 116 <= 244 - 5, `Y 坐标应夹紧在舞台内: ${tr.y}`);

  // 触发 resize 与 scroll 失效重测
  env.win.dispatchEvent({ type: 'resize' });
  svg.fire('pointermove', { clientX: 120, clientY: 140 });
  env.flushRaf();
  assert.equal(mStage.rectCallCount, stageCountAfterEnter + 1, 'resize 后应重测舞台 1 次');

  env.doc.fireDoc('scroll');
  svg.fire('pointermove', { clientX: 520, clientY: 140 });
  env.flushRaf();
  assert.equal(mStage.rectCallCount, stageCountAfterEnter + 2, 'scroll 后应重测舞台 1 次');

  env.ctrl.destroy();
});

test('3. 极端账本数据回归：0 用量空账本、仅 1 天稀疏账本、单日 >1B/2.5T 超大峰值全视图零 NaN 与零负坐标', () => {
  const cases = [
    {
      name: '0 用量空账本',
      data: {
        firstUseDate: '',
        todayStr: TODAY,
        dailyMap: {},
        quotaLedger: {
          accountScopeKey: 'acct_empty',
          pools: [MAIN_POOL],
          tokenStartDayYmd: TODAY,
          tokenEndDayYmd: TODAY,
          tokenSlots: { [TODAY]: [0, 0, 0, 0] },
          byPool: { [MAIN_POOL]: { dailyMap: {} } }
        }
      },
      firstUseDate: ''
    },
    {
      name: '仅 1 天有数据的稀疏账本',
      data: {
        firstUseDate: TODAY,
        todayStr: TODAY,
        dailyMap: {
          [TODAY]: { total: 125_000, input: 80_000, cache: 30_000, output: 15_000, costUSD: 0.12 }
        },
        quotaLedger: {
          accountScopeKey: 'acct_single',
          pools: [MAIN_POOL],
          tokenStartDayYmd: TODAY,
          tokenEndDayYmd: TODAY,
          tokenSlots: { [TODAY]: [0, 125_000, 0, 0] },
          byPool: { [MAIN_POOL]: { dailyMap: { [TODAY]: { totalPp: 4.5, slots: [{ slotIdx: 1, samples: 1, pp: 4.5 }] } } } }
        }
      },
      firstUseDate: TODAY
    },
    {
      name: '单日 >1B 与 2.5T 超大峰值账本',
      data: {
        firstUseDate: FIRST_USE,
        todayStr: TODAY,
        dailyMap: {
          '2026-12-18': { total: 1_850_000_000, input: 450_000_000, cache: 1_200_000_000, output: 200_000_000, costUSD: 412.5 },
          [TODAY]: { total: 2_500_000_000_000, input: 500_000_000_000, cache: 1_800_000_000_000, output: 200_000_000_000, costUSD: 99999.9 }
        },
        quotaLedger: {
          accountScopeKey: 'acct_huge',
          pools: [MAIN_POOL],
          tokenStartDayYmd: FIRST_USE,
          tokenEndDayYmd: TODAY,
          tokenSlots: {
            '2026-12-18': [450_000_000, 600_000_000, 500_000_000, 300_000_000],
            [TODAY]: [600_000_000_000, 800_000_000_000, 700_000_000_000, 400_000_000_000]
          },
          byPool: { [MAIN_POOL]: { dailyMap: { [TODAY]: { totalPp: 185.5, slots: [{ slotIdx: 0, samples: 4, pp: 185.5 }] } } } }
        }
      },
      firstUseDate: FIRST_USE
    }
  ];

  for (const c of cases) {
    const env = mountMockHeatmapEnv(c.data, { lang: 'zh-CN', firstUseDate: c.firstUseDate });

    // 验证 day 四种形态（含 7x52 经典与分时段折线）
    for (const sub of ['daily_1', 'daily_classic', 'daily_2', 'daily_slots_line']) {
      env.ctrl.setSubview('day', sub);
      const issues = collectInvalidSvgCoords(env.mount);
      assert.deepEqual(issues, [], `${c.name} -> day/${sub} 不得出现非法 SVG 坐标: ${issues.join('; ')}`);
    }

    // 验证 week / month / year / all
    for (const rng of ['week', 'month', 'year', 'all']) {
      env.ctrl.setRange(rng);
      const issues = collectInvalidSvgCoords(env.mount);
      assert.deepEqual(issues, [], `${c.name} -> ${rng} 不得出现非法 SVG 坐标: ${issues.join('; ')}`);
    }

    if (c.name.includes('>1B')) {
      assert.equal(env.ctx.omHmShortTok(1_850_000_000), '1.85B');
      assert.equal(env.ctx.omHmShortTok(2_500_000_000_000), '2.50T');
      assert.equal(env.ctx.omHmMonthFormatTokens(1_850_000_000), '1.85B');
      assert.equal(env.ctx.omHmMonthFormatTokens(2_500_000_000_000), '2.5T');
    }

    env.ctrl.destroy();
  }
});

test('4. 悬浮小卡极窄容器与四边极值像素夹紧：零越界、零负坐标、零 NaN', () => {
  const env = mountMockHeatmapEnv(buildNormalData(), { lang: 'zh-CN' });
  env.get('[data-om-v-subview="daily_slots_line"]').click();

  const stage = env.get('[data-qa-chart-stage="true"]');
  const tooltip = env.get('[data-qa-tooltip="true"]');
  // 模拟极窄且极矮的容器，强制检验左右上下四边夹紧
  stage._rect = { width: 220, height: 130, left: 0, top: 0, right: 220, bottom: 130 };
  tooltip._rect = { width: 240, height: 140, left: 0, top: 0, right: 240, bottom: 140 };
  env.win.dispatchEvent({ type: 'resize' });

  for (const idx of [0, 1, 2, 3]) {
    env.get(`[data-qa-inspect="${idx}"]`).fire('mouseenter');
    const tr = parseTranslate3d(tooltip.style.transform);
    assert.ok(tr, `极窄容器时段 ${idx} 应输出合法 translate3d`);
    assert.ok(Number.isFinite(tr.x) && tr.x >= 0, `极窄容器时段 ${idx} X 不得为负或 NaN: ${tr.x}`);
    assert.ok(Number.isFinite(tr.y) && tr.y >= 0, `极窄容器时段 ${idx} Y 不得为负或 NaN: ${tr.y}`);
  }

  env.ctrl.destroy();
});

test('5. insights-and-views 全局 hoverTip 零回流缓存、rAF 单帧合并与四边视口夹紧', () => {
  const insightsSrc = fs.readFileSync(INSIGHTS_SRC_PATH, 'utf8');
  const winListeners = {};
  const docListeners = {};
  let rafSeq = 0;
  const rafQueue = new Map();
  let rafCount = 0;

  function mkNode(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentNode: null,
      parentElement: null,
      hidden: false,
      disabled: false,
      isConnected: true,
      scrollTop: 0,
      scrollLeft: 0,
      dataset: {},
      style: {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; }
      },
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach(c => c && this._set.add(c)); },
        remove(...cs) { cs.forEach(c => this._set.delete(c)); },
        contains(c) { return this._set.has(c); }
      },
      _rect: { left: 100, top: 100, right: 280, bottom: 150, width: 180, height: 50 },
      rectCalls: 0,
      getBoundingClientRect() {
        this.rectCalls += 1;
        return { ...this._rect };
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        ch.parentNode = el;
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      remove() {
        if (!el.parentNode) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
        el.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel === '[data-tip]' && cur.hasAttribute('data-tip')) return cur;
          if (sel === '[data-ag-page-theme]' && cur.hasAttribute('data-ag-page-theme')) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      addEventListener(k, fn) {
        if (!listeners.has(k)) listeners.set(k, []);
        listeners.get(k).push(fn);
      },
      removeEventListener(k, fn) {
        if (!listeners.has(k)) return;
        listeners.set(k, listeners.get(k).filter(f => f !== fn));
      },
      fire(k, extra = {}) {
        for (const fn of (listeners.get(k) || []).slice()) {
          fn({ target: el, currentTarget: el, stopPropagation() {}, preventDefault() {}, ...extra });
        }
      },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    return el;
  }

  const head = mkNode('head');
  const body = mkNode('body');
  const doc = {
    head,
    body,
    documentElement: { clientWidth: 1200, clientHeight: 800, setAttribute() {}, removeAttribute() {}, getAttribute() { return ''; } },
    createElement: mkNode,
    createElementNS: (_, t) => mkNode(t),
    getElementById: (id) => body.children.find(c => c.id === id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); }
  };
  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame(cb) {
      rafCount += 1;
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };

  const sandbox = {
    console, Math, Date, Number, String, Array, Object, Set, Map, RegExp, Intl, JSON, Error, TypeError,
    parseInt, parseFloat, isNaN, isFinite, queueMicrotask,
    document: doc,
    window: win,
    module: { exports: {} },
    exports: {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(insightsSrc, sandbox);
  const mod = sandbox.module.exports;

  // 确认静态 CSS 契约：#ag-ci-hover-tip 采用 GPU 合成层定位，且具备 prefers-reduced-motion 降级
  const combinedCss = `${mod.SIDEBAR_INSIGHTS_HOST_CSS || ''}\n${mod.INSIGHTS_VIEWS_CSS || ''}`;
  assert.match(combinedCss, /#ag-ci-hover-tip\s*\{[\s\S]*will-change:\s*transform,\s*opacity/);
  assert.match(combinedCss, /@keyframes\s+agRefreshSpin/);
  assert.match(combinedCss, /\.ag-session-view-tab:active:not\(:disabled\)\s*\{[\s\S]*scale\(0\.97\)/);
  assert.match(combinedCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  // 通过实际控制器触发 hoverTip 交互验证缓存命中与四边夹紧
  const hostCtrl = mod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getTheme: () => 'dark'
  });
  hostCtrl.openPage?.();
  const pageEl = body.children.find(c => c.id === mod.INSIGHTS_FULLPAGE_ID);
  assert.ok(pageEl, '应挂载详细上下文全页容器');
  pageEl.setAttribute('data-ag-page-theme', 'dark');

  const chip = mkNode('button');
  chip.setAttribute('data-tip', 'Token 1.85B · 详情提示');
  pageEl.appendChild(chip);

  // 首次 pointerover 测量一次 hoverTipEl 与 chip
  pageEl.fire('pointerover', { target: chip, currentTarget: pageEl, clientX: 200, clientY: 200 });
  const tipEl = body.children.find(c => c.id === 'ag-ci-hover-tip');
  assert.ok(tipEl, '应创建 #ag-ci-hover-tip 悬浮提示');
  const tipRectAfterShow = tipEl.rectCalls;
  const chipRectAfterShow = chip.rectCalls;

  // 连续 20 次 pointermove 移向右下角极限边界 (1195, 795)
  rafCount = 0;
  for (let i = 0; i < 20; i++) {
    pageEl.fire('pointermove', { target: chip, currentTarget: pageEl, clientX: 1100 + i * 5, clientY: 700 + i * 5 });
  }
  assert.equal(tipEl.rectCalls, tipRectAfterShow, '连续 20 次 pointermove 不得重复测量 hoverTipEl 矩形');
  assert.equal(chip.rectCalls, chipRectAfterShow, '连续 20 次 pointermove 不得重复测量锚点矩形');
  assert.equal(rafCount, 1, '同帧 20 次 pointermove 必须 rAF 合并为 1 次调度');

  for (const [, cb] of Array.from(rafQueue.entries())) cb(16);
  rafQueue.clear();
  const tr = parseTranslate3d(tipEl.style.transform);
  assert.ok(tr, 'hoverTipEl 应采用 translate3d 定位: ' + tipEl.style.transform);
  assert.ok(tr.x >= 8 && tr.x + 180 <= 1200 - 8, `右下贴边时 X 应左翻夹紧: ${tr.x}`);
  assert.ok(tr.y >= 8 && tr.y + 50 <= 800 - 8, `右下贴边时 Y 应上翻夹紧: ${tr.y}`);

  hostCtrl.destroy();
});

test('6. GPU 合成层微动效、reduced-motion 降级与全局门禁红线静态断言', () => {
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  const ivSrc = fs.readFileSync(INSIGHTS_SRC_PATH, 'utf8');

  // 1. 保留定制下拉与 248px 日历浮层、1.25px 竖向虚线准星，不退回原生控件或 left/top 过渡
  assert.equal(/createElement\(['"`]select['"`]\)/.test(qaSrc), false, 'quota-activity.js 不得回退原生 select');
  assert.equal(/type\s*=\s*['"`]date['"`]/.test(qaSrc), false, 'quota-activity.js 不得回退原生 date 输入');
  assert.match(qaSrc, /\.om-qa-cal-popover\s*\{[\s\S]*width:\s*248px/);
  assert.match(qaSrc, /'stroke-width':\s*'1\.25'/);
  assert.match(qaSrc, /will-change:\s*transform,\s*opacity/);
  assert.equal(/transition:[^;\n]*\bleft\b/.test(qaSrc), false, '.om-qa-tooltip 不得对 left 属性做 CSS transition');
  assert.match(qaSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  // 2. heatmap.js 色阶抽屉、月度悬浮卡与胶囊按钮 GPU 合成层过渡 + reduced-motion
  assert.match(hmSrc, /@keyframes\s+omHmDrawerIn/);
  assert.match(hmSrc, /\.om-hm-m-tooltip\s*\{[\s\S]*will-change:\s*transform,\s*opacity/);
  assert.match(hmSrc, /\.om-hm-range-btn:active:not\(:disabled\)\s*\{[\s\S]*scale\(0\.97\)/);
  assert.match(hmSrc, /\.om-v-subbar-btn:active:not\(:disabled\)\s*\{[\s\S]*scale\(0\.97\)/);
  assert.match(hmSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  // 3. 禁用词红线校验（严禁出现 驾驶舱 / 全景驾驶舱 / cockpit / 圣诞）
  const forbidden = ['驾驶舱', '全景驾驶舱', 'cockpit', '圣诞'];
  for (const [name, src] of [['heatmap.js', hmSrc], ['quota-activity.js', qaSrc], ['insights-and-views.js', ivSrc]]) {
    for (const word of forbidden) {
      assert.equal(src.toLowerCase().includes(word), false, `${name} 不得包含禁用词 "${word}"`);
    }
  }
});
