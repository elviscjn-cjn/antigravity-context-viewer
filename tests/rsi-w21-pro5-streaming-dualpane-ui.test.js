'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const kernelXray = require('../src/renderer/kernel-xray.js');
const { createSidebarAccountController } = require('../src/renderer/sidebar-account.js');
const presetBoardUpgrades = require('../src/renderer/preset-board-upgrades.js');
const THEME_TRI_SWITCH_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');

function createDomFixture(opts = {}) {
  let qsaCalls = 0;
  let rafCalls = 0;
  let rafSeq = 1;
  const rafMap = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    add(...items) {
      for (const item of items) if (item) this._set.add(String(item));
      this._sync();
    }
    remove(...items) {
      for (const item of items) this._set.delete(String(item));
      this._sync();
    }
    toggle(item, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(item);
      if (next) this._set.add(String(item));
      else this._set.delete(String(item));
      this._sync();
      return next;
    }
    contains(item) {
      return this._set.has(String(item));
    }
    _sync() {
      this._el._className = Array.from(this._set).join(' ');
    }
    _fromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
  }

  function matchSingleSelector(el, sel) {
    const raw = String(sel || '').trim();
    if (!raw || !el || el.nodeType !== 1) return false;
    const parts = raw.split(/\s+/).filter(Boolean);
    const matchesSimple = (node, token) => {
      if (!node || node.nodeType !== 1) return false;
      let rest = token;
      const attrs = [];
      rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
        attrs.push(inner);
        return '';
      });
      const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
      if (idMatch) {
        if (node.id !== idMatch[1]) return false;
        rest = rest.replace(idMatch[0], '');
      }
      const clsMatches = Array.from(rest.matchAll(/\.([a-zA-Z0-9_-]+)/g));
      for (const cm of clsMatches) {
        if (!node.classList.contains(cm[1])) return false;
      }
      rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, '').trim();
      if (rest && rest !== '*' && node.tagName !== rest.toUpperCase()) return false;
      for (const a of attrs) {
        const m = a.match(/^([^=\]]+)(?:="([^"]*)")?$/);
        if (!m) return false;
        const v = node.getAttribute(m[1]);
        if (m[2] !== undefined) {
          if (v !== m[2]) return false;
        } else if (v === null) {
          return false;
        }
      }
      return true;
    };
    if (!matchesSimple(el, parts[parts.length - 1])) return false;
    if (parts.length === 1) return true;
    let cur = el.parentElement || el.parentNode;
    let idx = parts.length - 2;
    while (cur && idx >= 0) {
      if (matchesSimple(cur, parts[idx])) idx -= 1;
      cur = cur.parentElement || cur.parentNode;
    }
    return idx < 0;
  }

  class MockElement {
    constructor(tag, docRef) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = docRef;
      this.nodeType = 1;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MockClassList(this);
      this.style = {
        _props: new Map(),
        cssText: '',
        setProperty(k, v) { this._props.set(String(k), String(v)); },
        removeProperty(k) { this._props.delete(String(k)); },
        getPropertyValue(k) { return this._props.get(String(k)) || ''; }
      };
      this.hidden = false;
      this.disabled = false;
      this.inert = false;
      this.tabIndex = 0;
      this.value = '';
      this._text = '';
      this._innerHTML = '';
      this._rect = { left: 20, top: 20, right: 200, bottom: 52, width: 180, height: 32 };
      this.shadowRoot = null;
      this.clientWidth = 220;
      this.clientHeight = 220;
      this.offsetWidth = 220;
      this.offsetHeight = 220;
    }
    get childNodes() { return this.children; }
    get childElementCount() { return this.children.filter((c) => c.nodeType === 1).length; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children.find((c) => c.nodeType === 1) || null; }
    get nextSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) {
      if (!v) this._attrs.delete('id');
      else this._attrs.set('id', String(v));
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._fromString(this._className);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) {
          return true;
        }
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      for (const c of this.children) {
        c.parentElement = null;
        c.parentNode = null;
      }
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      for (const c of this.children) {
        c.parentElement = null;
        c.parentNode = null;
      }
      this.children = [];
      this._text = '';
      this._innerHTML = String(v ?? '');
      const stack = [this];
      const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
      let m;
      const voidTags = new Set(['input', 'img', 'br', 'hr', 'path', 'circle', 'line', 'rect', 'polygon']);
      while ((m = tokenRe.exec(this._innerHTML)) !== null) {
        if (m[4] !== undefined) {
          const top = stack[stack.length - 1];
          if (top && m[4]) {
            if (top.children.length === 0) top._text += m[4];
          }
          continue;
        }
        const closing = m[1] === '/';
        const tag = m[2].toLowerCase();
        const attrRaw = m[3] || '';
        const selfClose = /\/\s*$/.test(attrRaw) || voidTags.has(tag);
        if (closing) {
          for (let i = stack.length - 1; i >= 1; i -= 1) {
            if (stack[i].tagName === tag.toUpperCase()) {
              stack.length = i;
              break;
            }
          }
          continue;
        }
        const child = new MockElement(tag, this.ownerDocument);
        for (const am of attrRaw.matchAll(/([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g)) {
          const ak = am[1];
          const av = am[2] !== undefined ? am[2] : '';
          if (ak === 'hidden') child.hidden = true;
          else if (ak === 'disabled') child.disabled = true;
          else child.setAttribute(ak, av);
        }
        stack[stack.length - 1].appendChild(child);
        if (!selfClose) stack.push(child);
      }
    }
    attachShadow() {
      const sr = new MockElement('shadow-root', this.ownerDocument);
      sr.host = this;
      sr.activeElement = null;
      sr.getElementById = (id) => sr.querySelector(`#${id}`);
      this.shadowRoot = sr;
      return sr;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'class') this.className = val;
      if (key === 'tabindex') this.tabIndex = Number(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    getContext(kind) {
      if (kind !== '2d') return null;
      return {
        canvas: this,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        beginPath() {},
        closePath() {},
        arc() {},
        rect() {},
        roundRect() {},
        fill() {},
        stroke() {},
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1
      };
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const oldIdx = child.parentElement.children.indexOf(child);
        if (oldIdx >= 0) child.parentElement.children.splice(oldIdx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    remove() {
      const p = this.parentElement || this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => matchSingleSelector(this, part));
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch && ch.nodeType === 1) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { ...this._rect }; }
    getClientRects() { return this.hidden ? [] : [this._rect]; }
    focus() { this.ownerDocument.activeElement = this; }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
      this.dispatchEvent({ type: 'blur' });
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    getListenerCount(type) {
      return (this._listeners.get(type) || []).length;
    }
    dispatchEvent(ev) {
      const eventObj = {
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        target: this,
        currentTarget: this,
        composedPath: () => [this],
        ...ev
      };
      const list = (this._listeners.get(eventObj.type) || []).slice();
      for (const fn of list) fn(eventObj);
      return eventObj;
    }
    click() {
      this.dispatchEvent({ type: 'click' });
    }
  }

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    screenX: opts.screenX ?? 0,
    screenY: opts.screenY ?? 0,
    location: {
      pathname: opts.pathname || '/',
      search: opts.search || ''
    },
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({
      backgroundColor: 'rgb(24, 24, 27)',
      color: 'rgb(244, 244, 245)',
      display: 'flex',
      visibility: 'visible',
      opacity: '1',
      getPropertyValue: () => ''
    }),
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (...args) => clearTimeout(...args),
    requestAnimationFrame: (fn) => {
      rafCalls += 1;
      const id = rafSeq++;
      rafMap.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafMap.delete(id);
    },
    addEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const eventObj = { preventDefault() {}, stopPropagation() {}, ...ev };
      const list = (winListeners.get(eventObj.type) || []).slice();
      for (const fn of list) fn(eventObj);
      return eventObj;
    }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    createTextNode(txt) {
      return { nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null, parentNode: null };
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelector(sel) {
      return doc.body.querySelector(sel) || doc.head.querySelector(sel) || null;
    },
    querySelectorAll(sel) {
      qsaCalls += 1;
      return doc.body.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const eventObj = { preventDefault() {}, stopPropagation() {}, ...ev };
      const list = (docListeners.get(eventObj.type) || []).slice();
      for (const fn of list) fn(eventObj);
      return eventObj;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  win.document = doc;

  return {
    doc,
    win,
    MockElement,
    getQsaCalls: () => qsaCalls,
    resetQsaCalls: () => { qsaCalls = 0; },
    getRafCalls: () => rafCalls,
    resetRafCalls: () => { rafCalls = 0; },
    flushRaf: () => {
      const entries = Array.from(rafMap.entries());
      rafMap.clear();
      for (const [, fn] of entries) fn(Date.now());
    }
  };
}

test('R21-08A: kernel-xray 空命中负缓存冷却零全页扫描、忽略代码块/Markdown 流式吐字、零 aria-live 并在真实状态词出现时即时恢复', () => {
  const env = createDomFixture();
  const { doc } = env;

  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'sess-stream-only');

  const mdBody = doc.createElement('div');
  mdBody.className = 'markdown-body prose';
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.className = 'hljs language-js';
  const codeToken = doc.createElement('span');
  codeToken.textContent = 'Running';
  code.appendChild(codeToken);
  pre.appendChild(code);
  mdBody.appendChild(pre);

  for (let i = 0; i < 60; i += 1) {
    const p = doc.createElement('p');
    p.textContent = `streamed chunk ${i}`;
    mdBody.appendChild(p);
  }
  conv.appendChild(mdBody);
  doc.body.appendChild(conv);

  let fakeNow = 10000;
  let runningSnap = kernelXray.buildKernelXraySnapshot(
    { lang: 'zh-CN', sessionId: 'sess-stream-only', contextUsed: 64000, contextBudget: 200000 },
    { isRunning: true, phase: 'thinking', thinkingTps: 88 }
  );

  let observerCb = null;
  class FakeMO {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  }

  let scheduledCount = 0;
  const scheduledCallbacks = [];
  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  global.setTimeout = (fn) => {
    scheduledCount += 1;
    scheduledCallbacks.push(fn);
    return scheduledCount;
  };
  global.clearTimeout = () => {};

  try {
    const obs = kernelXray.installChatRunningBadgeObserver(doc, () => runningSnap, {
      MutationObserver: FakeMO,
      debounceMs: 120,
      emptyScanCooldownMs: 1800,
      now: () => fakeNow
    });

    assert.equal(doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);

    const qsaAfterFirstEmpty = env.getQsaCalls();
    for (let i = 1; i <= 30; i += 1) {
      fakeNow += 40;
      const nextSnap = kernelXray.buildKernelXraySnapshot(
        { lang: 'zh-CN', sessionId: 'sess-stream-only', contextUsed: 64000 + i * 120, contextBudget: 200000 },
        { isRunning: true, phase: 'thinking', thinkingTps: 88 + i }
      );
      const r = kernelXray.syncChatRunningBadge(doc, nextSnap, { nowMs: fakeNow, emptyScanCooldownMs: 1800 });
      assert.equal(r.mounted, 0);
      assert.equal(r.cacheHit, true);
      assert.equal(r.negativeCacheHit, true);
      assert.equal(r.skipped, true);
    }
    assert.equal(env.getQsaCalls(), qsaAfterFirstEmpty);

    const codeTextNode = doc.createTextNode('const status = "Running";');
    code.appendChild(codeTextNode);
    const mdParagraph = doc.createElement('p');
    mdParagraph.textContent = 'Generating markdown content';
    mdBody.appendChild(mdParagraph);

    for (let i = 0; i < 40; i += 1) {
      fakeNow += 8;
      observerCb([
        { type: 'characterData', target: codeTextNode, addedNodes: [], removedNodes: [] },
        { type: 'childList', target: code, addedNodes: [doc.createElement('span')], removedNodes: [] },
        { type: 'childList', target: mdBody, addedNodes: [mdParagraph], removedNodes: [] }
      ]);
    }
    assert.equal(scheduledCount, 0);

    const statusRow = doc.createElement('div');
    const nativeStatus = doc.createElement('span');
    nativeStatus.textContent = '正在运行';
    statusRow.appendChild(nativeStatus);
    conv.appendChild(statusRow);

    observerCb([
      { type: 'childList', target: conv, addedNodes: [statusRow], removedNodes: [] }
    ]);
    assert.equal(scheduledCount, 1);

    const pendingFn = scheduledCallbacks.pop();
    pendingFn();
    const mountedBadges = doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
    assert.equal(mountedBadges.length, 1);
    assert.equal(mountedBadges[0].getAttribute('aria-live'), null);
    assert.equal(mountedBadges[0].getAttribute('data-kx-session-id'), 'sess-stream-only');
    assert.equal(code.querySelector(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`), null);

    runningSnap = kernelXray.buildKernelXraySnapshot(
      { lang: 'zh-CN', sessionId: 'sess-stream-only', contextUsed: 70000, contextBudget: 200000 },
      { isRunning: false }
    );
    const idleRes = obs.syncNow();
    assert.equal(idleRes.mounted, 0);
    assert.equal(idleRes.cleared, 1);

    const countBeforeIdleMut = scheduledCount;
    const idleBox = doc.createElement('div');
    idleBox.textContent = 'idle footer update';
    conv.appendChild(idleBox);
    observerCb([
      { type: 'childList', target: conv, addedNodes: [idleBox], removedNodes: [] },
      { type: 'characterData', target: codeTextNode, addedNodes: [], removedNodes: [] }
    ]);
    assert.equal(scheduledCount, countBeforeIdleMut);

    obs.dispose();
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
  }
});

test('R21-08B: Antigravity 2.43.1 双栏按会话 ID 与焦点分屏严格隔离微徽章，绝不跨栏错挂且移除 aria-live', () => {
  const leftId = '11111111-2222-4333-8444-aaaaaaaaaaaa';
  const rightId = '55555555-6666-4777-8888-bbbbbbbbbbbb';
  const env = createDomFixture({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });
  const { doc, win } = env;

  const leftPane = doc.createElement('div');
  leftPane.setAttribute('data-testid', 'conversation-view');
  leftPane.setAttribute('data-cascade-id', leftId);
  leftPane.setAttribute('data-focused', 'false');
  const leftRow = doc.createElement('div');
  const leftRun = doc.createElement('span');
  leftRun.textContent = '正在运行';
  leftRow.appendChild(leftRun);
  leftPane.appendChild(leftRow);

  const rightPane = doc.createElement('div');
  rightPane.setAttribute('data-testid', 'conversation-view');
  rightPane.setAttribute('data-cascade-id', rightId);
  rightPane.setAttribute('data-focused', 'true');
  const rightRow = doc.createElement('div');
  const rightRun = doc.createElement('span');
  rightRun.textContent = 'Running';
  rightRow.appendChild(rightRun);
  rightPane.appendChild(rightRow);

  doc.body.appendChild(leftPane);
  doc.body.appendChild(rightPane);

  const rightSnap = kernelXray.buildKernelXraySnapshot(
    { lang: 'en', sessionId: rightId, contextUsed: 120000, contextBudget: 256000 },
    { isRunning: true, phase: 'thinking', thinkingTps: 92 }
  );
  const resRight = kernelXray.syncChatRunningBadge(doc, rightSnap, { window: win });
  assert.equal(resRight.mounted, 1);
  assert.equal(rightPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 1);
  assert.equal(leftPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);
  const rightBadge = rightPane.querySelector(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
  assert.equal(rightBadge.getAttribute('aria-live'), null);
  assert.equal(rightBadge.getAttribute('data-kx-session-id'), rightId);

  const leftSnap = kernelXray.buildKernelXraySnapshot(
    { lang: 'zh-CN', sessionId: leftId, contextUsed: 80000, contextBudget: 256000 },
    { isRunning: true, phase: 'tool_exec', activeToolName: 'read_file', activeToolElapsedMs: 220 }
  );
  const resLeft = kernelXray.syncChatRunningBadge(doc, leftSnap, { window: win });
  assert.equal(resLeft.mounted, 1);
  assert.equal(leftPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 1);
  assert.equal(rightPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);
  assert.equal(leftPane.querySelector(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).getAttribute('aria-live'), null);

  const foreignSnap = kernelXray.buildKernelXraySnapshot(
    { lang: 'en', sessionId: '99999999-aaaa-4bbb-8ccc-dddddddddddd', contextUsed: 50000, contextBudget: 256000 },
    { isRunning: true, phase: 'thinking', thinkingTps: 60 }
  );
  const resForeign = kernelXray.syncChatRunningBadge(doc, foreignSnap, { window: win });
  assert.equal(resForeign.mounted, 0);
  assert.equal(resForeign.unmatchedScope, true);
  assert.equal(doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);

  leftPane.removeAttribute('data-cascade-id');
  rightPane.removeAttribute('data-cascade-id');
  const routeFocusedSnap = kernelXray.buildKernelXraySnapshot(
    { lang: 'en', contextUsed: 90000, contextBudget: 256000 },
    { isRunning: true, phase: 'thinking', thinkingTps: 74 }
  );
  const resByRoute = kernelXray.syncChatRunningBadge(doc, routeFocusedSnap, { window: win });
  assert.equal(resByRoute.mounted, 1);
  assert.equal(rightPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 1);
  assert.equal(leftPane.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);

  kernelXray.clearChatRunningBadges(doc);
});

test('R21-09A: sidebar-account 追踪全部在树 conversation-view 并移除 16 层上限，2.43.1 右栏 24 层深层代码块 120Hz 流式吐字 100% 拦截', () => {
  const env = createDomFixture();
  const { doc, win } = env;

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const settingsBtn = doc.createElement('button');
  settingsBtn.setAttribute('data-testid', 'settings-button');
  sidebar.appendChild(settingsBtn);
  doc.body.appendChild(sidebar);

  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');

  let rightDeep = rightConv;
  for (let depth = 0; depth < 24; depth += 1) {
    const nest = doc.createElement(depth === 21 ? 'pre' : (depth === 22 ? 'code' : 'div'));
    rightDeep.appendChild(nest);
    rightDeep = nest;
  }
  const rightTokenSpan = doc.createElement('span');
  rightTokenSpan.textContent = 'chunk';
  rightDeep.appendChild(rightTokenSpan);

  doc.body.appendChild(leftConv);
  doc.body.appendChild(rightConv);

  const origGlobals = {
    document: global.document,
    window: global.window,
    MutationObserver: global.MutationObserver,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    getComputedStyle: global.getComputedStyle
  };

  let capturedObserverCb = null;
  class FakeMO {
    constructor(cb) { capturedObserverCb = cb; }
    observe() {}
    disconnect() {}
  }

  global.document = doc;
  global.window = win;
  global.MutationObserver = FakeMO;
  global.requestAnimationFrame = win.requestAnimationFrame;
  global.cancelAnimationFrame = win.cancelAnimationFrame;
  global.getComputedStyle = win.getComputedStyle;

  try {
    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        lang: 'zh-CN',
        theme: 'dark',
        account: { name: 'Elvis', email: 'elvis@example.com', planLabel: 'Google AI Ultra' },
        accounts: [{ name: 'Elvis', email: 'elvis@example.com', isActive: true, planLabel: 'Google AI Ultra' }]
      })
    });
    assert.equal(ctrl.start({ watchDom: true }), true);
    assert.ok(capturedObserverCb);

    env.resetRafCalls();
    env.resetQsaCalls();

    for (let frame = 0; frame < 60; frame += 1) {
      const tok = doc.createElement('span');
      tok.textContent = `t${frame}`;
      capturedObserverCb([
        { type: 'childList', target: rightDeep, addedNodes: [tok], removedNodes: [] }
      ]);
    }
    assert.equal(env.getRafCalls(), 0);
    assert.equal(env.getQsaCalls(), 0);

    const latePane = doc.createElement('div');
    latePane.setAttribute('data-testid', 'conversation-view');
    let lateDeep = latePane;
    for (let depth = 0; depth < 25; depth += 1) {
      const nest = doc.createElement('div');
      nest.closest = undefined;
      lateDeep.appendChild(nest);
      lateDeep = nest;
    }
    doc.body.appendChild(latePane);

    for (let frame = 0; frame < 30; frame += 1) {
      capturedObserverCb([
        { type: 'childList', target: lateDeep, addedNodes: [doc.createElement('span')], removedNodes: [] }
      ]);
    }
    assert.equal(env.getRafCalls(), 0);
    assert.equal(env.getQsaCalls(), 0);

    const newSettingsWrapper = doc.createElement('div');
    const newSettingsBtn = doc.createElement('button');
    newSettingsBtn.setAttribute('data-testid', 'settings-button');
    newSettingsWrapper.appendChild(newSettingsBtn);
    capturedObserverCb([
      { type: 'childList', target: sidebar, addedNodes: [newSettingsWrapper], removedNodes: [] }
    ]);
    assert.equal(env.getRafCalls(), 1);

    ctrl.dispose();
  } finally {
    global.document = origGlobals.document;
    global.window = origGlobals.window;
    global.MutationObserver = origGlobals.MutationObserver;
    global.requestAnimationFrame = origGlobals.requestAnimationFrame;
    global.cancelAnimationFrame = origGlobals.cancelAnimationFrame;
    global.getComputedStyle = origGlobals.getComputedStyle;
  }
});

test('R21-09B: sidebar-account 语言滚轮搜索框拦截 IME 229/isComposing 且配额环支持 PointerEvent 时不重复绑定 mousemove', () => {
  const origGlobals = {
    document: global.document,
    window: global.window,
    PointerEvent: global.PointerEvent,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    getComputedStyle: global.getComputedStyle
  };

  try {
    const envWithPE = createDomFixture();
    const sidebar1 = envWithPE.doc.createElement('aside');
    const settingsBtn1 = envWithPE.doc.createElement('button');
    settingsBtn1.setAttribute('data-testid', 'settings-button');
    sidebar1.appendChild(settingsBtn1);
    envWithPE.doc.body.appendChild(sidebar1);

    class FakePointerEvent {}
    envWithPE.win.PointerEvent = FakePointerEvent;
    global.PointerEvent = FakePointerEvent;
    global.document = envWithPE.doc;
    global.window = envWithPE.win;
    global.requestAnimationFrame = envWithPE.win.requestAnimationFrame;
    global.cancelAnimationFrame = envWithPE.win.cancelAnimationFrame;
    global.getComputedStyle = envWithPE.win.getComputedStyle;

    const selectedLangs = [];
    const ctrl1 = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        lang: 'zh-CN',
        theme: 'dark',
        account: { name: 'Elvis', email: 'elvis@example.com', planLabel: 'Google AI Ultra' },
        accounts: [{ name: 'Elvis', email: 'elvis@example.com', isActive: true, planLabel: 'Google AI Ultra' }],
        quotaView: {
          currentModel: { productLabel: 'Gemini Neon', poolKey: 'gemini_main' },
          pools: [{
            poolKey: 'gemini_main',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.78, countdownText: '2h 10m' },
              { windowKey: 'weekly', remainingFraction: 0.61, countdownText: '3d 4h' }
            ]
          }]
        }
      }),
      onSelectLanguage: (code) => { selectedLangs.push(code); }
    });
    assert.equal(ctrl1.start({ watchDom: false }), true);

    const sr1 = ctrl1.getShadowRoot();
    const ringBtn1 = sr1.getElementById('ag-sa-quota-ring');
    assert.ok(ringBtn1);
    assert.equal(ringBtn1.getListenerCount('pointermove'), 1);
    assert.equal(ringBtn1.getListenerCount('pointerenter'), 1);
    assert.equal(ringBtn1.getListenerCount('pointerleave'), 1);
    assert.equal(ringBtn1.getListenerCount('mousemove'), 0);
    assert.equal(ringBtn1.getListenerCount('mouseenter'), 0);
    assert.equal(ringBtn1.getListenerCount('mouseleave'), 0);

    ctrl1.openMenu();
    const popSr = ctrl1.getPopoverShadowRoot();
    popSr.getElementById('ag-sa-act-language').click();
    const langView = popSr.getElementById('ag-sa-language-view');
    const searchEl = popSr.getElementById('ag-sa-lw-search');
    assert.equal(langView.hidden, false);

    searchEl.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
    searchEl.dispatchEvent({ type: 'keydown', key: 'Enter', keyCode: 229 });
    searchEl.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    envWithPE.win.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    searchEl.dispatchEvent({ type: 'compositionstart' });
    searchEl.dispatchEvent({ type: 'keydown', key: 'Enter' });
    searchEl.dispatchEvent({ type: 'compositionend' });
    assert.equal(selectedLangs.length, 0);
    assert.equal(langView.hidden, false);

    searchEl.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
    assert.equal(selectedLangs.length, 1);

    ctrl1.dispose();

    const envNoPE = createDomFixture();
    const sidebar2 = envNoPE.doc.createElement('aside');
    const settingsBtn2 = envNoPE.doc.createElement('button');
    settingsBtn2.setAttribute('data-testid', 'settings-button');
    sidebar2.appendChild(settingsBtn2);
    envNoPE.doc.body.appendChild(sidebar2);

    delete envNoPE.win.PointerEvent;
    global.PointerEvent = undefined;
    global.document = envNoPE.doc;
    global.window = envNoPE.win;
    global.requestAnimationFrame = envNoPE.win.requestAnimationFrame;
    global.cancelAnimationFrame = envNoPE.win.cancelAnimationFrame;
    global.getComputedStyle = envNoPE.win.getComputedStyle;

    const ctrl2 = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        lang: 'zh-CN',
        theme: 'dark',
        account: { name: 'Elvis', email: 'elvis@example.com', planLabel: 'Google AI Ultra' },
        accounts: [{ name: 'Elvis', email: 'elvis@example.com', isActive: true, planLabel: 'Google AI Ultra' }]
      })
    });
    assert.equal(ctrl2.start({ watchDom: false }), true);
    const ringBtn2 = ctrl2.getShadowRoot().getElementById('ag-sa-quota-ring');
    assert.equal(ringBtn2.getListenerCount('mousemove'), 1);
    assert.equal(ringBtn2.getListenerCount('pointermove'), 0);
    ctrl2.dispose();
  } finally {
    global.document = origGlobals.document;
    global.window = origGlobals.window;
    global.PointerEvent = origGlobals.PointerEvent;
    global.requestAnimationFrame = origGlobals.requestAnimationFrame;
    global.cancelAnimationFrame = origGlobals.cancelAnimationFrame;
    global.getComputedStyle = origGlobals.getComputedStyle;
  }
});

test('R21-10A: theme-tri-switch 左置多联 4K 屏坐标 -11520/-29999 不误判最小化，-32000 正常挂起并保留合成 PointerEvent 保护', () => {
  const sandboxWin = {};
  const loadMod = new Function('window', 'module', 'exports', `${THEME_TRI_SWITCH_SRC}\n;`);
  loadMod(sandboxWin, {}, {});
  const triMod = sandboxWin.AGThemeTriSwitch;
  assert.ok(triMod && typeof triMod.mount === 'function');

  assert.match(THEME_TRI_SWITCH_SRC, /Number\(win\.screenX\)\s*<=\s*-30000\s*\|\|\s*Number\(win\.screenY\)\s*<=\s*-30000/);
  assert.equal(/Number\(win\.screenX\)\s*<=\s*-10000/.test(THEME_TRI_SWITCH_SRC), false);
  assert.match(THEME_TRI_SWITCH_SRC, /e\.isTrusted\s*!==\s*false\s*&&\s*e\.pointerType\s*===\s*'mouse'\s*&&\s*typeof e\.buttons\s*===\s*'number'\s*&&\s*e\.buttons\s*===\s*0/);

  const env = createDomFixture({ screenX: -11520, screenY: 0 });
  const { doc, win } = env;
  let currentMode = 'dark';
  let tokenReadCount = 0;

  const sw = triMod.mount({
    document: doc,
    window: win,
    labels: { group: 'Theme', light: 'Light', auto: 'System', dark: 'Dark' },
    getMode: () => currentMode,
    getEffective: () => (currentMode === 'light' ? 'light' : 'dark'),
    getTargetTokens: (eff) => {
      tokenReadCount += 1;
      return eff === 'light'
        ? { isLight: true, surface: [248, 248, 250], bg: [255, 255, 255], accent: [59, 130, 246] }
        : { isLight: false, surface: [24, 24, 27], bg: [18, 18, 20], accent: [59, 130, 246] };
    },
    onSelect: (mode) => { currentMode = mode; }
  });
  doc.body.appendChild(sw.host);

  const baselineReads = tokenReadCount;
  win.screenX = -11520;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'false');
  currentMode = 'light';
  sw.sync('light', 'light');
  assert.equal(sw.host.getAttribute('data-mode'), 'light');
  assert.ok(tokenReadCount > baselineReads);

  const readsBeforeEdge = tokenReadCount;
  win.screenX = -29999;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'false');
  currentMode = 'dark';
  sw.sync('dark', 'dark');
  assert.equal(sw.host.getAttribute('data-mode'), 'dark');
  assert.ok(tokenReadCount > readsBeforeEdge);

  win.screenX = -32000;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'true');

  win.screenX = -11520;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'false');
  const wrap = sw.host.shadowRoot.querySelector('.wrap');
  const track = sw.host.shadowRoot.querySelector('.track');
  track._rect = { left: 0, top: 0, right: 62, bottom: 26, width: 62, height: 26 };
  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 7, clientX: 10, clientY: 13 });
  assert.equal(sw.getState().dragging, true);
  assert.equal(wrap.classList.contains('is-dragging'), true);
  track.dispatchEvent({
    type: 'pointermove',
    isTrusted: false,
    pointerType: 'mouse',
    pointerId: 7,
    buttons: 0,
    clientX: 40,
    clientY: 13
  });
  assert.equal(sw.getState().dragging, true);
  assert.equal(wrap.classList.contains('is-dragging'), true);
  track.dispatchEvent({
    type: 'pointermove',
    isTrusted: true,
    pointerType: 'mouse',
    pointerId: 7,
    buttons: 0,
    clientX: 50,
    clientY: 13
  });
  assert.equal(sw.getState().dragging, false);
  assert.equal(wrap.classList.contains('is-dragging'), false);

  sw.dispose();
});

test('R21-10B: preset-board-upgrades 预设名含 $/&/` 特殊序列安全替换，空 presetId 回退避开已删除内置预设', () => {
  const trickyName = 'Alpha $& $$ $` $\' $1 Omega';
  const promptZh = presetBoardUpgrades.formatCopy('zh-CN', 'confirmDeletePrompt', { name: trickyName });
  assert.equal(promptZh, `将删除预设 ${trickyName}，其余预设与会话数据不受影响`);

  const deletedEn = presetBoardUpgrades.formatCopy('en', 'deletedToast', { name: trickyName });
  assert.equal(deletedEn, `Deleted preset ${trickyName}`);

  const catDeletedCockpit = presetBoardUpgrades.normalizePresetCatalog({
    deletedPresetIds: ['cockpit'],
    customPresets: [{ id: 'custom-alpha', name: trickyName, modules: [] }],
    activeCustomId: 'custom-alpha',
    presetId: ''
  });
  assert.equal(catDeletedCockpit.activeId, 'custom-alpha');
  assert.equal(catDeletedCockpit.activeCustomId, 'custom-alpha');
  assert.equal(catDeletedCockpit.presetId, 'minimal');
  assert.equal(catDeletedCockpit.order.includes('cockpit'), false);

  const catStaleCockpit = presetBoardUpgrades.normalizePresetCatalog({
    deletedPresetIds: ['cockpit', 'minimal'],
    customPresets: [{ id: 'custom-beta', name: 'Beta $$', modules: [] }],
    activeCustomId: 'custom-beta',
    presetId: 'cockpit'
  });
  assert.equal(catStaleCockpit.presetId, 'debug');

  const catAllBuiltinsDeleted = presetBoardUpgrades.normalizePresetCatalog({
    deletedPresetIds: [...presetBoardUpgrades.BUILTIN_PRESET_IDS],
    customPresets: [{ id: 'custom-only', name: 'Only $&', modules: [] }],
    activeCustomId: 'custom-only',
    presetId: 'cockpit'
  });
  assert.equal(catAllBuiltinsDeleted.activeId, 'custom-only');
  assert.equal(catAllBuiltinsDeleted.activeCustomId, 'custom-only');
  assert.equal(catAllBuiltinsDeleted.presetId, null);

  const catDefaultIntact = presetBoardUpgrades.normalizePresetCatalog({
    deletedPresetIds: [],
    customPresets: [{ id: 'custom-gamma', name: 'Gamma', modules: [] }],
    activeCustomId: 'custom-gamma',
    presetId: ''
  });
  assert.equal(catDefaultIntact.presetId, 'cockpit');
});
