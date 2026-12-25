'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require('../lib/meter-core');
const redesign = require('../src/renderer/plan-page-redesign');

function createQuotaTestEnv({ lang = 'zh-CN', winOverrides = {} } = {}) {
  const docListeners = [];
  const winListeners = [];

  function addL(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    list.push({ type, fn, capture, active: true });
  }
  function remL(list, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
    for (const item of list) {
      if (item.active && item.type === type && item.fn === fn && item.capture === capture) {
        item.active = false;
      }
    }
  }
  function fireL(list, type, ev) {
    for (const item of list.slice()) {
      if (item.active && item.type === type) {
        item.fn(ev);
        if (ev._immediateStopped) break;
      }
    }
  }

  class MockEl {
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
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => { if (c) s.add(c); });
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { if (v) this.attrs.id = String(v); else delete this.attrs.id; }
    get textContent() {
      return this.children.length ? this._text + this.children.map(c => c.textContent).join('') : this._text;
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(n) {
      if (!n) return n;
      this.children.push(n);
      n.parentNode = this;
      n.parentElement = this;
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) {
      this.children = [];
      this._text = '';
      this.append(...nodes);
    }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, extra = {}) {
      const ev = {
        type: k,
        target: this,
        defaultPrevented: false,
        stopped: false,
        _immediateStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.stopped = true; this._immediateStopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode; }
          p.push(doc);
          return p;
        },
        ...extra
      };
      for (const fn of (this.listeners[k] || []).slice()) {
        fn(ev);
        if (ev._immediateStopped) break;
      }
      return ev;
    }
    click() { if (!this.disabled) return this.fire('click'); return null; }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() { return { width: 860, height: 235, left: 0, top: 0, right: 860, bottom: 235 }; }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    querySelectorAll(sel) {
      const nodes = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
      if (sel === '*') return nodes;
      const tagM = sel.match(/^([a-zA-Z0-9_-]+)/);
      const tagName = tagM ? tagM[1].toLowerCase() : null;
      const attrs = Array.from(sel.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
      const classes = Array.from(sel.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
      return nodes.filter(c => {
        if (!tagName && !attrs.length && !classes.length) return false;
        if (tagName && c.tagName !== tagName) return false;
        const okAttr = attrs.every(([, k, v]) => k in c.attrs && (v === undefined || c.attrs[k] === v));
        const okCls = classes.every(cls => c.classList.contains(cls));
        return okAttr && okCls;
      });
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const winObj = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 100,
    screenY: 100,
    screenLeft: 100,
    screenTop: 100,
    PointerEvent: function PointerEvent() {},
    addEventListener(type, fn, opts) { addL(winListeners, type, fn, opts); },
    removeEventListener(type, fn, opts) { remL(winListeners, type, fn, opts); },
    requestAnimationFrame(cb) { cb(16); return 1; },
    cancelAnimationFrame() {},
    ...winOverrides
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: winObj,
    createElement(tag) { return new MockEl(tag); },
    createElementNS(_ns, tag) { return new MockEl(tag); },
    addEventListener(type, fn, opts) { addL(docListeners, type, fn, opts); },
    removeEventListener(type, fn, opts) { remL(docListeners, type, fn, opts); }
  };

  const dictByLang = {
    'zh-CN': {
      'common.other': '\u5176\u4ed6',
      'quotaActivity.main': 'Gemini \u4e3b\u6c60',
      'quotaActivity.third': '3P \u6c60',
      'quotaActivity.observedDays': '\u5df2\u89c2\u6d4b {observed} \u5929'
    },
    en: {
      'common.other': 'Other',
      'quotaActivity.main': 'Gemini main pool',
      'quotaActivity.third': '3P pool',
      'quotaActivity.observedDays': '{observed} observed days'
    },
    ja: {
      'common.other': '\u305d\u306e\u4ed6',
      'quotaActivity.main': 'Gemini \u30e1\u30a4\u30f3',
      'quotaActivity.third': '3P \u30d7\u30fc\u30eb',
      'quotaActivity.observedDays': '{observed} \u65e5\u89b3\u6e2c'
    },
    de: {
      'common.other': 'Sonstige',
      'quotaActivity.main': 'Gemini Hauptpool',
      'quotaActivity.third': '3P-Pool',
      'quotaActivity.observedDays': '{observed} beobachtete Tage'
    }
  };

  const ctx = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Intl,
    setTimeout,
    clearTimeout,
    window: winObj,
    document: doc,
    PointerEvent: winObj.PointerEvent,
    requestAnimationFrame: winObj.requestAnimationFrame,
    cancelAnimationFrame: winObj.cancelAnimationFrame,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    omHmParseYmd(s) {
      const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    },
    omHmFormatYmd(dt) {
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    },
    omHmAddDays(dt, n) {
      return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n);
    },
    omHmFormatDotYmd(dt) {
      return `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, '0')}.${String(dt.getDate()).padStart(2, '0')}`;
    },
    omHmFormatShortDot(s) { return String(s || '').slice(5).replace('-', '.'); },
    omHmGetMondayOfWeek(dt) {
      const day = (dt.getDay() + 6) % 7;
      return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - day);
    },
    omHmGetIsoWeekNum() { return 51; },
    omHmIsolateRtl(s) { return s; },
    omHmShortTok(n) { return String(n); },
    omHmMonotoneSplinePath(pts) {
      return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    },
    omHmMonthT(_l, k) { return k; },
    __AG_T_FOR_LANG__(targetLang, fullKey, vars) {
      const table = dictByLang[targetLang] || dictByLang.en;
      let val = table[fullKey] || fullKey;
      if (vars && typeof vars === 'object') {
        for (const [k, v] of Object.entries(vars)) {
          val = val.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      }
      return val;
    }
  });
  ctx.globalThis = ctx;

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-activity.js'), 'utf8');
  vm.runInContext(src, ctx, { filename: 'quota-activity.js' });

  return {
    ctx,
    doc,
    winObj,
    lang,
    createSvgNode(tag) { return new MockEl(tag); },
    fireDocKeyDown(extra) {
      const ev = {
        type: 'keydown',
        target: doc.activeElement || doc,
        defaultPrevented: false,
        stopped: false,
        _immediateStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.stopped = true; this._immediateStopped = true; },
        ...extra
      };
      fireL(docListeners, 'keydown', ev);
      return ev;
    }
  };
}

function createDropdownDomHarness() {
  const byId = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function matchSimple(el, sel) {
    let rem = sel;
    for (const m of sel.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      const av = el.getAttribute(m[1]);
      if (av === null || (m[2] !== undefined && av !== m[2])) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName !== tag.toUpperCase()) return false;
    return true;
  }

  function parseHtmlInto(parent, html) {
    parent.children.forEach(c => { c.parentNode = null; c.parentElement = null; });
    parent.children.length = 0;
    const raw = String(html || '');
    if (!raw.trim()) return;
    const stack = [parent];
    const tokenRe = /<(\/)?([a-zA-Z0-9-]+)([^>]*?)(\/)?>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
      const cur = stack[stack.length - 1];
      if (m[5] !== undefined) {
        if (m[5]) cur._text += m[5];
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
      const child = makeEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        child.setAttribute(am[1], am[2] !== undefined ? am[2] : '');
      }
      cur.appendChild(child);
      if (!selfClose) stack.push(child);
    }
  }

  function makeEl(tag = 'div', id = '') {
    const attrs = new Map();
    const cls = new Set();
    const listeners = new Map();
    let rawHtml = '';
    const node = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '',
      parentNode: null,
      parentElement: null,
      children: [],
      _text: '',
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      title: '',
      scrollTop: 0,
      scrollHeight: 300,
      clientHeight: 200,
      offsetTop: 0,
      offsetHeight: 28,
      focusCalls: 0,
      selectionStart: null,
      selectionEnd: null,
      style: { display: '', cssText: '', setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      get firstChild() { return node.children[0] || null; },
      get className() { return Array.from(cls).join(' '); },
      set className(v) {
        cls.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) cls.add(c);
        attrs.set('class', Array.from(cls).join(' '));
      },
      classList: {
        add(...xs) { xs.forEach(x => { if (x) cls.add(x); }); attrs.set('class', Array.from(cls).join(' ')); },
        remove(...xs) { xs.forEach(x => cls.delete(x)); attrs.set('class', Array.from(cls).join(' ')); },
        toggle(x, force) {
          const on = typeof force === 'boolean' ? force : !cls.has(x);
          if (on) cls.add(x); else cls.delete(x);
          attrs.set('class', Array.from(cls).join(' '));
          return on;
        },
        contains(x) { return cls.has(x); }
      },
      get textContent() {
        return node.children.length ? node._text + node.children.map(c => c.textContent).join('') : node._text;
      },
      set textContent(v) {
        node.children.length = 0;
        node._text = String(v ?? '');
        rawHtml = node._text;
      },
      get innerHTML() { return rawHtml; },
      set innerHTML(v) {
        rawHtml = String(v ?? '');
        node._text = '';
        parseHtmlInto(node, rawHtml);
      },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id') { node.id = sv; if (sv) byId.set(sv, node); }
        else if (k === 'class') node.className = sv;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.nodeType === 11) {
          for (const c of ch.children.slice()) node.appendChild(c);
          ch.children.length = 0;
          return ch;
        }
        if (ch.parentNode) ch.remove();
        ch.parentNode = node;
        ch.parentElement = node;
        node.children.push(ch);
        return ch;
      },
      replaceChildren(...items) {
        node.children.forEach(c => { c.parentNode = null; c.parentElement = null; });
        node.children.length = 0;
        node._text = '';
        items.forEach(it => { if (it) node.appendChild(it); });
      },
      remove() {
        if (!node.parentNode) return;
        const i = node.parentNode.children.indexOf(node);
        if (i >= 0) node.parentNode.children.splice(i, 1);
        node.parentNode = null;
        node.parentElement = null;
      },
      focus() {
        node.focusCalls += 1;
        activeEl = node;
      },
      setSelectionRange(s, e) {
        node.selectionStart = s;
        node.selectionEnd = e;
      },
      getRootNode() {
        let cur = node;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      getBoundingClientRect() {
        return { top: 80, left: 40, right: 260, bottom: 112, width: 220, height: 32 };
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (String(sel).split(',').some(p => matchSimple(cur, p.trim()))) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (String(sel).split(',').some(p => matchSimple(ch, p.trim()))) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      addEventListener(t, fn) {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        if (!listeners.has(t)) return;
        listeners.set(t, listeners.get(t).filter(f => f !== fn));
      },
      dispatch(type, extra = {}) {
        const ev = {
          type,
          target: node,
          defaultPrevented: false,
          stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          ...extra
        };
        for (const fn of (listeners.get(type) || []).slice()) fn(ev);
        return ev;
      }
    };
    if (id) node.setAttribute('id', id);
    return node;
  }

  const root = makeEl('div', 'shadow-host');
  const doc = {
    body: root,
    head: makeEl('head'),
    documentElement: root,
    get activeElement() { return activeEl; },
    set activeElement(v) { activeEl = v; },
    createElement: (tag) => makeEl(tag),
    createDocumentFragment: () => ({ nodeType: 11, children: [], appendChild(c) { this.children.push(c); return c; } }),
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      if (!docListeners.has(t)) return;
      docListeners.set(t, docListeners.get(t).filter(f => f !== fn));
    },
    dispatch(type, extra = {}) {
      const ev = {
        type,
        target: extra.target || root,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...extra
      };
      for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
      return ev;
    }
  };
  return { root, doc, byId, makeEl, getActiveEl: () => activeEl, setActiveEl: (v) => { activeEl = v; } };
}

test('R29-08.1: buildCumSlices 五池及以上聚合闭环 100% 且复用多语言 Other 词条', () => {
  const fivePoolLedger = {
    accountScopeKey: 'acct_5pool',
    todayStr: '2026-12-21',
    pools: [
      'shared_gemini_main',
      'shared_3p_pool',
      'shared_gemini_helium',
      'shared_gemini_carbon',
      'shared_gemini_argon'
    ],
    byPool: {
      shared_gemini_main: { dailyMap: { '2026-12-20': { totalPp: 20 }, '2026-12-21': { totalPp: 18 } } },
      shared_3p_pool: { dailyMap: { '2026-12-20': { totalPp: 14 }, '2026-12-21': { totalPp: 10 } } },
      shared_gemini_helium: { dailyMap: { '2026-12-20': { totalPp: 10 }, '2026-12-21': { totalPp: 8 } } },
      shared_gemini_carbon: { dailyMap: { '2026-12-20': { totalPp: 12 } } },
      shared_gemini_argon: { dailyMap: { '2026-12-21': { totalPp: 8 } } }
    }
  };
  const spanEntries = [
    { date: '2026-12-20', observed: true, tokens: 56 },
    { date: '2026-12-21', observed: true, tokens: 44 }
  ];

  for (const [lang, expectedPrefix] of [
    ['zh-CN', '\u5176\u4ed6 (2)'],
    ['en', 'Other (2)'],
    ['ja', '\u305d\u306e\u4ed6 (2)'],
    ['de', 'Sonstige (2)']
  ]) {
    const env = createQuotaTestEnv({ lang });
    const wrap = env.doc.createElement('div');
    const st = {
      lang,
      range: 'all',
      subviews: { day: 'daily_1', all: 'cum_3' },
      pageOffset: 0,
      monthOffset: 0,
      yearOffset: 0,
      disposed: false,
      opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota' } },
      data: { todayStr: '2026-12-21', quotaLedger: fivePoolLedger }
    };
    const act = env.ctx.omCreateQuotaActivity({
      doc: env.doc,
      wrap,
      st,
      renderAll() {},
      notifyNavState() {},
      createSvgNode: env.createSvgNode
    });
    const adapter = act.createMetricAdapter('2026-12-21', ['#111', '#222', '#333', '#444', '#555']);
    const slices = adapter.buildCumSlices('pool', spanEntries, 100, { tr: (_k, _v, fb) => fb });

    assert.equal(slices.length, 4);
    assert.equal(slices[0].tokens, 38);
    assert.equal(slices[1].tokens, 24);
    assert.equal(slices[2].tokens, 18);
    assert.equal(slices[3].tokens, 20);
    assert.equal(slices[3].name, expectedPrefix);
    assert.equal(slices.reduce((s, x) => s + x.tokens, 0), 100);
    const pctSum = Number(slices.reduce((s, x) => s + parseFloat(x.pct), 0).toFixed(1));
    assert.equal(pctSum, 100);
    assert.match(slices[3].sub, /2/);
    act.destroy();
  }

  const sixEqualLedger = {
    accountScopeKey: 'acct_6pool',
    todayStr: '2026-12-21',
    pools: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
    byPool: {
      p1: { dailyMap: { '2026-12-21': { totalPp: 10 } } },
      p2: { dailyMap: { '2026-12-21': { totalPp: 10 } } },
      p3: { dailyMap: { '2026-12-21': { totalPp: 10 } } },
      p4: { dailyMap: { '2026-12-21': { totalPp: 10 } } },
      p5: { dailyMap: { '2026-12-21': { totalPp: 10 } } },
      p6: { dailyMap: { '2026-12-21': { totalPp: 10 } } }
    }
  };
  const env6 = createQuotaTestEnv({ lang: 'en' });
  const st6 = {
    lang: 'en',
    range: 'all',
    subviews: { day: 'daily_1', all: 'cum_3' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota' } },
    data: { todayStr: '2026-12-21', quotaLedger: sixEqualLedger }
  };
  const act6 = env6.ctx.omCreateQuotaActivity({
    doc: env6.doc,
    wrap: env6.doc.createElement('div'),
    st: st6,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env6.createSvgNode
  });
  const slices6 = act6.createMetricAdapter('2026-12-21', ['#1', '#2', '#3', '#4', '#5']).buildCumSlices(
    'pool',
    [{ date: '2026-12-21', observed: true, tokens: 60 }],
    60,
    { tr: (_k, _v, fb) => fb }
  );
  assert.equal(slices6.length, 4);
  assert.equal(slices6[3].name, 'Other (3)');
  assert.equal(slices6.reduce((s, x) => s + x.tokens, 0), 60);
  assert.equal(Number(slices6.reduce((s, x) => s + parseFloat(x.pct), 0).toFixed(1)), 100);
  act6.destroy();

  const threeActiveOfFiveLedger = {
    accountScopeKey: 'acct_3of5',
    todayStr: '2026-12-21',
    pools: ['shared_gemini_main', 'shared_3p_pool', 'shared_gemini_helium', 'shared_gemini_carbon', 'shared_gemini_argon'],
    byPool: {
      shared_gemini_main: { dailyMap: { '2026-12-21': { totalPp: 50 } } },
      shared_3p_pool: { dailyMap: { '2026-12-21': { totalPp: 30 } } },
      shared_gemini_helium: { dailyMap: { '2026-12-21': { totalPp: 20 } } },
      shared_gemini_carbon: { dailyMap: { '2026-12-21': { totalPp: 0 } } },
      shared_gemini_argon: { dailyMap: { '2026-12-21': { totalPp: 0 } } }
    }
  };
  const env3 = createQuotaTestEnv({ lang: 'en' });
  const st3 = {
    lang: 'en',
    range: 'all',
    subviews: { day: 'daily_1', all: 'cum_3' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'quota' } },
    data: { todayStr: '2026-12-21', quotaLedger: threeActiveOfFiveLedger }
  };
  const act3 = env3.ctx.omCreateQuotaActivity({
    doc: env3.doc,
    wrap: env3.doc.createElement('div'),
    st: st3,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env3.createSvgNode
  });
  const slices3 = act3.createMetricAdapter('2026-12-21', ['#1', '#2', '#3', '#4', '#5']).buildCumSlices(
    'pool',
    [{ date: '2026-12-21', observed: true, tokens: 100 }],
    100,
    { tr: (_k, _v, fb) => fb }
  );
  assert.equal(slices3.some(s => s.name.startsWith('Other')), false);
  assert.equal(slices3.reduce((s, x) => s + x.tokens, 0), 100);
  act3.destroy();
});

test('R29-08.2: 捕获期 Escape 的 IME 守卫与浮层 Popover 优先关闭不误清图表 pinnedIdx', () => {
  const env = createQuotaTestEnv({ lang: 'en' });
  const wrap = env.doc.createElement('div');
  const ledger = {
    accountScopeKey: 'acct_esc',
    todayStr: '2026-12-21',
    tokenStartDayYmd: '2026-12-01',
    tokenEndDayYmd: '2026-12-21',
    tokenSlots: {
      '2026-12-21': [120, 240, 360, 480],
      '2026-12-20': [100, 200, 300, 400]
    },
    pools: ['shared_gemini_main'],
    byPool: { shared_gemini_main: { dailyMap: {} } }
  };
  const st = {
    lang: 'en',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: '2026-12-21', navState: { activityMetric: 'tokens' } },
    data: { todayStr: '2026-12-21', quotaLedger: ledger }
  };
  const act = env.ctx.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });

  const winInfo = { today: new Date(2026, 11, 21), todayKey: '2026-12-21', firstStr: '2026-12-01' };
  act.drawLines(wrap, winInfo, false);

  const targets = wrap.querySelectorAll('.om-qa-hit-rect');
  assert.ok(targets.length > 0);
  targets[1].click();

  const inspectEl = wrap.querySelector('[data-qa-tooltip="true"]');
  assert.ok(inspectEl);
  assert.equal(inspectEl.getAttribute('data-pinned'), 'true');
  assert.equal(inspectEl.classList.contains('is-visible'), true);

  const dateTrigger = wrap.querySelector('[data-qa-compare-date="true"]');
  const calPopover = wrap.querySelector('[data-qa-date-popover="true"]');
  assert.ok(dateTrigger && calPopover);
  dateTrigger.click();
  assert.equal(calPopover.hidden, false);

  const evComposing = env.fireDocKeyDown({ key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(evComposing.defaultPrevented, false);
  assert.equal(calPopover.hidden, false);
  assert.equal(inspectEl.getAttribute('data-pinned'), 'true');

  const ev229 = env.fireDocKeyDown({ key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ev229.defaultPrevented, false);
  assert.equal(calPopover.hidden, false);
  assert.equal(inspectEl.getAttribute('data-pinned'), 'true');

  const evEscPopover = env.fireDocKeyDown({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(evEscPopover.defaultPrevented, true);
  assert.equal(evEscPopover.stopped, true);
  assert.equal(calPopover.hidden, true);
  assert.equal(env.doc.activeElement, dateTrigger);
  assert.equal(inspectEl.getAttribute('data-pinned'), 'true');
  assert.equal(inspectEl.classList.contains('is-visible'), true);

  const evEscPin = env.fireDocKeyDown({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(evEscPin.defaultPrevented, true);
  assert.equal(evEscPin.stopped, true);
  assert.equal(inspectEl.getAttribute('data-pinned'), 'false');
  assert.equal(inspectEl.classList.contains('is-visible'), false);

  act.destroy();
});

test('R29-08.3: slots 日期槽锚定账本基准 todayStr 且 isQuotaSurfaceHidden 支持 Windows -30000 最小化短路', () => {
  const env = createQuotaTestEnv({ lang: 'en' });
  const wrap = env.doc.createElement('div');
  const now = new Date();
  const realToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const futureAnchor = `${now.getFullYear() + 1}-06-15`;
  const pastAnchor = '2025-03-10';

  const stPast = {
    lang: 'en',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: pastAnchor, navState: { activityMetric: 'tokens' } },
    data: {
      todayStr: pastAnchor,
      quotaLedger: {
        accountScopeKey: 'acct_past',
        todayStr: pastAnchor,
        tokenStartDayYmd: '2025-03-01',
        tokenEndDayYmd: '2025-03-20',
        tokenSlots: {
          '2025-03-09': [0, 0, 0, 0],
          '2025-03-11': [0, 0, 0, 0]
        },
        pools: ['shared_gemini_main'],
        byPool: {
          shared_gemini_main: {
            dailyMap: {
              '2025-03-11': { totalPp: 15, slots: [{ slotIdx: 0, pp: 15, samples: 1 }] }
            }
          }
        }
      }
    }
  };
  const actPast = env.ctx.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st: stPast,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });
  assert.deepEqual(Array.from(actPast.slots('2025-03-09')), [0, 0, 0, 0]);
  assert.deepEqual(Array.from(actPast.slots('2025-03-11')), [null, null, null, null]);

  stPast.opts.navState.activityMetric = 'quota';
  const actPastQ = env.ctx.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st: stPast,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });
  assert.deepEqual(Array.from(actPastQ.slots('2025-03-11')), [null, null, null, null]);

  const stFuture = {
    lang: 'en',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: { todayStr: futureAnchor, navState: { activityMetric: 'tokens' } },
    data: {
      todayStr: futureAnchor,
      quotaLedger: {
        accountScopeKey: 'acct_future',
        todayStr: futureAnchor,
        tokenStartDayYmd: '2020-01-01',
        tokenEndDayYmd: futureAnchor,
        tokenSlots: {},
        pools: ['shared_gemini_main'],
        byPool: { shared_gemini_main: { dailyMap: {} } }
      }
    }
  };
  const actFuture = env.ctx.omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st: stFuture,
    renderAll() {},
    notifyNavState() {},
    createSvgNode: env.createSvgNode
  });
  assert.deepEqual(Array.from(actFuture.slots(realToday)), [0, 0, 0, 0]);

  assert.equal(actPast.isQuotaSurfaceHidden(), false);
  env.winObj.screenX = -32000;
  assert.equal(actPast.isQuotaSurfaceHidden(), true);
  env.winObj.screenX = 100;

  env.winObj.screenY = -30000;
  assert.equal(actPast.isQuotaSurfaceHidden(), true);
  env.winObj.screenY = 100;

  env.winObj.screenLeft = -32000;
  assert.equal(actPast.isQuotaSurfaceHidden(), true);
  env.winObj.screenLeft = 100;

  env.winObj.screenTop = -31000;
  assert.equal(actPast.isQuotaSurfaceHidden(), true);
  env.winObj.screenTop = 100;

  assert.equal(actPast.isQuotaSurfaceHidden(), false);

  actPast.destroy();
  actPastQ.destroy();
  actFuture.destroy();
});

test('R29-09.1: closeOpenRegionDropdowns 规范关闭下拉、取消 50ms 聚焦定时器并联动关闭日历与 3D 滚轮；refresh 支持展开态同步刷新', async () => {
  const dom = createDropdownDomHarness();

  const card = dom.makeEl('div', 'plan-detail-card');
  const toggleBtn = dom.makeEl('button', 'btn-plan-detail-toggle');
  const customForm = dom.makeEl('div', 'plan-custom-form');
  dom.root.appendChild(toggleBtn);
  dom.root.appendChild(card);
  card.appendChild(customForm);

  const ddWrap = dom.makeEl('div', 'test-dd-wrap');
  ddWrap.className = 'ag-dropdown-wrapper';
  const ddTrig = dom.makeEl('button', 'test-dd-trigger');
  ddTrig.className = 'ag-dropdown-trigger';
  const ddLabel = dom.makeEl('span', 'test-dd-label');
  const ddMenu = dom.makeEl('div', 'test-dd-menu');
  ddMenu.className = 'ag-dropdown-menu';
  ddWrap.appendChild(ddTrig);
  ddTrig.appendChild(ddLabel);
  ddWrap.appendChild(ddMenu);
  card.appendChild(ddWrap);

  const dpWrap = dom.makeEl('div', 'valid-end-picker-wrap');
  const dpTrig = dom.makeEl('button', 'valid-end-trigger');
  const dpPop = dom.makeEl('div', 'valid-end-popover');
  const dpHidden = dom.makeEl('input', 'input-valid-end');
  dpWrap.appendChild(dpTrig);
  dpWrap.appendChild(dpPop);
  dpWrap.appendChild(dpHidden);
  customForm.appendChild(dpWrap);

  let wheelCloseCalls = [];
  let activeLang = 'zh-CN';
  let currentVal = 'US';
  let optionsList = [
    { value: 'US', label: 'US United States', displayRight: '$19.99' },
    { value: 'JP', label: 'JP Japan', displayRight: 'JPY 2900' },
    { value: 'DE', label: 'DE Germany', displayRight: 'EUR 21.99' },
    { value: 'GB', label: 'GB United Kingdom', displayRight: 'GBP 18.99' },
    { value: 'FR', label: 'FR France', displayRight: 'EUR 21.99' },
    { value: 'KR', label: 'KR South Korea', displayRight: 'KRW 29000' },
    { value: 'SG', label: 'SG Singapore', displayRight: 'SGD 28.99' }
  ];

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Promise,
    Intl,
    setTimeout,
    clearTimeout,
    document: dom.doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    shadow: dom.root,
    activeTokenView: 'tokens',
    get currentPanelLanguage() { return activeLang; },
    set currentPanelLanguage(v) { activeLang = v; },
    ANTIGRAVITY_TOKEN_DATA: { planStatus: { email: 'u@test.com', currency: 'USD' } },
    COUNTRY_OPTIONS: [],
    CURRENCY_OPTIONS: [],
    enhancedDropdowns: new Map(),
    isHydratingUiControls: false,
    userActionSeq: 0,
    el: (id) => dom.byId.get(id) || null,
    addClass: (n, c) => n?.classList?.add(c),
    removeClass: (n, c) => n?.classList?.remove(c),
    hasClass: (n, c) => Boolean(n?.classList?.contains(c)),
    t: (k) => k,
    runWithUiHydration: (fn) => fn(),
    positionFloatingPanels: () => {},
    renderPlanDetail: () => {},
    renderActiveCostEstimateView: () => {},
    formatLocalYmdDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    getPanelDateLocale: (l) => l || activeLang,
    localizeRegionDisplayValue: (v) => v,
    formatPresetRegionLineParts: (p) => ({ left: p.id, right: '', full: p.id }),
    getLocalizedPresetName: (p) => p.name || p.id || '',
    DP_EN_MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    planPageRedesignCtrl: {
      isWheelPointerActive: () => false,
      closeWheel: (opts) => { wheelCloseCalls.push(opts); },
      cancelInlinePriceEdit: () => {}
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const ddSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dropdown.js'), 'utf8');
  vm.runInContext(ddSrc, sandbox, { filename: 'dropdown.js' });

  const ctrl = sandbox.initDropdownController({
    wrapId: 'test-dd-wrap',
    triggerId: 'test-dd-trigger',
    labelId: 'test-dd-label',
    menuId: 'test-dd-menu',
    searchable: true,
    getOptions: () => optionsList,
    getSelectedValue: () => currentVal,
    onSelect: (o) => { currentVal = o.value; }
  });

  ctrl.open();
  assert.equal(ctrl.isOpen(), true);
  assert.equal(ddTrig.getAttribute('aria-expanded'), 'true');

  const inputBeforeRefresh = ddMenu.querySelector('.ag-dropdown-search-input');
  assert.ok(inputBeforeRefresh);
  inputBeforeRefresh.value = 'JP';
  inputBeforeRefresh.dispatch('input', { target: inputBeforeRefresh });
  inputBeforeRefresh.focus();
  inputBeforeRefresh.setSelectionRange(2, 2);

  optionsList = optionsList.map(o => o.value === 'JP'
    ? { ...o, label: 'JP Nippon Updated', displayRight: 'JPY 3200' }
    : o);
  currentVal = 'JP';
  activeLang = 'ja';
  ctrl.refresh();

  assert.equal(ctrl.isOpen(), true);
  const itemsAfterRefresh = ddMenu.querySelectorAll('.ag-dropdown-item');
  assert.equal(itemsAfterRefresh.length, 1);
  assert.match(itemsAfterRefresh[0].textContent, /JP Nippon Updated/);
  assert.match(itemsAfterRefresh[0].textContent, /JPY 3200/);
  assert.equal(itemsAfterRefresh[0].classList.contains('is-selected'), true);
  const inputAfterRefresh = ddMenu.querySelector('.ag-dropdown-search-input');
  assert.equal(inputAfterRefresh.value, 'JP');
  assert.equal(dom.getActiveEl(), inputAfterRefresh);

  ctrl.close();
  sandbox.setPlanDetailExpanded(true);
  dpTrig.dispatch('click');
  assert.equal(dpWrap.classList.contains('is-open'), true);
  assert.equal(dpPop.style.display, 'block');
  assert.equal(dpTrig.getAttribute('aria-expanded'), 'true');

  ctrl.open();
  assert.equal(ctrl.isOpen(), true);
  const pendingSearchInput = ddMenu.querySelector('.ag-dropdown-search-input');
  dom.setActiveEl(toggleBtn);
  const focusCallsBeforeCollapse = pendingSearchInput.focusCalls;
  wheelCloseCalls = [];

  sandbox.setPlanDetailExpanded(false);

  assert.equal(ctrl.isOpen(), false);
  assert.equal(ddWrap.classList.contains('is-open'), false);
  assert.equal(ddTrig.getAttribute('aria-expanded'), 'false');
  assert.equal(ddTrig.getAttribute('aria-activedescendant'), null);
  assert.equal(dpWrap.classList.contains('is-open'), false);
  assert.equal(dpPop.style.display, 'none');
  assert.equal(dpTrig.getAttribute('aria-expanded'), 'false');
  assert.equal(wheelCloseCalls.length, 1);
  assert.deepEqual({ ...wheelCloseCalls[0] }, { restoreFocus: false });

  await new Promise(r => setTimeout(r, 85));
  assert.equal(pendingSearchInput.focusCalls, focusCallsBeforeCollapse);
  assert.equal(dom.getActiveEl(), toggleBtn);
});

test('R29-09.2: 3D 地区滚轮按当前激活语言输出本地化地区名且补齐 Escape 的 IME 守卫与传播拦截', () => {
  const dom = createDropdownDomHarness();
  const planCard = dom.makeEl('div', 'plan-detail-card');
  const accWrap = dom.makeEl('div', 'direct-country-wrap');
  const accTrig = dom.makeEl('button', 'direct-country-trigger');
  accWrap.appendChild(accTrig);
  planCard.appendChild(accWrap);
  dom.root.appendChild(planCard);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: () => ({}),
    addEventListener() {},
    removeEventListener() {}
  };

  let curLang = 'en';
  const selectedAccounts = [];
  const statePlan = {
    tierKey: 'pro',
    tierName: 'Google AI Pro',
    accountRegion: '',
    country: '',
    subscriptionCountry: '',
    currency: 'USD',
    priceMode: 'preset'
  };

  const ctrl = redesign.createPlanPageRedesignController({
    win,
    doc: dom.doc,
    getShadowRoots: () => [dom.root],
    getEl: (id) => dom.byId.get(id) || null,
    getCore: () => core,
    getLang: () => curLang,
    getPlanStatus: () => statePlan,
    onSelectAccountRegion: (val, item) => { selectedAccounts.push({ lang: curLang, val, code: item?.code }); }
  });
  ctrl.bindDomEvents();

  const pickRegion = (langCode, regionCode) => {
    curLang = langCode;
    const w = ctrl.openWheel('account', accTrig);
    assert.ok(w);
    w.qEl.value = regionCode;
    w.qEl.dispatch('input', { target: w.qEl });
    w.confirm();
  };

  pickRegion('en', 'JP');
  pickRegion('zh-CN', 'JP');
  pickRegion('zh-TW', 'US');
  pickRegion('fr', 'JP');
  pickRegion('de', 'DE');
  pickRegion('ja', 'US');
  pickRegion('en', 'AUTO');

  assert.equal(selectedAccounts[0].val, 'JP Japan');
  assert.equal(selectedAccounts[1].val, 'JP \u65e5\u672c');
  assert.equal(selectedAccounts[2].val, 'US \u7f8e\u570b');
  assert.equal(selectedAccounts[3].val, 'JP Japon');
  assert.equal(selectedAccounts[4].val, 'DE Deutschland');
  assert.equal(/^US /.test(selectedAccounts[5].val), true);
  assert.equal(/\u7f8e\u56fd/.test(selectedAccounts[5].val), false);
  assert.equal(selectedAccounts[5].val !== 'US \u7f8e\u56fd', true);
  assert.equal(selectedAccounts[6].val, '\u672a\u77e5');

  curLang = 'en';
  const wEsc = ctrl.openWheel('account', accTrig);
  assert.ok(wEsc);

  const trigComp = accTrig.dispatch('keydown', { key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(trigComp.defaultPrevented, false);
  assert.equal(trigComp.stopped, false);
  assert.ok(ctrl.getActiveWheel());

  const trig229 = accTrig.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(trig229.defaultPrevented, false);
  assert.equal(trig229.stopped, false);
  assert.ok(ctrl.getActiveWheel());

  const trigRealEsc = accTrig.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(trigRealEsc.defaultPrevented, true);
  assert.equal(trigRealEsc.stopped, true);
  assert.equal(ctrl.getActiveWheel(), null);
  assert.equal(dom.getActiveEl(), accTrig);

  const wDocEsc = ctrl.openWheel('account', accTrig);
  assert.ok(wDocEsc);

  const docComp = dom.doc.dispatch('keydown', { key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(docComp.defaultPrevented, false);
  assert.equal(docComp.stopped, false);
  assert.ok(ctrl.getActiveWheel());

  const doc229 = dom.doc.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(doc229.defaultPrevented, false);
  assert.equal(doc229.stopped, false);
  assert.ok(ctrl.getActiveWheel());

  const docRealEsc = dom.doc.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(docRealEsc.defaultPrevented, true);
  assert.equal(docRealEsc.stopped, true);
  assert.equal(ctrl.getActiveWheel(), null);
  assert.equal(dom.getActiveEl(), accTrig);

  ctrl.destroy();
});
