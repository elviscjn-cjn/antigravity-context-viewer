'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const pluginGateMod = require('../src/renderer/plugin-gate.js');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createQuotaActivityEnv({
  initialRectWidth = 860,
  useShadowRoot = false,
  withMutationObserver = true,
  withResizeObserver = true
} = {}) {
  const docListeners = [];
  const winListeners = [];
  const shadowListeners = [];
  const mutationObservers = [];
  const resizeObservers = [];
  const store = new Map();
  let rectWidth = initialRectWidth;
  let stageRectReads = 0;

  function addTrackedListener(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    list.push({ type, fn, capture, opts, active: true });
  }

  function removeTrackedListener(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    for (const item of list) {
      if (item.active && item.type === type && item.fn === fn && item.capture === capture) {
        item.active = false;
      }
    }
  }

  function countActiveListeners(list, type) {
    return list.filter((x) => x.active && (!type || x.type === type)).length;
  }

  function fireTrackedListeners(list, type, ev) {
    let calls = 0;
    for (const item of list.slice()) {
      if (item.active && item.type === type) {
        calls += 1;
        item.fn(ev);
      }
    }
    return calls;
  }

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, config) {
      this.disconnected = false;
      this.observed.push({ target, config });
    }
    disconnect() {
      this.disconnected = true;
      this.observed = [];
    }
    trigger(records = []) {
      if (!this.disconnected) this.cb(records, this);
    }
  }

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) {
      this.disconnected = false;
      this.observed.push(target);
    }
    disconnect() {
      this.disconnected = true;
      this.observed = [];
    }
    trigger(entries = []) {
      if (!this.disconnected) this.cb(entries, this);
    }
  }

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || 'div').toLowerCase();
      this.nodeType = 1;
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = true;
      this.className = '';
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.title = '';
      this.value = '';
      this.listeners = {};
      this.style = {
        display: '',
        visibility: '',
        _vars: {},
        setProperty(k, v) {
          this._vars[k] = String(v);
          this[k] = String(v);
        },
        getPropertyValue(k) {
          return this._vars[k] || '';
        }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach((c) => { if (c) s.add(c); });
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach((c) => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    get id() {
      return this.attrs.id || '';
    }
    set id(v) {
      const s = String(v || '');
      if (s) this.attrs.id = s;
      else delete this.attrs.id;
    }
    get textContent() {
      if (this.children.length > 0) {
        return this._text + this.children.map((c) => c.textContent).join('');
      }
      return this._text;
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    getRootNode() {
      return useShadowRoot ? shadowRoot : doc;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    hasAttribute(k) {
      return k in this.attrs;
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    appendChild(n) {
      if (!n) return n;
      if (n.tagName === 'fragment') {
        for (const c of n.children.slice()) this.appendChild(c);
      } else {
        this.children.push(n);
        n.parentNode = this;
        n.parentElement = this;
      }
      return n;
    }
    append(...nodes) {
      nodes.forEach((n) => this.appendChild(n));
    }
    replaceChildren(...nodes) {
      this.children = [];
      this._text = '';
      this.append(...nodes);
    }
    addEventListener(k, fn) {
      (this.listeners[k] ||= []).push(fn);
    }
    removeEventListener(k, fn) {
      this.listeners[k] = (this.listeners[k] || []).filter((f) => f !== fn);
    }
    fire(k, extra = {}) {
      for (const fn of (this.listeners[k] || []).slice()) {
        fn({ target: this, stopPropagation() {}, preventDefault() {}, ...extra });
      }
    }
    click() {
      if (!this.disabled) this.fire('click');
    }
    focus() {
      doc.activeElement = this;
      this.fire('focus');
    }
    getBoundingClientRect() {
      if (this.attrs['data-qa-chart-stage'] === 'true') {
        stageRectReads += 1;
      }
      const w = rectWidth;
      return { width: w, height: w > 0 ? 235 : 0, left: 0, top: 0, right: w, bottom: w > 0 ? 235 : 0 };
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap((c) => [c, ...c.querySelectorAll('*')]);
      if (selector === '*') return nodes;
      const tagMatch = selector.match(/^([a-zA-Z0-9_-]+)/);
      const tagName = tagMatch ? tagMatch[1].toLowerCase() : null;
      const attrs = Array.from(selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
      const classes = Array.from(selector.matchAll(/\.([\w-]+)/g)).map((m) => m[1]);
      return nodes.filter((c) => {
        if (!tagName && !attrs.length && !classes.length) return false;
        if (tagName && c.tagName !== tagName) return false;
        const okAttr = attrs.every(([, k, v]) => k in c.attrs && (v === undefined || c.attrs[k] === v));
        const okCls = classes.every((cls) => c.classList.contains(cls));
        return okAttr && okCls;
      });
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: (v) => Object.assign(new MockElement('text'), { textContent: v }),
    createDocumentFragment: () => new MockElement('fragment'),
    addEventListener(type, fn, opts) {
      addTrackedListener(docListeners, type, fn, opts);
    },
    removeEventListener(type, fn, opts) {
      removeTrackedListener(docListeners, type, fn, opts);
    }
  };
  doc.head = new MockElement('head');

  const shadowHost = new MockElement('div');
  const shadowRoot = {
    host: shadowHost,
    activeElement: null,
    addEventListener(type, fn, opts) {
      addTrackedListener(shadowListeners, type, fn, opts);
    },
    removeEventListener(type, fn, opts) {
      removeTrackedListener(shadowListeners, type, fn, opts);
    }
  };

  const winObj = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn, opts) {
      addTrackedListener(winListeners, type, fn, opts);
    },
    removeEventListener(type, fn, opts) {
      removeTrackedListener(winListeners, type, fn, opts);
    },
    dispatchEvent(ev) {
      fireTrackedListeners(winListeners, ev?.type, ev);
      return true;
    }
  };

  class MockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [2026, 11, 21, 10, 0, 0]));
    }
    static now() {
      return new Date(2026, 11, 21, 10, 0, 0).getTime();
    }
  }

  const sandbox = {
    document: doc,
    window: winObj,
    console,
    setTimeout,
    clearTimeout,
    Date: MockDate,
    Intl,
    WeakSet,
    WeakMap,
    Map,
    Set,
    Promise,
    CustomEvent: function CustomEvent(type, init = {}) {
      return { type, detail: init.detail };
    },
    __AG_NORMALIZE_PANEL_LANG__: (l) => l,
    __AG_T_FOR_LANG__: (_lang, key) => key,
    localStorage: {
      getItem: (k) => store.get(k) || null,
      setItem: (k, v) => store.set(k, v)
    }
  };
  if (withMutationObserver) sandbox.MutationObserver = FakeMutationObserver;
  if (withResizeObserver) sandbox.ResizeObserver = FakeResizeObserver;

  const context = vm.createContext(sandbox);
  const paletteSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'chart-palette.js'), 'utf8');
  const hmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
  const qaSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-activity.js'), 'utf8');
  vm.runInContext(paletteSrc, context, { filename: 'chart-palette.js' });
  vm.runInContext(hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID')), context, { filename: 'heatmap.js' });
  vm.runInContext(qaSrc, context, { filename: 'quota-activity.js' });

  const createSvgNode = (tag) => doc.createElementNS('http://www.w3.org/2000/svg', tag);

  function dispatchCaptureChain(type, ev) {
    let totalCalls = 0;
    totalCalls += fireTrackedListeners(winListeners, type, ev);
    totalCalls += fireTrackedListeners(docListeners, type, ev);
    totalCalls += fireTrackedListeners(shadowListeners, type, ev);
    return totalCalls;
  }

  function dispatchVisibility(nextState) {
    doc.visibilityState = nextState;
    doc.hidden = nextState === 'hidden';
    fireTrackedListeners(docListeners, 'visibilitychange', { type: 'visibilitychange', target: doc });
  }

  return {
    doc,
    winObj,
    shadowHost,
    shadowRoot,
    context,
    createSvgNode,
    MockElement,
    docListeners,
    winListeners,
    shadowListeners,
    mutationObservers,
    resizeObservers,
    countDocListeners: (t) => countActiveListeners(docListeners, t),
    countWinListeners: (t) => countActiveListeners(winListeners, t),
    countShadowListeners: (t) => countActiveListeners(shadowListeners, t),
    fireDoc: (type, ev = {}) => fireTrackedListeners(docListeners, type, { type, preventDefault() {}, stopPropagation() {}, ...ev }),
    dispatchCaptureChain,
    dispatchVisibility,
    setRectWidth: (w) => { rectWidth = w; },
    getStageRectReads: () => stageRectReads,
    resetStageRectReads: () => { stageRectReads = 0; }
  };
}

function buildSampleQuotaLedger(overrides = {}) {
  return {
    accountScopeKey: 'acct_r7',
    pools: ['shared_gemini_main', 'shared_3p_pool', 'shared_gemini_carbon'],
    tokenStartDayYmd: '2026-12-18',
    tokenEndDayYmd: '2026-12-21',
    tokenSlots: {
      '2026-12-18': [1000, 2000, 3000, 4000],
      '2026-12-19': [1500, 2500, 3500, 4500],
      '2026-12-20': [2000, 3000, 4000, 5000],
      '2026-12-21': [2500, 3500, 4500, 5500]
    },
    byPool: {
      shared_gemini_main: {
        dailyMap: {
          '2026-12-15': { totalPp: 8, slots: [{ slotIdx: 0, samples: 1, pp: 8 }] },
          '2026-12-20': { totalPp: 12, slots: [{ slotIdx: 0, samples: 1, pp: 12 }] },
          '2026-12-21': { totalPp: 16, slots: [{ slotIdx: 1, samples: 2, pp: 16 }] }
        }
      },
      shared_3p_pool: {
        dailyMap: {
          '2026-12-20': { totalPp: 5, slots: [{ slotIdx: 0, samples: 1, pp: 5 }] },
          '2026-12-21': { totalPp: 7, slots: [{ slotIdx: 1, samples: 1, pp: 7 }] }
        }
      },
      shared_gemini_carbon: {
        dailyMap: {
          '2026-12-21': { totalPp: 4, slots: [{ slotIdx: 2, samples: 1, pp: 4 }] }
        }
      }
    },
    ...overrides
  };
}

function createPluginGateHarness() {
  let rafSeq = 1;
  let timerSeq = 1;
  let intervalSeq = 1;
  const rafQueue = new Map();
  const timeoutQueue = new Map();
  const intervalQueue = new Map();
  const docListeners = [];
  const createdObservers = [];

  let rafScheduledCount = 0;
  let rafCancelledCount = 0;

  function createEl(tagName, id = '') {
    const attrs = new Map();
    if (id) attrs.set('id', id);
    const children = [];
    const el = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      children,
      parentNode: null,
      parentElement: null,
      textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      }
    };
    return el;
  }

  const htmlEl = createEl('html', 'html-root');
  const headEl = createEl('head', 'head-root');
  const bodyEl = createEl('body', 'body-root');
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  function findById(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const ch of (node.children || [])) {
      const found = findById(ch, id);
      if (found) return found;
    }
    return null;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: htmlEl,
    head: headEl,
    body: bodyEl,
    createElement: (tag) => createEl(tag),
    getElementById: (id) => findById(htmlEl, id),
    addEventListener(type, fn, opts) {
      docListeners.push({ type, fn, opts });
    },
    removeEventListener(type, fn) {
      for (let i = docListeners.length - 1; i >= 0; i--) {
        if (docListeners[i].type === type && docListeners[i].fn === fn) {
          docListeners.splice(i, 1);
        }
      }
    },
    dispatchVisibility(nextState) {
      doc.visibilityState = nextState;
      doc.hidden = nextState === 'hidden';
      for (const item of docListeners.slice()) {
        if (item.type === 'visibilitychange') {
          item.fn({ type: 'visibilitychange', target: doc });
        }
      }
    }
  };

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observing = false;
      this.target = null;
      createdObservers.push(this);
    }
    observe(target) {
      this.observing = true;
      this.target = target;
    }
    disconnect() {
      this.observing = false;
    }
    trigger(records = []) {
      if (this.observing) this.cb(records, this);
    }
  }

  return {
    doc,
    htmlEl,
    headEl,
    bodyEl,
    createEl,
    createdObservers,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafScheduledCount += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) rafCancelledCount += 1;
    },
    flushRaf() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(Date.now());
      return entries.length;
    },
    setTimeout(fn, ms) {
      const id = timerSeq++;
      timeoutQueue.set(id, { id, fn, ms });
      return id;
    },
    clearTimeout(id) {
      timeoutQueue.delete(id);
    },
    setInterval(fn, ms) {
      const id = intervalSeq++;
      intervalQueue.set(id, { id, fn, ms });
      return id;
    },
    clearInterval(id) {
      intervalQueue.delete(id);
    },
    stats() {
      return {
        rafScheduledCount,
        rafCancelledCount,
        activeRafCount: rafQueue.size,
        activeTimeoutCount: timeoutQueue.size,
        activeIntervalCount: intervalQueue.size,
        docListenerCount: docListeners.length
      };
    }
  };
}

test('R7-08 1/4: isQuotaSurfaceHidden 精准判定多种隐藏态并在隐藏时挂起/跳过全局捕获 scroll 监听', () => {
  const env = createQuotaActivityEnv({ initialRectWidth: 900 });
  const ancestor = env.doc.createElement('section');
  const wrap = env.doc.createElement('div');
  const chatScrollBox = env.doc.createElement('div');
  ancestor.appendChild(wrap);

  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    selectedDate: '2026-12-21',
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: {} },
    data: { todayStr: '2026-12-21', quotaLedger: buildSampleQuotaLedger() }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  assert.equal(activity.isQuotaSurfaceHidden(), false);

  env.doc.hidden = true;
  assert.equal(activity.isQuotaSurfaceHidden(), true);
  env.doc.hidden = false;

  wrap.isConnected = false;
  assert.equal(activity.isQuotaSurfaceHidden(), true);
  wrap.isConnected = true;

  ancestor.hidden = true;
  assert.equal(activity.isQuotaSurfaceHidden(), true);
  ancestor.hidden = false;

  ancestor.setAttribute('hidden', '');
  assert.equal(activity.isQuotaSurfaceHidden(), true);
  ancestor.removeAttribute('hidden');

  ancestor.setAttribute('aria-hidden', 'true');
  assert.equal(activity.isQuotaSurfaceHidden(), true);
  ancestor.removeAttribute('aria-hidden');

  const stageHost = env.doc.createElement('div');
  wrap.appendChild(stageHost);
  const winInfo = { today: new Date(2026, 11, 21), todayKey: '2026-12-21', firstStr: '2026-12-10' };
  activity.drawLines(stageHost, winInfo, false);

  assert.equal(env.countDocListeners('scroll'), 1);
  assert.equal(env.countWinListeners('scroll'), 0);

  const chartStage = stageHost.querySelector('[data-qa-chart-stage="true"]');
  chartStage.fire('pointerenter');
  env.resetStageRectReads();

  for (let i = 0; i < 25; i++) {
    env.fireDoc('scroll', { target: chatScrollBox });
  }
  chartStage.fire('pointermove', { clientX: 200 });
  assert.equal(env.getStageRectReads(), 0);

  env.dispatchVisibility('hidden');
  assert.equal(env.countDocListeners('scroll'), 0);
  assert.equal(env.countWinListeners('resize'), 0);

  env.dispatchVisibility('visible');
  assert.equal(env.countDocListeners('scroll'), 1);

  ancestor.setAttribute('aria-hidden', 'true');
  env.fireDoc('scroll', { target: ancestor });
  assert.equal(env.countDocListeners('scroll'), 0);
  assert.equal(env.countWinListeners('resize'), 0);

  ancestor.removeAttribute('aria-hidden');
  chartStage.fire('pointerenter');
  assert.equal(env.countDocListeners('scroll'), 1);

  ancestor.hidden = true;
  stageHost.replaceChildren();
  activity.drawLines(stageHost, winInfo, false);
  assert.equal(env.countDocListeners('scroll'), 0);
  assert.equal(env.countWinListeners('resize'), 0);

  activity.destroy();
  assert.equal(env.countDocListeners('scroll'), 0);
  assert.equal(env.countDocListeners('visibilitychange'), 0);
  assert.equal(env.countWinListeners('resize'), 0);
});

test('R7-08 2/4: requestDay 隐藏态慢回包标记 dirtyWhileHidden 推迟重绘，恢复可见后按真实宽度重绘一次', async () => {
  const env = createQuotaActivityEnv({ initialRectWidth: 960 });
  const ancestor = env.doc.createElement('section');
  const wrap = env.doc.createElement('div');
  ancestor.appendChild(wrap);

  const deferredCompare = createDeferred();
  const ledger = buildSampleQuotaLedger({
    loadDay: () => deferredCompare.promise
  });

  let renderAllCalls = 0;
  let lastRenderedViewBox = '';
  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    selectedDate: '2026-12-21',
    disposed: false,
    opts: {
      todayStr: '2026-12-21',
      navState: {
        activityMetric: 'tokens',
        activityChart: { lineMode: 'compare', comparisons: ['2026-12-15'] }
      }
    },
    data: { todayStr: '2026-12-21', quotaLedger: ledger }
  };

  let activity = null;
  const winInfo = { today: new Date(2026, 11, 21), todayKey: '2026-12-21', firstStr: '2026-12-10' };
  const renderAll = () => {
    renderAllCalls += 1;
    wrap.replaceChildren();
    activity.drawLines(wrap, winInfo, false);
    const svg = wrap.querySelector('svg[data-qa-chart]');
    lastRenderedViewBox = svg ? (svg.getAttribute('viewBox') || '') : '';
  };

  activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll,
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  renderAll();
  assert.equal(renderAllCalls, 1);
  assert.equal(lastRenderedViewBox, '0 0 960 235');

  ancestor.setAttribute('hidden', '');
  env.setRectWidth(0);

  deferredCompare.resolve({
    accountScopeKey: 'acct_r7',
    tokenStartDayYmd: '2026-12-15',
    tokenEndDayYmd: '2026-12-15',
    tokenSlots: { '2026-12-15': [111, 222, 333, 444] }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(renderAllCalls, 1);
  assert.equal(activity.isDirtyWhileHidden(), true);
  assert.deepEqual(ledger.tokenSlots['2026-12-15'], [111, 222, 333, 444]);
  assert.equal(lastRenderedViewBox, '0 0 960 235');

  ancestor.removeAttribute('hidden');
  env.setRectWidth(1040);
  for (const mo of env.mutationObservers) {
    mo.trigger([{ type: 'attributes', target: ancestor, attributeName: 'hidden' }]);
  }

  assert.equal(renderAllCalls, 2);
  assert.equal(activity.isDirtyWhileHidden(), false);
  assert.equal(lastRenderedViewBox, '0 0 1040 235');

  const deferredDetail = createDeferred();
  ledger.loadDay = () => deferredDetail.promise;
  st.selectedDate = '2026-12-14';
  st.subviews.day = 'daily_classic';
  const detailHost = env.doc.createElement('div');
  wrap.appendChild(detailHost);
  activity.detail(detailHost, '2026-12-14', true);

  env.dispatchVisibility('hidden');
  env.setRectWidth(0);
  deferredDetail.resolve({
    accountScopeKey: 'acct_r7',
    tokenStartDayYmd: '2026-12-14',
    tokenEndDayYmd: '2026-12-14',
    tokenSlots: { '2026-12-14': [500, 600, 700, 800] }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(renderAllCalls, 2);
  assert.equal(activity.isDirtyWhileHidden(), true);

  env.setRectWidth(980);
  env.dispatchVisibility('visible');
  assert.equal(renderAllCalls, 3);
  assert.equal(activity.isDirtyWhileHidden(), false);

  activity.destroy();
});

test('R7-08 3/4: registerPopoverDismiss 收敛为单层监听，同一事件绝不在三层目标重复触发 3 遍回调', () => {
  const env = createQuotaActivityEnv({ useShadowRoot: true });
  const wrap = env.doc.createElement('div');
  const hdr = env.doc.createElement('div');
  const winNav = env.doc.createElement('div');
  const titleEl = env.doc.createElement('h3');
  const firstBadge = env.doc.createElement('span');
  const outsideNode = env.doc.createElement('button');

  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_classic' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota' } },
    data: { todayStr: '2026-12-21', quotaLedger: buildSampleQuotaLedger() }
  };

  const activity = env.context.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  activity.header(hdr, winNav, titleEl, firstBadge);
  const trigger = hdr.querySelector('[data-om-quota-pool="true"]');
  const menu = hdr.querySelector('[data-om-quota-pool-menu="true"]');

  trigger.click();
  assert.equal(menu.hidden, false);

  const totalPointerDownListeners = env.countDocListeners('pointerdown')
    + env.countWinListeners('pointerdown')
    + env.countShadowListeners('pointerdown');
  const totalKeyDownListeners = env.countDocListeners('keydown')
    + env.countWinListeners('keydown')
    + env.countShadowListeners('keydown');
  assert.equal(totalPointerDownListeners, 1);
  assert.equal(totalKeyDownListeners, 1);

  let composedPathCalls = 0;
  const insideEv = {
    type: 'pointerdown',
    target: menu,
    composedPath() {
      composedPathCalls += 1;
      return [menu, trigger, env.shadowRoot, env.doc, env.winObj];
    }
  };
  const insideDispatches = env.dispatchCaptureChain('pointerdown', insideEv);
  assert.equal(insideDispatches, 1);
  assert.equal(composedPathCalls, 1);
  assert.equal(menu.hidden, false);

  let escPreventCalls = 0;
  const escEv = {
    type: 'keydown',
    key: 'Escape',
    preventDefault() { escPreventCalls += 1; },
    stopPropagation() {}
  };
  const escDispatches = env.dispatchCaptureChain('keydown', escEv);
  assert.equal(escDispatches, 1);
  assert.equal(escPreventCalls, 1);
  assert.equal(menu.hidden, true);

  trigger.click();
  assert.equal(menu.hidden, false);
  const outsideEv = {
    type: 'pointerdown',
    target: outsideNode,
    composedPath() { return [outsideNode, env.doc, env.winObj]; }
  };
  const outsideDispatches = env.dispatchCaptureChain('pointerdown', outsideEv);
  assert.equal(outsideDispatches, 1);
  assert.equal(menu.hidden, true);

  activity.destroy();
  assert.equal(env.countDocListeners('pointerdown'), 0);
  assert.equal(env.countDocListeners('keydown'), 0);
});

test('R7-08 4/4: 配额池 combobox 补齐唯一 aria-controls 并在方向键导航时实时同步 aria-activedescendant', () => {
  const env = createQuotaActivityEnv();
  const makeInstance = () => {
    const wrap = env.doc.createElement('div');
    const hdr = env.doc.createElement('div');
    const winNav = env.doc.createElement('div');
    const titleEl = env.doc.createElement('h3');
    const firstBadge = env.doc.createElement('span');
    const st = {
      lang: 'zh-CN',
      range: 'day',
      subviews: { day: 'daily_classic' },
      pageOffset: 0,
      monthOffset: 0,
      yearOffset: 0,
      disposed: false,
      opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota' } },
      data: { todayStr: '2026-12-21', quotaLedger: buildSampleQuotaLedger() }
    };
    const act = env.context.omCreateQuotaActivity({
      doc: env.doc,
      wrap,
      st,
      renderAll() {},
      notifyNavState() {},
      createSvgNode: env.createSvgNode
    });
    act.header(hdr, winNav, titleEl, firstBadge);
    return {
      act,
      trigger: hdr.querySelector('[data-om-quota-pool="true"]'),
      menu: hdr.querySelector('[data-om-quota-pool-menu="true"]'),
      options: hdr.querySelectorAll('[data-om-quota-pool-option]')
    };
  };

  const instA = makeInstance();
  const instB = makeInstance();

  const controlsA = instA.trigger.getAttribute('aria-controls');
  const controlsB = instB.trigger.getAttribute('aria-controls');
  assert.ok(controlsA && controlsA.length > 0);
  assert.ok(controlsB && controlsB.length > 0);
  assert.notEqual(controlsA, controlsB);
  assert.equal(instA.menu.getAttribute('id'), controlsA);
  assert.equal(instB.menu.getAttribute('id'), controlsB);
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), null);

  assert.equal(instA.options.length, 3);
  const optIds = instA.options.map((o) => o.getAttribute('id'));
  assert.equal(new Set(optIds).size, 3);
  assert.ok(optIds.every((id) => Boolean(id)));

  instA.trigger.fire('keydown', { key: 'ArrowDown' });
  assert.equal(instA.menu.hidden, false);
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[0]);
  assert.equal(instA.options[0].classList.contains('is-kb-focus'), true);

  instA.trigger.fire('keydown', { key: 'ArrowDown' });
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[1]);
  assert.equal(instA.options[1].classList.contains('is-kb-focus'), true);

  instA.trigger.fire('keydown', { key: 'ArrowDown' });
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[2]);

  instA.trigger.fire('keydown', { key: 'ArrowUp' });
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[1]);

  instA.trigger.fire('keydown', { key: 'Home' });
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[0]);

  instA.trigger.fire('keydown', { key: 'End' });
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), optIds[2]);

  instA.trigger.fire('keydown', { key: 'Escape' });
  assert.equal(instA.menu.hidden, true);
  assert.equal(instA.trigger.getAttribute('aria-activedescendant'), null);

  instA.act.destroy();
  instB.act.destroy();
});

test('R7-09 1/3: pollOnce 慢轮询携带操作纪元守卫，期间手动停用或启用时绝不诈尸推翻用户意图', async () => {
  const h = createPluginGateHarness();
  const slowDisablePoll = createDeferred();
  const slowEnablePoll = createDeferred();
  let mode = 'disable-race';

  let mountCount = 0;
  let disposeCount = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    fetchState: async () => {
      if (mode === 'disable-race') return slowDisablePoll.promise;
      if (mode === 'enable-race') return slowEnablePoll.promise;
      return { enabled: false };
    }
  });

  gate.register('mod-core', {
    order: 10,
    mount() { mountCount += 1; },
    dispose() { disposeCount += 1; }
  });

  const inFlightA = gate.pollOnce();
  const manualSuspend = gate.suspendAll('user_clicked_disable');
  assert.equal(manualSuspend.changed, true);
  assert.equal(gate.isEnabled(), false);
  assert.equal(gate.isSuspended(), true);
  assert.equal(disposeCount, 1);

  slowDisablePoll.resolve({ enabled: true });
  const staleResA = await inFlightA;
  assert.equal(staleResA.ok, true);
  assert.equal(staleResA.skipped, true);
  assert.equal(staleResA.stale, true);
  assert.equal(staleResA.reason, 'stale_poll_epoch');
  assert.equal(staleResA.changed, false);
  assert.equal(gate.isEnabled(), false);
  assert.equal(gate.isSuspended(), true);
  assert.equal(mountCount, 0);

  mode = 'enable-race';
  const inFlightB = gate.pollOnce();
  const manualEnable = gate.setEnabled(true, { reason: 'user_clicked_enable' });
  assert.equal(manualEnable.changed, true);
  assert.equal(gate.isEnabled(), true);
  assert.equal(mountCount, 1);

  slowEnablePoll.resolve({ enabled: false });
  const staleResB = await inFlightB;
  assert.equal(staleResB.skipped, true);
  assert.equal(staleResB.stale, true);
  assert.equal(staleResB.reason, 'stale_poll_epoch');
  assert.equal(gate.isEnabled(), true);
  assert.equal(gate.isSuspended(), false);
  assert.equal(disposeCount, 1);

  mode = 'normal-disable';
  const freshRes = await gate.pollOnce();
  assert.equal(freshRes.ok, true);
  assert.equal(freshRes.changed, true);
  assert.equal(freshRes.enabled, false);
  assert.equal(gate.isSuspended(), true);
  assert.equal(disposeCount, 2);

  gate.destroy();
});

test('R7-09 2/3: 禁用态 startObserving 忽略自身 kill-switch 节点与宿主聊天流式变更零排序，标记丢失或残留模块合并单次修复', () => {
  const h = createPluginGateHarness();
  let disposeCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: false,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    observeTarget: h.htmlEl
  });

  gate.register('mod-a', { order: 10, initialMounted: false, mount() {}, dispose() { disposeCalls += 1; } });
  gate.register('mod-b', { order: 20, initialMounted: false, mount() {}, dispose() { disposeCalls += 1; } });

  const obs = h.createdObservers[0];
  assert.ok(obs);
  const killStyleEl = h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID);
  assert.ok(killStyleEl);

  const rafBefore = h.stats().rafScheduledCount;
  const syncBefore = gate.getStatus().domSyncCount;

  const origSort = Array.prototype.sort;
  let sortCalls = 0;
  Array.prototype.sort = function trackedSort(...args) {
    sortCalls += 1;
    return origSort.apply(this, args);
  };

  try {
    obs.trigger([
      { type: 'childList', target: h.headEl, addedNodes: [killStyleEl], removedNodes: [] },
      { type: 'attributes', target: h.htmlEl, attributeName: pluginGateMod.DISABLED_ATTR }
    ]);

    for (let i = 0; i < 200; i++) {
      const tokenSpan = h.createEl('span');
      tokenSpan.textContent = 'tok-' + i;
      obs.trigger([{ type: 'childList', target: h.bodyEl, addedNodes: [tokenSpan], removedNodes: [] }]);
    }

    assert.equal(sortCalls, 0);
    assert.equal(h.stats().rafScheduledCount, rafBefore);
    assert.equal(disposeCalls, 0);

    killStyleEl.remove();
    h.htmlEl.removeAttribute(pluginGateMod.DISABLED_ATTR);
    for (let i = 0; i < 10; i++) {
      obs.trigger([{ type: 'childList', target: h.headEl, addedNodes: [], removedNodes: [killStyleEl] }]);
    }

    assert.equal(h.stats().activeRafCount, 1);
    assert.equal(sortCalls, 0);

    h.flushRaf();
    assert.equal(h.htmlEl.getAttribute(pluginGateMod.DISABLED_ATTR), 'true');
    assert.ok(h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID));
    assert.equal(sortCalls, 0);
  } finally {
    Array.prototype.sort = origSort;
  }

  assert.equal(gate.getStatus().domSyncCount, syncBefore);

  let leakedDisposeCalls = 0;
  gate.register('mod-leaked', {
    order: 30,
    initialMounted: true,
    mount() {},
    dispose() { leakedDisposeCalls += 1; }
  });
  assert.equal(leakedDisposeCalls, 1);

  let strayDisposeCalls = 0;
  let strayMountCalls = 0;
  const gate2 = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    observeTarget: h.htmlEl
  });
  gate2.register('mod-stray', {
    order: 15,
    mount() { strayMountCalls += 1; },
    dispose() { strayDisposeCalls += 1; }
  });
  gate2.suspendAll('manual_off');
  assert.equal(strayDisposeCalls, 1);

  const obs2 = h.createdObservers[1];
  const rafBeforeStray = h.stats().rafScheduledCount;
  for (let i = 0; i < 50; i++) {
    obs2.trigger([{ type: 'childList', target: h.bodyEl, addedNodes: [h.createEl('p')], removedNodes: [] }]);
  }
  assert.equal(h.stats().rafScheduledCount, rafBeforeStray);
  assert.equal(strayMountCalls, 0);

  gate.destroy();
  gate2.destroy();
});

test('R7-09 3/3: register 替换同名已挂载模块先安全销毁旧实例，resumeAll 仅在 mount 未抛异常时置 mounted=true', () => {
  const h = createPluginGateHarness();
  const events = [];

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame
  });

  const unregisterOld = gate.register('shared-mod', {
    order: 10,
    mount() { events.push('mount:old'); },
    dispose(reason) {
      events.push('dispose:old:' + reason);
      throw new Error('old_dispose_boom');
    }
  });

  gate.register('shared-mod', {
    order: 10,
    mount() { events.push('mount:new'); },
    dispose(reason) { events.push('dispose:new:' + reason); }
  });

  assert.deepEqual(events, ['dispose:old:plugin_module_replaced']);

  unregisterOld();
  assert.equal(gate.listModules().length, 1);
  assert.equal(gate.listModules()[0].id, 'shared-mod');

  let shouldFailMount = true;
  let brokenDisposeCalls = 0;

  gate.register('ok-first', {
    order: 5,
    mount() { events.push('mount:ok-first'); },
    dispose() { events.push('dispose:ok-first'); }
  });
  gate.register('broken-mid', {
    order: 20,
    mount() {
      events.push('mount:broken-mid');
      if (shouldFailMount) throw new Error('mount_failed');
    },
    dispose() {
      brokenDisposeCalls += 1;
      events.push('dispose:broken-mid');
    }
  });
  gate.register('ok-last', {
    order: 30,
    mount() { events.push('mount:ok-last'); },
    dispose() { events.push('dispose:ok-last'); }
  });

  gate.suspendAll('suspend_1');
  assert.equal(brokenDisposeCalls, 1);
  assert.equal(events.includes('dispose:new:suspend_1'), true);
  assert.equal(events.filter((x) => x.startsWith('dispose:old')).length, 1);

  const resumeRes = gate.resumeAll('resume_1');
  assert.equal(resumeRes.ok, true);
  assert.deepEqual(resumeRes.mountedModules, ['ok-first', 'shared-mod', 'ok-last']);
  assert.deepEqual(resumeRes.failedModules, ['broken-mid']);

  const modsAfterFail = new Map(gate.listModules().map((m) => [m.id, m.mounted]));
  assert.equal(modsAfterFail.get('ok-first'), true);
  assert.equal(modsAfterFail.get('shared-mod'), true);
  assert.equal(modsAfterFail.get('broken-mid'), false);
  assert.equal(modsAfterFail.get('ok-last'), true);

  gate.suspendAll('suspend_2');
  assert.equal(brokenDisposeCalls, 1);

  shouldFailMount = false;
  const resumeRes2 = gate.resumeAll('resume_2');
  assert.equal(resumeRes2.mountedModules.includes('broken-mid'), true);
  const modsAfterRecover = new Map(gate.listModules().map((m) => [m.id, m.mounted]));
  assert.equal(modsAfterRecover.get('broken-mid'), true);

  gate.destroy();
});
