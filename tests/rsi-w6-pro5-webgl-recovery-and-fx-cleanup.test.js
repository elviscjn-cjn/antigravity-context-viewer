'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const typingFxMod = require('../src/renderer/typing-prediction-fx.js');

function createStrictDomEnv(opts = {}) {
  const allow2d = opts.allow2d !== false;
  const allowWebgl = opts.allowWebgl !== false;
  const docListeners = new Map();
  const winListeners = new Map();
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const stats = {
    webglCreated: 0,
    webglLoseContextCalls: 0,
    webglDrawCalls: 0,
    webglViewportCalls: 0,
    sameCanvas2dAttemptedOnWebgl: 0,
    fallback2dFillRectCalls: 0,
    moCreated: 0,
    moDisconnected: 0,
    ioCreated: 0,
    ioDisconnected: 0
  };
  const mutationObservers = [];

  const notifyMutation = (parentNode) => {
    for (const mo of mutationObservers) {
      if (mo.active && mo.targets.has(parentNode)) {
        mo.cb([{ type: 'childList', target: parentNode }], mo);
      }
    }
  };

  function createEl(tagName) {
    const attrs = new Map();
    const children = [];
    const listeners = new Map();
    const classSet = new Set();
    const styleMap = new Map();
    let boundContextMode = null;

    const styleProxy = new Proxy({}, {
      get(_, prop) {
        if (prop === 'setProperty') return (k, v) => styleMap.set(String(k), String(v));
        if (prop === 'removeProperty') return (k) => styleMap.delete(String(k));
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        return styleMap.get(String(prop)) || '';
      },
      set(_, prop, val) {
        styleMap.set(String(prop), String(val));
        return true;
      }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      children,
      childNodes: children,
      style: styleProxy,
      styleMap,
      hidden: false,
      disabled: false,
      value: '',
      textContent: '',
      innerHTML: '',
      scrollTop: 0,
      scrollLeft: 0,
      width: 0,
      height: 0,
      __rect: { left: 120, top: 40, width: 800, height: 600, right: 920, bottom: 640 },
      __glDrawCalls: 0,
      __glViewportCalls: 0,
      __ctx2dFillCalls: 0,
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get nextSibling() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
      },
      get previousElementSibling() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx > 0 ? this.parentElement.children[idx - 1] : null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classSet.add(c)),
        remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c); return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return Boolean(force);
        },
        contains: (c) => classSet.has(c)
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (child.parentElement) child.remove();
        child.parentElement = this;
        children.push(child);
        notifyMutation(this);
        return child;
      },
      insertBefore(child, ref) {
        if (child.parentElement) child.remove();
        child.parentElement = this;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        notifyMutation(this);
        return child;
      },
      remove() {
        if (!this.parentElement) return;
        const parent = this.parentElement;
        const idx = parent.children.indexOf(this);
        if (idx >= 0) parent.children.splice(idx, 1);
        this.parentElement = null;
        notifyMutation(parent);
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
      dispatchEvent(evObj) {
        const set = listeners.get(evObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(evObj);
        }
      },
      getBoundingClientRect() { return { ...this.__rect }; },
      matches(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        return parts.some((p) => {
          let rest = p;
          const tagMatch = /^([a-zA-Z][a-zA-Z0-9_-]*)/.exec(rest);
          if (tagMatch) {
            if (this.tagName !== tagMatch[1].toUpperCase()) return false;
            rest = rest.slice(tagMatch[0].length);
          }
          const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) || [];
          for (const idTok of idMatches) {
            if (this.id !== idTok.slice(1)) return false;
            rest = rest.replace(idTok, '');
          }
          const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
          for (const clsTok of clsMatches) {
            if (!classSet.has(clsTok.slice(1))) return false;
            rest = rest.replace(clsTok, '');
          }
          const attrRe = /\[([^=\]*^$|~\s]+)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]/g;
          let am;
          let consumedAttrs = '';
          while ((am = attrRe.exec(rest)) !== null) {
            consumedAttrs += am[0];
            const attrName = am[1];
            const op = am[2] || '';
            const expected = am[3] || '';
            if (!this.hasAttribute(attrName)) return false;
            const actual = String(this.getAttribute(attrName) || '');
            if (op === '=' && actual !== expected) return false;
            if (op === '^=' && !actual.startsWith(expected)) return false;
            if (op === '*=' && !actual.toLowerCase().includes(expected.toLowerCase())) return false;
            if (op === '$=' && !actual.endsWith(expected)) return false;
          }
          return Boolean(tagMatch || idMatches.length || clsMatches.length || consumedAttrs.length);
        });
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      getElementById(id) { return this.querySelector(`#${id}`); },
      getContext(kind) {
        if (kind === 'webgl') {
          if (!allowWebgl) return null;
          if (boundContextMode && boundContextMode !== 'webgl') return null;
          boundContextMode = 'webgl';
          stats.webglCreated += 1;
          let lost = false;
          const glCtx = {
            VERTEX_SHADER: 35633,
            FRAGMENT_SHADER: 35632,
            COMPILE_STATUS: 35713,
            LINK_STATUS: 35714,
            ARRAY_BUFFER: 34962,
            STATIC_DRAW: 35044,
            FLOAT: 5126,
            TRIANGLE_STRIP: 5,
            TRIANGLES: 4,
            COLOR_BUFFER_BIT: 16384,
            isContextLost: () => lost,
            getExtension: (name) => {
              if (name !== 'WEBGL_lose_context') return null;
              return {
                loseContext: () => {
                  if (lost) return;
                  lost = true;
                  stats.webglLoseContextCalls += 1;
                  el.dispatchEvent({ type: 'webglcontextlost', preventDefault() { } });
                }
              };
            },
            createShader: (t) => ({ t }),
            shaderSource: () => { },
            compileShader: () => { },
            getShaderParameter: () => true,
            deleteShader: () => { },
            createProgram: () => ({}),
            attachShader: () => { },
            linkProgram: () => { },
            getProgramParameter: () => true,
            deleteProgram: () => { },
            useProgram: () => { },
            createBuffer: () => ({}),
            bindBuffer: () => { },
            bufferData: () => { },
            deleteBuffer: () => { },
            getAttribLocation: () => 0,
            enableVertexAttribArray: () => { },
            vertexAttribPointer: () => { },
            getUniformLocation: (_, name) => name,
            viewport: () => {
              el.__glViewportCalls += 1;
              stats.webglViewportCalls += 1;
            },
            clearColor: () => { },
            clear: () => { },
            uniform1f: () => { },
            uniform2f: () => { },
            uniform3f: () => { },
            uniform4f: () => { },
            drawArrays: () => {
              el.__glDrawCalls += 1;
              stats.webglDrawCalls += 1;
            }
          };
          return glCtx;
        }
        if (kind === '2d') {
          if (boundContextMode === 'webgl') {
            stats.sameCanvas2dAttemptedOnWebgl += 1;
            return null;
          }
          if (!allow2d) return null;
          boundContextMode = '2d';
          return {
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            globalAlpha: 1,
            globalCompositeOperation: 'source-over',
            shadowColor: '',
            shadowBlur: 0,
            filter: 'none',
            save: () => { },
            restore: () => { },
            translate: () => { },
            scale: () => { },
            rotate: () => { },
            beginPath: () => { },
            closePath: () => { },
            moveTo: () => { },
            lineTo: () => { },
            arc: () => { },
            ellipse: () => { },
            rect: () => { },
            fill: () => { },
            stroke: () => { },
            clearRect: () => { },
            setTransform: () => { },
            fillRect: () => {
              el.__ctx2dFillCalls += 1;
              stats.fallback2dFillRectCalls += 1;
            },
            createRadialGradient: () => ({ addColorStop: () => { } }),
            createLinearGradient: () => ({ addColorStop: () => { } })
          };
        }
        return null;
      }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.targets = new Set();
      stats.moCreated += 1;
      mutationObservers.push(this);
    }
    observe(target) {
      this.active = true;
      this.targets.add(target);
    }
    disconnect() {
      if (this.active) stats.moDisconnected += 1;
      this.active = false;
      this.targets.clear();
    }
  }

  class MockIntersectionObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      stats.ioCreated += 1;
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      if (this.active) stats.ioDisconnected += 1;
      this.active = false;
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
    }
    observe() { }
    disconnect() { }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement: (tag) => createEl(tag),
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
    dispatchEvent(evObj) {
      const set = docListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getListenerCount(ev) {
      return docListeners.get(ev)?.size || 0;
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    getElementById(id) { return doc.documentElement.getElementById(id); }
  };

  doc.documentElement = createEl('html');
  doc.head = createEl('head');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: { now: () => nowMs },
    setTimeout: (fn, ms) => {
      const t = setTimeout(fn, ms);
      if (t && typeof t.unref === 'function') t.unref();
      return t;
    },
    clearTimeout,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      winListeners.get(ev)?.delete(fn);
    },
    dispatchEvent(evObj) {
      const set = winListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getComputedStyle: () => ({
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      position: 'static',
      borderRadius: '16px',
      borderTopLeftRadius: '16px',
      backgroundColor: '#141415',
      backgroundImage: 'none',
      borderTopWidth: '1px',
      borderTopStyle: 'solid',
      borderTopColor: 'rgba(255,255,255,0.1)',
      boxShadow: 'none',
      zIndex: 'auto',
      transform: 'none',
      getPropertyValue: (k) => (k === '--background' ? '#141415' : '')
    }),
    matchMedia: () => ({ matches: false, addEventListener: () => { }, removeEventListener: () => { } }),
    MutationObserver: MockMutationObserver,
    IntersectionObserver: MockIntersectionObserver,
    ResizeObserver: MockResizeObserver
  };
  doc.defaultView = win;

  const stepRaf = (dtMs = 16) => {
    nowMs += dtMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
  };

  return {
    doc,
    win,
    stats,
    getNow: () => nowMs,
    advanceNow: (ms) => { nowMs += ms; },
    stepRaf
  };
}

function buildDynamicBgPreviewDom(doc) {
  const root = doc.createElement('div');
  const sec = doc.createElement('div');
  sec.id = 'ag-ns-sec-dynamic-bg';
  const advBody = doc.createElement('div');
  advBody.id = 'ag-dbg-advanced-body';
  advBody.hidden = false;
  const card = doc.createElement('div');
  card.id = 'ag-dbg-preview-card';
  const stage = doc.createElement('div');
  stage.id = 'ag-dbg-preview-stage';
  stage.__rect = { left: 0, top: 0, width: 440, height: 132 };
  const canvas = doc.createElement('canvas');
  canvas.id = 'ag-dbg-preview-canvas';
  canvas.className = 'ag-dbg-preview-canvas';
  stage.appendChild(canvas);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  root.appendChild(sec);
  doc.body.appendChild(root);
  return { root, sec, advBody, card, stage, canvas };
}

function buildTypingPreviewDom(doc) {
  const root = doc.createElement('div');
  const sec = doc.createElement('div');
  sec.id = 'ag-ns-sec-typing-fx';
  const advBody = doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  advBody.hidden = false;
  const card = doc.createElement('div');
  card.id = 'ag-tfx-preview-card';
  const stage = doc.createElement('div');
  stage.id = 'ag-tfx-preview-stage';
  const editorBox = doc.createElement('div');
  editorBox.id = 'ag-tfx-preview-editor';
  editorBox.__rect = { left: 0, top: 0, width: 420, height: 54 };
  const canvas = doc.createElement('canvas');
  canvas.id = 'ag-tfx-preview-canvas';
  const typed = doc.createElement('span');
  typed.id = 'ag-tfx-preview-typed';
  const ghost = doc.createElement('span');
  ghost.id = 'ag-tfx-preview-ghost';
  const tab = doc.createElement('span');
  tab.id = 'ag-tfx-preview-tab';
  const selExt = doc.createElement('select');
  selExt.id = 'ag-tfx-sel-predictExternalModel';
  editorBox.appendChild(canvas);
  editorBox.appendChild(typed);
  editorBox.appendChild(ghost);
  editorBox.appendChild(tab);
  stage.appendChild(editorBox);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(selExt);
  sec.appendChild(advBody);
  root.appendChild(sec);
  doc.body.appendChild(root);
  return { root, sec, advBody, card, stage, editorBox, canvas, selExt };
}

test('R6-08: strict WebGL canvas contextlost falls back to dedicated 2D canvas and CSS gradient without black screen', () => {
  const env = createStrictDomEnv({ allowWebgl: true, allow2d: true });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const userRow = env.doc.createElement('div');
  userRow.setAttribute('data-testid', 'user-message');
  stage.appendChild(userRow);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    nowMs: env.getNow,
    initialConfig: { dynamicBgEnabled: true, dynamicBgThinkingMode: 'every' },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });

  ctrl.start();
  ctrl.updateHostSignal({ route: 'conv-r6-08', phase: 'waiting', isGenerating: true });
  assert.equal(ctrl.getMetrics().rendererMode, 'webgl');

  const primaryCanvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(primaryCanvas);

  let prevented = false;
  primaryCanvas.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(ctrl.getMetrics().rendererMode, '2d');

  const fallbackCanvas = env.doc.querySelector('canvas[data-ag-dynamic-bg-fallback="2d"]');
  assert.ok(fallbackCanvas);
  assert.notEqual(fallbackCanvas, primaryCanvas);
  assert.ok(fallbackCanvas.__ctx2dFillCalls > 0);
  assert.equal(primaryCanvas.style.visibility, 'hidden');

  const fillBeforeStep = fallbackCanvas.__ctx2dFillCalls;
  env.stepRaf(32);
  assert.ok(fallbackCanvas.__ctx2dFillCalls > fillBeforeStep);

  primaryCanvas.dispatchEvent({ type: 'webglcontextrestored' });
  assert.equal(ctrl.getMetrics().rendererMode, 'webgl');
  assert.equal(env.doc.querySelector('canvas[data-ag-dynamic-bg-fallback="2d"]'), null);
  assert.equal(primaryCanvas.style.visibility, '');
  ctrl.dispose();

  const cssEnv = createStrictDomEnv({ allowWebgl: true, allow2d: false });
  const cssStage = cssEnv.doc.createElement('div');
  cssStage.setAttribute('data-testid', 'conversation-view');
  const cssRow = cssEnv.doc.createElement('div');
  cssRow.setAttribute('data-testid', 'user-message');
  cssStage.appendChild(cssRow);
  cssEnv.doc.body.appendChild(cssStage);

  const cssCtrl = dynamicBgMod.createDynamicBgController({
    document: cssEnv.doc,
    window: cssEnv.win,
    nowMs: cssEnv.getNow,
    initialConfig: { dynamicBgEnabled: true, dynamicBgThinkingMode: 'every' },
    getIsLightTheme: () => false,
    getMainStageEl: () => cssStage
  });
  cssCtrl.start();
  cssCtrl.updateHostSignal({ route: 'conv-r6-08-css', phase: 'waiting', isGenerating: true });
  const cssCanvas = cssEnv.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  cssCanvas.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => { } });
  assert.equal(cssCtrl.getMetrics().rendererMode, 'css');
  assert.equal(cssCanvas.getAttribute('data-ag-dynbg-css-fallback'), 'true');
  assert.ok(cssCanvas.style.backgroundColor.length > 0);

  cssCanvas.dispatchEvent({ type: 'webglcontextrestored' });
  assert.equal(cssCtrl.getMetrics().rendererMode, 'webgl');
  assert.equal(cssCanvas.hasAttribute('data-ag-dynbg-css-fallback'), false);
  assert.equal(cssCanvas.style.backgroundImage, '');
  cssCtrl.dispose();
});

test('R6-08: webglcontextrestored in settled idle state synchronously repaints a static frame without leaving blank canvas', () => {
  const env = createStrictDomEnv({ allowWebgl: true, allow2d: true });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const welcomeEditor = env.doc.createElement('textarea');
  stage.appendChild(welcomeEditor);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    nowMs: env.getNow,
    initialConfig: { dynamicBgEnabled: true, dynamicBgDotDuration: 1.0 },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });

  ctrl.start();
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i += 1) {
    env.stepRaf(50);
  }
  const settledMetrics = ctrl.getMetrics();
  assert.equal(settledMetrics.entranceSettled, true);
  assert.equal(settledMetrics.rafActive, false);

  const primaryCanvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  primaryCanvas.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => { } });
  const fbCanvas = env.doc.querySelector('canvas[data-ag-dynamic-bg-fallback="2d"]');
  assert.ok(fbCanvas);
  assert.ok(fbCanvas.__ctx2dFillCalls > 0);

  const drawsBeforeRestore = primaryCanvas.__glDrawCalls;
  const viewportBeforeRestore = primaryCanvas.__glViewportCalls;
  const framesBeforeRestore = ctrl.getMetrics().frameCount;

  primaryCanvas.dispatchEvent({ type: 'webglcontextrestored' });

  assert.equal(ctrl.getMetrics().rendererMode, 'webgl');
  assert.ok(primaryCanvas.__glViewportCalls > viewportBeforeRestore);
  assert.ok(primaryCanvas.__glDrawCalls > drawsBeforeRestore);
  assert.ok(ctrl.getMetrics().frameCount > framesBeforeRestore);
  assert.equal(ctrl.getMetrics().rafActive, false);
  ctrl.dispose();
});

test('R6-08: dynamic-bg preview handles contextlost/restored, explicit loseContext on dispose, re-init and detach cleanup', () => {
  const env = createStrictDomEnv({ allowWebgl: true, allow2d: true });
  const dom1 = buildDynamicBgPreviewDom(env.doc);

  dynamicBgMod.initDynamicBgSettings(dom1.root, {
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true }
  });
  const pv1 = dom1.sec.__agDbgPreviewCtrl;
  assert.ok(pv1);
  assert.equal(pv1.getMetrics().rendererMode, 'webgl');
  assert.equal(env.doc.getListenerCount('visibilitychange'), 1);

  dom1.canvas.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => { } });
  assert.equal(pv1.getMetrics().rendererMode, '2d');
  const pvFallback = dom1.stage.querySelector('canvas[data-ag-dynamic-bg-fallback="2d"]');
  assert.ok(pvFallback);
  assert.ok(pvFallback.__ctx2dFillCalls > 0);

  const pvDrawsBefore = dom1.canvas.__glDrawCalls;
  dom1.canvas.dispatchEvent({ type: 'webglcontextrestored' });
  assert.equal(pv1.getMetrics().rendererMode, 'webgl');
  assert.equal(dom1.stage.querySelector('canvas[data-ag-dynamic-bg-fallback="2d"]'), null);
  assert.ok(dom1.canvas.__glDrawCalls > pvDrawsBefore);

  const loseBeforeReinit = env.stats.webglLoseContextCalls;
  const dom2 = buildDynamicBgPreviewDom(env.doc);
  dynamicBgMod.initDynamicBgSettings(dom2.root, {
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true }
  });
  const pv2 = dom2.sec.__agDbgPreviewCtrl;
  assert.ok(pv2);
  assert.equal(pv1.getMetrics().disposed, true);
  assert.equal(env.stats.webglLoseContextCalls, loseBeforeReinit + 1);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 1);

  const loseBeforeDetach = env.stats.webglLoseContextCalls;
  dom2.root.remove();
  assert.equal(pv2.getMetrics().disposed, true);
  assert.equal(env.stats.webglLoseContextCalls, loseBeforeDetach + 1);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 0);
});

test('R6-09: composer-glow main and preview dispose call WEBGL_lose_context only when not already lost', () => {
  const env = createStrictDomEnv({ allowWebgl: true, allow2d: true });
  const shell = env.doc.createElement('div');
  shell.className = 'surface-composer';
  shell.__rect = { left: 100, top: 500, width: 600, height: 80, right: 700, bottom: 580 };
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = 'hello';
  const sendBtn = env.doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'send-button');
  shell.appendChild(editor);
  shell.appendChild(sendBtn);
  env.doc.body.appendChild(shell);

  const ctrl1 = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    watchDocumentMutations: false
  });
  ctrl1.start();
  assert.equal(ctrl1.getInstanceCount(), 1);
  assert.equal(env.stats.webglLoseContextCalls, 0);
  ctrl1.dispose();
  assert.equal(env.stats.webglLoseContextCalls, 1);

  const ctrl2 = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    watchDocumentMutations: false
  });
  ctrl2.start();
  ctrl2.simulateContextLostForTest();
  const loseBeforeLostDispose = env.stats.webglLoseContextCalls;
  ctrl2.dispose();
  assert.equal(env.stats.webglLoseContextCalls, loseBeforeLostDispose);

  const pvStage = env.doc.createElement('div');
  pvStage.__rect = { left: 0, top: 0, width: 420, height: 140, right: 420, bottom: 140 };
  const pvShell = env.doc.createElement('div');
  pvShell.__rect = { left: 40, top: 30, width: 340, height: 80, right: 380, bottom: 110 };
  pvStage.appendChild(pvShell);
  env.doc.body.appendChild(pvStage);

  const pv1 = composerGlowMod.createComposerGlowPreview(pvStage, pvShell, {
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true }
  });
  const loseBeforePv1 = env.stats.webglLoseContextCalls;
  pv1.dispose();
  assert.equal(env.stats.webglLoseContextCalls, loseBeforePv1 + 1);

  const pv2 = composerGlowMod.createComposerGlowPreview(pvStage, pvShell, {
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true }
  });
  const pvCanvas = pvStage.querySelector('canvas[data-ag-cg-preview="webgl"]');
  pvCanvas.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => { } });
  const loseBeforePv2 = env.stats.webglLoseContextCalls;
  pv2.dispose();
  assert.equal(env.stats.webglLoseContextCalls, loseBeforePv2);
});

test('R6-09: composer-glow resets imeComposing on focusout, editor rebind and dispose so Enter burst never stays stuck', async () => {
  const env = createStrictDomEnv({ allowWebgl: true, allow2d: true });
  const shell = env.doc.createElement('div');
  shell.className = 'surface-composer';
  shell.__rect = { left: 100, top: 500, width: 600, height: 80, right: 700, bottom: 580 };
  const editor1 = env.doc.createElement('div');
  editor1.setAttribute('contenteditable', 'true');
  editor1.textContent = 'nihao';
  const sendBtn = env.doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'send-button');
  shell.appendChild(editor1);
  shell.appendChild(sendBtn);
  env.doc.body.appendChild(shell);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'on-send' },
    watchDocumentMutations: false
  });
  ctrl.start();
  const inst = ctrl.getInstancesForTest()[0];
  assert.ok(inst);

  await new Promise((r) => setTimeout(r, 380));

  shell.dispatchEvent({ type: 'compositionstart', target: editor1 });
  assert.equal(inst.getDebugState().imeComposing, true);
  shell.dispatchEvent({ type: 'keydown', key: 'Enter', target: editor1 });
  assert.equal(inst.getDebugState().sendActive, false);

  shell.dispatchEvent({ type: 'focusout', target: editor1 });
  assert.equal(inst.getDebugState().imeComposing, false);
  shell.dispatchEvent({ type: 'keydown', key: 'Enter', target: editor1 });
  assert.equal(inst.getDebugState().sendActive, true);

  inst.forceStopAndHide();
  await new Promise((r) => setTimeout(r, 380));

  shell.dispatchEvent({ type: 'compositionstart', target: editor1 });
  assert.equal(inst.getDebugState().imeComposing, true);
  editor1.remove();
  const editor2 = env.doc.createElement('div');
  editor2.setAttribute('contenteditable', 'true');
  editor2.textContent = 'second session';
  shell.appendChild(editor2);
  inst.rebindEditorObserver();
  assert.equal(inst.getDebugState().imeComposing, false);
  shell.dispatchEvent({ type: 'keydown', key: 'Enter', target: editor2 });
  assert.equal(inst.getDebugState().sendActive, true);

  shell.dispatchEvent({ type: 'compositionstart', target: editor2 });
  assert.equal(inst.getDebugState().imeComposing, true);
  ctrl.dispose();
  assert.equal(inst.getDebugState().imeComposing, false);
});

test('R6-11: typing-prediction-fx resets isComposing on blur and hidden stop paths', () => {
  const env = createStrictDomEnv({ allowWebgl: false, allow2d: true });
  const wrapper = env.doc.createElement('div');
  wrapper.__rect = { left: 100, top: 400, width: 600, height: 90, right: 700, bottom: 490 };
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = 'test';
  editor.__rect = { left: 112, top: 412, width: 576, height: 60, right: 688, bottom: 472 };
  wrapper.appendChild(editor);
  env.doc.body.appendChild(wrapper);

  const ctrl = typingFxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, triggerMode: 'always-focus' },
    getExtraEditors: () => [editor]
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(editor);
  assert.ok(sess);

  editor.dispatchEvent({ type: 'focus' });
  editor.dispatchEvent({ type: 'compositionstart' });
  assert.equal(sess.getStateForTest().isComposing, true);

  editor.dispatchEvent({ type: 'blur' });
  assert.equal(sess.getStateForTest().isComposing, false);

  editor.dispatchEvent({ type: 'focus' });
  editor.dispatchEvent({ type: 'compositionstart' });
  assert.equal(sess.getStateForTest().isComposing, true);

  ctrl.setChatViewHidden(true);
  assert.equal(sess.getStateForTest().isComposing, false);

  ctrl.setChatViewHidden(false);
  editor.dispatchEvent({ type: 'compositionstart' });
  assert.equal(sess.getStateForTest().isComposing, true);

  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(sess.getStateForTest().isComposing, false);

  ctrl.dispose();
});

test('R6-11: typing-prediction-fx preview cleans up on re-init/detach, guards async model load on disconnect, and supports legacy matchMedia addListener/removeListener', async () => {
  const env = createStrictDomEnv({ allowWebgl: false, allow2d: true });
  let legacyListener = null;
  let legacyAddCalls = 0;
  let legacyRemoveCalls = 0;
  env.win.matchMedia = () => ({
    matches: false,
    addListener: (fn) => { legacyAddCalls += 1; legacyListener = fn; },
    removeListener: (fn) => { if (fn === legacyListener) { legacyRemoveCalls += 1; legacyListener = null; } }
  });

  const fxCtrl = typingFxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true }
  });
  fxCtrl.start();
  assert.equal(legacyAddCalls, 1);
  assert.equal(fxCtrl.getMetrics().reducedMotion, false);
  legacyListener({ matches: true });
  assert.equal(fxCtrl.getMetrics().reducedMotion, true);
  fxCtrl.dispose();
  assert.equal(legacyRemoveCalls, 1);

  const dom1 = buildTypingPreviewDom(env.doc);
  let resolveModels = null;
  const deferredModels = new Promise((resolve) => { resolveModels = resolve; });

  typingFxMod.initTypingPredictionSettings(dom1.root, {
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, predictEnabled: true, predictBackend: 'external_models' },
    loadExternalModels: () => deferredModels
  });
  const pv1 = dom1.sec.__agTfxPreviewCtrl;
  assert.ok(pv1);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 1);

  dom1.sec.__agTfxLastCfg = typingFxMod.normalizeTypingPredictionFxConfig({
    enabled: true,
    predictEnabled: true,
    predictBackend: 'external_models'
  });
  dom1.sec.__agTfxTriggerLoadModels();

  const dom2 = buildTypingPreviewDom(env.doc);
  typingFxMod.initTypingPredictionSettings(dom2.root, {
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true }
  });
  const pv2 = dom2.sec.__agTfxPreviewCtrl;
  assert.ok(pv2);
  assert.equal(pv1.getMetrics().disposed, true);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 1);

  dom1.root.remove();
  resolveModels({
    providers: [{ id: 'p1', name: 'P1', enabled: true, models: [{ id: 'm1', label: 'M1', enabled: true }] }]
  });
  await deferredModels;
  await new Promise((r) => setImmediate(r));
  assert.notEqual(dom1.sec.__agTfxExternalModelsLoaded, true);
  assert.equal(dom1.selExt.children.length, 0);

  dom2.root.remove();
  assert.equal(pv2.getMetrics().disposed, true);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 0);
});
