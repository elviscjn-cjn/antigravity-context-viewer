'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGSidebarRecent = require('../src/renderer/sidebar-recent.js');
const AGCodeBlockCollapse = require('../src/renderer/code-block-collapse.js');

function createTrackedSidebarEnv() {
  const counters = {
    querySelectorCalls: 0,
    closestCalls: 0,
    leafQuerySelectorCalls: 0,
    chatQuerySelectorCalls: 0,
    chatClosestCalls: 0,
    observerConnects: 0,
    observerDisconnects: 0,
    intervalsCreated: 0,
    intervalsCleared: 0,
    rafsScheduled: 0,
    rafsCancelled: 0
  };
  const winListeners = new Map();
  const docListeners = new Map();
  const activeIntervals = new Map();
  const activeRafs = new Map();
  let nextIntervalId = 1;
  let nextRafId = 1;
  let observerCallback = null;
  let observerObserved = false;

  class TrackedElement {
    constructor(tagName, ownerDocument, opts = {}) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this._textContent = '';
      this._innerHTML = '';
      this._isChatTracked = Boolean(opts.chatTracked);
      this._isLeafTracked = Boolean(opts.leafTracked);
      this.classList = {
        add: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(' ');
        },
        remove: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          this.className = Array.from(cur).join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentNode() { return this.parentElement; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this.children = [];
      this._innerHTML = String(v ?? '');
    }

    setAttribute(k, v) { this.attrs.set(String(k), String(v ?? '')); }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    hasAttribute(k) { return this.attrs.has(String(k)); }
    removeAttribute(k) { this.attrs.delete(String(k)); }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      if (!refNode) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(refNode);
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.children) old.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    addEventListener() {}
    removeEventListener() {}
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 240, bottom: 32, width: 240, height: 32 };
    }

    matches(selector) {
      return String(selector || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
        if (part.includes('>')) {
          const segs = part.split('>').map((s) => s.trim());
          if (segs.length === 2 && segs[1] === '*') {
            return Boolean(this.parentElement && this.parentElement.matches(segs[0]));
          }
        }
        const attrMatch = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (attrMatch) {
          const key = attrMatch[1];
          const val = attrMatch[2];
          if (val === undefined) return this.hasAttribute(key);
          return this.getAttribute(key) === val;
        }
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return this.classList.contains(part.slice(1));
        return this.tagName === part.toUpperCase();
      });
    }

    closest(selector) {
      counters.closestCalls += 1;
      if (this._isChatTracked) counters.chatClosestCalls += 1;
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelector(selector) {
      counters.querySelectorCalls += 1;
      if (this._isChatTracked) counters.chatQuerySelectorCalls += 1;
      if (this._isLeafTracked) counters.leafQuerySelectorCalls += 1;
      return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag, opts) { return new TrackedElement(tag, doc, opts); },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelector(sel) { return doc.documentElement ? doc.documentElement.querySelector(sel) : null; },
    querySelectorAll(sel) { return doc.documentElement ? doc.documentElement.querySelectorAll(sel) : []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };

  doc.documentElement = new TrackedElement('html', doc);
  doc.head = new TrackedElement('head', doc);
  doc.body = new TrackedElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      observerCallback = cb;
    }
    observe() {
      observerObserved = true;
      counters.observerConnects += 1;
    }
    disconnect() {
      observerObserved = false;
      counters.observerDisconnects += 1;
    }
  }

  const win = {
    document: doc,
    screenX: 120,
    screenY: 80,
    innerWidth: 1440,
    innerHeight: 900,
    location: { pathname: '/', href: 'http://localhost/' },
    MutationObserver: FakeMutationObserver,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    setTimeout,
    clearTimeout,
    setInterval(fn) {
      const id = nextIntervalId++;
      counters.intervalsCreated += 1;
      activeIntervals.set(id, fn);
      return id;
    },
    clearInterval(id) {
      if (activeIntervals.delete(id)) {
        counters.intervalsCleared += 1;
      }
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      counters.rafsScheduled += 1;
      activeRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      if (activeRafs.delete(id)) {
        counters.rafsCancelled += 1;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };
  doc.defaultView = win;

  function emitMutations(records) {
    if (observerObserved && typeof observerCallback === 'function') {
      observerCallback(records);
    }
  }

  function flushAllRafs() {
    const entries = Array.from(activeRafs.entries());
    activeRafs.clear();
    for (const [, fn] of entries) fn(Date.now());
  }

  return {
    doc,
    win,
    counters,
    winListeners,
    docListeners,
    activeIntervals,
    activeRafs,
    emitMutations,
    flushAllRafs,
    isObserverActive: () => observerObserved
  };
}

function createTrackedCodePreEnv() {
  const counters = {
    preChildrenReads: 0,
    codeChildrenReads: 0,
    spanChildrenReads: 0,
    querySelectorPreCalls: 0,
    querySelectorAllPreCalls: 0
  };
  const winListeners = new Map();
  const docListeners = new Map();
  const activeRafs = new Map();
  const cancelledRafIds = [];
  let nextRafId = 1;
  const observers = [];

  function makeElement(tagName, ownerDoc, roleTag) {
    const attrs = new Map();
    const rawChildren = [];
    const elListeners = new Map();
    let ownText = '';

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      className: '',
      type: '',
      style: {},
      parentNode: null,
      ownerDocument: ownerDoc,
      _rawChildren: rawChildren,
      get parentElement() { return this.parentNode; },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === ownerDoc.body || cur === ownerDoc.head) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      get children() {
        if (roleTag === 'pre') counters.preChildrenReads += 1;
        else if (roleTag === 'code') counters.codeChildrenReads += 1;
        else if (roleTag === 'span') counters.spanChildrenReads += 1;
        return rawChildren;
      },
      get childElementCount() {
        return rawChildren.length;
      },
      get textContent() {
        if (rawChildren.length === 0) return ownText;
        let out = '';
        for (let i = 0; i < rawChildren.length; i += 1) {
          out += rawChildren[i].textContent;
        }
        return out;
      },
      set textContent(v) {
        rawChildren.length = 0;
        ownText = String(v ?? '');
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode._rawChildren;
        const idx = siblings.indexOf(this);
        return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
      },
      get nextElementSibling() { return this.nextSibling; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') this.id = val;
        if (key === 'class') this.className = val;
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        rawChildren.push(ch);
        return ch;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = rawChildren.indexOf(refNode);
        newNode.parentNode = this;
        if (idx < 0) rawChildren.push(newNode);
        else rawChildren.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(ch) {
        const idx = rawChildren.indexOf(ch);
        if (idx >= 0) {
          rawChildren.splice(idx, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, []);
        elListeners.get(type).push(fn);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim());
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (p === '[data-ag-code-collapse-ignore="true"]' && cur.getAttribute('data-ag-code-collapse-ignore') === 'true') return cur;
          }
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        if (sel === 'pre') counters.querySelectorPreCalls += 1;
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        if (sel === 'pre' && (roleTag === 'pre' || roleTag === 'code')) {
          counters.querySelectorAllPreCalls += 1;
        }
        const out = [];
        const match = (node) => {
          if (sel === 'pre') return node.tagName === 'PRE';
          if (sel === 'code') return node.tagName === 'CODE';
          if (sel === '[data-testid="conversation-view"]') return node.getAttribute('data-testid') === 'conversation-view';
          if (sel === '.code-line') return String(node.className || '').split(/\s+/).includes('code-line');
          if (sel === '.line-content') return String(node.className || '').split(/\s+/).includes('line-content');
          if (sel === '.ag-cc-meta') return node.className === 'ag-cc-meta';
          if (sel === 'button[data-ag-cc-action="toggle"]') return node.tagName === 'BUTTON' && node.getAttribute('data-ag-cc-action') === 'toggle';
          if (sel === 'button[data-ag-cc-action="copy"]') return node.tagName === 'BUTTON' && node.getAttribute('data-ag-cc-action') === 'copy';
          return false;
        };
        const walk = (node) => {
          for (const ch of node._rawChildren) {
            if (match(ch)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    createElement(tag, roleTag) { return makeElement(tag, doc, roleTag); },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node._rawChildren) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };
  doc.head = makeElement('head', doc, 'head');
  doc.body = makeElement('body', doc, 'body');

  class FakeMO {
    constructor(cb) {
      this._cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
    emit(records) {
      if (this.active) this._cb(records);
    }
  }

  const win = {
    document: doc,
    screenX: 120,
    screenY: 80,
    location: { pathname: '/c/perf-r38', href: 'http://localhost/c/perf-r38' },
    MutationObserver: FakeMO,
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      activeRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      if (activeRafs.delete(id)) {
        cancelledRafIds.push(id);
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    counters,
    winListeners,
    docListeners,
    activeRafs,
    cancelledRafIds,
    observers
  };
}

test('R38-04: sidebar-recent domObserver performs O(1) chat-stream short-circuit with zero querySelector on 500 streamed spans while keeping top-level portal menu detection', () => {
  const env = createTrackedSidebarEnv();
  const { doc, win, counters } = env;

  const sidebar = doc.createElement('aside');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-r38-1');
  row1.textContent = 'Session One';
  sidebarList.appendChild(row1);
  sidebar.appendChild(sidebarList);
  doc.body.appendChild(sidebar);

  const convView = doc.createElement('main', { chatTracked: true });
  convView.setAttribute('data-testid', 'conversation-view');
  const chatPane = doc.createElement('div', { chatTracked: true });
  chatPane.setAttribute('data-testid', 'chat-pane');
  const msgList = doc.createElement('div', { chatTracked: true });
  msgList.setAttribute('data-testid', 'message-list');
  const mdBody = doc.createElement('div', { chatTracked: true });
  mdBody.className = 'markdown-body prose';
  const pre = doc.createElement('pre', { chatTracked: true });
  const code = doc.createElement('code', { chatTracked: true });
  pre.appendChild(code);
  mdBody.appendChild(pre);
  msgList.appendChild(mdBody);
  chatPane.appendChild(msgList);
  convView.appendChild(chatPane);
  doc.body.appendChild(convView);

  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(convView), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(chatPane), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(msgList), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(mdBody), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(pre), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(code), true);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(doc.body), false);
  assert.equal(AGSidebarRecent.isInsideChatStreamSubtree(sidebarList), false);

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    enabled: true,
    limit: 5,
    lang: 'zh-CN'
  });
  ctrl.start();

  counters.querySelectorCalls = 0;
  counters.closestCalls = 0;
  counters.chatQuerySelectorCalls = 0;
  counters.chatClosestCalls = 0;
  counters.leafQuerySelectorCalls = 0;

  const streamMutations = [];
  for (let i = 0; i < 500; i += 1) {
    const span = doc.createElement('span', { chatTracked: true });
    span.className = 'hljs-keyword';
    span.textContent = `tok_${i}`;
    code.appendChild(span);
    streamMutations.push({
      type: 'childList',
      target: code,
      addedNodes: [span],
      removedNodes: []
    });
  }
  env.emitMutations(streamMutations);

  assert.equal(counters.querySelectorCalls, 0, '500 streamed spans inside chat stream must trigger zero querySelector calls');
  assert.equal(counters.closestCalls, 0, '500 streamed spans inside chat stream must trigger zero closest calls');
  assert.equal(counters.chatQuerySelectorCalls, 0);
  assert.equal(counters.chatClosestCalls, 0);

  const leafOnBody = doc.createElement('span', { leafTracked: true });
  leafOnBody.textContent = 'toast';
  doc.body.appendChild(leafOnBody);
  env.emitMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [leafOnBody],
    removedNodes: []
  }]);
  assert.equal(counters.leafQuerySelectorCalls, 0, 'leaf element with childElementCount === 0 must skip internal querySelector');

  const portalWrap = doc.createElement('div');
  portalWrap.setAttribute('data-radix-popper-content-wrapper', '');
  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  const item1 = doc.createElement('div');
  item1.setAttribute('role', 'menuitem');
  item1.textContent = '\u5206\u7ec4\u4f9d\u636e';
  const item2 = doc.createElement('div');
  item2.setAttribute('role', 'menuitem');
  item2.textContent = '\u6700\u8fd1\u6d3b\u52a8';
  const item3 = doc.createElement('div');
  item3.setAttribute('role', 'menuitem');
  item3.textContent = '\u81ea\u52a8\u7f6e\u9876';
  menu.appendChild(item1);
  menu.appendChild(item2);
  menu.appendChild(item3);
  portalWrap.appendChild(menu);
  doc.body.appendChild(portalWrap);

  env.emitMutations([{
    type: 'childList',
    target: doc.body,
    addedNodes: [portalWrap],
    removedNodes: []
  }]);

  const injectedEntry = menu.querySelector(`[${AGSidebarRecent.MENU_ENTRY_ATTR}="true"]`);
  assert.ok(injectedEntry, 'top-level Radix portal customizer menu mounted on doc.body must still be detected immediately');

  ctrl.dispose();
});

test('R38-04: sidebar-recent honors -30000 minimize boundary while preserving left multi-4K monitor coordinates, and suspends/resumes cleanly on blur/focus', () => {
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: -32000, screenY: -32000 }), true);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: -30000, screenY: 0 }), true);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: 0, screenY: -30000 }), true);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: -29999, screenY: 0 }), false);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: -15360, screenY: -2160 }), false);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: -10000, screenY: 0 }), false);
  assert.equal(AGSidebarRecent.isWindowMinimizedOffscreen({ screenX: 0, screenY: 0 }), false);

  const env = createTrackedSidebarEnv();
  const { doc, win, counters, activeIntervals, activeRafs, winListeners } = env;

  win.screenX = -15360;
  win.screenY = -1080;

  const sidebar = doc.createElement('aside');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'sess-min-1');
  row.textContent = 'Left Monitor Session';
  sidebarList.appendChild(row);
  sidebar.appendChild(sidebarList);
  doc.body.appendChild(sidebar);

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    enabled: true,
    limit: 5,
    lang: 'zh-CN'
  });
  ctrl.start();

  assert.equal(env.isObserverActive(), true, 'left multi-4K monitor (-15360) must keep domObserver active');
  assert.equal(activeIntervals.size, 1, 'left multi-4K monitor (-15360) must keep 60s relative time interval active');
  assert.equal(winListeners.get('blur')?.size, 1, 'start() must bind window blur listener');
  assert.equal(winListeners.get('focus')?.size, 1, 'start() must bind window focus listener');

  win.dispatchEvent({ type: 'blur' });
  assert.equal(env.isObserverActive(), true, 'normal blur while visible on left monitor must not suspend observer');
  assert.equal(activeIntervals.size, 1, 'normal blur while visible on left monitor must not clear interval');

  win.screenX = -32000;
  win.screenY = -32000;
  win.dispatchEvent({ type: 'blur' });

  assert.equal(env.isObserverActive(), false, 'minimized blur (-32000) must immediately disconnect domObserver');
  assert.equal(activeIntervals.size, 0, 'minimized blur (-32000) must immediately clear 60s relative time interval');
  assert.equal(ctrl.getState().observerSuspended, true);
  assert.equal(ctrl.getState().relTimeTimerActive, false);
  assert.equal(ctrl.getState().pendingHiddenSync, true);

  const rafsBeforeRestore = counters.rafsScheduled;
  win.screenX = 120;
  win.screenY = 80;
  win.dispatchEvent({ type: 'focus' });

  assert.equal(env.isObserverActive(), true, 'focus after restore must resume domObserver');
  assert.equal(activeIntervals.size, 1, 'focus after restore must restart 60s relative time interval');
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  assert.equal(counters.rafsScheduled, rafsBeforeRestore + 1, 'restore focus must trigger single dirty-flag catch-up sync');
  assert.equal(activeRafs.size, 1);
  env.flushAllRafs();

  win.dispatchEvent({ type: 'focus' });
  assert.equal(counters.rafsScheduled, rafsBeforeRestore + 1, 'subsequent focus without dirty flag must not schedule redundant sync');

  ctrl.dispose();
  assert.equal(winListeners.get('blur')?.size || 0, 0, 'dispose() must symmetrically unbind blur listener');
  assert.equal(winListeners.get('focus')?.size || 0, 0, 'dispose() must symmetrically unbind focus listener');
  assert.equal(activeIntervals.size, 0);
});

test('R38-05: code-block-collapse inspects 1000 highlighted spans inside <pre><code> in single bounded pass with zero deep span walks and exact line count', () => {
  const env = createTrackedCodePreEnv();
  const { doc, win, counters } = env;

  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  const pre = doc.createElement('pre', 'pre');
  const code = doc.createElement('code', 'code');
  code.className = 'language-ts hljs';
  const expectedLineCount = 40;
  for (let i = 0; i < 1000; i += 1) {
    const sp = doc.createElement('span', 'span');
    sp.className = i % 3 === 0 ? 'hljs-keyword' : (i % 3 === 1 ? 'hljs-title' : 'hljs-string');
    const isLineEnd = (i + 1) % 25 === 0 && ((i + 1) / 25) < expectedLineCount;
    sp.textContent = isLineEnd ? `tok${i};\n` : `tok${i} `;
    code.appendChild(sp);
  }
  pre.appendChild(code);
  conv.appendChild(pre);

  const expectedFromFastCount = AGCodeBlockCollapse.countNewlinesFast(code.textContent);
  assert.equal(expectedFromFastCount, expectedLineCount);

  counters.preChildrenReads = 0;
  counters.codeChildrenReads = 0;
  counters.spanChildrenReads = 0;
  counters.querySelectorPreCalls = 0;
  counters.querySelectorAllPreCalls = 0;

  const info = AGCodeBlockCollapse.inspectPreStructureOnce(pre);
  assert.equal(info.codeEl, code);
  assert.equal(info.hasNestedPre, false);
  assert.equal(info.ownBlocks.length, 0);
  assert.equal(info.lineNodes.length, 0);
  assert.equal(AGCodeBlockCollapse.countCodeLines(pre, info), expectedLineCount);
  assert.equal(counters.spanChildrenReads, 0, 'inspectPreStructureOnce must not descend into 1000 highlight spans');
  assert.equal(counters.querySelectorPreCalls, 0, 'must not call querySelector("pre") on flat highlighted <code>');
  assert.equal(counters.querySelectorAllPreCalls, 0, 'must not call querySelectorAll("pre") on flat highlighted <code>');

  const ctrl = AGCodeBlockCollapse.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });

  counters.preChildrenReads = 0;
  counters.codeChildrenReads = 0;
  counters.spanChildrenReads = 0;
  counters.querySelectorPreCalls = 0;
  counters.querySelectorAllPreCalls = 0;

  ctrl.scanOnce();
  ctrl.scanOnce();

  assert.equal(counters.spanChildrenReads, 0, 'two scanOnce passes on 1000-span <pre><code> must perform zero deep span walks');
  assert.equal(counters.querySelectorPreCalls, 0, 'two scanOnce passes must perform zero querySelector("pre") calls');
  assert.equal(counters.querySelectorAllPreCalls, 0, 'two scanOnce passes must perform zero querySelectorAll("pre") calls');
  assert.ok(counters.codeChildrenReads <= 4, `code.children reads must stay O(1), got ${counters.codeChildrenReads}`);
  assert.equal(pre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(pre.getAttribute('data-ag-code-lines'), String(expectedLineCount));
  assert.equal(AGCodeBlockCollapse.extractCodeText(pre), code.textContent);

  const spanLinesPre = doc.createElement('pre', 'pre');
  const spanLinesCode = doc.createElement('code', 'code');
  for (let i = 0; i < 18; i += 1) {
    const ln = doc.createElement('span', 'span');
    ln.className = 'code-line';
    ln.textContent = `line ${i + 1}`;
    spanLinesCode.appendChild(ln);
  }
  spanLinesPre.appendChild(spanLinesCode);
  conv.appendChild(spanLinesPre);
  assert.equal(AGCodeBlockCollapse.countCodeLines(spanLinesPre), 18, '<span class="code-line"> structure must still be counted accurately');

  const nestedOuterPre = doc.createElement('pre', 'pre');
  const nestedCode = doc.createElement('code', 'code');
  const nestedInnerPre = doc.createElement('pre', 'pre');
  nestedInnerPre.textContent = 'inner\npre';
  nestedCode.appendChild(doc.createElement('span', 'span'));
  nestedCode.appendChild(nestedInnerPre);
  nestedOuterPre.appendChild(nestedCode);
  conv.appendChild(nestedOuterPre);
  assert.equal(AGCodeBlockCollapse.hasNestedPre(nestedOuterPre), true, 'nested <pre> inside <code> must still be detected');

  ctrl.dispose();
});

test('R38-05: code-block-collapse cancels in-flight scanTimer, scanRafId, and sliceRafId immediately on screenX = -32000 blur and unbinds symmetrically on dispose', async () => {
  const env = createTrackedCodePreEnv();
  const { doc, win, winListeners, activeRafs, cancelledRafIds, observers } = env;

  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  for (let i = 0; i < 30; i += 1) {
    const pre = doc.createElement('pre', 'pre');
    const code = doc.createElement('code', 'code');
    code.textContent = Array.from({ length: 16 }, (_, n) => `row_${i}_${n}`).join('\n');
    pre.appendChild(code);
    conv.appendChild(pre);
  }

  const ctrl = AGCodeBlockCollapse.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });

  ctrl.start();

  assert.equal(winListeners.get('focus')?.size, 1, 'start() must bind window focus listener');
  assert.equal(winListeners.get('blur')?.size, 1, 'start() must bind window blur listener');
  assert.equal(ctrl.getStats().sliceRafActive, true, 'initial >24 pre blocks must schedule sliceRafId');
  assert.equal(activeRafs.size, 1);

  win.screenX = -32000;
  win.screenY = -32000;
  win.dispatchEvent({ type: 'blur' });

  assert.equal(ctrl.getStats().sliceRafActive, false, 'minimized blur must cancel in-flight sliceRafId immediately');
  assert.equal(ctrl.getStats().scanTimerActive, false);
  assert.equal(ctrl.getStats().scanRafActive, false);
  assert.equal(activeRafs.size, 0, 'all scheduled rAF callbacks must be cancelled on minimized blur');
  assert.equal(cancelledRafIds.length, 1);
  assert.equal(ctrl.getStats().pendingHiddenSync, true);

  win.screenX = 120;
  win.screenY = 80;
  win.dispatchEvent({ type: 'focus' });

  assert.equal(ctrl.getStats().scanTimerActive, true, 'focus after restore must schedule scanTimer');

  win.screenX = -32000;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getStats().scanTimerActive, false, 'minimized blur must cancel in-flight scanTimer immediately');
  assert.equal(ctrl.getStats().pendingHiddenSync, true);

  win.screenX = 120;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getStats().scanTimerActive, true);

  await new Promise((r) => setTimeout(r, 230));
  assert.equal(ctrl.getStats().scanTimerActive, false);
  assert.equal(ctrl.getStats().scanRafActive, true, 'scanTimer expiry must advance into scanRafId');

  win.screenX = -32000;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getStats().scanRafActive, false, 'minimized blur must cancel in-flight scanRafId immediately');
  assert.equal(activeRafs.size, 0);

  win.screenX = -15360;
  win.screenY = -1080;
  const extraPre = doc.createElement('pre', 'pre');
  const extraCode = doc.createElement('code', 'code');
  extraCode.textContent = Array.from({ length: 15 }, (_, n) => `extra_${n}`).join('\n');
  extraPre.appendChild(extraCode);
  conv.appendChild(extraPre);
  observers[0]?.emit([{ type: 'childList', target: conv, addedNodes: [extraPre], removedNodes: [] }]);
  assert.equal(ctrl.getStats().scanTimerActive, true, 'left multi-4K monitor (-15360) must remain visible and schedule scan');
  win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getStats().scanTimerActive, true, 'non-minimized blur on left multi-4K monitor must keep active scanTimer');

  ctrl.dispose();
  assert.equal(winListeners.get('focus')?.size || 0, 0, 'dispose() must symmetrically unbind focus listener');
  assert.equal(winListeners.get('blur')?.size || 0, 0, 'dispose() must symmetrically unbind blur listener');
  assert.equal(ctrl.getStats().scanTimerActive, false);
  assert.equal(ctrl.getStats().scanRafActive, false);
  assert.equal(ctrl.getStats().sliceRafActive, false);
});
