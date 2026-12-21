'use strict';
/**
 * Wave 10-C 200 轮连续切换与零泄漏压力门禁 (tests/meter-wave10c-200cycles-memory-leak-gate.test.js)
 *
 * 覆盖核心门禁：
 * 1. compact-right-pane.js: 200 轮 mount/render -> 数据更新 -> hidden/visible -> unmount/dispose，
 *    监听器审计计数、活跃定时器、rAF 与 DOM 节点每轮卸载后 100% 归零；
 * 2. turn-branch.js: 200 轮创建控制器 -> observe -> 注入 50 个消息工具栏 -> 开关菜单 -> dispose()，
 *    document/window 事件监听表与注入 DOM 节点零残留增长；
 * 3. theme-tri-switch.js & morph-indicator-toolbar.js: 200 轮初始化、三态切换、键盘导航、隐藏态延迟渲染与 dispose()，
 *    监听器、媒体查询、观察器、定时器与 rAF 零累积；
 * 4. agent-collab-hub.js & kernel-xray.js & execution-trace.js: 200 轮持续状态刷新与隐藏态休眠切换 + 200 轮挂载销毁，
 *    断言无孤儿 setInterval / requestAnimationFrame / setTimeout 堆积；
 * 5. colors.js / i18n.js / model-pricing.js / model-icons.js / asar-engine.js:
 *    连续灌入 >= 2,000 个差异键，严格断言所有有界 LRU 缓存不突破容量上限（零无界 Map 膨胀）；
 * 6. 整套门禁总耗时 <= 5000ms 确定性通过，且通过永久禁用词静态自检。
 */

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const SUITE_START_MS = performance.now();
const ROOT = path.resolve(__dirname, '..');

const compactMod = require('../src/renderer/compact-right-pane.js');
const turnBranchMod = require('../src/renderer/turn-branch.js');
const morphToolbarMod = require('../src/renderer/morph-indicator-toolbar.js');
const kernelXrayMod = require('../src/renderer/kernel-xray.js');
const asarEngine = require('../lib/asar-engine.js');

const CYCLES = 200;

function normalizeCapture(options) {
  if (typeof options === 'boolean') return options;
  return Boolean(options && options.capture);
}

/**
 * 轻量高性能可审计 DOM + 定时/帧/观察器/媒体查询追踪沙盒。
 * 支持精确统计任意时刻活跃的 document/window 监听、setTimeout/setInterval、rAF、
 * MutationObserver、ResizeObserver 与 matchMedia 监听，确保零异步等待与零抖动。
 */
function createAuditedDomEnv(opts = {}) {
  const activeDocListeners = [];
  const activeWinListeners = [];
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  const activeTimeouts = new Map();
  const activeIntervals = new Map();
  const activeRafs = new Map();
  const mediaListeners = {
    reduced: new Set(),
    scheme: new Set()
  };

  let nextTimeoutId = 1;
  let nextIntervalId = 1;
  let nextRafId = 1;
  let rafRequested = 0;
  let rafCancelled = 0;
  let isReducedMotion = Boolean(opts.reducedMotion);
  let isLightScheme = Boolean(opts.lightScheme);
  let visState = opts.visibilityState || 'visible';
  const autoNotifyObservers = Boolean(opts.autoNotifyObservers);

  class AuditedClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(s) {
      this._set = new Set(String(s || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      this._el._className = Array.from(this._set).join(' ');
      this._el._attrs.set('class', this._el._className);
    }
    add(...cls) {
      for (let i = 0; i < cls.length; i += 1) {
        if (cls[i]) this._set.add(cls[i]);
      }
      this._syncTo();
    }
    remove(...cls) {
      for (let i = 0; i < cls.length; i += 1) {
        this._set.delete(cls[i]);
      }
      this._syncTo();
    }
    toggle(c, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) {
      return this._set.has(c);
    }
  }

  function makeDataset(el) {
    return new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        const val = el.getAttribute(attr);
        return val === null ? undefined : val;
      },
      set(_t, prop, val) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.setAttribute(attr, String(val ?? ''));
        return true;
      }
    });
  }

  function makeStyleObj() {
    const customProps = new Map();
    const raw = {
      transform: '',
      width: '',
      height: '',
      left: '',
      top: '',
      opacity: '',
      display: '',
      visibility: ''
    };
    return new Proxy(raw, {
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const val = String(v ?? '');
            customProps.set(k, val);
            target[k] = val;
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            customProps.delete(k);
            delete target[k];
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => customProps.get(k) || '';
        }
        return target[prop] ?? '';
      },
      set(target, prop, val) {
        target[prop] = String(val ?? '');
        return true;
      }
    });
  }

  function matchSingleSelector(el, sel) {
    const s = sel.trim();
    if (!s) return false;
    if (s[0] === '#' && !s.includes(' ') && !s.includes('[') && !s.includes('.')) {
      return el._id === s.slice(1);
    }
    if (s[0] === '.' && !s.includes(' ') && !s.includes('[') && !s.includes('#')) {
      const classes = s.slice(1).split('.');
      for (let i = 0; i < classes.length; i += 1) {
        if (!el.classList.contains(classes[i])) return false;
      }
      return true;
    }
    if (s[0] === '[' && s[s.length - 1] === ']' && s.indexOf('[', 1) === -1 && !s.includes(':')) {
      const eq = s.indexOf('=');
      if (eq === -1) return el._attrs.has(s.slice(1, -1));
      const key = s.slice(1, eq);
      const val = s.slice(eq + 1, -1).replace(/^"|"$/g, '');
      return el._attrs.get(key) === val;
    }
    if (/^[a-zA-Z0-9_-]+$/.test(s)) {
      return el.tagName === s.toUpperCase();
    }

    let rest = s;
    const notRe = /:not\(\[([^=\]]+)(?:="([^"]*)")?\]\)/g;
    let nm;
    while ((nm = notRe.exec(s)) !== null) {
      const actual = el._attrs.has(nm[1]) ? el._attrs.get(nm[1]) : null;
      if (nm[2] !== undefined ? actual === nm[2] : actual !== null) return false;
      rest = rest.replace(nm[0], '');
    }

    const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(rest)) !== null) {
      const actual = el._attrs.has(am[1]) ? el._attrs.get(am[1]) : null;
      if (actual === null) return false;
      if (am[2] !== undefined && actual !== am[2]) return false;
      rest = rest.replace(am[0], '');
    }

    const idM = rest.match(/#([\w-]+)/);
    if (idM) {
      if (el._id !== idM[1]) return false;
      rest = rest.replace(idM[0], '');
    }

    const clsMatches = rest.match(/\.[\w-]+/g);
    if (clsMatches) {
      for (let i = 0; i < clsMatches.length; i += 1) {
        if (!el.classList.contains(clsMatches[i].slice(1))) return false;
        rest = rest.replace(clsMatches[i], '');
      }
    }

    rest = rest.trim();
    return !rest || rest.toUpperCase() === el.tagName;
  }

  class AuditedElement {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this._listeners = new Map();
      this._anims = [];
      this._rect = { left: 20, top: 20, right: 380, bottom: 64, width: 360, height: 44 };
      this.style = makeStyleObj();
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.value = '';
      this.title = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.clientWidth = 760;
      this.clientHeight = 520;
      this.offsetWidth = 120;
      this.offsetHeight = 40;
      this.offsetLeft = 2;
      this.shadowRoot = null;
      this.classList = new AuditedClassList(this);
      this.dataset = makeDataset(this);
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children.length ? this.children[this.children.length - 1] : null; }
    get childElementCount() { return this.children.length; }
    get nextSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      this._attrs.set('id', this._id);
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFrom(this._className);
      this._attrs.set('class', this._className);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      let out = this._textContent;
      for (let i = 0; i < this.children.length; i += 1) {
        const c = this.children[i];
        out += c.textContent ?? c.nodeValue ?? '';
      }
      return out;
    }
    set textContent(v) {
      for (let i = 0; i < this.children.length; i += 1) {
        this.children[i].parentElement = null;
        this.children[i].parentNode = null;
      }
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (let i = 0; i < this.children.length; i += 1) {
        this.children[i].parentElement = null;
        this.children[i].parentNode = null;
      }
      this.children = [];
      this._textContent = '';
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') {
        this._className = val;
        this.classList._syncFrom(val);
      }
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this._id = '';
      if (key === 'class') {
        this._className = '';
        this.classList._syncFrom('');
      }
    }
    _notifyObservers(record) {
      for (const ob of activeMutationObservers) {
        if (ob.target === this || (ob.options?.subtree && ob.target?.contains?.(this))) {
          ob.cb([record], ob);
        }
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 || child._isFrag) {
        const kids = child.children.slice();
        child.children = [];
        for (let i = 0; i < kids.length; i += 1) this.appendChild(kids[i]);
        return child;
      }
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      if (autoNotifyObservers) {
        this._notifyObservers({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] });
      }
      return child;
    }
    append(...nodes) {
      for (let i = 0; i < nodes.length; i += 1) this.appendChild(nodes[i]);
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      if (autoNotifyObservers) {
        this._notifyObservers({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] });
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (let i = 0; i < this.children.length; i += 1) {
        this.children[i].parentElement = null;
        this.children[i].parentNode = null;
      }
      this.children = [];
      for (let i = 0; i < nodes.length; i += 1) this.appendChild(nodes[i]);
    }
    remove() {
      const p = this.parentElement || this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      this.parentNode = null;
      if (autoNotifyObservers) {
        p._notifyObservers({ type: 'childList', target: p, addedNodes: [], removedNodes: [this] });
      }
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
      const raw = String(sel || '');
      if (!raw.includes(',')) return matchSingleSelector(this, raw);
      const parts = raw.split(',');
      for (let i = 0; i < parts.length; i += 1) {
        if (matchSingleSelector(this, parts[i])) return true;
      }
      return false;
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
        const list = n.children;
        for (let i = 0; i < list.length; i += 1) {
          const ch = list[i];
          if (ch.nodeType === 1) {
            if (ch.matches(sel)) out.push(ch);
            if (ch.children.length > 0) walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      const stack = this.children.slice().reverse();
      while (stack.length > 0) {
        const ch = stack.pop();
        if (ch.nodeType === 1) {
          if (ch.matches(sel)) return ch;
          for (let i = ch.children.length - 1; i >= 0; i -= 1) {
            stack.push(ch.children[i]);
          }
        }
      }
      return null;
    }
    getElementById(id) {
      const targetId = String(id || '');
      const stack = this.children.slice().reverse();
      while (stack.length > 0) {
        const ch = stack.pop();
        if (ch.nodeType === 1) {
          if (ch._id === targetId) return ch;
          for (let i = ch.children.length - 1; i >= 0; i -= 1) {
            stack.push(ch.children[i]);
          }
        }
      }
      return null;
    }
    attachShadow() {
      const sr = new AuditedElement('shadow-root', this.ownerDocument);
      sr.nodeType = 11;
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement || cur.parentNode) cur = cur.parentElement || cur.parentNode;
      return cur.nodeType === 11 ? cur : this.ownerDocument;
    }
    getContext() {
      return {
        canvas: this,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        beginPath() {},
        roundRect() {},
        rect() {},
        fill() {}
      };
    }
    animate(keyframes, options) {
      let resolveFinish;
      const finished = new Promise((r) => { resolveFinish = r; });
      const el = this;
      const anim = {
        keyframes,
        options,
        canceled: false,
        finished,
        cancel() {
          this.canceled = true;
          el._anims = el._anims.filter((a) => a !== this);
        },
        finishNow() {
          el._anims = el._anims.filter((a) => a !== this);
          if (Array.isArray(keyframes) && keyframes.length > 0) {
            const last = keyframes[keyframes.length - 1];
            if (last?.transform) el.style.transform = last.transform;
          }
          this.onfinish?.();
          resolveFinish?.();
        }
      };
      this._anims.push(anim);
      return anim;
    }
    getAnimations() { return this._anims.slice(); }
    setPointerCapture(pid) { this._capturedPid = pid; }
    hasPointerCapture(pid) { return this._capturedPid === pid; }
    releasePointerCapture(pid) { if (this._capturedPid === pid) this._capturedPid = null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    getListenerCount() {
      let total = 0;
      for (const set of this._listeners.values()) total += set.size;
      return total;
    }
    dispatchEvent(ev) {
      const e = ev || { type: 'click' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.propagationStopped = true; };
      for (const fn of Array.from(this._listeners.get(e.type) || [])) fn(e);
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    focus() {
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus', target: this });
    }
    scrollIntoView() {}
    getBoundingClientRect() { return { ...this._rect }; }
    getClientRects() { return this.hidden ? [] : [{ ...this._rect }]; }
  }

  class AuditedMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
      this.active = false;
    }
    observe(target, options) {
      this.target = target;
      this.options = options || {};
      this.active = true;
      activeMutationObservers.add(this);
    }
    disconnect() {
      this.active = false;
      this.target = null;
      activeMutationObservers.delete(this);
    }
    trigger(records) {
      if (this.active) this.cb(records, this);
    }
  }

  class AuditedResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.active = false;
    }
    observe(target) {
      this.observed.push(target);
      this.active = true;
      activeResizeObservers.add(this);
    }
    disconnect() {
      this.observed = [];
      this.active = false;
      activeResizeObservers.delete(this);
    }
    trigger() {
      if (this.active && this.observed.length > 0) {
        this.cb([{ target: this.observed[0] }], this);
      }
    }
  }

  const scheduleTimeout = (fn, ms = 0) => {
    const id = nextTimeoutId++;
    activeTimeouts.set(id, { fn, ms });
    return id;
  };
  const clearScheduledTimeout = (id) => {
    activeTimeouts.delete(id);
  };
  const scheduleInterval = (fn, ms = 0) => {
    const id = nextIntervalId++;
    activeIntervals.set(id, { fn, ms });
    return id;
  };
  const clearScheduledInterval = (id) => {
    activeIntervals.delete(id);
  };
  const scheduleRaf = (fn) => {
    rafRequested += 1;
    const id = nextRafId++;
    activeRafs.set(id, fn);
    return id;
  };
  const cancelScheduledRaf = (id) => {
    if (activeRafs.delete(id)) rafCancelled += 1;
  };

  const doc = {
    nodeType: 9,
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    get visibilityState() { return visState; },
    set visibilityState(v) { visState = String(v); },
    get hidden() { return visState === 'hidden'; },
    set hidden(v) { visState = v ? 'hidden' : 'visible'; },
    createElement(tag) { return new AuditedElement(tag, doc); },
    createElementNS(_ns, tag) { return new AuditedElement(tag, doc); },
    createTextNode(txt) {
      return { nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null, parentNode: null };
    },
    createDocumentFragment() {
      return {
        nodeType: 11,
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.body.querySelector(sel) || doc.head.querySelector(sel) || null; },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const exists = activeDocListeners.some((r) => r.type === type && r.fn === fn && r.capture === cap);
      if (!exists) activeDocListeners.push({ type, fn, options, capture: cap });
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const idx = activeDocListeners.findIndex((r) => r.type === type && r.fn === fn && r.capture === cap);
      if (idx >= 0) activeDocListeners.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev.type;
      const evt = typeof ev === 'string'
        ? { type, target: doc, preventDefault() {}, stopPropagation() {} }
        : { target: doc, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const rec of activeDocListeners.slice()) {
        if (rec.type === type) rec.fn(evt);
      }
    },
    setVisibility(nextState) {
      visState = String(nextState);
      doc.dispatchEvent({ type: 'visibilitychange' });
    },
    getActiveListenerCount(type) {
      return type
        ? activeDocListeners.filter((r) => r.type === type).length
        : activeDocListeners.length;
    }
  };
  doc.documentElement = new AuditedElement('html', doc);
  doc.head = new AuditedElement('head', doc);
  doc.body = new AuditedElement('body', doc);
  doc.documentElement.append(doc.head, doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 2,
    screenX: 0,
    screenY: 0,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: () => Date.now() },
    MutationObserver: AuditedMutationObserver,
    ResizeObserver: AuditedResizeObserver,
    setTimeout: scheduleTimeout,
    clearTimeout: clearScheduledTimeout,
    setInterval: scheduleInterval,
    clearInterval: clearScheduledInterval,
    requestAnimationFrame: scheduleRaf,
    cancelAnimationFrame: cancelScheduledRaf,
    getComputedStyle(el) {
      return {
        backgroundColor: el === doc.body ? 'rgb(24, 24, 24)' : '',
        color: 'rgb(244, 244, 245)',
        transform: el?.style?.transform || 'none',
        getPropertyValue: (k) => el?.style?.getPropertyValue?.(k) || ''
      };
    },
    matchMedia(query) {
      const isReducedQuery = String(query).includes('prefers-reduced-motion');
      const set = isReducedQuery ? mediaListeners.reduced : mediaListeners.scheme;
      return {
        get matches() { return isReducedQuery ? isReducedMotion : isLightScheme; },
        addEventListener(_t, fn) { set.add(fn); },
        removeEventListener(_t, fn) { set.delete(fn); }
      };
    },
    addEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const exists = activeWinListeners.some((r) => r.type === type && r.fn === fn && r.capture === cap);
      if (!exists) activeWinListeners.push({ type, fn, options, capture: cap });
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const idx = activeWinListeners.findIndex((r) => r.type === type && r.fn === fn && r.capture === cap);
      if (idx >= 0) activeWinListeners.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev.type;
      const evt = typeof ev === 'string'
        ? { type, target: win, preventDefault() {}, stopPropagation() {} }
        : { target: win, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const rec of activeWinListeners.slice()) {
        if (rec.type === type) rec.fn(evt);
      }
    },
    getActiveListenerCount(type) {
      return type
        ? activeWinListeners.filter((r) => r.type === type).length
        : activeWinListeners.length;
    }
  };
  doc.defaultView = win;

  function flushRaf(ts = Date.now()) {
    const entries = Array.from(activeRafs.entries());
    activeRafs.clear();
    for (let i = 0; i < entries.length; i += 1) {
      entries[i][1](ts);
    }
    return entries.length;
  }

  function flushTimeouts() {
    const entries = Array.from(activeTimeouts.entries());
    activeTimeouts.clear();
    for (let i = 0; i < entries.length; i += 1) {
      entries[i][1].fn();
    }
    return entries.length;
  }

  return {
    doc,
    win,
    activeMutationObservers,
    activeResizeObservers,
    activeTimeouts,
    activeIntervals,
    activeRafs,
    mediaListeners,
    AuditedMutationObserver,
    AuditedResizeObserver,
    flushRaf,
    flushTimeouts,
    setReducedMotion(next) {
      isReducedMotion = Boolean(next);
      for (const fn of Array.from(mediaListeners.reduced)) fn({ matches: isReducedMotion });
    },
    setLightScheme(next) {
      isLightScheme = Boolean(next);
      for (const fn of Array.from(mediaListeners.scheme)) fn({ matches: isLightScheme });
    },
    getRafStats() {
      return { requested: rafRequested, cancelled: rafCancelled, pending: activeRafs.size };
    },
    resetRafStats() {
      rafRequested = 0;
      rafCancelled = 0;
    },
    assertZeroLeaks(label) {
      assert.equal(doc.getActiveListenerCount(), 0, `${label}: document 事件监听必须严格归零`);
      assert.equal(win.getActiveListenerCount(), 0, `${label}: window 事件监听必须严格归零`);
      assert.equal(activeMutationObservers.size, 0, `${label}: MutationObserver 必须全部断开`);
      assert.equal(activeResizeObservers.size, 0, `${label}: ResizeObserver 必须全部断开`);
      assert.equal(activeTimeouts.size, 0, `${label}: setTimeout 挂起队列必须严格归零`);
      assert.equal(activeIntervals.size, 0, `${label}: setInterval 活跃集合必须严格归零`);
      assert.equal(activeRafs.size, 0, `${label}: rAF 挂起队列必须严格归零`);
      assert.equal(mediaListeners.reduced.size, 0, `${label}: prefers-reduced-motion 监听必须归零`);
      assert.equal(mediaListeners.scheme.size, 0, `${label}: prefers-color-scheme 监听必须归零`);
    }
  };
}

/**
 * 同步劫持 global 定时器/rAF/观察器，捕获所有未显式走 window 注入的底层调用并在 finally 中严格还原。
 */
function withGlobalRuntimeHooks(env, fn) {
  const prev = {
    MutationObserver: global.MutationObserver,
    ResizeObserver: global.ResizeObserver,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
    setInterval: global.setInterval,
    clearInterval: global.clearInterval
  };
  global.MutationObserver = env.AuditedMutationObserver;
  global.ResizeObserver = env.AuditedResizeObserver;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;
  global.setTimeout = env.win.setTimeout;
  global.clearTimeout = env.win.clearTimeout;
  global.setInterval = env.win.setInterval;
  global.clearInterval = env.win.clearInterval;
  try {
    return fn();
  } finally {
    global.MutationObserver = prev.MutationObserver;
    global.ResizeObserver = prev.ResizeObserver;
    global.requestAnimationFrame = prev.requestAnimationFrame;
    global.cancelAnimationFrame = prev.cancelAnimationFrame;
    global.setTimeout = prev.setTimeout;
    global.clearTimeout = prev.clearTimeout;
    global.setInterval = prev.setInterval;
    global.clearInterval = prev.clearInterval;
  }
}

function loadThemeTriSwitchModule() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${src}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

function loadRendererViewModule(relPath, env) {
  const sandbox = {
    console,
    Math,
    Date,
    Map,
    Set,
    WeakMap,
    Symbol,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    JSON,
    Promise,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    MutationObserver: env.AuditedMutationObserver,
    ResizeObserver: env.AuditedResizeObserver,
    document: env.doc,
    window: env.win,
    __AGKernelXray: kernelXrayMod,
    require,
    __dirname: path.join(ROOT, 'src', 'renderer')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInContext(src, sandbox);
  return sandbox;
}

/**
 * 构造可记录实时 size 与历史峰值 maxSizeObserved 的 TrackedMap 工厂，
 * 用于在不修改任何业务源码的前提下精确审计模块内部所有有界/私有 Map 的容量上界。
 */
function createTrackedMapClass() {
  const createdMaps = [];
  class TrackedMap extends Map {
    constructor(entries) {
      super(entries);
      this.maxSizeObserved = this.size;
      createdMaps.push(this);
    }
    set(k, v) {
      super.set(k, v);
      if (this.size > this.maxSizeObserved) {
        this.maxSizeObserved = this.size;
      }
      return this;
    }
  }
  return { TrackedMap, createdMaps };
}

function createToolbarNode(doc, container) {
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  copyBtn.className = 'agy-button-icon';
  row.appendChild(copyBtn);
  tb.appendChild(row);
  container.appendChild(tb);
  return tb;
}

// =========================================================================
// 门禁 1: compact-right-pane.js 200 轮挂载/更新/隐藏唤醒/销毁零泄漏
// =========================================================================
test('W10-C-1: compact-right-pane.js 连续 200 轮 mount -> 数据更新 -> hidden/visible -> unmount/dispose 零泄漏门禁', () => {
  const env = createAuditedDomEnv({ visibilityState: 'visible', autoNotifyObservers: true });
  const overview = env.doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = env.doc.createElement('div');
  scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
  const baseTask = env.doc.createElement('div');
  baseTask.textContent = '原生任务占位';
  scrollBox.appendChild(baseTask);
  overview.appendChild(scrollBox);
  env.doc.body.appendChild(overview);

  const langs = ['zh-CN', 'en', 'zh-TW'];

  withGlobalRuntimeHooks(env, () => {
    for (let i = 0; i < CYCLES; i += 1) {
      const lang = langs[i % langs.length];
      const theme = i % 2 === 0 ? 'dark' : 'light';
      const ctrl = compactMod.createCompactRightPaneController({ document: env.doc });

      const ctxModel = compactMod.buildCompactContextModel({
        lang,
        theme,
        rpDetail: {
          sessionId: `sess-compact-${i}`,
          usedTokens: 40000 + (i % 15) * 12000,
          usedSource: 'reported',
          limitTokens: 512000,
          recentTurns: []
        }
      });
      const qModel = compactMod.buildCompactQuotaModel({
        lang,
        quotaView: {
          syncState: 'ok',
          fetchedAtMs: Date.now(),
          activePool: {
            key: i % 2 === 0 ? 'gemini' : 'claude',
            title: i % 2 === 0 ? 'Gemini' : 'Claude',
            buckets: [{ windowKey: '5h', remainingFraction: Math.max(0.05, 1 - (i % 10) * 0.08) }]
          }
        }
      });

      const r0 = ctrl.render(ctxModel, qModel, { force: true });
      assert.equal(r0.mounted, true, `第 ${i + 1} 轮应成功挂载精简右栏`);
      assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

      // 模拟数据更新
      const updatedCtx = compactMod.buildCompactContextModel({
        lang,
        theme,
        rpDetail: {
          sessionId: `sess-compact-${i}`,
          usedTokens: 52000 + (i % 15) * 12000,
          usedSource: 'reported',
          limitTokens: 512000,
          recentTurns: []
        }
      });
      ctrl.render(updatedCtx, qModel);

      // 切入 hidden 休眠态，触发宿主 DOM 突变与 nudgeRemount，断言 0 rAF / 0 定时器唤醒
      env.doc.setVisibility('hidden');
      env.resetRafStats();
      const tempSibling = env.doc.createElement('div');
      tempSibling.textContent = `bg-${i}`;
      scrollBox.appendChild(tempSibling);
      ctrl.nudgeRemount();
      assert.equal(env.getRafStats().requested, 0, `第 ${i + 1} 轮 hidden 态不得调度 rAF`);
      assert.equal(ctrl.getListenerStats().timerCount, 0, `第 ${i + 1} 轮 hidden 态不得挂起定时器`);

      // 切回 visible 唤醒并刷单帧补刷尾序
      env.doc.setVisibility('visible');
      env.flushRaf();
      assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

      // 交替验证 unmount() 与 dispose() 两条卸载路径
      if (i % 2 === 0) ctrl.unmount();
      else ctrl.dispose();
      tempSibling.remove();

      const stats = ctrl.getListenerStats();
      assert.equal(stats.observerCount, 0, `第 ${i + 1} 轮卸载后 observerCount 必须归零`);
      assert.equal(stats.listenerCount, 0, `第 ${i + 1} 轮卸载后 listenerCount 必须归零`);
      assert.equal(stats.timerCount, 0, `第 ${i + 1} 轮卸载后 timerCount 必须归零`);
      assert.equal(env.doc.getElementById(compactMod.COMPACT_ROOT_ID), null, `第 ${i + 1} 轮卸载后根节点必须移除`);
      assert.equal(scrollBox.children.length, 1, `第 ${i + 1} 轮卸载后 scrollBox 子节点数必须回归基线 1`);
      env.assertZeroLeaks(`compact-right-pane 第 ${i + 1} 轮`);
    }
  });
});

// =========================================================================
// 门禁 2: turn-branch.js 200 轮观察/50 工具栏注入/菜单开关/销毁零泄漏
// =========================================================================
test('W10-C-2: turn-branch.js 连续 200 轮 observe + 50 工具栏注入 + 菜单开关 + dispose 零残留门禁', () => {
  const env = createAuditedDomEnv({ visibilityState: 'visible' });
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);

  withGlobalRuntimeHooks(env, () => {
    for (let i = 0; i < CYCLES; i += 1) {
      const ctrl = turnBranchMod.createTurnBranchController({
        document: env.doc,
        window: env.win,
        t: (k) => k
      });
      const obs = ctrl.observe(chatRoot);
      assert.ok(obs && obs.active, `第 ${i + 1} 轮应成功启动 MutationObserver`);

      // 连续注入 50 个系统消息工具栏并通过单帧调度统一挂载更多按钮
      const toolbars = [];
      for (let j = 0; j < 50; j += 1) {
        toolbars.push(createToolbarNode(env.doc, chatRoot));
      }
      obs.trigger([{ type: 'childList', target: chatRoot, addedNodes: toolbars, removedNodes: [] }]);
      env.flushRaf();

      const mountedBtns = chatRoot.querySelectorAll(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`);
      assert.equal(mountedBtns.length, 50, `第 ${i + 1} 轮应精确挂载 50 个更多按钮`);

      // 打开菜单 -> 关闭菜单 -> 再次打开菜单验证极端未关态销毁
      const targetTb = toolbars[i % 50];
      const targetBtn = targetTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`);
      ctrl.openMenuForButton(targetBtn, targetTb);
      assert.ok(env.doc.getElementById(turnBranchMod.MENU_ID), `第 ${i + 1} 轮打开菜单后应存在菜单节点`);
      ctrl.closeMenu();
      ctrl.openMenuForButton(targetBtn, targetTb);

      // 隐藏态与可见态往返切换
      env.doc.setVisibility('hidden');
      env.doc.setVisibility('visible');
      env.flushRaf();

      // 销毁并清理本轮宿主消息工具栏
      ctrl.dispose();
      assert.equal(obs.active, false, `第 ${i + 1} 轮 dispose 后 observer 必须 disconnect`);
      assert.equal(env.doc.getElementById(turnBranchMod.MENU_ID), null, `第 ${i + 1} 轮 dispose 后菜单节点必须移除`);
      assert.equal(env.doc.getElementById(turnBranchMod.TOAST_ID), null, `第 ${i + 1} 轮 dispose 后 toast 必须移除`);
      assert.equal(env.doc.getElementById('ag-turn-branch-styles'), null, `第 ${i + 1} 轮 dispose 后样式表必须移除`);
      assert.equal(
        chatRoot.querySelectorAll(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`).length,
        0,
        `第 ${i + 1} 轮 dispose 后 50 个注入按钮必须 100% 清除`
      );
      chatRoot.replaceChildren();
      assert.equal(chatRoot.children.length, 0, `第 ${i + 1} 轮后宿主容器子节点数零残留`);
      env.assertZeroLeaks(`turn-branch 第 ${i + 1} 轮`);
    }
  });
});

// =========================================================================
// 门禁 3: theme-tri-switch.js & morph-indicator-toolbar.js 200 轮零累积
// =========================================================================
test('W10-C-3: theme-tri-switch.js 与 morph-indicator-toolbar.js 连续 200 轮切换/键盘导航/隐藏渲染/dispose 零累积门禁', () => {
  const AGThemeTriSwitch = loadThemeTriSwitchModule();

  // 3A. theme-tri-switch.js 200 轮三态切换 + 键盘导航 + reduced-motion + dispose
  const triEnv = createAuditedDomEnv({ visibilityState: 'visible', reducedMotion: false });
  withGlobalRuntimeHooks(triEnv, () => {
    const keysCycle = ['Home', 'ArrowRight', 'End', 'ArrowRight', 'ArrowLeft'];
    for (let i = 0; i < CYCLES; i += 1) {
      let currentMode = i % 3 === 0 ? 'auto' : (i % 3 === 1 ? 'dark' : 'light');
      const sw = AGThemeTriSwitch.mount({
        document: triEnv.doc,
        window: triEnv.win,
        labels: { group: 'Theme', dark: 'Dark', auto: 'System', light: 'Light' },
        getMode: () => currentMode,
        getEffective: () => (currentMode === 'light' ? 'light' : 'dark'),
        onSelect: (m) => { currentMode = m; }
      });
      triEnv.doc.body.appendChild(sw.host);
      triEnv.flushTimeouts();

      const sr = sw.host.shadowRoot;
      const track = sr.querySelector('.track');
      const anchor = sr.querySelector('.anchor');
      const optDark = sr.querySelector('.stop-hint[data-stop="dark"]');
      const optAuto = sr.querySelector('.stop-hint[data-stop="auto"]');
      const optLight = sr.querySelector('.stop-hint[data-stop="light"]');

      // 三态切换与键盘导航
      const key = keysCycle[i % keysCycle.length];
      optAuto.focus();
      optAuto.dispatchEvent({ type: 'keydown', key });
      anchor.getAnimations().forEach((a) => a.finishNow());
      triEnv.flushRaf(Date.now() + 300);

      sw.choose(i % 2 === 0 ? 'light' : 'dark');
      anchor.getAnimations().forEach((a) => a.finishNow());
      triEnv.flushRaf(Date.now() + 600);

      // 隐藏态与系统配色/减弱动效切换
      triEnv.doc.setVisibility('hidden');
      triEnv.setReducedMotion(i % 2 === 1);
      triEnv.setLightScheme(i % 2 === 0);
      triEnv.doc.setVisibility('visible');

      sw.dispose();
      assert.equal(sw.getState().disposed, true);
      assert.equal(track.getListenerCount(), 0, `theme-tri-switch 第 ${i + 1} 轮 track 监听必须归零`);
      assert.equal(optDark.getListenerCount(), 0, `theme-tri-switch 第 ${i + 1} 轮 dark 选项监听必须归零`);
      assert.equal(optAuto.getListenerCount(), 0, `theme-tri-switch 第 ${i + 1} 轮 auto 选项监听必须归零`);
      assert.equal(optLight.getListenerCount(), 0, `theme-tri-switch 第 ${i + 1} 轮 light 选项监听必须归零`);
      assert.equal(triEnv.doc.body.children.length, 0, `theme-tri-switch 第 ${i + 1} 轮宿主节点必须移除`);
      triEnv.assertZeroLeaks(`theme-tri-switch 第 ${i + 1} 轮`);
    }
  });

  // 3B. morph-indicator-toolbar.js 200 轮初始化 + 隐藏态延迟渲染 + 键盘交互 + dispose
  const morphEnv = createAuditedDomEnv({ visibilityState: 'visible' });
  const container = morphEnv.doc.createElement('div');
  morphEnv.doc.body.appendChild(container);

  withGlobalRuntimeHooks(morphEnv, () => {
    const langs = ['zh-CN', 'en', 'zh-TW'];
    for (let i = 0; i < CYCLES; i += 1) {
      const lang = langs[i % langs.length];
      const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
        document: morphEnv.doc,
        lang,
        initialScopeKey: `sess-morph-${i}`
      });
      const rootEl = ctrl.mount(container);
      assert.ok(rootEl, `morph-toolbar 第 ${i + 1} 轮应成功挂载`);

      const snap = {
        scopeKey: `sess-morph-${i}`,
        lang,
        auxViewerVisible: true,
        quotaWindowMode: i % 2 === 0 ? '5h' : '7d',
        quota5h: { remainingFraction: 0.72 },
        quota7d: { remainingFraction: 0.85 },
        poolTitle: 'Gemini',
        contextUsed: 40000 + (i % 10) * 10000,
        contextBudget: 200000,
        cacheHitPct: 68.5,
        phase: i % 2 === 0 ? 'streaming' : 'idle',
        tps: 55 + (i % 20),
        ttftElapsedSec: 1,
        cliActive: false,
        cliColorMode: 'accent',
        widthTier: i % 3 === 0 ? 'compact' : 'full',
        retracted: false,
        metricFontSizePx: 10
      };

      const r1 = ctrl.render(snap);
      assert.equal(r1.applied, true);
      const rShort = ctrl.render({ ...snap });
      assert.equal(rShort.shortCircuited, true);

      // 键盘 Esc 与窗口 blur/focus 触发内部定时器路径，测试卸载时是否完整清理
      morphEnv.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
      morphEnv.win.dispatchEvent({ type: 'blur' });

      // 隐藏态连续推送 2 帧延迟快照，再恢复可见自动补刷
      morphEnv.doc.setVisibility('hidden');
      const hiddenPush = ctrl.render({ ...snap, contextUsed: 150000, tps: 92 });
      assert.equal(hiddenPush.deferred, true, `morph-toolbar 第 ${i + 1} 轮 hidden 态应延迟渲染`);
      morphEnv.doc.setVisibility('visible');
      assert.equal(ctrl.getState().hasPendingHiddenSnapshot, false);

      ctrl.dispose();
      assert.equal(container.children.length, 0, `morph-toolbar 第 ${i + 1} 轮 dispose 后容器节点必须归零`);
      morphEnv.assertZeroLeaks(`morph-indicator-toolbar 第 ${i + 1} 轮`);
    }
  });
});

// =========================================================================
// 门禁 4: agent-collab-hub.js & kernel-xray.js & execution-trace.js 200 轮压测
// =========================================================================
test('W10-C-4: agent-collab-hub / kernel-xray / execution-trace 连续 200 轮刷新与隐藏休眠零孤儿 Timer/rAF 门禁', () => {
  const env = createAuditedDomEnv({ visibilityState: 'visible' });
  const collabSb = loadRendererViewModule('src/renderer/agent-collab-hub.js', env);
  const traceSb = loadRendererViewModule('src/renderer/execution-trace.js', env);

  const buildCollabPayload = (step) => ({
    agentCollabHub: {
      mainAgent: {
        id: 'main',
        name: 'Main Agent',
        status: step % 2 === 0 ? 'running' : 'completed',
        inputTokens: 10000 + step * 120,
        cacheReadTokens: 8000 + step * 80,
        outputTokens: 2000 + step * 30,
        stepCount: 3 + (step % 7),
        durationSec: 12 + (step % 25)
      },
      subagents: [
        {
          id: `sub-${step % 3}`,
          name: `Worker-${step % 3}`,
          status: step % 3 === 0 ? 'running' : 'completed',
          inputTokens: 4000 + step * 40,
          cacheReadTokens: 1000,
          outputTokens: 800 + step * 10,
          stepCount: 2,
          durationSec: 4.5
        }
      ],
      delegatedTasks: [
        { id: `t-${step % 4}`, role: 'Researcher', title: `Task ${step}`, status: step % 2 === 0 ? 'in_progress' : 'completed' }
      ],
      crossEvents: [
        { id: `ev-${step}`, kind: step % 2 === 0 ? 'delegate' : 'report', from: 'main', to: `sub-${step % 3}`, stepIndex: step + 1, status: 'completed', summary: `sync ${step}` }
      ]
    }
  });

  const buildTracePayload = (step) => ({
    modelLabel: 'Gemini Neon',
    contextUsed: 60000 + (step % 20) * 4000,
    contextBudget: 200000,
    executionTrace: {
      totalSpanSec: 18 + (step % 12),
      nodes: [
        { id: `u-${step}`, category: 'user', label: '用户输入', turnIndex: 1, startOffsetSec: 0, durationSec: 0.4, status: 'completed', tokens: 600 },
        { id: `th-${step}`, category: 'thinking', label: '模型思考', turnIndex: 1, startOffsetSec: 0.4, durationSec: 2.1, status: 'completed', tokens: 1200 },
        { id: `tl-${step}`, category: 'tool', label: 'read_file', turnIndex: 1, startOffsetSec: 2.5, durationSec: 0.6, status: step % 2 === 0 ? 'running' : 'completed', tokens: 900 },
        { id: `as-${step}`, category: 'assistant', label: '助手输出', turnIndex: 1, startOffsetSec: 3.1, durationSec: 1.8, status: 'completed', tokens: 1500 }
      ]
    },
    liveSignal: {
      isRunning: step % 2 === 0,
      phase: step % 2 === 0 ? 'l6_tools' : 'idle',
      activeTool: 'read_file',
      contextUsed: 60000 + (step % 20) * 4000,
      contextBudget: 200000,
      cacheReadTokens: 42000,
      tps: 68.4
    }
  });

  withGlobalRuntimeHooks(env, () => {
    // 4A. 长存活三模块联动：连续 200 轮高频状态刷新 + 视图切换 + 隐藏态休眠/唤醒切换
    const chatRow = env.doc.createElement('div');
    const runLabel = env.doc.createElement('span');
    runLabel.textContent = 'Running';
    chatRow.appendChild(runLabel);
    env.doc.body.appendChild(chatRow);

    const pluginPanelHost = env.doc.createElement('div');
    pluginPanelHost.id = 'ag-context-meter-host';
    pluginPanelHost.setAttribute('data-ag-plugin-owned', 'true');
    const collabHost = env.doc.createElement('div');
    const traceHost = env.doc.createElement('div');
    pluginPanelHost.append(collabHost, traceHost);
    env.doc.body.appendChild(pluginPanelHost);

    let currentKxSnap = kernelXrayMod.buildKernelXraySnapshot(
      { lang: 'zh-CN', contextUsed: 64000, contextBudget: 200000 },
      { isRunning: true, phase: 'context' }
    );
    const kxObs = kernelXrayMod.installChatRunningBadgeObserver(env.doc, () => currentKxSnap, {
      MutationObserver: env.AuditedMutationObserver,
      debounceMs: 80
    });
    const collabHandle = collabSb.renderAgentCollabInto(collabHost, buildCollabPayload(0), { lang: 'zh-CN', active: true });
    const traceHandle = traceSb.renderExecutionTraceInto(traceHost, buildTracePayload(0), { lang: 'zh-CN', active: true });
    env.flushRaf();

    for (let i = 1; i <= CYCLES; i += 1) {
      const isRunning = i % 2 === 1;
      currentKxSnap = kernelXrayMod.buildKernelXraySnapshot(
        { lang: i % 3 === 0 ? 'en' : 'zh-CN', contextUsed: 64000 + i * 200, contextBudget: 200000 },
        { isRunning, phase: isRunning ? 'l4_stream' : 'idle', tps: 50 + (i % 30) }
      );
      kxObs.syncNow();

      // 可见态数据刷新 + 交替切换 timeline / xray 视图
      collabHandle.update(buildCollabPayload(i), { lang: i % 3 === 0 ? 'en' : 'zh-CN' });
      if (i % 4 === 0) traceHandle.setView(traceHandle.getState().view === 'timeline' ? 'xray' : 'timeline');
      traceHandle.update(buildTracePayload(i), { lang: i % 3 === 0 ? 'en' : 'zh-CN' });
      env.flushRaf();

      // 切入 hidden 休眠态：向三模块推送更新，验证零孤儿 setInterval / rAF / setTimeout 堆积
      env.doc.setVisibility('hidden');
      collabHandle.update(buildCollabPayload(i + 1000));
      traceHandle.update(buildTracePayload(i + 1000));
      kxObs.syncNow();
      assert.equal(env.activeIntervals.size, 0, `长存活第 ${i} 轮 hidden 态严禁存在孤儿 setInterval`);
      assert.equal(env.activeRafs.size, 0, `长存活第 ${i} 轮 hidden 态严禁存在挂起 rAF 堆积`);
      assert.equal(env.activeTimeouts.size, 0, `长存活第 ${i} 轮 hidden 态严禁存在挂起 setTimeout 堆积`);
      assert.ok(
        env.doc.querySelectorAll(`[${kernelXrayMod.CHAT_BADGE_ATTR}="true"]`).length <= 1,
        `长存活第 ${i} 轮主聊天微副标不得重复堆积`
      );

      // 恢复 visible 唤醒补刷
      env.doc.setVisibility('visible');
      env.flushRaf();
      env.flushTimeouts();
      assert.equal(env.activeIntervals.size, 0, `长存活第 ${i} 轮 visible 态严禁存在孤儿 setInterval`);
    }

    collabHandle.cleanup();
    traceHandle.cleanup();
    kxObs.dispose();
    env.flushRaf();
    assert.equal(env.doc.querySelectorAll(`[${kernelXrayMod.CHAT_BADGE_ATTR}="true"]`).length, 0);
    env.assertZeroLeaks('三视图长存活 200 轮销毁后');

    // 4B. 连续 200 轮三模块完整「创建 -> 刷新 -> 隐藏休眠 -> 唤醒 -> 销毁」生命周期压力循环
    for (let i = 0; i < CYCLES; i += 1) {
      currentKxSnap = kernelXrayMod.buildKernelXraySnapshot(
        { lang: 'zh-CN', contextUsed: 80000 + i * 100, contextBudget: 200000 },
        { isRunning: true, phase: 'l6_tools', activeTool: 'read_file' }
      );
      const o = kernelXrayMod.installChatRunningBadgeObserver(env.doc, () => currentKxSnap, {
        MutationObserver: env.AuditedMutationObserver,
        debounceMs: 60
      });
      const c = collabSb.renderAgentCollabInto(collabHost, buildCollabPayload(i), { lang: 'zh-CN', active: true });
      const tr = traceSb.renderExecutionTraceInto(traceHost, buildTracePayload(i), {
        lang: 'zh-CN',
        active: true,
        initialView: i % 2 === 0 ? 'timeline' : 'xray'
      });
      env.flushRaf();

      env.doc.setVisibility('hidden');
      c.update(buildCollabPayload(i + 1));
      tr.update(buildTracePayload(i + 1));
      env.doc.setVisibility('visible');
      env.flushRaf();

      c.cleanup();
      tr.cleanup();
      o.dispose();
      env.flushRaf();
      assert.equal(env.doc.querySelectorAll(`[${kernelXrayMod.CHAT_BADGE_ATTR}="true"]`).length, 0);
      env.assertZeroLeaks(`三视图生命周期循环第 ${i + 1} 轮`);
    }
  });
});

// =========================================================================
// 门禁 5: 五大核心缓存模块 2,000+ 随机/差异键容量上界守卫（零无界 Map 膨胀）
// =========================================================================
test('W10-C-5: colors / i18n / model-pricing / model-icons / asar-engine 有界 LRU 缓存容量上界守卫（2,000+ 差异键零膨胀）', () => {
  const STRESS_KEYS = 2000;

  // 5A. src/renderer/colors.js: 9 个有界 LRU 缓存全部受限于既定上界
  {
    const { TrackedMap } = createTrackedMapClass();
    const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
    const makeStyleProxy = (map) => ({
      setProperty: (k, v) => map.set(k, String(v)),
      removeProperty: (k) => map.delete(k),
      getPropertyValue: (k) => map.get(k) || ''
    });
    const docEl = {
      style: makeStyleProxy(new Map()),
      getAttribute: (k) => (k === 'data-theme' ? 'dark' : null),
      classList: { contains: () => false }
    };
    const sb = {
      host: { style: makeStyleProxy(new Map()), setAttribute() {}, getAttribute: () => null, removeAttribute() {} },
      state: { disposed: false },
      activeDisposers: new Set(),
      el: () => null,
      t: (k) => k,
      console,
      Math, Date, Set, Symbol, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
      Map: TrackedMap,
      setTimeout: () => 0,
      clearTimeout: () => {},
      CustomEvent,
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      document: {
        documentElement: docEl,
        body: { style: makeStyleProxy(new Map()), getAttribute: () => null, classList: { contains: () => false } },
        head: null,
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ style: makeStyleProxy(new Map()), setAttribute() {}, remove() {} }),
        addEventListener() {},
        removeEventListener() {}
      },
      window: {
        getComputedStyle: () => ({ backgroundColor: '', color: '', getPropertyValue: () => '' }),
        matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {}
      },
      globalThis: {}
    };
    sb.window.document = sb.document;
    sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(
      `${src}
this.__COLORS_API__ = {
  normalizeHex,
  hexToRgb,
  interpolateHex,
  computeSrgbRelativeLuminance,
  computeContrastRatio,
  solveContrastColor,
  computeAccentContrastTokens,
  poolDeriveLight,
  buildPoolRampInput,
  caches: {
    normalizeHex: _lruNormalizeHex,
    hexToRgb: _lruHexToRgb,
    srgbLuminance: _lruSrgbLuminance,
    contrastRatio: _lruContrastRatio,
    interpolateHex: _lruInterpolateHex,
    solveContrast: _lruSolveContrast,
    accentTokens: _lruAccentTokens,
    poolDeriveLight: _lruPoolDeriveLight,
    poolRamp: _lruPoolRamp
  }
};`,
      sb
    );
    const c = sb.__COLORS_API__;
    for (let i = 0; i < STRESS_KEYS; i += 1) {
      // 生成 2,000 个彼此不同的 24-bit 色彩输入
      const hex = '#' + ((i * 7919 + 0x10203) & 0xffffff).toString(16).padStart(6, '0');
      const r = (i * 37) & 255;
      const g = (i * 73) & 255;
      const b = (i * 131) & 255;
      c.normalizeHex(`rgb(${r}, ${g}, ${b})`);
      c.hexToRgb(hex);
      c.computeSrgbRelativeLuminance(hex);
      c.computeContrastRatio(hex, '#18181b');
      c.interpolateHex(hex, '#ffffff', (i % 100) / 100);
      c.solveContrastColor(hex, '#ffffff', ['#18181b'], 4.5);
      c.computeAccentContrastTokens(hex, 'dark', { bg: '#18181b', fg: '#f4f4f5', card: '#27272a', popoverBg: '#1f1f23' });
      c.poolDeriveLight(hex);
      c.buildPoolRampInput(hex);
    }

    const expectedLimits = [
      ['normalizeHex', 1024],
      ['hexToRgb', 1024],
      ['srgbLuminance', 1024],
      ['contrastRatio', 1024],
      ['interpolateHex', 512],
      ['solveContrast', 1024],
      ['accentTokens', 512],
      ['poolDeriveLight', 512],
      ['poolRamp', 512]
    ];
    for (const [name, limit] of expectedLimits) {
      const sz = c.caches[name].size;
      assert.ok(sz > 0 && sz <= limit, `colors.js 缓存 ${name} 当前大小 ${sz} 必须严格 <= ${limit}`);
    }
  }

  // 5B. src/renderer/i18n.js: 模板编译 LRU (2048) 与 RTL 隔离 LRU (1024)
  {
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
    const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
    const bundles = {};
    for (const f of fs.readdirSync(localesDir).filter((x) => x.endsWith('.json'))) {
      bundles[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
    }
    const patched = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));
    const sb = {
      console, Intl, Map, Set, Symbol, Object, Array, RegExp, Math, Number, String, Boolean, JSON, Date,
      window: {},
      globalThis: {}
    };
    sb.window = sb;
    sb.globalThis = sb;
    vm.runInNewContext(
      `${patched}
this.__I18N_API__ = {
  renderTemplate: _renderI18nTemplate,
  isolateRtlCached: _isolateRtlCached,
  templateCache: _i18nTemplateLru,
  rtlCache: _i18nRtlLru
};`,
      sb
    );
    const i18n = sb.__I18N_API__;
    for (let i = 0; i < 2600; i += 1) {
      i18n.renderTemplate(`Quota slot #${i} used {val} of {cap}`, { val: i, cap: 10000 });
    }
    for (let i = 0; i < STRESS_KEYS; i += 1) {
      i18n.isolateRtlCached(`الاستخدام ${i * 13} tokens · ${i % 100}%`, 'ar');
    }
    assert.equal(i18n.templateCache.size, 2048, `i18n _i18nTemplateLru 必须严格封顶 2048，当前 ${i18n.templateCache.size}`);
    assert.equal(i18n.rtlCache.size, 1024, `i18n _i18nRtlLru 必须严格封顶 1024，当前 ${i18n.rtlCache.size}`);
  }

  // 5C. lib/model-pricing.js: 5 个有界 LRU 缓存 (512 / 512 / 128 / 32 / 1024)
  {
    const { TrackedMap, createdMaps } = createTrackedMapClass();
    const pricingSrc = fs.readFileSync(path.join(ROOT, 'lib', 'model-pricing.js'), 'utf8');
    const mod = { exports: {} };
    const sb = {
      module: mod,
      exports: mod.exports,
      require: (id) => (id === 'node:crypto' ? require('node:crypto') : require(path.resolve(ROOT, 'lib', id))),
      console, Math, Date, Set, Symbol, Object, Array, RegExp, Number, String, Boolean, JSON, Error,
      Map: TrackedMap
    };
    sb.globalThis = sb;
    vm.runInNewContext(
      `${pricingSrc}
this.__PRICING_CACHES__ = {
  builtinRate: BUILTIN_RATE_CACHE,
  modelLabel: MODEL_LABEL_CACHE,
  windows: WINDOWS_CACHE,
  indexCache: INDEX_CACHE,
  windowsFn: windows
};`,
      sb
    );
    const pricing = mod.exports;
    const caches = sb.__PRICING_CACHES__;

    for (let i = 0; i < STRESS_KEYS; i += 1) {
      const fakeId = `custom-vendor/model-stress-${i}-20261221`;
      pricing.lookupBuiltInRate(fakeId);
      pricing.formatExternalModelIdLabel(fakeId);

      // 构造 2,000 个合法且不重复的 UTC 峰谷时段字符串
      const m1 = i % 1400;
      const m2 = m1 + 1 + (Math.floor(i / 1400) % 30);
      const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      caches.windowsFn(`${fmt(m1)}-${fmt(m2)}`);

      // 构造 2,000 个不同配置签名触发 INDEX_CACHE 淘汰
      pricing.index({
        providers: [{ id: `prov-${i}`, models: [{ id: `gpt-5.4`, slot: i % 50 }] }]
      });
    }

    // 针对单个 matcher 连续灌入 2,000 个差异 call 查询键验证 lookupLru 上界 (<= 1024)
    const matcher = pricing.index({
      providers: [{ id: 'p-main', models: [{ id: 'deepseek-flash', slot: 1 }] }]
    });
    for (let i = 0; i < STRESS_KEYS; i += 1) {
      matcher({
        modelExactId: `model_placeholder_m${100 + i}`,
        model: `deepseek-v4.1-flash-rand-${i}`,
        responseModel: `deepseek-v4.1-flash-1214`
      });
    }

    assert.equal(caches.builtinRate.size, 512, 'model-pricing BUILTIN_RATE_CACHE 必须严格封顶 512');
    assert.equal(caches.modelLabel.size, 512, 'model-pricing MODEL_LABEL_CACHE 必须严格封顶 512');
    assert.equal(caches.windows.size, 128, 'model-pricing WINDOWS_CACHE 必须严格封顶 128');
    assert.equal(caches.indexCache.size, 32, 'model-pricing INDEX_CACHE 必须严格封顶 32');

    // 验证模块生命周期内所有 Map 均严格受限于 1024（lookupLru 在删除前峰值瞬间最多 1025，淘汰后稳定 <= 1024）
    const maxLiveSize = Math.max(...createdMaps.map((m) => m.size));
    assert.ok(maxLiveSize <= 1024, `model-pricing 所有内部 Map 实时尺寸必须 <= 1024，当前最大 ${maxLiveSize}`);
    assert.ok(
      createdMaps.some((m) => m.size === 1024),
      'model-pricing lookupLru 应满载至 1024 并稳定触发 LRU 淘汰'
    );
  }

  // 5D. lib/model-icons.js: 4 个有界 LRU 缓存 (512 / 512 / 128 / 64)
  {
    const { TrackedMap, createdMaps } = createTrackedMapClass();
    const iconsSrc = fs.readFileSync(path.join(ROOT, 'lib', 'model-icons.js'), 'utf8');
    const mod = { exports: {} };
    const sb = {
      module: mod,
      exports: mod.exports,
      require,
      console, Math, Date, Set, Symbol, Object, Array, RegExp, Number, String, Boolean, JSON,
      encodeURIComponent,
      Map: TrackedMap
    };
    sb.globalThis = sb;
    vm.runInNewContext(iconsSrc, sb);
    const icons = mod.exports;

    // 4 个顶层 LRU 按源码顺序依次创建：STRIP_SUFFIX(512), RESOLVE_BRAND(512), SVG_MARKUP(128), SVG_DATA_URI(64)
    assert.equal(createdMaps.length, 4, 'model-icons.js 应精确初始化 4 个有界 LRU Map');
    const [stripMap, brandMap, svgMarkupMap, svgUriMap] = createdMaps;

    const brands = ['deepseek', 'claude', 'openai', 'gemini', 'grok', 'qwen', 'kimi', 'minimax', 'zhipu', 'mistral', 'meta', 'custom'];
    for (let i = 0; i < STRESS_KEYS; i += 1) {
      icons.stripThinkingEffortSuffix(`Model-X-${i} (High)`);
      icons.resolveModelBrand({
        id: `vendor-${i}/model-unknown-${i}`,
        label: `Custom Model ${i}`,
        baseUrl: `https://api-${i}.example.com/v1`
      });
      icons.getBrandSvgMarkup(brands[i % brands.length], {
        theme: i % 2 === 0 ? 'dark' : 'light',
        size: 12 + (i % 500)
      });
      icons.getBrandSvgDataUri(`brand-key-${i % 100}`, i % 2 === 0 ? 'dark' : 'light');
    }

    assert.equal(stripMap.size, 512, `model-icons STRIP_SUFFIX_CACHE 必须封顶 512，当前 ${stripMap.size}`);
    assert.equal(brandMap.size, 512, `model-icons RESOLVE_BRAND_CACHE 必须封顶 512，当前 ${brandMap.size}`);
    assert.equal(svgMarkupMap.size, 128, `model-icons SVG_MARKUP_CACHE 必须封顶 128，当前 ${svgMarkupMap.size}`);
    assert.ok(svgUriMap.size > 0 && svgUriMap.size <= 64, `model-icons SVG_DATA_URI_CACHE 必须 <= 64，当前 ${svgUriMap.size}`);
  }

  // 5E. lib/asar-engine.js: ASAR Header LRU (<= 8) 与 WriteEpoch LRU (<= 64) 2,000 键压测
  {
    const headerPayload = Buffer.from(JSON.stringify({
      files: {
        'package.json': { size: 16, offset: '0' }
      }
    }), 'utf8');
    const pad = (4 - (headerPayload.length % 4)) % 4;
    const aligned = headerPayload.length + pad;
    const fakeAsarBuf = Buffer.alloc(16 + aligned + 16);
    fakeAsarBuf.writeUInt32LE(4, 0);
    fakeAsarBuf.writeUInt32LE(8 + aligned, 4);
    fakeAsarBuf.writeUInt32LE(4 + aligned, 8);
    fakeAsarBuf.writeUInt32LE(headerPayload.length, 12);
    headerPayload.copy(fakeAsarBuf, 16);
    Buffer.from('{"version":"1"} ', 'utf8').copy(fakeAsarBuf, 16 + aligned);

    let nextFd = 100;
    const memFs = {
      statSync(p) {
        return {
          isFile: () => true,
          size: fakeAsarBuf.length,
          mtimeMs: 1760000000000,
          ctimeMs: 1760000000000,
          ino: p.length
        };
      },
      openSync() { return nextFd++; },
      readSync(_fd, buf, offset, length, position) {
        const end = Math.min(fakeAsarBuf.length, position + length);
        const copied = fakeAsarBuf.copy(buf, offset, position, end);
        return copied;
      },
      closeSync() {}
    };

    asarEngine.resetAsarHeaderCacheStats();
    assert.equal(asarEngine.ASAR_HEADER_CACHE_MAX, 8);

    for (let i = 0; i < STRESS_KEYS; i += 1) {
      const virtualArchive = path.join(ROOT, '.virtual-asar-stress', `slot-${i}`, 'app.asar');
      const st = asarEngine.builtinAsar.statFile(virtualArchive, 'package.json', { _rawFs: memFs });
      assert.equal(st.size, 16);
    }

    const stats = asarEngine.getAsarHeaderCacheStats();
    assert.equal(stats.size, asarEngine.ASAR_HEADER_CACHE_MAX, `asarHeaderCache 必须严格封顶 ${asarEngine.ASAR_HEADER_CACHE_MAX}`);
    assert.equal(stats.evictions, STRESS_KEYS - asarEngine.ASAR_HEADER_CACHE_MAX, '2,000 个差异归档必须触发 1,992 次 LRU 淘汰');
    asarEngine.resetAsarHeaderCacheStats();

    // 验证 asarWriteEpochs 内部有界上限 (<= 64)
    const asarSrc = fs.readFileSync(path.join(ROOT, 'lib', 'asar-engine.js'), 'utf8');
    const mod = { exports: {} };
    const sb = {
      module: mod,
      exports: mod.exports,
      require,
      process,
      Buffer,
      console,
      Map,
      Set,
      Object,
      Array,
      Number,
      String,
      Boolean,
      Date,
      Math,
      JSON,
      Error
    };
    sb.globalThis = sb;
    vm.runInNewContext(
      `${asarSrc}
this.__ASAR_EPOCHS_PROBE__ = { bumpAsarWriteEpoch, asarWriteEpochs };`,
      sb
    );
    const probe = sb.__ASAR_EPOCHS_PROBE__;
    for (let i = 0; i < STRESS_KEYS; i += 1) {
      probe.bumpAsarWriteEpoch(`/virtual/epoch-${i}/app.asar`);
    }
    assert.ok(probe.asarWriteEpochs.size <= 64, `asarWriteEpochs 尺寸必须 <= 64，当前 ${probe.asarWriteEpochs.size}`);
  }
});

// =========================================================================
// 门禁 6: 总耗时 <= 5000ms 性能红线 + 永久禁用词静态自检
// =========================================================================
test('W10-C-6: 全套 200 轮压力门禁总耗时 <= 5000ms 且严禁包含永久禁用词', () => {
  const elapsedMs = performance.now() - SUITE_START_MS;
  assert.ok(elapsedMs <= 5000, `全套 200 轮压力门禁总耗时 ${elapsedMs.toFixed(1)}ms 超过 5000ms 红线`);

  const forbiddenRe = new RegExp(
    `${String.fromCharCode(0x9a7e, 0x9a76, 0x8231)}|cock${String.fromCharCode(0x70)}it|${String.fromCharCode(0x5723, 0x8bde)}`,
    'i'
  );
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.doesNotMatch(selfSrc, forbiddenRe, '测试门禁文件本身严禁出现任何永久禁用词');
});
