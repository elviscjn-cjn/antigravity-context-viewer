'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGStatusPill = require('../src/renderer/status-pill.js');
const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin.js');
const AGSidebarStatus = require('../src/renderer/sidebar-status.js');
const AGSidebarRecent = require('../src/renderer/sidebar-recent.js');

globalThis.AGStatusPill = AGStatusPill;
globalThis.AGSidebarQuickPin = AGSidebarQuickPin;
globalThis.AGSidebarStatus = AGSidebarStatus;
globalThis.AGSidebarRecent = AGSidebarRecent;

function createInteractiveMiniDom() {
  const listenersByTarget = new WeakMap();

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.offsetWidth = 244;
      this.offsetHeight = 310;
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      this._textContent = '';
      this._innerHTML = '';
      this.classList = {
        add: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(' ');
        },
        remove: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          this.className = Array.from(cur).join(' ');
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
    }

    get parentNode() { return this.parentElement; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get title() { return this.attrs.get('title') || ''; }
    set title(v) { this.attrs.set('title', String(v || '')); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this.children = [];
      this._innerHTML = String(v ?? '');
    }

    getBoundingClientRect() {
      return { ...this._rect };
    }

    focus() {
      if (this.disabled) return;
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focusin', bubbles: true });
    }

    setAttribute(name, val) {
      const k = String(name);
      const v = String(val ?? '');
      this.attrs.set(k, v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = v;
      }
    }
    getAttribute(name) {
      const k = String(name);
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(name) { return this.attrs.has(String(name)); }
    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      if (!refNode) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(refNode);
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.children) old.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = this.ownerDocument.body;
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    addEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      if (!listenersByTarget.has(this)) listenersByTarget.set(this, []);
      listenersByTarget.get(this).push({ type, fn, capture: isCap });
    }
    removeEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      const arr = listenersByTarget.get(this);
      if (!arr) return;
      const idx = arr.findIndex((x) => x.type === type && x.fn === fn && x.capture === isCap);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const evt = {
        bubbles: true,
        cancelable: true,
        defaultPrevented: false,
        _stopped: false,
        _immediateStopped: false,
        target: this,
        currentTarget: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        stopImmediatePropagation() { this._stopped = true; this._immediateStopped = true; },
        ...ev
      };
      const docCaptureListeners = this.ownerDocument._getListeners(evt.type, true);
      for (const fn of docCaptureListeners) {
        fn(evt);
        if (evt._immediateStopped) break;
      }
      if (evt._stopped) return !evt.defaultPrevented;

      const path = [];
      let cur = this;
      while (cur) {
        path.push(cur);
        cur = cur.parentElement;
      }
      for (let i = path.length - 1; i >= 0; i -= 1) {
        const node = path[i];
        evt.currentTarget = node;
        const arr = (listenersByTarget.get(node) || []).filter((x) => x.type === evt.type && x.capture);
        for (const h of arr) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
        if (evt._stopped) return !evt.defaultPrevented;
      }
      for (let i = 0; i < path.length; i += 1) {
        const node = path[i];
        evt.currentTarget = node;
        const arr = (listenersByTarget.get(node) || []).filter((x) => x.type === evt.type && !x.capture);
        for (const h of arr) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
        if (evt._stopped || !evt.bubbles) return !evt.defaultPrevented;
      }
      const docBubbleListeners = this.ownerDocument._getListeners(evt.type, false);
      for (const fn of docBubbleListeners) {
        fn(evt);
        if (evt._immediateStopped) break;
      }
      return !evt.defaultPrevented;
    }
    click(extra = {}) {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', ...extra });
    }
    matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((sel) => matchSimpleSelector(this, sel));
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const res = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(selector)) res.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return res;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchSingleToken(el, token) {
    let rest = token.trim();
    if (!rest) return false;
    const notRe = /:not\(([^)]+)\)/g;
    let mNot;
    while ((mNot = notRe.exec(rest)) !== null) {
      if (matchSingleToken(el, mNot[1])) return false;
    }
    rest = rest.replace(notRe, '');
    const attrRe = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g;
    let mAttr;
    while ((mAttr = attrRe.exec(rest)) !== null) {
      const attrName = mAttr[1].trim();
      const op = mAttr[2] || '';
      const expected = mAttr[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(expected)) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.startsWith(expected)) return false;
      } else if (op === '$=') {
        if (actual === null || !actual.endsWith(expected)) return false;
      }
    }
    rest = rest.replace(attrRe, '');
    const classRe = /\.([a-zA-Z0-9_-]+)/g;
    let mCls;
    while ((mCls = classRe.exec(rest)) !== null) {
      if (!el.classList.contains(mCls[1])) return false;
    }
    rest = rest.replace(classRe, '');
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    let mId;
    while ((mId = idRe.exec(rest)) !== null) {
      if (el.id !== mId[1]) return false;
    }
    rest = rest.replace(idRe, '').trim();
    if (rest && rest !== '*') {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    return true;
  }

  function matchSimpleSelector(el, sel) {
    const tokens = sel.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    if (!matchSingleToken(el, tokens[tokens.length - 1])) return false;
    if (tokens.length === 1) return true;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let matched = false;
      while (cur) {
        if (matchSingleToken(cur, tokens[i])) {
          matched = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!matched) return false;
    }
    return true;
  }

  const docListeners = [];
  const winListeners = [];
  const win = {
    innerWidth: 1280,
    innerHeight: 820,
    location: { pathname: '/', search: '', href: 'http://localhost/' },
    history: {
      pushState(_s, _t, url) {
        win.location.pathname = url;
      }
    },
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    addEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      winListeners.push({ type, fn, capture: isCap });
    },
    removeEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      const idx = winListeners.findIndex((x) => x.type === type && x.fn === fn && x.capture === isCap);
      if (idx >= 0) winListeners.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const h of winListeners.slice()) {
        if (h.type === ev.type) h.fn(ev);
      }
      return !ev.defaultPrevented;
    },
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    _getListeners(type, capture) {
      return docListeners.filter((x) => x.type === type && x.capture === Boolean(capture)).map((x) => x.fn);
    },
    createElement(tag) { return new MiniElement(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      docListeners.push({ type, fn, capture: isCap });
    },
    removeEventListener(type, fn, capture = false) {
      const isCap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      const idx = docListeners.findIndex((x) => x.type === type && x.fn === fn && x.capture === isCap);
      if (idx >= 0) docListeners.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const evt = {
        bubbles: true,
        cancelable: true,
        defaultPrevented: false,
        _stopped: false,
        _immediateStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        stopImmediatePropagation() { this._stopped = true; this._immediateStopped = true; },
        ...ev
      };
      for (const h of docListeners.slice()) {
        if (h.type === evt.type && h.capture) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
      }
      if (evt._stopped) return !evt.defaultPrevented;
      for (const h of docListeners.slice()) {
        if (h.type === evt.type && !h.capture) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
      }
      return !evt.defaultPrevented;
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.activeElement = doc.body;
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, win };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); }
  };
}

function createDeepFiberChain(depth, providerProps) {
  let walkCount = 0;
  const rootNode = { memoizedProps: providerProps, return: null };
  let cur = rootNode;
  for (let i = 0; i < depth; i += 1) {
    const nextParent = cur;
    const node = { memoizedProps: {} };
    Object.defineProperty(node, 'return', {
      enumerable: true,
      get() {
        walkCount += 1;
        return nextParent;
      }
    });
    cur = node;
  }
  return {
    leafFiber: cur,
    getWalkCount: () => walkCount,
    resetWalkCount: () => { walkCount = 0; }
  };
}

function createNativeRow(doc, id, title, pinned = false) {
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', id);
  row.setAttribute('data-pinned', pinned ? 'true' : 'false');
  const titleEl = doc.createElement('span');
  titleEl.setAttribute('data-testid', 'conversation-title');
  titleEl.textContent = title;
  const actions = doc.createElement('div');
  actions.className = 'agy-row-actions';
  const archBtn = doc.createElement('button');
  archBtn.setAttribute('data-testid', 'conversation-archive-button');
  archBtn.setAttribute('aria-label', 'Archive');
  const kebabBtn = doc.createElement('button');
  kebabBtn.setAttribute('data-testid', 'conversation-kebab');
  actions.appendChild(archBtn);
  actions.appendChild(kebabBtn);
  row.appendChild(titleEl);
  row.appendChild(actions);
  return { row, archBtn, kebabBtn, actions };
}

test('R12-05.1: extractHostSidebarContext memoizes within same frame across sidebar-status & sidebar-recent and invalidates on Redux state ref, visible row count, container swap & TTL', async () => {
  const { doc, win } = createInteractiveMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  let reduxState = {
    trajectorySummaries: {
      summaries: {
        s1: { summary: 'First Session', lastModifiedTime: base + 30000 },
        s2: { summary: 'Second Session', lastModifiedTime: base + 20000 }
      }
    }
  };
  const mockStore = { getState: () => reduxState };
  const chain = createDeepFiberChain(64, { value: { store: mockStore } });

  const wrap = doc.createElement('div');
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  sb.__reactFiber$test = chain.leafFiber;
  const r1 = createNativeRow(doc, 's1', 'First Session');
  sb.appendChild(r1.row);
  wrap.appendChild(sb);
  doc.body.appendChild(wrap);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_review', updatedAt: base + 30000, source: 'manual' }
  }));

  const statsBefore = AGSidebarStatus.getHostSidebarContextCacheStats();
  const ctx1 = AGSidebarStatus.extractHostSidebarContext(doc);
  const walksAfterFirst = chain.getWalkCount();
  assert.ok(walksAfterFirst >= 64);

  const ctx2 = AGSidebarStatus.extractHostSidebarContext(doc);
  assert.strictEqual(ctx2, ctx1);
  assert.equal(chain.getWalkCount(), walksAfterFirst);
  assert.equal(AGSidebarStatus.getHostSidebarContextCacheStats().hits, statsBefore.hits + 1);

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true
  });
  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5
  });
  chain.resetWalkCount();
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  statusCtrl.start();
  const walksAfterStatus = chain.getWalkCount();
  assert.ok(walksAfterStatus >= 64);
  recentCtrl.start();
  assert.equal(chain.getWalkCount(), walksAfterStatus);

  reduxState = {
    trajectorySummaries: {
      summaries: {
        ...reduxState.trajectorySummaries.summaries,
        s3: { summary: 'Third Session', lastModifiedTime: base + 50000 }
      }
    }
  };
  const ctxAfterStateChange = AGSidebarStatus.extractHostSidebarContext(doc);
  assert.notStrictEqual(ctxAfterStateChange, ctx1);
  assert.ok(ctxAfterStateChange.unarchivedIds.includes('s3'));
  const walksAfterStateChange = chain.getWalkCount();
  assert.ok(walksAfterStateChange > walksAfterStatus);

  const r2 = createNativeRow(doc, 's2', 'Second Session');
  sb.appendChild(r2.row);
  const ctxAfterRowCountChange = AGSidebarStatus.extractHostSidebarContext(doc);
  assert.notStrictEqual(ctxAfterRowCountChange, ctxAfterStateChange);
  assert.ok(chain.getWalkCount() > walksAfterStateChange);

  const walksBeforeTtl = chain.getWalkCount();
  await new Promise((r) => setTimeout(r, 28));
  const ctxAfterTtl = AGSidebarStatus.extractHostSidebarContext(doc);
  assert.notStrictEqual(ctxAfterTtl, ctxAfterRowCountChange);
  assert.ok(chain.getWalkCount() > walksBeforeTtl);

  statusCtrl.dispose();
  recentCtrl.dispose();

  const emptyDom = createInteractiveMiniDom();
  const emptyChain = createDeepFiberChain(40, { value: { store: mockStore } });
  const emptySb = emptyDom.doc.createElement('div');
  emptySb.setAttribute('data-testid', 'conversation-list-sidebar');
  emptySb.__reactFiber$empty = emptyChain.leafFiber;
  emptyDom.doc.body.appendChild(emptySb);
  const emptyStatusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: emptyDom.doc,
    window: emptyDom.win,
    storage: createMemoryStorage(),
    iconEnabled: true,
    filterBarEnabled: true
  });
  emptyStatusCtrl.start();
  assert.equal(emptyChain.getWalkCount(), 0);
  emptyStatusCtrl.dispose();
});

test('R12-05.2: resolveActiveRouteSessionId parses 2.43.1 split-pane focused query param, JSON-quoted values, _new sentinel and TSR router state', () => {
  const { doc, win } = createInteractiveMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  win.location.pathname = '/c/left-pane-1';
  win.location.search = '?focused=right-pane-2';
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), 'right-pane-2');

  win.location.search = '?focused=%22right-pane-quoted%22';
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), 'right-pane-quoted');

  win.location.search = '?focused=_new';
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), '');

  win.location.search = '';
  win.__TSR_ROUTER__ = {
    state: {
      location: {
        pathname: '/c/left-pane-1',
        search: { focused: 'router-focused-pane' }
      }
    }
  };
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), 'router-focused-pane');

  win.__TSR_ROUTER__.state.location.search = { focused: '_new' };
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), '');

  delete win.__TSR_ROUTER__;
  win.location.pathname = '/c/single-pane-id';
  win.location.search = '';
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(win), 'single-pane-id');

  const wrap = doc.createElement('div');
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  sb.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                'left-pane-1': { summary: 'Left Pane', lastModifiedTime: base + 20000 },
                'right-pane-2': { summary: 'Right Pane', lastModifiedTime: base + 30000 }
              }
            }
          })
        }
      }
    },
    return: null
  };
  wrap.appendChild(sb);
  doc.body.appendChild(wrap);

  win.location.pathname = '/c/left-pane-1';
  win.location.search = '?focused=right-pane-2';

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5
  });
  recentCtrl.start();
  const rightRow = recentCtrl.getSectionEl().querySelector('[data-cascade-id="right-pane-2"]');
  const leftRow = recentCtrl.getSectionEl().querySelector('[data-cascade-id="left-pane-1"]');
  assert.equal(rightRow?.getAttribute('data-selected'), 'true');
  assert.equal(leftRow?.getAttribute('data-selected'), 'false');
  recentCtrl.dispose();
});

test('R12-05.3: onDocArchiveActionClick ignores settings/dialog delete buttons and only reacts to sidebar container or host conversation menu actions', async () => {
  const { doc, win } = createInteractiveMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  const wrap = doc.createElement('div');
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  const { row, archBtn } = createNativeRow(doc, 's1', 'Target Session');
  sb.appendChild(row);
  wrap.appendChild(sb);
  doc.body.appendChild(wrap);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_review', updatedAt: base, source: 'manual' }
  }));

  const scheduledCallbacks = [];
  win.setTimeout = (cb, ms) => {
    const id = scheduledCallbacks.length + 1;
    scheduledCallbacks.push({ id, cb, ms, cleared: false });
    return id;
  };
  win.clearTimeout = (id) => {
    const rec = scheduledCallbacks.find((x) => x.id === id);
    if (rec) rec.cleared = true;
  };

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true
  });
  statusCtrl.start();

  const settingsDialog = doc.createElement('div');
  settingsDialog.setAttribute('role', 'dialog');
  settingsDialog.setAttribute('data-testid', 'settings-dialog');
  const settingsDeleteBtn = doc.createElement('button');
  settingsDeleteBtn.textContent = '删除账号';
  settingsDialog.appendChild(settingsDeleteBtn);
  doc.body.appendChild(settingsDialog);

  const genericModal = doc.createElement('div');
  genericModal.setAttribute('role', 'dialog');
  const modalArchiveBtn = doc.createElement('button');
  modalArchiveBtn.textContent = 'Archive logs';
  genericModal.appendChild(modalArchiveBtn);
  doc.body.appendChild(genericModal);

  const nonConvMenu = doc.createElement('div');
  nonConvMenu.setAttribute('role', 'menu');
  const nonConvEdit = doc.createElement('div');
  nonConvEdit.setAttribute('role', 'menuitem');
  nonConvEdit.textContent = '编辑配置';
  const nonConvDel = doc.createElement('div');
  nonConvDel.setAttribute('role', 'menuitem');
  nonConvDel.textContent = '删除';
  nonConvMenu.appendChild(nonConvEdit);
  nonConvMenu.appendChild(nonConvDel);
  doc.body.appendChild(nonConvMenu);

  const beforeIrrelevantCount = scheduledCallbacks.filter((x) => x.ms === 360).length;
  settingsDeleteBtn.click();
  modalArchiveBtn.click();
  nonConvDel.click();
  assert.equal(scheduledCallbacks.filter((x) => x.ms === 360).length, beforeIrrelevantCount);

  archBtn.click();
  assert.equal(scheduledCallbacks.filter((x) => x.ms === 360).length, beforeIrrelevantCount + 1);

  const hostConvMenu = doc.createElement('div');
  hostConvMenu.setAttribute('role', 'menu');
  const pinItem = doc.createElement('div');
  pinItem.setAttribute('role', 'menuitem');
  pinItem.setAttribute('data-testid', 'conversation-pin-menu-item');
  pinItem.textContent = '置顶会话';
  const deleteItem = doc.createElement('div');
  deleteItem.setAttribute('role', 'menuitem');
  deleteItem.textContent = '删除';
  hostConvMenu.appendChild(pinItem);
  hostConvMenu.appendChild(deleteItem);
  doc.body.appendChild(hostConvMenu);

  deleteItem.click();
  assert.equal(scheduledCallbacks.filter((x) => x.ms === 360).length, beforeIrrelevantCount + 2);

  statusCtrl.dispose();
});

test('R12-06.1: sidebar-recent submenu moves focus in, wraps ArrowDown/ArrowUp, stops Escape propagation & restores trigger focus, preserves PR #544 outside alignment, and auto-closes detached-native via bounded watchdog', async () => {
  const { doc, win } = createInteractiveMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  const wrap = doc.createElement('div');
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  sb._rect = { left: 0, top: 0, right: 256, bottom: 760, width: 256, height: 760 };
  sb.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                c1: { summary: 'Alpha', lastModifiedTime: base + 10000 }
              }
            }
          })
        }
      }
    },
    return: null
  };
  wrap.appendChild(sb);
  doc.body.appendChild(wrap);

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5,
    detachedSubmenuIdleMs: 60,
    detachedSubmenuMaxMs: 180
  });
  ctrl.start();

  const sec = ctrl.getSectionEl();
  sec._rect = { left: 0, top: 48, right: 256, bottom: 180, width: 256, height: 132 };
  const cfgBtn = sec.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');
  cfgBtn._rect = { left: 220, top: 52, right: 244, bottom: 76, width: 24, height: 24 };

  cfgBtn.click();
  const submenu = ctrl.getSubmenuEl();
  assert.ok(submenu);
  assert.equal(parseInt(submenu.style.left, 10) >= 262, true);

  const focusables = Array.from(submenu.querySelectorAll('button')).filter((b) => !b.disabled);
  assert.ok(focusables.length >= 6);
  assert.strictEqual(doc.activeElement, focusables[0]);

  focusables[0].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.strictEqual(doc.activeElement, focusables[1]);

  focusables[1].dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.strictEqual(doc.activeElement, focusables[0]);

  focusables[0].dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.strictEqual(doc.activeElement, focusables[focusables.length - 1]);

  focusables[focusables.length - 1].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.strictEqual(doc.activeElement, focusables[0]);

  let hostEscapeBubbled = false;
  doc.body.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') hostEscapeBubbled = true;
  });
  let escapeDefaultPrevented = false;
  let escapeStopped = false;
  focusables[0].dispatchEvent({
    type: 'keydown',
    key: 'Escape',
    preventDefault() { escapeDefaultPrevented = true; },
    stopPropagation() { escapeStopped = true; },
    stopImmediatePropagation() { escapeStopped = true; }
  });
  assert.equal(ctrl.getSubmenuEl(), null);
  assert.equal(escapeDefaultPrevented, true);
  assert.equal(escapeStopped, true);
  assert.equal(hostEscapeBubbled, false);
  assert.strictEqual(doc.activeElement, cfgBtn);

  const mkItem = (txt) => {
    const d = doc.createElement('div');
    d.setAttribute('role', 'menuitem');
    d.textContent = txt;
    return d;
  };
  const nativeMenu = doc.createElement('div');
  nativeMenu.setAttribute('role', 'menu');
  nativeMenu.appendChild(mkItem('分组依据 工作区'));
  nativeMenu.appendChild(mkItem('筛选器'));
  nativeMenu.appendChild(mkItem('全部标为已读'));
  doc.body.appendChild(nativeMenu);
  assert.equal(ctrl.scanNativeCustomizerMenus(), 1);
  const entry = nativeMenu.querySelector('[data-ag-recent-menu-entry="true"]');
  entry.click();
  const detSub = ctrl.getSubmenuEl();
  assert.ok(detSub);

  detSub.dispatchEvent({ type: 'pointerdown', target: detSub });
  nativeMenu.remove();
  ctrl.scanNativeCustomizerMenus();
  assert.ok(ctrl.getSubmenuEl());

  win.dispatchEvent({ type: 'pointerup' });
  await new Promise((r) => setTimeout(r, 110));
  assert.equal(ctrl.getSubmenuEl(), null);

  const nativeMenu2 = doc.createElement('div');
  nativeMenu2.setAttribute('role', 'menu');
  nativeMenu2.appendChild(mkItem('分组依据 工作区'));
  nativeMenu2.appendChild(mkItem('筛选器'));
  nativeMenu2.appendChild(mkItem('全部标为已读'));
  doc.body.appendChild(nativeMenu2);
  ctrl.scanNativeCustomizerMenus();
  const entry2 = nativeMenu2.querySelector('[data-ag-recent-menu-entry="true"]');
  entry2.click();
  const detSub2 = ctrl.getSubmenuEl();
  assert.ok(detSub2);
  detSub2.dispatchEvent({ type: 'pointerdown', target: detSub2 });
  nativeMenu2.remove();
  ctrl.scanNativeCustomizerMenus();
  assert.ok(ctrl.getSubmenuEl());

  const ticker = setInterval(() => {
    if (ctrl.getSubmenuEl()) {
      detSub2.dispatchEvent({ type: 'scroll' });
    }
  }, 25);
  try {
    await new Promise((r) => setTimeout(r, 260));
  } finally {
    clearInterval(ticker);
  }
  assert.equal(ctrl.getSubmenuEl(), null);

  ctrl.dispose();
});

test('R12-06.2: sidebar-quick-pin dispatches Escape on kebab poll timeout/cancel, resyncs after delayed pin item click, and matches zh-TW & English time badges', async () => {
  const { doc, win } = createInteractiveMiniDom();
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');

  const rTimeout = createNativeRow(doc, 't1', 'Timeout Row', false);
  const rCancel = createNativeRow(doc, 't2', 'Cancel Row', false);
  const rDelayed = createNativeRow(doc, 't3', 'Delayed Pin Row', false);
  sb.appendChild(rTimeout.row);
  sb.appendChild(rCancel.row);
  sb.appendChild(rDelayed.row);
  doc.body.appendChild(sb);

  const timeoutMenu = doc.createElement('div');
  timeoutMenu.setAttribute('role', 'menu');
  let timeoutEscapes = 0;
  timeoutMenu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      timeoutEscapes += 1;
      timeoutMenu.remove();
    }
  });
  rTimeout.kebabBtn.addEventListener('click', () => {
    doc.body.appendChild(timeoutMenu);
  });

  const timeoutTimers = [];
  const timeoutRes = AGSidebarQuickPin.invokeNativePinAction(rTimeout.row, doc, {
    setTimer: (cb) => {
      timeoutTimers.push(cb);
      return timeoutTimers.length;
    },
    clearTimer: () => {}
  });
  assert.equal(timeoutRes.method, 'kebab-fallback');
  while (timeoutTimers.length > 0) {
    const fn = timeoutTimers.shift();
    fn();
  }
  assert.equal(timeoutEscapes, 1);
  assert.equal(timeoutMenu.isConnected, false);

  const cancelMenu = doc.createElement('div');
  cancelMenu.setAttribute('role', 'menu');
  let cancelEscapes = 0;
  cancelMenu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      cancelEscapes += 1;
      cancelMenu.remove();
    }
  });
  rCancel.kebabBtn.addEventListener('click', () => {
    doc.body.appendChild(cancelMenu);
  });
  const cancelRes = AGSidebarQuickPin.invokeNativePinAction(rCancel.row, doc, {
    setTimer: () => 99,
    clearTimer: () => {}
  });
  assert.equal(cancelRes.method, 'kebab-fallback');
  cancelRes.cancel();
  assert.equal(cancelEscapes, 1);
  assert.equal(cancelMenu.isConnected, false);

  const qpCtrl = AGSidebarQuickPin.createSidebarQuickPinController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    debounceMs: 0
  });
  qpCtrl.start();

  const delayedMenu = doc.createElement('div');
  delayedMenu.setAttribute('role', 'menu');
  const pinMenuItem = doc.createElement('button');
  pinMenuItem.setAttribute('data-testid', 'conversation-pin-menu-item');
  pinMenuItem.addEventListener('click', () => {
    rDelayed.row.setAttribute('data-pinned', 'true');
    delayedMenu.remove();
  });
  delayedMenu.appendChild(pinMenuItem);
  let delayedEscapes = 0;
  delayedMenu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') delayedEscapes += 1;
  });
  rDelayed.kebabBtn.addEventListener('click', () => {
    setTimeout(() => {
      doc.body.appendChild(delayedMenu);
    }, 85);
  });

  let syncEventCount = 0;
  win.addEventListener('ag-sidebar-pin-state-sync', (ev) => {
    if (ev.detail?.cascadeId === 't3') syncEventCount += 1;
  });

  const delayedPinBtn = rDelayed.row.querySelector('button[data-ag-quick-pin="true"]');
  assert.ok(delayedPinBtn);
  assert.equal(delayedPinBtn.getAttribute('data-pinned-state'), 'false');
  delayedPinBtn.click();

  await new Promise((r) => setTimeout(r, 220));
  assert.equal(delayedEscapes, 0);
  assert.equal(syncEventCount, 1);
  assert.equal(delayedPinBtn.getAttribute('data-pinned-state'), 'true');
  assert.equal(delayedPinBtn.getAttribute('aria-pressed'), 'true');

  const validSamples = [
    '剛剛', '剛才', '5 分鐘', '3 小時', '2 週',
    '5 min', '12 mins', '2 hr', '4 hrs', '3 wk', '1 wks',
    'now', 'just now', '刚刚', '10分钟', '1小时', '2周'
  ];
  for (const sample of validSamples) {
    assert.equal(AGSidebarQuickPin.ROW_TIME_BADGE_RE.test(sample), true, sample);
  }
  const invalidSamples = ['Fix 5 min bug', 'hello world', '2026-12-25', 'pinned'];
  for (const sample of invalidSamples) {
    assert.equal(AGSidebarQuickPin.ROW_TIME_BADGE_RE.test(sample), false, sample);
  }

  const badgeRow = createNativeRow(doc, 't4', 'Locale Badge Row', false);
  const badgeNodes = ['剛剛', '5 分鐘', '2 小時', '1 週', '5 min', '3 hr', '2 wk'].map((txt) => {
    const sp = doc.createElement('span');
    sp.textContent = txt;
    badgeRow.row.appendChild(sp);
    return sp;
  });
  const nonBadge = doc.createElement('span');
  nonBadge.textContent = 'Fix 5 min bug';
  badgeRow.row.appendChild(nonBadge);
  sb.appendChild(badgeRow.row);
  qpCtrl.syncAllRows();

  for (const sp of badgeNodes) {
    assert.equal(sp.getAttribute('data-ag-row-time'), 'true', sp.textContent);
  }
  assert.equal(nonBadge.getAttribute('data-ag-row-time'), null);

  qpCtrl.dispose();
});
