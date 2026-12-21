'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const morphToolbarMod = require(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'));

function loadThemeTriSwitchModule() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${src}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

function createGridPerfHarness({ width = 820, reducedMotion = false } = {}) {
  const upgradesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'preset-board-upgrades.js'), 'utf8');
  const gridSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dashboard-grid.js'), 'utf8');

  const elements = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const storageMap = new Map();
  const rafQueue = new Map();
  const timerQueue = new Map();
  let nextRafId = 0;
  let nextTimerId = 0;
  let reduced = Boolean(reducedMotion);

  const counters = {
    styleWrites: 0,
    rectReads: 0,
    rafScheduled: 0,
    opLog: []
  };

  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const listeners = new Map();
    const customProps = new Map();
    const rawStyle = {
      display: '', position: '', left: '', top: '', width: '', height: '',
      minHeight: '', gridColumn: '', justifySelf: '', translate: '', transform: '',
      zIndex: '', pointerEvents: '', transition: '', willChange: '', userSelect: '', touchAction: ''
    };
    const styleProxy = new Proxy(rawStyle, {
      set(target, prop, val) {
        const next = String(val ?? '');
        if (target[prop] !== next) {
          counters.styleWrites += 1;
          counters.opLog.push('write');
        }
        target[prop] = next;
        return true;
      },
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const next = String(v ?? '');
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            if (customProps.get(k) !== next || target[camel] !== next) {
              counters.styleWrites += 1;
              counters.opLog.push('write');
            }
            customProps.set(k, next);
            target[camel] = next;
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            customProps.delete(k);
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            target[camel] = '';
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => customProps.get(k) || '';
        }
        return target[prop] ?? '';
      }
    });

    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      children: [],
      parentElement: null,
      hidden: false,
      isConnected: true,
      textContent: '',
      title: '',
      clientWidth: width,
      offsetWidth: width,
      offsetHeight: 200,
      scrollTop: 0,
      scrollHeight: 1400,
      clientHeight: 720,
      style: styleProxy,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) elements.set(String(v), node); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get firstElementChild() { return node.children[0] || null; },
      get lastElementChild() { return node.children[node.children.length - 1] || null; },
      classList: {
        add(...cs) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          for (const c of cs) if (c && !cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(...cs) {
          attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter((x) => x && !cs.includes(x)).join(' '));
        },
        toggle(c, on) {
          const next = on === undefined ? !this.contains(c) : Boolean(on);
          if (next) this.add(c); else this.remove(c);
          return next;
        },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id' && v) elements.set(String(v), node); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        node.children = node.children.filter((c) => c !== child);
        child.parentElement = node;
        const idx = ref ? node.children.indexOf(ref) : node.children.length;
        node.children.splice(idx < 0 ? node.children.length : idx, 0, child);
        return child;
      },
      replaceChildren(...items) {
        node.children = [];
        for (const it of items) node.appendChild(it);
      },
      remove() {
        if (node.parentElement) {
          node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
          node.parentElement = null;
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      trigger(type, ev = {}) {
        for (const fn of Array.from(listeners.get(type) || [])) {
          fn({ preventDefault() {}, stopPropagation() {}, ...ev });
        }
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).some((part) => {
          if (part.startsWith('#')) return node.id === part.slice(1);
          if (part.startsWith('.')) return node.classList.contains(part.slice(1));
          const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) return m[2] !== undefined ? node.getAttribute(m[1]) === m[2] : node.hasAttribute(m[1]);
          return false;
        });
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (r) => {
          for (const ch of r.children) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      setPointerCapture() {},
      hasPointerCapture() { return false; },
      releasePointerCapture() {},
      getBoundingClientRect() {
        counters.rectReads += 1;
        counters.opLog.push('read');
        const left = parseFloat(rawStyle.left) || 0;
        const top = parseFloat(rawStyle.top) || 0;
        const w = parseFloat(rawStyle.width) || node.clientWidth || width;
        const h = parseFloat(rawStyle.height) || node.offsetHeight || 180;
        return { left, top, width: w, height: h, right: left + w, bottom: top + h };
      }
    };
    return node;
  };

  const panel = makeEl('section');
  panel.id = 'panel';
  panel.offsetHeight = 900;
  const pane = makeEl('div');
  pane.id = 'pane-ctx-session';
  pane.offsetHeight = 900;
  panel.appendChild(pane);
  const grid = makeEl('div');
  grid.id = 'ctx-bento-grid';
  grid.clientWidth = width;
  grid.offsetWidth = width;
  grid.getBoundingClientRect = () => {
    counters.rectReads += 1;
    counters.opLog.push('read');
    const h = parseFloat(grid.style.height) || 900;
    return { left: 0, top: 0, width: grid.clientWidth, height: h, right: grid.clientWidth, bottom: h };
  };
  pane.appendChild(grid);

  const cardIds = ['overview-kpi', 'token-breakdown', 'timing-speed', 'trend-pulse'];
  const cards = new Map();
  for (const id of cardIds) {
    const card = makeEl('section');
    card.className = 'ctx-widget-card';
    card.setAttribute('data-widget-id', id);
    const hdr = makeEl('header');
    hdr.className = 'ctx-widget-hdr';
    const grip = makeEl('button');
    grip.className = 'ctx-widget-drag-handle ag-widget-drag-handle';
    hdr.appendChild(grip);
    card.appendChild(hdr);
    const body = makeEl('div');
    body.className = 'ctx-widget-body';
    card.appendChild(body);
    const se = makeEl('div');
    se.className = 'ctx-widget-resize-handle ag-widget-resize-handle';
    card.appendChild(se);
    grid.appendChild(card);
    cards.set(id, card);
  }

  const scheduleRaf = (fn) => {
    const id = ++nextRafId;
    counters.rafScheduled += 1;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelRaf = (id) => {
    rafQueue.delete(id);
  };

  const shadow = makeEl('div');
  const host = makeEl('div');
  const sandbox = {
    window: {
      innerWidth: 1440,
      innerHeight: 900,
      matchMedia: (q) => ({
        matches: String(q).includes('prefers-reduced-motion') ? reduced : false
      }),
      getComputedStyle: (n) => ({ width: `${n.clientWidth || width}px`, columnGap: '10px' }),
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
      requestAnimationFrame: scheduleRaf,
      cancelAnimationFrame: cancelRaf
    },
    document: {
      hidden: false,
      visibilityState: 'visible',
      head: makeEl('head'),
      body: makeEl('body'),
      documentElement: makeEl('html'),
      createElement: makeEl,
      getElementById: (id) => elements.get(id) || null,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    el: (id) => elements.get(id) || null,
    t: (k) => k,
    state: { ctxWidthTier: 'wide', disposed: false },
    activeDisposers: new Set(),
    shadow,
    host,
    requestAnimationFrame: scheduleRaf,
    cancelAnimationFrame: cancelRaf,
    setTimeout: (fn) => {
      const id = ++nextTimerId;
      timerQueue.set(id, fn);
      return id;
    },
    clearTimeout: (id) => {
      timerQueue.delete(id);
    },
    Date, Math, JSON, Number, String, Array, Object, Set, Map, WeakMap
  };
  sandbox.globalThis = sandbox;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(upgradesSrc, sandbox);
  sandbox.window.AGPresetBoardUpgrades = sandbox.AGPresetBoardUpgrades;
  vm.runInContext(gridSrc, sandbox);
  sandbox.initDashboardGridForTest();
  // 排空初始化阶段排队的首次自适应测量帧，确保手势测试仅统计拖拽/缩放期间调度的帧
  for (const [id, fn] of Array.from(rafQueue.entries())) {
    if (rafQueue.delete(id)) fn(0);
  }

  return {
    sandbox,
    grid,
    cards,
    counters,
    rafQueue,
    setReducedMotion(val) { reduced = Boolean(val); },
    resetCounters() {
      counters.styleWrites = 0;
      counters.rectReads = 0;
      counters.rafScheduled = 0;
      counters.opLog.length = 0;
      sandbox.resetDashboardGridDragStatsForTest();
    },
    flushNextFrame(ts = 16) {
      const pending = Array.from(rafQueue.entries());
      let ran = 0;
      for (const [id, fn] of pending) {
        if (rafQueue.delete(id)) {
          ran += 1;
          fn(ts);
        }
      }
      return ran;
    },
    flushTimers() {
      for (const [id, fn] of Array.from(timerQueue.entries())) {
        if (timerQueue.delete(id)) fn();
      }
    },
    winTrigger(type, ev = {}) {
      for (const fn of Array.from(winListeners.get(type) || [])) {
        fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      }
    },
    getWinListenerCount() {
      let total = 0;
      for (const set of winListeners.values()) total += set.size;
      return total;
    },
    dispose() {
      for (const fn of Array.from(sandbox.activeDisposers)) fn();
    }
  };
}

function createMorphAndTriMockEnv({ reducedMotion = false } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const timers = new Map();
  const rafs = new Map();
  const observers = new Set();
  const mediaListeners = {
    scheme: new Set(),
    reduced: new Set()
  };
  let nextTimerId = 1;
  let nextRafId = 1;
  let isLightScheme = false;
  let isReducedMotion = Boolean(reducedMotion);
  let domReads = 0;
  let domWrites = 0;

  function mkNode(tag = 'div') {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    let textVal = '';
    let htmlVal = '';
    let anims = [];

    const styleObj = new Proxy({}, {
      set(target, prop, value) {
        const next = String(value ?? '');
        if (target[prop] !== next) domWrites += 1;
        target[prop] = next;
        return true;
      },
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const next = String(v ?? '');
            if (styleProps.get(k) !== next) domWrites += 1;
            styleProps.set(k, next);
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            target[camel] = next;
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            if (styleProps.has(k)) domWrites += 1;
            styleProps.delete(k);
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            delete target[camel];
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => {
            domReads += 1;
            return styleProps.get(k) || '';
          };
        }
        return target[prop] || '';
      }
    });

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      ownerDocument: null,
      shadowRoot: null,
      hidden: false,
      isConnected: true,
      title: '',
      type: '',
      width: 0,
      height: 0,
      style: styleObj,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        domReads += 1;
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return textVal;
      },
      set textContent(v) {
        const next = String(v ?? '');
        if (el.children.length > 0 || textVal !== next) domWrites += 1;
        el.children = [];
        textVal = next;
      },
      get innerHTML() { return htmlVal; },
      set innerHTML(v) { htmlVal = String(v ?? ''); },
      classList: {
        add(...cs) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          for (const c of cs) if (c && !cur.includes(c)) { cur.push(c); domWrites += 1; }
          attrs.set('class', cur.join(' '));
        },
        remove(...cs) {
          const before = attrs.get('class') || '';
          const next = before.split(/\s+/).filter((x) => x && !cs.includes(x)).join(' ');
          if (next !== before) domWrites += 1;
          attrs.set('class', next);
        },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      setAttribute(k, v) {
        const next = String(v);
        if (attrs.get(k) !== next) domWrites += 1;
        attrs.set(k, next);
      },
      getAttribute(k) {
        domReads += 1;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) {
        domReads += 1;
        return attrs.has(k);
      },
      removeAttribute(k) {
        if (attrs.has(k)) domWrites += 1;
        attrs.delete(k);
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter((c) => c !== el);
          el.parentElement = null;
        }
      },
      attachShadow() {
        const sr = mkNode('shadow-root');
        sr.nodeType = 11;
        sr.host = el;
        sr.ownerDocument = doc;
        el.shadowRoot = sr;
        return sr;
      },
      getContext() {
        return {
          canvas: el,
          setTransform() {},
          clearRect() {},
          save() {},
          restore() {},
          beginPath() {},
          roundRect() {},
          rect() {},
          fill() {}
        };
      },
      animate(keyframes, options) {
        let resolveFinish;
        const finished = new Promise((r) => { resolveFinish = r; });
        const anim = {
          keyframes,
          options,
          canceled: false,
          finished,
          cancel() {
            this.canceled = true;
            anims = anims.filter((a) => a !== this);
          },
          finishNow() {
            anims = anims.filter((a) => a !== this);
            if (Array.isArray(keyframes) && keyframes.length > 0) {
              const last = keyframes[keyframes.length - 1];
              if (last?.transform) el.style.transform = last.transform;
            }
            this.onfinish?.();
            resolveFinish?.();
          }
        };
        anims.push(anim);
        return anim;
      },
      getAnimations() { return anims.slice(); },
      setPointerCapture(pid) { el._capturedPid = pid; },
      hasPointerCapture(pid) { return el._capturedPid === pid; },
      releasePointerCapture(pid) { if (el._capturedPid === pid) el._capturedPid = null; },
      getBoundingClientRect() {
        return { left: 10, top: 6, width: 82, height: 26, right: 92, bottom: 32 };
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          let rest = part;
          const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const actual = attrs.has(m[1]) ? attrs.get(m[1]) : null;
            if (actual === null) return false;
            if (m[2] !== undefined && actual !== m[2]) return false;
            rest = rest.replace(m[0], '');
          }
          const idM = rest.match(/#([\w-]+)/);
          if (idM) {
            if (el.id !== idM[1]) return false;
            rest = rest.replace(idM[0], '');
          }
          for (const cm of [...rest.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            rest = rest.replace(cm[0], '');
          }
          rest = rest.trim();
          return !rest || rest.toUpperCase() === el.tagName;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.matches) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        domReads += 1;
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches && c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getElementById(id) {
        domReads += 1;
        let found = null;
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.id === id) { found = c; return; }
            walk(c);
            if (found) return;
          }
        };
        walk(el);
        return found;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      getListenerCount() {
        let total = 0;
        for (const set of listeners.values()) total += set.size;
        return total;
      },
      dispatchEvent(ev) {
        const e = ev || { type: 'click' };
        if (!e.target) e.target = el;
        if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
        if (!e.stopPropagation) e.stopPropagation = () => { e.propagationStopped = true; };
        for (const fn of Array.from(listeners.get(e.type) || [])) fn(e);
        return !e.defaultPrevented;
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el });
      },
      focus() {
        doc.activeElement = el;
        el.dispatchEvent({ type: 'focus', target: el });
      },
      getRootNode() {
        let cur = el;
        while (cur.parentElement) cur = cur.parentElement;
        return cur.nodeType === 11 ? cur : doc;
      }
    };
    return el;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) {
      const n = mkNode(tag);
      n.ownerDocument = doc;
      return n;
    },
    createElementNS(_ns, tag) {
      const n = mkNode(tag);
      n.ownerDocument = doc;
      return n;
    },
    getElementById(id) {
      return doc.documentElement.getElementById(id);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    },
    getListenerCount() {
      let total = 0;
      for (const set of docListeners.values()) total += set.size;
      return total;
    }
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.append(doc.head, doc.body);

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
    }
    observe() {
      this.connected = true;
      observers.add(this);
    }
    disconnect() {
      this.connected = false;
      observers.delete(this);
    }
  }

  const win = {
    document: doc,
    devicePixelRatio: 2,
    screenX: 0,
    screenY: 0,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: () => Date.now() },
    MutationObserver: MockMutationObserver,
    getComputedStyle(el) {
      return {
        backgroundColor: el === doc.body ? 'rgb(24, 24, 24)' : '',
        color: 'rgb(244, 244, 245)',
        transform: el?.style?.transform || 'none',
        getPropertyValue: (k) => el?.style?.getPropertyValue?.(k) || ''
      };
    },
    matchMedia(query) {
      const isReducedQuery = String(query).includes('prefers-reduced-motion');
      const set = isReducedQuery ? mediaListeners.reduced : mediaListeners.scheme;
      return {
        get matches() { return isReducedQuery ? isReducedMotion : isLightScheme; },
        addEventListener(_t, fn) { set.add(fn); },
        removeEventListener(_t, fn) { set.delete(fn); }
      };
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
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

  return {
    doc,
    win,
    timers,
    rafs,
    observers,
    mediaListeners,
    resetDomMetrics() { domReads = 0; domWrites = 0; },
    getDomMetrics() { return { reads: domReads, writes: domWrites }; },
    setReducedMotion(next) {
      isReducedMotion = Boolean(next);
      for (const fn of Array.from(mediaListeners.reduced)) fn({ matches: isReducedMotion });
    },
    setLightScheme(next) {
      isLightScheme = Boolean(next);
      for (const fn of Array.from(mediaListeners.scheme)) fn({ matches: isLightScheme });
    },
    flushRafs(ts = Date.now()) {
      for (const [id, fn] of Array.from(rafs.entries())) {
        if (rafs.delete(id)) fn(ts);
      }
    },
    flushTimers() {
      for (const [id, entry] of Array.from(timers.entries())) {
        if (timers.delete(id)) entry.fn();
      }
    }
  };
}

test('W6-H-1: dashboard-grid 连续高频 pointermove / mousemove 拖拽重排合并为单帧 rAF、缓存 DOMRect 先读后写、GPU translate3d 合成层与 reduced-motion 降级', () => {
  const h = createGridPerfHarness({ width: 820, reducedMotion: false });
  const baselineWinListeners = h.getWinListenerCount();
  try {
    const cardA = h.cards.get('token-breakdown');
    const cardB = h.cards.get('trend-pulse');
    const dragHandle = cardA.querySelector('.ag-widget-drag-handle');
    assert.ok(dragHandle, '卡片必须包含拖拽手柄');

    const startX = parseFloat(cardA.style.left) + 24;
    const startY = parseFloat(cardA.style.top) + 18;
    h.grid.trigger('pointerdown', {
      target: dragHandle,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      clientX: startX,
      clientY: startY
    });
    // 越过 3px 阈值进入重排会话（此时一次性缓存容器和全部兄弟卡片 DOMRect）
    h.winTrigger('pointermove', {
      pointerId: 7,
      pointerType: 'mouse',
      buttons: 1,
      clientX: startX + 5,
      clientY: startY + 5
    });
    assert.equal(cardA.classList.contains('is-dragging'), true);
    assert.equal(cardA.classList.contains('is-squish-pop'), true);

    // 清零计数器，连续发送 24 次高频 pointermove 与 mousemove 事件（未跨帧）
    h.resetCounters();
    for (let i = 1; i <= 12; i++) {
      h.winTrigger('pointermove', {
        pointerId: 7,
        pointerType: 'mouse',
        buttons: 1,
        clientX: startX + 10 + i * 8,
        clientY: startY + 12 + i * 14
      });
      h.winTrigger('mousemove', {
        buttons: 1,
        clientX: startX + 14 + i * 8,
        clientY: startY + 16 + i * 14
      });
    }

    // 在 rAF 触发前：24 次移动事件不得直接读写任何 DOMRect 或 style，且只挂起 1 个 rAF 回调
    assert.equal(h.rafQueue.size, 1, '同帧内 24 次高频移动事件只能排队 1 个 rAF');
    assert.equal(h.counters.rectReads, 0, '高频移动事件在 rAF 触发前不得同步读取 getBoundingClientRect');
    assert.equal(h.counters.styleWrites, 0, '高频移动事件在 rAF 触发前不得逐像素改写样式');

    // 执行该单帧 rAF：复用起始缓存 DOMRect（滚动未变化时 0 次额外 DOMRect 读取），一次性写入 translate3d
    const ranFrames = h.flushNextFrame(32);
    assert.equal(ranFrames, 1);
    const stats1 = h.sandbox.getDashboardGridDragStatsForTest();
    assert.equal(stats1.moveEventCount, 24);
    assert.equal(stats1.rafFlushCount, 1);
    assert.equal(h.counters.rectReads, 0, '未滚动时单帧 rAF 必须完全复用缓存的容器/兄弟 DOMRect');
    assert.match(cardA.style.transform, /^translate3d\(-?\d+px,\s*-?\d+px,\s*0\)\s+rotate\(/, '拖拽预览必须走 GPU 合成层 translate3d');
    if (cardB.getAttribute('data-collision-pushed') === 'true') {
      assert.match(cardB.style.transform, /^translate3d\(0px,\s*-?\d+px,\s*0\)$/, '碰撞让位兄弟卡必须走 GPU translate3d');
    }

    // 同一目标坐标再次触发移动帧时：脏检查跳过重复样式写入
    const lastX = startX + 14 + 12 * 8;
    const lastY = startY + 16 + 12 * 14;
    h.winTrigger('pointermove', {
      pointerId: 7,
      pointerType: 'mouse',
      buttons: 1,
      clientX: lastX,
      clientY: lastY
    });
    h.counters.styleWrites = 0;
    // 让速度衰减归零后再发一帧完全静止坐标
    h.flushNextFrame(48);
    for (let k = 0; k < 25; k++) {
      h.winTrigger('pointermove', { pointerId: 7, pointerType: 'mouse', buttons: 1, clientX: lastX, clientY: lastY });
      h.flushNextFrame(64 + k * 16);
    }
    h.counters.styleWrites = 0;
    h.winTrigger('pointermove', { pointerId: 7, pointerType: 'mouse', buttons: 1, clientX: lastX, clientY: lastY });
    h.flushNextFrame(520);
    assert.equal(h.counters.styleWrites, 0, '相同几何位置与静止姿态重复刷新不得产生冗余样式写入');

    h.winTrigger('pointerup', { pointerId: 7, pointerType: 'mouse', buttons: 0, clientX: lastX, clientY: lastY });
    h.flushTimers();
    assert.equal(cardA.style.transform, '', '松手后必须清理内联 transform');
    assert.equal(h.getWinListenerCount(), baselineWinListeners, '松手后全部临时全局拖拽监听必须清理干净');

    // 验证 prefers-reduced-motion: reduce 降级：禁用 squish-pop 与倾角/缩放，仅保留纯 translate3d 位移
    h.setReducedMotion(true);
    const sx2 = parseFloat(cardA.style.left) + 20;
    const sy2 = parseFloat(cardA.style.top) + 16;
    h.grid.trigger('pointerdown', {
      target: dragHandle,
      pointerId: 9,
      pointerType: 'mouse',
      button: 0,
      clientX: sx2,
      clientY: sy2
    });
    h.winTrigger('pointermove', { pointerId: 9, pointerType: 'mouse', buttons: 1, clientX: sx2 + 8, clientY: sy2 + 8 });
    assert.equal(cardA.classList.contains('is-squish-pop'), false, 'reduced-motion 下不得挂载弹簧浮起动画类');
    h.winTrigger('pointermove', { pointerId: 9, pointerType: 'mouse', buttons: 1, clientX: sx2 + 90, clientY: sy2 + 60 });
    h.flushNextFrame(600);
    assert.match(cardA.style.transform, /^translate3d\(-?\d+px,\s*-?\d+px,\s*0\)$/, 'reduced-motion 下仅输出纯 translate3d 位移，不含 rotate/scale');
    h.winTrigger('pointerup', { pointerId: 9, pointerType: 'mouse', buttons: 0, clientX: sx2 + 90, clientY: sy2 + 60 });
  } finally {
    h.dispose();
  }
  assert.equal(h.getWinListenerCount(), 0, '面板销毁后全部 window 监听清零');
});

test('W6-H-2: dashboard-grid 连续高频拉伸尺寸合并为单帧 rAF、先读后写无交叉回流且相同几何零冗余写样式', () => {
  const h = createGridPerfHarness({ width: 820, reducedMotion: false });
  try {
    const card = h.cards.get('overview-kpi');
    const seHandle = card.querySelector('[data-resize-dir="se"]');
    assert.ok(seHandle, '卡片必须包含右下角缩放手柄');

    const startW = parseFloat(card.style.width) || 400;
    const startH = parseFloat(card.style.height) || 200;
    h.grid.trigger('pointerdown', {
      target: seHandle,
      pointerId: 15,
      pointerType: 'mouse',
      button: 0,
      clientX: startW,
      clientY: startH
    });

    h.resetCounters();
    for (let i = 1; i <= 18; i++) {
      h.winTrigger('pointermove', {
        pointerId: 15,
        pointerType: 'mouse',
        buttons: 1,
        clientX: startW - i * 4,
        clientY: startH + i * 3
      });
    }
    assert.equal(h.rafQueue.size, 1, '18 次连续缩放移动事件只能排队 1 个 rAF');
    assert.equal(h.counters.rectReads, 0, '缩放移动期间边缘滚动判定必须复用缓存视口边界');
    assert.equal(h.counters.styleWrites, 0, '缩放移动在 rAF 触发前不得写样式');

    h.flushNextFrame(20);
    // 校验单帧内不存在「写样式之后再读 getBoundingClientRect」的强制同步回流顺序
    const firstWriteIdx = h.counters.opLog.indexOf('write');
    const lastReadIdx = h.counters.opLog.lastIndexOf('read');
    if (firstWriteIdx !== -1 && lastReadIdx !== -1) {
      assert.ok(lastReadIdx < firstWriteIdx, `rAF 内所有几何读取必须先于样式写入: ${h.counters.opLog.join(',')}`);
    }

    // 相同目标宽高再次触发时：卡片几何样式零重复写入
    const settledX = startW - 18 * 4;
    const settledY = startH + 18 * 3;
    h.resetCounters();
    h.winTrigger('pointermove', {
      pointerId: 15,
      pointerType: 'mouse',
      buttons: 1,
      clientX: settledX,
      clientY: settledY
    });
    h.flushNextFrame(36);
    assert.equal(h.sandbox.getDashboardGridDragStatsForTest().styleWriteCount, 0, '相同缩放几何不得重复改写卡片样式');

    h.winTrigger('pointerup', { pointerId: 15, pointerType: 'mouse', buttons: 0, clientX: settledX, clientY: settledY });
  } finally {
    h.dispose();
  }
});

test('W6-H-3: morph-indicator-toolbar 紧凑状态签名 O(1) 短路零 DOM 读写与 visibilityState=hidden 静默及唤醒补刷', () => {
  const env = createMorphAndTriMockEnv();
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    lang: 'zh-CN',
    initialScopeKey: 'sess-alpha'
  });
  const rootEl = ctrl.mount(container);
  assert.ok(rootEl);

  const baseSnap = {
    scopeKey: 'sess-alpha',
    lang: 'zh-CN',
    auxViewerVisible: true,
    quotaWindowMode: '5h',
    quota5h: { remainingFraction: 0.76 },
    quota7d: { remainingFraction: 0.84 },
    poolTitle: 'Pool A',
    contextUsed: 50000,
    contextBudget: 200000,
    cacheHitPct: 72.4,
    phase: 'streaming',
    tps: 64.2,
    ttftElapsedSec: 1,
    cliActive: false,
    cliColorMode: 'accent',
    widthTier: 'full',
    retracted: false,
    metricFontSizePx: 10
  };

  const first = ctrl.render(baseSnap);
  assert.equal(first.applied, true);
  assert.equal(first.shortCircuited, false);
  assert.equal(first.contextText, '25%');

  // 1. 百分比、档位色调、折叠形态与语言均未变化时：连续 10 次高频刷新 O(1) 短路，0 DOM 写且 0 DOM 读
  env.resetDomMetrics();
  for (let i = 0; i < 10; i++) {
    const res = ctrl.render({ ...baseSnap });
    assert.equal(res.applied, true);
    assert.equal(res.shortCircuited, true);
  }
  const sameMetrics = env.getDomMetrics();
  assert.equal(sameMetrics.writes, 0, '相同快照签名必须保持 0 次 DOM 写入');
  assert.equal(sameMetrics.reads, 0, '相同快照签名 O(1) 短路必须跳过全部 DOM 查询读取');
  assert.equal(ctrl.getState().shortCircuitCount, 10);

  // 2. 语言、折叠形态或档位色调变化时立即打破签名并准确更新
  const enRes = ctrl.render({ ...baseSnap, lang: 'en', contextUsed: 180000, retracted: true });
  assert.equal(enRes.shortCircuited, false);
  assert.equal(enRes.contextText, '90%');
  assert.equal(rootEl.getAttribute('data-retracted'), 'true');
  assert.equal(rootEl.querySelector('#ag-v2-mtb-slot-ring-secondary').getAttribute('data-status'), 'danger');

  // 3. document.visibilityState === 'hidden' 期间暂停非必要视觉过渡重算，0 指标 DOM 重写，恢复可见时自动补刷最新快照
  env.doc.visibilityState = 'hidden';
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');

  env.resetDomMetrics();
  for (let step = 1; step <= 6; step++) {
    const hiddenRes = ctrl.render({
      ...baseSnap,
      lang: 'zh-TW',
      retracted: false,
      contextUsed: step * 20000,
      tps: 80 + step
    });
    assert.equal(hiddenRes.applied, false);
    assert.equal(hiddenRes.deferred, true);
  }
  assert.equal(env.getDomMetrics().writes, 0, 'hidden 期间连续指标推送不得触发 DOM 文本与样式重写');
  assert.equal(ctrl.getState().hasPendingHiddenSnapshot, true);
  // 隐藏前仍保持旧的 90% 文本未在后台被改写
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '90%');

  // 恢复可见：自动补刷隐藏期间合并的最新一帧（step=6 => 120000 / 200000 = 60%, zh-TW, retracted=false）
  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');
  assert.equal(ctrl.getState().hasPendingHiddenSnapshot, false);
  assert.equal(rootEl.getAttribute('data-retracted'), 'false');
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '60%');
  assert.match(rootEl.querySelector('#ag-v2-mtb-tool-account-switch').getAttribute('aria-label'), /帳號/);

  // 4. 独立调用 renderMorphToolbarUI 同样具备签名 O(1) 短路
  env.resetDomMetrics();
  const directPayload = { primaryRing: { percent: 60, status: 'warn', activeWindow: '5h' } };
  morphToolbarMod.renderMorphToolbarUI(rootEl, directPayload);
  env.resetDomMetrics();
  const directRepeat = morphToolbarMod.renderMorphToolbarUI(rootEl, directPayload);
  assert.equal(directRepeat.shortCircuited, true);
  assert.equal(env.getDomMetrics().writes, 0);

  ctrl.dispose();
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.win.getListenerCount(), 0);
});

test('W6-H-4: theme-tri-switch 三态滑块 GPU translate3d、选项 :active 微缩放、ArrowLeft/ArrowRight/Home/End 全键盘焦点导航、reduced-motion 瞬切与 dispose 零泄漏', () => {
  const AGThemeTriSwitch = loadThemeTriSwitchModule();
  const env = createMorphAndTriMockEnv({ reducedMotion: false });

  let currentMode = 'auto';
  const selectedModes = [];
  const sw = AGThemeTriSwitch.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'System', light: 'Light' },
    getMode: () => currentMode,
    getEffective: () => (currentMode === 'light' ? 'light' : 'dark'),
    onSelect: (m) => {
      currentMode = m;
      selectedModes.push(m);
    }
  });
  env.doc.body.appendChild(sw.host);
  env.flushTimers();

  const sr = sw.host.shadowRoot;
  const styleText = sr.querySelector('style').textContent;
  const track = sr.querySelector('.track');
  const anchor = sr.querySelector('.anchor');
  const optDark = sr.querySelector('.stop-hint[data-stop="dark"]');
  const optAuto = sr.querySelector('.stop-hint[data-stop="auto"]');
  const optLight = sr.querySelector('.stop-hint[data-stop="light"]');

  // 1. 初始 GPU translate3d 定位与选项 :active 微缩放样式契约
  assert.equal(anchor.style.transform, 'translate3d(125.00px, 0, 0)', '跟随系统初始滑块必须定位在中间 125px translate3d');
  assert.match(styleText, /\.stop-hint:active:not\(\[data-active="true"\]\)[\s\S]{0,140}scale\(0\.91\)/, '选项必须具备 :active 微缩放反馈');
  assert.equal(optAuto.getAttribute('role'), 'radio');
  assert.equal(optAuto.getAttribute('aria-checked'), 'true');
  assert.equal(optAuto.getAttribute('tabindex'), '0');
  assert.equal(optDark.getAttribute('tabindex'), '-1');
  assert.equal(optLight.getAttribute('tabindex'), '-1');

  // 按下未激活选项时同步标记 data-pressed="true"，松开清理
  track.dispatchEvent({ type: 'pointerdown', target: optLight, button: 0, pointerType: 'mouse', pointerId: 1, clientX: 80 });
  assert.equal(optLight.getAttribute('data-pressed'), 'true');
  track.dispatchEvent({ type: 'pointerup', target: optLight, button: 0, pointerType: 'mouse', pointerId: 1, clientX: 80 });
  assert.equal(optLight.getAttribute('data-pressed'), null);
  assert.equal(sw.getState().mode, 'light');
  // 完成 WAAPI 合成层动画落地到 250px translate3d
  anchor.getAnimations().forEach((a) => a.finishNow());
  env.flushRafs(Date.now() + 600);
  assert.equal(anchor.style.transform, 'translate3d(250.00px, 0, 0)');

  // 2. 全键盘焦点导航：Home -> ArrowRight -> End -> ArrowRight(回环) -> ArrowLeft(回环)
  optLight.focus();
  optLight.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(sw.getState().mode, 'dark', 'Home 必须直达首项 dark');
  assert.equal(env.doc.activeElement, optDark, 'Home 必须将焦点移至 dark 选项');
  assert.equal(optDark.getAttribute('tabindex'), '0');
  assert.equal(optLight.getAttribute('tabindex'), '-1');
  anchor.getAnimations().forEach((a) => a.finishNow());

  optDark.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(sw.getState().mode, 'auto', 'ArrowRight 必须步进至 auto');
  assert.equal(env.doc.activeElement, optAuto, 'ArrowRight 必须将焦点移至 auto 选项');
  anchor.getAnimations().forEach((a) => a.finishNow());

  optAuto.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(sw.getState().mode, 'light', 'End 必须直达末项 light');
  assert.equal(env.doc.activeElement, optLight, 'End 必须将焦点移至 light 选项');
  anchor.getAnimations().forEach((a) => a.finishNow());

  optLight.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(sw.getState().mode, 'dark', '末项按 ArrowRight 必须无障碍回环至首项 dark');
  assert.equal(env.doc.activeElement, optDark);
  anchor.getAnimations().forEach((a) => a.finishNow());

  optDark.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  assert.equal(sw.getState().mode, 'light', '首项按 ArrowLeft 必须无障碍回环至末项 light');
  assert.equal(env.doc.activeElement, optLight);
  anchor.getAnimations().forEach((a) => a.finishNow());

  // 3. prefers-reduced-motion: reduce 瞬切降级（无 WAAPI 动画、无挂起 rAF、立即落位 translate3d）
  env.setReducedMotion(true);
  assert.equal(sw.host.getAttribute('data-reduced-motion'), 'true');
  sw.choose('dark');
  const reducedState = sw.getState();
  assert.equal(reducedState.mode, 'dark');
  assert.equal(reducedState.progress, 0);
  assert.equal(reducedState.animating, false, 'reduced-motion 必须瞬切无过渡动画');
  assert.equal(reducedState.thumbAnimating, false, 'reduced-motion 不得创建 WAAPI 动画');
  assert.equal(anchor.getAnimations().length, 0);
  assert.equal(anchor.style.transform, 'translate3d(0.00px, 0, 0)');
  assert.equal(env.rafs.size, 0, 'reduced-motion 瞬切后不得残留 rAF');

  // 4. dispose 零泄漏校验：track、3 个选项、document、window、matchMedia、定时器、rAF 与 MutationObserver 全部清零
  assert.ok(track.getListenerCount() > 0);
  assert.ok(optDark.getListenerCount() > 0);
  assert.ok(env.doc.getListenerCount() > 0);
  assert.ok(env.win.getListenerCount() > 0);
  assert.ok(env.observers.size > 0);
  assert.ok(env.mediaListeners.scheme.size > 0 && env.mediaListeners.reduced.size > 0);

  sw.dispose();
  assert.equal(sw.getState().disposed, true);
  assert.equal(track.getListenerCount(), 0, 'dispose 后 track 事件监听必须清零');
  assert.equal(optDark.getListenerCount(), 0, 'dispose 后 dark 选项监听必须清零');
  assert.equal(optAuto.getListenerCount(), 0, 'dispose 后 auto 选项监听必须清零');
  assert.equal(optLight.getListenerCount(), 0, 'dispose 后 light 选项监听必须清零');
  assert.equal(env.doc.getListenerCount(), 0, 'dispose 后 document 事件监听必须清零');
  assert.equal(env.win.getListenerCount(), 0, 'dispose 后 window 事件监听必须清零');
  assert.equal(env.mediaListeners.scheme.size, 0, 'dispose 后 prefers-color-scheme 监听必须清零');
  assert.equal(env.mediaListeners.reduced.size, 0, 'dispose 后 prefers-reduced-motion 监听必须清零');
  assert.equal(env.observers.size, 0, 'dispose 后 MutationObserver 必须全部断开');
  assert.equal(env.timers.size, 0, 'dispose 后定时器必须全部取消');
  assert.equal(env.rafs.size, 0, 'dispose 后 rAF 必须全部取消');
  assert.equal(sw.host.parentElement, null, 'dispose 后宿主节点必须从 DOM 移除');
});

test('W6-H-5: 战区文件静态门禁 — 严禁 font-weight >= 600、刺眼亮紫色硬编码与违禁词条', () => {
  const bannedTerms = [
    String.fromCharCode(0x9a7e, 0x9a76, 0x8231),
    String.fromCharCode(99, 111, 99, 107, 112, 105, 116),
    String.fromCharCode(0x5723, 0x8bde)
  ];
  const cnAndHolidayOnly = [bannedTerms[0], bannedTerms[2]];
  const brightPurpleHexRe = /#(?:a855f7|9333ea|c084fc|d946ef|e879f9|f0abfc|7e22ce|8b5cf6)\b/i;
  const heavyFontWeightRe = /font-weight\s*:\s*(?:[6-9]00|bold|bolder)\b/i;

  const checkTargets = [
    { rel: 'src/renderer/morph-indicator-toolbar.js', fullBan: true },
    { rel: 'src/renderer/theme-tri-switch.js', fullBan: true },
    { rel: 'tests/meter-wave6h-grid-morph-triswitch-perf.test.js', fullBan: true },
    { rel: 'src/renderer/dashboard-grid.js', fullBan: false }
  ];

  for (const item of checkTargets) {
    const content = fs.readFileSync(path.join(ROOT, item.rel), 'utf8');
    assert.equal(heavyFontWeightRe.test(content), false, `${item.rel} 不得包含 font-weight >= 600`);
    assert.equal(brightPurpleHexRe.test(content), false, `${item.rel} 不得包含刺眼亮紫色硬编码`);
    const list = item.fullBan ? bannedTerms : cnAndHolidayOnly;
    for (const term of list) {
      assert.equal(content.toLowerCase().includes(term.toLowerCase()), false, `${item.rel} 不得包含违禁词条`);
    }
  }
});
