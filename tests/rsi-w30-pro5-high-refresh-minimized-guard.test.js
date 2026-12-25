'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const uiFeedback = require(path.join(ROOT, 'src/renderer/ui-feedback.js'));
const AGOrbPositioning = require(path.join(ROOT, 'src/renderer/orb-positioning.js'));
const particlesMod = require(path.join(ROOT, 'src/renderer/next-prompt-particles.js'));
const alignMod = require(path.join(ROOT, 'src/renderer/next-prompt-alignment.js'));
const scrollGuardMod = require(path.join(ROOT, 'src/renderer/quota-scroll-guard.js'));

function createTrackedEventHub() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].fn === fn) list.splice(i, 1);
      }
      if (list.length === 0) listeners.delete(type);
    },
    dispatchEvent(ev) {
      const eventObj = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const item of Array.from(listeners.get(eventObj.type) || [])) {
        item.fn(eventObj);
      }
      return eventObj;
    },
    count(type) {
      if (!type) {
        let total = 0;
        for (const list of listeners.values()) total += list.length;
        return total;
      }
      return (listeners.get(type) || []).length;
    },
    types() {
      return Array.from(listeners.keys());
    }
  };
}

function createSegmentedTestEnv({ withPointerEvent = true, screenX = 0, screenY = 0 } = {}) {
  let computedStyleReads = 0;
  const docHub = createTrackedEventHub();
  const winHub = createTrackedEventHub();
  const rafQueue = new Map();
  let nextRafId = 1;

  const makeEl = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const hub = createTrackedEventHub();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: null,
      parentElement: null,
      children: [],
      hidden: false,
      disabled: false,
      isConnected: true,
      offsetWidth: 72,
      offsetHeight: 28,
      offsetLeft: 0,
      offsetTop: 0,
      offsetParent: null,
      style: {
        width: '',
        height: '',
        transform: '',
        opacity: '',
        transition: '',
        borderRadius: '',
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        child.parentElement = el;
        child.ownerDocument = el.ownerDocument;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentElement = el;
        child.ownerDocument = el.ownerDocument;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        return parts.some((p) => {
          if (p.startsWith('.')) return classes.has(p.slice(1));
          if (p.startsWith('#')) return el.id === p.slice(1);
          const am = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (am) return am[2] === undefined ? attrs.has(am[1]) : attrs.get(am[1]) === am[2];
          return el.tagName.toLowerCase() === p.toLowerCase();
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener: hub.addEventListener,
      removeEventListener: hub.removeEventListener,
      dispatchEvent: hub.dispatchEvent,
      listenerCount: hub.count,
      listenerTypes: hub.types
    };
    return el;
  };

  const win = {
    screenX,
    screenY,
    innerWidth: 1280,
    innerHeight: 800,
    ...(withPointerEvent ? { PointerEvent: function MockPointerEvent() {} } : {}),
    getComputedStyle() {
      computedStyleReads += 1;
      return { borderRadius: '8px' };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent,
    listenerCount: winHub.count
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent,
    listenerCount: docHub.count
  };
  doc.documentElement = makeEl('html');
  doc.documentElement.ownerDocument = doc;
  doc.head = makeEl('head');
  doc.body = makeEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  return {
    doc,
    win,
    getComputedStyleReads: () => computedStyleReads,
    resetComputedStyleReads: () => { computedStyleReads = 0; },
    flushRaf() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(16);
      return entries.length;
    }
  };
}

function createGridVmHarness({ withPointerEvent = true, screenX = 0, screenY = 0, width = 820 } = {}) {
  const gridSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/dashboard-grid.js'), 'utf8');
  const upgradesSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/preset-board-upgrades.js'), 'utf8');

  const winHub = createTrackedEventHub();
  const docHub = createTrackedEventHub();
  const rafQueue = new Map();
  const timerQueue = new Map();
  const resizeObservers = [];
  const elements = new Map();
  const storageMap = new Map();
  let nextRafId = 1;
  let nextTimerId = 1;

  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const classes = new Set();
    const hub = createTrackedEventHub();
    const styleObj = {
      width: '',
      height: '',
      left: '',
      top: '',
      transform: '',
      transition: '',
      position: '',
      opacity: '',
      setProperty(k, v) { this[k] = String(v); },
      getPropertyValue(k) { return this[k] || ''; },
      removeProperty(k) { delete this[k]; }
    };
    const node = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      children: [],
      parentElement: null,
      hidden: false,
      isConnected: true,
      clientWidth: width,
      offsetWidth: width,
      clientHeight: 180,
      offsetHeight: 180,
      scrollTop: 0,
      scrollHeight: 900,
      style: styleObj,
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        attrs.set('id', String(v || ''));
        if (v) elements.set(String(v), node);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id' && v) elements.set(String(v), node);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (!ch) return ch;
        ch.parentElement = node;
        node.children.push(ch);
        return ch;
      },
      remove() {
        if (node.parentElement) {
          const idx = node.parentElement.children.indexOf(node);
          if (idx >= 0) node.parentElement.children.splice(idx, 1);
          node.parentElement = null;
        }
      },
      replaceChildren(...nodes) {
        node.children = [];
        for (const n of nodes) node.appendChild(n);
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        return parts.some((p) => {
          if (p.startsWith('#')) return node.id === p.slice(1);
          if (p.startsWith('.')) return classes.has(p.slice(1));
          const am = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (am) return am[2] === undefined ? attrs.has(am[1]) : attrs.get(am[1]) === am[2];
          return node.tagName.toLowerCase() === p.toLowerCase();
        });
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() {
        const left = parseFloat(styleObj.left) || 0;
        const top = parseFloat(styleObj.top) || 0;
        const w = parseFloat(styleObj.width) || node.clientWidth || 380;
        const h = parseFloat(styleObj.height) || node.offsetHeight || 180;
        return { left, top, width: w, height: h, right: left + w, bottom: top + h };
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      focus() {},
      addEventListener: hub.addEventListener,
      removeEventListener: hub.removeEventListener,
      dispatchEvent: hub.dispatchEvent,
      listenerCount: hub.count
    };
    return node;
  };

  const panel = makeEl('section');
  panel.id = 'panel';
  const pane = makeEl('div');
  pane.id = 'pane-ctx-session';
  panel.appendChild(pane);
  const grid = makeEl('div');
  grid.id = 'ctx-bento-grid';
  grid.clientWidth = width;
  grid.offsetWidth = width;
  pane.appendChild(grid);

  const toolbar = makeEl('div');
  toolbar.id = 'ctx-cockpit-toolbar';
  const mgrBtn = makeEl('button');
  mgrBtn.id = 'btn-ctx-widget-mgr';
  toolbar.appendChild(mgrBtn);
  const presetTrack = makeEl('div');
  presetTrack.id = 'ctx-cockpit-presets-track';
  const presetBtnA = makeEl('button');
  presetBtnA.setAttribute('data-cockpit-preset', 'focus');
  const presetBtnB = makeEl('button');
  presetBtnB.setAttribute('data-cockpit-preset', 'balanced');
  presetTrack.appendChild(presetBtnA);
  presetTrack.appendChild(presetBtnB);
  toolbar.appendChild(presetTrack);
  panel.appendChild(toolbar);

  const mgrList = makeEl('div');
  mgrList.id = 'ctx-widget-mgr-list';
  const mgrRow = makeEl('div');
  mgrRow.setAttribute('data-mgr-order-id', 'overview-kpi');
  const mgrGrip = makeEl('span');
  mgrGrip.className = 'ctx-widget-mgr-grip';
  mgrRow.appendChild(mgrGrip);
  mgrList.appendChild(mgrRow);
  const mgrPop = makeEl('div');
  mgrPop.id = 'ctx-widget-mgr-popover';
  mgrPop.hidden = true;
  mgrPop.appendChild(mgrList);
  panel.appendChild(mgrPop);

  const cards = new Map();
  for (const id of ['overview-kpi', 'token-breakdown', 'timing-speed', 'trend-pulse']) {
    const card = makeEl('section');
    card.className = 'ctx-widget-card';
    card.setAttribute('data-widget-id', id);
    const hdr = makeEl('header');
    hdr.className = 'ctx-widget-hdr';
    const grip = makeEl('button');
    grip.className = 'ctx-widget-drag-handle ag-widget-drag-handle';
    hdr.appendChild(grip);
    card.appendChild(hdr);
    const se = makeEl('div');
    se.className = 'ctx-widget-resize-handle ag-widget-resize-handle';
    card.appendChild(se);
    grid.appendChild(card);
    cards.set(id, card);
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
      this.targets = new Set();
      resizeObservers.push(this);
    }
    observe(target) { this.targets.add(target); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    trigger(entries) {
      if (!this.disconnected) this._cb(entries);
    }
  }

  const scheduleRaf = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelRaf = (id) => { rafQueue.delete(id); };

  const shadow = makeEl('div');
  const host = makeEl('div');
  const winObj = {
    innerWidth: 1440,
    innerHeight: 900,
    screenX,
    screenY,
    ...(withPointerEvent ? { PointerEvent: function MockPointerEvent() {} } : {}),
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (n) => ({ width: `${n.clientWidth || width}px`, columnGap: '10px', transform: 'none' }),
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent,
    requestAnimationFrame: scheduleRaf,
    cancelAnimationFrame: cancelRaf
  };
  const docObj = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: winObj,
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    createElement: makeEl,
    getElementById: (id) => elements.get(id) || null,
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent
  };
  winObj.document = docObj;

  const sandbox = {
    window: winObj,
    document: docObj,
    ResizeObserver: MockResizeObserver,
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
      const id = nextTimerId++;
      timerQueue.set(id, fn);
      return id;
    },
    clearTimeout: (id) => { timerQueue.delete(id); },
    Date, Math, JSON, Number, String, Array, Object, Set, Map, WeakMap
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(upgradesSrc, sandbox);
  sandbox.window.AGPresetBoardUpgrades = sandbox.AGPresetBoardUpgrades;
  vm.runInContext(gridSrc, sandbox);
  sandbox.initDashboardGridForTest();
  for (const [id, fn] of Array.from(rafQueue.entries())) {
    if (rafQueue.delete(id)) fn(0);
  }

  return {
    sandbox,
    win: winObj,
    doc: docObj,
    shadow,
    grid,
    cards,
    toolbar,
    mgrBtn,
    presetTrack,
    presetBtnA,
    mgrList,
    mgrRow,
    mgrGrip,
    mgrPop,
    rafQueue,
    resizeObservers,
    winCount: winHub.count,
    docCount: docHub.count,
    flushRaf(ts = 16) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(ts);
      return entries.length;
    },
    dispose() {
      for (const fn of Array.from(sandbox.activeDisposers)) fn();
    }
  };
}

test('R30-09 1/4: ui-feedback 磁吸滑块与全局委托在 PointerEvent 环境仅绑 pointerover/pointerleave 砍掉 50% 读取，降级环境回退 mouseover/mouseleave', () => {
  const ptrEnv = createSegmentedTestEnv({ withPointerEvent: true });
  const seg1 = ptrEnv.doc.createElement('div');
  seg1.className = 'ag-ph-seg';
  const btnA = ptrEnv.doc.createElement('button');
  btnA.offsetLeft = 0;
  btnA.setAttribute('aria-pressed', 'true');
  const btnB = ptrEnv.doc.createElement('button');
  btnB.offsetLeft = 72;
  seg1.appendChild(btnA);
  seg1.appendChild(btnB);
  ptrEnv.doc.body.appendChild(seg1);

  uiFeedback.installMagneticSegmentedGliderDelegate(ptrEnv.doc);
  assert.equal(ptrEnv.doc.listenerCount('pointerover'), 1);
  assert.equal(ptrEnv.doc.listenerCount('mouseover'), 0);

  const ctrl1 = uiFeedback.attachMagneticSegmentedGlider(seg1, 'button');
  assert.equal(seg1.listenerCount('pointerover'), 1);
  assert.equal(seg1.listenerCount('mouseover'), 0);
  assert.equal(seg1.listenerCount('pointerleave'), 1);
  assert.equal(seg1.listenerCount('mouseleave'), 0);

  ptrEnv.resetComputedStyleReads();
  seg1.dispatchEvent({ type: 'pointerover', target: btnB });
  seg1.dispatchEvent({ type: 'mouseover', target: btnB });
  assert.equal(ptrEnv.getComputedStyleReads(), 1);
  assert.equal(ctrl1.hoverPill.getAttribute('data-hover-active'), 'true');

  seg1.dispatchEvent({ type: 'pointerleave' });
  assert.equal(ctrl1.hoverPill.getAttribute('data-hover-active'), 'false');

  ctrl1.destroy();
  assert.equal(seg1.listenerCount('pointerover'), 0);
  assert.equal(seg1.listenerCount('pointerleave'), 0);
  assert.equal(seg1.listenerCount('click'), 0);

  const mouseEnv = createSegmentedTestEnv({ withPointerEvent: false });
  const seg2 = mouseEnv.doc.createElement('div');
  seg2.className = 'ag-ph-seg';
  const btnC = mouseEnv.doc.createElement('button');
  btnC.offsetLeft = 0;
  btnC.setAttribute('aria-pressed', 'true');
  const btnD = mouseEnv.doc.createElement('button');
  btnD.offsetLeft = 72;
  seg2.appendChild(btnC);
  seg2.appendChild(btnD);
  mouseEnv.doc.body.appendChild(seg2);

  uiFeedback.installMagneticSegmentedGliderDelegate(mouseEnv.doc);
  assert.equal(mouseEnv.doc.listenerCount('pointerover'), 0);
  assert.equal(mouseEnv.doc.listenerCount('mouseover'), 1);

  const ctrl2 = uiFeedback.attachMagneticSegmentedGlider(seg2, 'button');
  assert.equal(seg2.listenerCount('pointerover'), 0);
  assert.equal(seg2.listenerCount('mouseover'), 1);
  assert.equal(seg2.listenerCount('pointerleave'), 0);
  assert.equal(seg2.listenerCount('mouseleave'), 1);

  mouseEnv.resetComputedStyleReads();
  seg2.dispatchEvent({ type: 'mouseover', target: btnD });
  assert.equal(mouseEnv.getComputedStyleReads(), 1);
  assert.equal(ctrl2.hoverPill.getAttribute('data-hover-active'), 'true');

  seg2.dispatchEvent({ type: 'mouseleave' });
  assert.equal(ctrl2.hoverPill.getAttribute('data-hover-active'), 'false');

  ctrl2.destroy();
  assert.equal(seg2.listenerCount('mouseover'), 0);
  assert.equal(seg2.listenerCount('mouseleave'), 0);
});

test('R30-09 2/4: ui-feedback 全局 Toast 的 Escape 关闭严格遵守 IME 组合态守卫', () => {
  const env = createSegmentedTestEnv({ withPointerEvent: true });
  const toastEl = uiFeedback.showFeedbackToast('Saved', { document: env.doc, persistent: true });
  assert.ok(toastEl);
  assert.equal(toastEl.hidden, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(toastEl.classList.contains('is-leaving'), false);
  assert.equal(toastEl.hidden, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(toastEl.classList.contains('is-leaving'), false);
  assert.equal(toastEl.hidden, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(toastEl.classList.contains('is-leaving'), true);
});

test('R30-09 3/4: dashboard-grid 消除拖拽 Pointer+Mouse 冗余双绑、降级回退与全部 Escape 分支补齐 IME 守卫', () => {
  const ptrGrid = createGridVmHarness({ withPointerEvent: true });
  try {
    const cardA = ptrGrid.cards.get('token-breakdown');
    const handleA = cardA.querySelector('.ag-widget-drag-handle');
    assert.equal(ptrGrid.grid.listenerCount('pointerdown'), 1);
    assert.equal(ptrGrid.grid.listenerCount('mousedown'), 0);

    const sx = parseFloat(cardA.style.left) + 20;
    const sy = parseFloat(cardA.style.top) + 16;
    ptrGrid.grid.dispatchEvent({
      type: 'pointerdown',
      target: handleA,
      pointerId: 11,
      pointerType: 'mouse',
      button: 0,
      clientX: sx,
      clientY: sy
    });
    assert.equal(ptrGrid.winCount('pointermove'), 1);
    assert.equal(ptrGrid.winCount('mousemove'), 0);
    assert.equal(ptrGrid.winCount('pointerup'), 1);
    assert.equal(ptrGrid.winCount('mouseup'), 0);

    ptrGrid.win.dispatchEvent({
      type: 'pointermove',
      pointerId: 11,
      pointerType: 'mouse',
      buttons: 1,
      clientX: sx + 8,
      clientY: sy + 8
    });
    assert.equal(cardA.classList.contains('is-dragging'), true);

    ptrGrid.sandbox.resetDashboardGridDragStatsForTest();
    for (let i = 1; i <= 10; i += 1) {
      ptrGrid.win.dispatchEvent({
        type: 'pointermove',
        pointerId: 11,
        pointerType: 'mouse',
        buttons: 1,
        clientX: sx + 10 + i * 6,
        clientY: sy + 10 + i * 6
      });
      ptrGrid.win.dispatchEvent({
        type: 'mousemove',
        buttons: 1,
        clientX: sx + 12 + i * 6,
        clientY: sy + 12 + i * 6
      });
    }
    ptrGrid.flushRaf(32);
    assert.equal(ptrGrid.sandbox.getDashboardGridDragStatsForTest().moveEventCount, 10);

    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(cardA.classList.contains('is-dragging'), true);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.equal(cardA.classList.contains('is-dragging'), true);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(cardA.classList.contains('is-dragging'), false);
    assert.equal(ptrGrid.winCount('pointermove'), 0);

    ptrGrid.toolbar.dispatchEvent({ type: 'click', target: ptrGrid.mgrBtn });
    assert.equal(ptrGrid.mgrPop.hidden, false);
    ptrGrid.shadow.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(ptrGrid.mgrPop.hidden, false);
    ptrGrid.shadow.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.equal(ptrGrid.mgrPop.hidden, false);
    ptrGrid.shadow.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(ptrGrid.mgrPop.hidden, true);

    ptrGrid.mgrList.dispatchEvent({
      type: 'pointerdown',
      target: ptrGrid.mgrGrip,
      pointerId: 33,
      button: 0,
      clientX: 40,
      clientY: 40
    });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(ptrGrid.winCount('keydown'), 0);

    ptrGrid.presetTrack.dispatchEvent({
      type: 'pointerdown',
      target: ptrGrid.presetBtnA,
      pointerId: 44,
      button: 0,
      clientX: 50,
      clientY: 20
    });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
    assert.equal(ptrGrid.winCount('keydown'), 1);
    ptrGrid.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(ptrGrid.winCount('keydown'), 0);
  } finally {
    ptrGrid.dispose();
  }
  assert.equal(ptrGrid.winCount(), 0);

  const mouseGrid = createGridVmHarness({ withPointerEvent: false });
  try {
    const cardB = mouseGrid.cards.get('token-breakdown');
    const handleB = cardB.querySelector('.ag-widget-drag-handle');
    assert.equal(mouseGrid.grid.listenerCount('mousedown'), 1);

    const sx = parseFloat(cardB.style.left) + 20;
    const sy = parseFloat(cardB.style.top) + 16;
    mouseGrid.grid.dispatchEvent({
      type: 'mousedown',
      target: handleB,
      button: 0,
      clientX: sx,
      clientY: sy
    });
    assert.equal(mouseGrid.winCount('mousemove'), 1);
    assert.equal(mouseGrid.winCount('mouseup'), 1);
    assert.equal(mouseGrid.winCount('pointermove'), 0);
    assert.equal(mouseGrid.winCount('pointerup'), 0);

    mouseGrid.win.dispatchEvent({ type: 'mousemove', buttons: 1, clientX: sx + 10, clientY: sy + 10 });
    assert.equal(cardB.classList.contains('is-dragging'), true);
    mouseGrid.win.dispatchEvent({ type: 'mouseup', buttons: 0, clientX: sx + 40, clientY: sy + 20 });
    assert.equal(cardB.classList.contains('is-dragging'), false);
    assert.equal(mouseGrid.winCount('mousemove'), 0);
    assert.equal(mouseGrid.winCount('mouseup'), 0);
  } finally {
    mouseGrid.dispose();
  }
  assert.equal(mouseGrid.winCount(), 0);
});

test('R30-09 4/4: quota-scroll-guard 在 PointerEvent 环境仅绑 pointerdown 砍掉 50% scrollHeight 读取，降级环境回退 mousedown', () => {
  const makeScrollNode = () => {
    const hub = createTrackedEventHub();
    let reads = 0;
    return {
      scrollTop: 240,
      get scrollHeight() { reads += 1; return 1600; },
      get clientHeight() { return 400; },
      addEventListener: hub.addEventListener,
      removeEventListener: hub.removeEventListener,
      dispatchEvent: hub.dispatchEvent,
      listenerCount: hub.count,
      getReads: () => reads,
      resetReads: () => { reads = 0; }
    };
  };

  const ptrWinHub = createTrackedEventHub();
  const ptrWin = {
    screenX: 0,
    screenY: 0,
    PointerEvent: function MockPointerEvent() {},
    addEventListener: ptrWinHub.addEventListener,
    removeEventListener: ptrWinHub.removeEventListener,
    dispatchEvent: ptrWinHub.dispatchEvent
  };
  const ptrDocHub = createTrackedEventHub();
  const ptrDoc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: ptrWin,
    addEventListener: ptrDocHub.addEventListener,
    removeEventListener: ptrDocHub.removeEventListener,
    dispatchEvent: ptrDocHub.dispatchEvent
  };
  const ptrNode = makeScrollNode();
  const ptrGuard = scrollGuardMod.createQuotaScrollGuard({
    document: ptrDoc,
    window: ptrWin,
    resolveContainers: () => [{ id: 'view-quota', node: ptrNode }],
    isPanelVisible: () => true
  });
  ptrGuard.bindContainers();
  assert.equal(ptrNode.listenerCount('pointerdown'), 1);
  assert.equal(ptrNode.listenerCount('mousedown'), 0);
  ptrNode.resetReads();
  ptrNode.dispatchEvent({ type: 'pointerdown' });
  ptrNode.dispatchEvent({ type: 'mousedown' });
  assert.equal(ptrNode.getReads(), 1);
  ptrGuard.destroy();
  assert.equal(ptrNode.listenerCount(), 0);
  assert.equal(ptrWinHub.count(), 0);
  assert.equal(ptrDocHub.count(), 0);

  const mouseWinHub = createTrackedEventHub();
  const mouseWin = {
    screenX: 0,
    screenY: 0,
    addEventListener: mouseWinHub.addEventListener,
    removeEventListener: mouseWinHub.removeEventListener,
    dispatchEvent: mouseWinHub.dispatchEvent
  };
  const mouseDocHub = createTrackedEventHub();
  const mouseDoc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: mouseWin,
    addEventListener: mouseDocHub.addEventListener,
    removeEventListener: mouseDocHub.removeEventListener,
    dispatchEvent: mouseDocHub.dispatchEvent
  };
  const mouseNode = makeScrollNode();
  const mouseGuard = scrollGuardMod.createQuotaScrollGuard({
    document: mouseDoc,
    window: mouseWin,
    resolveContainers: () => [{ id: 'view-quota', node: mouseNode }],
    isPanelVisible: () => true
  });
  mouseGuard.bindContainers();
  assert.equal(mouseNode.listenerCount('pointerdown'), 0);
  assert.equal(mouseNode.listenerCount('mousedown'), 1);
  mouseNode.resetReads();
  mouseNode.dispatchEvent({ type: 'mousedown' });
  assert.equal(mouseNode.getReads(), 1);
  mouseGuard.destroy();
  assert.equal(mouseNode.listenerCount(), 0);
});

test('R30-10 1/5: ui-feedback 在 Windows -30000 最小化时立即暂停无限旋转状态与刷新动画，focus/resize 恢复且多屏负坐标不误判', async () => {
  const env = createSegmentedTestEnv({ withPointerEvent: true, screenX: -11520, screenY: 0 });
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const shadow = {
    nodeType: 11,
    host,
    ownerDocument: env.doc,
    querySelector: () => null,
    appendChild: () => {},
    addEventListener: () => {}
  };

  uiFeedback.ensureUiFeedbackStyles(shadow);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-page-hidden'), 'false');
  assert.equal(host.getAttribute('data-ag-page-hidden'), 'false');

  env.win.screenX = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-page-hidden'), 'true');
  assert.equal(host.getAttribute('data-ag-page-hidden'), 'true');

  env.win.screenX = 120;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-page-hidden'), 'false');
  assert.equal(host.getAttribute('data-ag-page-hidden'), 'false');

  let pauseCalls = 0;
  let playCalls = 0;
  let activeAnim = null;
  let busy = true;
  const svg = {
    isConnected: true,
    animate() {
      activeAnim = {
        onfinish: null,
        oncancel: null,
        pause() { pauseCalls += 1; },
        play() { playCalls += 1; }
      };
      return activeAnim;
    }
  };
  const btn = env.doc.createElement('button');
  btn.querySelector = (sel) => (sel === 'svg' ? svg : null);
  const spinPromise = uiFeedback.agSpinRefreshIcon(btn, () => busy);
  assert.ok(activeAnim);

  env.win.screenY = -30000;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(pauseCalls, 1);

  env.win.screenY = 40;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(playCalls, 1);

  busy = false;
  activeAnim.onfinish();
  await spinPromise;
  assert.equal(env.win.listenerCount('focus'), 1);
  assert.equal(env.win.listenerCount('resize'), 1);
  assert.equal(env.win.listenerCount('blur'), 1);
});

test('R30-10 2/5: orb-positioning 最小化期间跳过思考样式写入与坐标重算，任务栏 focus 单帧恢复且保持拖拽按需监听零回退', () => {
  const winHub = createTrackedEventHub();
  const docHub = createTrackedEventHub();
  const rafQueue = new Map();
  let nextRafId = 1;
  let screenX = 120;
  let screenY = 80;
  let viewportW = 1280;
  let viewportH = 800;
  let observerCb = null;

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: {
      attrs: new Map(),
      classList: { contains: () => false },
      getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
      setAttribute(k, v) { this.attrs.set(k, String(v)); },
      removeAttribute(k) { this.attrs.delete(k); }
    },
    body: { children: [] },
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent
  };

  class MockMO {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() { observerCb = null; }
  }

  const win = {
    get screenX() { return screenX; },
    get screenY() { return screenY; },
    get innerWidth() { return viewportW; },
    get innerHeight() { return viewportH; },
    MutationObserver: MockMO,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    matchMedia: () => ({ matches: false }),
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent
  };

  let styleWrites = 0;
  const styleBacking = {
    left: '',
    top: '',
    transform: '',
    transition: '',
    willChange: '',
    display: '',
    pointerEvents: '',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    backgroundColor: 'rgba(10, 10, 14, 0.6)'
  };
  const orbHub = createTrackedEventHub();
  const orbAttrs = new Map();
  const orb = {
    hidden: false,
    isConnected: true,
    classList: { add() {}, remove() {}, contains: () => false },
    style: new Proxy(styleBacking, {
      set(target, prop, val) {
        if (target[prop] !== String(val)) styleWrites += 1;
        target[prop] = String(val);
        return true;
      }
    }),
    getAttribute(k) { return orbAttrs.has(k) ? orbAttrs.get(k) : null; },
    setAttribute(k, v) { orbAttrs.set(k, String(v)); },
    removeAttribute(k) { orbAttrs.delete(k); },
    getBoundingClientRect() {
      return { left: parseFloat(styleBacking.left) || 0, top: parseFloat(styleBacking.top) || 0, width: 46, height: 46 };
    },
    addEventListener: orbHub.addEventListener,
    removeEventListener: orbHub.removeEventListener,
    dispatchEvent: orbHub.dispatchEvent
  };

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: doc,
    window: win,
    initialAnchor: { x: 1222, y: 400 }
  });
  ctrl.attach(orb);

  assert.equal(winHub.count('pointermove'), 0);
  assert.equal(winHub.count('pointerup'), 0);
  assert.equal(winHub.count('pointercancel'), 0);
  assert.equal(winHub.count('blur'), 0);
  assert.equal(winHub.count('keydown'), 0);
  assert.equal(winHub.count('focus'), 1);
  assert.equal(winHub.count('resize'), 1);

  screenX = -32000;
  screenY = -32000;
  styleWrites = 0;

  doc.documentElement.setAttribute(AGOrbPositioning.THINKING_ACTIVE_ATTR, 'true');
  observerCb?.();
  assert.equal(styleWrites, 0);
  assert.equal(orb.getAttribute(AGOrbPositioning.ORB_THINKING_CALM_ATTR), null);
  assert.equal(styleBacking.backdropFilter, 'blur(12px)');

  viewportW = 520;
  viewportH = 420;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(rafQueue.size, 0);
  assert.equal(styleWrites, 0);

  screenX = 120;
  screenY = 80;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(rafQueue.size, 1);

  const pending = Array.from(rafQueue.entries());
  rafQueue.clear();
  for (const [, cb] of pending) cb(16);

  assert.equal(orb.getAttribute(AGOrbPositioning.ORB_THINKING_CALM_ATTR), 'true');
  assert.equal(styleBacking.backdropFilter, 'none');
  const bounds = AGOrbPositioning.computeSafeOrbBounds(520, 420, AGOrbPositioning.ORB_SIZE_PX);
  assert.equal(ctrl.getState().displayPos.x, bounds.maxX);
  assert.ok(ctrl.getState().displayPos.y >= bounds.minY && ctrl.getState().displayPos.y <= bounds.maxY);

  ctrl.detach();
  assert.equal(winHub.count('focus'), 0);
  assert.equal(winHub.count('resize'), 0);
  assert.equal(docHub.count('visibilitychange'), 0);
  ctrl.destroy();
});

test('R30-10 3/5: next-prompt-particles 在 Windows -30000 最小化时拦截启动、运行中停帧释放粒子并由 focus 恢复且零泄漏', () => {
  const createParticleEnv = (initScreenX = 0, initScreenY = 0) => {
    const docHub = createTrackedEventHub();
    const winHub = createTrackedEventHub();
    const rafQueue = new Map();
    let nextRafId = 1;
    let rafScheduled = 0;

    const makeEl = (tag) => {
      const classes = new Set();
      const attrs = new Map();
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        className: '',
        classList: {
          add(...cs) { cs.forEach((c) => c && classes.add(c)); },
          remove(...cs) { cs.forEach((c) => classes.delete(c)); },
          contains(c) { return classes.has(c); }
        },
        style: {},
        childNodes: [],
        parentElement: null,
        isConnected: true,
        width: 0,
        height: 0,
        _text: '',
        get textContent() { return el.childNodes.length ? el.childNodes.map((c) => c.textContent || '').join('') : el._text; },
        set textContent(v) { el._text = String(v ?? ''); el.childNodes = []; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        appendChild(ch) { ch.parentElement = el; el.childNodes.push(ch); return ch; },
        remove() {
          el.isConnected = false;
          if (el.parentElement) {
            const idx = el.parentElement.childNodes.indexOf(el);
            if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
            el.parentElement = null;
          }
        },
        getBoundingClientRect() {
          if (el.className === 'ag-np-glyph-token') return { left: 16, top: 8, width: 28, height: 18 };
          return { left: 0, top: 0, width: 320, height: 48 };
        },
        getContext(kind) {
          if (kind !== '2d') return null;
          return {
            canvas: el,
            setTransform() {},
            clearRect() {},
            fillText() {},
            measureText(t) { return { width: Math.max(8, String(t || '').length * 8), fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 }; },
            getImageData(_x, _y, w, h) {
              const data = new Uint8ClampedArray(w * h * 4);
              for (let i = 3; i < data.length; i += 16) data[i] = 220;
              return { data };
            },
            createRadialGradient() { return { addColorStop() {} }; },
            fillRect() {},
            beginPath() {},
            arc() {},
            fill() {},
            moveTo() {},
            lineTo() {},
            stroke() {}
          };
        }
      };
      return el;
    };

    const head = makeEl('head');
    const body = makeEl('body');
    const host = makeEl('div');
    const ghostEl = makeEl('div');
    const textEl = makeEl('span');
    textEl.classList.add('ag-np-particle-pending');
    host.appendChild(ghostEl);
    ghostEl.appendChild(textEl);
    body.appendChild(host);

    const win = {
      screenX: initScreenX,
      screenY: initScreenY,
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ color: 'rgb(240, 240, 240)', fontSize: '14px', fontWeight: '400', fontStyle: 'normal', fontFamily: 'sans-serif' }),
      requestAnimationFrame(cb) {
        rafScheduled += 1;
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame(id) { rafQueue.delete(id); },
      addEventListener: winHub.addEventListener,
      removeEventListener: winHub.removeEventListener,
      dispatchEvent: winHub.dispatchEvent
    };

    const doc = {
      hidden: false,
      visibilityState: 'visible',
      defaultView: win,
      head,
      body,
      documentElement: body,
      getElementById: (id) => head.childNodes.find((n) => n.id === id) || null,
      createElement: makeEl,
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t ?? '') }),
      addEventListener: docHub.addEventListener,
      removeEventListener: docHub.removeEventListener,
      dispatchEvent: docHub.dispatchEvent
    };

    return {
      doc,
      win,
      ghostEl,
      textEl,
      rafQueue,
      winCount: winHub.count,
      docCount: docHub.count,
      getRafScheduled: () => rafScheduled,
      stepFrame(ts) {
        const entries = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of entries) cb(ts);
      }
    };
  };

  const minEnv = createParticleEnv(-32000, -32000);
  const blocked = particlesMod.startParticleCompose({
    document: minEnv.doc,
    window: minEnv.win,
    ghostEl: minEnv.ghostEl,
    textEl: minEnv.textEl,
    text: 'Check build and run tests'
  });
  assert.equal(blocked, null);
  assert.equal(minEnv.getRafScheduled(), 0);
  assert.equal(minEnv.textEl.classList.contains('ag-np-particle-pending'), false);

  const runEnv = createParticleEnv(100, 80);
  const ctrl = particlesMod.startParticleCompose({
    document: runEnv.doc,
    window: runEnv.win,
    ghostEl: runEnv.ghostEl,
    textEl: runEnv.textEl,
    text: 'Verify particle pause on minimize and focus wake'
  });
  assert.ok(ctrl && ctrl.isRunning());
  for (let t = 0; t <= 480; t += 40) runEnv.stepFrame(t);
  assert.ok(ctrl.getParticleCount() > 0);

  runEnv.win.screenY = -32000;
  runEnv.win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.isPaused(), true);
  assert.equal(ctrl.hasActiveFrame(), false);
  assert.equal(runEnv.rafQueue.size, 0);
  assert.equal(ctrl.getParticleCount(), 0);

  runEnv.win.screenY = 80;
  runEnv.win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.isPaused(), false);
  assert.equal(ctrl.hasActiveFrame(), true);
  assert.equal(runEnv.rafQueue.size, 1);

  ctrl.dispose();
  assert.equal(runEnv.winCount(), 0);
  assert.equal(runEnv.docCount(), 0);
});

test('R30-10 4/5: next-prompt-alignment 在 Windows -30000 最小化跳过测量与样式写入，focus 单帧唤醒对齐后自动解绑监听', () => {
  const winHub = createTrackedEventHub();
  const docHub = createTrackedEventHub();
  const rafQueue = new Map();
  let nextRafId = 1;
  let measureCalls = 0;

  const win = {
    screenX: -32000,
    screenY: -32000,
    getComputedStyle() {
      measureCalls += 1;
      return {
        fontSize: '14px',
        lineHeight: '21px',
        fontFamily: 'Inter, sans-serif',
        fontWeight: '400',
        letterSpacing: '0px',
        textIndent: '0px',
        paddingTop: '6px',
        paddingRight: '8px',
        paddingBottom: '6px',
        paddingLeft: '8px',
        borderTopWidth: '0px',
        borderLeftWidth: '0px'
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent
  };
  win.document = doc;

  const anchorParent = {
    isConnected: true,
    hidden: false,
    ownerDocument: doc,
    getBoundingClientRect() {
      measureCalls += 1;
      return { left: 100, top: 500, width: 500, height: 64 };
    }
  };
  const editor = {
    isConnected: true,
    hidden: false,
    ownerDocument: doc,
    style: {},
    getAttribute: () => null,
    hasAttribute: () => false,
    setAttribute() {},
    removeAttribute() {},
    querySelector: () => null,
    getBoundingClientRect() {
      measureCalls += 1;
      return { left: 112, top: 508, width: 476, height: 48 };
    }
  };
  const ghost = {
    isConnected: true,
    hidden: false,
    ownerDocument: doc,
    style: {},
    scrollHeight: 36
  };

  const syncBlocked = alignMod.syncAlignedInlineGhostGeometry(ghost, editor, anchorParent, win);
  assert.equal(syncBlocked, null);
  assert.equal(measureCalls, 0);

  const schedBlocked = alignMod.scheduleAlignedInlineGhostGeometry(ghost, editor, anchorParent, win);
  assert.equal(schedBlocked, false);
  assert.equal(measureCalls, 0);
  assert.equal(rafQueue.size, 0);
  assert.equal(winHub.count('focus'), 1);
  assert.equal(winHub.count('resize'), 1);

  win.screenX = 100;
  win.screenY = 80;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(rafQueue.size, 1);
  assert.equal(winHub.count('focus'), 0);
  assert.equal(winHub.count('resize'), 0);
  assert.equal(docHub.count('visibilitychange'), 0);

  const batch = Array.from(rafQueue.entries());
  rafQueue.clear();
  for (const [, cb] of batch) cb(16);

  assert.ok(measureCalls > 0);
  assert.equal(ghost.style.left, '12px');
  assert.equal(ghost.style.top, '8px');
});

test('R30-10 5/5: quota-scroll-guard 与 dashboard-grid 在 Windows -30000 最小化清理阶梯定时器/取消拖拽，由 focus 单帧恢复', () => {
  const winHub = createTrackedEventHub();
  const docHub = createTrackedEventHub();
  const timers = new Map();
  const rafQueue = new Map();
  let nextTimerId = 1;
  let nextRafId = 1;
  let nowMs = 1000;

  const win = {
    screenX: 120,
    screenY: 60,
    PointerEvent: function MockPointerEvent() {},
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent
  };

  let scrollReads = 0;
  const nodeHub = createTrackedEventHub();
  const scrollNode = {
    _top: 380,
    get scrollTop() { scrollReads += 1; return this._top; },
    set scrollTop(v) { this._top = v; },
    get scrollHeight() { scrollReads += 1; return 1800; },
    get clientHeight() { scrollReads += 1; return 400; },
    addEventListener: nodeHub.addEventListener,
    removeEventListener: nodeHub.removeEventListener,
    dispatchEvent: nodeHub.dispatchEvent
  };

  const guard = scrollGuardMod.createQuotaScrollGuard({
    document: doc,
    window: win,
    resolveContainers: () => [{ id: 'view-quota', node: scrollNode }],
    isPanelVisible: () => true,
    now: () => nowMs,
    setTimeout(cb) {
      const id = nextTimerId++;
      timers.set(id, cb);
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    restoreStepsMs: [0, 120, 400, 1200]
  });

  const snap = guard.captureSnapshot();
  guard.armRestoreAfterRedraw(snap, 'redraw');
  assert.equal(timers.size, 3);

  win.screenX = -32000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(timers.size, 0);
  assert.equal(guard.getState().pendingHiddenRestore, true);

  scrollReads = 0;
  scrollNode._top = 0;
  guard.armRestoreAfterRedraw(snap, 'minimized_redraw');
  assert.equal(timers.size, 0);
  assert.equal(scrollReads, 0);

  nowMs += 600;
  win.screenX = 120;
  win.dispatchEvent({ type: 'focus' });
  assert.equal(rafQueue.size, 1);

  const pending = Array.from(rafQueue.entries());
  rafQueue.clear();
  for (const [, cb] of pending) cb(16);
  assert.equal(scrollNode._top, 380);
  assert.equal(guard.getState().pendingHiddenRestore, false);

  guard.destroy();
  assert.equal(winHub.count(), 0);
  assert.equal(docHub.count(), 0);
  assert.equal(nodeHub.count(), 0);

  const gridEnv = createGridVmHarness({ withPointerEvent: true, screenX: 120, screenY: 60 });
  try {
    const cardA = gridEnv.cards.get('token-breakdown');
    const handleA = cardA.querySelector('.ag-widget-drag-handle');
    const sx = parseFloat(cardA.style.left) + 20;
    const sy = parseFloat(cardA.style.top) + 16;

    gridEnv.grid.dispatchEvent({
      type: 'pointerdown',
      target: handleA,
      pointerId: 55,
      pointerType: 'mouse',
      button: 0,
      clientX: sx,
      clientY: sy
    });
    gridEnv.win.dispatchEvent({
      type: 'pointermove',
      pointerId: 55,
      pointerType: 'mouse',
      buttons: 1,
      clientX: sx + 12,
      clientY: sy + 12
    });
    assert.equal(cardA.classList.contains('is-dragging'), true);

    gridEnv.win.screenX = -32000;
    gridEnv.win.dispatchEvent({ type: 'resize' });
    assert.equal(cardA.classList.contains('is-dragging'), false);
    assert.equal(gridEnv.winCount('pointermove'), 0);

    const gridObserver = gridEnv.resizeObservers.find((obs) => obs.targets.has(gridEnv.grid));
    assert.ok(gridObserver);
    gridEnv.rafQueue.clear();
    gridEnv.grid.clientWidth = 640;
    gridEnv.grid.offsetWidth = 640;
    gridObserver.trigger([{ target: gridEnv.grid, contentRect: { width: 640, height: 800 } }]);
    assert.equal(gridEnv.rafQueue.size, 0);

    gridEnv.win.screenX = 120;
    gridEnv.win.dispatchEvent({ type: 'focus' });
    assert.equal(gridEnv.rafQueue.size, 1);
    gridEnv.flushRaf(32);
    assert.equal(gridEnv.rafQueue.size, 0);
  } finally {
    gridEnv.dispose();
  }
  assert.equal(gridEnv.winCount(), 0);
  assert.equal(gridEnv.docCount(), 0);
});
