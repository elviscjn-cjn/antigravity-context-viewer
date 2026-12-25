'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav'));
const HOST_SETTINGS_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'host-settings.js'), 'utf8');

const LEFT_UUID = '11111111-1111-4111-8111-111111111111';
const RIGHT_UUID = '22222222-2222-4222-8222-222222222222';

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

function createSplitNavHarness(options = {}) {
  let nowMs = 30000;
  let rafId = 1;
  let timerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = [];
  const counters = {
    rafRequested: 0,
    setTimeout: 0,
    setTimeoutDelays: []
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, opts) {
      this.observed.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
      this.observed.length = 0;
    }
    trigger(records) {
      if (this.disconnected) return;
      this.cb(records, this);
    }
  }

  class MockEl {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.isContentEditable = false;
      this._textContent = '';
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
      this._rect = rect || { left: 0, top: 100, right: 600, bottom: 200, width: 600, height: 100 };
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return [this._textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join('');
    }
    set textContent(v) {
      this._textContent = String(v == null ? '' : v);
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

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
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
      const set = docListeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
  };
  doc.activeElement = doc.body;
  doc.documentElement.clientWidth = 1280;
  doc.documentElement.clientHeight = 800;

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: MockMutationObserver,
    location: {
      pathname: options.pathname || `/c/${LEFT_UUID}+${RIGHT_UUID}`,
      search: options.search || '',
      hash: ''
    },
    getComputedStyle() {
      return { display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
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
  const setTimeoutFn = (cb, ms) => {
    counters.setTimeout += 1;
    counters.setTimeoutDelays.push(ms);
    const id = timerId++;
    timerQueue.set(id, { cb, ms });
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
    mutationObservers,
    now: () => nowMs,
    advanceTime(ms) { nowMs += ms; },
    resetCounters() {
      counters.rafRequested = 0;
      counters.setTimeout = 0;
      counters.setTimeoutDelays.length = 0;
    },
    flushRafFrame() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(nowMs);
      return entries.length;
    },
    flushTimers() {
      const entries = Array.from(timerQueue.entries());
      timerQueue.clear();
      for (const [, item] of entries) item.cb();
      return entries.length;
    },
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn
  };
}

function loadHostSettingsInSandbox(sandboxOverrides = {}) {
  const storageMap = new Map();
  const dispatchedEvents = [];
  const fetchCalls = [];
  const apiSaveCalls = [];

  const localStorageObj = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  const winObj = {
    location: {
      hostname: '127.0.0.1',
      protocol: 'http:',
      port: '3000',
      href: 'http://127.0.0.1:3000/'
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    __AGContextMeterLive: null,
    contextMeterAPI: null,
    ...(sandboxOverrides.window || {})
  };

  const fetchMock = async (url, init) => {
    fetchCalls.push({ url, init });
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  };

  const ctx = {
    console,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Promise,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    localStorage: localStorageObj,
    window: winObj,
    fetch: sandboxOverrides.fetch || fetchMock,
    document: {
      documentElement: { lang: 'zh-CN' },
      querySelectorAll: () => [],
      getElementById: () => null
    }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${HOST_SETTINGS_SRC}\nglobalThis.__createHostSettingsController = createHostSettingsController;`, ctx);

  return {
    createController: ctx.__createHostSettingsController,
    window: winObj,
    localStorage: localStorageObj,
    storageMap,
    dispatchedEvents,
    fetchCalls,
    apiSaveCalls
  };
}

test('R26-03: 双栏并排时 jumpToQuestion 与 refreshQuestionCountNow 严格按焦点分栏过滤 cascadeId 与 _domEl，杜绝串栏计数与错跳', () => {
  const env = createSplitNavHarness({
    pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`,
    search: ''
  });

  const leftConv = new env.MockEl('DIV', { left: 0, top: 0, right: 640, bottom: 800, width: 640, height: 800 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-cascade-id', LEFT_UUID);

  const leftEl1 = new env.MockEl('DIV');
  leftEl1.setAttribute('data-testid', 'user-message');
  const leftEl2 = new env.MockEl('DIV');
  leftEl2.setAttribute('data-testid', 'user-message');
  const leftEl3 = new env.MockEl('DIV');
  leftEl3.setAttribute('data-testid', 'user-message');
  leftConv.appendChild(leftEl1);
  leftConv.appendChild(leftEl2);
  leftConv.appendChild(leftEl3);

  const rightConv = new env.MockEl('DIV', { left: 640, top: 0, right: 1280, bottom: 800, width: 640, height: 800 });
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-cascade-id', RIGHT_UUID);
  rightConv.setAttribute('data-focused', 'true');

  const rightEl1 = new env.MockEl('DIV');
  rightEl1.setAttribute('data-testid', 'user-message');
  const rightEl2 = new env.MockEl('DIV');
  rightEl2.setAttribute('data-testid', 'user-message');
  rightConv.appendChild(rightEl1);
  rightConv.appendChild(rightEl2);

  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightConv);

  const mixedMessages = [
    { role: 'user', stepIndex: 1, turnIndex: 1, text: 'Left Q1', cascadeId: LEFT_UUID, _domEl: leftEl1 },
    { role: 'user', stepIndex: 3, turnIndex: 2, text: 'Left Q2', _domEl: leftEl2 },
    { role: 'user', stepIndex: 5, turnIndex: 3, text: 'Left Q3', cascadeId: LEFT_UUID },
    { role: 'user', stepIndex: 2, turnIndex: 1, text: 'Right Q1', _domEl: rightEl1 },
    { role: 'user', stepIndex: 8, turnIndex: 2, text: 'Right Q2', cascadeId: RIGHT_UUID, _domEl: rightEl2 }
  ];

  let currentStep = null;
  const jumps = [];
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
    getCurrentStepIndex: () => currentStep,
    getCurrentSessionMessages: () => mixedMessages,
    onJumpToMessage: (payload) => jumps.push(payload)
  });
  ctrl.start();

  assert.equal(ctrl.refreshQuestionCountNow(), 2);
  const navCap = env.doc.querySelector('[data-ag-nav-question-count]');
  assert.equal(navCap?.getAttribute('data-ag-nav-question-count'), '2');

  const jumpRightPrev = ctrl.jumpToQuestion('prev');
  assert.equal(jumpRightPrev.ok, true);
  assert.equal(jumpRightPrev.target.cascadeId, RIGHT_UUID);
  assert.equal(jumpRightPrev.target.stepIndex, 8);
  assert.equal(jumpRightPrev.target._domEl, rightEl2);

  currentStep = 8;
  const jumpRightPrev2 = ctrl.jumpToQuestion('prev');
  assert.equal(jumpRightPrev2.ok, true);
  assert.equal(jumpRightPrev2.target.cascadeId, RIGHT_UUID);
  assert.equal(jumpRightPrev2.target.stepIndex, 2);
  assert.equal(jumpRightPrev2.target._domEl, rightEl1);

  currentStep = 2;
  const jumpRightBoundary = ctrl.jumpToQuestion('prev');
  assert.equal(jumpRightBoundary.ok, false);
  assert.equal(jumpRightBoundary.error, 'NO_TARGET');

  rightConv.removeAttribute('data-focused');
  leftConv.setAttribute('data-focused', 'true');
  currentStep = null;

  assert.equal(ctrl.refreshQuestionCountNow(), 3);
  assert.equal(navCap?.getAttribute('data-ag-nav-question-count'), '3');

  const jumpLeftNext = ctrl.jumpToQuestion('next');
  assert.equal(jumpLeftNext.ok, true);
  assert.equal(jumpLeftNext.target.cascadeId, LEFT_UUID);
  assert.equal(jumpLeftNext.target.stepIndex, 1);

  currentStep = 1;
  const jumpLeftNext2 = ctrl.jumpToQuestion('next');
  assert.equal(jumpLeftNext2.ok, true);
  assert.equal(jumpLeftNext2.target.cascadeId, LEFT_UUID);
  assert.equal(jumpLeftNext2.target.stepIndex, 3);
  assert.equal(jumpLeftNext2.target._domEl, leftEl2);

  assert.equal(jumps.length, 4);
  ctrl.dispose();
});

test('R26-03: 双栏右栏 _new 空白栏聚焦时（URL ?focused=_new 或槽位焦点）计数严格为 0 且绝不跨栏跳转到左栏', () => {
  const env = createSplitNavHarness({
    pathname: `/c/${LEFT_UUID}+_new`,
    search: '?focused=_new'
  });

  const leftConv = new env.MockEl('DIV', { left: 0, top: 0, right: 640, bottom: 800, width: 640, height: 800 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-cascade-id', LEFT_UUID);
  const leftMsgEl = new env.MockEl('DIV');
  leftMsgEl.setAttribute('data-testid', 'user-message');
  leftConv.appendChild(leftMsgEl);

  const rightBlankConv = new env.MockEl('DIV', { left: 640, top: 0, right: 1280, bottom: 800, width: 640, height: 800 });
  rightBlankConv.setAttribute('data-testid', 'conversation-view');
  rightBlankConv.setAttribute('data-focused', 'true');

  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightBlankConv);

  const jumps = [];
  const staleLeftMessages = [
    { role: 'user', stepIndex: 1, turnIndex: 1, text: 'Left Q1', cascadeId: LEFT_UUID, _domEl: leftMsgEl },
    { role: 'user', stepIndex: 2, turnIndex: 2, text: 'Left Q2 raw no cascade' }
  ];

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
    getCurrentSession: () => ({ cascadeId: LEFT_UUID }),
    getCurrentSessionMessages: () => staleLeftMessages,
    onJumpToMessage: (payload) => jumps.push(payload)
  });
  ctrl.start();

  assert.equal(ctrl.getCurrentSession().cascadeId, '');
  assert.equal(ctrl.refreshQuestionCountNow(), 0);
  assert.equal(ctrl.jumpToQuestion('prev').ok, false);
  assert.equal(ctrl.jumpToQuestion('next').ok, false);
  assert.equal(jumps.length, 0);

  env.win.location.search = '';
  const ctrlSlotBlank = cmdkMod.createCommandPaletteAndNavController({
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
    getCurrentSessionMessages: () => staleLeftMessages,
    onJumpToMessage: (payload) => jumps.push(payload)
  });
  ctrlSlotBlank.start();

  assert.equal(ctrlSlotBlank.getCurrentSession().cascadeId, '');
  assert.equal(ctrlSlotBlank.refreshQuestionCountNow(), 0);
  assert.equal(ctrlSlotBlank.jumpToQuestion('prev').ok, false);
  assert.equal(jumps.length, 0);

  rightBlankConv.removeAttribute('data-focused');
  leftConv.setAttribute('data-focused', 'true');
  assert.equal(ctrlSlotBlank.getCurrentSession().cascadeId, LEFT_UUID);
  assert.equal(ctrlSlotBlank.refreshQuestionCountNow(), 2);
  const leftJump = ctrlSlotBlank.jumpToQuestion('next');
  assert.equal(leftJump.ok, true);
  assert.equal(leftJump.target.cascadeId, LEFT_UUID);

  ctrlSlotBlank.dispose();
  ctrl.dispose();
});

test('R26-03: 120Hz 几何重排减负——全屏页/隐藏胶囊键盘直接短路、排除剪贴板快捷键、navLayoutObserver 优先跳过流式聊天子树', () => {
  const env = createSplitNavHarness({
    pathname: `/c/${LEFT_UUID}`,
    search: ''
  });

  const conv = new env.MockEl('MAIN', { left: 260, top: 0, right: 1260, bottom: 800, width: 1000, height: 800 });
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', LEFT_UUID);
  conv.setAttribute('data-focused', 'true');

  const viewport = new env.MockEl('DIV');
  viewport.setAttribute('data-testid', 'autoscroll-viewport');
  const agentResp = new env.MockEl('DIV');
  agentResp.setAttribute('data-testid', 'agent-response');
  const prose = new env.MockEl('DIV');
  prose.setAttribute('class', 'prose');
  const codeBlock = new env.MockEl('CODE');
  prose.appendChild(codeBlock);
  agentResp.appendChild(prose);
  viewport.appendChild(agentResp);
  conv.appendChild(viewport);

  const nonEditTarget = new env.MockEl('DIV');
  env.doc.body.appendChild(conv);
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
    observeLayout: true,
    observeChat: false,
    observeChatDom: false
  });
  ctrl.start();
  env.flushRafFrame();
  env.flushTimers();
  env.resetCounters();

  for (const clipKey of ['c', 'a', 'v', 'x', 'C', 'A', 'V']) {
    env.doc.dispatch('keydown', { key: clipKey, ctrlKey: true, repeat: false, target: nonEditTarget });
    env.doc.dispatch('keydown', { key: clipKey, metaKey: true, repeat: false, target: nonEditTarget });
  }
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.setTimeout, 0);

  env.doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
  env.doc.dispatch('keydown', { key: 'Escape', repeat: false, target: nonEditTarget });
  env.doc.dispatch('keyup', { key: 'Escape', repeat: false, target: nonEditTarget });
  env.doc.dispatch('keydown', { key: 'b', ctrlKey: true, repeat: false, target: nonEditTarget });
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.setTimeout, 0);

  env.doc.documentElement.removeAttribute('data-om-fullpage-active');
  const navCap = env.doc.querySelector('[data-ag-nav-question-count]');
  assert.ok(navCap);
  navCap.hidden = true;
  env.doc.dispatch('keydown', { key: 'Escape', repeat: false, target: nonEditTarget });
  env.doc.dispatch('keyup', { key: 'Escape', repeat: false, target: nonEditTarget });
  env.doc.dispatch('keydown', { key: 'b', ctrlKey: true, repeat: false, target: nonEditTarget });
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.setTimeout, 0);

  navCap.hidden = false;
  env.doc.dispatch('keydown', { key: 'Escape', repeat: false, target: nonEditTarget });
  env.doc.dispatch('keyup', { key: 'Escape', repeat: false, target: nonEditTarget });
  assert.equal(env.counters.rafRequested, 2);
  assert.deepEqual(env.counters.setTimeoutDelays, [80]);
  env.flushRafFrame();
  env.flushTimers();
  env.resetCounters();

  const layoutObs = env.mutationObservers.find((o) => o.observed.some((x) => x.target === env.doc.body && x.opts && x.opts.attributes === true));
  assert.ok(layoutObs);

  const streamedSpan = new env.MockEl('SPAN');
  layoutObs.trigger([
    { type: 'childList', target: prose, addedNodes: [streamedSpan], removedNodes: [] },
    { type: 'attributes', target: codeBlock, attributeName: 'style' },
    { type: 'attributes', target: agentResp, attributeName: 'data-focused' },
    { type: 'childList', target: viewport, addedNodes: [agentResp], removedNodes: [] }
  ]);
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.setTimeout, 0);

  layoutObs.trigger([
    { type: 'attributes', target: conv, attributeName: 'data-focused' }
  ]);
  assert.equal(env.counters.rafRequested, 1);
  assert.ok(env.counters.setTimeout > 0);

  ctrl.dispose();
});

test('R26-04: computeBalancedQuotaScore 兼容双池并正式纳入 Helium/Carbon 权重，0% 耗尽核心池施加显著降权保护', () => {
  const sb = loadHostSettingsInSandbox();
  const ctrl = sb.createController({});

  const legacyAccount = {
    email: 'legacy@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 0.8 },
        { poolKey: 'shared_3p_pool', remainingFraction: 0.6 }
      ]
    }
  };
  const legacyRes = ctrl.computeBalancedQuotaScoreForTest(legacyAccount);
  assert.equal(legacyRes.valid, true);
  assert.equal(legacyRes.score, Math.round((80 * 1.0 + 60 * 0.85) / 1.85));
  assert.deepEqual(Array.from(legacyRes.detail.depletedCorePools), []);

  const heliumDepletedFull = {
    email: 'helium-empty@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 1.0 },
        { poolKey: 'shared_gemini_helium', remainingFraction: 0.0 },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 1.0 },
        { poolKey: 'shared_3p_pool', remainingFraction: 1.0 }
      ]
    }
  };

  const heliumFiveHourDepleted = {
    email: 'helium-5h-empty@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 1.0 },
        {
          poolKey: 'shared_gemini_helium',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.0 },
            { windowKey: 'weekly', remainingFraction: 0.8 }
          ]
        },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 1.0 },
        { poolKey: 'shared_3p_pool', remainingFraction: 1.0 }
      ]
    }
  };

  const balancedHealthy = {
    email: 'healthy-balanced@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 0.65 },
        { poolKey: 'shared_gemini_helium', remainingFraction: 0.65 },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 0.65 },
        { poolKey: 'shared_3p_pool', remainingFraction: 0.65 }
      ]
    }
  };

  const activeLow = {
    email: 'active-low@example.com',
    isActive: true,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 0.2 },
        { poolKey: 'shared_gemini_helium', remainingFraction: 0.2 },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 0.2 },
        { poolKey: 'shared_3p_pool', remainingFraction: 0.2 }
      ]
    }
  };

  const heliumDepletedScore = ctrl.computeBalancedQuotaScoreForTest(heliumDepletedFull);
  const helium5hScore = ctrl.computeBalancedQuotaScoreForTest(heliumFiveHourDepleted);
  const healthyScore = ctrl.computeBalancedQuotaScoreForTest(balancedHealthy);

  assert.deepEqual(Array.from(heliumDepletedScore.detail.depletedCorePools), ['shared_gemini_helium']);
  assert.deepEqual(Array.from(helium5hScore.detail.depletedCorePools), ['shared_gemini_helium']);
  assert.deepEqual(Array.from(healthyScore.detail.depletedCorePools), []);
  assert.equal(healthyScore.score, 65);
  assert.ok(heliumDepletedScore.score < healthyScore.score - 20);
  assert.ok(helium5hScore.score < healthyScore.score - 20);

  const picked = ctrl.pickBestQuotaAccountForTest([
    activeLow,
    heliumDepletedFull,
    heliumFiveHourDepleted,
    balancedHealthy
  ]);
  assert.equal(picked.bestSwitchable.acc.email, 'healthy-balanced@example.com');

  const carbonOnlyPair = {
    email: 'helium-carbon-only@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_helium', remainingFraction: 0.8 },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 0.6 }
      ]
    }
  };
  const hcScore = ctrl.computeBalancedQuotaScoreForTest(carbonOnlyPair);
  assert.equal(hcScore.valid, true);
  assert.equal(hcScore.score, Math.round((80 * 0.95 + 60 * 0.9) / (0.95 + 0.9)));
  assert.equal(hcScore.detail.heliumScore, 80);
  assert.equal(hcScore.detail.carbonScore, 60);

  const carbonDepleted = {
    email: 'carbon-empty@example.com',
    isActive: false,
    hasRefreshToken: true,
    quotaSnapshot: {
      pools: [
        { poolKey: 'shared_gemini_main', remainingFraction: 1.0 },
        { poolKey: 'shared_gemini_helium', remainingFraction: 1.0 },
        { poolKey: 'shared_gemini_carbon', remainingFraction: 0.0 },
        { poolKey: 'shared_3p_pool', remainingFraction: 1.0 }
      ]
    }
  };
  const carbonDepletedScore = ctrl.computeBalancedQuotaScoreForTest(carbonDepleted);
  assert.deepEqual(Array.from(carbonDepletedScore.detail.depletedCorePools), ['shared_gemini_carbon']);
  assert.ok(carbonDepletedScore.score < healthyScore.score - 20);
});

test('R26-04: persistQuestionNavCapsulePref 优先复用 liveSession.origin 或正确包裹 IPv6 [::1] 方括号拼装保存 URL', () => {
  const sb = loadHostSettingsInSandbox();
  const ctrl = sb.createController({});

  sb.window.__AGContextMeterLive = {
    origin: 'http://[::1]:45123/',
    port: 45123,
    token: 'tok-origin-ipv6'
  };
  ctrl.persistQuestionNavCapsulePrefForTest(false, { emitEvent: true });
  assert.equal(sb.fetchCalls.length, 1);
  assert.equal(sb.fetchCalls[0].url, 'http://[::1]:45123/save-settings');
  assert.equal(sb.fetchCalls[0].init.headers['X-AG-Context-Token'], 'tok-origin-ipv6');
  assert.equal(JSON.parse(sb.fetchCalls[0].init.body).questionNavCapsuleEnabled, false);
  assert.equal(sb.localStorage.getItem('ag_question_nav_capsule_enabled'), 'false');

  sb.fetchCalls.length = 0;
  sb.window.__AGContextMeterLive = {
    host: '::1',
    port: 46200,
    token: 'tok-host-ipv6'
  };
  ctrl.persistQuestionNavCapsulePrefForTest(true, { emitEvent: false });
  assert.equal(sb.fetchCalls.length, 1);
  assert.equal(sb.fetchCalls[0].url, 'http://[::1]:46200/save-settings');
  assert.equal(sb.fetchCalls[0].init.headers['X-AG-Context-Token'], 'tok-host-ipv6');

  assert.equal(
    ctrl.resolveLiveSaveSettingsUrlForTest({ host: '[::1]', port: 46201, token: 't' }),
    'http://[::1]:46201/save-settings'
  );
  assert.equal(
    ctrl.resolveLiveSaveSettingsUrlForTest({ origin: 'file://', host: '::1', port: 46202, token: 't' }),
    'http://[::1]:46202/save-settings'
  );
  assert.equal(
    ctrl.resolveLiveSaveSettingsUrlForTest({ origin: 'http://::1:46203', port: 46203, token: 't' }),
    'http://[::1]:46203/save-settings'
  );
  assert.equal(
    ctrl.resolveLiveSaveSettingsUrlForTest({ port: 46204, token: 't' }),
    'http://127.0.0.1:46204/save-settings'
  );

  sb.window.location.hostname = '::1';
  assert.equal(
    ctrl.resolveLiveSaveSettingsUrlForTest({ port: 46205, token: 't' }),
    'http://[::1]:46205/save-settings'
  );

  sb.fetchCalls.length = 0;
  const apiPayloads = [];
  sb.window.contextMeterAPI = {
    saveSettings: async (payload) => {
      apiPayloads.push(payload);
      return { ok: true };
    }
  };
  ctrl.persistQuestionNavCapsulePrefForTest(false, { emitEvent: false });
  assert.equal(apiPayloads.length, 1);
  assert.equal(apiPayloads[0].questionNavCapsuleEnabled, false);
  assert.equal(sb.fetchCalls.length, 0);
});
