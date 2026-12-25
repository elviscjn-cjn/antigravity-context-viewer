'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ctxBreakdown = require('../src/renderer/ctx-breakdown');
const hstripNav = require('../src/renderer/hstrip-nav');
const planRedesign = require('../src/renderer/plan-page-redesign');
const core = require('../lib/meter-core');

function createSimpleDom() {
  const createEl = (doc, tag) => {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    let _className = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      children: [],
      style: {},
      textContent: '',
      title: '',
      hidden: false,
      isConnected: true,
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
      },
      classList: {
        add(...names) {
          for (const n of names) { if (n) classSet.add(n); }
          _className = Array.from(classSet).join(' ');
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
          _className = Array.from(classSet).join(' ');
        },
        toggle(n, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(n);
          if (on) classSet.add(n);
          else classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          return on;
        },
        contains(n) { return classSet.has(n); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = el;
        child.parentElement = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentNode) {
          const idx = el.parentNode.children.indexOf(el);
          if (idx >= 0) el.parentNode.children.splice(idx, 1);
          el.parentNode = null;
          el.parentElement = null;
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const arr = listeners.get(ev.type) || [];
        for (const fn of arr.slice()) fn(ev);
      },
      getListenerCount(type) {
        return (listeners.get(type) || []).length;
      },
      getRootNode() { return doc; },
      querySelector() { return null; }
    };
    return el;
  };
  const doc = {
    nodeType: 9,
    hidden: false,
    _listeners: new Map(),
    createElement(tag) { return createEl(doc, tag); },
    getElementById() { return null; },
    querySelector() { return null; },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, []);
      doc._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = doc._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getListenerCount(type) {
      return (doc._listeners.get(type) || []).length;
    },
    dispatchEvent(ev) {
      for (const fn of (doc._listeners.get(ev.type) || []).slice()) fn(ev);
    }
  };
  doc.head = createEl(doc, 'head');
  doc.body = createEl(doc, 'body');
  doc.documentElement = createEl(doc, 'html');
  return doc;
}

function createPlanDomHarness() {
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;

  function matchesSelector(node, sel) {
    if (!node || !sel) return false;
    const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.some((p) => matchesSelector(node, p));
    let rem = sel;
    const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(sel)) !== null) {
      const av = node.getAttribute(am[1]);
      if (av === null || (am[2] !== undefined && av !== am[2])) return false;
      rem = rem.replace(am[0], '');
    }
    const idM = rem.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (node.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!node.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && node.tagName !== tag.toUpperCase()) return false;
    return true;
  }

  function parseHtmlInto(parent, html) {
    parent.children.length = 0;
    const raw = String(html || '');
    if (!raw.trim()) return;
    const stack = [parent];
    const tokenRe = /<(\/)?([a-zA-Z0-9-]+)([^>]*?)(\/)?>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
      const cur = stack[stack.length - 1];
      if (m[5] !== undefined) {
        if (m[5]) cur._textParts.push(m[5]);
        continue;
      }
      const isClose = Boolean(m[1]);
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = Boolean(m[4]) || /^(input|br|hr|img|path|circle|rect|ellipse|polygon)$/i.test(tag);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const node = createEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        node.setAttribute(am[1], am[2] !== undefined ? am[2] : '');
      }
      cur.appendChild(node);
      if (!selfClose) stack.push(node);
    }
  }

  function createEl(tagName = 'div', id = '') {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _className = '';
    let _rawInnerHtml = '';
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      id: '',
      parentNode: null,
      parentElement: null,
      children: [],
      _textParts: [],
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      title: '',
      tabIndex: 0,
      scrollTop: 0,
      scrollLeft: 0,
      scrollWidth: 420,
      clientWidth: 200,
      scrollHeight: 400,
      clientHeight: 240,
      offsetWidth: 100,
      isConnected: true,
      style: {
        display: '',
        opacity: '',
        left: '',
        top: '',
        width: '',
        transform: '',
        transition: '',
        filter: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { styleProps.delete(k); delete this[k]; },
        getPropertyValue(k) { return styleProps.get(k) || this[k] || ''; }
      },
      get firstChild() { return node.children[0] || null; },
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', _className);
      },
      classList: {
        add(...names) {
          for (const n of names) { if (n) classSet.add(n); }
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        toggle(n, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(n);
          if (on) classSet.add(n);
          else classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
          return on;
        },
        contains(n) { return classSet.has(n); }
      },
      get textContent() {
        return node._textParts.join('') + node.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        node.children.length = 0;
        node._textParts = [String(v ?? '')];
        _rawInnerHtml = String(v ?? '');
      },
      get innerHTML() { return _rawInnerHtml; },
      set innerHTML(v) {
        _rawInnerHtml = String(v ?? '');
        node._textParts = [];
        parseHtmlInto(node, _rawInnerHtml);
      },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id') node.id = sv;
        else if (k === 'class') node.className = sv;
        else if (k === 'title') node.title = sv;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        const idx = node.children.indexOf(ref);
        if (idx >= 0) node.children.splice(idx, 0, child);
        else node.children.push(child);
        return child;
      },
      remove() {
        if (node.parentNode) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
          node.parentNode = null;
          node.parentElement = null;
        }
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      getRootNode() {
        let cur = node;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      getBoundingClientRect() {
        return { top: 80, left: 40, right: 260, bottom: 112, width: 220, height: 32 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      getListenerCount(type) {
        return (listeners.get(type) || []).length;
      },
      dispatch(type, ev = {}) {
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          _stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          composedPath() {
            const p = [];
            let cur = this.target;
            while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
            p.push(doc);
            return p;
          },
          ...ev
        };
        const arr = listeners.get(type) || [];
        for (const fn of arr.slice()) fn(eventObj);
        return eventObj;
      },
      focus() { activeElement = node; }
    };
    if (id) node.setAttribute('id', id);
    return node;
  }

  const head = createEl('head');
  const body = createEl('body');
  const documentElement = createEl('html');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const doc = {
    nodeType: 9,
    head,
    body,
    documentElement,
    get activeElement() { return activeElement; },
    createElement(tag) { return createEl(tag); },
    createDocumentFragment() {
      const f = createEl('#fragment');
      f.nodeType = 11;
      return f;
    },
    addEventListener(type, fn, capture = false) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      const isCap = typeof capture === 'object' ? Boolean(capture?.capture) : Boolean(capture);
      docListeners.get(type).push({ fn, capture: isCap });
    },
    removeEventListener(type, fn, capture = false) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const isCap = typeof capture === 'object' ? Boolean(capture?.capture) : Boolean(capture);
      const idx = arr.findIndex((entry) => entry.fn === fn && entry.capture === isCap);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    },
    dispatchDocEvent(type, ev = {}) {
      const target = ev.target || body;
      const eventObj = {
        type,
        target,
        currentTarget: doc,
        defaultPrevented: false,
        _stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        composedPath() {
          const p = [];
          let cur = target;
          while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
          p.push(doc);
          return p;
        },
        ...ev
      };
      for (const entry of (docListeners.get(type) || []).slice()) {
        entry.fn(eventObj);
        if (eventObj._stopped) break;
      }
      return eventObj;
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    },
    getComputedStyle() {
      return { getPropertyValue: () => '' };
    },
    dispatchEvent() {}
  };

  function makePlanScopeDom(prefix) {
    const scopeRoot = createEl('div', `${prefix}-scope`);
    body.appendChild(scopeRoot);
    const map = new Map();
    const ids = [
      'plan-summary-bar',
      'plan-detail-card',
      'plan-summary-price-badge',
      'plan-multiplier-bar',
      'plan-summary-tier-badge',
      'plan-detail-tier-badge',
      'plan-mult-tier-badge',
      'plan-mult-label',
      'plan-mult-val',
      'direct-country-wrap',
      'direct-country-trigger',
      'direct-region-wrap',
      'direct-region-trigger',
      'direct-currency-wrap',
      'direct-currency-trigger'
    ];
    for (const id of ids) {
      const el = createEl(id.endsWith('trigger') ? 'button' : 'div', id);
      if (id.endsWith('trigger')) el.classList.add('ag-dropdown-trigger');
      scopeRoot.appendChild(el);
      map.set(id, el);
    }
    return { scopeRoot, getEl: (id) => map.get(id) || null, map };
  }

  return { doc, win, createEl, makePlanScopeDom, getActiveElement: () => activeElement };
}

test('R20-06.1: 多个未知上下文分组生成唯一稳定子键且构成条零互踩零蒸发，同 key 分段精确聚合', () => {
  ctxBreakdown.clearBreakdownCache();
  const dbContext = {
    usedTokens: 10000,
    maxTokens: 10000,
    groups: [
      { label: 'Chat Messages', tokens: 4000, children: [] },
      { label: 'Custom Alpha', tokens: 2500, children: [{ label: 'alpha_doc', tokens: 2500 }] },
      { label: 'Custom Beta', tokens: 2000, children: [{ label: 'beta_doc', tokens: 2000 }] },
      { label: 'Workspace Cache', tokens: 1500, children: [] }
    ]
  };
  const view = ctxBreakdown.normalizeDbContext(dbContext, 'zh-CN');
  assert.ok(view);
  assert.equal(view.groups.length, 4);
  const keys = view.groups.map((g) => g.key);
  assert.equal(new Set(keys).size, 4);
  assert.ok(keys.includes('other:custom alpha'));
  assert.ok(keys.includes('other:custom beta'));
  assert.ok(keys.includes('other:workspace cache'));

  const doc = createSimpleDom();
  const barEl = doc.createElement('div');
  const legendEl = doc.createElement('div');
  doc.body.appendChild(barEl);
  doc.body.appendChild(legendEl);

  const report = ctxBreakdown.patchBreakdownBarAndLegend(barEl, legendEl, view.groups, {
    budget: 10000,
    used: 10000
  });
  assert.equal(barEl.children.length, 4);
  assert.equal(legendEl.children.length, 4);
  assert.equal(report.createdSegments, 4);
  const totalWidthFromView = barEl.children.reduce((acc, node) => acc + parseFloat(node.style.width), 0);
  assert.equal(Math.round(totalWidthFromView), 100);

  const dupBarEl = doc.createElement('div');
  const dupLegendEl = doc.createElement('div');
  doc.body.appendChild(dupBarEl);
  doc.body.appendChild(dupLegendEl);

  const dupSegments = [
    { key: 'messages', label: 'Messages', tokens: 4000 },
    { key: 'other', label: 'Other A', tokens: 2500 },
    { key: 'other', label: 'Other B', tokens: 3500 }
  ];
  const dupReport = ctxBreakdown.patchBreakdownBarAndLegend(dupBarEl, dupLegendEl, dupSegments, {
    budget: 10000,
    used: 10000
  });
  assert.equal(dupBarEl.children.length, 2);
  assert.equal(dupLegendEl.children.length, 2);
  assert.equal(dupReport.segments.length, 2);
  const otherSeg = dupReport.segments.find((s) => s.key === 'other');
  assert.ok(otherSeg);
  assert.equal(otherSeg.tokens, 6000);
  assert.equal(otherSeg.widthStr, '60%');
  assert.equal(otherSeg.pctStr, '60.0%');
  const dupTotalWidth = dupBarEl.children.reduce((acc, node) => acc + parseFloat(node.style.width), 0);
  assert.equal(Math.round(dupTotalWidth), 100);

  const explicitBarEl = doc.createElement('div');
  const explicitLegendEl = doc.createElement('div');
  const explicitReport = ctxBreakdown.patchBreakdownBarAndLegend(explicitBarEl, explicitLegendEl, [
    { key: 'other', label: 'X', tokens: 100, widthPct: 12.5, pct: 12.5 },
    { key: 'other', label: 'Y', tokens: 300, widthPct: 37.5, pct: 37.5 }
  ], { budget: 800, used: 800 });
  assert.equal(explicitBarEl.children.length, 1);
  assert.equal(explicitReport.segments[0].widthStr, '50%');
  assert.equal(explicitReport.segments[0].pctStr, '50.0%');
});

test('R20-06.2: mapDbContextToCategories 动态响应活跃语言纳入缓存签名并返回浅拷贝防篡改', () => {
  ctxBreakdown.clearBreakdownCache();
  const prevLang = globalThis.__AG_PANEL_LANG__;
  try {
    const dbCtx = {
      usedTokens: 5000,
      maxTokens: 10000,
      groups: [
        { label: 'Plugins', tokens: 1200, children: [] },
        { label: 'Chat Messages', tokens: 3800, children: [{ label: '1: USER_INPUT', tokens: 800 }] }
      ]
    };

    globalThis.__AG_PANEL_LANG__ = 'en';
    const enRes = ctxBreakdown.mapDbContextToCategories(dbCtx);
    assert.ok(enRes);
    assert.equal(enRes.groups.find((g) => g.key === 'plugins').displayLabel, 'Plugins');
    assert.equal(enRes.groups.find((g) => g.key === 'messages').displayLabel, 'Chat messages');

    globalThis.__AG_PANEL_LANG__ = 'zh-TW';
    const twRes = ctxBreakdown.mapDbContextToCategories(dbCtx);
    assert.equal(twRes.groups.find((g) => g.key === 'plugins').displayLabel, '外掛');
    assert.equal(twRes.groups.find((g) => g.key === 'messages').displayLabel, '對話訊息');

    const explicitCn = ctxBreakdown.mapDbContextToCategories(dbCtx, 'zh-CN');
    assert.equal(explicitCn.groups.find((g) => g.key === 'plugins').displayLabel, '插件');

    enRes.items.push({ key: 'tampered', tokens: 99999, median: 99999, count: 1, estimated: false });
    enRes.items[0].tokens = 1;
    enRes.groups.pop();

    const enResAgain = ctxBreakdown.mapDbContextToCategories(dbCtx, 'en');
    assert.notStrictEqual(enResAgain, enRes);
    assert.notStrictEqual(enResAgain.items, enRes.items);
    assert.notStrictEqual(enResAgain.groups, enRes.groups);
    assert.equal(enResAgain.items.some((it) => it.key === 'tampered'), false);
    assert.equal(enResAgain.groups.length, 2);
    assert.equal(enResAgain.totalTokens, 5000);
  } finally {
    if (prevLang === undefined) delete globalThis.__AG_PANEL_LANG__;
    else globalThis.__AG_PANEL_LANG__ = prevLang;
  }
});

test('R20-07.1: handleHorizontalWheelEvent 120Hz 单帧 rAF 合并读写与 RTL/脱树安全取消', () => {
  const rafQueue = [];
  let cancelledIds = [];
  let nextRafId = 1;
  const win = {
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      cancelledIds.push(id);
      const idx = rafQueue.findIndex((x) => x.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    getComputedStyle() { return { direction: 'ltr' }; }
  };
  const doc = { defaultView: win, documentElement: { getAttribute: () => null }, body: { getAttribute: () => null } };

  let swReads = 0;
  let cwReads = 0;
  let slReads = 0;
  let scrollToCalls = 0;
  let internalScrollLeft = 0;
  const attrs = new Map();
  const stripEl = {
    ownerDocument: doc,
    isConnected: true,
    get scrollWidth() { swReads += 1; return 800; },
    get clientWidth() { cwReads += 1; return 200; },
    get scrollLeft() { slReads += 1; return internalScrollLeft; },
    set scrollLeft(v) { internalScrollLeft = v; },
    scrollTo({ left }) {
      scrollToCalls += 1;
      internalScrollLeft = left;
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    addEventListener(type, fn) { this._wheelFn = fn; },
    removeEventListener() { this._wheelFn = null; }
  };

  const dispose = hstripNav.bindHorizontalWheelScroll(stripEl);
  for (let i = 0; i < 8; i += 1) {
    let prevented = false;
    stripEl._wheelFn({
      deltaX: 0,
      deltaY: 30,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      preventDefault() { prevented = true; },
      stopPropagation() {}
    });
    assert.equal(prevented, true);
  }
  assert.equal(swReads, 1);
  assert.equal(cwReads, 1);
  assert.equal(slReads, 1);
  assert.equal(scrollToCalls, 0);
  assert.equal(rafQueue.length, 1);
  assert.equal(internalScrollLeft, 0);

  rafQueue.shift().cb();
  assert.equal(scrollToCalls, 1);
  assert.equal(internalScrollLeft, 240);

  stripEl._wheelFn({ deltaX: 0, deltaY: 500, deltaMode: 0, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} });
  stripEl._wheelFn({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} });
  assert.equal(rafQueue.length, 1);
  rafQueue.shift().cb();
  assert.equal(internalScrollLeft, 500);

  stripEl._wheelFn({ deltaX: 0, deltaY: 40, deltaMode: 0, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} });
  assert.equal(rafQueue.length, 1);
  dispose();
  assert.equal(cancelledIds.length, 1);
  assert.equal(rafQueue.length, 0);
  assert.equal(internalScrollLeft, 500);
});

test('R20-07.2: enhanceHorizontalStrip 外层祖先替换脱树时在 resize 与 ResizeObserver 入口自动自毁', () => {
  const winListeners = new Map();
  const win = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    },
    dispatch(type) {
      for (const fn of (winListeners.get(type) || []).slice()) fn({ type });
    }
  };

  let resizeObsDisconnected = 0;
  let resizeObsCallback = null;
  const prevResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class MockResizeObserver {
    constructor(cb) { resizeObsCallback = cb; }
    observe() {}
    disconnect() { resizeObsDisconnected += 1; }
  };

  try {
    const doc = createSimpleDom();
    doc.defaultView = win;
    const ancestor = doc.createElement('div');
    const strip = doc.createElement('div');
    strip.scrollWidth = 500;
    strip.clientWidth = 200;
    strip.scrollLeft = 0;
    ancestor.appendChild(strip);
    doc.body.appendChild(ancestor);

    const handle = hstripNav.enhanceHorizontalStrip(strip, { doc, win, showButtons: false });
    assert.equal(handle.disposed, false);
    assert.equal(win.getListenerCount('resize'), 1);
    assert.equal(win.getListenerCount('ag-host-theme-palette-change'), 1);
    assert.equal(doc.getListenerCount('visibilitychange'), 1);

    strip.isConnected = false;
    win.dispatch('resize');
    assert.equal(handle.disposed, true);
    assert.equal(win.getListenerCount('resize'), 0);
    assert.equal(win.getListenerCount('ag-host-theme-palette-change'), 0);
    assert.equal(doc.getListenerCount('visibilitychange'), 0);
    assert.equal(resizeObsDisconnected, 1);

    const strip2 = doc.createElement('div');
    strip2.scrollWidth = 500;
    strip2.clientWidth = 200;
    strip2.scrollLeft = 0;
    ancestor.appendChild(strip2);
    const handle2 = hstripNav.enhanceHorizontalStrip(strip2, { doc, win, showButtons: false });
    assert.equal(handle2.disposed, false);
    strip2.isConnected = false;
    resizeObsCallback();
    assert.equal(handle2.disposed, true);
    assert.equal(win.getListenerCount('resize'), 0);
    assert.equal(resizeObsDisconnected, 2);
  } finally {
    if (prevResizeObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = prevResizeObserver;
  }
});

test('R20-08.1: 双套餐页控制器实例并存独立收起与销毁隔离，且保留 IME 守卫与移除全局锁', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'), 'utf8');
  assert.doesNotMatch(src, /_agPlanWheelDocBound|_agPlanResizeBound/);
  assert.match(src, /e\.isComposing\s*\|\|\s*e\.keyCode\s*===\s*229/);

  const harness = createPlanDomHarness();
  const scopeA = harness.makePlanScopeDom('main');
  const scopeB = harness.makePlanScopeDom('profile');
  const sampleStatus = {
    planTierKey: 'pro',
    tierName: 'Pro',
    accountRegion: 'US',
    subscriptionCountry: 'US',
    subscriptionCurrency: 'USD',
    priceMode: 'catalog'
  };

  const ctrlA = planRedesign.createPlanPageRedesignController({
    win: harness.win,
    doc: harness.doc,
    getEl: scopeA.getEl,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getTheme: () => 'dark',
    getPlanStatus: () => sampleStatus
  });
  const ctrlB = planRedesign.createPlanPageRedesignController({
    win: harness.win,
    doc: harness.doc,
    getEl: scopeB.getEl,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getTheme: () => 'dark',
    getPlanStatus: () => sampleStatus
  });

  ctrlA.bindDomEvents();
  ctrlB.bindDomEvents();
  assert.equal(harness.doc.getListenerCount('click'), 2);
  assert.equal(harness.doc.getListenerCount('keydown'), 2);
  assert.equal(harness.win.getListenerCount('resize'), 2);

  ctrlB.openWheel('country', scopeB.getEl('direct-region-trigger'));
  assert.ok(ctrlB.getActiveWheel());
  harness.doc.dispatchDocEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229 });
  assert.ok(ctrlB.getActiveWheel());
  harness.doc.dispatchDocEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrlB.getActiveWheel(), null);

  ctrlB.openWheel('currency', scopeB.getEl('direct-currency-trigger'));
  assert.ok(ctrlB.getActiveWheel());
  const outsideEl = harness.createEl('div', 'outside-blank');
  harness.doc.body.appendChild(outsideEl);
  harness.doc.dispatchDocEvent('pointerdown', { target: outsideEl });
  harness.doc.dispatchDocEvent('pointerup', { target: outsideEl });
  harness.doc.dispatchDocEvent('click', { target: outsideEl });
  assert.equal(ctrlB.getActiveWheel(), null);

  ctrlA.openWheel('account', scopeA.getEl('direct-country-trigger'));
  assert.ok(ctrlA.getActiveWheel());
  const trigB = scopeB.getEl('direct-country-trigger');
  harness.doc.dispatchDocEvent('pointerdown', { target: trigB });
  harness.doc.dispatchDocEvent('pointerup', { target: trigB });
  harness.doc.dispatchDocEvent('click', { target: trigB });
  assert.equal(ctrlA.getActiveWheel(), null);

  ctrlA.destroy();
  assert.equal(harness.doc.getListenerCount('click'), 1);
  assert.equal(harness.doc.getListenerCount('keydown'), 1);
  assert.equal(harness.win.getListenerCount('resize'), 1);

  ctrlB.openWheel('account', scopeB.getEl('direct-country-trigger'));
  assert.ok(ctrlB.getActiveWheel());
  harness.doc.dispatchDocEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrlB.getActiveWheel(), null);

  ctrlB.destroy();
  assert.equal(harness.doc.getListenerCount('click'), 0);
  assert.equal(harness.doc.getListenerCount('keydown'), 0);
  assert.equal(harness.doc.getListenerCount('pointerdown'), 0);
  assert.equal(harness.win.getListenerCount('resize'), 0);
  assert.equal(harness.win.getListenerCount('blur'), 0);
});

test('R20-08.2: LanguageBlurWheel chipsEl 横向滚轮绑定清理与 syncTierMaterialDom 定时器回收', () => {
  const harness = createPlanDomHarness();
  const mount = harness.createEl('div', 'lang-wheel-mount');
  harness.doc.body.appendChild(mount);

  const prevNav = globalThis.AGHStripNav;
  let bindCalls = 0;
  let disposeCalls = 0;
  try {
    globalThis.AGHStripNav = {
      bindHorizontalWheelScroll(el) {
        bindCalls += 1;
        assert.ok(el);
        return () => { disposeCalls += 1; };
      }
    };
    const wheel = new planRedesign.LanguageBlurWheel(mount, {
      doc: harness.doc,
      win: harness.win,
      lang: 'zh-CN'
    });
    assert.equal(bindCalls, 1);
    wheel.destroy();
    assert.equal(disposeCalls, 1);

    delete globalThis.AGHStripNav;
    const mountFallback = harness.createEl('div', 'lang-wheel-mount-fallback');
    harness.doc.body.appendChild(mountFallback);
    const wheelFallback = new planRedesign.LanguageBlurWheel(mountFallback, {
      doc: harness.doc,
      win: harness.win,
      lang: 'zh-CN'
    });
    assert.ok(wheelFallback.chipsEl);
    wheelFallback.chipsEl.scrollWidth = 520;
    wheelFallback.chipsEl.clientWidth = 200;
    wheelFallback.chipsEl.scrollLeft = 0;
    const ev = wheelFallback.chipsEl.dispatch('wheel', { deltaX: 0, deltaY: 80, ctrlKey: false, metaKey: false });
    assert.equal(ev.defaultPrevented, true);
    assert.equal(wheelFallback.chipsEl.scrollLeft, 80);
    assert.equal(wheelFallback.chipsEl.getListenerCount('wheel'), 1);
    wheelFallback.destroy();
    assert.equal(wheelFallback.chipsEl.getListenerCount('wheel'), 0);
  } finally {
    if (prevNav === undefined) delete globalThis.AGHStripNav;
    else globalThis.AGHStripNav = prevNav;
  }

  const scope = harness.makePlanScopeDom('tier-timer');
  const scheduled = new Map();
  let nextTid = 100;
  const clearedIds = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => {
    const id = nextTid++;
    scheduled.set(id, { fn, ms });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    clearedIds.push(id);
    scheduled.delete(id);
  };
  try {
    const ctrl = planRedesign.createPlanPageRedesignController({
      win: harness.win,
      doc: harness.doc,
      getEl: scope.getEl,
      getCore: () => core,
      getLang: () => 'zh-CN',
      getTheme: () => 'dark'
    });
    ctrl.syncTierMaterialDom({ planTierKey: 'free', tierName: 'Free' }, { triggerGlint: false });
    ctrl.syncTierMaterialDom({ planTierKey: 'pro', tierName: 'Pro' }, { triggerGlint: false });
    const multValEl = scope.getEl('plan-mult-val');
    assert.equal(multValEl.classList.contains('is-bump'), true);
    assert.equal(scheduled.size, 1);
    const firstId = Array.from(scheduled.keys())[0];

    ctrl.syncTierMaterialDom({ planTierKey: 'ultra', tierName: 'Ultra', tierSpecKey: 'ultra-20x' }, { triggerGlint: false });
    assert.ok(clearedIds.includes(firstId));
    assert.equal(scheduled.size, 1);
    const secondId = Array.from(scheduled.keys())[0];

    ctrl.destroy();
    assert.ok(clearedIds.includes(secondId));
    assert.equal(scheduled.size, 0);
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});
