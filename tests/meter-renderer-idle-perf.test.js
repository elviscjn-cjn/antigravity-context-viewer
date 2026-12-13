'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const typingFxMod = require('../src/renderer/typing-prediction-fx');
const composerGlowMod = require('../src/renderer/composer-glow');
const pluginGateMod = require('../src/renderer/plugin-gate');

function makeMockCanvas2d() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return {
    save: noop, restore: noop, clearRect: noop, setTransform: noop,
    translate: noop, scale: noop, rotate: noop, rect: noop, ellipse: noop, clip: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, arc: noop, roundRect: noop, fill: noop, stroke: noop,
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

function makeMockWebGL() {
  const noop = () => {};
  return {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, COLOR_BUFFER_BIT: 8, TRIANGLES: 9,
    createShader: () => ({}),
    shaderSource: noop,
    compileShader: noop,
    getShaderParameter: () => true,
    deleteShader: noop,
    createProgram: () => ({}),
    attachShader: noop,
    linkProgram: noop,
    getProgramParameter: () => true,
    deleteProgram: noop,
    useProgram: noop,
    createBuffer: () => ({}),
    bindBuffer: noop,
    bufferData: noop,
    deleteBuffer: noop,
    getAttribLocation: () => 0,
    enableVertexAttribArray: noop,
    vertexAttribPointer: noop,
    getUniformLocation: () => ({}),
    viewport: noop,
    clearColor: noop,
    clear: noop,
    uniform1f: noop,
    uniform2f: noop,
    uniform4f: noop,
    drawArrays: noop,
    isContextLost: () => false
  };
}

function makeMockElement(tag, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();
  const children = [];
  const style = {
    setProperty(k, v) { this[k] = v; },
    removeProperty(k) { delete this[k]; }
  };
  const el = {
    nodeType: 1,
    tagName: String(tag || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    parentNode: null,
    children,
    style,
    hidden: false,
    isConnected: true,
    textContent: '',
    width: 0,
    height: 0,
    classList: {
      add: (...c) => c.forEach(x => classSet.add(x)),
      remove: (...c) => c.forEach(x => classSet.delete(x)),
      contains: (c) => classSet.has(c)
    },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    appendChild(child) {
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = true;
      children.push(child);
      return child;
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
      }
      el.parentElement = null;
      el.parentNode = null;
      el.isConnected = false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      listeners.get(ev)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = listeners.get(ev.type);
      if (list) for (const fn of Array.from(list)) fn(ev);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    contains: (node) => node === el || children.includes(node),
    getBoundingClientRect: () => ({ left: 100, top: 600, width: 640, height: 120, right: 740, bottom: 720 }),
    getContext: (type) => (type === '2d' ? makeMockCanvas2d() : makeMockWebGL())
  };
  return el;
}

test('typing-prediction-fx: 聚焦静止稳态后自动停止 rAF，且 500Hz 高刷屏不超 60fps', () => {
  let now = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    documentElement: null,
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return makeMockElement(tag, doc); },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: (sel) => (String(sel || '').includes('contenteditable') ? [editorEl] : []),
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { this.listeners.get(ev)?.delete(fn); }
  };
  doc.head = makeMockElement('head', doc);
  doc.body = makeMockElement('body', doc);
  doc.documentElement = makeMockElement('html', doc);
  const hostParent = makeMockElement('div', doc);
  const editorEl = makeMockElement('div', doc);
  editorEl.setAttribute('contenteditable', 'true');
  editorEl.isContentEditable = true;
  hostParent.appendChild(editorEl);
  doc.body.appendChild(hostParent);
  doc.activeElement = editorEl;

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1920,
    innerHeight: 1080,
    screenX: 0,
    screenY: 0,
    performance: { now: () => now },
    getComputedStyle: () => ({ position: 'relative', display: 'block', visibility: 'visible', opacity: '1', fontSize: '14px', lineHeight: '21px' }),
    getSelection: () => ({
      rangeCount: 1,
      isCollapsed: true,
      anchorNode: editorEl,
      focusNode: editorEl,
      getRangeAt: () => ({
        collapsed: true,
        startContainer: editorEl,
        startOffset: 0,
        cloneRange: () => ({
          getClientRects: () => [{ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 }],
          getBoundingClientRect: () => ({ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 })
        }),
        getClientRects: () => [{ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 }],
        getBoundingClientRect: () => ({ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 })
      })
    }),
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout,
    clearTimeout,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  doc.defaultView = win;

  const ctrl = typingFxMod.createTypingPredictionFxController({
    document: doc,
    window: win,
    initialConfig: { enabled: true, triggerMode: 'always', particleDensity: 0 },
    discoverEditors: () => [editorEl],
    watchDocumentMutations: false
  });
  ctrl.start();
  editorEl.dispatchEvent({ type: 'focus' });

  // 模拟 500Hz 高刷屏（每 2ms 触发一帧）推进 2 秒，无任何输入与光标移动
  for (let step = 0; step < 1000; step++) {
    now += 2;
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) cb(now);
  }

  const mAfterIdle = ctrl.getMetrics();
  const instAfterIdle = mAfterIdle.instances?.[0] || {};
  assert.equal(mAfterIdle.activeRafCount, 0, `聚焦静止稳态后应自动停帧停止 rAF，当前 activeRafCount=${mAfterIdle.activeRafCount}, framesRendered=${instAfterIdle.framesRendered}`);
  assert.ok((instAfterIdle.framesRendered || 0) < 90, `2 秒静止内渲染帧数不应按 500Hz 爆画，实际 framesRendered=${instAfterIdle.framesRendered}`);

  // 触发输入事件后应立即重新唤醒绘制
  editorEl.dispatchEvent({ type: 'input' });
  const pendingInput = Array.from(rafQueue.entries());
  rafQueue.clear();
  for (const [, cb] of pendingInput) cb(now + 16);
  const mAfterInput = ctrl.getMetrics();
  assert.ok(mAfterInput.activeRafCount > 0, '新输入后应立即唤醒 rAF');
  ctrl.dispose();
});

test('composer-glow: 500Hz 高刷屏空闲常驻自动限帧降频，窗口隐藏立即 0 帧', () => {
  let now = 2000;
  let nextRafId = 1;
  const rafQueue = new Map();
  let nextTimerId = 1;
  const timerQueue = new Map();

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    documentElement: null,
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return makeMockElement(tag, doc); },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { this.listeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const s = this.listeners.get(ev.type);
      if (s) for (const fn of Array.from(s)) fn(ev);
    }
  };
  doc.head = makeMockElement('head', doc);
  doc.body = makeMockElement('body', doc);
  doc.documentElement = makeMockElement('html', doc);

  const shell = makeMockElement('div', doc);
  shell.setAttribute('data-testid', 'composer');
  const editor = makeMockElement('div', doc);
  editor.setAttribute('contenteditable', 'true');
  editor.isContentEditable = true;
  const btn = makeMockElement('button', doc);
  shell.appendChild(editor);
  shell.appendChild(btn);
  shell.querySelector = (sel) => (sel.includes('contenteditable') ? editor : (sel.includes('button') ? btn : null));
  doc.body.appendChild(shell);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1920,
    innerHeight: 1080,
    screenX: 0,
    screenY: 0,
    performance: { now: () => now },
    getComputedStyle: () => ({
      position: 'static', display: 'block', visibility: 'visible', opacity: '1',
      borderTopLeftRadius: '16px', backgroundColor: 'rgb(20, 20, 22)', borderTopWidth: '1px',
      zIndex: 'auto', transform: 'none', filter: 'none', backdropFilter: 'none'
    }),
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(cb, ms) {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, at: now + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timerQueue.delete(id); },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  doc.defaultView = win;

  const ctrl = composerGlowMod.createComposerGlowController({
    document: doc,
    window: win,
    initialConfig: { enabled: true, trigger: 'always', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => makeMockWebGL(),
    watchDocumentMutations: false
  });
  ctrl.start();

  // 模拟 500Hz 高刷屏推进 2000ms（1000 次 2ms tick）
  for (let step = 0; step < 1000; step++) {
    now += 2;
    for (const [tid, item] of Array.from(timerQueue.entries())) {
      if (now >= item.at) {
        timerQueue.delete(tid);
        item.cb();
      }
    }
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) cb(now);
  }

  const mIdle = ctrl.getMetrics();
  assert.ok(mIdle.drawCount > 10, '常驻流光仍应正常渲染动画');
  assert.ok(
    mIdle.drawCount <= 90,
    `500Hz 屏上 2 秒空闲常驻流光应限帧降频至 <= 90 次绘制，实际 drawCount=${mIdle.drawCount}`
  );

  // 窗口隐藏时立即停帧，后续 1 秒内绘制增量必须为 0
  const drawsBeforeHide = mIdle.drawCount;
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  for (let step = 0; step < 500; step++) {
    now += 2;
    for (const [tid, item] of Array.from(timerQueue.entries())) {
      if (now >= item.at) {
        timerQueue.delete(tid);
        item.cb();
      }
    }
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) cb(now);
  }
  const mHidden = ctrl.getMetrics();
  assert.equal(mHidden.drawCount, drawsBeforeHide, '窗口隐藏后 composer-glow 不应继续绘制');
  assert.equal(mHidden.rafRunning, false, '窗口隐藏后 rafRunning 应为 false');
  ctrl.dispose();
});

test('plugin-gate 与 main.js: 窗口隐藏暂停轮询、轨迹与状态读取记忆化、空闲 DOM 巡检降频', async () => {
  // 1. plugin-gate 隐藏时跳过 pollOnce 自动轮询
  let fetchCount = 0;
  let hiddenFlag = true;
  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    isPageHidden: () => hiddenFlag,
    fetchState: async () => { fetchCount += 1; return { enabled: true }; }
  });
  gate.startPolling({ intervalMs: 400, immediate: false });
  await new Promise(r => setTimeout(r, 900));
  assert.equal(fetchCount, 0, `窗口隐藏时 plugin-gate 定时轮询应暂停，实际 fetchCount=${fetchCount}`);
  hiddenFlag = false;
  await gate.pollOnce();
  assert.equal(fetchCount, 1);
  gate.destroy();

  // 2. 验证 main.js 包含引用记忆化、隐藏暂停与空闲降频逻辑
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /cachedHostLiveTrajectoryState/, 'readHostLiveTrajectoryState 应做 Redux 引用记忆化');
  assert.match(mainSrc, /cachedSessionStatusRawJson/, 'readSessionStatusMap 应做 localStorage 字符串记忆化');
  assert.match(mainSrc, /if\s*\(\s*isWindowMinimizedOrHidden\(\)\s*\)\s*\{[\s\S]{0,220}return;/, 'tick() 在窗口隐藏或最小化时应暂停巡检与轮询');
});
