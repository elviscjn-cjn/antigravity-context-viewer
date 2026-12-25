'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const { buildRenderer } = require(path.join(ROOT, 'scripts/build-renderer.js'));
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/heatmap.js'), 'utf8');
const QUOTA_ACTIVITY_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/quota-activity.js'), 'utf8');
const CHART_PALETTE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/chart-palette.js'), 'utf8');
const insightsMod = require(path.join(ROOT, 'src/renderer/insights-and-views.js'));

function createTrackedEventTarget() {
  const map = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (typeof fn !== 'function') return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const key = String(type);
      if (!map.has(key)) map.set(key, []);
      const arr = map.get(key);
      if (!arr.some((it) => it.fn === fn && it.capture === capture)) {
        arr.push({ fn, capture });
      }
    },
    removeEventListener(type, fn, opts) {
      const key = String(type);
      const arr = map.get(key);
      if (!arr) return;
      const hasExplicitCapture = typeof opts === 'boolean' || (opts && typeof opts === 'object' && 'capture' in opts);
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      for (let i = arr.length - 1; i >= 0; i -= 1) {
        if (arr[i].fn === fn && (!hasExplicitCapture || arr[i].capture === capture)) {
          arr.splice(i, 1);
        }
      }
      if (!arr.length) map.delete(key);
    },
    dispatchEvent(ev) {
      const eventObj = {
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() {},
        ...ev
      };
      const arr = (map.get(String(eventObj.type || '')) || []).slice();
      for (const item of arr) {
        item.fn(eventObj);
      }
      return !eventObj.defaultPrevented;
    },
    count(type) {
      if (!type) {
        let sum = 0;
        for (const arr of map.values()) sum += arr.length;
        return sum;
      }
      return (map.get(String(type)) || []).length;
    }
  };
}

function matchSimpleToken(el, token) {
  if (!el || el.nodeType !== 1 || !token) return false;
  if (token === '*') return true;
  const parts = token.match(/(?:#[\w-]+|\.[\w-]+|\[[^\]]+\]|^[a-zA-Z][\w-]*)/g);
  if (!parts || !parts.length) return false;
  for (const part of parts) {
    if (part.startsWith('#')) {
      if (el.id !== part.slice(1)) return false;
    } else if (part.startsWith('.')) {
      if (!el.classList.contains(part.slice(1))) return false;
    } else if (part.startsWith('[')) {
      const inner = part.slice(1, -1).trim();
      const m = inner.match(/^([^=~*^$|]+?)(?:([*^$]?=)\s*["']?([^"'\]]*?)["']?)?$/);
      if (!m) return false;
      const attrName = m[1].trim();
      const op = m[2];
      const expected = m[3] ?? '';
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else {
        if (actual === null) return false;
        if (op === '=' && actual !== expected) return false;
        if (op === '*=' && !actual.includes(expected)) return false;
        if (op === '^=' && !actual.startsWith(expected)) return false;
        if (op === '$=' && !actual.endsWith(expected)) return false;
      }
    } else if (el.tagName.toLowerCase() !== part.toLowerCase()) {
      return false;
    }
  }
  return true;
}

function matchCssSelector(el, selector) {
  const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const grp of groups) {
    const tokens = grp.split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    if (!matchSimpleToken(el, tokens[tokens.length - 1])) continue;
    let cur = el.parentElement;
    let ok = true;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let found = false;
      while (cur) {
        if (matchSimpleToken(cur, tokens[i])) {
          found = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!found) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function createMockEnvironment(initWin = {}) {
  const docTarget = createTrackedEventTarget();
  const winTarget = createTrackedEventTarget();
  const rafQueue = new Map();
  const timers = new Map();
  const mutationObservers = [];
  const resizeObservers = [];
  const storage = new Map();
  let nextRafId = 1;
  let nextTimerId = 1;

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, config) {
      this.disconnected = false;
      this.targets.push({ target, config });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    takeRecords() {
      return [];
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) {
      this.disconnected = false;
      this.targets.push(target);
    }
    unobserve(target) {
      this.targets = this.targets.filter((t) => t !== target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
  }

  function makeElement(tag, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const evTarget = createTrackedEventTarget();
    const styleStore = new Map();
    const styleObj = new Proxy({
      setProperty(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        styleStore.set(key, val);
        this[key] = val;
      },
      getPropertyValue(k) {
        return styleStore.get(String(k)) || this[String(k)] || '';
      },
      removeProperty(k) {
        const key = String(k);
        styleStore.delete(key);
        delete this[key];
      }
    }, {
      set(target, prop, value) {
        const k = String(prop);
        const v = String(value ?? '');
        target[k] = v;
        styleStore.set(k, v);
        return true;
      },
      get(target, prop) {
        if (prop in target) return target[prop];
        return styleStore.get(String(prop)) || '';
      }
    });

    const node = {
      nodeType: tag === '#fragment' ? 11 : (tag === '#text' ? 3 : 1),
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      parentElement: null,
      children: [],
      hidden: false,
      disabled: false,
      value: '',
      scrollTop: 0,
      scrollLeft: 0,
      clientWidth: 840,
      offsetWidth: 840,
      clientHeight: 360,
      offsetHeight: 360,
      isConnected: true,
      dataset: {},
      style: styleObj,
      _text: '',
      _html: '',
      get id() {
        return attrs.get('id') || '';
      },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() {
        return Array.from(classes).join(' ');
      },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
        if (classes.size) attrs.set('class', Array.from(classes).join(' '));
        else attrs.delete('class');
      },
      classList: {
        add(...cs) {
          for (const c of cs) if (c) classes.add(String(c));
          if (classes.size) attrs.set('class', Array.from(classes).join(' '));
        },
        remove(...cs) {
          for (const c of cs) classes.delete(String(c));
          if (classes.size) attrs.set('class', Array.from(classes).join(' '));
          else attrs.delete('class');
        },
        contains(c) {
          return classes.has(String(c));
        },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(String(c)) : Boolean(force);
          if (next) classes.add(String(c));
          else classes.delete(String(c));
          return next;
        }
      },
      get textContent() {
        if (node.nodeType === 3) return node._text;
        if (node.children.length) return node._text + node.children.map((c) => c.textContent).join('');
        return node._text;
      },
      set textContent(v) {
        node.children = [];
        node._html = '';
        node._text = String(v ?? '');
      },
      get innerHTML() {
        return node._html || node.textContent;
      },
      set innerHTML(v) {
        node.children = [];
        node._text = '';
        node._html = String(v ?? '');
      },
      get firstChild() {
        return node.children[0] || null;
      },
      get lastChild() {
        return node.children[node.children.length - 1] || null;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'class') {
          classes.clear();
          for (const c of val.split(/\s+/).filter(Boolean)) classes.add(c);
        }
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          node.dataset[camel] = val;
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return classes.size ? Array.from(classes).join(' ') : null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        return node.getAttribute(k) !== null;
      },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'class') classes.clear();
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const sub of child.children.slice()) node.appendChild(sub);
          child.children = [];
          return child;
        }
        if (child.parentNode && child.parentNode !== node) {
          child.parentNode.removeChild(child);
        }
        const existing = node.children.indexOf(child);
        if (existing >= 0) node.children.splice(existing, 1);
        child.parentNode = node;
        child.parentElement = node.nodeType === 1 ? node : null;
        node.children.push(child);
        return child;
      },
      append(...items) {
        for (const it of items) {
          if (typeof it === 'string') {
            const tn = makeElement('#text', ownerDoc);
            tn._text = it;
            node.appendChild(tn);
          } else if (it) {
            node.appendChild(it);
          }
        }
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const sub of child.children.slice()) node.insertBefore(sub, ref);
          child.children = [];
          return child;
        }
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = node;
        child.parentElement = node.nodeType === 1 ? node : null;
        const idx = ref ? node.children.indexOf(ref) : -1;
        if (idx >= 0) node.children.splice(idx, 0, child);
        else node.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = node.children.indexOf(child);
        if (idx >= 0) {
          node.children.splice(idx, 1);
          child.parentNode = null;
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (node.parentNode) node.parentNode.removeChild(node);
      },
      replaceChildren(...items) {
        for (const prev of node.children) {
          prev.parentNode = null;
          prev.parentElement = null;
        }
        node.children = [];
        node._text = '';
        node._html = '';
        node.append(...items);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode || cur.host || null;
        }
        return false;
      },
      matches(sel) {
        return matchCssSelector(node, sel);
      },
      closest(sel) {
        let cur = node;
        while (cur && cur.nodeType === 1) {
          if (matchCssSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (parent) => {
          for (const ch of parent.children || []) {
            if (ch.nodeType === 1) {
              if (matchCssSelector(ch, sel)) res.push(ch);
              walk(ch);
            }
          }
        };
        walk(node);
        return res;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { left: 20, top: 20, right: 860, bottom: 380, width: 840, height: 360 };
      },
      getRootNode() {
        return ownerDoc;
      },
      focus() {
        ownerDoc.activeElement = node;
        evTarget.dispatchEvent({ type: 'focus', target: node });
      },
      blur() {
        if (ownerDoc.activeElement === node) ownerDoc.activeElement = null;
        evTarget.dispatchEvent({ type: 'blur', target: node });
      },
      click() {
        if (!node.disabled) {
          evTarget.dispatchEvent({ type: 'click', target: node });
        }
      },
      addEventListener: evTarget.addEventListener,
      removeEventListener: evTarget.removeEventListener,
      dispatchEvent: evTarget.dispatchEvent
    };
    return node;
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: initWin.screenX ?? 120,
    screenY: initWin.screenY ?? 80,
    screenLeft: initWin.screenLeft ?? (initWin.screenX ?? 120),
    screenTop: initWin.screenTop ?? (initWin.screenY ?? 80),
    devicePixelRatio: 1,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    CustomEvent: function MockCustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        backgroundColor: 'rgb(30, 34, 42)',
        color: 'rgb(236, 236, 239)',
        getPropertyValue: (k) => el?.style?.getPropertyValue?.(k) || ''
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = nextTimerId++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    localStorage: {
      getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
      setItem: (k, v) => { storage.set(String(k), String(v)); },
      removeItem: (k) => { storage.delete(String(k)); }
    },
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    dispatchEvent: winTarget.dispatchEvent,
    listenerCount: winTarget.count
  };

  const doc = {
    nodeType: 9,
    hidden: Boolean(initWin.hidden),
    visibilityState: initWin.visibilityState || 'visible',
    defaultView: win,
    activeElement: null,
    createElement: (tag) => makeElement(tag, doc),
    createElementNS: (_ns, tag) => makeElement(tag, doc),
    createTextNode: (txt) => {
      const t = makeElement('#text', doc);
      t._text = String(txt ?? '');
      return t;
    },
    createDocumentFragment: () => makeElement('#fragment', doc),
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener: docTarget.addEventListener,
    removeEventListener: docTarget.removeEventListener,
    dispatchEvent: docTarget.dispatchEvent,
    listenerCount: docTarget.count
  };

  doc.documentElement = makeElement('html', doc);
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  }

  return {
    doc,
    win,
    rafQueue,
    flushRaf,
    mutationObservers,
    resizeObservers
  };
}

function loadProfileHeatmapRuntime(env) {
  const hmRuntime = HEATMAP_SRC.slice(HEATMAP_SRC.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const sandbox = {
    window: env.win,
    document: env.doc,
    localStorage: env.win.localStorage,
    MutationObserver: env.win.MutationObserver,
    ResizeObserver: env.win.ResizeObserver,
    CustomEvent: env.win.CustomEvent,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    getComputedStyle: env.win.getComputedStyle,
    setTimeout,
    clearTimeout,
    Date,
    Intl,
    Math,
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
    console
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(CHART_PALETTE_SRC, sandbox, { filename: 'chart-palette.js' });
  vm.runInNewContext(QUOTA_ACTIVITY_SRC, sandbox, { filename: 'quota-activity.js' });
  vm.runInNewContext(
    `${hmRuntime}\nthis.__exports = { omHmNormalizePayload, renderProfileHeatmapInto, omCreateQuotaActivity };`,
    sandbox,
    { filename: 'heatmap.js' }
  );
  return sandbox.__exports;
}

test('R33-11.1 omHmNormalizePayload: 精确剥离已内含 cacheWrite/cacheRead 反推纯净 freshInput 并保证幂等零虚高', () => {
  const env = createMockEnvironment();
  const { omHmNormalizePayload } = loadProfileHeatmapRuntime(env);

  const payload = {
    todayStr: '2026-12-24',
    dailyMap: {
      '2026-12-17': {
        input: 20000,
        cacheWrite: 80000,
        cache: 100000,
        output: 10000,
        total: 210000,
        steps: 3
      },
      '2026-12-18': {
        input: 100000,
        cacheWrite: 80000,
        cacheCreationTokensIncluded: true,
        cache: 100000,
        output: 10000,
        total: 210000,
        steps: 4
      },
      '2026-12-19': {
        input: 100000,
        cacheCreationTokensIncluded: 80000,
        cache: 100000,
        output: 10000,
        total: 210000,
        steps: 5
      },
      '2026-12-20': {
        input: 200000,
        cacheWrite: 80000,
        cache: 100000,
        inputIncludesCache: true,
        output: 10000,
        total: 210000,
        steps: 6
      },
      '2026-12-21': {
        input: 120000,
        cacheWrite: 80000,
        cache: 100000,
        inputIncludesCache: true,
        cacheCreationTokensIncluded: false,
        output: 10000,
        total: 210000,
        steps: 2
      },
      '2026-12-22': {
        input: 250000,
        uncachedInput: 20000,
        cacheWrite: 80000,
        cache: 100000,
        output: 10000,
        total: 210000
      },
      '2026-12-23': {
        input: 40000,
        cacheWrite: 80000,
        cache: 100000,
        inputIncludesCache: true,
        output: 10000,
        total: 0
      },
      '2026-12-24': {
        input: 100000,
        cache: 100000,
        output: 10000,
        total: 210000
      }
    },
    dailyInsights: {
      '2026-12-24': {
        input: 100000,
        cacheWrite: 80000,
        cacheCreationTokensIncluded: true,
        tokens: 210000,
        calls: 7,
        sessions: 2
      }
    }
  };

  const norm = omHmNormalizePayload(payload, { todayStr: '2026-12-24' });

  for (const dk of ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-24']) {
    const rec = norm.merged[dk];
    assert.ok(rec, `missing merged record for ${dk}`);
    assert.equal(rec.freshInput, 20000, `${dk} freshInput must be 20000`);
    assert.equal(rec.cacheWrite, 80000, `${dk} cacheWrite must be 80000`);
    assert.equal(rec.input, 100000, `${dk} input must equal freshInput + cacheWrite`);
    assert.equal(rec.cache, 100000, `${dk} cache must be 100000`);
    assert.equal(rec.output, 10000, `${dk} output must be 10000`);
    assert.equal(rec.total, 210000, `${dk} total must not inflate beyond 210000`);
    const hitRate = rec.cache / (rec.freshInput + rec.cacheWrite + rec.cache);
    assert.equal(hitRate, 0.5, `${dk} cache hit ratio must be 50%`);
  }

  const clamped = norm.merged['2026-12-23'];
  assert.equal(clamped.freshInput, 0);
  assert.equal(clamped.cacheWrite, 80000);
  assert.equal(clamped.input, 80000);
  assert.equal(clamped.total, 190000);

  const reNormalized = omHmNormalizePayload({ dailyMap: norm.merged }, { todayStr: '2026-12-24' });
  assert.equal(reNormalized.merged['2026-12-18'].freshInput, 20000);
  assert.equal(reNormalized.merged['2026-12-18'].input, 100000);
  assert.equal(reNormalized.merged['2026-12-18'].total, 210000);
});

test('R33-11.2 renderProfileHeatmapInto: 日详情卡片与月视图悬停及详情 cacheRate 零压低、月总 Token 零虚高', () => {
  const env = createMockEnvironment();
  const { renderProfileHeatmapInto } = loadProfileHeatmapRuntime(env);
  const mount = env.doc.createElement('div');
  env.doc.body.appendChild(mount);

  const data = {
    todayStr: '2026-12-20',
    firstUseDate: '2026-12-01',
    dailyMap: {
      '2026-12-19': {
        input: 100000,
        cacheWrite: 80000,
        cacheCreationTokensIncluded: true,
        cache: 100000,
        output: 10000,
        total: 210000,
        costUSD: 0.65
      },
      '2026-12-20': {
        input: 200000,
        cacheWrite: 80000,
        cache: 100000,
        inputIncludesCache: true,
        output: 10000,
        total: 210000,
        costUSD: 0.75
      }
    }
  };

  const ctrl = renderProfileHeatmapInto(mount, data, {
    lang: 'en',
    range: 'day',
    selectedDate: '2026-12-19',
    todayStr: '2026-12-20',
    firstUseDate: '2026-12-01',
    theme: 'dark'
  });

  const readDayDetailStats = () => {
    const boxes = mount.querySelectorAll('.om-hm-detail-stat');
    const out = {};
    for (const b of boxes) {
      const k = b.querySelector('.om-hm-detail-k')?.textContent || '';
      const v = b.querySelector('.om-hm-detail-v')?.textContent || '';
      out[k] = v;
    }
    return out;
  };

  const stats19 = readDayDetailStats();
  assert.equal(stats19['Total Tokens'], '210.0k');
  assert.equal(stats19['Uncached Input'], '100.0k');
  assert.equal(stats19['Cache Read'], '100.0k');
  assert.equal(stats19['Cache Hit'], '50.0%');

  ctrl.setRange('month');
  const monthShell = mount.querySelector('[data-om-hm-month-shell="true"]');
  assert.ok(monthShell);
  assert.equal(monthShell.getAttribute('data-month-total'), '420000');

  const day20Cell = mount.querySelector('[data-date="2026-12-20"]');
  assert.ok(day20Cell);
  day20Cell.dispatchEvent({ type: 'mouseenter', target: day20Cell, clientX: 120, clientY: 120 });
  env.flushRaf();

  const monthTip = mount.querySelector('.om-hm-m-tooltip');
  if (monthTip && monthTip.textContent) {
    assert.ok(monthTip.textContent.includes('50.0%'), `expected 50.0% in month tooltip, got: ${monthTip.textContent}`);
  }

  day20Cell.click();
  const stats20 = readDayDetailStats();
  assert.equal(stats20['Total Tokens'], '210.0k');
  assert.equal(stats20['Uncached Input'], '100.0k');
  assert.equal(stats20['Cache Hit'], '50.0%');

  ctrl.destroy();
});

test('R33-12.1 insights-and-views: Windows 同尺寸最小化恢复时通过 window focus 与 resize 冲刷 pendingHiddenSync 且 destroy 成对解绑', () => {
  const env = createMockEnvironment({
    screenX: 120,
    screenY: 80,
    visibilityState: 'visible',
    hidden: false
  });

  const sidebar = env.doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const navGroup = env.doc.createElement('div');
  navGroup.className = 'flex flex-col gap-1';
  const pluginsBtn = env.doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = 'Customizations';
  navGroup.appendChild(pluginsBtn);
  sidebar.appendChild(navGroup);
  env.doc.body.appendChild(sidebar);

  const baselineFocusListeners = env.win.listenerCount('focus');
  const baselineResizeListeners = env.win.listenerCount('resize');

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => ({
      summary: { totalTokens: 210000 },
      sessions: [],
      dailyMap: {
        '2026-12-20': { input: 20000, cacheWrite: 80000, cache: 100000, output: 10000, total: 210000 }
      }
    })
  });

  assert.equal(env.win.listenerCount('focus'), baselineFocusListeners + 1);
  assert.equal(env.win.listenerCount('resize'), baselineResizeListeners + 1);
  assert.equal(ctrl.syncMount('zh-CN'), true);
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  const countBeforeMin = ctrl.getState().syncMountCount;

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  assert.equal(env.doc.visibilityState, 'visible');
  assert.equal(env.doc.hidden, false);

  env.win.dispatchEvent(new env.win.CustomEvent('ag-host-theme-palette-change', { detail: { isLight: true } }));
  assert.equal(ctrl.getState().pendingHiddenSync, true);
  assert.equal(ctrl.getState().syncMountCount, countBeforeMin);

  env.win.dispatchEvent({ type: 'focus' });
  env.flushRaf();
  assert.equal(ctrl.getState().pendingHiddenSync, true);
  assert.equal(ctrl.getState().syncMountCount, countBeforeMin);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.screenLeft = 120;
  env.win.screenTop = 80;

  env.win.dispatchEvent({ type: 'focus' });
  assert.ok(env.rafQueue.size > 0);
  env.flushRaf();
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  assert.ok(ctrl.getState().syncMountCount > countBeforeMin);

  const countBeforeSecondMin = ctrl.getState().syncMountCount;
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  env.win.dispatchEvent(new env.win.CustomEvent('ag-host-theme-palette-change', { detail: { isLight: false } }));
  assert.equal(ctrl.getState().pendingHiddenSync, true);

  env.win.screenX = 140;
  env.win.screenY = 90;
  env.win.screenLeft = 140;
  env.win.screenTop = 90;
  env.win.dispatchEvent({ type: 'resize' });
  env.flushRaf();
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  assert.ok(ctrl.getState().syncMountCount > countBeforeSecondMin);

  ctrl.destroy();
  assert.equal(env.win.listenerCount('focus'), baselineFocusListeners);
  assert.equal(env.win.listenerCount('resize'), baselineResizeListeners);
});

test('R33-12.2 quota-activity: armDeferredVisibilityFlush 绑定 window focus 与 resize 唤醒冲刷 dirtyWhileHidden 并彻底清理监听', async () => {
  const env = createMockEnvironment({
    screenX: 100,
    screenY: 60,
    visibilityState: 'visible',
    hidden: false
  });
  const { omCreateQuotaActivity } = loadProfileHeatmapRuntime(env);

  const wrap = env.doc.createElement('div');
  env.doc.body.appendChild(wrap);

  function createDeferred() {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
  }
  let activeDeferred = createDeferred();

  const quotaLedger = {
    accountScopeKey: 'acct_r33_wake',
    pools: ['shared_gemini_main'],
    tokenStartDayYmd: '2026-12-18',
    tokenEndDayYmd: '2026-12-22',
    tokenSlots: {
      '2026-12-21': [100, 200, 300, 400],
      '2026-12-22': [150, 250, 0, 0]
    },
    byPool: {
      shared_gemini_main: {
        dailyMap: {
          '2026-12-21': { totalPp: 10, slots: [] },
          '2026-12-22': { totalPp: 5, slots: [] }
        }
      }
    },
    loadDay: () => activeDeferred.promise
  };

  let renderAllCalls = 0;
  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    selectedDate: '2026-12-15',
    pageOffset: 0,
    monthOffset: 0,
    yearOffset: 0,
    disposed: false,
    opts: {
      todayStr: '2026-12-22',
      navState: {
        activityMetric: 'tokens',
        activityChart: { lineMode: 'compare', comparisons: ['2026-12-15'] }
      }
    },
    data: {
      todayStr: '2026-12-22',
      quotaLedger
    }
  };

  const activity = omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {
      renderAllCalls += 1;
    },
    notifyNavState() {},
    createSvgNode: (tag) => env.doc.createElementNS('http://www.w3.org/2000/svg', tag)
  });

  const baseFocusCount = env.win.listenerCount('focus');
  const baseResizeCount = env.win.listenerCount('resize');

  const detailHost1 = env.doc.createElement('div');
  wrap.appendChild(detailHost1);
  activity.detail(detailHost1, '2026-12-15', true);
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  assert.equal(activity.isQuotaSurfaceHidden(), true);

  activeDeferred.resolve({
    accountScopeKey: 'acct_r33_wake',
    tokenStartDayYmd: '2026-12-15',
    tokenEndDayYmd: '2026-12-15',
    tokenSlots: { '2026-12-15': [1000, 2000, 3000, 4000] }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(activity.isDirtyWhileHidden(), true);
  assert.equal(renderAllCalls, 0);
  assert.equal(env.win.listenerCount('focus'), baseFocusCount + 1);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount + 1);

  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(activity.isDirtyWhileHidden(), true);
  assert.equal(renderAllCalls, 0);

  env.win.screenX = 100;
  env.win.screenY = 60;
  env.win.screenLeft = 100;
  env.win.screenTop = 60;
  assert.equal(activity.isQuotaSurfaceHidden(), false);

  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(activity.isDirtyWhileHidden(), false);
  assert.equal(renderAllCalls, 1);
  assert.equal(env.win.listenerCount('focus'), baseFocusCount);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount);

  st.selectedDate = '2026-12-14';
  st.opts.navState.activityChart.comparisons = ['2026-12-14'];
  activeDeferred = createDeferred();
  quotaLedger.loadDay = () => activeDeferred.promise;
  const activity2 = omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {
      renderAllCalls += 1;
    },
    notifyNavState() {},
    createSvgNode: (tag) => env.doc.createElementNS('http://www.w3.org/2000/svg', tag)
  });

  const detailHost2 = env.doc.createElement('div');
  wrap.appendChild(detailHost2);
  activity2.detail(detailHost2, '2026-12-14', true);
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;

  activeDeferred.resolve({
    accountScopeKey: 'acct_r33_wake',
    tokenStartDayYmd: '2026-12-14',
    tokenEndDayYmd: '2026-12-14',
    tokenSlots: { '2026-12-14': [500, 600, 700, 800] }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(activity2.isDirtyWhileHidden(), true);
  assert.equal(env.win.listenerCount('focus'), baseFocusCount + 1);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount + 1);

  env.win.screenX = 100;
  env.win.screenY = 60;
  env.win.screenLeft = 100;
  env.win.screenTop = 60;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(activity2.isDirtyWhileHidden(), false);
  assert.equal(renderAllCalls, 2);
  assert.equal(env.win.listenerCount('focus'), baseFocusCount);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount);

  st.selectedDate = '2026-12-13';
  st.opts.navState.activityChart.comparisons = ['2026-12-13'];
  const activity3 = omCreateQuotaActivity({
    doc: env.doc,
    wrap,
    st,
    renderAll() {
      renderAllCalls += 1;
    },
    notifyNavState() {},
    createSvgNode: (tag) => env.doc.createElementNS('http://www.w3.org/2000/svg', tag)
  });
  activeDeferred = createDeferred();
  quotaLedger.loadDay = () => activeDeferred.promise;
  const detailHost3 = env.doc.createElement('div');
  wrap.appendChild(detailHost3);
  activity3.detail(detailHost3, '2026-12-13', true);
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  activeDeferred.resolve({
    accountScopeKey: 'acct_r33_wake',
    tokenStartDayYmd: '2026-12-13',
    tokenEndDayYmd: '2026-12-13',
    tokenSlots: { '2026-12-13': [10, 20, 30, 40] }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(activity3.isDirtyWhileHidden(), true);
  assert.equal(env.win.listenerCount('focus'), baseFocusCount + 1);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount + 1);

  activity3.destroy();
  activity2.destroy();
  activity.destroy();
  assert.equal(env.win.listenerCount('focus'), baseFocusCount);
  assert.equal(env.win.listenerCount('resize'), baseResizeCount);
});

test('R33-11 & R33-12: 双端临时路径构建校验与专属文件规范守卫', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r33-carbon3-test-'));
  t.after(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  const desktopOut = path.join(tmpDir, 'meter-renderer-desktop.js');
  const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');
  const desktopBuild = buildRenderer({ target: 'desktop', targetFile: desktopOut });
  const ideBuild = buildRenderer({ target: 'ide', targetFile: ideOut });

  assert.equal(desktopBuild.target, 'desktop');
  assert.equal(ideBuild.target, 'ide');
  const desktopCode = fs.readFileSync(desktopOut, 'utf8');
  const ideCode = fs.readFileSync(ideOut, 'utf8');
  assert.ok(desktopCode.includes('function omHmResolvePureFreshInput('));
  assert.equal(ideCode.includes('function omHmResolvePureFreshInput('), false);

  const bannedPhrase = new RegExp('Pro\\s*Max|\\u5b8c\\u6574\\u5de5\\u4f5c\\u53f0', 'i');
  for (const rel of [
    'src/renderer/heatmap.js',
    'src/renderer/insights-and-views.js',
    'src/renderer/quota-activity.js',
    'tests/rsi-r33-heatmap-wake-accuracy.test.js'
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(bannedPhrase.test(content), false, `${rel} contains disallowed phrase`);
  }
});
