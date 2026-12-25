'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin');
const AGSidebarStatus = require('../src/renderer/sidebar-status');
const AGSidebarRecent = require('../src/renderer/sidebar-recent');

function createDomHarness(initialUrl = 'https://app.local/c/conv-only') {
  const winListeners = new Map();
  const docListeners = new Map();
  const dispatchedWinEvents = [];
  const observers = [];
  const rafQueue = [];
  const timers = [];
  const pushStateCalls = [];
  let getComputedStyleCalls = 0;
  let querySelectorAllCalls = [];
  let nextRafId = 1;
  let nextTimerId = 1;

  function makeClassList(el) {
    const getSet = () => new Set(String(el.className || '').split(/\s+/).filter(Boolean));
    const save = (set) => { el.className = Array.from(set).join(' '); };
    return {
      add(...cls) { const s = getSet(); cls.forEach((c) => c && s.add(c)); save(s); },
      remove(...cls) { const s = getSet(); cls.forEach((c) => s.delete(c)); save(s); },
      contains(c) { return getSet().has(c); },
      toggle(c, force) {
        const s = getSet();
        const next = force === undefined ? !s.has(c) : Boolean(force);
        if (next) s.add(c); else s.delete(c);
        save(s);
        return next;
      }
    };
  }

  function matchSingleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const raw = String(sel || '').trim();
    if (!raw) return false;
    let rest = raw;
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[1].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
      rest = rest.replace(idTok, '');
    }
    const attrRe = /\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const k = m[1].trim();
      const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
      const actual = el.getAttribute(k);
      if (val === undefined) {
        if (actual === null) return false;
      } else if (actual !== val) {
        return false;
      }
    }
    rest = rest.replace(attrRe, '');
    const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const c of clsMatches) {
      if (!el.classList.contains(c.slice(1))) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingleSelector(el, tokens[0])) return true;
      } else if (tokens.length >= 2) {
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

  let doc;

  function createEl(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      disabled: false,
      style: {},
      dataset: {},
      parentElement: null,
      get parentNode() { return this.parentElement; },
      get children() { return children; },
      get childNodes() { return children; },
      get childElementCount() { return children.length; },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get lastChild() { return children[children.length - 1] || null; },
      get nextSibling() {
        if (!this.parentElement) return null;
        const arr = this.parentElement.children;
        const idx = arr.indexOf(this);
        return idx >= 0 ? (arr[idx + 1] || null) : null;
      },
      get previousSibling() {
        if (!this.parentElement) return null;
        const arr = this.parentElement.children;
        const idx = arr.indexOf(this);
        return idx > 0 ? arr[idx - 1] : null;
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      _text: '',
      get textContent() {
        if (children.length === 0) return this._text;
        return this._text + children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        this._text = String(v ?? '');
        for (const c of children) c.parentElement = null;
        children.length = 0;
      },
      set innerHTML(v) {
        this._innerHTML = String(v ?? '');
        if (!v) {
          for (const c of children) c.parentElement = null;
          children.length = 0;
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        if (key === 'id') this.id = val;
        if (key === 'class') this.className = val;
        attrs.set(key, val);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'id' && this.id) return this.id;
        if (key === 'class' && this.className) return this.className;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        return this.getAttribute(k) !== null;
      },
      removeAttribute(k) {
        const key = String(k);
        if (key === 'id') this.id = '';
        if (key === 'class') this.className = '';
        attrs.delete(key);
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
      },
      replaceChildren(...nodes) {
        for (const c of children) c.parentElement = null;
        children.length = 0;
        for (const n of nodes) this.appendChild(n);
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesSelector(this, sel);
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        querySelectorAllCalls.push(String(sel || ''));
        const out = [];
        const walk = (node) => {
          for (const c of node.children) {
            if (matchesSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) {
        const out = this.querySelectorAll(sel);
        return out[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const evt = { target: this, currentTarget: this, preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }, ...ev };
        for (const fn of Array.from(listeners.get(evt.type) || [])) fn(evt);
        return true;
      },
      click(extra = {}) {
        this.dispatchEvent({ type: 'click', ...extra });
      },
      getBoundingClientRect() {
        return { top: 0, left: 0, right: 240, bottom: 32, width: 240, height: 32 };
      }
    };
    el.classList = makeClassList(el);
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observing = false;
      observers.push(this);
    }
    observe() { this.observing = true; }
    disconnect() { this.observing = false; }
    trigger(records) {
      if (this.observing) this.cb(records);
    }
  }

  const parsedInitial = new URL(initialUrl);
  const locationObj = {
    protocol: parsedInitial.protocol,
    origin: parsedInitial.origin,
    pathname: parsedInitial.pathname,
    search: parsedInitial.search,
    href: parsedInitial.href
  };

  function applyUrlUpdate(rawUrl) {
    const resolved = new URL(String(rawUrl || '/'), locationObj.origin);
    locationObj.pathname = resolved.pathname;
    locationObj.search = resolved.search;
    locationObj.href = resolved.href;
  }

  const win = {
    location: locationObj,
    history: {
      pushState(state, title, url) {
        pushStateCalls.push(String(url || ''));
        applyUrlUpdate(url);
      }
    },
    MutationObserver: MockMutationObserver,
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    KeyboardEvent: class MockKeyboardEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.key = init.key || '';
        this.code = init.code || '';
        this.ctrlKey = Boolean(init.ctrlKey);
        this.metaKey = Boolean(init.metaKey);
        this.altKey = Boolean(init.altKey);
        this.shiftKey = Boolean(init.shiftKey);
      }
    },
    getComputedStyle(el) {
      getComputedStyleCalls += 1;
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        overflowY: 'auto'
      };
    },
    matchMedia() {
      return { matches: false };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.push({ id, cb, cancelled: false });
      return id;
    },
    cancelAnimationFrame(id) {
      const item = rafQueue.find((x) => x.id === id);
      if (item) item.cancelled = true;
    },
    setTimeout(cb, ms) {
      const id = nextTimerId++;
      timers.push({ id, cb, ms, cancelled: false });
      return id;
    },
    clearTimeout(id) {
      const item = timers.find((x) => x.id === id);
      if (item) item.cancelled = true;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      dispatchedWinEvents.push(ev);
      for (const fn of Array.from(winListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };

  doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    createElement: createEl,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };
  doc.documentElement = createEl('html');
  doc.head = createEl('head');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);

  function buildDeepChain(rootEl, depth, leafTag = 'code') {
    let cur = rootEl;
    for (let i = 0; i < depth; i += 1) {
      const child = createEl(i === depth - 1 ? leafTag : 'div');
      cur.appendChild(child);
      cur = child;
    }
    return cur;
  }

  function makeSidebarRow(sid, title) {
    const row = createEl('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sid);
    const link = createEl('a');
    link.setAttribute('href', `/c/${encodeURIComponent(sid)}`);
    const titleSpan = createEl('span');
    titleSpan.className = 'truncate';
    titleSpan.textContent = title || sid;
    link.appendChild(titleSpan);
    row.appendChild(link);
    return row;
  }

  return {
    doc,
    win,
    observers,
    dispatchedWinEvents,
    pushStateCalls,
    buildDeepChain,
    makeSidebarRow,
    resetMetrics() {
      getComputedStyleCalls = 0;
      querySelectorAllCalls = [];
      dispatchedWinEvents.length = 0;
    },
    getMetrics() {
      return {
        getComputedStyleCalls,
        querySelectorAllCalls: querySelectorAllCalls.slice()
      };
    },
    flushRaf() {
      const pending = rafQueue.splice(0, rafQueue.length);
      for (const item of pending) {
        if (!item.cancelled) item.cb(Date.now());
      }
    }
  };
}

test('R16-09a: sidebar-quick-pin 双栏右栏深层流式吐字 120Hz 零重扫短路（多实例 conversation-view + sidebarEl O(1) 反向排除 + 32 层回溯）', (t) => {
  const h = createDomHarness('https://app.local/c/left-1+right-1?focused=right-1');
  const sidebarWrap = h.doc.createElement('aside');
  sidebarWrap.setAttribute('data-testid', 'left-sidebar');
  const sidebarList = h.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = h.makeSidebarRow('left-1', 'Left Session');
  sidebarList.appendChild(row1);
  sidebarWrap.appendChild(sidebarList);
  h.doc.body.appendChild(sidebarWrap);

  const leftConv = h.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const rightConv = h.doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightDeepCode = h.buildDeepChain(rightConv, 26, 'code');
  h.doc.body.appendChild(leftConv);
  h.doc.body.appendChild(rightConv);

  const ctrl = AGSidebarQuickPin.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  ctrl.start();
  t.after(() => ctrl.dispose());
  assert.equal(h.observers.length, 1);

  h.observers[0].trigger([{ type: 'childList', target: leftConv, addedNodes: [], removedNodes: [] }]);
  h.resetMetrics();

  for (let i = 0; i < 120; i += 1) {
    const tokenWrapper = h.doc.createElement('span');
    const tokenInner = h.doc.createElement('span');
    tokenInner.textContent = `tok-${i}`;
    tokenWrapper.appendChild(tokenInner);
    h.observers[0].trigger([{
      type: 'childList',
      target: rightDeepCode,
      addedNodes: [tokenWrapper],
      removedNodes: []
    }]);
  }
  const m1 = h.getMetrics();
  assert.equal(
    m1.querySelectorAllCalls.filter((s) => s.includes('conversation-row-sidebar')).length,
    0,
    '双栏右栏 26 层深节点 120 次流式吐字不得触发侧边栏行选择器重扫'
  );
  assert.equal(ctrl.getPerfStats().pendingCount, 0);
  assert.equal(ctrl.getPerfStats().rafScheduled, false);

  const lateRightConv = h.doc.createElement('div');
  lateRightConv.setAttribute('data-testid', 'conversation-view');
  const extremeDeepCell = h.buildDeepChain(lateRightConv, 42, 'td');
  h.doc.body.appendChild(lateRightConv);
  h.resetMetrics();

  for (let i = 0; i < 40; i += 1) {
    const cellBox = h.doc.createElement('div');
    const inner = h.doc.createElement('span');
    cellBox.appendChild(inner);
    h.observers[0].trigger([{
      type: 'childList',
      target: extremeDeepCell,
      addedNodes: [cellBox],
      removedNodes: []
    }]);
  }
  const m2 = h.getMetrics();
  assert.equal(
    m2.querySelectorAllCalls.filter((s) => s.includes('conversation-row-sidebar')).length,
    0,
    '新挂载右栏 42 层深表格吐字应被 sidebarEl O(1) 反向排除直接拦截'
  );
  assert.equal(ctrl.getPerfStats().rafScheduled, false);

  const newRow = h.makeSidebarRow('new-row-1', 'Added Row');
  sidebarList.appendChild(newRow);
  h.observers[0].trigger([{
    type: 'childList',
    target: sidebarList,
    addedNodes: [newRow],
    removedNodes: []
  }]);
  assert.equal(ctrl.getPerfStats().pendingCount, 1, '侧边栏内部新增行必须正常进入增量同步队列');
  assert.equal(ctrl.getPerfStats().rafScheduled, true);

  const hNoSidebar = createDomHarness('https://app.local/c/a+b?focused=b');
  const leftOnly = hNoSidebar.doc.createElement('div');
  leftOnly.setAttribute('data-testid', 'conversation-view');
  hNoSidebar.doc.body.appendChild(leftOnly);

  const ctrlNoSb = AGSidebarQuickPin.createSidebarQuickPinController({
    document: hNoSidebar.doc,
    window: hNoSidebar.win,
    lang: 'zh-CN'
  });
  ctrlNoSb.start();
  t.after(() => ctrlNoSb.dispose());
  hNoSidebar.observers[0].trigger([{ type: 'childList', target: leftOnly, addedNodes: [], removedNodes: [] }]);

  const rightLate = hNoSidebar.doc.createElement('div');
  rightLate.setAttribute('data-testid', 'conversation-view');
  const deep28 = hNoSidebar.buildDeepChain(rightLate, 28, 'code');
  hNoSidebar.doc.body.appendChild(rightLate);
  hNoSidebar.resetMetrics();

  const chunk = hNoSidebar.doc.createElement('div');
  chunk.appendChild(hNoSidebar.doc.createElement('span'));
  hNoSidebar.observers[0].trigger([{
    type: 'childList',
    target: deep28,
    addedNodes: [chunk],
    removedNodes: []
  }]);
  assert.equal(
    hNoSidebar.getMetrics().querySelectorAllCalls.filter((s) => s.includes('conversation-row-sidebar')).length,
    0,
    '无侧边栏容器时 28 层深右栏节点应命中放宽至 32 层的祖先回溯短路'
  );
});

test('R16-09b: sidebar-status 双栏右栏深层流式吐字 120Hz 短路与无损增量感知', (t) => {
  const h = createDomHarness('https://app.local/c/left-2+right-2?focused=right-2');
  const sidebarList = h.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = h.makeSidebarRow('left-2', 'Left');
  sidebarList.appendChild(row1);
  h.doc.body.appendChild(sidebarList);

  const leftConv = h.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const rightConv = h.doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightDeep36 = h.buildDeepChain(rightConv, 36, 'code');
  h.doc.body.appendChild(leftConv);
  h.doc.body.appendChild(rightConv);

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN',
    iconEnabled: true,
    filterBarEnabled: true,
    readStatusMap: () => ({ 'left-2': { status: 'in_progress', updatedAt: 1000, source: 'manual' } })
  });
  ctrl.start();
  t.after(() => ctrl.dispose());
  assert.equal(h.observers.length, 1);

  h.observers[0].trigger([{ type: 'childList', target: leftConv, addedNodes: [], removedNodes: [] }]);
  h.resetMetrics();

  for (let i = 0; i < 120; i += 1) {
    const wrap = h.doc.createElement('div');
    wrap.appendChild(h.doc.createElement('span'));
    h.observers[0].trigger([{
      type: 'childList',
      target: rightDeep36,
      addedNodes: [wrap],
      removedNodes: []
    }]);
  }
  const m = h.getMetrics();
  assert.equal(
    m.querySelectorAllCalls.filter((s) => s.includes('conversation-row-sidebar')).length,
    0,
    'sidebar-status 在双栏右栏 36 层深高频吐字时不得重扫侧边栏行选择器'
  );
  assert.equal(ctrl.getPerfStats().pendingCount, 0);
  assert.equal(ctrl.getPerfStats().rafScheduled, false);

  const addedRow = h.makeSidebarRow('right-2', 'Right');
  sidebarList.appendChild(addedRow);
  h.observers[0].trigger([{
    type: 'childList',
    target: sidebarList,
    addedNodes: [addedRow],
    removedNodes: []
  }]);
  assert.equal(ctrl.getPerfStats().pendingCount, 1);
  assert.equal(ctrl.getPerfStats().rafScheduled, true);
});

test('R16-09c: sidebar-quick-pin 与 sidebar-status 移除纯 Shift 释放扫描，大写/标点打字零 getComputedStyle 重排，Control/Meta/Alt 释放保持自愈', (t) => {
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: 'Shift', code: 'ShiftLeft' }), false);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: 'Shift', code: 'ShiftRight' }), false);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: '', code: 'ShiftLeft' }), false);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: '', code: 'ShiftRight' }), false);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: 'Control', code: 'ControlLeft' }), true);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: 'Meta', code: 'MetaRight' }), true);
  assert.equal(AGSidebarQuickPin.isModifierKeyReleaseEvent({ key: 'Alt', code: 'AltLeft' }), true);

  const h1 = createDomHarness();
  const badge1 = h1.doc.createElement('span');
  badge1.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  badge1.className = 'agy-row-shortcut-badge';
  h1.doc.body.appendChild(badge1);

  const qpCtrl = AGSidebarQuickPin.createSidebarQuickPinController({
    document: h1.doc,
    window: h1.win,
    lang: 'zh-CN'
  });
  qpCtrl.start();
  t.after(() => qpCtrl.dispose());
  h1.resetMetrics();

  h1.win.dispatchEvent({ type: 'keyup', key: 'Shift', code: 'ShiftLeft', ctrlKey: false, metaKey: false });
  h1.win.dispatchEvent({ type: 'keyup', key: 'Shift', code: 'ShiftRight', ctrlKey: false, metaKey: false });
  assert.equal(h1.getMetrics().getComputedStyleCalls, 0, 'quick-pin 松开 Shift 不得触发 getComputedStyle 同步重排');
  assert.equal(
    h1.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length,
    0
  );

  h1.win.dispatchEvent({ type: 'keyup', key: 'Alt', code: 'AltLeft', ctrlKey: false, metaKey: false });
  assert.equal(
    h1.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length,
    1,
    'quick-pin 松开 Alt 必须继续触发快捷键徽章自愈'
  );

  const h2 = createDomHarness();
  const badge2 = h2.doc.createElement('span');
  badge2.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  badge2.className = 'agy-row-shortcut-badge';
  h2.doc.body.appendChild(badge2);
  h2.win.AGSidebarQuickPin = AGSidebarQuickPin;

  const stCtrl = AGSidebarStatus.createSidebarStatusController({
    document: h2.doc,
    window: h2.win,
    lang: 'zh-CN',
    iconEnabled: true,
    filterBarEnabled: false,
    readStatusMap: () => ({})
  });
  stCtrl.start();
  t.after(() => stCtrl.dispose());
  h2.resetMetrics();

  h2.win.dispatchEvent({ type: 'keyup', key: 'Shift', code: 'ShiftLeft', ctrlKey: false, metaKey: false });
  h2.win.dispatchEvent({ type: 'keyup', key: 'Shift', code: 'ShiftRight', ctrlKey: false, metaKey: false });
  assert.equal(h2.getMetrics().getComputedStyleCalls, 0, 'sidebar-status 松开 Shift 不得触发 getComputedStyle 同步重排');
  assert.equal(
    h2.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length,
    0
  );

  h2.win.dispatchEvent({ type: 'keyup', key: 'Control', code: 'ControlRight', ctrlKey: false, metaKey: false });
  assert.equal(
    h2.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length,
    1,
    'sidebar-status 松开 Control 必须继续触发快捷键徽章自愈'
  );
});

test('R16-10a: sidebar-status navigateToConversation 与 sidebar-recent navigateToSession 双栏分屏无损跳转', () => {
  const h1 = createDomHarness('https://app.local/c/conv-left+conv-right?focused=conv-right&project=proj-a');
  const routerCalls = [];
  const fakeRouter = {
    state: {
      location: {
        pathname: '/c/conv-left+conv-right',
        search: { focused: 'conv-right', project: 'proj-a' }
      }
    },
    navigate(opts) {
      routerCalls.push(opts);
      return Promise.resolve();
    }
  };

  assert.equal(AGSidebarStatus.navigateToConversation(h1.doc, h1.win, 'conv-target', { router: fakeRouter }), true);
  assert.equal(routerCalls.length, 1);
  assert.equal(routerCalls[0].to, '/c/$cascadeId');
  assert.equal(routerCalls[0].params.cascadeId, 'conv-left+conv-target', '未打开会话仅替换当前 focused 窗格，保留左栏');
  assert.deepEqual(
    routerCalls[0].search({ focused: 'conv-right', project: 'proj-a' }),
    { focused: 'conv-target', project: 'proj-a' }
  );

  assert.equal(AGSidebarStatus.navigateToConversation(h1.doc, h1.win, 'conv-left', { router: fakeRouter }), true);
  assert.equal(routerCalls.length, 2);
  assert.equal(routerCalls[1].params.cascadeId, 'conv-left+conv-right', '目标会话已在左栏时不得覆盖双栏，仅切换 focused');
  assert.deepEqual(
    routerCalls[1].search({ focused: 'conv-right', project: 'proj-a' }),
    { focused: 'conv-left', project: 'proj-a' }
  );

  const h2 = createDomHarness('https://app.local/c/conv-left+_new?focused=_new');
  let popstateCount = 0;
  h2.win.addEventListener('popstate', () => { popstateCount += 1; });

  assert.equal(AGSidebarStatus.navigateToConversation(h2.doc, h2.win, 'conv-fresh', null), true);
  assert.equal(h2.win.location.pathname, '/c/conv-left+conv-fresh');
  assert.equal(h2.win.location.search, '?focused=conv-fresh');
  assert.equal(popstateCount, 1);

  assert.equal(AGSidebarStatus.navigateToConversation(h2.doc, h2.win, 'conv-left', null), true);
  assert.equal(h2.win.location.pathname, '/c/conv-left+conv-fresh');
  assert.equal(h2.win.location.search, '?focused=conv-left');
  assert.equal(popstateCount, 2, '仅切换 focused 参数时 pathname 相同也必须 pushState 并派发 popstate');

  const h3 = createDomHarness('https://app.local/c/conv-single');
  assert.equal(AGSidebarStatus.navigateToConversation(h3.doc, h3.win, 'conv-next', null), true);
  assert.equal(h3.win.location.pathname, '/c/conv-next');
  assert.equal(h3.win.location.search, '');

  const hRecent = createDomHarness('https://app.local/c/sess-left+sess-right?focused=sess-left');
  const recentWrap = hRecent.doc.createElement('div');
  const sidebarList = hRecent.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  recentWrap.appendChild(sidebarList);
  hRecent.doc.body.appendChild(recentWrap);

  const recentPopstates = [];
  hRecent.win.addEventListener('popstate', () => recentPopstates.push(hRecent.win.location.pathname + hRecent.win.location.search));

  const savedGlobalStatus = globalThis.AGSidebarStatus;
  globalThis.AGSidebarStatus = undefined;
  let recentCtrl = null;
  try {
    recentCtrl = AGSidebarRecent.createSidebarRecentController({
      document: hRecent.doc,
      window: hRecent.win,
      lang: 'zh-CN',
      enabled: true,
      limit: 5,
      readStatusMap: () => ({}),
      getFallbackCandidates: () => [
        { id: 'sess-unmounted', title: 'Unmounted Target', lastActiveMs: 9000 },
        { id: 'sess-right', title: 'Right Pane Session', lastActiveMs: 8000 },
        { id: 'sess-left', title: 'Left Pane Session', lastActiveMs: 7000 }
      ]
    });
    recentCtrl.start();

    const recentRows = Array.from(hRecent.doc.querySelectorAll('[data-ag-recent-row="true"]'));
    const unmountedBtn = recentRows.find((r) => r.getAttribute('data-cascade-id') === 'sess-unmounted');
    const rightBtn = recentRows.find((r) => r.getAttribute('data-cascade-id') === 'sess-right');
    assert.ok(unmountedBtn, '最近会话应渲染未挂载于虚拟滚动列表的会话行');
    assert.ok(rightBtn, '最近会话应渲染右栏会话行');

    rightBtn.click();
    assert.equal(
      hRecent.win.location.pathname + hRecent.win.location.search,
      '/c/sess-left+sess-right?focused=sess-right',
      'sidebar-recent 独立模式下点击另一栏已打开会话时应仅切换 focused 保持双栏'
    );

    unmountedBtn.click();
    assert.equal(
      hRecent.win.location.pathname + hRecent.win.location.search,
      '/c/sess-left+sess-unmounted?focused=sess-unmounted',
      'sidebar-recent 独立模式下点击未挂载会话时应仅替换当前 focused 右栏并保留左栏'
    );
    assert.equal(recentPopstates.length, 2);
  } finally {
    recentCtrl?.dispose();
    globalThis.AGSidebarStatus = savedGlobalStatus;
  }

  const hRecentRouter = createDomHarness('https://app.local/c/pane-a+pane-b?focused=pane-b');
  const recentRouterWrap = hRecentRouter.doc.createElement('div');
  const recentRouterList = hRecentRouter.doc.createElement('div');
  recentRouterList.setAttribute('data-testid', 'conversation-list-sidebar');
  recentRouterList.appendChild(hRecentRouter.makeSidebarRow('pane-a', 'Pane A'));
  recentRouterWrap.appendChild(recentRouterList);
  hRecentRouter.doc.body.appendChild(recentRouterWrap);
  const recentRouterCalls = [];
  const tsrRouter = {
    state: {
      location: {
        pathname: '/c/pane-a+pane-b',
        search: { focused: 'pane-b', project: 'proj-r' }
      }
    },
    navigate(opts) {
      recentRouterCalls.push(opts);
      return Promise.resolve();
    }
  };
  hRecentRouter.win.__TSR_ROUTER__ = tsrRouter;
  recentRouterList.__reactFiber$test = {
    memoizedProps: {
      store: {
        getState: () => ({
          trajectorySummaries: {
            summaries: {
              'pane-c': { summary: 'Pane C', lastModifiedTime: 9500 },
              'pane-a': { summary: 'Pane A', lastModifiedTime: 8500 }
            }
          }
        })
      },
      router: tsrRouter
    },
    return: null
  };
  const recentRouterCtrl = AGSidebarRecent.createSidebarRecentController({
    document: hRecentRouter.doc,
    window: hRecentRouter.win,
    lang: 'zh-CN',
    enabled: true,
    limit: 5,
    readStatusMap: () => ({})
  });
  recentRouterCtrl.start();
  const paneCBtn = Array.from(hRecentRouter.doc.querySelectorAll('[data-ag-recent-row="true"]'))
    .find((r) => r.getAttribute('data-cascade-id') === 'pane-c');
  assert.ok(paneCBtn, '最近会话应渲染未挂载会话 pane-c');
  paneCBtn.click();
  assert.equal(recentRouterCalls.length, 1);
  assert.equal(recentRouterCalls[0].params.cascadeId, 'pane-a+pane-c');
  assert.deepEqual(
    recentRouterCalls[0].search({ focused: 'pane-b', project: 'proj-r' }),
    { focused: 'pane-c', project: 'proj-r' }
  );
  recentRouterCtrl.dispose();
});

test('R16-10b: sidebar-status applyFilterToRows 完整状态签名增量广播与 clearFilter/removeFilterBar 卸载恢复 sidebar-recent', (t) => {
  const h = createDomHarness('https://app.local/c/s1');
  const sidebarWrap = h.doc.createElement('div');
  const sidebarList = h.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const r1 = h.makeSidebarRow('s1', 'One');
  const r2 = h.makeSidebarRow('s2', 'Two');
  const r3 = h.makeSidebarRow('s3', 'Three');
  const r4 = h.makeSidebarRow('s4', 'Four');
  sidebarList.appendChild(r1);
  sidebarList.appendChild(r2);
  sidebarList.appendChild(r3);
  sidebarList.appendChild(r4);
  sidebarWrap.appendChild(sidebarList);
  h.doc.body.appendChild(sidebarWrap);

  const statusMap = {
    s1: { status: 'in_progress', updatedAt: 4000, source: 'manual' },
    s2: { status: 'in_progress', updatedAt: 3000, source: 'manual' },
    s3: { status: 'in_progress', updatedAt: 2000, source: 'manual' },
    s4: { status: 'in_review', updatedAt: 1000, source: 'manual' }
  };

  const broadcastEvents = [];
  h.win.addEventListener('ag-sidebar-filter-rendered', (ev) => {
    broadcastEvents.push({ ...(ev?.detail || {}) });
  });

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN',
    iconEnabled: true,
    filterBarEnabled: true,
    recentLimit: 2,
    recentSyncFilterLimit: false,
    readStatusMap: () => statusMap
  });

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN',
    enabled: true,
    limit: 5,
    readStatusMap: () => statusMap,
    getCollectorSessionMeta: () => new Map([
      ['s1', { title: 'One', updatedAt: 4000 }],
      ['s2', { title: 'Two', updatedAt: 3000 }],
      ['s3', { title: 'Three', updatedAt: 2000 }],
      ['s4', { title: 'Four', updatedAt: 1000 }]
    ])
  });

  statusCtrl.start();
  recentCtrl.start();
  t.after(() => {
    recentCtrl.dispose();
    statusCtrl.dispose();
  });

  const recentSectionBefore = h.doc.querySelector('[data-testid="ag-sidebar-recent-section"]');
  assert.ok(recentSectionBefore && recentSectionBefore.hidden === false, '初始未筛选时最近会话区应正常显示');

  broadcastEvents.length = 0;
  statusCtrl.setSelectedStatuses(['in_progress']);
  assert.equal(broadcastEvents.length, 1, '首次开启非 overlay 筛选应广播一次 active=true');
  assert.equal(broadcastEvents[0].active, true);
  assert.equal(broadcastEvents[0].count, 3);

  const recentSectionYielded = h.doc.querySelector('[data-testid="ag-sidebar-recent-section"]');
  assert.ok(!recentSectionYielded || recentSectionYielded.hidden === true, '筛选激活后 sidebar-recent 应退让隐藏');

  statusCtrl.syncAll();
  assert.equal(broadcastEvents.length, 1, '相同筛选状态签名重复 syncAll 不得冗余广播');

  statusCtrl.toggleRecentFilterTruncate();
  assert.equal(broadcastEvents.length, 2, '切换最近 N 条截断开关改变状态签名必须增量广播');
  assert.equal(broadcastEvents[1].active, true);
  assert.equal(broadcastEvents[1].count, 2);
  assert.equal(broadcastEvents[1].recentTruncated, true);

  statusCtrl.setSelectedStatuses(['in_review']);
  assert.equal(broadcastEvents.length, 3, '筛选状态从 in_progress 切为 in_review 必须增量广播');
  assert.equal(broadcastEvents[2].active, true);
  assert.equal(broadcastEvents[2].count, 1);

  statusCtrl.setConfig({ filterBarEnabled: false });
  assert.equal(broadcastEvents.length, 4, '关闭卸载筛选栏（removeFilterBar）必须可靠派发 active=false');
  assert.equal(broadcastEvents[3].active, false);

  const recentSectionAfterDisable = h.doc.querySelector('[data-testid="ag-sidebar-recent-section"]');
  assert.ok(
    recentSectionAfterDisable && recentSectionAfterDisable.hidden === false,
    '筛选栏关闭卸载后 sidebar-recent 必须立即解除退让并恢复显示，严禁粘滞隐藏'
  );

  statusCtrl.setConfig({ filterBarEnabled: true });
  broadcastEvents.length = 0;
  statusCtrl.setSelectedStatuses(['in_progress']);
  assert.equal(broadcastEvents.length, 1);
  assert.equal(broadcastEvents[0].active, true);
  assert.equal(h.doc.querySelector('[data-testid="ag-sidebar-recent-section"]')?.hidden, true);

  statusCtrl.clearFilter();
  assert.equal(broadcastEvents.length, 2, 'clearFilter 必须可靠派发 active=false');
  assert.equal(broadcastEvents[1].active, false);
  const recentSectionAfterClear = h.doc.querySelector('[data-testid="ag-sidebar-recent-section"]');
  assert.ok(
    recentSectionAfterClear && recentSectionAfterClear.hidden === false,
    'clearFilter 后 sidebar-recent 必须立即恢复显示'
  );
});
