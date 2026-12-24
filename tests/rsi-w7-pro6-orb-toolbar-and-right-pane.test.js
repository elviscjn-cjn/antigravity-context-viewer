'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const AGOrbPositioning = require(path.join(ROOT_DIR, 'src/renderer/orb-positioning.js'));
const AGMorphIndicatorToolbar = require(path.join(ROOT_DIR, 'src/renderer/morph-indicator-toolbar.js'));
const AGRightPaneSession = require(path.join(ROOT_DIR, 'src/renderer/right-pane-session.js'));
const AGAuxQuickSwitch = require(path.join(ROOT_DIR, 'src/renderer/aux-quick-switch.js'));

function createMockDom(opts = {}) {
  let rafSeq = 0;
  const rafQueue = new Map();
  let viewportW = Number(opts.width || 1280);
  let viewportH = Number(opts.height || 800);
  let screenX = Number(opts.screenX || 0);
  let screenY = Number(opts.screenY || 0);
  let reducedMotion = Boolean(opts.reducedMotion);
  let visibilityState = opts.visibilityState || 'visible';
  const winListeners = new Map();
  const docListeners = new Map();

  function addListener(store, type, fn, capture = false) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture = false) {
    const key = `${type}:${Boolean(capture)}`;
    store.get(key)?.delete(fn);
  }

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _load(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _sync() {
      this._el._className = Array.from(this._set).join(' ');
      this._el._attrs.set('class', this._el._className);
    }
    add(...cs) {
      for (const c of cs) if (c) this._set.add(c);
      this._sync();
    }
    remove(...cs) {
      for (const c of cs) this._set.delete(c);
      this._sync();
    }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._sync();
      return next;
    }
    contains(c) {
      return this._set.has(c);
    }
  }

  function matchSingleSelector(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel === '*') return true;
    let rest = sel;
    const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)")?(?:\s+i)?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const [, attr, op, val] = m;
      const actual = el.getAttribute(attr);
      if (actual === null) return false;
      if (op === '=' && actual !== val) return false;
      if (op === '^=' && !actual.startsWith(val)) return false;
      if (op === '*=' && !actual.toLowerCase().includes(val.toLowerCase())) return false;
      if (op === '$=' && !actual.endsWith(val)) return false;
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
    const tagPart = rest.trim();
    if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    return true;
  }

  function matchComplexSelector(el, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    return groups.some((group) => {
      const parts = group.split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        if (parts[i] === '>') {
          const pSel = parts[i - 1];
          if (!cur || !matchSingleSelector(cur, pSel)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let found = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    });
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._text = '';
      this._html = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this.tabIndex = this.tagName === 'BUTTON' ? 0 : -1;
      this._rect = { left: 0, top: 0, width: 46, height: 46, right: 46, bottom: 46 };
      this._listeners = new Map();
      this._capturedPointerId = null;
      this.classList = new MockClassList(this);
      const styleMap = {};
      this.style = new Proxy(styleMap, {
        get(target, prop) {
          if (prop === 'setProperty') {
            return (k, v) => {
              target[String(k)] = String(v);
              const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
              target[camel] = String(v);
            };
          }
          if (prop === 'getPropertyValue') return (k) => target[String(k)] || '';
          if (prop === 'removeProperty') {
            return (k) => {
              delete target[String(k)];
              const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
              delete target[camel];
            };
          }
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          target[prop] = val == null ? '' : String(val);
          return true;
        }
      });
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this._attrs.set('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._load(this._className); this._attrs.set('class', this._className); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) { this._html = String(v ?? ''); }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._load(val);
      if (key === 'tabindex') this.tabIndex = Number(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this;
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      child.parentNode = this;
      child.parentElement = this;
      return child;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._text = '';
      for (const n of nodes) if (n) this.appendChild(n);
    }
    remove() {
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    setRect(r) {
      this._rect = {
        left: r.left ?? 0,
        top: r.top ?? 0,
        width: r.width ?? 46,
        height: r.height ?? 46,
        right: (r.left ?? 0) + (r.width ?? 46),
        bottom: (r.top ?? 0) + (r.height ?? 46)
      };
    }
    getBoundingClientRect() { return { ...this._rect }; }
    getClientRects() { return this.hidden ? [] : [{ width: 100, height: 24 }]; }
    getRootNode() { return this.ownerDocument; }
    setPointerCapture(pid) { this._capturedPointerId = pid; }
    releasePointerCapture(pid) { if (this._capturedPointerId === pid) this._capturedPointerId = null; }
    matches(sel) { return matchComplexSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) { return this.querySelector(`#${id}`); }
    addEventListener(type, fn, capture = false) {
      addListener(this._listeners, type, fn, capture);
    }
    removeEventListener(type, fn, capture = false) {
      removeListener(this._listeners, type, fn, capture);
    }
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      const chain = [];
      let cur = this;
      while (cur) {
        chain.unshift(cur);
        cur = cur.parentElement;
      }
      for (const fn of Array.from(docListeners.get(`${ev.type}:true`) || [])) {
        fn(ev);
        if (ev.propagationStopped) return !ev.defaultPrevented;
      }
      for (const node of chain) {
        for (const fn of Array.from(node._listeners.get(`${ev.type}:true`) || [])) {
          fn(ev);
          if (ev.propagationStopped) return !ev.defaultPrevented;
        }
      }
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        for (const fn of Array.from(chain[i]._listeners.get(`${ev.type}:false`) || [])) {
          fn(ev);
          if (ev.propagationStopped) return !ev.defaultPrevented;
        }
      }
      if (ev.bubbles !== false) {
        for (const fn of Array.from(docListeners.get(`${ev.type}:false`) || [])) {
          fn(ev);
          if (ev.propagationStopped) return !ev.defaultPrevented;
        }
        for (const fn of Array.from(winListeners.get(`${ev.type}:false`) || [])) {
          fn(ev);
          if (ev.propagationStopped) return !ev.defaultPrevented;
        }
      }
      return !ev.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this, bubbles: true });
    }
    focus() {
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus', target: this, bubbles: false });
    }
  }

  const doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: null,
    get visibilityState() { return visibilityState; },
    set visibilityState(v) { visibilityState = v; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`); },
    querySelector(sel) { return doc.body.querySelector(sel) || doc.head.querySelector(sel); },
    querySelectorAll(sel) { return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)]; },
    addEventListener(type, fn, capture = false) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture = false) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || doc.body,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const fn of Array.from(docListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(docListeners.get(`${ev.type}:false`) || [])) fn(ev);
      if (ev.bubbles !== false) {
        for (const fn of Array.from(winListeners.get(`${ev.type}:false`) || [])) fn(ev);
      }
      return !ev.defaultPrevented;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    get innerWidth() { return viewportW; },
    set innerWidth(v) { viewportW = v; },
    get innerHeight() { return viewportH; },
    set innerHeight(v) { viewportH = v; },
    get screenX() { return screenX; },
    set screenX(v) { screenX = v; },
    get screenY() { return screenY; },
    set screenY(v) { screenY = v; },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    getComputedStyle(el) {
      return {
        display: el?.style?.display || '',
        visibility: el?.style?.visibility || ''
      };
    },
    matchMedia(query) {
      return {
        matches: /prefers-reduced-motion:\s*reduce/i.test(String(query || '')) ? reducedMotion : false,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    addEventListener(type, fn, capture = false) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture = false) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const fn of Array.from(winListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(winListeners.get(`${ev.type}:false`) || [])) fn(ev);
      return !ev.defaultPrevented;
    }
  };
  doc.defaultView = win;

  function flushRaf(max = 10) {
    let count = 0;
    while (rafQueue.size > 0 && count < max) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        count += 1;
        cb(16 * count);
      }
    }
    return count;
  }

  return {
    doc,
    win,
    rafQueue,
    flushRaf,
    setViewport(w, h) { viewportW = w; viewportH = h; },
    setScreenPos(x, y) { screenX = x; screenY = y; }
  };
}

test('R7-10A: orb-positioning 负坐标最小化阈值 <= -30000 保护左侧多联 4K 屏，贴边缩放按 snapEdge/yRatio 保持贴边并窄窗避让右上角关闭按钮', () => {
  assert.equal(AGOrbPositioning.MINIMIZED_SCREEN_COORD_THRESHOLD, -30000);

  const env = createMockDom({ width: 1280, height: 800, screenX: -11520, screenY: 0 });
  const orb = env.doc.createElement('button');
  orb.setRect({ left: 1222, top: 395, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const persisted = [];
  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 1222, y: 395 },
    edgeSnapMode: 'magnet',
    onPersistAnchor: (a) => persisted.push(a)
  });
  ctrl.attach(orb);

  assert.equal(ctrl.getState().snapEdge, 'right');
  assert.equal(ctrl.getState().userAnchor.snapEdge, 'right');
  const initialRatio = ctrl.getState().yRatio;
  assert.ok(Math.abs(initialRatio - (395 - 48) / (742 - 48)) < 0.001);

  env.setViewport(1920, 1080);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.size, 1);
  env.flushRaf();

  const bounds1080 = AGOrbPositioning.computeSafeOrbBounds(1920, 1080, AGOrbPositioning.ORB_SIZE_PX);
  const expectedY1080 = Math.round(bounds1080.minY + initialRatio * (bounds1080.maxY - bounds1080.minY));
  assert.equal(ctrl.getState().displayPos.x, bounds1080.maxX);
  assert.equal(ctrl.getState().displayPos.y, expectedY1080);
  assert.equal(ctrl.getState().userAnchor.snapEdge, 'right');
  assert.equal(ctrl.getState().metrics.resizeRelayouts, 1);

  env.setScreenPos(-32000, -32000);
  env.setViewport(1024, 768);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.size, 0);
  assert.equal(ctrl.getState().metrics.resizeRelayouts, 1);

  env.setScreenPos(-15360, 0);
  ctrl.setAnchorFromExternal({ x: 12, y: 50, snapEdge: 'right', yRatio: 0 }, { forceRecompute: true });
  env.setViewport(190, 420);
  env.win.dispatchEvent({ type: 'resize' });
  env.flushRaf();

  const narrowPos = ctrl.getState().displayPos;
  const narrowBounds = AGOrbPositioning.computeSafeOrbBounds(190, 420, AGOrbPositioning.ORB_SIZE_PX);
  assert.equal(narrowPos.x, narrowBounds.maxX);
  assert.ok(narrowPos.y >= AGOrbPositioning.TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION.height);

  env.setViewport(1600, 900);
  env.win.dispatchEvent({ type: 'resize' });
  env.flushRaf();
  assert.equal(ctrl.getState().displayPos.x, AGOrbPositioning.computeSafeOrbBounds(1600, 900).maxX);

  const narrowDirect = AGOrbPositioning.avoidTopRightWindowControls({ x: 132, y: 20 }, 190, 400, 46);
  assert.equal(narrowDirect.avoidedTopRight, true);
  assert.equal(narrowDirect.y, 56);

  ctrl.destroy();
  assert.equal(persisted.length, 0);
});

test('R7-10B: orb-positioning 吸附过渡半途重按锁定 DOM 瞬时位置零闪现，补齐 lostpointercapture 与 buttons === 0 拖拽收尾', () => {
  const env = createMockDom({ width: 1280, height: 800, reducedMotion: false });
  const orb = env.doc.createElement('button');
  orb.setRect({ left: 300, top: 300, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const persisted = [];
  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 300, y: 300 },
    edgeSnapMode: 'magnet',
    edgeSnapThresholdPx: 56,
    onPersistAnchor: (a) => persisted.push(a)
  });
  ctrl.attach(orb);

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 320, clientY: 320, timeStamp: 10 });
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 1, buttons: 1, clientX: 60, clientY: 320, timeStamp: 40 });
  env.flushRaf();
  env.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 60, clientY: 320, timeStamp: 60 });

  assert.equal(orb.classList.contains('is-snapping'), true);
  assert.equal(ctrl.getState().userAnchor.x, 12);

  orb.setRect({ left: 184, top: 300, width: 46, height: 46 });
  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 2, clientX: 204, clientY: 320, timeStamp: 120 });

  assert.equal(orb.classList.contains('is-snapping'), false);
  assert.equal(orb.style.left, '184px');
  assert.deepEqual(ctrl.getState().displayPos, { x: 184, y: 300 });

  env.win.dispatchEvent({ type: 'pointermove', pointerId: 2, buttons: 1, clientX: 244, clientY: 350, timeStamp: 320 });
  env.flushRaf();
  assert.deepEqual(ctrl.getState().displayPos, { x: 224, y: 330 });

  orb.dispatchEvent({ type: 'lostpointercapture', pointerId: 2 });
  assert.equal(ctrl.getState().isDragging, false);
  assert.equal(orb.classList.contains('is-dragging'), false);
  assert.deepEqual(ctrl.getState().userAnchor, { x: 224, y: 330 });

  env.win.dispatchEvent({ type: 'pointermove', pointerId: 2, buttons: 1, clientX: 500, clientY: 500, timeStamp: 500 });
  env.flushRaf();
  assert.deepEqual(ctrl.getState().displayPos, { x: 224, y: 330 });

  orb.setRect({ left: 224, top: 330, width: 46, height: 46 });
  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 3, clientX: 244, clientY: 350, timeStamp: 600 });
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 3, buttons: 1, clientX: 344, clientY: 410, timeStamp: 900 });
  env.flushRaf();
  assert.equal(ctrl.getState().isDragging, true);
  assert.deepEqual(ctrl.getState().displayPos, { x: 324, y: 390 });

  env.win.dispatchEvent({ type: 'pointermove', pointerId: 3, buttons: 0, clientX: 360, clientY: 420, timeStamp: 960 });
  assert.equal(ctrl.getState().isDragging, false);
  assert.equal(orb.classList.contains('is-dragging'), false);
  assert.deepEqual(ctrl.getState().userAnchor, { x: 324, y: 390 });
  assert.equal(persisted.length, 3);

  ctrl.destroy();
});

test('R7-11: morph-indicator-toolbar 收起态隐藏非激活子按钮焦点与可见性、合规 aria-expanded、防 Escape 双触发、toolbar 循环方向键导航与 -30000 阈值', () => {
  assert.equal(AGMorphIndicatorToolbar.MINIMIZED_SCREEN_COORD_THRESHOLD, -30000);

  const env = createMockDom({ width: 1280, height: 800, screenX: -11520, screenY: 0 });
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const groupToggleEvents = [];
  const ctrl = AGMorphIndicatorToolbar.createMorphIndicatorToolbarController({
    document: env.doc,
    lang: 'zh-CN',
    onGroupToggle: (groupId, isOpen) => groupToggleEvents.push({ groupId, isOpen })
  });
  const rootEl = ctrl.mount(container);

  assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');

  const ttftGroup = rootEl.querySelector('#ag-v2-mtb-group-ttft');
  const statsGroup = rootEl.querySelector('#ag-v2-mtb-group-stats');
  assert.equal(ttftGroup.hasAttribute('aria-expanded'), false);
  assert.equal(statsGroup.hasAttribute('aria-expanded'), false);

  const btnPrimary = rootEl.querySelector('#ag-v2-mtb-slot-ring-primary');
  const btnSecondary = rootEl.querySelector('#ag-v2-mtb-slot-ring-secondary');
  const btnTtft = rootEl.querySelector('#ag-v2-mtb-tool-ttft');
  const btnSpeed = rootEl.querySelector('#ag-v2-mtb-tool-tok-speed');
  const btnAccount = rootEl.querySelector('#ag-v2-mtb-tool-account-switch');
  const btnTtftClose = rootEl.querySelector('#ag-v2-mtb-close-ttft');
  const btnBars = rootEl.querySelector('#ag-v2-mtb-tool-stats-bars');
  const btnTrend = rootEl.querySelector('#ag-v2-mtb-tool-stats-trend');
  const btnDonut = rootEl.querySelector('#ag-v2-mtb-tool-stats-donut');
  const btnCli = rootEl.querySelector('#ag-v2-mtb-slot-cli');

  assert.equal(btnTtft.tabIndex, 0);
  assert.equal(btnTtft.style.visibility, 'visible');
  assert.equal(btnTtft.getAttribute('aria-expanded'), 'false');
  assert.equal(btnSpeed.tabIndex, -1);
  assert.equal(btnSpeed.style.visibility, 'hidden');
  assert.equal(btnSpeed.hasAttribute('aria-expanded'), false);
  assert.equal(btnAccount.tabIndex, -1);
  assert.equal(btnAccount.style.visibility, 'hidden');
  assert.equal(btnTtftClose.tabIndex, -1);
  assert.equal(btnTtftClose.style.visibility, 'hidden');

  assert.equal(btnBars.tabIndex, 0);
  assert.equal(btnBars.style.visibility, 'visible');
  assert.equal(btnBars.getAttribute('aria-expanded'), 'false');
  assert.equal(btnTrend.tabIndex, -1);
  assert.equal(btnTrend.style.visibility, 'hidden');
  assert.equal(btnDonut.tabIndex, -1);
  assert.equal(btnDonut.style.visibility, 'hidden');

  btnPrimary.focus();
  btnPrimary.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnSecondary);
  btnSecondary.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnTtft);
  btnTtft.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnBars);
  btnBars.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnCli);
  btnCli.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnPrimary);
  btnPrimary.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
  assert.equal(env.doc.activeElement, btnCli);
  btnCli.dispatchEvent({ type: 'keydown', key: 'Home', bubbles: true });
  assert.equal(env.doc.activeElement, btnPrimary);
  btnPrimary.dispatchEvent({ type: 'keydown', key: 'End', bubbles: true });
  assert.equal(env.doc.activeElement, btnCli);

  ctrl.openGroup('ttft-group');
  assert.equal(ttftGroup.hasAttribute('aria-expanded'), false);
  assert.equal(btnTtft.getAttribute('aria-expanded'), 'true');
  assert.equal(btnSpeed.tabIndex, 0);
  assert.equal(btnSpeed.style.visibility, 'visible');
  assert.equal(btnAccount.tabIndex, 0);
  assert.equal(btnAccount.style.visibility, 'visible');
  assert.equal(btnTtftClose.tabIndex, 0);
  assert.equal(btnTtftClose.style.visibility, 'visible');

  btnTtftClose.focus();
  btnTtftClose.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnTtft);
  btnTtft.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnSpeed);

  groupToggleEvents.length = 0;
  btnSpeed.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
  assert.equal(groupToggleEvents.length, 1);
  assert.deepEqual(groupToggleEvents[0], { groupId: 'ttft-group', isOpen: false });
  assert.equal(env.doc.activeElement, btnTtft);
  assert.equal(btnTtft.getAttribute('aria-expanded'), 'false');
  assert.equal(btnSpeed.tabIndex, -1);
  assert.equal(btnSpeed.style.visibility, 'hidden');

  AGMorphIndicatorToolbar.renderMorphToolbarUI(rootEl, { layoutMode: 'flat' });
  assert.equal(btnTtft.tabIndex, 0);
  assert.equal(btnTtft.style.visibility, 'visible');
  assert.equal(btnTtft.hasAttribute('aria-expanded'), false);
  assert.equal(btnSpeed.tabIndex, 0);
  assert.equal(btnSpeed.style.visibility, 'visible');
  assert.equal(btnAccount.tabIndex, 0);
  assert.equal(btnAccount.style.visibility, 'visible');

  AGMorphIndicatorToolbar.renderMorphToolbarUI(rootEl, { layoutMode: 'submenu' });
  assert.equal(btnTtft.getAttribute('aria-expanded'), 'false');
  assert.equal(btnSpeed.tabIndex, -1);
  assert.equal(btnSpeed.style.visibility, 'hidden');

  env.setScreenPos(-32000, -32000);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');

  ctrl.destroy();
});

test('R7-12A: right-pane-session triggerJump 序号与会话切换防串台，locateAndJumpToNativeMessage 异步中断不误高亮，scheduleMountAttempts 重入清理与成功后清空重试定时器', async () => {
  const env = createMockDom();
  const mount = env.doc.createElement('div');
  env.doc.body.appendChild(mount);

  const detailA = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: 'sess-alpha',
    sessionTitle: 'Alpha',
    latest: { model: 'Gemini 3.1 Pro', actual: 50000, serviceLimit: 512000 },
    calls: [
      { callId: 'a-1', cascadeId: 'sess-alpha', stepIndex: 10, timestamp: 1733300010000, model: 'Gemini 3.1 Pro', inputTokens: 20000, cacheReadTokens: 10000, hasInputCacheFields: true },
      { callId: 'a-2', cascadeId: 'sess-alpha', stepIndex: 12, timestamp: 1733300020000, model: 'Gemini 3.1 Pro', inputTokens: 30000, cacheReadTokens: 20000, hasInputCacheFields: true }
    ]
  });
  const detailB = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: 'sess-beta',
    sessionTitle: 'Beta',
    latest: { model: 'Gemini 3.1 Pro', actual: 80000, serviceLimit: 512000 },
    calls: [
      { callId: 'b-1', cascadeId: 'sess-beta', stepIndex: 20, timestamp: 1733300030000, model: 'Gemini 3.1 Pro', inputTokens: 50000, cacheReadTokens: 30000, hasInputCacheFields: true }
    ]
  });

  const resolvers = [];
  const onJumpToMessage = () => new Promise((resolve) => { resolvers.push(resolve); });

  AGRightPaneSession.renderRightPaneSessionCard(mount, detailA, {
    document: env.doc,
    lang: 'zh-CN',
    onJumpToMessage
  });

  const jumpBtn = mount.querySelector('[data-testid="ag-rp-jump-latest"]');
  const feedbackBox = mount.querySelector('.ag-rp-jump-feedback');
  jumpBtn.click();
  jumpBtn.click();
  assert.equal(resolvers.length, 2);

  resolvers[1]({ ok: true, stepIndex: 12 });
  await new Promise((r) => setImmediate(r));
  assert.equal(feedbackBox.hidden, false);
  assert.match(feedbackBox.textContent, /12/);

  resolvers[0]({ ok: false, reasonCode: 'message_not_in_dom' });
  await new Promise((r) => setImmediate(r));
  assert.match(feedbackBox.textContent, /12/);
  assert.equal(feedbackBox.className.includes('is-ok'), true);

  jumpBtn.click();
  assert.equal(resolvers.length, 3);

  AGRightPaneSession.renderRightPaneSessionCard(mount, detailB, {
    document: env.doc,
    lang: 'zh-CN',
    onJumpToMessage
  });
  assert.equal(feedbackBox.hidden, true);

  resolvers[2]({ ok: true, stepIndex: 12 });
  await new Promise((r) => setImmediate(r));
  assert.equal(feedbackBox.hidden, true);

  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', 'sess-alpha');
  const olderBtn = env.doc.createElement('button');
  olderBtn.setAttribute('data-testid', 'load-older-messages-button');
  convView.appendChild(olderBtn);
  const existingMsg = env.doc.createElement('div');
  existingMsg.setAttribute('data-testid', 'agent-response');
  existingMsg.__reactFiber$test = { memoizedProps: { stepIndex: 50, conversationId: 'sess-alpha' } };
  convView.appendChild(existingMsg);
  env.doc.body.appendChild(convView);

  let activeSess = 'sess-alpha';
  let olderClicks = 0;
  let scrolledOld = false;
  olderBtn.addEventListener('click', () => {
    olderClicks += 1;
    const loadedMsg = env.doc.createElement('div');
    loadedMsg.setAttribute('data-testid', 'agent-response');
    loadedMsg.__reactFiber$test = { memoizedProps: { stepIndex: 10, conversationId: 'sess-alpha' } };
    loadedMsg.scrollIntoView = () => { scrolledOld = true; };
    convView.appendChild(loadedMsg);
    activeSess = 'sess-beta';
  });

  const abortedJump = await AGRightPaneSession.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-alpha', stepIndex: 10 },
    {
      document: env.doc,
      activeSessionId: 'sess-alpha',
      getActiveSessionId: () => activeSess,
      loadOlderWaitMs: 15,
      maxLoadOlderAttempts: 3
    }
  );
  assert.equal(abortedJump.ok, false);
  assert.equal(abortedJump.aborted, true);
  assert.equal(olderClicks, 1);
  assert.equal(scrolledOld, false);
  assert.equal(env.doc.querySelector('.ag-rp-native-msg-flash'), null);

  const indicator = env.doc.createElement('button');
  indicator.setAttribute('data-testid', 'context-usage-indicator');
  env.doc.body.appendChild(indicator);

  const bridge = AGRightPaneSession.createNativeContextPopoverBridge({
    document: env.doc,
    enabled: true,
    lang: 'zh-CN'
  });

  for (let i = 0; i < 5; i += 1) {
    indicator.click();
  }
  assert.equal(bridge.getPendingTimerCount(), 3);

  const panel = env.doc.createElement('div');
  panel.setAttribute('data-testid', 'context-usage-panel');
  env.doc.body.appendChild(panel);

  await new Promise((r) => setTimeout(r, 60));
  assert.ok(panel.querySelector('[data-testid="ag-context-meter-native-popover-entry"]'));
  assert.equal(bridge.getPendingTimerCount(), 0);

  bridge.dispose();
  AGRightPaneSession.clearNativeMessageHighlight();
});

test('R7-12B: aux-quick-switch 引入 splitAutoCollapsed 与 24px 宽度滞回死区消除假高亮与临界拖拽乒乓抖动', () => {
  assert.equal(AGAuxQuickSwitch.SPLIT_HYSTERESIS_PX, 24);

  const env = createMockDom();
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const layoutChanges = [];
  const appliedModes = [];
  const ctrl = AGAuxQuickSwitch.createAuxQuickSwitchController({
    document: env.doc,
    window: env.win,
    initialLayoutMode: 'split',
    initialMode: 'both',
    availableWidth: 800,
    minSplitWidth: 620,
    lang: 'zh-CN',
    onLayoutModeChange: (mode, meta) => layoutChanges.push({ mode, meta }),
    onApplyAuxViewTab: (mode, meta) => appliedModes.push({ mode, meta })
  });
  const bar = ctrl.mount(container);

  const btnTab = bar.querySelector('#ag-aux-qs-mode-tab');
  const btnSplit = bar.querySelector('#ag-aux-qs-mode-split');
  const btnSwap = bar.querySelector('#ag-aux-qs-swap');

  assert.equal(btnSplit.disabled, false);
  assert.equal(btnSplit.getAttribute('aria-selected'), 'true');
  assert.equal(btnSplit.classList.contains('active'), true);
  assert.equal(btnSwap.hidden, false);

  ctrl.sync({ availableWidth: 619 });
  assert.equal(ctrl.getState().mode, 'plugin');
  assert.equal(ctrl.getState().splitAutoCollapsed, true);
  assert.equal(bar.getAttribute('data-aux-split-collapsed'), 'true');
  assert.equal(bar.getAttribute('data-aux-layout-mode'), 'tab');
  assert.equal(btnSplit.disabled, true);
  assert.equal(btnSplit.getAttribute('aria-selected'), 'false');
  assert.equal(btnSplit.classList.contains('active'), false);
  assert.equal(btnTab.getAttribute('aria-selected'), 'true');
  assert.equal(btnTab.classList.contains('active'), true);
  assert.equal(btnSwap.hidden, true);
  assert.equal(layoutChanges.length, 1);
  assert.equal(layoutChanges[0].mode, 'tab');
  assert.equal(layoutChanges[0].meta.autoCollapsed, true);

  for (const w of [620, 628, 636, 643, 622, 643]) {
    ctrl.sync({ availableWidth: w });
    assert.equal(ctrl.getState().mode, 'plugin');
    assert.equal(ctrl.getState().splitAutoCollapsed, true);
    assert.equal(btnSplit.getAttribute('aria-selected'), 'false');
    assert.equal(btnSwap.hidden, true);
  }
  assert.equal(layoutChanges.length, 1);
  assert.equal(appliedModes.length, 1);

  ctrl.sync({ availableWidth: 644 });
  assert.equal(ctrl.getState().mode, 'both');
  assert.equal(ctrl.getState().splitAutoCollapsed, false);
  assert.equal(bar.getAttribute('data-aux-split-collapsed'), 'false');
  assert.equal(bar.getAttribute('data-aux-layout-mode'), 'split');
  assert.equal(btnSplit.disabled, false);
  assert.equal(btnSplit.getAttribute('aria-selected'), 'true');
  assert.equal(btnSplit.classList.contains('active'), true);
  assert.equal(btnSwap.hidden, false);
  assert.equal(layoutChanges.length, 2);
  assert.equal(layoutChanges[1].mode, 'split');
  assert.equal(layoutChanges[1].meta.autoRestored, true);

  for (const w of [640, 630, 620]) {
    ctrl.sync({ availableWidth: w });
    assert.equal(ctrl.getState().mode, 'both');
    assert.equal(ctrl.getState().splitAutoCollapsed, false);
  }
  assert.equal(layoutChanges.length, 2);

  ctrl.sync({ availableWidth: 600 });
  assert.equal(ctrl.getState().splitAutoCollapsed, true);
  btnTab.click();
  assert.equal(ctrl.getState().splitAutoCollapsed, false);
  assert.equal(ctrl.getState().layoutMode, 'tab');

  ctrl.sync({ availableWidth: 720 });
  assert.equal(ctrl.getState().mode, 'plugin');
  assert.equal(ctrl.getState().layoutMode, 'tab');
  assert.equal(btnSplit.getAttribute('aria-selected'), 'false');

  ctrl.destroy();
});
