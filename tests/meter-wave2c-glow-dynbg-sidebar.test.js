'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const quickPinMod = require('../src/renderer/sidebar-quick-pin.js');
const sidebarStatusMod = require('../src/renderer/sidebar-status.js');

function createDatasetProxy(attrsMap) {
  const toAttr = (prop) => `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
  return new Proxy({}, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      return attrsMap.get(toAttr(prop));
    },
    set(_target, prop, value) {
      attrsMap.set(toAttr(prop), String(value));
      return true;
    },
    has(_target, prop) {
      return attrsMap.has(toAttr(prop));
    },
    deleteProperty(_target, prop) {
      attrsMap.delete(toAttr(prop));
      return true;
    },
    ownKeys() {
      const keys = [];
      for (const k of attrsMap.keys()) {
        if (!k.startsWith('data-')) continue;
        keys.push(k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()));
      }
      return keys;
    },
    getOwnPropertyDescriptor(_target, prop) {
      const attr = toAttr(prop);
      if (!attrsMap.has(attr)) return undefined;
      return { configurable: true, enumerable: true, value: attrsMap.get(attr) };
    }
  });
}

function createElement(tagName, ownerDoc, opts = {}) {
  const attrs = new Map();
  const classes = new Set();
  const styleProps = new Map();
  const listeners = new Map();
  const children = [];
  const styleWrites = [];
  let qsCalls = 0;
  let qsaCalls = 0;

  const styleProxy = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'setProperty') return (k, v) => { styleProps.set(String(k), String(v)); styleWrites.push([String(k), String(v)]); };
      if (prop === 'removeProperty') return (k) => { styleProps.delete(String(k)); };
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_t, prop, val) {
      styleProps.set(String(prop), String(val));
      styleWrites.push([String(prop), String(val)]);
      return true;
    }
  });

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    children,
    style: styleProxy,
    styleProps,
    styleWrites,
    dataset: createDatasetProxy(attrs),
    hidden: false,
    disabled: false,
    tabIndex: -1,
    type: '',
    width: 0,
    height: 0,
    value: '',
    _textContent: '',
    _innerHTML: '',
    _rect: opts.rect || { left: 120, top: 620, width: 640, height: 96, right: 760, bottom: 716 },
    __rect: opts.rect || { left: 120, top: 620, width: 640, height: 96, right: 760, bottom: 716 },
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
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c);
          return true;
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return Boolean(force);
      }
    },
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    get lastElementChild() { return children[children.length - 1] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
    },
    get previousElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx > 0 ? (el.parentElement.children[idx - 1] || null) : null;
    },
    get textContent() {
      if (children.length === 0) return el._textContent;
      return el._textContent + children.map((c) => c.textContent).join('');
    },
    set textContent(v) {
      el._textContent = String(v ?? '');
      children.length = 0;
    },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (v === '') children.length = 0;
    },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      attrs.set(key, val);
      if (key === 'class') el.className = val;
    },
    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return el.className || null;
      return attrs.has(key) ? attrs.get(key) : null;
    },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      for (const ch of children) ch.parentElement = null;
      children.length = 0;
      for (const n of nodes) el.appendChild(n);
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
      return String(sel || '').split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s === '*') return true;
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return s.split('.').filter(Boolean).every((c) => classes.has(c));
        const tagAndRest = s.match(/^([a-zA-Z0-9_-]+)?((?:\[[^\]]+\])+)$/);
        if (tagAndRest) {
          if (tagAndRest[1] && el.tagName !== tagAndRest[1].toUpperCase()) return false;
          const attrMatches = tagAndRest[2].match(/\[[^\]]+\]/g) || [];
          return attrMatches.every((part) => {
            const inner = part.slice(1, -1);
            const eq = inner.indexOf('=');
            if (eq === -1) return attrs.has(inner);
            const kRaw = inner.slice(0, eq).trim();
            const op = kRaw.endsWith('*') ? '*=' : (kRaw.endsWith('^') ? '^=' : '=');
            const key = op === '=' ? kRaw : kRaw.slice(0, -1);
            let valRaw = inner.slice(eq + 1).trim();
            const ci = /\s+i$/.test(valRaw);
            valRaw = valRaw.replace(/\s+i$/, '').replace(/^["']|["']$/g, '');
            const actual = attrs.get(key);
            if (actual == null) return false;
            const a = ci ? actual.toLowerCase() : actual;
            const b = ci ? valRaw.toLowerCase() : valRaw;
            if (op === '*=') return a.includes(b);
            if (op === '^=') return a.startsWith(b);
            return a === b;
          });
        }
        return el.tagName === s.toUpperCase();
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
      qsaCalls += 1;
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
      qsCalls += 1;
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) {
            out.push(ch);
            return;
          }
          walk(ch);
          if (out.length > 0) return;
        }
      };
      walk(el);
      return out[0] || null;
    },
    getQueryCounts() { return { qsCalls, qsaCalls }; },
    resetQueryCounts() { qsCalls = 0; qsaCalls = 0; },
    getBoundingClientRect() {
      const r = el._rect || el.__rect;
      return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = el;
      const set = listeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
      return true;
    },
    getContext(kind) {
      if (kind === 'webgl') return ownerDoc._makeMockGl?.() || null;
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect() { },
          createRadialGradient: () => ({ addColorStop() { } }),
          createLinearGradient: () => ({ addColorStop() { } })
        };
      }
      return null;
    }
  };
  return el;
}

function createHarness(opts = {}) {
  let nowMs = 1000;
  let rafSeq = 1;
  let timerSeq = 1;
  const rafQueue = new Map();
  const timeoutQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const resizeObservers = [];
  const mutationObservers = [];

  function makeMockGl() {
    return {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      ARRAY_BUFFER: 34962,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      TRIANGLE_STRIP: 5,
      COLOR_BUFFER_BIT: 16384,
      isContextLost: () => false,
      createShader: (t) => ({ t }),
      shaderSource() { },
      compileShader() { },
      getShaderParameter: () => true,
      deleteShader() { },
      createProgram: () => ({}),
      attachShader() { },
      linkProgram() { },
      getProgramParameter: () => true,
      deleteProgram() { },
      useProgram() { },
      createBuffer: () => ({}),
      bindBuffer() { },
      bufferData() { },
      deleteBuffer() { },
      getAttribLocation: () => 0,
      enableVertexAttribArray() { },
      vertexAttribPointer() { },
      getUniformLocation: (_p, name) => name,
      viewport() { },
      clearColor() { },
      clear() { },
      uniform1f() { },
      uniform2f() { },
      uniform3f() { },
      uniform4f() { },
      drawArrays() { }
    };
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(node) { this.targets.add(node); }
    unobserve(node) { this.targets.delete(node); }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    trigger(targetNode = null) {
      if (this.disconnected) return;
      if (targetNode && !this.targets.has(targetNode)) return;
      this.cb(targetNode ? [{ target: targetNode }] : []);
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe() { }
    disconnect() { this.disconnected = true; }
    trigger(records) {
      if (!this.disconnected) this.cb(records);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _makeMockGl: makeMockGl,
    createElement(tag) { return createElement(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    querySelectorAll(sel) {
      return doc.head.querySelectorAll(sel).concat(doc.body.querySelectorAll(sel));
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };

  doc.documentElement = createElement('html', doc);
  doc.head = createElement('head', doc);
  doc.body = createElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let reducedMotion = Boolean(opts.reducedMotion);
  const win = {
    innerWidth: opts.innerWidth || 1280,
    innerHeight: opts.innerHeight || 800,
    devicePixelRatio: opts.dpr || 1,
    performance: { now: () => nowMs },
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      const id = timerSeq++;
      timeoutQueue.set(id, { cb, fireAt: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timeoutQueue.delete(id);
    },
    matchMedia(q) {
      return {
        matches: q.includes('prefers-reduced-motion') ? reducedMotion : false,
        addEventListener() { },
        removeEventListener() { }
      };
    },
    getComputedStyle(el) {
      return {
        display: el.style.display || 'block',
        visibility: el.style.visibility || 'visible',
        opacity: el.style.opacity || '1',
        position: el.style.position || 'static',
        zIndex: el.style.zIndex || 'auto',
        backgroundColor: el.style.backgroundColor || 'rgb(24, 24, 27)',
        borderRadius: el.style.borderRadius || '16px',
        borderTopLeftRadius: el.style.borderRadius || '16px',
        borderTopWidth: '1px',
        transform: el.style.transform || 'none',
        perspective: 'none',
        filter: 'none',
        backdropFilter: 'none',
        contain: 'none',
        willChange: 'auto'
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    }
  };

  function stepRaf(deltaMs = 16) {
    nowMs += deltaMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  }

  function advanceTime(deltaMs) {
    nowMs += deltaMs;
    for (const [id, item] of Array.from(timeoutQueue.entries())) {
      if (item.fireAt <= nowMs) {
        timeoutQueue.delete(id);
        item.cb();
      }
    }
  }

  return {
    doc,
    win,
    rafQueue,
    timeoutQueue,
    resizeObservers,
    mutationObservers,
    makeMockGl,
    stepRaf,
    advanceTime,
    getNow: () => nowMs,
    setNow: (v) => { nowMs = v; },
    setReducedMotion: (v) => { reducedMotion = Boolean(v); }
  };
}

test('W2-C.1 dynamic-bg: visibilityState === "hidden" 100% 挂起所有动画帧与定时器并在恢复前台时无闪烁平滑续接', () => {
  const h = createHarness({ innerWidth: 1280, innerHeight: 800, dpr: 1 });
  const stage = h.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage._rect = stage.__rect = { left: 240, top: 36, width: 1040, height: 764 };
  const userMsg = h.doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  userMsg.textContent = 'hello';
  stage.appendChild(userMsg);
  h.doc.body.appendChild(stage);

  let liveSig = {
    route: 'conv-wave2c-1',
    phase: 'waiting',
    isGenerating: true,
    isThinking: true,
    isEmptyWelcome: false
  };

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: h.doc,
    window: h.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgThinkingMode: 'every',
      dynamicBgThinkingDurationMode: 'fixed_seconds',
      dynamicBgThinkingDurationSec: 30
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage,
    getLiveHostSignal: () => liveSig
  });

  ctrl.start();
  h.stepRaf(20);
  const mActive = ctrl.getMetrics();
  assert.equal(mActive.activeState, 'thinking');
  assert.equal(mActive.rafActive, true, '前台思考态主 rAF 应运行');
  assert.equal(mActive.livePollActive, true, '前台思考态轮询定时器应运行');
  assert.equal(mActive.durationExpiryTimerActive, true, '限定时长定时器应已挂载');

  // 仅设置 visibilityState = 'hidden'（模拟 doc.hidden 未同步场景），验证 100% 零占用挂起
  h.doc.hidden = false;
  h.doc.visibilityState = 'hidden';
  h.doc.dispatchEvent({ type: 'visibilitychange' });

  const mHidden = ctrl.getMetrics();
  assert.equal(mHidden.documentHidden, true, 'visibilityState="hidden" 必须被识别为后台隐藏');
  assert.equal(mHidden.rafActive, false, '隐藏后主 rAF 必须 100% 挂起');
  assert.equal(mHidden.boundsChaseActive, false, '隐藏后边界追帧 rAF 必须 100% 挂起');
  assert.equal(mHidden.resizeBatchActive, false, '隐藏后 Resize 批处理 rAF 必须 100% 挂起');
  assert.equal(mHidden.boundsThrottleActive, false, '隐藏后边界防抖定时器必须清零');
  assert.equal(mHidden.livePollActive, false, '隐藏后轮询定时器必须清零');
  assert.equal(mHidden.durationExpiryTimerActive, false, '隐藏后限定时长定时器必须清零');
  assert.equal(h.rafQueue.size, 0, '隐藏后待执行 rAF 队列必须为 0');

  // 隐藏期间收到 ResizeObserver 与宿主信号均不得唤醒 rAF 或重建定时器
  const framesAtHidden = mHidden.frameCount;
  stage._rect = stage.__rect = { left: 100, top: 36, width: 1180, height: 764 };
  for (const ro of h.resizeObservers) ro.trigger();
  ctrl.updateHostSignal(liveSig);
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().livePollActive, false);
  assert.equal(ctrl.getMetrics().durationExpiryTimerActive, false);
  assert.equal(ctrl.getMetrics().frameCount, framesAtHidden);

  // 模拟后台停留 5 秒后切回前台：平滑续接且恢复定时器
  h.setNow(h.getNow() + 5000);
  h.doc.visibilityState = 'visible';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  const mRestored = ctrl.getMetrics();
  assert.equal(mRestored.documentHidden, false);
  assert.equal(mRestored.rafActive, true, '切回前台后主 rAF 应平滑恢复');
  assert.equal(mRestored.livePollActive, true, '切回前台后轮询定时器应恢复');
  assert.equal(mRestored.durationExpiryTimerActive, true, '切回前台后限定时长定时器应按剩余时长续接');
  h.stepRaf(16);
  assert.ok(ctrl.getMetrics().frameCount > framesAtHidden, '恢复前台后应继续正常绘制帧');

  // 关闭总开关后 100% 清理零泄漏
  ctrl.setConfig({ dynamicBgEnabled: false });
  const mOff = ctrl.getMetrics();
  assert.equal(mOff.rafActive, false);
  assert.equal(mOff.livePollActive, false);
  assert.equal(mOff.durationExpiryTimerActive, false);
  assert.equal(mOff.canvasMounted, false);
  assert.equal(h.rafQueue.size, 0);

  ctrl.dispose();
  assert.equal(h.resizeObservers.every((ro) => ro.disconnected), true);
});

test('W2-C.2 composer-glow: visibilityState="hidden"/关闭零占用、Resize 合并与相同整数尺寸零冗余写样式、Fork 顶条联动与减弱动效兼容', () => {
  const h = createHarness({ innerWidth: 1280, innerHeight: 800, dpr: 1, reducedMotion: false });

  // 构造含 Fork 会话顶条的宿主布局
  const header = h.doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-fork-banner');
  header._rect = { left: 240, top: 36, width: 1040, height: 32 };
  h.doc.body.appendChild(header);

  const shell = h.doc.createElement('div');
  shell.className = 'surface-composer';
  shell.style.borderRadius = '18px';
  shell.style.backgroundColor = 'rgb(28, 28, 32)';
  shell._rect = { left: 200.2, top: 620.3, width: 640.1, height: 96.2 };
  const editor = h.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = 'streaming question';
  shell.appendChild(editor);
  h.doc.body.appendChild(shell);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: h.doc,
    window: h.win,
    canvasContextFactory: () => h.makeMockGl(),
    watchDocumentMutations: true,
    initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' }
  });
  ctrl.start();
  h.stepRaf(16);

  const inst = ctrl.getInstancesForTest()[0];
  assert.ok(inst, '应成功绑定输入框实例');
  const canvas = inst.getCanvas();
  const pad = composerGlowMod.COMPOSER_GLOW_PAD_CSS;

  // 确认 Fork 会话顶条已被纳入 ResizeObserver 观察集合
  const observedForkBanner = h.resizeObservers.some((ro) => ro.targets.has(header));
  assert.equal(observedForkBanner, true, 'Fork 会话顶条应被纳入 ResizeObserver 几何同步范围');

  // 1. 相同整数尺寸下的亚像素抖动（Math.round 后同为 200, 620, 640, 96）不得产生任何冗余 style 写入
  canvas.styleWrites.length = 0;
  const writesBeforeSubpixel = inst.getDebugState().styleWriteCount;
  for (let i = 0; i < 8; i += 1) {
    shell._rect = {
      left: 200 + (i % 2 === 0 ? 0.12 : -0.18),
      top: 620 + (i % 2 === 0 ? 0.22 : -0.14),
      width: 640 + (i % 2 === 0 ? 0.19 : -0.21),
      height: 96 + (i % 2 === 0 ? 0.08 : -0.11)
    };
    for (const ro of h.resizeObservers) ro.trigger(header);
  }
  // 同一帧内 8 次高频回调被合并到单帧 rAF，推进一帧完成尾帧核对
  h.stepRaf(16);
  assert.equal(
    inst.getDebugState().styleWriteCount,
    writesBeforeSubpixel,
    '相同整数尺寸（亚像素抖动）触发 ResizeObserver 不得重复写样式'
  );
  const geomStyleWrites = canvas.styleWrites.filter(([k]) => ['left', 'top', 'width', 'height'].includes(k));
  assert.equal(geomStyleWrites.length, 0, '相同整数尺寸下 canvas.style.left/top/width/height 写入次数必须为 0');

  // 2. 当 Fork 顶条高度变化导致输入框整数 top 下移 +36px 时，立即精准同步到新整数坐标
  shell._rect = { left: 200, top: 656, width: 640, height: 96 };
  for (const ro of h.resizeObservers) ro.trigger(header);
  assert.equal(canvas.style.top, `${656 - pad}px`, 'Fork 顶条展开导致输入框下移时画布 top 应同步更新');

  // 3. CSS 降级模式下同样验证相同整数尺寸零冗余写样式
  ctrl.simulateContextLostForTest();
  h.stepRaf(16);
  const fallbackEl = inst.getFallbackEl();
  fallbackEl.styleWrites.length = 0;
  const fbWritesBefore = inst.getDebugState().styleWriteCount;
  shell._rect = { left: 200.1, top: 656.2, width: 640.1, height: 95.9 };
  inst.syncGeometry(true);
  const fbGeomWrites = fallbackEl.styleWrites.filter(([k]) => ['left', 'top', 'width', 'height', 'borderRadius'].includes(k));
  assert.equal(fbGeomWrites.length, 0, 'CSS 回退层相同整数尺寸不得重复写几何样式');
  assert.equal(inst.getDebugState().styleWriteCount, fbWritesBefore);
  ctrl.simulateContextRestoredForTest();

  // 4. visibilityState === 'hidden' 100% 挂起所有动画帧与定时器
  h.doc.hidden = false;
  h.doc.visibilityState = 'hidden';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  const mHidden = ctrl.getMetrics();
  assert.equal(mHidden.documentHidden, true);
  assert.equal(mHidden.rafRunning, false, '隐藏时不得有运行中的 rAF');
  assert.equal(mHidden.idleTimerActive, false, '隐藏时 30s 空闲休眠定时器必须清理');
  assert.equal(mHidden.blurTimerActive, false, '隐藏时 blur 定时器必须清理');
  assert.equal(h.rafQueue.size, 0, '隐藏时 rAF 队列必须清空');
  assert.equal(h.timeoutQueue.size, 0, '隐藏时定时器队列必须清空');

  // 切回前台平滑恢复
  h.doc.visibilityState = 'visible';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafRunning, true, '切回前台后应平滑恢复流光动画');

  // 5. prefers-reduced-motion 兼容：平滑收敛至静态微光后自动停帧（0 常驻 rAF）
  ctrl.setReducedMotionForTest(true);
  for (let i = 0; i < 40 && h.rafQueue.size > 0; i += 1) {
    h.stepRaf(30);
  }
  assert.equal(h.rafQueue.size, 0, '减弱动效下收敛至静态微光后必须停帧');

  // 6. 关闭功能开关时 100% 清理定时器与 rAF
  ctrl.setReducedMotionForTest(false);
  ctrl.setConfig({ enabled: false });
  const mDisabled = ctrl.getMetrics();
  assert.equal(mDisabled.rafRunning, false);
  assert.equal(mDisabled.idleTimerActive, false);
  assert.equal(mDisabled.blurTimerActive, false);
  assert.equal(h.rafQueue.size, 0);
  assert.equal(h.timeoutQueue.size, 0);

  // 校验 GPU 合成层 CSS 规则存在
  const styleCss = h.doc.getElementById('ag-composer-glow-styles')?.textContent || '';
  assert.ok(styleCss.includes('translate3d(0, 0, 0)'), '流光层应启用 GPU 合成层提示');

  ctrl.dispose();
  assert.equal(h.rafQueue.size, 0);
  assert.equal(h.timeoutQueue.size, 0);
  assert.equal(h.resizeObservers.every((ro) => ro.disconnected), true);
  assert.equal(h.mutationObservers.every((mo) => mo.disconnected), true);
});

test('W2-C.3 sidebar-quick-pin & sidebar-status: 百行列表 rAF 批处理、dataset O(1) 快速跳过、手感样式与卸载零泄漏', () => {
  const h = createHarness();
  const storageMap = new Map();
  const storage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };

  const sidebar = h.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  h.doc.body.appendChild(sidebar);

  function makeRow(idx, pinned = false) {
    const row = h.doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', `sess-${idx}`);
    row.setAttribute('data-pinned', pinned ? 'true' : 'false');
    const title = h.doc.createElement('span');
    title.setAttribute('data-testid', 'conversation-title');
    title.className = 'truncate';
    title.textContent = `历史会话 #${idx}`;
    const actions = h.doc.createElement('div');
    actions.className = 'agy-row-actions';
    const archive = h.doc.createElement('button');
    archive.setAttribute('data-testid', 'conversation-archive-button');
    actions.appendChild(archive);
    row.appendChild(title);
    row.appendChild(actions);
    return row;
  }

  // 1. 预置 150 个历史会话，其中 20 个带有状态标签
  const statusData = {};
  const initialRows = [];
  for (let i = 0; i < 150; i += 1) {
    const row = makeRow(i, i < 5);
    sidebar.appendChild(row);
    initialRows.push(row);
    if (i % 8 === 0) {
      statusData[`sess-${i}`] = { status: i % 16 === 0 ? 'in_progress' : 'in_review', updatedAt: 1000 + i };
    }
  }
  storage.setItem('ag_session_status_map_v1', JSON.stringify(statusData));

  const quickPinCtrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  quickPinCtrl.start();

  const statusCtrl = sidebarStatusMod.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage,
    quickPinController: quickPinCtrl,
    lang: 'zh-CN'
  });
  statusCtrl.start();

  // 核验初始 150 行全部打上 dataset 签名标记
  assert.ok(initialRows[0].dataset.agQuickPinSig, '快捷置顶行必须写入 dataset.agQuickPinSig');
  assert.ok(initialRows[0].dataset.agSbStSig, '状态图标行必须写入 dataset.agSbStSig');

  // 2. 重置旧 150 行的 querySelector 计数，再次全量触发 syncAllRows / syncAll -> 全部走 dataset O(1) 快速跳过（0 次子树查询！）
  for (const r of initialRows) r.resetQueryCounts();
  const qpSkipBefore = quickPinCtrl.getPerfStats().fastSkipCount;
  const stSkipBefore = statusCtrl.getPerfStats().fastSkipCount;

  quickPinCtrl.syncAllRows();

  assert.equal(
    quickPinCtrl.getPerfStats().fastSkipCount - qpSkipBefore,
    150,
    '已标记的 150 行再次同步时 quick-pin 必须 100% 走 dataset O(1) 快速跳过'
  );
  assert.equal(
    statusCtrl.getPerfStats().fastSkipCount - stSkipBefore,
    150,
    '已标记的 150 行再次同步时 sidebar-status 必须 100% 走 dataset O(1) 快速跳过'
  );
  const redundantQueries = initialRows.reduce((sum, r) => {
    const c = r.getQueryCounts();
    return sum + c.qsCalls + c.qsaCalls;
  }, 0);
  assert.equal(redundantQueries, 0, 'O(1) 快速跳过路径下旧行不得执行任何 querySelector/querySelectorAll');

  // 3. 模拟虚拟滚动快速上下滑动：同一帧内连续派发 30 次 MutationObserver 新增 30 个会话行
  const qpFullBefore = quickPinCtrl.getPerfStats().fullSyncCount;
  const qpFlushBefore = quickPinCtrl.getPerfStats().batchFlushCount;
  const stFullBefore = statusCtrl.getPerfStats().fullSyncCount;
  const stFlushBefore = statusCtrl.getPerfStats().batchFlushCount;

  const newRows = [];
  for (let j = 150; j < 180; j += 1) {
    const nr = makeRow(j, false);
    sidebar.appendChild(nr);
    newRows.push(nr);
    h.mutationObservers[0].trigger([{
      type: 'childList',
      target: sidebar,
      addedNodes: [nr],
      removedNodes: []
    }]);
  }
  // 同一帧内 30 次突变仅挂起 1 个 rAF
  assert.equal(quickPinCtrl.getPerfStats().rafScheduled, true);
  assert.equal(h.rafQueue.size, 1, '同帧 30 次虚拟滚动突变必须合并为单次 rAF 批处理');

  // 推进 rAF：先刷 quick-pin 批处理，再刷 sidebar-status 增量批处理
  h.stepRaf(16);
  h.stepRaf(16);

  assert.equal(quickPinCtrl.getPerfStats().batchFlushCount - qpFlushBefore, 1, '30 次同帧突变只应触发 1 次 quick-pin 批处理');
  assert.equal(quickPinCtrl.getPerfStats().fullSyncCount, qpFullBefore, '纯新增虚拟行不应触发 quick-pin 全量重扫');
  assert.equal(statusCtrl.getPerfStats().batchFlushCount - stFlushBefore, 1, '30 次同帧增量推送只应触发 1 次 sidebar-status 批处理');
  assert.equal(statusCtrl.getPerfStats().fullSyncCount, stFullBefore, '无激活筛选时增量新增行不应触发 sidebar-status 全量重扫');
  for (const nr of newRows) {
    assert.ok(nr.querySelector('[data-ag-quick-pin="true"]'), '新增虚拟行必须成功注入快捷置顶图钉');
  }

  // 4. 校验侧栏状态筛选胶囊与快捷图钉交互手感 CSS（:active 微回弹、:focus-visible 焦点环、reduced-motion 降级）
  const qpCss = h.doc.getElementById(quickPinMod.QUICK_PIN_STYLE_ID)?.textContent || '';
  assert.ok(qpCss.includes(':active') && qpCss.includes('scale(0.88)'), '快捷图钉应包含细腻的 :active 按压微回弹');
  assert.ok(qpCss.includes(':focus-visible') && qpCss.includes('outline:'), '快捷图钉应包含清晰的 :focus-visible 焦点环');
  assert.ok(qpCss.includes('prefers-reduced-motion: reduce'), '快捷图钉应兼容 prefers-reduced-motion');

  const stCss = h.doc.getElementById(sidebarStatusMod.STYLE_ID)?.textContent || '';
  assert.ok(stCss.includes('.ag-sb-filter-chip:active') && stCss.includes('scale(0.94)'), '状态筛选胶囊应包含 :active 按压微回弹');
  assert.ok(stCss.includes('.ag-sb-filter-chip:focus-visible') && stCss.includes('outline:'), '状态筛选胶囊应包含清晰 :focus-visible 焦点环');
  assert.ok(stCss.includes('.ag-sb-filter-clear:focus-visible'), '清除按钮应包含清晰 :focus-visible 焦点环');
  assert.ok(stCss.includes('prefers-reduced-motion: reduce'), '侧栏状态筛选样式应兼容 prefers-reduced-motion');

  // 5. 卸载零泄漏验证
  statusCtrl.dispose();
  quickPinCtrl.dispose();
  assert.equal(h.rafQueue.size, 0, 'dispose 后 rAF 队列必须清空');
  assert.equal(h.mutationObservers.every((mo) => mo.disconnected), true, 'dispose 后所有 MutationObserver 必须断开');
  assert.equal(h.doc.querySelectorAll('[data-ag-quick-pin="true"]').length, 0);
  assert.equal(h.doc.querySelectorAll('[data-ag-sidebar-status]').length, 0);
  assert.equal(h.doc.querySelectorAll('[data-ag-quick-pin-sig]').length, 0, 'dispose 后 quick-pin dataset 标记必须清零');
  assert.equal(h.doc.querySelectorAll('[data-ag-sb-st-sig]').length, 0, 'dispose 后 sidebar-status dataset 标记必须清零');
});
