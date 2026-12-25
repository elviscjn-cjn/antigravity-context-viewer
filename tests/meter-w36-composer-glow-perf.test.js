'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const composerGlowMod = require('../src/renderer/composer-glow.js');

function createPerfMockEnv(opts = {}) {
  let nowMs = Number.isFinite(opts.startMs) ? opts.startMs : 1000;
  let rafSeq = 1;
  let timerSeq = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const counters = {
    bcrCalls: 0,
    computedStyleCalls: 0,
    shellQuerySelectorCalls: 0,
    editorQuerySelectorCalls: 0,
    glDrawCalls: 0,
    viewportHistory: []
  };

  function createEl(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    const styleMap = new Map();

    const styleProxy = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'setProperty') return (k, v) => { styleMap.set(String(k), String(v)); };
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => { styleMap.delete(String(k)); };
        return styleMap.get(String(prop)) || '';
      },
      set(_target, prop, val) {
        styleMap.set(String(prop), String(val));
        return true;
      }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      children: [],
      hidden: false,
      disabled: false,
      width: 0,
      height: 0,
      value: '',
      _textContent: '',
      _firstChildOverride: undefined,
      _rect: { left: 120, top: 620, width: 640, height: 96, right: 760, bottom: 716 },
      style: styleProxy,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get firstChild() {
        if (el._firstChildOverride !== undefined) return el._firstChildOverride;
        return el.children[0] || null;
      },
      get firstElementChild() { return el.children[0] || null; },
      get childElementCount() { return el.children.length; },
      get textContent() {
        if (el.children.length === 0) return el._textContent;
        return el._textContent + el.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._textContent = String(v ?? '');
        el.children = [];
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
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
        return String(sel || '').split(',').some((part) => {
          const s = part.trim();
          if (!s) return false;
          if (s.startsWith('#')) return el.id === s.slice(1);
          if (s.startsWith('.')) return s.split('.').filter(Boolean).every((c) => classes.has(c));
          if (s.startsWith('[') && s.endsWith(']')) {
            const inner = s.slice(1, -1);
            const eqIdx = inner.indexOf('=');
            if (eqIdx === -1) return attrs.has(inner);
            const kRaw = inner.slice(0, eqIdx).trim();
            const op = kRaw.endsWith('*') ? '*=' : (kRaw.endsWith('^') ? '^=' : '=');
            const key = op === '=' ? kRaw : kRaw.slice(0, -1);
            let valRaw = inner.slice(eqIdx + 1).trim();
            const ci = /\s+i$/.test(valRaw);
            valRaw = valRaw.replace(/\s+i$/, '').replace(/^["']|["']$/g, '');
            const actual = attrs.get(key);
            if (actual == null) return false;
            const a = ci ? actual.toLowerCase() : actual;
            const b = ci ? valRaw.toLowerCase() : valRaw;
            if (op === '*=') return a.includes(b);
            if (op === '^=') return a.startsWith(b);
            return a === b;
          }
          const tagMatch = s.match(/^([a-zA-Z0-9_-]+)(.*)$/);
          if (tagMatch) {
            if (el.tagName !== tagMatch[1].toUpperCase()) return false;
            if (!tagMatch[2]) return true;
            return el.matches(tagMatch[2]);
          }
          return false;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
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
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        counters.bcrCalls += 1;
        return { ...el._rect };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const eventObj = ev || {};
        if (!eventObj.target) eventObj.target = el;
        const set = listeners.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(eventObj);
        }
        return true;
      }
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _listeners: new Map(),
    createElement(tag) { return createEl(tag); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, new Set());
      doc._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc._listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = doc._listeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };
  doc.documentElement = createEl('html');
  doc.head = createEl('head');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    devicePixelRatio: Number.isFinite(opts.dpr) ? opts.dpr : 2,
    performance: { now: () => nowMs },
    _listeners: new Map(),
    getComputedStyle(el) {
      counters.computedStyleCalls += 1;
      return {
        display: el.style.display || 'block',
        visibility: 'visible',
        opacity: '1',
        position: el.style.position || 'static',
        zIndex: el.style.zIndex || 'auto',
        transform: el.style.transform || 'none',
        filter: 'none',
        backdropFilter: 'none',
        perspective: 'none',
        contain: 'none',
        willChange: 'auto',
        borderTopLeftRadius: el.style.borderRadius || '22px',
        borderRadius: el.style.borderRadius || '22px',
        backgroundColor: el.style.backgroundColor || 'rgb(32, 32, 34)',
        borderTopWidth: '1px'
      };
    },
    matchMedia() {
      return { matches: Boolean(opts.reducedMotion), addEventListener() { }, removeEventListener() { } };
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = timerSeq++;
      const delay = Math.max(0, Number(ms) || 0);
      timerQueue.set(id, { cb, at: nowMs + delay, delay });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!win._listeners.has(type)) win._listeners.set(type, new Set());
      win._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      win._listeners.get(type)?.delete(fn);
    }
  };
  doc.defaultView = win;

  function makeMockGl() {
    return {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      COLOR_BUFFER_BIT: 8,
      TRIANGLES: 9,
      isContextLost: () => false,
      getExtension: () => ({ loseContext() { } }),
      createShader: () => ({}),
      shaderSource() { },
      compileShader() { },
      getShaderParameter: () => true,
      deleteShader() { },
      createProgram: () => ({}),
      attachShader() { },
      linkProgram() { },
      getProgramParameter: () => true,
      useProgram() { },
      deleteProgram() { },
      createBuffer: () => ({}),
      bindBuffer() { },
      bufferData() { },
      deleteBuffer() { },
      getAttribLocation: () => 0,
      enableVertexAttribArray() { },
      vertexAttribPointer() { },
      getUniformLocation: (_p, name) => ({ name }),
      viewport(x, y, w, h) { counters.viewportHistory.push({ x, y, w, h }); },
      clearColor() { },
      clear() { },
      uniform2f() { },
      uniform1f() { },
      uniform4f() { },
      drawArrays() { counters.glDrawCalls += 1; }
    };
  }

  function buildComposer(initialText = '') {
    const shell = doc.createElement('div');
    shell.className = 'surface-composer';
    shell.style.borderRadius = '22px';
    shell.style.backgroundColor = 'rgb(32, 32, 34)';
    shell._rect = { left: 120, top: 620, width: 640, height: 96, right: 760, bottom: 716 };

    const editor = doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = initialText;

    const sendBtn = doc.createElement('button');
    sendBtn.setAttribute('data-testid', 'send-button');
    sendBtn.setAttribute('aria-label', 'Send message (Enter)');

    shell.appendChild(editor);
    shell.appendChild(sendBtn);
    doc.body.appendChild(shell);

    const origShellQs = shell.querySelector.bind(shell);
    shell.querySelector = (sel) => {
      counters.shellQuerySelectorCalls += 1;
      return origShellQs(sel);
    };
    const origEditorQs = editor.querySelector.bind(editor);
    editor.querySelector = (sel) => {
      counters.editorQuerySelectorCalls += 1;
      return origEditorQs(sel);
    };
    return { shell, editor, sendBtn };
  }

  function flushDueTimers() {
    let progressed = true;
    while (progressed) {
      progressed = false;
      const due = Array.from(timerQueue.entries()).filter(([, item]) => nowMs >= item.at);
      if (due.length === 0) break;
      progressed = true;
      for (const [id, item] of due) {
        timerQueue.delete(id);
        item.cb();
      }
    }
  }

  function stepFrames(count, dtMs = 16.67) {
    for (let i = 0; i < count; i += 1) {
      nowMs += dtMs;
      flushDueTimers();
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb(nowMs);
    }
  }

  function advanceTimeOnly(totalMs, stepMs = 50) {
    let remain = totalMs;
    while (remain > 0) {
      const inc = Math.min(stepMs, remain);
      nowMs += inc;
      remain -= inc;
      flushDueTimers();
    }
  }

  function resetCounters() {
    counters.bcrCalls = 0;
    counters.computedStyleCalls = 0;
    counters.shellQuerySelectorCalls = 0;
    counters.editorQuerySelectorCalls = 0;
    counters.glDrawCalls = 0;
    counters.viewportHistory.length = 0;
  }

  return {
    doc,
    win,
    counters,
    rafQueue,
    timerQueue,
    makeMockGl,
    buildComposer,
    stepFrames,
    advanceTimeOnly,
    resetCounters,
    getNow: () => nowMs
  };
}

test('W36-01: onInput 同步事件栈零强制布局回流，几何同步合并到节流 rAF，且非删除输入跳过昂贵全子树扫描', () => {
  const env = createPerfMockEnv({ dpr: 2, startMs: 1000 });
  const { shell, editor } = env.buildComposer('');

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => env.makeMockGl(),
    watchDocumentMutations: false
  });
  ctrl.start();

  env.stepFrames(2, 16.67);
  env.resetCounters();

  const pNode = env.doc.createElement('p');
  const spanNode = env.doc.createElement('span');
  spanNode.textContent = 'hello';
  pNode.appendChild(spanNode);
  editor.appendChild(pNode);

  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'insertText', data: 'o' });

  assert.equal(env.counters.bcrCalls, 0);
  assert.equal(env.counters.computedStyleCalls, 0);
  assert.equal(env.counters.editorQuerySelectorCalls, 0);
  assert.equal(env.counters.shellQuerySelectorCalls, 0);

  const inst = ctrl.getInstancesForTest()[0];
  assert.equal(inst.getDebugState().pendingInputGeoCheck, true);
  assert.equal(inst.getDebugState().lastTypingInputAt, env.getNow());
  assert.equal(inst.getDebugState().hasText, true);

  shell._rect = { left: 120, top: 596, width: 640, height: 120, right: 760, bottom: 716 };
  env.stepFrames(1, 16.67);
  assert.equal(inst.getDebugState().pendingInputGeoCheck, false);
  assert.equal(inst.getDebugState().rect.height, 120);
  assert.ok(env.counters.bcrCalls >= 1);

  env.resetCounters();
  for (let i = 0; i < 12; i += 1) {
    shell.dispatchEvent({ type: 'input', target: editor, inputType: 'insertText', data: 'a' });
  }
  assert.equal(env.counters.bcrCalls, 0);
  assert.equal(env.counters.computedStyleCalls, 0);
  assert.equal(env.counters.editorQuerySelectorCalls, 0);
  assert.equal(env.counters.shellQuerySelectorCalls, 0);
  assert.equal(inst.getDebugState().pendingInputGeoCheck, true);

  shell._rect = { left: 120, top: 572, width: 640, height: 144, right: 760, bottom: 716 };
  env.stepFrames(3, 16.67);
  assert.equal(env.counters.bcrCalls, 0);

  env.stepFrames(8, 16.67);
  assert.equal(inst.getDebugState().pendingInputGeoCheck, false);
  assert.equal(inst.getDebugState().rect.height, 144);
  assert.ok(env.counters.bcrCalls <= 2);

  editor.textContent = '';
  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'deleteContentBackward', data: null });
  assert.equal(inst.getDebugState().hasText, false);

  env.stepFrames(180, 16.67);
  assert.equal(ctrl.getMetrics().rafRunning, false);

  ctrl.dispose();
});

test('W36-02: 外扩流光画布 DPR 收敛上限 1.5，2x/3x Retina 显存与像素填充直降 43.75%~75.00%', () => {
  assert.equal(composerGlowMod.COMPOSER_GLOW_MAX_DPR, 1.5);
  const pad = composerGlowMod.COMPOSER_GLOW_PAD_CSS;
  const cssW = 640 + pad * 2;
  const cssH = 96 + pad * 2;

  const measureAtDpr = (dprVal) => {
    const env = createPerfMockEnv({ dpr: dprVal, startMs: 1000 });
    const { shell } = env.buildComposer('hello');
    const ctrl = composerGlowMod.createComposerGlowController({
      document: env.doc,
      window: env.win,
      initialConfig: { enabled: true, trigger: 'always', style: 'comet' },
      getExtraComposers: () => [shell],
      canvasContextFactory: () => env.makeMockGl(),
      watchDocumentMutations: false
    });
    ctrl.start();
    const inst = ctrl.getInstancesForTest()[0];
    const canvas = inst.getCanvas();
    const st = inst.getDebugState();

    const prevStage = env.doc.createElement('div');
    const prevShell = env.doc.createElement('div');
    prevStage._rect = { left: 0, top: 0, width: 640, height: 156, right: 640, bottom: 156 };
    prevShell._rect = { left: 68, top: 40, width: 504, height: 76, right: 572, bottom: 116 };
    prevStage.appendChild(prevShell);
    env.doc.body.appendChild(prevStage);
    const preview = composerGlowMod.createComposerGlowPreview(prevStage, prevShell, {
      document: env.doc,
      window: env.win,
      initialConfig: { enabled: true },
      canvasContextFactory: () => env.makeMockGl()
    });
    preview.setActive(true);
    const previewCanvas = prevStage.querySelector('canvas[data-ag-cg-preview="webgl"]');
    const result = {
      effectiveDpr: st.dpr,
      width: canvas.width,
      height: canvas.height,
      pixels: canvas.width * canvas.height,
      previewWidth: previewCanvas.width,
      previewHeight: previewCanvas.height
    };
    preview.dispose();
    ctrl.dispose();
    return result;
  };

  const r1 = measureAtDpr(1);
  const r125 = measureAtDpr(1.25);
  const r2 = measureAtDpr(2);
  const r3 = measureAtDpr(3);

  assert.equal(r1.effectiveDpr, 1);
  assert.equal(r125.effectiveDpr, 1.25);
  assert.equal(r2.effectiveDpr, 1.5);
  assert.equal(r3.effectiveDpr, 1.5);

  const baselinePixels2x = Math.round(cssW * 2) * Math.round(cssH * 2);
  const baselinePixels3x = Math.round(cssW * 3) * Math.round(cssH * 3);
  const reductionPct2x = Math.round((1 - r2.pixels / baselinePixels2x) * 10000) / 100;
  const reductionPct3x = Math.round((1 - r3.pixels / baselinePixels3x) * 10000) / 100;

  assert.equal(r2.width, Math.round(cssW * 1.5));
  assert.equal(r2.height, Math.round(cssH * 1.5));
  assert.equal(r3.width, Math.round(cssW * 1.5));
  assert.equal(r3.height, Math.round(cssH * 1.5));
  assert.equal(r3.previewWidth, Math.round((504 + 52 * 2) * 1.5));
  assert.equal(r3.previewHeight, Math.round((76 + 52 * 2) * 1.5));
  assert.equal(reductionPct2x, 43.75);
  assert.equal(reductionPct3x, 75);
});

test('W36-03: 空闲隐藏 1500ms 后离屏画布收缩至 1x1 归还显存，提前唤醒取消回收，唤醒后无缝恢复完整尺寸', async () => {
  assert.equal(composerGlowMod.COMPOSER_GLOW_IDLE_RECLAIM_MS, 1500);
  const env = createPerfMockEnv({ dpr: 2, startMs: 1000 });
  const { shell, editor } = env.buildComposer('initial text');

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => env.makeMockGl(),
    watchDocumentMutations: false
  });
  ctrl.start();
  env.stepFrames(10, 16.67);

  const inst = ctrl.getInstancesForTest()[0];
  const canvas = inst.getCanvas();
  const fullW = canvas.width;
  const fullH = canvas.height;
  assert.equal(fullW, Math.round((640 + 256) * 1.5));
  assert.equal(fullH, Math.round((96 + 256) * 1.5));

  editor.textContent = '';
  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'deleteContentBackward' });
  let fadeGuard = 0;
  while (canvas.style.display !== 'none' && fadeGuard < 200) {
    env.stepFrames(1, 16.67);
    fadeGuard += 1;
  }
  assert.equal(canvas.style.display, 'none');
  assert.equal(inst.getDebugState().idleReclaimTimerActive, true);

  env.advanceTimeOnly(900, 100);
  assert.equal(canvas.width, fullW);
  editor.textContent = 'wake early';
  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'insertText', data: 'y' });
  assert.equal(inst.getDebugState().idleReclaimTimerActive, false);
  env.advanceTimeOnly(1200, 100);
  assert.equal(canvas.width, fullW);
  assert.equal(inst.getDebugState().vramReclaimed, false);

  env.stepFrames(10, 16.67);
  editor.textContent = '';
  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'deleteContentBackward' });
  fadeGuard = 0;
  while (canvas.style.display !== 'none' && fadeGuard < 200) {
    env.stepFrames(1, 16.67);
    fadeGuard += 1;
  }
  assert.equal(canvas.style.display, 'none');
  assert.equal(canvas.width, fullW);
  env.counters.viewportHistory.length = 0;

  env.advanceTimeOnly(1400, 50);
  assert.equal(canvas.width, fullW);
  env.advanceTimeOnly(150, 50);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(inst.getDebugState().vramReclaimed, true);
  assert.equal(inst.getDebugState().idleReclaimTimerActive, false);
  assert.ok(env.counters.viewportHistory.some((vp) => vp.w === 1 && vp.h === 1));

  env.resetCounters();
  editor.textContent = 'back again';
  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'insertText', data: 'n' });
  assert.equal(env.counters.bcrCalls, 0);
  assert.equal(env.counters.computedStyleCalls, 0);

  env.stepFrames(2, 16.67);
  assert.equal(canvas.width, fullW);
  assert.equal(canvas.height, fullH);
  assert.equal(inst.getDebugState().vramReclaimed, false);
  assert.ok(env.counters.glDrawCalls >= 1);
  assert.ok(env.counters.viewportHistory.some((vp) => vp.w === fullW && vp.h === fullH));

  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'on-focus' });
  env.doc.activeElement = null;
  shell.dispatchEvent({ type: 'focusout', target: editor });
  await Promise.resolve();
  fadeGuard = 0;
  while (canvas.style.display !== 'none' && fadeGuard < 200) {
    env.stepFrames(1, 16.67);
    fadeGuard += 1;
  }
  env.advanceTimeOnly(1550, 50);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);

  env.doc.activeElement = editor;
  shell.dispatchEvent({ type: 'focusin', target: editor });
  assert.equal(canvas.width, fullW);
  assert.equal(canvas.height, fullH);
  assert.equal(inst.getDebugState().vramReclaimed, false);

  ctrl.dispose();
  assert.equal(env.timerQueue.size, 0);
});

test('W36-04: 思考态静默期帧间隔协同降频至 56ms，打字或发送脉冲当帧恢复 33ms 并在 600ms 后自动回落', () => {
  assert.equal(composerGlowMod.COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS, 33);
  assert.equal(composerGlowMod.COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS, 56);
  assert.equal(composerGlowMod.COMPOSER_GLOW_THINKING_TYPING_GRACE_MS, 600);

  const env = createPerfMockEnv({ dpr: 2, startMs: 1000 });
  const { shell, editor } = env.buildComposer('active text');

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => env.makeMockGl(),
    watchDocumentMutations: false
  });
  ctrl.start();
  env.stepFrames(40, 8.333);

  env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
  assert.equal(ctrl.getMetrics().thinkingQuietActive, true);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 56);

  ctrl.resetMetrics();
  env.stepFrames(120, 8.333);
  const quietMetrics = ctrl.getMetrics();
  assert.ok(quietMetrics.drawCount <= 18);
  assert.ok(quietMetrics.drawCount >= 15);
  assert.ok(quietMetrics.avgFrameIntervalMs >= 55);

  shell.dispatchEvent({ type: 'input', target: editor, inputType: 'insertText', data: '!' });
  assert.equal(ctrl.getMetrics().thinkingQuietActive, false);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 33);
  assert.equal(env.rafQueue.size > 0, true);

  ctrl.resetMetrics();
  env.stepFrames(60, 8.333);
  const typingMetrics = ctrl.getMetrics();
  assert.ok(typingMetrics.drawCount >= 13);
  assert.ok(typingMetrics.avgFrameIntervalMs <= 40);

  env.stepFrames(30, 8.333);
  assert.equal(ctrl.getMetrics().thinkingQuietActive, true);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 56);

  ctrl.resetMetrics();
  env.stepFrames(120, 8.333);
  const postTypingQuiet = ctrl.getMetrics();
  assert.ok(postTypingQuiet.drawCount <= 18);
  assert.ok(postTypingQuiet.avgFrameIntervalMs >= 55);

  ctrl.triggerSendBurstForTest();
  assert.equal(ctrl.getMetrics().thinkingQuietActive, false);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 33);

  ctrl.resetMetrics();
  env.stepFrames(90, 8.333);
  const sendMetrics = ctrl.getMetrics();
  assert.ok(sendMetrics.drawCount >= 20);
  assert.ok(sendMetrics.avgFrameIntervalMs <= 40);

  env.stepFrames(30, 8.333);
  assert.equal(ctrl.getMetrics().thinkingQuietActive, true);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 56);

  env.doc.documentElement.removeAttribute('data-ag-thinking-active');
  assert.equal(ctrl.getMetrics().thinkingQuietActive, false);
  assert.equal(ctrl.getMetrics().effectiveMinFrameIntervalMs, 33);

  ctrl.dispose();
});
