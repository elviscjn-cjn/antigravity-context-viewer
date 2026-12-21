'use strict';
/**
 * Wave 8A 专项回归单测 (meter-wave8a-compact-turnbranch-perf.test.js)
 * 覆盖：
 * 1. turn-branch 隐藏态连续 20 次 MutationObserver childList 变更严格 0 次 rAF 唤醒，恢复可见精确合并 1 帧补刷并全部挂载更多按钮；
 * 2. turn-branch scheduleSyncToolbars 隐藏态零唤醒与隐藏前挂起 rAF 取消重排；
 * 3. findHostService / findHostRouter 5000ms WeakMap TTL 缓存 O(1) 命中、无 doc 不缓存与过期重查；
 * 4. turn-branch 样式表门禁（无 transition: all、仅 opacity/transform、无 font-weight >= 600、无刺眼紫色、含 :active/:focus-visible/prefers-reduced-motion）；
 * 5. turn-branch scroll 被动监听标记 { capture: true, passive: true } 与 dispose() 全量监听器/节点干净卸载；
 * 6. compact-right-pane 隐藏态宿主 DOM 突变 0 回流/0 rAF，恢复可见单帧合并补刷尾序与槽位；
 * 7. compact-right-pane 隐藏态 nudgeRemount 零定时器唤醒与卸载后监听器审计计数严格归零；
 * 8. 源码与测试永久红线禁用词静态扫描。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const turnBranch = require('../src/renderer/turn-branch.js');
const compactMod = require('../src/renderer/compact-right-pane.js');

const ROOT = path.resolve(__dirname, '..');

function createTrackedDom(opts = {}) {
  const docListenerLog = [];
  const winListenerLog = [];
  const activeDocListeners = [];
  const activeWinListeners = [];
  const observers = [];
  const rafQueue = new Map();
  let rafSeq = 0;
  let rafRequestCount = 0;
  let rafCancelCount = 0;
  let rectReadCount = 0;

  class MockClassList {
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
      for (const c of cls) if (c) this._set.add(c);
      this._syncTo();
    }
    remove(...cls) {
      for (const c of cls) this._set.delete(c);
      this._syncTo();
    }
    toggle(c, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  function makeDataset(el) {
    return new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        const val = el.getAttribute(attr);
        return val === null ? undefined : val;
      },
      set(_t, prop, val) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        el.setAttribute(attr, String(val ?? ''));
        return true;
      }
    });
  }

  class MockElement {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.scrollTop = 0;
      this.offsetWidth = 200;
      this.offsetHeight = 48;
      this.title = '';
      this._listeners = new Map();
      this._rect = { left: 80, top: 120, right: 440, bottom: 156, width: 360, height: 36 };
      this.classList = new MockClassList(this);
      this.dataset = makeDataset(this);
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this._attrs.set('id', this._id); }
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
        cur = cur.parentElement;
      }
      return false;
    }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children.length ? this.children[this.children.length - 1] : null; }
    get childElementCount() { return this.children.length; }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map(c => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      for (const ch of this.children) ch.parentElement = null;
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.children) ch.parentElement = null;
      this.children = [];
      this._textContent = '';
    }
    setAttribute(k, v) {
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
    _notifyDirectObservers(record) {
      for (const ob of observers) {
        if (!ob.active) continue;
        if (ob.target === this) {
          ob.cb([record], ob);
        } else if (ob.options?.subtree && ob.target?.contains?.(this)) {
          ob.cb([record], ob);
        }
      }
    }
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
      if (opts.autoNotifyObservers) {
        this._notifyDirectObservers({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] });
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) ch.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const p = this.parentElement;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      if (opts.autoNotifyObservers) {
        p._notifyDirectObservers({ type: 'childList', target: p, addedNodes: [], removedNodes: [this] });
      }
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
      const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this._id === p.slice(1)) return true;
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
        } else if (/^[a-zA-Z0-9_-]+$/.test(p) && this.tagName === p.toUpperCase()) {
          return true;
        }
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      if (this.ownerDocument) this.ownerDocument._qsaCalls += 1;
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.nodeType === 1) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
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
      const evt = { type: ev.type, target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of Array.from(this._listeners.get(evt.type) || [])) fn(evt);
    }
    focus() { this.ownerDocument.activeElement = this; }
    getBoundingClientRect() {
      rectReadCount += 1;
      return { ...this._rect };
    }
    getClientRects() { return this.hidden ? [] : [{ ...this._rect }]; }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
      this.active = false;
      observers.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options || {};
      this.active = true;
    }
    disconnect() {
      this.active = false;
      this.target = null;
    }
    trigger(records) {
      if (this.active) this.cb(records, this);
    }
  }

  function normalizeCapture(options) {
    if (typeof options === 'boolean') return options;
    return Boolean(options && options.capture);
  }

  let visState = opts.visibilityState || 'visible';
  const doc = {
    nodeType: 9,
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    _qsaCalls: 0,
    get visibilityState() { return visState; },
    set visibilityState(v) { visState = String(v); },
    get hidden() { return visState === 'hidden'; },
    set hidden(v) { visState = v ? 'hidden' : 'visible'; },
    createElement(tag) { return new MockElement(tag, doc); },
    createTextNode(txt) { return { nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null }; },
    createDocumentFragment() {
      return {
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn, options) {
      const rec = { type, fn, options, capture: normalizeCapture(options), removed: false };
      docListenerLog.push(rec);
      activeDocListeners.push(rec);
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const idx = activeDocListeners.findIndex(r => r.type === type && r.fn === fn && r.capture === cap);
      if (idx >= 0) {
        activeDocListeners[idx].removed = true;
        activeDocListeners.splice(idx, 1);
      }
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
    getActiveListenerCount(type) {
      return type ? activeDocListeners.filter(r => r.type === type).length : activeDocListeners.length;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      rafRequestCount += 1;
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) rafCancelCount += 1;
    },
    addEventListener(type, fn, options) {
      const rec = { type, fn, options, capture: normalizeCapture(options), removed: false };
      winListenerLog.push(rec);
      activeWinListeners.push(rec);
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCapture(options);
      const idx = activeWinListeners.findIndex(r => r.type === type && r.fn === fn && r.capture === cap);
      if (idx >= 0) {
        activeWinListeners[idx].removed = true;
        activeWinListeners.splice(idx, 1);
      }
    },
    getActiveListenerCount(type) {
      return type ? activeWinListeners.filter(r => r.type === type).length : activeWinListeners.length;
    }
  };
  doc.defaultView = win;

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  }

  return {
    doc,
    win,
    observers,
    docListenerLog,
    winListenerLog,
    MockMutationObserver,
    flushRaf,
    getRafStats: () => ({
      requested: rafRequestCount,
      cancelled: rafCancelCount,
      pending: rafQueue.size
    }),
    resetRafStats: () => {
      rafRequestCount = 0;
      rafCancelCount = 0;
    },
    getRectReadCount: () => rectReadCount,
    resetRectReadCount: () => { rectReadCount = 0; }
  };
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

test('W8A-1: turn-branch 在 hidden 态收到连续 20 次 childList 变更严格 0 次 rAF，切回 visible 后合并为 1 帧补刷并挂载全部更多按钮', () => {
  const env = createTrackedDom({ visibilityState: 'hidden' });
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);

  const ctrl = turnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: k => k
  });
  const obs = ctrl.observe(chatRoot);
  assert.ok(obs, '应成功挂载 MutationObserver');

  // 隐藏态下连续 20 次 DOM 新增工具栏与 childList 回调
  const toolbars = [];
  for (let i = 0; i < 20; i++) {
    const tb = createToolbarNode(env.doc, chatRoot);
    toolbars.push(tb);
    obs.trigger([{ type: 'childList', target: chatRoot, addedNodes: [tb], removedNodes: [] }]);
  }

  assert.equal(env.getRafStats().requested, 0, 'visibilityState === hidden 时 20 次 childList 变更必须严格 0 次 requestAnimationFrame');
  assert.equal(env.getRafStats().pending, 0, 'hidden 态下不得有挂起的 rAF 回调');
  assert.equal(
    toolbars.filter(tb => Boolean(tb.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`))).length,
    0,
    'hidden 态休眠期间不应提前挂载更多按钮'
  );

  // 切回 visible 并派发 visibilitychange -> 精确合并为 1 次 rAF 补刷
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.getRafStats().requested, 1, '恢复可见后应精确调度 1 次单帧合并补刷');
  assert.equal(env.getRafStats().pending, 1);

  const flushed = env.flushRaf();
  assert.equal(flushed, 1);
  assert.equal(
    toolbars.filter(tb => Boolean(tb.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`))).length,
    20,
    '单帧合并补刷后全部 20 个工具栏均应挂载更多按钮'
  );

  ctrl.dispose();
});

test('W8A-2: turn-branch scheduleSyncToolbars 在 hidden 态零唤醒，且挂起 rAF 切入 hidden 时自动取消并在恢复可见后补刷', () => {
  const env = createTrackedDom({ visibilityState: 'visible' });
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);

  const ctrl = turnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: k => k
  });

  // 可见态先排 1 帧，但在帧执行前切到 hidden -> 应自动取消 rAF
  const tb1 = createToolbarNode(env.doc, chatRoot);
  ctrl.scheduleSyncToolbars(tb1);
  assert.equal(env.getRafStats().requested, 1);
  assert.equal(env.getRafStats().pending, 1);

  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.getRafStats().pending, 0, '切入 hidden 时应取消尚未执行的 rAF');
  assert.equal(env.getRafStats().cancelled, 1);

  // 隐藏态再次调用 scheduleSyncToolbars（脏节点 + 全量）仍 0 次新 rAF
  env.resetRafStats();
  const tb2 = createToolbarNode(env.doc, chatRoot);
  ctrl.scheduleSyncToolbars(tb2);
  ctrl.scheduleSyncToolbars();
  assert.equal(env.getRafStats().requested, 0, 'hidden 态调用 scheduleSyncToolbars 不得触发 rAF');

  // 恢复可见 -> 合并为 1 帧并同时挂载 tb1 与 tb2
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.getRafStats().requested, 1);
  env.flushRaf();
  assert.ok(tb1.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`));
  assert.ok(tb2.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`));

  ctrl.dispose();
});

test('W8A-3: findHostService 与 findHostRouter 5000ms WeakMap 缓存 O(1) 命中、无 doc 不缓存与 TTL 过期后刷新', () => {
  const env = createTrackedDom();
  const serviceA = { forkConversation: async () => ({ newCascadeId: 'a' }) };
  const routerA = { navigate: async () => {}, buildRouteTree: () => ({}) };

  // 构造深层 320 层 Fiber 链表并计数 return 遍历与 __reactFiber 属性读取
  let returnReads = 0;
  let fiberKeyReads = 0;

  function buildDeepElement(serviceObj, routerObj) {
    let head = {
      tag: 10,
      type: {},
      memoizedProps: { value: routerObj },
      return: null
    };
    const svcNode = {
      tag: 10,
      type: {},
      memoizedProps: { value: serviceObj },
      return: head
    };
    head = svcNode;
    for (let i = 0; i < 320; i++) {
      const parent = head;
      head = {
        tag: 5,
        memoizedProps: {},
        get return() {
          returnReads += 1;
          return parent;
        }
      };
    }
    const el = {};
    Object.defineProperty(el, '__reactFiber$deep', {
      enumerable: true,
      get() {
        fiberKeyReads += 1;
        return head;
      }
    });
    return el;
  }

  const realDateNow = Date.now;
  let fakeNow = 1_750_000_000_000;
  Date.now = () => fakeNow;

  try {
    const elA = buildDeepElement(serviceA, routerA);

    // 首次查找 service & router：执行深度遍历并写入 WeakMap(doc) 缓存
    const foundSvc1 = turnBranch.findHostService(elA, env.doc);
    assert.equal(foundSvc1, serviceA);
    assert.ok(returnReads >= 320 && fiberKeyReads === 1, '首次查找应遍历 Fiber 链');

    const foundRtr1 = turnBranch.findHostRouter(elA, env.doc);
    assert.equal(foundRtr1, routerA);
    assert.ok(returnReads >= 640 && fiberKeyReads === 2);

    // TTL (5000ms) 内再次查找：必须 O(1) 命中缓存，0 次 Fiber 属性读取、0 次链表遍历
    returnReads = 0;
    fiberKeyReads = 0;
    fakeNow += 4999;
    assert.equal(turnBranch.findHostService(elA, env.doc), serviceA);
    assert.equal(turnBranch.findHostRouter(elA, env.doc), routerA);
    assert.equal(returnReads, 0, 'TTL 内二次调用 findHostService/findHostRouter 不得再遍历 Fiber 链表');
    assert.equal(fiberKeyReads, 0, 'TTL 内二次调用不得再读取 __reactFiber 属性');

    // doc 缺失时不走缓存，正常遍历
    assert.equal(turnBranch.findHostService(elA, null), serviceA);
    assert.equal(turnBranch.findHostRouter(elA, undefined), routerA);
    assert.ok(returnReads >= 640, 'doc 缺失时应正常执行 Fiber 遍历不缓存');

    // 超过 5000ms TTL 后缓存失效，重新遍历并返回最新实例
    const serviceB = { forkConversation: async () => ({ newCascadeId: 'b' }) };
    const routerB = { navigate: async () => {}, buildRouteTree: () => ({}) };
    const elB = buildDeepElement(serviceB, routerB);
    returnReads = 0;
    fiberKeyReads = 0;
    fakeNow += 2; // 累计 +5001ms，超过 TTL
    assert.equal(turnBranch.findHostService(elB, env.doc), serviceB);
    assert.equal(turnBranch.findHostRouter(elB, env.doc), routerB);
    assert.ok(returnReads >= 640, '超过 5000ms TTL 后必须重新遍历并刷新缓存');
  } finally {
    Date.now = realDateNow;
  }
});

test('W8A-4: turn-branch 样式表门禁：仅 opacity/transform 过渡、无 transition: all、无 >=600 粗体、无刺眼紫色、具备按压/焦点/降级规则', () => {
  const env = createTrackedDom();
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);
  createToolbarNode(env.doc, chatRoot);

  const ctrl = turnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: k => k
  });
  ctrl.syncToolbars();

  const styleEl = env.doc.getElementById('ag-turn-branch-styles');
  assert.ok(styleEl && styleEl.textContent.length > 0, '应注入 ag-turn-branch-styles 样式表');
  const css = styleEl.textContent;

  assert.doesNotMatch(css, /transition\s*:\s*all\b/i, '严禁使用 transition: all');
  assert.doesNotMatch(css, /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i, '严禁使用 font-weight >= 600 或 bold');
  assert.doesNotMatch(css, /#(?:8b5cf6|a855f7|9333ea|7c3aed|c084fc|d946ef|ff00ff)\b/i, '严禁使用刺眼紫色');

  // 校验菜单与提示条过渡仅使用 opacity 和 transform
  const menuRule = css.match(/#ag-turn-branch-menu\{[^}]+\}/)?.[0] || '';
  const toastRule = css.match(/#ag-turn-branch-toast\{[^}]+\}/)?.[0] || '';
  assert.match(menuRule, /transition\s*:\s*opacity[^;]*,\s*transform[^;]*;/, '#ag-turn-branch-menu 过渡应仅使用 opacity 和 transform');
  assert.match(toastRule, /transition\s*:\s*opacity[^;]*,\s*transform[^;]*;/, '#ag-turn-branch-toast 过渡应仅使用 opacity 和 transform');

  // 校验按压态、键盘聚焦态与 reduced-motion 降级
  assert.match(css, /#ag-turn-branch-menu\s+\.ag-tb-item:active/, '菜单按钮必须具备 :active 按压态');
  assert.match(css, /#ag-turn-branch-menu\s+\.ag-tb-item:focus-visible/, '菜单按钮必须具备 :focus-visible 键盘态');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, '必须补齐 prefers-reduced-motion: reduce 无动画降级规则');

  ctrl.dispose();
});

test('W8A-5: turn-branch scroll 监听带 passive+capture 标记，dispose() 后全部监听与注入节点干净卸载', () => {
  const env = createTrackedDom();
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);
  const tb = createToolbarNode(env.doc, chatRoot);

  const ctrl = turnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: k => k
  });
  const obs = ctrl.observe(chatRoot);
  ctrl.syncToolbars();

  // 打开菜单以创建 menuEl，再验证 scroll 监听器配置
  const moreBtn = tb.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`);
  assert.ok(moreBtn);
  ctrl.openMenuForButton(moreBtn, tb);
  assert.ok(env.doc.getElementById(turnBranch.MENU_ID));

  const scrollRec = env.docListenerLog.find(r => r.type === 'scroll');
  assert.ok(scrollRec, '应注册 document scroll 监听器');
  assert.equal(scrollRec.options?.capture, true, 'scroll 监听必须设置 capture: true');
  assert.equal(scrollRec.options?.passive, true, 'scroll 监听必须设置 passive: true');

  const visRec = env.docListenerLog.find(r => r.type === 'visibilitychange');
  assert.ok(visRec, '应注册 document visibilitychange 监听器');

  // 执行 dispose 后全部监听、观察器与注入节点干净卸载
  ctrl.dispose();
  assert.equal(env.doc.getActiveListenerCount(), 0, 'dispose 后 document 上所有事件监听（含 scroll 与 visibilitychange）必须严格归零');
  assert.equal(env.win.getActiveListenerCount(), 0, 'dispose 后 window 上 resize 监听必须严格归零');
  assert.equal(obs.active, false, 'dispose 后 MutationObserver 必须 disconnect');
  assert.equal(env.doc.getElementById(turnBranch.MENU_ID), null, 'dispose 后菜单节点必须移除');
  assert.equal(env.doc.getElementById(turnBranch.TOAST_ID), null, 'dispose 后提示条节点必须移除');
  assert.equal(env.doc.getElementById('ag-turn-branch-styles'), null, 'dispose 后样式表节点必须移除');
  assert.equal(env.doc.querySelectorAll(`[${turnBranch.MORE_BTN_ATTR}="true"]`).length, 0, 'dispose 后所有更多按钮必须移除');
  assert.equal(tb.getAttribute('data-ag-turn-branch-state'), null, 'dispose 后工具栏状态标记必须清理');
});

test('W8A-6: compact-right-pane 在 hidden 态宿主 DOM 突变 0 回流/0 rAF，恢复 visible 后自动单帧合并补刷尾序与尺寸', () => {
  const env = createTrackedDom({ visibilityState: 'visible', autoNotifyObservers: true });
  const prevMO = global.MutationObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;
  global.MutationObserver = env.MockMutationObserver;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;

  try {
    const overview = env.doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = env.doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
    const task1 = env.doc.createElement('div');
    task1.textContent = '后台任务 1';
    scrollBox.appendChild(task1);
    overview.appendChild(scrollBox);
    env.doc.body.appendChild(overview);

    const ctrl = compactMod.createCompactRightPaneController({ document: env.doc });
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail: { sessionId: 's-w8a', usedTokens: 120000, usedSource: 'reported', limitTokens: 512000, recentTurns: [] }
    });
    const qModel = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN',
      quotaView: {
        syncState: 'ok',
        fetchedAtMs: Date.now(),
        activePool: { key: 'gemini', title: 'Gemini', buckets: [{ windowKey: '5h', remainingFraction: 0.8 }] }
      }
    });

    const r0 = ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(r0.mounted, true);
    assert.equal(scrollBox.lastElementChild.id, compactMod.COMPACT_ROOT_ID);

    // 切入隐藏态
    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    env.resetRafStats();
    env.resetRectReadCount();
    env.doc._qsaCalls = 0;

    // 隐藏态下宿主连续新增 5 个节点到 scrollBox 末尾，同时模拟容器变宽至 460px
    scrollBox._rect.width = 460;
    for (let i = 2; i <= 6; i++) {
      const extraTask = env.doc.createElement('div');
      const b = env.doc.createElement('button');
      const s = env.doc.createElement('span');
      s.textContent = `后台任务 ${i}`;
      b.appendChild(s);
      extraTask.appendChild(b);
      scrollBox.appendChild(extraTask);
    }

    // 断言隐藏态严格 0 rAF、0 getBoundingClientRect、0 querySelectorAll 且尚未触发同步重排
    assert.equal(env.getRafStats().requested, 0, 'hidden 态宿主 DOM 突变不得调度 rAF');
    assert.equal(env.getRectReadCount(), 0, 'hidden 态宿主 DOM 突变不得触发 getBoundingClientRect 回流测量');
    assert.equal(env.doc._qsaCalls, 0, 'hidden 态宿主 DOM 突变不得触发 querySelectorAll DOM 扫描');
    assert.notEqual(scrollBox.lastElementChild.id, compactMod.COMPACT_ROOT_ID, 'hidden 态期间跳过同步重排');

    // 恢复可见并派发 visibilitychange -> 精确调度 1 次单帧合并补刷
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(env.getRafStats().requested, 1, '恢复可见后应调度 1 次单帧合并补刷');
    assert.equal(env.getRafStats().pending, 1);

    env.flushRaf();
    assert.equal(scrollBox.lastElementChild.id, compactMod.COMPACT_ROOT_ID, '单帧补刷后精简面板必须回到自然文档流末尾');
    assert.equal(env.doc.getElementById(compactMod.COMPACT_ROOT_ID).getAttribute('data-wide'), 'true', '恢复可见补刷后应同步更新宽栏状态');
    assert.equal(ctrl.getListenerStats().timerCount, 0, '单帧补刷完成后无残留 rAF 句柄');

    ctrl.unmount();
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(env.doc.getActiveListenerCount(), 0, 'unmount 后 document 上含 visibilitychange 的全部监听器必须严格归零');
  } finally {
    global.MutationObserver = prevMO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});

test('W8A-7: compact-right-pane 隐藏态 nudgeRemount 零定时器/零 rAF 唤醒，且 dispose 后审计计数严格归零', () => {
  const env = createTrackedDom({ visibilityState: 'visible', autoNotifyObservers: false });
  const prevMO = global.MutationObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;
  global.MutationObserver = env.MockMutationObserver;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;

  try {
    const overview = env.doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = env.doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto';
    overview.appendChild(scrollBox);
    env.doc.body.appendChild(overview);

    const ctrl = compactMod.createCompactRightPaneController({ document: env.doc });
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail: { sessionId: 's-w8a-2', usedTokens: 64000, usedSource: 'reported', limitTokens: 512000, recentTurns: [] }
    });
    const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });
    ctrl.render(ctxModel, qModel, { force: true });

    // 切入隐藏态后触发 nudgeRemount：不得启动任何 rAF 或 setTimeout
    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    env.resetRafStats();

    ctrl.nudgeRemount();
    assert.equal(env.getRafStats().requested, 0, 'hidden 态 nudgeRemount 不得请求 rAF');
    assert.equal(ctrl.getListenerStats().timerCount, 0, 'hidden 态 nudgeRemount 不得启动任何定时器或 rAF');

    // 验证卸载后监听器、观察器、定时器全部归零
    ctrl.dispose();
    const stats = ctrl.getListenerStats();
    assert.equal(stats.observerCount, 0);
    assert.equal(stats.listenerCount, 0);
    assert.equal(stats.timerCount, 0);
    assert.equal(env.doc.getActiveListenerCount('visibilitychange'), 0, 'dispose 后 visibilitychange 必须完全移除');
    assert.equal(env.doc.getActiveListenerCount(), 0, 'dispose 后 document 监听器计数必须归零');
  } finally {
    global.MutationObserver = prevMO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});

test('W8A-8: 永久红线静态门禁：修改的源码与专项测试均不含禁用词', () => {
  const forbiddenRe = new RegExp(
    `${String.fromCharCode(0x9a7e, 0x9a76, 0x8231)}|cock${String.fromCharCode(0x70)}it|${String.fromCharCode(0x5723, 0x8bde)}`,
    'i'
  );
  const filesToCheck = [
    'src/renderer/turn-branch.js',
    'src/renderer/compact-right-pane.js',
    'tests/meter-wave8a-compact-turnbranch-perf.test.js'
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(content, forbiddenRe, `${rel} 命中永久禁用词红线`);
  }
});
