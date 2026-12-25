'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const uiFeedback = require('../src/renderer/ui-feedback.js');
const requestsTable = require('../src/renderer/requests-table.js');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const morphToolbar = require('../src/renderer/morph-indicator-toolbar.js');
const configBackupUi = require('../src/renderer/config-backup-sync-ui.js');
const core = require('../lib/meter-core.js');

function createMicroDom(opts = {}) {
  let screenX = Number.isFinite(Number(opts.screenX)) ? Number(opts.screenX) : 100;
  let screenY = Number.isFinite(Number(opts.screenY)) ? Number(opts.screenY) : 80;
  let reducedMotion = Boolean(opts.reducedMotion);
  const docListeners = new Map();
  const winListeners = new Map();
  const animateCalls = [];

  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cs) { cs.forEach((c) => { if (c) this.set.add(c); }); this.sync(); }
    remove(...cs) { cs.forEach((c) => this.set.delete(c)); this.sync(); }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) { return this.set.has(c); }
    sync() { this.el._className = Array.from(this.set).join(' '); }
    setFromString(str) {
      this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
      this.sync();
    }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (parts[parts.length - 2] === '>') {
        return matchSimple(el, parts[parts.length - 1]) && Boolean(el.parentElement && matchSimple(el.parentElement, parts[parts.length - 3]));
      }
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        if (parts[i] === '>') continue;
        while (cur && !matchSimple(cur, parts[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  function matchSimple(el, sel) {
    let rem = sel;
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const actual = el.getAttribute(m[1]);
      if (actual == null) return false;
      if (m[2] !== undefined && actual !== m[2]) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function parseHtmlInto(parent, htmlStr, doc) {
    parent.children = [];
    parent._textContent = '';
    const str = String(htmlStr || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon']);
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m[4] !== undefined) {
        const cur = stack[stack.length - 1];
        if (cur && m[4]) cur._textContent += m[4];
        continue;
      }
      const isClose = Boolean(m[1]);
      const tag = m[2];
      const attrsRaw = m[3] || '';
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const selfClosing = /\/\s*$/.test(attrsRaw) || voidTags.has(tag.toLowerCase());
      const node = doc.createElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
      let am;
      while ((am = attrRe.exec(attrsRaw.replace(/\/\s*$/, ''))) !== null) {
        const k = am[1];
        if (!k) continue;
        const v = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : '');
        if (k === 'class') node.className = v;
        else if (k === 'id') node.id = v;
        else if (k === 'hidden') { node.hidden = true; node.setAttribute('hidden', v); }
        else if (k === 'disabled') { node.disabled = true; node.setAttribute('disabled', v); }
        else node.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(node);
      if (!selfClosing) stack.push(node);
    }
  }

  class Node {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || '').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this._className = '';
      this.classList = new ClassList(this);
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.isConnected = false;
      this.title = '';
      this.value = '';
      this.checked = false;
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 1200;
      this.offsetWidth = 100;
      this.offsetHeight = 32;
      this.shadowRoot = null;
      this.host = null;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this.classList.setFromString(v); }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get nextSibling() { return this.nextElementSibling; }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'class') this.className = val;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    hasAttribute(k) { return this.attrs.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this.attrs.delete(key);
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[camel];
      }
    }
    toggleAttribute(k, force) {
      const next = force === undefined ? !this.hasAttribute(k) : Boolean(force);
      if (next) this.setAttribute(k, '');
      else this.removeAttribute(k);
      return next;
    }
    attachShadow() {
      const sh = new Node('#shadow-root', this.ownerDocument, 11);
      sh.host = this;
      sh.isConnected = this.isConnected;
      this.shadowRoot = sh;
      return sh;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getBoundingClientRect() {
      return { width: this.clientWidth || 320, height: this.clientHeight || 120, top: 0, left: 0, right: this.clientWidth || 320, bottom: this.clientHeight || 120 };
    }
    getContext() {
      const noop = () => {};
      return {
        canvas: this, save: noop, restore: noop, clearRect: noop, setTransform: noop, scale: noop,
        beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, rect: noop, roundRect: noop,
        fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop,
        arc: noop, arcTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop, translate: noop, rotate: noop,
        setLineDash: noop, clip: noop,
        createLinearGradient: () => ({ addColorStop: noop }),
        measureText: () => ({ width: 40 })
      };
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        for (const ch of child.children.slice()) this.appendChild(ch);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      const setConn = (n, c) => {
        n.isConnected = c;
        if (n.shadowRoot) setConn(n.shadowRoot, c);
        for (const ch of n.children) setConn(ch, c);
      };
      setConn(child, this.isConnected);
      this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      newNode.isConnected = this.isConnected;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; ch.isConnected = false; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = false;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() { this.ownerDocument.activeElement = this; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        detail: ev.detail || 0,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) fn(event);
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    matches(selector) {
      return String(selector).split(',').map((s) => s.trim()).filter(Boolean).some((sel) => matchSingle(this, sel));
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
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    getElementById(id) { return this.querySelector(`#${id}`); }
    getAnimations() { return []; }
    animate(keyframes, animOpts = {}) {
      const duration = Number(animOpts.duration || 0);
      const record = { node: this, keyframes, options: animOpts, startedAt: Date.now(), finishedAt: null, paused: false, cancelled: false };
      animateCalls.push(record);
      const anim = {
        onfinish: null,
        oncancel: null,
        pause() { record.paused = true; },
        play() { record.paused = false; },
        cancel() {
          record.cancelled = true;
          clearTimeout(timer);
          if (typeof anim.oncancel === 'function') anim.oncancel();
        }
      };
      const timer = setTimeout(() => {
        if (record.cancelled) return;
        record.finishedAt = Date.now();
        if (typeof anim.onfinish === 'function') anim.onfinish();
      }, Math.max(0, duration));
      return anim;
    }
  }

  const doc = {
    nodeType: 9,
    hidden: Boolean(opts.hidden),
    visibilityState: opts.hidden ? 'hidden' : 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement(tag) { return new Node(tag, doc, 1); },
    createElementNS(_ns, tag) { return new Node(tag, doc, 1); },
    createDocumentFragment() { return new Node('#fragment', doc, 11); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.documentElement = new Node('html', doc, 1);
  doc.documentElement.isConnected = true;
  doc.head = new Node('head', doc, 1);
  doc.body = new Node('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    get screenX() { return screenX; },
    set screenX(v) { screenX = v; },
    get screenY() { return screenY; },
    set screenY(v) { screenY = v; },
    performance: { now: () => Date.now() },
    navigator: { clipboard: { writeText: async () => {} } },
    matchMedia: (q) => ({
      matches: String(q).includes('prefers-reduced-motion') ? reducedMotion : false,
      addEventListener() {},
      removeEventListener() {}
    }),
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', transform: 'none' }),
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    animateCalls,
    setReducedMotion(v) { reducedMotion = Boolean(v); },
    setHidden(v) { doc.hidden = Boolean(v); doc.visibilityState = v ? 'hidden' : 'visible'; }
  };
}

function loadQuotaBoardModule(env) {
  let nowMs = 1000;
  let rafId = 1;
  let timerId = 1;
  const rafs = new Map();
  const timers = new Map();
  const qbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
  const wrapped = `(function(){\n${qbSrc}\nreturn {\n  QUOTA_BOARD_MOTION_CSS,\n  qbIsQuickHidden,\n  qbIsDocumentHidden,\n  buildQuotaBoardItemsFromView,\n  createQuotaBoardController\n};\n})()`;
  const sandbox = {
    window: env.win,
    document: env.doc,
    __AGContextMeterCore: core,
    t: (k) => String(k || ''),
    currentPanelLanguage: 'en',
    resolveTheme: () => 'dark',
    formatCountdownMsCompact: () => '1h 20m',
    formatQuotaWindowTitle: (b) => String(b?.windowKey || '5h'),
    performance: { now: () => nowMs },
    requestAnimationFrame: (cb) => { const id = rafId++; rafs.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { rafs.delete(id); },
    setTimeout: (cb, ms) => { const id = timerId++; timers.set(id, { cb, at: nowMs + Math.max(0, Number(ms) || 0) }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    Math, Date, Number, String, Boolean, Array, Object, Map, Set, WeakMap, Promise, JSON, RegExp, Error, console
  };
  const mod = vm.runInNewContext(wrapped, sandbox);
  const step = (deltaMs, frameMs = 16) => {
    const end = nowMs + deltaMs;
    while (nowMs < end) {
      nowMs = Math.min(end, nowMs + frameMs);
      for (const [id, item] of Array.from(timers.entries())) {
        if (item.at <= nowMs) { timers.delete(id); item.cb(); }
      }
      const list = Array.from(rafs.entries());
      rafs.clear();
      for (const [, cb] of list) cb(nowMs);
    }
  };
  return { mod, rafs, timers, step };
}

test('W39-A5-1 1: AG_REFRESH_SPIN_SELECTOR 覆盖全部刷新按钮并严格排除 #ag-overview-mode-toggle-btn', async () => {
  const requiredSelectors = [
    '.ag-ns-refresh-btn',
    '[data-gemini-reset-action="refresh"]',
    '#ag-ac-btn-refresh-all',
    '[data-cl-action="sync"]',
    '[data-cl-action="refresh-thread"]',
    '#ag-cbs-btn-refresh',
    '[data-cbs-action="refresh"]',
    '[data-ssu-action="refresh"]',
    '#ag-ssu-refresh-btn',
    '[data-ub-action="refresh"]',
    '.ub-refresh-btn',
    '.qb-refresh-btn',
    '[data-qb-action="refresh"]',
    '[data-fsp-action="refresh"]'
  ];
  for (const sel of requiredSelectors) {
    assert.ok(uiFeedback.AG_REFRESH_SPIN_SELECTOR.includes(sel), `AG_REFRESH_SPIN_SELECTOR 缺少 ${sel}`);
  }
  assert.equal(uiFeedback.AG_REFRESH_SPIN_SELECTOR.includes('#ag-overview-mode-toggle-btn'), false);

  const env = createMicroDom();
  const excludedBtn = env.doc.createElement('button');
  excludedBtn.id = 'ag-overview-mode-toggle-btn';
  excludedBtn.setAttribute('data-ag-refresh-spin', 'true');
  excludedBtn.appendChild(env.doc.createElement('svg'));
  env.doc.body.appendChild(excludedBtn);

  await uiFeedback.agSpinRefreshIcon(excludedBtn, Promise.resolve({ ok: true }));
  const flashed = await uiFeedback.agFlashRefreshSuccessCheck(excludedBtn);
  assert.equal(flashed, false);
  assert.equal(env.animateCalls.length, 0);
  assert.equal(excludedBtn.classList.contains('is-spin-once'), false);
  assert.equal(excludedBtn.classList.contains('is-ag-refresh-done'), false);
});

test('W39-A5-1 2: 50ms 极速返回下完整跑满 >=500ms 整圈旋转 + is-ag-refresh-done 完成态并干净回收，失败不亮完成态', async () => {
  const env = createMicroDom();
  const btn = env.doc.createElement('button');
  btn.setAttribute('data-ag-refresh-spin', 'true');
  const svg = env.doc.createElement('svg');
  btn.appendChild(svg);
  env.doc.body.appendChild(btn);

  const fastPromise = new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 50));
  const startedAt = Date.now();
  const spinP = uiFeedback.agSpinRefreshIcon(btn, fastPromise, { doneDurationMs: 160 });

  assert.equal(btn.classList.contains('is-spin-once'), true);
  assert.equal(env.animateCalls.length, 1);
  assert.ok(env.animateCalls[0].options.duration >= 500 && env.animateCalls[0].options.duration <= 600);
  assert.equal(env.animateCalls[0].options.easing, 'cubic-bezier(0.22, 1, 0.36, 1)');

  await spinP;
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed >= 500, `50ms 极速返回也必须跑满 >=500ms 整圈，实测=${elapsed}ms`);
  assert.equal(btn.classList.contains('is-spin-once'), false);
  assert.equal(btn.classList.contains('is-ag-refresh-done'), true);
  assert.equal(btn.getAttribute('data-ag-refresh-done'), 'true');
  assert.equal(svg.style.willChange || '', '');

  await new Promise((r) => setTimeout(r, 220));
  assert.equal(btn.classList.contains('is-ag-refresh-done'), false);
  assert.equal(btn.getAttribute('data-ag-refresh-done'), null);

  btn.setAttribute('data-refresh-error', 'true');
  const errSpin = uiFeedback.agSpinRefreshIcon(btn, Promise.resolve({ ok: false }), { firstTurnMs: 450, doneDurationMs: 160 });
  await errSpin;
  assert.equal(btn.classList.contains('is-ag-refresh-done'), false);

  btn.removeAttribute('data-refresh-error');
  assert.doesNotMatch(uiFeedback.AG_UI_FEEDBACK_CSS, /\.is-ag-refresh-done[^{]*\{[^}]*\binfinite\b/i);
  assert.doesNotMatch(uiFeedback.AG_UI_FEEDBACK_CSS, /\.is-ag-refresh-done[^{]*\{[^}]*will-change/i);
});

test('W39-A5-1 3: prefers-reduced-motion 与 -32000 最小化及 document.hidden 均零动画零后台 GPU 消耗', async () => {
  const envReduced = createMicroDom({ reducedMotion: true });
  const btn1 = envReduced.doc.createElement('button');
  btn1.appendChild(envReduced.doc.createElement('svg'));
  envReduced.doc.body.appendChild(btn1);
  await uiFeedback.agSpinRefreshIcon(btn1, Promise.resolve({ ok: true }));
  assert.equal(envReduced.animateCalls.length, 0);
  assert.equal(btn1.classList.contains('is-spin-once'), false);
  assert.equal(btn1.classList.contains('is-ag-refresh-done'), false);
  assert.equal(await uiFeedback.agFlashRefreshSuccessCheck(btn1), false);

  const envMin = createMicroDom({ screenX: -32000, screenY: -32000 });
  const btn2 = envMin.doc.createElement('button');
  btn2.appendChild(envMin.doc.createElement('svg'));
  envMin.doc.body.appendChild(btn2);
  await uiFeedback.agSpinRefreshIcon(btn2, Promise.resolve({ ok: true }));
  assert.equal(envMin.animateCalls.length, 0);
  assert.equal(btn2.classList.contains('is-spin-once'), false);
  assert.equal(btn2.classList.contains('is-ag-refresh-done'), false);
  assert.equal(await uiFeedback.agFlashRefreshSuccessCheck(btn2), false);

  const envHidden = createMicroDom({ hidden: true });
  const btn3 = envHidden.doc.createElement('button');
  btn3.appendChild(envHidden.doc.createElement('svg'));
  envHidden.doc.body.appendChild(btn3);
  await uiFeedback.agSpinRefreshIcon(btn3, Promise.resolve({ ok: true }));
  assert.equal(envHidden.animateCalls.length, 0);
  assert.equal(btn3.classList.contains('is-ag-refresh-done'), false);
});

test('W39-A5-1 4: 五大模块刷新前后按钮 btnBefore === btnAfter 零销毁重建且原地平滑去抽搐', async () => {
  const env = createMicroDom();
  const prevGlobalSpin = globalThis.__agSpinRefreshIcon;
  const prevGlobalFlash = globalThis.__agFlashRefreshSuccessCheck;
  globalThis.__agSpinRefreshIcon = uiFeedback.agSpinRefreshIcon;
  globalThis.__agFlashRefreshSuccessCheck = uiFeedback.agFlashRefreshSuccessCheck;

  try {
    const now = Date.now();
    let rtRecords = [
      { callId: 'c1', timestamp: now - 5000, model: 'gemini-3-pro', status: 'ok', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, ttftMs: 420, durationMs: 1200, source: 'antigravity' },
      { callId: 'c2', timestamp: now - 3000, model: 'gemini-3-pro', status: 'ok', inputTokens: 900, outputTokens: 180, cacheReadTokens: 0, ttftMs: 380, durationMs: 1100, source: 'antigravity' }
    ];
    const rtHost = env.doc.createElement('div');
    env.doc.body.appendChild(rtHost);
    let midRefreshRowCount = -1;
    const rtCtrl = requestsTable.createRequestsTable(rtHost, {
      document: env.doc,
      window: env.win,
      sortDropdownMod: reqSortDropdown,
      initialWidth: 1200,
      getRecords: () => rtRecords,
      onRefresh: async () => {
        const snapshot = rtRecords.slice();
        rtRecords = [];
        rtCtrl.refresh();
        midRefreshRowCount = rtCtrl.shadow.querySelectorAll('tr.rt-row').length;
        await new Promise((r) => setTimeout(r, 30));
        rtRecords = [...snapshot, { callId: 'c3', timestamp: now - 1000, model: 'gemini-3-pro', status: 'ok', inputTokens: 800, outputTokens: 150, cacheReadTokens: 0, ttftMs: 310, durationMs: 900, source: 'antigravity' }];
        return { ok: true };
      }
    });
    const rtBtnBefore = rtCtrl.shadow.querySelector('[data-rt-action="refresh"]');
    const rtHeadBefore = rtCtrl.shadow.querySelector('thead');
    await rtCtrl.triggerRefresh();
    const rtBtnAfter = rtCtrl.shadow.querySelector('[data-rt-action="refresh"]');
    const rtHeadAfter = rtCtrl.shadow.querySelector('thead');
    assert.strictEqual(rtBtnBefore, rtBtnAfter, 'requests-table 刷新按钮不得销毁重建');
    assert.strictEqual(rtHeadBefore, rtHeadAfter, 'requests-table 表头不得销毁重建');
    assert.equal(midRefreshRowCount, 2, 'requests-table 刷新中途不得清空已有行塌陷');
    assert.equal(rtCtrl.shadow.querySelectorAll('tr.rt-row').length, 3);
    assert.equal(rtBtnAfter.classList.contains('is-ag-refresh-done'), true);
    rtCtrl.destroy();

    const mtbHost = env.doc.createElement('div');
    env.doc.body.appendChild(mtbHost);
    const mtbCtrl = morphToolbar.createMorphIndicatorToolbarController({
      document: env.doc,
      window: env.win,
      quotaRefreshThrottleMs: 0
    });
    mtbCtrl.mount(mtbHost);
    mtbCtrl.render({ quota5h: { remainingFraction: 0.72, status: 'ok' }, quota7d: { remainingFraction: 0.64, status: 'ok' } });
    const mtbBtnBefore = mtbHost.querySelector('#ag-v2-mtb-slot-ring-primary');
    const arcBefore = mtbHost.querySelector('#ag-v2-mtb-ring-primary-arc').getAttribute('stroke-dashoffset');
    mtbBtnBefore.click();
    assert.equal(mtbBtnBefore.getAttribute('data-refreshing'), 'true');
    mtbCtrl.render({ quota5h: null, quota7d: null, refreshing: true });
    const mtbBtnAfter = mtbHost.querySelector('#ag-v2-mtb-slot-ring-primary');
    const arcDuring = mtbHost.querySelector('#ag-v2-mtb-ring-primary-arc').getAttribute('stroke-dashoffset');
    assert.strictEqual(mtbBtnBefore, mtbBtnAfter, 'morph-indicator-toolbar 按钮不得销毁重建');
    assert.equal(mtbBtnAfter.getAttribute('data-refreshing'), 'true', '刷新保护窗内不得被提前截断');
    assert.equal(arcDuring, arcBefore, '刷新期间空快照不得将进度环清零跳闪');
    mtbCtrl.destroy();

    const qbEnv = createMicroDom();
    const { mod: qbMod, rafs: qbRafs, step: qbStep } = loadQuotaBoardModule(qbEnv);
    assert.doesNotMatch(qbMod.QUOTA_BOARD_MOTION_CSS, /will-change\s*:\s*transform/i, 'quota-board 常驻列表行不得保留静态 will-change: transform');
    assert.match(qbMod.QUOTA_BOARD_MOTION_CSS, /will-change\s*:\s*auto/i);

    const qbHeader = qbEnv.doc.createElement('div');
    const qbRefreshBtn = qbEnv.doc.createElement('button');
    qbRefreshBtn.id = 'btn-quota-refresh';
    qbRefreshBtn.appendChild(qbEnv.doc.createElement('svg'));
    qbHeader.appendChild(qbRefreshBtn);
    qbEnv.doc.body.appendChild(qbHeader);

    const qbBoard = qbEnv.doc.createElement('div');
    qbEnv.doc.body.appendChild(qbBoard);
    const qbCtrl = qbMod.createQuotaBoardController(qbBoard, {});
    const mkView = (frac) => ({
      accountScopeKey: 'acct_w39',
      currentModel: { poolKey: 'shared_gemini_main' },
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        models: ['gemini-4-neon-high'],
        buckets: [
          { bucketId: 'gemini_weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: frac, hasResetTime: true, resetAtMs: now + 86400000 },
          { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', remainingFraction: frac, hasResetTime: true, resetAtMs: now + 3600000 }
        ]
      }]
    });
    const initItems = qbMod.buildQuotaBoardItemsFromView(mkView(0.8), now, {}).items;
    const nextItems = qbMod.buildQuotaBoardItemsFromView(mkView(0.6), now + 1000, {}).items;
    qbCtrl.syncStatic(initItems, { forceStatic: true });
    const qbBtnBefore = qbEnv.doc.getElementById('btn-quota-refresh');
    const qbRowBefore = qbBoard.children[0];
    const runId = qbCtrl.beginManualRefreshCycle(1, initItems);
    qbStep(300, 16);
    const midState = qbCtrl.getDebugState();
    assert.equal(midState.rows[0].pctText, '80%', 'quota-board 刷新期间不得先清零暴跌');
    assert.equal(midState.rows[0].visualLitCount, 16, 'quota-board 刷新期间不得清空已点亮格子');
    const completeP = qbCtrl.completeManualRefreshCycle(runId, nextItems, { skipPause: true });
    for (let tick = 0; tick < 20; tick += 1) {
      await Promise.resolve();
      qbStep(120, 16);
    }
    await completeP;
    const qbBtnAfter = qbEnv.doc.getElementById('btn-quota-refresh');
    const qbRowAfter = qbBoard.children[0];
    assert.strictEqual(qbBtnBefore, qbBtnAfter, 'quota-board 刷新按钮不得销毁重建');
    assert.strictEqual(qbRowBefore, qbRowAfter, 'quota-board 刷新前后卡片行不得销毁重建');
    assert.equal(qbCtrl.getDebugState().rows[0].pctText, '60%');
    assert.equal(qbCtrl.getDebugState().rows[0].visualLitCount, 12);

    qbEnv.win.screenX = -32000;
    qbEnv.win.screenY = -32000;
    assert.equal(qbMod.qbIsQuickHidden(qbBoard), true, 'Windows -32000 最小化时 qbIsQuickHidden 必须返回 true');
    const minRunId = qbCtrl.beginManualRefreshCycle(2, nextItems);
    assert.equal(qbRafs.size, 0, 'Windows -32000 最小化期间不得启动 rAF');
    await qbCtrl.completeManualRefreshCycle(minRunId, initItems, { skipPause: true });
    assert.equal(qbRafs.size, 0);
    qbCtrl.destroy();

    const ubSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
    const ubSandbox = {
      window: env.win,
      document: env.doc,
      globalThis,
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      CSS: { escape: (s) => String(s) },
      Intl, Math, Date, Number, String, Boolean, Array, Object, Map, Set, WeakMap, Promise, JSON, RegExp, Error,
      setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimeout,
      setInterval: (fn, ms) => setInterval(fn, ms).unref(),
      clearInterval,
      queueMicrotask,
      console,
      requestAnimationFrame: (cb) => { cb(Date.now()); return 1; },
      cancelAnimationFrame: () => {},
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      getComputedStyle: env.win.getComputedStyle,
      performance: env.win.performance,
      matchMedia: env.win.matchMedia
    };
    vm.runInNewContext(ubSrc, ubSandbox);
    let ubRemain = 0.82;
    let ubSynced = now - 60000;
    const ubHost = env.doc.createElement('div');
    env.doc.body.appendChild(ubHost);
    const ubApi = ubSandbox.createUsageBillingCenter({
      t: (k) => String(k || ''),
      preferences: () => ({}),
      read: () => ({
        scope: 'acct_w39',
        accounts: [{ isActive: true, accountScopeKey: 'acct_w39', email: 'w39@example.com' }],
        snapshot: {
          fetchedAtMs: ubSynced,
          pools: [{
            poolKey: 'shared_gemini_main',
            poolLabel: 'Gemini',
            buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: ubRemain, resetAtMs: now + 7200000 }]
          }]
        },
        intervals: [],
        raw: { entries: [] },
        plan: { tierName: 'Pro', officialPriceMonthly: 20 }
      }),
      refresh: async () => {
        await new Promise((r) => setTimeout(r, 30));
        ubRemain = 0.74;
        ubSynced = now;
        return { ok: true };
      },
      now: () => now
    });
    const ubCtrl = ubApi.mount(ubHost);
    const ubShadow = ubHost.shadowRoot;
    const ubBtnBefore = ubShadow.querySelector('[data-action="refresh"]');
    const ubCanvasBefore = ubShadow.querySelector('.bh-canvas');
    assert.ok(ubBtnBefore, '账单中心应渲染刷新按钮');
    assert.equal(ubBtnBefore.getAttribute('data-ub-action'), 'refresh');
    assert.equal(ubBtnBefore.classList.contains('ub-refresh-btn'), true);
    await ubCtrl.refresh();
    const ubBtnAfter = ubShadow.querySelector('[data-action="refresh"]');
    const ubCanvasAfter = ubShadow.querySelector('.bh-canvas');
    assert.strictEqual(ubBtnBefore, ubBtnAfter, 'usage-billing-center 刷新按钮不得销毁重建');
    assert.strictEqual(ubCanvasBefore, ubCanvasAfter, 'usage-billing-center 趋势图画布不得整页销毁闪白');
    assert.equal(ubShadow.querySelector('.bh-v').textContent, '74%');
    assert.equal(ubBtnAfter.classList.contains('is-ag-refresh-done'), true);
    ubCtrl.destroy();

    const cbsHost = env.doc.createElement('div');
    cbsHost.innerHTML = configBackupUi.buildConfigBackupSyncCardHtml();
    env.doc.body.appendChild(cbsHost);
    let cbsList = [
      { id: 'snap-1', reason: 'import', appVersion: '1.1.69', createdAt: now - 10000, sizeBytes: 2048 }
    ];
    let cbsMidEmpty = false;
    const cbsCtrl = configBackupUi.initConfigBackupSyncSettings(cbsHost, {
      document: env.doc,
      window: env.win,
      autoLoad: false,
      request: async (endpoint) => {
        if (endpoint === '/config-backup-snapshots') {
          const listBox = cbsHost.querySelector('#ag-cbs-snapshots-list');
          if (listBox && listBox.querySelectorAll('.ag-cbs-snap-item').length === 0 && cbsList.length > 0 && cbsCtrl.getState().snapshotsLoaded) {
            cbsMidEmpty = true;
          }
          await new Promise((r) => setTimeout(r, 30));
          return { ok: true, snapshots: cbsList.slice() };
        }
        return { ok: true };
      }
    });
    await cbsCtrl.loadSnapshots();
    const cbsBtnBefore = cbsHost.querySelector('#ag-cbs-btn-refresh-snapshots');
    const cbsItemBefore = cbsHost.querySelector('.ag-cbs-snap-item[data-snapshot-id="snap-1"]');
    assert.ok(cbsBtnBefore);
    assert.ok(cbsItemBefore);
    assert.equal(cbsBtnBefore.getAttribute('data-cbs-action'), 'refresh');
    await cbsCtrl.loadSnapshots({ showLoading: true, fromButton: true });
    const cbsBtnAfter = cbsHost.querySelector('#ag-cbs-btn-refresh-snapshots');
    const cbsItemAfter = cbsHost.querySelector('.ag-cbs-snap-item[data-snapshot-id="snap-1"]');
    assert.strictEqual(cbsBtnBefore, cbsBtnAfter, 'config-backup-sync-ui 刷新按钮不得销毁重建');
    assert.strictEqual(cbsItemBefore, cbsItemAfter, 'config-backup-sync-ui 已有快照行应原地复用零抽搐');
    assert.equal(cbsMidEmpty, false, 'config-backup-sync-ui 刷新期间不得先暴闪空列表');
    assert.equal(cbsBtnAfter.classList.contains('is-ag-refresh-done'), true);
    cbsCtrl.dispose();
  } finally {
    globalThis.__agSpinRefreshIcon = prevGlobalSpin;
    globalThis.__agFlashRefreshSuccessCheck = prevGlobalFlash;
  }
});
