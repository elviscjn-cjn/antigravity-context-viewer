'use strict';

/**
 * 提问导航胶囊精准跳转、嵌套消息去重、星标文档委托、虚拟列表防冲底与贴边悬停自动展开回归测试
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cmdkMod = require('../src/renderer/command-palette-and-nav.js');

function createMiniDomEnv() {
  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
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
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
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
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        const attrM = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
        if (attrM) {
          const val = this.getAttribute(attrM[1]);
          return attrM[2] !== undefined ? val === attrM[2] : val !== null;
        }
        return this.tagName === part.toUpperCase();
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

  const timers = [];
  let timerId = 1;
  const setTimeoutFn = (fn, ms) => {
    const id = timerId++;
    timers.push({ id, fn, ms, cancelled: false });
    return id;
  };
  const clearTimeoutFn = (id) => {
    for (const t of timers) if (t.id === id) t.cancelled = true;
  };
  const flushTimers = () => {
    const list = timers.splice(0, timers.length);
    for (const t of list) if (!t.cancelled) t.fn();
  };

  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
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
      return walk(this.documentElement);
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1365,
    innerHeight: 912,
    document: doc,
    localStorage,
    location: { pathname: '/c/sess-1', hash: '' },
    addEventListener() { },
    removeEventListener() { }
  };
  doc.defaultView = win;

  return { doc, win, localStorage, setTimeoutFn, clearTimeoutFn, flushTimers };
}

test('nested user-input-step inside user-message is deduplicated with monotonic step indices and working star clicks', () => {
  const env = createMiniDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const addNestedUserMsg = (label) => {
    const outer = env.doc.createElement('div');
    outer.setAttribute('data-testid', 'user-message');
    const inner = env.doc.createElement('div');
    inner.setAttribute('data-testid', 'user-input-step');
    inner.textContent = label;
    outer.appendChild(inner);
    conv.appendChild(outer);
    return { outer, inner };
  };

  const m0 = addNestedUserMsg('First question');
  const m1 = addNestedUserMsg('Second question');

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    getCurrentSession: () => ({ cascadeId: 'sess-1', title: 'Test' }),
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 0, turnIndex: 1, text: 'First question' },
      { role: 'user', stepIndex: 1, turnIndex: 2, text: 'Second question' },
      { role: 'user', stepIndex: 2, turnIndex: 3, text: 'Third question' }
    ]
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  assert.equal(env.doc.querySelectorAll('.ag-msg-star').length, 2, 'nested user-input-step must not receive duplicate star');
  assert.equal(m0.outer.getAttribute('data-ag-step-index'), '0');
  assert.equal(m1.outer.getAttribute('data-ag-step-index'), '1');
  assert.equal(m0.inner.getAttribute('data-ag-step-index'), null);
  assert.equal(m1.inner.getAttribute('data-ag-step-index'), null);

  // Append a new user message later and re-run enhanceMessageStars: stepIndex must remain monotonic (2, never reset to 0)
  const m2 = addNestedUserMsg('Third question');
  ctrl.enhanceMessageStars();
  assert.equal(env.doc.querySelectorAll('.ag-msg-star').length, 3);
  assert.equal(m2.outer.getAttribute('data-ag-step-index'), '2');

  // Clicking a message star outside #ag-cmdk-nav-root toggles bookmark via delegated doc listener
  const firstStar = m0.outer.querySelector('.ag-msg-star');
  assert.ok(firstStar);
  firstStar.click();
  assert.equal(ctrl.getBookmarks('sess-1').length, 1);
  assert.ok(firstStar.classList.contains('is-active'));

  firstStar.click();
  assert.equal(ctrl.getBookmarks('sess-1').length, 0);
  assert.equal(firstStar.classList.contains('is-active'), false);

  ctrl.dispose();
  assert.equal(env.doc.listeners.get('pointermove')?.size || 0, 0);
  assert.equal(env.doc.listeners.get('click')?.size || 0, 0);
});

test('collapsed nav capsule auto-expands on hover/proximity and collapses after grace delay without breaking T4 contract', () => {
  const env = createMiniDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    hoverCollapseDelayMs: 500,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);

  // Collapse to edge
  ctrl.setNavCapsuleCollapsed(true);
  assert.equal(cap.getAttribute('data-ag-nav-collapsed'), 'true');
  assert.equal(cap.getAttribute('data-ag-nav-hover-expanded'), 'false');
  assert.equal(cap.classList.contains('is-hover-expanded'), false);

  // Pointer approaches right edge near capsule center -> expands automatically
  env.doc.dispatchEvent({ type: 'pointermove', clientX: 1340, clientY: 456 });
  assert.equal(ctrl.isNavCapsuleHoverExpanded(), true);
  assert.equal(cap.getAttribute('data-ag-nav-hover-expanded'), 'true');
  assert.equal(cap.classList.contains('is-hover-expanded'), true);
  // Persisted collapsed state remains true so moving away tucks it back
  assert.equal(cap.getAttribute('data-ag-nav-collapsed'), 'true');

  // Mouse leaves -> collapses after grace timer fires
  cap.dispatchEvent({ type: 'mouseleave' });
  assert.equal(ctrl.isNavCapsuleHoverExpanded(), true, 'grace timer should prevent immediate jitter collapse');
  env.flushTimers();
  assert.equal(ctrl.isNavCapsuleHoverExpanded(), false);
  assert.equal(cap.getAttribute('data-ag-nav-hover-expanded'), 'false');

  // Zero infinite CSS animations & zero idle rAF
  assert.doesNotMatch(cmdkMod.buildCommandPaletteAndNavCss(), /\binfinite\b/i);
  assert.equal(ctrl.getPerfStats().hasActiveRaf, false);

  ctrl.dispose();
});

test('jumpToQuestion supports custom resolveNavigationTarget with _domEl forwarding and boundary/loading toasts', () => {
  const env = createMiniDomEnv();
  const jumps = [];
  const fakeEl = env.doc.createElement('div');
  let mode = 'target';

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    getCurrentSession: () => ({ cascadeId: 'sess-1' }),
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 0, turnIndex: 1, text: 'Q1', _domEl: fakeEl }
    ],
    resolveNavigationTarget: (dir, turns) => {
      if (mode === 'boundary') return { handled: true, boundary: true };
      if (mode === 'loading') return { handled: true, loadingOlder: true };
      return { handled: true, target: turns[0] };
    },
    onJumpToMessage: (payload) => jumps.push(payload)
  });
  ctrl.start();

  const res1 = ctrl.jumpToQuestion('prev');
  assert.equal(res1.ok, true);
  assert.equal(jumps.length, 1);
  assert.equal(jumps[0]._domEl, fakeEl);

  mode = 'loading';
  const resLoading = ctrl.jumpToQuestion('prev');
  assert.equal(resLoading.ok, true);
  assert.equal(resLoading.loadingOlder, true);
  const toast = env.doc.querySelector('[data-ag-nav-toast]');
  assert.ok(toast && toast.classList.contains('is-visible'));
  assert.ok(toast.textContent.includes('加载'));

  mode = 'boundary';
  const resBoundary = ctrl.jumpToQuestion('next');
  assert.equal(resBoundary.ok, false);
  assert.equal(resBoundary.error, 'NO_TARGET');
  assert.ok(toast.textContent.includes('最后一条'));

  env.flushTimers();
  assert.equal(toast.classList.contains('is-visible'), false);
  ctrl.dispose();
});

test('disabled nav capsule suppresses star click delegation & pointermove watchers, while obscured state toggles html[data-ag-nav-obscured]', () => {
  const env = createMiniDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const orphanStar = env.doc.createElement('button');
  orphanStar.className = 'ag-msg-star';
  orphanStar.setAttribute('data-ag-star-action', 'toggle');
  orphanStar.setAttribute('data-ag-cascade-id', 'sess-1');
  orphanStar.setAttribute('data-ag-step-index', '0');
  conv.appendChild(orphanStar);

  let enabled = false;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    isNavCapsuleEnabled: () => enabled,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    getCurrentSession: () => ({ cascadeId: 'sess-1', title: 'Test' })
  });
  ctrl.start();

  assert.equal(env.doc.listeners.get('pointermove')?.size || 0, 0, '关闭开关时不得挂载 pointermove 监听');
  assert.equal(env.doc.listeners.get('click')?.size || 0, 0, '关闭开关时不得挂载星标文档委托点击监听');
  orphanStar.click();
  assert.equal(ctrl.getBookmarks('sess-1').length, 0, '关闭开关时星标点击委托不得生效');

  // 重新开启并验证遮挡态通过 html[data-ag-nav-obscured="true"] 隐藏而非 body:has(...)
  enabled = true;
  ctrl.setNavCapsuleVisible(true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-nav-obscured'), null);

  const accountsPage = env.doc.createElement('div');
  accountsPage.id = 'ag-cm-host-accounts-page';
  accountsPage._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
  env.doc.body.appendChild(accountsPage);

  const obscuredGeo = ctrl.syncNavCapsuleGeometry();
  assert.equal(obscuredGeo.visible, false);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-nav-obscured'), 'true');

  accountsPage.remove();
  const visibleGeo = ctrl.syncNavCapsuleGeometry();
  assert.equal(visibleGeo.visible, true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-nav-obscured'), null);
  assert.doesNotMatch(cmdkMod.buildCommandPaletteAndNavCss(), /body:has\(/);

  ctrl.dispose();
});

test('src/renderer/main.js wires virtualizer-safe element-tracked scroll, nested dedup, and proper async rpJump signature', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /elNode\.parentElement\.closest\(USER_MSG_SEL\)/, 'collectNativeDomUserMessages must deduplicate nested user-input-step');
  assert.match(mainSrc, /resolveNavigationTarget:\s*\(direction,\s*turns,\s*session/, 'main.js must pass viewport-aware resolveNavigationTarget');
  assert.match(mainSrc, /const STABILIZE_MS\s*=\s*900/, 'scrollElementIntoViewport must include virtualizer drift stabilization');
  assert.match(mainSrc, /load-older-messages-button/, 'main.js must support auto-loading older messages at top boundary');
  assert.match(mainSrc, /rpJump\(\s*\{\s*cascadeId:\s*targetCid,\s*stepIndex:\s*stepIdx\s*\},\s*\{\s*document,\s*activeSessionId:\s*targetCid\s*\}\s*\)/, 'locateAndJumpToNativeMessage must be called with 2-argument signature');
});
