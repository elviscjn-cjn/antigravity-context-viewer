'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const cmdkMod = require('../src/renderer/command-palette-and-nav.js');
const { buildRenderer } = require('../scripts/build-renderer.js');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict.js');

const ROOT = path.resolve(__dirname, '..');
const SESSION_UUID = '11111111-2222-4333-8444-555555555555';

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || null;
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
          if (msg && msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else entry.resolve(msg.result);
          }
        } catch { }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }

  close() {
    try { this.ws?.close(); } catch { }
  }
}

function createHarness(opts = {}) {
  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  let nowMs = Number.isFinite(opts.startNowMs) ? opts.startNowMs : 1760000000000;
  let perfMs = Number.isFinite(opts.startPerfMs) ? opts.startPerfMs : 1000;
  const counters = {
    rafRequested: 0,
    rafCancelled: 0,
    setTimeoutCalls: 0,
    clearTimeoutCalls: 0,
    rectReads: 0,
    setTimeoutDelays: [],
    maxConcurrentTimers: 0
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    add(...tokens) {
      const s = this._set();
      for (const tok of tokens) if (tok) s.add(tok);
      this.el.className = Array.from(s).join(' ');
    }
    remove(...tokens) {
      const s = this._set();
      for (const tok of tokens) s.delete(tok);
      this.el.className = Array.from(s).join(' ');
    }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      if (!ref) return this.appendChild(ch);
      const idx = this.children.indexOf(ref);
      if (idx < 0) return this.appendChild(ch);
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.splice(idx, 0, ch);
      return ch;
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get nextElementSibling() { return this.nextSibling; }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) { for (const fn of Array.from(set)) fn(e); }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!e.stopped) {
        const docSet = this.ownerDocument?.listeners?.get?.(e.type);
        if (docSet) { for (const fn of Array.from(docSet)) fn(e); }
      }
      return !e.defaultPrevented;
    }
    getBoundingClientRect() {
      counters.rectReads += 1;
      return this._rect;
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        const subM = part.match(/^\[([a-zA-Z0-9_-]+)\*="([^"]+)"(?:\s+i)?\]$/);
        if (subM) {
          const val = this.getAttribute(subM[1]);
          return val !== null && String(val).toLowerCase().includes(subM[2].toLowerCase());
        }
        const simpleTokens = part.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\]|^[a-zA-Z0-9_-]+/g);
        if (!simpleTokens || simpleTokens.join('') !== part) return false;
        for (const tok of simpleTokens) {
          if (tok.startsWith('#')) {
            if (this.id !== tok.slice(1)) return false;
          } else if (tok.startsWith('.')) {
            if (!String(this.className || '').split(/\s+/).includes(tok.slice(1))) return false;
          } else if (tok.startsWith('[')) {
            const attrM = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
            if (!attrM) return false;
            const val = this.getAttribute(attrM[1]);
            if (attrM[2] !== undefined ? val !== attrM[2] : val === null) return false;
          } else if (this.tagName !== tok.toUpperCase()) {
            return false;
          }
        }
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  let nextRafId = 1;
  const rafQueue = new Map();
  const requestAnimationFrame = (fn) => {
    counters.rafRequested += 1;
    const id = nextRafId++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    if (rafQueue.delete(id)) counters.rafCancelled += 1;
  };
  const flushRafs = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of entries) fn();
    return entries.length;
  };

  let nextTimerId = 1;
  const timers = new Map();
  const setTimeoutFn = (fn, ms) => {
    counters.setTimeoutCalls += 1;
    const delay = Math.max(0, Number(ms) || 0);
    counters.setTimeoutDelays.push(delay);
    const id = nextTimerId++;
    timers.set(id, { id, fn, delay, dueAt: nowMs + delay });
    if (timers.size > counters.maxConcurrentTimers) counters.maxConcurrentTimers = timers.size;
    return id;
  };
  const clearTimeoutFn = (id) => {
    if (timers.delete(id)) counters.clearTimeoutCalls += 1;
  };
  const advanceBy = (deltaMs) => {
    const step = Math.max(0, Number(deltaMs) || 0);
    const targetNow = nowMs + step;
    const targetPerf = perfMs + step;
    while (true) {
      let earliest = null;
      for (const item of timers.values()) {
        if (item.dueAt <= targetNow && (!earliest || item.dueAt < earliest.dueAt || (item.dueAt === earliest.dueAt && item.id < earliest.id))) {
          earliest = item;
        }
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      const dt = Math.max(0, earliest.dueAt - nowMs);
      nowMs = earliest.dueAt;
      perfMs += dt;
      earliest.fn();
    }
    nowMs = targetNow;
    perfMs = targetPerf;
  };

  const mutationObservers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      mutationObservers.push(this);
    }
    observe(target, config) { this._targets.push({ target, config }); }
    disconnect() { this._targets = []; }
    trigger(records) { if (this._targets.length > 0) this._cb(records, this); }
  }

  const resizeObservers = [];
  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Set();
      resizeObservers.push(this);
    }
    observe(el) { this._targets.add(el); }
    unobserve(el) { this._targets.delete(el); }
    disconnect() { this._targets.clear(); }
    trigger() { if (this._targets.size > 0) this._cb([], this); }
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    hidden: false,
    visibilityState: 'visible',
    listeners: docListeners,
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      for (const fn of Array.from(docListeners.get(e.type) || [])) fn(e);
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: opts.innerWidth || 1365,
    innerHeight: opts.innerHeight || 912,
    screenX: Number.isFinite(opts.screenX) ? opts.screenX : 120,
    screenY: Number.isFinite(opts.screenY) ? opts.screenY : 80,
    document: doc,
    localStorage,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    location: {
      pathname: opts.pathname != null ? opts.pathname : '/',
      search: opts.search != null ? opts.search : '',
      hash: opts.hash != null ? opts.hash : ''
    },
    listeners: winListeners,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      for (const fn of Array.from(winListeners.get(e.type) || [])) fn(e);
    }
  };
  doc.defaultView = win;

  const resetCounters = () => {
    counters.rafRequested = 0;
    counters.rafCancelled = 0;
    counters.setTimeoutCalls = 0;
    counters.clearTimeoutCalls = 0;
    counters.rectReads = 0;
    counters.setTimeoutDelays.length = 0;
    counters.maxConcurrentTimers = timers.size;
  };

  return {
    doc,
    win,
    localStorage,
    counters,
    timers,
    rafQueue,
    mutationObservers,
    resizeObservers,
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeoutFn,
    clearTimeoutFn,
    flushRafs,
    advanceBy,
    now: () => nowMs,
    perfNow: () => perfMs,
    resetCounters
  };
}

test('R38-1: 选择计划顶层引导页无 .agy-sheet 与无对话证据时严格隐藏 .ag-nav-capsule，且 buildRootDom 初始默认隐藏', () => {
  const env = createHarness({ pathname: '/', hash: '' });
  const planPage = env.doc.createElement('div');
  planPage.className = 'choose-plan-shell';
  planPage.textContent = 'Choose a plan';
  planPage._rect = { left: 0, top: 0, right: 1365, bottom: 912, width: 1365, height: 912 };
  env.doc.body.appendChild(planPage);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({})
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'non-chat-view');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-nav-obscured'), 'true');

  const geo = ctrl.syncNavCapsuleGeometry();
  assert.equal(geo.visible, false);
  assert.equal(geo.rightPx, 12);
  assert.equal(geo.reason, 'non-chat-view');
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'non-chat-view');

  const source = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  assert.match(
    source,
    /navCapsule\.hidden = true;\s*\n\s*navCapsule\.setAttribute\('data-ag-nav-hidden-reason', isNavCapsuleEnabledNow\(\) \? 'non-chat-view' : 'disabled'\);/
  );

  ctrl.dispose();
});

test('R38-2: /login、/onboarding、/__welcome__、/choose-plan、Account verification 拦截页与空白 _new 槽位均隐藏胶囊', () => {
  const env = createHarness({ pathname: '/c/' + SESSION_UUID, hash: '' });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_UUID);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now,
    perfNow: env.perfNow
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.equal(cap.hidden, false);

  const blockedRoutes = [
    { pathname: '/login', hash: '' },
    { pathname: '/sign-in', hash: '' },
    { pathname: '/onboarding', hash: '' },
    { pathname: '/onboarding/step-2', hash: '' },
    { pathname: '/welcome', hash: '' },
    { pathname: '/__welcome__', hash: '' },
    { pathname: '/choose-plan', hash: '' },
    { pathname: '/plans', hash: '' },
    { pathname: '/pricing', hash: '' },
    { pathname: '/verify', hash: '' },
    { pathname: '/verification', hash: '' },
    { pathname: '/auth/callback', hash: '' },
    { pathname: '/', hash: '#/login' },
    { pathname: '/', hash: '#/choose-plan' },
    { pathname: '/c/' + SESSION_UUID, hash: '#/onboarding' }
  ];
  for (const routeCase of blockedRoutes) {
    env.win.location.pathname = routeCase.pathname;
    env.win.location.hash = routeCase.hash;
    const geo = ctrl.syncNavCapsuleGeometry();
    assert.equal(geo.visible, false, `${routeCase.pathname}${routeCase.hash} must hide nav capsule`);
    assert.equal(geo.reason, 'non-chat-view');
    assert.equal(cap.hidden, true);
    assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'non-chat-view');
  }

  env.win.location.pathname = '/c/' + SESSION_UUID;
  env.win.location.hash = '';
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, true);
  assert.equal(cap.hidden, false);

  const smallLoginBtn = env.doc.createElement('button');
  smallLoginBtn.setAttribute('data-testid', 'sidebar-login-button');
  smallLoginBtn._rect = { left: 16, top: 820, right: 180, bottom: 856, width: 164, height: 36 };
  env.doc.body.appendChild(smallLoginBtn);
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, true);
  assert.equal(cap.hidden, false);
  smallLoginBtn.remove();

  const verifyGate = env.doc.createElement('div');
  verifyGate.setAttribute('data-testid', 'account-verification-gate');
  verifyGate.textContent = 'Account verification is required';
  verifyGate._rect = { left: 200, top: 120, right: 1165, bottom: 780, width: 965, height: 660 };
  env.doc.body.appendChild(verifyGate);
  const geoVerifyOverlay = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoVerifyOverlay.visible, false);
  assert.equal(geoVerifyOverlay.reason, 'non-chat-view');
  assert.equal(cap.hidden, true);
  verifyGate.remove();

  const choosePlanGate = env.doc.createElement('div');
  choosePlanGate.setAttribute('data-testid', 'choose-plan-overlay');
  choosePlanGate._rect = { left: 0, top: 0, right: 1365, bottom: 912, width: 1365, height: 912 };
  env.doc.body.appendChild(choosePlanGate);
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);
  choosePlanGate.remove();

  env.win.location.pathname = '/c/_new';
  env.win.location.search = '';
  conv.removeAttribute('data-cascade-id');
  const geoBlankSlot = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoBlankSlot.visible, false);
  assert.equal(geoBlankSlot.reason, 'non-chat-view');
  assert.equal(cap.hidden, true);

  const firstMsg = env.doc.createElement('div');
  firstMsg.setAttribute('data-testid', 'user-message');
  firstMsg.textContent = 'First prompt sent';
  conv.appendChild(firstMsg);
  const geoBlankWithMsg = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoBlankWithMsg.visible, true);
  assert.equal(cap.hidden, false);

  ctrl.dispose();
});

test('R38-3: 进入真实 /c/<uuid> 会话页或具备 (a)/(b)/(c) 任一对话证据的轻量沙箱立即恢复显示', () => {
  const env = createHarness({ pathname: '/choose-plan', hash: '' });
  let mockSession = { cascadeId: '_new' };

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => mockSession
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.equal(cap.hidden, true);

  env.win.location.pathname = '/';
  mockSession = { cascadeId: '' };
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);

  env.win.location.pathname = '/c/' + SESSION_UUID;
  env.win.dispatchEvent({ type: 'popstate' });
  env.flushRafs();
  assert.equal(cap.hidden, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), null);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-nav-obscured'), null);

  env.win.location.pathname = '/';
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);

  mockSession = { cascadeId: 'sess-explicit-light' };
  const geoSessionEvidence = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoSessionEvidence.visible, true);
  assert.equal(cap.hidden, false);

  mockSession = null;
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);

  const msgEl = env.doc.createElement('div');
  msgEl.setAttribute('data-testid', 'user-message');
  msgEl.textContent = 'Hello from light sandbox';
  env.doc.body.appendChild(msgEl);
  const geoDomEvidence = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoDomEvidence.visible, true);
  assert.equal(cap.hidden, false);
  msgEl.remove();

  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);

  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_UUID);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);
  env.win.location.pathname = '/c/' + SESSION_UUID;
  const geoRealConv = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoRealConv.visible, true);
  assert.equal(geoRealConv.reason, 'conversation-pane');
  assert.equal(cap.hidden, false);

  ctrl.dispose();
});

test('R38-4: data-ag-thinking-active="true" 毛玻璃降级契约、零 backdrop-filter 过渡与深浅双主题高对比验证', async (t) => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.doesNotMatch(css, /\bwill-change\b/i);
  assert.doesNotMatch(css, /body:has\(/);

  for (const line of css.split(/\r?\n/)) {
    if (/\btransition\s*:/i.test(line)) {
      assert.doesNotMatch(line, /backdrop-filter/i);
    }
  }

  assert.match(
    css,
    /html\[data-ag-thinking-active="true"\]\s+#ag-cmdk-nav-root\s+\.ag-nav-capsule,\s*\nhtml\[data-ag-thinking-active="true"\]\s+#ag-cmdk-nav-root\s+\.ag-star-guide-popover,\s*\nhtml\[data-ag-thinking-active="true"\]\s+#ag-cmdk-nav-root\s+\.ag-nav-toast,\s*\nhtml\[data-ag-thinking-active="true"\]\s+#ag-cmdk-nav-root\s+\.ag-cp-drawer,\s*\nhtml\[data-ag-thinking-active="true"\]\s+#ag-cmdk-nav-root\s+\.ag-cp-panel\s*\{[\s\S]*?backdrop-filter:\s*none !important;[\s\S]*?-webkit-backdrop-filter:\s*none !important;[\s\S]*?background:\s*var\(--ag-cp-thinking-bg/
  );
  assert.match(css, /--ag-cp-thinking-bg:\s*rgba\(24,\s*26,\s*31,\s*0\.96\)/);
  assert.match(css, /--ag-cp-thinking-bg:\s*rgba\(248,\s*250,\s*252,\s*0\.97\)/);

  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    return;
  }

  const modCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;width:1280px;height:800px;background:#111318;">
  <div data-testid="conversation-view" data-cascade-id="${SESSION_UUID}" style="width:960px;height:800px;">
    <div data-testid="user-message" data-ag-step-index="0">Hello thinking test</div>
  </div>
  <script src="/cmdk.js"></script>
  <script>
    window.__ctrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
      document,
      window,
      lang: 'zh-CN',
      theme: 'dark',
      getCurrentSession: () => ({ cascadeId: '${SESSION_UUID}' }),
      getCurrentSessionMessages: () => [{ role: 'user', stepIndex: 0, turnIndex: 1, text: 'Hello thinking test' }]
    });
    window.__ctrl.start();
    window.__ctrl.enhanceMessageStars();
    window.__ctrl.openPalette();
    window.__ctrl.openBookmarksPanel();
    const toast = document.querySelector('[data-ag-nav-toast]');
    toast.textContent = 'Toast probe';
    toast.classList.add('is-visible');
  </script>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    if (req.url === '/cmdk.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(modCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r38-thinking-chrome-'));
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }

  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,800',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 10000);
    let stderrBuf = '';
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited ${code}: ${stderrBuf}`));
    });
  });

  const targets = await (await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'))).json();
  const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
  cdp = new MiniCdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  await cdp.evaluate(`new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => {
      if (document.querySelector('[data-ag-nav-capsule]')) return resolve(true);
      if (Date.now() - t0 > 5000) return reject(new Error('Mount timeout'));
      setTimeout(poll, 25);
    };
    poll();
  })`);

  const snap = await cdp.evaluate(`(() => {
    const selectors = [
      '.ag-nav-capsule',
      '.ag-star-guide-popover',
      '.ag-nav-toast',
      '.ag-cp-drawer',
      '.ag-cp-panel'
    ];
    const readAll = () => selectors.map((sel) => {
      const el = document.querySelector('#ag-cmdk-nav-root ' + sel);
      const cs = el ? getComputedStyle(el) : null;
      return {
        sel,
        exists: Boolean(el),
        backdropFilter: cs ? cs.backdropFilter : null,
        bg: cs ? cs.backgroundColor : null,
        color: cs ? cs.color : null
      };
    });
    const idle = readAll();
    document.documentElement.setAttribute('data-ag-thinking-active', 'true');
    const thinkingDark = readAll();
    document.getElementById('ag-cmdk-nav-root').setAttribute('data-ag-cp-theme', 'light');
    const thinkingLight = readAll();
    return { idle, thinkingDark, thinkingLight };
  })()`);

  for (const item of snap.idle) {
    assert.equal(item.exists, true, `Element ${item.sel} must exist`);
    assert.ok(String(item.backdropFilter || '').includes('blur('), `${item.sel} should keep blur when idle`);
  }
  for (const item of snap.thinkingDark) {
    assert.equal(item.backdropFilter, 'none', `${item.sel} must disable backdrop-filter during thinking (dark)`);
    assert.equal(item.bg, 'rgba(24, 26, 31, 0.96)');
    assert.equal(item.color, 'rgb(241, 244, 248)');
  }
  for (const item of snap.thinkingLight) {
    assert.equal(item.backdropFilter, 'none', `${item.sel} must disable backdrop-filter during thinking (light)`);
    assert.equal(item.bg, 'rgba(248, 250, 252, 0.97)');
    assert.equal(item.color, 'rgb(28, 33, 40)');
  }
});

test('R38-5: __AG_METER_LAST_TYPING_AT__ 打字突发礼让合并、Windows screenX=-32000 最小化零回流休眠与恢复、单链 settle 早停收敛', () => {
  const prevTypingAt = globalThis.__AG_METER_LAST_TYPING_AT__;
  const env = createHarness({ pathname: '/c/' + SESSION_UUID, screenX: 120, screenY: 80 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_UUID);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: true,
    observeLayout: false,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_UUID })
  });

  try {
    ctrl.start();
    env.flushRafs();
    env.advanceBy(1000);
    env.resetCounters();

    globalThis.__AG_METER_LAST_TYPING_AT__ = env.now();
    const batchWrap = env.doc.createElement('div');
    const pre = env.doc.createElement('pre');
    pre.textContent = 'const typingYield = 1;';
    batchWrap.appendChild(pre);
    conv.appendChild(batchWrap);
    ctrl.enqueueAddedNodes([batchWrap]);

    assert.equal(env.counters.rafRequested, 0);
    assert.equal(env.timers.size, 1);

    const proseNode = env.doc.createElement('p');
    proseNode.textContent = 'Streamed prose while typing';
    conv.appendChild(proseNode);
    const chatObs = env.mutationObservers[0];
    assert.ok(chatObs);
    chatObs.trigger([{ type: 'childList', target: conv, addedNodes: [proseNode], removedNodes: [] }]);
    chatObs.trigger([{ type: 'childList', target: conv, addedNodes: [proseNode], removedNodes: [] }]);
    env.win.dispatchEvent({ type: 'resize' });
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(env.counters.rafRequested, 0);
    assert.equal(env.counters.rectReads, 0);
    assert.ok(env.timers.size <= 3);

    env.advanceBy(260);
    assert.ok(env.counters.rafRequested >= 1);
    env.flushRafs();
    assert.equal(pre.getAttribute('data-ag-cb-enhanced'), 'true');
    assert.ok(env.counters.rectReads >= 1);

    delete globalThis.__AG_METER_LAST_TYPING_AT__;
    env.advanceBy(1000);
    env.flushRafs();
    env.resetCounters();

    globalThis.__AG_METER_LAST_TYPING_AT__ = env.perfNow();
    const perfPre = env.doc.createElement('pre');
    perfPre.textContent = 'const perfTypingYield = 2;';
    conv.appendChild(perfPre);
    ctrl.enqueueAddedNodes([perfPre]);
    assert.equal(env.counters.rafRequested, 0);
    assert.equal(env.timers.size, 1);
    env.advanceBy(260);
    assert.ok(env.counters.rafRequested >= 1);
    env.flushRafs();
    assert.equal(perfPre.getAttribute('data-ag-cb-enhanced'), 'true');

    delete globalThis.__AG_METER_LAST_TYPING_AT__;
    env.advanceBy(1000);
    env.flushRafs();
    env.resetCounters();

    env.win.screenX = -32000;
    const preMin = env.doc.createElement('pre');
    preMin.textContent = 'const minimized = true;';
    conv.appendChild(preMin);
    ctrl.enqueueAddedNodes([preMin]);
    env.win.dispatchEvent({ type: 'resize' });
    chatObs.trigger([{ type: 'childList', target: conv, addedNodes: [proseNode], removedNodes: [] }]);

    assert.equal(env.counters.rafRequested, 0);
    assert.equal(env.counters.rectReads, 0);
    assert.equal(env.timers.size, 0);
    assert.equal(preMin.getAttribute('data-ag-cb-enhanced'), null);

    env.win.screenX = 120;
    env.win.screenY = -32000;
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(env.counters.rafRequested, 0);
    assert.equal(env.counters.rectReads, 0);
    assert.equal(env.timers.size, 0);

    env.win.screenY = 80;
    env.win.dispatchEvent({ type: 'focus' });
    assert.ok(env.counters.rafRequested >= 1);
    env.flushRafs();
    assert.equal(preMin.getAttribute('data-ag-cb-enhanced'), 'true');
    assert.ok(env.counters.rectReads >= 1);

    env.advanceBy(1000);
    env.flushRafs();
    env.resetCounters();

    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(env.rafQueue.size, 1);
    assert.equal(env.timers.size, 1);
    env.win.screenX = -32000;
    env.win.dispatchEvent({ type: 'blur' });
    assert.equal(env.rafQueue.size, 0);
    assert.equal(env.timers.size, 0);

    env.win.screenX = 120;
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(env.rafQueue.size, 0);
    assert.equal(env.timers.size, 0);

    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.ok(env.rafQueue.size >= 1);
    env.flushRafs();

    env.advanceBy(1000);
    env.flushRafs();
    env.resetCounters();

    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(env.timers.size, 1);
    assert.equal(env.counters.maxConcurrentTimers, 1);
    assert.deepEqual(env.counters.setTimeoutDelays, [60]);
    env.flushRafs();
    env.advanceBy(60);
    assert.equal(env.timers.size, 0);
    assert.equal(env.counters.setTimeoutCalls, 1);
    assert.deepEqual(env.counters.setTimeoutDelays, [60]);

    env.resetCounters();
    env.win.dispatchEvent({ type: 'resize' });
    env.flushRafs();
    conv._rect = { left: 256, top: 40, right: 1200, bottom: 900, width: 944, height: 860 };
    env.advanceBy(60);
    assert.equal(env.timers.size, 1);
    assert.deepEqual(env.counters.setTimeoutDelays, [60, 120]);
    conv._rect = { left: 256, top: 40, right: 1050, bottom: 900, width: 794, height: 860 };
    env.advanceBy(120);
    assert.equal(env.timers.size, 1);
    assert.deepEqual(env.counters.setTimeoutDelays, [60, 120, 160]);
    env.advanceBy(160);
    assert.equal(env.timers.size, 0);
    assert.equal(env.counters.maxConcurrentTimers, 1);
    assert.deepEqual(env.counters.setTimeoutDelays, [60, 120, 160]);

    ctrl.dispose();
    assert.equal(env.doc.listeners.get('visibilitychange')?.size || 0, 0);
    assert.equal(env.win.listeners.get('focus')?.size || 0, 0);
    assert.equal(env.win.listeners.get('blur')?.size || 0, 0);
    assert.equal(env.timers.size, 0);
    assert.equal(env.rafQueue.size, 0);
  } finally {
    if (prevTypingAt === undefined) delete globalThis.__AG_METER_LAST_TYPING_AT__;
    else globalThis.__AG_METER_LAST_TYPING_AT__ = prevTypingAt;
    ctrl.dispose();
  }
});

test('R38-6: 双端临时构建与严格 i18n 审计零违规，且不引入禁词与非法字符', () => {
  const audit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(audit.ok, true);
  assert.equal(audit.totalViolations, 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r38-build-'));
  const prevOut = process.env.AG_RENDERER_OUT;
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.desktop.js');
    const ideOut = path.join(tmpDir, 'meter-renderer.ide.js');
    process.env.AG_RENDERER_OUT = desktopOut;
    const desktopRes = buildRenderer({ targetFile: desktopOut });
    assert.ok(desktopRes.bytes > 100000);
    process.env.AG_RENDERER_OUT = ideOut;
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(ideRes.bytes > 50000);

    const desktopCode = fs.readFileSync(desktopOut, 'utf8');
    assert.ok(desktopCode.includes('isNonChatBlockingPageOrRoute'));
    assert.ok(desktopCode.includes('hasFallbackConversationEvidence'));
    assert.ok(desktopCode.includes('isNavWindowMinimizedOrHidden'));
    assert.ok(desktopCode.includes('data-ag-thinking-active="true"'));
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  assert.ok(src.includes('isNonChatBlockingPageOrRoute'));
  assert.ok(src.includes('hasFallbackConversationEvidence'));
});
