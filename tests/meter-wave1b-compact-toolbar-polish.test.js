'use strict';
/**
 * Wave 1B 专项回归测试：
 * 精简右栏、顶栏五槽位胶囊与侧栏账号卡的空闲降噪、零冗余脏检查、GPU 微动效、
 * 无障碍键盘焦点与长文本边缘态，以及卸载零泄漏校验。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const compactMod = require('../src/renderer/compact-right-pane.js');
const morphMod = require('../src/renderer/morph-indicator-toolbar.js');
const sidebarMod = require('../src/renderer/sidebar-account.js');

const ROOT = path.resolve(__dirname, '..');

function createRichMockDom() {
  const mutationObservers = [];
  const resizeObservers = [];
  const rafQueue = [];
  let rafSeq = 1;

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, opts) {
      this.disconnected = false;
      this.targets.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    trigger(records = []) {
      if (this.disconnected) return;
      this._cb(records, this);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) {
      this.disconnected = false;
      this.targets.push(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    trigger(entries = []) {
      if (this.disconnected) return;
      this._cb(entries, this);
    }
  }

  function createMockStyle(node) {
    const props = new Map();
    const styleObj = {
      setProperty(k, v) {
        node._writeCounters.styleSet += 1;
        props.set(String(k), String(v));
        styleObj[k] = String(v);
      },
      getPropertyValue(k) {
        return props.has(String(k)) ? props.get(String(k)) : (styleObj[k] || '');
      },
      getPropertyPriority() { return ''; },
      removeProperty(k) {
        node._writeCounters.styleRemove += 1;
        props.delete(String(k));
        delete styleObj[k];
      }
    };
    return new Proxy(styleObj, {
      set(target, prop, value) {
        if (typeof prop === 'string' && prop !== 'cssText') {
          node._writeCounters.styleAssign += 1;
          props.set(prop, String(value));
        }
        target[prop] = value;
        return true;
      }
    });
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

  function matchSingleSelector(el, sel) {
    const s = sel.trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    // 支持复合选择器，如 button.cls[attr="val"] / #id / [attr] / .cls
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
          if (!el.hasAttribute(attrName)) return false;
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
        const last = tokens[tokens.length - 1];
        if (!matchSingleSelector(el, last)) continue;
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

  class MockElement {
    constructor(tagName, ownerDocument, nodeType = 1) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this._listeners = new Map();
      this._children = [];
      this._textContent = '';
      this._className = '';
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.offsetWidth = 180;
      this.offsetHeight = 32;
      this.offsetTop = 0;
      this.offsetLeft = 0;
      this.clientHeight = 200;
      this.clientWidth = 1280;
      this._rect = { left: 16, top: 600, right: 220, bottom: 636, width: 204, height: 36 };
      this._writeCounters = {
        setAttribute: 0,
        removeAttribute: 0,
        textContent: 0,
        styleSet: 0,
        styleRemove: 0,
        styleAssign: 0,
        replaceChildren: 0,
        innerHTML: 0
      };
      this.classList = new MockClassList(this);
      this.style = createMockStyle(this);
      this.shadowRoot = null;
      this.host = null;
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

    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    }

    get children() { return this._children.filter(c => c.nodeType === 1); }
    get childNodes() { return this._children; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this._children[0] || null; }
    get lastElementChild() {
      const ch = this.children;
      return ch.length ? ch[ch.length - 1] : null;
    }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement._children.indexOf(this);
      return idx >= 0 ? (this.parentElement._children[idx + 1] || null) : null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const ch = this.parentElement.children;
      const idx = ch.indexOf(this);
      return idx >= 0 ? (ch[idx + 1] || null) : null;
    }

    get textContent() {
      if (this._children.length === 0) return this._textContent;
      return this._children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this._writeCounters.textContent += 1;
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      this._textContent = String(v ?? '');
    }

    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(html) {
      this._writeCounters.innerHTML += 1;
      this._innerHTML = String(html || '');
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      parseSimpleMarkupInto(this, this._innerHTML, this.ownerDocument);
    }

    setAttribute(name, val) {
      this._writeCounters.setAttribute += 1;
      const k = String(name);
      const s = String(val);
      this._attrs.set(k, s);
      if (k === 'class') this.className = s;
      if (k === 'hidden') this.hidden = true;
    }
    getAttribute(name) {
      const k = String(name);
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(name) {
      return this._attrs.has(String(name));
    }
    removeAttribute(name) {
      this._writeCounters.removeAttribute += 1;
      const k = String(name);
      this._attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of Array.from(child._children)) this.appendChild(c);
        return child;
      }
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this._children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of Array.from(child._children)) this.insertBefore(c, ref);
        return child;
      }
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
    replaceChildren(...nodes) {
      this._writeCounters.replaceChildren += 1;
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      for (const n of nodes) this.appendChild(n);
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
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getElementById(id) {
      const walk = (n) => {
        for (const ch of n._children) {
          if (ch.nodeType === 1) {
            if (ch.id === id) return ch;
            const hit = walk(ch);
            if (hit) return hit;
          }
        }
        return null;
      };
      return walk(this);
    }
    querySelector(sel) {
      const all = this.querySelectorAll(sel);
      return all.length ? all[0] : null;
    }
    querySelectorAll(sel) {
      if (this.ownerDocument) this.ownerDocument._qsaCalls += 1;
      const out = [];
      const walk = (n) => {
        for (const ch of n._children) {
          if (ch.nodeType === 1) {
            if (matchesSelectorList(ch, sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur;
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    focus() {
      const root = this.getRootNode();
      if (root && root.nodeType === 11) root.activeElement = this;
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, stopPropagation() {}, preventDefault() {}, composedPath: () => [this] });
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = { target: this, stopPropagation() {}, preventDefault() {}, stopImmediatePropagation() {}, composedPath: () => [this], ...ev };
      for (const fn of Array.from(this._listeners.get(event.type) || [])) {
        fn(event);
      }
    }
  }

  function parseSimpleMarkupInto(parent, html, doc) {
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt.trim()) {
          const tNode = new MockElement('#text', doc, 3);
          tNode._textContent = txt;
          stack[stack.length - 1].appendChild(tNode);
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = m[4] === '/' || /^(input|img|br|hr|path|circle|rect|line|stop|ellipse)$/i.test(tag);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = new MockElement(tag, doc, 1);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] ?? am[3] ?? '';
        if (k === 'hidden') el.hidden = true;
        else if (k === 'class') el.className = v;
        else el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  const winListeners = new Map();
  const docListeners = new Map();

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _qsaCalls: 0,
    defaultView: null,
    createElement(tag) { return new MockElement(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc, 1); },
    createTextNode(txt) {
      const t = new MockElement('#text', doc, 3);
      t._textContent = String(txt ?? '');
      return t;
    },
    createDocumentFragment() { return new MockElement('#fragment', doc, 11); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = { target: doc.body, stopPropagation() {}, preventDefault() {}, composedPath: () => [ev?.target || doc.body], ...ev };
      for (const fn of Array.from(docListeners.get(event.type) || [])) fn(event);
    },
    getListenerCount(type) {
      if (type) return docListeners.get(type)?.size || 0;
      let sum = 0;
      for (const s of docListeners.values()) sum += s.size;
      return sum;
    }
  };

  doc.documentElement = new MockElement('html', doc, 1);
  doc.head = new MockElement('head', doc, 1);
  doc.body = new MockElement('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 0,
    screenY: 0,
    document: doc,
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = { stopPropagation() {}, preventDefault() {}, ...ev };
      for (const fn of Array.from(winListeners.get(event.type) || [])) fn(event);
    },
    getListenerCount(type) {
      if (type) return winListeners.get(type)?.size || 0;
      let sum = 0;
      for (const s of winListeners.values()) sum += s.size;
      return sum;
    }
  };
  doc.defaultView = win;

  const requestAnimationFrame = (cb) => {
    const id = rafSeq++;
    rafQueue.push({ id, cb, cancelled: false });
    return id;
  };
  const cancelAnimationFrame = (id) => {
    for (const item of rafQueue) {
      if (item.id === id) item.cancelled = true;
    }
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) {
      if (!item.cancelled) item.cb(Date.now());
    }
  };

  function sumDomWrites(root) {
    let total = 0;
    const walk = (n) => {
      if (!n || !n._writeCounters) return;
      const c = n._writeCounters;
      total += c.setAttribute + c.removeAttribute + c.textContent + c.styleSet + c.styleRemove + c.styleAssign + c.replaceChildren + c.innerHTML;
      for (const ch of n._children || []) walk(ch);
      if (n.shadowRoot) walk(n.shadowRoot);
    };
    walk(root);
    return total;
  }

  function resetDomWrites(root) {
    const walk = (n) => {
      if (!n || !n._writeCounters) return;
      for (const k of Object.keys(n._writeCounters)) n._writeCounters[k] = 0;
      for (const ch of n._children || []) walk(ch);
      if (n.shadowRoot) walk(n.shadowRoot);
    };
    walk(root);
  }

  return {
    doc,
    win,
    MockMutationObserver,
    MockResizeObserver,
    mutationObservers,
    resizeObservers,
    requestAnimationFrame,
    cancelAnimationFrame,
    flushRaf,
    sumDomWrites,
    resetDomWrites
  };
}

test('W1-B-1: 顶栏五槽位胶囊相同快照重复渲染零冗余 DOM 改写、Escape 焦点归还与销毁零泄漏', () => {
  const env = createRichMockDom();
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphMod.createMorphIndicatorToolbarController({
    document: env.doc,
    lang: 'zh-CN',
    initialScopeKey: 'scope-1'
  });
  const rootEl = ctrl.mount(container);
  assert.ok(rootEl, '工具栏必须成功挂载');

  const snapshot = {
    scopeKey: 'scope-1',
    lang: 'zh-CN',
    auxViewerVisible: true,
    quotaWindowMode: '5h',
    quota5h: { remainingFraction: 0.72 },
    quota7d: { remainingFraction: 0.85 },
    poolTitle: 'Gemini Pro',
    contextUsed: 42000,
    contextBudget: 200000,
    cacheHitPct: 68.5,
    phase: 'streaming',
    tps: 58.4,
    ttftElapsedSec: 2,
    cliActive: false,
    cliColorMode: 'accent',
    widthTier: 'full',
    metricFontSizePx: 10
  };

  const r1 = ctrl.render(snapshot);
  assert.equal(r1.applied, true);

  // 清零写计数器，重复相同快照渲染 5 次，断言零冗余 DOM 改写
  env.resetDomWrites(rootEl);
  for (let i = 0; i < 5; i++) {
    const r = ctrl.render(snapshot);
    assert.equal(r.applied, true);
  }
  assert.equal(env.sumDomWrites(rootEl), 0, '顶栏五槽位胶囊重复渲染相同快照时必须保持严格零冗余 DOM 改写');

  // 无障碍键盘测试：展开工具组后按 Escape 收起并归还焦点给激活代表项
  ctrl.openGroup('stats-group');
  assert.equal(ctrl.getState().statsOpen, true);
  const closeBtn = rootEl.querySelector('#ag-v2-mtb-close-stats');
  closeBtn.focus();
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.getState().statsOpen, false, 'Escape 必须收起已展开的工具组');
  assert.equal(env.doc.activeElement?.id, 'ag-v2-mtb-tool-stats-bars', 'Escape 关闭后焦点必须平滑归还当前激活代表项');

  // 销毁零泄漏：全部文档和窗口监听器归零
  const docBefore = env.doc.getListenerCount();
  const winBefore = env.win.getListenerCount();
  assert.ok(docBefore > 0 && winBefore > 0, '挂载态应注册全局监听器');
  ctrl.destroy();
  assert.equal(env.doc.getListenerCount(), 0, 'destroy 后文档监听器必须 100% 清理');
  assert.equal(env.win.getListenerCount(), 0, 'destroy 后窗口监听器必须 100% 清理');
});

test('W1-B-2: 精简右栏与经典顶栏条相同快照零冗余改写、hidden 态轮询降噪、rAF 微批短路与销毁零泄漏', () => {
  const env = createRichMockDom();
  const prevMO = global.MutationObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;
  global.MutationObserver = env.MockMutationObserver;
  global.requestAnimationFrame = env.requestAnimationFrame;
  global.cancelAnimationFrame = env.cancelAnimationFrame;

  try {
    const overview = env.doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = env.doc.createElement('div');
    scrollBox.className = 'flex-1 overflow-y-auto';
    const nativeTaskRow = env.doc.createElement('div');
    const btn = env.doc.createElement('button');
    const span = env.doc.createElement('span');
    span.textContent = '后台任务 1';
    btn.appendChild(span);
    nativeTaskRow.appendChild(btn);
    scrollBox.appendChild(nativeTaskRow);
    overview.appendChild(scrollBox);
    env.doc.body.appendChild(overview);

    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail: {
        sessionId: 'sess-w1b',
        usedTokens: 96000,
        usedSource: 'reported',
        limitTokens: 512000,
        modelKey: 'gemini-3-pro',
        recentTurns: []
      }
    });
    ctxModel.controls = {
      autoCompact: { enabled: true, threshold: 85, busy: false }
    };
    const qModel = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN',
      accountEmail: 'super-long-developer-account-name-overflow-check@enterprise-example-domain.com',
      quotaView: {
        syncState: 'ok',
        fetchedAtMs: Date.now(),
        planTierName: 'ULTRA',
        activePool: {
          key: 'gemini',
          title: 'Gemini 3.1 Pro Ultra High Reasoning Long Pool Title',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.66, countdownText: '3h 42m remaining until next cycle reset' },
            { windowKey: 'weekly', remainingFraction: 0.81, countdownText: '4d 11h remaining until weekly reset' }
          ]
        }
      },
      cooldownRemainSec: 3,
      refreshing: false
    });

    const ctrl = compactMod.createCompactRightPaneController({
      document: env.doc,
      cooldownTickIntervalMs: 500
    });
    const r0 = ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(r0.mounted, true);

    const rootEl = env.doc.getElementById(compactMod.COMPACT_ROOT_ID);
    assert.ok(rootEl, '精简右栏根节点必须挂载');

    // 1) 相同快照重复渲染 5 次零冗余 DOM 改写
    env.resetDomWrites(rootEl);
    for (let i = 0; i < 5; i++) {
      const res = ctrl.render(ctxModel, qModel);
      assert.equal(res.skipped, true);
    }
    assert.equal(env.sumDomWrites(rootEl), 0, '精简右栏相同状态快照重复渲染必须零冗余 DOM 改写');

    // 2) 长文本悬停完整提示检查
    const acctEl = rootEl.querySelector('[data-testid="ag-compact-quota-account"]');
    assert.ok(acctEl && acctEl.title.length > 0, '账号摘要必须提供完整 title 悬停提示');
    const subTxtEl = rootEl.querySelector('.ag-cp-q-sub-text');
    assert.ok(subTxtEl && subTxtEl.title.length > 0, '倒计时副文本必须提供完整 title 悬停提示');

    // 3) 自动压缩下拉浮层 Escape 关闭并归还焦点给触发按钮
    const acTrigger = rootEl.querySelector('[data-testid="ag-compact-autocompact-trigger"]');
    const acMenu = rootEl.querySelector('[data-testid="ag-compact-autocompact-menu"]');
    acTrigger.click();
    assert.equal(acMenu.hidden, false, '点击自动压缩触发按钮应打开菜单');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(acMenu.hidden, true, 'Escape 应关闭自动压缩菜单');
    assert.equal(env.doc.activeElement, acTrigger, 'Escape 关闭后焦点必须归还自动压缩触发按钮');

    // 4) MutationObserver 挂载存活快速短路（相同子节点零 querySelectorAll）
    env.doc._qsaCalls = 0;
    const scrollObs = env.mutationObservers[0];
    assert.ok(scrollObs, '应创建直接子节点 MutationObserver');
    scrollObs.trigger([]);
    scrollObs.trigger([]);
    env.flushRaf();
    assert.equal(env.doc._qsaCalls, 0, '直接子节点与尾序未变时 MutationObserver 必须快速短路零额外扫描');

    // 5) 页面 hidden 态暂停全部定时轮询并标记 data-page-hidden="true"，恢复 visible 立即唤醒
    assert.equal(ctrl.getListenerStats().timerCount, 1, '可见态冷却倒计时应处于活动状态');
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(rootEl.getAttribute('data-page-hidden'), 'true', 'hidden 态应打标暂停呼吸脉冲动画');
    assert.equal(ctrl.getListenerStats().timerCount, 0, 'hidden 态必须暂停全部周期定时器实现零空闲轮询');

    // 模拟在 hidden 态被移除概览，验证 remountWatchTimer 延迟且不轮询
    overview.remove();
    const missRes = ctrl.render(ctxModel, qModel);
    assert.equal(missRes.mounted, false);
    assert.equal(ctrl.getListenerStats().timerCount, 0, 'hidden 态概览缺失时不得启动 setInterval 轮询');

    // 放回概览并恢复可见 -> visibilitychange 立即补检挂载并恢复定时器
    env.doc.body.appendChild(overview);
    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctrl.getState().mounted, true, '恢复可见时 visibilitychange 必须立即补检并完成挂载');
    assert.equal(env.doc.getElementById(compactMod.COMPACT_ROOT_ID)?.getAttribute('data-page-hidden'), 'false');

    // 6) 经典顶栏数字条零冗余改写与零扫描
    const topAnchor = env.doc.createElement('div');
    env.doc.body.appendChild(topAnchor);
    const topbarCtrl = compactMod.createCompactTopbarController({ document: env.doc });
    topbarCtrl.render({ parent: topAnchor }, ctxModel, qModel);
    const topHost = env.doc.getElementById(compactMod.COMPACT_TOPBAR_HOST_ID);
    env.resetDomWrites(topHost);
    env.doc._qsaCalls = 0;
    for (let i = 0; i < 4; i++) {
      const tr = topbarCtrl.render({ parent: topAnchor }, ctxModel, qModel);
      assert.equal(tr.skipped, true);
    }
    assert.equal(env.sumDomWrites(topHost), 0, '经典顶栏数字条重复相同快照渲染必须零冗余 DOM 改写');
    assert.equal(env.doc._qsaCalls, 0, '经典顶栏数字条健康挂载后重复渲染不得触发全页 querySelectorAll');

    // 7) 卸载销毁 100% 清理零泄漏
    topbarCtrl.dispose();
    assert.equal(topbarCtrl.getListenerStats().listenerCount, 0);
    ctrl.dispose();
    const statsAfter = ctrl.getListenerStats();
    assert.equal(statsAfter.observerCount, 0, 'dispose 后 observerCount 必须归零');
    assert.equal(statsAfter.listenerCount, 0, 'dispose 后 listenerCount 必须归零');
    assert.equal(statsAfter.timerCount, 0, 'dispose 后 timerCount 必须归零');
    assert.equal(ctrl.getState().remountTimerActive, false, 'dispose 后 remountTimerActive 必须为 false');
    assert.ok(env.mutationObservers.every(mo => mo.disconnected), 'dispose 后所有 MutationObserver 必须全部 disconnect');
  } finally {
    global.MutationObserver = prevMO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});

test('W1-B-3: 侧栏账号卡双弧环零冗余改写、双 Observer hidden 降噪、长文本省略与 Escape/视口夹紧/零泄漏', () => {
  const env = createRichMockDom();
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevMO = global.MutationObserver;
  const prevRO = global.ResizeObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;

  global.document = env.doc;
  global.window = env.win;
  global.MutationObserver = env.MockMutationObserver;
  global.ResizeObserver = env.MockResizeObserver;
  global.requestAnimationFrame = env.requestAnimationFrame;
  global.cancelAnimationFrame = env.cancelAnimationFrame;

  try {
    const sidebar = env.doc.createElement('aside');
    sidebar.setAttribute('data-testid', 'left-sidebar');
    const toggleBtn = env.doc.createElement('button');
    toggleBtn.setAttribute('data-testid', 'sidebar-toggle');
    toggleBtn.setAttribute('aria-expanded', 'true');
    sidebar.appendChild(toggleBtn);
    const nativeSettings = env.doc.createElement('button');
    nativeSettings.setAttribute('data-testid', 'settings-button');
    sidebar.appendChild(nativeSettings);
    env.doc.body.appendChild(sidebar);

    const longEmail = 'very-long-enterprise-user-address-that-must-ellipsis@subdomain.megacorp-example.org';
    const longPool = 'Gemini 3.1 Ultra Enterprise Reasoning Shared Model Pool Alpha';
    const stateObj = {
      lang: 'zh-CN',
      accounts: [
        {
          accountId: 'acc-1',
          name: 'UltraLongDeveloperDisplayNameForNarrowSidebarCheck',
          email: longEmail,
          isActive: true,
          tierCode: 'ULTRA',
          planLabel: 'Google AI Ultra 20x',
          hasRefreshToken: true,
          quotaSnapshot: {
            pools: [{
              poolKey: 'shared_gemini_main',
              title: longPool,
              buckets: [
                { windowKey: '5h', remainingFraction: 0.78, countdownText: '4h 18m remaining before reset' },
                { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '5d 09h remaining before weekly reset' }
              ]
            }]
          }
        }
      ],
      quotaView: {
        currentModel: { productLabel: 'Gemini 3.1 Pro High Thinking Extended', poolKey: 'shared_gemini_main' },
        pools: [{
          poolKey: 'shared_gemini_main',
          title: longPool,
          buckets: [
            { windowKey: '5h', remainingFraction: 0.78, countdownText: '4h 18m remaining before reset' },
            { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '5d 09h remaining before weekly reset' }
          ]
        }]
      }
    };

    const ctrl = sidebarMod.createSidebarAccountController({
      t: (k) => k,
      getState: () => stateObj
    });

    assert.equal(ctrl.start(), true, '侧栏账号卡必须成功挂载');
    const sr = ctrl.getShadowRoot();
    const quotaPortalSr = ctrl.getQuotaPortalShadowRoot();
    const popSr = ctrl.getPopoverShadowRoot();
    assert.ok(sr && quotaPortalSr && popSr);

    // 1) 双弧配额环与触发器节点相同快照重复渲染（含 force=true）零冗余 DOM 属性写入
    const arc5h = sr.getElementById('ag-sa-quota-5h-fill');
    const arcWeek = sr.getElementById('ag-sa-quota-week-fill');
    const ringBtn = sr.getElementById('ag-sa-quota-ring');
    const statusDot = sr.getElementById('ag-sa-status-dot');
    env.resetDomWrites(sr);
    ctrl.render(false);
    ctrl.render(true);
    ctrl.render(true);
    assert.equal(arc5h._writeCounters.setAttribute, 0, '双弧 5H 填充弧相同值重复渲染不得重复写 stroke-dasharray');
    assert.equal(arcWeek._writeCounters.setAttribute, 0, '双弧 7D 填充弧相同值重复渲染不得重复写 stroke-dasharray');
    assert.equal(ringBtn._writeCounters.setAttribute, 0, '双弧按钮相同状态重复渲染不得重复写属性');
    assert.equal(statusDot._writeCounters.setAttribute, 0, '状态圆点相同 data-tone 重复渲染不得重复写属性');

    // 2) 长文本悬停完整提示（用户名、邮箱、模型池名、重置倒计时）
    assert.equal(sr.getElementById('ag-sa-name').title, 'UltraLongDeveloperDisplayNameForNarrowSidebarCheck');
    assert.equal(sr.getElementById('ag-sa-sub').title, longEmail);

    // 3) 视口边缘防溢出夹紧 + Escape 关闭归还焦点
    env.win.innerWidth = 300;
    env.win.innerHeight = 400;
    assert.equal(ctrl.openQuotaCard(), true);
    const quotaCard = quotaPortalSr.getElementById('ag-sa-quota-card');
    assert.equal(quotaCard.hidden, false);
    assert.equal(quotaCard.classList.contains('is-open'), true, '双弧额度详情卡打开必须应用 GPU is-open 过渡类');
    assert.ok(quotaPortalSr.getElementById('ag-sa-quota-card-sub').title.includes(longPool), '超长模型池名必须有完整 title 悬停提示');
    assert.ok(quotaPortalSr.getElementById('ag-sa-quota-reset-5h').title.includes('4h 18m'), '超长倒计时文案必须有完整 title 悬停提示');
    const cardLeft = parseInt(quotaCard.style.left, 10);
    const cardW = parseInt(quotaCard.style.width, 10);
    assert.ok(cardLeft >= 8 && cardLeft + cardW <= env.win.innerWidth - 8, `详情卡必须被夹紧在视口内 (left=${cardLeft}, w=${cardW}, vw=${env.win.innerWidth})`);

    // Escape 关闭双弧详情卡并立即归还焦点到触发环按钮
    env.win.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
    assert.equal(sr.activeElement, ringBtn, 'Escape 关闭双弧详情卡后焦点必须归还触发圆环按钮');

    // 打开账号切换浮层并测试点击外部安全收起
    ctrl.openMenu();
    assert.equal(ctrl.getStateForTest().menuOpen, true);
    const outsideNode = env.doc.createElement('div');
    env.doc.body.appendChild(outsideNode);
    env.doc.dispatchEvent({ type: 'click', target: outsideNode, composedPath: () => [outsideNode, env.doc.body] });
    assert.equal(ctrl.getStateForTest().menuOpen, false, '点击外部必须安全收起账号切换浮层');

    // 4) 挂载健康存活时 body MutationObserver 快速短路（零 querySelectorAll）
    const bodyObs = env.mutationObservers.find(mo => mo.targets.some(t => t.target === env.doc.body));
    assert.ok(bodyObs, '应创建 body MutationObserver');
    env.doc._qsaCalls = 0;
    const randomDiv = env.doc.createElement('div');
    bodyObs.trigger([{ target: env.doc.body, addedNodes: [randomDiv] }]);
    env.flushRaf();
    assert.equal(env.doc._qsaCalls, 0, '挂载健康存活且新增节点非设置按钮时必须快速短路零 querySelectorAll');

    // 5) 页面 hidden 态跳过 Observer 巡检并在 visibilitychange 恢复可见时补检
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.doc._qsaCalls = 0;
    const timersBeforeHidden = ctrl.getStateForTest().pendingTimerCount;
    bodyObs.trigger([{ target: env.doc.body, addedNodes: [nativeSettings] }]);
    env.flushRaf();
    assert.equal(ctrl.getStateForTest().hasSyncTimer, false, 'hidden 态触发 MutationObserver 不得调度 syncTimer');
    assert.equal(ctrl.getStateForTest().pendingTimerCount, timersBeforeHidden, 'hidden 态触发 MutationObserver 不得新增任何定时器或 rAF');
    assert.equal(env.doc._qsaCalls, 0, 'hidden 态不得执行 DOM 扫描');

    // 移除 hostEl 后恢复可见，验证 visibilitychange 立即补检重挂
    ctrl.getHostElement().remove();
    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctrl.getStateForTest().mounted, true, '恢复可见时 visibilitychange 必须立即补检重挂');
    assert.equal(ctrl.getHostElement().isConnected, true);

    // 6) dispose 100% 清理零泄漏
    ctrl.dispose();
    const stAfter = ctrl.getStateForTest();
    assert.equal(stAfter.disposed, true);
    assert.equal(stAfter.observerActive, false, 'dispose 后 body MutationObserver 必须清理');
    assert.equal(stAfter.sidebarStateObserverActive, false, 'dispose 后 sidebarStateObserver 必须清理');
    assert.equal(stAfter.resizeObserverActive, false, 'dispose 后 ResizeObserver 必须清理');
    assert.equal(stAfter.hasVisibilityListener, false, 'dispose 后 visibilitychange 监听器必须清理');
    assert.equal(stAfter.pendingTimerCount, 0, 'dispose 后全部定时器与 rAF 必须归零');
    assert.ok(env.mutationObservers.every(mo => mo.disconnected), 'dispose 后全部 MutationObserver 实例必须 disconnect');
    assert.ok(env.resizeObservers.every(ro => ro.disconnected), 'dispose 后全部 ResizeObserver 实例必须 disconnect');
    assert.equal(nativeSettings.hidden, false, 'dispose 后必须还原宿主原生设置按钮可见性');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.MutationObserver = prevMO;
    global.ResizeObserver = prevRO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});

test('W1-B-4: GPU 合成层动效、prefers-reduced-motion 完整兜底、PRO/ULTRA 配色令牌与零粗体/零禁用词门禁', () => {
  const compactSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/compact-right-pane.js'), 'utf8');
  const morphSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/morph-indicator-toolbar.js'), 'utf8');
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-account.js'), 'utf8');

  // 1) GPU 合成层弹性动效与 prefers-reduced-motion 兜底
  assert.match(compactSrc, /@keyframes ag-cp-kx-drawer-in[\s\S]*translate3d/, '精简右栏内核脉冲流水单应使用 GPU translate3d 合成层入场动画');
  assert.match(compactSrc, /@keyframes ag-cp-menu-pop-in[\s\S]*translate3d/, '精简右栏自动压缩浮层应使用 GPU translate3d 合成层弹出动画');
  assert.match(compactSrc, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.ag-cp-link-btn\.is-spinning/, '精简右栏 reduced-motion 必须覆盖刷新按钮旋转与浮层过渡');

  assert.match(morphSrc, /@keyframes ag-v2-mtb-popover-in[\s\S]*translate3d/, '顶栏额度预览浮层应使用 GPU translate3d 合成层动效');
  assert.match(morphSrc, /\.ag-v2-mtb-slot:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)[\s\S]*scale\(0\.94\)/, '顶栏胶囊槽位应有按压微缩放反馈');
  assert.match(morphSrc, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.ag-v2-mtb-quota-preview/, '顶栏 reduced-motion 必须覆盖预览浮层与圆环刷新动画');

  assert.match(sidebarSrc, /\.sa-quota-card\.is-open[\s\S]*translate3d\(0, 0, 0\) scale\(1\)/, '侧栏双弧额度详情卡必须使用 GPU translate3d + opacity 弹性展开');
  assert.match(sidebarSrc, /\.sa-quota-card\.is-closing[\s\S]*var\(--sa-ease-close\)/, '侧栏双弧额度详情卡必须使用 GPU 弹性收起曲线');
  assert.match(sidebarSrc, /\.sa-action\.is-spin-once svg/, '侧栏刷新按钮应有点击单圈旋转反馈');
  assert.match(sidebarSrc, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sa-quota-card,\s*\.sa-quota-tip/, '侧栏 reduced-motion 必须覆盖双弧详情卡与短提示');

  // 2) 原版 PRO / ULTRA 套餐徽标配色令牌完好无损
  assert.ok(
    sidebarSrc.includes('linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%)'),
    'sidebar-account.js 原版 PRO 蓝紫渐变胶囊配色令牌不得改动'
  );
  assert.ok(
    sidebarSrc.includes('linear-gradient(125deg, #8b7d68 0%, #6d6150 38%, #544a3c 72%, #7d705d 100%)')
      && sidebarSrc.includes('linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%)'),
    'sidebar-account.js 原版 ULTRA 金属质感配色令牌不得改动'
  );

  // 3) 三个修改文件零 font-weight >= 600 或 bold
  for (const [label, src] of [
    ['compact-right-pane.js', compactSrc],
    ['morph-indicator-toolbar.js', morphSrc],
    ['sidebar-account.js', sidebarSrc]
  ]) {
    const lines = src.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      assert.doesNotMatch(
        lines[i],
        /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i,
        `${label}:${i + 1} 不可包含 font-weight >= 600 或 bold`
      );
    }
  }
});
