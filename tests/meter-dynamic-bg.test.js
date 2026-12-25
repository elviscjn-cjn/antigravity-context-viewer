'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const collector = require('../lib/meter-collector.js');
const { validateAllLocales, PANEL_LANGUAGES } = require('../scripts/check-locales.js');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const classSet = new Set();
  const styleProps = new Map();

  const styleProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'setProperty') return (k, v) => styleProps.set(String(k), String(v));
      if (prop === 'removeProperty') return (k) => styleProps.delete(String(k));
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_, prop, val) {
      styleProps.set(String(prop), String(val));
      return true;
    }
  });

  const el = {
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    children,
    style: styleProxy,
    styleProps,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    width: 0,
    height: 0,
    __rect: { left: 232, top: 32, width: 1048, height: 768 },
    __webglSupported: true,
    __ctx2dCalls: [],
    __glCalls: [],
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return Array.from(classSet).join(' '); },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    get previousElementSibling() {
      if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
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
        if (force) classSet.add(c);
        else classSet.delete(c);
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
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const arr = this.parentElement.children;
      const idx = arr.indexOf(this);
      if (idx >= 0) arr.splice(idx, 1);
      this.parentElement = null;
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
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getBoundingClientRect() { return { ...this.__rect }; },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return classSet.has(p.slice(1));
        const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(p);
        if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
        const attrOnly = /^\[([^=\]]+)\]$/.exec(p);
        if (attrOnly) return this.hasAttribute(attrOnly[1]);
        return this.tagName === p.toUpperCase();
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
        if (!this.__webglSupported) return null;
        return {
          VERTEX_SHADER: 35633,
          FRAGMENT_SHADER: 35632,
          COMPILE_STATUS: 35713,
          LINK_STATUS: 35714,
          ARRAY_BUFFER: 34962,
          STATIC_DRAW: 35044,
          FLOAT: 5126,
          TRIANGLE_STRIP: 5,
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
          viewport: (...args) => this.__glCalls.push(['viewport', ...args]),
          uniform1f: (loc, v) => this.__glCalls.push(['u1f', loc, v]),
          uniform2f: (loc, a, b) => this.__glCalls.push(['u2f', loc, a, b]),
          uniform3f: (loc, a, b, c) => this.__glCalls.push(['u3f', loc, a, b, c]),
          drawArrays: (...args) => this.__glCalls.push(['drawArrays', ...args])
        };
      }
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect: (...args) => this.__ctx2dCalls.push(['fillRect', ...args]),
          createRadialGradient: () => ({ addColorStop: () => { } }),
          createLinearGradient: () => ({ addColorStop: () => { } })
        };
      }
      return null;
    }
  };
  return el;
}

function createMockEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const observers = [];

  const doc = {
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(evObj) {
      const set = docListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    querySelectorAll(sel) {
      const a = doc.head.querySelectorAll(sel);
      const b = doc.body.querySelectorAll(sel);
      return a.concat(b);
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };

  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) { this.targets.add(el); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
  }

  const win = {
    innerWidth: Number.isFinite(Number(opts?.innerWidth)) ? Number(opts.innerWidth) : 1280,
    innerHeight: Number.isFinite(Number(opts?.innerHeight)) ? Number(opts.innerHeight) : 800,
    devicePixelRatio: Number.isFinite(Number(opts?.dpr)) ? Number(opts.dpr) : 2.5,
    performance: { now: () => nowMs },
    ResizeObserver: FakeResizeObserver,
    matchMedia: () => ({ matches: false }),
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
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); }
  };

  const stepRaf = (dtMs = 16) => {
    nowMs += dtMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  };

  return { doc, win, rafQueue, observers, stepRaf, setNow: (v) => { nowMs = v; } };
}

test('默认关闭策略与 17 项配置边界校验及持久化往返', () => {
  const def = dynamicBgMod.createDefaultDynamicBgConfig();
  assert.equal(def.dynamicBgEnabled, false, '默认必须关闭动态光学背景');
  assert.equal(def.dynamicBgColorLogo, true);
  assert.equal(def.dynamicBgScope, 'canvas');
  assert.equal(def.dynamicBgSpread, 'top');
  assert.equal(def.dynamicBgPerfPolicy, 'balanced');
  assert.equal(def.dynamicBgDotTrigger, 'cold_and_new');
  assert.equal(def.dynamicBgThinkingMode, 'first');
  assert.equal(def.dynamicBgThinkingDurationMode, 'until_thinking_end');
  assert.equal(def.dynamicBgThinkingDurationSec, 15);
  assert.equal(def.dynamicBgAmbientTint, true);
  assert.equal(def.dynamicBgTranslucentBubbles, true);
  assert.equal(def.dynamicBgKeepInSettings, true);
  assert.equal(def.dynamicBgIntensity, 1.0);
  assert.equal(def.dynamicBgSpeed, 1.0);
  assert.equal(def.dynamicBgSpatialLag, 0.24);
  assert.equal(def.dynamicBgDepth, 0.56);
  assert.equal(def.dynamicBgDotPitch, 8.5);
  assert.equal(def.dynamicBgDotGlow, 1.0);
  assert.equal(def.dynamicBgDotDuration, 2.0);
  assert.equal(Object.keys(def).length, 19);

  const clamped = dynamicBgMod.normalizeDynamicBgConfig({
    dynamicBgEnabled: 'yes',
    dynamicBgColorLogo: 123,
    dynamicBgScope: 'invalid',
    dynamicBgSpread: 'invalid',
    dynamicBgDotTrigger: 'bad_trigger',
    dynamicBgThinkingMode: 'unknown',
    dynamicBgThinkingDurationMode: 'invalid_dur',
    dynamicBgThinkingDurationSec: 999,
    dynamicBgIntensity: 99,
    dynamicBgSpeed: 0.01,
    dynamicBgSpatialLag: -1,
    dynamicBgDepth: 2.5,
    dynamicBgDotPitch: 1,
    dynamicBgDotGlow: 9,
    dynamicBgDotDuration: 0.1
  });
  assert.equal(clamped.dynamicBgEnabled, false);
  assert.equal(clamped.dynamicBgColorLogo, true);
  assert.equal(clamped.dynamicBgScope, 'canvas');
  assert.equal(clamped.dynamicBgSpread, 'top');
  assert.equal(clamped.dynamicBgDotTrigger, 'cold_and_new');
  assert.equal(clamped.dynamicBgThinkingMode, 'first');
  assert.equal(clamped.dynamicBgThinkingDurationMode, 'until_thinking_end');
  assert.equal(clamped.dynamicBgThinkingDurationSec, 120);
  assert.equal(dynamicBgMod.normalizeDynamicBgConfig({ dynamicBgThinkingDurationSec: 1 }).dynamicBgThinkingDurationSec, 3);
  assert.equal(clamped.dynamicBgIntensity, 1.6);
  assert.equal(clamped.dynamicBgSpeed, 0.4);
  assert.equal(clamped.dynamicBgSpatialLag, 0);
  assert.equal(clamped.dynamicBgDepth, 0.85);
  assert.equal(clamped.dynamicBgDotPitch, 5);
  assert.equal(clamped.dynamicBgDotGlow, 1.8);
  assert.equal(clamped.dynamicBgDotDuration, 1.0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dynbg-persist-'));
  try {
    const initial = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.dynamicBg.dynamicBgEnabled, false);
    assert.equal(initial.dynamicBgEnabled, false);
    assert.equal(initial.dynamicBg.dynamicBgDotTrigger, 'cold_and_new');
    assert.equal(initial.dynamicBg.dynamicBgThinkingMode, 'first');
    assert.equal(initial.dynamicBg.dynamicBgThinkingDurationMode, 'until_thinking_end');
    assert.equal(initial.dynamicBg.dynamicBgThinkingDurationSec, 15);

    const saveRes = collector.savePluginSettings({
      dynamicBg: {
        dynamicBgEnabled: true,
        dynamicBgColorLogo: false,
        dynamicBgScope: 'full',
        dynamicBgSpread: 'wide',
        dynamicBgDotTrigger: 'cold_only',
        dynamicBgThinkingMode: 'every',
        dynamicBgThinkingDurationMode: 'fixed_seconds',
        dynamicBgThinkingDurationSec: 45,
        dynamicBgAmbientTint: false,
        dynamicBgTranslucentBubbles: false,
        dynamicBgKeepInSettings: false,
        dynamicBgIntensity: 1.35,
        dynamicBgSpeed: 1.8,
        dynamicBgSpatialLag: 0.42,
        dynamicBgDepth: 0.72,
        dynamicBgDotPitch: 10.5,
        dynamicBgDotGlow: 1.45,
        dynamicBgDotDuration: 2.8
      }
    }, { agDir: tmpDir });
    assert.equal(saveRes.ok, true);

    const reloaded = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(reloaded.dynamicBg.dynamicBgEnabled, true);
    assert.equal(reloaded.dynamicBgEnabled, true);
    assert.equal(reloaded.dynamicBg.dynamicBgColorLogo, false);
    assert.equal(reloaded.dynamicBg.dynamicBgScope, 'full');
    assert.equal(reloaded.dynamicBg.dynamicBgSpread, 'wide');
    assert.equal(reloaded.dynamicBg.dynamicBgDotTrigger, 'cold_only');
    assert.equal(reloaded.dynamicBg.dynamicBgThinkingMode, 'every');
    assert.equal(reloaded.dynamicBg.dynamicBgThinkingDurationMode, 'fixed_seconds');
    assert.equal(reloaded.dynamicBg.dynamicBgThinkingDurationSec, 45);
    assert.equal(reloaded.dynamicBg.dynamicBgAmbientTint, false);
    assert.equal(reloaded.dynamicBg.dynamicBgTranslucentBubbles, false);
    assert.equal(reloaded.dynamicBg.dynamicBgKeepInSettings, false);
    assert.equal(reloaded.dynamicBg.dynamicBgIntensity, 1.35);
    assert.equal(reloaded.dynamicBg.dynamicBgSpeed, 1.8);
    assert.equal(reloaded.dynamicBg.dynamicBgSpatialLag, 0.42);
    assert.equal(reloaded.dynamicBg.dynamicBgDepth, 0.72);
    assert.equal(reloaded.dynamicBg.dynamicBgDotPitch, 10.5);
    assert.equal(reloaded.dynamicBg.dynamicBgDotGlow, 1.45);
    assert.equal(reloaded.dynamicBg.dynamicBgDotDuration, 2.8);

    const patchRes = collector.savePluginSettings({ dynamicBgIntensity: 0.75 }, { agDir: tmpDir });
    assert.equal(patchRes.ok, true);
    const afterPatch = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(afterPatch.dynamicBg.dynamicBgIntensity, 0.75);
    assert.equal(afterPatch.dynamicBg.dynamicBgEnabled, true);
    assert.equal(afterPatch.dynamicBg.dynamicBgScope, 'full');
    assert.equal(afterPatch.dynamicBg.dynamicBgDotTrigger, 'cold_only');
    assert.equal(afterPatch.dynamicBg.dynamicBgThinkingMode, 'every');
    assert.equal(afterPatch.dynamicBg.dynamicBgThinkingDurationMode, 'fixed_seconds');
    assert.equal(afterPatch.dynamicBg.dynamicBgThinkingDurationSec, 45);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('新会话首轮单次播放、结束后释放画布恢复底色、屏蔽二次/历史/切主题误触发与首轮中止恢复', () => {
  const env = createMockEnv();
  env.doc.body.style.backgroundColor = 'rgb(24, 24, 24)';
  env.win.getComputedStyle = (node) => ({
    display: node?.style?.display || 'block',
    visibility: node?.style?.visibility || 'visible',
    opacity: node?.style?.opacity || '1',
    pointerEvents: node?.style?.pointerEvents || '',
    backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
    backgroundImage: node?.style?.backgroundImage || 'none',
    getPropertyValue: (k) => (k === '--background' ? '#181818' : '')
  });

  const root = env.doc.createElement('div');
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const logoWrap = env.doc.createElement('div');
  const origLogo = env.doc.createElement('svg');
  origLogo.setAttribute('data-testid', 'welcome-logo');
  origLogo.__rect = { left: 600, top: 200, width: 72, height: 72 };
  logoWrap.appendChild(origLogo);
  const fadeMask = env.doc.createElement('div');
  fadeMask.className = 'absolute bottom-0 z-10 pointer-events-none left-4';
  fadeMask.style.pointerEvents = 'none';
  fadeMask.style.backgroundImage = 'linear-gradient(to top, rgb(24, 24, 24), rgba(0, 0, 0, 0))';
  fadeMask.__rect = { left: 273, top: 724, width: 1000, height: 48 };
  const editor = env.doc.createElement('textarea');
  stage.appendChild(logoWrap);
  stage.appendChild(fadeMask);
  stage.appendChild(editor);
  root.appendChild(stage);
  env.doc.body.appendChild(root);

  let lightTheme = false;
  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: false },
    getIsLightTheme: () => lightTheme,
    getMainStageEl: () => stage
  });

  ctrl.start();
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(env.observers.length, 0);

  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: true, dynamicBgThinkingDurationMode: 'until_answer_end' });
  const mEntrance = ctrl.getMetrics();
  assert.equal(mEntrance.activeState, 'entrance');
  assert.equal(mEntrance.entranceTriggerCount, 1, '冷启动空会话只应触发一次开场点阵');
  assert.equal(mEntrance.canvasMounted, true, '空欢迎页开场点阵必须立即挂载画布渲染');
  assert.equal(mEntrance.rafActive, true);
  assert.equal(mEntrance.colorLogoMounted, true);
  assert.equal(mEntrance.hostBaseHex, '#181818');
  assert.equal(origLogo.style.display, 'none');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), true);

  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
  assert.equal(ctrl.getMetrics().entranceSettled, true);
  assert.equal(ctrl.getMetrics().rafActive, false, '开场点阵融化静置后必须自动停帧');
  assert.equal(ctrl.getMetrics().pausedReason, 'entrance_settled');
  ctrl.resetMetrics();
  for (let i = 0; i < 200; i++) env.stepRaf(50);
  assert.equal(ctrl.getMetrics().frameCount, 0, '静置后空闲 10 秒内 rAF 帧数必须严格为 0');

  const userRow1 = env.doc.createElement('div');
  userRow1.setAttribute('data-testid', 'user-message');
  const userBubble1 = env.doc.createElement('div');
  userBubble1.setAttribute('data-testid', 'user-message-bubble');
  userRow1.appendChild(userBubble1);
  stage.appendChild(userRow1);
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'idle', isGenerating: false, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().triggerCount, 0);

  ctrl.updateHostSignal({ route: 'conv-1', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  const mThinking = ctrl.getMetrics();
  assert.equal(mThinking.activeState, 'thinking');
  assert.equal(mThinking.playbackPhase, 'playing');
  assert.equal(mThinking.triggerCount, 1);
  assert.equal(mThinking.canvasMounted, true);
  assert.equal(mThinking.rafActive, true);
  assert.equal(mThinking.rendererMode, 'webgl');
  assert.equal(mThinking.colorLogoMounted, false, '发言进入生成态后恢复原生 Logo 占位');
  assert.equal(fadeMask.getAttribute('data-ag-dynbg-fade-mask'), 'true', '播放期必须隐藏滚动区底部实色渐变遮罩');

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.equal(canvas.width, Math.floor(1048 * 0.75), '默认 balanced 下思考极光态自适应平滑降采样至 0.75');
  assert.equal(canvas.height, Math.floor(768 * 0.75));

  for (let i = 0; i < 20; i++) env.stepRaf(50);
  assert.ok(ctrl.getMetrics().weights.thinking > 0.5);
  assert.ok(canvas.__glCalls.some((c) => c[0] === 'u3f' && c[1] === 'u_baseColor'), '必须将宿主真实底色传入 u_baseColor');

  const styleText = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID).textContent;
  assert.match(styleText, /html\.ag-dynbg-active \[data-testid="user-message"\][\s\S]*background-color:\s*transparent\s*!important/);
  assert.match(styleText, /html\.ag-dynbg-active\.ag-dynbg-translucent-bubbles \[data-testid="user-message-bubble"\]/);

  ctrl.updateHostSignal({ route: 'conv-1', phase: 'streaming', isGenerating: true, streamingTps: 88 });
  assert.equal(ctrl.getMetrics().activeState, 'answering');
  for (let i = 0; i < 20; i++) env.stepRaf(50);
  assert.ok(ctrl.getMetrics().weights.answering > 0.5);

  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().pausedReason, 'document_hidden');
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, true);

  assert.equal(ctrl.simulateContextLostForTest(), '2d');
  env.stepRaf(16);
  assert.ok(canvas.__ctx2dCalls.length > 0);
  assert.equal(ctrl.simulateContextRestoredForTest(), 'webgl');

  ctrl.updateHostSignal({ route: 'conv-1', phase: 'idle', isGenerating: false, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().activeState, 'done');
  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i++) {
    env.stepRaf(50);
  }
  const mAfterDone = ctrl.getMetrics();
  assert.equal(mAfterDone.rafActive, false, 'done 淡出归零后必须自动停帧');
  assert.equal(mAfterDone.pausedReason, 'idle_done');
  assert.equal(mAfterDone.canvasMounted, false, '结束后必须释放画布');
  assert.equal(mAfterDone.playbackPhase, 'completed');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false, '结束后必须移除 ag-dynbg-active 还原底色');
  assert.equal(fadeMask.hasAttribute('data-ag-dynbg-fade-mask'), false, '结束后必须恢复滚动区遮罩');

  const userRow2 = env.doc.createElement('div');
  userRow2.setAttribute('data-testid', 'user-message');
  stage.appendChild(userRow2);
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().canvasMounted, false, '第二次发言不得再挂画布');
  assert.equal(ctrl.getMetrics().triggerCount, 1);
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'streaming', isGenerating: true, streamingTps: 90 });
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'idle', isGenerating: false, streamingTps: 0 });

  lightTheme = true;
  ctrl.notifyThemeChange();
  lightTheme = false;
  ctrl.notifyThemeChange();
  ctrl.syncTargets();
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(ctrl.getMetrics().triggerCount, 1);

  ctrl.updateHostSignal({ route: 'conv-history', phase: 'idle', isGenerating: false, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, '打开历史会话绝不补播开场点阵');
  assert.equal(ctrl.getMetrics().canvasMounted, false);

  userRow1.remove();
  userRow2.remove();
  ctrl.updateHostSignal({ route: '', phase: 'idle', isGenerating: false, streamingTps: 0, isEmptyWelcome: true });
  ctrl.setChatViewHidden(true);
  ctrl.setChatViewHidden(false);
  ctrl.syncTargets();
  assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, '切回空页、切页返回与挂载刷新均不得补播开场点阵');

  ctrl.notifyNewSession();
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  assert.equal(ctrl.getMetrics().entranceTriggerCount, 2, '主动新建会话应播放一次开场点阵');

  const userRowNew = env.doc.createElement('div');
  userRowNew.setAttribute('data-testid', 'user-message');
  stage.appendChild(userRowNew);
  ctrl.updateHostSignal({ route: 'conv-2', phase: 'waiting', isGenerating: true, streamingTps: 0, isEmptyWelcome: false });
  assert.equal(ctrl.getMetrics().triggerCount, 2, '新建另一条会话的首次发言必须正常播放');
  assert.equal(ctrl.getMetrics().canvasMounted, true);
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  for (let i = 0; i < 6; i++) env.stepRaf(50);

  ctrl.updateHostSignal({ route: 'conv-2', phase: 'idle', isGenerating: false, streamingTps: 0, aborted: true });
  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i++) {
    env.stepRaf(50);
  }
  assert.equal(ctrl.getMetrics().canvasMounted, false, '首轮中止后必须释放画布');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false);
  assert.equal(ctrl.getMetrics().triggerLog[1].endReason, 'aborted');

  ctrl.updateHostSignal({ route: 'conv-2', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().canvasMounted, false, '首轮中止后同会话后续发言不得重复播放');
  assert.equal(ctrl.getMetrics().triggerCount, 2);

  ctrl.dispose();
});

test('关闭总开关与彩色 Logo 开关后 DOM/Canvas/Observer/CSS 100% 干净退场且不干扰其他特效节点', () => {
  const env = createMockEnv();
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const origLogo = env.doc.createElement('svg');
  origLogo.setAttribute('data-testid', 'welcome-logo');
  origLogo.style.display = 'inline-block';
  stage.appendChild(origLogo);
  env.doc.body.appendChild(stage);

  const glowNode = env.doc.createElement('div');
  glowNode.setAttribute('data-ag-composer-glow', 'true');
  const tfxNode = env.doc.createElement('div');
  tfxNode.setAttribute('data-ag-typing-fx', 'true');
  env.doc.body.appendChild(glowNode);
  env.doc.body.appendChild(tfxNode);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgColorLogo: true },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  assert.equal(ctrl.getMetrics().colorLogoMounted, true);
  assert.equal(origLogo.style.display, 'none');
  assert.equal(ctrl.getMetrics().activeState, 'entrance', '空欢迎页立即进入开场点阵');
  assert.equal(ctrl.getMetrics().canvasMounted, true);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), true);

  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: false });
  assert.equal(ctrl.getMetrics().colorLogoMounted, false);
  assert.equal(origLogo.style.display, 'inline-block');
  assert.equal(origLogo.hasAttribute('data-ag-dynbg-orig-logo'), false);
  assert.equal(env.doc.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 0);

  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: true });
  assert.equal(ctrl.getMetrics().colorLogoMounted, true);
  ctrl.updateHostSignal({ route: 'other-bg-conv', phase: 'streaming', isGenerating: true, streamingTps: 60, isBackground: true });
  assert.equal(ctrl.getMetrics().triggerCount, 0, '后台其他会话绝不得干扰前台触发计数');

  const cleanUserMsg = env.doc.createElement('div');
  cleanUserMsg.setAttribute('data-testid', 'user-message');
  stage.appendChild(cleanUserMsg);
  ctrl.updateHostSignal({ route: 'conv-clean', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().canvasMounted, true);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), true);
  ctrl.setConfig({ dynamicBgEnabled: false, dynamicBgColorLogo: true });

  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID), null);
  assert.equal(env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID), null);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false);
  assert.equal(stage.hasAttribute('data-ag-dynbg-surface'), false);
  assert.equal(origLogo.style.display, 'inline-block');
  assert.equal(env.observers.every((o) => o.disconnected), true, '所有 ResizeObserver 必须已断开');

  assert.equal(glowNode.isConnected, true);
  assert.equal(tfxNode.isConnected, true);

  ctrl.dispose();
});

test('右栏分屏共存：aux-pane-split 打开右栏时主画布严格排除右栏壳并透出欢迎页动态背景', () => {
  const env = createMockEnv({ webgl: true, innerWidth: 1466, innerHeight: 904 });
  const splitShell = env.doc.createElement('div');
  splitShell.setAttribute('data-testid', 'aux-pane-split');
  splitShell.__rect = { left: 257, top: 30, width: 1209, height: 874 };

  const welcomePane = env.doc.createElement('div');
  welcomePane.className = 'welcome-main-pane';
  welcomePane.__rect = { left: 257, top: 30, width: 604, height: 874 };
  const welcomeBgInner = env.doc.createElement('div');
  welcomeBgInner.className = 'bg-background';
  welcomeBgInner.style.backgroundColor = 'rgb(20, 20, 22)';
  welcomeBgInner.__rect = { left: 257, top: 30, width: 604, height: 874 };
  const composer = env.doc.createElement('div');
  composer.setAttribute('data-testid', 'agent-input-box');
  composer.__rect = { left: 320, top: 620, width: 480, height: 110 };
  welcomeBgInner.appendChild(composer);
  welcomePane.appendChild(welcomeBgInner);

  const rightPane = env.doc.createElement('div');
  rightPane.setAttribute('data-aux-pane-focus-scope', 'true');
  rightPane.style.backgroundColor = 'rgb(24, 24, 24)';
  rightPane.__rect = { left: 861, top: 30, width: 605, height: 874 };
  const meterHost = env.doc.createElement('div');
  meterHost.id = 'ag-context-meter';
  rightPane.appendChild(meterHost);

  splitShell.appendChild(welcomePane);
  splitShell.appendChild(rightPane);
  env.doc.body.appendChild(splitShell);

  env.win.getComputedStyle = (node) => ({
    display: node?.style?.display || 'block',
    visibility: node?.style?.visibility || 'visible',
    opacity: node?.style?.opacity || '1',
    backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)'
  });

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'canvas' },
    getIsLightTheme: () => false
  });
  ctrl.start();
  ctrl.setStateForTest('thinking');

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas, '开启后应挂载动态背景画布');
  assert.equal(canvas.style.width, '604px', 'canvas 宽度必须严格贴合中间欢迎页，不得越界覆盖右栏');
  assert.equal(welcomePane.getAttribute('data-ag-dynbg-surface'), 'true', '中间欢迎页主画布应透明化');
  assert.equal(welcomeBgInner.getAttribute('data-ag-dynbg-surface'), 'true', '欢迎页内层黑底板应被透明化以透出 WebGL 背景');
  assert.equal(splitShell.getAttribute('data-ag-dynbg-ancestor'), 'true', '外层分屏壳应标为透明祖先');
  assert.equal(rightPane.hasAttribute('data-ag-dynbg-surface'), false, '右栏容器绝不得被透明化');
  assert.equal(meterHost.hasAttribute('data-ag-dynbg-surface'), false, '右栏插件宿主绝不得被透明化');

  ctrl.dispose();
});

test('20 语词条完整性、严格零中英文括号、设置页搜索索引与构建产物完整性', () => {
  const report = validateAllLocales();
  assert.equal(report.ok, true, '多语种校验必须全量通过');
  assert.equal(report.totalLanguages, PANEL_LANGUAGES.length);

  const keys = Object.keys(dynamicBgMod.DYNAMIC_BG_I18N);
  assert.ok(keys.length >= 35);
  const bracketRe = /[()（）]/;

  for (const k of keys) {
    const entry = dynamicBgMod.DYNAMIC_BG_I18N[k];
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      assert.ok(entry[lang] && entry[lang].length > 0, `缺少词条 ${k}.${lang}`);
      assert.equal(bracketRe.test(entry[lang]), false, `词条 ${k}.${lang} 不得含中英文括号: ${entry[lang]}`);
    }
  }

  const localOnlyKeys = new Set([
    'dynamicBg.perfPolicy.title',
    'dynamicBg.perfPolicy.desc',
    'dynamicBg.perfPolicy.balanced',
    'dynamicBg.perfPolicy.eco',
    'dynamicBg.perfPolicy.ultra'
  ]);
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  const core21LangCodes = new Set(PANEL_LANGUAGES.slice(0, 21).map((l) => l.code));
  for (const langMeta of PANEL_LANGUAGES) {
    if (['zh-CN', 'zh-TW', 'en'].includes(langMeta.code)) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(localesDir, `${langMeta.code}.json`), 'utf8'));
    for (const k of keys) {
      if (localOnlyKeys.has(k)) continue;
      assert.equal(typeof raw[k], 'string', `缺失 ${langMeta.code}.json -> ${k}`);
      assert.ok(raw[k].trim().length > 0, `空词条 ${langMeta.code}.json -> ${k}`);
      if (core21LangCodes.has(langMeta.code)) {
        assert.equal(bracketRe.test(raw[k]), false, `${langMeta.code}.json -> ${k} 含禁止括号: ${raw[k]}`);
      }
    }
  }

  const html = dynamicBgMod.buildDynamicBgSettingsHtml();
  const entries = dynamicBgMod.buildDynamicBgSearchEntries();
  assert.equal(entries.length, 21);
  for (const item of entries) {
    assert.equal(item.subpage, 'appearance');
    assert.ok(html.includes(`id="${item.targetId}"`), `设置页 HTML 必须包含搜索落点 #${item.targetId}`);
  }
  const advEntries = entries.filter((e) => e.expandTarget === 'dbg-advanced');
  assert.equal(advEntries.length, 9, '折叠精调区全部 9 行必须携带 expandTarget=dbg-advanced');

  const built = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(built.includes('AGDynamicBg'), '构建产物必须包含 AGDynamicBg');
  assert.ok(!built.includes('director-wrap'), '严禁混入参考原型导演栏壳子');
  assert.ok(!built.includes('tuning-drawer'), '严禁混入参考原型调试抽屉壳子');
});

test('浅色主题、平滑切主题、每次思考模式与全窗口仅思考期透出左右侧栏', () => {
  const env = createMockEnv({ webgl: true, innerWidth: 1466, innerHeight: 904 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const welcomeEditor = env.doc.createElement('textarea');
  stage.appendChild(welcomeEditor);
  const leftSide = env.doc.createElement('aside');
  leftSide.setAttribute('data-testid', 'sidebar');
  const rightSide = env.doc.createElement('div');
  rightSide.setAttribute('data-aux-pane-focus-scope', 'true');
  env.doc.body.appendChild(leftSide);
  env.doc.body.appendChild(stage);
  env.doc.body.appendChild(rightSide);

  let isLight = true;
  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => isLight,
    getMainStageEl: () => stage
  });
  ctrl.start();

  assert.equal(ctrl.getMetrics().isLightTheme, true);
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  assert.equal(ctrl.getMetrics().canvasMounted, true, '浅色主题必须允许动态光学背景渲染');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-light'), true);
  assert.equal(ctrl.getMetrics().fullImmersiveActive, false, '非思考期全窗口沉浸穿透不得启用');

  isLight = false;
  ctrl.notifyThemeChange();
  assert.equal(ctrl.getMetrics().isLightTheme, false);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-light'), false);
  for (let i = 0; i < 40; i++) env.stepRaf(50);
  assert.ok(ctrl.getMetrics().themeMix < 0.05, 'themeMix 应平滑收敛至深色 0');

  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  stage.appendChild(msg);
  ctrl.updateHostSignal({ route: 'conv-every', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().triggerCount, 1);
  assert.equal(ctrl.getMetrics().fullImmersiveActive, true, '全窗口模式思考期必须启用整窗穿透');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-full-immersive'), true);
  assert.equal(leftSide.getAttribute('data-ag-dynbg-chrome'), 'sidebar');
  assert.equal(rightSide.getAttribute('data-ag-dynbg-chrome'), 'right-sidebar');

  ctrl.updateHostSignal({ route: 'conv-every', phase: 'streaming', isGenerating: true, streamingTps: 70 });
  assert.equal(ctrl.getMetrics().fullImmersiveActive, false, '进入回答阶段必须恢复原生表面');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-full-immersive'), false);
  ctrl.updateHostSignal({ route: 'conv-every', phase: 'idle', isGenerating: false, streamingTps: 0 });

  ctrl.updateHostSignal({ route: 'conv-every', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().triggerCount, 2, '每次思考模式下第 2 轮必须再次触发');
  assert.equal(ctrl.getMetrics().fullImmersiveActive, true);

  ctrl.dispose();
});

test('追加需求：切走切回恢复进行中思考动画、切空闲立即恢复原生、首次模式二轮不重播、后台不干扰与切页返回恢复', () => {
  const env = createMockEnv();
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  stage.appendChild(msg);
  env.doc.body.appendChild(stage);

  let liveSig = { route: 'sess-A', phase: 'idle', isGenerating: false, streamingTps: 0 };
  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgThinkingMode: 'first',
      dynamicBgScope: 'full'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage,
    getLiveHostSignal: () => ({ ...liveSig })
  });
  ctrl.start();
  const entranceBefore = ctrl.getMetrics().entranceTriggerCount;

  liveSig = { route: 'sess-A', phase: 'waiting', isGenerating: true, streamingTps: 0 };
  ctrl.updateHostSignal(liveSig);
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().triggerCount, 1);
  assert.equal(ctrl.getMetrics().canvasMounted, true);

  liveSig = { route: 'sess-B', phase: 'idle', isGenerating: false, streamingTps: 0 };
  ctrl.updateHostSignal(liveSig);
  assert.equal(ctrl.getMetrics().activeState, 'done');
  assert.equal(ctrl.getMetrics().canvasMounted, false, '切到空闲会话 B 必须立即释放画布恢复原生');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false);

  ctrl.updateHostSignal({ route: 'sess-A', phase: 'waiting', isGenerating: true, isBackground: true, foregroundRoute: 'sess-B' });
  assert.equal(ctrl.getMetrics().canvasMounted, false, '后台会话状态变化不得染色前台空闲会话 B');

  liveSig = { route: 'sess-A', phase: 'waiting', isGenerating: true, streamingTps: 0 };
  ctrl.updateHostSignal(liveSig);
  assert.equal(ctrl.getMetrics().activeState, 'thinking', '切回仍在思考的会话 A 必须立即恢复思考动画');
  assert.equal(ctrl.getMetrics().canvasMounted, true);
  assert.equal(ctrl.getMetrics().rafActive, true);
  assert.equal(ctrl.getMetrics().triggerCount, 1, '切回同一轮思考绝不重复增加触发计数');
  assert.equal(ctrl.getMetrics().entranceTriggerCount, entranceBefore, '切回绝不重播开场点阵');

  ctrl.setChatViewHidden(true);
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  ctrl.setChatViewHidden(false);
  assert.equal(ctrl.getMetrics().activeState, 'thinking', '从上下文汇总页返回后应恢复思考动画');
  assert.equal(ctrl.getMetrics().canvasMounted, true);
  assert.equal(ctrl.getMetrics().triggerCount, 1);

  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, false);
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().rafActive, true);
  assert.equal(ctrl.getMetrics().triggerCount, 1);

  liveSig = { route: 'sess-A', phase: 'idle', isGenerating: false, streamingTps: 0 };
  ctrl.updateHostSignal(liveSig);
  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
  assert.equal(ctrl.getMetrics().canvasMounted, false);

  liveSig = { route: 'sess-A', phase: 'waiting', isGenerating: true, streamingTps: 0 };
  ctrl.updateHostSignal(liveSig);
  assert.equal(ctrl.getMetrics().canvasMounted, false, '仅首次模式下同一会话第二轮思考不得启动动画');
  assert.equal(ctrl.getMetrics().triggerCount, 1);

  ctrl.dispose();
});

test('设置页动态背景实时预览卡：共用引擎、展开运行、收起/滚出视口/窗口隐藏严格停帧与恢复默认', () => {
  const env = createMockEnv();
  const root = env.doc.createElement('div');
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-dynamic-bg';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-dbg-advanced-body';
  advBody.hidden = true;
  const card = env.doc.createElement('div');
  card.id = 'ag-dbg-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-dbg-preview-stage';
  const canvas = env.doc.createElement('canvas');
  canvas.id = 'ag-dbg-preview-canvas';
  stage.appendChild(canvas);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  root.appendChild(sec);
  env.doc.body.appendChild(root);

  const pv = dynamicBgMod.createDynamicBgPreviewController(root, {
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true }
  });
  assert.ok(pv);
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'collapsed');

  advBody.hidden = false;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, true);
  assert.equal(pv.getMetrics().rendererMode, 'webgl');
  const f1 = pv.getMetrics().frameCount;
  pv.setMode('entrance');
  pv.setThemeMode('light');
  pv.setConfig({ dynamicBgEnabled: true, dynamicBgDotPitch: 6.5, dynamicBgIntensity: 1.4, dynamicBgDotTrigger: 'cold_only' });
  assert.ok(pv.getMetrics().frameCount > f1, '调整参数与切换状态/主题后应立即实时重绘');
  assert.equal(pv.getMetrics().effectiveLight, true);
  assert.equal(pv.getMetrics().dotTrigger, 'cold_only');
  assert.equal(stage.getAttribute('data-dot-trigger'), 'cold_only');

  pv.setMode('thinking');
  for (const mode of ['until_thinking_end', 'until_answer_end', 'fixed_seconds']) {
    pv.setConfig({ dynamicBgEnabled: true, dynamicBgThinkingDurationMode: mode, dynamicBgThinkingDurationSec: 12 });
    assert.equal(pv.getMetrics().thinkingDurationMode, mode);
    assert.equal(stage.getAttribute('data-thinking-duration-mode'), mode);
  }
  assert.equal(pv.getMetrics().thinkingDurationSec, 12);

  pv.setIntersectingForTest(false);
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'out_of_viewport');
  pv.setIntersectingForTest(true);
  assert.equal(pv.getMetrics().rafActive, true);

  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'document_hidden');
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pv.getMetrics().rafActive, true);

  advBody.hidden = true;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'collapsed');

  pv.dispose();
});

test('开场点阵触发方式（冷启动+每次新建 vs 仅冷启动）：触发次数、历史会话与切回严格合规', () => {
  {
    const env = createMockEnv();
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    const editor = env.doc.createElement('textarea');
    stage.appendChild(editor);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: { dynamicBgEnabled: true, dynamicBgDotTrigger: 'cold_and_new' },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, '冷启动落空会话只算 1 次');

    env.setNow(2000);
    ctrl.notifyNewSession();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 2, 'cold_and_new 下第 1 次新建会话应 +1');
    env.setNow(4000);
    ctrl.notifyNewSession();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 3, 'cold_and_new 下第 2 次新建会话应 +1');

    const msg = env.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    stage.appendChild(msg);
    env.setNow(6000);
    ctrl.updateHostSignal({ route: 'hist-1', phase: 'idle', isGenerating: false });
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 3, '打开历史会话不得触发点阵');

    env.setNow(8000);
    ctrl.setChatViewHidden(true);
    ctrl.setChatViewHidden(false);
    ctrl.updateHostSignal({ route: 'hist-2', phase: 'idle', isGenerating: false });
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 3, '切回历史会话与切页返回不得触发点阵');
    ctrl.dispose();
  }

  {
    const env = createMockEnv();
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    const editor = env.doc.createElement('textarea');
    stage.appendChild(editor);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: { dynamicBgEnabled: true, dynamicBgDotTrigger: 'cold_only' },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, '仅冷启动模式下冷启动播放 1 次');

    env.setNow(2000);
    ctrl.notifyNewSession();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, 'cold_only 下第 1 次新建会话应 +0');
    assert.equal(ctrl.getMetrics().activeState, 'entrance');
    assert.equal(ctrl.getMetrics().canvasMounted, true);

    env.setNow(4000);
    ctrl.notifyNewSession();
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, 'cold_only 下第 2 次新建会话应 +0');

    const msg = env.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    stage.appendChild(msg);
    env.setNow(6000);
    ctrl.updateHostSignal({ route: 'hist-1', phase: 'idle', isGenerating: false });
    assert.equal(ctrl.getMetrics().entranceTriggerCount, 1, '打开历史会话应 +0');
    ctrl.dispose();
  }
});

test('空会话背景停帧后不被清空：preserveDrawingBuffer 为 false 零双缓冲驻留、syncTargets 不重写同值宽高且尺寸变化立即补帧', () => {
  const env = createMockEnv({ webgl: true, innerWidth: 1280, innerHeight: 800 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 260, top: 40, width: 1000, height: 760 };
  const editor = env.doc.createElement('textarea');
  stage.appendChild(editor);
  env.doc.body.appendChild(stage);

  let capturedWebglOpts = null;
  const origCreateEl = env.doc.createElement.bind(env.doc);
  env.doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      const origGetCtx = el.getContext.bind(el);
      el.getContext = (type, opts) => {
        if (type === 'webgl') capturedWebglOpts = opts;
        return origGetCtx(type, opts);
      };
    }
    return el;
  };

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgDotDuration: 1.0 },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  assert.ok(capturedWebglOpts && capturedWebglOpts.preserveDrawingBuffer === false, 'WebGL 必须关闭 preserveDrawingBuffer 消除双缓冲显存拷贝');
  assert.equal(capturedWebglOpts.powerPreference, 'low-power');

  for (let i = 0; i < 80 && ctrl.getMetrics().rafActive; i++) {
    env.stepRaf(50);
  }
  assert.equal(ctrl.getMetrics().entranceSettled, true);
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().pausedReason, 'entrance_settled');

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas);
  let widthWrites = 0;
  let curW = canvas.width;
  Object.defineProperty(canvas, 'width', {
    configurable: true,
    get() { return curW; },
    set(v) { widthWrites += 1; curW = v; }
  });

  const frameBefore = ctrl.getMetrics().frameCount;
  for (let i = 0; i < 5; i++) {
    ctrl.syncTargets();
  }
  assert.equal(widthWrites, 0, '尺寸未变时 syncTargets 绝不得重写 canvas.width 清空画布');

  stage.__rect = { left: 260, top: 40, width: 880, height: 760 };
  ctrl.syncTargets();
  assert.equal(widthWrites, 1, '尺寸真实变化时才更新 canvas.width');
  assert.ok(ctrl.getMetrics().frameCount > frameBefore, '尺寸变化清空缓冲后必须立即同步重绘一帧防止黑屏');

  const styleTag = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID);
  assert.ok(styleTag && styleTag.textContent.includes('div.pointer-events-none.bottom-0[style*="linear-gradient"]'));
  assert.ok(styleTag.textContent.includes('html.ag-dynbg-active'));

  ctrl.dispose();
});

test('思考极光三种持续时间模式、切回剩余时长不重计时、取消/失败退场与真实 DOM 思考态防提前消失', () => {
  {
    const env = createMockEnv();
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    const msg = env.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    const trig = env.doc.createElement('button');
    trig.setAttribute('data-testid', 'thinking-collapsible-trigger');
    const shimmer = env.doc.createElement('span');
    shimmer.className = 'animate-shimmer-text';
    shimmer.textContent = 'Thinking';
    trig.appendChild(shimmer);
    stage.appendChild(msg);
    stage.appendChild(trig);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: { dynamicBgEnabled: true, dynamicBgThinkingDurationMode: 'until_thinking_end', dynamicBgScope: 'full' },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();

    ctrl.updateHostSignal({ route: 'sess-think-dom', phase: 'streaming', isGenerating: true, streamingTps: 68 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking', 'DOM 仍在思考时不得被 streamingTps 误判为回答开始');
    assert.equal(ctrl.getMetrics().fullImmersiveActive, true);
    for (let i = 0; i < 20; i++) env.stepRaf(50);

    shimmer.className = '';
    shimmer.textContent = 'Thought for 35s';
    ctrl.updateHostSignal({ route: 'sess-think-dom', phase: 'streaming', isGenerating: true, streamingTps: 75 });
    assert.equal(ctrl.getMetrics().activeState, 'done');
    assert.ok(ctrl.getMetrics().weights.thinking > 0.5, '退场必须平滑淡出，刚进入回答时权重不得瞬间归零');
    env.stepRaf(100);
    assert.ok(ctrl.getMetrics().weights.thinking > 0.1, '淡出 100ms 时仍应处于过渡态');
    for (let i = 0; i < 14 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
    assert.equal(ctrl.getMetrics().canvasMounted, false, '平滑淡出约 500ms 后应释放画布');
    ctrl.dispose();
  }

  {
    const env = createMockEnv();
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    const msg = env.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    stage.appendChild(msg);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: {
        dynamicBgEnabled: true,
        dynamicBgScope: 'full',
        dynamicBgThinkingMode: 'every',
        dynamicBgThinkingDurationMode: 'until_answer_end'
      },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();

    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking');
    assert.equal(ctrl.getMetrics().fullImmersiveActive, true);
    for (let i = 0; i < 15; i++) env.stepRaf(50);

    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'streaming', isGenerating: true, streamingTps: 80 });
    assert.equal(ctrl.getMetrics().activeState, 'answering');
    assert.equal(ctrl.getMetrics().fullImmersiveActive, true, '直至回答结束模式下全窗口透明必须持续到回答结束');
    for (let i = 0; i < 20; i++) env.stepRaf(50);
    assert.equal(ctrl.getMetrics().canvasMounted, true);

    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'idle', isGenerating: false, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'done');
    assert.ok(ctrl.getMetrics().weights.answering > 0.2, '回答结束必须平滑淡出');
    for (let i = 0; i < 20 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
    assert.equal(ctrl.getMetrics().canvasMounted, false);

    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking');
    for (let i = 0; i < 10; i++) env.stepRaf(50);
    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'idle', isGenerating: false, aborted: true });
    assert.equal(ctrl.getMetrics().activeState, 'done');
    assert.equal(ctrl.getMetrics().triggerLog.at(-1).endReason, 'aborted');
    for (let i = 0; i < 20 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
    assert.equal(ctrl.getMetrics().canvasMounted, false);

    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    for (let i = 0; i < 10; i++) env.stepRaf(50);
    ctrl.updateHostSignal({ route: 'sess-ans', phase: 'idle', isGenerating: false, failed: true });
    assert.equal(ctrl.getMetrics().activeState, 'done');
    assert.equal(ctrl.getMetrics().triggerLog.at(-1).endReason, 'failed');
    ctrl.dispose();
  }

  {
    const env = createMockEnv();
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    const msg = env.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    stage.appendChild(msg);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: {
        dynamicBgEnabled: true,
        dynamicBgThinkingMode: 'every',
        dynamicBgThinkingDurationMode: 'fixed_seconds',
        dynamicBgThinkingDurationSec: 10
      },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();

    env.setNow(10000);
    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking');
    assert.equal(ctrl.getMetrics().activeRoundRemainingMs, 10000);

    env.setNow(13000);
    ctrl.updateHostSignal({ route: 'sess-idle', phase: 'idle', isGenerating: false });
    assert.equal(ctrl.getMetrics().canvasMounted, false);

    env.setNow(17000);
    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking');
    assert.equal(ctrl.getMetrics().activeRoundRemainingMs, 3000, '切回必须按本轮开始时间计算剩余时长，绝不重新计时');
    for (let i = 0; i < 6; i++) env.stepRaf(50);

    env.setNow(20100);
    env.stepRaf(50);
    assert.equal(ctrl.getMetrics().activeState, 'done', '限定时长到达 10s 后必须平滑退场');
    assert.equal(ctrl.getMetrics().triggerLog.at(-1).endReason, 'duration_expired');
    for (let i = 0; i < 20 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
    assert.equal(ctrl.getMetrics().canvasMounted, false);

    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().canvasMounted, false, '本轮已到期退场后在结束前不得重播');

    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'idle', isGenerating: false });
    env.setNow(30000);
    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'waiting', isGenerating: true, streamingTps: 0 });
    assert.equal(ctrl.getMetrics().activeState, 'thinking');
    for (let i = 0; i < 8; i++) env.stepRaf(50);
    env.setNow(32000);
    ctrl.updateHostSignal({ route: 'sess-fixed', phase: 'idle', isGenerating: false });
    assert.equal(ctrl.getMetrics().activeState, 'done', '本轮在限定时长前结束时必须提前退场');
    assert.equal(ctrl.getMetrics().triggerLog.at(-1).endReason, 'normal_done');
    ctrl.dispose();
  }
});

test('思考期除输入框外全元素透明毛玻璃化（深浅模式、6 个 Shadow 宿主同步与退场清理，浅色输入框轻透、深色输入框保持实体）', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900 });

  const shadowHostIds = [
    'ag-theme-tri-switch-host',
    'ag-session-status-pill-host',
    'ag-om-main-capsule-host',
    'ag-classic-topbar-strip-host',
    'ag-context-meter',
    'ag-context-meter-radial-host'
  ];
  const shadowHosts = shadowHostIds.map((id) => {
    const el = env.doc.createElement('div');
    el.id = id;
    env.doc.body.appendChild(el);
    return el;
  });

  const sidebar = env.doc.createElement('aside');
  sidebar.setAttribute('role', 'navigation');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 900, right: 240, bottom: 900 };
  const newChatBtn = env.doc.createElement('button');
  newChatBtn.textContent = '+ 新建会话';
  newChatBtn.style.backgroundColor = 'rgb(42, 43, 48)';
  newChatBtn.__rect = { left: 12, top: 44, width: 216, height: 34, right: 228, bottom: 78 };
  const activeRow = env.doc.createElement('div');
  activeRow.setAttribute('data-testid', 'conversation-row-sidebar');
  activeRow.setAttribute('aria-current', 'page');
  activeRow.__rect = { left: 12, top: 180, width: 216, height: 32, right: 228, bottom: 212 };
  const filterWrap = env.doc.createElement('div');
  filterWrap.className = 'ag-sb-filter-wrap';
  filterWrap.setAttribute('data-ag-sidebar-filter', 'bar');
  const filterChip = env.doc.createElement('button');
  filterChip.className = 'ag-sb-filter-chip ag-status-pill-scope';
  filterChip.style.backgroundColor = 'rgba(217, 119, 54, 0.16)';
  filterChip.__rect = { left: 14, top: 112, width: 44, height: 22, right: 58, bottom: 134 };
  filterWrap.appendChild(filterChip);
  const opaqueSideBtn = env.doc.createElement('button');
  opaqueSideBtn.textContent = '侧栏固定实心按钮';
  opaqueSideBtn.style.backgroundColor = 'rgb(42, 43, 48)';
  opaqueSideBtn.__rect = { left: 12, top: 82, width: 216, height: 26, right: 228, bottom: 108 };
  sidebar.appendChild(newChatBtn);
  sidebar.appendChild(opaqueSideBtn);
  sidebar.appendChild(filterWrap);
  sidebar.appendChild(activeRow);
  const hoveredUnselectedRows = [];
  for (let idx = 0; idx < 4; idx += 1) {
    const uRow = env.doc.createElement('div');
    uRow.setAttribute('data-testid', 'conversation-row-sidebar');
    uRow.style.backgroundColor = 'rgb(45, 46, 54)';
    uRow.__rect = { left: 12, top: 220 + idx * 36, width: 216, height: 32, right: 228, bottom: 252 + idx * 36 };
    const uLink = env.doc.createElement('a');
    uLink.setAttribute('href', `/c/unselected-${idx}`);
    uLink.style.backgroundColor = 'rgb(45, 46, 54)';
    uLink.__rect = { left: 12, top: 220 + idx * 36, width: 216, height: 32, right: 228, bottom: 252 + idx * 36 };
    uRow.appendChild(uLink);
    sidebar.appendChild(uRow);
    hoveredUnselectedRows.push({ row: uRow, link: uLink });
  }
  env.doc.body.appendChild(sidebar);

  const header = env.doc.createElement('header');
  header.setAttribute('data-testid', 'conversation-header');
  header.__rect = { left: 240, top: 0, width: 1140, height: 44, right: 1380, bottom: 44 };
  const topRightBtn = env.doc.createElement('button');
  topRightBtn.textContent = '打开 IDE';
  topRightBtn.__rect = { left: 1290, top: 8, width: 84, height: 28, right: 1374, bottom: 36 };
  header.appendChild(topRightBtn);
  env.doc.body.appendChild(header);

  const auxToggleWrap = env.doc.createElement('div');
  auxToggleWrap.__rect = { left: 1388, top: 0, width: 48, height: 44, right: 1436, bottom: 44 };
  const auxToggleBtn = env.doc.createElement('button');
  auxToggleBtn.setAttribute('data-testid', 'toggle-aux-sidebar');
  auxToggleBtn.__rect = { left: 1396, top: 8, width: 32, height: 28, right: 1428, bottom: 36 };
  auxToggleWrap.appendChild(auxToggleBtn);
  env.doc.body.appendChild(auxToggleWrap);

  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1200, height: 856, right: 1440, bottom: 900 };
  const userStep = env.doc.createElement('div');
  userStep.setAttribute('data-testid', 'user-message');
  const bubble = env.doc.createElement('div');
  bubble.style.backgroundColor = 'rgb(38, 40, 46)';
  bubble.__rect = { left: 560, top: 120, width: 420, height: 80, right: 980, bottom: 200 };
  userStep.appendChild(bubble);
  stage.appendChild(userStep);

  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  composer.style.backgroundColor = 'rgb(28, 28, 32)';
  composer.__rect = { left: 420, top: 760, width: 720, height: 96, right: 1140, bottom: 856 };
  stage.appendChild(composer);
  env.doc.body.appendChild(stage);

  env.win.getComputedStyle = (node) => ({
    display: node?.style?.display || 'block',
    visibility: node?.style?.visibility || 'visible',
    opacity: node?.style?.opacity || '1',
    backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
    backgroundImage: 'none',
    pointerEvents: 'auto'
  });

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.setStateForTest('thinking');

  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-thinking'), true, '思考期根节点应挂 ag-dynbg-thinking');
  for (const h of shadowHosts) {
    assert.equal(h.getAttribute('data-dynbg-thinking'), 'true', `Shadow 宿主 #${h.id} 应同步 data-dynbg-thinking`);
  }
  assert.equal(newChatBtn.getAttribute('data-ag-dynbg-glass'), 'chip', '新建会话按钮在思考期应透明毛玻璃化');
  assert.equal(opaqueSideBtn.getAttribute('data-ag-dynbg-glass'), 'chip', '侧栏固有底色按钮在思考期应稳定保持 chip');
  assert.equal(filterChip.hasAttribute('data-ag-dynbg-glass'), false, '侧栏状态筛选胶囊由专属 CSS 驱动，绝不得被打上通用 chip 引起颜色乒乓频闪');
  for (let tick = 0; tick < 6; tick += 1) {
    ctrl.setStateForTest('thinking');
    assert.equal(opaqueSideBtn.getAttribute('data-ag-dynbg-glass'), 'chip', `第 ${tick + 1} 轮刷新时固有底色按钮必须稳定保持 chip，不得乒乓闪烁`);
    assert.equal(filterChip.hasAttribute('data-ag-dynbg-glass'), false, `第 ${tick + 1} 轮刷新时状态筛选胶囊不得被打通用 chip`);
  }
  assert.equal(activeRow.getAttribute('data-ag-dynbg-glass'), 'chip', '当前选中会话行在思考期应透明毛玻璃化');
  for (const { row, link } of hoveredUnselectedRows) {
    assert.equal(row.hasAttribute('data-ag-dynbg-glass'), false, '未选中的会话行即使扫过时出现悬停底色也绝不得粘连 data-ag-dynbg-glass');
    assert.equal(link.hasAttribute('data-ag-dynbg-glass'), false, '会话行内部链接绝不得被粘连 data-ag-dynbg-glass');
  }
  assert.equal(topRightBtn.getAttribute('data-ag-dynbg-glass'), 'chip-subtle', '右上角工具/侧边栏按钮在思考期应透明毛玻璃化');
  assert.equal(auxToggleBtn.getAttribute('data-ag-dynbg-glass'), 'chip', '右上角切换侧面板按钮 toggle-aux-sidebar 在思考期应透明毛玻璃化');
  assert.equal(auxToggleWrap.getAttribute('data-ag-dynbg-glass'), 'aux-toggle-wrap', '切换侧面板按钮外包壳在思考期应去实心底');
  assert.equal(bubble.getAttribute('data-ag-dynbg-glass'), 'bubble', '用户提问气泡在思考期应透明毛玻璃化');
  assert.equal(composer.hasAttribute('data-ag-dynbg-glass'), false, '输入框本身绝不得打 data-ag-dynbg-glass');

  const styleText = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID)?.textContent || '';
  assert.match(styleText, /html\.ag-dynbg-active\.ag-dynbg-light[\s\S]*?\.surface-composer[\s\S]*?rgba\(255,\s*255,\s*255,\s*0\.84\)/, '浅色输入框应具备轻度透明微毛玻璃规则');
  assert.doesNotMatch(styleText, /html\.ag-dynbg-active\.ag-dynbg-full-immersive\s+\[data-ag-dynbg-chrome="composer"\]/, '深色输入框不得被强制透明覆盖');
  assert.match(styleText, /\[data-testid="toggle-aux-sidebar"\]/, '应包含切换侧面板按钮的毛玻璃样式规则');
  assert.match(styleText, /\[data-testid="conversation-row-sidebar"\]:hover[\s\S]*?backdrop-filter:\s*blur\(14px\)/, '悬停会话行在思考期应具备透明毛玻璃高亮样式');
  assert.match(styleText, /\[data-testid="conversation-row-sidebar"\]\s+\.agy-row-actions[\s\S]*?background:\s*transparent\s*!important/, '思考期应透明化 .agy-row-actions 消除实心遮罩贴片');
  assert.doesNotMatch(styleText, /\[data-testid="conversation-row-sidebar"\]:hover\s*>\s*:not\(\.agy-row-actions\)/, '严禁对整行子容器加 mask-image 误遮挡 .agy-row-actions 内的图钉归档更多三图标');
  assert.match(styleText, /\[data-testid="conversation-row-sidebar"\]:hover\s+\.agy-row-actions[\s\S]*?opacity:\s*1\s*!important[\s\S]*?pointer-events:\s*auto\s*!important/, '思考期悬停会话行必须保持图钉归档更多三图标可见且可点击');
  assert.match(styleText, /\[data-testid="conversation-row-sidebar"\]:hover\s+span\.truncate[\s\S]*?padding-right:\s*76px\s*!important/, '思考期悬停会话行仅由标题叶子节点右侧留白避让动作图标');
  assert.match(styleText, /\[data-pinned="true"\]:not\(:hover\):not\(:focus-within\)\s+\.agy-row-actions[\s\S]*?opacity:\s*0\s*!important/, '已置顶行非悬停态应隐藏动作区与图钉（仿 Codex 简洁样式且免 :has 零回流）');
  assert.doesNotMatch(styleText, /\[data-ag-row-time="true"\][\s\S]*?margin-right:\s*26px\s*!important/, '已置顶行非悬停无常驻图钉后不应强行左移时间标签');
  assert.match(styleText, /html\.ag-dynbg-active\.ag-dynbg-light\s+\[data-ag-dynbg-chrome="composer-outer"\][\s\S]*?background-color:\s*transparent\s*!important/, '浅色模式外层无圆角输入容器必须强制透明，禁止露出直角方形底块');

  ctrl.setStateForTest('answering');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-thinking'), true, '回答持续极光期间仍应保持 ag-dynbg-thinking 毛玻璃材质');
  assert.match(styleText, /ag-dynbg-full-immersive \[data-ag-dynbg-chrome="sidebar"\] \[data-testid="conversation-row-sidebar"\][\s\S]*?backdrop-filter:\s*none\s*!important/, '全窗口侧栏已开启毛玻璃时内部会话行不再叠加第二层 backdrop-filter 防止旋转图标频闪');
  assert.equal(dynamicBgMod.DYNAMIC_BG_DEFAULTS.dynamicBgKeepInSettings, true, '打开设置时保持动态背景开关默认应为开启');

  ctrl.setStateForTest('done');
  for (let i = 0; i < 30 && ctrl.getMetrics().rafActive; i++) env.stepRaf(50);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-thinking'), false, '退场后应移除 ag-dynbg-thinking');
  for (const h of shadowHosts) {
    assert.equal(h.hasAttribute('data-dynbg-thinking'), false, `退场后 #${h.id} 应清理 data-dynbg-thinking`);
  }
  assert.equal(newChatBtn.hasAttribute('data-ag-dynbg-glass'), false, '退场后新建会话按钮应还原');
  assert.equal(activeRow.hasAttribute('data-ag-dynbg-glass'), false, '退场后当前选中会话行应还原');
  assert.equal(topRightBtn.hasAttribute('data-ag-dynbg-glass'), false, '退场后右上角按钮应还原');
  assert.equal(auxToggleBtn.hasAttribute('data-ag-dynbg-glass'), false, '退场后切换侧面板按钮应还原');
  assert.equal(auxToggleWrap.hasAttribute('data-ag-dynbg-glass'), false, '退场后切换侧面板外包壳应还原');
  assert.equal(bubble.hasAttribute('data-ag-dynbg-glass'), false, '退场后用户气泡应还原');

  ctrl.dispose();
});

test('新会话开关左侧栏无黑边：ResizeObserver 与侧栏切换当帧对齐、过渡逐帧追随、亚像素贴边与隐藏停帧', async () => {
  const env = createMockEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1.25 });
  assert.equal(env.win.devicePixelRatio, 1.25, 'createMockEnv 须生效传入的 dpr 参数');
  const split = env.doc.createElement('div');
  split.setAttribute('data-testid', 'sidebar-split');
  const leftSb = env.doc.createElement('aside');
  leftSb.id = 'host-sidebar';
  leftSb.__rect = { left: 0, top: 44, width: 260, height: 756 };
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 260, top: 44, width: 1020, height: 756 };
  const editor = env.doc.createElement('textarea');
  stage.appendChild(editor);
  split.appendChild(leftSb);
  split.appendChild(stage);
  env.doc.body.appendChild(split);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgDotDuration: 1.0 },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  for (let i = 0; i < 80 && ctrl.getMetrics().rafActive; i++) {
    env.stepRaf(50);
  }
  assert.equal(ctrl.getMetrics().entranceSettled, true);
  assert.equal(ctrl.getMetrics().rafActive, false);

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas);
  assert.equal(canvas.style.left, '260px');
  assert.equal(canvas.style.width, '1020px');

  const framesBeforeCollapse = ctrl.getMetrics().frameCount;
  leftSb.__rect = { left: 0, top: 44, width: 0, height: 756 };
  stage.__rect = { left: 0, top: 44, width: 1280, height: 756 };
  for (const obs of env.observers) {
    if (!obs.disconnected && typeof obs.cb === 'function') obs.cb([]);
  }
  assert.equal(canvas.style.left, '0px', '收起左侧栏当帧画布 left 应立即贴齐 0px，不残留黑边');
  assert.equal(canvas.style.width, '1280px', '收起左侧栏当帧画布 width 应立即铺满 1280px');
  assert.equal(canvas.width, Math.floor(1280 * 1.25), '1.25 DPR 下大跨度跳变应同步重建清晰物理缓冲');
  assert.ok(ctrl.getMetrics().frameCount > framesBeforeCollapse, '尺寸跳变当帧应同步补画一帧');

  stage.__rect = { left: 80, top: 44, width: 1200, height: 756 };
  ctrl.notifyLayoutBoundsChanged();
  assert.equal(canvas.style.left, '80px');
  assert.equal(canvas.style.width, '1200px');

  stage.__rect = { left: 170, top: 44, width: 1110, height: 756 };
  env.stepRaf(16);
  assert.equal(canvas.style.left, '170px', '过渡追帧中画布 left 应逐帧同步');
  assert.equal(canvas.style.width, '1110px');

  stage.__rect = { left: 260, top: 44, width: 1020, height: 756 };
  env.stepRaf(16);
  assert.equal(canvas.style.left, '260px');
  assert.equal(canvas.style.width, '1020px');

  for (let i = 0; i < 10; i++) env.stepRaf(16);
  assert.equal(ctrl.getMetrics().rafActive, false, '过渡稳定后主 rAF 应停止');
  assert.equal(ctrl.getMetrics().boundsChaseActive, false, '过渡稳定后边界追帧 rAF 应停止');
  assert.equal(env.rafQueue.size, 0, '稳定后 rAF 队列应为空');

  stage.__rect = { left: 0.4, top: 44.2, width: 1279.2, height: 755.4 };
  ctrl.notifyLayoutBoundsChanged();
  assert.equal(canvas.style.left, '0px', '左侧 <=2px 亚像素应吸附至 0px');
  assert.equal(canvas.style.width, '1280px', '右侧 <=2px 亚像素应吸附至视口右缘 1280px');
  assert.equal(canvas.style.height, '756px', '底部 <=2px 亚像素应吸附至视口底缘消除杂色细边');

  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  const framesWhenHidden = ctrl.getMetrics().frameCount;
  await new Promise((r) => setTimeout(r, 70));
  stage.__rect = { left: 260, top: 44, width: 1020, height: 756 };
  ctrl.notifyLayoutBoundsChanged();
  assert.equal(ctrl.getMetrics().frameCount, framesWhenHidden, '页面隐藏期间不应继续触发边界重绘');

  const styleText = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID)?.textContent || '';
  assert.match(
    styleText,
    /html\.ag-dynbg-active(?::not\(\.browser-hole-ancestor\):not\(\[data-ag-browser-hole-active="true"\]\))?,\s*html\.ag-dynbg-active(?::not\(\[data-ag-browser-hole-active="true"\]\))?\s+body(?::not\(\.browser-hole-ancestor\))?\s*\{\s*background-color:/
  );

  ctrl.dispose();
  assert.equal(env.observers.every((o) => o.disconnected), true, '销毁后所有 ResizeObserver 应干净断开');
});

test('Issue #307 回归：Antigravity 2.41.1 深层嵌套超过 16 层时顶层 .agy-shell 与全部中间祖先须获透明标记且关闭后干净清理', () => {
  const env = createMockEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1.0 });

  const rootWrap = env.doc.createElement('div');
  rootWrap.className = 'root-wrap';
  rootWrap.__rect = { left: 0, top: 0, width: 1280, height: 800 };

  const agyShell = env.doc.createElement('div');
  agyShell.className = 'agy-shell bg-background browser-hole-ancestor';
  agyShell.__rect = { left: 0, top: 0, width: 1280, height: 800 };
  rootWrap.appendChild(agyShell);

  const nestedWrappers = [];
  let parentNode = agyShell;
  for (let i = 0; i < 19; i += 1) {
    const wrap = env.doc.createElement('div');
    wrap.className = i === 0 ? 'browser-hole-ancestor shell-inner' : `nested-wrap-${i}`;
    wrap.__rect = { left: 232, top: 32, width: 1048, height: 768 };
    parentNode.appendChild(wrap);
    nestedWrappers.push(wrap);
    parentNode = wrap;
  }

  const stageEl = env.doc.createElement('div');
  stageEl.setAttribute('data-testid', 'conversation-view');
  stageEl.__rect = { left: 232, top: 32, width: 1048, height: 768 };
  parentNode.appendChild(stageEl);

  const composerWrap = env.doc.createElement('div');
  composerWrap.className = 'composer-shell-wrap';
  composerWrap.__rect = { left: 260, top: 680, width: 960, height: 96 };
  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  composer.__rect = { left: 260, top: 680, width: 960, height: 96 };
  composerWrap.appendChild(composer);
  stageEl.appendChild(composerWrap);

  env.doc.body.appendChild(rootWrap);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'canvas',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stageEl
  });
  ctrl.start();
  ctrl.setStateForTest('thinking', { snapWeights: true });

  assert.equal(agyShell.getAttribute('data-ag-dynbg-ancestor'), 'true', '第 20 层顶层 .agy-shell 必须获得 data-ag-dynbg-ancestor="true" 透明标记');
  assert.equal(rootWrap.getAttribute('data-ag-dynbg-ancestor'), 'true', '.agy-shell 外层到 doc.body 间的 root-wrap 也须获得透明标记');
  for (let i = 0; i < nestedWrappers.length; i += 1) {
    assert.equal(
      nestedWrappers[i].getAttribute('data-ag-dynbg-ancestor'),
      'true',
      `第 ${i + 1} 层中间包装祖先必须获得 data-ag-dynbg-ancestor="true"`
    );
  }
  assert.equal(env.doc.body.hasAttribute('data-ag-dynbg-ancestor'), false, 'doc.body 本身不得被打上 data-ag-dynbg-ancestor');

  ctrl.setConfig({ dynamicBgEnabled: false });
  assert.equal(agyShell.hasAttribute('data-ag-dynbg-ancestor'), false, '关闭动态背景后 .agy-shell 的 data-ag-dynbg-ancestor 必须被清理');
  assert.equal(rootWrap.hasAttribute('data-ag-dynbg-ancestor'), false, '关闭动态背景后 root-wrap 的 data-ag-dynbg-ancestor 必须被清理');
  for (let i = 0; i < nestedWrappers.length; i += 1) {
    assert.equal(
      nestedWrappers[i].hasAttribute('data-ag-dynbg-ancestor'),
      false,
      `关闭动态背景后第 ${i + 1} 层中间包装祖先的 data-ag-dynbg-ancestor 必须被清理`
    );
  }
  ctrl.dispose();

  const autoCtrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'canvas',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false
  });
  autoCtrl.start();
  autoCtrl.setStateForTest('thinking', { snapWeights: true });

  assert.equal(agyShell.getAttribute('data-ag-dynbg-ancestor'), 'true', '自动回溯模式下顶层 .agy-shell 必须获得 data-ag-dynbg-ancestor="true"');
  assert.equal(rootWrap.getAttribute('data-ag-dynbg-ancestor'), 'true', '自动回溯模式下 root-wrap 必须获得 data-ag-dynbg-ancestor="true"');
  assert.equal(rootWrap.hasAttribute('data-ag-dynbg-surface'), false, 'resolveChatStageElement 不得越过 .agy-shell 误选中 root-wrap 为主舞台');

  autoCtrl.dispose();
  assert.equal(agyShell.hasAttribute('data-ag-dynbg-ancestor'), false, 'dispose 后 .agy-shell 的 data-ag-dynbg-ancestor 必须被干净清理');
  assert.equal(rootWrap.hasAttribute('data-ag-dynbg-ancestor'), false, 'dispose 后 root-wrap 的 data-ag-dynbg-ancestor 必须被干净清理');
});

test('v1.0.63 Fork 分支会话回归：顶部含分支来源横条时自下而上吸附至 0px 零断层且透明融合', () => {
  const env = createMockEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1.0 });

  const shell = env.doc.createElement('div');
  shell.className = 'agy-shell';
  shell.__rect = { left: 0, top: 0, width: 1280, height: 800 };

  const paneCol = env.doc.createElement('div');
  paneCol.className = 'main-pane-col';
  paneCol.__rect = { left: 240, top: 0, width: 1040, height: 800 };
  shell.appendChild(paneCol);

  const titlebar = env.doc.createElement('div');
  titlebar.className = '@container/titlebar flex items-center';
  titlebar.__rect = { left: 240, top: 0, width: 1040, height: 44 };
  paneCol.appendChild(titlebar);

  const forkBar = env.doc.createElement('div');
  forkBar.className = 'flex items-center px-4 border-b bg-sidebar';
  forkBar.textContent = '⑂ 分支自 Stash的CA证书作用与安装解析';
  forkBar.__rect = { left: 240, top: 44, width: 1040, height: 34 };
  paneCol.appendChild(forkBar);

  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 78, width: 1040, height: 722 };
  const userStep = env.doc.createElement('div');
  userStep.setAttribute('data-testid', 'user-input-step');
  stage.appendChild(userStep);
  paneCol.appendChild(stage);

  env.doc.body.appendChild(shell);

  env.doc.documentElement.setAttribute('data-ag-browser-hole-active', 'true');

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'canvas',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.updateHostSignal({ route: 'fork-sess-1', phase: 'waiting', isGenerating: true, isThinking: true });

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas, 'Fork 会话思考态必须挂载动态背景 Canvas');
  assert.equal(ctrl.getMetrics().activeState, 'thinking', 'Fork 会话应满血进入 thinking 思考态');
  assert.equal(canvas.style.top, '0px', 'Canvas 顶边必须自下而上穿透 34px Fork 横条与 44px 标题栏直达 0px');
  assert.equal(canvas.style.height, '800px', 'Canvas 高度必须完整覆盖顶栏 + Fork 分支条 + 主舞台');
  assert.equal(titlebar.getAttribute('data-ag-dynbg-header'), 'true', '标题栏必须标记 data-ag-dynbg-header="true"');
  assert.equal(forkBar.getAttribute('data-ag-dynbg-header'), 'true', 'Fork 分支来源横条必须标记 data-ag-dynbg-header="true"');
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-browser-hole-active'), false, '无真实可见浏览器洞时应自愈清理残留 data-ag-browser-hole-active');

  ctrl.dispose();
  assert.equal(forkBar.hasAttribute('data-ag-dynbg-header'), false, 'dispose 后 Fork 横条标记应干净清理');
});
