'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dynamicBgMod = require('./src/renderer/dynamic-bg.js');
const collector = require('./meter-collector.js');
const { validateAllLocales, PANEL_LANGUAGES } = require('./scripts/check-locales.js');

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

function createMockEnv() {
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
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 2.5, // 测试 DPR 上限 1.5 裁剪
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

test('默认关闭策略与 13 项配置边界校验及持久化往返', () => {
  const def = dynamicBgMod.createDefaultDynamicBgConfig();
  assert.equal(def.dynamicBgEnabled, false, '默认必须关闭动态光学背景');
  assert.equal(def.dynamicBgColorLogo, true);
  assert.equal(def.dynamicBgScope, 'canvas');
  assert.equal(def.dynamicBgSpread, 'top');
  assert.equal(def.dynamicBgAmbientTint, true);
  assert.equal(def.dynamicBgTranslucentBubbles, true);
  assert.equal(def.dynamicBgIntensity, 1.0);
  assert.equal(def.dynamicBgSpeed, 1.0);
  assert.equal(def.dynamicBgSpatialLag, 0.24);
  assert.equal(def.dynamicBgDepth, 0.56);
  assert.equal(def.dynamicBgDotPitch, 8.5);
  assert.equal(def.dynamicBgDotGlow, 1.0);
  assert.equal(def.dynamicBgDotDuration, 2.0);
  assert.equal(Object.keys(def).length, 13);

  // 越界与非法值清洗
  const clamped = dynamicBgMod.normalizeDynamicBgConfig({
    dynamicBgEnabled: 'yes',
    dynamicBgColorLogo: 123,
    dynamicBgScope: 'invalid',
    dynamicBgSpread: 'invalid',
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
  assert.equal(clamped.dynamicBgIntensity, 1.6);
  assert.equal(clamped.dynamicBgSpeed, 0.4);
  assert.equal(clamped.dynamicBgSpatialLag, 0);
  assert.equal(clamped.dynamicBgDepth, 0.85);
  assert.equal(clamped.dynamicBgDotPitch, 5);
  assert.equal(clamped.dynamicBgDotGlow, 1.8);
  assert.equal(clamped.dynamicBgDotDuration, 1.0);

  // 后端 meter-collector.js 白名单与冷重启持久化往返
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dynbg-persist-'));
  try {
    const initial = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.dynamicBg.dynamicBgEnabled, false);
    assert.equal(initial.dynamicBgEnabled, false);

    const saveRes = collector.savePluginSettings({
      dynamicBg: {
        dynamicBgEnabled: true,
        dynamicBgColorLogo: false,
        dynamicBgScope: 'full',
        dynamicBgSpread: 'wide',
        dynamicBgAmbientTint: false,
        dynamicBgTranslucentBubbles: false,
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
    assert.equal(reloaded.dynamicBg.dynamicBgAmbientTint, false);
    assert.equal(reloaded.dynamicBg.dynamicBgTranslucentBubbles, false);
    assert.equal(reloaded.dynamicBg.dynamicBgIntensity, 1.35);
    assert.equal(reloaded.dynamicBg.dynamicBgSpeed, 1.8);
    assert.equal(reloaded.dynamicBg.dynamicBgSpatialLag, 0.42);
    assert.equal(reloaded.dynamicBg.dynamicBgDepth, 0.72);
    assert.equal(reloaded.dynamicBg.dynamicBgDotPitch, 10.5);
    assert.equal(reloaded.dynamicBg.dynamicBgDotGlow, 1.45);
    assert.equal(reloaded.dynamicBg.dynamicBgDotDuration, 2.8);

    // 单独以平铺字段更新其中一个参数，验证其余已保存偏好不被清洗丢失
    const patchRes = collector.savePluginSettings({ dynamicBgIntensity: 0.75 }, { agDir: tmpDir });
    assert.equal(patchRes.ok, true);
    const afterPatch = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(afterPatch.dynamicBg.dynamicBgIntensity, 0.75);
    assert.equal(afterPatch.dynamicBg.dynamicBgEnabled, true);
    assert.equal(afterPatch.dynamicBg.dynamicBgScope, 'full');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('状态机 5 态切换、done 自动休眠、document.hidden 暂停、DPR 上限与 WebGL 降级恢复', () => {
  const env = createMockEnv();
  const root = env.doc.createElement('div');
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const logoWrap = env.doc.createElement('div');
  const origLogo = env.doc.createElement('svg');
  origLogo.setAttribute('data-testid', 'welcome-logo');
  origLogo.__rect = { left: 600, top: 200, width: 72, height: 72 };
  logoWrap.appendChild(origLogo);
  const editor = env.doc.createElement('textarea');
  stage.appendChild(logoWrap);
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

  // 默认关闭时不挂 Canvas、不启 rAF、不挂 Observer
  ctrl.start();
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(env.observers.length, 0);

  // 开启总开关 -> 空会话自动进入 entrance 且挂载彩色 Logo，DPR 限制 1.5
  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: true });
  const mEntrance = ctrl.getMetrics();
  assert.equal(mEntrance.activeState, 'entrance');
  assert.equal(mEntrance.canvasMounted, true);
  assert.equal(mEntrance.rafActive, true);
  assert.equal(mEntrance.rendererMode, 'webgl');
  assert.equal(mEntrance.colorLogoMounted, true);
  assert.equal(origLogo.style.display, 'none');

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.equal(canvas.width, Math.floor(1048 * 1.5), 'DPR 必须受上限 1.5 约束');
  assert.equal(canvas.height, Math.floor(768 * 1.5));

  env.stepRaf(16);
  assert.ok(ctrl.getMetrics().frameCount >= 1);

  // 输入文本 -> typing
  editor.value = '测试输入';
  env.doc.dispatchEvent({ type: 'input', target: editor });
  assert.equal(ctrl.getMetrics().activeState, 'typing');

  // 清空输入 -> 回落 entrance
  editor.value = '';
  env.doc.dispatchEvent({ type: 'input', target: editor });
  assert.equal(ctrl.getMetrics().activeState, 'entrance');

  // 真实思考态 -> thinking
  const msgBubble = env.doc.createElement('div');
  msgBubble.setAttribute('data-bubble-side', 'user');
  stage.appendChild(msgBubble);
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().colorLogoMounted, false, '非欢迎态应自动恢复原 Logo');
  for (let i = 0; i < 20; i++) env.stepRaf(50);
  assert.ok(ctrl.getMetrics().weights.thinking > 0.5);

  // 真实流式回答态 -> answering
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'streaming', isGenerating: true, streamingTps: 88 });
  assert.equal(ctrl.getMetrics().activeState, 'answering');
  for (let i = 0; i < 20; i++) env.stepRaf(50);
  assert.ok(ctrl.getMetrics().weights.answering > 0.5);

  // document.hidden 自动暂停 rAF
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().pausedReason, 'document_hidden');

  // 恢复可见自动唤醒 rAF
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, true);

  // WebGL 上下文丢失降级 2D，恢复后切回 WebGL
  assert.equal(ctrl.simulateContextLostForTest(), '2d');
  env.stepRaf(16);
  assert.ok(canvas.__ctx2dCalls.length > 0);
  assert.equal(ctrl.simulateContextRestoredForTest(), 'webgl');

  // 生成完成 -> done，平滑淡出归零后自动停止 rAF
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'idle', isGenerating: false, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().activeState, 'done');
  for (let i = 0; i < 120 && ctrl.getMetrics().rafActive; i++) {
    env.stepRaf(50);
  }
  assert.equal(ctrl.getMetrics().rafActive, false, 'done 淡出归零后必须自动停帧');
  assert.equal(ctrl.getMetrics().pausedReason, 'idle_done');
  assert.equal(ctrl.getMetrics().weights.answering, 0);

  // 浅色主题自动停帧并移除作用域类
  ctrl.updateHostSignal({ route: 'conv-1', phase: 'waiting', isGenerating: true });
  assert.equal(ctrl.getMetrics().rafActive, true);
  lightTheme = true;
  ctrl.notifyThemeChange();
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false);
  assert.equal(ctrl.getMetrics().canvasMounted, false);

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

  // 模拟上一轮输入框光环与打字预测光效节点共存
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
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), true);

  // 单独关闭彩色 Logo 开关 -> 原生 Logo 立即无损恢复
  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: false });
  assert.equal(ctrl.getMetrics().colorLogoMounted, false);
  assert.equal(origLogo.style.display, 'inline-block');
  assert.equal(origLogo.hasAttribute('data-ag-dynbg-orig-logo'), false);
  assert.equal(env.doc.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 0);

  // 重新开启彩色 Logo 后再关闭总开关 -> 全量干净退场
  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgColorLogo: true });
  assert.equal(ctrl.getMetrics().colorLogoMounted, true);
  ctrl.setConfig({ dynamicBgEnabled: false, dynamicBgColorLogo: true });

  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID), null);
  assert.equal(env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID), null);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), false);
  assert.equal(stage.hasAttribute('data-ag-dynbg-surface'), false);
  assert.equal(origLogo.style.display, 'inline-block');
  assert.equal(env.observers.every((o) => o.disconnected), true, '所有 ResizeObserver 必须已断开');

  // 共存校验：绝不清理 composer-glow 与 typing-prediction-fx 节点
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
  assert.equal(report.ok, true, '20 语校验必须全量通过');
  assert.equal(report.totalLanguages, 20);

  const keys = Object.keys(dynamicBgMod.DYNAMIC_BG_I18N);
  assert.ok(keys.length >= 35);
  const bracketRe = /[()（）]/;

  // 检查简繁英三语无括号
  for (const k of keys) {
    const entry = dynamicBgMod.DYNAMIC_BG_I18N[k];
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      assert.ok(entry[lang] && entry[lang].length > 0, `缺少词条 ${k}.${lang}`);
      assert.equal(bracketRe.test(entry[lang]), false, `词条 ${k}.${lang} 不得含中英文括号: ${entry[lang]}`);
    }
  }

  // 检查全部 17 个扩展语种 JSON 词条均存在且无括号
  const localesDir = path.join(__dirname, 'src', 'renderer', 'locales');
  for (const langMeta of PANEL_LANGUAGES) {
    if (['zh-CN', 'zh-TW', 'en'].includes(langMeta.code)) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(localesDir, `${langMeta.code}.json`), 'utf8'));
    for (const k of keys) {
      assert.equal(typeof raw[k], 'string', `缺失 ${langMeta.code}.json -> ${k}`);
      assert.ok(raw[k].trim().length > 0, `空词条 ${langMeta.code}.json -> ${k}`);
      assert.equal(bracketRe.test(raw[k]), false, `${langMeta.code}.json -> ${k} 含禁止括号: ${raw[k]}`);
    }
  }

  // 检查设置页 HTML 与搜索索引条目一一对应
  const html = dynamicBgMod.buildDynamicBgSettingsHtml();
  const entries = dynamicBgMod.buildDynamicBgSearchEntries();
  assert.equal(entries.length, 15);
  for (const item of entries) {
    assert.equal(item.subpage, 'appearance');
    assert.ok(html.includes(`id="${item.targetId}"`), `设置页 HTML 必须包含搜索落点 #${item.targetId}`);
  }
  const advEntries = entries.filter((e) => e.expandTarget === 'dbg-advanced');
  assert.equal(advEntries.length, 9, '折叠精调区全部 9 行必须携带 expandTarget=dbg-advanced');

  // 检查构建产物
  const built = fs.readFileSync(path.join(__dirname, 'meter-renderer.js'), 'utf8');
  assert.ok(built.includes('AGDynamicBg'), '构建产物必须包含 AGDynamicBg');
  assert.ok(!built.includes('director-wrap'), '严禁混入参考原型导演栏壳子');
  assert.ok(!built.includes('tuning-drawer'), '严禁混入参考原型调试抽屉壳子');
});
