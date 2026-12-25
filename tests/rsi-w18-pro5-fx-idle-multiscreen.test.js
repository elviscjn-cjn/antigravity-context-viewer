'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const typingFxMod = require('../src/renderer/typing-prediction-fx.js');

function createMockCanvas2d() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return {
    canvas: { style: {} },
    save: noop,
    restore: noop,
    clearRect: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    rect: noop,
    ellipse: noop,
    clip: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0
  };
}

function createMockEnv(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = [];
  const resizeObservers = [];
  const stats = {
    rafScheduled: 0,
    timerScheduled: 0,
    timerCleared: 0,
    mutationObserversCreated: 0,
    mutationObserversActive: 0,
    resizeObserversCreated: 0,
    resizeObserversActive: 0
  };

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...names) {
        for (const n of names) {
          if (n) set.add(String(n));
        }
        el._className = Array.from(set).join(' ');
      },
      remove(...names) {
        for (const n of names) set.delete(String(n));
        el._className = Array.from(set).join(' ');
      },
      toggle(name, force) {
        const key = String(name);
        if (force === true) { set.add(key); el._className = Array.from(set).join(' '); return true; }
        if (force === false) { set.delete(key); el._className = Array.from(set).join(' '); return false; }
        if (set.has(key)) { set.delete(key); el._className = Array.from(set).join(' '); return false; }
        set.add(key);
        el._className = Array.from(set).join(' ');
        return true;
      },
      contains(name) { return set.has(String(name)); }
    };
  }

  function makeStyle() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) { props.set(String(k), String(v)); this[k] = String(v); },
      getPropertyValue(k) { return props.has(String(k)) ? props.get(String(k)) : (this[k] || ''); },
      removeProperty(k) { props.delete(String(k)); delete this[k]; }
    }, {
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') props.set(prop, String(value ?? ''));
        return true;
      }
    });
  }

  function matchesSimple(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    const raw = String(selector || '').trim();
    if (!raw) return false;
    if (raw.includes(',')) return raw.split(',').some((s) => matchesSimple(el, s));
    let rest = raw;
    const attrMatches = [];
    rest = rest.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_, k, v) => {
      attrMatches.push([k.trim(), v]);
      return '';
    });
    const idMatches = [];
    rest = rest.replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => {
      idMatches.push(id);
      return '';
    });
    const classMatches = [];
    rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
      classMatches.push(cls);
      return '';
    });
    const tag = rest.trim().toUpperCase();
    if (tag && tag !== '*' && el.tagName !== tag) return false;
    for (const id of idMatches) {
      if (el.id !== id) return false;
    }
    for (const cls of classMatches) {
      if (!el.classList.contains(cls)) return false;
    }
    for (const [k, v] of attrMatches) {
      const actual = el.getAttribute(k);
      if (v === undefined) {
        if (actual === null) return false;
      } else if (actual !== v) {
        return false;
      }
    }
    return true;
  }

  function notifyChildList(parentEl, addedNodes, removedNodes) {
    for (const mo of mutationObservers) {
      if (!mo.active) continue;
      for (const target of mo.targets) {
        if (target === parentEl || (target.contains && target.contains(parentEl))) {
          mo.callback([{ type: 'childList', target: parentEl, addedNodes, removedNodes }]);
          break;
        }
      }
    }
  }

  function updateConnected(node, connected) {
    node.isConnected = connected;
    if (Array.isArray(node.childNodes)) {
      for (const ch of node.childNodes) updateConnected(ch, connected);
    }
  }

  function createElement(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: null,
      parentElement: null,
      parentNode: null,
      childNodes: [],
      get children() { return this.childNodes.filter((n) => n.nodeType === 1); },
      get childElementCount() { return this.children.length; },
      isConnected: false,
      hidden: false,
      disabled: false,
      value: '',
      scrollTop: 0,
      scrollLeft: 0,
      clientWidth: 640,
      clientHeight: 48,
      width: 640,
      height: 120,
      _id: '',
      _className: '',
      _textContent: '',
      _rect: { left: 100, top: 200, width: 640, height: 48, right: 740, bottom: 248 },
      style: makeStyle(),
      _listeners: listeners,
      get id() { return this._id; },
      set id(v) { this._id = String(v || ''); attrs.set('id', this._id); },
      get className() { return this._className; },
      set className(v) {
        this._className = String(v || '');
        const parts = this._className.split(/\s+/).filter(Boolean);
        this.classList = makeClassList(this);
        for (const p of parts) this.classList.add(p);
      },
      get textContent() {
        if (this.childNodes.length === 0) return this._textContent;
        return this.childNodes.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
      },
      set textContent(v) {
        this._textContent = String(v ?? '');
        this.childNodes = [];
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') this._id = val;
        if (key === 'class') this.className = val;
      },
      getAttribute(k) {
        const key = String(k);
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== this && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        child.parentElement = this;
        child.parentNode = this;
        child.ownerDocument = this.ownerDocument;
        this.childNodes.push(child);
        updateConnected(child, this.isConnected);
        notifyChildList(this, [child], []);
        return child;
      },
      removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) {
          this.childNodes.splice(idx, 1);
          child.parentElement = null;
          child.parentNode = null;
          updateConnected(child, false);
          notifyChildList(this, [], [child]);
        }
        return child;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      },
      contains(target) {
        if (!target) return false;
        if (target === this) return true;
        let cur = target.parentNode;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      matches(sel) {
        return matchesSimple(this, sel);
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (matchesSimple(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const visit = (node) => {
          for (const ch of node.childNodes || []) {
            if (ch.nodeType === 1) {
              if (matchesSimple(ch, sel)) out.push(ch);
              visit(ch);
            }
          }
        };
        visit(this);
        return out;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { ...this._rect };
      },
      getClientRects() {
        return [{ ...this._rect }];
      },
      getContext(kind) {
        if (kind === '2d') {
          if (!this._ctx2d) this._ctx2d = createMockCanvas2d();
          return this._ctx2d;
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const eventObj = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
        const set = listeners.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(eventObj);
        }
      }
    };
    el.classList = makeClassList(el);
    return el;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      const el = createElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(val) {
      return {
        nodeType: 3,
        nodeValue: String(val ?? ''),
        parentElement: null,
        parentNode: null,
        ownerDocument: doc,
        isConnected: false,
        get textContent() { return this.nodeValue; },
        set textContent(v) { this.nodeValue = String(v ?? ''); }
      };
    },
    getElementById(id) {
      return doc.documentElement.querySelector('#' + id);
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
      const eventObj = { target: doc, preventDefault() {}, stopPropagation() {}, ...ev };
      const set = docListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
    }
  };

  doc.documentElement = doc.createElement('html');
  doc.documentElement.isConnected = true;
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) {
      stats.mutationObserversCreated += 1;
      stats.mutationObserversActive += 1;
      this.callback = cb;
      this.targets = new Set();
      this.active = true;
      mutationObservers.push(this);
    }
    observe(target) {
      if (target) this.targets.add(target);
    }
    disconnect() {
      if (this.active) {
        this.active = false;
        stats.mutationObserversActive = Math.max(0, stats.mutationObserversActive - 1);
      }
      this.targets.clear();
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      stats.resizeObserversCreated += 1;
      stats.resizeObserversActive += 1;
      this.callback = cb;
      this.targets = new Set();
      this.active = true;
      resizeObservers.push(this);
    }
    observe(target) {
      if (target) this.targets.add(target);
    }
    disconnect() {
      if (this.active) {
        this.active = false;
        stats.resizeObserversActive = Math.max(0, stats.resizeObserversActive - 1);
      }
      this.targets.clear();
    }
  }

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 2560,
    innerHeight: 1440,
    screenX: Number.isFinite(opts.screenX) ? opts.screenX : 0,
    screenY: Number.isFinite(opts.screenY) ? opts.screenY : 0,
    performance: { now: () => nowMs },
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    getComputedStyle(el) {
      const st = el?.style || {};
      return {
        position: st.position || 'static',
        display: el?.hidden ? 'none' : (st.display || 'block'),
        visibility: st.visibility || 'visible',
        backgroundColor: st.backgroundColor || 'rgb(18, 20, 24)',
        borderTopLeftRadius: '14px',
        paddingLeft: '8px',
        paddingRight: '8px',
        paddingTop: '8px',
        paddingBottom: '8px',
        lineHeight: '20px',
        fontSize: '14px',
        fontFamily: 'sans-serif',
        overflowY: 'visible',
        maxHeight: 'none',
        getPropertyValue(prop) { return st.getPropertyValue ? st.getPropertyValue(prop) : ''; }
      };
    },
    matchMedia() {
      return {
        matches: false,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    getSelection() {
      return { rangeCount: 0, getRangeAt() { return null; } };
    },
    requestAnimationFrame(cb) {
      stats.rafScheduled += 1;
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      stats.timerScheduled += 1;
      const id = nextTimerId++;
      timerQueue.set(id, { cb, fireAt: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      if (timerQueue.delete(id)) {
        stats.timerCleared += 1;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = { target: win, preventDefault() {}, stopPropagation() {}, ...ev };
      const set = winListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
    }
  };
  doc.defaultView = win;

  function countListeners(map) {
    let total = 0;
    for (const set of map.values()) total += set.size;
    return total;
  }

  function stepClock(totalMs, stepMs = 16) {
    const endAt = nowMs + totalMs;
    while (nowMs < endAt) {
      nowMs = Math.min(endAt, nowMs + stepMs);
      for (const [id, entry] of Array.from(timerQueue.entries())) {
        if (entry.fireAt <= nowMs) {
          timerQueue.delete(id);
          entry.cb();
        }
      }
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) {
        cb(nowMs);
      }
    }
  }

  return {
    doc,
    win,
    stats,
    rafQueue,
    timerQueue,
    docListeners,
    winListeners,
    mutationObservers,
    resizeObservers,
    countDocListeners: () => countListeners(docListeners),
    countWinListeners: () => countListeners(winListeners),
    countElListeners: (el) => countListeners(el._listeners),
    getNow: () => nowMs,
    stepClock
  };
}

function buildComposerDom(env) {
  const stage = env.doc.createElement('main');
  const shell = env.doc.createElement('div');
  shell.setAttribute('data-testid', 'composer');
  shell._rect = { left: 120, top: 800, width: 680, height: 64, right: 800, bottom: 864 };
  const hostParent = env.doc.createElement('div');
  hostParent.className = 'ag-test-editor-host';
  hostParent._rect = { left: 128, top: 808, width: 640, height: 48, right: 768, bottom: 856 };
  const editor = env.doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.isContentEditable = true;
  editor._rect = { left: 128, top: 808, width: 640, height: 48, right: 768, bottom: 856 };
  editor.textContent = 'hello';
  const sendBtn = env.doc.createElement('button');
  sendBtn.setAttribute('aria-label', 'Send');
  hostParent.appendChild(editor);
  shell.appendChild(hostParent);
  shell.appendChild(sendBtn);
  stage.appendChild(shell);
  env.doc.body.appendChild(stage);
  return { stage, shell, hostParent, editor, sendBtn };
}

test('R18-09: 左向多联 4K 显示器坐标 -11520 不误判隐藏休眠，真实最小化坐标 -32000 准确休眠', () => {
  const env = createMockEnv({ screenX: -11520, screenY: 0, startMs: 1000 });
  const { stage, shell, editor } = buildComposerDom(env);

  const dbgCtrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgDotTrigger: 'cold_only' },
    getMainStageEl: () => stage,
    nowMs: env.getNow
  });
  dbgCtrl.start();
  dbgCtrl.updateHostSignal({ route: '', phase: 'idle', isGenerating: false, isEmptyWelcome: true });
  env.doc.dispatchEvent({ type: 'input', target: editor });
  env.stepClock(200, 16);

  assert.equal(dbgCtrl.getMetrics().documentHidden, false);
  assert.equal(dbgCtrl.getMetrics().activeState, 'typing');
  assert.equal(dbgCtrl.getMetrics().rafActive, true);

  const cgCtrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => null,
    watchDocumentMutations: false
  });
  cgCtrl.start();
  env.stepClock(200, 16);

  assert.equal(cgCtrl.getMetrics().documentHidden, false);
  assert.equal(cgCtrl.getMetrics().idleSleeping, false);
  assert.equal(cgCtrl.getMetrics().rafRunning, true);

  env.win.screenX = -29999;
  env.win.screenY = -29999;
  assert.equal(dbgCtrl.getMetrics().documentHidden, false);
  assert.equal(cgCtrl.getMetrics().documentHidden, false);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  env.stepClock(120, 16);

  assert.equal(dbgCtrl.getMetrics().documentHidden, true);
  assert.equal(dbgCtrl.getMetrics().rafActive, false);
  assert.equal(cgCtrl.getMetrics().documentHidden, true);
  assert.equal(cgCtrl.getMetrics().rafRunning, false);

  env.win.screenX = -30000;
  env.win.screenY = 0;
  assert.equal(dbgCtrl.getMetrics().documentHidden, true);
  assert.equal(cgCtrl.getMetrics().documentHidden, true);

  dbgCtrl.dispose();
  cgCtrl.dispose();
});

test('R18-08: composer-glow 默认关闭态零监听零定时器、关闭即摘除、屏蔽长按修饰键 repeat 且多实例闭包隔离', () => {
  const env = createMockEnv({ startMs: 1000 });
  const { shell } = buildComposerDom(env);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: false, trigger: 'always', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => null,
    watchDocumentMutations: true
  });
  ctrl.start();
  env.stepClock(400, 16);

  assert.equal(env.countWinListeners(), 0);
  assert.equal(env.countDocListeners(), 0);
  assert.equal(env.timerQueue.size, 0);
  assert.equal(env.stats.mutationObserversCreated, 0);
  assert.equal(env.stats.resizeObserversCreated, 0);
  assert.equal(ctrl.getMetrics().globalListenersAttached, false);
  assert.equal(ctrl.getMetrics().idleTimerActive, false);
  assert.equal(ctrl.getMetrics().rafRunning, false);

  ctrl.setConfig({ enabled: true, trigger: 'always', style: 'comet' });
  assert.equal(ctrl.getMetrics().globalListenersAttached, true);
  assert.equal(env.countWinListeners(), 5);
  assert.equal(env.countDocListeners(), 9);
  assert.equal(env.countWinListeners() + env.countDocListeners(), 14);
  assert.equal('__agCgBlurCheck' in env.win, false);

  env.stepClock(500, 16);
  assert.equal(ctrl.getMetrics().layoutPulseActive, false);
  const wakeBeforeRepeat = ctrl.getMetrics().wakeCount;

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true, repeat: true });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Meta', metaKey: true, repeat: true });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Alt', altKey: true, repeat: true });
  assert.equal(ctrl.getMetrics().layoutPulseActive, false);
  assert.equal(ctrl.getMetrics().wakeCount, wakeBeforeRepeat);

  env.doc.dispatchEvent({ type: 'keydown', key: 'k', ctrlKey: true, repeat: false });
  assert.equal(ctrl.getMetrics().layoutPulseActive, true);

  ctrl.setConfig({ enabled: false, trigger: 'always', style: 'comet' });
  assert.equal(ctrl.getMetrics().globalListenersAttached, false);
  assert.equal(env.countWinListeners(), 0);
  assert.equal(env.countDocListeners(), 0);
  assert.equal(env.timerQueue.size, 0);
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.stats.mutationObserversActive, 0);
  assert.equal(env.stats.resizeObserversActive, 0);

  env.doc.dispatchEvent({ type: 'pointermove' });
  env.doc.dispatchEvent({ type: 'click' });
  env.doc.dispatchEvent({ type: 'keydown', key: 'k', ctrlKey: true, repeat: false });
  assert.equal(env.timerQueue.size, 0);
  assert.equal(env.rafQueue.size, 0);

  const ctrlA = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => null,
    watchDocumentMutations: false
  });
  const ctrlB = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => null,
    watchDocumentMutations: false
  });
  ctrlA.start();
  ctrlB.start();
  assert.equal('__agCgBlurCheck' in env.win, false);
  assert.equal(env.winListeners.get('blur').size, 2);

  ctrlA.dispose();
  assert.equal(env.winListeners.get('blur').size, 1);

  env.win.screenX = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrlB.getMetrics().idleSleeping, true);

  ctrlB.dispose();
  assert.equal(env.winListeners.get('blur').size, 0);
  ctrl.dispose();
});

test('R18-10: typing-prediction-fx 双关闭态零会话零监听零爬树，开关切换即时摘除与恢复', () => {
  const env = createMockEnv({ startMs: 1000 });
  const { hostParent, editor } = buildComposerDom(env);

  const ctrl = typingFxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: false, predictEnabled: false },
    getExtraEditors: () => [editor]
  });
  ctrl.start();

  assert.equal(ctrl.getMetrics().sessionCount, 0);
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx]').length, 0);
  assert.equal(env.doc.getElementById(typingFxMod.TYPING_PREDICTION_FX_STYLE_TAG_ID), null);
  assert.equal(env.countElListeners(editor), 0);
  assert.equal(env.docListeners.get('selectionchange')?.size || 0, 0);
  assert.equal(env.stats.mutationObserversCreated, 0);
  assert.equal(env.stats.resizeObserversCreated, 0);

  let deepContainer = hostParent;
  for (let depth = 0; depth < 18; depth += 1) {
    const child = env.doc.createElement('div');
    if (depth === 0) child.setAttribute('data-testid', 'agent-response');
    deepContainer.appendChild(child);
    deepContainer = child;
  }
  assert.equal(ctrl.getMetrics().sessionCount, 0);
  assert.equal(env.stats.mutationObserversCreated, 0);

  ctrl.setConfig({ enabled: true, predictEnabled: false });
  assert.equal(ctrl.getMetrics().sessionCount, 1);
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx="layer"]').length, 1);
  assert.equal(env.countElListeners(editor), 10);
  assert.equal(env.docListeners.get('selectionchange')?.size || 0, 1);
  assert.equal(env.stats.mutationObserversActive, 1);
  assert.equal(env.stats.resizeObserversActive, 1);

  const activeMo = env.mutationObservers[env.mutationObservers.length - 1];
  ctrl.setConfig({ enabled: false, predictEnabled: false });
  assert.equal(ctrl.getMetrics().sessionCount, 0);
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx]').length, 0);
  assert.equal(env.countElListeners(editor), 0);
  assert.equal(env.docListeners.get('selectionchange')?.size || 0, 0);
  assert.equal(env.stats.mutationObserversActive, 0);
  assert.equal(env.stats.resizeObserversActive, 0);

  let crawledParent = false;
  const fakeTarget = {
    nodeType: 1,
    get parentElement() {
      crawledParent = true;
      return null;
    },
    getAttribute() { return null; }
  };
  activeMo.callback([{ type: 'childList', target: fakeTarget, addedNodes: [], removedNodes: [] }]);
  assert.equal(crawledParent, false);

  ctrl.setConfig({ enabled: false, predictEnabled: true });
  assert.equal(ctrl.getMetrics().sessionCount, 1);
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx="layer"]').length, 1);
  assert.equal(env.countElListeners(editor), 10);
  assert.equal(env.docListeners.get('selectionchange')?.size || 0, 1);

  ctrl.setConfig({ enabled: false, predictEnabled: false });
  assert.equal(ctrl.getMetrics().sessionCount, 0);
  assert.equal(env.countElListeners(editor), 0);
  assert.equal(env.docListeners.get('selectionchange')?.size || 0, 0);

  ctrl.dispose();
});

test('R18-10: 设置面板卸载与销毁时完整清理 3 个自定义端点输入框的 220ms 防抖定时器', () => {
  const env = createMockEnv({ startMs: 1000 });

  function mountSettingsSection(withPreviewCard) {
    const container = env.doc.createElement('div');
    const sec = env.doc.createElement('div');
    sec.id = 'ag-ns-sec-typing-fx';
    const inpUrl = env.doc.createElement('input');
    inpUrl.id = 'ag-tfx-inp-predictCustomBaseUrl';
    const inpModel = env.doc.createElement('input');
    inpModel.id = 'ag-tfx-inp-predictCustomModel';
    const inpKey = env.doc.createElement('input');
    inpKey.id = 'ag-tfx-inp-predictCustomApiKey';
    sec.appendChild(inpUrl);
    sec.appendChild(inpModel);
    sec.appendChild(inpKey);

    if (withPreviewCard) {
      const advBody = env.doc.createElement('div');
      advBody.id = 'ag-tfx-advanced-body';
      advBody.hidden = true;
      const card = env.doc.createElement('div');
      card.id = 'ag-tfx-preview-card';
      const stage = env.doc.createElement('div');
      stage.id = 'ag-tfx-preview-stage';
      const canvas = env.doc.createElement('canvas');
      canvas.id = 'ag-tfx-preview-canvas';
      stage.appendChild(canvas);
      card.appendChild(stage);
      advBody.appendChild(card);
      sec.appendChild(advBody);
    }

    container.appendChild(sec);
    env.doc.body.appendChild(container);
    return { container, sec, inpUrl, inpModel, inpKey };
  }

  const patchesWithPreview = [];
  const p1 = mountSettingsSection(true);
  typingFxMod.initTypingPredictionSettings(p1.container, {
    document: env.doc,
    window: env.win,
    onPatch: (patch) => patchesWithPreview.push(patch)
  });

  p1.inpUrl.value = 'http://localhost:11434/v1';
  p1.inpModel.value = 'qwen2.5-coder:7b';
  p1.inpKey.value = 'sk-test-token';
  p1.inpUrl.dispatchEvent({ type: 'input' });
  p1.inpModel.dispatchEvent({ type: 'input' });
  p1.inpKey.dispatchEvent({ type: 'input' });
  assert.equal(env.timerQueue.size, 3);

  p1.sec.remove();
  assert.equal(env.timerQueue.size, 0);
  env.stepClock(500, 50);
  assert.equal(patchesWithPreview.length, 0);
  p1.container.remove();

  const patchesNoPreview = [];
  const p2 = mountSettingsSection(false);
  const handle = typingFxMod.initTypingPredictionSettings(p2.container, {
    document: env.doc,
    window: env.win,
    onPatch: (patch) => patchesNoPreview.push(patch)
  });

  p2.inpUrl.value = 'http://127.0.0.1:8000/v1';
  p2.inpModel.value = 'deepseek-v4-flash';
  p2.inpKey.value = 'sk-local';
  p2.inpUrl.dispatchEvent({ type: 'input' });
  p2.inpModel.dispatchEvent({ type: 'input' });
  p2.inpKey.dispatchEvent({ type: 'input' });
  assert.equal(env.timerQueue.size, 3);

  p2.sec.remove();
  assert.equal(env.timerQueue.size, 0);
  env.stepClock(500, 50);
  assert.equal(patchesNoPreview.length, 0);
  handle.dispose();
  p2.container.remove();

  const patchesDisposeCall = [];
  const p3 = mountSettingsSection(false);
  const handle3 = typingFxMod.initTypingPredictionSettings(p3.container, {
    document: env.doc,
    window: env.win,
    onPatch: (patch) => patchesDisposeCall.push(patch)
  });
  p3.inpUrl.value = 'http://127.0.0.1:9000/v1';
  p3.inpModel.value = 'custom-model';
  p3.inpKey.value = 'sk-dispose';
  p3.inpUrl.dispatchEvent({ type: 'input' });
  p3.inpModel.dispatchEvent({ type: 'input' });
  p3.inpKey.dispatchEvent({ type: 'input' });
  assert.equal(env.timerQueue.size, 3);

  handle3.dispose();
  assert.equal(env.timerQueue.size, 0);
  env.stepClock(500, 50);
  assert.equal(patchesDisposeCall.length, 0);
  p3.container.remove();
});
