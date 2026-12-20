'use strict';

/**
 * 战区 W2-A 专项回归测试：
 * 1. usage-billing-center.js：Canvas rAF 单帧合并、rect/样式缓存、GPU 浮标定位、Escape 焦点归还、空账单/极端金额防 NaN 与 reduced-motion 降级
 * 2. plan-page-redesign.js：3D 滚轮按需休眠 rAF、拖拽 rect 缓存与 GPU 触控圆点、价格胶囊测宽探针复用与缓存、Escape 焦点归还、自定义实付极值容错
 * 3. external-models-ui.js：DOM 脏检查跳过无变化重绘、LS 连通态与模型抽屉/思考强度/检测勾选原地增量更新不丢焦点、超长 URL/模型 ID 弹性省略与极值清洗
 * 4. 全局红线门禁：三份目标源码严禁出现禁用词
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));
const redesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));

const usageBillingSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
const planRedesignSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'), 'utf8');
const extModelsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');

function createUsageBillingModule(env = {}) {
  const ctx = {
    window: env.window || { devicePixelRatio: 1 },
    document: env.document || {},
    getComputedStyle: env.getComputedStyle || (() => ({
      color: '#ececef',
      fontFamily: 'system-ui',
      backgroundColor: '#191919'
    })),
    matchMedia: env.matchMedia || (() => ({ matches: false })),
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    ResizeObserver: env.ResizeObserver || class { observe() {} disconnect() {} },
    CSS: { escape: (s) => String(s) },
    Intl,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    Promise,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    __AGContextMeterCore: core
  };
  vm.createContext(ctx);
  return vm.runInContext(usageBillingSrc + '\n;createUsageBillingCenter;', ctx);
}

function createExtModelsModule(env = {}) {
  const ctx = {
    window: env.window || { dispatchEvent() {} },
    document: env.document || {},
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    DOMParser: undefined,
    t: env.t || ((key) => key),
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    JSON,
    Promise,
    structuredClone: global.structuredClone,
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  return vm.runInContext(extModelsSrc + '\n;({ createExternalModelsController, buildExternalModelsCenterCss });', ctx);
}

function createRichDom(options = {}) {
  const byId = new Map();
  let focusedEl = null;
  let rafSeq = 0;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let doc = null;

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
      const el = createEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] !== undefined ? am[2] : '');
      }
      cur.appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  function matchesSingle(node, sel) {
    if (!node || !sel) return false;
    const trimmed = sel.trim();
    if (!trimmed) return false;
    const parts = trimmed.split(/\s+/);
    if (parts.length > 1) {
      if (!matchesSingle(node, parts[parts.length - 1])) return false;
      let cur = node.parentNode;
      let pi = parts.length - 2;
      while (cur && pi >= 0) {
        if (matchesSingle(cur, parts[pi])) pi -= 1;
        cur = cur.parentNode;
      }
      return pi < 0;
    }
    const base = trimmed.replace(/:last-child$/, '');
    if (trimmed.endsWith(':last-child')) {
      const siblings = node.parentNode?.children || [];
      if (siblings[siblings.length - 1] !== node) return false;
    }
    if (base.startsWith('#')) return node.id === base.slice(1);
    const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(base)) !== null) {
      const av = node.getAttribute(am[1]);
      if (av === null) return false;
      if (am[2] !== undefined && av !== am[2]) return false;
    }
    const withoutAttr = base.replace(/\[[^\]]*\]/g, '');
    const idM = withoutAttr.match(/#([a-zA-Z0-9_-]+)/);
    if (idM && node.id !== idM[1]) return false;
    const tagM = withoutAttr.match(/^[a-zA-Z0-9-]+/);
    if (tagM && node.tagName !== tagM[0].toUpperCase()) return false;
    const clsMatches = withoutAttr.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const cm of clsMatches) {
      if (!node.classList.contains(cm.slice(1))) return false;
    }
    return true;
  }

  function matchesSelector(node, sel) {
    return String(sel || '').split(',').some((p) => matchesSingle(node, p));
  }

  function createEl(tagName = 'div', id = '') {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _className = '';
    let _rawInnerHtml = '';
    let _widthVal = 0;
    let _heightVal = 0;
    let _rectReadCount = 0;
    let _offsetReadCount = 0;
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      ownerDocument: null,
      parentNode: null,
      parentElement: null,
      children: [],
      _textParts: [],
      dataset: {},
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      title: '',
      type: '',
      tabIndex: 0,
      selectionStart: null,
      selectionEnd: null,
      clientWidth: 640,
      clientHeight: 168,
      offsetLeft: 0,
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
      get isConnected() { return Boolean(node.parentNode || node === rootShadow || node === body); },
      get width() { return _widthVal; },
      set width(v) { _widthVal = v; node._canvasResizeCount = (node._canvasResizeCount || 0) + 1; },
      get height() { return _heightVal; },
      set height(v) { _heightVal = v; },
      get offsetWidth() { _offsetReadCount += 1; return node._offsetWidth ?? 160; },
      get _rectReads() { return _rectReadCount; },
      get _offsetReads() { return _offsetReadCount; },
      get firstChild() { return node.children[0] || null; },
      get nextElementSibling() {
        if (!node.parentNode) return null;
        const i = node.parentNode.children.indexOf(node);
        return i >= 0 ? (node.parentNode.children[i + 1] || null) : null;
      },
      get previousElementSibling() {
        if (!node.parentNode) return null;
        const i = node.parentNode.children.indexOf(node);
        return i > 0 ? (node.parentNode.children[i - 1] || null) : null;
      },
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', _className);
      },
      classList: {
        add(...names) {
          for (const n of names) if (n) classSet.add(n);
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
        const own = node._textParts.join('');
        const sub = node.children.map((c) => c.textContent).join('');
        return own + sub;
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
        if (k === 'id') {
          node.id = sv;
          if (sv) byId.set(sv, node);
        } else if (k === 'class') {
          node.className = sv;
        } else if (k === 'title') {
          node.title = sv;
        } else if (k === 'hidden') {
          node.hidden = true;
        } else if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          node.dataset[camel] = sv;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'hidden') node.hidden = false;
      },
      toggleAttribute(k, force) {
        const on = typeof force === 'boolean' ? force : !attrs.has(k);
        if (on) node.setAttribute(k, '');
        else node.removeAttribute(k);
        return on;
      },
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
      replaceChildren(...items) {
        for (const ch of node.children.slice()) ch.remove();
        node._textParts = [];
        for (const it of items) {
          if (typeof it === 'string') node._textParts.push(it);
          else if (it) node.appendChild(it);
        }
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
      matches(sel) { return matchesSelector(node, sel); },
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
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatch(type, ev = {}) {
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          composedPath() {
            const p = [];
            let cur = node;
            while (cur) { p.push(cur); cur = cur.parentNode; }
            return p;
          },
          ...ev
        };
        let cur = node;
        while (cur) {
          const onHandler = cur['on' + type];
          if (typeof onHandler === 'function') onHandler({ ...eventObj, currentTarget: cur });
          const arr = cur._getListeners ? cur._getListeners(type) : [];
          for (const fn of arr.slice()) fn({ ...eventObj, currentTarget: cur });
          if (eventObj._stopped) break;
          cur = cur.parentNode;
        }
        return eventObj;
      },
      _getListeners(type) { return listeners.get(type) || []; },
      click() { if (!node.disabled) return node.dispatch('click'); },
      focus() { focusedEl = node; doc.activeElement = node; rootShadow.activeElement = node; },
      setSelectionRange(s, e) { node.selectionStart = s; node.selectionEnd = e; },
      select() {},
      animate() { return { onfinish: null, oncancel: null }; },
      getRootNode() { return rootShadow; },
      getBoundingClientRect() {
        _rectReadCount += 1;
        if (node._rect) return node._rect;
        const txtLen = String(node.textContent || '').length;
        return { left: 100, top: 80, right: 740, bottom: 248, width: Math.max(80, txtLen * 7.5 + 24), height: 168 };
      },
      getContext() {
        return {
          clearRect() {},
          fillRect() {},
          fillText() {},
          save() {},
          restore() {},
          beginPath() {},
          roundRect() {},
          rect() {},
          clip() {},
          moveTo() {},
          lineTo() {},
          arc() {},
          fill() {},
          stroke() {},
          setLineDash() {}
        };
      }
    };
    node.ownerDocument = doc;
    if (id) node.setAttribute('id', id);
    return node;
  }

  const head = { children: [], appendChild(c) { this.children.push(c); return c; }, querySelector() { return null; } };
  const body = createEl('body');
  const rootShadow = createEl('div', 'mock-shadow-root');
  rootShadow.activeElement = null;
  rootShadow.getElementById = (id) => byId.get(id) || null;

  doc = {
    head,
    body,
    documentElement: body,
    activeElement: null,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    getElementById: (id) => byId.get(id) || null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchDoc(type, ev = {}) {
      for (const fn of (docListeners.get(type) || []).slice()) fn({ type, ...ev });
    }
  };
  body.ownerDocument = doc;
  rootShadow.ownerDocument = doc;

  let reducedMotion = Boolean(options.reducedMotion);
  const win = {
    devicePixelRatio: 1,
    innerWidth: options.innerWidth || 1280,
    innerHeight: options.innerHeight || 800,
    getComputedStyle: () => ({
      color: '#ececef',
      backgroundColor: '#191919',
      fontFamily: 'Inter, sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      letterSpacing: '0px',
      paddingLeft: '9px',
      paddingRight: '9px',
      borderLeftWidth: '1.5px',
      borderRightWidth: '1.5px'
    }),
    matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reducedMotion : false }),
    requestAnimationFrame: (cb) => {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchWin(type, ev = {}) {
      for (const fn of (winListeners.get(type) || []).slice()) fn({ type, ...ev });
    },
    setReducedMotion(v) { reducedMotion = Boolean(v); }
  };

  function flushRaf(nowTs = Date.now() + 1000) {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowTs);
    return entries.length;
  }

  return {
    doc,
    win,
    body,
    rootShadow,
    byId,
    createEl,
    getFocused: () => focusedEl,
    getPendingRafCount: () => rafQueue.size,
    flushRaf
  };
}

// ============================================================================
// 1. usage-billing-center.js：Canvas rAF 单帧合并、rect 缓存、GPU 浮标与极值防 NaN
// ============================================================================
test('1. usage-billing-center：高频 pointermove 缓存 rect 且 rAF 单帧合并重绘，折线浮标走 GPU translate3d', () => {
  const dom = createRichDom();
  const createBilling = createUsageBillingModule({
    window: dom.win,
    document: dom.doc,
    getComputedStyle: dom.win.getComputedStyle,
    matchMedia: dom.win.matchMedia,
    requestAnimationFrame: dom.win.requestAnimationFrame,
    cancelAnimationFrame: dom.win.cancelAnimationFrame
  });

  const now = new Date(2026, 11, 20, 12, 0).getTime();
  const labels = ['acct@example.com', 'chat-1', 'Gemini 3.1 Pro', 'High', 'shared_gemini_main', 'chat'];
  const calls = Array.from({ length: 14 }, (_, i) => [
    now - i * 12 * 3600000, 0, 1, 2, 3, 4, 0, 5000, 3000, 1200, 0.08, 0, 2, [2, 1, 0, 1], 130, 5
  ]);
  const api = createBilling({
    t: (k) => k,
    locale: () => 'zh-CN',
    now: () => now,
    preferences: () => ({}),
    read: () => ({
      scope: 'acct@example.com',
      accounts: [{ isActive: true, accountScopeKey: 'acct@example.com', email: 'acct@example.com' }],
      plan: { tierName: 'Google AI Pro', actualPricePaid: 19.99, currency: 'USD', email: 'acct@example.com' },
      raw: { usageBilling: { labels, calls } },
      intervals: []
    })
  });

  const host = dom.createEl('div');
  host.attachShadow = () => dom.rootShadow;
  dom.body.appendChild(host);
  const inst = api.mount(host);
  inst.state.tab = 'analytics';
  inst.render();

  const stCanvas = dom.rootShadow.querySelector('.st-canvas');
  assert.ok(stCanvas, '应渲染堆叠柱状图 Canvas');
  stCanvas._rect = { left: 100, top: 50, right: 740, bottom: 210, width: 640, height: 160 };
  const initialPaintCount = stCanvas.pg.perf.paintCount;

  // 在单帧内连续派发 6 次 pointermove 跨越不同柱子 -> rect 仅读 1 次，且 Canvas 重绘合并为 1 次 rAF
  for (let i = 0; i < 6; i++) {
    const b = stCanvas.pg.bars[i % stCanvas.pg.bars.length];
    const cx = 100 + (b.x + b.w / 2);
    stCanvas.dispatch('pointermove', { clientX: cx, clientY: 100 });
  }
  assert.equal(stCanvas.pg.perf.rectReads, 1, '连续 pointermove 期间必须复用缓存 rect，仅触发 1 次 getBoundingClientRect');
  assert.equal(stCanvas.pg.perf.paintCount, initialPaintCount, 'pointermove 期间应延后至 rAF 单帧合并重绘');
  assert.ok(dom.getPendingRafCount() >= 1, '应有挂起的 rAF 重绘任务');
  dom.flushRaf();
  assert.equal(stCanvas.pg.perf.paintCount, initialPaintCount + 1, '6 次高频移动应合并为单帧 1 次 Canvas 绘制');
  assert.equal(stCanvas._canvasResizeCount, 1, '宽高未变时严禁重复重置 canvas.width 重建 GPU 纹理');

  // 折线图悬停浮标走 GPU transform: translate3d 定位，避免重复读 offsetWidth
  const lineCanvas = dom.rootShadow.querySelector('[data-lc-canvas="tools"]');
  assert.ok(lineCanvas, '应渲染工具活动折线图 Canvas');
  lineCanvas._rect = { left: 100, top: 50, right: 740, bottom: 226, width: 640, height: 176 };
  const tip = lineCanvas.parentElement.querySelector('.tip');
  lineCanvas.dispatch('pointermove', { clientX: 200, clientY: 120 });
  lineCanvas.dispatch('pointermove', { clientX: 420, clientY: 120 });
  lineCanvas.dispatch('pointermove', { clientX: 600, clientY: 120 });
  assert.equal(tip.hidden, false, '折线图悬停应展示浮标');
  assert.match(tip.style.transform, /^translate3d\(\d+px,4px,0\)$/, '浮标定位必须使用 GPU translate3d');
  assert.equal(tip._offsetReads, 1, '连续悬停移动仅应测一次 tip.offsetWidth 并复用缓存');

  // 聊天详情按 Escape 应原地收起并把焦点归还行按钮
  const chatBtn = dom.rootShadow.querySelector('.chat-row');
  assert.ok(chatBtn, '应渲染聊天排行行按钮');
  chatBtn.click();
  assert.equal(chatBtn.getAttribute('aria-expanded'), 'true');
  const openChatBtn = chatBtn.nextElementSibling.querySelector('.open-chat');
  assert.ok(openChatBtn);
  openChatBtn.focus();
  openChatBtn.dispatch('keydown', { key: 'Escape' });
  assert.equal(chatBtn.getAttribute('aria-expanded'), 'false', '在展开详情内按 Escape 应折叠详情');
  assert.equal(dom.getFocused(), chatBtn, 'Escape 收起聊天详情后焦点应归还给对应行按钮');

  inst.destroy();
});

test('2. usage-billing-center：空账单历史与极端金额/非法币种/NaN 容错零 NaN 零抛错', () => {
  const dom = createRichDom();
  const createBilling = createUsageBillingModule({
    window: dom.win,
    document: dom.doc,
    getComputedStyle: dom.win.getComputedStyle,
    matchMedia: dom.win.matchMedia,
    requestAnimationFrame: dom.win.requestAnimationFrame,
    cancelAnimationFrame: dom.win.cancelAnimationFrame
  });
  const now = new Date(2026, 11, 20, 12, 0).getTime();

  const extremePlans = [
    { tierName: 'Free', actualPricePaid: 0, actualPricePaidUSD: 0, currency: 'USD' },
    { tierName: 'Broken', actualPricePaid: 'not-a-number', actualPricePaidUSD: NaN, currency: 'INVALID_CUR' },
    { tierName: 'Huge', actualPricePaid: 9e20, actualPricePaidUSD: Infinity, currency: 'JPY' },
    { tierName: 'Negative', actualPricePaid: -999, actualPricePaidUSD: -10, currency: 'EUR' }
  ];

  for (const planObj of extremePlans) {
    const api = createBilling({
      t: (k) => k,
      locale: () => 'zh-CN',
      now: () => now,
      preferences: () => ({}),
      read: () => ({
        scope: 'empty@example.com',
        accounts: [{ isActive: true, accountScopeKey: 'empty@example.com', email: 'empty@example.com' }],
        plan: { ...planObj, email: 'empty@example.com' },
        raw: {
          usageBilling: {
            labels: ['empty@example.com', 's1', 'ModelX', 'High', 'pool', 'chat'],
            calls: [
              [now - 1000, 0, 1, 2, 3, 4, 0, NaN, -50, Infinity, NaN, -1, 2, 0, NaN, 5]
            ]
          }
        },
        intervals: []
      })
    });
    const host = dom.createEl('div');
    host.attachShadow = () => dom.rootShadow;
    dom.body.appendChild(host);
    const inst = api.mount(host);
    const overviewText = dom.rootShadow.textContent;
    assert.equal(/\bNaN\b|Infinity/.test(overviewText), false, `概览页极端配置 ${planObj.tierName} 严禁出现 NaN/Infinity: ${overviewText}`);

    inst.state.tab = 'analytics';
    inst.render();
    const analyticsText = dom.rootShadow.textContent;
    assert.equal(/\bNaN\b|Infinity/.test(analyticsText), false, `分析页极端配置 ${planObj.tierName} 严禁出现 NaN/Infinity`);
    inst.destroy();
  }

  // 空账单与空账户列表容错
  const emptyApi = createBilling({
    t: (k) => k,
    locale: () => 'en',
    now: () => now,
    preferences: () => ({}),
    read: () => ({ accounts: [], raw: null, intervals: [] })
  });
  const hostEmpty = dom.createEl('div');
  hostEmpty.attachShadow = () => dom.rootShadow;
  dom.body.appendChild(hostEmpty);
  const emptyInst = emptyApi.mount(hostEmpty);
  assert.equal(/\bNaN\b|Infinity|undefined/.test(dom.rootShadow.textContent), false, '空账单与空账户态严禁出现 NaN/undefined');
  emptyInst.destroy();
});

// ============================================================================
// 2. plan-page-redesign.js：3D 滚轮按需休眠、拖拽 rect 缓存、价格胶囊测宽缓存与极值清洗
// ============================================================================
test('3. plan-page-redesign：3D 滚轮按需休眠 rAF、拖拽 rect 缓存与 GPU 触控点、Escape 焦点归还', () => {
  const dom = createRichDom();
  for (const id of [
    'plan-summary-bar', 'plan-summary-text', 'plan-summary-tier-badge',
    'plan-summary-price-badge', 'plan-summary-price-val', 'plan-summary-price-cny', 'plan-summary-price-delta',
    'plan-detail-card', 'plan-detail-tier-badge', 'p-det-account', 'p-det-price',
    'direct-country-wrap', 'direct-country-trigger', 'direct-country-label',
    'direct-region-wrap', 'direct-region-trigger', 'direct-region-label',
    'direct-currency-wrap', 'direct-currency-trigger', 'direct-currency-label',
    'plan-cross-region-pill', 'plan-indep-currency-pill',
    'plan-multiplier-bar', 'plan-mult-label', 'plan-mult-tier-badge', 'plan-mult-val'
  ]) {
    dom.rootShadow.appendChild(dom.createEl('div', id));
  }
  const trig = dom.byId.get('direct-region-trigger');
  const ps = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'perf@example.com' },
    { subscriptionCountry: 'US 美国', subscriptionRegion: 'US 美国', region: 'US 美国', priceMode: 'preset' }
  );

  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.byId.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getPlanStatus: () => ps
  });

  const wheel = ctrl.openWheel('country', trig);
  assert.ok(wheel);
  // 刚打开静止态不应挂起无限空转 rAF
  assert.equal(dom.getPendingRafCount(), 0, '3D 滚轮静止打开后不得挂起 60fps 空转 rAF');

  // 拖拽期间：pointerdown 缓存 1 次 rect，连续 8 次 pointermove 复用缓存 rect 且 rAF 单帧合并
  wheel.vpEl._rect = { left: 100, top: 80, right: 476, bottom: 376, width: 376, height: 296 };
  const beforeRenders = wheel._perf.frameRenders;
  wheel.vpEl.dispatch('pointerdown', { button: 0, clientX: 200, clientY: 220, pointerId: 3 });
  for (let i = 1; i <= 8; i++) {
    wheel.vpEl.dispatch('pointermove', { clientX: 200, clientY: 220 - i * 10, pointerId: 3 });
  }
  assert.equal(wheel._perf.rectReads, 1, '连续拖拽 8 次 pointermove 期间必须仅调用 1 次 getBoundingClientRect');
  assert.match(wheel.dotEl.style.transform, /^translate3d\(/, '触控圆点必须使用 GPU translate3d 位移');
  assert.equal(wheel._perf.frameRenders, beforeRenders, '拖拽 pointermove 应合并入单帧 rAF 渲染');
  dom.flushRaf();
  assert.equal(wheel._perf.frameRenders, beforeRenders + 1, '8 次拖拽移动应合并为单帧 1 次 renderFrame');

  // 松手触发惯性动画，运行至归位后 rAF 应自动休眠
  wheel.vpEl.dispatch('pointerup', { pointerId: 3 });
  let steps = 0;
  while (dom.getPendingRafCount() > 0 && steps < 180) {
    dom.flushRaf();
    steps += 1;
  }
  assert.equal(dom.getPendingRafCount(), 0, '惯性回弹归位后 3D 滚轮必须自动休眠停止 rAF');

  // 从滚轮内取消按钮按 Escape 应关闭弹层并把焦点归还给触发器
  wheel.cancelEl.focus();
  wheel.cancelEl.dispatch('keydown', { key: 'Escape' });
  assert.equal(ctrl.getActiveWheel(), null, '滚轮任意子元素按 Escape 必须关闭浮层');
  assert.equal(dom.getFocused(), trig, 'Escape 关闭滚轮后焦点必须归还给原触发器');

  ctrl.destroy();
});

test('4. plan-page-redesign：价格胶囊测宽探针复用与缓存、极值金额清洗防 NaN 及 reduced-motion CSS 校验', () => {
  const dom = createRichDom();
  const badgeEl = dom.createEl('div', 'plan-summary-price-badge');
  const priceValEl = dom.createEl('span', 'plan-summary-price-val');
  const priceCnyEl = dom.createEl('span', 'plan-summary-price-cny');
  const deltaEl = dom.createEl('span', 'plan-summary-price-delta');
  dom.rootShadow.appendChild(badgeEl);

  const animator = redesign.createPriceCapsuleAnimator({ win: dom.win, doc: dom.doc });
  // 首次测量
  animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 19.99, cycle: '/月', cnyText: '· ≈ ¥134.3 CNY', cnyNum: 134.3,
    prefs: { priceAnim: 'slot', priceMs: 300, showDelta: true },
    lang: 'zh-CN'
  });
  // 切换到 99.99 再切回 19.99 -> 命中宽度缓存，且仅挂载 1 个复用探针节点
  animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 99.99, cycle: '/月', cnyText: '· ≈ ¥671.9 CNY', cnyNum: 671.9,
    prefs: { priceAnim: 'slot', priceMs: 300, showDelta: true },
    lang: 'zh-CN'
  });
  animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 19.99, cycle: '/月', cnyText: '· ≈ ¥134.3 CNY', cnyNum: 134.3,
    prefs: { priceAnim: 'slot', priceMs: 300, showDelta: true },
    lang: 'zh-CN'
  });
  const st = animator.getState();
  assert.ok(st.perf.cacheHits >= 1 && st.perf.measureCalls <= 2, `切回已测文本必须命中测宽缓存且无冗余测宽，实际 ${JSON.stringify(st.perf)}`);
  assert.equal(dom.body.children.length, 1, '应复用单个离线测宽探针而非反复创建销毁');
  animator.reset();
  assert.equal(dom.body.children.length, 0, 'reset 后应清理复用探针');

  // 极端实付金额清洗：0 / 逗号小数 / 超大数钳制 / 负数与非法字符拦截
  assert.equal(redesign.sanitizeMoneyAmount('0'), 0);
  assert.equal(redesign.sanitizeMoneyAmount('1,234.567'), 1234.57);
  assert.equal(redesign.sanitizeMoneyAmount('99999999999999'), redesign.MAX_SAFE_PLAN_AMOUNT);
  assert.equal(redesign.sanitizeMoneyAmount('-12'), null);
  assert.equal(redesign.sanitizeMoneyAmount('abc'), null);
  assert.equal(redesign.sanitizeMoneyAmount('1e309'), null);
  assert.equal(redesign.sanitizeMoneyAmount(NaN), null);
  assert.equal(redesign.sanitizeMoneyAmount(Infinity), null);
  assert.equal(redesign.formatCompactMoneyNumber(NaN), '');
  assert.equal(redesign.formatCompactMoneyNumber(Infinity), '');
  assert.equal(redesign.formatPlainMoneyNumber(-5), '');

  // CSS 包含完整 reduced-motion 降级与 :focus-visible 焦点环，且保留原版 PRO 电光蓝紫渐变
  const css = redesign.buildPlanRedesignCss();
  assert.match(css, /\.ag-pw-close-btn:focus-visible/);
  assert.match(css, /@keyframes ag-pw-enter/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.ag-pw-card[\s\S]*animation: none !important/);
  assert.match(css, /#2563eb 0%, #4f46e5 48%, #7c3aed 100%/);
});

// ============================================================================
// 3. external-models-ui.js：DOM 脏检查、原地增量更新保焦点、超长省略与极值清洗
// ============================================================================
test('5. external-models-ui：脏检查跳过无变化重绘、抽屉/思考强度/检测勾选原地增量更新且不丢焦点', async () => {
  const dom = createRichDom();
  const extMod = createExtModelsModule({ window: dom.win, document: dom.doc });
  const container = dom.createEl('div', 'ext-root');
  dom.rootShadow.appendChild(container);

  const longUrl = 'https://gateway.enterprise.internal.example.com/' + 'very-long-segment/'.repeat(18) + 'v1';
  const longModelId = 'org-namespace/super-ultra-long-custom-model-identifier-' + 'x'.repeat(160);
  let apiCalls = 0;
  let savedPayload = null;
  let mockLsAttached = false;

  const ctrl = extMod.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (req) => {
      apiCalls += 1;
      if (req.detect) {
        return {
          ok: true,
          entries: [
            { model: { id: 'detected-alpha', label: 'Detected Alpha', context: 128000, output: 8192, effort: 'high', levels: ['low', 'high'] } },
            { model: { id: 'detected-beta', label: 'Detected Beta', context: 256000, output: 8192, effort: 'medium', levels: ['medium', 'high'] } }
          ]
        };
      }
      if (req.save) {
        savedPayload = req.save;
        return {
          ok: true,
          config: { enabled: req.save.enabled, subagentRouting: req.save.subagentRouting, providers: req.save.providers },
          presets: [],
          prices: {},
          lsAttached: true,
          needsLsRestart: false
        };
      }
      return {
        ok: true,
        config: {
          enabled: true,
          subagentRouting: { mode: 'default', targetModelId: '', slotOverrides: {} },
          providers: [
            {
              id: 'official_deepseek',
              name: 'DeepSeek',
              preset: 'deepseek',
              protocol: 'chat',
              baseUrl: longUrl,
              enabled: true,
              models: [
                {
                  slot: 1620,
                  id: longModelId,
                  upstreamId: longModelId,
                  label: 'Ultra Long Custom Model ' + 'L'.repeat(100),
                  context: 128000,
                  output: 8192,
                  effort: 'high',
                  levels: ['low', 'high'],
                  enabled: true
                }
              ]
            }
          ]
        },
        presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com/v1', models: [] }],
        prices: {},
        lsAttached: mockLsAttached,
        needsLsRestart: !mockLsAttached
      };
    }
  });

  await ctrl.load();
  assert.equal(ctrl.getState().renderCount, 1, '首次加载应渲染 1 次');

  // 1) 无变化重复 render() -> 脏检查直接跳过，输入框 DOM 引用与焦点保持不变
  const baseUrlInputBefore = container.querySelector('[data-ext-field="base-url"]');
  assert.ok(baseUrlInputBefore);
  baseUrlInputBefore.focus();
  ctrl.render();
  assert.equal(ctrl.getState().renderCount, 1, '无状态变化时重复 render() 必须被脏检查跳过');
  assert.equal(ctrl.getState().lastRenderSkipped, true);
  assert.equal(container.querySelector('[data-ext-field="base-url"]'), baseUrlInputBefore, 'DOM 节点引用必须稳定');
  assert.equal(dom.getFocused(), baseUrlInputBefore, '输入框焦点绝不能丢失');

  // 2) 后端连通性刷新（仅 lsAttached 改变）-> 原地更新状态条，不整页重建，不丢焦点
  mockLsAttached = true;
  await ctrl.load(true);
  assert.equal(ctrl.getState().renderCount, 1, '仅 LS 连通状态变化时必须原地同步 banner，不整页重建');
  assert.equal(container.querySelector('#ctx-ext-ls-banner').classList.contains('is-connected'), true);
  assert.equal(container.querySelector('[data-ext-field="base-url"]'), baseUrlInputBefore);
  assert.equal(dom.getFocused(), baseUrlInputBefore, 'LS 连通态刷新后输入框焦点必须保持');

  // 3) 点击已激活供应商标签 -> 零重绘
  const activeTab = container.querySelector('[data-provider-tab="deepseek"]');
  activeTab.click();
  assert.equal(ctrl.getState().renderCount, 1, '重复点击当前已激活供应商标签应零重绘');

  // 4) 超长 URL 预览与超长模型 ID 必须带完整 title 且 CSS 启用省略防撑破
  const epPreview = container.querySelector('.ctx-ext-endpoint-preview');
  assert.ok(epPreview.title.includes(longUrl), '超长 Base URL 预览必须提供完整 title 悬停查看');
  const modelIdEl = container.querySelector('.ctx-ext-model-id');
  assert.equal(modelIdEl.title, longModelId, '超长模型 ID 必须提供完整 title 悬停查看');

  // 5) 点击模型头部展开抽屉 + 切换思考强度 -> 全部原地增量更新，不重建整页
  const modelHead = container.querySelector('.ctx-ext-model-head');
  modelHead.click();
  assert.equal(ctrl.getState().renderCount, 1, '展开模型抽屉必须原地增量更新，零整页重绘');
  assert.equal(modelHead.getAttribute('aria-expanded'), 'true');
  const effortBtns = container.querySelectorAll('.ctx-ext-effort-pill');
  assert.ok(effortBtns.length >= 4);
  effortBtns[2].click();
  assert.equal(ctrl.getState().renderCount, 1, '切换思考强度胶囊必须原地增量更新，零整页重绘');
  assert.ok(ctrl.getState().inPlacePatchCount >= 2);

  // 6) 极值输入清洗（context / output / pricing 输入负数、NaN、超大值保存时自动清洗）
  const ctxInp = container.querySelector('[data-ext-model-input="deepseek:1620:context"]');
  const outInp = container.querySelector('[data-ext-model-input="deepseek:1620:output"]');
  const priceInp = container.querySelector('[data-ext-model-input="deepseek:1620:price:input"]');
  ctxInp.value = '9999999999999';
  ctxInp.dispatch('input');
  outInp.value = '-500';
  outInp.dispatch('input');
  priceInp.value = '999999999';
  priceInp.dispatch('input');

  await ctrl.save();
  assert.ok(savedPayload, '应成功提交保存');
  const savedM = savedPayload.providers[0].models[0];
  assert.equal(savedM.context, 100000000, '超大 context 必须被钳制至安全上限');
  assert.equal(savedM.output, undefined, '负数 output 必须被过滤');
  assert.equal(savedM.pricing.input, 100000, '超大单价必须被钳制至安全上限');

  // 7) 检测模型后勾选某模型 -> 原地更新模型列表且搜索框 DOM 引用与焦点不丢失
  const detectBtn = container.querySelectorAll('.ctx-ext-toolbar .ctx-ext-btn')[0];
  assert.ok(detectBtn, '应存在检测模型按钮');
  detectBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  const searchInp = container.querySelector('.ctx-ext-detect-search');
  assert.ok(searchInp, '检测成功后应显示模型过滤搜索框');
  const renderCountAfterDetect = ctrl.getState().renderCount;
  searchInp.focus();
  const detectCb = container.querySelector('.ctx-ext-detect-item input');
  assert.ok(detectCb, '检测结果网格应渲染复选框');
  detectCb.checked = true;
  detectCb.dispatch('change');
  assert.equal(ctrl.getState().renderCount, renderCountAfterDetect, '勾选检测结果模型必须原地增量更新列表，不整页重绘');
  assert.equal(container.querySelector('.ctx-ext-detect-search'), searchInp, '搜索框 DOM 节点必须保持同一引用');
  assert.equal(dom.getFocused(), searchInp, '勾选检测结果模型后搜索框焦点绝不能丢失');

  // 8) 协议下拉键盘无障碍（ArrowDown 打开 -> Escape 关闭并归还焦点给 trigger）
  const protoTrig = container.querySelector('#ctx-ext-protocol-trigger');
  protoTrig.focus();
  protoTrig.dispatch('keydown', { key: 'ArrowDown' });
  const protoMenu = container.querySelector('#ctx-ext-protocol-menu');
  assert.equal(protoMenu.hidden, false, '按 ArrowDown 应打开协议下拉菜单');
  const firstOpt = protoMenu.querySelector('.ctx-ext-select-option');
  firstOpt.dispatch('keydown', { key: 'Escape' });
  assert.equal(protoMenu.hidden, true, '菜单项按 Escape 应关闭下拉');
  assert.equal(dom.getFocused(), protoTrig, '下拉按 Escape 关闭后焦点必须归还给 trigger');

  // 8) CSS 包含省略防护、:focus-visible 与 reduced-motion 全量静默规则
  const extCss = extMod.buildExternalModelsCenterCss();
  assert.match(extCss, /\.ctx-ext-endpoint-preview[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(extCss, /\.ctx-ext-model-id[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(extCss, /\.ctx-ext-provider-pill:focus-visible/);
  assert.match(extCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.ctx-ext-model-drawer[\s\S]*animation: none !important/);
  assert.ok(apiCalls >= 3);
});

// ============================================================================
// 4. 全局门禁：禁用词扫描与动效降级规则核验
// ============================================================================
test('6. 全局门禁：三份目标源码零禁用词，且三模块均具备完整 prefers-reduced-motion 降级', () => {
  const forbiddenRe = /驾驶舱|全景驾驶舱|cockpit|圣诞/i;
  for (const [name, src] of [
    ['usage-billing-center.js', usageBillingSrc],
    ['plan-page-redesign.js', planRedesignSrc],
    ['external-models-ui.js', extModelsSrc]
  ]) {
    assert.equal(forbiddenRe.test(src), false, `${name} 严禁包含禁用词`);
    assert.match(src, /prefers-reduced-motion:\s*reduce/, `${name} 必须包含 prefers-reduced-motion: reduce 静默降级规则`);
  }
});
