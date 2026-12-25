'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

process.env.AG_METER_TEST_MODE = '1';

const core = require('../lib/meter-core');
const { buildRenderer } = require('../scripts/build-renderer');

let cachedBuiltDesktopSource = '';

function getBuiltDesktopRendererSource() {
  if (cachedBuiltDesktopSource) return cachedBuiltDesktopSource;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w22-pro1-desktop-'));
  try {
    const outFile = path.join(tmpDir, 'meter-renderer.js');
    buildRenderer({ target: 'desktop', targetFile: outFile });
    cachedBuiltDesktopSource = fs.readFileSync(outFile, 'utf8');
    return cachedBuiltDesktopSource;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createDomNode(tagName, opts = {}) {
  const attrs = new Map();
  const props = new Map();
  const listeners = new Map();
  let connected = opts.connected !== false;
  const rect = opts.rect || { left: 0, top: 0, width: 420, height: 64, right: 420, bottom: 64 };
  let closestCalls = 0;
  let convViewClosestCalls = 0;

  const node = {
    nodeType: opts.nodeType || 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    children: [],
    parentElement: null,
    parentNode: null,
    hidden: false,
    textContent: opts.textContent || '',
    style: {
      display: '',
      opacity: '',
      setProperty(k, v) { props.set(k, v); },
      removeProperty(k) { props.delete(k); },
      getPropertyValue(k) { return props.get(k) || ''; }
    },
    get isConnected() {
      if (!connected) return false;
      let cur = this.parentElement;
      while (cur) {
        if (cur._disconnected) return false;
        cur = cur.parentElement;
      }
      return true;
    },
    setDisconnected(val) {
      connected = !val;
      this._disconnected = Boolean(val);
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v || '')); },
    get className() { return attrs.get('class') || ''; },
    set className(v) { attrs.set('class', String(v || '')); },
    classList: {
      add(c) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
        if (!cur.includes(c)) cur.push(c);
        attrs.set('class', cur.join(' '));
      },
      remove(c) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c);
        attrs.set('class', cur.join(' '));
      },
      contains(c) {
        return (attrs.get('class') || '').split(/\s+/).includes(c);
      }
    },
    get nextElementSibling() {
      if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    },
    get childElementCount() {
      return this.children.filter(c => c && c.nodeType === 1).length;
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    after(sibling) {
      if (!sibling || !this.parentElement) return;
      const arr = this.parentElement.children;
      const oldIdx = arr.indexOf(sibling);
      if (oldIdx >= 0) arr.splice(oldIdx, 1);
      const myIdx = arr.indexOf(this);
      sibling.parentElement = this.parentElement;
      sibling.parentNode = this.parentElement;
      arr.splice(myIdx + 1, 0, sibling);
    },
    remove() {
      if (this.parentElement && Array.isArray(this.parentElement.children)) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
      this.parentNode = null;
      this.setDisconnected(true);
    },
    replaceChildren(...items) {
      this.children = [];
      for (const item of items) this.appendChild(item);
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return false;
    },
    matches(selector) {
      const parts = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (part === 'form' && this.tagName === 'FORM') return true;
        if (part === 'textarea' && this.tagName === 'TEXTAREA') return true;
        if (part === 'button' && this.tagName === 'BUTTON') return true;
        if (part === '.surface-composer' && this.classList.contains('surface-composer')) return true;
        if (part === '.ag-csb-pane-clone' && this.classList.contains('ag-csb-pane-clone')) return true;
        if (part === '[contenteditable="true"]' && this.getAttribute('contenteditable') === 'true') return true;
        if (part === '[data-testid="composer"]' && this.getAttribute('data-testid') === 'composer') return true;
        if (part === '[data-testid="conversation-view"]' && this.getAttribute('data-testid') === 'conversation-view') return true;
        if (part === '[data-testid="conversation-view"][data-cascade-id]' && this.getAttribute('data-testid') === 'conversation-view' && this.getAttribute('data-cascade-id')) return true;
        if (part === '[data-testid="cascade-system-message-toolbar"]' && this.getAttribute('data-testid') === 'cascade-system-message-toolbar') return true;
        if (part === '[data-pane-id]' && this.hasAttribute('data-pane-id')) return true;
        if (part.startsWith('#') && this.id === part.slice(1)) return true;
      }
      return false;
    },
    closest(selector) {
      closestCalls += 1;
      if (String(selector || '').includes('conversation-view')) {
        convViewClosestCalls += 1;
      }
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const found = [];
      const walk = (root) => {
        for (const ch of (root.children || [])) {
          if (ch && ch.nodeType === 1) {
            if (ch.matches(selector)) found.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return found;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    getBoundingClientRect() {
      return { ...rect };
    },
    getClosestCallCount() {
      return closestCalls;
    },
    getConvViewClosestCallCount() {
      return convViewClosestCalls;
    },
    resetClosestCallCount() {
      closestCalls = 0;
      convViewClosestCalls = 0;
    }
  };

  if (opts.id) node.id = opts.id;
  if (opts.className) node.className = opts.className;
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, v);
  }
  return node;
}

function createSplitPaneHarness(initialPathname, initialSearch = '') {
  const source = getBuiltDesktopRendererSource();
  const shadowElements = new Map();
  const body = createDomNode('BODY', { rect: { left: 0, top: 0, width: 1600, height: 960, right: 1600, bottom: 960 } });
  const documentElement = createDomNode('HTML', { rect: { left: 0, top: 0, width: 1600, height: 960, right: 1600, bottom: 960 } });
  documentElement.appendChild(body);
  const head = createDomNode('HEAD');
  documentElement.appendChild(head);

  const host = createDomNode('DIV', { id: 'ag-context-meter' });
  host.attachShadow = () => ({
    set innerHTML(_v) { },
    getElementById(id) {
      if (!shadowElements.has(id)) {
        shadowElements.set(id, createDomNode('DIV', { id }));
      }
      return shadowElements.get(id);
    }
  });

  const pendingFetches = [];
  const scanCalls = [];
  const intervals = [];
  const mutationObservers = [];

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, options) {
      this.observed.push({ target, options });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  let firstCreate = true;
  const doc = {
    body,
    head,
    documentElement,
    hidden: false,
    activeElement: body,
    createElement(tag) {
      if (firstCreate) {
        firstCreate = false;
        return host;
      }
      return createDomNode(tag);
    },
    getElementById(id) {
      const walk = (root) => {
        for (const ch of (root.children || [])) {
          if (ch.id === id) return ch;
          const sub = walk(ch);
          if (sub) return sub;
        }
        return null;
      };
      return walk(documentElement);
    },
    querySelectorAll(sel) {
      return body.querySelectorAll(sel);
    },
    querySelector(sel) {
      return body.querySelector(sel);
    },
    addEventListener() { },
    removeEventListener() { }
  };

  const loc = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: initialPathname,
    search: initialSearch
  };

  const sandbox = {
    location: loc,
    document: doc,
    window: {
      innerWidth: 1600,
      innerHeight: 960,
      location: loc,
      __APP_CONFIG__: { csrfToken: 'test-csrf' },
      contextMeterAPI: {
        scan(id) {
          scanCalls.push(id);
          return new Promise(() => { });
        }
      },
      addEventListener() { },
      removeEventListener() { }
    },
    innerWidth: 1600,
    innerHeight: 960,
    __AGContextMeterCore: core,
    MutationObserver: FakeMutationObserver,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() { },
    setInterval(cb) {
      intervals.push(cb);
      return intervals.length;
    },
    clearInterval() { },
    fetch(url, options) {
      pendingFetches.push({ url, options });
      return new Promise(() => { });
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  const hostBodyObserver = mutationObservers.find(
    o => o.observed.some(entry => entry.target === body && entry.options?.characterData === true)
  ) || null;

  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    body,
    doc,
    loc,
    pendingFetches,
    scanCalls,
    hostBodyObserver,
    nav(pathname, search = '') {
      loc.pathname = pathname;
      loc.search = search;
      intervals[0]();
    },
    tick() {
      intervals[0]();
    },
    dispose() {
      try { sandbox.__AGContextMeter?.dispose?.(); } catch { }
    }
  };
}

function buildComposerPaneDom(paneId, leftPx, explicitCascadeId = '') {
  const pane = createDomNode('DIV', {
    attrs: {
      'data-pane-id': paneId,
      ...(explicitCascadeId ? { 'data-cascade-id': explicitCascadeId } : {})
    },
    rect: { left: leftPx, top: 40, width: 680, height: 860, right: leftPx + 680, bottom: 900 }
  });
  const composer = createDomNode('DIV', {
    className: 'surface-composer',
    attrs: { 'data-testid': 'composer' },
    rect: { left: leftPx + 24, top: 760, width: 620, height: 96, right: leftPx + 644, bottom: 856 }
  });
  const editor = createDomNode('DIV', {
    attrs: { contenteditable: 'true' },
    rect: { left: leftPx + 36, top: 780, width: 520, height: 42, right: leftPx + 556, bottom: 822 }
  });
  const sendBtn = createDomNode('BUTTON', {
    attrs: { type: 'submit', 'aria-label': 'Send' },
    rect: { left: leftPx + 580, top: 780, width: 32, height: 32, right: leftPx + 612, bottom: 812 }
  });
  composer.appendChild(editor);
  composer.appendChild(sendBtn);
  pane.appendChild(composer);
  return { pane, composer, editor };
}

test('R22-01.1: /c/_new+<uuidB> preserves ordered _new slot, keeps sessionIds real-only, and prevents right UUID misbinding onto left blank composer', () => {
  const uuidB = '22222222-2222-4222-8222-222222222222';
  const h = createSplitPaneHarness(`/c/_new+${uuidB}`, `?focused=${uuidB}`);
  try {
    const left = buildComposerPaneDom('pane-left-blank', 40);
    const right = buildComposerPaneDom('pane-right-real', 760);
    h.body.appendChild(left.pane);
    h.body.appendChild(right.pane);
    h.tick();

    const scope = h.api.getConversationScopeStateForTest();
    assert.deepEqual(Array.from(scope.layout.paneSlots), ['_new', uuidB]);
    assert.deepEqual(Array.from(scope.layout.panes), [uuidB]);
    assert.deepEqual(Array.from(scope.layout.sessionIds), [uuidB]);
    assert.equal(scope.layout.hasBlankSplitPane, true);
    assert.equal(scope.layout.isMultiSession, true);
    assert.equal(scope.layout.focusedIsBlankPane, false);
    assert.equal(scope.layout.focusedPaneId, uuidB);
    assert.equal(scope.activeRoute, uuidB);

    const panes = h.api.discoverVisibleSessionPanesForTest();
    assert.equal(panes.length, 2);
    assert.equal(panes[0].paneIndex, 0);
    assert.equal(panes[0].sessionId, '');
    assert.equal(panes[0].isBlankSlot, true);
    assert.equal(panes[0].isFocused, false);
    assert.equal(panes[1].paneIndex, 1);
    assert.equal(panes[1].sessionId, uuidB);
    assert.equal(panes[1].isBlankSlot, false);
    assert.equal(panes[1].isFocused, true);

    assert.equal(h.scanCalls.includes('_new'), false);
    const requestedBodies = h.pendingFetches.map(req => String(req?.options?.body || ''));
    assert.equal(requestedBodies.some(b => b.includes('"_new"')), false);
  } finally {
    h.dispose();
  }
});

test('R22-01.2: /c/<uuidA>+_new?focused=_new keeps focusedPaneId null, clears stale pinnedViewRoute, and focuses blank right pane without falling back to panes[0]', () => {
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const uuidB = '22222222-2222-4222-8222-222222222222';
  const h = createSplitPaneHarness(`/c/${uuidA}+${uuidB}`, `?focused=${uuidA}`);
  try {
    const left = buildComposerPaneDom('pane-left-a', 40);
    const right = buildComposerPaneDom('pane-right-slot', 760);
    h.body.appendChild(left.pane);
    h.body.appendChild(right.pane);
    h.tick();

    assert.equal(h.api.selectConversationScopeForTest(uuidB), true);
    let scope = h.api.getConversationScopeStateForTest();
    assert.equal(scope.pinnedViewRoute, uuidB);
    assert.equal(scope.isFollowingFocus, false);

    h.nav(`/c/${uuidA}+_new`, '?focused=_new');
    scope = h.api.getConversationScopeStateForTest();
    assert.deepEqual(Array.from(scope.layout.paneSlots), [uuidA, '_new']);
    assert.deepEqual(Array.from(scope.layout.panes), [uuidA]);
    assert.deepEqual(Array.from(scope.layout.sessionIds), [uuidA]);
    assert.equal(scope.layout.isMultiSession, true);
    assert.equal(scope.layout.hasBlankSplitPane, true);
    assert.equal(scope.layout.focusedIsBlankPane, true);
    assert.equal(scope.layout.focusedPaneId, null);
    assert.equal(scope.pinnedViewRoute, null);
    assert.equal(scope.isFollowingFocus, true);
    assert.equal(scope.activeRoute, uuidA);

    const panes = h.api.discoverVisibleSessionPanesForTest();
    assert.equal(panes.length, 2);
    assert.equal(panes[0].sessionId, uuidA);
    assert.equal(panes[0].isBlankSlot, false);
    assert.equal(panes[0].isFocused, false);
    assert.equal(panes[1].sessionId, '');
    assert.equal(panes[1].isBlankSlot, true);
    assert.equal(panes[1].isFocused, true);

    assert.equal(h.api.selectConversationScopeForTest(uuidA), true);
    scope = h.api.getConversationScopeStateForTest();
    assert.equal(scope.pinnedViewRoute, uuidA);

    h.nav(`/c/${uuidA}+_new`, `?focused=${uuidA}`);
    scope = h.api.getConversationScopeStateForTest();
    assert.equal(scope.layout.focusedIsBlankPane, false);
    assert.equal(scope.layout.focusedPaneId, uuidA);
    assert.equal(scope.pinnedViewRoute, null);
    assert.equal(scope.isFollowingFocus, true);
  } finally {
    h.dispose();
  }
});

test('R22-01.3: hostDomObserver 4-slot MRU conversation-view cache eliminates right-pane closest fallback at 120Hz, promotes hits, caps at 4, and prunes detached nodes', () => {
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const uuidB = '22222222-2222-4222-8222-222222222222';
  const h = createSplitPaneHarness(`/c/${uuidA}+${uuidB}`, `?focused=${uuidB}`);
  try {
    assert.ok(h.hostBodyObserver, 'hostDomObserver must be registered on document.body');

    const makeConvPane = (id) => {
      const conv = createDomNode('DIV', { id, attrs: { 'data-testid': 'conversation-view' } });
      const msg = createDomNode('DIV', { id: `${id}-msg` });
      const textNode = createDomNode('#TEXT', { nodeType: 3 });
      conv.appendChild(msg);
      msg.appendChild(textNode);
      h.body.appendChild(conv);
      return { conv, msg, textNode };
    };

    const pane1 = makeConvPane('conv-left');
    const pane2 = makeConvPane('conv-right');

    for (let i = 0; i < 50; i++) {
      h.hostBodyObserver.cb([{ type: 'characterData', target: pane2.textNode }]);
    }
    assert.equal(pane2.msg.getConvViewClosestCallCount(), 0);
    let cacheState = h.api.getConvViewCacheStateForTest();
    assert.equal(cacheState.max, 4);
    assert.equal(cacheState.size, 2);
    assert.equal(cacheState.head, pane2.conv);
    assert.equal(cacheState.items[1], pane1.conv);

    for (let i = 0; i < 20; i++) {
      h.hostBodyObserver.cb([{ type: 'characterData', target: pane1.textNode }]);
      assert.equal(h.api.getConvViewCacheStateForTest().head, pane1.conv);
      h.hostBodyObserver.cb([{ type: 'characterData', target: pane2.textNode }]);
      assert.equal(h.api.getConvViewCacheStateForTest().head, pane2.conv);
    }
    assert.equal(pane1.msg.getConvViewClosestCallCount(), 0);
    assert.equal(pane2.msg.getConvViewClosestCallCount(), 0);

    const pane3 = makeConvPane('conv-3');
    const pane4 = makeConvPane('conv-4');
    const pane5 = makeConvPane('conv-5');

    h.hostBodyObserver.cb([{ type: 'characterData', target: pane3.textNode }]);
    h.hostBodyObserver.cb([{ type: 'characterData', target: pane3.textNode }]);
    assert.equal(pane3.msg.getConvViewClosestCallCount(), 1);

    h.hostBodyObserver.cb([{ type: 'characterData', target: pane4.textNode }]);
    h.hostBodyObserver.cb([{ type: 'characterData', target: pane4.textNode }]);
    assert.equal(pane4.msg.getConvViewClosestCallCount(), 1);

    h.hostBodyObserver.cb([{ type: 'characterData', target: pane5.textNode }]);
    h.hostBodyObserver.cb([{ type: 'characterData', target: pane5.textNode }]);
    assert.equal(pane5.msg.getConvViewClosestCallCount(), 1);

    cacheState = h.api.getConvViewCacheStateForTest();
    assert.equal(cacheState.size, 4);
    assert.equal(cacheState.head, pane5.conv);
    assert.equal(cacheState.items.includes(pane1.conv), false);

    pane5.conv.remove();
    h.hostBodyObserver.cb([{ type: 'characterData', target: pane4.textNode }]);
    cacheState = h.api.getConvViewCacheStateForTest();
    assert.equal(cacheState.items.includes(pane5.conv), false);
    assert.equal(cacheState.head, pane4.conv);
    assert.equal(cacheState.size, 3);
  } finally {
    h.dispose();
  }
});

test('R22-01.4: setSessionViewsDataForTest hook stays intact and desktop + ide builds succeed into temp AG_RENDERER_OUT', () => {
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const h = createSplitPaneHarness(`/c/${uuidA}`, `?focused=${uuidA}`);
  try {
    assert.equal(typeof h.api.setSessionViewsDataForTest, 'function');
    const stateAfterOverride = h.api.setSessionViewsDataForTest({
      sessionTitle: 'Split Pane Regression Check',
      model: 'Gemini 4 Neon',
      contextUsed: 12000,
      contextBudget: 1000000,
      sessionCalls: []
    });
    assert.ok(stateAfterOverride && typeof stateAfterOverride === 'object');
  } finally {
    h.dispose();
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w22-pro1-dual-build-'));
  try {
    const desktopOut = path.join(tmpDir, 'desktop-renderer.js');
    const ideOut = path.join(tmpDir, 'ide-renderer.js');
    const desktopRes = buildRenderer({ target: 'desktop', targetFile: desktopOut });
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(desktopRes.bytes > 100000);
    assert.ok(ideRes.bytes > 50000);
    assert.ok(fs.existsSync(desktopOut));
    assert.ok(fs.existsSync(ideOut));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
