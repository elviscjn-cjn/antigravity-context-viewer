'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const SidebarStatus = require('../src/renderer/sidebar-status.js');
const SidebarQuickPin = require('../src/renderer/sidebar-quick-pin.js');
const CodeBlockCollapse = require('../src/renderer/code-block-collapse.js');
const CompactRightPane = require('../src/renderer/compact-right-pane.js');

class FakeClassList {
  constructor(owner) {
    this._owner = owner;
    this._set = new Set();
  }
  _syncFromString(str) {
    this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  _syncToOwner() {
    this._owner._className = Array.from(this._set).join(' ');
  }
  add(...tokens) {
    for (const t of tokens) if (t) this._set.add(String(t));
    this._syncToOwner();
  }
  remove(...tokens) {
    for (const t of tokens) this._set.delete(String(t));
    this._syncToOwner();
  }
  toggle(token, force) {
    const has = this._set.has(token);
    const next = force === undefined ? !has : Boolean(force);
    if (next) this._set.add(token);
    else this._set.delete(token);
    this._syncToOwner();
    return next;
  }
  contains(token) {
    return this._set.has(String(token));
  }
}

class FakeStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(k, v) {
    this._props.set(String(k), String(v));
  }
  getPropertyValue(k) {
    return this._props.get(String(k)) || '';
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'div').toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.style = new FakeStyle();
    this.hidden = false;
    this.disabled = false;
    this.tabIndex = 0;
    this._className = '';
    this.classList = new FakeClassList(this);
    this._textContent = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this._rect = { left: 300, top: 20, width: 120, height: 28, right: 420, bottom: 48 };
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get childNodes() {
    return this.children;
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  get lastElementChild() {
    return this.children.length > 0 ? this.children[this.children.length - 1] : null;
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
  }

  get nextElementSibling() {
    return this.nextSibling;
  }

  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.head || cur === this.ownerDocument?.documentElement) {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  get id() {
    return this.attributes.get('id') || '';
  }

  set id(v) {
    this.setAttribute('id', v);
  }

  get className() {
    return this._className;
  }

  set className(v) {
    this._className = String(v || '');
    this.classList._syncFromString(this._className);
    this.attributes.set('class', this._className);
  }

  get title() {
    return this.attributes.get('title') || '';
  }

  set title(v) {
    this.setAttribute('title', v);
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this.children.map((ch) => ch.textContent).join('');
  }

  set textContent(v) {
    this._textContent = String(v ?? '');
    this.children = [];
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(v) {
    this._innerHTML = String(v ?? '');
    if (this._innerHTML === '') {
      this.children = [];
      this._textContent = '';
    }
  }

  setAttribute(name, value) {
    const k = String(name);
    const v = String(value ?? '');
    this.attributes.set(k, v);
    if (k === 'class') {
      this._className = v;
      this.classList._syncFromString(v);
    }
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = v;
    }
  }

  getAttribute(name) {
    const k = String(name);
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  removeAttribute(name) {
    const k = String(name);
    this.attributes.delete(k);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      delete this.dataset[camel];
    }
  }

  appendChild(child) {
    if (!child) return child;
    if (child.nodeType === 11) {
      const moved = child.children.slice();
      for (const n of moved) this.appendChild(n);
      return child;
    }
    if (child.parentNode && child.parentNode !== this) {
      child.parentNode.removeChild(child);
    } else if (child.parentNode === this) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  insertBefore(child, refNode) {
    if (!child) return child;
    if (!refNode) return this.appendChild(child);
    if (child.nodeType === 11) {
      const moved = child.children.slice();
      for (const n of moved) this.insertBefore(n, refNode);
      return child;
    }
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    const idx = this.children.indexOf(refNode);
    child.parentNode = this;
    if (idx < 0) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  replaceChildren(...nodes) {
    for (const ch of this.children.slice()) {
      ch.parentNode = null;
    }
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  matches(selector) {
    return matchSelectorList(this, selector);
  }

  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.nodeType === 1) {
          if (matchSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev) {
    const type = typeof ev === 'string' ? ev : ev?.type;
    const set = this._listeners.get(type);
    if (!set) return true;
    for (const fn of Array.from(set)) fn(ev);
    return true;
  }

  getBoundingClientRect() {
    return { ...this._rect };
  }
}

class FakeFragment {
  constructor() {
    this.nodeType = 11;
    this.children = [];
  }
  appendChild(child) {
    if (!child) return child;
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
}

function matchSingleSelector(el, sel) {
  let s = String(sel || '').trim();
  if (!s) return false;
  if (s === '*') return true;

  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (!matchSimpleCompound(el, last)) return false;
    let cur = el.parentElement;
    let idx = parts.length - 2;
    while (cur && idx >= 0) {
      if (matchSimpleCompound(cur, parts[idx])) idx -= 1;
      cur = cur.parentElement;
    }
    return idx < 0;
  }
  return matchSimpleCompound(el, s);
}

function matchSimpleCompound(el, compound) {
  let s = String(compound || '').trim();
  if (!s) return false;

  const notMatches = [];
  s = s.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    notMatches.push(inner.trim());
    return '';
  });

  const attrChecks = [];
  s = s.replace(/\[([^\]=^$*]+)(?:([\^$*]?=)["']?([^"'\]]*)["']?)?\]/g, (_, name, op, val) => {
    attrChecks.push({ name: name.trim(), op: op || '', val: val ?? '' });
    return '';
  });

  const idMatch = s.match(/#([a-zA-Z0-9_-]+)/);
  const expectedId = idMatch ? idMatch[1] : null;
  if (idMatch) s = s.replace(idMatch[0], '');

  const classChecks = [];
  s = s.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    classChecks.push(cls);
    return '';
  });

  const expectedTag = s.trim() ? s.trim().toUpperCase() : null;
  if (expectedTag && el.tagName !== expectedTag) return false;
  if (expectedId && el.id !== expectedId) return false;
  for (const cls of classChecks) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const chk of attrChecks) {
    if (!el.hasAttribute(chk.name)) return false;
    if (chk.op) {
      const actual = String(el.getAttribute(chk.name) || '');
      if (chk.op === '=' && actual !== chk.val) return false;
      if (chk.op === '^=' && !actual.startsWith(chk.val)) return false;
      if (chk.op === '$=' && !actual.endsWith(chk.val)) return false;
      if (chk.op === '*=' && !actual.includes(chk.val)) return false;
    }
  }
  for (const neg of notMatches) {
    if (matchSimpleCompound(el, neg)) return false;
  }
  return true;
}

function matchSelectorList(el, selector) {
  const list = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const item of list) {
    if (matchSingleSelector(el, item)) return true;
  }
  return false;
}

function createFakeDomEnv(opts = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const storageMap = new Map();

  const localStorageMock = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => { storageMap.set(String(k), String(v)); },
    removeItem: (k) => { storageMap.delete(String(k)); },
    clear: () => { storageMap.clear(); }
  };

  const win = {
    screenX: opts.screenX ?? 100,
    screenY: opts.screenY ?? 100,
    location: {
      pathname: opts.pathname || '/c/sess-1',
      search: opts.search || '',
      href: opts.href || `http://localhost${opts.pathname || '/c/sess-1'}${opts.search || ''}`
    },
    localStorage: localStorageMock,
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev?.type;
      const set = winListeners.get(type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(typeof ev === 'string' ? { type: ev } : ev);
      return true;
    },
    getListenerCount(type) {
      if (type) return winListeners.get(type)?.size || 0;
      let total = 0;
      for (const s of winListeners.values()) total += s.size;
      return total;
    }
  };

  const doc = {
    nodeType: 9,
    hidden: Boolean(opts.hidden),
    visibilityState: opts.hidden ? 'hidden' : 'visible',
    defaultView: win,
    activeElement: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createTextNode(text) {
      return { nodeType: 3, nodeValue: String(text ?? ''), textContent: String(text ?? ''), parentNode: null };
    },
    createDocumentFragment() {
      return new FakeFragment();
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev?.type;
      const set = docListeners.get(type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(typeof ev === 'string' ? { type: ev } : ev);
      return true;
    },
    getListenerCount(type) {
      if (type) return docListeners.get(type)?.size || 0;
      let total = 0;
      for (const s of docListeners.values()) total += s.size;
      return total;
    }
  };

  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  return { doc, win, storage: localStorageMock };
}

function buildSidebarRow(doc, sid, opts = {}) {
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', sid);
  row.setAttribute('data-pinned', opts.pinned ? 'true' : 'false');

  const left = doc.createElement('div');
  left.className = 'min-w-0';
  const title = doc.createElement('span');
  title.setAttribute('data-testid', 'conversation-title');
  title.className = 'truncate';
  title.textContent = opts.title || `Session ${sid}`;
  left.appendChild(title);
  row.appendChild(left);

  if (opts.timeText) {
    const timeEl = doc.createElement('span');
    timeEl.className = 'agy-row-status';
    timeEl.setAttribute('data-ag-row-time', 'true');
    timeEl.textContent = opts.timeText;
    row.appendChild(timeEl);
  }

  const actionsWrap = doc.createElement('div');
  const actions = doc.createElement('div');
  actions.className = 'agy-row-actions';
  const archBtn = doc.createElement('button');
  archBtn.setAttribute('data-testid', 'conversation-archive-button');
  actions.appendChild(archBtn);
  actionsWrap.appendChild(actions);
  row.appendChild(actionsWrap);

  return row;
}

test('R31-08 P0: 非 Overlay 状态下开启状态筛选与 Recent-N 截断且匹配数超限时，第二次 syncAll 必须 100% 命中 skippedBySnapshot 短路', () => {
  const { doc, win, storage } = createFakeDomEnv();
  const sidebarWrap = doc.createElement('aside');
  sidebarWrap.setAttribute('data-testid', 'left-sidebar');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarWrap.appendChild(listEl);
  doc.body.appendChild(sidebarWrap);

  const statusMap = {};
  const collectorMeta = new Map();
  const matchedIds = ['s-1', 's-2', 's-3', 's-4', 's-5', 's-6', 's-7'];
  const unmatchedIds = ['u-1', 'u-2'];
  const rowById = new Map();

  matchedIds.forEach((sid, idx) => {
    const ts = 1796000000000 + (idx + 1) * 10000;
    statusMap[sid] = { status: 'in_progress', updatedAt: ts, source: 'manual' };
    collectorMeta.set(sid, { updatedAt: ts, createdAt: ts - 5000 });
    const row = buildSidebarRow(doc, sid);
    rowById.set(sid, row);
    listEl.appendChild(row);
  });
  unmatchedIds.forEach((sid) => {
    const row = buildSidebarRow(doc, sid);
    rowById.set(sid, row);
    listEl.appendChild(row);
  });

  const ctrl = SidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    readStatusMap: () => statusMap,
    getCollectorSessionMeta: () => collectorMeta,
    recentEnabled: true,
    recentLimit: 3,
    recentSyncFilterLimit: true,
    recentSortBy: 'last_active'
  });

  try {
    ctrl.start();
    ctrl.setSelectedStatuses(['in_progress']);

    assert.equal(ctrl.isRecentFilterTruncateActive(), true);
    const visibleAfterFirst = matchedIds.filter((sid) => rowById.get(sid).getAttribute('data-ag-sb-filtered-out') !== 'true');
    assert.deepEqual(visibleAfterFirst, ['s-5', 's-6', 's-7']);
    for (const sid of ['s-1', 's-2', 's-3', 's-4', 'u-1', 'u-2']) {
      assert.equal(rowById.get(sid).getAttribute('data-ag-sb-filtered-out'), 'true');
    }

    const beforeStats = ctrl.getPerfStats();
    const secondRes = ctrl.syncAll();
    const afterStats = ctrl.getPerfStats();

    assert.equal(secondRes.skippedBySnapshot, true);
    assert.equal(secondRes.visibleCount, 3);
    assert.equal(afterStats.snapshotSkipCount, beforeStats.snapshotSkipCount + 1);
    assert.equal(afterStats.iconWriteCount, beforeStats.iconWriteCount);

    rowById.get('s-1').removeAttribute('data-ag-sb-filtered-out');
    const healRes = ctrl.syncAll();
    assert.notEqual(healRes.skippedBySnapshot, true);
    assert.equal(rowById.get('s-1').getAttribute('data-ag-sb-filtered-out'), 'true');

    const postHealRes = ctrl.syncAll();
    assert.equal(postHealRes.skippedBySnapshot, true);

    collectorMeta.set('s-1', { updatedAt: 1796999999000, createdAt: 1796000000000 });
    const promotedRes = ctrl.syncAll();
    assert.notEqual(promotedRes.skippedBySnapshot, true);
    const visibleAfterPromote = matchedIds.filter((sid) => rowById.get(sid).getAttribute('data-ag-sb-filtered-out') !== 'true');
    assert.deepEqual(visibleAfterPromote, ['s-1', 's-6', 's-7']);

    const steadyAfterPromote = ctrl.syncAll();
    assert.equal(steadyAfterPromote.skippedBySnapshot, true);
    assert.equal(steadyAfterPromote.visibleCount, 3);

    ctrl.setConfig({ recentLimit: 2 });
    const visibleLimit2 = matchedIds.filter((sid) => rowById.get(sid).getAttribute('data-ag-sb-filtered-out') !== 'true');
    assert.deepEqual(visibleLimit2, ['s-1', 's-7']);
    assert.equal(ctrl.syncAll().skippedBySnapshot, true);
  } finally {
    ctrl.dispose();
  }
});

test('R31-09 P1: compact-right-pane 优先读取 __TSR_ROUTER__ pendingBuiltLocation/location 并兼容旧字段且保留 matchedTimeline 口径', () => {
  const { doc, win } = createFakeDomEnv({ pathname: '/c/sess-left' });

  const layout = doc.createElement('div');
  const leftPane = doc.createElement('section');
  leftPane.setAttribute('data-pane-id', 'sess-left');
  const leftBtn = doc.createElement('button');
  leftBtn.setAttribute('aria-label', 'Toggle overview panel');
  leftBtn._rect = { left: 360, top: 10, width: 28, height: 28, right: 388, bottom: 38 };
  leftPane.appendChild(leftBtn);

  const rightPane = doc.createElement('section');
  rightPane.setAttribute('data-pane-id', 'sess-right');
  const rightBtn = doc.createElement('button');
  rightBtn.setAttribute('aria-label', 'Toggle overview panel');
  rightBtn._rect = { left: 960, top: 10, width: 28, height: 28, right: 988, bottom: 38 };
  rightPane.appendChild(rightBtn);

  layout.appendChild(leftPane);
  layout.appendChild(rightPane);
  doc.body.appendChild(layout);

  win.__TSR_ROUTER__ = {
    state: {
      location: { pathname: '/c/sess-left+sess-right', search: { focused: 'sess-right' } },
      pendingBuiltLocation: { pathname: '/c/sess-left+sess-right', search: { focused: 'sess-left' } }
    }
  };
  assert.equal(CompactRightPane.findOverviewToggleButton(doc), leftBtn);

  win.__TSR_ROUTER__.state.pendingBuiltLocation = null;
  assert.equal(CompactRightPane.findOverviewToggleButton(doc), rightBtn);

  win.__TSR_ROUTER__ = {
    state: {
      location: {
        pathname: '/c/sess-left+sess-right',
        href: 'http://localhost/c/sess-left+sess-right?focused=sess-left'
      }
    }
  };
  assert.equal(CompactRightPane.findOverviewToggleButton(doc), leftBtn);

  delete win.__TSR_ROUTER__;
  win.__TANSTACK_ROUTER__ = {
    state: {
      location: { pathname: '/c/sess-left+sess-right', search: { focused: 'sess-left' } }
    }
  };
  assert.equal(CompactRightPane.findOverviewToggleButton(doc), leftBtn);

  delete win.__TANSTACK_ROUTER__;
  win.__agRouterLocation = { pathname: '/c/sess-left+sess-right', search: { focused: 'sess-left' } };
  assert.equal(CompactRightPane.findOverviewToggleButton(doc), leftBtn);

  const unified = CompactRightPane.resolveUnifiedSessionContext({
    sessionId: 'sess-B',
    sessionTimeline: {
      sessionId: 'sess-A',
      isStreaming: true,
      cacheSummary: { hitPct: 92 }
    },
    currentSession: {
      sessionId: 'sess-B',
      contextTokens: 20000,
      maxTokens: 200000
    }
  });
  assert.equal(unified.matchedTimeline, null);
});

test('R31-09 P1: code-block-collapse 优先读取 __TSR_ROUTER__ 计算双栏槽位数并驱动双栏延迟挂载观察器', () => {
  const { doc, win } = createFakeDomEnv({ pathname: '/c/sess-a' });

  win.__TSR_ROUTER__ = {
    state: {
      location: { pathname: '/c/sess-a' },
      pendingBuiltLocation: { pathname: '/c/sess-a+sess-b' }
    }
  };
  assert.equal(CodeBlockCollapse.getExpectedSplitSlotCount(win), 2);

  win.__TSR_ROUTER__.state.pendingBuiltLocation = null;
  win.__TSR_ROUTER__.state.location = { pathname: '/c/sess-a+sess-b+sess-c' };
  assert.equal(CodeBlockCollapse.getExpectedSplitSlotCount(win), 3);

  delete win.__TSR_ROUTER__;
  win.__TANSTACK_ROUTER__ = { state: { location: { pathname: '/c/sess-a+sess-b' } } };
  assert.equal(CodeBlockCollapse.getExpectedSplitSlotCount(win), 2);

  delete win.__TANSTACK_ROUTER__;
  win.__agRouterLocation = { pathname: '/c/sess-a+sess-b' };
  assert.equal(CodeBlockCollapse.getExpectedSplitSlotCount(win), 2);

  delete win.__agRouterLocation;
  win.__TSR_ROUTER__ = {
    state: {
      location: { pathname: '/c/sess-a' },
      pendingBuiltLocation: { pathname: '/c/sess-a+sess-b' }
    }
  };

  const main = doc.createElement('main');
  const pane1 = doc.createElement('div');
  pane1.setAttribute('data-testid', 'conversation-view');
  main.appendChild(pane1);
  doc.body.appendChild(main);

  const createdObservers = [];
  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      createdObservers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  win.MutationObserver = FakeMutationObserver;

  const ctrl = CodeBlockCollapse.createCodeBlockCollapseController({
    document: doc,
    window: win,
    prefs: { enabled: true, thresholdLines: 5, previewLines: 3 }
  });
  try {
    ctrl.start();
    assert.equal(ctrl.getStats().splitMountObserverActive, true);
    assert.equal(ctrl.getStats().observedTargetCount, 1);

    const pane2 = doc.createElement('div');
    pane2.setAttribute('data-testid', 'conversation-view');
    const pre2 = doc.createElement('pre');
    const code2 = doc.createElement('code');
    code2.textContent = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');
    pre2.appendChild(code2);
    pane2.appendChild(pre2);
    main.appendChild(pane2);

    const splitObs = createdObservers.find((o) => !o.disconnected && o.targets.includes(main));
    assert.ok(splitObs);
    splitObs._cb([{ type: 'childList', target: main, addedNodes: [pane2], removedNodes: [] }]);

    assert.equal(ctrl.getStats().observedTargetCount, 2);
    assert.equal(ctrl.getStats().splitMountObserverActive, false);
    ctrl.scanOnce();
    assert.equal(pre2.getAttribute(CodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  } finally {
    ctrl.dispose();
  }
});

test('R31-09 P1: 四模块统一支持 Windows screenX/Y <= -30000 离屏最小化休眠与 window focus 唤醒冲刷 pendingHiddenSync', () => {
  {
    const { doc, win, storage } = createFakeDomEnv({ screenX: -32000, screenY: -32000 });
    const listEl = doc.createElement('div');
    listEl.setAttribute('data-testid', 'conversation-list-sidebar');
    const row = buildSidebarRow(doc, 'sb-min-1');
    listEl.appendChild(row);
    doc.body.appendChild(listEl);

    const statusMap = { 'sb-min-1': { status: 'blocked', updatedAt: 1796000010000, source: 'manual' } };
    const ctrl = SidebarStatus.createSidebarStatusController({
      document: doc,
      window: win,
      storage,
      readStatusMap: () => statusMap
    });
    try {
      ctrl.start();
      assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);
      assert.equal(row.querySelector('[data-ag-sidebar-status]'), null);

      const deferredRes = ctrl.syncAll();
      assert.equal(deferredRes.deferredHidden, true);

      win.screenX = 120;
      win.screenY = 80;
      win.dispatchEvent({ type: 'focus' });

      assert.equal(ctrl.getPerfStats().pendingHiddenSync, false);
      assert.ok(ctrl.getPerfStats().hiddenResumeFlushCount >= 1);
      assert.ok(row.querySelector('[data-ag-sidebar-status="icon"]'));
    } finally {
      ctrl.dispose();
      assert.equal(win.getListenerCount('focus'), 0);
    }
  }

  {
    const { doc, win } = createFakeDomEnv({ screenX: -32000, screenY: -32000 });
    const listEl = doc.createElement('div');
    listEl.setAttribute('data-testid', 'conversation-list-sidebar');
    const row = buildSidebarRow(doc, 'qp-min-1');
    listEl.appendChild(row);
    doc.body.appendChild(listEl);

    const ctrl = SidebarQuickPin.createSidebarQuickPinController({
      document: doc,
      window: win
    });
    try {
      ctrl.start();
      assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);
      assert.equal(row.querySelector(`[${SidebarQuickPin.QUICK_PIN_ATTR}="true"]`), null);

      win.screenX = 80;
      win.screenY = 60;
      win.dispatchEvent({ type: 'focus' });

      assert.equal(ctrl.getPerfStats().pendingHiddenSync, false);
      assert.ok(row.querySelector(`[${SidebarQuickPin.QUICK_PIN_ATTR}="true"]`));
    } finally {
      ctrl.dispose();
      assert.equal(win.getListenerCount('focus'), 0);
    }
  }

  {
    const { doc, win } = createFakeDomEnv({ screenX: -32000, screenY: -32000 });
    const convView = doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    code.textContent = Array.from({ length: 16 }, (_, i) => `const x${i} = ${i};`).join('\n');
    pre.appendChild(code);
    convView.appendChild(pre);
    doc.body.appendChild(convView);

    const ctrl = CodeBlockCollapse.createCodeBlockCollapseController({
      document: doc,
      window: win,
      prefs: { enabled: true, thresholdLines: 8, previewLines: 4 }
    });
    try {
      ctrl.start();
      assert.equal(ctrl.getStats().pendingHiddenSync, true);
      assert.equal(pre.getAttribute(CodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), null);
      assert.equal(ctrl.scanOnce(), 0);

      win.screenX = 64;
      win.screenY = 64;
      win.dispatchEvent({ type: 'focus' });
      assert.equal(ctrl.getStats().pendingHiddenSync, false);
      assert.equal(ctrl.scanOnce(), 1);
      assert.equal(pre.getAttribute(CodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
    } finally {
      ctrl.dispose();
      assert.equal(win.getListenerCount('focus'), 0);
    }
  }

  {
    const { doc, win } = createFakeDomEnv({ screenX: -32000, screenY: -32000 });
    const overviewPanel = doc.createElement('div');
    overviewPanel.setAttribute('data-testid', 'overview-panel');
    const scrollEl = doc.createElement('div');
    scrollEl.className = 'overflow-y-auto';
    scrollEl.setAttribute('data-ag-overview-scroll-container', 'true');
    overviewPanel.appendChild(scrollEl);
    doc.body.appendChild(overviewPanel);

    const ctrl = CompactRightPane.createCompactRightPaneController({
      document: doc,
      window: win
    });

    const ctxModel = CompactRightPane.buildCompactContextModel({
      sessionId: 'cp-min-1',
      lang: 'zh-CN',
      theme: 'dark',
      usedTokens: 48000,
      limitTokens: 200000,
      usedSource: 'reported'
    });
    const qModel = CompactRightPane.buildCompactQuotaModel({
      lang: 'zh-CN',
      theme: 'dark',
      accountEmail: 'demo@example.com',
      windows: []
    });

    try {
      const hiddenRes = ctrl.render(ctxModel, qModel);
      assert.equal(hiddenRes.rendered, false);
      assert.equal(hiddenRes.deferred, true);
      assert.equal(hiddenRes.reason, 'doc_hidden');
      assert.equal(ctrl.getState().isHidden, true);
      assert.equal(ctrl.getState().pendingHiddenSync, true);
      assert.equal(ctrl.getState().hasPendingData, true);
      assert.equal(doc.querySelector(`#${CompactRightPane.COMPACT_ROOT_ID}`), null);

      win.screenX = 100;
      win.screenY = 90;
      win.dispatchEvent({ type: 'focus' });

      assert.equal(ctrl.getState().isHidden, false);
      assert.equal(ctrl.getState().pendingHiddenSync, false);
      assert.equal(ctrl.getState().hasPendingData, false);
      assert.equal(ctrl.getState().mounted, true);
      assert.ok(doc.querySelector(`#${CompactRightPane.COMPACT_ROOT_ID}`));
    } finally {
      ctrl.dispose();
      assert.equal(ctrl.getListenerStats().listenerCount, 0);
      assert.equal(win.getListenerCount('focus'), 0);
    }
  }
});
