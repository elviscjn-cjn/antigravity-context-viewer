'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav'));

const LEFT_UUID = '11111111-1111-4111-8111-111111111111';
const RIGHT_UUID = '22222222-2222-4222-8222-222222222222';

function splitSelectorGroups(selector) {
  return String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function matchesSingleCompound(el, rawToken) {
  if (!el || el.nodeType !== 1) return false;
  let rest = String(rawToken || '').trim();
  if (!rest) return false;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !String(el.className || '').split(/\s+/).includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = rest.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
      if (!m) return false;
      const attrVal = el.getAttribute(m[1]);
      if (m[2] !== undefined) {
        if (attrVal !== m[2]) return false;
      } else if (attrVal === null) {
        return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const group of splitSelectorGroups(selector)) {
    const parts = group.split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    if (!matchesSingleCompound(el, parts[parts.length - 1])) continue;
    if (parts.length === 1) return true;
    let cur = el.parentNode;
    let idx = parts.length - 2;
    while (cur && idx >= 0) {
      if (matchesSingleCompound(cur, parts[idx])) idx -= 1;
      cur = cur.parentNode;
    }
    if (idx < 0) return true;
  }
  return false;
}

function createNavHarness(options = {}) {
  let nowMs = 20000;
  let rafId = 1;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  class MockEl {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.id = '';
      this.className = '';
      this.hidden = false;
      this._textContent = '';
      this.innerHTML = '';
      this.value = '';
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      };
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = rect || { left: 0, top: 100, right: 600, bottom: 200, width: 600, height: 100 };
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return [this._textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join('');
    }
    set textContent(v) {
      this._textContent = String(v == null ? '' : v);
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'id' && this.id) return this.id;
      if (key === 'class' && this.className) return this.className;
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }
    hasAttribute(k) {
      return this.getAttribute(k) !== null;
    }
    removeAttribute(k) {
      const key = String(k);
      this.attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(selector) {
      return matchesSelector(this, selector);
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: new MockEl('HTML', { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 }),
    head: new MockEl('HEAD'),
    body: new MockEl('BODY', { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 }),
    createElement(tag) {
      return new MockEl(tag);
    },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children || []) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.head) || walk(this.body);
    },
    querySelectorAll(selector) {
      return this.body.querySelectorAll(selector);
    },
    querySelector(selector) {
      return this.body.querySelector(selector);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  doc.activeElement = doc.body;
  doc.documentElement.clientWidth = 1280;
  doc.documentElement.clientHeight = 800;

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      pathname: options.pathname || `/c/${LEFT_UUID}+${RIGHT_UUID}`,
      search: options.search || '',
      hash: ''
    },
    getComputedStyle() {
      return { display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };
  doc.defaultView = win;

  const requestAnimationFrame = (cb) => {
    const id = rafId++;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  return { MockEl, doc, win, now: () => nowMs, requestAnimationFrame, cancelAnimationFrame };
}

function createTraceHarness(options = {}) {
  let rafId = 1;
  const rafQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const metricReads = {
    wfGanttClientWidth: 0,
    wfTreeClientWidth: 0,
    wfTipOffsetWidth: 0,
    tlTipOffsetWidth: 0,
    fgDrawCount: 0,
    wfDrawCount: 0,
    fgRubberRectCalls: 0,
    wfSetTransformCalls: []
  };

  function makeCanvasCtx(isWf) {
    return {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      setTransform(a, b, c, d, e, f) {
        if (isWf) metricReads.wfSetTransformCalls.push([a, b, c, d, e, f]);
      },
      translate() {},
      clearRect() {
        if (isWf) metricReads.wfDrawCount += 1;
        else metricReads.fgDrawCount += 1;
      },
      drawImage() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      bezierCurveTo() {},
      arc() {},
      rect() {},
      roundRect() {
        if (!isWf) metricReads.fgRubberRectCalls += 1;
      },
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      setLineDash() {},
      fillText() {},
      measureText(txt) { return { width: String(txt || '').length * 6 }; }
    };
  }

  function createEl(doc, tag) {
    const tagUpper = String(tag || 'DIV').toUpperCase();
    const el = {
      tagName: tagUpper,
      ownerDocument: doc,
      nodeType: 1,
      children: [],
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        toggle(c, force) {
          if (force === undefined) return this._s.has(c) ? (this._s.delete(c), false) : (this._s.add(c), true);
          if (force) this._s.add(c); else this._s.delete(c);
          return Boolean(force);
        },
        contains(c) { return this._s.has(c); }
      },
      _attrs: new Map(),
      _listeners: new Map(),
      textContent: '',
      title: '',
      className: '',
      hidden: false,
      disabled: false,
      isConnected: true,
      scrollTop: 0,
      scrollHeight: 0,
      _clientHeight: 360,
      _clientWidth: 640,
      _offsetWidth: 240,
      _offsetHeight: 44,
      width: 0,
      height: 0,
      parentNode: null,
      get clientWidth() {
        if (this.className === 'om-tl-wf-gantt-col') metricReads.wfGanttClientWidth += 1;
        if (this.className === 'om-tl-wf-tree-col') metricReads.wfTreeClientWidth += 1;
        return this._clientWidth;
      },
      set clientWidth(v) { this._clientWidth = v; },
      get clientHeight() { return this._clientHeight; },
      set clientHeight(v) { this._clientHeight = v; },
      get offsetWidth() {
        if (this.className === 'om-tl-wf-tooltip') metricReads.wfTipOffsetWidth += 1;
        if (this.className === 'om-tl-hover-tip') metricReads.tlTipOffsetWidth += 1;
        return this._offsetWidth;
      },
      set offsetWidth(v) { this._offsetWidth = v; },
      get offsetHeight() { return this._offsetHeight; },
      set offsetHeight(v) { this._offsetHeight = v; },
      setAttribute(k, v) { this._attrs.set(k, String(v)); },
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
      removeAttribute(k) { this._attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const kid of child.children) this.appendChild(kid);
          child.children = [];
          return child;
        }
        this.children.push(child);
        child.parentNode = this;
        return child;
      },
      append(...kids) { for (const k of kids) this.appendChild(k); },
      replaceChildren(...kids) { this.children = []; for (const k of kids) this.appendChild(k); },
      remove() {},
      addEventListener(type, cb) {
        const arr = this._listeners.get(type) || [];
        arr.push(cb);
        this._listeners.set(type, arr);
      },
      removeEventListener(type, cb) {
        const arr = this._listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(cb);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatch(type, ev = {}) {
        for (const cb of (this._listeners.get(type) || []).slice()) {
          cb({ type, target: this, preventDefault() {}, stopPropagation() {}, ...ev });
        }
      },
      getBoundingClientRect() {
        const defaultH = this.className === 'om-tl-main-canvas' ? 232 : (this._clientHeight || 232);
        const h = parseFloat(this.style.height) || defaultH;
        const w = this._clientWidth || 640;
        return { left: 0, top: 0, width: w, height: h };
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getRootNode() { return doc; },
      cloneNode() { return createEl(doc, tagUpper); }
    };
    if (tagUpper === 'CANVAS') {
      let cachedCtx = null;
      el.getContext = () => {
        if (!cachedCtx) {
          cachedCtx = makeCanvasCtx(el.className === 'om-tl-wf-canvas');
        }
        return cachedCtx;
      };
    }
    return el;
  }

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    createElement: (tag) => createEl(doc, tag),
    createElementNS: (_ns, tag) => createEl(doc, tag),
    createDocumentFragment: () => {
      const f = createEl(doc, 'fragment');
      f.nodeType = 11;
      return f;
    },
    getElementById: () => null,
    querySelector: () => null,
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    addEventListener(type, cb) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(cb);
    },
    removeEventListener(type, cb) {
      docListeners.get(type)?.delete(cb);
    }
  };
  doc.head = createEl(doc, 'head');
  doc.body = createEl(doc, 'body');

  const win = {
    devicePixelRatio: options.dpr || 2,
    performance: { now: () => 1000 },
    requestAnimationFrame(cb) {
      const id = rafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(type, cb) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(cb);
    },
    removeEventListener(type, cb) {
      winListeners.get(type)?.delete(cb);
    },
    dispatch(type, ev = {}) {
      for (const cb of Array.from(winListeners.get(type) || [])) {
        cb({ type, preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
  };
  doc.defaultView = win;

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    document: doc,
    window: win,
    performance: win.performance
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  vm.runInContext(src, sandbox);

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(1016);
    return entries.length;
  }

  function walk(root, visit) {
    for (const ch of root.children || []) {
      if (!ch || ch.nodeType === 3) continue;
      visit(ch);
      walk(ch, visit);
    }
  }

  function findOne(root, pred) {
    let hit = null;
    walk(root, (el) => { if (!hit && pred(el)) hit = el; });
    return hit;
  }

  return {
    doc,
    win,
    sandbox,
    winListeners,
    rafQueue,
    metricReads,
    flushRaf,
    findOne
  };
}

function buildTraceNodes(count) {
  const baseMs = 1700000000000;
  const nodes = [];
  for (let i = 0; i < count; i += 1) {
    const turn = Math.floor(i / 40) + 1;
    const startMs = baseMs + i * 100;
    nodes.push({
      id: `ev-${i}`,
      lane: i % 3 === 0 ? 'model' : 'tool',
      category: i % 3 === 0 ? 'assistant' : 'tool',
      label: `step_${i}`,
      startMs,
      endMs: startMs + 80,
      durationSec: 0.08,
      tokens: 120,
      inputTokens: 100,
      outputTokens: 20,
      status: 'ok',
      turnIndex: turn,
      stepIndex: i + 1,
      agentRole: 'main'
    });
  }
  return {
    executionTrace: {
      totalSpanSec: Math.max(10, count * 0.1),
      nodes
    },
    contextChangeEvents: []
  };
}

test('双栏路由无 ?focused= 参数时 resolveActiveSession 优先识别 DOM 焦点分栏并支持槽位映射与回退左栏', () => {
  const env = createNavHarness({
    pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`,
    search: ''
  });

  const leftConv = new env.MockEl('DIV', { left: 0, top: 0, right: 640, bottom: 800, width: 640, height: 800 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-cascade-id', LEFT_UUID);

  const rightConv = new env.MockEl('DIV', { left: 640, top: 0, right: 1280, bottom: 800, width: 640, height: 800 });
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-cascade-id', RIGHT_UUID);
  rightConv.setAttribute('data-focused', 'true');

  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightConv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();

  assert.equal(ctrl.getCurrentSession().cascadeId, RIGHT_UUID);

  rightConv.removeAttribute('data-focused');
  const rightInput = new env.MockEl('TEXTAREA');
  rightConv.appendChild(rightInput);
  env.doc.activeElement = rightInput;
  assert.equal(ctrl.getCurrentSession().cascadeId, RIGHT_UUID);

  env.doc.activeElement = env.doc.body;
  assert.equal(ctrl.getCurrentSession().cascadeId, LEFT_UUID);

  leftConv.removeAttribute('data-cascade-id');
  rightConv.removeAttribute('data-cascade-id');
  rightConv.setAttribute('data-focused', 'true');
  assert.equal(ctrl.getCurrentSession().cascadeId, RIGHT_UUID);

  rightConv.removeAttribute('data-focused');
  leftConv.setAttribute('data-focused', 'true');
  assert.equal(ctrl.getCurrentSession().cascadeId, LEFT_UUID);

  env.win.location.search = `?focused=${RIGHT_UUID}`;
  assert.equal(ctrl.getCurrentSession().cascadeId, RIGHT_UUID);

  ctrl.dispose();
});

test('双栏快捷键加书签严格过滤 mountedStars 归属，杜绝左栏消息错绑进右栏书签', () => {
  const env = createNavHarness({
    pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`,
    search: ''
  });

  const leftConv = new env.MockEl('DIV', { left: 0, top: 0, right: 640, bottom: 800, width: 640, height: 800 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-cascade-id', LEFT_UUID);
  const leftMsg = new env.MockEl('DIV', { left: 20, top: 340, right: 600, bottom: 390, width: 580, height: 50 });
  leftMsg.setAttribute('data-testid', 'user-message');
  leftMsg.setAttribute('data-ag-step-index', '1');
  leftMsg.textContent = '左栏居中提问消息';
  leftConv.appendChild(leftMsg);

  const rightConv = new env.MockEl('DIV', { left: 640, top: 0, right: 1280, bottom: 800, width: 640, height: 800 });
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-cascade-id', RIGHT_UUID);
  rightConv.setAttribute('data-focused', 'true');
  const rightMsg = new env.MockEl('DIV', { left: 660, top: 50, right: 1240, bottom: 100, width: 580, height: 50 });
  rightMsg.setAttribute('data-testid', 'user-message');
  rightMsg.setAttribute('data-ag-step-index', '7');
  rightMsg.textContent = '右栏实际目标消息';
  rightConv.appendChild(rightMsg);

  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightConv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const resRight = ctrl.toggleBookmarkAt({});
  assert.equal(resRight.ok, true);
  assert.equal(resRight.bookmark.cascadeId, RIGHT_UUID);
  assert.equal(resRight.bookmark.stepIndex, 7);
  assert.equal(resRight.bookmark.preview, '右栏实际目标消息');
  assert.equal(ctrl.getBookmarks(LEFT_UUID).length, 0);

  rightConv.removeChild(rightMsg);
  const resNoRightStars = ctrl.toggleBookmarkAt({});
  assert.equal(resNoRightStars.ok, false);
  assert.equal(resNoRightStars.error, 'MISSING_MESSAGE_POSITION');
  assert.equal(ctrl.getBookmarks(RIGHT_UUID).length, 1);

  ctrl.dispose();
});

test('无 data-cascade-id 的槽位式双栏中右栏快捷键加书签仍严格隔离左栏星标', () => {
  const env = createNavHarness({
    pathname: `/c/${LEFT_UUID}+${RIGHT_UUID}`,
    search: ''
  });

  const leftConv = new env.MockEl('DIV', { left: 0, top: 0, right: 640, bottom: 800, width: 640, height: 800 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  const leftMsg = new env.MockEl('DIV', { left: 20, top: 350, right: 600, bottom: 390, width: 580, height: 40 });
  leftMsg.setAttribute('data-testid', 'user-message');
  leftMsg.setAttribute('data-ag-step-index', '2');
  leftMsg.textContent = '左栏槽位消息';
  leftConv.appendChild(leftMsg);

  const rightConv = new env.MockEl('DIV', { left: 640, top: 0, right: 1280, bottom: 800, width: 640, height: 800 });
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-focused', 'true');
  const rightMsg = new env.MockEl('DIV', { left: 660, top: 20, right: 1240, bottom: 60, width: 580, height: 40 });
  rightMsg.setAttribute('data-testid', 'user-message');
  rightMsg.setAttribute('data-ag-step-index', '9');
  rightMsg.textContent = '右栏槽位消息';
  rightConv.appendChild(rightMsg);

  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightConv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: cmdkMod.createMemoryStorage(),
    now: env.now,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const res = ctrl.toggleBookmarkAt({});
  assert.equal(res.ok, true);
  assert.equal(res.bookmark.cascadeId, RIGHT_UUID);
  assert.equal(res.bookmark.stepIndex, 9);
  assert.equal(res.bookmark.preview, '右栏槽位消息');

  ctrl.dispose();
});

test('execution-trace 闲置零 window 拖拽监听，框选按需挂载并在 blur 与 lostpointercapture 立即解绑擦除残留选框', () => {
  const h = createTraceHarness({ dpr: 2 });
  const container = h.doc.createElement('div');
  h.doc.body.appendChild(container);
  const handle = h.sandbox.renderExecutionTraceInto(container, buildTraceNodes(8), { lang: 'zh-CN', active: true });

  const listenerCount = (type) => (h.winListeners.get(type)?.size || 0);
  assert.equal(listenerCount('pointermove'), 0);
  assert.equal(listenerCount('pointerup'), 0);
  assert.equal(listenerCount('pointercancel'), 0);
  assert.equal(listenerCount('blur'), 0);

  const fgCanvas = h.findOne(container, (el) => el.getAttribute('data-om-tl-canvas') === 'true');
  assert.ok(fgCanvas);

  fgCanvas.dispatch('pointerdown', { button: 0, pointerId: 11, clientX: 60, clientY: 90 });
  assert.equal(listenerCount('pointermove'), 1);
  assert.equal(listenerCount('pointerup'), 1);
  assert.equal(listenerCount('pointercancel'), 1);
  assert.equal(listenerCount('blur'), 1);

  h.win.dispatch('pointermove', { pointerId: 11, clientX: 260, clientY: 160 });
  h.flushRaf();
  const drawsBeforeBlur = h.metricReads.fgDrawCount;

  h.win.dispatch('blur', {});
  assert.equal(listenerCount('pointermove'), 0);
  assert.equal(listenerCount('pointerup'), 0);
  assert.equal(listenerCount('pointercancel'), 0);
  assert.equal(listenerCount('blur'), 0);
  assert.equal(fgCanvas.getAttribute('data-snap-active'), 'false');
  assert.ok(h.metricReads.fgDrawCount > drawsBeforeBlur);

  fgCanvas.dispatch('pointerdown', { button: 0, pointerId: 12, clientX: 60, clientY: 90 });
  h.win.dispatch('pointermove', { pointerId: 12, clientX: 280, clientY: 180 });
  h.flushRaf();
  const drawsBeforeLost = h.metricReads.fgDrawCount;
  fgCanvas.dispatch('lostpointercapture', { pointerId: 12 });
  assert.equal(listenerCount('pointermove'), 0);
  assert.equal(listenerCount('pointerup'), 0);
  assert.equal(listenerCount('blur'), 0);
  assert.ok(h.metricReads.fgDrawCount > drawsBeforeLost);

  fgCanvas.dispatch('pointerdown', { button: 0, pointerId: 13, clientX: 5, clientY: 60 });
  h.win.dispatch('pointermove', { pointerId: 13, clientX: 635, clientY: 228 });
  h.win.dispatch('pointerup', { pointerId: 13, clientX: 635, clientY: 228 });
  assert.equal(listenerCount('pointermove'), 0);
  assert.equal(listenerCount('pointerup'), 0);
  assert.equal(listenerCount('blur'), 0);
  assert.ok(handle.getState().sel2DCount > 0);

  handle.cleanup();
});

test('wfCanvas 与 fgCanvas 悬停移动经单帧 rAF 合并并缓存容器与 tooltip 宽度', () => {
  const h = createTraceHarness({ dpr: 2 });
  const container = h.doc.createElement('div');
  h.doc.body.appendChild(container);
  const handle = h.sandbox.renderExecutionTraceInto(container, buildTraceNodes(12), { lang: 'zh-CN', active: true });

  const fgCanvas = h.findOne(container, (el) => el.getAttribute('data-om-tl-canvas') === 'true');
  const wfCanvas = h.findOne(container, (el) => el.getAttribute('data-om-tl-waterfall-canvas') === 'true');
  assert.ok(fgCanvas && wfCanvas);

  const initialWfDraws = h.metricReads.wfDrawCount;
  const initialGanttReads = h.metricReads.wfGanttClientWidth;
  for (let i = 0; i < 20; i += 1) {
    wfCanvas.dispatch('pointermove', { clientX: 120 + i, clientY: 26 * (i % 6) + 10 });
  }
  assert.equal(h.metricReads.wfDrawCount, initialWfDraws);
  assert.equal(h.metricReads.wfGanttClientWidth, initialGanttReads);

  h.flushRaf();
  assert.equal(h.metricReads.wfDrawCount, initialWfDraws + 1);
  assert.equal(h.metricReads.wfGanttClientWidth, initialGanttReads);
  const tipReadsAfterFirst = h.metricReads.wfTipOffsetWidth;
  assert.ok(tipReadsAfterFirst <= 1);

  for (let i = 0; i < 15; i += 1) {
    wfCanvas.dispatch('pointermove', { clientX: 150 + i, clientY: 26 * 2 + 12 });
  }
  h.flushRaf();
  assert.equal(h.metricReads.wfTipOffsetWidth, tipReadsAfterFirst);
  assert.equal(h.metricReads.wfGanttClientWidth, initialGanttReads);

  const fgDrawsBefore = h.metricReads.fgDrawCount;
  for (let i = 0; i < 20; i += 1) {
    fgCanvas.dispatch('pointermove', { clientX: 40 + i * 10, clientY: 96 });
  }
  assert.equal(h.metricReads.fgDrawCount, fgDrawsBefore);
  h.flushRaf();
  const tlTipReadsFirst = h.metricReads.tlTipOffsetWidth;
  assert.ok(tlTipReadsFirst <= 1);

  for (let i = 0; i < 10; i += 1) {
    fgCanvas.dispatch('pointermove', { clientX: 60 + i * 5, clientY: 96 });
  }
  h.flushRaf();
  assert.equal(h.metricReads.tlTipOffsetWidth, tlTipReadsFirst);

  handle.cleanup();
});

test('onWinKeyDown 排除 isContentEditable 宿主聊天框并守卫 IME 组合态 Escape', () => {
  const h = createTraceHarness({ dpr: 1 });
  const container = h.doc.createElement('div');
  h.doc.body.appendChild(container);
  const handle = h.sandbox.renderExecutionTraceInto(container, buildTraceNodes(6), { lang: 'zh-CN', active: true });

  const drawerToggle = h.findOne(container, (el) => el.getAttribute('data-om-tl-drawer-toggle') === 'true');
  drawerToggle.dispatch('click');
  assert.equal(handle.getState().drawerOpen, true);

  h.win.dispatch('keydown', { key: 'Escape', target: { tagName: 'DIV', isContentEditable: true } });
  assert.equal(handle.getState().drawerOpen, true);

  h.win.dispatch('keydown', {
    key: 'Escape',
    target: {
      tagName: 'SPAN',
      isContentEditable: false,
      getAttribute: () => null,
      closest: (sel) => (String(sel).includes('contenteditable') ? { tagName: 'DIV' } : null)
    }
  });
  assert.equal(handle.getState().drawerOpen, true);

  h.win.dispatch('keydown', { key: 'Escape', isComposing: true, target: { tagName: 'DIV' } });
  assert.equal(handle.getState().drawerOpen, true);

  h.win.dispatch('keydown', { key: 'Escape', keyCode: 229, target: { tagName: 'DIV' } });
  assert.equal(handle.getState().drawerOpen, true);

  h.win.dispatch('keydown', { key: 'Escape', target: { tagName: 'DIV' } });
  assert.equal(handle.getState().drawerOpen, false);

  handle.cleanup();
});

test('2000+ 行超长会话瀑布图 wfCanvas 物理高度绝不超 16384px 限制，滚动虚拟化与悬停点击 1:1 精准命中', () => {
  const h = createTraceHarness({ dpr: 2 });
  const container = h.doc.createElement('div');
  h.doc.body.appendChild(container);
  const data = buildTraceNodes(2200);
  const handle = h.sandbox.renderExecutionTraceInto(container, data, { lang: 'zh-CN', active: true });

  const wfScroll = h.findOne(container, (el) => el.getAttribute('data-om-tl-wf-scroll') === 'true');
  const wfGanttCol = h.findOne(container, (el) => el.className === 'om-tl-wf-gantt-col');
  const wfCanvas = h.findOne(container, (el) => el.getAttribute('data-om-tl-waterfall-canvas') === 'true');
  const wfTreeCol = h.findOne(container, (el) => el.getAttribute('data-om-tl-wf-tree') === 'true');
  const wfTooltip = h.findOne(container, (el) => el.getAttribute('data-om-tl-wf-tooltip') === 'true');
  assert.ok(wfScroll && wfGanttCol && wfCanvas && wfTreeCol && wfTooltip);

  const totalRows = handle.getState().waterfallRowCount;
  assert.ok(totalRows > 2200);
  assert.equal(wfCanvas.getAttribute('data-wf-virtualized'), 'true');
  assert.ok(wfCanvas.height > 0 && wfCanvas.height <= 16384);
  assert.equal(wfGanttCol.style.height, `${totalRows * 26}px`);

  const targetRowIdx = 1605;
  const targetRowEl = wfTreeCol.children[targetRowIdx];
  const expectedEventId = targetRowEl.getAttribute('data-om-tl-wf-ev');
  assert.ok(expectedEventId);

  wfScroll.scrollTop = 1600 * 26;
  wfScroll.dispatch('scroll');
  h.flushRaf();

  const winStart = Number(wfCanvas.getAttribute('data-wf-win-start'));
  const winEnd = Number(wfCanvas.getAttribute('data-wf-win-end'));
  assert.ok(winStart <= targetRowIdx && targetRowIdx < winEnd);
  assert.ok(wfCanvas.height > 0 && wfCanvas.height <= 16384);
  assert.equal(wfCanvas.style.transform, `translate3d(0, ${winStart * 26}px, 0)`);

  const localYForTarget = (targetRowIdx - winStart) * 26 + 13;
  wfCanvas.dispatch('pointermove', { clientX: 80, clientY: localYForTarget });
  h.flushRaf();
  assert.equal(wfTooltip.hidden, false);

  wfCanvas.dispatch('click', { clientX: 80, clientY: localYForTarget });
  assert.equal(handle.getState().selectedEventId, expectedEventId);

  handle.cleanup();
});

test('构建裁剪标记与合规红线完整保留', () => {
  const traceSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  const navSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  assert.ok(traceSrc.includes('// @ag-ide-exclude-start:desktop-fullpage-timeline'));
  assert.ok(traceSrc.includes('// @ag-ide-exclude-end:desktop-fullpage-timeline'));
  assert.equal(/Pro\s+Max/i.test(traceSrc), false);
  assert.equal(/Pro\s+Max/i.test(navSrc), false);
});
