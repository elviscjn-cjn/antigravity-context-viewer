'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require('../lib/meter-core.js');
const budgetEngine = require('../src/renderer/context-budget-engine.js');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const requestsTable = require('../src/renderer/requests-table.js');
const communityLounge = require('../src/renderer/community-lounge.js');

const COLLAB_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
const INSPECTOR_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');

function createMockDom(opts = {}) {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...cls) {
      for (const c of cls) if (c) this.set.add(c);
      this.sync();
    }
    remove(...cls) {
      for (const c of cls) this.set.delete(c);
      this.sync();
    }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) {
      return this.set.has(c);
    }
    sync() {
      this.el._className = Array.from(this.set).join(' ');
    }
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
      this.listenerRecords = [];
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      };
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 1200;
      this.shadowRoot = null;
      this.host = null;
      this._customRect = null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this.classList.setFromString(v); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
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
      if (this._customRect) return this._customRect;
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight };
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
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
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
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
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
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    focus() {
      this.ownerDocument.activeElement = this;
      const root = this.getRootNode();
      if (root && root.nodeType === 11) root.activeElement = this;
    }
    addEventListener(type, fn, options) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      this.listenerRecords.push({ type, fn, options });
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        button: ev.button ?? 0,
        pointerId: ev.pointerId ?? 1,
        clientX: ev.clientX ?? 0,
        clientY: ev.clientY ?? 0,
        detail: ev.detail ?? 1,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || this,
        stopped: false,
        immediateStopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.stopped = true; this.immediateStopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) {
            p.push(cur);
            cur = cur.parentNode || cur.host || null;
          }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) {
          fn(event);
          if (event.immediateStopped) break;
        }
        cur = cur.parentNode;
      }
      return event;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this, detail: 1 });
    }
    matches(selector) {
      return String(selector).split(',').map((s) => s.trim()).some((sel) => matchSingle(this, sel));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.nodeType === 1 && ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        while (cur && (cur.nodeType !== 1 || !matchSimple(cur, parts[i]))) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  function matchSimple(el, sel) {
    let rem = sel;
    const notRe = /:not\(([^)]+)\)/g;
    let nm;
    while ((nm = notRe.exec(sel)) !== null) {
      if (matchSimple(el, nm[1])) return false;
      rem = rem.replace(nm[0], '');
    }
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    const baseSel = rem;
    while ((m = attrRe.exec(baseSel)) !== null) {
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

  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); },
    clear() { storageMap.clear(); }
  };

  const docListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    localStorage,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: opts.enableRaf ? ((fn) => {
      const id = ++rafSeq;
      rafQueue.set(id, fn);
      return id;
    }) : undefined,
    cancelAnimationFrame: opts.enableRaf ? ((id) => {
      rafQueue.delete(id);
    }) : undefined,
    flushRaf() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, fn] of entries) fn();
    }
  };

  const doc = {
    nodeType: 9,
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    defaultView: win,
    head: null,
    body: null,
    documentElement: null,
    _pointTarget: null,
    createElement(tag) { return new MockNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockNode(tag, doc, 1); },
    createTextNode(txt) {
      const n = new MockNode('#text', doc, 3);
      n._textContent = String(txt || '');
      return n;
    },
    createDocumentFragment() { return new MockNode('#fragment', doc, 11); },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    elementFromPoint() { return doc._pointTarget; },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      docListeners.get(t)?.delete(fn);
    },
    listenerCount(t) {
      return docListeners.get(t)?.size || 0;
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        target: ev.target || doc.body,
        stopped: false,
        immediateStopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.stopped = true; this.immediateStopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) {
            p.push(cur);
            cur = cur.parentNode || cur.host || null;
          }
          return p;
        }
      };
      for (const fn of Array.from(docListeners.get(event.type) || [])) {
        fn(event);
        if (event.immediateStopped) break;
      }
      return event;
    }
  };
  doc.documentElement = new MockNode('html', doc, 1);
  doc.head = new MockNode('head', doc, 1);
  doc.body = new MockNode('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, win, localStorage };
}

function loadScriptInVm(src, filename, extras = {}) {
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
    setInterval,
    clearInterval,
    ...core,
    ...extras
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename });
  return ctx;
}

test('Swarm 协作子页与驾驶舱：回执行与事件行移除默认首项死锁、二次点击取消选中及筛选回退 all', () => {
  const { doc, win, localStorage } = createMockDom();
  const state = { collabSelectedAgent: null, collabSelectedReceiptId: null };
  const byId = new Map();
  const makeEl = (id) => {
    const n = doc.createElement('div');
    n.id = id;
    doc.body.appendChild(n);
    byId.set(id, n);
    return n;
  };
  for (const id of [
    'ctx-collab-count-pill',
    'ctx-collab-summary-strip',
    'ctx-collab-empty',
    'ctx-collab-workspace',
    'ctx-collab-topology-list',
    'ctx-collab-swimlane',
    'ctx-collab-tasks',
    'ctx-collab-receipt-stream',
    'ctx-collab-receipt-detail'
  ]) makeEl(id);

  const ctx = loadScriptInVm(COLLAB_SRC, 'agent-collab-hub.js', {
    window: win,
    document: doc,
    localStorage,
    state,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    COLLAB_STATUS_COLORS: { running: '#2F7A40', completed: '#5B8DEF' },
    jumpToStepOrTurn: () => {}
  });

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const sampleData = {
    agentCollabHub: {
      mainAgent: { modelLabel: 'Gemini Helium', status: 'running', totalTokens: 5000, inputTokens: 2000, cacheReadTokens: 2000, outputTokens: 1000, callCount: 2 },
      subagents: [
        { id: 'sub-1', childCid: 'cid-1', role: 'research', modelLabel: 'Gemini 4 Neon', status: 'completed', totalTokens: 3000, inputTokens: 1500, cacheReadTokens: 1000, outputTokens: 500, callCount: 1 }
      ],
      delegatedTasks: [
        { id: 'tk-1', agentId: 'sub-1', role: 'research', type: 'scan', status: 'in_progress', summary: 'Scan docs' },
        { id: 'tk-2', agentId: 'sub-1', role: 'research', type: 'verify', status: 'completed', summary: 'Done' }
      ],
      interactionReceipts: [
        { id: 'rc-1', stepIndex: 1, kind: 'delegate', fromAgent: 'main', toAgent: 'research', summary: 'First', detail: 'Detail A' },
        { id: 'rc-2', stepIndex: 2, kind: 'report', fromAgent: 'research', toAgent: 'main', summary: 'Second', detail: 'Detail B' }
      ],
      collaborationTimeline: [
        { stepIndex: 1, kind: 'delegate', role: 'research', agentId: 'sub-1', detail: 'Delegate task' }
      ]
    }
  };

  const ctrl = ctx.renderAgentCollabInto(host, sampleData, { lang: 'zh-CN' });

  const rootChip = host.querySelector('[data-om-graph-node="main"]');
  assert.equal(rootChip.getAttribute('aria-pressed'), 'false');
  rootChip.click();
  assert.equal(host.querySelector('[data-om-graph-node="main"]').getAttribute('aria-pressed'), 'true');
  host.querySelector('[data-om-graph-node="main"]').click();
  assert.equal(host.querySelector('[data-om-graph-node="main"]').getAttribute('aria-pressed'), 'false');

  const taskRunPill = host.querySelector('[data-om-task-filter="in_progress"]');
  taskRunPill.click();
  assert.equal(ctrl.getState().taskFilter, 'in_progress');
  host.querySelector('[data-om-task-filter="in_progress"]').click();
  assert.equal(ctrl.getState().taskFilter, 'all');

  const evDelPill = host.querySelector('[data-om-event-filter="delegate"]');
  evDelPill.click();
  assert.equal(ctrl.getState().eventFilter, 'delegate');
  host.querySelector('[data-om-event-filter="delegate"]').click();
  assert.equal(ctrl.getState().eventFilter, 'all');

  const evDetail = host.querySelector('[data-om-collab-event-detail="true"]');
  assert.equal(ctrl.getState().selectedEventId, null);
  assert.match(evDetail.textContent, /选择左侧事件节点/);
  const firstEvRow = host.querySelector('[data-om-collab-event-row="rc-1"]');
  assert.equal(firstEvRow.getAttribute('aria-selected'), 'false');

  firstEvRow.click();
  assert.equal(ctrl.getState().selectedEventId, 'rc-1');
  assert.equal(host.querySelector('[data-om-collab-event-row="rc-1"]').getAttribute('aria-selected'), 'true');
  assert.match(host.querySelector('[data-om-collab-event-detail="true"]').textContent, /Detail A/);

  host.querySelector('[data-om-collab-event-row="rc-1"]').click();
  assert.equal(ctrl.getState().selectedEventId, null);
  assert.equal(host.querySelector('[data-om-collab-event-row="rc-1"]').getAttribute('aria-selected'), 'false');
  assert.match(host.querySelector('[data-om-collab-event-detail="true"]').textContent, /选择左侧事件节点/);

  host.querySelector('[data-om-collab-event-row="rc-1"]').dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(ctrl.getState().selectedEventId, 'rc-1');
  host.querySelector('[data-om-collab-event-row="rc-1"]').dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(ctrl.getState().selectedEventId, null);

  ctx.renderAgentCollabHubWidget(sampleData);
  const receiptDetail = byId.get('ctx-collab-receipt-detail');
  assert.equal(state.collabSelectedReceiptId, null);
  assert.match(receiptDetail.textContent, /session\.collab\.receiptDetailEmpty/);

  const firstRc = byId.get('ctx-collab-receipt-stream').querySelector('[data-receipt-id="rc-1"]');
  assert.equal(firstRc.getAttribute('aria-selected'), 'false');
  firstRc.click();
  assert.equal(state.collabSelectedReceiptId, 'rc-1');
  assert.equal(byId.get('ctx-collab-receipt-stream').querySelector('[data-receipt-id="rc-1"]').getAttribute('aria-selected'), 'true');
  assert.match(byId.get('ctx-collab-receipt-detail').textContent, /Detail A/);

  byId.get('ctx-collab-receipt-stream').querySelector('[data-receipt-id="rc-1"]').dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(state.collabSelectedReceiptId, null);
  assert.equal(byId.get('ctx-collab-receipt-stream').querySelector('[data-receipt-id="rc-1"]').getAttribute('aria-selected'), 'false');
  assert.match(byId.get('ctx-collab-receipt-detail').textContent, /session\.collab\.receiptDetailEmpty/);

  const nodeCard = byId.get('ctx-collab-topology-list').querySelector('.ctx-collab-node-card');
  assert.equal(nodeCard.getAttribute('tabindex'), '0');
  assert.equal(nodeCard.getAttribute('aria-pressed'), 'false');
  nodeCard.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(state.collabSelectedAgent, 'main');
  byId.get('ctx-collab-topology-list').querySelector('.ctx-collab-node-card').dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(state.collabSelectedAgent, null);

  ctrl.cleanup();
});

test('社区讨论页：二次点击话题卡片/弹幕气泡收起详情显示引导空态，开关禁用时保持选中，顶部频道胶囊二次点击退回 all', async () => {
  const { doc, win, localStorage } = createMockDom();
  const now = Date.now();
  const sampleThreads = [
    {
      number: 161,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      title: 'General Discussion Hall',
      body: 'Pinned topic body',
      author: 'elviscjn-cjn',
      authorAssociation: 'OWNER',
      commentsCount: 1,
      reactionsCount: 3,
      createdMs: now - 100000,
      updatedMs: now - 5000,
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161',
      isPinned: true
    },
    {
      number: 463,
      kind: 'pr',
      state: 'open',
      rawState: 'open',
      title: 'Fix toggle dismiss behavior',
      body: 'PR body',
      author: 'contrib',
      commentsCount: 0,
      reactionsCount: 1,
      createdMs: now - 50000,
      updatedMs: now - 2000,
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/463'
    }
  ];

  const ctrl = communityLounge.createCommunityLoungeController({
    document: doc,
    window: win,
    getLang: () => 'zh-CN',
    fetchLoungeFeed: async (req) => {
      if (req?.mode === 'thread') {
        const th = sampleThreads.find((x) => x.number === Number(req.number)) || sampleThreads[0];
        return {
          ok: true,
          thread: th,
          comments: [{ id: 'c1', commentId: 1, threadNumber: th.number, author: 'alice', body: 'Hello', createdMs: now - 1000, htmlUrl: th.htmlUrl }],
          totalComments: 1,
          syncedAt: now
        };
      }
      return {
        ok: true,
        threads: sampleThreads,
        recentComments: [{ id: 'c1', commentId: 1, threadNumber: 161, author: 'alice', body: 'Ticker msg', createdMs: now - 1000, htmlUrl: sampleThreads[0].htmlUrl }],
        openIssuesCount: 1,
        openPrsCount: 1,
        syncedAt: now
      };
    }
  });

  ctrl.openFullPage();
  await ctrl.syncHubIndex({ force: true });

  const pageEl = doc.getElementById('ag-community-lounge-page');
  assert.ok(pageEl);

  const card161 = pageEl.querySelector('.ag-cl-thread-card[data-thread-number="161"]');
  assert.ok(card161);
  assert.equal(card161.classList.contains('is-selected'), true);
  assert.equal(card161.getAttribute('aria-pressed'), 'true');

  card161.click();
  assert.equal(ctrl.getState().activeThreadNumber, null);
  const card161After = pageEl.querySelector('.ag-cl-thread-card[data-thread-number="161"]');
  assert.equal(card161After.classList.contains('is-selected'), false);
  assert.equal(card161After.getAttribute('aria-pressed'), 'false');
  assert.ok(pageEl.querySelector('[data-testid="ag-cl-right-empty-selection"]'));

  card161After.click();
  assert.equal(ctrl.getState().activeThreadNumber, 161);
  assert.equal(pageEl.querySelector('[data-testid="ag-cl-right-empty-selection"]'), null);

  const bubble161 = pageEl.querySelector('.ag-cl-b-bubble[data-bubble-thread="161"]');
  assert.ok(bubble161);
  bubble161.click();
  assert.equal(ctrl.getState().activeThreadNumber, null);

  ctrl.selectThread(161, { force: true });
  assert.equal(ctrl.getState().activeThreadNumber, 161);
  ctrl.selectThread(161, { force: true });
  assert.equal(ctrl.getState().activeThreadNumber, 161);

  localStorage.setItem('ag_second_click_toggle_dismiss_enabled', 'false');
  pageEl.querySelector('.ag-cl-thread-card[data-thread-number="161"]').click();
  assert.equal(ctrl.getState().activeThreadNumber, 161);
  localStorage.removeItem('ag_second_click_toggle_dismiss_enabled');

  const prTab = pageEl.querySelector('[data-filter-tab="prs"]');
  prTab.click();
  assert.equal(ctrl.getState().filterTab, 'prs');
  prTab.click();
  assert.equal(ctrl.getState().filterTab, 'all');

  ctrl.destroy();
});

test('上下文检查器：Toggle、R13-09 轮聚合 cacheWrite 与色段、失联定时器自毁、无嵌套 button、blur 复位 IME 与剪贴板 Promise', async () => {
  const { doc, win, localStorage } = createMockDom();
  const intervals = [];
  let intervalSeq = 0;
  const fakeSetInterval = (fn, ms) => {
    const id = ++intervalSeq;
    intervals.push({ id, fn, ms, cleared: false });
    return id;
  };
  const fakeClearInterval = (id) => {
    const rec = intervals.find((x) => x.id === id);
    if (rec) rec.cleared = true;
  };

  let clipboardShouldReject = true;
  const fakeNavigator = {
    clipboard: {
      writeText: () => (clipboardShouldReject ? Promise.reject(new Error('denied')) : Promise.resolve())
    }
  };

  const state = {
    inspectorViewMode: 'tree',
    inspectorSearchQuery: '',
    inspectorSortBy: 'size',
    inspectorAsstSubFilter: 'all',
    inspectorPreviewMode: 'raw',
    ctxTreeMode: 'full',
    ctxFocusedTreeCat: 'system',
    expandedTreeCats: new Set(['system']),
    inspectorSelectedSliceId: null,
    inspectorSelectedEntryKey: null,
    inspectorCurrentPreviewText: 'hello preview'
  };
  const byId = new Map();
  const makeEl = (id, tag = 'div') => {
    const n = doc.createElement(tag);
    n.id = id;
    doc.body.appendChild(n);
    byId.set(id, n);
    return n;
  };
  for (const id of [
    'btn-inspector-view-tree', 'btn-inspector-view-slices',
    'ctx-tree-mode-full', 'ctx-tree-mode-delta',
    'btn-inspector-sort-size', 'btn-inspector-sort-order', 'btn-inspector-sort-name',
    'ctx-comp-preview-mode-raw', 'ctx-comp-preview-mode-render',
    'ctx-tree-coverage-badge', 'ctx-tree-scope-note',
    'ctx-composition-tree-list', 'ctx-slices-list',
    'ctx-comp-preview-title', 'ctx-comp-preview-meta', 'ctx-comp-preview-body',
    'ctx-inspector-attachments'
  ]) makeEl(id);
  const searchInp = makeEl('inp-inspector-search', 'input');
  const copyBtn = makeEl('btn-comp-preview-copy', 'button');
  copyBtn.textContent = 'copyBtn';
  const asstWrap = makeEl('ctx-inspector-asst-filters');
  for (const sub of ['all', 'thinking', 'tools', 'text']) {
    const b = doc.createElement('button');
    b.setAttribute('data-asst-sub', sub);
    asstWrap.appendChild(b);
  }

  let bentoRenders = 0;
  let lastBreakdown = null;
  const ctx = loadScriptInVm(INSPECTOR_SRC, 'context-inspector.js', {
    window: win,
    document: doc,
    localStorage,
    navigator: fakeNavigator,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    state,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    setPillActive: () => {},
    jumpToStepOrTurn: () => {},
    CTX_COMP_COLOR_MAP: { system: '#5B8DEF', tools: '#389A8B' },
    INSPECTOR_SOURCE_LABEL_KEYS: {},
    inspectorCopyResetTimer: null,
    renderSessionBentoSections: () => {
      bentoRenders += 1;
      if (lastBreakdown) ctx.renderContextInspectorView(lastBreakdown, { usedDenom: 1000 });
    }
  });

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const nowTs = Date.now();
  const sampleData = {
    route: 'conv-1',
    latest: { actual: 10000, budget: 100000, timestamp: nowTs },
    breakdown: {
      actualTotal: 10000,
      items: [
        { key: 'system', tokens: 4000, count: 1, entries: [] },
        { key: 'tools', tokens: 6000, count: 1, entries: [] }
      ]
    },
    turns: [
      {
        turnIndex: 1,
        preview: 'Turn 1',
        calls: [
          { stepIndex: 1, inputTokens: 1000, cacheWriteTokens: 2000, cacheReadTokens: 1000, outputTokens: 200, durationSec: 2, timestamp: nowTs - 4000 },
          { stepIndex: 2, inputTokens: 1000, cacheWriteTokens: 1000, cacheReadTokens: 4000, outputTokens: 300, durationSec: 3, timestamp: nowTs - 2000 }
        ]
      }
    ],
    contextChangeEvents: [
      { type: 'inject', summary: 'Rule loaded', timestamp: nowTs - 3000 }
    ],
    fileActivities: [
      { path: 'src/a.js', readCount: 2, writeCount: 0, searchCount: 0, totalCount: 2 }
    ],
    commandExecutions: [
      { program: 'npm', command: 'npm test', status: 'failed', isSlow: false, isBackground: false, durationSec: 1.5, timestamp: nowTs - 1000 }
    ]
  };

  const ctrl = ctx.renderContextInspectorInto(host, sampleData, { lang: 'zh-CN' });

  const sysBtn = host.querySelector('[data-source="system/系统提示词"]');
  assert.ok(sysBtn);
  assert.equal(sysBtn.getAttribute('aria-pressed'), 'true');
  sysBtn.click();
  assert.equal(ctrl.getState().chosen, '__none__');
  assert.equal(sysBtn.getAttribute('aria-pressed'), 'false');

  const bars = host.querySelectorAll('.om-pulse');
  assert.equal(bars.length, 2);
  assert.equal(ctrl.getState().selectedStepIdx, 2);
  const segWrite = host.querySelector('[data-om-step-seg="cache-write"]');
  assert.ok(segWrite);

  bars[1].dispatchEvent({ type: 'pointerdown', button: 0 });
  bars[1].click();
  assert.equal(ctrl.getState().selectedStepIdx, null);
  assert.equal(bars[1].getAttribute('aria-pressed'), 'false');

  bars[0].dispatchEvent({ type: 'pointerdown', button: 0 });
  bars[0].click();
  assert.equal(ctrl.getState().selectedStepIdx, 1);

  const byTurnBtn = host.querySelector('[data-om-seg-group="timeline-group"][data-om-seg-val="turn"]');
  byTurnBtn.click();
  assert.match(host.querySelector('[data-om-step-detail="true"]').textContent, /50%/);

  const evFilterBtn = host.querySelector('[data-om-seg-group="event-filter"][data-om-seg-val="inject"]');
  evFilterBtn.click();
  assert.equal(ctrl.getState().eventFilter, 'inject');
  host.querySelector('[data-om-seg-group="event-filter"][data-om-seg-val="inject"]').click();
  assert.equal(ctrl.getState().eventFilter, 'all');

  const fileFilterBtn = host.querySelector('[data-om-seg-group="file-filter"][data-om-seg-val="read"]');
  fileFilterBtn.click();
  assert.equal(ctrl.getState().fileFilter, 'read');
  host.querySelector('[data-om-seg-group="file-filter"][data-om-seg-val="read"]').click();
  assert.equal(ctrl.getState().fileFilter, 'all');

  const cmdFilterBtn = host.querySelector('[data-om-seg-group="cmd-filter"][data-om-seg-val="failed"]');
  cmdFilterBtn.click();
  assert.equal(ctrl.getState().cmdFilter, 'failed');
  host.querySelector('[data-om-seg-group="cmd-filter"][data-om-seg-val="failed"]').click();
  assert.equal(ctrl.getState().cmdFilter, 'all');

  const cmdInp = host.querySelector('[data-om-ctx-cmd-search="true"]');
  cmdInp.dispatchEvent({ type: 'compositionstart' });
  cmdInp.dispatchEvent({ type: 'blur' });
  cmdInp.value = 'npm';
  cmdInp.dispatchEvent({ type: 'input' });
  assert.match(host.querySelector('[data-om-ctx-card="commands"]').textContent, /npm test/);

  assert.equal(ctrl.getState().timerActive, true);
  host.remove();
  const activeTimer = intervals.find((x) => !x.cleared);
  assert.ok(activeTimer);
  activeTimer.fn();
  assert.equal(activeTimer.cleared, true);
  assert.equal(ctrl.getState().timerActive, false);

  lastBreakdown = {
    items: [
      {
        key: 'system',
        median: 500,
        count: 1,
        entries: [{ id: 'e1', stepIndex: 3, label: 'sys.md', tokens: 500, preview: 'System instructions' }]
      }
    ],
    sequentialSlices: [
      { id: 'sl-1', seqOrder: 1, category: 'system', label: 'Slice 1', tokens: 500, preview: 'Slice body' }
    ]
  };
  ctx.initContextInspectorControls();
  ctx.renderContextInspectorView(lastBreakdown, { usedDenom: 1000 });

  const treeEntry = byId.get('ctx-composition-tree-list').querySelector('.ctx-tree-entry');
  assert.ok(treeEntry);
  assert.equal(treeEntry.querySelectorAll('button').length, 0);
  const jumpSibling = byId.get('ctx-composition-tree-list').querySelector('.ctx-jump-step-btn');
  assert.ok(jumpSibling);

  treeEntry.click();
  assert.equal(state.ctxFocusedTreeCat, 'system');
  byId.get('ctx-composition-tree-list').querySelector('.ctx-tree-entry').click();
  assert.equal(state.ctxFocusedTreeCat, '__none__');
  assert.equal(byId.get('ctx-comp-preview-title').textContent, 'session.tree.previewPlaceholder');

  state.inspectorViewMode = 'slices';
  ctx.renderContextInspectorView(lastBreakdown, { usedDenom: 1000 });
  const slCard = byId.get('ctx-slices-list').querySelector('.ctx-slice-card');
  slCard.click();
  assert.equal(state.inspectorSelectedSliceId, 'sl-1');
  byId.get('ctx-slices-list').querySelector('.ctx-slice-card').click();
  assert.equal(state.inspectorSelectedSliceId, '__none__');
  assert.equal(byId.get('ctx-comp-preview-title').textContent, 'session.tree.previewPlaceholder');

  const thinkingBtn = asstWrap.querySelector('[data-asst-sub="thinking"]');
  thinkingBtn.click();
  assert.equal(state.inspectorAsstSubFilter, 'thinking');
  thinkingBtn.click();
  assert.equal(state.inspectorAsstSubFilter, 'all');

  searchInp.dispatchEvent({ type: 'compositionstart' });
  searchInp.dispatchEvent({ type: 'blur' });
  searchInp.value = 'sys';
  searchInp.dispatchEvent({ type: 'input' });
  assert.equal(state.inspectorSearchQuery, 'sys');

  byId.get('ctx-slices-list').querySelector('.ctx-slice-card').click();
  assert.ok(state.inspectorCurrentPreviewText.length > 0);
  copyBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(copyBtn.textContent, 'copyBtn');
  clipboardShouldReject = false;
  copyBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(copyBtn.textContent, 'session.inspector.copiedBtn');
  assert.ok(bentoRenders > 0);
});

test('预算引擎 R13-10：PLACEHOLDER_M 补齐 model_placeholder_m 前缀与 2.43.1 Helium 兜底，Tracker 四表有界 LRU 淘汰', () => {
  const seenGroupInputs = [];
  for (const enumNum of [1556, 1557, 1558, 1559]) {
    const resolved = budgetEngine.resolveRequestModel(
      { cascadeId: 'c-helium', requestedModelEnum: enumNum },
      {
        isProtoMeta: true,
        groupProduct: (input) => {
          seenGroupInputs.push(input);
          return { productKey: `product:other:${input.modelId}`, productLabel: input.modelId };
        }
      }
    );
    assert.equal(resolved.resolved, true);
    assert.equal(resolved.modelId, `model_placeholder_m${enumNum - 1000}`);
    assert.equal(resolved.productKey, 'product:google:gemini-helium');
    assert.equal(resolved.productLabel, 'Gemini Helium');
  }
  assert.deepEqual(
    seenGroupInputs.map((x) => x.modelId),
    ['model_placeholder_m556', 'model_placeholder_m557', 'model_placeholder_m558', 'model_placeholder_m559']
  );

  const strResolved = budgetEngine.resolveRequestModel(
    { cascadeId: 'c-str', plannerConfig: { modelName: 'PLACEHOLDER_M1556' } },
    {}
  );
  assert.equal(strResolved.resolved, true);
  assert.equal(strResolved.productKey, 'product:google:gemini-helium');

  const tracker = budgetEngine.createContextBudgetTracker({ maxScopeEntries: 20 });
  for (let i = 0; i < 45; i += 1) {
    const conv = `conv-${i}`;
    const prod = `product:test:m-${i}`;
    tracker.beginDispatch({ cascadeId: conv, productKey: prod, targetMode: 'fixed', targetLimitTokens: 200000, timestamp: 1000 + i });
    tracker.recordObservation({ convoId: conv, productKey: prod, budget: 200000, callId: `call-${i}`, stepCount: i, ts: 2000 + i });
  }
  const stats = tracker.getTrackerStats();
  assert.equal(stats.maxScopeEntries, 20);
  assert.ok(stats.dispatchesByScopeSize <= 20);
  assert.ok(stats.dispatchesByIdSize <= 20);
  assert.ok(stats.dispatchesByProductSize <= 20);
  assert.ok(stats.observationsByScopeSize <= 20);
  assert.ok(stats.verifiedBindingsSize <= 20);
  assert.equal(tracker.getScopedDispatch('conv-0', 'product:test:m-0'), null);
  assert.ok(tracker.getScopedDispatch('conv-44', 'product:test:m-44'));
});

test('请求明细表 R13-11 P0 与排序下拉 R13-12：隐藏态不吞全局 Escape、失联自动卸载、键盘行 Toggle、安全匹配、passive rAF 及字段归一化', () => {
  const { doc, win } = createMockDom({ enableRaf: true });
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  let records = [
    {
      callId: 'call:"quote"[1]',
      cascadeId: 's-1',
      timestamp: 1735000000,
      input_tokens: 1000,
      cache_creation_input_tokens: 2000,
      cache_read_tokens: 1000,
      output_tokens: 500,
      duration_sec: 5,
      status: 'final',
      outcomeStatus: 'success'
    },
    {
      callId: 'call-2',
      cascadeId: 's-2',
      timestamp: 1735000010000,
      inputTokens: 2000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 100,
      durationSec: 2,
      status: 'final',
      outcomeStatus: 'failed',
      error: 'ERR'
    }
  ];

  const sortedByTime = reqSortDropdown.sortRequestRecords(records, 'time_desc');
  assert.equal(sortedByTime[0].callId, 'call-2');
  assert.equal(sortedByTime[1].callId, 'call:"quote"[1]');
  assert.equal(reqSortDropdown.normalizeSortTimestampMs(1735000000), 1735000000000);
  assert.equal(reqSortDropdown.resolveCacheHitRatio(records[0]), 25);

  const sortedByTok = reqSortDropdown.sortRequestRecords(records, 'tokens_desc');
  assert.equal(sortedByTok[0].callId, 'call:"quote"[1]');

  const ddContainer = doc.createElement('div');
  doc.body.appendChild(ddContainer);
  const dd = reqSortDropdown.createReqSortDropdownController({ document: doc, window: win });
  dd.mount(ddContainer);
  assert.equal(doc.listenerCount('pointerdown'), 0);
  dd.setOpen(true);
  assert.equal(doc.listenerCount('pointerdown'), 1);
  dd.setOpen(false);
  assert.equal(doc.listenerCount('pointerdown'), 0);
  dd.destroy();

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => records
  });

  const scrollWrap = t.shadow.querySelector('[data-rt-scroll="true"]');
  const scrollRec = scrollWrap.listenerRecords.find((r) => r.type === 'scroll');
  assert.equal(scrollRec?.options?.passive, true);

  const errBtn = t.shadow.querySelector('[data-rt-filter="error"]');
  errBtn.click();
  assert.equal(t.getState().statusFilter, 'error');
  errBtn.click();
  assert.equal(t.getState().statusFilter, 'all');

  const firstRow = t.shadow.querySelector('tr.rt-row[data-rt-row-key="call:\\"quote\\"[1]"]')
    || t.shadow.querySelectorAll('tr.rt-row').find((r) => r.getAttribute('data-rt-row-key') === 'call:"quote"[1]');
  assert.ok(firstRow);
  assert.equal(firstRow.getAttribute('tabindex'), '0');
  firstRow.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(t.getState().expandedCallId, 'call:"quote"[1]');

  records = [
    { ...records[0], output_tokens: 600 },
    records[1]
  ];
  assert.doesNotThrow(() => t.update());

  box.hidden = true;
  doc.activeElement = doc.body;
  const hiddenEscEv = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(hiddenEscEv.defaultPrevented, false);
  assert.equal(hiddenEscEv.stopped, false);
  assert.equal(t.getState().expandedCallId, 'call:"quote"[1]');

  box.hidden = false;
  t.host._customRect = { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  const zeroSizeEscEv = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(zeroSizeEscEv.defaultPrevented, false);
  assert.equal(t.getState().expandedCallId, 'call:"quote"[1]');

  t.host._customRect = null;
  const visibleEscEv = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(visibleEscEv.defaultPrevented, true);
  assert.equal(t.getState().expandedCallId, null);

  const secondRow = t.shadow.querySelectorAll('tr.rt-row')[0];
  secondRow.dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(t.getState().expandedCallId, 'call-2');
  secondRow.dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(t.getState().expandedCallId, null);

  const keydownBeforeDetach = doc.listenerCount('keydown');
  box.remove();
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(t.getState().disposed, true);
  assert.ok(doc.listenerCount('keydown') < keydownBeforeDetach);
});
