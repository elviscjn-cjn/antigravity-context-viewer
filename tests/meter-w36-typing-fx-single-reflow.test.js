'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const fxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));

function createMockCanvasContext() {
  const transforms = [];
  const clears = [];
  const grad = { addColorStop() { } };
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#fff',
    strokeStyle: '#fff',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowBlur: 0,
    shadowColor: 'transparent',
    filter: 'none',
    _transforms: transforms,
    _clears: clears,
    save() { },
    restore() { },
    beginPath() { },
    closePath() { },
    moveTo() { },
    lineTo() { },
    quadraticCurveTo() { },
    arc() { },
    ellipse() { },
    rect() { },
    roundRect() { },
    clip() { },
    fill() { },
    stroke() { },
    fillRect() { },
    translate() { },
    scale() { },
    rotate() { },
    setTransform(a, b, c, d, e, f) {
      transforms.push([a, b, c, d, e, f]);
    },
    clearRect(x, y, w, h) {
      clears.push([x, y, w, h]);
    },
    createLinearGradient() { return grad; },
    createRadialGradient() { return grad; },
    measureText(s) { return { width: String(s || '').length * 8 }; }
  };
  return ctx;
}

function createW36InstrumentedEnv(opts = {}) {
  let now = Number(opts.initialNow ?? 10000);
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timers = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const moInstances = [];
  const counters = {
    editorBcrReads: 0,
    hostBcrReads: 0,
    rangeRectReads: 0,
    scrollTopReads: 0,
    rafScheduled: 0,
    timersScheduled: 0,
    timersCleared: 0
  };

  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || el.nodeType !== 1) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const attrEq = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
    if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
    const attrOnly = s.match(/^\[([^\]]+)\]$/);
    if (attrOnly) return el.hasAttribute(attrOnly[1]);
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

  function matchesSelectorList(el, rawSel) {
    const parts = String(rawSel || '').split(',').map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      const tokens = part.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]|[a-zA-Z0-9_-]+/g) || [];
      if (tokens.length > 0 && tokens.every((tk) => matchSingleSelector(el, tk))) return true;
    }
    return false;
  }

  function createElement(tagName) {
    const tag = String(tagName || 'div').toUpperCase();
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const style = new Proxy({
      setProperty(k, v) { styleProps.set(String(k), String(v ?? '')); },
      getPropertyValue(k) { return styleProps.get(String(k)) || ''; },
      removeProperty(k) { styleProps.delete(String(k)); }
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return styleProps.get(String(prop)) || '';
      },
      set(target, prop, val) {
        styleProps.set(String(prop), String(val ?? ''));
        return true;
      }
    });

    let scrollTopVal = 0;
    let scrollLeftVal = 0;
    let textVal = '';
    const el = {
      nodeType: 1,
      tagName: tag,
      nodeName: tag,
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      childNodes: [],
      children: [],
      style,
      hidden: false,
      disabled: false,
      readOnly: false,
      width: 0,
      height: 0,
      _rect: { left: 100, top: 600, width: 640, height: 48, right: 740, bottom: 648 },
      _roleTag: '',
      _mockCtx: tag === 'CANVAS' ? createMockCanvasContext() : null,
      get id() { return attrs.get('id') || ''; },
      set id(v) { if (v) attrs.set('id', String(v)); else attrs.delete('id'); },
      get className() { return Array.from(classes).join(' '); },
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
        contains(c) { return classes.has(String(c)); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(String(c)) : Boolean(force);
          if (next) this.add(c);
          else this.remove(c);
          return next;
        }
      },
      get scrollTop() {
        if (el._roleTag === 'editor') counters.scrollTopReads += 1;
        return scrollTopVal;
      },
      set scrollTop(v) { scrollTopVal = Number(v) || 0; },
      get scrollLeft() { return scrollLeftVal; },
      set scrollLeft(v) { scrollLeftVal = Number(v) || 0; },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement || cur.parentNode;
        }
        return false;
      },
      get textContent() {
        if (el.childNodes.length > 0) return el.childNodes.map((c) => c.textContent || '').join('');
        return textVal;
      },
      set textContent(v) {
        el.childNodes = [];
        el.children = [];
        textVal = String(v ?? '');
      },
      get innerText() { return el.textContent; },
      set innerText(v) { el.textContent = v; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'class') {
          classes.clear();
          for (const c of val.split(/\s+/).filter(Boolean)) classes.add(c);
        }
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (k === 'class') classes.clear();
      },
      appendChild(child) {
        if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        child.parentElement = el;
        el.childNodes.push(child);
        if (child.nodeType === 1) el.children.push(child);
        return child;
      },
      removeChild(child) {
        el.childNodes = el.childNodes.filter((n) => n !== child);
        el.children = el.children.filter((n) => n !== child);
        child.parentNode = null;
        child.parentElement = null;
        return child;
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement || cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelectorList(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of (n.children || [])) {
            if (matchesSelectorList(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() {
        if (el._roleTag === 'editor') counters.editorBcrReads += 1;
        if (el._roleTag === 'host') counters.hostBcrReads += 1;
        return { ...el._rect };
      },
      getClientRects() { return [{ ...el._rect }]; },
      getContext(kind) { return kind === '2d' ? el._mockCtx : null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const set = listeners.get(ev.type);
        if (set) for (const fn of Array.from(set)) fn(ev);
      }
    };
    return el;
  }

  class TrackedMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._active = false;
      moInstances.push(this);
    }
    observe(target, config) {
      this._active = true;
      this._targets.push({ target, config });
    }
    disconnect() {
      this._active = false;
      this._targets = [];
    }
    emit(records) {
      if (this._active) this._cb(records, this);
    }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement,
    createTextNode(val) {
      return {
        nodeType: 3,
        nodeValue: String(val ?? ''),
        parentNode: null,
        parentElement: null,
        get textContent() { return this.nodeValue; },
        set textContent(v) { this.nodeValue = String(v ?? ''); }
      };
    },
    createRange() {
      const r = {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(n, o) { this.startContainer = n; this.startOffset = o; },
        setEnd(n, o) { this.endContainer = n; this.endOffset = o; this.collapsed = (this.startContainer === n && this.startOffset === o); },
        collapse() { this.endContainer = this.startContainer; this.endOffset = this.startOffset; this.collapsed = true; },
        cloneRange() {
          const c = doc.createRange();
          c.startContainer = this.startContainer;
          c.startOffset = this.startOffset;
          c.endContainer = this.endContainer;
          c.endOffset = this.endOffset;
          c.collapsed = this.collapsed;
          return c;
        },
        getClientRects() {
          counters.rangeRectReads += 1;
          return typeof opts.rangeRectResolver === 'function' ? opts.rangeRectResolver(this) : [];
        },
        getBoundingClientRect() {
          const rs = this.getClientRects();
          return rs[0] || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
        }
      };
      return r;
    },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = createElement('html');
  doc.head = createElement('head');
  doc.body = createElement('body');
  doc.body.className = 'theme-dark dark';
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: opts.dpr ?? 1.25,
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: TrackedMutationObserver,
    performance: { now: () => now },
    getComputedStyle(el) {
      return el?._computedStyle || {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        fontSize: '16px',
        lineHeight: '24px',
        paddingLeft: '8px',
        paddingTop: '8px',
        borderTopLeftRadius: '12px',
        borderTopWidth: '1px',
        borderRightWidth: '1px',
        borderBottomWidth: '1px',
        borderLeftWidth: '1px'
      };
    },
    getSelection() {
      return {
        get rangeCount() { return selectionState.rangeCount; },
        get focusNode() { return selectionState.focusNode; },
        get focusOffset() { return selectionState.focusOffset; },
        getRangeAt(idx) {
          if (idx === 0 && selectionState.range) return selectionState.range;
          throw new Error('Range out of bounds');
        }
      };
    },
    matchMedia() {
      return { matches: false, addEventListener() { }, removeEventListener() { } };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      counters.rafScheduled += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      const id = nextTimerId++;
      counters.timersScheduled += 1;
      timers.set(id, { id, cb, delay: Number(delay) || 0, dueAt: now + (Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      if (timers.delete(id)) {
        counters.timersCleared += 1;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.defaultView = win;

  function stepFrames(count = 1, dtMs = 16) {
    let executed = 0;
    for (let i = 0; i < count; i += 1) {
      if (rafQueue.size === 0) break;
      now += dtMs;
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) {
        cb(now);
        executed += 1;
      }
    }
    return executed;
  }

  function advanceTimersBy(ms) {
    const targetNow = now + Number(ms || 0);
    while (true) {
      let earliest = null;
      for (const entry of timers.values()) {
        if (entry.dueAt <= targetNow && (!earliest || entry.dueAt < earliest.dueAt)) {
          earliest = entry;
        }
      }
      if (!earliest) break;
      now = Math.max(now, earliest.dueAt);
      timers.delete(earliest.id);
      earliest.cb();
    }
    now = targetNow;
  }

  function setSelectionRange(range) {
    if (!range) {
      selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
      return;
    }
    selectionState = {
      rangeCount: 1,
      range,
      focusNode: range.endContainer,
      focusOffset: range.endOffset
    };
  }

  function resetCounters() {
    counters.editorBcrReads = 0;
    counters.hostBcrReads = 0;
    counters.rangeRectReads = 0;
    counters.scrollTopReads = 0;
    counters.rafScheduled = 0;
    counters.timersScheduled = 0;
    counters.timersCleared = 0;
  }

  return {
    doc,
    win,
    counters,
    timers,
    rafQueue,
    moInstances,
    stepFrames,
    advanceTimersBy,
    setSelectionRange,
    resetCounters,
    getNow: () => now
  };
}

function mountLexicalComposer(env, opts = {}) {
  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  composer._rect = { left: 92, top: 592, width: 656, height: 64, right: 748, bottom: 656 };

  const hostParent = env.doc.createElement('div');
  hostParent.className = 'relative w-full';
  hostParent._roleTag = 'host';
  hostParent._rect = { left: 100, top: 600, width: 640, height: 48, right: 740, bottom: 648 };

  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('role', 'textbox');
  editor._roleTag = 'editor';
  editor._rect = {
    left: 100,
    top: 600,
    width: opts.width ?? 640,
    height: opts.height ?? 48,
    right: 100 + (opts.width ?? 640),
    bottom: 600 + (opts.height ?? 48)
  };

  const p = env.doc.createElement('p');
  p._rect = { left: 108, top: 608, width: 624, height: 24, right: 732, bottom: 632 };
  const txt = env.doc.createTextNode(opts.initialText ?? 'hello');
  p.appendChild(txt);
  editor.appendChild(p);
  hostParent.appendChild(editor);
  composer.appendChild(hostParent);
  env.doc.body.appendChild(composer);

  const range = env.doc.createRange();
  range.setStart(txt, txt.nodeValue.length);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = editor;

  return { composer, hostParent, editor, p, txt, range };
}

test('W36-1: onInput + selectionchange + keyup 单帧零同步回流，多键连击与乱序事件每帧严格仅做 1 次几何测量', () => {
  let caretLeft = 180;
  const env = createW36InstrumentedEnv({
    dpr: 1.5,
    rangeRectResolver: () => [{ left: caretLeft, top: 610, right: caretLeft, bottom: 630, width: 0, height: 20 }]
  });
  const dom = mountLexicalComposer(env);

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);
  assert.ok(sess);

  env.stepFrames(2, 16);
  env.resetCounters();
  sess.resetMetrics();

  for (let i = 0; i < 10; i += 1) {
    dom.txt.nodeValue += String.fromCharCode(97 + i);
    caretLeft = 188 + i * 9;
    dom.editor.dispatchEvent({ type: 'input' });
    env.doc.dispatchEvent({ type: 'selectionchange' });
    dom.editor.dispatchEvent({ type: 'keyup', key: String.fromCharCode(97 + i) });
  }

  assert.equal(env.counters.editorBcrReads, 0, '同步事件栈内严禁调用 editor.getBoundingClientRect 触发强制回流');
  assert.equal(env.counters.rangeRectReads, 0, '同步事件栈内严禁调用 Range.getClientRects 触发强制回流');
  assert.equal(env.counters.scrollTopReads, 0, '同步事件栈内严禁读取 scrollTop 触发强制回流');
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 0, 'flush rAF 前 syncEditorFrameState 次数必须为 0');
  assert.equal(sess.getStateForTest().caretSyncPending, true);
  assert.equal(sess.getStateForTest().inputCoalescedInFrame, true);

  env.stepFrames(1, 16);

  const stAfterBurst = sess.getStateForTest();
  assert.equal(stAfterBurst.metrics.caretSyncCount, 1, '同帧 10 次 input+selectionchange+keyup 合并后仅允许执行 1 次几何同步');
  assert.equal(env.counters.editorBcrReads, 1, '同帧仅允许读取 1 次 editor.getBoundingClientRect');
  assert.equal(stAfterBurst.targetPos.x, caretLeft - 100);
  assert.equal(stAfterBurst.caretSyncPending, false);
  assert.equal(stAfterBurst.inputCoalescedInFrame, false);
  assert.ok(stAfterBurst.particleCount > 0, '合帧完成后应正常生成击键星尘微粒');

  env.resetCounters();
  sess.resetMetrics();
  caretLeft = 320;
  env.doc.dispatchEvent({ type: 'selectionchange' });
  dom.editor.dispatchEvent({ type: 'keydown', key: 'Backspace' });
  dom.editor.dispatchEvent({ type: 'input' });
  dom.editor.dispatchEvent({ type: 'keyup', key: 'Backspace' });

  assert.equal(env.counters.editorBcrReads, 0);
  assert.equal(env.counters.rangeRectReads, 0);
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 0);

  env.stepFrames(1, 16);
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 1, 'selectionchange 先于 keydown+input+keyup 时每帧仍严格仅同步 1 次');
  assert.equal(env.counters.editorBcrReads, 1);
  assert.equal(sess.getStateForTest().targetPos.x, 220);

  const predEl = env.doc.createElement('span');
  predEl.setAttribute('data-inline-completion', 'true');
  predEl.textContent = ' world';
  predEl._rect = { left: 320, top: 610, width: 60, height: 20, right: 380, bottom: 630 };
  dom.hostParent.appendChild(predEl);
  sess.refresh(false);

  env.resetCounters();
  sess.resetMetrics();
  dom.editor.dispatchEvent({ type: 'keydown', key: 'Tab', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
  dom.txt.nodeValue += ' world';
  caretLeft = 380;
  predEl.remove();
  dom.editor.dispatchEvent({ type: 'input' });
  dom.editor.dispatchEvent({ type: 'keyup', key: 'Tab' });

  assert.equal(env.counters.editorBcrReads, 0, 'Tab 采纳击键周期同步栈内仍须保持零回流');
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 0);

  env.stepFrames(1, 16);
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 1);
  assert.equal(ctrl.getMetrics().sweepsTriggered, 1, '合帧后 Tab 采纳晶化扫光必须正常触发');

  ctrl.dispose();
});

test('W36-2: 主光效画布与预览画布 DPR 上限收敛至 1.5，高分屏带宽削减且低分屏保持原精度', () => {
  const pad = fxMod.TYPING_PREDICTION_FX_CANVAS_PAD;
  assert.equal(fxMod.TYPING_PREDICTION_FX_MAX_DPR, 1.5);

  const cases = [
    { inputDpr: 1.0, expectedDpr: 1.0 },
    { inputDpr: 1.25, expectedDpr: 1.25 },
    { inputDpr: 1.5, expectedDpr: 1.5 },
    { inputDpr: 2.0, expectedDpr: 1.5 },
    { inputDpr: 3.0, expectedDpr: 1.5 }
  ];

  for (const tc of cases) {
    const env = createW36InstrumentedEnv({
      dpr: tc.inputDpr,
      rangeRectResolver: () => [{ left: 160, top: 610, right: 160, bottom: 630, width: 0, height: 20 }]
    });
    const dom = mountLexicalComposer(env, { width: 640, height: 48 });
    const ctrl = fxMod.createTypingPredictionFxController({
      document: env.doc,
      window: env.win,
      initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
    });
    ctrl.start();
    const sess = ctrl.getSessionForTest(dom.editor);
    const st = sess.getStateForTest();

    assert.equal(st.lastDpr, tc.expectedDpr, `DPR=${tc.inputDpr} 应收敛为 ${tc.expectedDpr}`);
    assert.equal(sess.canvasEl.width, Math.round((640 + pad * 2) * tc.expectedDpr));
    assert.equal(sess.canvasEl.height, Math.round((48 + pad * 2) * tc.expectedDpr));
    assert.deepEqual(
      sess.canvasEl._mockCtx._transforms.at(-1),
      [tc.expectedDpr, 0, 0, tc.expectedDpr, pad * tc.expectedDpr, pad * tc.expectedDpr]
    );
    ctrl.dispose();
  }

  const pvEnv = createW36InstrumentedEnv({ dpr: 3.0 });
  const sec = pvEnv.doc.createElement('section');
  sec.id = 'ag-ns-sec-typing-fx';
  const advBody = pvEnv.doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  const card = pvEnv.doc.createElement('div');
  card.id = 'ag-tfx-preview-card';
  const stage = pvEnv.doc.createElement('div');
  stage.id = 'ag-tfx-preview-stage';
  const editorBox = pvEnv.doc.createElement('div');
  editorBox.id = 'ag-tfx-preview-editor';
  editorBox._rect = { left: 20, top: 20, width: 420, height: 54, right: 440, bottom: 74 };
  const pvCanvas = pvEnv.doc.createElement('canvas');
  pvCanvas.id = 'ag-tfx-preview-canvas';
  editorBox.appendChild(pvCanvas);
  stage.appendChild(pvCanvas);
  stage.appendChild(editorBox);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  pvEnv.doc.body.appendChild(sec);

  const pv = fxMod.createTypingPredictionPreviewController(pvEnv.doc, {
    document: pvEnv.doc,
    window: pvEnv.win,
    nowMs: pvEnv.getNow,
    requestAnimationFrame: (cb) => pvEnv.win.requestAnimationFrame(cb),
    cancelAnimationFrame: (id) => pvEnv.win.cancelAnimationFrame(id),
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  assert.ok(pv);
  assert.equal(pvCanvas.width, Math.round((420 + pad * 2) * 1.5));
  assert.equal(pvCanvas.height, Math.round((54 + pad * 2) * 1.5));
  pv.dispose();
});

test('W36-3: 失焦停环持续 1800ms 后主动收缩离屏 Canvas 到 1x1，聚焦/syncEditorFrameState 无缝恢复且 dispose 彻底清理定时器', () => {
  assert.equal(fxMod.TYPING_PREDICTION_FX_CANVAS_RECLAIM_DELAY_MS, 1800);
  const pad = fxMod.TYPING_PREDICTION_FX_CANVAS_PAD;
  const env = createW36InstrumentedEnv({
    dpr: 2.0,
    rangeRectResolver: () => [{ left: 170, top: 610, right: 170, bottom: 630, width: 0, height: 20 }]
  });
  const dom = mountLexicalComposer(env, { width: 640, height: 48 });

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);
  const expectedW = Math.round((640 + pad * 2) * 1.5);
  const expectedH = Math.round((48 + pad * 2) * 1.5);

  env.stepFrames(5, 16);
  assert.equal(sess.canvasEl.width, expectedW);
  assert.equal(sess.canvasEl.height, expectedH);
  assert.equal(sess.getStateForTest().canvasReclaimTimerPending, false);

  dom.editor.dispatchEvent({ type: 'blur' });
  env.stepFrames(2, 16);
  assert.equal(sess.getStateForTest().rafRunning, true, '淡出阶段 rAF 尚未停止，不得提前启动收缩计时');
  assert.equal(sess.getStateForTest().canvasReclaimTimerPending, false);
  assert.equal(sess.canvasEl.width, expectedW);

  env.stepFrames(120, 16);
  assert.equal(sess.getStateForTest().rafRunning, false, '淡出完毕后动画循环必须已停止');
  assert.equal(sess.getStateForTest().canvasReclaimTimerPending, true, '停环后必须挂载单实例 1800ms 收缩防抖定时器');
  assert.equal(env.timers.size, 1);
  assert.equal(Array.from(env.timers.values())[0].delay, 1800);

  env.advanceTimersBy(1200);
  assert.equal(sess.canvasEl.width, expectedW, '未满 1800ms 不得提前收缩');
  dom.editor.dispatchEvent({ type: 'focus' });
  assert.equal(sess.getStateForTest().canvasReclaimTimerPending, false, '1800ms 内重新聚焦必须立即取消收缩定时器');
  assert.equal(env.timers.size, 0);
  env.advanceTimersBy(2000);
  assert.equal(sess.canvasEl.width, expectedW);
  assert.equal(sess.getStateForTest().metrics.canvasReclaimCount, 0);

  env.stepFrames(3, 16);
  dom.editor.dispatchEvent({ type: 'blur' });
  env.stepFrames(120, 16);
  assert.equal(sess.getStateForTest().rafRunning, false);
  assert.equal(env.timers.size, 1);

  env.advanceTimersBy(1799);
  assert.equal(sess.canvasEl.width, expectedW);
  assert.equal(sess.getStateForTest().canvasReclaimed, false);

  env.advanceTimersBy(1);
  assert.equal(sess.canvasEl.width, 1, '失焦停环满 1800ms 后画布宽度必须收缩至 1');
  assert.equal(sess.canvasEl.height, 1, '失焦停环满 1800ms 后画布高度必须收缩至 1');
  assert.equal(sess.getStateForTest().canvasBufferDirty, true);
  assert.equal(sess.getStateForTest().canvasReclaimed, true);
  assert.equal(sess.getStateForTest().metrics.canvasReclaimCount, 1);

  sess.canvasEl._mockCtx._transforms.length = 0;
  dom.editor.dispatchEvent({ type: 'focus' });
  assert.equal(sess.canvasEl.width, expectedW, '重新聚焦后必须无缝按编辑器视口恢复画布物理宽度');
  assert.equal(sess.canvasEl.height, expectedH, '重新聚焦后必须无缝按编辑器视口恢复画布物理高度');
  assert.equal(sess.getStateForTest().canvasBufferDirty, false);
  assert.equal(sess.getStateForTest().canvasReclaimed, false);
  assert.deepEqual(sess.canvasEl._mockCtx._transforms.at(-1), [1.5, 0, 0, 1.5, pad * 1.5, pad * 1.5]);

  env.stepFrames(3, 16);
  dom.editor.dispatchEvent({ type: 'blur' });
  env.stepFrames(120, 16);
  env.advanceTimersBy(1800);
  assert.equal(sess.canvasEl.width, 1);
  assert.equal(sess.canvasEl.height, 1);

  dom.editor._rect = { left: 100, top: 600, width: 720, height: 60, right: 820, bottom: 660 };
  sess.refresh(false);
  assert.equal(sess.canvasEl.width, Math.round((720 + pad * 2) * 1.5), 'syncEditorFrameState 必须无缝按最新编辑器视口恢复画布宽度');
  assert.equal(sess.canvasEl.height, Math.round((60 + pad * 2) * 1.5), 'syncEditorFrameState 必须无缝按最新编辑器视口恢复画布高度');
  assert.equal(sess.getStateForTest().canvasBufferDirty, false);
  assert.equal(env.timers.size, 1, '失焦状态下恢复后仍需重新挂载单实例 1800ms 收缩防抖定时器');

  ctrl.dispose();
  assert.equal(env.timers.size, 0, 'dispose 必须彻底清理挂起的离屏画布收缩定时器');
});

test('W36-4: 思考流大容器 O(1) 快跳、击键合帧零同步回流与 Windows -30000 最小化唤醒协同无回退', () => {
  let caretLeft = 190;
  const env = createW36InstrumentedEnv({
    dpr: 2.0,
    screenX: 120,
    screenY: 80,
    rangeRectResolver: () => [{ left: caretLeft, top: 610, right: caretLeft, bottom: 630, width: 0, height: 20 }]
  });

  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 0, top: 0, width: 900, height: 800, right: 900, bottom: 800 };
  env.doc.body.appendChild(convView);

  const thinkingBlock = env.doc.createElement('div');
  thinkingBlock.setAttribute('data-testid', 'thinking-block');
  convView.appendChild(thinkingBlock);

  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('role', 'textbox');
  editor._roleTag = 'editor';
  editor._rect = { left: 100, top: 600, width: 640, height: 48, right: 740, bottom: 648 };
  const p = env.doc.createElement('p');
  const txt = env.doc.createTextNode('ask');
  p.appendChild(txt);
  editor.appendChild(p);
  convView.appendChild(editor);

  const range = env.doc.createRange();
  range.setStart(txt, 3);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(editor);
  assert.ok(sess);
  env.stepFrames(2, 16);

  env.resetCounters();
  sess.resetMetrics();

  const mo = env.moInstances.find((m) => m._targets.some((t) => t.target === convView));
  assert.ok(mo);

  const records = [];
  for (let i = 0; i < 300; i += 1) {
    const tokenSpan = env.doc.createElement('span');
    tokenSpan.textContent = `tok${i}`;
    thinkingBlock.appendChild(tokenSpan);
    records.push({ type: 'childList', target: thinkingBlock, addedNodes: [tokenSpan], removedNodes: [] });
  }
  mo.emit(records);

  for (let k = 0; k < 5; k += 1) {
    txt.nodeValue += 'x';
    caretLeft = 198 + k * 8;
    editor.dispatchEvent({ type: 'input' });
    env.doc.dispatchEvent({ type: 'selectionchange' });
    editor.dispatchEvent({ type: 'keyup', key: 'x' });
  }

  assert.equal(sess.getStateForTest().metrics.chatFlowSkippedMutations, 300);
  assert.equal(sess.getStateForTest().metrics.siblingLayoutTriggers, 0);
  assert.equal(env.counters.editorBcrReads, 0, '思考流爆刷期间用户击键同步栈必须 0 次回流');

  env.stepFrames(1, 16);
  assert.equal(sess.getStateForTest().metrics.caretSyncCount, 1);
  assert.equal(env.counters.editorBcrReads, 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getMetrics().activeRafCount, 0);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getMetrics().activeRafCount, 1);

  ctrl.dispose();
  assert.equal(env.timers.size, 0);
});
