'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const meterCore = require(path.join(ROOT, 'lib', 'meter-core.js'));
const { buildRenderer } = require(path.join(ROOT, 'scripts', 'build-renderer.js'));

const AUDIT_WIDGETS_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'audit-widgets.js'), 'utf8');
const TREND_PULSE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'trend-pulse.js'), 'utf8');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
const CSI_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'cross-session-insights.js'), 'utf8');

class MockClassList {
  constructor(owner) {
    this._owner = owner;
    this._set = new Set();
  }
  _syncFromAttr(raw) {
    this._set.clear();
    for (const part of String(raw || '').split(/\s+/).filter(Boolean)) {
      this._set.add(part);
    }
  }
  _flush() {
    this._owner._className = Array.from(this._set).join(' ');
  }
  add(...tokens) {
    for (const tok of tokens) {
      if (tok) this._set.add(String(tok));
    }
    this._flush();
  }
  remove(...tokens) {
    for (const tok of tokens) {
      this._set.delete(String(tok));
    }
    this._flush();
  }
  contains(tok) {
    return this._set.has(String(tok));
  }
  toggle(tok, force) {
    const key = String(tok);
    const shouldAdd = force === undefined ? !this._set.has(key) : Boolean(force);
    if (shouldAdd) this._set.add(key);
    else this._set.delete(key);
    this._flush();
    return shouldAdd;
  }
}

class MockNode {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'div').toUpperCase();
    this.ownerDocument = ownerDocument || null;
    this.parentNode = null;
    this.parentElement = null;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = {
      setProperty: (k, v) => { this.style[k] = v; },
      removeProperty: (k) => { delete this.style[k]; }
    };
    this._id = '';
    this._className = '';
    this._textContent = '';
    this._innerHTML = '';
    this.hidden = false;
    this.value = '';
    this.scrollTop = 0;
    this.isConnected = true;
    this.classList = new MockClassList(this);
    this.writeCounts = { replaceChildren: 0 };
  }
  get id() {
    return this._id;
  }
  set id(val) {
    this._id = String(val || '');
    this.attributes.set('id', this._id);
    if (this.ownerDocument && this._id) {
      this.ownerDocument._byId.set(this._id, this);
    }
  }
  get className() {
    return this._className;
  }
  set className(val) {
    this._className = String(val || '');
    this.classList._syncFromAttr(this._className);
  }
  get childElementCount() {
    return this.children.length;
  }
  get textContent() {
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join('');
    }
    return this._textContent;
  }
  set textContent(val) {
    this.children = [];
    this._innerHTML = '';
    this._textContent = String(val ?? '');
  }
  get innerHTML() {
    if (this._innerHTML) return this._innerHTML;
    return this.textContent;
  }
  set innerHTML(val) {
    this.children = [];
    this._textContent = '';
    this._innerHTML = String(val ?? '');
  }
  setAttribute(name, val) {
    const key = String(name);
    const str = String(val);
    this.attributes.set(key, str);
    if (key === 'id') this.id = str;
    if (key === 'class') this.className = str;
  }
  getAttribute(name) {
    const key = String(name);
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }
  removeAttribute(name) {
    this.attributes.delete(String(name));
  }
  appendChild(child) {
    if (!child) return null;
    if (child.parentNode && child.parentNode !== this) {
      child.parentNode.removeChild(child);
    }
    const idx = this.children.indexOf(child);
    if (idx !== -1) this.children.splice(idx, 1);
    child.parentNode = this;
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
    }
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  replaceChildren(...nodes) {
    this.writeCounts.replaceChildren += 1;
    for (const prev of this.children) {
      prev.parentNode = null;
      prev.parentElement = null;
    }
    this.children = [];
    this._textContent = '';
    this._innerHTML = '';
    for (const n of nodes) {
      if (n) this.appendChild(n);
    }
  }
  addEventListener(type, fn) {
    const key = String(type);
    if (!this.listeners.has(key)) this.listeners.set(key, []);
    this.listeners.get(key).push(fn);
  }
  dispatchEvent(ev) {
    const list = this.listeners.get(String(ev?.type || '')) || [];
    for (const fn of list.slice()) {
      fn.call(this, ev);
    }
    return true;
  }
  click() {
    this.dispatchEvent({ type: 'click', target: this, preventDefault() {} });
  }
  getBoundingClientRect() {
    return { left: 16, top: 24, width: 12, height: 12 };
  }
  getRootNode() {
    return this.ownerDocument;
  }
  querySelector(selector) {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }
  querySelectorAll(selector) {
    const out = [];
    const sel = String(selector || '').trim();
    const visit = (node) => {
      for (const ch of node.children) {
        if (matchesSimpleSelector(ch, sel)) out.push(ch);
        visit(ch);
      }
    };
    visit(this);
    return out;
  }
}

function matchesSimpleSelector(node, sel) {
  if (!node || !sel) return false;
  if (sel.startsWith('#')) return node.id === sel.slice(1);
  if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
  const attrMatch = sel.match(/^\[([^=\]]+)(?:=["']?([^"'\]]*)["']?)?\]$/);
  if (attrMatch) {
    const attrName = attrMatch[1];
    const expected = attrMatch[2];
    const actual = node.getAttribute(attrName);
    if (expected === undefined) return actual !== null;
    return actual === expected;
  }
  return node.tagName === sel.toUpperCase();
}

function createMockDomEnv(initialWindow = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: initialWindow.screenX ?? 120,
    screenY: initialWindow.screenY ?? 80,
    screenLeft: initialWindow.screenLeft ?? (initialWindow.screenX ?? 120),
    screenTop: initialWindow.screenTop ?? (initialWindow.screenY ?? 80),
    addEventListener(type, fn) {
      const key = String(type);
      if (!winListeners.has(key)) winListeners.set(key, []);
      winListeners.get(key).push(fn);
    },
    dispatchEvent(ev) {
      const list = winListeners.get(String(ev?.type || '')) || [];
      for (const fn of list.slice()) fn(ev);
      return true;
    }
  };
  const doc = {
    _byId: new Map(),
    visibilityState: initialWindow.visibilityState || 'visible',
    hidden: initialWindow.hidden ?? (initialWindow.visibilityState === 'hidden'),
    defaultView: win,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) {
      return new MockNode(tag, doc);
    },
    createElementNS(_ns, tag) {
      return new MockNode(tag, doc);
    },
    createDocumentFragment() {
      return new MockNode('fragment', doc);
    },
    getElementById(id) {
      return doc._byId.get(String(id)) || null;
    },
    addEventListener(type, fn) {
      const key = String(type);
      if (!docListeners.has(key)) docListeners.set(key, []);
      docListeners.get(key).push(fn);
    },
    dispatchEvent(ev) {
      const list = docListeners.get(String(ev?.type || '')) || [];
      for (const fn of list.slice()) fn(ev);
      return true;
    }
  };
  doc.documentElement = new MockNode('html', doc);
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  function mountIds(ids) {
    for (const id of ids) {
      const node = doc.createElement('div');
      node.id = id;
      doc.body.appendChild(node);
    }
  }

  return { doc, win, mountIds, winListeners, docListeners };
}

test('R30-11.1 audit-widgets: Token 构成环形图纳入 cacheWriteTokens/cacheCreationTokens 并统一命中率分母', () => {
  const { doc, mountIds } = createMockDomEnv();
  mountIds([
    'ctx-token-donut-svg',
    'ctx-token-breakdown-list',
    'ctx-token-cache-cost-strip'
  ]);

  const i18nMap = {
    'session.dual.cacheFresh': 'Fresh Input',
    'session.dual.cacheWrite': 'Cache Write',
    'session.dual.cacheRead': 'Cache Read',
    'heat.output': 'Output',
    'session.comp.cat.thinking': 'Thinking',
    'session.ov.cacheHitLabel': 'Cache Hit',
    'session.ov.costLabel': 'Cost',
    'fsp.unpriced': 'Unpriced'
  };

  const sandbox = {
    document: doc,
    currentPanelLanguage: 'en',
    state: {},
    el: (id) => doc.getElementById(id),
    t: (k, vars) => {
      if (k === 'session.requestCost.unpriced') return `unpriced:${vars?.n ?? 0}`;
      return i18nMap[k] || k;
    },
    short: (v) => String(v),
    formatUsdMetricDisplay: (v) => `$${Number(v).toFixed(2)}`,
    createSvgEl: (tag, attrs = {}) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    }
  };

  vm.runInNewContext(
    `${AUDIT_WIDGETS_SRC}\nthis.__exports = { renderTokenBreakdownWidget, AUDIT_WIDGET_CACHE };`,
    sandbox,
    { filename: 'audit-widgets.js' }
  );
  const { renderTokenBreakdownWidget, AUDIT_WIDGET_CACHE } = sandbox.__exports;

  const donutSvg = doc.getElementById('ctx-token-donut-svg');
  const listEl = doc.getElementById('ctx-token-breakdown-list');
  const stripEl = doc.getElementById('ctx-token-cache-cost-strip');

  const tl = {
    sessionTokenTotals: {
      freshInputTokens: 10000,
      cacheWriteTokens: 80000,
      cacheReadTokens: 110000,
      outputTokens: 12000,
      thinkingTokens: 2000
    },
    sessionCostSummary: {
      hasAnyPriced: true,
      totalCostUSD: 0.75,
      unpricedCount: 0
    }
  };

  renderTokenBreakdownWidget(tl, null);

  const textNodes = donutSvg.children.filter((n) => n.tagName === 'TEXT');
  assert.equal(textNodes[0].textContent, '212000');

  const arcs = donutSvg.children.filter((n) => n.classList.contains('ctx-donut-arc'));
  assert.equal(arcs.length, 5);
  assert.ok(arcs.some((a) => String(a.getAttribute('stroke') || '').includes('--ag-viz-cache-write-mid')));

  const rowTexts = listEl.children.map((r) => r.textContent);
  assert.ok(rowTexts.some((txt) => txt.includes('Cache Write') && txt.includes('80000')));

  const coreStats = meterCore.computeCacheReadStats({
    inputTokens: 10000 + 80000,
    cacheReadTokens: 110000
  });
  assert.equal(coreStats.cacheReadPct, 55);
  assert.ok(stripEl.textContent.includes('Cache Hit 55%'));
  assert.ok(!stripEl.textContent.includes('91.7%'));

  const skipsBefore = AUDIT_WIDGET_CACHE.stats.tokenSkips;
  renderTokenBreakdownWidget(tl, null);
  assert.equal(AUDIT_WIDGET_CACHE.stats.tokenSkips, skipsBefore + 1);

  const tlUpdatedWrite = {
    ...tl,
    sessionTokenTotals: {
      ...tl.sessionTokenTotals,
      cacheWriteTokens: 190000
    }
  };
  renderTokenBreakdownWidget(tlUpdatedWrite, null);
  const updatedTextNodes = donutSvg.children.filter((n) => n.tagName === 'TEXT');
  assert.equal(updatedTextNodes[0].textContent, '322000');
  assert.ok(stripEl.textContent.includes('Cache Hit 35.5%'));

  renderTokenBreakdownWidget(null, {
    inputTokens: 5000,
    cacheCreationTokens: 45000,
    cacheReadTokens: 50000,
    outputTokens: 4000,
    thinkingTokens: 0,
    isPriced: true,
    costUSD: 0.25
  });
  const activeCallTexts = donutSvg.children.filter((n) => n.tagName === 'TEXT');
  assert.equal(activeCallTexts[0].textContent, '104000');
  assert.ok(stripEl.textContent.includes('Cache Hit 50%'));

  renderTokenBreakdownWidget({
    sessionTokenTotals: {
      inputTokens: 10000,
      cacheReadTokens: 40000,
      outputTokens: 5000,
      thinkingTokens: 0
    },
    turns: [
      { calls: [{ cacheCreationTokens: 20000 }, { cacheWriteTokens: 30000 }] }
    ]
  }, null);
  const fallbackTurnsTexts = donutSvg.children.filter((n) => n.tagName === 'TEXT');
  assert.equal(fallbackTurnsTexts[0].textContent, '105000');
  assert.ok(stripEl.textContent.includes('Cache Hit 40%'));
});

test('R30-11.2 trend-pulse: 悬停速览条 quickLoaded 纳入 cacheWriteTokens 消除纯写缓存轮次空白横线', () => {
  const { doc, mountIds } = createMockDomEnv();
  mountIds(['ctx-trend-step-quickbar', 'ctx-trend-pill']);

  const dict = {
    'session.dual.cacheRead': 'Cache Read',
    'session.dual.cacheFresh': 'Fresh Input',
    'session.dual.cacheWrite': 'Cache Write',
    'heat.output': 'Output',
    'session.trend.quickEmpty': 'Empty',
    'session.trend.quickIntent': 'Intent',
    'session.trend.quickLoaded': 'Loaded',
    'session.trend.quickAction': 'Action'
  };

  const sandbox = {
    document: doc,
    state: {},
    el: (id) => doc.getElementById(id),
    t: (k) => dict[k] || k,
    short: (v) => `${Math.round(Number(v) / 1000)}K`,
    createSvgEl: (tag, attrs = {}) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    }
  };

  vm.runInNewContext(TREND_PULSE_SRC, sandbox, { filename: 'trend-pulse.js' });
  const tp = sandbox.__AGTrendPulse;

  const onlyWritePt = {
    stepIndex: 1,
    turnIndex: 1,
    callId: 'call-cw-only',
    freshInputTokens: 0,
    cacheWriteTokens: 64000,
    cacheReadTokens: 0,
    outputTokens: 2000,
    totalContextTokens: 64000,
    durationSec: 1.8
  };
  const quickOnlyWrite = tp.resolveTrendStepQuickSummary(onlyWritePt, { turns: [] });
  assert.ok(quickOnlyWrite);
  assert.notEqual(quickOnlyWrite.loaded, '\u2014');
  assert.equal(quickOnlyWrite.loaded, 'Cache Write 64K');

  tp.renderTrendStepQuickbar(onlyWritePt, { turns: [] });
  const quickbar = doc.getElementById('ctx-trend-step-quickbar');
  const rows = quickbar.children.filter((n) => n.classList.contains('ctx-trend-quick-row'));
  assert.equal(rows.length, 3);
  assert.equal(rows[1].children[1].textContent, 'Cache Write 64K');

  const callFallbackSummary = tp.resolveTrendStepQuickSummary(
    { stepIndex: 2, turnIndex: 1, callId: 'call-cw-alias', freshInputTokens: 3000, cacheReadTokens: 50000, outputTokens: 1000 },
    {
      turns: [
        {
          calls: [
            { callId: 'call-cw-alias', stepIndex: 2, cacheCreationTokens: 28000, toolNames: ['read_file'] }
          ]
        }
      ]
    }
  );
  assert.equal(callFallbackSummary.loaded, 'Cache Read 50K \u00b7 Fresh Input 3K \u00b7 Cache Write 28K \u00b7 read_file');

  const dedupSummary = tp.resolveTrendStepQuickSummary(
    {
      stepIndex: 3,
      turnIndex: 2,
      freshInputTokens: 40000,
      cacheWriteTokens: 40000,
      freshInputIncludesCacheWrite: true,
      cacheReadTokens: 0,
      outputTokens: 1000
    },
    { turns: [] }
  );
  assert.equal(dedupSummary.loaded, 'Cache Write 40K');
});

test('R30-11.3 heatmap: computeDailyMapSig 键序无关且纳入 cacheWrite/steps，悬停浮层明细与顶部总 Token 严格闭合', () => {
  const { doc, win, mountIds } = createMockDomEnv();
  mountIds(['h-grid-cols', 'h-months', 'h-monthly-box', 'heat-leg-0', 'heat-leg-1', 'heat-leg-2', 'heat-leg-3', 'heat-leg-4']);

  const heatPopDate = doc.createElement('div');
  const heatPopVal = doc.createElement('div');
  const heatPopDet = doc.createElement('div');
  const heatPop = doc.createElement('div');
  heatPop.appendChild(heatPopDate);
  heatPop.appendChild(heatPopVal);
  heatPop.appendChild(heatPopDet);
  doc.body.appendChild(heatPop);

  const today = new Date(2026, 11, 20);
  const winStart = new Date(today.getTime() - 363 * 86400000);
  const pad2 = (n) => String(n).padStart(2, '0');
  const formatLocalYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  const sandbox = {
    window: win,
    document: doc,
    currentPanelLanguage: 'en',
    activeHeatView: 'daily',
    activeTokenSource: 'all',
    activeTokenAccountFilter: 'all',
    activeCostModel: 'gemini-3.8-flash',
    activeCostMode: 'hybrid',
    heatPageOffset: 0,
    heatMonthOffset: 0,
    customColors: {},
    state: { csiSelectedDate: null },
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    hidePopover: () => {},
    el: (id) => doc.getElementById(id),
    t: (k) => {
      const map = {
        'heat.prompt': 'Prompt',
        'heat.output': 'Output',
        'heat.cache': 'Cache',
        'heat.today': ' (Today)',
        'heat.firstUse': ' (First)',
        'heat.future': 'Future'
      };
      return map[k] || k;
    },
    fmtYi: (v) => String(Number(v) || 0),
    formatUsdMetricDisplay: (v) => `$${Number(v).toFixed(2)}`,
    formatLocalYmd,
    addDays: (d, delta) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta),
    computeTimelineWindow: () => ({
      winStart,
      winEnd: today,
      today,
      totalDays: 364,
      firstStr: '2026-12-01'
    }),
    getEffectiveHeatmapScale: () => ['#1e222a', '#234b3c', '#2b6cb0', '#4c8bf5', '#7fb3ff'],
    getContinuousHeatColor: () => '#4c8bf5',
    getLvl: () => 2,
    resolveEffectiveTheme: () => 'dark',
    getDailyModelCost: () => ({ costUSD: 0 }),
    calculateIntervalCost: () => ({ totalUSD: 0, dailyAverageUSD: 0, activeDays: 0 }),
    updateSummaryBar: () => {},
    syncTokenHistoryFromHost: async () => {},
    ANTIGRAVITY_TOKEN_DATA: {
      dailyMap: {
        '2026-12-19': { input: 10000, cacheWrite: 30000, cache: 50000, output: 5000, total: 95000, steps: 3 },
        '2026-12-20': { input: 20000, cacheWrite: 80000, cache: 85000, output: 15000, total: 200000, steps: 6 }
      }
    }
  };

  vm.runInNewContext(
    `${HEATMAP_SRC}\nthis.__exports = { computeDailyMapSig, renderHeatmapGrid, renderHeatmapMonthly, omHmNormalizePayload };`,
    sandbox,
    { filename: 'heatmap.js' }
  );
  const { computeDailyMapSig, renderHeatmapGrid, renderHeatmapMonthly, omHmNormalizePayload } = sandbox.__exports;

  const sigOrderA = computeDailyMapSig();
  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap = {
    '2026-12-20': { input: 20000, cacheWrite: 80000, cache: 85000, output: 15000, total: 200000, steps: 6 },
    '2026-12-19': { input: 10000, cacheWrite: 30000, cache: 50000, output: 5000, total: 95000, steps: 3 }
  };
  const sigOrderB = computeDailyMapSig();
  assert.equal(sigOrderB, sigOrderA);

  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-20'].cacheWrite = 90000;
  const sigAfterCacheWriteChange = computeDailyMapSig();
  assert.notEqual(sigAfterCacheWriteChange, sigOrderA);

  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-20'].cacheWrite = 80000;
  assert.equal(computeDailyMapSig(), sigOrderA);

  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-20'].steps = 9;
  const sigAfterStepsChange = computeDailyMapSig();
  assert.notEqual(sigAfterStepsChange, sigOrderA);

  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-20'].steps = 6;
  renderHeatmapGrid(true);

  const colsBox = doc.getElementById('h-grid-cols');
  const allCells = colsBox.children.flatMap((col) => col.children);
  const targetCell = allCells.find((c) => c.getAttribute('data-date') === '2026-12-20');
  assert.ok(targetCell);

  if (targetCell.listeners.has('mouseenter')) {
    targetCell.dispatchEvent({ type: 'mouseenter', target: targetCell });
  } else {
    colsBox.dispatchEvent({ type: 'mouseover', target: targetCell });
  }
  assert.equal(heatPopVal.textContent, '200000 Tokens');

  const valMatches = Array.from(
    heatPopDet.innerHTML.matchAll(/<span class="pop-det-val">(Prompt|Output|Cache):\s*(\d+)<\/span>/g)
  );
  assert.equal(valMatches.length, 3);
  const breakdownByKey = Object.fromEntries(valMatches.map((m) => [m[1], Number(m[2])]));
  assert.equal(breakdownByKey.Prompt, 100000);
  assert.equal(breakdownByKey.Output, 15000);
  assert.equal(breakdownByKey.Cache, 85000);
  assert.equal(breakdownByKey.Prompt + breakdownByKey.Output + breakdownByKey.Cache, 200000);

  heatPopDet.innerHTML = '';
  renderHeatmapMonthly(true);
  const monthlyBox = doc.getElementById('h-monthly-box');
  const monthCells = monthlyBox.querySelectorAll('[data-date="2026-12-19"]');
  if (monthCells.length > 0) {
    monthCells[0].dispatchEvent({ type: 'mouseenter', target: monthCells[0] });
    const mMatches = Array.from(
      heatPopDet.innerHTML.matchAll(/<span class="pop-det-val">(Prompt|Output|Cache):\s*(\d+)<\/span>/g)
    );
    const mBreakdown = Object.fromEntries(mMatches.map((m) => [m[1], Number(m[2])]));
    assert.equal(mBreakdown.Prompt, 40000);
    assert.equal(mBreakdown.Prompt + mBreakdown.Output + mBreakdown.Cache, 95000);
  }

  const normalized = omHmNormalizePayload(sandbox.ANTIGRAVITY_TOKEN_DATA, { todayStr: '2026-12-20' });
  assert.equal(normalized.merged['2026-12-20'].input, 100000);
  assert.equal(normalized.merged['2026-12-20'].cacheWrite, 80000);
  assert.equal(
    normalized.merged['2026-12-20'].input + normalized.merged['2026-12-20'].output + normalized.merged['2026-12-20'].cache,
    normalized.merged['2026-12-20'].total
  );
});

test('R30-12.1 cross-session-insights: fallbackDailyMap 补齐单日记录按归档会话数回填 sessions 消除筛选计数矛盾', () => {
  const { doc, win, mountIds } = createMockDomEnv();
  mountIds([
    'cross-session-insights-section',
    'csi-date-filter-pill',
    'btn-csi-clear-date',
    'csi-summary-pills',
    'csi-7d-chart-svg',
    'csi-top-tools',
    'csi-top-commands',
    'csi-top-skills',
    'csi-workspace-filters',
    'csi-archive-sorts',
    'csi-archive-list'
  ]);

  const sandbox = {
    window: win,
    document: doc,
    currentPanelLanguage: 'en',
    state: {
      csiSelectedDate: null,
      csiWorkspaceFilter: 'all',
      csiSortBy: 'recent',
      csiSearchQuery: ''
    },
    el: (id) => doc.getElementById(id),
    t: (k, vars) => {
      if (k === 'csi.sessionsCount') return `${vars?.count ?? 0} sessions`;
      if (k === 'csi.requestsCount') return `${vars?.count ?? 0} requests`;
      if (k === 'tokens.insights.filteredDate') return `Filtered: ${vars?.date || ''}`;
      if (k === 'tokens.insights.allWorkspaces') return 'All Workspaces';
      if (k === 'tokens.insights.empty') return 'No data';
      if (k === 'common.cacheShort') return 'Cache';
      if (k === 'common.callsUnit') return 'calls';
      return k;
    },
    short: (v) => `${Math.round(Number(v) / 1000)}K`,
    createSvgEl: (tag, attrs = {}) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    },
    ANTIGRAVITY_TOKEN_DATA: {
      crossSessionInsights: {
        dailyInsights: {
          '2026-12-19': { tokens: 120000, costUSD: 0.4, calls: 6, sessions: 1, cacheReadPct: 60 },
          '2026-12-20': { tokens: 300000, costUSD: 1.1, calls: 15, sessions: 5, cacheReadPct: 75 }
        },
        topTools: [],
        topCommands: [],
        topSkills: [],
        sessionArchives: [
          { cascadeId: 'cid-18-a', title: 'Fallback A', workspaceTag: 'ws-a', date: '2026-12-18', totalTokens: 80000, cacheReadPct: 50, costUSD: 0.2, callCount: 4, updatedAt: 1766050003000 },
          { cascadeId: 'cid-18-b', title: 'Fallback B', workspaceTag: 'ws-a', date: '2026-12-18', totalTokens: 90000, cacheReadPct: 55, costUSD: 0.3, callCount: 5, updatedAt: 1766050002000 },
          { cascadeId: 'cid-18-c', title: 'Fallback C', workspaceTag: 'ws-b', date: '2026-12-18', totalTokens: 40000, cacheReadPct: 45, costUSD: 0.1, callCount: 2, updatedAt: 1766050001000 },
          { cascadeId: 'cid-19-a', title: 'Day19 A', workspaceTag: 'ws-a', date: '2026-12-19', totalTokens: 60000, cacheReadPct: 60, costUSD: 0.2, callCount: 3, updatedAt: 1766150001000 },
          { cascadeId: 'cid-19-b', title: 'Day19 B', workspaceTag: 'ws-b', date: '2026-12-19', totalTokens: 60000, cacheReadPct: 60, costUSD: 0.2, callCount: 3, updatedAt: 1766150002000 },
          { cascadeId: 'cid-20-a', title: 'Day20 A', workspaceTag: 'ws-a', date: '2026-12-20', totalTokens: 150000, cacheReadPct: 75, costUSD: 0.5, callCount: 7, updatedAt: 1766250001000 }
        ]
      },
      dailyMap: {
        '2026-12-18': { input: 30000, cacheWrite: 60000, cache: 90000, output: 30000, total: 210000, steps: 11 }
      }
    }
  };

  vm.runInNewContext(CSI_SRC, sandbox, { filename: 'cross-session-insights.js' });
  const csi = sandbox.__AGCrossSessionInsights;
  csi.clearCsiPerfCache();

  const dedupCounts = csi.aggregateCsiArchivedSessionsByDate([
    { cascadeId: 'dup-1', date: '2026-12-18' },
    { cascadeId: 'dup-1', date: '2026-12-18' },
    { cascadeId: 'dup-2', date: '2026-12-18' }
  ]);
  assert.equal(dedupCounts['2026-12-18'], 2);

  const eff = csi.buildEffectiveCrossSessionInsights();
  assert.equal(eff.dailyInsights['2026-12-18'].sessions, 3);
  assert.equal(eff.dailyInsights['2026-12-19'].sessions, 2);
  assert.equal(eff.dailyInsights['2026-12-20'].sessions, 5);

  csi.handleHeatmapDaySelected('2026-12-18');
  const summaryPills = doc.getElementById('csi-summary-pills');
  const archiveList = doc.getElementById('csi-archive-list');
  assert.equal(summaryPills.children[0].textContent, '3 sessions');
  assert.equal(archiveList.children.length, 3);

  const sigBeforeMove = csi.buildCsiSourceSignature();
  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.sessionArchives[1].date = '2026-12-19';
  const sigAfterMove = csi.buildCsiSourceSignature();
  assert.notEqual(sigAfterMove, sigBeforeMove);
  const effAfterMove = csi.buildEffectiveCrossSessionInsights();
  assert.equal(effAfterMove.dailyInsights['2026-12-18'].sessions, 2);
  assert.equal(effAfterMove.dailyInsights['2026-12-19'].sessions, 3);
});

test('R30-12.2 cross-session-insights: Windows screenX/Y <= -30000 离屏最小化判定与 window focus 唤醒恢复冲刷', () => {
  const { doc, win, mountIds } = createMockDomEnv({
    screenX: 140,
    screenY: 90,
    visibilityState: 'visible',
    hidden: false
  });
  mountIds([
    'cross-session-insights-section',
    'csi-date-filter-pill',
    'btn-csi-clear-date',
    'csi-summary-pills',
    'csi-7d-chart-svg',
    'csi-top-tools',
    'csi-top-commands',
    'csi-top-skills',
    'csi-workspace-filters',
    'csi-archive-sorts',
    'csi-archive-list'
  ]);

  const sandbox = {
    window: win,
    document: doc,
    currentPanelLanguage: 'en',
    state: {
      csiSelectedDate: null,
      csiWorkspaceFilter: 'all',
      csiSortBy: 'recent',
      csiSearchQuery: ''
    },
    el: (id) => doc.getElementById(id),
    t: (k, vars) => {
      if (k === 'csi.sessionsCount') return `${vars?.count ?? 0} sessions`;
      if (k === 'csi.requestsCount') return `${vars?.count ?? 0} requests`;
      return k;
    },
    short: (v) => String(v),
    createSvgEl: (tag, attrs = {}) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    },
    ANTIGRAVITY_TOKEN_DATA: {
      crossSessionInsights: {
        dailyInsights: {
          '2026-12-20': { tokens: 100000, costUSD: 0.3, calls: 4, sessions: 1, cacheReadPct: 60 }
        },
        topTools: [],
        topCommands: [],
        topSkills: [],
        sessionArchives: [
          { cascadeId: 'cid-init', title: 'Initial Session', workspaceTag: 'acv', date: '2026-12-20', totalTokens: 100000, cacheReadPct: 60, costUSD: 0.3, callCount: 4, updatedAt: 1766200000000 }
        ]
      },
      dailyMap: {}
    }
  };

  vm.runInNewContext(CSI_SRC, sandbox, { filename: 'cross-session-insights.js' });
  const csi = sandbox.__AGCrossSessionInsights;
  csi.clearCsiPerfCache();

  assert.equal(csi.isCsiDocumentHidden(doc), false);
  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  const archiveList = doc.getElementById('csi-archive-list');
  const summaryPills = doc.getElementById('csi-summary-pills');
  assert.equal(archiveList.children.length, 1);

  win.screenX = -32000;
  win.screenY = -32000;
  assert.equal(doc.visibilityState, 'visible');
  assert.equal(doc.hidden, false);
  assert.equal(csi.isCsiDocumentHidden(doc), true);

  win.screenX = 100;
  win.screenY = -30000;
  assert.equal(csi.isCsiDocumentHidden(doc), true);

  win.screenX = -32000;
  win.screenY = -32000;
  archiveList.writeCounts.replaceChildren = 0;
  summaryPills.writeCounts.replaceChildren = 0;

  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.dailyInsights['2026-12-20'].tokens = 250000;
  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.sessionArchives.unshift({
    cascadeId: 'cid-while-minimized',
    title: 'Minimized Update Session',
    workspaceTag: 'acv',
    date: '2026-12-20',
    totalTokens: 150000,
    cacheReadPct: 72,
    costUSD: 0.45,
    callCount: 6,
    updatedAt: 1766250000000
  });

  assert.equal(csi.renderCrossSessionInsightsSection(), false);
  assert.equal(csi.renderCrossSessionInsightsSection(), false);
  assert.equal(csi.getCsiPerfStats().hiddenSkips, 2);
  assert.equal(csi.getCsiPerfStats().pendingHiddenRender, true);
  assert.equal(archiveList.writeCounts.replaceChildren, 0);
  assert.equal(archiveList.children.length, 1);

  win.dispatchEvent({ type: 'focus' });
  assert.equal(csi.getCsiPerfStats().wakeFlushes, 0);
  assert.equal(csi.getCsiPerfStats().pendingHiddenRender, true);

  win.screenX = 160;
  win.screenY = 100;
  win.screenLeft = 160;
  win.screenTop = 100;
  assert.equal(csi.isCsiDocumentHidden(doc), false);

  win.dispatchEvent({ type: 'focus' });
  assert.equal(csi.getCsiPerfStats().wakeFlushes, 1);
  assert.equal(csi.getCsiPerfStats().pendingHiddenRender, false);
  assert.equal(archiveList.children.length, 2);
  assert.equal(archiveList.children[0].getAttribute('data-archive-cid'), 'cid-while-minimized');
  assert.equal(summaryPills.children[0].textContent, '2 sessions');
});

test('R30-11 & R30-12: 双端构建临时产物与源码规范门禁校验', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w30-pro6-build-'));
  t.after(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  });

  const desktopOut = path.join(tmpDir, 'meter-renderer-desktop.js');
  const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');

  const desktopRes = buildRenderer({ target: 'desktop', targetFile: desktopOut });
  const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });

  assert.equal(desktopRes.target, 'desktop');
  assert.ok(fs.existsSync(desktopOut) && desktopRes.bytes > 100000);
  assert.equal(ideRes.target, 'ide');
  assert.ok(fs.existsSync(ideOut) && ideRes.bytes > 50000);

  const bannedPhrase = new RegExp(`Pro\\s*Max|\u5b8c\u6574\u5de5\u4f5c\u53f0`, 'i');
  const targetFiles = [
    'src/renderer/audit-widgets.js',
    'src/renderer/trend-pulse.js',
    'src/renderer/heatmap.js',
    'src/renderer/cross-session-insights.js',
    'tests/rsi-w30-pro6-cachewrite-telemetry-accuracy.test.js'
  ];
  for (const rel of targetFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(bannedPhrase.test(content), false, `${rel} contains disallowed phrase`);
  }
});
