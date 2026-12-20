'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const requestsTable = require('../src/renderer/requests-table.js');
const dailyCompare = require('../src/renderer/daily-usage-compare.js');
const hstripNav = require('../src/renderer/hstrip-nav.js');

/**
 * 轻量 DOM Mock（支持 Shadow DOM、事件监听、几何读取、focus options 与属性写计数）
 */
function createWave3cDom(opts = {}) {
  const attrWriteLog = [];
  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  let rafScheduledCount = 0;
  let rafCancelledCount = 0;

  class MiniClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cls) { cls.forEach(c => c && this.set.add(c)); this.sync(); }
    remove(...cls) { cls.forEach(c => this.set.delete(c)); this.sync(); }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) { return this.set.has(c); }
    sync() { this.el._className = Array.from(this.set).join(' '); }
    setFromString(s) {
      this.set = new Set(String(s || '').split(/\s+/).filter(Boolean));
      this.el._className = Array.from(this.set).join(' ');
    }
  }

  class MiniNode {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || '').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this.classList = new MiniClassList(this);
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollWidth = 0;
      this.scrollHeight = 1000;
      this.clientWidth = 1200;
      this.clientHeight = 500;
      this.offsetTop = 0;
      this.offsetHeight = 32;
      this.shadowRoot = null;
      this.host = null;
      this._rect = null;
      this.focusCalls = [];
      this.replaceChildrenCalls = 0;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this.classList.setFromString(v); }
    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      if (v === '') {
        for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
        this.children = [];
      }
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get childNodes() { return this.children; }
    setAttribute(k, v) {
      attrWriteLog.push({ el: this, op: 'set', key: k, val: String(v) });
      this.attrs.set(k, String(v));
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) {
      attrWriteLog.push({ el: this, op: 'remove', key: k });
      this.attrs.delete(k);
    }
    hasAttribute(k) { return this.attrs.has(k); }
    attachShadow() {
      const sh = new MiniNode('#shadow-root', this.ownerDocument, 11);
      sh.host = this;
      this.shadowRoot = sh;
      return sh;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getBoundingClientRect() {
      if (typeof this._rect === 'function') return this._rect();
      if (this._rect) return { ...this._rect };
      return { top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight };
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        for (const ch of child.children.slice()) this.appendChild(ch);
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
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      if (newNode.parentNode && newNode.parentNode !== this) {
        const oldIdx = newNode.parentNode.children.indexOf(newNode);
        if (oldIdx >= 0) newNode.parentNode.children.splice(oldIdx, 1);
      }
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
      this.replaceChildrenCalls += 1;
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    focus(focusOpts) {
      this.focusCalls.push(focusOpts || {});
      this.ownerDocument.activeElement = this;
    }
    scrollTo(arg) {
      if (arg && typeof arg === 'object' && arg.left !== undefined) {
        this.scrollLeft = Number(arg.left) || 0;
      }
    }
    scrollBy(arg) {
      if (arg && typeof arg === 'object' && arg.left !== undefined) {
        this.scrollLeft = (Number(this.scrollLeft) || 0) + (Number(arg.left) || 0);
      }
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        ...ev,
        type: ev.type,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
          ev.preventDefault?.();
        },
        stopPropagation() {
          this.stopped = true;
          ev.stopPropagation?.();
        },
        stopImmediatePropagation() {
          this.stopped = true;
          ev.stopImmediatePropagation?.();
        },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) {
          fn(event);
        }
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    matches(selector) {
      return String(selector).split(',').map(s => s.trim()).some(sel => matchSingle(this, sel));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (cur && !matchSimple(cur, parts[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  function matchSimple(el, sel) {
    let rem = sel;
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const [, attr, expected] = m;
      const actual = el.getAttribute(attr);
      if (actual == null) return false;
      if (expected !== undefined && actual !== expected) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  const docListeners = new Map();
  const doc = {
    nodeType: 9,
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement(tag) { return new MiniNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MiniNode(tag, doc, 1); },
    createDocumentFragment() { return new MiniNode('#fragment', doc, 11); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.documentElement = new MiniNode('html', doc, 1);
  doc.head = new MiniNode('head', doc, 1);
  doc.body = new MiniNode('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerHeight: opts.innerHeight || 800,
    innerWidth: opts.innerWidth || 1200,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    matchMedia(query) {
      return { matches: Boolean(opts.reducedMotion && String(query).includes('prefers-reduced-motion')) };
    },
    ...(opts.withRaf ? {
      requestAnimationFrame(cb) {
        const id = nextRafId++;
        rafScheduledCount += 1;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame(id) {
        if (rafQueue.has(id)) {
          rafCancelledCount += 1;
          rafQueue.delete(id);
        }
      }
    } : {})
  };
  doc.defaultView = win;

  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  };

  return {
    doc,
    win,
    attrWriteLog,
    flushRaf,
    getRafStats: () => ({
      scheduled: rafScheduledCount,
      cancelled: rafCancelledCount,
      pending: rafQueue.size
    })
  };
}

test('1. requests-table: 大会话相同快照轮询零重排重建，跨排序模式保留 DOM 节点、展开行与滚动偏移', () => {
  const { doc, win } = createWave3cDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const now = Date.now();
  let records = Array.from({ length: 600 }, (_, i) => ({
    callId: `call-big-${i}`,
    cascadeId: `sess-${i % 10}`,
    sessionTitle: `会话 ${i % 10}`,
    timestamp: now - i * 1500,
    source: i % 4 === 0 ? 'cli' : 'desktop',
    modelKey: 'gemini-4-neon',
    accountScopeKey: i % 2 === 0 ? 'acct_a' : 'acct_b',
    accountEmail: i % 2 === 0 ? 'alpha@example.com' : 'beta@example.com',
    inputTokens: 1000 + (i % 50) * 500,
    cacheReadTokens: 8000 + (i % 20) * 1000,
    outputTokens: 200 + (i % 30) * 50,
    durationSec: 2 + (i % 12),
    ttftSec: 0.5,
    costUSD: Number(((i % 40) * 0.012 + 0.005).toFixed(4)),
    isPriced: true,
    status: 'final',
    outcomeStatus: 'success'
  }));

  const table = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records
  });

  // 切到非默认排序（cost_desc），展开第 2 行并设置滚动偏移
  table.setSortBy('cost_desc');
  const rowsBefore = table.shadow.querySelectorAll('tr.rt-row');
  rowsBefore[1].click();
  const scrollWrap = table.shadow.querySelector('[data-rt-scroll="true"]');
  scrollWrap.scrollTop = 260;
  scrollWrap.dispatchEvent({ type: 'scroll' });

  const expandedKeyBefore = table.getState().expandedCallId;
  const preservedFirstRow = table.shadow.querySelectorAll('tr.rt-row')[0];
  const statsBefore = table.getState().perfStats;

  // 模拟连续 8 次相同快照轮询（新数组引用但内容完全一致）
  for (let i = 0; i < 8; i++) {
    records = records.slice();
    table.update();
  }

  const statsAfter = table.getState().perfStats;
  assert.equal(statsAfter.sortCount, statsBefore.sortCount, '相同快照轮询不得触发任何数组重排');
  assert.equal(statsAfter.domRebuildCount, statsBefore.domRebuildCount, '相同快照轮询不得重建 tbody DOM');
  assert.equal(statsAfter.renderSkipCount, statsBefore.renderSkipCount + 8, '8 次相同快照轮询应全部命中零闪烁短路');
  assert.strictEqual(table.shadow.querySelectorAll('tr.rt-row')[0], preservedFirstRow, '原有 DOM 行节点必须原位保留');
  assert.equal(table.getState().expandedCallId, expandedKeyBefore, '展开行状态必须保留');
  assert.equal(scrollWrap.scrollTop, 260, '滚动偏移必须原样保留');

  // 翻页加载应直接复用排序记忆化缓存，不重复执行排序
  const sortCountBeforePage = statsAfter.sortCount;
  const cacheHitsBeforePage = statsAfter.sortCacheHits;
  table.loadNextPage();
  const statsAfterPage = table.getState().perfStats;
  assert.equal(statsAfterPage.sortCount, sortCountBeforePage, 'loadNextPage 必须复用排序缓存零重排');
  assert.equal(statsAfterPage.sortCacheHits, cacheHitsBeforePage + 1, 'loadNextPage 应命中 sortCacheHits');
  assert.equal(table.shadow.querySelectorAll('tr.rt-row').length, 200);

  // 真实修改其中一条记录的费用后应立即失效缓存并刷新
  records = records.map((r, idx) => (idx === 0 ? { ...r, costUSD: 99.999 } : r));
  table.update();
  const statsAfterMutate = table.getState().perfStats;
  assert.equal(statsAfterMutate.sortCount, sortCountBeforePage + 1, '数据变化时必须失效缓存并重新排序');
  assert.equal(table.shadow.querySelectorAll('tr.rt-row')[0].getAttribute('data-rt-row-key'), 'call-big-0');

  table.destroy();
});

test('2. audit-widgets: 相同快照轮询零重建短路、保留列表滚动位置且无 font-weight >= 600', () => {
  const { doc } = createWave3cDom();
  const ids = [
    'ctx-kpi-link-pills',
    'ctx-token-donut-svg',
    'ctx-token-breakdown-list',
    'ctx-token-cache-cost-strip',
    'ctx-events-count-pill',
    'ctx-events-filter-bar',
    'ctx-events-list',
    'ctx-file-radar-count',
    'ctx-file-radar-filters',
    'ctx-file-radar-list',
    'ctx-cmd-audit-count',
    'ctx-cmd-audit-stats',
    'ctx-cmd-audit-programs',
    'btn-cmd-prog-clear',
    'ctx-cmd-audit-filters',
    'ctx-cmd-audit-list'
  ];
  const nodeMap = new Map();
  for (const id of ids) {
    const n = doc.createElement('div');
    n.id = id;
    doc.body.appendChild(n);
    nodeMap.set(id, n);
  }

  const auditSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/audit-widgets.js'), 'utf8');
  assert.doesNotMatch(auditSrc, /'font-weight'\s*:\s*'(?:[6-9]\d\d|bold)'/i, 'audit-widgets.js 不得使用 font-weight >= 600');

  const sandbox = {
    document: doc,
    currentPanelLanguage: 'zh-CN',
    state: {
      eventsTypeFilter: 'all',
      radarOpFilter: 'all',
      radarSearchQuery: '',
      radarExpandedPath: null,
      cmdAuditFilter: 'all',
      cmdAuditQuery: '',
      cmdAuditProgramFilter: null,
      cmdAuditExpandedId: null
    },
    el: (id) => nodeMap.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    formatUsdMetricDisplay: (v) => `$${Number(v).toFixed(3)}`,
    createSvgEl: (tag, attrs = {}) => {
      const n = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      return n;
    },
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(auditSrc + '\nthis.__exports = { renderAuditWidgetsSection, AUDIT_WIDGET_CACHE };', sandbox);
  const { renderAuditWidgetsSection, AUDIT_WIDGET_CACHE } = sandbox.__exports;

  const tl = {
    sessionTokenTotals: { freshInputTokens: 12000, cacheReadTokens: 80000, outputTokens: 3200, thinkingTokens: 800 },
    sessionCostSummary: { hasAnyPriced: true, totalCostUSD: 0.42, unpricedCount: 0 },
    contextChangeEvents: [
      { type: 'compaction', stepIndex: 3, tokensSaved: 15000, summary: 'compact' },
      { type: 'prune', stepIndex: 5, deltaTokens: -4200, summary: 'prune' }
    ],
    fileActivitySummary: { uniqueFiles: 2 },
    fileActivities: [
      { path: 'src/a.js', basename: 'a.js', readCount: 2, writeCount: 1, addedLines: 10, removedLines: 2, totalCount: 3, operations: [] },
      { path: 'src/b.js', basename: 'b.js', readCount: 1, writeCount: 0, addedLines: 0, removedLines: 0, totalCount: 1, operations: [] }
    ],
    commandSummary: { totalCount: 2, failedCount: 0, slowCount: 0, backgroundCount: 0, topPrograms: [{ program: 'node', count: 2 }] },
    commandExecutions: [
      { id: 'cmd-1', program: 'node', command: 'node --test', status: 'ok', exitCode: 0, durationSec: 1.2 },
      { id: 'cmd-2', program: 'node', command: 'node cli.js status', status: 'ok', exitCode: 0, durationSec: 0.4 }
    ]
  };
  const breakdown = { items: [{ key: 'user', count: 4 }, { key: 'tools', count: 9 }] };

  renderAuditWidgetsSection(tl, breakdown, null);
  const firstEventRow = nodeMap.get('ctx-events-list').children[0];
  const firstFileRow = nodeMap.get('ctx-file-radar-list').children[0];
  const firstCmdRow = nodeMap.get('ctx-cmd-audit-list').children[0];
  nodeMap.get('ctx-file-radar-list').scrollTop = 95;
  const replaceCountsBefore = {
    kpi: nodeMap.get('ctx-kpi-link-pills').replaceChildrenCalls,
    tok: nodeMap.get('ctx-token-breakdown-list').replaceChildrenCalls,
    ev: nodeMap.get('ctx-events-list').replaceChildrenCalls,
    file: nodeMap.get('ctx-file-radar-list').replaceChildrenCalls,
    cmd: nodeMap.get('ctx-cmd-audit-list').replaceChildrenCalls
  };

  // 重复以相同数据刷新 4 次：全部 5 个子组件均零重建
  for (let i = 0; i < 4; i++) {
    renderAuditWidgetsSection(tl, breakdown, null);
  }
  assert.equal(nodeMap.get('ctx-kpi-link-pills').replaceChildrenCalls, replaceCountsBefore.kpi);
  assert.equal(nodeMap.get('ctx-token-breakdown-list').replaceChildrenCalls, replaceCountsBefore.tok);
  assert.equal(nodeMap.get('ctx-events-list').replaceChildrenCalls, replaceCountsBefore.ev);
  assert.equal(nodeMap.get('ctx-file-radar-list').replaceChildrenCalls, replaceCountsBefore.file);
  assert.equal(nodeMap.get('ctx-cmd-audit-list').replaceChildrenCalls, replaceCountsBefore.cmd);
  assert.strictEqual(nodeMap.get('ctx-events-list').children[0], firstEventRow);
  assert.strictEqual(nodeMap.get('ctx-file-radar-list').children[0], firstFileRow);
  assert.strictEqual(nodeMap.get('ctx-cmd-audit-list').children[0], firstCmdRow);
  assert.equal(nodeMap.get('ctx-file-radar-list').scrollTop, 95);
  assert.equal(AUDIT_WIDGET_CACHE.stats.kpiSkips, 4);
  assert.equal(AUDIT_WIDGET_CACHE.stats.radarSkips, 4);
  assert.equal(AUDIT_WIDGET_CACHE.stats.cmdSkips, 4);

  // 变更文件列表数据后立即重建且保留 scrollTop
  const tlNext = {
    ...tl,
    fileActivities: [
      ...tl.fileActivities,
      { path: 'src/c.js', basename: 'c.js', readCount: 1, writeCount: 2, addedLines: 20, removedLines: 1, totalCount: 3, operations: [] }
    ]
  };
  renderAuditWidgetsSection(tlNext, breakdown, null);
  assert.equal(nodeMap.get('ctx-file-radar-list').replaceChildrenCalls, replaceCountsBefore.file + 1);
  assert.equal(nodeMap.get('ctx-file-radar-list').children.length, 3);
  assert.equal(nodeMap.get('ctx-file-radar-list').scrollTop, 95);
});

test('3. daily-usage-compare: 昨日同刻 0 vs 50M / 50M vs 0 / 100 vs 50M 极值保护、零 NaN 与 GPU scaleY 动效及 reduced-motion 直切', () => {
  // 3.1 今日 50M vs 昨日 0
  const todayHuge = dailyCompare.computeVerticalBarMetrics(50_000_000, 0);
  assert.equal(todayHuge.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.maxPx, '50M 应顶格撑满最大高度');
  assert.equal(todayHuge.today.isMax, true);
  assert.equal(todayHuge.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx, '0 柱必须保持最小可见基准高度');
  assert.equal(todayHuge.yesterday.isZero, true);
  assert.equal(todayHuge.isExtremeGap, true);
  assert.equal(todayHuge.safeRatio, null, '分母为 0 时必须 0 除保护返回 null');
  assert.equal(todayHuge.safeDeltaPct, null, '分母为 0 时涨跌幅必须返回 null 绝不产生 Infinity/NaN');
  assert.ok(Number.isFinite(todayHuge.today.scaleY) && Number.isFinite(todayHuge.yesterday.scaleY));

  // 3.2 今日 0 vs 昨日 50M
  const yestHuge = dailyCompare.computeVerticalBarMetrics(0, 50_000_000);
  assert.equal(yestHuge.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.maxPx);
  assert.equal(yestHuge.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx);
  assert.equal(yestHuge.today.isZero, true);
  assert.equal(yestHuge.isExtremeGap, true);
  assert.equal(yestHuge.safeRatio, 0);
  assert.equal(yestHuge.safeDeltaPct, -100);

  // 3.3 极端非零悬殊：今日 100 vs 昨日 50M
  const tinyVsHuge = dailyCompare.computeVerticalBarMetrics(100, 50_000_000);
  assert.equal(tinyVsHuge.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.maxPx);
  assert.equal(tinyVsHuge.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.minNonZeroPx, '极小非零柱必须抬升至 minNonZeroPx 且高于真 0');
  assert.ok(tinyVsHuge.today.px > dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx);
  assert.equal(tinyVsHuge.today.extremeClipped, true);
  assert.equal(tinyVsHuge.isExtremeGap, true);

  // 3.4 双 0、缺失与非法极值（NaN / Infinity / 负数）全链路零 NaN
  const bothZero = dailyCompare.computeVerticalBarMetrics(0, 0);
  assert.equal(bothZero.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx);
  assert.equal(bothZero.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx);
  assert.equal(bothZero.safeRatio, null);

  const badInputs = dailyCompare.computeVerticalBarMetrics(NaN, Infinity);
  assert.equal(badInputs.today.missing, true);
  assert.equal(badInputs.yesterday.missing, true);
  assert.equal(badInputs.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.missingPx);
  assert.equal(badInputs.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.missingPx);
  assert.ok(!Number.isNaN(badInputs.today.scaleY) && !Number.isNaN(badInputs.yesterday.scaleY));

  // 3.5 buildDailyComparison 在 0 vs 50M 场景输出合法 chartMetrics 且零 NaN
  const nowMs = new Date(2026, 11, 19, 14, 0, 0).getTime();
  const cmp = dailyCompare.buildDailyComparison(
    dailyCompare.createEmptyState(),
    'acct_extreme',
    nowMs,
    {
      '2026-12-18': { input: 0, cache: 0, output: 0, total: 0 },
      '2026-12-19': { input: 5_000_000, cache: 44_000_000, output: 1_000_000, total: 50_000_000 }
    },
    {
      intradayBackfill: {
        yesterdayKey: '2026-12-18',
        hasHistoryBeforeToday: true,
        yesterdayTokenBuckets1m: {}
      }
    }
  );
  assert.equal(cmp.today.tokens, 50_000_000);
  assert.equal(cmp.yesterdaySameTime.tokens, 0);
  assert.equal(cmp.chartMetrics.tokens.today.px, dailyCompare.VERTICAL_BAR_DEFAULTS.maxPx);
  assert.equal(cmp.chartMetrics.tokens.yesterday.px, dailyCompare.VERTICAL_BAR_DEFAULTS.zeroPx);
  assert.equal(cmp.chartMetrics.tokens.safeRatio, null);

  // 3.6 GPU scaleY 动效与 prefers-reduced-motion 直切
  const { doc, win, flushRaf, getRafStats } = createWave3cDom({ withRaf: true, reducedMotion: false });
  const barEl = doc.createElement('div');
  const cancelAnim = dailyCompare.applyVerticalBarTransition(barEl, todayHuge.today, { window: win });
  assert.equal(barEl.style.height, '54px');
  assert.equal(barEl.style.transformOrigin, 'bottom center');
  assert.match(barEl.style.transform, /^scaleY\(0\./);
  assert.equal(barEl.style.willChange, 'transform');
  assert.equal(getRafStats().pending, 1);
  flushRaf();
  assert.equal(barEl.style.transform, 'scaleY(1)');
  assert.match(barEl.style.transition, /transform 180ms/);
  cancelAnim();

  const { doc: docRm, win: winRm } = createWave3cDom({ withRaf: true, reducedMotion: true });
  const barRm = docRm.createElement('div');
  dailyCompare.applyVerticalBarTransition(barRm, todayHuge.today, { window: winRm });
  assert.equal(barRm.style.transform, 'scaleY(1)', 'prefers-reduced-motion 必须直切终态');
  assert.equal(barRm.style.transition, 'none');
  assert.equal(barRm.style.willChange, 'auto');
});

test('4. hstrip-nav: rAF 合帧节流、整数几何脏检查零冗余属性写入及 dispose 卸载清理', () => {
  const { doc, win, attrWriteLog, flushRaf, getRafStats } = createWave3cDom({ withRaf: true });
  const parent = doc.createElement('div');
  const strip = doc.createElement('div');
  strip.scrollWidth = 900;
  strip.clientWidth = 240;
  strip.scrollLeft = 0;
  parent.appendChild(strip);
  doc.body.appendChild(parent);

  const handle = hstripNav.enhanceHorizontalStrip(strip, { showButtons: true, stepPx: 120, doc, win });
  // 消耗挂载后的初始校准 rAF
  flushRaf();
  assert.equal(strip.getAttribute('data-overflow-left'), null);
  assert.equal(strip.getAttribute('data-overflow-right'), 'true');

  // 连续派发 6 次微滚轮事件（每次 deltaY=20），应全部合并为 1 次 rAF 调度
  const rafBeforeWheel = getRafStats().scheduled;
  for (let i = 0; i < 6; i++) {
    let prevented = false;
    strip.dispatchEvent({
      type: 'wheel',
      deltaY: 20,
      deltaX: 0,
      ctrlKey: false,
      metaKey: false,
      preventDefault() { prevented = true; },
      stopPropagation() {}
    });
    assert.equal(prevented, true);
  }
  assert.equal(getRafStats().scheduled - rafBeforeWheel, 1, '同一帧内 6 次 wheel 微事件必须合并为 1 次 rAF');
  assert.equal(strip.scrollLeft, 0, 'rAF 执行前尚未触发同步布局写');
  flushRaf();
  assert.equal(strip.scrollLeft, 120, 'rAF 回调应一次性应用累加后的 120px 滚动偏移');
  assert.equal(strip.getAttribute('data-overflow-left'), 'true');
  assert.equal(strip.getAttribute('data-overflow-right'), 'true');

  // 在中间区域（left=true, right=true 不变）再滚 30px 或同坐标重触发 scroll，不得重复写入 data-overflow-* 属性
  const attrWritesBefore = attrWriteLog.length;
  strip.scrollLeft = 150;
  strip.dispatchEvent({ type: 'scroll' });
  strip.dispatchEvent({ type: 'scroll' });
  flushRaf();
  strip.dispatchEvent({ type: 'scroll' });
  flushRaf();
  assert.equal(attrWriteLog.length, attrWritesBefore, '溢出布尔状态未变时不得重复读写 data-overflow-* 属性');
  assert.ok(handle.getPerfStats().dirtySkips >= 1, '整数几何未变时应命中脏检查短路');

  // 在挂起 rAF 尚未执行时调用 dispose()：必须 cancelAnimationFrame 且不再响应后续事件
  strip.dispatchEvent({
    type: 'wheel',
    deltaY: 40,
    deltaX: 0,
    ctrlKey: false,
    metaKey: false,
    preventDefault() {},
    stopPropagation() {}
  });
  assert.equal(getRafStats().pending, 1, '应有 1 个挂起 rAF');
  const cancelBefore = getRafStats().cancelled;
  handle.dispose();
  assert.equal(getRafStats().cancelled, cancelBefore + 1, 'dispose 必须取消挂起的 rAF');
  assert.equal(getRafStats().pending, 0);
  assert.equal(strip.parentElement, parent, 'dispose 必须还原自动包裹的 box 容器');

  const scrollAfterDispose = strip.scrollLeft;
  strip.dispatchEvent({
    type: 'wheel',
    deltaY: 80,
    deltaX: 0,
    ctrlKey: false,
    metaKey: false,
    preventDefault() {},
    stopPropagation() {}
  });
  flushRaf();
  assert.equal(strip.scrollLeft, scrollAfterDispose, 'dispose 后不得再响应滚轮事件');
});

test('5. dropdown: 搜索防抖、上下方向键循环滚动居中、视口底边翻转与 Escape 焦点归位', async () => {
  const { doc, win } = createWave3cDom({ innerHeight: 500, innerWidth: 900 });
  const wrap = doc.createElement('div');
  wrap.id = 'test-dd-wrap';
  wrap.className = 'ag-dropdown-wrapper';
  const trigger = doc.createElement('button');
  trigger.id = 'test-dd-trigger';
  trigger.className = 'ag-dropdown-trigger';
  const label = doc.createElement('span');
  label.id = 'test-dd-label';
  const menu = doc.createElement('div');
  menu.id = 'test-dd-menu';
  menu.className = 'ag-dropdown-menu';
  menu.clientHeight = 160;
  menu.scrollHeight = 420;
  // 让 getBoundingClientRect 无真实高度以测试 offsetTop 居中回退，或直接赋予真实几何
  menu._rect = { top: 0, left: 0, right: 220, bottom: 0, width: 220, height: 0 };

  wrap.appendChild(trigger);
  trigger.appendChild(label);
  wrap.appendChild(menu);
  doc.body.appendChild(wrap);

  const elMap = new Map([
    ['test-dd-wrap', wrap],
    ['test-dd-trigger', trigger],
    ['test-dd-label', label],
    ['test-dd-menu', menu]
  ]);

  const dropdownSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/dropdown.js'), 'utf8');
  const fnSliceEnd = dropdownSrc.indexOf('const CURRENCY_DISPLAY_NAMES_CACHE');
  assert.ok(fnSliceEnd > 0, '应能提取 dropdown.js 核心控制器实现');
  const coreSlice = dropdownSrc.slice(0, fnSliceEnd);

  const sandbox = {
    document: doc,
    window: win,
    currentPanelLanguage: 'zh-CN',
    el: (id) => elMap.get(id) || null,
    addClass: (n, c) => n?.classList?.add(c),
    removeClass: (n, c) => n?.classList?.remove(c),
    hasClass: (n, c) => Boolean(n?.classList?.contains(c)),
    t: (k) => k,
    runWithUiHydration: (fn) => fn(),
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(coreSlice + '\nthis.__exports = { initDropdownController, closeAllDropdowns };', sandbox);
  const { initDropdownController } = sandbox.__exports;

  const optionsList = Array.from({ length: 12 }, (_, i) => ({
    value: `opt-${i}`,
    label: `Option ${String(i).padStart(2, '0')} ${i === 10 ? 'Apple' : 'Item'}`
  }));

  let selected = 'opt-0';
  let getOptionsCalls = 0;
  const ctrl = initDropdownController({
    wrapId: 'test-dd-wrap',
    triggerId: 'test-dd-trigger',
    labelId: 'test-dd-label',
    menuId: 'test-dd-menu',
    searchable: true,
    searchDebounceMs: 40,
    getOptions: () => {
      getOptionsCalls += 1;
      return optionsList;
    },
    getSelectedValue: () => selected,
    onSelect: (opt) => { selected = opt.value; }
  });

  // 5.1 视口底边空间不足自动向上翻转弹出（vh=500, trigger 位于 430~460，上方空间 422 > 下方空间 32）
  trigger._rect = { top: 430, bottom: 460, left: 40, right: 220, width: 180, height: 30 };
  ctrl.open();
  assert.equal(ctrl.isOpen(), true);
  assert.equal(wrap.classList.contains('open-up'), true, '底边空间不足时必须自动向上翻转 open-up');
  assert.equal(wrap.getAttribute('data-placement'), 'top');

  // 给渲染出的搜索栏与每个选项赋予模拟几何高度以验证居中滚动
  const assignOffsets = () => {
    const searchWrapEl = menu.querySelector('.ag-dropdown-search-wrap');
    if (searchWrapEl) {
      searchWrapEl.clientHeight = 36;
      searchWrapEl.offsetHeight = 36;
      searchWrapEl._rect = { top: 0, left: 0, right: 200, bottom: 36, width: 200, height: 36 };
    }
    const items = menu.querySelectorAll('.ag-dropdown-item');
    items.forEach((it, idx) => {
      it.offsetTop = 36 + idx * 32;
      it.offsetHeight = 32;
      it._rect = { top: 0, left: 0, right: 200, bottom: 0, width: 200, height: 0 };
    });
    return items;
  };
  let items = assignOffsets();
  assert.equal(items.length, 12);

  // 5.2 上下方向键循环 + 滚动居中 + aria-activedescendant
  // 未聚焦时按 ArrowUp 应直接循环至最后一项 (index=11)
  menu.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  items = menu.querySelectorAll('.ag-dropdown-item');
  assert.equal(items[11].classList.contains('is-keyboard-focus'), true, 'ArrowUp 应从顶部循环跳至最后一项');
  assert.equal(trigger.getAttribute('aria-activedescendant'), 'test-dd-menu-opt-11');
  assert.ok(menu.scrollTop > 180, `跳至第 11 项时 menu.scrollTop(${menu.scrollTop}) 应滚动居中/到底部可见`);

  // 再按 ArrowDown 应循环回到第 0 项
  menu.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(items[0].classList.contains('is-keyboard-focus'), true, '末项按 ArrowDown 应循环回第 0 项');
  assert.equal(trigger.getAttribute('aria-activedescendant'), 'test-dd-menu-opt-0');
  assert.equal(menu.scrollTop, 0, '回到第 0 项时 scrollTop 应回顶');

  // 连续按 ArrowDown 跳至第 6 项，检查居中滚动计算
  for (let k = 0; k < 6; k++) menu.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(items[6].classList.contains('is-keyboard-focus'), true);
  assert.ok(menu.scrollTop > 80 && menu.scrollTop < 220, `第 6 项居中滚动 scrollTop(${menu.scrollTop}) 应在可视中段`);

  // 5.3 搜索防抖：快速连打不会每次重建，按 Enter 会立即提交防抖过滤结果
  const searchInput = menu.querySelector('.ag-dropdown-search-input');
  assert.ok(searchInput);
  const callsBeforeTyping = getOptionsCalls;
  searchInput.value = 'a';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  searchInput.value = 'ap';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  searchInput.value = 'apple';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  assert.equal(getOptionsCalls, callsBeforeTyping, '防抖窗口内连续输入不得立即触发多次过滤重绘');

  await new Promise(r => setTimeout(r, 70));
  assert.equal(getOptionsCalls, callsBeforeTyping + 1, '防抖到期后应合并为仅执行 1 次过滤');
  assert.equal(menu.querySelectorAll('.ag-dropdown-item').length, 1);
  assert.equal(menu.querySelector('.ag-dropdown-item').getAttribute('data-value'), 'opt-10');

  // 5.4 Escape 关闭且焦点平滑归位（带 preventScroll: true）
  const focusCountBefore = trigger.focusCalls.length;
  searchInput.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.isOpen(), false, 'Escape 必须关闭菜单');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(trigger.getAttribute('aria-activedescendant'), null);
  assert.equal(trigger.focusCalls.length, focusCountBefore + 1, 'Escape 关闭后焦点必须平滑归位至触发器');
  assert.equal(trigger.focusCalls[trigger.focusCalls.length - 1].preventScroll, true);

  // 5.5 移回顶部再次展开应恢复向下弹出
  trigger._rect = { top: 40, bottom: 70, left: 40, right: 220, width: 180, height: 30 };
  ctrl.open();
  assert.equal(wrap.classList.contains('open-up'), false, '下方空间充足时应恢复向下弹出');
  assert.equal(wrap.getAttribute('data-placement'), 'bottom');
  ctrl.close();
});

test('6. 战区 W3-C 静态门禁：LF 换行、零禁用词、零 font-weight >= 600 与无刺眼亮紫色硬编码', () => {
  const files = [
    'src/renderer/requests-table.js',
    'src/renderer/audit-widgets.js',
    'src/renderer/daily-usage-compare.js',
    'src/renderer/dropdown.js',
    'src/renderer/hstrip-nav.js'
  ];
  for (const rel of files) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!raw.includes('\r\n'), `${rel} 必须保持 LF 换行`);
    assert.doesNotMatch(raw, /\u9a7e\u9a76\u8231|\u5168\u666f\u9a7e\u9a76\u8231|\u5723\u8bde/, `${rel} 不得包含禁用词`);
    assert.doesNotMatch(raw, /font-weight\s*:\s*(?:[6-9]\d\d|bold)\b/i, `${rel} 不得包含 font-weight >= 600 或 bold`);
    assert.doesNotMatch(raw, /#(?:a855f7|9333ea|c026d3|d946ef|7c3aed)\b/i, `${rel} 不得硬编码刺眼亮紫色`);
  }
});
