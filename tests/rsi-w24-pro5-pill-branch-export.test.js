'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGStatusPill = require('../src/renderer/status-pill.js');
const turnBranch = require('../src/renderer/turn-branch.js');
const sessionExportBackend = require('../lib/meter-session-export.js');
const sessionExportUi = require('../src/renderer/session-export.js');

function createStatusPillDom() {
  class MockClassList {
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
    add(...cls) { cls.forEach((c) => c && this._set.add(c)); this._syncToString(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToString(); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncToString();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.attributes = new Map();
      this.classList = new MockClassList(this);
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.shadowRoot = null;
      this.listeners = new Map();
      this._rect = { left: 120, top: 36, width: 104, height: 26, right: 224, bottom: 62 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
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
    set id(v) { this._id = String(v || ''); this.setAttribute('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFromString(this._className); this.attributes.set('class', this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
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
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this.attributes.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFromString(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.remove();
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
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || this,
        defaultPrevented: false,
        propagationStopped: false,
        composedPath: () => ev.composedPath || [this],
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) {
        fn(evt);
      }
      return evt;
    }
    focus() {
      this.ownerDocument.activeElement = this;
      let cur = this;
      while (cur) {
        if (cur.tagName === '#SHADOW-ROOT') {
          cur.activeElement = this;
          break;
        }
        cur = cur.parentNode;
      }
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    _matchesSimple(sel) {
      const s = String(sel || '').trim();
      if (!s) return false;
      if (s.startsWith('#')) return this._id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const m = s.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
      if (m) {
        if (!this.hasAttribute(m[1])) return false;
        return m[2] === undefined ? true : this.getAttribute(m[1]) === m[2];
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    }
    querySelectorAll(sel) {
      const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (parts.some((p) => ch._matchesSimple(p))) out.push(ch);
          visit(ch);
          if (ch.shadowRoot) visit(ch.shadowRoot);
        }
      };
      visit(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    activeElement: null,
    createElement(tag) { return new MockElement(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || doc.body,
        defaultPrevented: false,
        propagationStopped: false,
        composedPath: () => ev.composedPath || [ev.target || doc.body],
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of Array.from(docListeners.get(ev.type) || [])) {
        fn(evt);
      }
      return evt;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout
  };
  return { doc, win };
}

function createTurnBranchDom(pathname = '/c/_new+11111111-1111-4111-8111-111111111111', search = '') {
  const docListeners = new Map();
  const createEl = (tag) => {
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: null,
      parentElement: null,
      children: [],
      attrs: new Map(),
      style: {},
      hidden: false,
      disabled: false,
      className: '',
      _innerHTML: '',
      _textContent: '',
      isConnected: true,
      focused: false,
      classList: {
        add(c) {
          const parts = String(el.className || '').split(/\s+/).filter(Boolean);
          if (!parts.includes(c)) parts.push(c);
          el.className = parts.join(' ');
        },
        contains(c) { return String(el.className || '').split(/\s+/).includes(c); }
      },
      get firstElementChild() { return this.children[0] || null; },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v || ''); },
      get textContent() { return this._textContent; },
      set textContent(v) {
        this._textContent = String(v || '');
        if (this._textContent === '') this.children = [];
      },
      setAttribute(k, v) { this.attrs.set(String(k), String(v)); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
      hasAttribute(k) { return this.attrs.has(String(k)); },
      removeAttribute(k) { this.attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement && child.parentElement !== this) {
          const idx = child.parentElement.children.indexOf(child);
          if (idx >= 0) child.parentElement.children.splice(idx, 1);
        }
        child.parentElement = this;
        child.isConnected = true;
        if (!this.children.includes(child)) this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
        this.parentElement = null;
        this.isConnected = false;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        for (const p of parts) {
          if (p.startsWith('#') && this.id === p.slice(1)) return true;
          if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
          const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])(?::not\(\[([^\]]+)\]\))?$/);
          if (m) {
            const [, tName, aKey, aVal, notAttr] = m;
            if (tName && this.tagName !== tName.toUpperCase()) continue;
            if (notAttr && this.hasAttribute(notAttr)) continue;
            if (aVal !== undefined) {
              if (this.getAttribute(aKey) === aVal) return true;
            } else if (this.hasAttribute(aKey)) {
              return true;
            }
          }
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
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
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      focus() { this.focused = true; },
      getBoundingClientRect() { return { left: 40, top: 40, bottom: 68, right: 68, width: 28, height: 28 }; }
    };
    return el;
  };

  const doc = {
    visibilityState: 'visible',
    hidden: false,
    head: createEl('head'),
    body: createEl('body'),
    documentElement: createEl('html'),
    createElement(tag) {
      const el = createEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const evt = {
        type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || doc.body,
        defaultPrevented: false,
        propagationStopped: false,
        composedPath: () => ev.composedPath || [ev.target || doc.body],
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    }
  };
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      protocol: 'https:',
      pathname,
      search,
      href: `https://localhost${pathname}${search}`
    },
    addEventListener() {},
    removeEventListener() {}
  };
  return { doc, win };
}

function createExportNode(tag) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: String(tag || 'DIV').toUpperCase(),
    id: '',
    children: [],
    parentElement: null,
    isConnected: true,
    hidden: false,
    disabled: false,
    value: '',
    checked: false,
    style: {
      left: '',
      right: '',
      top: '',
      bottom: '',
      setProperty() {},
      getPropertyValue() { return ''; }
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c)
    },
    _text: '',
    _innerHTML: '',
    get textContent() { return el._text; },
    set textContent(v) { el._text = String(v || ''); },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) {
      el._innerHTML = String(v || '');
      el.children = [];
      const tagRe = /<(button|input|div|span|label|select|textarea)\b([^>]*)>/gi;
      let m;
      while ((m = tagRe.exec(el._innerHTML)) !== null) {
        const ch = createExportNode(m[1]);
        const attrText = m[2] || '';
        const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrText)) !== null) {
          const k = am[1];
          const val = am[2];
          ch.setAttribute(k, val);
          if (k === 'class') {
            val.split(/\s+/).filter(Boolean).forEach((c) => ch.classList.add(c));
          } else if (k === 'value') {
            ch.value = val;
          }
        }
        el.appendChild(ch);
      }
    },
    get firstElementChild() { return el.children[0] || null; },
    get lastElementChild() { return el.children[el.children.length - 1] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 && idx + 1 < el.parentElement.children.length ? el.parentElement.children[idx + 1] : null;
    },
    get previousElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx > 0 ? el.parentElement.children[idx - 1] : null;
    },
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(c) {
      if (c.parentElement) c.remove();
      c.parentElement = el;
      c.isConnected = true;
      el.children.push(c);
      return c;
    },
    insertBefore(c, ref) {
      if (c.parentElement) c.remove();
      c.parentElement = el;
      c.isConnected = true;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, c);
      else el.children.push(c);
      return c;
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      }
      el.isConnected = false;
    },
    contains(n) {
      if (!n) return false;
      if (n === el) return true;
      return el.children.some((ch) => ch.contains(n));
    },
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((s) => {
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return classes.has(s.slice(1));
        const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) return m[2] === undefined ? attrs.has(m[1]) : attrs.get(m[1]) === m[2];
        return el.tagName === s.toUpperCase();
      });
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || el,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(listeners.get(ev.type) || [])]) {
        fn(evt);
      }
      return evt;
    },
    click() {
      return el.dispatchEvent({ type: 'click', target: el });
    },
    focus() {},
    getBoundingClientRect() {
      return el.__rect || { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800 };
    }
  };
  return el;
}

function createExportDoc(head, body) {
  const docListeners = new Map();
  const doc = {
    head,
    body,
    documentElement: body,
    activeElement: null,
    createElement: (tag) => createExportNode(tag),
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children || []) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const evt = {
        type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || body,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    }
  };
  return doc;
}

test('R24-06a: status-pill 移除 aria-live 保留标准无障碍属性并对键盘监听补齐 IME 229 守卫', () => {
  const { doc, win } = createStatusPillDom();
  const changes = [];
  const pill = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    sessionId: 'sess-axtree-516',
    status: 'todo',
    langPref: 'zh-CN',
    onStatusChange: (st) => changes.push(st)
  });
  doc.body.appendChild(pill.host);
  pill.sync({ sessionId: 'sess-axtree-516', status: 'todo' });

  const btn = pill.host.shadowRoot.querySelector('#ag-status-pill-button');
  const caretBtn = pill.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');
  assert.ok(btn);
  assert.ok(caretBtn);

  assert.equal(btn.getAttribute('aria-live'), null);
  assert.ok(String(btn.getAttribute('aria-label') || '').length > 0);
  assert.equal(caretBtn.getAttribute('aria-haspopup'), 'menu');
  assert.equal(caretBtn.getAttribute('aria-expanded'), 'false');

  assert.equal(pill.updateThinkingTimerText('Thinking 1.2s'), true);
  assert.equal(pill.updateThinkingTimerText('Thinking 1.3s'), true);
  assert.equal(btn.getAttribute('aria-live'), null);

  btn.dispatchEvent({ type: 'keydown', key: 'ArrowRight', isComposing: true });
  btn.dispatchEvent({ type: 'keydown', key: 'ArrowRight', keyCode: 229 });
  assert.equal(changes.length, 0);
  assert.equal(pill.getState().status, 'todo');

  caretBtn.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  caretBtn.dispatchEvent({ type: 'keydown', key: 'ArrowDown', keyCode: 229 });
  assert.equal(pill.getState().menuOpen, false);

  caretBtn.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(pill.getState().menuOpen, true);
  assert.equal(caretBtn.getAttribute('aria-expanded'), 'true');

  const menuHost = doc.getElementById('ag-status-pill-menu-host');
  assert.ok(menuHost);
  const initialFocus = menuHost.shadowRoot.activeElement;

  const escIme1 = doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  const escIme2 = doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  const downIme = doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown', keyCode: 229 });
  const enterIme = doc.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  assert.equal(escIme1.defaultPrevented, false);
  assert.equal(escIme2.defaultPrevented, false);
  assert.equal(downIme.defaultPrevented, false);
  assert.equal(enterIme.defaultPrevented, false);
  assert.equal(pill.getState().menuOpen, true);
  assert.equal(menuHost.shadowRoot.activeElement, initialFocus);

  const downReal = doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(downReal.defaultPrevented, true);
  assert.notEqual(menuHost.shadowRoot.activeElement, initialFocus);

  const escReal = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escReal.defaultPrevented, true);
  assert.equal(escReal.propagationStopped, true);
  assert.equal(pill.getState().menuOpen, false);
  assert.equal(caretBtn.getAttribute('aria-expanded'), 'false');

  pill.dispose();
});

test('R24-06b: turn-branch 在 2.43.1 双栏 _new 槽位原位保留防毁栏，并具备 IME 229 与外部 pointerdown 收起保护', async () => {
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const newForkId = '99999999-9999-4999-8999-999999999999';

  const viaPaneSlotsLeftNew = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: newForkId,
    parseLayout: () => ({ panes: [uuidA], paneSlots: ['_new', uuidA] })
  });
  assert.equal(viaPaneSlotsLeftNew.inSplit, true);
  assert.equal(viaPaneSlotsLeftNew.targetParam, `_new+${newForkId}`);
  assert.equal(
    turnBranch.buildForkFallbackUrl(viaPaneSlotsLeftNew),
    `/c/_new+${newForkId}?focused=${newForkId}`
  );

  const viaPaneSlotsRightNew = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: newForkId,
    parseLayout: () => ({ panes: [uuidA], paneSlots: [uuidA, '_new'] })
  });
  assert.equal(viaPaneSlotsRightNew.inSplit, true);
  assert.equal(viaPaneSlotsRightNew.targetParam, `${newForkId}+_new`);
  assert.equal(
    turnBranch.buildForkFallbackUrl(viaPaneSlotsRightNew),
    `/c/${newForkId}+_new?focused=${newForkId}`
  );

  const viaPathnameLeftNew = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: newForkId,
    parseLayout: () => ({ panes: [uuidA] }),
    pathname: `/c/_new+${uuidA}`
  });
  assert.equal(viaPathnameLeftNew.inSplit, true);
  assert.equal(viaPathnameLeftNew.targetParam, `_new+${newForkId}`);

  const viaPathnameRightNew = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: newForkId,
    parseLayout: () => ({ panes: [uuidA] }),
    pathname: `/c/${uuidA}+_new`
  });
  assert.equal(viaPathnameRightNew.inSplit, true);
  assert.equal(viaPathnameRightNew.targetParam, `${newForkId}+_new`);

  const navCalls = [];
  const fakeRouter = {
    async navigate(arg) {
      navCalls.push(arg);
    }
  };
  const navRes = await turnBranch.navigateToForkedConversation(fakeRouter, {
    sourceCascadeId: uuidA,
    newCascadeId: newForkId,
    parseLayout: () => ({ panes: [uuidA] }),
    pathname: `/c/_new+${uuidA}`
  });
  assert.equal(navRes.ok, true);
  assert.equal(navRes.inSplit, true);
  assert.equal(navRes.targetParam, `_new+${newForkId}`);
  assert.equal(navCalls.length, 1);
  assert.equal(navCalls[0].params.cascadeId, `_new+${newForkId}`);
  assert.equal(navCalls[0].search({ focused: uuidA, q: 'drop' }).focused, newForkId);

  const { doc, win } = createTurnBranchDom(`/c/_new+${uuidA}`, `?focused=${uuidA}`);
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  const outsideEl = doc.createElement('div');
  doc.body.appendChild(outsideEl);

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: win,
    parseLayout: () => ({ panes: [uuidA] })
  });
  ctrl.syncToolbars();
  const moreBtn = tb.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`);
  assert.ok(moreBtn);

  const openIme = doc.dispatch('keydown', { key: 'Enter', keyCode: 229, target: moreBtn });
  assert.equal(openIme.defaultPrevented, false);
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.openMenuForButton(moreBtn, tb);
  assert.equal(ctrl.getState().menuOpen, true);

  const escIme1 = doc.dispatch('keydown', { key: 'Escape', isComposing: true });
  const escIme2 = doc.dispatch('keydown', { key: 'Escape', keyCode: 229 });
  const tabIme = doc.dispatch('keydown', { key: 'Tab', keyCode: 229 });
  assert.equal(escIme1.defaultPrevented, false);
  assert.equal(escIme2.defaultPrevented, false);
  assert.equal(tabIme.defaultPrevented, false);
  assert.equal(ctrl.getState().menuOpen, true);

  const menuEl = doc.getElementById(turnBranch.MENU_ID);
  assert.ok(menuEl);
  doc.dispatch('pointerdown', { target: menuEl, composedPath: [menuEl] });
  assert.equal(ctrl.getState().menuOpen, true);

  doc.dispatch('pointerdown', { target: moreBtn, composedPath: [moreBtn] });
  assert.equal(ctrl.getState().menuOpen, true);

  doc.dispatch('pointerdown', { target: outsideEl, composedPath: [outsideEl] });
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.openMenuForButton(moreBtn, tb);
  assert.equal(ctrl.getState().menuOpen, true);
  const escReal = doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(escReal.defaultPrevented, true);
  assert.equal(escReal.propagationStopped, true);
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.dispose();
});

test('R24-09a: sanitizeExportTargetFilename 保留带点版本号文件名且正确替换已知导出格式后缀与危险后缀', () => {
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50', { format: 'pdf' }),
    'release-v1.1.50.pdf'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50', { format: 'md' }),
    'release-v1.1.50.md'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50', { format: 'html' }),
    'release-v1.1.50.html'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50', { format: 'json' }),
    'release-v1.1.50.json'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('v2.43.1-rc.2', { format: 'pdf' }),
    'v2.43.1-rc.2.pdf'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('2026.12.25', { format: 'pdf' }),
    '2026.12.25.pdf'
  );

  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.md', { format: 'pdf' }),
    'release-v1.1.50.pdf'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.markdown', { format: 'pdf' }),
    'release-v1.1.50.pdf'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.htm', { format: 'html' }),
    'release-v1.1.50.html'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.txt', { format: 'md' }),
    'release-v1.1.50.md'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.json', { format: 'pdf' }),
    'release-v1.1.50.pdf'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('release-v1.1.50.pdf', { format: 'pdf' }),
    'release-v1.1.50.pdf'
  );

  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('payload.bat', { format: 'markdown' }),
    'payload.md'
  );
  assert.equal(
    sessionExportBackend.sanitizeExportTargetFilename('payload.exe', { format: 'pdf' }),
    'payload.pdf'
  );
});

test('R24-09b: session-export 双栏切换焦点即时跟随更新顶栏按钮上下文并导出正确分栏，弹窗 Escape 具备 IME 229 守卫', () => {
  const head = createExportNode('head');
  const body = createExportNode('body');
  const leftUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const rightUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const leftPane = createExportNode('div');
  leftPane.setAttribute('data-pane-id', leftUuid);
  const leftHeader = createExportNode('div');
  leftHeader.setAttribute('data-testid', 'conversation-header');
  const leftRightGroup = createExportNode('div');
  const leftMoreBtn = createExportNode('button');
  leftMoreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  leftRightGroup.appendChild(leftMoreBtn);
  leftHeader.appendChild(leftRightGroup);
  const leftView = createExportNode('div');
  leftView.setAttribute('data-testid', 'conversation-view');
  leftView.setAttribute('data-cascade-id', leftUuid);
  const leftInput = createExportNode('textarea');
  leftView.appendChild(leftInput);
  leftPane.appendChild(leftHeader);
  leftPane.appendChild(leftView);

  const rightPane = createExportNode('div');
  rightPane.setAttribute('data-pane-id', rightUuid);
  const rightHeader = createExportNode('div');
  rightHeader.setAttribute('data-testid', 'conversation-header');
  const rightRightGroup = createExportNode('div');
  const rightMoreBtn = createExportNode('button');
  rightMoreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  rightRightGroup.appendChild(rightMoreBtn);
  rightHeader.appendChild(rightRightGroup);
  const rightView = createExportNode('div');
  rightView.setAttribute('data-testid', 'conversation-view');
  rightView.setAttribute('data-cascade-id', rightUuid);
  const rightInput = createExportNode('textarea');
  rightView.appendChild(rightInput);
  rightPane.appendChild(rightHeader);
  rightPane.appendChild(rightView);

  body.appendChild(leftPane);
  body.appendChild(rightPane);

  const doc = createExportDoc(head, body);
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      pathname: `/c/${leftUuid}+${rightUuid}`,
      search: `?focused=${leftUuid}`
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };

  const fetchedSessionIds = [];
  const ctrl = sessionExportUi.createSessionExportController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    shareButtonPosition: 'top-right',
    getHeaderElement: () => leftHeader,
    getConversationContainer: () => leftView,
    isConversationActive: () => true,
    getActiveSessionId: () => leftUuid,
    fetchExportMeta: async (sid) => {
      fetchedSessionIds.push(sid);
      return { ok: true, title: `Title-${sid}`, totalTurns: 2 };
    }
  });

  ctrl.start();
  const btn = ctrl.getTopbarShareButton();
  assert.ok(btn);
  assert.equal(btn.parentElement, leftRightGroup);
  assert.equal(btn.getAttribute('data-ag-share-session-id'), leftUuid);
  const leftSlotKey = btn.getAttribute('data-ag-share-pane-slot');
  assert.ok(leftSlotKey && leftSlotKey.startsWith('0:'));

  doc.activeElement = rightInput;
  doc.dispatch('focusin', { target: rightInput });
  assert.equal(btn.parentElement, rightRightGroup);
  assert.equal(btn.getAttribute('data-ag-share-session-id'), rightUuid);
  const rightSlotKey = btn.getAttribute('data-ag-share-pane-slot');
  assert.ok(rightSlotKey && rightSlotKey.startsWith('1:'));
  assert.notEqual(rightSlotKey, leftSlotKey);

  doc.activeElement = btn;
  btn.click();
  assert.equal(ctrl.isOpen(), true);
  assert.equal(fetchedSessionIds[fetchedSessionIds.length - 1], rightUuid);

  const escIme1 = doc.dispatch('keydown', { key: 'Escape', isComposing: true });
  const escIme2 = doc.dispatch('keydown', { key: 'Escape', keyCode: 229 });
  assert.equal(escIme1.defaultPrevented, false);
  assert.equal(escIme1.propagationStopped, false);
  assert.equal(escIme2.defaultPrevented, false);
  assert.equal(escIme2.propagationStopped, false);
  assert.equal(ctrl.isOpen(), true);

  const escReal = doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(escReal.defaultPrevented, true);
  assert.equal(escReal.propagationStopped, true);
  assert.equal(ctrl.isOpen(), false);

  doc.activeElement = leftInput;
  const backRes = ctrl.syncShareEntrypoints();
  assert.equal(Boolean(backRes.skipped), false);
  assert.equal(btn.parentElement, leftRightGroup);
  assert.equal(btn.getAttribute('data-ag-share-session-id'), leftUuid);

  ctrl.dispose();
});
