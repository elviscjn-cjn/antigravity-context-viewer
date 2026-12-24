'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const requestsTable = require('../src/renderer/requests-table.js');
const core = require('../lib/meter-core.js');

function createMockDom() {
  class MockClassList {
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

  class MockNode {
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
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 1200;
      this.shadowRoot = null;
      this.host = null;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this.classList.setFromString(v); }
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
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) { this.attrs.delete(k); }
    attachShadow() {
      const sh = new MockNode('#shadow-root', this.ownerDocument, 11);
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
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0 };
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
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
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
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() { this.ownerDocument.activeElement = this; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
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
    createElement(tag) { return new MockNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockNode(tag, doc, 1); },
    createDocumentFragment() { return new MockNode('#fragment', doc, 11); },
    getElementById(id) { return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.head = new MockNode('head', doc, 1);
  doc.body = new MockNode('body', doc, 1);
  return { doc, win: { navigator: { clipboard: { writeText: async () => {} } } } };
}

function makeSampleRecords() {
  const now = Date.now();
  return [
    {
      callId: 'call-1-new',
      cascadeId: 'sess-alpha-1111',
      sessionTitle: '重做个人详情页缓存记录表格',
      timestamp: now - 10_000,
      created_at: new Date(now - 10_000).toISOString(),
      dateSource: 'transcript',
      dateIsProvisional: false,
      source: 'desktop',
      requestedModel: 'Gemini 4 Neon High',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      effort: 'High',
      accountScopeKey: 'acct_a',
      accountEmail: 'demo.user@example.com',
      inputTokens: 8300,
      cacheReadTokens: 163100,
      cacheCreationInputTokens: 1200,
      outputTokens: 1300,
      thinkingTokens: 450,
      totalTokens: 172700,
      cacheReadPct: 95.2,
      ttftSec: 2.1,
      streamingSec: 19.9,
      durationSec: 22.0,
      status: 'final',
      outcomeStatus: 'success'
    },
    {
      callId: 'call-2-zero-cache',
      cascadeId: 'sess-beta-2222',
      sessionTitle: '长会话卡顿诊断',
      timestamp: now - 60_000,
      created_at: new Date(now - 60_000).toISOString(),
      dateSource: 'transcript',
      dateIsProvisional: false,
      source: 'cli',
      requestedModel: 'Claude Sonnet 4.6',
      model: 'gemini-4-neon',
      modelKey: 'gemini-4-neon',
      effort: 'Medium',
      accountScopeKey: 'acct_b',
      accountEmail: 'work999@example.com',
      inputTokens: 142500,
      cacheReadTokens: 0,
      outputTokens: 2800,
      totalTokens: 145300,
      cacheReadPct: 0,
      ttftSec: 5.0,
      streamingSec: 31.0,
      durationSec: 36.0,
      status: 'final',
      outcomeStatus: 'success'
    },
    {
      callId: 'call-3-fast-old',
      cascadeId: 'sess-gamma-3333',
      sessionTitle: '速度基准测试',
      timestamp: now - 180_000,
      created_at: new Date(now - 180_000).toISOString(),
      dateSource: 'provisional',
      dateIsProvisional: true,
      source: 'desktop',
      model: 'gemini-4-neon',
      modelKey: 'gemini-4-neon',
      accountScopeKey: null,
      inputTokens: 5000,
      cacheReadTokens: 5000,
      outputTokens: 900,
      totalTokens: 10900,
      cacheReadPct: 50,
      ttftSec: 1.0,
      streamingSec: 5.0,
      durationSec: 6.0,
      status: 'final',
      outcomeStatus: 'failed',
      error: 'RATE_LIMITED: upstream 429'
    },
    {
      callId: 'call-4-anomaly-speed',
      cascadeId: 'sess-delta-4444',
      sessionTitle: '超短耗时异常速度样本',
      timestamp: now - 120_000,
      created_at: new Date(now - 120_000).toISOString(),
      dateSource: 'transcript',
      dateIsProvisional: false,
      source: 'desktop',
      model: 'gemini-4-neon',
      modelKey: 'gemini-4-neon',
      accountScopeKey: 'acct_a',
      accountEmail: 'demo.user@example.com',
      inputTokens: 1000,
      cacheReadTokens: 1000,
      outputTokens: 800,
      totalTokens: 2800,
      cacheReadPct: 50,
      ttftSec: 0.01,
      streamingSec: 0.02,
      durationSec: 0.03,
      status: 'final',
      outcomeStatus: 'success'
    }
  ];
}

test('两个 createRequestsTable 实例状态完全互不影响', () => {
  const { doc, win } = createMockDom();
  const c1 = doc.createElement('div');
  const c2 = doc.createElement('div');
  doc.body.appendChild(c1);
  doc.body.appendChild(c2);

  const records = makeSampleRecords();
  const commonOpts = {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records,
    resolveUnifiedSpeed: (rec, opts) => core.computeUnifiedDisplaySpeed(rec, opts)
  };

  const t1 = requestsTable.createRequestsTable(c1, { ...commonOpts });
  const t2 = requestsTable.createRequestsTable(c2, { ...commonOpts });

  t1.setStatusFilter('error');
  t1.setSortBy('cost_desc');
  t1.shadow.querySelector('tr.rt-row').click();
  t1.shadow.querySelector('[data-rt-scroll="true"]').scrollTop = 180;
  t1.shadow.querySelector('[data-rt-scroll="true"]').dispatchEvent({ type: 'scroll' });

  assert.equal(t1.getState().statusFilter, 'error');
  assert.equal(t1.getState().sortBy, 'cost_desc');
  assert.equal(t1.getState().expandedCallId, 'call-3-fast-old');
  assert.equal(t1.getState().scrollTop, 180);

  assert.equal(t2.getState().statusFilter, 'all');
  assert.equal(t2.getState().sortBy, 'time_desc');
  assert.equal(t2.getState().expandedCallId, null);
  assert.equal(t2.getState().scrollTop, 0);
  assert.equal(t2.shadow.querySelectorAll('tr.rt-row').length, 4);

  t1.destroy();
  t2.destroy();
});

test('7 种排序下拉菜单在 Shadow Root 内弹出、切换生效且按钮文字同步更新', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const records = makeSampleRecords();
  const prices = { 'gemini-4-neon': { inputPerMillion: 2, cacheReadPerMillion: 0.2, outputPerMillion: 12 } };
  const calcCost = (rec) => {
    const p = prices[rec.modelKey];
    const costUSD = (rec.inputTokens * p.inputPerMillion + rec.cacheReadTokens * p.cacheReadPerMillion + rec.outputTokens * p.outputPerMillion) / 1e6;
    return { isPriced: true, costUSD, matchedTier: p };
  };

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records,
    calculateCost: calcCost,
    resolveUnifiedSpeed: (rec, opts) => core.computeUnifiedDisplaySpeed(rec, opts)
  });

  const trigger = t.shadow.querySelector('#btn-req-sort-trigger');
  const menu = t.shadow.querySelector('#req-sort-menu');
  assert.ok(trigger && menu, '排序下拉必须在当前实例 Shadow Root 内渲染');
  assert.equal(menu.hidden, true);
  trigger.click();
  assert.equal(menu.hidden, false, '点击触发器后菜单应展开');

  const optionBtns = menu.querySelectorAll('[data-req-sort]');
  assert.equal(optionBtns.length, 7, '必须提供 7 个排序选项');

  const getRowKeys = () => t.shadow.querySelectorAll('tr.rt-row').map(r => r.getAttribute('data-rt-row-key'));

  assert.deepEqual(getRowKeys(), ['call-1-new', 'call-2-zero-cache', 'call-4-anomaly-speed', 'call-3-fast-old']);

  menu.querySelector('[data-req-sort="time_asc"]').click();
  assert.equal(menu.hidden, true);
  assert.match(trigger.querySelector('.ag-req-sort-label').textContent, /最早优先/);
  assert.deepEqual(getRowKeys(), ['call-3-fast-old', 'call-4-anomaly-speed', 'call-2-zero-cache', 'call-1-new']);

  trigger.click();
  menu.querySelector('[data-req-sort="tokens_desc"]').click();
  assert.match(trigger.querySelector('.ag-req-sort-label').textContent, /Token/);
  assert.equal(getRowKeys()[0], 'call-1-new');

  trigger.click();
  menu.querySelector('[data-req-sort="cost_desc"]').click();
  assert.match(trigger.querySelector('.ag-req-sort-label').textContent, /费用/);
  assert.equal(getRowKeys()[0], 'call-2-zero-cache');

  trigger.click();
  menu.querySelector('[data-req-sort="duration_desc"]').click();
  assert.equal(getRowKeys()[0], 'call-2-zero-cache');

  trigger.click();
  menu.querySelector('[data-req-sort="speed_desc"]').click();
  assert.equal(getRowKeys()[0], 'call-3-fast-old');
  assert.equal(getRowKeys()[getRowKeys().length - 1], 'call-4-anomaly-speed');

  trigger.click();
  menu.querySelector('[data-req-sort="cache_hit_asc"]').click();
  assert.match(trigger.querySelector('.ag-req-sort-label').textContent, /缓存命中/);
  assert.equal(getRowKeys()[0], 'call-2-zero-cache');
  assert.equal(t.shadow.querySelector('tr.rt-row').classList.contains('is-cache-zero'), true);

  t.destroy();
});

test('按宽度依次隐藏列（账号 -> 会话 -> 输出 -> 费用），展开详情保留全部信息并支持 Esc 收起', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);
  const openedSessions = [];

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1100,
    getRecords: () => makeSampleRecords(),
    resolveUnifiedSpeed: (rec, opts) => core.computeUnifiedDisplaySpeed(rec, opts),
    onOpenSession: (s) => openedSessions.push(s)
  });

  assert.deepEqual(t.setWidth(1100), []);
  assert.equal(t.root.getAttribute('data-hide-account'), null);

  assert.deepEqual(t.setWidth(1000), ['account']);
  assert.equal(t.root.getAttribute('data-hide-account'), '1');
  assert.equal(t.root.getAttribute('data-hide-session'), null);

  assert.deepEqual(t.setWidth(900), ['account', 'session']);
  assert.equal(t.root.getAttribute('data-hide-session'), '1');
  assert.equal(t.root.getAttribute('data-hide-output'), null);

  assert.deepEqual(t.setWidth(780), ['account', 'session', 'output']);

  assert.deepEqual(t.setWidth(700), ['account', 'session', 'output', 'cost']);
  assert.equal(t.root.getAttribute('data-hide-cost'), '1');

  const firstRow = t.shadow.querySelector('tr.rt-row');
  firstRow.click();
  let detailRow = t.shadow.querySelector('tr.rt-detail-row');
  assert.ok(detailRow, '点击行应展开详情');
  const detailText = detailRow.textContent;
  assert.match(detailText, /call-1-new/);
  assert.match(detailText, /dem\*\*\*ser/);
  assert.match(detailText, /重做个人详情页缓存记录表格/);
  assert.match(detailText, /缓存写入/);
  assert.match(detailText, /1,200/);
  assert.match(detailText, /思考/);
  assert.match(detailText, /450/);
  assert.match(detailText, /跳到这个会话/);

  detailRow.querySelector('[data-rt-jump-session]').click();
  assert.equal(openedSessions.length, 1);
  assert.equal(openedSessions[0].cascadeId, 'sess-alpha-1111');

  const secondRow = t.shadow.querySelectorAll('tr.rt-row')[1];
  secondRow.click();
  assert.equal(t.shadow.querySelectorAll('tr.rt-detail-row').length, 1);
  assert.equal(t.getState().expandedCallId, 'call-2-zero-cache');

  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(t.shadow.querySelectorAll('tr.rt-detail-row').length, 0);
  assert.equal(t.getState().expandedCallId, null);

  t.destroy();
});

test('定时刷新保留排序、筛选、展开行、滚动位置，且新记录顶部增量插入', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  let records = makeSampleRecords();
  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records,
    resolveUnifiedSpeed: (rec, opts) => core.computeUnifiedDisplaySpeed(rec, opts)
  });

  const initialRow2 = t.shadow.querySelectorAll('tr.rt-row')[1];
  initialRow2.click();
  const existingRow1 = t.shadow.querySelectorAll('tr.rt-row')[0];
  const scrollWrap = t.shadow.querySelector('[data-rt-scroll="true"]');
  scrollWrap.scrollTop = 140;
  scrollWrap.dispatchEvent({ type: 'scroll' });

  const oldExpandedKey = t.getState().expandedCallId;
  assert.equal(oldExpandedKey, 'call-2-zero-cache');

  const newRec = {
    callId: 'call-0-brand-new',
    cascadeId: 'sess-alpha-1111',
    sessionTitle: '最新到达请求',
    timestamp: Date.now() + 5000,
    created_at: new Date(Date.now() + 5000).toISOString(),
    dateSource: 'transcript',
    dateIsProvisional: false,
    source: 'desktop',
    model: 'gemini-4-neon',
    modelKey: 'gemini-4-neon',
    inputTokens: 1200,
    cacheReadTokens: 9000,
    outputTokens: 300,
    durationSec: 5.0,
    ttftSec: 1.0,
    status: 'final',
    outcomeStatus: 'success'
  };
  records = [newRec, ...records];
  t.update();

  const rowsAfter = t.shadow.querySelectorAll('tr.rt-row');
  assert.equal(rowsAfter.length, 5);
  assert.equal(rowsAfter[0].getAttribute('data-rt-row-key'), 'call-0-brand-new', '新数据应插到顶部');
  assert.ok(rowsAfter[1] === existingRow1, '原有 DOM 行节点应原位保留而不销毁重建');
  assert.equal(t.getState().expandedCallId, oldExpandedKey, '展开行状态必须保留');
  assert.equal(scrollWrap.scrollTop, 140, '滚动位置必须保留');

  t.destroy();
});

test('同步价格后费用列与汇总条立即按新价格重算，刷新与同步按钮反馈完整', async () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  let unitMult = 1;
  let catalogVer = { updatedAt: '2026-12-01T10:00:00Z', sources: ['builtin'], modelCount: 10 };
  let records = makeSampleRecords().slice(0, 1);

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records,
    getPricingCatalog: () => catalogVer,
    calculateCost: (rec) => {
      const inpU = 2 * unitMult;
      const cacheU = 0.2 * unitMult;
      const outU = 12 * unitMult;
      const costUSD = (rec.inputTokens * inpU + rec.cacheReadTokens * cacheU + rec.outputTokens * outU) / 1e6;
      return {
        isPriced: true,
        costUSD,
        matchedTier: { inputPerMillion: inpU, cacheReadPerMillion: cacheU, outputPerMillion: outU }
      };
    },
    onSyncPricing: async () => {
      unitMult = 2;
      catalogVer = { updatedAt: '2026-12-01T12:30:00Z', sources: ['models.dev', 'LiteLLM'], modelCount: 42 };
      return { ok: true, modelCount: 42 };
    },
    onRefresh: async () => ({ ok: true })
  });

  const getFirstCostText = () => t.shadow.querySelector('tr.rt-row td[data-col="cost"]').textContent;
  const beforeCost = getFirstCostText();
  assert.equal(beforeCost, '$0.065');

  const syncBtn = t.shadow.querySelector('[data-rt-action="sync-pricing"]');
  const syncPromise = t.triggerSyncPricing();
  assert.equal(syncBtn.disabled, true);
  assert.equal(syncBtn.textContent, '同步中…');
  await syncPromise;

  assert.equal(syncBtn.disabled, false);
  assert.equal(syncBtn.textContent, '同步价格');
  const afterCost = getFirstCostText();
  assert.equal(afterCost, '$0.130');
  assert.match(t.shadow.querySelector('[data-rt-toast="true"]').textContent, /价格已同步 · 更新了 42 个模型/);
  assert.match(t.shadow.querySelector('[data-rt-pricing-footer="true"]').textContent, /models\.dev \+ LiteLLM/);

  await t.triggerRefresh();
  assert.match(t.shadow.querySelector('[data-rt-toast="true"]').textContent, /已经是最新/);

  records = [...records, makeSampleRecords()[1]];
  const t2 = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records,
    onRefresh: async () => {
      records = [...records, makeSampleRecords()[2]];
      return { ok: true };
    }
  });
  await t2.triggerRefresh();
  assert.match(t2.shadow.querySelector('[data-rt-toast="true"]').textContent, /已刷新 · 新增 1 条/);

  t.destroy();
  t2.destroy();
});

test('时间格式化（非今日 MM-DD HH:MM、provisional 加 ≈ 提示）、账号不显示本地会话、来源/账号筛选与分页上限 300', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const today = new Date('2026-12-01T15:00:00+08:00');
  const yesterday = new Date('2026-11-30T09:05:12+08:00').getTime();
  const tOld = requestsTable.formatTableTime({ timestamp: yesterday, dateSource: 'transcript', dateIsProvisional: false }, today);
  assert.equal(tOld.text, '11-30 09:05');

  const todayRecTs = new Date('2026-12-01T14:20:30+08:00').getTime();
  const tProv = requestsTable.formatTableTime({ timestamp: todayRecTs, dateSource: 'provisional', dateIsProvisional: true }, today);
  assert.equal(tProv.text, '≈14:20:30');
  assert.match(tProv.tooltip, /未获取到原始请求时间/);

  const bigList = Array.from({ length: 320 }, (_, i) => ({
    callId: `c-${i}`,
    cascadeId: `s-${i % 5}`,
    timestamp: Date.now() - i * 1000,
    source: i % 3 === 0 ? 'cli' : 'desktop',
    modelKey: 'gemini-4-neon',
    accountScopeKey: i % 2 === 0 ? 'acct_a' : null,
    accountEmail: i % 2 === 0 ? 'demo.user@example.com' : '',
    inputTokens: 1000,
    cacheReadTokens: 2000,
    outputTokens: 100,
    durationSec: 3,
    status: 'final'
  }));

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => bigList
  });

  assert.equal(t.shadow.querySelectorAll('tr.rt-row').length, 100);
  assert.equal(t.shadow.querySelector('[data-rt-pager="true"]').textContent, '显示 1-100 / 共 320 条（最多加载前 300 条）');
  assert.equal(t.getState().totalFilteredCount, 320);
  const acctText = t.shadow.querySelectorAll('tr.rt-row')[1].querySelector('td[data-col="account"]').textContent;
  assert.equal(acctText, '—');
  assert.doesNotMatch(t.shadow.textContent, /本地会话/);

  t.loadNextPage();
  assert.equal(t.shadow.querySelectorAll('tr.rt-row').length, 200);
  assert.equal(t.shadow.querySelector('[data-rt-pager="true"]').textContent, '显示 1-200 / 共 320 条（最多加载前 300 条）');
  t.loadNextPage();
  assert.equal(t.shadow.querySelectorAll('tr.rt-row').length, 300);
  assert.equal(t.shadow.querySelector('[data-rt-pager="true"]').textContent, '显示 1-300 / 共 320 条（最多加载前 300 条）');

  t.setScope({ source: 'cli', accountScope: 'all' });
  assert.equal(t.getState().sourceFilter, 'cli');
  assert.ok(t.getState().totalFilteredCount > 0 && t.getState().totalFilteredCount < 150);

  t.setScope({ source: 'all', accountScope: 'acct_a' });
  assert.equal(t.getState().accountScope, 'acct_a');
  assert.equal(t.getState().totalFilteredCount, 160);
  assert.equal(t.shadow.querySelector('[data-rt-pager="true"]').textContent, '显示 1-100 / 共 160 条');

  t.destroy();
});

test('超过 300 条匹配记录时汇总栏按全量筛选结果统计、跨排序模式保持不变，页脚标注展示上限', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const now = Date.now();
  const records = Array.from({ length: 450 }, (_, i) => ({
    callId: `cap-${i}`,
    cascadeId: `sess-${i % 10}`,
    timestamp: now - i * 1000,
    source: 'desktop',
    modelKey: 'gemini-4-neon',
    inputTokens: 500,
    cacheReadTokens: 800,
    outputTokens: 200,
    durationSec: 1 + (i % 7),
    ttftSec: 0.4,
    status: 'final',
    outcomeStatus: 'success'
  }));

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    lang: 'en',
    getRecords: () => records,
    calculateCost: () => ({
      isPriced: true,
      costUSD: 0.1,
      matchedTier: { inputPerMillion: 2, cacheReadPerMillion: 0.2, outputPerMillion: 12 }
    })
  });

  const summaryEl = t.shadow.querySelector('[data-rt-summary="true"]');
  const pagerEl = t.shadow.querySelector('[data-rt-pager="true"]');

  assert.equal(t.shadow.querySelectorAll('tr.rt-row').length, 100);
  assert.equal(t.getState().totalFilteredCount, 450);
  assert.match(summaryEl.textContent, /450 requests/);
  assert.match(summaryEl.textContent, /Total tokens 675\.0K/);
  assert.match(summaryEl.textContent, /Total cost \$45\.000/);
  assert.equal(pagerEl.textContent, 'Showing 1-100 of 450 (top 300 rows loaded)');

  const baselineSummary = summaryEl.textContent;
  for (const mode of ['time_asc', 'tokens_desc', 'cost_desc', 'duration_desc', 'cache_hit_asc', 'time_desc']) {
    t.setSortBy(mode);
    assert.equal(summaryEl.textContent, baselineSummary, `sortBy=${mode} should preserve full filtered summary`);
  }

  t.setLang('zh-CN');
  assert.match(summaryEl.textContent, /450 条请求/);
  assert.match(summaryEl.textContent, /总 Token 675\.0K/);
  assert.match(summaryEl.textContent, /总费用 \$45\.000/);
  assert.equal(pagerEl.textContent, '显示 1-100 / 共 450 条（最多加载前 300 条）');

  t.loadNextPage();
  t.loadNextPage();
  t.loadNextPage();
  assert.equal(t.shadow.querySelectorAll('tr.rt-row').length, 300, 'DOM 展示仍保持 300 行上限');
  assert.equal(pagerEl.textContent, '显示 1-300 / 共 450 条（最多加载前 300 条）');

  t.destroy();
});

test('异构记录跨排序模式与未定价记录汇总守恒，且未超上限或空结果保持原有页脚文案', () => {
  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const now = Date.now();
  const mixedRecords = Array.from({ length: 350 }, (_, i) => ({
    callId: `mix-${i}`,
    cascadeId: `sess-${i % 5}`,
    timestamp: now - i * 1000,
    source: 'desktop',
    modelKey: i % 5 === 0 ? 'unknown-unpriced-model' : 'gemini-4-neon',
    inputTokens: 100 + (i % 10) * 50,
    cacheReadTokens: (i % 4) * 200,
    outputTokens: 50 + (i % 5) * 20,
    durationSec: 2 + (i % 9),
    ttftSec: 0.5,
    status: 'final',
    outcomeStatus: 'success'
  }));

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    lang: 'en',
    getRecords: () => mixedRecords,
    calculateCost: (rec) => {
      if (rec.modelKey === 'unknown-unpriced-model') {
        return { isPriced: false, costUSD: null, matchedTier: null };
      }
      return {
        isPriced: true,
        costUSD: (rec.inputTokens + rec.outputTokens) * 0.0001,
        matchedTier: { inputPerMillion: 2, cacheReadPerMillion: 0.2, outputPerMillion: 12 }
      };
    }
  });

  const summaryEl = t.shadow.querySelector('[data-rt-summary="true"]');
  const pagerEl = t.shadow.querySelector('[data-rt-pager="true"]');
  const initialSummary = summaryEl.textContent;
  assert.match(initialSummary, /350 requests/);
  assert.equal(pagerEl.textContent, 'Showing 1-100 of 350 (top 300 rows loaded)');

  for (const mode of ['time_asc', 'tokens_desc', 'cost_desc', 'duration_desc', 'cache_hit_asc']) {
    t.setSortBy(mode);
    assert.equal(summaryEl.textContent, initialSummary, `heterogeneous sortBy=${mode} should not alter summary`);
  }

  // Filter to error -> 0 matches -> pagerEmpty unchanged
  t.setStatusFilter('error');
  assert.equal(pagerEl.textContent, 'Showing 0 of 0');
  assert.match(summaryEl.textContent, /0 requests/);

  t.destroy();
});
