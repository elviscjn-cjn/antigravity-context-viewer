'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const speedCompareMod = require('../src/renderer/model-speed-compare');

const createUsageBillingCenter = new Function(
  fs.readFileSync(path.join(ROOT, 'src/renderer/usage-billing-center.js'), 'utf8') + '; return createUsageBillingCenter;'
)();

function loadAgentCollabHubModule(winObj) {
  const code = fs.readFileSync(path.join(ROOT, 'src/renderer/agent-collab-hub.js'), 'utf8');
  const sandbox = {
    window: winObj,
    globalThis: winObj,
    document: winObj.document,
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    setTimeout: winObj.setTimeout,
    clearTimeout: winObj.clearTimeout,
    requestAnimationFrame: winObj.requestAnimationFrame,
    cancelAnimationFrame: winObj.cancelAnimationFrame
  };
  vm.runInNewContext(code, sandbox, { filename: 'agent-collab-hub.js' });
  return { renderInto: sandbox.renderAgentCollabInto };
}

function createFakeBillingDom() {
  const docListeners = new Map();
  const winListeners = new Map();

  class FakeClassList {
    constructor(el) { this.el = el; }
    _list() { return String(this.el._className || '').split(/\s+/).filter(Boolean); }
    _set(arr) { this.el._className = Array.from(new Set(arr)).join(' '); }
    add(...cls) { this._set([...this._list(), ...cls]); }
    remove(...cls) { const drop = new Set(cls); this._set(this._list().filter(c => !drop.has(c))); }
    toggle(c, force) {
      const has = this._list().includes(c);
      const next = force !== undefined ? Boolean(force) : !has;
      if (next) this.add(c);
      else this.remove(c);
      return next;
    }
    contains(c) { return this._list().includes(c); }
  }

  function matchSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    return String(sel).split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      let rest = s;
      const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
      if (tagM) {
        if (el.tagName !== tagM[0].toUpperCase()) return false;
        rest = rest.slice(tagM[0].length);
      }
      const clsMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
      for (const m of clsMatches) {
        if (!el.classList.contains(m[1])) return false;
      }
      rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
      const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:=["']?([^"'\]]*)["']?)?\]/g)];
      for (const m of attrMatches) {
        const k = m[1].trim();
        const v = m[2];
        const cur = el.getAttribute(k);
        if (v !== undefined) {
          if (cur !== v) return false;
        } else if (cur === null) {
          return false;
        }
      }
      return true;
    });
  }

  class FakeElement {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = doc;
      this.nodeType = 1;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this.classList = new FakeClassList(this);
      this.dataset = {};
      this.style = {};
      this.hidden = false;
      this.clientWidth = 800;
      this.clientHeight = 200;
      this.width = 800;
      this.height = 200;
      this.scrollTop = 0;
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      this.isConnected = true;
      this.focused = false;
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    }
    get textContent() {
      return this.children.length ? this.children.map(c => c.textContent).join('') : this._textContent;
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.children = [];
      this._textContent = '';
      const cleaned = this._innerHTML.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');
      const stack = [this];
      const tokenRe = /<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)([^>]*?)(\/?)>|([^<]+)/g;
      const voidTags = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK']);
      let m;
      while ((m = tokenRe.exec(cleaned)) !== null) {
        if (m[1]) {
          const closeTag = m[1].toUpperCase();
          for (let i = stack.length - 1; i > 0; i -= 1) {
            if (stack[i].tagName === closeTag) {
              stack.length = i;
              break;
            }
          }
        } else if (m[2]) {
          const el = this.ownerDocument.createElement(m[2]);
          const attrs = m[3] || '';
          const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
          let am;
          while ((am = attrRe.exec(attrs)) !== null) {
            const val = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
            el.setAttribute(am[1], val);
          }
          stack[stack.length - 1].appendChild(el);
          if (!m[4] && !voidTags.has(el.tagName)) stack.push(el);
        } else if (m[5]) {
          stack[stack.length - 1]._textContent += m[5];
        }
      }
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'class') this._className = val;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      if (k === 'class') return this._className || null;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(child) {
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
        child.parentNode = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) { return matchSimple(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchSimple(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchSimple(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    focus() { this.focused = true; this.ownerDocument.activeElement = this; }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight, right: this.clientWidth, bottom: this.clientHeight }; }
    getContext() {
      return {
        clearRect() {},
        fillRect() {},
        fillText() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fill() {},
        arc() {},
        roundRect() {},
        rect() {},
        clip() {},
        save() {},
        restore() {},
        setLineDash() {},
        globalAlpha: 1,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        textBaseline: ''
      };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(raw) {
      const ev = {
        type: raw.type,
        key: raw.key || '',
        keyCode: raw.keyCode || 0,
        isComposing: Boolean(raw.isComposing),
        target: raw.target || this,
        currentTarget: this,
        bubbles: raw.bubbles !== false,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      let cur = this;
      while (cur) {
        ev.currentTarget = cur;
        const propFn = cur[`on${ev.type}`];
        if (typeof propFn === 'function') propFn.call(cur, ev);
        const set = cur._listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) fn.call(cur, ev);
        }
        if (ev.propagationStopped || !ev.bubbles) break;
        cur = cur.parentElement || cur.host || null;
      }
      return ev;
    }
    attachShadow() {
      const sr = new FakeElement('shadow-root', this.ownerDocument);
      sr.nodeType = 11;
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
  }

  const win = {
    devicePixelRatio: 1,
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    getComputedStyle: () => ({ color: '#ececef', fontFamily: 'system-ui', backgroundColor: '#191919', getPropertyValue: () => '' })
  };

  const doc = {
    defaultView: win,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => new FakeElement(tag, doc),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); }
  };
  win.document = doc;
  return { doc, win, FakeElement };
}

function createSpeedMockDom(opts = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  let rafSeq = 1;
  const activeRafs = new Map();
  let timerSeq = 1;
  const activeTimers = new Map();
  let nowMs = Number(opts.startNowMs || 10000);
  const viewportWidth = Number(opts.width || 1200);

  class MockClassList {
    constructor(el) { this.el = el; }
    _list() { return String(this.el._attrs.class || '').split(/\s+/).filter(Boolean); }
    _save(arr) { this.el._attrs.class = Array.from(new Set(arr)).join(' '); }
    add(...cls) { this._save([...this._list(), ...cls]); }
    remove(...cls) { const rm = new Set(cls); this._save(this._list().filter((c) => !rm.has(c))); }
    toggle(c, force) {
      const has = this._list().includes(c);
      const next = force !== undefined ? Boolean(force) : !has;
      if (next) this.add(c);
      else this.remove(c);
      return next;
    }
    contains(c) { return this._list().includes(c); }
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el) return false;
    let rest = s;
    const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
    if (tagM) {
      if (el.tagName !== tagM[0].toUpperCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rest = rest.replace(idM[0], '');
    }
    const clsMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    for (const cm of clsMatches) {
      if (!el.classList.contains(cm[1])) return false;
    }
    rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
    const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:=["']?([^"'\]]*)["']?)?\]/g)];
    for (const am of attrMatches) {
      const k = am[1].trim();
      const expected = am[2];
      const cur = el.getAttribute(k);
      if (expected !== undefined) {
        if (cur !== expected) return false;
      } else if (cur === null) {
        return false;
      }
    }
    return true;
  }

  function matchSelector(el, selector) {
    return String(selector || '').split(',').some((group) => {
      const parts = group.trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        let ok = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            ok = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!ok) return false;
      }
      return true;
    });
  }

  function parseHtmlInto(parent, html, doc) {
    const stack = [parent];
    const tokenRe = /<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)([^>]*?)(\/?)>|([^<]+)/g;
    const voidTags = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'PATH', 'LINE', 'CIRCLE', 'RECT']);
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const el = doc.createElement(m[2]);
        const attrs = m[3] || '';
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrs)) !== null) {
          const val = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
          el.setAttribute(am[1], val);
        }
        stack[stack.length - 1].appendChild(el);
        if (!m[4] && !voidTags.has(el.tagName)) stack.push(el);
      } else if (m[5]) {
        const txt = m[5];
        if (txt) stack[stack.length - 1]._textContent += txt;
      }
    }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = {};
      this.children = [];
      this.parentElement = null;
      this._textContent = '';
      this._innerHTML = '';
      this.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = String(v); },
        getPropertyValue(k) { return this._props[k] || ''; },
        removeProperty(k) { delete this._props[k]; }
      };
      this.dataset = {};
      this.hidden = false;
      this.value = '';
      this.clientWidth = viewportWidth;
      this.clientHeight = 600;
      this.offsetWidth = 220;
      this.offsetHeight = 40;
      this._listeners = new Map();
      this.classList = new MockClassList(this);
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v || ''); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this._attrs.class = String(v || ''); }
    get firstChild() { return this.children[0] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get textContent() {
      if (this.children.length) return (this._textContent || '') + this.children.map((c) => c.textContent).join('');
      return this._textContent;
    }
    set textContent(v) {
      this.children = [];
      this._innerHTML = '';
      this._textContent = String(v == null ? '' : v);
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(html) {
      this._innerHTML = String(html == null ? '' : html);
      this.children = [];
      this._textContent = '';
      parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(k, v) {
      this._attrs[String(k)] = String(v);
      if (k === 'value') this.value = String(v);
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
    removeAttribute(k) { delete this._attrs[k]; }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) { return matchSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const event = {
        type: ev?.type || 'click',
        target: ev?.target || this,
        currentTarget: this,
        clientX: ev?.clientX ?? 0,
        clientY: ev?.clientY ?? 0,
        button: ev?.button ?? 0,
        pointerId: ev?.pointerId,
        key: ev?.key || '',
        bubbles: ev?.bubbles !== false,
        stopPropagation() { this._stopped = true; },
        preventDefault() { this._prevented = true; }
      };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const set = cur._listeners.get(event.type);
        if (set) {
          for (const fn of Array.from(set)) fn.call(cur, event);
        }
        if (event._stopped || !event.bubbles) break;
        cur = cur.parentElement;
      }
      return event;
    }
    click() { return this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() { return { left: 0, top: 0, width: viewportWidth, height: 24, right: viewportWidth, bottom: 24 }; }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`) || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: viewportWidth,
    innerHeight: 800,
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      activeRafs.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { activeRafs.delete(id); },
    setTimeout(cb, ms) {
      const id = timerSeq++;
      activeTimers.set(id, { cb, fireAt: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { activeTimers.delete(id); }
  };

  function flushRafs() {
    const entries = Array.from(activeRafs.entries());
    activeRafs.clear();
    for (const [, cb] of entries) cb(nowMs);
  }

  function advanceTime(ms) {
    nowMs += ms;
    const due = [];
    for (const [id, item] of Array.from(activeTimers.entries())) {
      if (item.fireAt <= nowMs) {
        activeTimers.delete(id);
        due.push(item.cb);
      }
    }
    for (const cb of due) cb();
    flushRafs();
  }

  return {
    doc,
    win,
    advanceTime,
    flushRafs,
    getNow: () => nowMs,
    getActiveTimerCount: () => activeTimers.size,
    getActiveRafCount: () => activeRafs.size
  };
}

function createCollabSvgDom() {
  class SimpleNode {
    constructor(tag, doc, ns = null) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = doc;
      this.namespaceURI = ns;
      this.nodeType = 1;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.style = {};
      this.listeners = new Map();
      this.hidden = false;
      this.className = '';
      this._textContent = '';
      this.classList = {
        add: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => c && set.add(c));
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => set.delete(c));
          this.className = Array.from(set).join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          const next = force !== undefined ? Boolean(force) : !set.has(c);
          if (next) set.add(c);
          else set.delete(c);
          this.className = Array.from(set).join(' ');
          return next;
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }
    get textContent() {
      return this.children.length ? this._textContent + this.children.map((c) => c.textContent).join('') : this._textContent;
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) {
      this.attributes.set(String(k), String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null;
    }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const list = child.children.slice();
        child.children = [];
        for (const c of list) this.appendChild(c);
        return child;
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    getRootNode() { return this.ownerDocument; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchesAttrOrTag(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function matchesAttrOrTag(el, sel) {
    const raw = String(sel || '').trim();
    if (!raw) return false;
    let rest = raw;
    const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
    if (tagM) {
      if (el.tagName !== tagM[0].toUpperCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:=["']?([^"'\]]*)["']?)?\]/g)];
    for (const am of attrMatches) {
      const cur = el.getAttribute(am[1].trim());
      if (am[2] !== undefined) {
        if (cur !== am[2]) return false;
      } else if (cur === null) {
        return false;
      }
    }
    return true;
  }

  const doc = {
    visibilityState: 'visible',
    head: null,
    body: null,
    activeElement: null,
    createElement: (tag) => new SimpleNode(tag, doc),
    createElementNS: (ns, tag) => new SimpleNode(tag, doc, ns),
    createDocumentFragment: () => {
      const frag = new SimpleNode('#fragment', doc);
      frag.nodeType = 11;
      return frag;
    },
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {}
  };
  doc.head = new SimpleNode('head', doc);
  doc.body = new SimpleNode('body', doc);
  const win = {
    document: doc,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id)
  };
  doc.defaultView = win;
  return { doc, win };
}

test('R26-05: usage-billing-center cleans compound effort suffixes without truncated parens and classifies minimal/non-thinking as light', () => {
  const api = createUsageBillingCenter({});
  assert.equal(api.family('Gemini 4 Neon (Extra High)'), 'Gemini 4 Neon');
  assert.equal(api.family('Gemini 3.8 Flash (Non-Thinking)'), 'Gemini 3.8 Flash');
  assert.equal(api.family('Gemini 3.8 Flash (Non Thinking)'), 'Gemini 3.8 Flash');
  assert.equal(api.family('Gemini 3.5 Flash (Minimal)'), 'Gemini 3.5 Flash');
  assert.equal(api.family('Gemini 3.5 Flash (None)'), 'Gemini 3.5 Flash');
  assert.equal(api.family('Gemini 4 Neon (XHigh)'), 'Gemini 4 Neon');
  assert.equal(api.family('Claude Sonnet 4.6 (High, Thinking)'), 'Claude Sonnet 4.6');
  assert.equal(api.family('Gemini 4 Neon - Extra High'), 'Gemini 4 Neon');
  assert.equal(api.family('Gemini 3.8 Flash_non-thinking'), 'Gemini 3.8 Flash');
  assert.equal(api.family('Gemini 4 Neon (Preview)'), 'Gemini 4 Neon (Preview)');
  assert.equal(api.family('Gemini 4 Neon (1M Context)'), 'Gemini 4 Neon (1M Context)');

  const now = Date.UTC(2026, 11, 20, 8, 0, 0);
  const labels = [
    'acct_test',
    'sess-1',
    'Gemini 4 Neon (Extra High)',
    'Gemini 3.8 Flash (Non-Thinking)',
    'Gemini 3.5 Flash (Minimal)',
    'Gemini 3.5 Flash (None)',
    'Gemini 4 Neon (High)',
    'Extra High',
    'Non-Thinking',
    'Minimal',
    'None',
    'High',
    'shared_gemini_main'
  ];
  const raw = {
    usageBilling: {
      labels,
      calls: [
        [now, 0, 1, 2, 7, 12, 1, 100, 200, 300, 0.05],
        [now, 0, 1, 3, 8, 12, 1, 50, 150, 100, 0.01],
        [now, 0, 1, 4, 9, 12, 1, 40, 120, 80, 0.01],
        [now, 0, 1, 5, 10, 12, 1, 30, 90, 60, 0.01],
        [now, 0, 1, 6, 11, 12, 1, 80, 160, 200, 0.03]
      ]
    }
  };
  const rows = api.ledger(raw, { accountScopeKey: 'acct_test' });
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map(r => r.effort),
    ['xhigh', 'light', 'light', 'light', 'high']
  );

  const byModel = api.series(rows, { span: 7, page: 0, group: 'model', metric: 'tokens' }, now);
  assert.ok(byModel.totals.has('Gemini 4 Neon'));
  assert.ok(byModel.totals.has('Gemini 3.8 Flash'));
  assert.ok(byModel.totals.has('Gemini 3.5 Flash'));
  assert.equal(byModel.totals.get('Gemini 4 Neon'), 600 + 440);
  assert.equal(byModel.totals.get('Gemini 3.8 Flash'), 300);
  assert.equal(byModel.totals.get('Gemini 3.5 Flash'), 240 + 180);
  for (const key of byModel.keys) {
    assert.equal(key.includes('(') && !key.includes(')'), false, `model family key must not have unclosed parens: ${key}`);
  }
});

test('R26-05: usage-billing-center guards Escape against IME composition and stops propagation when collapsing child controls', () => {
  const { doc, win } = createFakeBillingDom();
  const prevResizeObserver = globalThis.ResizeObserver;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = win.getComputedStyle;
  let api = null;
  let mounted = null;
  try {
    const outerDialog = doc.createElement('div');
    let outerEscCount = 0;
    outerDialog.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') outerEscCount += 1;
    });
    const host = doc.createElement('div');
    outerDialog.appendChild(host);

    api = createUsageBillingCenter({
      document: doc,
      t: (k) => k,
      locale: () => 'zh-CN',
      preferences: () => ({}),
      read: () => ({
        scope: 'acct_1',
        accounts: [{ isActive: true, accountScopeKey: 'acct_1', email: 'a@example.com' }],
        raw: {
          usageBilling: {
            labels: ['acct_1', 'sess-1', 'Gemini 4 Neon (Extra High)', 'Extra High', 'shared_gemini_main'],
            calls: [[Date.now(), 0, 1, 2, 3, 4, 1, 100, 200, 300, 0.05]]
          }
        },
        snapshot: { pools: [] },
        intervals: []
      }),
      language: () => 'zh-CN'
    });
    mounted = api.mount(host, {});
    const root = host.shadowRoot.querySelector('.ub');

    const dd = doc.createElement('div');
    dd.className = 'dd';
    dd.setAttribute('data-open', '');
    const trigger = doc.createElement('button');
    trigger.className = 'dd-trigger';
    const opt = doc.createElement('button');
    opt.className = 'dd-opt';
    dd.appendChild(trigger);
    dd.appendChild(opt);
    root.appendChild(dd);
    mounted.state.open = dd;

    const imeEv1 = opt.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(mounted.state.open, dd);
    assert.equal(imeEv1.defaultPrevented, false);

    const imeEv2 = opt.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.equal(mounted.state.open, dd);
    assert.equal(imeEv2.defaultPrevented, false);

    outerEscCount = 0;
    const closeMenuEv = opt.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(mounted.state.open, null);
    assert.equal(closeMenuEv.defaultPrevented, true);
    assert.equal(closeMenuEv.propagationStopped, true);
    assert.equal(outerEscCount, 0);

    const rowBtn = doc.createElement('button');
    rowBtn.className = 'chat-row';
    rowBtn.setAttribute('data-action', 'chat:sess-1');
    rowBtn.setAttribute('aria-expanded', 'true');
    const detailDiv = doc.createElement('div');
    detailDiv.className = 'chat-detail';
    detailDiv.hidden = false;
    const innerBtn = doc.createElement('button');
    innerBtn.className = 'open-chat';
    detailDiv.appendChild(innerBtn);
    root.appendChild(rowBtn);
    root.appendChild(detailDiv);
    mounted.state.expandedChat = 'sess-1';

    innerBtn.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(rowBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(mounted.state.expandedChat, 'sess-1');

    outerEscCount = 0;
    const closeDetailEv = innerBtn.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(rowBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(mounted.state.expandedChat, null);
    assert.equal(closeDetailEv.defaultPrevented, true);
    assert.equal(closeDetailEv.propagationStopped, true);
    assert.equal(outerEscCount, 0);

    outerEscCount = 0;
    rowBtn.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(outerEscCount, 1);

    mounted.state.tab = 'analytics';
    mounted.render({ tabChanged: true, force: true });
    const barCanvas = root.querySelector('.st-canvas');
    assert.ok(barCanvas);
    barCanvas.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    assert.ok(barCanvas.pg.hover >= 0);

    barCanvas.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.ok(barCanvas.pg.hover >= 0);
    barCanvas.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.ok(barCanvas.pg.hover >= 0);

    outerEscCount = 0;
    const clearBarEv = barCanvas.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(barCanvas.pg.hover, -1);
    assert.equal(clearBarEv.propagationStopped, true);
    assert.equal(outerEscCount, 0);

    outerEscCount = 0;
    barCanvas.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(outerEscCount, 1);
  } finally {
    mounted?.destroy();
    api?.dispose();
    globalThis.ResizeObserver = prevResizeObserver;
    globalThis.getComputedStyle = prevGetComputedStyle;
  }

  const src = fs.readFileSync(path.join(ROOT, 'src/renderer/usage-billing-center.js'), 'utf8');
  const canvasKeydowns = src.match(/c\.onkeydown\s*=\s*e\s*=>\s*\{[\s\S]*?if\s*\(e\.key === 'Escape'\)/g) || [];
  assert.equal(canvasKeydowns.length, 3);
  for (const snippet of canvasKeydowns) {
    assert.match(snippet, /e\.isComposing \|\| e\.keyCode === 229/);
  }
  const canvasStopPropCount = (src.match(/e\.stopPropagation\?\.\(\)/g) || []).length;
  assert.ok(canvasStopPropCount >= 3);
});

test('R26-06: model-speed-compare parses comma/semicolon compound effort brackets and preserves cache metrics on speedAggregateBuckets', () => {
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Claude Opus 4.6 (High, Thinking)'), 'high');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Claude Opus 4.6 (High; Thinking)'), 'high');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Claude Opus 4.6 \uff08High\uff0cThinking\uff09'), 'high');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Claude Opus 4.6 \uff08Low\uff1bThinking\uff09'), 'low');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Gemini 4 Neon (Thinking, Extra High)'), 'xhigh');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Gemini 4 Carbon (Medium, Thinking)'), 'medium');

  const ident = speedCompareMod.normalizeModelIdentity({
    modelLabel: 'Claude Opus 4.6 (High, Thinking)',
    model: 'claude-opus-4-6'
  });
  assert.equal(ident.tierKey, 'high');
  assert.equal(ident.variant, '');
  assert.equal(ident.groupKey, 'claude-opus-4.6');
  assert.equal(ident.id, 'claude-opus-4.6::high');

  const rawBucketInput = {
    samples: [],
    speedAggregateBuckets: [
      {
        date: '2026-12-02',
        source: 'desktop',
        accountScopeKey: 'acct_main',
        modelLabel: 'Claude Opus 4.6 (High, Thinking)',
        model: 'claude-opus-4-6',
        count: 10,
        durationCount: 10,
        durationSecSum: 50,
        ttftCount: 10,
        ttftSecSum: 12,
        streamingCount: 10,
        streamingSecSum: 38,
        tpsCount: 10,
        tpsSum: 1000,
        streamingTpsCount: 10,
        streamingTpsSum: 1400,
        inputTokens: 20000,
        cacheReadTokens: 80000,
        cacheCreationTokens: 5000,
        outputTokens: 6000,
        thinkingTokens: 1500,
        responseTokens: 4500,
        totalTokens: 111000
      }
    ]
  };
  const collected = speedCompareMod.collectSpeedLedgerRecords(rawBucketInput);

  const pool = speedCompareMod.filterAndBuildModelPool(collected, {
    dateRange: 'all',
    todayStr: '2026-12-05'
  });
  assert.equal(pool.models.length, 1);
  const sample = pool.models[0].samples[0];
  assert.equal(sample.isAggregatedBucket, true);
  assert.equal(sample.inputTokens, 2000);
  assert.equal(sample.cacheReadTokens, 8000);
  assert.equal(sample.cacheCreationTokens, 500);
  assert.equal(sample.hasPrompt, true);

  const econ = speedCompareMod.computeEconomics(pool.models[0].samples);
  assert.equal(econ.cache, 80);

  const dom = createSpeedMockDom({ width: 1200 });
  const host = dom.doc.createElement('div');
  dom.doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: dom.doc,
    window: dom.win,
    lang: 'zh-CN',
    records: rawBucketInput,
    filters: { dateRange: 'all', todayStr: '2026-12-05' }
  });
  cmp.setView('reasoning');
  const cacheModeBtn = host.querySelector('[data-spd-act="set-opt"][data-key="mode"][data-val="cache"]');
  assert.ok(cacheModeBtn);
  cacheModeBtn.click();
  assert.ok(host.textContent.includes('80.0%'));
  cmp.destroy();
});

test('R26-06: model-speed-compare throttles expensive date slider drag rebuilds to 80ms while keeping visual transforms immediate', () => {
  const realDateNow = Date.now;
  const dom = createSpeedMockDom({ width: 1200, startNowMs: 50000 });
  Date.now = () => dom.getNow();
  try {
    const host = dom.doc.createElement('div');
    dom.doc.body.appendChild(host);
    const records = [];
    for (let day = 1; day <= 15; day += 1) {
      records.push({
        callId: `drag-${day}`,
        source: 'desktop',
        model: 'Gemini 4 Neon (High)',
        effort: 'High',
        date: `2026-12-${String(day).padStart(2, '0')}`,
        inputTokens: 1000,
        cacheReadTokens: 2000,
        outputTokens: 400,
        ttftSec: 1.0,
        streamingSec: 2.5,
        durationSec: 3.5,
        tps: 114,
        streamingTps: 160
      });
    }

    let previewCount = 0;
    let commitCount = 0;
    const cmp = speedCompareMod.mount(host, {
      document: dom.doc,
      window: dom.win,
      lang: 'zh-CN',
      records,
      filters: { dateRange: 'all', todayStr: '2026-12-15' },
      onDatePreview: () => { previewCount += 1; },
      onDateFilterChange: () => { commitCount += 1; }
    });

    const hEnd = host.querySelector('[data-spd-date-handle="end"]');
    const readout = host.querySelector('[data-spd-date-readout="true"]');
    const fill = host.querySelector('[data-spd-date-fill="true"]');

    hEnd.dispatchEvent({ type: 'pointerdown', clientX: 1200, button: 0, pointerId: 9 });
    for (let step = 1; step <= 8; step += 1) {
      dom.advanceTime(8);
      dom.win.dispatchEvent({ type: 'pointermove', clientX: 1200 - step * 60, pointerId: 9 });
    }

    assert.ok(String(fill.style.transform || '').includes('translate3d'));
    assert.ok(readout.textContent.includes('2026-12-09'));
    assert.equal(previewCount, 0);
    assert.equal(commitCount, 0);

    dom.advanceTime(25);
    assert.equal(previewCount, 1);
    assert.equal(commitCount, 0);

    for (let step = 9; step <= 11; step += 1) {
      dom.advanceTime(8);
      dom.win.dispatchEvent({ type: 'pointermove', clientX: 1200 - step * 60, pointerId: 9 });
    }
    assert.equal(previewCount, 1);

    dom.win.dispatchEvent({ type: 'pointerup', clientX: 540, pointerId: 9 });
    assert.equal(commitCount, 1);
    assert.equal(dom.getActiveTimerCount(), 0);
    assert.equal(dom.getActiveRafCount(), 0);

    cmp.destroy();
  } finally {
    Date.now = realDateNow;
  }
});

test('R26-07: agent-collab-hub registers subagent childCid, fixes dispatch edge direction, merges interactionReceipts, and offsets bidirectional labels', () => {
  const { doc, win } = createCollabSvgDom();
  const hubApi = loadAgentCollabHubModule(win);
  assert.ok(hubApi && typeof hubApi.renderInto === 'function');

  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const data = {
    sessionTitle: 'Coordinator Main',
    agentCollabHub: {
      mainAgent: {
        title: 'Coordinator Main',
        status: 'completed',
        totalTokens: 5000,
        callCount: 2
      },
      subagents: [
        {
          childCid: 'cid-res-alpha',
          role: 'research',
          title: 'Research Alpha',
          status: 'completed',
          totalTokens: 2000,
          callCount: 2
        },
        {
          childCid: 'cid-res-beta',
          role: 'research',
          title: 'Research Beta',
          status: 'completed',
          totalTokens: 1800,
          callCount: 2
        }
      ],
      collaborationTimeline: [
        { stepIndex: 1, kind: 'task_event', role: 'research', childCid: 'cid-res-alpha', detail: 'dispatch alpha 1' },
        { stepIndex: 2, kind: 'delegate', role: 'research', childCid: 'cid-res-alpha', detail: 'dispatch alpha 2' },
        { stepIndex: 3, kind: 'subagent_call', role: 'research', childCid: 'cid-res-alpha', totalTokens: 1000, detail: 'report alpha 1' },
        { stepIndex: 4, kind: 'report', role: 'research', childCid: 'cid-res-alpha', detail: 'report alpha 2' },
        { stepIndex: 5, kind: 'wake', role: 'research', childCid: 'cid-res-beta', detail: 'wake beta' },
        { stepIndex: 6, kind: 'subagent_call', role: 'research', childCid: 'cid-res-beta', totalTokens: 900, detail: 'report beta' }
      ],
      interactionReceipts: [
        {
          id: 'rcpt-task-1',
          stepIndex: 1,
          fromAgent: 'main',
          toAgent: 'research',
          childCid: 'cid-res-alpha',
          kind: 'task',
          summary: 'duplicate task receipt'
        },
        {
          id: 'rcpt-p2p-1',
          stepIndex: 7,
          fromAgentId: 'cid-res-alpha',
          toAgentId: 'cid-res-beta',
          fromAgent: 'research',
          toAgent: 'research',
          kind: 'message',
          summary: 'peer handoff'
        }
      ]
    }
  };

  const ctrl = hubApi.renderInto(container, data, {
    lang: 'zh-CN',
    initialSubTab: 'graph'
  });

  const svg = container.querySelector('[data-om-collab-relation-svg="true"]');
  assert.ok(svg);

  const lines = svg.querySelectorAll('line');
  const edgeMap = new Map();
  for (const line of lines) {
    edgeMap.set(line.getAttribute('data-om-collab-edge'), {
      count: Number(line.getAttribute('data-om-collab-edge-count')),
      x1: Number(line.getAttribute('x1')),
      y1: Number(line.getAttribute('y1')),
      x2: Number(line.getAttribute('x2')),
      y2: Number(line.getAttribute('y2'))
    });
  }

  assert.ok(edgeMap.has('main->cid-res-alpha'), 'dispatch to alpha must be directed main -> cid-res-alpha');
  assert.equal(edgeMap.get('main->cid-res-alpha').count, 2);
  assert.ok(edgeMap.has('cid-res-alpha->main'), 'report from alpha must be directed cid-res-alpha -> main');
  assert.equal(edgeMap.get('cid-res-alpha->main').count, 2);
  assert.ok(edgeMap.has('main->cid-res-beta'), 'second same-role subagent must link via childCid without broken edge');
  assert.equal(edgeMap.get('main->cid-res-beta').count, 1);
  assert.ok(edgeMap.has('cid-res-beta->main'));
  assert.equal(edgeMap.get('cid-res-beta->main').count, 1);
  assert.ok(edgeMap.has('cid-res-alpha->cid-res-beta'), 'explicit peer-to-peer interactionReceipt edge must be merged');
  assert.equal(edgeMap.get('cid-res-alpha->cid-res-beta').count, 1);

  const fwdLine = edgeMap.get('main->cid-res-alpha');
  const revLine = edgeMap.get('cid-res-alpha->main');
  const lineDist = Math.hypot(fwdLine.x1 - revLine.x2, fwdLine.y1 - revLine.y2);
  assert.ok(lineDist >= 10, `bidirectional edges must be offset apart, got ${lineDist}`);

  const fwdLabel = svg.querySelector('text[data-om-collab-edge-label="main->cid-res-alpha"]');
  const revLabel = svg.querySelector('text[data-om-collab-edge-label="cid-res-alpha->main"]');
  assert.ok(fwdLabel && revLabel);
  const labelDist = Math.hypot(
    Number(fwdLabel.getAttribute('x')) - Number(revLabel.getAttribute('x')),
    Number(fwdLabel.getAttribute('y')) - Number(revLabel.getAttribute('y'))
  );
  assert.ok(labelDist >= 20, `bidirectional count labels must not overlap, got distance ${labelDist}`);

  ctrl.destroy();
});
