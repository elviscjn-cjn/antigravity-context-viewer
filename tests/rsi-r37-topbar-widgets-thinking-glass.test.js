'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const morphToolbarMod = require(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'));
const statusPillMod = require(path.join(ROOT, 'src', 'renderer', 'status-pill.js'));

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadThemeTriSwitchModule() {
  const src = readUtf8('src/renderer/theme-tri-switch.js');
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${src}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

function extractCssFromModule(relPath) {
  const src = readUtf8(relPath);
  if (relPath.endsWith('morph-indicator-toolbar.js')) {
    return morphToolbarMod.MTB_PROD_CSS;
  }
  if (relPath.endsWith('theme-tri-switch.js')) {
    const m = src.match(/const STYLE = `([\s\S]*?)`;/);
    assert.ok(m);
    return m[1].replace(/\$\{[^}]+\}/g, '62');
  }
  const pillMatch = src.match(/const PILL_CSS = `([\s\S]*?)`;/);
  assert.ok(pillMatch);
  return pillMatch[1].replace(/\$\{[^}]+\}/g, '');
}

function createWidgetTestEnv(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  let dpr = Number(opts.devicePixelRatio) || 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const activeObservers = new Set();
  const counters = {
    rectCalls: 0,
    offsetWidthReads: 0,
    canvasClearCalls: 0,
    canvasFillCalls: 0,
    canvasSetTransformCalls: [],
    waapiCalls: [],
    opLog: []
  };

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._records = [];
      this._observed = [];
      this.active = false;
    }
    observe(target, config = {}) {
      this.active = true;
      this._observed.push({ target, config });
      activeObservers.add(this);
    }
    disconnect() {
      this.active = false;
      this._observed = [];
      activeObservers.delete(this);
    }
    notifyAttributeChange(target, attrName) {
      if (!this.active) return;
      for (const entry of this._observed) {
        if (entry.target !== target) continue;
        if (entry.config && entry.config.attributes === false) continue;
        const filter = entry.config && Array.isArray(entry.config.attributeFilter) ? entry.config.attributeFilter : null;
        if (filter && !filter.includes(attrName)) continue;
        this._cb([{ type: 'attributes', target, attributeName: attrName }], this);
        return;
      }
    }
  }

  function makeStyleObj(owner) {
    const store = new Map();
    return new Proxy({}, {
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const val = String(v ?? '');
            store.set(String(k), val);
            target[String(k)] = val;
            counters.opLog.push(`style:${owner.id || owner.tagName}:${String(k)}`);
          };
        }
        if (prop === 'getPropertyValue') return (k) => store.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => { store.delete(String(k)); delete target[String(k)]; };
        if (prop === 'cssText') return target.cssText || '';
        return store.has(String(prop)) ? store.get(String(prop)) : (target[prop] || '');
      },
      set(target, prop, value) {
        const val = value == null ? '' : String(value);
        target[prop] = val;
        store.set(String(prop), val);
        counters.opLog.push(`style:${owner.id || owner.tagName}:${String(prop)}`);
        return true;
      }
    });
  }

  function makeNode(tagName, ownerDocument) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const node = {
      nodeType: tagName === '#shadow-root' ? 11 : 1,
      tagName: String(tagName || 'div').toUpperCase(),
      ownerDocument,
      parentNode: null,
      parentElement: null,
      host: null,
      shadowRoot: null,
      children,
      hidden: false,
      disabled: false,
      isConnected: false,
      width: 0,
      height: 0,
      _text: '',
      _innerHTML: '',
      _title: '',
      _rectWidth: null,
      _ctx2d: null,
      dataset: {},
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const val = String(v || '');
        attrs.set('id', val);
        if (val) ownerDocument._byId.set(val, node);
      },
      get title() { return node._title; },
      set title(v) { node._title = String(v ?? ''); },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
        attrs.set('class', Array.from(classSet).join(' '));
      },
      classList: {
        add(...cs) {
          for (const c of cs) if (c) classSet.add(c);
          attrs.set('class', Array.from(classSet).join(' '));
          counters.opLog.push(`classAdd:${node.id || node.tagName}`);
        },
        remove(...cs) {
          for (const c of cs) classSet.delete(c);
          attrs.set('class', Array.from(classSet).join(' '));
          counters.opLog.push(`classRemove:${node.id || node.tagName}`);
        },
        toggle(c, force) {
          const next = force === undefined ? !classSet.has(c) : Boolean(force);
          if (next) classSet.add(c); else classSet.delete(c);
          attrs.set('class', Array.from(classSet).join(' '));
          return next;
        },
        contains(c) { return classSet.has(c); }
      },
      get textContent() {
        if (children.length === 0) return node._text;
        return node._text + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        node._text = String(v ?? '');
        children.length = 0;
        counters.opLog.push(`text:${node.id || node.tagName}`);
      },
      get innerHTML() { return node._innerHTML; },
      set innerHTML(v) {
        node._innerHTML = String(v ?? '');
        children.length = 0;
        node._text = '';
      },
      get offsetWidth() {
        counters.offsetWidthReads += 1;
        counters.opLog.push(`offsetWidth:${node.id || node.tagName}`);
        return node.getBoundingClientRect().width;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id' && val) ownerDocument._byId.set(val, node);
        if (key === 'class') {
          classSet.clear();
          val.split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
        }
        counters.opLog.push(`attr:${node.id || node.tagName}:${key}`);
        for (const obs of Array.from(activeObservers)) {
          obs.notifyAttributeChange(node, key);
        }
      },
      getAttribute(k) {
        const key = String(k);
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        const existed = attrs.has(key);
        attrs.delete(key);
        if (existed) {
          counters.opLog.push(`removeAttr:${node.id || node.tagName}:${key}`);
          for (const obs of Array.from(activeObservers)) {
            obs.notifyAttributeChange(node, key);
          }
        }
      },
      attachShadow() {
        const sr = makeNode('#shadow-root', ownerDocument);
        sr.host = node;
        sr.isConnected = node.isConnected;
        node.shadowRoot = sr;
        return sr;
      },
      getRootNode() {
        let cur = node;
        while (cur.parentNode) cur = cur.parentNode;
        if (cur.nodeType === 11) return cur;
        return cur === ownerDocument.documentElement ? ownerDocument : cur;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && typeof child.remove === 'function') child.remove();
        child.parentNode = node;
        child.parentElement = node.nodeType === 11 ? null : node;
        children.push(child);
        const markConnected = (el, val) => {
          el.isConnected = val;
          if (el.shadowRoot) markConnected(el.shadowRoot, val);
          for (const ch of el.children || []) markConnected(ch, val);
        };
        markConnected(child, node.isConnected || node === ownerDocument.documentElement || node === ownerDocument.body || node === ownerDocument.head);
        return child;
      },
      append(...items) {
        for (const it of items) node.appendChild(it);
      },
      remove() {
        if (node.parentNode && Array.isArray(node.parentNode.children)) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
        }
        node.parentNode = null;
        node.parentElement = null;
        node.isConnected = false;
      },
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part.startsWith('#')) return node.id === part.slice(1);
          if (part.startsWith('.')) return classSet.has(part.slice(1));
          const m = part.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])$/);
          if (m) {
            const [, t, aKey, aVal] = m;
            if (t && node.tagName !== t.toUpperCase()) return false;
            return aVal !== undefined ? node.getAttribute(aKey) === aVal : node.hasAttribute(aKey);
          }
          return /^[a-zA-Z0-9_-]+$/.test(part) && node.tagName === part.toUpperCase();
        });
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (root) => {
          for (const ch of root.children || []) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const evt = {
          preventDefault() {},
          stopPropagation() {},
          target: node,
          ...ev
        };
        for (const fn of Array.from(listeners.get(evt.type) || [])) fn(evt);
        return true;
      },
      getListenerCount() {
        let total = 0;
        for (const set of listeners.values()) total += set.size;
        return total;
      },
      focus() { ownerDocument.activeElement = node; },
      setPointerCapture() {},
      hasPointerCapture() { return false; },
      releasePointerCapture() {},
      getBoundingClientRect() {
        counters.rectCalls += 1;
        counters.opLog.push(`rect:${node.id || node.tagName}`);
        const computedW = typeof node._rectWidth === 'function'
          ? node._rectWidth(node)
          : (typeof node._rectWidth === 'number'
            ? node._rectWidth
            : (parseFloat(node.style.width) || (56 + node.textContent.length * 8)));
        return { left: 120, top: 32, width: computedW, height: 24, right: 120 + computedW, bottom: 56 };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        if (!node._ctx2d) {
          node._ctx2d = {
            canvas: node,
            clearRect() { counters.canvasClearCalls += 1; },
            save() {},
            restore() {},
            beginPath() {},
            roundRect() {},
            rect() {},
            fill() { counters.canvasFillCalls += 1; },
            setTransform(...args) { counters.canvasSetTransformCalls.push(args); },
            fillStyle: ''
          };
        }
        return node._ctx2d;
      }
    };
    node.style = makeStyleObj(node);
    if (opts.enableWaapi !== false) {
      node.animate = (keyframes, timing) => {
        let resolveFinished;
        const finished = new Promise((res) => { resolveFinished = res; });
        const anim = {
          keyframes,
          timing,
          canceled: false,
          finished,
          onfinish: null,
          oncancel: null,
          cancel() {
            anim.canceled = true;
            if (typeof anim.oncancel === 'function') anim.oncancel();
            resolveFinished();
          },
          finishNow() {
            if (typeof anim.onfinish === 'function') anim.onfinish();
            resolveFinished();
          }
        };
        counters.waapiCalls.push({ id: node.id || node.tagName, keyframes, timing, anim });
        counters.opLog.push(`animate:${node.id || node.tagName}`);
        return anim;
      };
    }
    return node;
  }

  const doc = {
    visibilityState: opts.visibilityState || 'visible',
    hidden: opts.visibilityState === 'hidden',
    activeElement: null,
    _byId: new Map(),
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return makeNode(tag, doc); },
    createElementNS(_ns, tag) { return makeNode(tag, doc); },
    getElementById(id) { return doc._byId.get(String(id)) || null; },
    querySelector() { return null; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    },
    getListenerCount() {
      let total = 0;
      for (const set of docListeners.values()) total += set.size;
      return total;
    }
  };
  doc.documentElement = makeNode('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeNode('head', doc);
  doc.body = makeNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    get devicePixelRatio() { return dpr; },
    set devicePixelRatio(v) { dpr = v; },
    performance: { now: () => nowMs },
    MutationObserver: MockMutationObserver,
    document: doc,
    getComputedStyle() {
      return {
        backgroundColor: 'rgb(24, 24, 24)',
        color: 'rgb(244, 244, 245)',
        borderColor: 'rgba(255, 255, 255, 0.12)',
        transform: 'none',
        getPropertyValue: () => ''
      };
    },
    matchMedia(query) {
      return {
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(fn, delay = 0) {
      const id = nextTimerId++;
      timerQueue.set(id, { fn, due: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timerQueue.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
    getListenerCount() {
      let total = 0;
      for (const set of winListeners.values()) total += set.size;
      return total;
    }
  };
  doc.defaultView = win;

  function setVisibility(stateStr) {
    doc.visibilityState = stateStr;
    doc.hidden = stateStr === 'hidden';
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  function flushRafs(ts = nowMs + 16) {
    nowMs = ts;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of entries) fn(ts);
    return entries.length;
  }

  function flushTimers() {
    const entries = Array.from(timerQueue.entries());
    timerQueue.clear();
    for (const [, entry] of entries) entry.fn();
  }

  return {
    doc,
    win,
    counters,
    activeObservers,
    rafQueue,
    timerQueue,
    setVisibility,
    flushRafs,
    flushTimers,
    resetCounters() {
      counters.rectCalls = 0;
      counters.offsetWidthReads = 0;
      counters.canvasClearCalls = 0;
      counters.canvasFillCalls = 0;
      counters.canvasSetTransformCalls.length = 0;
      counters.waapiCalls.length = 0;
      counters.opLog.length = 0;
    }
  };
}

test('R37-03-1: 三处顶栏组件彻底移除 transition 中的 backdrop-filter、补齐思考期免双层模糊高对比托底并保留尺寸与按压反馈', () => {
  const mtbSrc = readUtf8('src/renderer/morph-indicator-toolbar.js');
  const triSrc = readUtf8('src/renderer/theme-tri-switch.js');
  const pillSrc = readUtf8('src/renderer/status-pill.js');

  const mtbCss = extractCssFromModule('src/renderer/morph-indicator-toolbar.js');
  const triCss = extractCssFromModule('src/renderer/theme-tri-switch.js');
  const pillCss = extractCssFromModule('src/renderer/status-pill.js');

  for (const [name, css] of [
    ['morph-indicator-toolbar.js', mtbCss],
    ['theme-tri-switch.js', triCss],
    ['status-pill.js', pillCss]
  ]) {
    assert.doesNotMatch(
      css,
      /transition\s*:[^;{}]*(?:-webkit-)?backdrop-filter/i,
      `${name} CSS transition 严禁包含 backdrop-filter 或 -webkit-backdrop-filter`
    );
  }

  assert.match(mtbCss, /transition:\s*background-color 280ms ease,\s*border-color 280ms ease;/);
  assert.match(triCss, /transition:\s*background-color 150ms ease,\s*border-color 150ms ease,\s*box-shadow 150ms ease;/);
  assert.match(pillCss, /transition:\s*width 420ms cubic-bezier\(0\.34,\s*1\.48,\s*0\.64,\s*1\),\s*background-color 240ms ease,\s*border-color 240ms ease,\s*color 200ms ease,\s*box-shadow 180ms ease;/);

  assert.match(
    mtbCss,
    /html\[data-ag-thinking-active="true"\]\s+\.ag-v2-mtb-shell[\s\S]*?:host\(\[data-thinking-active="true"\]\)\s+\.ag-v2-mtb-shell[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );
  assert.match(
    mtbCss,
    /html\[data-ag-thinking-active="true"\]\.ag-dynbg-light\s+\.ag-v2-mtb-shell[\s\S]*?:host\(\[data-theme="light"\]:not\(\[data-panel-tone="dark"\]\)\[data-thinking-active="true"\]\)\s+\.ag-v2-mtb-shell[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );

  assert.match(
    triCss,
    /:host\(\[data-thinking-active="true"\]\)\s+\.track[\s\S]*?:host-context\(html\[data-ag-thinking-active="true"\]\)\s+\.track[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );
  assert.match(
    triCss,
    /:host\(\[data-effective="light"\]\[data-thinking-active="true"\]\)\s+\.track[\s\S]*?:host-context\(html\[data-ag-thinking-active="true"\]\.ag-dynbg-light\)\s+\.track[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );
  assert.match(
    triCss,
    /:host\(\[data-thinking-active="true"\]\)\s+\.body[\s\S]*?:host-context\(html\[data-ag-thinking-active="true"\]\)\s+\.body[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );
  assert.match(
    triCss,
    /:host\(\[data-effective="light"\]\[data-thinking-active="true"\]\)\s+\.body[\s\S]*?:host-context\(html\[data-ag-thinking-active="true"\]\.ag-dynbg-light\)\s+\.body[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/
  );

  const triMod = loadThemeTriSwitchModule();
  assert.equal(Math.round(triMod.TRACK_W * triMod.ZOOM), 62);
  assert.equal(Math.round(triMod.TRACK_H * triMod.ZOOM), 26);
  assert.match(triCss, /\.wrap\.is-dragging \.body \{ transform: scale\(\.97\); \}/);
  assert.match(triCss, /\.wrap:not\(\.is-dragging\) \.track:active \.body \{ transform: scale\(\.955\); \}/);
  assert.match(triCss, /\.stop-hint:active:not\(\[data-active="true"\]\)[\s\S]{0,140}scale\(0\.91\)/);

  const labelInMatch = pillCss.match(/@keyframes ag-status-pill-label-in\s*\{([\s\S]*?\}\s*\})/);
  assert.ok(labelInMatch);
  assert.doesNotMatch(labelInMatch[1], /filter\s*:/i);
  assert.match(labelInMatch[1], /opacity\s*:\s*0[\s\S]*translate3d\(0,\s*4px,\s*0\)/);
  assert.match(labelInMatch[1], /opacity\s*:\s*1[\s\S]*translate3d\(0,\s*0,\s*0\)/);
  assert.doesNotMatch(pillSrc, /\.offsetWidth\b/);

  const bannedLabelRe = new RegExp(`\\b${String.fromCharCode(80, 114, 111, 32, 77, 97, 120)}\\b`, 'i');
  for (const [name, src] of [
    ['morph-indicator-toolbar.js', mtbSrc],
    ['theme-tri-switch.js', triSrc],
    ['status-pill.js', pillSrc]
  ]) {
    assert.equal(bannedLabelRe.test(src), false, name);
  }
});

test('R37-03-2: morph-indicator-toolbar 同步 html[data-ag-thinking-active] 至根容器与 Shadow Host，且 destroy 后断开 Observer 零残留', () => {
  const env = createWidgetTestEnv();
  const shadowHost = env.doc.createElement('div');
  shadowHost.id = 'ag-om-main-capsule-host';
  shadowHost.setAttribute('data-theme', 'dark');
  env.doc.body.appendChild(shadowHost);
  const shadowRoot = shadowHost.attachShadow({ mode: 'open' });

  env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialScopeKey: 'sess-r37'
  });
  const rootEl = ctrl.mount(shadowRoot, shadowRoot);
  assert.ok(rootEl);

  assert.equal(rootEl.getAttribute('data-thinking-active'), 'true');
  assert.equal(shadowHost.getAttribute('data-thinking-active'), 'true');
  assert.equal(env.activeObservers.size, 1);

  env.doc.documentElement.removeAttribute('data-ag-thinking-active');
  assert.equal(rootEl.hasAttribute('data-thinking-active'), false);
  assert.equal(shadowHost.hasAttribute('data-thinking-active'), false);

  env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
  assert.equal(rootEl.getAttribute('data-thinking-active'), 'true');
  assert.equal(shadowHost.getAttribute('data-thinking-active'), 'true');

  ctrl.dispose();
  assert.equal(env.activeObservers.size, 0);
  assert.equal(rootEl.hasAttribute('data-thinking-active'), false);
  assert.equal(shadowHost.hasAttribute('data-thinking-active'), false);
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.win.getListenerCount(), 0);
});

test('R37-03-3: theme-tri-switch 同步思考态属性、隐藏及挂起时装饰 Canvas 缩至 1x1 并在恢复可见后按原 DPR 尺寸无缝重绘', () => {
  const triMod = loadThemeTriSwitchModule();
  const env = createWidgetTestEnv({ devicePixelRatio: 2 });

  let mode = 'auto';
  const sw = triMod.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'System', light: 'Light' },
    getMode: () => mode,
    getEffective: () => (mode === 'light' ? 'light' : 'dark'),
    onSelect: (m) => { mode = m; }
  });
  env.doc.body.appendChild(sw.host);
  env.flushTimers();

  const canvas = sw.host.shadowRoot.querySelector('canvas');
  assert.ok(canvas);
  const expectedPx = Math.round(triMod.CANVAS_CSS * 2);
  assert.equal(canvas.width, expectedPx);
  assert.equal(canvas.height, expectedPx);
  assert.ok(env.counters.canvasFillCalls > 0);

  env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
  assert.equal(sw.host.getAttribute('data-thinking-active'), 'true');
  env.doc.documentElement.removeAttribute('data-ag-thinking-active');
  assert.equal(sw.host.hasAttribute('data-thinking-active'), false);

  env.resetCounters();
  env.setVisibility('hidden');
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'true');
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(env.counters.canvasFillCalls, 0);

  sw.choose('light');
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(env.counters.canvasFillCalls, 0);

  env.setVisibility('visible');
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'false');
  assert.equal(canvas.width, expectedPx);
  assert.equal(canvas.height, expectedPx);
  assert.ok(env.counters.canvasSetTransformCalls.some((args) => args[0] === 2 && args[3] === 2));
  assert.ok(env.counters.canvasFillCalls > 0);
  assert.equal(env.counters.canvasClearCalls, 1);

  env.resetCounters();
  sw.suspend();
  assert.equal(sw.host.getAttribute('data-suspended'), 'true');
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);

  sw.resume();
  assert.equal(sw.host.hasAttribute('data-suspended'), false);
  assert.equal(canvas.width, expectedPx);
  assert.equal(canvas.height, expectedPx);
  assert.ok(env.counters.canvasFillCalls > 0);

  env.resetCounters();
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);

  env.win.screenX = 80;
  env.win.screenY = 60;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(canvas.width, expectedPx);
  assert.equal(canvas.height, expectedPx);
  assert.ok(env.counters.canvasFillCalls > 0);

  env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
  assert.equal(sw.host.getAttribute('data-thinking-active'), 'true');

  sw.dispose();
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(sw.host.hasAttribute('data-thinking-active'), false);
  assert.equal(env.activeObservers.size, 0);
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.win.getListenerCount(), 0);
});

test('R37-03-4: status-pill 状态切换合并读写避免连续 4 次强制同步回流、零 offsetWidth 且兼容 WAAPI 与无 WAAPI 降级路径', async () => {
  const envWaapi = createWidgetTestEnv({ enableWaapi: true });
  const ctrlWaapi = statusPillMod.createSessionStatusPillController({
    document: envWaapi.doc,
    window: envWaapi.win,
    theme: 'dark',
    langPref: 'en',
    pluginLang: 'en'
  });
  envWaapi.doc.body.appendChild(ctrlWaapi.host);
  const rootBox = ctrlWaapi.host.shadowRoot.querySelector('#ag-status-pill-root');
  const shellEl = ctrlWaapi.host.shadowRoot.querySelector('#ag-status-pill-shell');
  const labelSpan = ctrlWaapi.host.shadowRoot.querySelector('#ag-status-pill-label');
  shellEl._rectWidth = () => 48 + labelSpan.textContent.length * 7;

  ctrlWaapi.sync({ sessionId: 's-r37', status: 'draft', animate: false });
  envWaapi.resetCounters();

  ctrlWaapi.selectStatus('in_progress', 'click');
  assert.equal(envWaapi.counters.offsetWidthReads, 0);
  assert.equal(envWaapi.counters.rectCalls, 2);
  assert.equal(envWaapi.counters.waapiCalls.length, 1);
  assert.deepEqual(envWaapi.counters.waapiCalls[0].keyframes, [
    { width: `${48 + 'Draft'.length * 7}px` },
    { width: `${48 + 'In progress'.length * 7}px` }
  ]);
  assert.equal(rootBox.classList.contains('ag-status-pill-is-morphing'), true);
  const firstPhase = rootBox.getAttribute('data-morph-phase');
  assert.ok(firstPhase === 'a' || firstPhase === 'b');
  assert.equal(envWaapi.rafQueue.size, 0);

  envWaapi.counters.waapiCalls[0].anim.finishNow();
  await envWaapi.counters.waapiCalls[0].anim.finished;

  envWaapi.resetCounters();
  ctrlWaapi.selectStatus('completed', 'click');
  assert.equal(envWaapi.counters.offsetWidthReads, 0);
  assert.equal(envWaapi.counters.rectCalls, 1);
  assert.equal(envWaapi.counters.waapiCalls.length, 1);
  assert.deepEqual(envWaapi.counters.waapiCalls[0].keyframes, [
    { width: `${48 + 'In progress'.length * 7}px` },
    { width: `${48 + 'Completed'.length * 7}px` }
  ]);
  const secondPhase = rootBox.getAttribute('data-morph-phase');
  assert.notEqual(secondPhase, firstPhase);
  assert.equal(rootBox.classList.contains('ag-status-pill-is-morphing'), true);

  ctrlWaapi.destroy();
  assert.equal(envWaapi.rafQueue.size, 0);

  const envFallback = createWidgetTestEnv({ enableWaapi: false });
  const ctrlFallback = statusPillMod.createSessionStatusPillController({
    document: envFallback.doc,
    window: envFallback.win,
    theme: 'light',
    langPref: 'en',
    pluginLang: 'en'
  });
  envFallback.doc.body.appendChild(ctrlFallback.host);
  const shellFallback = ctrlFallback.host.shadowRoot.querySelector('#ag-status-pill-shell');
  const labelFallback = ctrlFallback.host.shadowRoot.querySelector('#ag-status-pill-label');
  shellFallback._rectWidth = () => 48 + labelFallback.textContent.length * 7;

  ctrlFallback.sync({ sessionId: 's-fb', status: 'draft', animate: false });
  envFallback.resetCounters();

  ctrlFallback.selectStatus('in_progress', 'click');
  assert.equal(envFallback.counters.offsetWidthReads, 0);
  assert.equal(shellFallback.style.width, `${48 + 'Draft'.length * 7}px`);
  assert.equal(envFallback.rafQueue.size, 1);

  envFallback.flushRafs();
  assert.equal(shellFallback.style.width, `${48 + 'In progress'.length * 7}px`);
  assert.equal(envFallback.counters.offsetWidthReads, 0);

  ctrlFallback.selectStatus('blocked', 'click');
  assert.equal(envFallback.rafQueue.size, 1);
  envFallback.setVisibility('hidden');
  assert.equal(envFallback.rafQueue.size, 0);
  assert.equal(shellFallback.style.width, '');

  ctrlFallback.destroy();
  assert.equal(envFallback.rafQueue.size, 0);
  assert.equal(envFallback.doc.getListenerCount(), 0);
  assert.equal(envFallback.win.getListenerCount(), 0);
});
