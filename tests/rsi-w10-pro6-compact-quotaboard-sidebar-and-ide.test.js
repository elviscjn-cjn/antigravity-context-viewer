'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const compactPane = require('../src/renderer/compact-right-pane');
const hstripNav = require('../src/renderer/hstrip-nav');
const { buildWebviewHtml, resolveInitialConnectionState } = require('../ide/vscode/webview-html');
const { formatStatusBarState, applyStatusBarState, resetStatusBarCommitCache } = require('../ide/vscode/status-bar');
const { loadPanelLocaleBundle, clearLocaleCaches, getLocaleCacheStats } = require('../ide/vscode/i18n');

const QUOTA_BOARD_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'quota-board.js'), 'utf8');
const SIDEBAR_ACCOUNT_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'sidebar-account.js'), 'utf8');
const WEBVIEW_BOOTSTRAP_SRC = fs.readFileSync(path.join(__dirname, '..', 'ide', 'vscode', 'webview-bootstrap.js'), 'utf8');

function createMiniDomEnv(opts = {}) {
  let nowMs = Number(opts.startMs || 1000);
  let hidden = false;
  let activeElement = null;
  let nextRafId = 1;
  const rafQueue = new Map();
  const resizeObservers = [];
  const mutationObservers = [];

  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncToString() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(String(n));
      this._syncToString();
    }
    remove(...names) {
      for (const n of names) this._set.delete(String(n));
      this._syncToString();
    }
    contains(name) {
      return this._set.has(String(name));
    }
    toggle(name, force) {
      const want = typeof force === 'boolean' ? force : !this._set.has(name);
      if (want) this._set.add(name);
      else this._set.delete(name);
      this._syncToString();
      return want;
    }
  }

  function matchSingleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const raw = String(sel || '').trim();
    if (!raw) return false;
    const notMatches = [];
    let core = raw.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      notMatches.push(inner.trim());
      return '';
    });
    for (const neg of notMatches) {
      if (matchSingleSelector(el, neg)) return false;
    }
    const attrRe = /\[([^\]=^$*~|]+)(?:([*^$|~]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?(?:\s+i)?\]/g;
    let m;
    while ((m = attrRe.exec(core)) !== null) {
      const attrName = m[1].trim();
      const op = m[2] || '';
      const expected = m[3] ?? m[4] ?? m[5] ?? '';
      const val = el.getAttribute(attrName);
      if (!op) {
        if (val === null) return false;
      } else if (op === '=') {
        if (val !== expected) return false;
      } else if (op === '*=') {
        if (val === null || !String(val).toLowerCase().includes(expected.toLowerCase())) return false;
      }
    }
    core = core.replace(attrRe, '');
    const idMatches = core.match(/#([a-zA-Z0-9_-]+)/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
    }
    core = core.replace(/#([a-zA-Z0-9_-]+)/g, '');
    const clsMatches = core.match(/\.([a-zA-Z0-9_-]+)/g) || [];
    for (const clsTok of clsMatches) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }
    core = core.replace(/\.([a-zA-Z0-9_-]+)/g, '').trim();
    if (core && core !== '*') {
      if (el.tagName.toLowerCase() !== core.toLowerCase()) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const group of groups) {
      const parts = group.split(/\s+/).filter(Boolean);
      if (parts.length === 1) {
        if (matchSingleSelector(el, parts[0])) return true;
      } else if (parts.length > 1) {
        if (!matchSingleSelector(el, parts[parts.length - 1])) continue;
        let cur = el.parentElement;
        let idx = parts.length - 2;
        while (cur && idx >= 0) {
          if (matchSingleSelector(cur, parts[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  function collectDescendants(root, selector, out) {
    for (const ch of root.children || []) {
      if (matchesSelector(ch, selector)) out.push(ch);
      collectDescendants(ch, selector, out);
    }
  }

  class FakeNode {
    constructor(tagName, ownerDocument, nodeType = 1) {
      this.nodeType = nodeType;
      this.tagName = String(tagName || '').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this._className = '';
      this.classList = new FakeClassList(this);
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = 0;
      this.value = '';
      this.selected = false;
      this.scrollLeft = 0;
      this.scrollTop = 0;
      this.scrollWidth = 0;
      this.clientWidth = 0;
      this.clientHeight = 220;
      this.offsetWidth = 100;
      this.offsetHeight = 32;
      this._textContent = '';
      this._innerHTML = '';
      this._rect = { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 };
      this._rectCalls = 0;
      this._capturedPointerIds = [];
      this._releasedPointerIds = [];
      this.shadowRoot = null;
      this.host = null;
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get isConnected() {
      let cur = this;
      let steps = 0;
      while (cur && steps < 64) {
        if (cur === this.ownerDocument || cur === this.ownerDocument?.documentElement || cur === this.ownerDocument?.body) {
          return true;
        }
        if (cur.nodeType === 11 && cur.host) {
          cur = cur.host;
        } else {
          cur = cur.parentNode;
        }
        steps += 1;
      }
      return false;
    }
    get childElementCount() {
      return this.children.length;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get lastElementChild() {
      return this.children[this.children.length - 1] || null;
    }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get id() {
      return this.attrs.get('id') || '';
    }
    set id(val) {
      this.attrs.set('id', String(val || ''));
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val || '');
      this.classList._syncFromString(this._className);
    }
    get textContent() {
      if (this.children.length > 0 && !this._textContent) {
        return this.children.map(c => c.textContent).join('');
      }
      return this._textContent;
    }
    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this.children = [];
      if (this._innerHTML.includes('id="ag-sa-lw-viewport"')) {
        const back = this.ownerDocument.createElement('button');
        back.id = 'ag-sa-lw-back';
        const close = this.ownerDocument.createElement('button');
        close.id = 'ag-sa-lw-close';
        const count = this.ownerDocument.createElement('span');
        count.id = 'ag-sa-lw-count';
        const search = this.ownerDocument.createElement('input');
        search.id = 'ag-sa-lw-search';
        const vp = this.ownerDocument.createElement('div');
        vp.id = 'ag-sa-lw-viewport';
        vp.clientHeight = 220;
        const arrow = this.ownerDocument.createElement('svg');
        arrow.id = 'ag-sa-lw-arrow';
        const itemsLayer = this.ownerDocument.createElement('div');
        itemsLayer.id = 'ag-sa-lw-items';
        const empty = this.ownerDocument.createElement('div');
        empty.id = 'ag-sa-lw-empty';
        const dot = this.ownerDocument.createElement('div');
        dot.id = 'ag-sa-lw-dot';
        const pill = this.ownerDocument.createElement('button');
        pill.id = 'ag-sa-lw-pill';
        vp.appendChild(arrow);
        vp.appendChild(itemsLayer);
        vp.appendChild(empty);
        vp.appendChild(dot);
        this.appendChild(back);
        this.appendChild(close);
        this.appendChild(count);
        this.appendChild(search);
        this.appendChild(vp);
        this.appendChild(pill);
      } else if (this._innerHTML.includes('id="ag-sa-quota-card"')) {
        const card = this.ownerDocument.createElement('div');
        card.id = 'ag-sa-quota-card';
        card.hidden = true;
        const title = this.ownerDocument.createElement('div');
        title.id = 'ag-sa-quota-card-title';
        const sub = this.ownerDocument.createElement('div');
        sub.id = 'ag-sa-quota-card-sub';
        const manageBtn = this.ownerDocument.createElement('button');
        manageBtn.id = 'ag-sa-quota-manage-btn';
        const extraBtn = this.ownerDocument.createElement('button');
        extraBtn.id = 'ag-sa-quota-extra-btn';
        card.appendChild(title);
        card.appendChild(sub);
        card.appendChild(manageBtn);
        card.appendChild(extraBtn);
        const tip = this.ownerDocument.createElement('div');
        tip.id = 'ag-sa-quota-tooltip';
        tip.hidden = true;
        this.appendChild(card);
        this.appendChild(tip);
      } else if (this._innerHTML.includes('id="ag-sa-quota-ring"')) {
        const trigger = this.ownerDocument.createElement('button');
        trigger.id = 'ag-sa-trigger';
        const ring = this.ownerDocument.createElement('button');
        ring.id = 'ag-sa-quota-ring';
        const avatarRing = this.ownerDocument.createElement('div');
        avatarRing.id = 'ag-sa-avatar-ring';
        const avatar = this.ownerDocument.createElement('div');
        avatar.id = 'ag-sa-avatar';
        const avatarTxt = this.ownerDocument.createElement('span');
        avatarTxt.id = 'ag-sa-avatar-text';
        const statusDot = this.ownerDocument.createElement('span');
        statusDot.id = 'ag-sa-status-dot';
        const nameEl = this.ownerDocument.createElement('span');
        nameEl.id = 'ag-sa-name';
        const planEl = this.ownerDocument.createElement('span');
        planEl.id = 'ag-sa-plan';
        const subEl = this.ownerDocument.createElement('span');
        subEl.id = 'ag-sa-sub';
        this.appendChild(trigger);
        this.appendChild(ring);
        this.appendChild(avatarRing);
        this.appendChild(avatar);
        this.appendChild(avatarTxt);
        this.appendChild(statusDot);
        this.appendChild(nameEl);
        this.appendChild(planEl);
        this.appendChild(subEl);
      } else if (this._innerHTML.includes('id="ag-sa-popover"')) {
        const pop = this.ownerDocument.createElement('div');
        pop.id = 'ag-sa-popover';
        pop.hidden = true;
        const langView = this.ownerDocument.createElement('div');
        langView.id = 'ag-sa-language-view';
        langView.hidden = true;
        const mainView = this.ownerDocument.createElement('div');
        mainView.id = 'ag-sa-main-view';
        const actSettings = this.ownerDocument.createElement('button');
        actSettings.id = 'ag-sa-act-settings';
        const actLang = this.ownerDocument.createElement('button');
        actLang.id = 'ag-sa-act-language';
        const list = this.ownerDocument.createElement('div');
        list.id = 'ag-sa-list';
        mainView.appendChild(list);
        mainView.appendChild(actSettings);
        mainView.appendChild(actLang);
        pop.appendChild(mainView);
        pop.appendChild(langView);
        this.appendChild(pop);
      }
    }
    attachShadow() {
      const sr = new FakeNode('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        const fragChildren = child.children.slice();
        child.children = [];
        for (const fc of fragChildren) this.appendChild(fc);
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        child.parentNode.removeChild(child);
      }
      const existingIdx = this.children.indexOf(child);
      if (existingIdx >= 0) this.children.splice(existingIdx, 1);
      child.parentNode = this;
      this.children.push(child);
      notifyMutation(this, [child], []);
      return child;
    }
    insertBefore(newChild, refChild) {
      if (!refChild) return this.appendChild(newChild);
      if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
      const idx = this.children.indexOf(refChild);
      newChild.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, newChild);
      else this.children.push(newChild);
      notifyMutation(this, [newChild], []);
      return newChild;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        notifyMutation(this, [], [child]);
      }
      return child;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    replaceChildren(...nodes) {
      for (const ch of this.children.slice()) ch.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    replaceWith(node) {
      if (!this.parentNode) return;
      this.parentNode.insertBefore(node, this);
      this.remove();
    }
    setAttribute(name, val) {
      const s = String(val);
      this.attrs.set(name, s);
      if (name === 'class') this.className = s;
      if (name === 'hidden') this.hidden = true;
      if (name === 'tabindex') this.tabIndex = Number(s);
    }
    getAttribute(name) {
      if (name === 'class') return this._className;
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    }
    hasAttribute(name) {
      return this.attrs.has(name);
    }
    removeAttribute(name) {
      this.attrs.delete(name);
      if (name === 'hidden') this.hidden = false;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      collectDescendants(this, selector, out);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
    getBoundingClientRect() {
      this._rectCalls += 1;
      return { ...this._rect };
    }
    setPointerCapture(pid) {
      this._capturedPointerIds.push(pid);
    }
    releasePointerCapture(pid) {
      this._releasedPointerIds.push(pid);
    }
    addEventListener(type, fn, optsOrCapture) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push({ fn, capture: Boolean(typeof optsOrCapture === 'boolean' ? optsOrCapture : optsOrCapture?.capture) });
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter(x => x.fn !== fn));
    }
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e._stopped = true; };
      const list = (this.listeners.get(e.type) || []).slice();
      for (const rec of list) rec.fn(e);
      if (e.bubbles && !e._stopped && this.parentNode && typeof this.parentNode.dispatchEvent === 'function') {
        this.parentNode.dispatchEvent(e);
      }
      return !e.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true, target: this });
    }
    focus() {
      const root = this.getRootNode();
      if (root && root.nodeType === 11 && root.host) {
        root.activeElement = this;
        activeElement = root.host;
      } else {
        activeElement = this;
      }
      this.dispatchEvent({ type: 'focus', target: this });
    }
  }

  function notifyMutation(target, addedNodes, removedNodes) {
    for (const mo of mutationObservers) {
      if (mo.targets.includes(target)) {
        mo.cb([{ type: 'childList', target, addedNodes, removedNodes }]);
      }
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    nodeType: 9,
    get hidden() { return hidden; },
    get visibilityState() { return hidden ? 'hidden' : 'visible'; },
    get activeElement() { return activeElement; },
    set activeElement(v) { activeElement = v; },
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement(tag) { return new FakeNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new FakeNode(tag, doc, 1); },
    createDocumentFragment() { return new FakeNode('#fragment', doc, 11); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      docListeners.set(type, list.filter(x => x !== fn));
    },
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e._stopped = true; };
      for (const fn of (docListeners.get(e.type) || []).slice()) fn(e);
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    }
  };

  doc.documentElement = new FakeNode('html', doc, 1);
  doc.head = new FakeNode('head', doc, 1);
  doc.body = new FakeNode('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let computedStyleCalls = 0;

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    unobserve(target) {
      this.targets.delete(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    trigger(entries) {
      if (!this.disconnected) this.cb(entries);
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
  }

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    performance: { now: () => nowMs },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    getComputedStyle(el) {
      computedStyleCalls += 1;
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        direction: el?.getAttribute?.('dir') === 'rtl' ? 'rtl' : 'ltr',
        fontFamily: 'system-ui',
        backgroundColor: '#141416',
        getPropertyValue: () => ''
      };
    },
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      winListeners.set(type, list.filter(x => x !== fn));
    },
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e._stopped = true; };
      for (const fn of (winListeners.get(e.type) || []).slice()) fn(e);
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    }
  };
  doc.defaultView = win;

  function flushRafFrame(stepMs = 16) {
    nowMs += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of batch) fn(nowMs);
    return batch.length;
  }

  function setHidden(val) {
    hidden = Boolean(val);
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  return {
    doc,
    win,
    rafQueue,
    resizeObservers,
    mutationObservers,
    flushRafFrame,
    setHidden,
    getNow: () => nowMs,
    advanceNow: (ms) => { nowMs += ms; },
    getComputedStyleCalls: () => computedStyleCalls,
    resetComputedStyleCalls: () => { computedStyleCalls = 0; }
  };
}

function loadQuotaBoardModule(env) {
  const storage = new Map();
  const sandbox = {
    window: env.win,
    document: env.doc,
    ResizeObserver: env.win.ResizeObserver,
    MutationObserver: env.win.MutationObserver,
    requestAnimationFrame: env.win.requestAnimationFrame.bind(env.win),
    cancelAnimationFrame: env.win.cancelAnimationFrame.bind(env.win),
    performance: env.win.performance,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: k => { storage.delete(k); }
    },
    setTimeout,
    clearTimeout,
    t: k => k,
    currentPanelLanguage: 'zh-CN',
    formatCountdownMsCompact: ms => `${Math.max(1, Math.round(Number(ms || 0) / 60000))}m`,
    formatLocalClockText: () => '12:00',
    console,
    Math,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${QUOTA_BOARD_SRC}\nthis.__qbExports = { pickPoolColor, disposeActivePoolColorPicker, qbIsDocumentHidden, buildQuotaBoardItemsFromView, createQuotaBoardController, readPoolColorOverrides };`,
    sandbox
  );
  return { exports: sandbox.__qbExports, storage };
}

function loadSidebarAccountModule(env) {
  const sandbox = {
    window: env.win,
    document: env.doc,
    ResizeObserver: env.win.ResizeObserver,
    MutationObserver: env.win.MutationObserver,
    requestAnimationFrame: env.win.requestAnimationFrame.bind(env.win),
    cancelAnimationFrame: env.win.cancelAnimationFrame.bind(env.win),
    performance: env.win.performance,
    getComputedStyle: env.win.getComputedStyle.bind(env.win),
    setTimeout,
    clearTimeout,
    console,
    Math,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${SIDEBAR_ACCOUNT_SRC}\nthis.__saExports = { createSidebarAccountController };`,
    sandbox
  );
  return sandbox.__saExports;
}

test('R10-10: compact-right-pane 主力池正则匹配 2.43.1 Helium/Hydrogen 与 m525~m559', () => {
  const nowMs = Date.UTC(2026, 11, 25, 2, 0, 0);
  const pools = [
    {
      poolKey: 'shared_3p_pool',
      title: 'Claude / GPT',
      buckets: [{ windowKey: '5h', remainingFraction: 0.25, resetAtMs: nowMs + 3600_000 }]
    },
    {
      poolKey: 'carbon_m670',
      title: 'Carbon',
      buckets: [{ windowKey: '5h', remainingFraction: 0.4, resetAtMs: nowMs + 3600_000 }]
    },
    {
      poolKey: 'shared_gemini_main',
      title: 'Gemini Main',
      buckets: [{ windowKey: '5h', remainingFraction: 0.88, resetAtMs: nowMs + 3600_000 }]
    }
  ];

  for (const modelSig of [
    'Gemini Helium (High)',
    'Gemini 4 Hydrogen (XHigh)',
    'model_placeholder_m525',
    'placeholder-m532',
    'm540',
    'model_placeholder_m556',
    'm559'
  ]) {
    const q = compactPane.buildCompactQuotaModel({
      lang: 'zh-CN',
      theme: 'dark',
      nowMs,
      activeModel: modelSig,
      quotaView: { pools, fetchedAtMs: nowMs }
    });
    assert.equal(q.poolKey, 'shared_gemini_main', `${modelSig} 应命中 Gemini 主力池`);
    assert.equal(q.poolTheme, 'gemini');
  }

  const claudeQ = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    nowMs,
    activeModel: 'Claude Sonnet 4.6',
    quotaView: { pools, fetchedAtMs: nowMs }
  });
  assert.equal(claudeQ.poolKey, 'shared_3p_pool');

  const carbonQ = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    nowMs,
    activeModel: 'Gemini Carbon m670',
    quotaView: { pools, fetchedAtMs: nowMs }
  });
  assert.equal(carbonQ.poolKey, 'carbon_m670');
});

test('R10-10: compact-right-pane 改用 ResizeObserver 缓存容器宽度消除渲染期同步回流', () => {
  const env = createMiniDomEnv();
  const prevWin = global.window;
  const prevRO = global.ResizeObserver;
  const prevMO = global.MutationObserver;
  const prevRAF = global.requestAnimationFrame;
  const prevCAF = global.cancelAnimationFrame;
  global.window = env.win;
  global.ResizeObserver = env.win.ResizeObserver;
  global.MutationObserver = env.win.MutationObserver;
  global.requestAnimationFrame = env.win.requestAnimationFrame.bind(env.win);
  global.cancelAnimationFrame = env.win.cancelAnimationFrame.bind(env.win);

  try {
    const overview = env.doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scroll = env.doc.createElement('div');
    scroll.className = 'overflow-y-auto';
    overview.appendChild(scroll);
    env.doc.body.appendChild(overview);

    const ctrl = compactPane.createCompactRightPaneController({ document: env.doc });
    const ctxModel = compactPane.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: 120000, budget: 1000000, model: 'Gemini Helium (High)' }
    });
    const qModel = compactPane.buildCompactQuotaModel({
      lang: 'zh-CN',
      theme: 'dark',
      quotaView: { pools: [] }
    });

    scroll._rectCalls = 0;
    overview._rectCalls = 0;
    const r1 = ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(r1.mounted, true);
    assert.equal(r1.rendered, true);
    assert.equal(scroll._rectCalls, 0);
    assert.equal(overview._rectCalls, 0);

    const rootEl = env.doc.getElementById(compactPane.COMPACT_ROOT_ID);
    assert.ok(rootEl);
    assert.equal(rootEl._rectCalls, 0);
    assert.equal(env.resizeObservers.length >= 1, true);

    const ro = env.resizeObservers[env.resizeObservers.length - 1];
    ro.trigger([{ target: scroll, contentRect: { width: 460, height: 600 } }]);
    assert.equal(rootEl.getAttribute('data-wide'), 'true');
    assert.equal(scroll._rectCalls, 0);

    ro.trigger([{ target: scroll, contentRect: { width: 320, height: 600 } }]);
    assert.equal(rootEl.getAttribute('data-wide'), 'false');
    assert.equal(scroll._rectCalls, 0);

    ctrl.dispose();
    assert.equal(ro.disconnected, true);
  } finally {
    global.window = prevWin;
    global.ResizeObserver = prevRO;
    global.MutationObserver = prevMO;
    global.requestAnimationFrame = prevRAF;
    global.cancelAnimationFrame = prevCAF;
  }
});

test('R10-10: 子菜单探测清理未决定时器并补齐回车/空格激活，双模式灯箱收束 Tab 焦点环', () => {
  const env = createMiniDomEnv();
  const triggerBtn = env.doc.createElement('button');
  triggerBtn.setAttribute('data-testid', 'overview-panel-row-plugins');
  env.doc.body.appendChild(triggerBtn);

  let toggleCount = 0;
  const bridge = compactPane.createPluginsSubmenuBridgeController({
    document: env.doc,
    getLang: () => 'zh-CN',
    onToggleFullPanel: () => { toggleCount += 1; }
  });

  env.doc.dispatchEvent({ type: 'pointerenter', target: triggerBtn });
  env.doc.dispatchEvent({ type: 'pointerdown', target: triggerBtn });
  env.doc.dispatchEvent({ type: 'click', target: triggerBtn });
  assert.equal(bridge.getListenerStats().timerCount, 5);

  const menu = env.doc.createElement('div');
  menu.setAttribute('role', 'menu');
  const swarmItem = env.doc.createElement('div');
  swarmItem.setAttribute('data-testid', 'plugins-submenu-item');
  swarmItem.setAttribute('data-sidecar-id', 'swarm/main');
  menu.appendChild(swarmItem);
  env.doc.body.appendChild(menu);

  env.doc.dispatchEvent({ type: 'focusin', target: triggerBtn });
  assert.equal(bridge.getListenerStats().timerCount, 0);

  const entry = menu.querySelector('[data-testid="ag-plugins-submenu-context-meter"]');
  assert.ok(entry);
  entry.dispatchEvent({ type: 'keydown', key: 'Enter' });
  entry.dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(toggleCount, 2);
  bridge.dispose();

  const showcase = compactPane.createDualModeShowcaseController({ document: env.doc });
  showcase.open({ lang: 'zh-CN', theme: 'dark', displayMode: 'full' });
  const previewBtn = env.doc.querySelector('[data-testid="ag-dual-mode-preview-compact"]');
  assert.ok(previewBtn);
  previewBtn.click();
  assert.equal(showcase.isLightboxVisible(), true);

  const lbClose = env.doc.querySelector('[data-testid="ag-dual-mode-lightbox-close"]');
  assert.ok(lbClose);
  assert.equal(env.doc.activeElement, lbClose);

  const tabEv = { type: 'keydown', key: 'Tab', shiftKey: false };
  env.doc.dispatchEvent(tabEv);
  assert.equal(tabEv.defaultPrevented, true);
  assert.equal(env.doc.activeElement, lbClose);

  const shiftTabEv = { type: 'keydown', key: 'Tab', shiftKey: true };
  env.doc.dispatchEvent(shiftTabEv);
  assert.equal(shiftTabEv.defaultPrevented, true);
  assert.equal(env.doc.activeElement, lbClose);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(showcase.isLightboxVisible(), false);
  assert.equal(env.doc.activeElement, previewBtn);
  showcase.dispose();
});

test('R10-11: quota-board 拾色器单例与按帧节流回收、ShadowRoot.host 穿透、帧循环与缩放零同步布局读取', async () => {
  const env = createMiniDomEnv();
  const { exports: qb } = loadQuotaBoardModule(env);

  const outerHostWrap = env.doc.createElement('div');
  const shadowHost = env.doc.createElement('div');
  outerHostWrap.appendChild(shadowHost);
  env.doc.body.appendChild(outerHostWrap);
  const shadow = shadowHost.attachShadow({ mode: 'open' });
  const boardEl = env.doc.createElement('div');
  shadow.appendChild(boardEl);

  assert.equal(qb.qbIsDocumentHidden(boardEl), false);
  shadowHost.setAttribute('data-collapsed', 'true');
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  shadowHost.removeAttribute('data-collapsed');
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  outerHostWrap.style.display = 'none';
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  outerHostWrap.style.display = 'block';
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  const nowMs = Date.UTC(2026, 11, 25, 2, 0, 0);
  const sampleView = {
    pools: [{
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      buckets: [{ windowKey: '5h', remainingFraction: 0.72, resetAtMs: nowMs + 3600_000 }]
    }]
  };
  const spec = qb.buildQuotaBoardItemsFromView(sampleView, nowMs, {});
  const ctrl = qb.createQuotaBoardController(boardEl, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });

  let colorApplyCount = 0;
  qb.pickPoolColor('gemini-5h', boardEl, () => { colorApplyCount += 1; }, { ownerKey: 'test-owner' });
  qb.pickPoolColor('gemini-5h', boardEl, () => { colorApplyCount += 1; }, { ownerKey: 'test-owner' });
  const pickers = env.doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]');
  assert.equal(pickers.length, 1);

  const picker = pickers[0];
  picker.value = '#112233';
  picker.dispatchEvent({ type: 'input' });
  picker.value = '#445566';
  picker.dispatchEvent({ type: 'input' });
  picker.value = '#778899';
  picker.dispatchEvent({ type: 'input' });
  assert.equal(colorApplyCount, 0);
  env.flushRafFrame(16);
  assert.equal(colorApplyCount, 1);
  assert.equal(qb.readPoolColorOverrides()['gemini-5h'], '#778899');

  const dotBtn = boardEl.querySelector('.row-color-dot');
  assert.ok(dotBtn);
  dotBtn.click();
  assert.equal(env.doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 1);

  ctrl.beginManualRefreshCycle(1, spec.items);
  for (let i = 0; i < 60; i += 1) env.flushRafFrame(32);
  await Promise.resolve();
  await Promise.resolve();

  boardEl._rectCalls = 0;
  env.resetComputedStyleCalls();
  for (let i = 0; i < 10; i += 1) env.flushRafFrame(16);
  assert.equal(boardEl._rectCalls, 0);
  assert.equal(env.getComputedStyleCalls(), 0);

  const ro = env.resizeObservers[env.resizeObservers.length - 1];
  assert.ok(ro);
  for (let w = 300; w <= 500; w += 20) {
    ro.trigger([{ target: boardEl, contentRect: { width: w, height: 180 } }]);
  }
  assert.equal(boardEl._rectCalls, 0);
  assert.equal(env.getComputedStyleCalls(), 0);

  ro.trigger([{ target: boardEl, contentRect: { width: 0, height: 0 } }]);
  assert.equal(ctrl.getDebugState().scanPausedByHidden, true);

  ctrl.destroy();
  assert.equal(env.doc.body.querySelectorAll('[data-ag-pool-color-picker="true"]').length, 0);
});

test('R10-12: sidebar-account 可见非零按钮过滤、3D 语言滚轮 Windows deltaMode=1 滚动与 hidden 停帧、额度浮卡焦点闭环', () => {
  const env = createMiniDomEnv();
  const { createSidebarAccountController } = loadSidebarAccountModule(env);

  const sidebar = env.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const hiddenZeroBtn = env.doc.createElement('button');
  hiddenZeroBtn.setAttribute('data-testid', 'settings-button');
  hiddenZeroBtn._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  const visibleBtn = env.doc.createElement('button');
  visibleBtn.setAttribute('data-testid', 'settings-button');
  visibleBtn._rect = { left: 10, top: 720, right: 220, bottom: 756, width: 210, height: 36 };
  sidebar.appendChild(hiddenZeroBtn);
  sidebar.appendChild(visibleBtn);
  env.doc.body.appendChild(sidebar);

  const ctrl = createSidebarAccountController({
    t: k => k,
    onSelectLanguage: () => {},
    getState: () => ({
      lang: 'zh-CN',
      accounts: [{
        accountId: 'acc-1',
        name: 'Tester',
        email: 'tester@example.com',
        isActive: true,
        tierCode: 'PRO',
        quotaSnapshot: {
          pools: [{
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            buckets: [{ windowKey: '5h', remainingFraction: 0.8 }]
          }]
        }
      }],
      quotaView: {
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [{ windowKey: '5h', remainingFraction: 0.8 }]
        }]
      }
    })
  });

  assert.equal(ctrl.start({ watchDom: false }), true);
  assert.equal(hiddenZeroBtn.hidden, false);
  assert.equal(visibleBtn.hidden, true);

  const sr = ctrl.getShadowRoot();
  const ringBtn = sr.getElementById('ag-sa-quota-ring');
  assert.ok(ringBtn);
  ctrl.openQuotaCard({ focusCard: true, opener: ringBtn });
  const qsr = ctrl.getQuotaPortalShadowRoot();
  const card = qsr.getElementById('ag-sa-quota-card');
  const manageBtn = qsr.getElementById('ag-sa-quota-manage-btn');
  const extraBtn = qsr.getElementById('ag-sa-quota-extra-btn');
  assert.equal(qsr.activeElement, manageBtn);

  extraBtn.focus();
  const tabWrapEv = { type: 'keydown', key: 'Tab', shiftKey: false };
  card.dispatchEvent(tabWrapEv);
  assert.equal(tabWrapEv.defaultPrevented, true);
  assert.equal(qsr.activeElement, manageBtn);

  const shiftTabWrapEv = { type: 'keydown', key: 'Tab', shiftKey: true };
  card.dispatchEvent(shiftTabWrapEv);
  assert.equal(shiftTabWrapEv.defaultPrevented, true);
  assert.equal(qsr.activeElement, extraBtn);

  card.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
  assert.equal(sr.activeElement, ringBtn);

  ctrl.openQuotaCard();
  ctrl.openMenu();
  assert.equal(ctrl.getStateForTest().pendingTimerCount, 0);

  const popSr = ctrl.getPopoverShadowRoot();
  const actLang = popSr.getElementById('ag-sa-act-language');
  assert.ok(actLang);
  actLang.click();
  const vpEl = popSr.getElementById('ag-sa-lw-viewport');
  const pillEl = popSr.getElementById('ag-sa-lw-pill');
  assert.ok(vpEl && pillEl);
  const initialLang = pillEl.getAttribute('data-focused-lang');

  vpEl.dispatchEvent({ type: 'wheel', deltaMode: 1, deltaY: 3 });
  for (let i = 0; i < 45; i += 1) env.flushRafFrame(16);
  const afterLineWheelLang = pillEl.getAttribute('data-focused-lang');
  assert.notEqual(afterLineWheelLang, initialLang);

  vpEl.dispatchEvent({ type: 'wheel', deltaMode: 2, deltaY: 1 });
  assert.equal(env.rafQueue.size > 0, true);
  env.setHidden(true);
  assert.equal(env.rafQueue.size, 0);

  ctrl.dispose();
});

test('R10-03: hstrip-nav 指针捕获自愈复位、平滑滚动尾帧复核与断连自动卸载监听', () => {
  const env = createMiniDomEnv();
  const prevMO = global.MutationObserver;
  const prevRO = global.ResizeObserver;
  global.MutationObserver = env.win.MutationObserver;
  global.ResizeObserver = env.win.ResizeObserver;

  try {
    const hostWrap = env.doc.createElement('div');
    const strip = env.doc.createElement('div');
    strip.scrollWidth = 600;
    strip.clientWidth = 200;
    strip.scrollLeft = 0;
    strip.scrollBy = ({ left }) => {
      strip._pendingSmoothTarget = Math.max(0, Math.min(400, strip.scrollLeft + left));
    };
    hostWrap.appendChild(strip);
    env.doc.body.appendChild(hostWrap);

    const handle = hstripNav.enhanceHorizontalStrip(strip, { doc: env.doc, win: env.win, stepPx: 400 });
    assert.equal(strip.getAttribute('data-overflow-right'), 'true');
    assert.equal(strip.getAttribute('data-overflow-left'), null);

    strip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 7, clientX: 100 });
    env.win.dispatchEvent({ type: 'pointermove', pointerId: 7, buttons: 1, clientX: 70 });
    assert.equal(strip.classList.contains('is-panning'), true);
    assert.deepEqual(strip._capturedPointerIds, [7]);

    strip.dispatchEvent({ type: 'lostpointercapture', pointerId: 7 });
    assert.equal(strip.classList.contains('is-panning'), false);
    assert.equal(env.win.getListenerCount('pointermove'), 0);

    strip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 8, clientX: 100 });
    env.win.dispatchEvent({ type: 'pointermove', pointerId: 8, buttons: 1, clientX: 80 });
    assert.equal(strip.classList.contains('is-panning'), true);
    env.win.dispatchEvent({ type: 'blur' });
    assert.equal(strip.classList.contains('is-panning'), false);
    assert.equal(env.win.getListenerCount('blur'), 0);

    strip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 9, clientX: 100 });
    env.win.dispatchEvent({ type: 'pointermove', pointerId: 9, buttons: 1, clientX: 80 });
    assert.equal(strip.classList.contains('is-panning'), true);
    env.win.dispatchEvent({ type: 'pointermove', pointerId: 9, buttons: 0, clientX: 75 });
    assert.equal(strip.classList.contains('is-panning'), false);

    const rightBtn = handle.box.querySelector('[data-ag-hstrip-dir="right"]');
    rightBtn.click();
    strip.scrollLeft = strip._pendingSmoothTarget;
    strip.dispatchEvent({ type: 'scrollend' });
    assert.equal(strip.getAttribute('data-overflow-left'), 'true');
    assert.equal(strip.getAttribute('data-overflow-right'), null);

    assert.equal(env.win.getListenerCount('ag-host-theme-palette-change'), 1);
    assert.equal(env.doc.getListenerCount('visibilitychange'), 1);
    handle.box.remove();
    assert.equal(handle.disposed, true);
    assert.equal(env.win.getListenerCount('ag-host-theme-palette-change'), 0);
    assert.equal(env.doc.getListenerCount('visibilitychange'), 0);
  } finally {
    global.MutationObserver = prevMO;
    global.ResizeObserver = prevRO;
  }
});

test('R10-04: VS Code Webview 首屏状态点统一、下拉切回自动重算、标签方向键漫游与文件抽屉竞态/Esc 归还焦点', async () => {
  assert.equal(resolveInitialConnectionState({ connected: true, noWorkspaceFolder: true }), 'unmatched');
  assert.equal(resolveInitialConnectionState({ connected: true, workspaceUnmatched: true }), 'unmatched');
  assert.equal(resolveInitialConnectionState({ connected: true, noWorkspaceFolder: true, pinnedSessionId: 's1' }), 'connected');
  assert.equal(resolveInitialConnectionState({ connected: false }), 'waiting');

  const htmlNoFolder = buildWebviewHtml({
    cspSource: 'vscode-webview://x',
    nonce: 'n1',
    lang: 'en',
    bootConfig: { connected: true, noWorkspaceFolder: true, defaultPanel: 'quota' }
  });
  assert.match(htmlNoFolder, /id="ag-ide-status-dot" data-state="unmatched"/);
  assert.match(htmlNoFolder, /data-ide-panel="quota" tabindex="0" aria-selected="true"/);
  assert.match(htmlNoFolder, /data-ide-panel="context" tabindex="-1" aria-selected="false"/);

  const env = createMiniDomEnv();
  const bootEl = env.doc.createElement('script');
  bootEl.id = 'ag-ide-boot-config';
  bootEl.textContent = JSON.stringify({
    connected: true,
    noWorkspaceFolder: true,
    workspaceUnmatched: false,
    pinnedSessionId: 'sess-other',
    activeSessionId: 'sess-other',
    initialSessions: [
      { id: 'sess-other', title: 'Other Repo', workspaceMatched: false }
    ],
    defaultPanel: 'context',
    i18n: {
      'webview.statusConnected': 'Connected',
      'webview.statusUnmatched': 'Unmatched',
      'webview.statusWaiting': 'Waiting',
      'webview.noFolder': 'No folder',
      'webview.filesCount': '{count} files',
      'webview.filesEmpty': 'Empty',
      'webview.filesOpenHint': 'Open'
    }
  });
  const dot = env.doc.createElement('span');
  dot.id = 'ag-ide-status-dot';
  const sel = env.doc.createElement('select');
  sel.id = 'ag-ide-session-select';
  const tabsWrap = env.doc.createElement('div');
  tabsWrap.id = 'ag-ide-view-tabs';
  const tabContext = env.doc.createElement('button');
  tabContext.setAttribute('data-ide-panel', 'context');
  const tabQuota = env.doc.createElement('button');
  tabQuota.setAttribute('data-ide-panel', 'quota');
  const tabTokens = env.doc.createElement('button');
  tabTokens.setAttribute('data-ide-panel', 'tokens');
  tabsWrap.appendChild(tabContext);
  tabsWrap.appendChild(tabQuota);
  tabsWrap.appendChild(tabTokens);

  const filesBtn = env.doc.createElement('button');
  filesBtn.id = 'ag-ide-btn-files';
  const filesDrawer = env.doc.createElement('div');
  filesDrawer.id = 'ag-ide-files-drawer';
  filesDrawer.hidden = true;
  const filesList = env.doc.createElement('div');
  filesList.id = 'ag-ide-files-list';
  const filesCount = env.doc.createElement('span');
  filesCount.id = 'ag-ide-files-count';
  filesDrawer.appendChild(filesCount);
  filesDrawer.appendChild(filesList);

  env.doc.body.appendChild(bootEl);
  env.doc.body.appendChild(dot);
  env.doc.body.appendChild(sel);
  env.doc.body.appendChild(tabsWrap);
  env.doc.body.appendChild(filesBtn);
  env.doc.body.appendChild(filesDrawer);

  const postedMessages = [];
  let tickCalls = 0;
  const sandbox = {
    window: env.win,
    document: env.doc,
    MutationObserver: env.win.MutationObserver,
    acquireVsCodeApi: () => ({ postMessage: msg => postedMessages.push(msg) }),
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    JSON,
    Error,
    __AGContextMeter: {
      tick: () => { tickCalls += 1; },
      showPanel: () => {}
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(WEBVIEW_BOOTSTRAP_SRC, sandbox);

  env.doc.dispatchEvent({ type: 'DOMContentLoaded' });
  assert.equal(dot.getAttribute('data-state'), 'connected');
  assert.equal(tabContext.getAttribute('tabindex'), '0');
  assert.equal(tabQuota.getAttribute('tabindex'), '-1');

  sel.value = '';
  sel.dispatchEvent({ type: 'change' });
  assert.equal(env.win.__AGContextMeterHostTransport.getActiveRoute(), null);
  assert.equal(dot.getAttribute('data-state'), 'unmatched');
  assert.equal(tickCalls, 1);

  tabContext.focus();
  tabContext.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(env.doc.activeElement, tabQuota);
  assert.equal(tabQuota.getAttribute('tabindex'), '0');
  assert.equal(tabContext.getAttribute('tabindex'), '-1');

  tabQuota.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(env.doc.activeElement, tabTokens);
  tabTokens.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(env.doc.activeElement, tabContext);

  const resolvers = [];
  env.win.__AGContextMeterHostTransport.invoke = (route) => {
    if (route === '/context-env-inventory') {
      return new Promise(resolve => resolvers.push(resolve));
    }
    return Promise.resolve({ ok: true });
  };

  filesBtn.click();
  assert.equal(filesDrawer.hidden, false);
  env.win.dispatchEvent({ type: 'message', data: { type: 'refresh' } });
  assert.equal(resolvers.length, 2);

  resolvers[1]({ ok: true, inventory: { memoryFiles: [{ itemId: 'new-1', name: 'NEW.md' }] } });
  await new Promise(r => setImmediate(r));
  assert.equal(filesList.children.length, 1);
  assert.equal(filesList.children[0].dataset.itemId, 'new-1');

  resolvers[0]({ ok: true, inventory: { memoryFiles: [{ itemId: 'old-1', name: 'OLD.md' }] } });
  await new Promise(r => setImmediate(r));
  assert.equal(filesList.children.length, 1);
  assert.equal(filesList.children[0].dataset.itemId, 'new-1');

  filesDrawer.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(filesDrawer.hidden, true);
  assert.equal(filesBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(env.doc.activeElement, filesBtn);
});

test('R10-05: status-bar 四舍五入、阈值 0 不误报、无告警无条件清 backgroundColor，i18n 普通文件/2MB/负缓存校验', (t) => {
  const rounded = formatStatusBarState({
    connected: true,
    usedTokens: 426000,
    limitTokens: 1000000,
    usagePct: 42.6,
    quotaSummary: '80%',
    lowestQuotaPct: 80
  }, { lang: 'en', lowQuotaThresholdPct: 20 });
  assert.match(rounded.text, /\(43%\)/);
  assert.match(rounded.tooltip, /\(43%\)/);
  assert.equal(rounded.isWarning, false);

  const zeroThreshold = formatStatusBarState({
    connected: true,
    usedTokens: 100000,
    limitTokens: 1000000,
    usagePct: 10,
    quotaSummary: '0%',
    lowestQuotaPct: 0,
    lowQuotaWarning: false
  }, { lang: 'en', lowQuotaThresholdPct: 0 });
  assert.equal(zeroThreshold.isWarning, false);

  class FakeThemeColor {
    constructor(id) { this.id = id; }
  }
  const sbItem = {
    text: '',
    tooltip: '',
    backgroundColor: new FakeThemeColor('statusBarItem.warningBackground'),
    show() {},
    hide() {}
  };
  resetStatusBarCommitCache(sbItem);
  applyStatusBarState(sbItem, { text: 'OK', tooltip: 'OK', isWarning: false });
  assert.equal(sbItem.backgroundColor, undefined);

  sbItem.backgroundColor = new FakeThemeColor('statusBarItem.warningBackground');
  applyStatusBarState(sbItem, { text: 'OK', tooltip: 'OK', isWarning: false });
  assert.equal(sbItem.backgroundColor, undefined);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-i18n-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const localesDir = path.join(tmpDir, 'locales');
  fs.mkdirSync(localesDir, { recursive: true });

  fs.mkdirSync(path.join(localesDir, 'ja.json'));
  fs.writeFileSync(path.join(localesDir, 'ko.json'), '{"a":"' + 'x'.repeat(2 * 1024 * 1024 + 64) + '"}', 'utf8');
  fs.writeFileSync(path.join(localesDir, 'de.json'), JSON.stringify({ hello: 'Hallo' }), 'utf8');

  clearLocaleCaches();
  assert.equal(loadPanelLocaleBundle('ja', tmpDir), null);
  assert.equal(loadPanelLocaleBundle('ko', tmpDir), null);
  assert.equal(loadPanelLocaleBundle('fr', tmpDir), null);
  const statsAfterMiss = getLocaleCacheStats();
  assert.equal(statsAfterMiss.panelMisses, 3);
  assert.equal(statsAfterMiss.panelRejected >= 2, true);

  assert.equal(loadPanelLocaleBundle('fr', tmpDir), null);
  assert.equal(loadPanelLocaleBundle('ko', tmpDir), null);
  const statsAfterNegHit = getLocaleCacheStats();
  assert.equal(statsAfterNegHit.panelMisses, 3);
  assert.equal(statsAfterNegHit.panelHits, 2);

  const deBundle = loadPanelLocaleBundle('de', tmpDir);
  assert.equal(deBundle?.hello, 'Hallo');
});
