'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const AGStatusPill = require(path.join(ROOT, 'src', 'renderer', 'status-pill.js'));
const AGRightPaneSession = require(path.join(ROOT, 'src', 'renderer', 'right-pane-session.js'));

function createStatusPillPerfEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  let timerSeq = 0;
  const timerQueue = new Map();
  const observers = [];
  const metrics = {
    rectCalls: 0,
    offsetWidthReads: 0,
    closestCalls: 0
  };

  class MockClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _syncFrom(raw) {
      this._set = new Set(String(raw || '').split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      this._owner._className = Array.from(this._set).join(' ');
      this._owner._attrs.set('class', this._owner._className);
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._syncTo();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._syncTo();
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  function createDatasetProxy(el) {
    return new Proxy({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        const val = el.getAttribute(attr);
        return val === null ? undefined : val;
      },
      set(_target, prop, value) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.setAttribute(attr, String(value ?? ''));
        return true;
      }
    });
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._text = '';
      this._innerHTML = '';
      this._title = '';
      this.hidden = false;
      this.disabled = false;
      this.shadowRoot = null;
      this.classList = new MockClassList(this);
      this.listeners = new Map();
      this.writeCounts = { attrs: 0, text: 0 };
      this._rect = { left: 140, top: 36, width: 102, height: 24, right: 242, bottom: 60 };
      const styleStore = new Map();
      this.style = new Proxy(styleStore, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => target.set(String(k), String(v));
          if (prop === 'getPropertyValue') return (k) => target.get(String(k)) || '';
          if (prop === 'removeProperty') return (k) => target.delete(String(k));
          return target.get(String(prop)) || '';
        },
        set(target, prop, val) {
          target.set(String(prop), val == null ? '' : String(val));
          return true;
        }
      });
      this.dataset = createDatasetProxy(this);
    }
    get offsetWidth() {
      metrics.offsetWidthReads += 1;
      return this._rect.width;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      this._attrs.set('id', this._id);
    }
    get title() { return this._title; }
    set title(v) { this._title = String(v ?? ''); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFrom(this._className);
      this._attrs.set('class', this._className);
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.writeCounts.text += 1;
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = '';
    }
    setAttribute(k, v) {
      this.writeCounts.attrs += 1;
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (typeof child.remove === 'function') child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this._id === p.slice(1)) return true;
        if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
        const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])$/);
        if (m) {
          const [, tName, aKey, aVal] = m;
          if (tName && this.tagName !== tName.toUpperCase()) continue;
          if (aVal !== undefined) {
            if (this.getAttribute(aKey) === aVal) return true;
          } else if (this.hasAttribute(aKey)) {
            return true;
          }
        } else if (/^[a-zA-Z0-9_-]+$/.test(p) && this.tagName === p.toUpperCase()) {
          return true;
        }
      }
      return false;
    }
    closest(sel) {
      metrics.closestCalls += 1;
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        target: ev.target || this,
        composedPath: () => [ev.target || this, this],
        preventDefault() {},
        stopPropagation() {}
      };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) fn(evt);
      return true;
    }
    focus() { this.ownerDocument.activeElement = this; }
    getBoundingClientRect() {
      metrics.rectCalls += 1;
      return { ...this._rect };
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._connected = false;
      observers.push(this);
    }
    observe(target, options) {
      this._target = target;
      this._options = options;
      this._connected = true;
    }
    disconnect() {
      this._connected = false;
    }
    emit(records) {
      if (this._connected) this._cb(records, this);
    }
  }

  const doc = {
    visibilityState: opts.visibilityState || 'visible',
    hidden: opts.visibilityState === 'hidden',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1360,
    innerHeight: 860,
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = ++timerSeq;
      timerQueue.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    matchMedia() { return { matches: false }; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  }

  return {
    doc,
    win,
    metrics,
    observers,
    flushRaf,
    pendingRafCount: () => rafQueue.size,
    pendingTimerCount: () => timerQueue.size
  };
}

function createSplitPaneDom(pathname = '/c/_new+22222222-2222-4222-8222-222222222222') {
  class MiniClassList {
    constructor() { this._set = new Set(); }
    _load(str) { this._set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
    add(...xs) { xs.forEach((x) => x && this._set.add(x)); }
    remove(...xs) { xs.forEach((x) => this._set.delete(x)); }
    contains(x) { return this._set.has(x); }
    toString() { return Array.from(this._set).join(' '); }
  }

  function matchSingleSelector(el, sel) {
    sel = String(sel || '').trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    let matchedAny = false;
    while ((m = attrRe.exec(sel)) !== null) {
      matchedAny = true;
      const k = m[1].trim();
      const v = m[2];
      if (!el._attrs.has(k)) return false;
      if (v !== undefined && el._attrs.get(k) !== v) return false;
    }
    const tagPart = sel.replace(/\[[^\]]+\]/g, '').trim();
    if (tagPart && tagPart.startsWith('.')) {
      matchedAny = true;
      if (!el.classList.contains(tagPart.slice(1))) return false;
    } else if (tagPart) {
      matchedAny = true;
      if (el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    }
    return matchedAny;
  }

  function matchesSelector(el, selector) {
    return String(selector).split(',').some((part) => matchSingleSelector(el, part));
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this.classList = new MiniClassList();
      this.children = [];
      this.parentElement = null;
      this.style = { cssText: '' };
      this._listeners = new Map();
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this._rect = { left: 240, top: 48, width: 520, height: 700, right: 760, bottom: 748 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.root || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._load(v); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      if (k === 'class') this.className = String(v);
      else this._attrs.set(k, String(v));
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (matchesSelector(cur, sel)) return cur;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { ...this._rect }; }
    getClientRects() { return this.hidden ? [] : [{ width: this._rect.width, height: this._rect.height }]; }
  }

  const win = {
    location: {
      pathname,
      href: `https://127.0.0.1${pathname}`
    }
  };
  const doc = {
    defaultView: win,
    _listeners: new Map(),
    createElement(tag) { return new MiniElement(tag, doc); },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, new Set());
      doc._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc._listeners.get(type)?.delete(fn); },
    querySelectorAll(sel) { return doc.root.querySelectorAll(sel); },
    querySelector(sel) { return doc.root.querySelector(sel); },
    getElementById(id) { return doc.root.querySelector(`#${id}`); }
  };
  doc.root = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.root.appendChild(doc.head);
  doc.root.appendChild(doc.body);
  return { doc, win };
}

test('R32-08: Windows -30000 最小化坐标与 isDocumentHidden 统一判定，最小化期间彻底冻结 1Hz 计时器与 DOM 重排，focus 恢复后单次冲刷', () => {
  const env = createStatusPillPerfEnv({ screenX: 120, screenY: 80 });
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  env.doc.body.appendChild(ctrl.host);

  const rootBox = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  const labelSpan = ctrl.host.shadowRoot.querySelector('#ag-status-pill-label');

  assert.equal(ctrl.sync({ sessionId: 'sess-min', status: 'in_progress', percent: 20, animate: false }), true);
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');

  ctrl.scheduleSync({ status: 'in_review', percent: 45, animate: true });
  assert.equal(env.pendingRafCount(), 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'resize' });

  assert.equal(env.doc.visibilityState, 'visible');
  assert.equal(env.doc.hidden, false);
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'true');
  assert.equal(env.pendingRafCount(), 0);
  assert.equal(ctrl.getState().pendingHiddenSync, true);

  env.metrics.rectCalls = 0;
  env.metrics.offsetWidthReads = 0;
  labelSpan.writeCounts.text = 0;
  rootBox.writeCounts.attrs = 0;

  assert.equal(ctrl.updateThinkingTimerText('Thinking 1s'), false);
  assert.equal(ctrl.updateThinkingTimerText('Thinking 2s'), false);
  assert.equal(ctrl.sync({ status: 'in_progress', percent: 60, animate: true }), false);
  ctrl.scheduleSync({ status: 'completed', percent: 100, animate: true });
  env.win.dispatchEvent({ type: 'blur' });
  env.win.dispatchEvent({ type: 'resize' });

  assert.equal(env.pendingRafCount(), 0);
  assert.equal(env.metrics.rectCalls, 0);
  assert.equal(env.metrics.offsetWidthReads, 0);
  assert.equal(labelSpan.writeCounts.text, 0);
  assert.equal(rootBox.writeCounts.attrs, 0);
  assert.equal(ctrl.getPerfStats().flushCount, 0);
  assert.ok(ctrl.getPerfStats().timerSkippedCount >= 2);
  assert.ok(ctrl.getPerfStats().hiddenDeferredCount >= 2);

  ctrl.selectStatus('blocked', 'api');
  assert.equal(env.metrics.rectCalls, 0);
  assert.equal(env.metrics.offsetWidthReads, 0);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });

  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');
  assert.equal(ctrl.getPerfStats().flushCount, 1);
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  assert.equal(ctrl.getState().status, 'completed');
  assert.equal(labelSpan.textContent, '已完成 100%');
  assert.equal(ctrl.updateThinkingTimerText('Thinking 3s'), true);
  assert.equal(labelSpan.textContent, 'Thinking 3s');

  ctrl.destroy();
});

test('R32-08: 多实例作用域区分胶囊与菜单宿主 ID（默认主实例 100% 向后兼容）并互斥关闭同页其他胶囊菜单', () => {
  const env = createStatusPillPerfEnv();
  const primary = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  const secondary = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    scopeId: 'split-right',
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });

  env.doc.body.appendChild(primary.host);
  env.doc.body.appendChild(secondary.host);

  assert.equal(primary.host.id, 'ag-session-status-pill-host');
  assert.equal(primary.host.getAttribute('data-ag-status-pill-scope'), 'primary');
  assert.equal(primary.getState().scopeId, 'primary');

  assert.equal(secondary.host.id, 'ag-session-status-pill-host-split-right');
  assert.equal(secondary.host.getAttribute('data-ag-status-pill-scope'), 'split-right');
  assert.equal(secondary.getState().scopeId, 'split-right');

  primary.openMenu();
  assert.equal(primary.getState().menuOpen, true);
  assert.equal(primary.getMenuHost().id, 'ag-status-pill-menu-host');
  assert.equal(primary.getMenuHost().hidden, false);

  secondary.openMenu();
  assert.equal(secondary.getState().menuOpen, true);
  assert.equal(secondary.getMenuHost().id, 'ag-status-pill-menu-host-split-right');
  assert.equal(secondary.getMenuHost().hidden, false);
  assert.equal(primary.getState().menuOpen, false);
  assert.equal(primary.getMenuHost().hidden, true);
  assert.equal(primary.host.shadowRoot.querySelector('#ag-status-pill-caret-btn').getAttribute('aria-expanded'), 'false');

  primary.openMenu();
  assert.equal(primary.getState().menuOpen, true);
  assert.equal(secondary.getState().menuOpen, false);
  assert.equal(secondary.getMenuHost().hidden, true);

  secondary.destroy();
  primary.destroy();
});

test('R32-08: observeMountContainer 对纯聊天消息流内部节点变更执行 O(1) 短路过滤，同时保留顶栏重排与断连自愈', () => {
  const env = createStatusPillPerfEnv();
  const appContainer = env.doc.createElement('div');
  const header = env.doc.createElement('header');
  header.setAttribute('data-testid', 'conversation-header');
  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const agentResp = env.doc.createElement('div');
  agentResp.setAttribute('data-testid', 'agent-response');
  const markdownBody = env.doc.createElement('div');
  markdownBody.className = 'markdown-body';
  agentResp.appendChild(markdownBody);
  convView.appendChild(agentResp);
  appContainer.appendChild(header);
  appContainer.appendChild(convView);
  env.doc.body.appendChild(appContainer);

  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win
  });
  header.appendChild(ctrl.host);

  let reconcileCount = 0;
  ctrl.observeMountContainer(appContainer, () => {
    reconcileCount += 1;
  });
  const obs = env.observers[env.observers.length - 1];
  assert.ok(obs);

  env.metrics.closestCalls = 0;
  for (let i = 0; i < 60; i += 1) {
    const chunk = env.doc.createElement('p');
    chunk.textContent = `stream-${i}`;
    markdownBody.appendChild(chunk);
    obs.emit([{ type: 'childList', target: markdownBody, addedNodes: [chunk], removedNodes: [] }]);
  }
  assert.equal(env.pendingRafCount(), 0);
  assert.equal(reconcileCount, 0);
  assert.equal(ctrl.getPerfStats().observerSkippedCount, 60);
  assert.equal(env.metrics.closestCalls, 1);

  const headerChild = env.doc.createElement('span');
  header.appendChild(headerChild);
  obs.emit([{ type: 'childList', target: header, addedNodes: [headerChild], removedNodes: [] }]);
  assert.equal(env.pendingRafCount(), 1);
  env.flushRaf();
  assert.equal(reconcileCount, 1);

  ctrl.host.remove();
  obs.emit([{ type: 'childList', target: markdownBody, addedNodes: [], removedNodes: [] }]);
  assert.equal(env.pendingRafCount(), 1);
  env.flushRaf();
  assert.equal(reconcileCount, 2);

  ctrl.destroy();
});

test('R32-09: normalizeSessionTurnRecord 识别 inputIncludesCache 与显式 uncachedInputTokens，剔除重复 cacheRead 防止回退水位突破 100%', () => {
  const includedRec = AGRightPaneSession.normalizeSessionTurnRecord({
    callId: 'c-inc-1',
    cascadeId: 'sess-r32',
    stepIndex: 1,
    timestamp: 1733500001000,
    model: 'Gemini 3.1 Pro',
    inputTokens: 180000,
    cacheReadTokens: 150000,
    inputIncludesCache: true,
    windowTokens: 200000
  });
  assert.equal(includedRec.usedTokens, 180000);
  assert.equal(includedRec.basis, 'reported');

  const uncachedExplicitRec = AGRightPaneSession.normalizeSessionTurnRecord({
    callId: 'c-unc-1',
    cascadeId: 'sess-r32',
    stepIndex: 2,
    timestamp: 1733500002000,
    model: 'Gemini 3.1 Pro',
    inputTokens: 185000,
    uncachedInputTokens: 35000,
    cacheReadTokens: 150000,
    windowTokens: 200000
  });
  assert.equal(uncachedExplicitRec.usedTokens, 185000);

  const uncachedOnlyRec = AGRightPaneSession.normalizeSessionTurnRecord({
    callId: 'c-unc-2',
    cascadeId: 'sess-r32',
    stepIndex: 3,
    timestamp: 1733500003000,
    model: 'Gemini 3.1 Pro',
    uncachedInputTokens: 25000,
    cacheReadTokens: 95000,
    windowTokens: 200000
  });
  assert.equal(uncachedOnlyRec.usedTokens, 120000);
  assert.equal(uncachedOnlyRec.inputTokens, 25000);

  const includedWithWriteRec = AGRightPaneSession.normalizeSessionTurnRecord({
    callId: 'c-inc-write',
    cascadeId: 'sess-r32',
    stepIndex: 4,
    timestamp: 1733500004000,
    model: 'Claude Sonnet 4.6',
    inputTokens: 170000,
    cacheReadTokens: 130000,
    cacheWriteTokens: 20000,
    inputIncludesCache: true,
    freshInputIncludesCacheWrite: true,
    windowTokens: 200000
  });
  assert.equal(includedWithWriteRec.usedTokens, 170000);

  const detail = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: 'sess-r32',
    latest: { model: 'Gemini 3.1 Pro', serviceLimit: 200000 },
    calls: [
      {
        callId: 'c-inc-1',
        cascadeId: 'sess-r32',
        stepIndex: 1,
        timestamp: 1733500001000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 180000,
        cacheReadTokens: 150000,
        inputIncludesCache: true,
        windowTokens: 200000
      },
      {
        callId: 'c-unc-1',
        cascadeId: 'sess-r32',
        stepIndex: 2,
        timestamp: 1733500002000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 185000,
        uncachedInputTokens: 35000,
        cacheReadTokens: 150000,
        windowTokens: 200000
      }
    ]
  });
  assert.equal(detail.usedTokens, 185000);
  assert.equal(detail.usedPct, 92.5);
  assert.equal(detail.latestComparison.comparable, true);
  assert.equal(detail.latestComparison.delta, 5000);
});

test('R32-09: Antigravity 2.43.1 /c/_new+<uuidB> 与三栏 /c/_new+<uuidA>+<uuidB> 含空白占位槽时按非 _new 有效序号精准对齐可见视图', async () => {
  const UUID_A = '11111111-1111-4111-8111-111111111111';
  const UUID_B = '22222222-2222-4222-8222-222222222222';

  const env2 = createSplitPaneDom(`/c/_new+${UUID_B}`);
  const viewOnlyB = env2.doc.createElement('div');
  viewOnlyB.id = 'view-only-b';
  viewOnlyB.setAttribute('data-testid', 'conversation-view');
  viewOnlyB._rect = { left: 720, top: 48, width: 520, height: 700, right: 1240, bottom: 748 };
  const msgStep7 = env2.doc.createElement('div');
  msgStep7.id = 'msg-b-step-7';
  msgStep7.setAttribute('data-testid', 'agent-response');
  msgStep7.setAttribute('data-step-index', '7');
  let scrolledId = '';
  msgStep7.scrollIntoView = () => { scrolledId = msgStep7.id; };
  viewOnlyB.appendChild(msgStep7);
  env2.doc.body.appendChild(viewOnlyB);

  const resolvedB = AGRightPaneSession.resolveActiveConversationContainer(env2.doc, UUID_B, env2.win);
  assert.strictEqual(resolvedB, viewOnlyB);

  const jumpRes = await AGRightPaneSession.locateAndJumpToNativeMessage(
    { cascadeId: UUID_B, stepIndex: 7 },
    { document: env2.doc, window: env2.win, activeSessionId: UUID_B, highlightDurationMs: 2000 }
  );
  assert.equal(jumpRes.ok, true);
  assert.strictEqual(jumpRes.element, msgStep7);
  assert.equal(scrolledId, 'msg-b-step-7');
  assert.strictEqual(AGRightPaneSession.getActiveNativeFlashElement(), msgStep7);
  AGRightPaneSession.clearNativeMessageHighlight();

  const env3 = createSplitPaneDom(`/c/_new+${UUID_A}+${UUID_B}`);
  const viewA = env3.doc.createElement('div');
  viewA.id = 'view-a';
  viewA.setAttribute('data-testid', 'conversation-view');
  viewA._rect = { left: 260, top: 48, width: 420, height: 700, right: 680, bottom: 748 };
  const viewB = env3.doc.createElement('div');
  viewB.id = 'view-b';
  viewB.setAttribute('data-testid', 'conversation-view');
  viewB._rect = { left: 760, top: 48, width: 420, height: 700, right: 1180, bottom: 748 };
  env3.doc.body.appendChild(viewB);
  env3.doc.body.appendChild(viewA);

  assert.strictEqual(AGRightPaneSession.resolveActiveConversationContainer(env3.doc, UUID_A, env3.win), viewA);
  assert.strictEqual(AGRightPaneSession.resolveActiveConversationContainer(env3.doc, UUID_B, env3.win), viewB);

  const envBothRendered = createSplitPaneDom(`/c/_new+${UUID_B}`);
  const viewNew = envBothRendered.doc.createElement('div');
  viewNew.id = 'view-new';
  viewNew.setAttribute('data-testid', 'conversation-view');
  viewNew._rect = { left: 200, top: 48, width: 420, height: 700, right: 620, bottom: 748 };
  const viewRightB = envBothRendered.doc.createElement('div');
  viewRightB.id = 'view-right-b';
  viewRightB.setAttribute('data-testid', 'conversation-view');
  viewRightB._rect = { left: 680, top: 48, width: 420, height: 700, right: 1100, bottom: 748 };
  envBothRendered.doc.body.appendChild(viewNew);
  envBothRendered.doc.body.appendChild(viewRightB);

  assert.strictEqual(
    AGRightPaneSession.resolveActiveConversationContainer(envBothRendered.doc, UUID_B, envBothRendered.win),
    viewRightB
  );
});

test('R32-09: activeFlashEl 游离断连节点在重绑、同快照刷新与桥接销毁时自动清理零泄漏', async () => {
  const UUID_A = '33333333-3333-4333-8333-333333333333';
  const UUID_B = '44444444-4444-4444-8444-444444444444';
  const env = createSplitPaneDom(`/c/${UUID_A}`);
  const view = env.doc.createElement('div');
  view.setAttribute('data-testid', 'conversation-view');
  view.setAttribute('data-cascade-id', UUID_A);
  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'agent-response');
  msg.setAttribute('data-step-index', '11');
  msg.scrollIntoView = () => {};
  view.appendChild(msg);
  env.doc.body.appendChild(view);

  const mount = env.doc.createElement('div');
  env.doc.body.appendChild(mount);

  const detailA = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: UUID_A,
    latest: { model: 'Gemini 3.1 Pro', actual: 40000, serviceLimit: 200000 },
    calls: [{ callId: 'a1', cascadeId: UUID_A, stepIndex: 11, inputTokens: 40000, cacheReadTokens: 0 }]
  });
  const detailB = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: UUID_B,
    latest: { model: 'Gemini 3.1 Pro', actual: 50000, serviceLimit: 200000 },
    calls: [{ callId: 'b1', cascadeId: UUID_B, stepIndex: 12, inputTokens: 50000, cacheReadTokens: 0 }]
  });

  AGRightPaneSession.renderRightPaneSessionCard(mount, detailA, { document: env.doc, lang: 'zh-CN' });

  const hit1 = await AGRightPaneSession.locateAndJumpToNativeMessage(
    { cascadeId: UUID_A, stepIndex: 11 },
    { document: env.doc, window: env.win, activeSessionId: UUID_A, highlightDurationMs: 5000 }
  );
  assert.equal(hit1.ok, true);
  assert.strictEqual(AGRightPaneSession.getActiveNativeFlashElement(), msg);

  msg.remove();
  AGRightPaneSession.renderRightPaneSessionCard(mount, detailA, { document: env.doc, lang: 'zh-CN' });
  assert.equal(AGRightPaneSession.getActiveNativeFlashElement(), null);

  view.appendChild(msg);
  const hit2 = await AGRightPaneSession.locateAndJumpToNativeMessage(
    { cascadeId: UUID_A, stepIndex: 11 },
    { document: env.doc, window: env.win, activeSessionId: UUID_A, highlightDurationMs: 5000 }
  );
  assert.equal(hit2.ok, true);
  assert.strictEqual(AGRightPaneSession.getActiveNativeFlashElement(), msg);

  AGRightPaneSession.renderRightPaneSessionCard(mount, detailB, { document: env.doc, lang: 'zh-CN' });
  assert.equal(AGRightPaneSession.getActiveNativeFlashElement(), null);
  assert.equal(msg.classList.contains('ag-rp-native-msg-flash'), false);

  const hit3 = await AGRightPaneSession.locateAndJumpToNativeMessage(
    { cascadeId: UUID_A, stepIndex: 11 },
    { document: env.doc, window: env.win, activeSessionId: UUID_A, highlightDurationMs: 5000 }
  );
  assert.equal(hit3.ok, true);
  assert.strictEqual(AGRightPaneSession.getActiveNativeFlashElement(), msg);

  const bridge = AGRightPaneSession.createNativeContextPopoverBridge({
    document: env.doc,
    enabled: true,
    lang: 'zh-CN'
  });
  bridge.dispose();
  assert.equal(AGRightPaneSession.getActiveNativeFlashElement(), null);
});
