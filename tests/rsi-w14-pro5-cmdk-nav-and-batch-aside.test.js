'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const cmdkMod = require('../src/renderer/command-palette-and-nav');
const batchMod = require('../src/renderer/session-batch-manager');

const LEFT_UUID = '11111111-1111-4111-8111-111111111111';
const RIGHT_UUID = '22222222-2222-4222-8222-222222222222';
const THIRD_UUID = '33333333-3333-4333-8333-333333333333';

function splitSelectorGroups(selector) {
  return String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function matchesSingleCompound(el, rawToken) {
  if (!el || el.nodeType !== 1) return false;
  let rest = String(rawToken || '').trim();
  if (!rest) return false;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !String(el.className || '').split(/\s+/).includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = rest.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
      if (!m) return false;
      const attrVal = el.getAttribute(m[1]);
      if (m[2] !== undefined) {
        if (attrVal !== m[2]) return false;
      } else if (attrVal === null) {
        return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const group of splitSelectorGroups(selector)) {
    if (group.includes('>')) {
      const parts = group.split('>').map((s) => s.trim()).filter(Boolean);
      if (parts.length === 2 && matchesSingleCompound(el, parts[1]) && el.parentNode && matchesSingleCompound(el.parentNode, parts[0])) {
        return true;
      }
      continue;
    }
    const parts = group.split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    if (!matchesSingleCompound(el, parts[parts.length - 1])) continue;
    if (parts.length === 1) return true;
    let cur = el.parentNode;
    let idx = parts.length - 2;
    while (cur && idx >= 0) {
      if (matchesSingleCompound(cur, parts[idx])) idx -= 1;
      cur = cur.parentNode;
    }
    if (idx < 0) return true;
  }
  return false;
}

function createNavHarness(options = {}) {
  let nowMs = 10000;
  let rafId = 1;
  let timerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const observedElements = new Set();
  const counters = {
    querySelectorAll: 0,
    getBoundingClientRect: 0,
    getComputedStyle: 0,
    setTimeout: 0,
    maxConcurrentTimers: 0,
    setTimeoutDelays: [],
    rafRequested: 0,
    rafExecuted: 0
  };

  class MockEl {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.textContent = '';
      this.innerHTML = '';
      this.value = '';
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      };
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = rect || { left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700 };
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'id' && this.id) return this.id;
      if (key === 'class' && this.className) return this.className;
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }
    hasAttribute(k) {
      return this.getAttribute(k) !== null;
    }
    removeAttribute(k) {
      const key = String(k);
      this.attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      child.parentNode = this;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(selector) {
      return matchesSelector(this, selector);
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getBoundingClientRect() {
      counters.getBoundingClientRect += 1;
      return { ...this._rect };
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
    }
    observe(el) {
      observedElements.add(el);
    }
    unobserve(el) {
      observedElements.delete(el);
    }
    disconnect() {
      observedElements.clear();
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: new MockEl('HTML', { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 }),
    head: new MockEl('HEAD'),
    body: new MockEl('BODY', { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 }),
    createElement(tag) {
      return new MockEl(tag);
    },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children || []) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.head) || walk(this.body);
    },
    querySelectorAll(selector) {
      counters.querySelectorAll += 1;
      return this.body.querySelectorAll(selector);
    },
    querySelector(selector) {
      return this.body.querySelector(selector);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatch(type, ev) {
      const list = Array.from(docListeners.get(type) || []);
      for (const fn of list) fn(ev);
    }
  };

  doc.documentElement.clientWidth = options.innerWidth || 1280;
  doc.documentElement.clientHeight = options.innerHeight || 800;

  const win = {
    innerWidth: options.innerWidth || 1280,
    innerHeight: options.innerHeight || 800,
    location: {
      pathname: options.pathname || `/c/${LEFT_UUID}`,
      search: options.search || '',
      hash: options.hash || ''
    },
    ResizeObserver: MockResizeObserver,
    getComputedStyle() {
      counters.getComputedStyle += 1;
      return {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        pointerEvents: 'auto'
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatch(type, ev) {
      const list = Array.from(winListeners.get(type) || []);
      for (const fn of list) fn(ev);
    }
  };
  doc.defaultView = win;

  const requestAnimationFrame = (cb) => {
    counters.rafRequested += 1;
    const id = rafId++;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  const setTimeoutFn = (cb, delay) => {
    counters.setTimeout += 1;
    const d = Math.max(0, Number(delay) || 0);
    counters.setTimeoutDelays.push(d);
    const id = timerId++;
    timerQueue.set(id, { id, cb, delay: d, dueAt: nowMs + d });
    if (timerQueue.size > counters.maxConcurrentTimers) {
      counters.maxConcurrentTimers = timerQueue.size;
    }
    return id;
  };
  const clearTimeoutFn = (id) => {
    timerQueue.delete(id);
  };

  return {
    MockEl,
    doc,
    win,
    counters,
    observedElements,
    rafQueue,
    timerQueue,
    now: () => nowMs,
    advanceTime(ms) {
      nowMs += ms;
    },
    advanceTimers(ms) {
      const targetNow = nowMs + Math.max(0, Number(ms) || 0);
      while (true) {
        let earliest = null;
        for (const item of timerQueue.values()) {
          if (item.dueAt <= targetNow && (!earliest || item.dueAt < earliest.dueAt || (item.dueAt === earliest.dueAt && item.id < earliest.id))) {
            earliest = item;
          }
        }
        if (!earliest) break;
        timerQueue.delete(earliest.id);
        nowMs = earliest.dueAt;
        earliest.cb();
      }
      nowMs = targetNow;
    },
    resetCounters() {
      counters.querySelectorAll = 0;
      counters.getBoundingClientRect = 0;
      counters.getComputedStyle = 0;
      counters.setTimeout = 0;
      counters.maxConcurrentTimers = timerQueue.size;
      counters.setTimeoutDelays.length = 0;
      counters.rafRequested = 0;
      counters.rafExecuted = 0;
    },
    flushRafFrame() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        counters.rafExecuted += 1;
        cb(nowMs);
      }
      return entries.length;
    },
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn
  };
}

test('R14-09 P0: navDocKeydownHandler 忽略 repeat、纯修饰键与输入区快捷键，仅真实 Escape/非输入区快捷键单帧 rAF 节流且 0 连发定时器', () => {
  const env = createNavHarness();
  const conv = new env.MockEl('MAIN', { left: 260, top: 0, right: 1260, bottom: 800, width: 1000, height: 800 });
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', LEFT_UUID);
  conv.setAttribute('data-focused', 'true');
  env.doc.body.appendChild(conv);

  const inputEl = new env.MockEl('INPUT');
  const editableEl = new env.MockEl('DIV');
  editableEl.isContentEditable = true;
  const nonEditTarget = new env.MockEl('DIV');
  env.doc.body.appendChild(inputEl);
  env.doc.body.appendChild(editableEl);
  env.doc.body.appendChild(nonEditTarget);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();
  env.flushRafFrame();
  env.resetCounters();

  env.doc.dispatch('keydown', { key: 'Control', ctrlKey: true, repeat: false, target: nonEditTarget });
  for (let i = 0; i < 30; i += 1) {
    env.doc.dispatch('keydown', { key: 'Control', ctrlKey: true, repeat: true, target: nonEditTarget });
  }
  for (const modKey of ['Meta', 'Alt', 'Shift']) {
    env.doc.dispatch('keydown', { key: modKey, metaKey: modKey === 'Meta', altKey: modKey === 'Alt', shiftKey: modKey === 'Shift', repeat: false, target: nonEditTarget });
  }
  env.doc.dispatch('keydown', { key: 'b', ctrlKey: true, repeat: true, target: nonEditTarget });
  env.doc.dispatch('keydown', { key: 'c', ctrlKey: true, repeat: false, target: inputEl });
  env.doc.dispatch('keydown', { key: 'a', metaKey: true, repeat: false, target: editableEl });

  assert.equal(env.counters.setTimeout, 0);
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  assert.equal(env.counters.getComputedStyle, 0);

  env.doc.dispatch('keydown', { key: 'b', ctrlKey: true, repeat: false, target: nonEditTarget });
  env.doc.dispatch('keydown', { key: 'Escape', repeat: false, target: nonEditTarget });
  assert.equal(env.counters.setTimeout, 0);
  assert.equal(env.counters.rafRequested, 1);
  assert.equal(env.counters.querySelectorAll, 0);

  const ran = env.flushRafFrame();
  assert.equal(ran, 1);
  assert.equal(env.counters.setTimeout, 0);

  ctrl.dispose();
});

test('R14-09 P0: 普通对话正文点击 0 连发重排，布局按钮 pointerdown+click 合并为单轮，rebind 具备存活节点与节流守卫', () => {
  const env = createNavHarness();
  const conv = new env.MockEl('MAIN', { left: 260, top: 0, right: 1260, bottom: 800, width: 1000, height: 800 });
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', LEFT_UUID);
  conv.setAttribute('data-focused', 'true');
  const viewport = new env.MockEl('DIV');
  viewport.setAttribute('data-testid', 'autoscroll-viewport');
  const msg = new env.MockEl('DIV');
  msg.setAttribute('data-testid', 'assistant-message');
  const prosePara = new env.MockEl('P');
  prosePara.textContent = 'plain assistant prose';
  msg.appendChild(prosePara);
  viewport.appendChild(msg);
  conv.appendChild(viewport);
  env.doc.body.appendChild(conv);

  const sidebarToggleBtn = new env.MockEl('BUTTON');
  sidebarToggleBtn.setAttribute('data-testid', 'toggle-sidebar-btn');
  env.doc.body.appendChild(sidebarToggleBtn);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();
  env.flushRafFrame();
  assert.equal(env.observedElements.has(conv), true);
  env.resetCounters();

  for (let i = 0; i < 15; i += 1) {
    env.advanceTime(12);
    env.doc.dispatch('pointerdown', { target: prosePara });
    env.doc.dispatch('click', { target: prosePara });
  }
  assert.equal(env.counters.setTimeout, 0);
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  assert.equal(env.counters.getComputedStyle, 0);

  env.doc.dispatch('pointerdown', { target: sidebarToggleBtn });
  assert.equal(env.counters.setTimeout, 0);
  assert.equal(env.counters.querySelectorAll, 0);

  env.doc.dispatch('click', { target: sidebarToggleBtn });
  assert.equal(env.counters.setTimeout, 1);
  assert.equal(env.timerQueue.size, 1);
  assert.equal(env.counters.maxConcurrentTimers, 1);
  assert.deepEqual(env.counters.setTimeoutDelays, [60]);
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  assert.equal(env.counters.getComputedStyle, 0);

  env.advanceTime(20);
  env.doc.dispatch('click', { target: sidebarToggleBtn });
  assert.equal(env.counters.setTimeout, 1);
  assert.equal(env.timerQueue.size, 1);
  assert.equal(env.counters.maxConcurrentTimers, 1);

  env.flushRafFrame();
  conv._rect = { left: 180, top: 0, right: 1120, bottom: 800, width: 940, height: 800 };
  env.advanceTimers(40);
  assert.equal(env.counters.setTimeout, 2);
  assert.equal(env.timerQueue.size, 1);
  assert.deepEqual(env.counters.setTimeoutDelays, [60, 120]);
  assert.equal(ctrl.syncNavCapsuleGeometry().rightPx, 172);

  conv._rect = { left: 80, top: 0, right: 980, bottom: 800, width: 900, height: 800 };
  env.advanceTimers(120);
  assert.equal(env.counters.setTimeout, 3);
  assert.equal(env.timerQueue.size, 1);
  assert.deepEqual(env.counters.setTimeoutDelays, [60, 120, 160]);
  assert.equal(ctrl.syncNavCapsuleGeometry().rightPx, 300);

  env.advanceTimers(160);
  assert.equal(env.counters.setTimeout, 3);
  assert.equal(env.timerQueue.size, 0);
  assert.equal(env.counters.maxConcurrentTimers, 1);

  env.advanceTimers(400);
  assert.equal(env.counters.setTimeout, 3);
  assert.equal(env.timerQueue.size, 0);

  ctrl.openBookmarksPanel();
  assert.equal(ctrl.getState().bookmarksPanelOpen, true);
  env.doc.dispatch('pointerdown', { target: prosePara });
  assert.equal(ctrl.getState().bookmarksPanelOpen, false);

  env.doc.body.removeChild(conv);
  const nextConv = new env.MockEl('MAIN', { left: 260, top: 0, right: 1260, bottom: 800, width: 1000, height: 800 });
  nextConv.setAttribute('data-testid', 'conversation-view');
  nextConv.setAttribute('data-cascade-id', RIGHT_UUID);
  nextConv.setAttribute('data-focused', 'true');
  env.doc.body.appendChild(nextConv);

  env.advanceTime(500);
  env.doc.dispatch('click', { target: sidebarToggleBtn });
  env.flushRafFrame();
  assert.equal(env.observedElements.has(conv), false);
  assert.equal(env.observedElements.has(nextConv), true);

  ctrl.dispose();
});

test('R14-10 P1: 兼容 2.43.1 双栏路由 focused UUID 提取、+ 脏串净化及切换左右窗格立即刷新导航作用域', () => {
  const env = createNavHarness({
    pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`,
    search: `?focused=${RIGHT_UUID}`
  });

  const savedTags = [];
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    observeLayout: false,
    observeChat: false,
    searchIndex: {
      addTag: (cid, tag) => {
        savedTags.push({ cid, tags: [tag] });
        return { ok: true, cascadeId: cid, tags: [tag] };
      },
      getTagCloud: () => [],
      search: () => ({ results: [], total: 0 })
    }
  });
  ctrl.start();

  assert.equal(ctrl.extractSessionIdFromPathname(), RIGHT_UUID);
  assert.equal(ctrl.getCurrentSession().cascadeId, RIGHT_UUID);
  const initialRouteKey = ctrl.resolveSessionRouteKey();
  assert.ok(initialRouteKey.includes(RIGHT_UUID));
  assert.ok(initialRouteKey.includes(`?focused=${RIGHT_UUID}`));

  const bmRight = ctrl.toggleBookmarkAt({ stepIndex: 2, preview: 'Right pane bookmark' });
  assert.equal(bmRight.ok, true);
  assert.equal(bmRight.bookmark.cascadeId, RIGHT_UUID);
  assert.equal(bmRight.bookmark.cascadeId.includes('+'), false);

  const tagRes = ctrl.addCurrentSessionTag('split-focus');
  assert.equal(tagRes.ok, true);
  assert.equal(tagRes.cascadeId, RIGHT_UUID);
  assert.equal(savedTags[savedTags.length - 1].cid, RIGHT_UUID);

  env.win.location.search = `?focused=${LEFT_UUID}`;
  const leftRouteKey = ctrl.resolveSessionRouteKey();
  assert.notEqual(leftRouteKey, initialRouteKey);
  assert.ok(leftRouteKey.includes(`?focused=${LEFT_UUID}`));
  assert.equal(ctrl.onSessionRouteChange(), true);
  assert.equal(ctrl.getCurrentSession().cascadeId, LEFT_UUID);

  const bmLeft = ctrl.toggleBookmarkAt({ stepIndex: 1, preview: 'Left pane bookmark' });
  assert.equal(bmLeft.ok, true);
  assert.equal(bmLeft.bookmark.cascadeId, LEFT_UUID);
  assert.equal(ctrl.getBookmarks(RIGHT_UUID).length, 1);
  assert.equal(ctrl.getBookmarks(LEFT_UUID).length, 1);

  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`, search: '' } }),
    LEFT_UUID
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`, search: '?focused=default' } }),
    LEFT_UUID
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`, search: `?focused=${LEFT_UUID}+${RIGHT_UUID}` } }),
    LEFT_UUID
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`, search: '?focused=../evil' } }),
    LEFT_UUID
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: `/c/default+${THIRD_UUID}`, search: '' } }),
    THIRD_UUID
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: '/c/session-legacy-01', search: '' } }),
    'session-legacy-01'
  );
  assert.equal(
    ctrl.extractSessionIdFromPathname({ location: { pathname: '/settings', search: `?focused=${RIGHT_UUID}` } }),
    ''
  );

  ctrl.dispose();
});

test('R14-10 P1: handleKeyDown 对 isComposing 或 keyCode === 229 直接放行，保护 CJK IME 选词 Enter 与取消 Escape', () => {
  const env = createNavHarness();
  let executedCount = 0;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    observeLayout: false,
    observeChat: false,
    commandHandlers: {
      'action.export': () => { executedCount += 1; return { ok: true }; }
    }
  });
  ctrl.start();
  ctrl.openPalette();
  assert.equal(ctrl.getPaletteState().open, true);

  const makeKeyEvent = (overrides) => ({
    key: 'Enter',
    keyCode: 13,
    isComposing: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...overrides
  });

  const imeEnter1 = makeKeyEvent({ key: 'Enter', isComposing: true, keyCode: 13 });
  assert.equal(ctrl.handleKeyDown(imeEnter1), false);
  assert.equal(imeEnter1.defaultPrevented, false);
  assert.equal(ctrl.getPaletteState().open, true);
  assert.equal(executedCount, 0);

  const imeEnter2 = makeKeyEvent({ key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.handleKeyDown(imeEnter2), false);
  assert.equal(imeEnter2.defaultPrevented, false);
  assert.equal(ctrl.getPaletteState().open, true);
  assert.equal(executedCount, 0);

  const imeEsc1 = makeKeyEvent({ key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(ctrl.handleKeyDown(imeEsc1), false);
  assert.equal(imeEsc1.defaultPrevented, false);
  assert.equal(ctrl.getPaletteState().open, true);

  const imeEsc2 = makeKeyEvent({ key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.handleKeyDown(imeEsc2), false);
  assert.equal(imeEsc2.defaultPrevented, false);
  assert.equal(ctrl.getPaletteState().open, true);

  const realEsc = makeKeyEvent({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.handleKeyDown(realEsc), true);
  assert.equal(realEsc.defaultPrevented, true);
  assert.equal(ctrl.getPaletteState().open, false);

  ctrl.dispose();
});

test('左侧批量管理栏边界加固：排除右侧原生辅助面板 aside 且 .ag-sbm-ctrl-keycap font-weight 为 500', () => {
  const css = batchMod.buildSessionBatchCss();
  const keycapBlock = css.match(/\.ag-sbm-ctrl-keycap\s*\{[\s\S]*?\}/);
  assert.ok(keycapBlock, 'missing .ag-sbm-ctrl-keycap style block');
  assert.match(keycapBlock[0], /font-weight:\s*500\s*;/);
  assert.doesNotMatch(keycapBlock[0], /font-weight:\s*600\s*;/);

  const env = createNavHarness({ innerWidth: 1280, innerHeight: 800 });

  const rightAuxOpenAside = new env.MockEl('ASIDE', { left: 700, top: 0, right: 1280, bottom: 800, width: 580, height: 800 });
  rightAuxOpenAside.id = 'host-side-panel';
  rightAuxOpenAside.setAttribute('data-side-panel-open', 'true');
  const rightFocusScope = new env.MockEl('DIV', { left: 700, top: 0, right: 1280, bottom: 800, width: 580, height: 800 });
  rightFocusScope.setAttribute('data-side-panel-focus-scope', 'true');
  const rightBody = new env.MockEl('DIV');
  rightBody.setAttribute('data-side-panel-body', 'true');
  rightFocusScope.appendChild(rightBody);
  rightAuxOpenAside.appendChild(rightFocusScope);
  env.doc.body.appendChild(rightAuxOpenAside);

  const nestedAuxAside = new env.MockEl('ASIDE', { left: 760, top: 40, right: 1280, bottom: 800, width: 520, height: 760 });
  rightFocusScope.appendChild(nestedAuxAside);

  const innerBodyWrapperAside = new env.MockEl('ASIDE', { left: 100, top: 0, right: 400, bottom: 800, width: 300, height: 800 });
  const innerBodyChild = new env.MockEl('DIV');
  innerBodyChild.setAttribute('data-side-panel-body', 'true');
  innerBodyWrapperAside.appendChild(innerBodyChild);
  env.doc.body.appendChild(innerBodyWrapperAside);

  const rightHalfToolbarAside = new env.MockEl('ASIDE', { left: 960, top: 0, right: 1280, bottom: 800, width: 320, height: 800 });
  env.doc.body.appendChild(rightHalfToolbarAside);

  assert.equal(batchMod.isRightSideAuxPanelAside(rightAuxOpenAside, env.doc), true);
  assert.equal(batchMod.isRightSideAuxPanelAside(nestedAuxAside, env.doc), true);
  assert.equal(batchMod.isRightSideAuxPanelAside(innerBodyWrapperAside, env.doc), true);
  assert.equal(batchMod.isRightSideAuxPanelAside(rightHalfToolbarAside, env.doc), true);
  assert.equal(batchMod.findSidebarBatchHeaderAnchor(env.doc), null);

  const batchCtrl = batchMod.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN'
  });
  batchCtrl.start();
  assert.equal(rightAuxOpenAside.querySelector('[data-testid="ag-session-batch-header"]'), null);
  assert.equal(rightHalfToolbarAside.querySelector('[data-testid="ag-session-batch-header"]'), null);
  batchCtrl.dispose();

  const leftAside = new env.MockEl('ASIDE', { left: 0, top: 0, right: 260, bottom: 800, width: 260, height: 800 });
  leftAside.id = 'mock-left-aside';
  env.doc.body.appendChild(leftAside);
  assert.equal(batchMod.isRightSideAuxPanelAside(leftAside, env.doc), false);
  const anchorFromLeftAside = batchMod.findSidebarBatchHeaderAnchor(env.doc);
  assert.ok(anchorFromLeftAside);
  assert.equal(anchorFromLeftAside.parent, leftAside);

  const explicitLeftSidebar = new env.MockEl('DIV', { left: 0, top: 0, right: 260, bottom: 800, width: 260, height: 800 });
  explicitLeftSidebar.setAttribute('data-testid', 'left-sidebar');
  env.doc.body.appendChild(explicitLeftSidebar);
  const anchorFromExplicit = batchMod.findSidebarBatchHeaderAnchor(env.doc);
  assert.ok(anchorFromExplicit);
  assert.equal(anchorFromExplicit.parent, explicitLeftSidebar);
});
