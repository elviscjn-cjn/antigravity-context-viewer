'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSidebarAccountController, LANGUAGE_WHEEL_ITEMS } = require('../src/renderer/sidebar-account.js');

function createMockEnvironment() {
  const winListeners = new Map();
  const docListeners = new Map();

  function parseMarkupInto(parent, html, ownerDoc) {
    const src = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'ellipse', 'line', 'polygon', 'polyline']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt.trim()) {
          const cur = stack[stack.length - 1];
          if (cur && cur._children.length === 0) cur._textContent += txt;
        }
        continue;
      }
      const isClosing = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClosing = m[4] === '/' || voidTags.has(tag);
      if (isClosing) {
        while (stack.length > 1) {
          const top = stack.pop();
          if (String(top.tagName || '').toLowerCase() === tag) break;
        }
        continue;
      }
      const el = ownerDoc.createElement(tag);
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const name = am[1];
        const val = am[2] ?? am[3] ?? am[4] ?? '';
        el.setAttribute(name, val);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) stack.push(el);
    }
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    let rest = s;
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (String(el.tagName || '').toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest[0] === '#') {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = rest.match(/^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
        if (!m) return false;
        const attrName = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        if (expected === undefined) {
          if (attrName === 'hidden') {
            if (!el.hidden) return false;
          } else if (attrName === 'disabled') {
            if (!el.disabled && !el.hasAttribute('disabled')) return false;
          } else if (!el.hasAttribute(attrName)) {
            return false;
          }
        } else if (el.getAttribute(attrName) !== expected) {
          return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const end = rest.indexOf(')');
        if (end < 0) return false;
        const inner = rest.slice(5, end);
        if (matchSingleSelector(el, inner)) return false;
        rest = rest.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesSelectorList(el, selector) {
    if (!selector) return false;
    for (const part of String(selector).split(',')) {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingleSelector(el, tokens[0])) return true;
      } else if (tokens.length > 1) {
        if (!matchSingleSelector(el, tokens[tokens.length - 1])) continue;
        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingleSelector(cur, tokens[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class MockClassList {
    constructor(node) {
      this._node = node;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncToNode() {
      this._node._className = Array.from(this._set).join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._syncToNode();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._syncToNode();
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._syncToNode();
      return next;
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class MockElement {
    constructor(tagName, ownerDoc, nodeType = 1) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = ownerDoc;
      this._attrs = new Map();
      this._listeners = new Map();
      this._children = [];
      this._textContent = '';
      this._className = '';
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this._tabIndexExplicit = null;
      this.scrollTop = 0;
      this.offsetWidth = 244;
      this.offsetHeight = 220;
      this.offsetTop = 0;
      this.offsetLeft = 0;
      this.clientHeight = 220;
      this.clientWidth = 244;
      this._rect = { left: 16, top: 600, right: 260, bottom: 636, width: 244, height: 36 };
      this.classList = new MockClassList(this);
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.shadowRoot = null;
      this.host = null;
      this.activeElement = null;
      this.pointerCaptures = [];
      this.releasedPointerCaptures = [];
    }

    get tabIndex() {
      if (this._tabIndexExplicit !== null) return this._tabIndexExplicit;
      if (this._attrs.has('tabindex')) {
        const parsed = Number(this._attrs.get('tabindex'));
        return Number.isFinite(parsed) ? parsed : -1;
      }
      const tag = this.tagName.toLowerCase();
      if (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea' || (tag === 'a' && this._attrs.has('href'))) {
        return 0;
      }
      return -1;
    }
    set tabIndex(v) {
      const n = Number(v);
      this._tabIndexExplicit = Number.isFinite(n) ? n : -1;
      this._attrs.set('tabindex', String(this._tabIndexExplicit));
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
        cur = cur.parentElement || cur.host;
      }
      return false;
    }

    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }

    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v); }

    get dir() { return this._attrs.get('dir') || ''; }
    set dir(v) { this.setAttribute('dir', v); }

    get lang() { return this._attrs.get('lang') || ''; }
    set lang(v) { this.setAttribute('lang', v); }

    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    }

    get children() { return this._children.filter((c) => c.nodeType === 1); }
    get childNodes() { return this._children; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this._children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const ch = this.parentElement.children;
      const idx = ch.indexOf(this);
      return idx >= 0 ? (ch[idx + 1] || null) : null;
    }

    get textContent() {
      if (this._children.length === 0) return this._textContent;
      return this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      this._textContent = String(v ?? '');
    }

    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      parseMarkupInto(this, this._innerHTML, this.ownerDocument);
    }

    setAttribute(name, val) {
      const k = String(name);
      const s = String(val);
      this._attrs.set(k, s);
      if (k === 'class') this.className = s;
      if (k === 'hidden') this.hidden = true;
      if (k === 'disabled') this.disabled = true;
      if (k === 'tabindex') {
        const parsed = Number(s);
        this._tabIndexExplicit = Number.isFinite(parsed) ? parsed : -1;
      }
    }
    getAttribute(name) {
      const k = String(name);
      if (k === 'hidden') return this.hidden ? '' : null;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(name) {
      const k = String(name);
      if (k === 'hidden') return Boolean(this.hidden);
      return this._attrs.has(k);
    }
    removeAttribute(name) {
      const k = String(name);
      this._attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
      if (k === 'tabindex') this._tabIndexExplicit = null;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this._children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = ref ? this._children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx >= 0) this._children.splice(idx, 0, child);
      else this._children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this._children.indexOf(child);
      if (idx >= 0) {
        this._children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      return matchesSelectorList(this, sel);
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getElementById(id) {
      const target = String(id || '');
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.id === target) return ch;
          const found = walk(ch);
          if (found) return found;
        }
        return null;
      };
      return walk(this);
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    setPointerCapture(pid) {
      this.pointerCaptures.push(pid);
    }
    releasePointerCapture(pid) {
      this.releasedPointerCaptures.push(pid);
    }
    focus() {
      const root = this.getRootNode();
      if (root && root.nodeType === 11) {
        root.activeElement = this;
      }
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus', target: this, bubbles: false });
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, bubbles: true });
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = {
        bubbles: true,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      if (!eventObj.target) eventObj.target = this;
      const chain = [];
      let cur = this;
      while (cur) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      if (!eventObj.composedPath) {
        const root = this.getRootNode();
        const extra = root?.host ? [root, root.host] : [];
        eventObj.composedPath = () => chain.concat(extra);
      }
      for (const node of chain) {
        eventObj.currentTarget = node;
        const set = node._listeners.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(eventObj);
        }
        if (eventObj.propagationStopped || !eventObj.bubbles) break;
      }
      return !eventObj.defaultPrevented;
    }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = {
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      const set = winListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
      return !eventObj.defaultPrevented;
    },
    matchMedia() {
      return { matches: true };
    },
    getComputedStyle() {
      return {
        colorScheme: 'dark',
        backgroundColor: 'rgb(18, 18, 22)',
        color: 'rgb(240, 240, 245)',
        display: 'block',
        visibility: 'visible'
      };
    }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    createElement(tag) {
      return new MockElement(tag, doc, 1);
    },
    createElementNS(_ns, tag) {
      return new MockElement(tag, doc, 1);
    },
    getElementById(id) {
      return doc.documentElement.getElementById(id);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = {
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      const set = docListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
      return !eventObj.defaultPrevented;
    }
  };
  doc.documentElement = new MockElement('html', doc, 1);
  doc.body = new MockElement('body', doc, 1);
  doc.documentElement.appendChild(doc.body);

  const prevWindow = global.window;
  const prevDocument = global.document;
  const prevGetComputedStyle = global.getComputedStyle;
  global.window = win;
  global.document = doc;
  global.getComputedStyle = win.getComputedStyle;

  function restore() {
    global.window = prevWindow;
    global.document = prevDocument;
    global.getComputedStyle = prevGetComputedStyle;
  }

  return { win, doc, restore };
}

function mountSidebarFixture(env, overrides = {}) {
  const sidebar = env.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  sidebar._rect = { left: 0, top: 0, right: 240, bottom: 800, width: 240, height: 800 };
  const nativeSettings = env.doc.createElement('button');
  nativeSettings.setAttribute('data-testid', 'settings-button');
  nativeSettings._rect = { left: 12, top: 730, right: 228, bottom: 766, width: 216, height: 36 };
  sidebar.appendChild(nativeSettings);
  env.doc.body.appendChild(sidebar);

  const selectedLanguages = [];
  const switchedAccounts = [];
  let addAccountCalls = 0;

  const stateObj = overrides.state || {
    lang: 'zh-CN',
    accounts: [
      {
        accountId: 'acc-active',
        name: 'Primary User',
        email: 'primary@example.com',
        isActive: true,
        tierCode: 'PRO',
        planLabel: 'Google AI Pro',
        hasRefreshToken: true,
        quotaSnapshot: {
          pools: [{
            poolKey: 'gemini_main',
            title: 'Gemini Pro',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.82, countdownText: '3h 20m' },
              { windowKey: 'weekly', remainingFraction: 0.65, countdownText: '4d 10h' }
            ]
          }]
        }
      },
      {
        accountId: 'acc-reauth',
        name: 'Expired Backup',
        email: 'expired@example.com',
        isActive: false,
        authInvalid: true,
        hasRefreshToken: false,
        tierCode: 'FREE',
        planLabel: 'Free'
      },
      {
        accountId: 'acc-ready',
        name: 'Ready Backup',
        email: 'ready@example.com',
        isActive: false,
        authInvalid: false,
        hasRefreshToken: true,
        tierCode: 'ULTRA',
        planLabel: 'Google AI Ultra'
      }
    ],
    quotaView: {
      currentModel: { productLabel: 'Gemini 3.1 Pro', poolKey: 'gemini_main' },
      pools: [{
        poolKey: 'gemini_main',
        title: 'Gemini Pro',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.82, countdownText: '3h 20m' },
          { windowKey: 'weekly', remainingFraction: 0.65, countdownText: '4d 10h' }
        ]
      }]
    }
  };

  const ctrl = createSidebarAccountController({
    t: (k) => k,
    getState: () => stateObj,
    onSelectLanguage: (code) => {
      selectedLanguages.push(code);
      stateObj.lang = code;
    },
    onSwitchAccount: async (targetEmail) => {
      switchedAccounts.push(targetEmail);
      return { ok: true };
    },
    onAddAccount: async () => {
      addAccountCalls += 1;
      return { ok: true };
    },
    ...(overrides.callbacks || {})
  });

  assert.equal(ctrl.start({ watchDom: false }), true);
  return {
    ctrl,
    stateObj,
    selectedLanguages,
    switchedAccounts,
    getAddAccountCalls: () => addAccountCalls
  };
}

test('R5-01A: 3D 国旗滚轮拖拽在 lostpointercapture / window blur / buttons===0 后即时复位且不锁死外部点击关闭', async () => {
  const env = createMockEnvironment();
  try {
    const { ctrl, selectedLanguages } = mountSidebarFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    const outsideNode = env.doc.createElement('div');
    env.doc.body.appendChild(outsideNode);

    const openWheelAndStartDrag = (pointerId) => {
      ctrl.openMenu();
      const langAct = popSr.getElementById('ag-sa-act-language');
      langAct.click();
      const vp = popSr.getElementById('ag-sa-lw-viewport');
      assert.ok(vp);
      const firstItem = vp.querySelector('.sa-lw-item');
      assert.ok(firstItem);
      vp.dispatchEvent({
        type: 'pointerdown',
        button: 0,
        buttons: 1,
        pointerId,
        clientX: 120,
        clientY: 160,
        target: firstItem
      });
      assert.ok(vp.pointerCaptures.includes(pointerId));
      return vp;
    };

    const vp1 = openWheelAndStartDrag(11);
    vp1.dispatchEvent({ type: 'lostpointercapture', pointerId: 11 });
    await new Promise((r) => setTimeout(r, 290));
    env.doc.dispatchEvent({ type: 'click', target: outsideNode, composedPath: () => [outsideNode, env.doc.body] });
    assert.equal(ctrl.getStateForTest().menuOpen, false);
    assert.equal(selectedLanguages.length, 0);

    openWheelAndStartDrag(12);
    env.win.dispatchEvent({ type: 'blur' });
    await new Promise((r) => setTimeout(r, 290));
    env.doc.dispatchEvent({ type: 'click', target: outsideNode, composedPath: () => [outsideNode, env.doc.body] });
    assert.equal(ctrl.getStateForTest().menuOpen, false);
    assert.equal(selectedLanguages.length, 0);

    const vp3 = openWheelAndStartDrag(13);
    vp3.dispatchEvent({
      type: 'pointermove',
      pointerId: 13,
      buttons: 0,
      clientX: 120,
      clientY: 140
    });
    await new Promise((r) => setTimeout(r, 290));
    env.doc.dispatchEvent({ type: 'click', target: outsideNode, composedPath: () => [outsideNode, env.doc.body] });
    assert.equal(ctrl.getStateForTest().menuOpen, false);
    assert.equal(selectedLanguages.length, 0);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R5-01B: 滚轮 21 个语言子项统一 tabIndex=-1 且具唯一 id，视口 aria-activedescendant 实时同步且不污染 Tab 链', () => {
  const env = createMockEnvironment();
  try {
    const { ctrl } = mountSidebarFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    ctrl.openMenu();
    popSr.getElementById('ag-sa-act-language').click();

    const langView = popSr.getElementById('ag-sa-language-view');
    const searchEl = popSr.getElementById('ag-sa-lw-search');
    const vpEl = popSr.getElementById('ag-sa-lw-viewport');
    const pillEl = popSr.getElementById('ag-sa-lw-pill');
    const items = vpEl.querySelectorAll('.sa-lw-item');

    const expectedLangCount = Array.isArray(LANGUAGE_WHEEL_ITEMS) ? LANGUAGE_WHEEL_ITEMS.length : 32;
    assert.equal(items.length, expectedLangCount);
    const ids = new Set();
    for (const btn of items) {
      assert.equal(btn.tabIndex, -1);
      assert.equal(btn.getAttribute('tabindex'), '-1');
      assert.ok(btn.id && btn.id.startsWith('ag-sa-lw-opt-'));
      assert.equal(ids.has(btn.id), false);
      ids.add(btn.id);
    }

    const activeId0 = vpEl.getAttribute('aria-activedescendant');
    assert.ok(activeId0 && ids.has(activeId0));
    const activeNode0 = popSr.getElementById(activeId0);
    assert.equal(activeNode0.getAttribute('data-lang-code'), 'zh-CN');
    assert.equal(activeNode0.getAttribute('aria-selected'), 'true');

    vpEl.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    const activeId1 = vpEl.getAttribute('aria-activedescendant');
    assert.notEqual(activeId1, activeId0);
    assert.equal(popSr.getElementById(activeId1).getAttribute('aria-selected'), 'true');

    vpEl.dispatchEvent({ type: 'keydown', key: 'End' });
    const activeIdEnd = vpEl.getAttribute('aria-activedescendant');
    assert.equal(activeIdEnd, items[items.length - 1].id);

    vpEl.dispatchEvent({ type: 'keydown', key: 'Home' });
    assert.equal(vpEl.getAttribute('aria-activedescendant'), items[0].id);

    const tabbableInWheel = langView.querySelectorAll('button, input, [tabindex]').filter((el) => !el.hidden && !el.disabled && el.tabIndex >= 0);
    assert.equal(tabbableInWheel.some((el) => el.classList.contains('sa-lw-item')), false);
    const searchIdx = tabbableInWheel.indexOf(searchEl);
    const vpIdx = tabbableInWheel.indexOf(vpEl);
    const pillIdx = tabbableInWheel.indexOf(pillEl);
    assert.ok(searchIdx >= 0 && vpIdx > searchIdx && pillIdx === vpIdx + 1);

    searchEl.dispatchEvent({ type: 'input', target: { value: 'zzzz-no-such-lang' } });
    assert.equal(vpEl.getAttribute('aria-activedescendant'), null);

    searchEl.dispatchEvent({ type: 'input', target: { value: 'de' } });
    const filteredActiveId = vpEl.getAttribute('aria-activedescendant');
    assert.ok(filteredActiveId);
    assert.equal(popSr.getElementById(filteredActiveId).getAttribute('data-lang-code'), 'de');

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R5-02A: 账号行容器解除 menuitemradio 内嵌重授权控件违规，并列独立按钮行为与交互态样式齐全', async () => {
  const env = createMockEnvironment();
  try {
    const { ctrl, switchedAccounts, getAddAccountCalls } = mountSidebarFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    ctrl.openMenu();

    const rows = popSr.querySelectorAll('#ag-sa-list .sa-opt-row');
    const radioBtns = popSr.querySelectorAll('#ag-sa-list .sa-opt[role="menuitemradio"]');
    const reauthBtns = popSr.querySelectorAll('#ag-sa-list [data-sa-reauth-btn="true"]');

    assert.equal(rows.length, 3);
    assert.equal(radioBtns.length, 3);
    assert.equal(reauthBtns.length, 1);

    for (const radioBtn of radioBtns) {
      assert.equal(radioBtn.tagName, 'BUTTON');
      assert.equal(radioBtn.parentElement.classList.contains('sa-opt-row'), true);
      assert.equal(radioBtn.parentElement.getAttribute('role'), 'presentation');
      const nestedInteractive = radioBtn.querySelectorAll('button, a, input, [role="button"], [tabindex="0"]');
      assert.equal(nestedInteractive.length, 0);
    }

    const reauthBtn = reauthBtns[0];
    assert.equal(reauthBtn.tagName, 'BUTTON');
    assert.equal(reauthBtn.classList.contains('sa-opt-reauth-inline'), true);
    assert.equal(reauthBtn.parentElement.classList.contains('sa-opt-row'), true);
    assert.equal(reauthBtn.parentElement.classList.contains('has-reauth'), true);
    assert.equal(reauthBtn.closest('[role="menuitemradio"]'), null);

    reauthBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getAddAccountCalls(), 1);
    assert.equal(switchedAccounts.length, 0);

    const readyBtn = radioBtns.find((b) => b.getAttribute('data-account-email') === 'ready@example.com');
    assert.ok(readyBtn);
    readyBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(switchedAccounts, ['ready@example.com']);

    const styleEl = popSr.querySelector('style');
    const cssText = styleEl ? styleEl.textContent : '';
    assert.match(cssText, /\.sa-opt:hover\s*\{/);
    assert.match(cssText, /\.sa-opt:active\s*\{/);
    assert.match(cssText, /\.sa-opt:focus-visible\s*\{/);
    assert.match(cssText, /\.sa-opt-reauth-inline:hover\s*\{/);
    assert.match(cssText, /\.sa-opt-reauth-inline:active\s*\{/);
    assert.match(cssText, /\.sa-opt-reauth-inline:focus-visible\s*\{/);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R5-02B: 矮视口下 openMenu(anchorOverride) 对 pop.style.bottom 施加顶边防溢出钳制 (vh - bottom - ph >= 8)', () => {
  const env = createMockEnvironment();
  try {
    const { ctrl } = mountSidebarFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    const pop = popSr.getElementById('ag-sa-popover');
    const popHost = ctrl.getPopoverHostElement();

    env.win.innerWidth = 1024;
    env.win.innerHeight = 360;
    pop.offsetWidth = 260;
    pop.offsetHeight = 280;
    pop._rect = { left: 20, top: 0, right: 280, bottom: 280, width: 260, height: 280 };

    const anchorOverride = env.doc.createElement('button');
    anchorOverride._rect = { left: 24, top: 100, right: 200, bottom: 132, width: 176, height: 32 };

    assert.equal(ctrl.openMenu(anchorOverride), true);
    const bottom = parseFloat(pop.style.bottom);
    const ph = 280;
    const vh = env.win.innerHeight;
    assert.ok(Number.isFinite(bottom));
    assert.ok(vh - bottom - ph >= 8, `expected vh(${vh}) - bottom(${bottom}) - ph(${ph}) >= 8`);
    assert.ok(parseFloat(popHost.style.top) >= 8);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R5-02C: openQuotaCard 键盘触发打开时焦点移入首个可操作按钮，Escape 关闭并归还焦点', () => {
  const env = createMockEnvironment();
  try {
    const { ctrl } = mountSidebarFixture(env);
    const sr = ctrl.getShadowRoot();
    const quotaSr = ctrl.getQuotaPortalShadowRoot();
    const ringBtn = sr.getElementById('ag-sa-quota-ring');
    const quotaCard = quotaSr.getElementById('ag-sa-quota-card');
    const manageBtn = quotaSr.getElementById('ag-sa-quota-manage-btn');

    assert.equal(ringBtn.hidden, false);
    ringBtn.focus();
    ringBtn.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(ctrl.getStateForTest().quotaCardOpen, true);
    assert.equal(quotaSr.activeElement, manageBtn);

    manageBtn.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
    assert.equal(sr.activeElement, ringBtn);

    ringBtn.focus();
    ringBtn.dispatchEvent({ type: 'keydown', key: ' ' });
    assert.equal(ctrl.getStateForTest().quotaCardOpen, true);
    assert.equal(quotaSr.activeElement, manageBtn);

    quotaCard.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
    assert.equal(sr.activeElement, ringBtn);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});
