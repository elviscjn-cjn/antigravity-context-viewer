'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const compactMod = require('../src/renderer/compact-right-pane.js');
const AGComposerDrafts = require('../src/renderer/composer-drafts.js');

function createCompactMockDom(winOverrides = {}) {
  const docListeners = new Map();
  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach((c) => this._set.add(c)); this._sync(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._sync(); }
    toggle(c, force) {
      const on = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (on) this._set.add(c); else this._set.delete(c);
      this._sync();
      return on;
    }
    contains(c) { return this._set.has(c); }
    _sync() { this._el._className = [...this._set].join(' '); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  class MockNode {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.title = '';
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this._listeners = new Map();
      this._rect = null;
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.length; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    }
    getBoundingClientRect() {
      if (this.hidden) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      if (this._rect) return { ...this._rect };
      return { left: 960, top: 12, right: 988, bottom: 36, width: 28, height: 24 };
    }
    getClientRects() {
      if (this.hidden) return [];
      const r = this.getBoundingClientRect();
      return r.width > 0 || r.height > 0 ? [r] : [];
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent || '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child._isFrag) {
        for (const c of child.children.slice()) this.appendChild(c);
        return child;
      }
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    focus() { this.ownerDocument.activeElement = this; }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
      this.dispatchEvent({ type: 'blur', bubbles: false });
    }
    select() {}
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    dispatchEvent(rawEv) {
      let stopped = false;
      const ev = {
        bubbles: true,
        defaultPrevented: false,
        target: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { stopped = true; },
        ...rawEv
      };
      let cur = this;
      while (cur) {
        const list = cur._listeners?.get(ev.type);
        if (list) {
          for (const fn of [...list]) fn(ev);
        }
        if (stopped || !ev.bubbles) break;
        cur = cur.parentElement;
      }
      if (!stopped && ev.bubbles) {
        const docList = docListeners.get(ev.type);
        if (docList) {
          for (const fn of [...docList]) fn(ev);
        }
      }
      return ev;
    }
    click() { return this.dispatchEvent({ type: 'click', bubbles: true }); }
    _matchesSingle(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const tagAttr = s.match(/^([a-z0-9_-]+)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
      if (tagAttr) {
        if (this.tagName !== tagAttr[1].toUpperCase()) return false;
        return tagAttr[3] !== undefined ? this.getAttribute(tagAttr[2]) === tagAttr[3] : this.hasAttribute(tagAttr[2]);
      }
      const attrOnly = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrOnly) {
        return attrOnly[2] !== undefined ? this.getAttribute(attrOnly[1]) === attrOnly[2] : this.hasAttribute(attrOnly[1]);
      }
      return this.tagName === s.toUpperCase();
    }
    matches(sel) {
      return String(sel || '').split(',').some((part) => this._matchesSingle(part));
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of (n.children || [])) {
          if (c && typeof c.matches === 'function') {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    location: { pathname: '/', search: '' },
    ...winOverrides
  };
  const doc = {
    defaultView: win,
    hidden: false,
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return new MockNode(tag, doc); },
    createElementNS(ns, tag) { return new MockNode(tag, doc); },
    createTextNode(text) { return { nodeType: 3, nodeValue: String(text ?? ''), textContent: String(text ?? '') }; },
    createDocumentFragment() { return { _isFrag: true, children: [], appendChild(c) { this.children.push(c); return c; } }; },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(rawEv) {
      const ev = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...rawEv };
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
      return ev;
    }
  };
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);
  doc.documentElement = doc.body;
  doc.activeElement = doc.body;
  return { doc, win };
}

function createDraftsMiniDom(winOverrides = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const nodeCallbacks = [];

  function makeEl(tag, initialAttrs = {}) {
    const attrs = { ...initialAttrs };
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      classList: {
        add(...cls) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          el.className = [...cur].join(' ');
        },
        remove(...cls) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          el.className = [...cur].join(' ');
        },
        contains(c) {
          return String(el.className || '').split(/\s+/).includes(c);
        }
      },
      style: {},
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      readOnly: false,
      parentElement: null,
      children,
      isConnected: true,
      _rect: { left: 40, top: 620, right: 560, bottom: 700, width: 520, height: 80 },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
        notifyMutation(this, 'attributes', k);
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) {
        delete attrs[k];
        notifyMutation(this, 'attributes', k);
      },
      getBoundingClientRect() { return { ...this._rect }; },
      appendChild(c) {
        c.parentElement = this;
        const mark = (n, state) => {
          n.isConnected = state;
          for (const ch of (n.children || [])) mark(ch, state);
        };
        mark(c, this.isConnected);
        children.push(c);
        notifyMutation(this, 'childList', null, [c], []);
        return c;
      },
      remove() {
        const parent = this.parentElement;
        if (parent) {
          const i = parent.children.indexOf(this);
          if (i >= 0) parent.children.splice(i, 1);
        }
        this.parentElement = null;
        const mark = (n) => {
          n.isConnected = false;
          for (const ch of (n.children || [])) mark(ch);
        };
        mark(this);
        if (parent) notifyMutation(parent, 'childList', null, [], [this]);
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            this.textContent += n;
          } else if (n) {
            this.appendChild(n);
          }
        }
      },
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.parentElement = this;
        this.shadowRoot = sr;
        return sr;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      focus() { doc.activeElement = this; },
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, once: Boolean(opts?.once) });
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.findIndex((item) => item.fn === fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const event = {
          target: this,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          ...ev
        };
        const arr = [...(listeners.get(event.type) || [])];
        for (const item of arr) {
          if (item.once) this.removeEventListener(event.type, item.fn);
          item.fn(event);
        }
        return !event.defaultPrevented;
      },
      click() {
        const ev = { type: 'click', target: this, button: 0, isTrusted: true, preventDefault() {}, stopPropagation() {} };
        for (const fn of [...(docListeners.get('click') || [])]) fn(ev);
        this.dispatchEvent(ev);
      },
      _matchesSimple(token) {
        let rest = String(token || '').trim();
        if (!rest) return false;
        const tagMatch = rest.match(/^[a-z][a-z0-9_-]*/i);
        if (tagMatch) {
          if (this.tagName !== tagMatch[0].toUpperCase()) return false;
          rest = rest.slice(tagMatch[0].length);
        }
        while (rest.length > 0) {
          if (rest[0] === '#') {
            const m = rest.match(/^#([a-z0-9_-]+)/i);
            if (!m || this.id !== m[1]) return false;
            rest = rest.slice(m[0].length);
          } else if (rest[0] === '.') {
            const m = rest.match(/^\.([a-z0-9_-]+)/i);
            if (!m || !String(this.className || '').split(/\s+/).includes(m[1])) return false;
            rest = rest.slice(m[0].length);
          } else if (rest[0] === '[') {
            const m = rest.match(/^\[([^=\]]+)(?:(\*)?="([^"]*)")?\]/);
            if (!m) return false;
            const attrName = m[1];
            const rawVal = this.getAttribute(attrName);
            if (m[3] !== undefined) {
              if (m[2] === '*') {
                if (!String(rawVal || '').includes(m[3])) return false;
              } else if (rawVal !== m[3]) {
                return false;
              }
            } else if (rawVal == null && !(attrName === 'open' && this.open === true)) {
              return false;
            }
            rest = rest.slice(m[0].length);
          } else {
            return false;
          }
        }
        return true;
      },
      _matchesOne(p) {
        const chain = String(p || '').trim().split(/\s+/).filter(Boolean);
        if (!chain.length) return false;
        if (!this._matchesSimple(chain[chain.length - 1])) return false;
        let cur = this.parentElement;
        for (let i = chain.length - 2; i >= 0; i -= 1) {
          let found = false;
          while (cur) {
            if (cur._matchesSimple && cur._matchesSimple(chain[i])) {
              found = true;
              cur = cur.parentElement;
              break;
            }
            cur = cur.parentElement;
          }
          if (!found) return false;
        }
        return true;
      },
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).some((p) => this._matchesOne(p));
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of (n.children || [])) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }

  function notifyMutation(target, type, attributeName = null, addedNodes = [], removedNodes = []) {
    for (const obs of [...nodeCallbacks]) {
      if (obs.disconnected || !obs.target) continue;
      if (type === 'attributes') {
        if (!obs.options?.attributes) continue;
        if (Array.isArray(obs.options.attributeFilter) && !obs.options.attributeFilter.includes(attributeName)) continue;
      } else if (type === 'childList') {
        if (!obs.options?.childList) continue;
      }
      const directMatch = obs.target === target;
      const subtreeMatch = Boolean(obs.options?.subtree && obs.target.contains?.(target));
      if (!directMatch && !subtreeMatch) continue;
      obs.invocations += 1;
      obs.cb([{ type, target, attributeName, addedNodes, removedNodes }]);
    }
  }

  class TrackingMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
      this.disconnected = false;
      this.invocations = 0;
    }
    observe(target, options = {}) {
      this.target = target;
      this.options = { ...options };
      this.disconnected = false;
      if (!nodeCallbacks.includes(this)) nodeCallbacks.push(this);
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    head,
    body,
    documentElement: body,
    hidden: false,
    activeElement: body,
    createElement(tag) {
      const el = makeEl(tag);
      if (String(tag).toLowerCase() === 'dialog') {
        el.open = false;
        el.showModal = () => {
          el.open = true;
          el.setAttribute('open', '');
        };
        el.close = () => {
          if (!el.open) return;
          el.open = false;
          el.removeAttribute('open');
          el.dispatchEvent({ type: 'close' });
        };
      }
      return el;
    },
    getElementById(id) { return body.querySelector(`#${id}`) || head.querySelector(`#${id}`); },
    querySelector(sel) { return body.querySelector(sel); },
    querySelectorAll(sel) { return body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (arr) {
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      }
    }
  };
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    location: { pathname: '/', search: '' },
    MutationObserver: TrackingMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (arr) {
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      }
    },
    ...winOverrides
  };
  return { doc, win, makeEl, observers: nodeCallbacks };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

test('R22-10A: acInp Chinese IME composition guards Enter and Escape across local and document keydown', (t) => {
  const { doc } = createCompactMockDom();
  const ov = doc.createElement('div');
  ov.setAttribute('data-testid', 'overview-panel');
  const scroll = doc.createElement('div');
  scroll.className = 'overflow-y-auto';
  ov.appendChild(scroll);
  doc.body.appendChild(ov);

  const savedCalls = [];
  const ctrl = compactMod.createCompactRightPaneController({
    document: doc,
    onSaveAutoCompact: (payload) => savedCalls.push(payload)
  });
  t.after(() => ctrl.dispose());

  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    latest: { actual: 200000, budget: 1000000, model: 'Gemini 4 Neon' }
  });
  ctxModel.controls = {
    autoCompact: { enabled: true, threshold: 80, busy: false },
    manualCompact: { busy: false, available: true, feedbackText: '' },
    contextLength: {
      scope: 'per_model',
      targetLabel: 'Gemini 4 Neon',
      activeMode: 'fixed',
      activeLimit: 1000000,
      modelMaxTokens: 1000000,
      summaryBadge: '1M',
      baseStatusBadge: 'ok',
      baseStatusTone: 'ok',
      needsRestart: false,
      hostSupportsRestart: true,
      applyDisabled: false,
      canRestore: false,
      busy: false,
      feedbackText: ''
    }
  };
  const quotaModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: null
  });
  ctrl.render(ctxModel, quotaModel, { force: true });

  const trigger = doc.querySelector('[data-testid="ag-compact-autocompact-trigger"]');
  assert.ok(trigger);
  trigger.click();
  const customOpen = doc.querySelector('[data-testid="ag-compact-autocompact-custom-open"]');
  assert.ok(customOpen);
  customOpen.click();

  const acInp = doc.querySelector('[data-testid="ag-compact-autocompact-input"]');
  assert.ok(acInp);
  acInp.focus();
  acInp.value = '75wan';
  acInp.dispatchEvent({ type: 'input' });

  acInp.dispatchEvent({ type: 'compositionstart' });
  acInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 229 });
  acInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  acInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(savedCalls.length, 0);
  assert.equal(doc.querySelector('[data-testid="ag-compact-autocompact-input"]'), acInp);

  acInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 229 });
  acInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  acInp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 229, target: acInp });
  doc.dispatchEvent({ type: 'keydown', key: 'Process', keyCode: 229, target: acInp });
  assert.equal(savedCalls.length, 0);
  assert.equal(doc.querySelector('[data-testid="ag-compact-autocompact-input"]'), acInp);

  acInp.value = '75万';
  acInp.dispatchEvent({ type: 'compositionend' });
  acInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(savedCalls.length, 1);
  assert.equal(savedCalls[0].enabled, true);
  assert.equal(savedCalls[0].threshold, 75);

  const trigger2 = doc.querySelector('[data-testid="ag-compact-autocompact-trigger"]');
  trigger2.click();
  doc.querySelector('[data-testid="ag-compact-autocompact-custom-open"]').click();
  const acInp2 = doc.querySelector('[data-testid="ag-compact-autocompact-input"]');
  assert.ok(acInp2);
  acInp2.focus();
  acInp2.dispatchEvent({ type: 'compositionstart' });
  acInp2.blur();
  acInp2.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(doc.querySelector('[data-testid="ag-compact-autocompact-input"]'), null);
});

test('R22-10B: findOverviewToggleButton prefers focused or rightmost split pane in Antigravity 2.43.1 and migrates mode toggle', (t) => {
  const { doc, win } = createCompactMockDom();
  const splitShell = doc.createElement('div');
  splitShell.className = 'split-shell';

  const makePane = (paneId, leftPx) => {
    const pane = doc.createElement('div');
    pane.setAttribute('data-pane-id', paneId);
    const bar = doc.createElement('div');
    bar.setAttribute('data-testid', 'pane-titlebar-toolbar');
    const toggleBtn = doc.createElement('button');
    toggleBtn.setAttribute('data-testid', 'toggle-overview-panel');
    toggleBtn.setAttribute('aria-label', 'Toggle Overview Panel');
    toggleBtn._rect = { left: leftPx, top: 10, right: leftPx + 28, bottom: 34, width: 28, height: 24 };
    bar.appendChild(toggleBtn);
    const editor = doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    pane.appendChild(bar);
    pane.appendChild(editor);
    return { pane, bar, toggleBtn, editor };
  };

  const left = makePane('conv-left-1111', 620);
  const right = makePane('conv-right-2222', 1280);
  splitShell.appendChild(left.pane);
  splitShell.appendChild(right.pane);
  doc.body.appendChild(splitShell);

  assert.equal(compactMod.findOverviewToggleButton(doc), right.toggleBtn);

  left.pane.setAttribute('data-focused', 'true');
  assert.equal(compactMod.findOverviewToggleButton(doc), left.toggleBtn);

  left.pane.removeAttribute('data-focused');
  right.pane.setAttribute('data-focused', 'true');
  assert.equal(compactMod.findOverviewToggleButton(doc), right.toggleBtn);

  right.pane.removeAttribute('data-focused');
  win.location = { pathname: '/c/conv-left-1111+conv-right-2222', search: '?focused=conv-left-1111' };
  assert.equal(compactMod.findOverviewToggleButton(doc), left.toggleBtn);

  win.location = { pathname: '/c/conv-left-1111+conv-right-2222', search: '?focused=conv-right-2222' };
  assert.equal(compactMod.findOverviewToggleButton(doc), right.toggleBtn);

  left.pane.removeAttribute('data-pane-id');
  right.pane.removeAttribute('data-pane-id');
  win.location = { pathname: '/c/slot-a+slot-b', search: '?focused=slot-a' };
  assert.equal(compactMod.findOverviewToggleButton(doc), left.toggleBtn);
  win.location = { pathname: '/c/slot-a+slot-b', search: '?focused=slot-b' };
  assert.equal(compactMod.findOverviewToggleButton(doc), right.toggleBtn);

  right.toggleBtn.hidden = true;
  assert.equal(compactMod.findOverviewToggleButton(doc), left.toggleBtn);
  right.toggleBtn.hidden = false;

  const toggleCtrl = compactMod.createOverviewModeToggleController({ document: doc });
  t.after(() => toggleCtrl.dispose());

  left.pane.setAttribute('data-focused', 'true');
  win.location = { pathname: '/c/slot-a+slot-b', search: '' };
  toggleCtrl.sync({ displayMode: 'compact', lang: 'zh-CN', theme: 'dark' });
  const mountedBtn1 = doc.querySelector('[data-testid="ag-overview-mode-toggle"]');
  assert.ok(mountedBtn1);
  assert.equal(mountedBtn1.parentElement, left.bar);
  assert.equal(mountedBtn1.nextSibling, left.toggleBtn);

  left.pane.removeAttribute('data-focused');
  right.pane.setAttribute('data-focused', 'true');
  toggleCtrl.sync({ displayMode: 'compact', lang: 'zh-CN', theme: 'dark' });
  const mountedBtn2 = doc.querySelector('[data-testid="ag-overview-mode-toggle"]');
  assert.equal(mountedBtn2, mountedBtn1);
  assert.equal(mountedBtn2.parentElement, right.bar);
  assert.equal(mountedBtn2.nextSibling, right.toggleBtn);
  assert.equal(doc.querySelectorAll('[data-testid="ag-overview-mode-toggle"]').length, 1);
});

test('R22-11A: attachBannerLayoutObservers scopes subtree attribute observer to own split pane and ignores 120Hz sibling pane streaming', (t) => {
  const scopeLeft = '11111111-1111-4111-8111-111111111111';
  const scopeRight = '22222222-2222-4222-8222-222222222222';
  const { doc, win, makeEl, observers } = createDraftsMiniDom({
    location: { pathname: `/c/${scopeLeft}+${scopeRight}`, search: `?focused=${scopeLeft}` }
  });
  const storage = createMemoryStorage();
  const fakeNow = 1799400000000;
  storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [scopeLeft]: { text: 'Left pane unsent draft', updatedAt: fakeNow - 2000 }
  }));

  const splitRoot = makeEl('div', { class: 'split-root' });
  const paneLeft = makeEl('div', { 'data-pane-id': scopeLeft });
  const convLeft = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': scopeLeft });
  const compLeft = makeEl('div', { class: 'surface-composer' });
  const edLeft = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compLeft.appendChild(edLeft);
  paneLeft.appendChild(convLeft);
  paneLeft.appendChild(compLeft);

  const paneRight = makeEl('div', { 'data-pane-id': scopeRight });
  const convRight = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': scopeRight });
  const streamNodeRight = makeEl('div', { 'data-testid': 'agent-response' });
  convRight.appendChild(streamNodeRight);
  const compRight = makeEl('div', { class: 'surface-composer' });
  const edRight = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compRight.appendChild(edRight);
  paneRight.appendChild(convRight);
  paneRight.appendChild(compRight);

  splitRoot.appendChild(paneLeft);
  splitRoot.appendChild(paneRight);
  doc.body.appendChild(splitRoot);
  doc.activeElement = edLeft;

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    enableScopePoll: false,
    now: () => fakeNow
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  assert.equal(ctrl.getStatus().bannerVisible, true);

  const layoutAttrObservers = observers.filter(
    (o) => !o.disconnected && o.options?.attributes && Array.isArray(o.options?.attributeFilter) && o.options.attributeFilter.includes('style')
  );
  assert.equal(layoutAttrObservers.length, 1);
  assert.equal(layoutAttrObservers[0].target, paneLeft);
  assert.notEqual(layoutAttrObservers[0].target, doc.body);
  assert.notEqual(layoutAttrObservers[0].target, splitRoot);

  const allActiveAttrObservers = observers.filter((o) => !o.disconnected && o.options?.attributes);
  for (const ao of allActiveAttrObservers) {
    assert.notEqual(ao.target, doc.body);
    assert.notEqual(ao.target, splitRoot);
    assert.equal(paneLeft.contains(ao.target), true);
  }

  const activeBodyObservers = observers.filter((o) => !o.disconnected && o.target === doc.body);
  for (const bo of activeBodyObservers) {
    assert.notEqual(bo.options?.subtree, true);
    assert.notEqual(bo.options?.attributes, true);
  }

  for (const o of observers) o.invocations = 0;

  for (let frame = 0; frame < 120; frame += 1) {
    streamNodeRight.setAttribute('style', `opacity:${(frame % 10) / 10}`);
    streamNodeRight.setAttribute('class', `stream-frame-${frame}`);
    const tok = makeEl('span', { class: 'stream-chunk' });
    streamNodeRight.appendChild(tok);
  }

  assert.equal(layoutAttrObservers[0].invocations, 0);
  for (const ao of allActiveAttrObservers) {
    assert.equal(ao.invocations, 0);
  }
  for (const bo of activeBodyObservers) {
    assert.equal(bo.invocations, 0);
  }

  const localOverlay = makeEl('div', { class: 'ag-cm-turn-footer' });
  paneLeft.appendChild(localOverlay);
  assert.ok(layoutAttrObservers[0].invocations >= 1);

  ctrl.dispose();
  assert.equal(observers.filter((o) => !o.disconnected).length, 0);
});

test('R22-11A-fallback: attachBannerLayoutObservers scopes to conversation-view or agy-home without data-pane-id', (t) => {
  const scopeConv = '55555555-5555-4555-8555-555555555555';
  const { doc, win, makeEl, observers } = createDraftsMiniDom({
    location: { pathname: `/c/${scopeConv}`, search: '' }
  });
  const storage = createMemoryStorage();
  const fakeNow = 1799420000000;
  storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [scopeConv]: { text: 'Single conversation draft', updatedAt: fakeNow - 2000 },
    'draft:new:proj-demo': { text: 'Home pane draft', updatedAt: fakeNow - 2000 }
  }));

  const convView = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': scopeConv });
  const comp = makeEl('div', { class: 'surface-composer' });
  const ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  comp.appendChild(ed);
  convView.appendChild(comp);
  doc.body.appendChild(convView);
  doc.activeElement = ed;

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    enableScopePoll: false,
    now: () => fakeNow
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  assert.equal(ctrl.getStatus().bannerVisible, true);
  const convLayoutObs = observers.filter(
    (o) => !o.disconnected && o.options?.attributes && Array.isArray(o.options?.attributeFilter) && o.options.attributeFilter.includes('style')
  );
  assert.equal(convLayoutObs.length, 1);
  assert.equal(convLayoutObs[0].target, convView);

  convView.remove();
  const home = makeEl('div', { class: 'agy-home' });
  const compHome = makeEl('div', { class: 'surface-composer' });
  const edHome = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compHome.appendChild(edHome);
  home.appendChild(compHome);
  doc.body.appendChild(home);
  doc.activeElement = edHome;
  win.location = { pathname: '/', search: '?project=proj-demo' };
  ctrl.syncScope({ editorEl: edHome });

  assert.equal(ctrl.getStatus().bannerVisible, true);
  const homeLayoutObs = observers.filter(
    (o) => !o.disconnected && o.options?.attributes && Array.isArray(o.options?.attributeFilter) && o.options.attributeFilter.includes('style')
  );
  assert.equal(homeLayoutObs.length, 1);
  assert.equal(homeLayoutObs[0].target, home);
});

test('R22-11B: hideRecoveryBanner safely closes open dialog before removing Shadow DOM host and isCurrentBanner verifies focusedSlot', (t) => {
  const scopeA = '33333333-3333-4333-8333-333333333333';
  const scopeB = '44444444-4444-4444-8444-444444444444';
  const { doc, win, makeEl } = createDraftsMiniDom({
    location: { pathname: `/c/${scopeA}+${scopeB}`, search: `?focused=${scopeA}` }
  });
  const storage = createMemoryStorage();
  const fakeNow = 1799410000000;
  storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [scopeA]: {
      text: 'Draft with attachment in pane A',
      updatedAt: fakeNow - 3000,
      files: [{ id: 'a'.repeat(32), name: 'spec.png', size: 2048, type: 'image/png' }]
    }
  }));

  const splitRoot = makeEl('div', { class: 'split-root' });
  const paneA = makeEl('div', { 'data-pane-id': scopeA });
  const compA = makeEl('div', { class: 'surface-composer' });
  const edA = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compA.appendChild(edA);
  paneA.appendChild(compA);

  const paneB = makeEl('div', { 'data-pane-id': scopeB });
  const compB = makeEl('div', { class: 'surface-composer' });
  const edB = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compB.appendChild(edB);
  paneB.appendChild(compB);

  splitRoot.appendChild(paneA);
  splitRoot.appendChild(paneB);
  doc.body.appendChild(splitRoot);
  doc.activeElement = edA;

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    policy: { includeAttachments: true, maxMiB: 256 },
    enableScopePoll: false,
    now: () => fakeNow
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  assert.equal(ctrl.getStatus().bannerVisible, true);
  const host1 = ctrl.getBannerHost();
  assert.ok(host1 && host1.shadowRoot);

  const restoreBtn1 = host1.shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  assert.ok(restoreBtn1);
  restoreBtn1.click();

  const dlg = host1.shadowRoot.querySelector('dialog');
  assert.ok(dlg);
  assert.equal(dlg.open, true);

  const order = [];
  const origClose = dlg.close.bind(dlg);
  dlg.close = () => {
    order.push('dialog.close');
    origClose();
  };
  const origRemove = host1.remove.bind(host1);
  host1.remove = () => {
    order.push('host.remove');
    origRemove();
  };

  doc.activeElement = doc.body;
  win.location = { pathname: `/c/${scopeA}+${scopeB}`, search: `?focused=${scopeB}` };
  const previewBtn1 = host1.shadowRoot.querySelector('[data-testid="ag-composer-draft-preview"]');
  assert.ok(previewBtn1);
  previewBtn1.click();

  assert.equal(ctrl.getStatus().bannerVisible, false);
  assert.equal(dlg.open, false);
  assert.deepEqual(order, ['dialog.close', 'host.remove']);
  assert.equal(edA.textContent, '');
  assert.equal(edB.textContent, '');
});
